/**
 * PayU payment gateway (replaces the former Razorpay / Cashfree checkout).
 *
 *  POST /api/v1/payment/payu/create-order   (auth)    → fields the browser posts to PayU
 *  POST /api/v1/payment/payu/callback       (public)  ← PayU surl / furl (browser redirect)
 *  POST /api/v1/payment/payu/webhook        (public)  ← PayU server webhook
 *  GET  /api/v1/payment/payu/status/:txnid  (auth)    → result page; re-checks PayU if still pending
 *
 * A payment is marked SUCCESS (and the wallet credited) only when:
 *   1. the reverse hash PayU sent is valid, AND
 *   2. PayU's verify_payment API says "success" for that txnid, AND
 *   3. the amount PayU confirms equals the amount we created the order for.
 * Crediting is idempotent (keyed on PayU's mihpayid), so callback + webhook
 * arriving together never credit twice.
 */
const crypto = require('crypto');
const logger = require('../../config/logger');
const { query } = require('../../config/database');
const payu = require('../../utils/helpers/payu');
const { creditWalletFromPayment } = require('../wallet/service');

const MIN_AMOUNT = 1;
const MAX_AMOUNT = 500000;
const PURPOSES = ['WALLET_TOPUP'];
const FINAL_STATUSES = ['SUCCESS', 'FAILED'];

const resolvePartnerId = async (req) => {
  let partnerId = req.partner?.id || req.user?.PartnerId || req.user?.partner_id || null;
  if (!partnerId && req.user?.id) {
    const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
    if (p) partnerId = p.id;
  }
  return partnerId;
};

