const axios = require('axios');
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { getWhatsAppConfig, sendTemplateMessage } = require('./whatsapp.service');
const { getTemplateByNameOrId, interpolateTemplate } = require('./whatsapp.template.service');
const msg91 = require('./whatsapp.msg91');
const { httpError, getPolicyCategory, MARKETING_POLICIES } = require('./whatsapp.compliance.service');
const { resolvePeriod, renderTablePdf, storeShareFile, STATUS_BUCKET_SQL, readable } = require('./whatsapp.share.service');

/** Super Admin tools: Meta connection and templates, and reports broadcast to staff. */

// ── Meta ───────────────────────────────────────────────────────────────────

async function callMeta(method, path, { params, data, headers } = {}) {
  const config = await getWhatsAppConfig();
  if (!config.apiToken) throw httpError('No Meta access token is saved. Add it in Settings first.');
  try {
    const res = await axios.request({
      method, url: `https://graph.facebook.com/${config.apiVersion}/${path}`, params, data,
      headers: { Authorization: `Bearer ${config.apiToken}`, ...headers }, timeout: 20000
    });
    return res.data;
  } catch (err) {
    const meta = err.response?.data?.error;
    logger.error('[WhatsApp Admin] Meta API error:', meta || err.message);
    throw httpError(`Meta: ${meta?.error_user_msg || meta?.message || 'could not be reached. Please try again.'}`);
  }
}

/** Runs an MSG91 request and shows its error to the Super Admin. */
async function askMsg91(work) {
  try { return await work((await getWhatsAppConfig()).phoneNumber); } catch (err) { throw httpError(err.message); }
}

/** The connected number, or an error naming the ones MSG91 does have. */
const findMsg91Number = () => askMsg91(async (phoneNumber) => {
  const numbers = await msg91.listNumbers();
  if (!numbers.includes(msg91.digits(phoneNumber))) {
    throw new Error(`${phoneNumber} is not connected to this MSG91 account. ${numbers.length ? `Connected: ${numbers.join(', ')}.` : 'It has no WhatsApp numbers.'}`);
  }
  return phoneNumber;
});

async function checkConnection() {
  if (msg91.isEnabled()) return { provider: 'msg91', phone_number: await findMsg91Number() };
  const { phoneNumberId } = await getWhatsAppConfig();
  if (!phoneNumberId) throw httpError('No Phone Number ID is saved. Add it in Settings first.');
  const data = await callMeta('get', phoneNumberId, { params: { fields: 'display_phone_number,verified_name,quality_rating' } });
  return { phone_number: data.display_phone_number, verified_name: data.verified_name, quality_rating: data.quality_rating };
}

async function requireWabaId() {
  const { wabaId } = await getWhatsAppConfig();
  if (!wabaId) throw httpError('No WhatsApp Business Account ID is saved. Add it in Settings first.');
  return wabaId;
}

async function fetchMetaTemplates() {
  if (msg91.isEnabled()) return askMsg91(phoneNumber => msg91.listTemplates(phoneNumber));
  const wabaId = await requireWabaId();
  const all = [];
  let after;
  do {
    const page = await callMeta('get', `${wabaId}/message_templates`, {
      params: { fields: 'id,name,status,language,components,rejected_reason', limit: 100, ...(after ? { after } : {}) }
    });
    all.push(...(page.data || []));
    after = page.paging?.next ? page.paging.cursors?.after : null;
  } while (after);
  return all;
}

/** Copies of one of our templates. An approved "<name>_pdf", which carries a file, is preferred. */
const findCopies = (metaTemplates, templateName, linkedName) => {
  const withPdf = metaTemplates.filter(m => m.name === `${templateName}_pdf` && m.status === 'APPROVED');
  return withPdf.length ? withPdf : metaTemplates.filter(m => m.name === (linkedName || templateName));
};
const hasDocumentHeader = (meta) => (meta.components || []).some(c => String(c.type).toUpperCase() === 'HEADER' && c.format === 'DOCUMENT');

