/**
 * WhatsApp account setup from the Super Admin panel.
 * Database and Meta API are mocked: nothing is written or submitted.
 */
process.env.NODE_ENV = 'production';
Object.assign(process.env, {
  WHATSAPP_ACCESS_TOKEN: 'goodtoken', WHATSAPP_PHONE_NUMBER_ID: 'P1', WHATSAPP_BUSINESS_ACCOUNT_ID: 'W1', WHATSAPP_APP_ID: 'A1'
});
const assert = require('assert');
const axios = require('axios');
const db = require('../config/database');

const names = { staff_report: 5, document_shared: 3, partner_lead_created: 4, partner_invitation: 3, partner_registration_welcome: 2,
  kyc_document_required: 3, kyc_reminder: 2, kyc_verified: 2, pan_verification_failed: 3, qd_requirement: 3, application_received: 3,
  application_status_update: 5, application_approved: 4, application_rejected: 3, lead_followup: 3,
  commission_on_hold: 4, commission_credited: 5, commission_rejected: 4, incentive_credited: 5, withdrawal_requested: 4,
  withdrawal_approved: 4, withdrawal_paid: 5, withdrawal_rejected: 3, withdrawal_failed: 3
};
const ours = Object.entries(names).map(([name, count]) => {
  const variables = Array.from({ length: count }, (_, i) => `v${i}`);
  return {
    id: name, template_name: name, meta_template_name: name.startsWith('partner') ? name : null, template_category: 'application', language: 'en',
    header_type: 'TEXT', header_content: 'GharKaPaisa', footer: 'Footer', variables, sample_values: {}, body: `Hi ${variables.map(v => `{{${v}}}`).join(' and ')} thanks.`
  };
});
db.query = async (sql, params = []) => {
  if (sql.includes('FROM whatsapp_settings')) return { rows: [{ test_mode: false }] };
  if (sql.includes('WHERE id = $1') && sql.includes('SELECT')) return { rows: ours.filter(t => t.id === params[0]) };
  if (sql.includes('FROM whatsapp_templates')) return { rows: ours };
  return { rows: [{}] };
};

let meta, submitted, subscribed, uploads;
const reset = () => { meta = []; submitted = []; subscribed = false; uploads = 0; };
const fail = (message) => { throw Object.assign(new Error(message), { response: { data: { error: { message } } } }); };
axios.request = async ({ method, url, data, headers }) => {
  const path = url.replace(/^.*facebook\.com\/[^/]+\//, '');
  if (!/^(Bearer|OAuth) goodtoken$/.test(headers.Authorization)) fail('Malformed access token');
  if (path === 'me') return { data: { id: 'x' } };
  if (path === 'W1/phone_numbers') return { data: { data: [{ id: 'P1', display_phone_number: '+91 1' }] } };
  if (path.endsWith('/phone_numbers')) fail('nonexisting field');
  if (path === 'P1') return { data: { name_status: 'PENDING_REVIEW', health_status: { can_send_message: 'LIMITED', entities: [{ errors: [{ error_code: 138024, error_description: 'SIP' }] }] } } };
  if (path === 'W1/subscribed_apps') {
    if (method === 'post') subscribed = true;
    return { data: { data: subscribed ? [{ whatsapp_business_api_data: { id: 'A1' } }] : [] } };
  }
  if (path === 'A1/uploads') return { data: { id: 'upload:1' } };
  if (path === 'upload:1') {
    assert.strictEqual(headers.Authorization, 'OAuth goodtoken');
    assert.strictEqual(data.subarray(0, 4).toString(), '%PDF');
    uploads += 1;
    return { data: { h: 'handle' } };
  }
  if (path === 'W1/message_templates' && method === 'post') {
    submitted.push(data);
    meta.push({ id: data.name, status: 'PENDING', ...data });
    return { data: { id: data.name, status: 'PENDING' } };
  }
  if (path === 'W1/message_templates') return { data: { data: meta } };
  return fail(`unexpected ${method} ${path}`);
};

const { getSetupStatus, setupAccount } = require('../modules/whatsapp/whatsapp.admin.service');
const bad = (status) => status.checks.filter(c => !c.ok).map(c => c.label);

(async () => {
  reset();
  let status = await getSetupStatus();
  assert.deepStrictEqual(bad(status), ['Delivery updates and replies']);
  assert.ok(status.templates.every(t => t.status === 'MISSING'));
  assert.strictEqual(submitted.length, 0);
  console.log('PASS - checking changes nothing at Meta');

  const result = await setupAccount();
  assert.deepStrictEqual(result.problems, []);
  assert.ok(subscribed);
  assert.deepStrictEqual(submitted.map(t => t.name).sort(), Object.keys(names).sort());
  assert.deepStrictEqual(submitted.filter(t => t.category === 'MARKETING').map(t => t.name), ['partner_invitation', 'lead_followup']);
  const withPdf = submitted.filter(t => t.components[0].format === 'DOCUMENT');
  assert.deepStrictEqual(withPdf.map(t => t.name), ['staff_report', 'document_shared']);
  assert.deepStrictEqual(withPdf[0].components[0].example, { header_handle: ['handle'] });
  assert.strictEqual(uploads, 2);
  assert.ok(submitted.find(t => t.name === 'partner_lead_created').components[0].text.includes('{{4}}'));
  console.log('PASS - setup connects the app and submits every template, two with a PDF');

  submitted = [];
  await setupAccount();
  assert.strictEqual(submitted.length, 0);
  console.log('PASS - running it again submits nothing twice');

  meta.forEach(t => { t.status = 'APPROVED'; });
  assert.strictEqual((await getSetupStatus()).ready, true);
  console.log('PASS - ready once Meta has approved everything');

  process.env.WHATSAPP_PHONE_NUMBER_ID = 'W1';
  status = await getSetupStatus();
  assert.match(status.checks.find(c => c.label === 'Phone Number ID').detail, /\+91 1 has ID P1/);
  await assert.rejects(setupAccount(), /Phone Number ID/);
  process.env.WHATSAPP_PHONE_NUMBER_ID = 'P1';
  process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = 'B1';
  assert.deepStrictEqual(bad(await getSetupStatus()), ['WhatsApp Business Account ID']);
  process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = 'W1';
  process.env.WHATSAPP_ACCESS_TOKEN = 'goodtok>';
  assert.match((await getSetupStatus()).checks.find(c => !c.ok).detail, /cut off/);
  console.log('PASS - wrong IDs and a cut-off token are explained');
  process.exit(0);
})().catch(err => { console.error('FAIL', err); process.exit(1); });
