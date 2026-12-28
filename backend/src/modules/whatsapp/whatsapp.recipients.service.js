const { query } = require('../../config/database');
const insurance = require('../crm/insurance.service');
const { STATUS_BUCKET_SQL, readable } = require('./whatsapp.share.service');
const { applicationScopeSQL, applicationScopeUserId, canDesignationSendCategory } = require('./whatsapp.permission.service');
const { getTemplateByNameOrId } = require('./whatsapp.template.service');
const { buildTrackLink } = require('./whatsapp.automation.service');
const { money, withdrawalVariables, WITHDRAWAL_EVENTS } = require('./whatsapp.payment.service');
const { httpError } = require('./whatsapp.compliance.service');

/**
 * Suggestions for the send form: the people a template is meant for, such as customers whose KYC is
 * still open for the KYC reminder.
 */

// An application and its physical form as JSON, each built once per row ("x.app" and "x.form")
const field = (name) => `COALESCE(NULLIF(NULLIF(TRIM(x.app->>'${name}'), ''), 'None'), NULLIF(NULLIF(TRIM(x.form->>'${name}'), ''), 'None'), '')`;
const BUCKET = STATUS_BUCKET_SQL.replaceAll('to_jsonb(a)', 'x.app');
const KYC_STAGE = `REPLACE(LOWER(COALESCE(NULLIF(${field('kyc_stage')}, ''), NULLIF(${field('vkyc_stage')}, ''), ${field('vkyc_status')})), '_', ' ')`;
const CURRENT_STAGE = `LOWER(${field('in_process_stage')})`;
const KYC_DONE = `(${KYC_STAGE} ~ '\\m(complete|success|verified|done)' OR a.status::text = 'vkyc_completed')`;
const OPEN = `${BUCKET} NOT IN ('approved', 'commission_received', 'rejected', 'cancelled')`;
// The stages of the KYC Operator's queue, for every bank, plus the ones that need the customer to try again
const KYC_REMAINING = `${OPEN} AND NOT ${KYC_DONE} AND (
  ${KYC_STAGE} ~ '(pending|link send|failed|expired|awaiting|not working|error)'
  OR (${CURRENT_STAGE} LIKE '%pending%' AND ${CURRENT_STAGE} ~ '(bio|kyc)')
  OR a.status::text = 'vkyc_pending'
  OR ${field('vkyc_link')} ~* '^https?://')`;
const NEW_LEAD = `${BUCKET} = 'pending'`;
const PAN_PROBLEM = '\\mpan\\M.*(reject|fail|mismatch|invalid|incorrect|not match)';

