/**
 * /customers is limited to admins and to a partner's own customers, and passwords never reach the logs.
 * The real router and logger run; the database is a recording fake, so nothing real is reached.
 * Run: node src/tests/test_customer_access_and_log_privacy.js
 */
const assert = require('assert');
const http = require('http');
const { Writable } = require('stream');
const express = require('express');
const winston = require('winston');

process.env.NODE_ENV = 'test';
process.env.SKIP_DB = 'true';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const calls = [];
let respond = () => [];
const db = require('../config/database');
db.query = async (sql, params = []) => {
  calls.push({ sql: String(sql), params });
  const rows = respond(String(sql), params) || [];
  return { rows, rowCount: rows.length };
};
db.getClient = async () => ({ query: db.query, release() {} });

const id = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const PROFILE = id(8);
const auth = require('../middleware/authentication/auth.middleware');
let currentUser = null;
auth.authenticate = (req, res, next) => { req.user = { ...currentUser }; next(); };
auth.syncUser = (req, res, next) => { if (['PARTNER', 'TEAM_MEMBER'].includes(req.user.role)) req.partner = currentUser.noProfile ? null : { id: PROFILE }; next(); };

const user = (role, extra) => ({ id: id(7), role, email: 'u@example.test', ...extra });
const OWN = id(1);
const FOREIGN = id(2);

const app = express();
app.use(express.json());
app.use('/customers', require('../modules/customer/customer.routes'));
app.use('/superadmin', require('../modules/super-admin/route').superadminRouter);
app.use((err, req, res, next) => res.status(500).json({ message: err.message })); // eslint-disable-line no-unused-vars

let port;
const request = (who, method, url, body = {}) => new Promise((resolve, reject) => {
  currentUser = who;
  const data = JSON.stringify(body);
  const req = http.request({ hostname: '127.0.0.1', port, path: url, method, agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
    let text = '';
    res.on('data', d => { text += d; });
    res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch (_) { /* not JSON */ } resolve({ status: res.statusCode, body: json, text }); });
  });
  req.on('error', reject);
  req.end(data);
});

let passed = 0;
const failures = [];
const test = async (name, fn) => {
  calls.length = 0; respond = () => [];
  try { await fn(); passed++; console.log(`  ok - ${name}`); } catch (err) { failures.push(name); console.log(`  FAIL - ${name}\n${err.stack}`); }
};
const isScopeCheck = (sql) => /WITH partners AS/.test(sql);
const customer = (cid) => ({ id: cid, full_name: 'Private Person', mobile: '9800000001', pan_number: 'ABCDE1234F' });
// Only OWN belongs to the partner; every other query finds a row
const records = (sql, params) => {
  if (isScopeCheck(sql)) return params[0].filter(c => c === OWN).map(c => ({ id: c }));
  if (/COUNT\(DISTINCT c\.id\) FROM customers/.test(sql)) return [{ count: '0' }];
  if (/total_customers/.test(sql)) return [{ total_customers: '1' }];
  return [customer(OWN)];
};
const ROUTES = [
  ['GET', ''], ['PUT', ''], ['PATCH', '/status', { status: 'new' }], ['DELETE', ''], ['POST', '/share-link'], ['POST', '/notes', { note: 'x' }],
  ['POST', '/followups', { followup_date: '2026-12-26' }], ['POST', '/log-call', { message: 'x' }], ['POST', '/send-whatsapp', { message: 'x' }],
  ['POST', '/send-sms', { message: 'x' }], ['POST', '/send-email', { message: 'x' }], ['DELETE', `/documents/${id(3)}`]
];