const placeholders = (text) => [...new Set([...String(text || '').matchAll(/{{\s*(\w+)\s*}}/g)].map(m => m[1]))];

/** Why an approved Meta template cannot be filled by ours, or null when it fits. */
function findMismatch(template, meta) {
  const part = (type) => (meta.components || []).find(c => String(c.type).toUpperCase() === type);
  const header = part('HEADER');
  const inBody = placeholders(part('BODY')?.text);
  const expected = (template.variables || []).length;
  if (inBody.some(p => !/^\d+$/.test(p))) return 'uses named variables; numbered ones ({{1}}, {{2}}) are needed';
  if (inBody.length !== expected) return `has ${inBody.length} variables in Meta but ${expected} here`;
  if (header && !['TEXT', 'DOCUMENT'].includes(header.format)) return `has a ${String(header.format).toLowerCase()} header, which is not supported`;
  if (header?.format === 'TEXT' && placeholders(header.text).length) return 'has a variable in its header, which is not supported';
  return null;
}

/** Copies approval status from Meta and links every approved template that fits ours. */
async function syncTemplates() {
  const metaTemplates = await fetchMetaTemplates();
  const { rows: ours } = await query(`SELECT * FROM whatsapp_templates`);
  const result = { linked: 0, waiting: 0, not_in_meta: 0, problems: [] };

  for (const template of ours) {
    const matches = findCopies(metaTemplates, template.template_name, template.meta_template_name);
    const approved = matches.filter(m => m.status === 'APPROVED');
    const meta = approved.find(m => m.language === template.language) || approved[0] || matches[0];
    if (!meta) {
      result.not_in_meta += 1;
      await query(`UPDATE whatsapp_templates SET meta_status = NULL, meta_reason = NULL WHERE id = $1`, [template.id]);
      continue;
    }
    const mismatch = meta.status === 'APPROVED' ? findMismatch(template, meta) : null;
    const reason = mismatch || (meta.rejected_reason && meta.rejected_reason !== 'NONE' ? meta.rejected_reason : null);
    const link = meta.status === 'APPROVED' && !mismatch;
    if (link) result.linked += 1;
    else if (meta.status === 'PENDING') result.waiting += 1;
    else result.problems.push(`${template.template_name}: ${reason || meta.status.toLowerCase()}`);

    const isDocument = hasDocumentHeader(meta);
    await query(`
      UPDATE whatsapp_templates
      SET meta_status = $2, meta_reason = $3, meta_template_id = $4,
          meta_template_name = CASE WHEN $5::boolean THEN $6 ELSE meta_template_name END,
          language = CASE WHEN $5::boolean THEN $7 ELSE language END,
          header_type = CASE WHEN $5::boolean THEN $8 ELSE header_type END,
          updated_at = NOW()
      WHERE id = $1
    `, [template.id, meta.status, reason, String(meta.id), link, meta.name, meta.language, isDocument ? 'DOCUMENT' : 'TEXT']);
  }
  return result;
}

/** Meta reviews a document header with a sample file. Uploads a made-up PDF and returns its handle. */
async function uploadSamplePdf() {
  const { appId, apiToken } = await getWhatsAppConfig();
  if (!appId) throw httpError('No Meta App ID is saved. Add it in Settings first; PDF templates need it.');
  const pdf = await renderTablePdf('Sample Report', 'Sample for template review', [['Period', 'Sample period'], ['Applications', 10]], {
    columns: [['Bank', 0.6], ['Total', 0.4]], rows: [['Sample Bank', 10]]
  });
  const session = await callMeta('post', `${appId}/uploads`, {
    params: { file_name: 'sample.pdf', file_length: pdf.length, file_type: 'application/pdf' }
  });
  // This endpoint takes "OAuth" instead of "Bearer"
  const uploaded = await callMeta('post', session.id, {
    data: pdf, headers: { Authorization: `OAuth ${apiToken}`, file_offset: '0', 'Content-Type': 'application/octet-stream' }
  });
  if (!uploaded.h) throw httpError('Meta did not accept the sample PDF. Please try again.');
  return uploaded.h;
}