const APPLICATIONS = {
  kyc_reminder: ['KYC remaining', KYC_REMAINING],
  kyc_document_required: ['KYC remaining', KYC_REMAINING],
  kyc_verified: ['KYC completed', `${KYC_DONE} AND ${BUCKET} NOT IN ('rejected', 'cancelled')`],
  application_received: ['Newly submitted applications', `${BUCKET} IN ('pending', 'details_submitted')`],
  application_status_update: ['Applications in progress', OPEN],
  application_approved: ['Approved applications', `${BUCKET} IN ('approved', 'commission_received')`],
  application_rejected: ['Rejected applications', `${BUCKET} = 'rejected'`],
  pan_verification_failed: ['PAN rejected', `${BUCKET} NOT IN ('approved', 'commission_received', 'cancelled')
    AND CONCAT_WS(' ', ${field('bank_remark')}, x.app->>'rejection_reason') ~* '${PAN_PROBLEM}'`],
  qd_requirement: ['Quick Decision pending', `${OPEN}
    AND LOWER(${field('process_type')}) LIKE '%physical%' AND LOWER(${field('dispatch_status')}) IN ('', 'na', 'n/a')`],
  lead_followup: ['New leads', NEW_LEAD],
  partner_lead_created: ['New leads added by partners', `${NEW_LEAD} AND a.partner_id IS NOT NULL`],
  document_shared: ['All applications', 'TRUE']
};
const COMMISSIONS = `('PERSONAL_COMMISSION', 'TEAM_COMMISSION', 'OVERRIDE_COMMISSION', 'REFERRAL_BONUS', 'COMMISSION_RELEASE')`;
const LEDGER = {
  commission_on_hold: ['Commission on hold', `l.transaction_type::text IN ${COMMISSIONS} AND LOWER(l.status::text) IN ('pending', 'pending approval')`],
  // 'Hold Released' is left out: the release has its own entry
  commission_credited: ['Commission credited', `l.transaction_type::text IN ${COMMISSIONS} AND LOWER(l.status::text) IN ('released', 'approved', 'completed')`],
  commission_rejected: ['Commission rejected', `l.transaction_type::text IN ${COMMISSIONS} AND LOWER(l.status::text) = 'rejected'`],
  incentive_credited: ['Incentive credited', `l.transaction_type::text = 'INCENTIVE_RELEASE'`]
};
const WITHDRAWAL_LABELS = {
  withdrawal_requested: 'Withdrawals waiting for approval', withdrawal_approved: 'Approved withdrawals', withdrawal_paid: 'Paid withdrawals',
  withdrawal_rejected: 'Rejected withdrawals', withdrawal_failed: 'Failed withdrawals'
};
const PARTNER_NAME = `COALESCE(NULLIF(TRIM(CONCAT_WS(' ', pp.first_name, pp.last_name)), ''), u.full_name, '')`;
const PARTNER_MATCH = `($1 = '' OR ${PARTNER_NAME} ILIKE '%' || $1 || '%' OR u.mobile ILIKE '%' || $1 || '%' OR pp.partner_code ILIKE '%' || $1 || '%')`;

const maskMobile = (mobile) => {
  const digits = String(mobile || '').replace(/\D/g, '').slice(-10);
  return digits ? `${digits.slice(0, 4)}******` : 'No mobile number';
};
const toItem = (kind, row, detail, variables = {}) => ({
  id: row.id, kind, name: row.name, mobile: row.mobile, mobile_masked: maskMobile(row.mobile),
  detail: detail.filter(Boolean).join(' • '), variables
});

async function findApplications(user, templateName, term, limit) {
  const { rows } = await query(`
    SELECT a.id, a.app_number, a.status::text AS status, ${KYC_STAGE} AS kyc_stage,
      a.submitted_by, a.partner_id, a.employee_id, p.category::text AS category, p.name AS product_name,
      COALESCE(NULLIF(x.app->>'customer_name', ''), c.full_name, '') AS name,
      COALESCE(NULLIF(x.app->>'customer_mobile', ''), c.mobile, '') AS mobile
    FROM applications a
    LEFT JOIN physical_application_details pad ON pad.application_id = a.id
    CROSS JOIN LATERAL (SELECT to_jsonb(a) AS app, to_jsonb(pad) AS form OFFSET 0) x
    LEFT JOIN products p ON p.id = a.product_id
    LEFT JOIN customers c ON c.id = a.customer_id
    WHERE ${applicationScopeSQL('$3')}
      AND ($1 = '' OR a.app_number ILIKE '%' || $1 || '%' OR c.full_name ILIKE '%' || $1 || '%' OR c.mobile ILIKE '%' || $1 || '%'
        OR x.app->>'customer_name' ILIKE '%' || $1 || '%' OR x.app->>'customer_mobile' ILIKE '%' || $1 || '%')
      AND (${APPLICATIONS[templateName][1]})
    ORDER BY a.created_at DESC
    LIMIT $2
  `, [term, limit, applicationScopeUserId(user)]);
  const visible = await insurance.filterInsuranceApplications(query, user, rows);
  return visible.map(row => toItem('application', row,
    [row.app_number, row.product_name, readable(templateName.startsWith('kyc') && row.kyc_stage ? row.kyc_stage : row.status)],
    templateName === 'partner_lead_created' && row.app_number ? { track_link: buildTrackLink(row.app_number) } : {}));
}

