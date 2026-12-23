// Who gets a phone push when an announcement is published, scheduled or broadcast.
// Run: node src/tests/test_announcement_notifications.js   (no database or network needed)
const assert = require('assert');
const { privateKey } = require('crypto').generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'p', client_email: 'a@b.c', private_key: privateKey });

const stub = (id, exports) => {
  const file = require.resolve(id);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const ALL = ['employee', 'kyc', 'partner'];
let due = [];
let published = [];
const query = async (sql, params = []) => {
  if (/nextval/.test(sql)) return { rows: [{ seq: 1 }] };
  if (/INSERT INTO announcements/.test(sql)) return { rows: [{ id: 'A1', title: params[1] }] };
  if (/SELECT \* FROM announcements/.test(sql) && /SCHEDULED/.test(sql)) return { rows: due };
  if (/UPDATE announcements/.test(sql) && /'PUBLISHED'/.test(sql)) { published.push(params[1]); return { rows: [] }; }
  if (/designation = ANY/.test(sql)) return { rows: params[0].includes('KYC OPERATOR') ? [{ id: 'kyc' }] : [] };
  if (/SELECT id FROM users/.test(sql)) return { rows: ALL.map((id) => ({ id })) };
  if (/FROM device_tokens/.test(sql)) return { rows: [{ token: params[0] }] };
  if (/INSERT INTO notifications/.test(sql)) return { rows: [{ id: 'n' }] };
  if (/COUNT/.test(sql)) return { rows: [{ count: '1' }] };
  return { rows: [] };
};
const errors = [];
stub('../config/database', { query, getClient: async () => ({ query, release() {} }) });
stub('../config/logger', { info() {}, warn() {}, error: (...a) => errors.push(a.join(' ')) });

let sent = [];
global.fetch = async (url, opts) => {
  if (url.includes('oauth2')) return { ok: true, json: async () => ({ access_token: 't', expires_in: 3600 }) };
  sent.push(JSON.parse(opts.body).message.token);
  return { ok: true, json: async () => ({}) };
};

const ctrl = require('../modules/notifications/controller');
const { processScheduledAnnouncements } = require('../jobs/announcementScheduler.job');
const res = { status() { return this; }, json() { return this; } };
const post = (handler, body) => handler({ user: { id: 'sa' }, params: {}, body: { title: 'T', message: 'M', ...body } }, res, (e) => { throw e; });
const schedule = (row) => { due = [{ id: 'S1', title: 'T', message: 'M', ...row }]; published = []; return processScheduledAnnouncements(); };

const expectSent = async (name, run, expected) => {
  sent = [];
  await run();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepStrictEqual(sent.sort(), expected, name);
  console.log('ok  ', name);
};

(async () => {
  const kyc = { audience_type: 'ADMIN_DESIGNATION', target_designations: ['KYC Operator'] };
  await expectSent('publish now to everyone', () => post(ctrl.createAnnouncement, { audience_type: 'ALL_USERS' }), ALL);
  await expectSent('publish now to one designation', () => post(ctrl.createAnnouncement, kyc), ['kyc']);
  await expectSent('a draft notifies nobody', () => post(ctrl.createAnnouncement, { status: 'DRAFT' }), []);
  await expectSent('direct broadcast', () => post(ctrl.broadcastNotification, { target_role: 'all' }), ALL);

  await expectSent('scheduled for everyone', () => schedule({ audience_type: 'ALL_USERS' }), ALL);
  assert.deepStrictEqual(published, ['S1']);
  await expectSent('scheduled for one designation', () => schedule(kyc), ['kyc']);
  await expectSent('scheduled, designations stored as text', () => schedule({ ...kyc, target_designations: '["KYC Operator"]' }), ['kyc']);
  for (const type of ['ADMIN_DESIGNATION', 'EMPLOYEE_DESIGNATION']) {
    await expectSent(`${type} without designations notifies nobody`, () => schedule({ audience_type: type, target_designations: [] }), []);
  }
  assert.deepStrictEqual(errors, []);
  console.log('All announcement notification tests passed');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