/**
 * Sends one of our templates to Meta for approval. It is linked by the next sync, once approved.
 * withDocument: the template carries a PDF. bodyOnly: leave out the text header and the footer.
 */
async function submitTemplate(id, category, { withDocument, bodyOnly = false } = {}) {
  const { rows: [template] } = await query(`SELECT * FROM whatsapp_templates WHERE id = $1`, [id]);
  if (!template) throw httpError('Template not found', 404);
  const hasDocument = withDocument ?? template.header_type === 'DOCUMENT';
  if (hasDocument && msg91.isEnabled()) throw httpError(`Create "${template.template_name}_pdf" with a document header in the MSG91 panel. PDF templates cannot be submitted from here.`);
  const names = template.variables || [];
  const used = placeholders(template.body);
  if (used.length !== names.length || used.some(v => !names.includes(v))) {
    throw httpError('The variable list does not match the variables used in the message body.');
  }
  if (template.body.length > 1024) throw httpError('Meta allows at most 1024 characters in the message body.');

  const text = template.body.replace(/{{\s*(\w+)\s*}}/g, (_, name) => `{{${names.indexOf(name) + 1}}}`);
  const samples = names.map(name => String(template.sample_values?.[name] || readable(name)));
  const components = [{ type: 'BODY', text, ...(samples.length ? { example: { body_text: [samples] } } : {}) }];
  if (hasDocument) {
    components.unshift({ type: 'HEADER', format: 'DOCUMENT', example: { header_handle: [await uploadSamplePdf()] } });
  } else if (!bodyOnly && template.header_type === 'TEXT' && template.header_content) {
    components.unshift({ type: 'HEADER', format: 'TEXT', text: template.header_content.slice(0, 60) });
  }
  if (!bodyOnly && template.footer) components.push({ type: 'FOOTER', text: template.footer.slice(0, 60) });

  const isMarketing = category ? category === 'MARKETING' : MARKETING_POLICIES.includes(getPolicyCategory(template));
  const request = { name: template.meta_template_name || template.template_name, language: template.language || 'en', category: isMarketing ? 'MARKETING' : 'UTILITY', components };
  const created = msg91.isEnabled()
    ? await askMsg91(phoneNumber => msg91.createTemplate(phoneNumber, request))
    : await callMeta('post', `${await requireWabaId()}/message_templates`, { data: request });
  const { rows: [updated] } = await query(`
    UPDATE whatsapp_templates SET meta_status = $2, meta_reason = NULL, meta_template_id = $3, updated_at = NOW() WHERE id = $1 RETURNING *
  `, [id, created.status || 'PENDING', String(created.id || '')]);
  return updated;
}

// ── Account setup ──────────────────────────────────────────────────────────

