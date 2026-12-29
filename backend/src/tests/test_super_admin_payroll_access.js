/**
 * Who may use the payroll routes behind Super Admin > Employees > Payroll (HRPayroll.jsx).
 * The real routers and guards run; the database is a recording fake, so nothing real is reached.
 * Run: node src/tests/test_super_admin_payroll_access.js
 */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.SKIP_DB = 'true';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const calls = [];
let respond = () => [];
const db = require('../config/database');
db.query = async (sql, params = []) => {
  calls.push(String(sql));
  const rows = respond(String(sql), params) || [];
  return { rows, rowCount: rows.length };
};
db.getClient = async () => ({ query: db.query, release() {} });

const auth = require('../middleware/authentication/auth.middleware');
let currentUser = null;
auth.authenticate = (req, res, next) => { req.user = { ...currentUser }; next(); };
auth.syncUser = (req, res, next) => next();

const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/jwt.js');
const id = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const T = id(8);
const U = {
  super: { id: id(1), role: 'SUPER_ADMIN' },
  // Same shape as syncUser produces: a Sub Admin looks like a Super Admin to role checks
  sub: { id: id(2), role: 'SUPER_ADMIN', actual_role: 'SUB_ADMIN', is_sub_admin: true },
  admin: { id: id(3), role: 'ADMIN' },
  operator: { id: id(3), role: 'ADMIN', designation: 'Administrative Operator' },
  hr: { id: id(4), role: 'HR' },
  senior: { id: id(5), role: 'SENIOR_HR' },
  employee: { id: id(6), role: 'EMPLOYEE' },
  partner: { id: id(7), role: 'PARTNER' }
};

// Every request of HRPayroll.jsx
const READS = ['/records', '/payslip-requests', '/documents', '/employees', '/overtime', '/adjustments', `/salary-structure/${T}`].map((u) => ['GET', `/hr/payroll${u}`]);
const WRITES = [
  ['POST', '/generate'], ['POST', `/records/${T}/approve`], ['POST', `/records/${T}/reject`], ['POST', `/records/${T}/mark-paid`], ['POST', '/records/bulk-approve'],
  ['POST', `/payslip-requests/${T}/approve`], ['POST', `/payslip-requests/${T}/reject`], ['PUT', `/salary-structure/${T}`],
  ['POST', '/overtime'], ['POST', '/adjustments'], ['DELETE', `/adjustments/${T}`], ['POST', '/documents']
].map(([method, u]) => [method, `/hr/payroll${u}`]);
const PDF = ['GET', `/senior-hr/payroll/records/${T}/pdf`];
const CSV = ['GET', '/senior-hr/payroll/export?month=2026-01'];

const app = express();
app.use(require('../middleware/authorization/subAdminExportGuard.middleware')); // before the routers, as in server.js
app.use(express.json());
app.use('/hr', require('../modules/hr/hr.routes'));
app.use('/senior-hr', require('../modules/senior-hr/senior-hr.routes'));
app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message })); // eslint-disable-line no-unused-vars

