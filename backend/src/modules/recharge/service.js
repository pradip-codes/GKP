const crypto = require('crypto');
const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');
const { ensureWallet, syncWalletBalance, syncTransactionTable } = require('../wallet/service');
const provider = require('./rechargkit.client');
const { SERVICE_LABELS, CIRCLE_SERVICES, BILL_SERVICES, findOperator, findCircle, isServiceReady } = require('./catalog');

const { OUTCOME } = provider;
const MAX_AMOUNT = Number(process.env.RECHARGE_MAX_AMOUNT || 10000);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PUBLIC_COLUMNS = `id, service, operator_name, circle_name, customer_number, amount, status, request_id,
  provider_order_id, operator_ref, message, created_at, updated_at`;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const inTransaction = async (work) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
};

// Our own account problems with the provider are not for partners to read
const publicMessage = (message) =>
  (/balance|\bfunds?\b|token|unauthori[sz]ed|\bip\b/i.test(message || '') ? 'The service is temporarily unavailable' : message);

/** The operator and customer number of a request, once the service is known to be available. */
const parseCustomer = (service, body) => {
  if (!SERVICE_LABELS[service]) throw fail('Unknown recharge service', 404);
  if (!provider.isConfigured() || !isServiceReady(service)) {
    throw fail(`${SERVICE_LABELS[service]} is not available yet`, 503);
  }
  const operator = findOperator(service, body.operator_code);
  if (!operator) throw fail('Select a valid operator');

  const customerNumber = String(body.customer_number || '').trim();
  if (service === 'dth') {
    if (!/^\d{6,20}$/.test(customerNumber)) throw fail('Enter a valid DTH customer ID');
  } else if (service === 'electricity') {
    if (!/^\d{4,20}$/.test(customerNumber)) throw fail('Enter a valid consumer number');
  } else if (!/^[6-9]\d{9}$/.test(customerNumber)) {
    throw fail('Enter a valid 10-digit mobile number');
  }

  return { operator, customerNumber };
};

const fetchBill = async (service, body) => {
  if (!BILL_SERVICES.includes(service)) throw fail('This service has no bill', 404);
  const { operator, customerNumber } = parseCustomer(service, body);
  return provider.fetchBill(service, operator.code, customerNumber);
};

/** Checks the request and returns the order it describes. */
const parseOrder = (service, body) => {
  const { operator, customerNumber } = parseCustomer(service, body);

  const amountText = String(body.amount ?? '').trim();
  const amount = Number(amountText);
  if (!/^\d+(\.\d{1,2})?$/.test(amountText) || amount < 1) throw fail('Enter a valid amount');
  if (amount > MAX_AMOUNT) throw fail(`The maximum amount is ₹${MAX_AMOUNT}`);

  const idempotencyKey = String(body.idempotency_key || '').trim();
  if (!/^[\w-]{16,64}$/.test(idempotencyKey)) throw fail('idempotency_key is required');

  const order = {
    service, operatorCode: operator.code, operatorName: operator.name, customerNumber, amount, idempotencyKey,
    circleCode: null, circleName: null, customerEmail: null, planId: null,
  };
  if (CIRCLE_SERVICES.includes(service)) {
    const circle = findCircle(body.circle);
    if (!circle) throw fail('Select a valid circle');
    order.circleCode = circle.code;
    order.circleName = circle.name;
  }
  if (service === 'ott' || service === 'electricity') {
    order.customerEmail = String(body.customer_email || '').trim();
    if (order.customerEmail.length > 150 || !EMAIL.test(order.customerEmail)) throw fail('Enter a valid customer email');
    order.planId = service === 'ott' && body.plan_id ? String(body.plan_id).slice(0, 50) : null;
  }
  return order;
};

