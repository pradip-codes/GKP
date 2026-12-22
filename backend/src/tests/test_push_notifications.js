// Run: node src/tests/test_push_notifications.js   (no database or network needed)
const assert = require('assert');
const crypto = require('crypto');

const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const stub = (id, exports) => {
  const file = require.resolve(id);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const db = { tokens: {}, deactivated: [], appEnabled: true };
stub('../config/database', {
  query: async (sql, params) => {
    if (/FROM device_tokens/.test(sql)) return { rows: (db.tokens[params[0]] || []).map((token) => ({ token })) };
    if (/UPDATE device_tokens/.test(sql)) { db.deactivated.push(params[0]); return { rows: [] }; }
    if (/FROM notification_preferences/.test(sql)) return { rows: [{ app_enabled: db.appEnabled, email_enabled: false }] };
    if (/INSERT INTO notifications/.test(sql)) return { rows: [{ id: 'n1' }] };
    if (/COUNT/.test(sql)) return { rows: [{ count: '1' }] };
    return { rows: [] };
  },
});
stub('../config/logger', { info() {}, warn() {}, error() {} });

let sent = [];
let signIns = 0;
let active = 0;
let peak = 0;
global.fetch = async (url, opts) => {
  if (url.includes('oauth2')) { signIns += 1; return { ok: true, json: async () => ({ access_token: 't', expires_in: 3600 }) }; }
  active += 1; peak = Math.max(peak, active);
  await new Promise((r) => setTimeout(r, 2));
  active -= 1;
  const { message } = JSON.parse(opts.body);
  if (message.token === 'offline') throw new Error('network down');
  if (message.token === 'gone') {
    return { ok: false, status: 404, json: async () => ({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }) };
  }
  sent.push(message);
  return { ok: true, json: async () => ({}) };
};

const load = () => {
  delete require.cache[require.resolve('../services/push/push.service')];
  return require('../services/push/push.service');
};

(async () => {
  // Without a usable key, push is skipped quietly
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = 'not json';
  assert.strictEqual(await load().sendPushToUser('u1', { title: 'x' }), 0);

  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'p', client_email: 'a@b.c', private_key: privateKey });
  const { sendPushToUser } = load();

  // Every phone of the user; a dead token is switched off; a network error does not throw
  db.tokens.u1 = ['a', 'b', 'gone', 'offline'];
  assert.strictEqual(await sendPushToUser('u1', { title: 'Hi', body: 'There', link: '/partner/wallet', notificationId: 7 }), 2);
  assert.deepStrictEqual(sent.map((m) => m.token).sort(), ['a', 'b']);
  assert.deepStrictEqual(sent[0].data, { redirect_url: '/partner/wallet', notification_id: '7' });
  assert.deepStrictEqual(db.deactivated, ['gone']);
  assert.strictEqual(await sendPushToUser('nobody', { title: 'Hi' }), 0);

  // A large announcement: all delivered, limited concurrency, one Google sign-in
  sent = []; peak = 0;
  for (let i = 0; i < 300; i += 1) db.tokens[`m${i}`] = [`tok${i}`];
  await Promise.all(Array.from({ length: 300 }, (_, i) => sendPushToUser(`m${i}`, { title: 'All' })));
  assert.strictEqual(sent.length, 300);
  assert.ok(peak <= 20, `peak was ${peak}`);
  assert.strictEqual(signIns, 1);

  // createNotification sends a push, unless the user turned app notifications off
  const { createNotification } = require('../modules/notifications/service');
  sent = []; db.tokens.u1 = ['a'];
  assert.strictEqual(await createNotification('u1', 'T', 'M', 'info', '/partner/wallet'), true);
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(sent.length, 1);
  assert.deepStrictEqual(sent[0].notification, { title: 'T', body: 'M' });
  db.appEnabled = false;
  await createNotification('u1', 'T', 'M');
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(sent.length, 1);

  console.log('All push notification tests passed');
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