// Every template staff or our own code can send. Without an approved copy in the WhatsApp account,
// a message only reaches people who wrote to us in the last 24 hours.
const REQUIRED_TEMPLATES = [
  { name: 'staff_report', purpose: 'Reports to staff (PDF)', category: 'UTILITY', withDocument: true },
  { name: 'document_shared', purpose: 'Documents to one person (PDF)', category: 'UTILITY', withDocument: true },
  { name: 'partner_lead_created', purpose: 'New lead, to the customer', category: 'UTILITY', withDocument: false },
  { name: 'partner_invitation', purpose: 'Partner invitation', category: 'MARKETING', withDocument: false },
  { name: 'partner_registration_welcome', purpose: 'New partner welcome', category: 'UTILITY', withDocument: false },
  { name: 'kyc_document_required', purpose: 'KYC document needed', category: 'UTILITY', withDocument: false },
  { name: 'kyc_reminder', purpose: 'KYC reminder', category: 'UTILITY', withDocument: false },
  { name: 'kyc_verified', purpose: 'KYC verified', category: 'UTILITY', withDocument: false },
  { name: 'pan_verification_failed', purpose: 'PAN could not be verified', category: 'UTILITY', withDocument: false },
  { name: 'qd_requirement', purpose: 'Quick Decision requirement', category: 'UTILITY', withDocument: false },
  { name: 'application_received', purpose: 'Application received', category: 'UTILITY', withDocument: false },
  { name: 'application_status_update', purpose: 'Application status update', category: 'UTILITY', withDocument: false },
  { name: 'application_approved', purpose: 'Application approved', category: 'UTILITY', withDocument: false },
  { name: 'application_rejected', purpose: 'Application not approved', category: 'UTILITY', withDocument: false },
  { name: 'lead_followup', purpose: 'Lead follow-up', category: 'MARKETING', withDocument: false },
  { name: 'commission_on_hold', purpose: 'Commission added, on hold', category: 'UTILITY', withDocument: false },
  { name: 'commission_credited', purpose: 'Commission credited to the wallet', category: 'UTILITY', withDocument: false },
  { name: 'commission_rejected', purpose: 'Commission not approved', category: 'UTILITY', withDocument: false },
  { name: 'incentive_credited', purpose: 'Employee incentive credited', category: 'UTILITY', withDocument: false },
  { name: 'withdrawal_requested', purpose: 'Withdrawal request received', category: 'UTILITY', withDocument: false },
  { name: 'withdrawal_approved', purpose: 'Withdrawal approved', category: 'UTILITY', withDocument: false },
  { name: 'withdrawal_paid', purpose: 'Withdrawal paid, with UTR', category: 'UTILITY', withDocument: false },
  { name: 'withdrawal_rejected', purpose: 'Withdrawal rejected', category: 'UTILITY', withDocument: false },
  { name: 'withdrawal_failed', purpose: 'Bank transfer failed', category: 'UTILITY', withDocument: false }
];
// WhatsApp calling is not used, so its setup errors do not matter
const CALLING_ERRORS = [138024, 138025];

async function getRequiredTemplates() {
  const { rows } = await query(`SELECT * FROM whatsapp_templates WHERE template_name = ANY($1)`, [REQUIRED_TEMPLATES.map(t => t.name)]);
  return REQUIRED_TEMPLATES.map(t => ({ ...t, template: rows.find(r => r.template_name === t.name) || null }));
}

async function getTemplateStatus() {
  const inMeta = await fetchMetaTemplates();
  return (await getRequiredTemplates()).map(({ template, name, purpose, withDocument }) => {
    const found = findCopies(inMeta, name, template?.meta_template_name);
    const meta = found.find(m => m.status === 'APPROVED') || found[0];
    const mismatch = template && meta?.status === 'APPROVED' ? findMismatch(template, meta) : null;
    const noFile = msg91.isEnabled() && withDocument && meta?.status === 'APPROVED' && !hasDocumentHeader(meta)
      ? `has no document header, so files cannot be sent. Create "${name}_pdf" with one in MSG91` : null;
    return {
      name, purpose, exists: Boolean(template), status: meta?.status || 'MISSING',
      reason: mismatch || noFile || (meta?.rejected_reason && meta.rejected_reason !== 'NONE' ? meta.rejected_reason : null)
    };
  });
}

