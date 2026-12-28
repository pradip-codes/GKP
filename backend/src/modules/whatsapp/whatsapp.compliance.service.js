const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Who may be messaged and about what: the Super Admin's category switches (Message Policy)
 * and the recipients' opt-outs (Consents). Every send goes through assertSendAllowed.
 */

function httpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

const POLICY_SCOPE = {
  'KYC / Application': 'KYC and Quick Decision templates',
  'Application Status': 'Application and automatic lead confirmation templates',
  'Payment & Wallet': 'Commission, incentive and withdrawal templates',
  'Document Required': 'Document request and document sharing templates',
  'Approval / Decline': 'Final status templates',
  Marketing: 'Marketing templates',
  'Product Promotion': 'Lead follow-up templates',
  'Staff Communication': 'Every message to staff, including broadcast reports'
};
const MARKETING_POLICIES = ['Marketing', 'Product Promotion'];

function getPolicyCategory(template, { recipientType, systemTriggered } = {}) {
  const category = String(template.template_category || '').toLowerCase();
  if (category === 'payment') return 'Payment & Wallet'; // one switch for partners and employees
  if (['STAFF', 'EMPLOYEE'].includes(recipientType)) return 'Staff Communication';
  if (String(template.template_name).includes('document')) return 'Document Required';
  if (category === 'lead') return systemTriggered ? 'Application Status' : 'Product Promotion';
  return {
    kyc: 'KYC / Application',
    qd: 'KYC / Application',
    final_status: 'Approval / Decline',
    marketing: 'Marketing',
    application: 'Application Status',
    utility: 'Application Status'
  }[category] || null;
}

const lastTenDigits = (mobile) => String(mobile || '').replace(/\D/g, '').slice(-10);
const SAME_MOBILE = `RIGHT(regexp_replace(mobile, '\\D', '', 'g'), 10) = $1`;

async function assertSendAllowed(template, { recipientMobile, recipientType, systemTriggered }) {
  const policy = getPolicyCategory(template, { recipientType, systemTriggered });
  if (policy) {
    const { rows } = await query(`SELECT 1 FROM whatsapp_message_policies WHERE category = $1 AND is_enabled = FALSE`, [policy]);
    if (rows.length) throw httpError(`"${policy}" messages are switched off in Sender & Policy.`, 403);
  }
  if (policy === 'Staff Communication') return;

  const { rows } = await query(
    `SELECT 1 FROM whatsapp_consents
     WHERE ${SAME_MOBILE}
       AND (utility_opt_in = FALSE OR opted_out_at IS NOT NULL OR ($2::boolean AND marketing_opt_in = FALSE))
     LIMIT 1`,
    [lastTenDigits(recipientMobile), MARKETING_POLICIES.includes(policy)]
  );
  if (rows.length) throw httpError('This recipient has opted out of these WhatsApp messages.', 403);
}

async function listPolicies() {
  const { rows } = await query(`SELECT * FROM whatsapp_message_policies ORDER BY category ASC`);
  return rows.map(row => ({ ...row, applies_to: POLICY_SCOPE[row.category] || '' }));
}

async function updatePolicy({ category, is_enabled }) {
  if (typeof is_enabled !== 'boolean') throw httpError('is_enabled must be true or false');
  const { rows } = await query(
    `UPDATE whatsapp_message_policies SET is_enabled = $2, updated_at = NOW() WHERE category = $1 RETURNING *`,
    [category, is_enabled]
  );
  if (!rows.length) throw httpError('Message policy not found', 404);
  return { ...rows[0], applies_to: POLICY_SCOPE[category] || '' };
}

async function listConsents(search = '') {
  const { rows } = await query(`
    SELECT c.*, cust.full_name AS customer_name, cust.email AS customer_email
    FROM whatsapp_consents c
    LEFT JOIN customers cust ON cust.id = c.customer_id
    WHERE $1 = '' OR c.mobile ILIKE '%' || $1 || '%' OR cust.full_name ILIKE '%' || $1 || '%'
    ORDER BY c.updated_at DESC
    LIMIT 100
  `, [String(search).trim()]);
  return rows;
}

async function saveConsent({ mobile, marketing, utility, source }) {
  const digits = lastTenDigits(mobile);
  if (!/^[6-9]\d{9}$/.test(digits)) throw httpError('Enter a valid 10-digit Indian mobile number.');
  if (typeof marketing !== 'boolean' || typeof utility !== 'boolean') throw httpError('Choose both consent values.');
  const params = [digits, marketing, utility, source];
  const updated = await query(`
    UPDATE whatsapp_consents
    SET marketing_opt_in = $2::boolean, product_offer_opt_in = $2::boolean, utility_opt_in = $3::boolean, consent_source = $4,
        consent_at = NOW(), opted_out_at = CASE WHEN $2::boolean OR $3::boolean THEN NULL ELSE NOW() END, updated_at = NOW()
    WHERE ${SAME_MOBILE}
    RETURNING *
  `, params);
  if (updated.rows.length) return updated.rows[0];
  const { rows } = await query(`
    INSERT INTO whatsapp_consents (customer_id, mobile, marketing_opt_in, product_offer_opt_in, utility_opt_in, consent_source, opted_out_at)
    VALUES ((SELECT id FROM customers WHERE ${SAME_MOBILE} ORDER BY created_at DESC LIMIT 1), $1, $2::boolean, $2::boolean, $3::boolean, $4,
            CASE WHEN $2::boolean OR $3::boolean THEN NULL ELSE NOW() END)
    RETURNING *
  `, params);
  return rows[0];
}

/** STOP / START replies from recipients, received through the Meta webhook. */
async function handleInboundMessage(message) {
  const text = String(message?.text?.body || message?.button?.text || message?.interactive?.button_reply?.title || '')
    .trim().toLowerCase().replace(/[.!]+$/, '');
  const optOut = ['stop', 'unsubscribe', 'opt out', 'optout'].includes(text);
  if (!optOut && !['start', 'subscribe', 'opt in', 'optin'].includes(text)) return null;
  const consent = await saveConsent({ mobile: message.from, marketing: !optOut, utility: !optOut, source: optOut ? 'WHATSAPP_STOP' : 'WHATSAPP_START' });
  logger.info(`[WhatsApp Webhook] Consent updated from a ${optOut ? 'STOP' : 'START'} reply`);
  return consent;
}

module.exports = {
  httpError, getPolicyCategory, assertSendAllowed, listPolicies, updatePolicy, listConsents, saveConsent, handleInboundMessage, MARKETING_POLICIES
};
