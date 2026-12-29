/**
 * Senior HR: Super Admin control of the role, protection of Senior HR accounts, and the read-only command center API.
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
app.use('/senior-hr', require('../modules/senior-hr/senior-hr.routes'));
app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message })); // eslint-disable-line no-unused-vars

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

  const COMMAND_CENTER = ['/overview', '/branches', '/employees', `/employees/${TARGET}`, `/employees/${TARGET}/attendance`, `/employees/${TARGET}/work`].map(u => `/senior-hr${u}`);
  // Answers for the queries of the command center: one active person in a branch the code does not know
  const staff = (sql) => {
    if (/SELECT branch, COUNT/.test(sql)) return [{ branch: 'BHOSARI', staff: 1 }, { branch: null, staff: 2 }];
    if (/AS kyc_incomplete/.test(sql)) return [{ kyc_incomplete: 1, kyc_review: 0, onboarding: 0, joined_this_month: 0, today: '2026-12-25' }];
    if (/p\.today_status, COUNT/.test(sql)) return [{ branch: 'BHOSARI', department: 'Sales', today_status: 'LATE', n: 1, hr: 0 }, { branch: null, department: 'Sales', today_status: 'NOT_MARKED', n: 2, hr: 1 }];
    if (/AS total/.test(sql) && /FROM people/.test(sql)) return [{ total: 3 }];
    if (/AS employee_ids/.test(sql)) return [{ employee_ids: [TARGET], user_ids: [id(9)] }];
    if (/AS pan_number/.test(sql)) return [{ id: TARGET, full_name: 'Test Person', pan: 'REJECTED', pan_reason: 'Blurred', aadhaar: 'APPROVED', aadhaar_reason: 'old reason', bank: 'APPROVED', video: 'APPROVED', overall: 'REJECTED', pan_number: 'ABCDE1234F', aadhaar_number: '1234 5678 9012', bank_number: '001122334455' }];
    if (/::text AS today\s*$/.test(sql)) return [{ today: '2026-12-25' }];
    return [];
  };

  await test('only Senior HR and a real Super Admin can open the command center', async () => {
    respond = staff;
    for (const url of COMMAND_CENTER) {
      for (const who of ['sub', 'admin', 'operator', 'hr', 'employee', 'partner']) {
        calls.length = 0;
        assert.strictEqual((await request(U[who], 'GET', url)).status, 403, `${who} ${url}`);
        assert.strictEqual(calls.length, 0, 'refused before any query');
      }
      for (const who of ['senior', 'super']) assert.strictEqual((await request(U[who], 'GET', url)).status, 200, `${who} ${url}`);
    }
  });

  await test('the command center only reads', async () => {
    respond = staff;
    for (const url of COMMAND_CENTER) await request(U.senior, 'GET', url);
    assert.ok(calls.length > 0);
    for (const c of calls) assert.ok(/^\s*(SELECT|WITH)\b/.test(c.sql) && !/\b(INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b/.test(c.sql), c.sql.slice(0, 80));
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.strictEqual((await request(U.senior, method, `/senior-hr/employees/${TARGET}`)).status, 404);
  });

  await test('branches come from staff records, with "Not set" last', async () => {
    respond = staff;
    const { data } = (await request(U.senior, 'GET', '/senior-hr/overview')).body;
    assert.ok(data.branches.some(b => b.value === 'BHOSARI' && b.label === 'Bhosari'));
    assert.deepStrictEqual(data.branches[data.branches.length - 1], { value: 'NOT_SET', label: 'Not set', staff: 2 });
    assert.strictEqual(data.kpis.active_staff, data.branch_split.reduce((n, b) => n + b.total, 0));
    assert.deepStrictEqual([data.today.late, data.today.not_marked, data.today.checked_in, data.kpis.hr_staff], [1, 2, 1, 1]);
  });

  await test('directory filters and search are passed as parameters', async () => {
    respond = staff;
    const hostile = "x'%; DROP TABLE users";
    const res = await request(U.senior, 'GET', `/senior-hr/employees?branch=%20bhosari%20&status=ONBOARDING&attendance=LATE&team=HR&kyc=NONSENSE&search=${encodeURIComponent(hostile)}`);
    assert.strictEqual(res.status, 200);
    for (const c of calls) assert.ok(!/DROP TABLE|NONSENSE/.test(c.sql));
    const count = calls.find(c => /AS total/.test(c.sql));
    assert.deepStrictEqual(count.params.slice(0, 3), ['BHOSARI', 'ONBOARDING', 'LATE']);
    assert.ok(count.params.includes("%x'\\%;%"), 'the percent sign is escaped');
    calls.length = 0;
    await request(U.senior, 'GET', '/senior-hr/employees?branch=NOT_SET');
    assert.ok(calls.every(c => /p\.branch IS NULL/.test(c.sql)) && calls[0].params[0] === 'ACTIVE');
  });

  await test('the drawer masks identity numbers and shows a reason only when rejected', async () => {
    respond = staff;
    const res = await request(U.senior, 'GET', `/senior-hr/employees/${TARGET}`);
    assert.ok(!/ABCDE1234F|1234 ?5678|001122334455|old reason/.test(JSON.stringify(res.body)));
    assert.deepStrictEqual(res.body.data.kyc.items.map(i => i.number && i.number.slice(-4)), ['234F', '9012', '4455', null]);
    assert.strictEqual(res.body.data.kyc.items[0].reason, 'Blurred');
    respond = () => [];
    assert.strictEqual((await request(U.senior, 'GET', `/senior-hr/employees/${TARGET}`)).status, 404);
    assert.strictEqual((await request(U.senior, 'GET', '/senior-hr/employees/not-an-id')).status, 400);
  });

  const ATTENDANCE_READS = ['/today', '/history', '/history/export', '/exemptions'];
  const ATTENDANCE_WRITES = ['/mark', '/re-attendance', '/exemptions', `/exemptions/${TARGET}/revoke`];
  const markBody = { employee_id: TARGET, date: '2026-01-05', status: 'PRESENT', check_in: '09:30', reason: 'System was down' };
  // own: the target belongs to the caller
  const attendance = (own) => (sql) => {
    if (/AS employee_ids/.test(sql)) return [{ employee_ids: [TARGET], user_ids: [] }];
    if (/WITH me AS/.test(sql)) return own ? [{ id: TARGET }] : [];
    if (/AS joining_date/.test(sql)) return [{ id: TARGET, code: 'T1', full_name: 'Test Person', joining_date: '2025-01-01' }];
    if (/SELECT employee_id, is_active FROM environment_bypass_approvals/.test(sql)) return [{ employee_id: TARGET, is_active: true }];
    if (/AS today_date/.test(sql)) return [{ today_date: '2026-12-25' }];
    if (/INSERT INTO employee_attendance/.test(sql)) return [{ id: id(9), employee_id: TARGET }];
    return [];
  };
  const wrote = () => calls.filter(c => /\b(INSERT INTO|UPDATE)\s+(employee_attendance|environment_bypass_approvals)\b/.test(c.sql));

  await test('attendance: every other role is refused before any query', async () => {
    for (const who of ['sub', 'admin', 'operator', 'hr', 'employee', 'partner']) {
      for (const url of ATTENDANCE_READS) assert.strictEqual((await request(U[who], 'GET', `/senior-hr/attendance${url}`)).status, 403, `${who} ${url}`);
      for (const url of ATTENDANCE_WRITES) assert.strictEqual((await request(U[who], 'POST', `/senior-hr/attendance${url}`, markBody)).status, 403, `${who} ${url}`);
    }
    assert.strictEqual(calls.length, 0);
  });

  await test('attendance: nobody can change their own record', async () => {
    respond = attendance(true);
    for (const who of ['senior', 'super']) {
      for (const url of ATTENDANCE_WRITES) assert.strictEqual((await request(U[who], 'POST', `/senior-hr/attendance${url}`, markBody)).status, 403, `${who} ${url}`);
    }
    assert.deepStrictEqual(wrote(), []);
  });

  await test('attendance: a valid mark is saved in Indian time, an invalid one is refused', async () => {
    respond = attendance(false);
    const res = await request(U.senior, 'POST', '/senior-hr/attendance/mark', markBody);
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.strictEqual(wrote()[0].params[2].toISOString(), '2026-01-05T04:00:00.000Z');
    calls.length = 0;
    for (const wrong of [{ date: '2999-01-01' }, { date: '2026-02-31' }, { date: '2024-12-31' }, { status: 'PAID' }, { reason: '' }, { check_in: '' }, { check_out: '09:00' }, { employee_id: 'x' }]) {
      assert.strictEqual((await request(U.senior, 'POST', '/senior-hr/attendance/mark', { ...markBody, ...wrong })).status, 400, JSON.stringify(wrong));
    }
    assert.deepStrictEqual(wrote(), []);
  });

  await test('attendance reports without a branch run the same filter as before', async () => {
    const reports = require('../modules/attendance-reports/attendance-reports.service');
    respond = () => [{}];
    await reports.getAttendanceReports({ startDate: '2026-01-01', endDate: '2026-01-02' });
    assert.ok(calls.every(c => !/e\.branch_key (=|IS)/.test(c.sql)));
    calls.length = 0;
    await reports.getAttendanceReports({ startDate: '2026-01-01', endDate: '2026-01-02', branch: 'BHOSARI' });
    assert.ok(calls.some(c => /e\.branch_key = \$/.test(c.sql) && c.params.includes('BHOSARI')));
  });

  const PAYROLL_READS = ['/records?month=2026-01', '/plan?month=2026-01', '/export?month=2026-01', `/records/${TARGET}/pdf`, '/requests'];
  const PAYROLL_WRITES = ['/generate', '/records/approve', `/records/${TARGET}/approve`, `/records/${TARGET}/reject`, `/records/${TARGET}/recalculate`, `/requests/${TARGET}/review`];
  // own: the payroll belongs to the caller. record: changes to the saved payroll
  const payrollDb = (own, record = {}) => (sql) => {
    if (/AS today_date/.test(sql)) return [{ today_date: '2026-12-25' }];
    if (/AS employee_ids/.test(sql)) return [{ employee_ids: [TARGET], user_ids: [] }];
    if (/WITH me AS/.test(sql)) return own ? [{ id: TARGET }] : [];
    if (/SELECT pr\.\*, e\.full_name/.test(sql)) return [{ id: TARGET, employee_id: TARGET, full_name: 'Test Person', year: 2026, month: 1, status: 'PENDING_APPROVAL', gross_earnings: '0', total_deductions: '0', net_pay: '0', ...record }];
    if (/SELECT employee_id, year, month FROM payslip_requests/.test(sql)) return [{ employee_id: TARGET, year: 2026, month: 1 }];
    if (/UPDATE payroll_records SET status = 'APPROVED'/.test(sql)) return [{ id: TARGET }];
    return [];
  };
  const payrollWrites = () => calls.filter(c => /\b(INSERT INTO|UPDATE)\s+(payroll_records|payslip_requests|employee_salary_structures|employees)\b/.test(c.sql));
  const payrollBody = { action: 'APPROVE', reason: 'Checked by hand' };

  await test('payroll: every other role is refused before any query', async () => {
    for (const who of ['sub', 'admin', 'operator', 'hr', 'employee', 'partner']) {
      for (const url of PAYROLL_READS) assert.strictEqual((await request(U[who], 'GET', `/senior-hr/payroll${url}`)).status, 403, `${who} ${url}`);
      for (const url of PAYROLL_WRITES) assert.strictEqual((await request(U[who], 'POST', `/senior-hr/payroll${url}`)).status, 403, `${who} ${url}`);
    }
    assert.strictEqual(calls.length, 0);
  });

  await test('payroll: nobody can approve, reject or recalculate their own', async () => {
    respond = payrollDb(true);
    for (const who of ['senior', 'super']) {
      for (const url of PAYROLL_WRITES.slice(2)) assert.strictEqual((await request(U[who], 'POST', `/senior-hr/payroll${url}`, payrollBody)).status, 403, `${who} ${url}`);
      const batch = await request(U[who], 'POST', '/senior-hr/payroll/records/approve', { record_ids: [TARGET] });
      assert.deepStrictEqual([batch.body.data.approved, batch.body.data.failed.length], [0, 1]);
    }
    assert.deepStrictEqual(payrollWrites(), []);
  });

  await test('payroll: approval waits for the end of the month and for unchanged amounts', async () => {
    const approve = () => request(U.senior, 'POST', `/senior-hr/payroll/records/${TARGET}/approve`);
    respond = payrollDb(false, { month: 12 });
    assert.strictEqual((await approve()).status, 409, 'running month');
    respond = payrollDb(false, { net_pay: '500' });
    assert.strictEqual((await approve()).status, 409, 'saved amount differs from the calculation');
    for (const status of ['REJECTED', 'APPROVED', 'PAID']) { respond = payrollDb(false, { status }); assert.strictEqual((await approve()).status, 409, status); }
    assert.deepStrictEqual(payrollWrites(), []);
    respond = payrollDb(false);
    const unset = await approve();
    assert.deepStrictEqual([unset.status, /No salary is set/.test(unset.body.message)], [409, true]);
    assert.deepStrictEqual(payrollWrites(), []);
    // With a salary, and saved amounts equal to the calculation
    const withSalary = (record) => (sql) => (/SELECT offered_salary FROM employees/.test(sql) ? [{ offered_salary: '25000' }] : payrollDb(false, record)(sql));
    respond = withSalary();
    const now = await require('../modules/payroll/payroll.service').computePayroll(TARGET, 2026, 1);
    respond = withSalary({ gross_earnings: now.grossEarnings, total_deductions: now.totalDeductions, net_pay: now.netPay });
    const res = await approve();
    assert.strictEqual(res.status, 200, JSON.stringify(res.body));
    assert.strictEqual(payrollWrites().length, 1);
  });

  await test('payroll: no route marks a salary as paid or edits it, and an empty list is not everyone', async () => {
    respond = payrollDb(false);
    for (const url of [`/records/${TARGET}/mark-paid`, `/records/${TARGET}/paid`, `/salary-structure/${TARGET}`]) {
      for (const method of ['POST', 'PUT', 'PATCH']) assert.strictEqual((await request(U.senior, method, `/senior-hr/payroll${url}`)).status, 404, `${method} ${url}`);
    }
    for (const ids of [undefined, [], ['x'], Array(51).fill(TARGET)]) assert.strictEqual((await request(U.senior, 'POST', '/senior-hr/payroll/generate', { month: '2026-01', employee_ids: ids })).status, 400);
    // The only id given is not due, so nothing may be generated
    assert.strictEqual((await request(U.senior, 'POST', '/senior-hr/payroll/generate', { month: '2026-01', employee_ids: [TARGET] })).body.data.generated, 0);
    assert.deepStrictEqual(payrollWrites(), []);
  });

  server.close();
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