/** Read-only: what still stops messages from being sent or tracked. */
async function getSetupStatus() {
  const config = await getWhatsAppConfig();
  const checks = [];
  const add = (label, ok, detail) => { checks.push({ label, ok, detail }); return ok; };
  const attempt = async (work) => { try { return { data: await work() }; } catch (err) { return { error: err.message }; } };

  if (config.provider === 'msg91') {
    add('Sending', !config.testMode, config.testMode ? 'Test mode is on, so nothing is really sent. Turn it off in Settings.' : 'Real sending is on, through MSG91.');
    const number = await attempt(findMsg91Number);
    const connected = add('MSG91 number', !number.error, number.error || `${number.data} is connected.`);
    add('Delivery updates and STOP replies', Boolean(process.env.MSG91_WEBHOOK_SECRET), process.env.MSG91_WEBHOOK_SECRET
      ? 'The secret is set. Add the webhook in MSG91 as shown in the Webhooks tab.' : 'MSG91_WEBHOOK_SECRET is not set on the server, so they are refused.');
    const templates = connected ? await getTemplateStatus() : [];
    return { ready: checks.every(c => c.ok) && templates.every(t => t.status === 'APPROVED' && !t.reason), connected, checks, templates };
  }

  add('Sending', !config.testMode, config.testMode ? 'Test mode is on, so nothing is really sent. Turn it off in Settings.' : 'Real sending is on.');
  if (!add('Access token', Boolean(config.apiToken), config.apiToken ? 'Saved.' : 'Missing. Add it in Settings.')) return { ready: false, connected: false, checks, templates: [] };
  const token = await attempt(() => callMeta('get', 'me', { params: { fields: 'id' } }));
  Object.assign(checks[1], token.error
    ? { ok: false, detail: `${token.error}${/[^\w-]/.test(config.apiToken) ? ' The saved token contains characters that do not belong in it, so it was probably cut off when it was copied.' : ''}` }
    : { detail: 'Accepted by Meta.' });
  if (token.error) return { ready: false, connected: false, checks, templates: [] };

  add('App ID', Boolean(config.appId), config.appId || 'Missing. PDF templates need it.');
  const numbers = config.wabaId ? await attempt(() => callMeta('get', `${config.wabaId}/phone_numbers`, { params: { fields: 'id,display_phone_number' } })) : { error: 'Missing. Add it in Settings.' };
  const accountOk = add('WhatsApp Business Account ID', !numbers.error, numbers.error
    ? `${numbers.error} Check the ID: it is not the Meta Business (company) ID.` : config.wabaId);
  if (!accountOk) return { ready: false, connected: false, checks, templates: [] };

  const number = (numbers.data.data || []).find(n => String(n.id) === String(config.phoneNumberId));
  const known = (numbers.data.data || []).map(n => `${n.display_phone_number} has ID ${n.id}`).join(', ');
  const connected = add('Phone Number ID', Boolean(number), number ? `${number.display_phone_number} (${number.id})`
    : `${config.phoneNumberId || 'Nothing'} is saved, but it is not a number in this account. ${known || 'This account has no numbers'}.`);

  if (connected) {
    const phone = await attempt(() => callMeta('get', config.phoneNumberId, { params: { fields: 'health_status,name_status' } }));
    const health = phone.data?.health_status;
    const errors = (health?.entities || []).flatMap(e => e.errors || []).filter(e => !CALLING_ERRORS.includes(e.error_code));
    add('Meta allows sending', !phone.error && health?.can_send_message !== 'BLOCKED',
      phone.error || errors.map(e => e.error_description).join(' ')
      || (phone.data.name_status === 'APPROVED' ? 'Yes.' : 'Yes, with a lower limit until Meta approves the display name.'));
  }
  const apps = await attempt(() => callMeta('get', `${config.wabaId}/subscribed_apps`));
  const appIds = (apps.data?.data || []).map(a => String(a.whatsapp_business_api_data?.id));
  add('Delivery updates and replies', config.appId ? appIds.includes(String(config.appId)) : appIds.length > 0,
    apps.error || (appIds.length ? 'The app is connected to this account.' : 'The app is not connected to this account yet.'));

  const templates = await getTemplateStatus();
  return { ready: checks.every(c => c.ok) && templates.every(t => t.status === 'APPROVED' && !t.reason), connected, checks, templates };
}

/** Connects the app to the saved account and submits the required templates it does not have yet. */
async function setupAccount() {
  const before = await getSetupStatus();
  if (!before.connected) throw httpError(before.checks.filter(c => !c.ok).map(c => `${c.label}: ${c.detail}`).join('\n'));
  const { wabaId } = await getWhatsAppConfig();
  const done = [];
  const problems = [];
  const step = async (label, work) => {
    try { await work(); done.push(label); } catch (err) { problems.push(`${label}: ${err.message}`); }
  };

  if (!msg91.isEnabled() && !before.checks.find(c => c.label === 'Delivery updates and replies').ok) {
    await step('App connected', () => callMeta('post', `${wabaId}/subscribed_apps`));
  }
  for (const { name, category, withDocument, template } of await getRequiredTemplates()) {
    if (before.templates.find(t => t.name === name).status !== 'MISSING') continue;
    if (!template) { problems.push(`${name}: not found here. Restart the server to add it.`); continue; }
    await step(`${name} submitted`, () => submitTemplate(template.id, category, { withDocument, bodyOnly: true }));
  }
  await step('Templates synced', syncTemplates);
  return { done, problems, status: await getSetupStatus() };
}