const callbackBaseUrl = (req) => {
  const fromEnv = String(process.env.PAYU_CALLBACK_BASE_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  return `${req.protocol}://${req.get('host')}`;
};

const frontendUrl = () => String(process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/+$/, '');

const newTxnId = () => `GKP${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

const mapPayuStatus = (s) => {
  const v = String(s || '').toLowerCase();
  if (v === 'success') return 'SUCCESS';
  if (['failure', 'failed', 'dropped', 'bounced', 'usercancelled', 'cancelled'].includes(v)) return 'FAILED';
  return 'PENDING';
};

const publicRow = (row) => row && ({
  txnid: row.txnid,
  status: row.status,
  amount: Number(row.amount),
  purpose: row.purpose,
  productinfo: row.productinfo,
  payment_mode: row.payment_mode,
  mihpayid: row.mihpayid,
  bank_ref_num: row.bank_ref_num,
  error_message: row.status === 'FAILED' ? row.error_message : null,
  credited: row.credited,
  created_at: row.created_at,
  updated_at: row.updated_at
});

/**
 * Confirm a transaction with PayU (server-to-server) and apply the result.
 * Safe to call any number of times for the same txnid.
 */
const reconcileTransaction = async (txnid, source) => {
  const { rows: [row] } = await query(`SELECT * FROM payu_transactions WHERE txnid = $1`, [txnid]);
  if (!row) return { row: null, reason: 'unknown_txnid' };
  if (row.status === 'SUCCESS' && row.credited) return { row };

  const v = await payu.verifyPayment(txnid);
  if (!v.found) {
    // Customer closed the PayU page before paying: leave it pending/initiated.
    return { row };
  }

  let status = mapPayuStatus(v.status);
  let errorMessage = v.error_message || null;

  if (status === 'SUCCESS' && payu.formatAmount(v.amount) !== payu.formatAmount(row.amount)) {
    logger.error(`[PAYU] Amount mismatch for ${txnid}: PayU ${v.amount} vs order ${row.amount}. Not credited.`);
    status = 'PENDING';
    errorMessage = `Amount mismatch (PayU ${v.amount}, order ${row.amount}) — needs manual review`;
  }

  // Never move a final status backwards.
  if (FINAL_STATUSES.includes(row.status) && row.status !== status) {
    logger.warn(`[PAYU] ${txnid} already ${row.status}; PayU now reports ${v.status}. Keeping ${row.status}.`);
    return { row };
  }

  const { rows: [updated] } = await query(
    `UPDATE payu_transactions
        SET status = $2, mihpayid = COALESCE($3, mihpayid), payment_mode = COALESCE($4, payment_mode),
            bank_ref_num = COALESCE($5, bank_ref_num), error_message = $6, raw_response = $7,
            last_source = $8, updated_at = NOW()
      WHERE txnid = $1
      RETURNING *`,
    [txnid, status, v.mihpayid, v.mode, v.bank_ref_num, errorMessage, JSON.stringify(v.raw || {}), source]
  );

  if (status === 'SUCCESS' && !updated.credited) {
    if (updated.purpose === 'WALLET_TOPUP' && updated.partner_id) {
      await creditWalletFromPayment(
        updated.partner_id,
        Number(updated.amount),
        `payu_${v.mihpayid || txnid}`,
        txnid,
        updated.user_id || null,
        'PayU'
      );
    }
    const { rows: [credited] } = await query(
      `UPDATE payu_transactions SET credited = TRUE, credited_at = COALESCE(credited_at, NOW()), updated_at = NOW()
        WHERE txnid = $1 RETURNING *`,
      [txnid]
    );
    logger.info(`[PAYU] ${txnid} SUCCESS ₹${updated.amount} (mihpayid ${v.mihpayid}) via ${source}`);
    return { row: credited };
  }

  return { row: updated };
};

/**
 * POST /payment/payu/create-order
 * Body: { amount, purpose? }
 */
const createPayuOrder = async (req, res) => {
  try {
    if (!payu.isConfigured()) {
      return res.status(503).json({ success: false, message: 'Online payment is not available right now. Please try again later.' });
    }

    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
      return res.status(400).json({ success: false, message: `Amount must be between ₹${MIN_AMOUNT} and ₹${MAX_AMOUNT.toLocaleString('en-IN')}.` });
    }
    const roundedAmount = Math.round(amount * 100) / 100;

    const purpose = String(req.body?.purpose || 'WALLET_TOPUP').toUpperCase();
    if (!PURPOSES.includes(purpose)) {
      return res.status(400).json({ success: false, message: 'Unsupported payment purpose.' });
    }

    const partnerId = await resolvePartnerId(req);
    if (purpose === 'WALLET_TOPUP' && !partnerId) {
      return res.status(400).json({ success: false, message: 'Wallet top-up is available for partner accounts only.' });
    }

    const { rows: [u] } = await query(
      `SELECT full_name, email, mobile FROM users WHERE id = $1`,
      [req.user.id]
    ).catch(() => ({ rows: [] }));
    const firstname = u?.full_name || req.user?.full_name || req.user?.name || 'Customer';
    const email = u?.email || req.user?.email || '';
    const phone = u?.mobile || req.user?.mobile || '';
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Please add a valid email address to your profile before paying online.' });
    }

    const txnid = newTxnId();
    const productinfo = purpose === 'WALLET_TOPUP' ? 'GharKaPaisa Wallet Topup' : 'GharKaPaisa Payment';
    const callbackUrl = `${callbackBaseUrl(req)}/api/v1/payment/payu/callback`;

    const { action, fields } = payu.buildPaymentRequest({
      txnid,
      amount: roundedAmount,
      productinfo,
      firstname,
      email,
      phone,
      surl: callbackUrl,
      furl: callbackUrl,
      udf: { udf1: purpose, udf2: partnerId || '' }
    });

    await query(
      `INSERT INTO payu_transactions (txnid, user_id, partner_id, purpose, amount, productinfo, firstname, email, phone, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'INITIATED')`,
      [txnid, req.user.id, partnerId, purpose, fields.amount, fields.productinfo, fields.firstname, fields.email, fields.phone]
    );

    logger.info(`[PAYU] Order ${txnid} created: ₹${fields.amount} ${purpose} user ${req.user.id}`);
    return res.json({ success: true, txnid, amount: Number(fields.amount), action, fields, mode: payu.getMode() });
  } catch (err) {
    logger.error('[PAYU] create-order error:', err);
    return res.status(500).json({ success: false, message: 'Could not start the payment. Please try again.' });
  }
};

/**
 * POST /payment/payu/callback — PayU redirects the customer's browser here
 * (both surl and furl). We verify, apply, then send the browser to the
 * frontend result page.
 */
const payuCallback = async (req, res) => {
  const p = req.body || {};
  const txnid = String(p.txnid || '').trim();
  const target = (status) => `${frontendUrl()}/payment/status?txnid=${encodeURIComponent(txnid)}${status ? `&status=${status}` : ''}`;
  try {
    if (!txnid || !payu.verifyResponseHash(p)) {
      logger.warn(`[PAYU] Callback with invalid hash or missing txnid (txnid=${txnid || '-'})`);
      return res.redirect(303, target('invalid'));
    }
    const { row } = await reconcileTransaction(txnid, 'callback');
    return res.redirect(303, target(row ? row.status.toLowerCase() : 'unknown'));
  } catch (err) {
    logger.error(`[PAYU] Callback error for ${txnid}:`, err);
    // The status page re-checks with PayU, so the customer still sees the right result.
    return res.redirect(303, target('pending'));
  }
};

/**
 * POST /payment/payu/webhook — PayU server-to-server notification
 * (configure in PayU Dashboard → Webhooks, for payment success & failure).
 */
const payuWebhook = async (req, res) => {
  const p = req.body || {};
  const txnid = String(p.txnid || '').trim();
  try {
    if (!txnid || !payu.verifyResponseHash(p)) {
      logger.warn(`[PAYU] Webhook with invalid hash or missing txnid (txnid=${txnid || '-'})`);
      return res.status(400).json({ success: false, message: 'Invalid hash' });
    }
    const { row } = await reconcileTransaction(txnid, 'webhook');
    return res.status(200).json({ success: true, status: row?.status || 'UNKNOWN' });
  } catch (err) {
    logger.error(`[PAYU] Webhook error for ${txnid}:`, err);
    // Non-2xx so PayU retries.
    return res.status(500).json({ success: false });
  }
};

/**
 * GET /payment/payu/status/:txnid — owner (or admin) only.
 */
const getPayuStatus = async (req, res) => {
  try {
    const txnid = String(req.params.txnid || '').trim();
    const { rows: [row] } = await query(`SELECT * FROM payu_transactions WHERE txnid = $1`, [txnid]);
    const role = String(req.user?.role || '').toUpperCase();
    const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(role);
    if (!row || (!isAdmin && String(row.user_id) !== String(req.user.id))) {
      return res.status(404).json({ success: false, message: 'Payment not found.' });
    }
    let current = row;
    if (!FINAL_STATUSES.includes(row.status) || (row.status === 'SUCCESS' && !row.credited)) {
      try {
        const r = await reconcileTransaction(txnid, 'status_check');
        current = r.row || row;
      } catch (e) {
        logger.warn(`[PAYU] Status re-check failed for ${txnid}: ${e.message}`);
      }
    }
    return res.json({ success: true, data: publicRow(current) });
  } catch (err) {
    logger.error('[PAYU] status error:', err);
    return res.status(500).json({ success: false, message: 'Could not load the payment status.' });
  }
};

module.exports = {
  createPayuOrder,
  payuCallback,
  payuWebhook,
  getPayuStatus,
  reconcileTransaction
};
