/**
 * PayU (India) hosted checkout helper.
 *
 * Flow: our server builds the payment fields + SHA-512 request hash, the
 * browser POSTs them to PayU, PayU POSTs the result back to our callback
 * (surl/furl) and webhook. A result is trusted only when its reverse hash is
 * valid AND PayU's server-to-server `verify_payment` API confirms it.
 *
 * Environment:
 *   PAYU_MODE=live|test            (default live)
 *   PAYU_MERCHANT_KEY              Merchant Key   (Dashboard → Developers → API Keys)
 *   PAYU_MERCHANT_SALT             Merchant Salt  (the "Salt" / salt token)
 *   PAYU_CLIENT_ID / PAYU_CLIENT_SECRET  OAuth app credentials, for PayU's OAuth
 *                                  APIs (refunds, settlements). Not needed for checkout.
 *   PAYU_CALLBACK_BASE_URL         Public https URL of this API, e.g. https://api.example.com
 */
const crypto = require('crypto');
const logger = require('../../config/logger');

const ENDPOINTS = {
  live: {
    payment: 'https://secure.payu.in/_payment',
    postservice: 'https://info.payu.in/merchant/postservice?form=2'
  },
  test: {
    payment: 'https://test.payu.in/_payment',
    postservice: 'https://test.payu.in/merchant/postservice?form=2'
  }
};

const getConfig = () => {
  const mode = String(process.env.PAYU_MODE || 'live').trim().toLowerCase() === 'test' ? 'test' : 'live';
  const key = String(process.env.PAYU_MERCHANT_KEY || '').trim();
  const salt = String(process.env.PAYU_MERCHANT_SALT || '').trim();
  if (!key || !salt) {
    throw new Error('PayU is not configured. Set PAYU_MERCHANT_KEY and PAYU_MERCHANT_SALT in the server environment.');
  }
  return { mode, key, salt, ...ENDPOINTS[mode] };
};

const sha512 = (s) => crypto.createHash('sha512').update(s, 'utf8').digest('hex');

const safeEqualHex = (a, b) => {
  const x = Buffer.from(String(a || '').trim().toLowerCase(), 'utf8');
  const y = Buffer.from(String(b || '').trim().toLowerCase(), 'utf8');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

/** PayU requires the exact same amount string in the form and the hash. */
const formatAmount = (amount) => Number(amount).toFixed(2);

/** Keep signed free-text fields to characters no middleware will rewrite. */
const cleanText = (s, max = 100) => String(s || '').replace(/[^A-Za-z0-9 .,_-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const UDF_KEYS = ['udf1', 'udf2', 'udf3', 'udf4', 'udf5'];

/**
 * Request hash: sha512(key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||SALT)
 */
const requestHash = (f, { key, salt }) => sha512([
  key, f.txnid, f.amount, f.productinfo, f.firstname, f.email,
  ...UDF_KEYS.map((k) => f[k] || ''),
  '', '', '', '', '',
  salt
].join('|'));

/**
 * Build the fields the browser posts to PayU.
 */
const buildPaymentRequest = ({ txnid, amount, productinfo, firstname, email, phone, surl, furl, udf = {} }) => {
  const cfg = getConfig();
  const fields = {
    key: cfg.key,
    txnid,
    amount: formatAmount(amount),
    productinfo: cleanText(productinfo, 100) || 'GharKaPaisa Payment',
    firstname: cleanText(firstname, 60) || 'Customer',
    email: String(email || '').trim(),
    phone: String(phone || '').replace(/\D/g, '').slice(-10),
    surl,
    furl
  };
  UDF_KEYS.forEach((k) => { fields[k] = udf[k] ? String(udf[k]) : ''; });
  fields.hash = requestHash(fields, cfg);
  return { action: cfg.payment, fields };
};

/**
 * Reverse (response) hash:
 * [additionalCharges|]SALT|status||||||udf5|udf4|udf3|udf2|udf1|email|firstname|productinfo|amount|txnid|key
 */
const verifyResponseHash = (p) => {
  const cfg = getConfig();
  if (!p || !p.hash || !p.txnid) return false;
  if (p.key && p.key !== cfg.key) return false;
  const parts = [
    cfg.salt, p.status || '',
    '', '', '', '', '',
    p.udf5 || '', p.udf4 || '', p.udf3 || '', p.udf2 || '', p.udf1 || '',
    p.email || '', p.firstname || '', p.productinfo || '', p.amount || '', p.txnid, cfg.key
  ];
  if (p.additionalCharges) parts.unshift(p.additionalCharges);
  return safeEqualHex(sha512(parts.join('|')), p.hash);
};

/**
 * Server-to-server status check (authoritative).
 * Returns { found, status: 'success'|'failure'|'pending'|..., amount, mihpayid, mode, bank_ref_num, error_message, raw }.
 */
const verifyPayment = async (txnid) => {
  const cfg = getConfig();
  const command = 'verify_payment';
  const body = new URLSearchParams({
    key: cfg.key,
    command,
    var1: txnid,
    hash: sha512(`${cfg.key}|${command}|${txnid}|${cfg.salt}`)
  });
  const resp = await fetch(cfg.postservice, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
    signal: AbortSignal.timeout(20000)
  });
  if (!resp.ok) throw new Error(`PayU verify_payment HTTP ${resp.status}`);
  const parsed = JSON.parse(await resp.text());
  const t = parsed?.transaction_details?.[txnid];
  if (!t || String(t.status || '').toLowerCase() === 'not found') {
    return { found: false, status: 'not_found', raw: parsed };
  }
  return {
    found: true,
    status: String(t.status || '').toLowerCase(),
    unmapped_status: t.unmappedstatus || null,
    amount: t.amt ?? t.transaction_amount ?? null,
    mihpayid: t.mihpayid ? String(t.mihpayid) : null,
    mode: t.mode || null,
    bank_ref_num: t.bank_ref_num || null,
    error_message: t.error_Message || t.field9 || null,
    raw: t
  };
};

const isConfigured = () => {
  try { getConfig(); return true; } catch (_) { return false; }
};

const getMode = () => (String(process.env.PAYU_MODE || 'live').trim().toLowerCase() === 'test' ? 'test' : 'live');

module.exports = {
  buildPaymentRequest,
  verifyResponseHash,
  verifyPayment,
  formatAmount,
  isConfigured,
  getMode,
  // exported for tests
  _requestHash: requestHash,
  _sha512: sha512
};

if (!isConfigured()) {
  logger.warn('[PAYU] PAYU_MERCHANT_KEY / PAYU_MERCHANT_SALT not set — PayU checkout is disabled until configured.');
}
