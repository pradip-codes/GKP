/**
 * "Official WhatsApp Message" form: attachments, Meta errors and report periods.
 * Database, S3 and Meta API are mocked: nothing is written or sent.
 */
process.env.NODE_ENV = 'production';
process.env.WHATSAPP_ACCESS_TOKEN = 'test-token';
process.env.WHATSAPP_PHONE_NUMBER_ID = '12345';
const assert = require('assert');
const axios = require('axios');
const db = require('../config/database');
const s3 = require('../services/aws/s3.service');
s3.getSignedDownloadUrl = async (key) => `https://bucket.example/${key}?signed`;

let template, posts, saved, failOn;
db.query = async (sql, params = []) => {
  if (sql.includes('FROM whatsapp_templates')) return { rows: [template] };
  if (sql.includes('INSERT INTO whatsapp_messages')) {
    saved = { id: 'm1', status: params[22], failure_reason: params[23], document_id: params[15], document_url: params[17] };
    return { rows: [saved] };
  }
  return { rows: [] };
};
axios.post = async (url, body) => {
  posts.push(body);
  if (failOn === posts.length) {
    const err = new Error('meta');
    err.response = { data: { error: { code: 131009, type: 'OAuthException', message: 'Parameter value is not valid' } } };
    throw err;
  }
  return { data: { messages: [{ id: `wamid.${posts.length}` }] } };
};

const { sendTemplateMessage } = require('../modules/whatsapp/whatsapp.service');
const { resolvePeriod } = require('../modules/whatsapp/whatsapp.share.service');
const user = { id: 'u1', role: 'SUPER_ADMIN' };
const plain = { id: 't1', template_name: 'kyc_reminder', template_category: 'kyc', body: 'Hi {{customer_name}}', variables: ['customer_name'], header_type: 'TEXT' };
const send = (extra = {}) => {
  posts = []; saved = null;
  return sendTemplateMessage(user, { templateName: 'kyc_reminder', recipientMobile: '9876543210', recipientName: 'Asha', ...extra });
};
const key = 'whatsapp-share/u1/file.pdf';

(async () => {
  template = plain;
  let msg = await send({ documentKey: key, documentName: 'Report.pdf' });
  assert.deepStrictEqual(posts.map(p => p.type), ['text', 'document']);
  assert.deepStrictEqual(posts[1].document, { link: `https://bucket.example/${key}?signed`, filename: 'Report.pdf' });
  assert.strictEqual(saved.document_url, `s3:${key}`);
  assert.strictEqual(msg.simulated, false);
  console.log('PASS - attachment follows the text and no signed link is stored');

  await send({ documentUrl: `s3:${key}`, documentName: 'Report.pdf' });
  assert.strictEqual(posts[1].document.filename, 'Report.pdf');
  await send({ documentKey: 'whatsapp-share/u1/photo.png', documentName: 'photo.png' });
  assert.strictEqual(posts[1].type, 'image');
  console.log('PASS - resend and image attachments');

  user.role = 'ADMIN';
  await assert.rejects(send({ documentKey: 'whatsapp-share/u2/file.pdf' }), /does not belong to you/);
  assert.strictEqual(posts.length, 0);
  user.role = 'SUPER_ADMIN'; // may resend anyone's shared file from the audit log
  await send({ documentKey: 'whatsapp-share/u2/file.pdf' });
  assert.strictEqual(posts.length, 2);
  for (const bad of [{ documentKey: 'employee-biometric/1/v1/reference.jpg' }, { documentUrl: 'http://example.com/a.pdf' }, { recipientMobile: '12345' }]) {
    await assert.rejects(send(bad), (err) => err.statusCode >= 400 && err.statusCode < 500);
    assert.strictEqual(posts.length, 0);
  }
  console.log("PASS - other people's files, http links and bad numbers are refused before sending");

  template = { ...plain, meta_template_name: 'kyc_doc', header_type: 'DOCUMENT' };
  await send({ documentKey: key, documentName: 'Report.pdf' });
  assert.strictEqual(posts.length, 1);
  assert.deepStrictEqual(posts[0].template.components.map(c => c.type), ['header', 'body']);
  await assert.rejects(send(), /needs a document/);
  console.log('PASS - a document header template carries the file itself');

  template = plain;
  failOn = 1;
  msg = await send({ documentKey: key });
  assert.strictEqual(msg.status, 'FAILED');
  assert.strictEqual(posts.length, 1);
  failOn = 2;
  msg = await send({ documentKey: key });
  assert.strictEqual(msg.status, 'SENT');
  assert.match(msg.attachment_error, /not valid/);
  console.log('PASS - Meta errors are reported, never shown as sent');

  const now = new Date('2026-09-27T20:00:00Z'); // Monday 28 September, 01:30 in India
  const range = (p, a, b) => { const r = resolvePeriod(p, a, b, now); return [r.start, r.end]; };
  assert.deepStrictEqual(range('TODAY'), ['2026-09-28', '2026-09-28']);
  assert.deepStrictEqual(range('YESTERDAY'), ['2026-09-27', '2026-09-27']);
  assert.deepStrictEqual(range('THIS_WEEK'), ['2026-09-28', '2026-09-28']);
  assert.deepStrictEqual(range('THIS_MONTH'), ['2026-09-01', '2026-09-28']);
  assert.deepStrictEqual(range('LAST_MONTH'), ['2026-08-01', '2026-08-31']);
  assert.throws(() => range('CUSTOM', '2026-09-10', '2026-09-01'));
  assert.throws(() => range('CUSTOM', '2026-02-30', '2026-03-01'));
  console.log('PASS - report periods use Indian calendar days');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
