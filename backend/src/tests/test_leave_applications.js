/**
 * Leave applications on real SQL: who may do what, dates, mixed days, details, withdrawing, overlaps, two profiles of one person, attendance and salary.
 * The database is an in-process Postgres (PGlite) that exists only in memory. Your own database is never opened.
 * PGLITE_DIR: see test_salary_incentive_flow.js.
 */
const assert = require('assert');
const http = require('http');
const path = require('path');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.SKIP_DB = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';

let PGlite;
let uuid;
try {
  const dir = process.env.PGLITE_DIR || '@electric-sql/pglite';
  ({ PGlite } = require(process.env.PGLITE_DIR ? path.join(dir, 'dist/index.cjs') : dir));
  ({ uuid_ossp: uuid } = require(process.env.PGLITE_DIR ? path.join(dir, 'dist/contrib/uuid_ossp.cjs') : `${dir}/contrib/uuid_ossp`));
} catch (err) {
  console.log(`SKIPPED: PGlite is not installed (see the top of this file). ${err.code || err.message}`);
  process.exit(0);
}

const pg = new PGlite({ extensions: { uuid_ossp: uuid } });
const run = async (sql, params) => {
  const res = params?.length ? await pg.query(sql, params.map((p) => (p === undefined ? null : p))) : (await pg.exec(sql)).at(-1) || { rows: [] };
  return { rows: res.rows, rowCount: res.rows.length || res.affectedRows || 0 };
};
// One connection stands for all. A transaction keeps it until it ends; only its own pool queries come in between.
let turn = Promise.resolve();
const { AsyncLocalStorage } = require('async_hooks');
const scope = new AsyncLocalStorage();
let failNext = null; // a RegExp: the next statement that matches it fails
const checked = (sql, params) => {
  if (failNext?.test(sql)) { failNext = null; throw new Error('simulated database error'); }
  return run(sql, params);
};
const takeTurn = () => { let done; const before = turn; turn = new Promise((resolve) => { done = resolve; }); return before.then(() => done); };
const query = async (sql, params) => {
  if (scope.getStore()?.open) return checked(sql, params);
  const done = await takeTurn();
  try { return await checked(sql, params); } finally { done(); }
};
const getClient = async () => {
  const state = { open: false }; // of this request from here on; the file upload loses an earlier one
  scope.enterWith(state);
  let done;
  return {
    release() {},
    query: async (sql, params) => {
      if (sql === 'BEGIN') { done = await takeTurn(); state.open = true; return run(sql); }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') { if (!state.open) return { rows: [] }; try { return await run(sql); } finally { state.open = false; done(); } }
      return checked(sql, params);
    }
  };
};
const stub = (file, exports) => { const p = require.resolve(file); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../config/database', { query, getClient, pool: { on() {}, query } });
const logged = [];
const note = (...args) => logged.push(args.map(String).join(' '));
stub('../config/logger', { info() {}, debug() {}, http() {}, warn: note, error: note });
stub('../modules/notifications/service.js', { notify: async () => {}, createNotification: async () => {} });
stub('../services/email/email.service.js', { sendEmail: async () => { throw new Error('no email in this test'); } });
const audits = [];
stub('../modules/admin/audit.service.js', { logAction: async (user, action, target, details) => { audits.push({ action, target, details }); } });
stub('../middleware/authentication/jwtAuth.middleware.js', (req, res, next) => { req.user = JSON.parse(req.headers['x-user']); next(); });

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [TC, TWIN, TL, MGR, GONE, SOLO, BOSS, NEWBIE, SENIOR] = Array.from({ length: 9 }, (_, i) => id(i + 1));
const U = { tc: id(101), tl: id(103), mgr: id(104), gone: id(105), solo: id(106), boss: id(107), newbie: id(108), snr: id(109), admin: id(150), sub: id(151), senior: id(152), partner: id(153) };
const as = (key, role = 'EMPLOYEE', extra = {}) => ({ id: U[key], role, ...extra });
const admin = as('admin', 'SUPER_ADMIN');
const sub = as('sub', 'SUPER_ADMIN', { is_sub_admin: true, actual_role: 'SUB_ADMIN' });

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const shift = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** The first Monday at least `days` days from now. Sundays are the weekly off here. */
const monday = (days) => { let day = shift(today, days); while (weekday(day) !== 1) day = shift(day, 1); return day; };
/** A day in the last week that is not a Sunday, `skip` such days back. */
const pastDay = (skip = 0) => { let day = shift(today, -1); for (let n = skip; weekday(day) === 0 || n > 0; day = shift(day, -1)) if (weekday(day) !== 0) n -= 1; return day; };

const SCHEMA = `
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  SET TIME ZONE 'UTC';
  CREATE TABLE users (id UUID PRIMARY KEY, full_name TEXT, role TEXT, email TEXT, mobile TEXT, department TEXT, designation TEXT, branch_office TEXT);
  CREATE TABLE employee_candidates (id UUID PRIMARY KEY, reference_code TEXT, offered_salary NUMERIC, mobile_number TEXT, updated_at TIMESTAMPTZ);
  CREATE TABLE employees (id UUID PRIMARY KEY, user_id UUID REFERENCES users(id), candidate_id UUID, employee_id TEXT, full_name TEXT, designation VARCHAR(100), department TEXT, mobile_number TEXT, email_id TEXT,
    employee_status TEXT DEFAULT 'ACTIVE', activation_status TEXT, offered_salary NUMERIC(12,2), joining_date DATE, company_name TEXT, branch_office TEXT, created_at TIMESTAMPTZ DEFAULT '2025-01-01', updated_at TIMESTAMPTZ);
  CREATE TABLE employee_joining_details (employee_id UUID, offered_salary NUMERIC, designation TEXT, updated_at TIMESTAMPTZ);
  CREATE TABLE employee_hierarchy (id UUID DEFAULT uuid_generate_v4(), employee_id UUID NOT NULL, team_leader_id UUID, manager_id UUID, senior_manager_id UUID, branch_head_id UUID, assigned_at TIMESTAMPTZ DEFAULT NOW(), is_active BOOLEAN DEFAULT true);
  CREATE TABLE employee_salary_structures (id UUID, employee_id UUID, basic NUMERIC, da NUMERIC, hra NUMERIC, conveyance NUMERIC, medical_allowance NUMERIC, special_allowance NUMERIC, other_fixed_allowance NUMERIC, effective_from DATE, is_active BOOLEAN);
  CREATE TABLE admin_working_hour_holidays (holiday_date DATE, is_active BOOLEAN DEFAULT true, scope_type TEXT DEFAULT 'GLOBAL', user_id UUID, designations TEXT[], roles TEXT[]);
  CREATE TABLE employee_attendance (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID NOT NULL REFERENCES employees(id), attendance_date DATE NOT NULL, check_in_time TIMESTAMPTZ, check_out_time TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL CHECK (status IN ('PRESENT', 'LATE', 'ABSENT', 'HALF_DAY', 'HOLIDAY', 'LEAVE', 'PART_TIME', 'FULL_TIME')), attendance_type VARCHAR(20) DEFAULT 'FULL_TIME',
    verification_status VARCHAR(20) CHECK (verification_status IN ('VERIFIED', 'FAILED', 'MANUAL')), verification_reference TEXT,
    source VARCHAR(30) CHECK (source IN ('WEB', 'MOBILE', 'SUPER_ADMIN_MANUAL', 'ADMIN_MANUAL', 'SYSTEM')), is_re_attendance BOOLEAN DEFAULT false, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ, UNIQUE (employee_id, attendance_date));
  CREATE TABLE payslip_requests (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID, payroll_record_id UUID, month INTEGER, year INTEGER, status TEXT, updated_at TIMESTAMPTZ);
  CREATE TABLE payroll_records (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID NOT NULL, month INTEGER NOT NULL, year INTEGER NOT NULL, working_days INTEGER, present_days NUMERIC, leave_days NUMERIC, lop_days NUMERIC,
    late_count INTEGER, incentive_amount NUMERIC(12,2), overtime_amount NUMERIC(12,2), overtime_hours NUMERIC, bonus_amount NUMERIC(12,2), other_earnings_amount NUMERIC(12,2), advance_recovery_amount NUMERIC(12,2), earnings JSONB,
    deductions JSONB, employer_contributions JSONB, attendance_summary JSONB, gross_earnings NUMERIC(12,2), total_deductions NUMERIC(12,2), net_pay NUMERIC(12,2), status VARCHAR(20), rejection_reason TEXT, generated_by UUID,
    company_name TEXT, approved_by UUID, approved_at TIMESTAMPTZ, paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE (employee_id, year, month));

  INSERT INTO users (id, full_name, role, email, mobile) VALUES
    ('${U.tc}', 'Asha TC', 'EMPLOYEE', 'asha@x.test', '9000000001'), ('${U.tl}', 'Tara TL', 'EMPLOYEE', 'tl@x.test', '9000000003'), ('${U.mgr}', 'Mohan Manager', 'EMPLOYEE', 'mgr@x.test', '9000000004'),
    ('${U.gone}', 'Gita Gone', 'EMPLOYEE', 'gone@x.test', '9000000005'), ('${U.solo}', 'Sam Solo', 'EMPLOYEE', 'solo@x.test', '9000000006'), ('${U.boss}', 'Bala Boss', 'EMPLOYEE', 'boss@x.test', '9000000007'),
    ('${U.newbie}', 'Nina New', 'EMPLOYEE', 'new@x.test', '9000000008'), ('${U.snr}', 'Sima Senior', 'EMPLOYEE', 'sima@x.test', '9000000009'), ('${U.admin}', 'Admin', 'SUPER_ADMIN', 'admin@x.test', NULL), ('${U.sub}', 'Sub', 'SUB_ADMIN', 'sub@x.test', NULL),
    ('${U.senior}', 'Senior HR', 'SENIOR_HR', 'shr@x.test', NULL), ('${U.partner}', 'Partner', 'PARTNER', 'p@x.test', NULL);
  INSERT INTO employees (id, user_id, employee_id, full_name, designation, mobile_number, email_id, offered_salary, joining_date, employee_status) VALUES
    ('${TC}', '${U.tc}', 'CAND1', 'Asha TC', 'Telecaller', '9000000001', 'asha@x.test', 30000, '2025-01-01', 'ACTIVE'), ('${TWIN}', NULL, 'EMP1', 'Asha TC', 'Telecaller', '+91 9000000001', 'asha2@x.test', 0, NULL, 'ACTIVE'),
    ('${TL}', '${U.tl}', 'CAND3', 'Tara TL', 'Team Leader', '9000000003', 'tl@x.test', 30000, '2025-01-01', 'ACTIVE'), ('${MGR}', '${U.mgr}', 'CAND4', 'Mohan Manager', 'Manager', '9000000004', 'mgr@x.test', 40000, '2025-01-01', 'ACTIVE'),
    ('${GONE}', '${U.gone}', 'CAND5', 'Gita Gone', 'Senior Manager', '9000000005', 'gone@x.test', 40000, '2025-01-01', 'INACTIVE'), ('${SOLO}', '${U.solo}', 'CAND6', 'Sam Solo', 'Telecaller', '9000000006', 'solo@x.test', 26000, '2025-01-01', 'ACTIVE'),
    ('${BOSS}', '${U.boss}', 'CAND7', 'Bala Boss', 'Branch Head', '9000000007', 'boss@x.test', 90000, '2025-01-01', 'ACTIVE'), ('${NEWBIE}', '${U.newbie}', 'CAND8', 'Nina New', 'Telecaller', '9000000008', 'new@x.test', 15000, '${shift(today, -2)}', 'ACTIVE'),
    ('${SENIOR}', '${U.snr}', 'CAND9', 'Sima Senior', 'Senior Manager', '9000000009', 'sima@x.test', 50000, '2025-01-01', 'ACTIVE');
  UPDATE employees SET department = 'Sales', branch_office = 'pune' WHERE id = '${TC}';
  INSERT INTO employee_hierarchy (employee_id, team_leader_id, manager_id, senior_manager_id, branch_head_id) VALUES
    ('${TWIN}', '${TL}', '${MGR}', '${GONE}', '${BOSS}'), ('${TL}', '${TL}', '${MGR}', NULL, NULL);
`;

let passed = 0;
const test = async (name, work) => {
  try { await work(); passed += 1; console.log(`  ok - ${name}`); } catch (err) {
    console.error(`  FAILED - ${name}\n`, err, '\nLogged:', logged.slice(-6));
    process.exit(1);
  }
};
const one = async (sql, params) => (await run(sql, params)).rows[0];
const attendance = async (from, to = from) => (await run(`SELECT employee_id, attendance_date::text AS day, status, source, check_in_time FROM employee_attendance WHERE attendance_date BETWEEN $1::date AND $2::date ORDER BY 2, 1`, [from, to])).rows;
const PDF = Buffer.from('%PDF-1.4 secret-diagnosis');

(async () => {
  await pg.exec(SCHEMA);
  const { migrateLeaveApplications } = require('../database/migrations/migrate_leave_applications');
  await migrateLeaveApplications();
  await migrateLeaveApplications(); // safe to repeat
  const payroll = require('../modules/payroll/payroll.service');

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => scope.run({ open: false }, next));
  app.use('/leave', require('../modules/leave/leave.routes'));
  const errors = require('../middleware/error/error.middleware');
  app.use(errors.errorHandler || errors);
  const server = http.createServer(app);
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}/leave`;
  const call = async (who, method, url, body) => {
    const isForm = body instanceof FormData;
    const res = await fetch(base + url, { method, headers: { 'x-user': JSON.stringify(who), ...(isForm ? {} : { 'Content-Type': 'application/json' }) }, body: isForm ? body : body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, body: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
  };
  const good = async (...args) => { const res = await call(...args); assert.strictEqual(res.status, 200, res.text); return res.body.data; };
  const refused = async (status, words, ...args) => { const res = await call(...args); assert.strictEqual(res.status, status, res.text); assert.match(res.body.message, words); };
  const form = (changes = {}, file = null, type = 'application/pdf') => {
    const data = new FormData();
    const values = { leave_type: 'FULL_DAY', reason: 'Personal Work', description: 'Family visit', ...changes };
    Object.entries({ end_date: values.start_date, ...values }).forEach(([k, v]) => data.append(k, v));
    if (file) data.append('medical_report', new Blob([file], { type }), 'my report.pdf');
    return data;
  };
  const half = (day, session = 'FIRST_HALF', changes = {}) => form({ leave_type: 'HALF_DAY', start_date: day, half_day_session: session, ...changes });
  const apply = (who, data) => good(who, 'POST', '/', data);
  const decide = (who, leave, action = 'APPROVE', remark) => good(who, 'POST', `/approvals/${leave.id}/action`, { action, remark });
  const clear = () => run('DELETE FROM employee_leave_applications; DELETE FROM employee_attendance; DELETE FROM payroll_records; DELETE FROM admin_working_hour_holidays');

  await test('migration: a table made by hand from the first version gets the missing columns', async () => {
    await run(`DROP TABLE employee_leave_approval_logs; ALTER TABLE employee_leave_applications DROP COLUMN leave_type CASCADE, DROP COLUMN total_days, DROP COLUMN profile_ids, DROP COLUMN decided_by, DROP COLUMN decided_at, DROP COLUMN attendance_result, DROP COLUMN day_breakdown`);
    // The rule of the version before mixed days is replaced
    await run(`ALTER TABLE employee_leave_applications ADD CONSTRAINT leave_applications_valid CHECK (status IN ('PENDING_APPROVAL', 'PENDING_SUPER_ADMIN', 'APPROVED', 'REJECTED')) NOT VALID`);
    await run(`INSERT INTO employee_leave_applications (employee_id, reason, description, half_day_count, full_day_count, start_date, end_date) VALUES ('${SOLO}', 'Other', 'old', 0, 2, '2025-03-03', '2025-03-04'), ('${SOLO}', 'Other', 'old', 1, 0, '2025-03-05', '2025-03-05')`);
    await migrateLeaveApplications();
    const { rows } = await run('SELECT leave_type, total_days::float AS days FROM employee_leave_applications ORDER BY start_date');
    assert.deepStrictEqual(rows, [{ leave_type: 'FULL_DAY', days: 2 }, { leave_type: 'HALF_DAY', days: 0.5 }]);
    await assert.rejects(run(`UPDATE employee_leave_applications SET status = 'MAYBE'`), /leave_applications_valid/);
    await run(`UPDATE employee_leave_applications SET status = 'CANCELLED', leave_type = 'MIXED' WHERE leave_type = 'FULL_DAY'`);
    const rule = () => one("SELECT oid FROM pg_constraint WHERE conname = 'leave_applications_valid'");
    const before = await rule();
    await migrateLeaveApplications();
    assert.deepStrictEqual(await rule(), before); // replaced once, not on every start
    await clear();
  });

  const week = monday(14);
  await test('form: impossible dates, wrong ranges, half days on two dates and wrong values are refused', async () => {
    const send = (words, data, status = 400) => refused(status, words, as('tc'), 'POST', '/', data);
    await send(/valid leave dates/, form({ start_date: '2027-02-31' }));
    await send(/valid leave dates/, form({ start_date: '' }));
    await send(/end date cannot be before/i, form({ start_date: week, end_date: shift(week, -1) }));
    await send(/one date only/, half(week, 'FIRST_HALF', { end_date: shift(week, 1) }));
    await send(/first half or second half/, half(week, 'EVENING'));
    await send(/full day, half day or mixed/, form({ start_date: week, leave_type: 'YEAR' }));
    await send(/leave reason/, form({ start_date: week, reason: 'Holiday' }));
    await send(/describe/, form({ start_date: week, description: ' ' }));
    await send(/180 days ahead/, form({ start_date: shift(today, 181) }));
    assert.strictEqual((await one('SELECT COUNT(*)::int AS n FROM employee_leave_applications')).n, 0);
  });

  await test('past dates: 7 days back for sick leave and half days only, never before joining', async () => {
    const eight = shift(today, -8);
    await refused(400, /only possible for Medical Emergency or a half day/, as('solo'), 'POST', '/', form({ start_date: pastDay() }));
    await refused(400, /at most 7 days back/, as('solo'), 'POST', '/', half(eight));
    await refused(400, /at most 7 days back/, as('solo'), 'POST', '/', form({ start_date: eight, reason: 'Medical Emergency' }, PDF));
    await refused(400, /before your joining date/, as('newbie'), 'POST', '/', half(shift(today, -4)));
    const day = weekday(shift(today, -7)) === 0 ? shift(today, -6) : shift(today, -7);
    assert.strictEqual((await apply(as('solo'), half(day))).total_days, 0.5);
    await clear();
    await apply(as('solo'), form({ start_date: day, reason: 'Medical Emergency' }, PDF));
    await clear();
  });

  await test('medical report: required, really a PDF or JPG, at most 10 MB', async () => {
    const sick = { start_date: week, reason: 'Medical Emergency' };
    await refused(400, /medical report is required/i, as('tc'), 'POST', '/', form(sick));
    await refused(400, /real PDF, JPG/, as('tc'), 'POST', '/', form(sick, Buffer.from('<script>')));
    const type = await call(as('tc'), 'POST', '/', form(sick, Buffer.from('MZ'), 'application/x-msdownload'));
    assert.ok(type.status >= 400 && type.status < 500, type.text);
    const large = await call(as('tc'), 'POST', '/', form(sick, Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)])));
    assert.ok(large.status >= 400 && large.status < 500, large.text);
  });

  await test('days: the server counts working days, without Sundays and holidays', async () => {
    await run(`INSERT INTO admin_working_hour_holidays (holiday_date) VALUES ('${shift(week, 2)}')`);
    // Monday to next Monday: 8 days, one Sunday, one holiday
    assert.strictEqual((await apply(as('solo'), form({ start_date: week, end_date: shift(week, 7), full_day_count: 99, total_days: 99 }))).total_days, 6);
    await refused(400, /weekly off or holiday/, as('tc'), 'POST', '/', form({ start_date: shift(week, 2) }));
    await refused(400, /weekly off or holiday/, as('tc'), 'POST', '/', half(shift(week, 6)));
    await clear();
  });

  await test('overlaps: refused, also for the other profile and for two requests at the same moment', async () => {
    const first = await apply(as('tc'), form({ start_date: week, end_date: shift(week, 2) }));
    await refused(409, /already have a pending leave/, as('tc'), 'POST', '/', form({ start_date: shift(week, 2), end_date: shift(week, 4) }));
    await refused(409, /already have/, as('tc'), 'POST', '/', half(shift(week, 1)));
    await run(`UPDATE employee_leave_applications SET employee_id = '${TWIN}', profile_ids = '{}' WHERE id = '${first.id}'`);
    await refused(409, /already have/, as('tc'), 'POST', '/', form({ start_date: week }));
    await decide(admin, first, 'REJECT', 'Busy week');
    await apply(as('tc'), form({ start_date: week })); // a rejected leave does not block
    await clear();
    const both = await Promise.all([1, 2].map(() => call(as('tc'), 'POST', '/', form({ start_date: week }))));
    assert.deepStrictEqual(both.map((r) => r.status).sort(), [200, 409]);
    await clear();
  });

  await test('reporting line: one after the other, inactive approvers are skipped, then the Super Admin', async () => {
    const leave = await apply(as('tc'), form({ start_date: week }));
    assert.strictEqual(leave.status, 'PENDING_APPROVAL');
    const row = await one('SELECT employee_id, profile_ids, approval_chain FROM employee_leave_applications');
    assert.strictEqual(row.employee_id, TC);
    assert.deepStrictEqual([[...row.profile_ids].sort(), row.approval_chain], [[TC, TWIN], [TL, MGR, BOSS]]); // the line is saved on the other profile
    assert.deepStrictEqual([(await good(as('tl'), 'GET', '/approvals/pending')).length, (await good(as('mgr'), 'GET', '/approvals/pending')).length], [1, 0]);
    await refused(403, /not waiting for your approval/, as('mgr'), 'POST', `/approvals/${leave.id}/action`, { action: 'APPROVE' });
    await refused(403, /not waiting for your approval/, as('solo'), 'POST', `/approvals/${leave.id}/action`, { action: 'APPROVE' });
    await refused(403, /your own leave/, as('tc'), 'POST', `/approvals/${leave.id}/action`, { action: 'APPROVE' });
    assert.strictEqual((await decide(as('tl'), leave)).status, 'PENDING_APPROVAL');
    await run(`UPDATE employees SET employee_status = 'INACTIVE' WHERE id = '${BOSS}'`); // left meanwhile
    assert.strictEqual((await decide(as('mgr'), leave)).status, 'PENDING_SUPER_ADMIN');
    await run(`UPDATE employees SET employee_status = 'ACTIVE' WHERE id = '${BOSS}'`);
    assert.strictEqual((await attendance(week)).length, 0); // nothing before the final approval
    assert.strictEqual((await decide(admin, leave)).status, 'APPROVED');
    await refused(409, /already approved/, admin, 'POST', `/approvals/${leave.id}/action`, { action: 'REJECT', remark: 'x' });
    const { rows: logs } = await run('SELECT approver_id, actor_user_id, actor_role FROM employee_leave_approval_logs ORDER BY created_at');
    assert.deepStrictEqual(logs, [{ approver_id: TL, actor_user_id: U.tl, actor_role: 'APPROVER' }, { approver_id: MGR, actor_user_id: U.mgr, actor_role: 'APPROVER' }, { approver_id: null, actor_user_id: U.admin, actor_role: 'SUPER_ADMIN' }]);
    await clear();
    // Listed as their own team leader: the manager is first
    await apply(as('tl'), form({ start_date: week }));
    assert.deepStrictEqual((await one('SELECT approval_chain FROM employee_leave_applications')).approval_chain, [MGR]);
    await clear();
  });

  await test('Super Admin: decides at any stage; nobody decides on their own leave', async () => {
    const leave = await apply(as('tc'), form({ start_date: week }));
    const list = await good(admin, 'GET', '/admin/all?status=PENDING_APPROVAL');
    assert.deepStrictEqual([list.rows.length, list.rows[0].waiting_with, list.can_decide, list.counts.PENDING_APPROVAL], [1, 'Tara TL', true, 1]);
    assert.strictEqual((await decide(admin, leave)).status, 'APPROVED');
    const own = await apply(as('solo'), form({ start_date: week }));
    await run(`UPDATE users SET mobile = '9000000006' WHERE id = '${U.admin}'`); // the Super Admin has this employee profile
    await refused(403, /your own leave/, admin, 'POST', `/approvals/${own.id}/action`, { action: 'APPROVE' });
    await run(`UPDATE users SET mobile = NULL WHERE id = '${U.admin}'`);
    await clear();
  });

  await test('Sub Admin: sees the list, but cannot approve, reject or open medical reports', async () => {
    const leave = await apply(as('tc'), form({ start_date: week, reason: 'Medical Emergency' }, PDF));
    for (const who of [sub, { id: U.sub, role: 'SUB_ADMIN' }]) {
      const list = await good(who, 'GET', '/admin/all?status=PENDING_APPROVAL');
      assert.deepStrictEqual([list.rows.length, list.can_decide], [1, false]);
      for (const action of ['APPROVE', 'REJECT']) await refused(403, /only view/, who, 'POST', `/approvals/${leave.id}/action`, { action, remark: 'x' });
      await refused(403, /only view/, who, 'GET', `/${leave.id}/medical-report`);
      const seen = await good(who, 'GET', `/${leave.id}/details`);
      assert.deepStrictEqual([seen.has_medical_report, seen.can_open_report, seen.can_decide], [true, false, false]);
    }
    const service = require('../modules/leave/leave.service');
    await assert.rejects(service.decide(sub, leave.id, { action: 'APPROVE' }), /only view/);
    await assert.rejects(service.getMedicalReport(sub, leave.id), /cannot open/);
    assert.strictEqual((await one('SELECT status FROM employee_leave_applications')).status, 'PENDING_APPROVAL');
    await clear();
  });

  await test('files and access: no file in any answer; the employee, the reporting line and the Super Admin open it', async () => {
    const sent = await call(as('tc'), 'POST', '/', form({ start_date: week, reason: 'Medical Emergency' }, PDF));
    const leave = sent.body.data;
    const answers = [sent, await call(as('mgr'), 'GET', `/${leave.id}/details`), await call(as('tc'), 'GET', '/my'), await call(as('tl'), 'GET', '/approvals/pending'), await call(admin, 'GET', '/admin/all?status=PENDING_APPROVAL')];
    answers.forEach((a) => { assert.strictEqual(a.status, 200); assert.ok(!/secret-diagnosis|"medical_report"|my report/.test(a.text) && !a.text.includes(PDF.toString('base64')) && !a.text.includes('"type":"Buffer"'), a.text); });
    assert.strictEqual(answers[3].body.data[0].has_medical_report, true);
    await run(`UPDATE employee_hierarchy SET senior_manager_id = '${SENIOR}' WHERE employee_id = '${TWIN}'`);
    await run(`UPDATE employee_leave_applications SET approval_chain = '["${TL}", "${MGR}", "${SENIOR}", "${BOSS}"]'`);
    // Team Leader, Manager, Senior Manager and Branch Head, whoever's turn it is
    for (const who of [as('tc'), as('tl'), as('mgr'), as('snr'), as('boss'), admin]) {
      const seen = await good(who, 'GET', `/${leave.id}/details`);
      assert.deepStrictEqual([seen.can_open_report, seen.can_decide], [true, [U.tl, U.admin].includes(who.id)]);
      const res = await call(who, 'GET', `/${leave.id}/medical-report`);
      assert.deepStrictEqual([res.status, res.text, res.headers.get('content-type'), res.headers.get('cache-control')], [200, PDF.toString(), 'application/pdf', 'private, no-store']);
    }
    for (const url of ['medical-report', 'details']) await refused(404, /not found/, as('solo'), 'GET', `/${leave.id}/${url}`);
    await run(`UPDATE employees SET employee_status = 'INACTIVE' WHERE id = '${BOSS}'`); // an approver who left
    for (const url of ['medical-report', 'details']) await refused(404, /not found/, as('boss'), 'GET', `/${leave.id}/${url}`);
    await run(`UPDATE employees SET employee_status = 'ACTIVE' WHERE id = '${BOSS}'; UPDATE employee_hierarchy SET senior_manager_id = '${GONE}' WHERE employee_id = '${TWIN}'`);
    for (const who of [as('partner', 'PARTNER'), as('senior', 'SENIOR_HR')]) for (const url of ['medical-report', 'details']) assert.strictEqual((await call(who, 'GET', `/${leave.id}/${url}`)).status, 403);
    for (const who of [as('tc'), as('partner', 'PARTNER'), as('senior', 'SENIOR_HR')]) assert.strictEqual((await call(who, 'GET', '/admin/all')).status, 403);
    assert.strictEqual((await call(as('partner', 'PARTNER'), 'POST', '/', form({ start_date: week }))).status, 403);
    assert.deepStrictEqual(await good(as('solo'), 'GET', '/my'), []);
    assert.strictEqual((await call(admin, 'POST', '/approvals/not-an-id/action', { action: 'APPROVE' })).status, 404);
    await clear();
  });

  await test('candidates in onboarding stay blocked', async () => {
    await run(`CREATE TABLE candidate_assessment_assignments (candidate_id UUID, status TEXT, assigned_at TIMESTAMPTZ DEFAULT NOW());
      ALTER TABLE employee_candidates ADD created_at TIMESTAMPTZ DEFAULT NOW(), ADD interview_status TEXT, ADD converted_to_employee_id UUID;
      INSERT INTO employee_candidates (id) VALUES ('${id(800)}'); INSERT INTO candidate_assessment_assignments (candidate_id, status) VALUES ('${id(800)}', 'ASSIGNED');
      UPDATE employees SET candidate_id = '${id(800)}', employee_status = 'ONBOARDING', activation_status = 'PENDING' WHERE id = '${NEWBIE}'`);
    for (const [method, url, body] of [['POST', '/', half(week)], ['GET', '/my']]) {
      const res = await call(as('newbie'), method, url, body);
      assert.deepStrictEqual([res.status, res.body.code], [403, 'CANDIDATE_ONBOARDING_PENDING'], res.text);
    }
    await run(`UPDATE employees SET candidate_id = NULL, employee_status = 'ACTIVE', activation_status = NULL WHERE id = '${NEWBIE}'`);
  });

  await test('full day: LEAVE on working days; a day with a check-in or other attendance on any profile stays and is named', async () => {
    const day = (n) => shift(week, n);
    await run(`INSERT INTO admin_working_hour_holidays (holiday_date) VALUES ('${day(4)}')`);
    const leave = await apply(as('tc'), form({ start_date: week, end_date: day(7) }));
    await run(`INSERT INTO employee_attendance (employee_id, attendance_date, check_in_time, status) VALUES ('${TWIN}', '${day(1)}', NOW(), 'PRESENT'), ('${TC}', '${day(2)}', NULL, 'ABSENT'), ('${TWIN}', '${day(3)}', NULL, 'PRESENT')`);
    const res = await decide(admin, leave);
    assert.deepStrictEqual(res.attendance, { written: [week, day(2), day(5), day(7)], skipped: [day(1), day(3)], leave: 4, half_day: 0 });
    assert.match(res.warning, new RegExp(`already saved for these days: ${[day(1), day(3)].map((d) => d.split('-').reverse().join('-')).join(', ')}`));
    const rows = await attendance(week, day(7));
    assert.deepStrictEqual(rows.map((r) => [r.day, r.employee_id === TC ? 'TC' : 'TWIN', r.status]), [[week, 'TC', 'LEAVE'], [day(1), 'TWIN', 'PRESENT'], [day(2), 'TC', 'LEAVE'], [day(3), 'TWIN', 'PRESENT'], [day(5), 'TC', 'LEAVE'], [day(7), 'TC', 'LEAVE']]);
    assert.ok(rows.filter((r) => r.status === 'LEAVE').every((r) => r.check_in_time === null && r.source === 'SYSTEM'));
    assert.deepStrictEqual((await good(as('tc'), 'GET', '/my'))[0].attendance_result.skipped, [day(1), day(3)]);
    await clear();
  });

  await test('half day: HALF_DAY on the one date, never over a check-in', async () => {
    const leave = await apply(as('solo'), half(week, 'SECOND_HALF'));
    assert.deepStrictEqual([leave.total_days, leave.status], [0.5, 'PENDING_SUPER_ADMIN']); // no reporting line
    assert.match((await decide(admin, leave)).message, /Half Day: 1 day/);
    assert.deepStrictEqual((await attendance(week)).map((r) => [r.employee_id, r.status]), [[SOLO, 'HALF_DAY']]);
    const next = await apply(as('solo'), half(shift(week, 1)));
    await run(`INSERT INTO employee_attendance (employee_id, attendance_date, check_in_time, status) VALUES ('${SOLO}', '${shift(week, 1)}', NOW(), 'LATE')`);
    const res = await decide(admin, next);
    assert.match(res.warning, /already saved/);
    assert.strictEqual((await attendance(shift(week, 1)))[0].status, 'LATE');
    await clear();
  });

  const mixed = (start, end, days, changes = {}) => form({ leave_type: 'MIXED', start_date: start, end_date: end, day_breakdown: JSON.stringify(Object.entries(days).map(([date, type]) => ({ date, type }))), ...changes });

  await test('mixed days: second half + full day = 1.5, written as HALF_DAY and LEAVE', async () => {
    const next = shift(week, 1);
    const leave = await apply(as('tc'), mixed(week, next, { [week]: 'SECOND_HALF', [next]: 'FULL_DAY' }, { total_days: 99 }));
    assert.strictEqual(leave.total_days, 1.5);
    assert.match(leave.message, /1\.5 days/);
    const saved = await one('SELECT leave_type, total_days::float AS total, full_day_count AS f, half_day_count::float AS h, day_breakdown FROM employee_leave_applications');
    assert.deepStrictEqual(saved, { leave_type: 'MIXED', total: 1.5, f: 1, h: 1, day_breakdown: [{ date: week, type: 'SECOND_HALF', days: 0.5 }, { date: next, type: 'FULL_DAY', days: 1 }] });
    assert.deepStrictEqual((await good(as('tl'), 'GET', `/${leave.id}/details`)).days, saved.day_breakdown);
    const res = await decide(admin, leave);
    assert.match(res.message, /Leave: 1 day, Half Day: 1 day/);
    assert.deepStrictEqual((await attendance(week, next)).map((r) => [r.day, r.status]), [[week, 'HALF_DAY'], [next, 'LEAVE']]);
    await clear();
  });

  await test('mixed days: weekly offs and holidays are left out, a check-in stays, a later holiday is not written', async () => {
    const day = (n) => shift(week, n);
    await run(`INSERT INTO admin_working_hour_holidays (holiday_date) VALUES ('${day(4)}')`);
    const { days } = await good(as('tc'), 'GET', `/calendar?start_date=${day(3)}&end_date=${day(8)}`);
    assert.deepStrictEqual(days.map((d) => d.off), [null, 'HOLIDAY', null, 'WEEKLY_OFF', null, null]);
    // Friday (holiday) and Sunday are named, but do not count
    const leave = await apply(as('tc'), mixed(day(3), day(8), { [day(3)]: 'FIRST_HALF', [day(4)]: 'FULL_DAY', [day(5)]: 'FULL_DAY', [day(6)]: 'FULL_DAY', [day(7)]: 'SECOND_HALF', [day(8)]: 'FULL_DAY' }));
    assert.strictEqual(leave.total_days, 3);
    await run(`INSERT INTO employee_attendance (employee_id, attendance_date, check_in_time, status) VALUES ('${TWIN}', '${day(3)}', NOW(), 'PRESENT'); INSERT INTO admin_working_hour_holidays (holiday_date) VALUES ('${day(8)}')`);
    const res = await decide(admin, leave);
    assert.deepStrictEqual(res.attendance, { written: [day(5), day(7)], skipped: [day(3)], leave: 1, half_day: 1 });
    assert.deepStrictEqual((await attendance(week, day(9))).map((r) => [r.day, r.status]), [[day(3), 'PRESENT'], [day(5), 'LEAVE'], [day(7), 'HALF_DAY']]);
    await clear();
  });

  await test('mixed days: every working day needs a valid choice; past full days only for sick leave', async () => {
    const next = shift(week, 1);
    const send = (words, data) => refused(400, words, as('solo'), 'POST', '/', data);
    await send(/for each day/, form({ leave_type: 'MIXED', start_date: week, end_date: next }));
    await send(/for each day/, form({ leave_type: 'MIXED', start_date: week, end_date: next, day_breakdown: '{"a":1}' }));
    await send(/for each day/, mixed(week, next, { [week]: 'EVENING', [next]: 'FULL_DAY' }));
    await send(/only be chosen once/, form({ leave_type: 'MIXED', start_date: week, end_date: next, day_breakdown: JSON.stringify([{ date: week, type: 'FULL_DAY' }, { date: week, type: 'FIRST_HALF' }]) }));
    await send(new RegExp(`for ${next.split('-').reverse().join('-')}`), mixed(week, next, { [week]: 'FIRST_HALF' }));
    const [from, to] = [pastDay(1), pastDay()];
    await send(/Past dates are only possible/, mixed(from, to, { [from]: 'FIRST_HALF', [to]: 'FULL_DAY' }));
    assert.strictEqual((await apply(as('solo'), mixed(from, to, { [from]: 'FIRST_HALF', [to]: 'SECOND_HALF' }))).total_days, 1);
    await clear();
    assert.strictEqual((await apply(as('solo'), mixed(from, to, { [from]: 'FIRST_HALF', [to]: 'FULL_DAY' }, { reason: 'Medical Emergency' }))
      .catch((e) => e.message)).includes('medical report is required'), true);
    assert.strictEqual((await good(as('solo'), 'POST', '/', (() => { const f = mixed(from, to, { [from]: 'FIRST_HALF', [to]: 'FULL_DAY' }, { reason: 'Medical Emergency' }); f.append('medical_report', new Blob([PDF], { type: 'application/pdf' }), 'r.pdf'); return f; })())).total_days, 1.5);
    await clear();
    // Saved as what they are
    await apply(as('solo'), mixed(week, next, { [week]: 'FULL_DAY', [next]: 'FULL_DAY' }));
    await apply(as('solo'), mixed(shift(week, 2), shift(week, 2), { [shift(week, 2)]: 'SECOND_HALF' }));
    assert.deepStrictEqual((await run('SELECT leave_type, half_day_session AS s FROM employee_leave_applications ORDER BY start_date')).rows, [{ leave_type: 'FULL_DAY', s: null }, { leave_type: 'HALF_DAY', s: 'SECOND_HALF' }]);
    for (const url of [`start_date=${week}`, `start_date=${week}&end_date=${shift(week, -1)}`, `start_date=${week}&end_date=${shift(week, 400)}`]) assert.strictEqual((await call(as('solo'), 'GET', `/calendar?${url}`)).status, 400);
    await clear();
  });

  await test('withdraw: only the own pending leave, at every stage; it blocks nothing and cannot be decided any more', async () => {
    const leave = await apply(as('tc'), form({ start_date: week }));
    for (const who of [as('tl'), as('solo')]) await refused(404, /not found/, who, 'POST', `/${leave.id}/withdraw`);
    assert.strictEqual((await call(admin, 'POST', `/${leave.id}/withdraw`)).status, 403);
    await decide(as('tl'), leave, 'APPROVE', 'Fine with me');
    assert.strictEqual((await good(as('tc'), 'POST', `/${leave.id}/withdraw`)).status, 'CANCELLED');
    await refused(409, /already withdrawn/, as('tc'), 'POST', `/${leave.id}/withdraw`);
    await refused(409, /already withdrawn/, admin, 'POST', `/approvals/${leave.id}/action`, { action: 'APPROVE' });
    assert.strictEqual((await call(as('mgr'), 'POST', `/approvals/${leave.id}/action`, { action: 'APPROVE' })).status, 409);
    assert.deepStrictEqual([(await good(as('mgr'), 'GET', '/approvals/pending')).length, (await attendance(week)).length, (await good(admin, 'GET', '/admin/all?status=CANCELLED')).rows.length], [0, 0, 1]);
    const { timeline } = await good(as('tc'), 'GET', `/${leave.id}/details`);
    assert.deepStrictEqual(timeline.map((s) => s.state), ['DONE', 'APPROVED', 'SKIPPED', 'SKIPPED', 'CANCELLED']);
    assert.ok(timeline.at(-1).at);
    await good(as('tc'), 'DELETE', `/${leave.id}`);
    // The same day again, now with the Super Admin; approved leave stays
    const again = await apply(as('tc'), form({ start_date: week }));
    await run(`UPDATE employee_leave_applications SET status = 'PENDING_SUPER_ADMIN' WHERE id = '${again.id}'`);
    await good(as('tc'), 'POST', `/${again.id}/withdraw`);
    const third = await apply(as('tc'), form({ start_date: week }));
    await decide(admin, third);
    await refused(409, /already approved/, as('tc'), 'POST', `/${third.id}/withdraw`);
    // At the same moment as the approval: one wins
    const race = await apply(as('tc'), form({ start_date: shift(week, 1) }));
    const both = await Promise.all([call(as('tc'), 'POST', `/${race.id}/withdraw`), call(admin, 'POST', `/approvals/${race.id}/action`, { action: 'APPROVE' })]);
    assert.deepStrictEqual(both.map((r) => r.status).sort(), [200, 409]);
    assert.strictEqual((await attendance(shift(week, 1))).length, both[1].status === 200 ? 1 : 0);
    await clear();
  });

  await test('details: employee, timeline with names, times and remarks; remarks in the own list; a remark is optional', async () => {
    const leave = await apply(as('tc'), form({ start_date: week }));
    let seen = await good(as('tl'), 'GET', `/${leave.id}/details`);
    assert.deepStrictEqual([seen.employee_name, seen.employee_code, seen.designation, seen.department, seen.branch, seen.reason, seen.description], ['Asha TC', 'CAND1', 'Telecaller', 'Sales', 'PUNE', 'Personal Work', 'Family visit']);
    assert.deepStrictEqual(seen.timeline.map((s) => [s.role, s.name, s.state]), [['Employee', 'Asha TC', 'DONE'], ['Team Leader', 'Tara TL', 'WAITING'], ['Manager', 'Mohan Manager', 'UPCOMING'], ['Branch Head', 'Bala Boss', 'UPCOMING'], ['Super Admin', null, 'UPCOMING']]);
    await decide(as('tl'), leave, 'APPROVE', 'Team is covered');
    await decide(as('mgr'), leave);
    await decide(admin, leave, 'APPROVE', 'Enjoy'); // the Branch Head was next
    seen = await good(as('tc'), 'GET', `/${leave.id}/details`);
    assert.deepStrictEqual(seen.timeline.map((s) => [s.role, s.name, s.state, s.remark, Boolean(s.at)]), [['Employee', 'Asha TC', 'DONE', null, true], ['Team Leader', 'Tara TL', 'APPROVED', 'Team is covered', true],
      ['Manager', 'Mohan Manager', 'APPROVED', null, true], ['Branch Head', 'Bala Boss', 'SKIPPED', null, false], ['Super Admin', 'Admin', 'APPROVED', 'Enjoy', true]]);
    assert.deepStrictEqual((await good(as('tc'), 'GET', '/my'))[0].remarks.map((r) => [r.by, r.role, r.action, r.remark]), [['Tara TL', 'APPROVER', 'APPROVE', 'Team is covered'], ['Admin', 'SUPER_ADMIN', 'APPROVE', 'Enjoy']]);
    const other = await apply(as('tc'), form({ start_date: shift(week, 1) }));
    assert.strictEqual((await decide(as('tl'), other, 'REJECT')).status, 'REJECTED');
    assert.deepStrictEqual((await good(as('tl'), 'GET', `/${other.id}/details`)).timeline.map((s) => s.state), ['DONE', 'REJECTED', 'SKIPPED', 'SKIPPED']);
    await clear();
  });

  await test('summary: approved days of this month and this year and pending ones, over both profiles', async () => {
    const year = today.slice(0, 4);
    const month = today.slice(0, 7);
    const january = month.endsWith('-01');
    let old = `${month}-01`; // from before day_breakdown, so it has to be a working day
    while (weekday(old) !== 1) old = shift(old, 1);
    const save = (employee, status, days, type = 'MIXED') => run(`INSERT INTO employee_leave_applications (employee_id, profile_ids, leave_type, total_days, reason, description, half_day_session, start_date, end_date, status, day_breakdown)
      VALUES ($1, '{}', $2, 1, 'Other', 'x', 'FIRST_HALF', $3::date, $4::date, $5, $6::jsonb)`, [employee, type, days[0][0], days.at(-1)[0], status, type === 'MIXED' ? JSON.stringify(days.map(([date, t]) => ({ date, type: t, days: t === 'FULL_DAY' ? 1 : 0.5 }))) : null]);
    await save(TC, 'APPROVED', [[`${month}-10`, 'FULL_DAY'], [`${month}-11`, 'SECOND_HALF']]);
    await save(TWIN, 'APPROVED', [[old]], 'HALF_DAY');
    await save(TC, 'APPROVED', [[`${year - 1}-12-31`, 'FULL_DAY'], [`${year}-01-01`, 'FULL_DAY']]); // one day of it is in this year
    await save(TC, 'APPROVED', [[`${year - 1}-06-02`, 'FULL_DAY']]);
    await save(TC, 'REJECTED', [[`${month}-12`, 'FULL_DAY']]);
    await save(TC, 'CANCELLED', [[`${month}-13`, 'FULL_DAY']]);
    await save(SOLO, 'APPROVED', [[`${month}-14`, 'FULL_DAY']]);
    const next = shift(week, 1);
    const leave = await apply(as('tc'), mixed(week, next, { [week]: 'SECOND_HALF', [next]: 'FULL_DAY' }));
    assert.deepStrictEqual((await good(as('tl'), 'GET', `/${leave.id}/details`)).summary, {
      month, year, approved_month: january ? { days: 3, applications: 3 } : { days: 2, applications: 2 }, approved_year: { days: 3, applications: 3 }, pending: { days: 1.5, applications: 1 }
    });
    await clear();
  });

  await test('a failure during the approval saves nothing', async () => {
    const leave = await apply(as('solo'), form({ start_date: week }));
    failNext = /INSERT INTO employee_leave_approval_logs/;
    assert.strictEqual((await call(admin, 'POST', `/approvals/${leave.id}/action`, { action: 'APPROVE' })).status, 500);
    assert.deepStrictEqual([(await attendance(week)).length, (await one('SELECT status FROM employee_leave_applications')).status], [0, 'PENDING_SUPER_ADMIN']);
    const twice = await Promise.all([1, 2].map(() => call(admin, 'POST', `/approvals/${leave.id}/action`, { action: 'APPROVE' })));
    assert.deepStrictEqual(twice.map((r) => r.status).sort(), [200, 409]);
    await clear();
  });

  // Salary: a past month, so every day without attendance is unpaid
  const last = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1));
  const month = { year: last.getUTCFullYear(), month: last.getUTCMonth() + 1, first: last.toISOString().slice(0, 10), end: shift(`${today.slice(0, 7)}-01`, -1) };
  const workingDays = [];
  for (let d = month.first; d <= month.end; d = shift(d, 1)) if (weekday(d) !== 0) workingDays.push(d);
  /** An application for a day of that month: too old for the form, but it may have been sent back then. */
  const oldLeave = async (type, start, end = start) => one(`INSERT INTO employee_leave_applications (employee_id, profile_ids, leave_type, total_days, reason, description, half_day_session, start_date, end_date)
    VALUES ('${SOLO}', ARRAY['${SOLO}']::uuid[], $1, 1, 'Other', 'old', $4, $2::date, $3::date) RETURNING id`, [type, start, end, type === 'HALF_DAY' ? 'FIRST_HALF' : null]);
  const record = () => one(`SELECT status, net_pay::float AS net, lop_days::float AS lop, leave_days::float AS leave, updated_at FROM payroll_records WHERE employee_id = '${SOLO}'`);

  await test('salary: a pending payroll pays approved leave in full and half days as 0.5', async () => {
    for (const d of workingDays.slice(3)) await run(`INSERT INTO employee_attendance (employee_id, attendance_date, check_in_time, status) VALUES ('${SOLO}', '${d}', NOW(), 'PRESENT')`);
    await scope.run({ open: false }, () => payroll.generateMonthlyPayroll(month.year, month.month, [SOLO], U.admin));
    const before = await record();
    assert.deepStrictEqual([before.status, before.lop], ['PENDING_APPROVAL', 3]);
    const full = await decide(admin, await oldLeave('FULL_DAY', workingDays[0], workingDays[1]));
    assert.match(full.message, /Pending payrolls calculated again: 1/);
    const paid = await record();
    assert.deepStrictEqual([paid.lop, paid.leave], [1, 2]);
    await decide(admin, await oldLeave('HALF_DAY', workingDays[2]));
    const halfPaid = await record();
    assert.strictEqual(halfPaid.lop, 0.5);
    assert.ok(before.net < paid.net && paid.net < halfPaid.net, JSON.stringify([before, paid, halfPaid]));
  });

  await test('salary: approved and paid payrolls are never changed, and the approver is told', async () => {
    for (const status of ['APPROVED', 'PAID']) {
      await run(`DELETE FROM employee_leave_applications; DELETE FROM employee_attendance WHERE attendance_date = '${workingDays[0]}'; UPDATE payroll_records SET status = '${status}'`);
      const before = await one('SELECT * FROM payroll_records');
      const res = await decide(admin, await oldLeave('FULL_DAY', workingDays[0]));
      assert.match(res.warning, /already approved or paid and was not changed/);
      assert.deepStrictEqual(await one('SELECT * FROM payroll_records'), before);
      assert.strictEqual((await attendance(workingDays[0]))[0].status, 'LEAVE');
    }
    await clear();
  });

  await test('salary: mixed days over the end of the year, 31 Dec second half + 1 Jan full day, reach both pending payrolls', async () => {
    const lop = async () => (await run(`SELECT month, lop_days::float AS lop, leave_days::float AS leave FROM payroll_records WHERE employee_id = '${SOLO}' ORDER BY year, month`)).rows;
    await scope.run({ open: false }, () => payroll.generateMonthlyPayroll(2025, 12, [SOLO], U.admin));
    await scope.run({ open: false }, () => payroll.generateMonthlyPayroll(2026, 1, [SOLO], U.admin));
    const [december, january] = await lop();
    const leave = await one(`INSERT INTO employee_leave_applications (employee_id, profile_ids, leave_type, total_days, reason, description, start_date, end_date, day_breakdown)
      VALUES ('${SOLO}', ARRAY['${SOLO}']::uuid[], 'MIXED', 1.5, 'Other', 'New Year', '2025-12-31', '2026-01-01', '[{"date":"2025-12-31","type":"SECOND_HALF","days":0.5},{"date":"2026-01-01","type":"FULL_DAY","days":1}]') RETURNING id`);
    assert.match((await decide(admin, leave)).message, /Pending payrolls calculated again: 2/);
    assert.deepStrictEqual((await attendance('2025-12-31', '2026-01-01')).map((r) => r.status), ['HALF_DAY', 'LEAVE']);
    assert.deepStrictEqual(await lop(), [{ month: 12, lop: december.lop - 0.5, leave: december.leave }, { month: 1, lop: january.lop - 1, leave: january.leave + 1 }]);
    await clear();
  });

  await test('own history: only decided leave can be removed, and the Super Admin keeps it', async () => {
    const leave = await apply(as('tc'), form({ start_date: week }));
    await refused(400, /Only approved, rejected or withdrawn/, as('tc'), 'DELETE', `/${leave.id}`);
    await decide(as('tl'), leave, 'REJECT', 'Too many away');
    assert.strictEqual((await good(as('tc'), 'GET', '/my'))[0].rejection_remark, 'Too many away');
    await refused(400, /Only approved, rejected or withdrawn/, as('solo'), 'DELETE', `/${leave.id}`);
    await good(as('tc'), 'DELETE', `/${leave.id}`);
    assert.deepStrictEqual([(await good(as('tc'), 'GET', '/my')).length, (await good(admin, 'GET', '/admin/all?status=REJECTED&search=asha')).rows.length, (await good(admin, 'GET', '/admin/all?status=REJECTED&search=100%25')).rows.length], [0, 1, 0]);
    assert.ok(audits.some((a) => a.action === 'LEAVE_REJECTED') && audits.some((a) => a.action === 'LEAVE_APPROVED'));
    await clear();
  });

  await test('mounted before /employee, and the startup runs the migration after promotions', () => {
    const fs = require('fs');
    const routes = fs.readFileSync(path.join(__dirname, '../routes/index.js'), 'utf8');
    assert.ok(routes.indexOf("'/employee/leave'") > 0 && routes.indexOf("'/employee/leave'") < routes.search(/router\.use\('\/employee',/));
    const startup = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
    assert.ok(startup.indexOf('await migrateLeaveApplications()') > startup.indexOf('await migratePromotions()'));
  });

  console.log(`Leave applications: ${passed} tests passed`);
  server.close();
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