// ── Broadcast reports ──────────────────────────────────────────────────────

const KYC_STAGE = `NULLIF(to_jsonb(a)->>'kyc_stage', '')`;
const BROADCAST_REPORTS = {
  APPROVED_CARDS: { title: 'Approved Cards Report', heading: 'Bank', group: 'b.name', filter: `p.category::text ILIKE '%card%'` },
  EMPLOYEE_PERFORMANCE: { title: 'Employee Performance Report', heading: 'Submitted By', group: 'u.full_name' },
  KYC_OPERATOR_SUMMARY: { title: 'KYC Queue Summary', heading: 'KYC Stage', group: KYC_STAGE },
  PAN_CHECKER_SUMMARY: { title: 'PAN Verification Summary', heading: 'KYC Stage', group: KYC_STAGE, filter: `${KYC_STAGE} ILIKE '%pan%'` },
  QD_FINAL_STATUS_SUMMARY: { title: 'QD & Final Status Report', heading: 'Final Status', group: `NULLIF(to_jsonb(a)->>'final_status', '')` },
  APPLICATIONS_OVERVIEW: { title: 'Applications Overview', heading: 'Status', group: 'bucket.value' }
};

async function computeBroadcastReport({ reportType, period, startDate, endDate }) {
  const report = Object.hasOwn(BROADCAST_REPORTS, reportType) ? BROADCAST_REPORTS[reportType] : null;
  if (!report) throw httpError('Unknown report type.');
  const range = resolvePeriod(period, startDate, endDate);
  const { rows } = await query(`
    SELECT
      ${report.group} AS label,
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE bucket.value IN ('approved', 'commission_received'))::int AS approved,
      COUNT(*) FILTER (WHERE bucket.value IN ('rejected', 'cancelled'))::int AS declined,
      COALESCE(SUM(COALESCE(a.approved_amount, a.loan_amount, 0)) FILTER (WHERE bucket.value IN ('approved', 'commission_received')), 0)::float AS amount
    FROM applications a
    CROSS JOIN LATERAL (SELECT ${STATUS_BUCKET_SQL} AS value) bucket
    LEFT JOIN products p ON p.id = a.product_id
    LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
    LEFT JOIN users u ON u.id = a.submitted_by
    WHERE (a.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date
      ${report.filter ? `AND ${report.filter}` : ''}
    GROUP BY 1
    ORDER BY 2 DESC, 1
  `, [range.start, range.end]);

  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  const metrics = { total_applications: sum('total'), approved_count: sum('approved'), rejected_count: sum('declined'), approved_amount_sum: sum('amount') };
  metrics.open_count = metrics.total_applications - metrics.approved_count - metrics.rejected_count;
  return { ...report, range, metrics, rows: rows.map(r => ({ ...r, label: readable(r.label) || 'Not specified', open: r.total - r.approved - r.declined })) };
}

