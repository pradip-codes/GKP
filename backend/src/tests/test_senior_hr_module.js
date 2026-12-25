/**
 * Senior HR: Super Admin control of the role, and protection of Senior HR accounts.
 * The real routers and guards run; the database is a recording fake, so nothing real is reached.
 * Run: node src/tests/test_senior_hr_module.js
 */
const assert = require('assert');
const http = require('http');
const express = require('express');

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

const auth = require('../middleware/authentication/auth.middleware');
let currentUser = null;
auth.authenticate = (req, res, next) => { req.user = { ...currentUser }; next(); };
auth.syncUser = (req, res, next) => next();

const id = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const U = {
  super: { id: id(1), role: 'SUPER_ADMIN', email: 'sa@example.test' },
  // Same shape as syncUser produces: a Sub Admin looks like a Super Admin to role checks
  sub: { id: id(2), role: 'SUPER_ADMIN', actual_role: 'SUB_ADMIN', is_sub_admin: true, email: 'sub@example.test' },
  admin: { id: id(3), role: 'ADMIN' },
  operator: { id: id(3), role: 'ADMIN', designation: 'Remark Operator' },
  hr: { id: id(4), role: 'HR' },
  employee: { id: id(5), role: 'EMPLOYEE' },
  partner: { id: id(6), role: 'PARTNER' },
  senior: { id: id(7), role: 'SENIOR_HR', designation: 'Senior HR Manager' }
};
const TARGET = id(8);

const app = express();
app.use(express.json());
app.use('/superadmin', require('../modules/super-admin/route').superadminRouter);
app.use('/auth', require('../modules/auth/route'));
app.use('/hr', require('../modules/hr/hr.routes'));
app.use('/employees', require('../modules/employee-management/employee-management.routes'));
app.use((err, req, res, next) => res.status(500).json({ message: err.message })); // eslint-disable-line no-unused-vars

