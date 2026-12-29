const logger = require('../../config/logger');

/** HTTP client for the RechargKit recharge API. The token stays on the server. */

const OUTCOME = { SUCCESS: 'SUCCESS', PENDING: 'PENDING', FAILED: 'FAILED' };
const STATUS_CODES = { 1: OUTCOME.SUCCESS, 2: OUTCOME.PENDING, 3: OUTCOME.FAILED };
const ORDER_TIMEOUT_MS = 60000;
const READ_TIMEOUT_MS = 20000;
const BILL_TIMEOUT_MS = 45000;
// The connection was never made, so the provider cannot have received the order
const NOT_SENT = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'];

const baseUrl = () => (process.env.RECHARGKIT_BASE_URL || 'https://v2a.rechargkit.biz').replace(/\/+$/, '');
// Bills are fetched from another host than the one that takes the payment
const billBaseUrl = () => (process.env.RECHARGKIT_BILL_BASE_URL || 'https://verify.rechargkit.biz').replace(/\/+$/, '');
const isConfigured = () => Boolean(process.env.RECHARGKIT_API_TOKEN);

// RechargKit also answers successful requests with HTTP 202
const isOk = (httpStatus) => httpStatus >= 200 && httpStatus < 300;

const send = async (method, path, { params, body, timeout, base = baseUrl() }) => {
  const url = new URL(`${base}${path}`);
  Object.entries(params || {}).forEach(([key, value]) => url.searchParams.set(key, String(value)));
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.RECHARGKIT_API_TOKEN}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual', // following a redirect could send an order twice
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON: data stays null */ }
  return { httpStatus: res.status, data };
};

/** `field` holds the answer. A reply that has it is usable, whatever its error code says. */
const read = async (path, params, field, failure = 'Plans are unavailable right now. Please try again.') => {
  let reply;
  try {
    reply = await send('GET', path, { params, timeout: READ_TIMEOUT_MS });
  } catch (err) {
    logger.error(`RechargKit GET ${path} failed: ${err.cause?.code || err.name}`);
    throw Object.assign(new Error(failure), { statusCode: 502 });
  }
  const { httpStatus, data } = reply;
  if (!isOk(httpStatus) || !data || (Number(data.error) !== 0 && !data[field])) {
    logger.error(`RechargKit GET ${path}: HTTP ${httpStatus}, error ${data?.error}, ${data?.msg || 'no message'}, fields: ${Object.keys(data || {}).join(' ')}`);
    throw Object.assign(new Error(failure), { statusCode: 502 });
  }
  return data;
};

/**
 * What an order reply means for the customer's money. FAILED refunds the wallet, so it is only returned when
 * the provider says so, or rejected the request. Every unclear reply is PENDING.
 */
const interpretOrder = ({ httpStatus, data }) => {
  const details = {
    message: data?.msg ? String(data.msg).slice(0, 500) : null,
    providerOrderId: data?.orderid ? String(data.orderid).slice(0, 100) : null,
    operatorRef: data?.optransid ? String(data.optransid).slice(0, 100) : null,
    commission: Number(data?.commission) || 0,
  };
  if (httpStatus === 401 || httpStatus === 403) return { ...details, outcome: OUTCOME.FAILED };
  if (httpStatus >= 500 || !data || data.error === undefined || data.error === null || data.error === '') {
    return { ...details, outcome: OUTCOME.PENDING };
  }
  if (Number(data.error) === 0) return { ...details, outcome: STATUS_CODES[Number(data.status)] || OUTCOME.PENDING };
  // Each order has its own id and is sent once: "duplicate" means the provider already holds this order
  if (/duplicate/i.test(details.message || '')) return { ...details, outcome: OUTCOME.PENDING };
  return { ...details, outcome: OUTCOME.FAILED };
};

/** Sends an order once. Never throws and never retries: a retry could recharge twice. */
const placeOrder = async (path, body) => {
  try {
    const reply = await send('POST', path, { body, timeout: ORDER_TIMEOUT_MS });
    const result = interpretOrder(reply);
    logger.info(`RechargKit ${path} ${body.partner_request_id}: HTTP ${reply.httpStatus}, ${result.outcome}, ${result.message || 'no message'}`);
    return result;
  } catch (err) {
    const code = err.cause?.code || err.name;
    const outcome = NOT_SENT.includes(code) ? OUTCOME.FAILED : OUTCOME.PENDING;
    logger.error(`RechargKit ${path} ${body.partner_request_id}: ${code}, ${outcome}`);
    return { outcome, message: null, providerOrderId: null, operatorRef: null, commission: 0 };
  }
};

/**
 * How an order ended. Anything but a clear success or failure is PENDING: an order the provider cannot find is
 * not proof that it failed, so it must not be refunded.
 */
const checkStatus = async (requestId) => {
  const pending = { outcome: OUTCOME.PENDING };
  try {
    const { httpStatus, data } = await send('GET', '/recharge/statusCheck', { params: { partner_request_id: requestId }, timeout: READ_TIMEOUT_MS });
    if (!isOk(httpStatus) || !data || String(data.error) !== '0') {
      logger.warn(`RechargKit status ${requestId}: HTTP ${httpStatus}, ${data?.msg || 'no message'}`);
      return pending;
    }
    return interpretOrder({ httpStatus, data });
  } catch (err) {
    logger.warn(`RechargKit status ${requestId}: ${err.cause?.code || err.name}`);
    return pending;
  }
};