/** Active staff only. "ALL" means admins, never partners or customers. */
async function findBroadcastStaff(designation = 'ALL') {
  const { rows } = await query(`
    SELECT DISTINCT u.id, u.full_name, u.mobile, u.email, u.designation, u.role::text AS role
    FROM users u
    LEFT JOIN employees e ON e.user_id = u.id OR (u.employee_id IS NOT NULL AND e.employee_id = u.employee_id)
    WHERE u.is_active = TRUE
      AND u.role::text IN ('SUPER_ADMIN', 'SUB_ADMIN', 'ADMIN', 'EMPLOYEE', 'HR')
      AND (
        ($1 = 'ALL' AND u.role::text IN ('SUPER_ADMIN', 'SUB_ADMIN', 'ADMIN'))
        OR REPLACE(UPPER($1), '_', ' ') IN (
          REPLACE(UPPER(COALESCE(u.designation, '')), '_', ' '),
          REPLACE(UPPER(COALESCE(to_jsonb(e)->>'designation', '')), '_', ' '),
          REPLACE(u.role::text, '_', ' ')
        )
      )
    ORDER BY u.full_name ASC
  `, [String(designation)]);
  return rows.map(row => ({ ...row, has_mobile: /^(\+?91|0)?[6-9]\d{9}$/.test(String(row.mobile || '').replace(/[\s-]/g, '')) }));
}

const BROADCAST_TEMPLATE = 'staff_report';
const messageValues = (report, name) => ({
  customer_name: name,
  report_name: report.title,
  report_period: report.range.display,
  total_applications: String(report.metrics.total_applications),
  approved_applications: String(report.metrics.approved_count)
});

async function getBroadcastReport(options) {
  const [report, staff, template] = await Promise.all([
    computeBroadcastReport(options), findBroadcastStaff(options.designation), getTemplateByNameOrId(BROADCAST_TEMPLATE)
  ]);
  return {
    reportType: options.reportType,
    period: options.period,
    startDate: report.range.start,
    endDate: report.range.end,
    designation: options.designation,
    title: report.title,
    heading: report.heading,
    metrics: report.metrics,
    breakdown: report.rows,
    targetStaff: staff.filter(s => s.has_mobile),
    staffWithoutMobile: staff.filter(s => !s.has_mobile).map(s => s.full_name || s.email),
    // Only a document-header template can carry the PDF to staff outside the 24-hour window
    templateLinked: Boolean(template?.meta_template_name) && template.header_type === 'DOCUMENT',
    summaryText: interpolateTemplate(template?.body, messageValues(report, '[Staff name]'))
  };
}

async function sendBroadcastReport(sender, options) {
  const report = await computeBroadcastReport(options);
  const recipients = (await findBroadcastStaff(options.designation)).filter(s => s.has_mobile);
  if (!recipients.length) throw httpError('No active staff with a valid mobile number match this designation.');

  const pdf = await renderTablePdf(report.title, report.range.display, [
    ['Period', report.range.display],
    ['Applications', report.metrics.total_applications],
    ['Approved', report.metrics.approved_count],
    ['Declined / Cancelled', report.metrics.rejected_count],
    ['Approved Amount', `₹${report.metrics.approved_amount_sum.toLocaleString('en-IN')}`]
  ], {
    columns: [[report.heading, 0.4], ['Total', 0.15], ['Approved', 0.15], ['Declined', 0.15], ['Open', 0.15]],
    rows: report.rows.map(r => [r.label, r.total, r.approved, r.declined, r.open])
  });
  const file = await storeShareFile(sender, pdf, `${report.title}.pdf`);

  const details = [];
  for (const staff of recipients) {
    const recipient = { name: staff.full_name || staff.email, mobile: staff.mobile };
    try {
      const sent = await sendTemplateMessage(sender, {
        templateName: BROADCAST_TEMPLATE,
        recipientMobile: staff.mobile,
        recipientName: recipient.name,
        recipientType: 'EMPLOYEE',
        variables: messageValues(report, recipient.name),
        documentKey: file.document_key,
        documentName: file.document_name
      });
      details.push({
        recipient,
        success: sent.status !== 'FAILED' && !sent.attachment_error,
        simulated: sent.simulated,
        error: sent.failure_reason || null
      });
    } catch (err) {
      details.push({ recipient, success: false, error: err.message });
    }
  }
  return { totalRecipients: recipients.length, successCount: details.filter(d => d.success).length, simulated: details.some(d => d.simulated), details };
}

module.exports = { checkConnection, getSetupStatus, setupAccount, syncTemplates, submitTemplate, getBroadcastReport, sendBroadcastReport };
