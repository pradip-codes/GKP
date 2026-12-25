/**
 * Access control: role matching, wallet / payout denial, wallet privacy, status changes, CSV export scope, HR selection.
 * The real routers and guards run; the database is a recording fake, so nothing real is reached.
 * Run: node src/tests/test_access_control_batch1.js
 */
const assert = require('assert');
const http = require('http');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.SKIP_DB = 'true';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

// ── Fakes, installed before anything else loads ──
const calls = [];
let respond = () => [];
const db = require('../config/database');
db.query = async (sql, params = []) => {
  calls.push({ sql: String(sql), params });
  const rows = respond(String(sql), params) || [];
  return { rows, rowCount: rows.length };
};
db.getClient = async () => ({ query: db.query, release() {} });

const email = require('../services/email/email.service');
Object.keys(email).forEach(k => { if (typeof email[k] === 'function') email[k] = async () => ({}); });
const sms = require('../services/sms/sms.service');
Object.keys(sms).forEach(k => { if (typeof sms[k] === 'function') sms[k] = async () => ({}); });

const auth = require('../middleware/authentication/auth.middleware');
let currentUser = null;
auth.authenticate = (req, res, next) => { req.user = { ...currentUser }; next(); };
auth.syncUser = (req, res, next) => next();

const walletCtrl = require('../modules/wallet/controller');
const realWallet = { ...walletCtrl };
Object.keys(walletCtrl).forEach(k => { if (typeof walletCtrl[k] === 'function') walletCtrl[k] = (req, res) => res.json({ reached: k }); });

const applications = require('../modules/crm/application.controller');

const id = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const U = {
  super: { id: id(1), role: 'SUPER_ADMIN' },
  admin: { id: id(2), role: 'ADMIN' },
  adminOperator: { id: id(3), role: 'ADMIN', designation: 'Administrative Operator' },
  employeeAdminOperator: { id: id(3), role: 'EMPLOYEE', designation: 'Administrative_Operator' },
  salesExec: { id: id(4), role: 'ADMIN', designation: 'Administrative Sales Executive' },
  panChecker: { id: id(4), role: 'ADMIN', designation: 'PAN Checker' },
  qd: { id: id(4), role: 'ADMIN', designation: 'QD Operator' },
  remark: { id: id(4), role: 'ADMIN', designation: 'Remark Operator' },
  finalStatus: { id: id(4), role: 'ADMIN', designation: 'Final Status Operator' },
  querable: { id: id(4), role: 'ADMIN', designation: 'Querable Operator' },
  kyc: { id: id(4), role: 'ADMIN', designation: 'KYC Operator' },
  cardActivation: { id: id(4), role: 'ADMIN', designation: 'Card Activation' },
  opHead: { id: id(4), role: 'EMPLOYEE', designation: 'Operational Head' },
  hr: { id: id(5), role: 'HR' },
  employee: { id: id(6), role: 'EMPLOYEE', designation: 'Telecaller' },
  partner: { id: id(7), role: 'PARTNER', PartnerId: id(8) },
  team: { id: id(7), role: 'TEAM_MEMBER', PartnerId: id(8) }
};
const APP = id(9);
const HDFC = { bank_id: 'f0b5742d-f04d-4a91-b162-6009ddf6e345', category: 'credit_card', short_code: 'HDFC', name: 'HDFC Bank' };
const isWrite = (c) => /^\s*(UPDATE|INSERT|DELETE)\b/i.test(c.sql);

let passed = 0;
const failures = [];
const test = async (name, fn) => {
  calls.length = 0; respond = () => []; currentUser = null;
  try { await fn(); passed++; console.log(`  ok - ${name}`); } catch (err) { failures.push(name); console.log(`  FAIL - ${name}\n${err.stack}`); }
};
/** Runs a handler or middleware with a fake request. Status 'next' = passed on. */
const run = async (handler, req) => {
  const out = { status: 200, body: null, sent: null };
  const res = {
    status(code) { out.status = code; return res; }, json(b) { out.body = b; return res; }, setHeader() {}, set() { return res; },
    header() { return res; }, attachment() { return res; }, type() { return res; }, send(b) { out.sent = b; return res; }, end() { return res; }, write() {}
  };
  await handler({ query: {}, params: {}, body: {}, headers: {}, ip: '127.0.0.1', get: () => '', ...req }, res, (err) => { if (err) throw err; out.status = 'next'; });
  return out;
};