const fetchBalance = async () => {
  const data = await read('/recharge/balanceCheck', {}, 'wallet_amount', 'The RechargKit balance is unavailable right now');
  return { wallet_amount: Number(data.wallet_amount), dmr_wallet_amount: Number(data.dmr_wallet_amount) || 0 };
};

const BILL_REQUESTS = {
  postpaid: { path: '/recharge/postPaidBillFetch', numberField: 'mobile_no' },
  electricity: { path: '/recharge/electricityBillFetch', numberField: 'consumer_id' },
};

/** { amount, customer_name, due_date, part_payment } */
const fetchBill = async (service, operatorCode, customerNumber) => {
  const { path, numberField } = BILL_REQUESTS[service];
  const unavailable = () => Object.assign(new Error('Could not fetch the bill. Please try again.'), { statusCode: 502 });
  let reply;
  try {
    reply = await send('GET', path, {
      base: billBaseUrl(), params: { [numberField]: customerNumber, operator_code: operatorCode }, timeout: BILL_TIMEOUT_MS,
    });
  } catch (err) {
    logger.error(`RechargKit GET ${path} failed: ${err.cause?.code || err.name}`);
    throw unavailable();
  }
  const { httpStatus, data } = reply;
  if (!isOk(httpStatus) || !data || String(data.error) !== '0' || Number(data.status) !== 1) {
    logger.error(`RechargKit GET ${path}: HTTP ${httpStatus}, ${data?.msg || 'no message'}`);
    throw unavailable();
  }
  const bill = data.billAmount || {};
  // The two bill types name their fields differently
  const amount = Number(bill.billnetamount ?? bill.billAmount ?? bill.bill_Amount ?? bill.bill_amount);
  if (!(amount > 0)) throw Object.assign(new Error('There is no bill to pay for this number'), { statusCode: 404 });
  if (String(bill.acceptPayment).toLowerCase() === 'false') {
    throw Object.assign(new Error('The operator is not accepting payment for this bill'), { statusCode: 409 });
  }
  const text = (value) => (value && value !== 'NA' ? String(value) : '');
  return {
    amount, customer_name: text(bill.userName || bill.consumer_name || bill.customer_name),
    due_date: text(bill.dueDate || bill.bill_due_date), part_payment: String(bill.acceptPartPay).toLowerCase() === 'true',
  };
};

const userVars = { user_var1: '', user_var2: '', user_var3: '' };

const mobileOrder = (path) => ({ requestId, customerNumber, operatorCode, circleCode, amount }) =>
  placeOrder(path, {
    mobile_no: customerNumber, operator_code: operatorCode, amount, partner_request_id: requestId,
    circle: circleCode, recharge_type: 1, ...userVars,
  });

const rechargePrepaid = mobileOrder('/recharge/prepaid');
const payPostpaid = mobileOrder('/recharge/postpaid');

const payElectricity = ({ requestId, customerNumber, operatorCode, amount, customerEmail }) =>
  placeOrder('/recharge/billpayment', {
    p1: customerNumber, p2: '', p3: '', customer_email: customerEmail, operator_code: operatorCode, amount,
    partner_request_id: requestId, ...userVars,
  });

const rechargeDth = ({ requestId, customerNumber, operatorCode, amount }) =>
  placeOrder('/recharge/dth', {
    customer_id: customerNumber, operator_code: operatorCode, amount, partner_request_id: requestId, ...userVars,
  });

const subscribeOtt = ({ requestId, customerNumber, operatorCode, amount, customerEmail, planId }) =>
  placeOrder('/recharge/ott', {
    mobile_no: customerNumber, operator_code: operatorCode, amount, partner_request_id: requestId,
    customer_email: customerEmail, ...(planId ? { plan_id: planId } : {}), ...userVars,
  });

/** [{ category, plans: [{ amount, validity, description }] }] */
const fetchPrepaidPlans = async (operatorCode, circleCode) => {
  const data = await read('/recharge/prepaidPlanFetch', { operator_code: operatorCode, circle: circleCode }, 'planData');
  const groups = [].concat(data.planData?.plan || []);
  return groups.flatMap((group) => Object.entries(group || {})).filter(([, plans]) => Array.isArray(plans))
    .map(([category, plans]) => ({
      category,
      plans: plans.filter((p) => Number(p.amount) > 0 && Number(p.is_valid ?? 1) !== 0)
        .map((p) => ({ amount: Number(p.amount), validity: p.validity || '', description: p.description || '' })),
    }))
    .filter((group) => group.plans.length > 0);
};

const fetchOttPlans = async (operatorCode) => {
  const data = await read('/recharge/getottplan', { operator_code: operatorCode }, 'recharge_plan');
  return [].concat(data.recharge_plan || []).filter((p) => Number(p?.amount) > 0).map((p) => ({
    plan_id: String(p.plan_id ?? ''), amount: Number(p.amount),
    validity: p.duration ? `${p.duration} days` : '', description: p.description || '',
  }));
};

module.exports = {
  OUTCOME, send, isConfigured, interpretOrder, rechargePrepaid, payPostpaid, rechargeDth, payElectricity, subscribeOtt,
  fetchPrepaidPlans, fetchOttPlans, fetchBill, checkStatus, fetchBalance,
};