async function findLedgerEntries(templateName, term, limit) {
  const { rows } = await query(`
    SELECT l.id, l.credit, ${PARTNER_NAME} AS name, u.mobile, a.app_number, p.name AS product_name, w.available_balance
    FROM wallet_ledger l
    JOIN partner_profiles pp ON pp.id = l.partner_id
    JOIN users u ON u.id = pp.user_id
    JOIN applications a ON a.id = l.application_id
    LEFT JOIN products p ON p.id = COALESCE(l.product_id, a.product_id)
    LEFT JOIN partner_wallets w ON w.partner_id = l.partner_id
    WHERE l.credit > 0 AND ${LEDGER[templateName][1]} AND (${PARTNER_MATCH} OR a.app_number ILIKE '%' || $1 || '%')
    ORDER BY l.created_at DESC
    LIMIT $2
  `, [term, limit]);
  return rows.map(row => toItem('partner', row, [`₹${money(row.credit)}`, row.app_number, row.product_name], {
    amount: money(row.credit), product_name: row.product_name || '', application_id: row.app_number || '', wallet_balance: money(row.available_balance)
  }));
}

async function findWithdrawals(templateName, term, limit) {
  const { rows } = await query(`
    SELECT wr.*, ${PARTNER_NAME} AS name, u.mobile
    FROM wallet_withdrawals wr
    JOIN partner_profiles pp ON pp.id = wr.partner_id
    JOIN users u ON u.id = pp.user_id
    WHERE wr.status::text = ANY($3::text[]) AND ${PARTNER_MATCH}
    ORDER BY COALESCE(to_jsonb(wr)->>'created_at', to_jsonb(wr)->>'requested_at') DESC NULLS LAST
    LIMIT $2
  `, [term, limit, WITHDRAWAL_EVENTS[templateName]]);
  return rows.map(row => {
    const variables = withdrawalVariables(templateName, row);
    return toItem('partner', row, [`₹${variables.amount}`, readable(row.status)], variables);
  });
}

async function findNewPartners(term, limit) {
  const { rows } = await query(`
    SELECT pp.id, ${PARTNER_NAME} AS name, u.mobile, pp.partner_code, pp.kyc_status::text AS kyc_status
    FROM partner_profiles pp
    JOIN users u ON u.id = pp.user_id
    WHERE COALESCE(pp.kyc_status::text, 'draft') <> 'approved' AND ${PARTNER_MATCH}
    ORDER BY pp.created_at DESC
    LIMIT $2
  `, [term, limit]);
  return rows.map(row => toItem('partner', row, [row.partner_code, `KYC ${readable(row.kyc_status || 'draft')}`], { partner_code: row.partner_code }));
}

/** { label, items } for a template. label is null when the template has no matching list, such as invitations. */
async function findTemplateRecipients(user, { templateName, search, limit }) {
  const template = await getTemplateByNameOrId(templateName);
  if (!template) throw httpError('Template not found', 404);
  if (!canDesignationSendCategory(user.designation, user.role, template.template_category)) {
    throw httpError('You cannot send this template.', 403);
  }
  const name = template.template_name;
  const term = String(search || '').trim().slice(0, 100);
  const count = Math.min(Math.max(parseInt(limit, 10) || 15, 1), 50);
  const has = (list) => Object.hasOwn(list, name);

  if (name === 'staff_report') return { label: 'Staff', source: 'staff', items: [] };
  if (has(APPLICATIONS)) return { label: APPLICATIONS[name][0], items: await findApplications(user, name, term, count) };
  // Partners' wallets are only for the admin team
  if (applicationScopeUserId(user) !== null) return { label: null, items: [] };
  if (has(LEDGER)) return { label: LEDGER[name][0], items: await findLedgerEntries(name, term, count) };
  if (has(WITHDRAWAL_LABELS)) return { label: WITHDRAWAL_LABELS[name], items: await findWithdrawals(name, term, count) };
  if (name === 'partner_registration_welcome') return { label: 'Partners whose KYC is not approved', items: await findNewPartners(term, count) };
  return { label: null, items: [] };
}

module.exports = { findTemplateRecipients };