(async () => {
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;

  await test('employees, HR, Senior HR and customers are refused before any query', async () => {
    for (const role of ['EMPLOYEE', 'HR', 'SENIOR_HR', 'KYC_OPERATOR', 'CUSTOMER', '']) {
      for (const [method, url] of [['GET', '/customers'], ['GET', '/customers/dashboard/metrics'], ['POST', '/customers'], ['POST', '/customers/merge'], ['GET', `/customers/${OWN}`]]) {
        assert.strictEqual((await request(user(role), method, url)).status, 403, `${role} ${method} ${url}`);
      }
    }
    assert.strictEqual((await request(user('PARTNER', { noProfile: true }), 'GET', '/customers/dashboard/metrics')).status, 403);
    assert.strictEqual(calls.length, 0);
  });

  await test('admins still have every customer', async () => {
    respond = records;
    for (const role of ['ADMIN', 'SUPER_ADMIN']) {
      assert.strictEqual((await request(user(role), 'GET', '/customers')).status, 200);
      assert.strictEqual((await request(user(role), 'GET', `/customers/${FOREIGN}`)).status, 200);
    }
    assert.ok(!calls.some(c => isScopeCheck(c.sql) || /c\.created_by = \$/.test(c.sql)));
  });

  await test('the list and totals of partners and team members are limited to their own customers', async () => {
    respond = records;
    for (const role of ['PARTNER', 'TEAM_MEMBER']) {
      calls.length = 0;
      assert.strictEqual((await request(user(role), 'GET', `/customers?partner_id=${id(5)}`)).status, 200);
      assert.strictEqual((await request(user(role), 'GET', '/customers/dashboard/metrics')).status, 200);
      const reads = calls.filter(c => /FROM customers c/.test(c.sql));
      assert.strictEqual(reads.length, 3);
      for (const c of reads) assert.ok(/c\.created_by = \$1/.test(c.sql) && c.params[0] === id(7) && c.params[1] === PROFILE, role);
    }
  });

  await test('a partner can open and change their own customer, and nobody else\'s', async () => {
    for (const role of ['PARTNER', 'TEAM_MEMBER']) {
      respond = records;
      for (const [method, path, body] of ROUTES) {
        calls.length = 0;
        const foreign = await request(user(role), method, `/customers/${FOREIGN}${path}`, body);
        assert.strictEqual(foreign.status, 404, `${role} ${method} ${path}`);
        assert.ok(calls.length === 1 && !/Private Person/.test(foreign.text));
        const own = await request(user(role), method, `/customers/${OWN}${path}`, body);
        assert.ok(own.status < 300, `${role} own ${method} ${path}: ${own.status}`);
      }
    }
    assert.strictEqual((await request(user('PARTNER'), 'GET', '/customers/not-an-id')).status, 404);
  });

  await test('merging needs both customers', async () => {
    respond = records;
    for (const body of [{ primary_id: OWN, duplicate_id: FOREIGN }, { primary_id: FOREIGN, duplicate_id: OWN }]) {
      assert.strictEqual((await request(user('PARTNER'), 'POST', '/customers/merge', body)).status, 404);
    }
    assert.ok(!calls.some(c => /UPDATE/.test(c.sql)));
  });

  await test('the duplicate warning does not reveal another partner\'s customer', async () => {
    const form = { full_name: 'New', mobile: '9800000001' };
    const duplicate = (cid) => (sql, params) => (isScopeCheck(sql) ? records(sql, params) : [customer(cid)]);
    respond = duplicate(FOREIGN);
    let res = await request(user('PARTNER'), 'POST', '/customers', form);
    assert.ok(res.status === 409 && res.body.is_duplicate && !/Private Person|ABCDE1234F/.test(res.text), res.text);
    respond = duplicate(OWN);
    res = await request(user('PARTNER'), 'POST', '/customers', form);
    assert.ok(res.status === 409 && /Private Person/.test(res.body.message));
    respond = duplicate(FOREIGN);
    res = await request(user('ADMIN'), 'POST', '/customers', form);
    assert.ok(res.status === 409 && res.body.duplicate_records.length === 1);
  });

  await test('creating a staff account and other logging never write a password', async () => {
    const logger = require('../config/logger');
    let written = '';
    const capture = new winston.transports.Stream({ stream: new Writable({ write(chunk, enc, cb) { written += chunk; cb(); } }) });
    logger.add(capture);
    respond = (sql) => (/INSERT INTO users/.test(sql) ? [{ id: id(9), role: 'EMPLOYEE' }] : []);
    const secret = 'Pr1vate!pass';
    for (const confirmPassword of [secret, 'different']) {
      await request(user('SUPER_ADMIN'), 'POST', '/superadmin/create-admin', { fullName: 'A B', email: 'a@example.test', mobile: '9800000001', role: 'EMPLOYEE', designation: 'Telecaller', password: secret, confirmPassword });
    }
    logger.info('request', { password: secret, body: { confirmPassword: secret, new_password: secret, list: [{ otp: secret, refreshToken: secret }] }, name: 'kept', at: new Date(0) });
    logger.error('failed', { user: { password_hash: secret } });
    await new Promise(r => setImmediate(r));
    logger.remove(capture);
    assert.ok(/Create staff account requested/.test(written) && /"name":"kept"/.test(written) && /1970-01-01/.test(written), written);
    assert.ok(!written.includes(secret), 'secret written');
  });

  server.close();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