let port;
const request = async (who, [method, url], { token } = {}) => {
  currentUser = U[who];
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${jwt.sign({ id: U[who].id, role: token }, JWT_SECRET)}` }) },
    body: method === 'GET' ? undefined : '{}'
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  let body = null;
  try { body = JSON.parse(buffer.toString()); } catch (_) { /* a file */ }
  return { status: res.status, type: res.headers.get('content-type') || '', buffer, body };
};

let passed = 0;
const test = async (name, work) => {
  calls.length = 0; respond = () => [];
  try { await work(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { console.error(`  FAILED - ${name}\n`, err); process.exit(1); }
};
const refused = async (who, routes) => {
  for (const route of routes) {
    calls.length = 0;
    assert.strictEqual((await request(who, route)).status, 403, `${who} ${route.join(' ')}`);
    assert.strictEqual(calls.length, 0, `${who} ${route.join(' ')}: refused before any query`);
  }
};
const reached = async (who, routes) => {
  for (const route of routes) {
    const { status, body } = await request(who, route);
    assert.ok(![401, 403].includes(status), `${who} ${route.join(' ')}: ${status} ${JSON.stringify(body)}`);
    // The router has the route: Express itself answers an unknown one without JSON
    assert.ok(body, `${who} ${route.join(' ')} does not exist`);
  }
};

(async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  port = server.address().port;

  await test('the list above holds every request of HRPayroll.jsx', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../../../frontend/src/modules/hr/payroll/HRPayroll.jsx'), 'utf8');
    const found = [...source.matchAll(/api\.(get|post|put|patch|delete)\(\s*['`]([^'`]+)['`]/g)].map(([, method, url]) => `${method.toUpperCase()} ${url}`);
    assert.strictEqual(found.length, 16, 'a request was added or removed: update the lists above');
    const known = [...READS, ...WRITES].map((r) => r.join(' '));
    for (const call of found) {
      const rx = new RegExp(`^${call.replace(/\$\{action\}/g, '§').replace(/\$\{\w+\}/g, T).replace(/§/g, '[a-z-]+')}$`);
      assert.ok(known.some((k) => rx.test(k)), `not covered: ${call}`);
    }
  });

  await test('Super Admin reaches every payroll route', async () => {
    await reached('super', [...READS, ...WRITES]);
    for (const route of READS.slice(0, 6)) assert.strictEqual((await request('super', route)).status, 200, route.join(' '));
  });

  // One person with a salary and a payroll of January 2026
  const january = (sql) => {
    if (/AS today_date/.test(sql)) return [{ today_date: '2026-12-25' }];
    if (/SELECT offered_salary FROM employees/.test(sql)) return [{ offered_salary: '25000' }];
    if (/AS emp_code, e\.full_name, e\.designation, e\.department, e\.joining_date/.test(sql)) return [{ emp_code: 'CAND1', full_name: 'Test Person', designation: 'TC' }];
    if (/SELECT pr\.\*, e\.full_name/.test(sql)) {
      return [{ id: T, employee_id: T, full_name: 'Test Person', code: 'CAND1', year: 2026, month: 1, status: 'PAID', gross_earnings: '25000', total_deductions: '0', net_pay: '25000', earnings: [{ label: 'Basic', amount: 25000 }], deductions: [], attendance_summary: { workingDays: 26 } }];
    }
    if (/^SELECT x\.\* FROM/.test(sql)) return [{ code: 'CAND1', full_name: 'Test Person', status: 'PAID', offered_salary: 25000, gross: 25000, deductions_total: 0, net_pay: 25000 }];
    return [];
  };

  await test('Super Admin gets a real payslip PDF and the CSV', async () => {
    respond = january;
    const pdf = await request('super', PDF, { token: 'SUPER_ADMIN' });
    assert.deepStrictEqual([pdf.status, pdf.type, pdf.buffer.subarray(0, 5).toString()], [200, 'application/pdf', '%PDF-'], JSON.stringify(pdf.body));
    const csv = await request('super', CSV, { token: 'SUPER_ADMIN' });
    assert.strictEqual(csv.status, 200, JSON.stringify(csv.body));
    assert.match(csv.type, /text\/csv/);
    assert.match(csv.buffer.toString(), /"Employee code"[\s\S]*"CAND1","Test Person"/);
  });

  await test('Sub Admin gets no payslip PDF and no CSV, from the export guard and from the router', async () => {
    respond = january;
    for (const route of [PDF, CSV]) {
      const guarded = await request('sub', route, { token: 'SUB_ADMIN' });
      assert.deepStrictEqual([guarded.status, guarded.body.code], [403, 'SUB_ADMIN_EXPORT_RESTRICTED'], route.join(' '));
    }
    await refused('sub', [PDF, CSV]); // without the guard
    assert.strictEqual(calls.length, 0);
  });

  await test('HR and Admin keep the payroll routes, without PDF and CSV; Administrative Operators only read', async () => {
    for (const who of ['hr', 'admin']) {
      await reached(who, [...READS, ...WRITES]);
      await refused(who, [PDF, CSV]);
    }
    await reached('operator', READS);
    await refused('operator', WRITES);
  });

  await test('Senior HR keeps PDF and CSV and stays out of /hr/payroll; employees and partners reach nothing', async () => {
    respond = january;
    for (const route of [PDF, CSV]) assert.strictEqual((await request('senior', route, { token: 'SENIOR_HR' })).status, 200, route.join(' '));
    respond = () => [];
    await refused('senior', [...READS, ...WRITES]);
    for (const who of ['employee', 'partner']) await refused(who, [...READS, ...WRITES, PDF, CSV]);
  });

  server.close();
  console.log(`\n${passed} passed, 0 failed`);
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