const postLedger = async (client, { partnerId, type, credit = 0, debit = 0, reference, description, userId, before }) => {
  const { rows: [wallet] } = await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1`, [partnerId]);
  const { rows: [entry] } = await client.query(
    `INSERT INTO wallet_ledger (wallet_id, partner_id, transaction_type, credit, debit, balance_after_transaction,
       description, reference_number, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'completed', $9) RETURNING id`,
    [wallet.id, partnerId, type, credit, debit, before + credit - debit, description, reference, userId]
  );
  await syncTransactionTable(client, entry.id, wallet.id, partnerId, null, type, credit || debit, before,
    before + credit - debit, 'completed', description, 'recharge', reference, userId);
  await syncWalletBalance(partnerId, client);
  return entry.id;
};

/** Saves the order and takes the money, together. A repeated request returns the order it already made. */
const reserve = (partnerId, userId, order) => inTransaction(async (client) => {
  await ensureWallet(partnerId, client);
  // Locks the wallet and recalculates it from the ledger, so the check below uses the real balance
  const before = Number((await syncWalletBalance(partnerId, client)).availableBalance);

  const { rows: [existing] } = await client.query(
    `SELECT * FROM recharge_transactions WHERE partner_id = $1 AND idempotency_key = $2`,
    [partnerId, order.idempotencyKey]
  );
  if (existing) {
    if (existing.service !== order.service || existing.customer_number !== order.customerNumber
      || Number(existing.amount) !== order.amount || existing.operator_code !== order.operatorCode) {
      throw fail('This request was already used for another recharge', 409);
    }
    return { txn: existing, isNew: false };
  }

  const { rows: [open] } = await client.query(
    `SELECT id FROM recharge_transactions
      WHERE partner_id = $1 AND service = $2 AND customer_number = $3 AND amount = $4 AND status = 'PENDING' LIMIT 1`,
    [partnerId, order.service, order.customerNumber, order.amount]
  );
  if (open) throw fail('The same recharge is still being processed. Check its status before trying again.', 409);
  if (before < order.amount) throw fail(`Insufficient wallet balance. Available: ₹${before.toFixed(2)}`);

  const requestId = `GKP${crypto.randomBytes(10).toString('hex')}`;
  const ledgerId = await postLedger(client, {
    partnerId, type: 'RECHARGE', debit: order.amount, reference: requestId, userId, before,
    description: `${SERVICE_LABELS[order.service]} - ${order.operatorName} - ${order.customerNumber}`,
  });
  const { rows: [txn] } = await client.query(
    `INSERT INTO recharge_transactions (partner_id, user_id, service, operator_code, operator_name, circle_code,
       circle_name, customer_number, customer_email, plan_id, amount, request_id, idempotency_key, debit_ledger_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
    [partnerId, userId, order.service, order.operatorCode, order.operatorName, order.circleCode, order.circleName,
      order.customerNumber, order.customerEmail, order.planId, order.amount, requestId, order.idempotencyKey, ledgerId]
  );
  return { txn, isNew: true };
});

/**
 * Records the result of an order. FAILED returns the money, in the same transaction. Only a PENDING order can
 * change, so an order is never refunded twice. Returns null when it was already settled.
 */
