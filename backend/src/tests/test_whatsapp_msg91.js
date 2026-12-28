// Run: node src/tests/test_whatsapp_msg91.js   (database and MSG91 are mocked: nothing is written or sent)
process.env.NODE_ENV = 'production';
for (const key of Object.keys(process.env)) if (/^(WHATSAPP|META)_/.test(key)) delete process.env[key];
Object.assign(process.env, {
  WHATSAPP_PROVIDER: 'msg91', MSG91_AUTH_KEY: 'key', WHATSAPP_PHONE_NUMBER: '+91 92703 19438', MSG91_WEBHOOK_SECRET: 's3cret',
  WHATSAPP_ACCESS_TOKEN: '', WHATSAPP_PHONE_NUMBER_ID: ''
});
const assert = require('assert');
const axios = require('axios');
const express = require('express');
const db = require('../config/database');

const templates = {
  kyc_verified: { id: 't1', template_name: 'kyc_verified', meta_template_name: 'kyc_verified', template_category: 'kyc', language: 'en', header_type: 'TEXT', variables: ['customer_name', 'partner_code'], body: 'Hi {{customer_name}} {{partner_code}}' },
  partner_registration_welcome: { id: 't2', template_name: 'partner_registration_welcome', meta_template_name: 'partner_registration_welcome', template_category: 'registration', language: 'en', header_type: 'TEXT', variables: ['customer_name'], body: 'Hi {{customer_name}}' },
  staff_report: { id: 't3', template_name: 'staff_report', meta_template_name: 'staff_report', template_category: 'report', language: 'en', header_type: 'TEXT', variables: ['customer_name'], body: 'Hi {{customer_name}}' },
  unlinked: { id: 't4', template_name: 'unlinked', meta_template_name: null, template_category: 'kyc', language: 'en', header_type: 'TEXT', variables: [], body: 'Plain text' }
};
let testMode = false, failUpdate = false;
const saved = [], updates = [], linked = [], consents = [];
db.query = async (sql, params = []) => {
  if (sql.includes('UPDATE whatsapp_settings') && failUpdate) throw new Error('db down');
  if (sql.includes('FROM whatsapp_settings')) return { rows: [{ test_mode: testMode }] };
  if (sql.includes('INSERT INTO whatsapp_messages')) { saved.push(params); return { rows: [{ id: 'm1', status: params[22], failure_reason: params[23], meta_message_id: params[21] }] }; }
  if (sql.includes('UPDATE whatsapp_templates')) { linked.push(params); return { rows: [{}] }; }
  if (sql.includes('FROM whatsapp_templates')) return { rows: /ANY|FROM whatsapp_templates`?\s*$/.test(sql) ? Object.values(templates) : Object.values(templates).filter(t => params.includes(t.template_name) || params.includes(t.id)) };
  if (sql.includes('SELECT id, status, recipient_mobile FROM whatsapp_messages')) return { rows: [{ id: 'm1' }] };
  if (sql.includes('UPDATE whatsapp_messages')) { updates.push(params); return { rows: [{ id: 'm1', status: params[1] }] }; }
  if (sql.includes('whatsapp_consents') && /INSERT|UPDATE/.test(sql)) { consents.push(params); return { rows: [{}] }; }
  return { rows: [] };
};
db.getClient = async () => ({ query: db.query, release() {} });

const calls = [];
let answer;
axios.request = async (request) => {
  assert.match(request.url, /^https:\/\/(control|api)\.msg91\.com\//);
  assert.equal(request.headers.authkey, 'key');
  calls.push(request);
  return { data: typeof answer === 'function' ? answer(request) : answer };
};
axios.post = async (url) => { throw new Error(`unexpected ${url}`); };

const { sendTemplateMessage, getWhatsAppConfig } = require('../modules/whatsapp/whatsapp.service');
const admin = require('../modules/whatsapp/whatsapp.admin.service');
const send = (templateName, extra = {}) => sendTemplateMessage({}, { templateName, recipientMobile: '9876543210', recipientName: 'Amit', variables: { partner_code: 'P\n1' }, systemTriggered: true, ...extra });

(async () => {
  answer = { status: 'success', hasError: false, data: 'in process', errors: null, request_id: 'req1' };
  let message = await send('kyc_verified');
  assert.equal(message.status, 'SENT');
  assert.equal(message.meta_message_id, 'req1');
  assert.equal(calls[0].url, 'https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/');
  assert.deepEqual(calls[0].data, { integrated_number: '919270319438', content_type: 'template', payload: { messaging_product: 'whatsapp', type: 'template', template: {
    name: 'kyc_verified', language: { code: 'en', policy: 'deterministic' },
    to_and_components: [{ to: ['919876543210'], components: { body_1: { type: 'text', value: 'Amit' }, body_2: { type: 'text', value: 'P 1' } } }] } } });
  await send('partner_registration_welcome');
  assert.equal(calls.at(-1).data.payload.template.name, 'partner_registration_welcome1');
  await send('unlinked');
  assert.deepEqual(calls.at(-1).params, { integrated_number: '919270319438', recipient_number: '919876543210', content_type: 'text', text: 'Plain text' });

  answer = { status: 'fail', hasError: true, errors: 'Template not found' };
  message = await send('kyc_verified');
  assert.equal(message.status, 'FAILED');
  assert.match(message.failure_reason, /Template not found/);

  const before = calls.length;
  testMode = true;
  assert.equal((await send('kyc_verified')).simulated, true);
  assert.equal(calls.length, before, 'test mode sends nothing');
  testMode = false;
  assert.equal(JSON.stringify(await getWhatsAppConfig()).includes('"key"'), false, 'the auth key is not in the settings');
  console.log('PASS - sending');

  // A file needs a document header; it is never dropped silently
  const file = { documentUrl: 'https://res.cloudinary.com/x/report.pdf', documentName: 'report.pdf' };
  const { buildFile } = { buildFile: require('../modules/whatsapp/whatsapp.msg91').sendMessage };
  answer = { status: 'success', hasError: false, request_id: 'req2' };
  await buildFile('+919270319438', { type: 'template', to: '919876543210', template: { name: 'staff_report_pdf', language: { code: 'en' }, components: [
    { type: 'header', parameters: [{ type: 'document', document: { link: file.documentUrl, filename: 'report.pdf' } }] }, { type: 'body', parameters: [{ type: 'text', text: 'Amit' }] }] } });
  assert.deepEqual(calls.at(-1).data.payload.template.to_and_components[0].components, {
    header_1: { type: 'document', value: file.documentUrl, filename: 'report.pdf' }, body_1: { type: 'text', value: 'Amit' } });

  // Sync and setup
  const version = (name, status = 'approved', header) => ({ name, category: 'UTILITY', namespace: 'n', languages: [{ id: `id-${name}`, language: 'en', status, rejection_reason: 'NONE', is_disabled: 0,
    code: [...(header ? [{ type: 'HEADER', format: 'DOCUMENT' }] : []), { type: 'BODY', text: name === 'kyc_verified' ? 'Hi {{1}} {{2}}' : 'Hi {{1}}' }] }] });
  let list = [version('kyc_verified'), version('partner_registration_welcome1'), version('staff_report')];
  answer = ({ url }) => ({ status: 'success', hasError: false, data: url.includes('activation') ? [{ integrated_number: '919270319438' }] : list });
  let status = await admin.getSetupStatus();
  assert.ok(status.connected && status.checks.every(c => c.ok));
  const find = (name) => status.templates.find(t => t.name === name);
  assert.deepEqual([find('kyc_verified').status, find('kyc_verified').reason], ['APPROVED', null]);
  assert.equal(find('partner_registration_welcome').status, 'APPROVED');
  assert.match(find('staff_report').reason, /staff_report_pdf/);
  list = [...list, version('staff_report_pdf', 'approved', true)];
  status = await admin.getSetupStatus();
  assert.equal(find('staff_report').reason, null);
  await admin.syncTemplates();
  const link = linked.find(p => p[0] === 't3');
  assert.deepEqual([link[4], link[5], link[7]], [true, 'staff_report_pdf', 'DOCUMENT']);
  process.env.WHATSAPP_PHONE_NUMBER = '+91 90000 00000';
  await assert.rejects(admin.checkConnection(), /Connected: 919270319438/);
  process.env.WHATSAPP_PHONE_NUMBER = '+91 92703 19438';
  console.log('PASS - templates and setup');

  // Webhook
  const app = express();
  app.use(express.json());
  app.post('/hook', require('../modules/whatsapp/whatsapp.webhook.controller').handleMsg91Webhook);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  const post = async (body, secret = 's3cret') => (await fetch(`http://127.0.0.1:${server.address().port}/hook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(secret ? { 'x-webhook-secret': secret } : {}) }, body: JSON.stringify(body) })).status;
  const delivered = { eventName: 'delivered', requestId: 'req1', customerNumber: '919876543210', direction: '1', ts: '2026-12-28T10:00:00Z' };
  assert.equal(await post(delivered, 'wrong'), 403);
  assert.equal(await post(delivered, null), 403);
  assert.equal(updates.length, 0);
  assert.equal(await post(delivered), 200);
  assert.deepEqual(updates[0].slice(0, 3), ['req1', 'DELIVERED', new Date('2026-12-28T10:00:00Z')]);
  await post({ ...delivered, eventName: 'failed', reason: '131026: undeliverable' });
  assert.deepEqual([updates[1][1], updates[1][3]], ['FAILED', '131026: undeliverable']);
  assert.equal(await post({ ...delivered, eventName: 'url click', text: 'stop' }), 200);
  assert.equal(consents.length, 0, 'our own outbound text is not a STOP reply');
  await post({ direction: '0', customerNumber: '919876543210', contentType: 'text', text: 'STOP' });
  assert.ok(consents.length > 0);
  const count = consents.length;
  await post({ direction: '0', customerNumber: '919876543210', messages: JSON.stringify([{ from: '919876543210', type: 'text', text: { body: 'Stop' } }]) });
  assert.ok(consents.length > count);
  failUpdate = true;
  assert.equal(await post(delivered), 500, 'MSG91 tries again');
  failUpdate = false;
  delete process.env.MSG91_WEBHOOK_SECRET;
  assert.equal(await post(delivered, ''), 403, 'no secret set means nothing is accepted');
  console.log('PASS - webhook');
  process.exit(0);
})().catch(err => { console.error('FAIL', err); process.exit(1); });
