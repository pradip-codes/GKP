// Run: node src/tests/test_app_otp_login.js   (database, MSG91 and email are mocked: nothing is written or sent)
process.env.NODE_ENV = 'production';
Object.assign(process.env, { MSG91_AUTH_KEY: 'key', JWT_SECRET: 'j'.repeat(40), JWT_REFRESH_SECRET: 'r'.repeat(40), OTP_PEPPER: 'pepper', WHATSAPP_OTP_TEMPLATE: '' });
const assert = require('assert');
const axios = require('axios');
const db = require('../config/database');

const user = { id: 'u1', email: 'Staff@x.com', mobile: '+919876543210', employee_id: 'GKP001', role: 'SUPER_ADMIN', status: 'active', is_active: true };
const otps = new Map();
let marker = false; // a code went out on WhatsApp in the last minutes
db.query = async (sql, p = []) => {
  if (String(p[0]).startsWith('whatsapp_otp_')) {
    const recent = marker;
    marker = sql.includes('INSERT');
    return { rows: recent ? [{ recent }] : [] };
  }
  if (/FROM users\s+WHERE \(/.test(sql)) return { rows: [{ ...user }] };
  if (sql.includes('INSERT INTO otp_verifications')) { otps.set(p[0], { id: p[0], hash: p[1], expires: p[2] }); return { rows: [] }; }
  if (sql.includes('SELECT * FROM otp_verifications')) {
    return { rows: [...otps].filter(([id, o]) => p[0].includes(id) && o.hash === p[1]).map(([, o]) => o) };
  }
  if (sql.includes('DELETE FROM otp_verifications')) { p.flat().forEach((id) => otps.delete(id)); return { rows: [] }; }
  return { rows: [] };
};
const email = require('../services/email/email.service.js');
let code;
email.sendOtpEmail = async (_to, otp) => { code = otp; };
const hours = require('../modules/auth/workingHours.service.js');
hours.checkUserWorkingHours = async () => ({ allowed: true });

const posts = [];
let otpApi = { type: 'success' };
axios.post = async (url, body) => {
  posts.push({ url, body });
  if (url.includes('/api/v5/otp?')) { code = new URL(url).searchParams.get('otp'); return { data: otpApi }; }
  return { data: { type: 'success' } };
};

const ctrl = require('../modules/auth/controller.js');
const { sendSmsOtp } = require('../services/otp/msg91.service');
const call = (handler, body) => new Promise((resolve, reject) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, cookie() { return this; }, json(d) { resolve({ status: this.statusCode, body: d }); return this; } };
  Promise.resolve(handler({ body, headers: {}, get: () => '', ip: '127.0.0.1', socket: {}, cookies: {} }, res, reject)).catch(reject);
});

(async () => {
  for (const identity of ['9876543210', '919876543210', '+919876543210', '+91 98765 43210', 'staff@x.com', 'GKP001', 'gkp001']) {
    code = null;
    const sent = await call(ctrl.sendOtp, { identity, portal: 'admin' });
    assert.equal(sent.status, 200, `${identity}: ${JSON.stringify(sent.body)}`);
    const minutes = (([...otps.values()][0].expires) - Date.now()) / 60000;
    assert(minutes > 9 && minutes <= 10, 'the code must last the 10 minutes the message promises');
    const wrong = await call(ctrl.login, { identity, otp: '000000', portal: 'admin' });
    assert.equal(wrong.status, 400, `${identity}: a wrong code must be refused`);
    const ok = await call(ctrl.login, { identity, otp: code, portal: 'admin' });
    assert.equal(ok.status, 200, `${identity}: ${JSON.stringify(ok.body)}`);
    assert(ok.body.token);
    assert.equal(otps.size, 0, `${identity}: a used code must be removed everywhere`);
    console.log(`ok  ${identity}`);
  }

  delete process.env.MSG91_OTP_TEMPLATE_ID;
  posts.length = 0;
  await sendSmsOtp('9876543210', '123456');
  assert.equal(posts.length, 1);
  assert.match(posts[0].url, /template_id=6a3e89db124f969c8d0f5b74&/);
  console.log('ok  approved template is used when MSG91_OTP_TEMPLATE_ID is not set');

  otpApi = { type: 'error', message: 'failed' };
  posts.length = 0;
  await sendSmsOtp('9876543210', '123456');
  assert.equal(posts[1].body.sms[0].message, 'Dear Customer,\nYour OTP for GharKaPaisa is 123456.\nValid for 10 minutes.\nGharKaPaisa\nYOHESA MARKETING AND CONSULTATION PRIVATE LIMITED');
  console.log('ok  fallback uses the approved wording');

  process.env.WHATSAPP_OTP_TEMPLATE = 'login_otp';
  otpApi = { type: 'success' };
  const wa = [];
  let waReply = { status: 'success', hasError: false, request_id: 'r1' };
  axios.request = async (r) => { wa.push(r); return { data: waReply }; };

  posts.length = 0;
  const first = await call(ctrl.sendOtp, { identity: '9876543210', portal: 'partner' });
  assert.match(first.body.message, /WhatsApp/);
  assert.equal(wa.length, 1);
  assert.equal(posts.length, 0, 'no SMS when WhatsApp took it');
  const { template } = wa[0].data.payload;
  code = template.to_and_components[0].components.body_1.value;
  assert.match(code, /^\d{6}$/);
  assert.equal(template.to_and_components[0].components.button_1.value, code);
  assert.deepEqual(template.to_and_components[0].to, ['919876543210']);
  assert.equal((await call(ctrl.login, { identity: '9876543210', otp: code, portal: 'partner' })).status, 200);
  console.log('ok  WhatsApp only, and its code logs in');

  await sendSmsOtp('9876543210', '123456');
  assert.equal(wa.length, 1);
  assert.equal(posts.length, 1);
  console.log('ok  a resend goes by SMS');

  marker = false; posts.length = 0;
  waReply = { status: 'fail', hasError: true, errors: 'Template not found' };
  await sendSmsOtp('9876543210', '123456');
  assert.equal(wa.length, 2);
  assert.equal(posts.length, 1);
  console.log('ok  WhatsApp refused: SMS is sent');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