const app = express();
app.use(express.json());
app.use('/wallet', require('../modules/wallet/route'));
app.use('/admin', require('../modules/admin/route'));
app.use('/auth', require('../modules/auth/route'));
app.use('/employee-management', require('../modules/employee-management/employee-management.routes'));
app.use('/hr', require('../modules/hr/hr.routes'));
app.use('/applications', require('../modules/crm/application.routes'));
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

(async () => {
  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  port = server.address().port;

  // ── 1. Role matching ──
  await test('authorize: only the account role gives admin access, never a designation', async () => {
    const pass = async (user, ...roles) => (await run(auth.authorize(...roles), { user })).status === 'next';
    for (const [name, expected] of Object.entries({ super: true, admin: true, adminOperator: true, employeeAdminOperator: false, employee: false, partner: false, team: false, hr: false })) {
      assert.strictEqual(await pass(U[name], 'ADMIN', 'SUPER_ADMIN'), expected, name);
    }
    for (const designation of ['ADMIN', 'Super_Admin', 'SUB ADMIN', 'HR', 'HR Admin']) {
      assert.strictEqual(await pass({ role: 'EMPLOYEE', designation }, 'ADMIN', 'SUPER_ADMIN', 'HR'), false, designation);
    }
    assert.ok(await pass({ role: 'SUB_ADMIN' }, 'SUPER_ADMIN'));
    assert.ok(await pass({ role: 'EMPLOYEE', designation: 'PAN Checker' }, 'ADMIN', 'PAN CHECKER'), 'a listed operator title still works');
    assert.ok(!await pass({ role: 'EMPLOYEE', designation: 'Junior PAN Checker Trainee' }, 'ADMIN', 'PAN CHECKER'), 'whole title only');
  });

  const T = id(9);
  const payoutActions = [
    ['POST', '/wallet/admin/adjust'], ['GET', '/wallet/admin/withdrawals'], ['PATCH', `/wallet/withdrawals/${T}/process`],
    ['POST', `/wallet/admin/commissions/${T}/release`], ['POST', `/wallet/admin/wallet/release/${T}`], ['GET', '/wallet/admin/commissions/pending'],
    ['POST', '/admin/withdrawal/approve'], ['POST', '/admin/withdrawal/reject'], ['POST', '/admin/wallet/adjust'], ['POST', '/admin/update-role'],
    ['PUT', '/auth/admin/set-role'], ['PUT', `/applications/${T}/commission`],
    ['PUT', `/employee-management/incentives/${T}/update-status`], ['POST', '/employee-management/incentives/bulk-update-status'],
    ['POST', '/employee-management/bonus-rules'], ['DELETE', `/employee-management/bonus-rules/${T}`],
    ['POST', '/hr/payroll/generate'], ['POST', `/hr/payroll/records/${T}/approve`], ['POST', '/hr/payroll/records/bulk-approve'],
    ['POST', `/hr/payroll/records/${T}/mark-paid`], ['POST', '/hr/payroll/adjustments'], ['PUT', `/hr/payroll/salary-structure/${T}`]
  ];
  await test('Administrative Operator: every wallet and payout action is refused before anything is written', async () => {
    for (const user of [U.adminOperator, U.employeeAdminOperator]) {
      for (const [method, url] of payoutActions) {
        calls.length = 0;
        const r = await request(user, method, url);
        assert.strictEqual(r.status, 403, `${user.role} ${method} ${url} -> ${r.status}`);
        assert.ok(!calls.some(isWrite), `${method} ${url} wrote to the database`);
      }
    }
  });
  await test('Admin and Super Admin are not refused on the same actions', async () => {
    for (const user of [U.admin, U.super]) {
      for (const [method, url] of payoutActions) {
        const r = await request(user, method, url);
        assert.notStrictEqual(r.status, 403, `${user.role} ${method} ${url}: ${JSON.stringify(r.body)}`);
      }
    }
  });
  await test('Administrative Operator sees only their own withdrawals, ledger and bank details', async () => {
    respond = (sql) => (/COUNT\(/i.test(sql) ? [{ count: 0 }] : []);
    for (const [name, all] of [['adminOperator', false], ['admin', true], ['super', true]]) {
      calls.length = 0;
      await run(realWallet.getWalletLedger, { user: U[name] });
      const own = calls.some(c => /wallet_ledger/.test(c.sql) && c.params.includes(U[name].id));
      assert.strictEqual(own, !all, `${name} ledger`);
      calls.length = 0;
      await run(realWallet.getAllBankDetails, { user: U[name] });
      assert.strictEqual(calls.some(c => /FROM partner_bank_details bd/.test(c.sql)), all, `${name} bank details`);
    }
  });

  // ── 8. Wallet privacy ──
  await test('wallet by id: owner and wallet admins only', async () => {
    const colleague = id(5);
    respond = (sql, p) => (/FROM employees WHERE user_id = \$1 UNION ALL/.test(sql) ? [{ id: p[0] === U.employee.id ? 'aaaaaaaa-0000-4000-8000-000000000001' : 'aaaaaaaa-0000-4000-8000-000000000002' }]
      // the colleague's employee row and a parent / child link exist: neither may open the wallet
      : /FROM employees/.test(sql) ? [{ id: colleague, user_id: colleague }] : [{ id: colleague, parent_partner_id: U.partner.PartnerId, user_id: colleague }]);
    for (const path of ['', '/transactions', '/case-summary']) {
      for (const name of ['employee', 'partner', 'team', 'adminOperator', 'hr']) {
        assert.strictEqual((await request(U[name], 'GET', `/wallet/${colleague}${path}`)).status, name === 'hr' ? 200 : 403, `${name}${path}`);
      }
      assert.strictEqual((await request(U.admin, 'GET', `/wallet/${colleague}${path}`)).status, 200);
    }
    assert.strictEqual((await request(U.employee, 'POST', `/wallet/${colleague}/withdraw`, { amount: 500 })).status, 403);
    const own = await run(auth.ownWalletOrAdmin('PartnerId'), { user: U.employee, params: { PartnerId: 'aaaaaaaa-0000-4000-8000-000000000001' } });
    assert.strictEqual(own.status, 'next', 'own employee id');
    assert.strictEqual((await run(auth.ownWalletOrAdmin('PartnerId'), { user: U.partner, params: { PartnerId: U.partner.PartnerId } })).status, 'next');
  });
  await test('selfOrAdmin: another employee id no longer passes', async () => {
    respond = (sql) => (/UNION ALL/.test(sql) ? [{ id: 'aaaaaaaa-0000-4000-8000-000000000001' }] : /FROM employees/.test(sql) ? [{ id: id(5), user_id: id(5) }] : []);
    assert.strictEqual((await run(auth.selfOrAdmin('id'), { user: U.employee, params: { id: id(5) } })).status, 403);
    assert.strictEqual((await run(auth.selfOrAdmin('id'), { user: U.employee, params: { id: U.employee.id } })).status, 'next');
    assert.strictEqual((await run(auth.selfOrAdmin('id'), { user: U.admin, params: { id: id(5) } })).status, 'next');
  });

  // ── 2. Status changes ──
  const world = ({ status = 'submitted', inScope = true, assignments = [HDFC], ownerPartner = U.partner.PartnerId } = {}) => (sql) => {
    if (/admin_bank_assignments aba\s+LEFT JOIN banks/.test(sql)) return assignments;
    if (/SELECT combined\.id::text AS id/.test(sql)) return inScope ? [{ id: APP }] : [];
    if (/SELECT id FROM partner_profiles WHERE user_id = \$1/.test(sql)) return [{ id: U.partner.PartnerId }];
    if (/SELECT id, status::text AS status FROM applications/.test(sql)) return [{ id: APP, status }];
    if (/FROM applications\s+WHERE id::text = \$1|SELECT a\.\*, p\.category as product_category/.test(sql)) return [{ id: APP, status, partner_id: ownerPartner, status_history: [] }];
    return [];
  };
  const appUpdates = () => calls.filter(c => /UPDATE applications/i.test(c.sql));
  const setStatus = (user, body, w) => { calls.length = 0; respond = world(w); return run(applications.updateStatus, { user, params: { id: 'BANKREF1' }, body }); };

  await test('updateStatus: who may set what', async () => {
    const cases = [
      ['partner', 'submitted', 200], ['partner', 'approved', 403], ['partner', 'APPROVED', 403], ['partner', 'commission_released', 403], ['partner', 'operational_verified', 403],
      ['team', 'approved', 403], ['employee', 'approved', 403], ['employee', 'submitted', 200], ['hr', 'submitted', 403],
      ['salesExec', 'approved', 403], ['panChecker', 'rejected', 403], ['remark', 'disbursed', 403], ['kyc', 'approved', 403], ['cardActivation', 'approved', 403], ['qd', 'in_process', 200],
      ['admin', 'operational_verified', 200], ['adminOperator', 'operational_verified', 200], ['adminOperator', 'commission_released', 403],
      ['admin', 'super_admin_approved', 403], ['opHead', 'operational_verified', 200], ['super', 'super_admin_approved', 200], ['super', 'nonsense', 400], ['admin', undefined, 400]
    ];
    for (const [name, status, expected] of cases) {
      const r = await setStatus(U[name], { status });
      assert.strictEqual(r.status, expected, `${name} -> ${status}: ${JSON.stringify(r.body)}`);
      assert.strictEqual(appUpdates().length > 0, expected === 200, `${name} -> ${status} update`);
      // the looked-up row is the one changed, not the raw :id
      if (expected === 200) assert.ok(appUpdates()[0].params.includes(APP) && !appUpdates()[0].params.includes('BANKREF1'));
    }
    assert.strictEqual((await setStatus(U.partner, { app_file_generated: 'yes' })).status, 403, 'approval through App File Generated');
  });
  await test('updateStatus: outside scope, not the owner, already decided', async () => {
    for (const name of ['admin', 'adminOperator', 'finalStatus', 'salesExec', 'employee', 'opHead']) {
      assert.strictEqual((await setStatus(U[name], { status: 'submitted' }, { inScope: false })).status, 403, name);
      assert.strictEqual(appUpdates().length, 0);
    }
    assert.strictEqual((await setStatus(U.partner, { status: 'submitted' }, { ownerPartner: id(5) })).status, 403);
    for (const name of ['partner', 'employee', 'salesExec']) {
      assert.strictEqual((await setStatus(U[name], { status: 'submitted' }, { status: 'approved' })).status, 403, `${name} reopening`);
    }
  });
  await test('bank-status: staff only, inside their banks', async () => {
    const send = (user, body, w) => { calls.length = 0; respond = world(w); return run(applications.updateBankProcessingStatus, { user, params: { id: APP }, body }); };
    for (const name of ['partner', 'team', 'employee', 'hr']) {
      assert.strictEqual((await send(U[name], { status: 'in_process' })).status, 403, name);
      assert.ok(!calls.some(isWrite));
    }
    for (const name of ['admin', 'adminOperator', 'qd', 'remark']) {
      assert.strictEqual((await send(U[name], { status: 'in_process' }, { inScope: false })).status, 403, name);
      assert.ok(!calls.some(isWrite));
      await send(U[name], { status: 'in_process' });
      assert.ok(appUpdates().length > 0, `${name} inside scope`);
    }
    for (const body of [{ status: 'approved' }, { status: 'in_process', final_status: 'Approved' }]) {
      assert.strictEqual((await send(U.remark, body)).status, 403);
      assert.ok(!calls.some(isWrite));
    }
  });
  await test('bulk status: all or nothing', async () => {
    const other = id(5);
    const send = (user, body, w) => { calls.length = 0; respond = world(w); return run(applications.bulkUpdateStatus, { user, body: { ids: [APP], status: 'in_process', ...body } }); };
    for (const name of ['partner', 'team', 'employee', 'hr']) assert.strictEqual((await send(U[name])).status, 403, name);
    assert.strictEqual((await send(U.admin, { ids: [APP, other] })).status, 403, 'one id outside the scope');
    assert.strictEqual(appUpdates().length, 0);
    assert.ok(calls.some(c => c.sql === 'ROLLBACK'));
    assert.strictEqual((await send(U.salesExec, { status: 'approved' })).status, 403);
    assert.strictEqual((await send(U.adminOperator, { status: 'commission_released' })).status, 403);
    assert.strictEqual((await send(U.admin, { status: 'nonsense' })).status, 400);
    assert.strictEqual((await send(U.admin, { ids: ["x'"] })).status, 400);
    assert.strictEqual((await send(U.admin)).status, 200);
    assert.ok(appUpdates().length > 0);
  });
  await test('status scope SQL follows the bank assignments', async () => {
    const scopeFor = async (user, assignments) => {
      await setStatus(user, { status: 'in_process' }, { assignments });
      return calls.find(c => /SELECT combined\.id::text AS id/.test(c.sql)).sql;
    };
    assert.match(await scopeFor(U.admin, [HDFC]), /combined\.bank_id = 'f0b5742d/);
    assert.match(await scopeFor(U.admin, []), /WHERE 1=1\s*$/);
    assert.match(await scopeFor(U.salesExec, []), /AND 1=0/);
    assert.match(await scopeFor(U.panChecker, []), /'sbi'/);
    assert.match(await scopeFor(U.kyc, []), /%hdfc%/);
    assert.match(await scopeFor(U.admin, [{ bank_id: null, category: 'credit_card', short_code: null, name: null }]), /1=0/);
  });

  // ── 3. CSV export ──
  const exportSql = async (user, assignments = [HDFC], query = {}) => {
    calls.length = 0;
    respond = (sql) => (/admin_bank_assignments aba\s+LEFT JOIN banks/.test(sql) ? assignments : /SELECT id FROM partner_profiles/.test(sql) ? [{ id: U.partner.PartnerId }] : []);
    await run(applications.exportApplicationsCSV, { user, query });
    const main = calls.find(c => /\) combined\s+(?=WHERE|ORDER)/.test(c.sql));
    assert.ok(main, 'export query not found');
    const [inner, tail] = main.sql.split(/\) combined\s+(?=WHERE|ORDER)/);
    const used = [...new Set([...main.sql.matchAll(/\$(\d+)/g)].map(m => Number(m[1])))].sort();
    assert.deepStrictEqual(used, main.params.map((_, i) => i + 1), 'placeholders and parameters differ');
    const halves = inner.split('UNION ALL');
    assert.strictEqual(halves.length, 2);
    for (const [, col] of tail.matchAll(/combined\.(\w+)/g)) {
      halves.forEach((h, i) => assert.ok(new RegExp(`\\b${col}\\b`).test(h), `combined.${col} missing in half ${i + 1}`));
    }
    return { tail, params: main.params };
  };
  await test('export: Super Admin unrestricted, everyone else applications in their scope', async () => {
    const all = await exportSql(U.super);
    assert.ok(!/is_application/.test(all.tail) && !/bank_id =/.test(all.tail));
    for (const name of Object.keys(U).filter(n => n !== 'super')) assert.match((await exportSql(U[name])).tail, /combined\.is_application/, name);
    for (const name of ['partner', 'team', 'employee']) {
      const e = await exportSql(U[name]);
      assert.match(e.tail, /combined\.submitted_by = \$2::uuid/, name);
      assert.strictEqual(e.params[1], U[name].id);
    }
    for (const name of ['admin', 'adminOperator', 'salesExec', 'panChecker', 'qd', 'remark', 'finalStatus', 'querable', 'kyc', 'opHead']) {
      const { tail } = await exportSql(U[name]);
      assert.match(tail, /combined\.bank_id = 'f0b5742d/, name);
      assert.match(tail, /NOT LIKE|NOT \(LOWER\(COALESCE\(combined\.bank_name, ''\)\) LIKE '%tata%'/, `${name} Tata`);
    }
  });
  await test('export: operator queues, and strict results when nothing is assigned', async () => {
    assert.match((await exportSql(U.panChecker)).tail, /pan_check, 'no'\)\) = 'no'/);
    assert.match((await exportSql(U.qd)).tail, /%physical%/);
    assert.match((await exportSql(U.remark)).tail, /%pan%reject%/);
    assert.match((await exportSql(U.finalStatus)).tail, /dispatch complete/);
    assert.match((await exportSql(U.querable)).tail, /technical_error/);
    assert.match((await exportSql(U.kyc)).tail, /kyc_open_with_link/);
    assert.match((await exportSql(U.salesExec)).tail, /%punch%/);
    assert.match((await exportSql(U.salesExec, [])).tail, /1=0/);
    assert.match((await exportSql(U.panChecker, [])).tail, /'sbi'/);
  });
  await test('export: a failed assignment lookup fails the export', async () => {
    respond = (sql) => { if (/admin_bank_assignments/.test(sql)) throw new Error('lookup failed'); return []; };
    await assert.rejects(run(applications.exportApplicationsCSV, { user: U.admin }), /lookup failed/);
    assert.ok(!calls.some(c => /\) combined/.test(c.sql)));
  });

  // ── 5. HR selection ──
  await test('candidate selection never changes a Partner / Admin account', async () => {
    const candidate = { id: id(9), full_name: 'Test Person', mobile_number: '9000000000', email_id: 'a@example.com', reference_code: 'CAND1', interview_status: 'SELECTED' };
    const body = { offered_designation: 'Telecaller', offered_department: 'Sales', offered_salary: 20000, joining_date: '2027-01-04', employment_type: 'Full Time' };
    const select = (users) => {
      calls.length = 0;
      respond = (sql) => {
        if (/FROM employee_candidates/.test(sql)) return [candidate];
        if (/EXISTS \(SELECT 1 FROM partner_profiles/.test(sql)) return users;
        if (/UPDATE users SET status|INSERT INTO users|INSERT INTO employees/.test(sql)) return [{ id: id(6), employee_id: 'CAND1' }];
        return [];
      };
      return request(U.hr, 'POST', `/hr/candidates/${candidate.id}/select`, body);
    };
    const accountWrites = () => calls.filter(c => /UPDATE users|INSERT INTO (users|employees)|DELETE FROM/i.test(c.sql));
    const blocked = [
      ...['PARTNER', 'TEAM_MEMBER', 'ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'HR', 'KYC_OPERATOR'].map(role => [{ id: id(7), role, is_partner: false }]),
      [{ id: id(6), role: 'EMPLOYEE', is_partner: true }],
      [{ id: id(6), role: 'EMPLOYEE', is_partner: false }, { id: id(7), role: 'PARTNER', is_partner: true }],
      [{ id: id(6), role: 'EMPLOYEE', is_partner: false }, { id: id(5), role: 'EMPLOYEE', is_partner: false }]
    ];
    for (const users of blocked) {
      const r = await select(users);
      assert.strictEqual(r.status, 409, `${JSON.stringify(users)} -> ${r.status} ${JSON.stringify(r.body)}`);
      assert.strictEqual(accountWrites().length, 0);
    }
    for (const users of [[], [{ id: id(6), role: 'EMPLOYEE', is_partner: false }]]) {
      const r = await select(users);
      assert.ok(r.status < 300, `normal selection: ${r.status} ${JSON.stringify(r.body)}`);
      assert.ok(accountWrites().some(c => /INSERT INTO employees/.test(c.sql)));
      assert.ok(!calls.some(c => /DELETE FROM partner_profiles/.test(c.sql)));
    }
  });

  server.close();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