let port;
const request = (user, method, url, body = {}) => new Promise((resolve, reject) => {
  currentUser = user;
  const data = JSON.stringify(body);
  const req = http.request({ hostname: '127.0.0.1', port, path: url, method, agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
    let text = '';
    res.on('data', d => { text += d; });
    res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch (_) { /* not JSON */ } resolve({ status: res.statusCode, body: json }); });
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
const find = (re) => calls.find(c => re.test(c.sql));

const form = (extra = {}) => ({
  fullName: 'Test Person', email: 'person@example.test', mobile: '9800000001', role: 'SENIOR_HR',
  password: 'Passw0rd!x', confirmPassword: 'Passw0rd!x', ...extra
});
const insertedUser = (role) => (sql) => {
  if (/INSERT INTO users/.test(sql)) return [{ id: TARGET, email: 'person@example.test', role, status: 'active' }];
  if (/SELECT id, role::text AS role/.test(sql)) return [{ id: TARGET, role, full_name: 'Test Person', is_active: true }];
  if (/INSERT INTO employees/.test(sql)) return [{ id: id(9), employee_id: 'X' }];
  return [];
};
const existingUser = (role) => (sql) => {
  if (/SELECT id, role, designation, full_name/.test(sql)) return [{ id: TARGET, role, designation: 'Remark Operator', employee_id: 'T1' }];
  if (/^\s*SELECT role FROM users/.test(sql)) return [{ role }];
  return [];
};

(async () => {
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;

  await test('migration adds SENIOR_HR only when it is missing, and never throws', async () => {
    const migrate = require('../database/migrations/migrate_senior_hr_role');
    respond = (sql) => (/information_schema/.test(sql) ? [{ data_type: 'USER-DEFINED', udt_name: 'user_role' }] : []);
    await migrate();
    assert.ok(find(/ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'SENIOR_HR'/));
    calls.length = 0;
    respond = (sql) => (/information_schema/.test(sql) ? [{ udt_name: 'user_role' }] : [{ '?column?': 1 }]);
    await migrate();
    assert.ok(!find(/ALTER TYPE/));
    respond = () => { throw new Error('no database'); };
    await migrate();
  });

  await test('Super Admin creates Senior HR with a fixed designation and no operator access', async () => {
    respond = insertedUser('SENIOR_HR');
    const res = await request(U.super, 'POST', '/superadmin/create-admin', form({ designation: 'KYC Operator', bank_ids: [id(9)], has_insurance: true, has_loc_eoc: true }));
    assert.strictEqual(res.status, 201, JSON.stringify(res.body));
    const user = find(/INSERT INTO users/);
    assert.ok(user.params.includes('SENIOR_HR') && user.params.includes('Senior HR Manager') && !user.params.includes('KYC Operator'));
    assert.ok(user.params.some(p => /^YOH-SHR\d{4}$/.test(String(p))));
    assert.ok(find(/INSERT INTO employees/), 'employee record');
    assert.ok(!find(/admin_bank_assignments|has_insurance = TRUE|has_loc_eoc = TRUE|INSERT INTO hr_profiles/));
  });

  await test('nobody else can create Senior HR', async () => {
    for (const who of ['sub', 'admin', 'operator', 'hr', 'employee', 'partner', 'senior']) {
      const res = await request(U[who], 'POST', '/superadmin/create-admin', form());
      assert.strictEqual(res.status, 403, who);
    }
    assert.ok(!find(/INSERT INTO users/));
  });

  await test('assigning Senior HR removes bank and insurance access', async () => {
    respond = existingUser('ADMIN');
    const res = await request(U.super, 'PUT', `/superadmin/admins/${TARGET}`, { role: 'SENIOR_HR', designation: 'Remark Operator', has_insurance: true, bank_ids: [id(9)] });
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.ok(find(/^UPDATE users SET .*designation/).params.includes('Senior HR Manager'));
    assert.strictEqual(find(/UPDATE users SET has_insurance/).params[0], false);
    assert.ok(find(/DELETE FROM admin_bank_assignments/));
    assert.ok(!find(/INSERT INTO admin_bank_assignments/));
  });

  await test('a Sub Admin cannot edit, reset or assign a Senior HR account', async () => {
    respond = existingUser('SENIOR_HR');
    assert.strictEqual((await request(U.sub, 'PUT', `/superadmin/admins/${TARGET}`, { password: 'Another1!x' })).status, 403);
    assert.strictEqual((await request(U.sub, 'PUT', `/superadmin/admins/${TARGET}`, { role: 'ADMIN' })).status, 403);
    assert.strictEqual((await request(U.sub, 'PUT', '/auth/admin/set-role', { userId: TARGET, newRole: 'ADMIN' })).status, 403);
    assert.strictEqual((await request(U.admin, 'PUT', '/auth/admin/set-role', { userId: TARGET, newRole: 'PARTNER' })).status, 403);
    respond = existingUser('EMPLOYEE');
    assert.strictEqual((await request(U.sub, 'PUT', `/superadmin/admins/${TARGET}`, { role: 'SENIOR_HR' })).status, 403);
    assert.ok(!find(/UPDATE users/));
  });

  await test('other roles are created and edited as before', async () => {
    respond = insertedUser('HR');
    assert.strictEqual((await request(U.sub, 'POST', '/superadmin/create-admin', form({ role: 'HR' }))).status, 201);
    assert.ok(find(/INSERT INTO users/).params.some(p => /^YOH-HR\d{4}$/.test(String(p))));
    assert.ok(find(/INSERT INTO hr_profiles/));
    calls.length = 0; respond = existingUser('ADMIN');
    assert.strictEqual((await request(U.sub, 'PUT', `/superadmin/admins/${TARGET}`, { designation: 'Manager' })).status, 200);
    assert.ok(find(/^UPDATE users SET .*designation/).params.includes('Manager'));
    assert.ok(!find(/DELETE FROM admin_bank_assignments/));
  });

  await test('Senior HR cannot use the Super Admin, HR or employee-management APIs', async () => {
    for (const url of ['/superadmin/admins', '/hr/employees', '/hr/candidates', '/hr/payroll/records', '/employees']) {
      assert.strictEqual((await request(U.senior, 'GET', url)).status, 403, url);
    }
  });

  server.close();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
