const { success, error } = require('../../utils/response/response');
const { logAction } = require('../admin/audit.service.js');
const provider = require('./rechargkit.client');
const { OPERATORS, CIRCLES, findOperator, findCircle, isServiceReady } = require('./catalog');
const service = require('./service');

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const STATUSES = Object.values(provider.OUTCOME);

// Expected refusals carry a statusCode; everything else goes to the global error handler
const handle = (work) => async (req, res, next) => {
  try {
    await work(req, res);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const paging = ({ page, limit }) => ({
  page: Math.max(parseInt(page, 10) || 1, 1),
  limit: Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100),
});

const requireWalletOwner = (req, res, next) => {
  if (!req.partner?.id) return error(res, 'Your wallet opens when your first incentive or commission is released. You can use this service then.', 403);
  next();
};

const requireKyc = (req, res, next) => {
  if (String(req.partner.kyc_status || '').toLowerCase() !== 'approved') {
    return error(res, 'Complete your KYC before making a recharge', 403);
  }
  next();
};

const getConfig = handle(async (req, res) => success(res, {
  services: Object.fromEntries(Object.keys(OPERATORS).map((id) => [id, {
    available: provider.isConfigured() && isServiceReady(id),
    operators: OPERATORS[id],
  }])),
  circles: CIRCLES,
}));

const getPrepaidPlans = handle(async (req, res) => {
  const operator = findOperator('prepaid', req.query.operator_code);
  const circle = findCircle(req.query.circle);
  if (!operator || !circle) return error(res, 'Select a valid operator and circle');
  if (!provider.isConfigured()) return error(res, 'Mobile recharge is not available yet', 503);
  return success(res, await provider.fetchPrepaidPlans(operator.code, circle.code));
});

const getOttPlans = handle(async (req, res) => {
  const operator = findOperator('ott', req.query.operator_code);
  if (!operator) return error(res, 'Select a valid operator');
  if (!provider.isConfigured()) return error(res, 'OTT subscription is not available yet', 503);
  return success(res, await provider.fetchOttPlans(operator.code));
});

const getBill = handle(async (req, res) => success(res, await service.fetchBill(req.params.service, {
  operator_code: req.query.operator_code, customer_number: req.query.customer_number,
})));

const getBalance = handle(async (req, res) => {
  if (!provider.isConfigured()) return error(res, 'RECHARGKIT_API_TOKEN is not set', 503);
  return success(res, await provider.fetchBalance());
});

/** Called by RechargKit when a PENDING order ends. */
const callback = handle(async (req, res) => {
  let data = req.body;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { data = {}; }
  }
  await service.handleCallback(data?.pid || req.query.pid);
  return success(res, {}, 'Received');
});

const createRecharge = handle(async (req, res) => {
  const txn = await service.createRecharge({
    partnerId: req.partner.id, userId: req.user.id, service: req.params.service, body: req.body || {},
  });
  const messages = {
    SUCCESS: 'Payment successful',
    PENDING: 'Payment is being processed',
    FAILED: 'Payment failed. The amount is back in your wallet.',
  };
  return success(res, txn, messages[txn.status]);
});

const listMine = handle(async (req, res) =>
  success(res, await service.listTransactions({ partnerId: req.partner.id, ...paging(req.query) })));

const listAll = handle(async (req, res) => {
  const status = STATUSES.includes(req.query.status) ? req.query.status : null;
  const id = Object.hasOwn(OPERATORS, String(req.query.service)) ? req.query.service : null;
  const found = await service.listTransactions({ status, service: id, ...paging(req.query) });
  // What the provider pays us is for the Super Admin only
  if (String(req.user.role).toUpperCase() === 'ADMIN') found.transactions.forEach((txn) => { delete txn.provider_commission; });
  return success(res, found);
});

/** An admin confirms, from the RechargKit panel, how a PENDING order ended. */
const resolve = handle(async (req, res) => {
  const { status, operator_ref: operatorRef } = req.body || {};
  if (!UUID.test(req.params.id)) return error(res, 'Invalid transaction');
  if (!['SUCCESS', 'FAILED'].includes(status)) return error(res, 'status must be SUCCESS or FAILED');
  const txn = await service.settle(req.params.id, {
    outcome: status, operatorRef: operatorRef ? String(operatorRef).slice(0, 100) : null,
  }, req.user.id);
  if (!txn) return error(res, 'This recharge is not pending', 409);
  await logAction(req, 'RESOLVE_RECHARGE', txn.id, { status, amount: txn.amount, operator_ref: operatorRef || null });
  return success(res, txn, status === 'FAILED' ? 'Marked as failed and refunded' : 'Marked as successful');
});

module.exports = {
  requireWalletOwner, requireKyc, getConfig, getPrepaidPlans, getOttPlans, getBill, getBalance, callback,
  createRecharge, listMine, listAll, resolve,
};