const settle = (txnId, result, resolvedBy = null) => inTransaction(async (client) => {
  const { rows: [txn] } = await client.query(
    `SELECT * FROM recharge_transactions WHERE id = $1 AND status = 'PENDING' FOR UPDATE`, [txnId]
  );
  if (!txn) return null;
  let refundLedgerId = null;
  if (result.outcome === OUTCOME.FAILED) {
    const before = Number((await syncWalletBalance(txn.partner_id, client)).availableBalance);
    refundLedgerId = await postLedger(client, {
      // REVERSAL is the wallet's type for returned money: it does not count as earnings
      partnerId: txn.partner_id, type: 'REVERSAL', credit: Number(txn.amount), reference: txn.request_id,
      userId: resolvedBy, before, description: `Refund: ${SERVICE_LABELS[txn.service]} - ${txn.customer_number}`,
    });
  }
  const { rows: [updated] } = await client.query(
    `UPDATE recharge_transactions SET status = $2, message = COALESCE($3, message),
       provider_order_id = COALESCE($4, provider_order_id), operator_ref = COALESCE($5, operator_ref),
       provider_commission = $6, refund_ledger_id = $7, resolved_by = $8, updated_at = NOW()
     WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
    [txnId, result.outcome, publicMessage(result.message) || null, result.providerOrderId || null, result.operatorRef || null,
      result.commission || Number(txn.provider_commission) || 0, refundLedgerId, resolvedBy]
  );
  return updated;
});

const getById = async (id) => {
  const { rows: [txn] } = await query(`SELECT ${PUBLIC_COLUMNS} FROM recharge_transactions WHERE id = $1`, [id]);
  return txn;
};

const SEND = {
  prepaid: provider.rechargePrepaid, postpaid: provider.payPostpaid, dth: provider.rechargeDth,
  electricity: provider.payElectricity, ott: provider.subscribeOtt,
};

const createRecharge = async ({ partnerId, userId, service, body }) => {
  const order = parseOrder(service, body);
  const { txn, isNew } = await reserve(partnerId, userId, order);
  if (!isNew) return getById(txn.id);

  const result = await SEND[service]({ ...order, requestId: txn.request_id });
  try {
    const settled = await settle(txn.id, result);
    if (!settled) logger.error(`Recharge ${txn.request_id} was settled before the provider replied ${result.outcome}`);
  } catch (err) {
    // The provider has the order: leave it PENDING for an admin instead of reporting a failure
    logger.error(`Recharge ${txn.request_id}: could not save outcome ${result.outcome}: ${err.message}`);
  }
  return getById(txn.id);
};

/** Asks the provider how a PENDING order ended and records it. */
const refreshPending = async ({ id, request_id: requestId, provider_order_id: orderId }) => {
  await query(`UPDATE recharge_transactions SET last_checked_at = NOW() WHERE id = $1`, [id]);
  const result = await provider.checkStatus(requestId);
  if (result.outcome === OUTCOME.PENDING) return null;
  if (orderId && result.providerOrderId && orderId !== result.providerOrderId) {
    logger.error(`Recharge ${requestId}: status reply is for order ${result.providerOrderId}, expected ${orderId}`);
    return null;
  }
  const settled = await settle(id, result);
  if (settled) logger.info(`Recharge ${requestId} settled by status check: ${result.outcome}`);
  return settled;
};

/**
 * The documented callback has no signature, so anyone could send one. It is only a hint: the result always
 * comes from our own status check.
 */
const handleCallback = async (requestId) => {
  if (!provider.isConfigured() || !/^GKP[0-9a-f]{20}$/.test(String(requestId || ''))) return;
  const { rows: [txn] } = await query(
    `SELECT id, request_id, provider_order_id FROM recharge_transactions WHERE request_id = $1 AND status = 'PENDING'`, [requestId]
  );
  if (txn) await refreshPending(txn);
};

let checking = false;
/** Scheduled job. Orders older than a day are checked hourly instead of on every run. */
const processPendingRecharges = async () => {
  if (checking || !provider.isConfigured()) return;
  checking = true;
  try {
    // Two minutes leaves the original request time to finish
    const { rows } = await query(
      `SELECT id, request_id, provider_order_id FROM recharge_transactions
        WHERE status = 'PENDING' AND created_at < NOW() - INTERVAL '2 minutes'
          AND (last_checked_at IS NULL OR created_at > NOW() - INTERVAL '1 day' OR last_checked_at < NOW() - INTERVAL '1 hour')
        ORDER BY last_checked_at NULLS FIRST LIMIT 20`
    );
    for (const txn of rows) {
      try {
        await refreshPending(txn);
      } catch (err) {
        logger.error(`Recharge ${txn.request_id}: status check failed: ${err.message}`);
      }
    }
  } finally {
    checking = false;
  }
};

const listTransactions = async ({ partnerId = null, status = null, service = null, page = 1, limit = 20 }) => {
  const { rows } = await query(
    `SELECT ${PUBLIC_COLUMNS}${partnerId ? '' : `, partner_id, provider_commission,
       (SELECT TRIM(CONCAT(p.first_name, ' ', p.last_name)) FROM partner_profiles p WHERE p.id = recharge_transactions.partner_id) AS owner_name,
       (SELECT p.partner_code FROM partner_profiles p WHERE p.id = recharge_transactions.partner_id) AS owner_code`}, COUNT(*) OVER()::int AS total
       FROM recharge_transactions
      WHERE ($1::uuid IS NULL OR partner_id = $1::uuid) AND ($2::text IS NULL OR status = $2::text)
        AND ($5::text IS NULL OR service = $5::text)
      ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
    [partnerId, status, limit, (page - 1) * limit, service]
  );
  return { transactions: rows.map(({ total, ...txn }) => txn), page, limit, total: rows[0]?.total || 0 };
};

module.exports = { inTransaction, postLedger, fail, createRecharge, fetchBill, settle, handleCallback, processPendingRecharges, listTransactions };
