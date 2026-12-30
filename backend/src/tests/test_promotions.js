/**
 * Promotion requests and direct promotions on real SQL: 90 day rule, who may do what, salary, payroll, hierarchy, incentives and email.
 * The database is an in-process Postgres (PGlite) that exists only in memory. Your own database is never opened, no email is sent.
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
process.env.INCENTIVE_GO_LIVE_MONTH = '2099-01'; // payrolls here have no salary-paid incentives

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
  const plain = !params || !params.length;
  const res = plain ? (await pg.exec(sql)).at(-1) || { rows: [], affectedRows: 0 } : await pg.query(sql, params.map((p) => (p === undefined ? null : p)));
  return { rows: res.rows, rowCount: res.rows.length || res.affectedRows || 0 };
};
// One connection stands for all: statements take turns, and a transaction inside another one becomes a savepoint
let depth = 0;
let queue = Promise.resolve();
const inTurn = (work) => { const result = queue.then(work); queue = result.catch(() => {}); return result; };
const getClient = async () => {
  let touched = false; // wrote something, or failed
  return {
    release() {},
    query: (sql, params) => inTurn(async () => {
      let word = String(sql).trim().toUpperCase();
      if (word === 'BEGIN') { touched = false; depth += 1; return run(depth === 1 ? 'BEGIN' : `SAVEPOINT s${depth}`); }
      if (word === 'COMMIT' || word === 'ROLLBACK') {
        if (!depth) return { rows: [] };
        // A client that only held a lock has nothing to undo, and must not undo what others saved meanwhile
        if (word === 'ROLLBACK' && !touched) word = 'COMMIT';
        const at = depth;
        depth -= 1;
        if (at === 1) return run(word);
        return run(word === 'COMMIT' ? `RELEASE SAVEPOINT s${at}` : `ROLLBACK TO SAVEPOINT s${at}`);
      }
      if (!/^\s*SELECT/i.test(sql)) touched = true;
      try { return await run(sql, params); } catch (err) { touched = true; throw err; }
    })
  };
};
// The pool has its own connections: a failed query there never breaks an open transaction
const query = (sql, params) => inTurn(async () => {
  if (!depth) return run(sql, params);
  await run('SAVEPOINT pool_query');
  try {
    const res = await run(sql, params);
    await run('RELEASE SAVEPOINT pool_query');
    return res;
  } catch (err) {
    await run('ROLLBACK TO SAVEPOINT pool_query');
    throw err;
  }
});
const stub = (file, exports) => { const p = require.resolve(file); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../config/database', { query, getClient, pool: { on() {}, query } });
const logged = [];
const note = (...args) => logged.push(args.map(String).join(' '));
stub('../config/logger', { info() {}, debug() {}, http() {}, warn: note, error: note });
stub('../modules/notifications/service.js', { notify: async () => {}, createNotification: async () => {} });
stub('../modules/notifications/service.js', { notify: async () => {}, createNotification: async () => {} });
const audits = [];
stub('../modules/admin/audit.service.js', { logAction: async (user, action, target, details) => { audits.push({ action, target, details }); } });
// No real email is ever sent. mail.mode: 'ok' | 'undelivered' | 'error'
const mail = { mode: 'ok', sent: [] };
stub('../services/email/email.service.js', { sendEmail: async (message) => {
  if (mail.mode === 'error') throw new Error(`SMTP refused ${message.to}`);
  if (mail.mode === 'undelivered') return { success: true, messageId: 'email-processed' };
  mail.sent.push(message);
  return { success: true, messageId: 'test-1' };
} });
let currentUser;
stub('../middleware/authentication/jwtAuth.middleware.js', (req, res, next) => { req.user = { ...currentUser }; next(); });

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const user = (n) => id(100 + n);
const CARD = id(900);
const LOAN = id(901);
const BANK = id(902);
const [NEW, TC, TL, MGR, SM, BH, OTHER, HRP, TWIN, LATE, AWAY] = Array.from({ length: 11 }, (_, i) => id(i + 1));
const U = { new: user(1), tc: user(2), tl: user(3), mgr: user(4), sm: user(5), bh: user(6), other: user(7), hr: user(8), late: user(10), away: user(11), admin: user(50), sub: user(51), senior: user(52) };

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const shift = (days) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
/** The month `back` months ago. */
const monthAgo = (back) => { const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - back, 1)); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: (n) => `${d.toISOString().slice(0, 8)}${String(n).padStart(2, '0')}` }; };

const SCHEMA = `
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  SET TIME ZONE 'UTC';
  CREATE TABLE users (id UUID PRIMARY KEY, full_name TEXT, role TEXT, email TEXT, mobile TEXT, department TEXT, designation TEXT, branch_office TEXT);
  CREATE TABLE banks (id UUID PRIMARY KEY, name TEXT, short_code TEXT, logo_url TEXT, is_active BOOLEAN DEFAULT true);
  CREATE TABLE products (id UUID PRIMARY KEY, bank_id UUID, name TEXT, category TEXT, sub_category TEXT, commission_amount NUMERIC, metadata JSONB);
  CREATE TABLE employee_candidates (id UUID PRIMARY KEY, reference_code TEXT, offered_salary NUMERIC, mobile_number TEXT, updated_at TIMESTAMPTZ);
  CREATE TABLE employees (id UUID PRIMARY KEY, user_id UUID REFERENCES users(id), candidate_id UUID, employee_id TEXT, full_name TEXT, designation VARCHAR(100), department TEXT, mobile_number TEXT, email_id TEXT,
    employee_status TEXT DEFAULT 'ACTIVE', offered_salary NUMERIC(12,2), joining_date DATE, company_name TEXT, branch_office TEXT, deactivated_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT '2025-01-01', updated_at TIMESTAMPTZ);
  CREATE TABLE employee_joining_details (employee_id UUID, offered_salary NUMERIC, designation TEXT, updated_at TIMESTAMPTZ);
  CREATE TABLE employee_hierarchy (id UUID DEFAULT uuid_generate_v4(), employee_id UUID NOT NULL, team_leader_id UUID, manager_id UUID, senior_manager_id UUID, branch_head_id UUID, hierarchy_level VARCHAR(20) NOT NULL, assigned_by UUID,
    assigned_at TIMESTAMPTZ DEFAULT NOW(), is_active BOOLEAN DEFAULT true);
  CREATE TABLE employee_bank_assignments (employee_id UUID, bank_id UUID);
  CREATE TABLE employee_salary_structures (id UUID DEFAULT uuid_generate_v4(), employee_id UUID, basic NUMERIC, da NUMERIC, hra NUMERIC, conveyance NUMERIC, medical_allowance NUMERIC, special_allowance NUMERIC,
    other_fixed_allowance NUMERIC, effective_from DATE, is_active BOOLEAN DEFAULT true, created_by UUID, updated_at TIMESTAMPTZ);
  CREATE TABLE applications (id UUID PRIMARY KEY, status TEXT, employee_id UUID, submitted_by UUID, product_id UUID, bank_id UUID, app_file_generated TEXT, final_status TEXT, approved_at TIMESTAMPTZ, customer_name TEXT,
    app_number TEXT, commission_amount NUMERIC, metadata JSONB, created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE physical_application_details (application_id UUID, final_status TEXT);
  CREATE TABLE employee_attendance (id UUID DEFAULT uuid_generate_v4(), employee_id UUID, attendance_date DATE, status TEXT);
  CREATE TABLE employee_product_links (employee_id UUID, product_id UUID, incentive_amount NUMERIC, status TEXT);
  CREATE TABLE employee_incentive_transactions (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID, product_id UUID, application_id UUID, transaction_type VARCHAR(50), amount NUMERIC, incentive_type TEXT,
    status VARCHAR(50), hold_until DATE, release_date DATE, hold_reason TEXT, paid_at TIMESTAMPTZ, released_at TIMESTAMPTZ, wallet_ledger_id UUID, application_status TEXT, customer_name TEXT, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ);
  CREATE TABLE payslip_requests (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID, payroll_record_id UUID, month INTEGER, year INTEGER, status TEXT, rejection_reason TEXT, reviewed_at TIMESTAMPTZ, requested_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ);
  CREATE TABLE payroll_records (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID NOT NULL, month INTEGER NOT NULL, year INTEGER NOT NULL, working_days INTEGER, present_days NUMERIC, leave_days NUMERIC, lop_days NUMERIC,
    late_count INTEGER, incentive_amount NUMERIC(12,2), overtime_amount NUMERIC(12,2), overtime_hours NUMERIC, bonus_amount NUMERIC(12,2), other_earnings_amount NUMERIC(12,2), advance_recovery_amount NUMERIC(12,2), earnings JSONB,
    deductions JSONB, employer_contributions JSONB, attendance_summary JSONB, gross_earnings NUMERIC(12,2), total_deductions NUMERIC(12,2), net_pay NUMERIC(12,2), status VARCHAR(20), rejection_reason TEXT, generated_by UUID,
    company_name TEXT, approved_by UUID, approved_at TIMESTAMPTZ, paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE (employee_id, year, month));

  INSERT INTO users (id, full_name, role, email, mobile, designation) VALUES
    ('${U.new}', 'Nina New', 'EMPLOYEE', 'new@x.test', '9000000001', NULL), ('${U.tc}', 'Asha TC', 'EMPLOYEE', 'asha@x.test', '9000000002', 'Telecaller'), ('${U.tl}', 'Tara TL', 'EMPLOYEE', 'tl@x.test', '9000000003', NULL),
    ('${U.mgr}', 'Mohan Manager', 'EMPLOYEE', 'mgr@x.test', '9000000004', NULL), ('${U.sm}', 'Sana Senior', 'EMPLOYEE', 'sm@x.test', '9000000005', NULL), ('${U.bh}', 'Bala Head', 'EMPLOYEE', 'bh@x.test', '9000000006', NULL),
    ('${U.other}', 'Omar Other', 'EMPLOYEE', 'other@x.test', '9000000007', NULL), ('${U.hr}', 'Hema HR', 'HR', 'hr@x.test', '9000000008', NULL), ('${U.late}', 'Lata Late', 'EMPLOYEE', 'late@x.test', '9000000010', NULL),
    ('${U.away}', 'Ajay Away', 'EMPLOYEE', 'away@x.test', '9000000011', NULL), ('${U.admin}', 'Admin', 'SUPER_ADMIN', 'admin@x.test', NULL, NULL), ('${U.sub}', 'Sub', 'SUPER_ADMIN', 'sub@x.test', NULL, NULL), ('${U.senior}', 'Senior HR', 'SENIOR_HR', 'shr@x.test', NULL, NULL);
  INSERT INTO employee_candidates (id, reference_code, offered_salary, mobile_number) VALUES ('${id(800)}', 'CAND2', 20000, '9000000002');
  INSERT INTO employees (id, user_id, candidate_id, employee_id, full_name, designation, department, mobile_number, email_id, offered_salary, joining_date) VALUES
    ('${NEW}', '${U.new}', NULL, 'CAND1', 'Nina New', 'Telecaller', 'Sales', '9000000001', 'new@x.test', 15000, '${shift(-89)}'),
    ('${TC}', '${U.tc}', '${id(800)}', 'CAND2', 'Asha TC', 'Telecaller', 'Sales', '9000000002', 'asha@x.test', 20000, '2025-01-01'),
    ('${TL}', '${U.tl}', NULL, 'CAND3', 'Tara TL', 'Team Leader', 'Sales', '9000000003', 'tl@x.test', 30000, '2025-01-01'),
    ('${MGR}', '${U.mgr}', NULL, 'CAND4', 'Mohan Manager', 'Manager', 'Sales', '9000000004', 'mgr@x.test', 45000, '2025-01-01'),
    ('${SM}', '${U.sm}', NULL, 'CAND5', 'Sana Senior', 'Senior Manager', 'Sales', '9000000005', 'sm@x.test', 60000, '2025-01-01'),
    ('${BH}', '${U.bh}', NULL, 'CAND6', 'Bala Head', 'Branch Head', 'Sales', '9000000006', 'bh@x.test', 90000, '2025-01-01'),
    ('${OTHER}', '${U.other}', NULL, 'CAND7', 'Omar Other', 'Telecaller', 'Sales', '9000000007', 'other@x.test', 18000, '2025-01-01'),
    ('${HRP}', '${U.hr}', NULL, 'CAND8', 'Hema HR', 'HR Executive', 'HR', '9000000008', 'hr@x.test', 25000, '2025-01-01'),
    ('${TWIN}', NULL, NULL, 'EMP2', 'Asha TC', 'Telecaller', 'Sales', '+91 9000000002', 'none@x.test', 0, NULL),
    ('${LATE}', '${U.late}', NULL, 'CAND10', 'Lata Late', 'Telecaller', 'Sales', '9000000010', 'late@x.test', NULL, '${shift(-90)}'),
    ('${AWAY}', '${U.away}', NULL, 'CAND11', 'Ajay Away', 'Telecaller', 'Sales', '9000000011', 'away@x.test', 18000, NULL);
  INSERT INTO employee_joining_details VALUES ('${TC}', 20000, 'Telecaller', NULL);
  INSERT INTO employee_hierarchy (employee_id, team_leader_id, manager_id, senior_manager_id, branch_head_id, hierarchy_level) VALUES
    ('${TC}', '${TL}', '${MGR}', '${SM}', '${BH}', 'TC'), ('${NEW}', '${TL}', NULL, NULL, NULL, 'TC'), ('${TL}', NULL, '${MGR}', '${SM}', '${BH}', 'TEAM_LEADER'), ('${MGR}', NULL, NULL, '${SM}', '${BH}', 'MANAGER'),
    ('${SM}', NULL, NULL, NULL, '${BH}', 'SENIOR_MANAGER'), ('${BH}', NULL, NULL, NULL, NULL, 'BRANCH_HEAD');
  INSERT INTO banks (id, name) VALUES ('${BANK}', 'Test Bank');
  INSERT INTO products (id, bank_id, name, category) VALUES ('${CARD}', '${BANK}', 'Card', 'credit_card'), ('${LOAN}', '${BANK}', 'Loan', 'personal_loan');
  INSERT INTO applications (id, status, employee_id, submitted_by, product_id, final_status, approved_at, created_at) VALUES
    ('${id(501)}', 'approved', '${TC}', '${U.tc}', '${CARD}', NULL, NOW(), NOW()), ('${id(502)}', 'approved', NULL, '${U.tc}', '${CARD}', NULL, NOW(), NOW()), ('${id(503)}', 'approved', '${TC}', '${U.tc}', '${LOAN}', NULL, NOW(), NOW()),
    ('${id(504)}', 'approved', '${TC}', '${U.tc}', '${CARD}', 'Decline', NOW(), NOW()), ('${id(505)}', 'approved', '${TC}', '${U.tc}', '${CARD}', NULL, NOW() - INTERVAL '200 days', NOW() - INTERVAL '200 days');
  INSERT INTO employee_attendance (employee_id, attendance_date, status) VALUES ('${TC}', '${shift(-1)}', 'PRESENT'), ('${TC}', '${shift(-2)}', 'LATE'), ('${TWIN}', '${shift(-2)}', 'PRESENT'), ('${TC}', '${shift(-3)}', 'ABSENT');
`;

let passed = 0;
const test = async (name, work) => {
  try { await work(); passed += 1; console.log(`  ok - ${name}`); } catch (err) {
    console.error(`  FAILED - ${name}\n`, err, '\nLogged:', logged.slice(-6));
    process.exit(1);
  }
};
const one = async (sql, params) => (await run(sql, params)).rows[0];
const num = (v) => Number(v);

(async () => {
  await pg.exec(SCHEMA);
  const { migratePromotions } = require('../database/migrations/migrate_promotions');
  await migratePromotions();
  await migratePromotions(); // safe to repeat
  // A table from the first version gets the new columns and allows REVOKED
  await run(`ALTER TABLE employee_promotions DROP COLUMN revoked_by, DROP COLUMN revoked_at, DROP COLUMN revoke_reason, DROP CONSTRAINT employee_promotions_status_check,
    ADD CONSTRAINT employee_promotions_status_check CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED'))`);
  await migratePromotions();
  await require('../database/migrations/migrate_bank_designation_incentives').migrateBankDesignationIncentives();

  const service = require('../modules/promotions/promotion.service');
  const { buildPromotionEmail } = require('../modules/promotions/promotion.email');
  const payroll = require('../modules/payroll/payroll.service');
  const incentives = require('../modules/incentives/designation-incentive.service');

  const app = express();
  app.use(express.json());
  app.use('/promotions', require('../modules/promotions/promotion.routes'));
  app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message, stack: err.stack })); // eslint-disable-line no-unused-vars
  const server = http.createServer(app);
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const as = (key, role = 'EMPLOYEE', extra = {}) => ({ id: U[key], role, ...extra });
  const admin = as('admin', 'SUPER_ADMIN');
  const sub = as('sub', 'SUPER_ADMIN', { is_sub_admin: true, actual_role: 'SUB_ADMIN' });
  const hr = as('hr', 'HR');
  const call = async (who, method, url, body) => {
    currentUser = who;
    const res = await fetch(`http://127.0.0.1:${server.address().port}/promotions${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const good = async (...args) => { const res = await call(...args); assert.strictEqual(res.status, 200, JSON.stringify(res.body)); return res.body.data; };
  const refused = async (status, words, ...args) => { const res = await call(...args); assert.strictEqual(res.status, status, JSON.stringify(res.body)); assert.match(res.body.message, words); };
  const reason = 'Reached every target for six months';
  const ask = (extra = {}) => ({ new_designation: 'Team Leader', new_salary: 25000, effective_date: today, justification: reason, ...extra });

  await test('eligibility: 90 full days in India', () => {
    const at = (joined, now) => service.getEligibility(joined, now);
    assert.deepStrictEqual([at('2026-01-01', '2026-03-31').eligible, at('2026-01-01', '2026-03-31').days_remaining, at('2026-01-01', '2026-04-01').eligible], [false, 1, true]);
    assert.strictEqual(at('2026-01-01', '2026-01-01').eligible_date, '2026-04-01');
    assert.match(at('2026-01-01', '2026-01-01').message, /90 days remaining/);
    assert.strictEqual(at(null).eligible, false);
  });

  await test('hike: amount and percentage', () => {
    assert.deepStrictEqual(service.calculateHike(20000, 25000), { amount: 5000, percentage: 25 });
    assert.deepStrictEqual(service.calculateHike(18000, 20500), { amount: 2500, percentage: 13.89 });
    assert.deepStrictEqual(service.calculateHike(0, 20500), { amount: 20500, percentage: null });
  });

  await test('self request: blocked on day 89, without a joining date too', async () => {
    const me = await good(as('new'), 'GET', '/me');
    assert.deepStrictEqual([me.eligibility.eligible, me.eligibility.days_remaining, me.eligibility.eligible_date], [false, 1, shift(1)]);
    await refused(403, /1 day remaining/, as('new'), 'POST', '/me', ask());
    await refused(403, /joining date/i, as('away'), 'POST', '/me', ask());
  });

  await test('self request: allowed on day 90, shows salary and performance', async () => {
    assert.strictEqual((await good(as('late'), 'GET', '/me')).eligibility.eligible, true);
    const me = await good(as('tc'), 'GET', '/me');
    assert.deepStrictEqual([me.eligibility.eligible, me.employee.salary, me.employee.designation, me.employee.code], [true, 20000, 'Telecaller', 'CAND2']);
    // the declined card, the loan and the 200 days old card are not recent approved cards; two profiles on one day count once
    assert.deepStrictEqual(me.performance, { days: 90, approved_cards: 2, approved_applications: 3, total_applications: 4, present_days: 2, late_days: 1 });
  });

  await test('the form is checked', async () => {
    const tc = as('tc');
    await refused(400, /lower than the current/, tc, 'POST', '/me', ask({ new_salary: 19000 }));
    await refused(400, /justification/, tc, 'POST', '/me', ask({ justification: 'please' }));
    await refused(400, /effective date/, tc, 'POST', '/me', ask({ effective_date: '2026-02-31' }));
    await refused(400, /one year/, tc, 'POST', '/me', ask({ effective_date: shift(400) }));
    await refused(400, /new designation/, tc, 'POST', '/me', ask({ new_designation: '<b>x</b>' }));
    await refused(400, /valid new salary/, tc, 'POST', '/me', ask({ new_salary: 'abc' }));
    await refused(400, /Nothing would change/, tc, 'POST', '/me', ask({ new_designation: 'telecaller', new_salary: 20000 }));
  });

  let requestId;
  await test('self request is saved with the hike, a second one is refused also from the other profile', async () => {
    requestId = (await good(as('tc'), 'POST', '/me', ask({ new_manager_id: BH }))).id;
    const row = await one(`SELECT * FROM employee_promotions WHERE id = $1`, [requestId]);
    assert.deepStrictEqual([row.employee_id, row.requester_role, row.status, num(row.old_salary), num(row.new_salary), num(row.hike_amount), num(row.hike_percentage), row.old_manager_id, row.new_manager_id],
      [TC, 'EMPLOYEE', 'PENDING', 20000, 25000, 5000, 25, TL, null]);
    await refused(409, /already has a pending/, as('tc'), 'POST', '/me', ask());
    await refused(409, /already has a pending/, hr, 'POST', '/requests', ask({ employee_id: TWIN }));
    await refused(409, /already has a pending/, admin, 'POST', '/direct', ask({ employee_id: TC }));
    await assert.rejects(run(`INSERT INTO employee_promotions (employee_id, requester_role, new_designation, effective_date) VALUES ('${TC}', 'HR', 'X', NOW())`), /ux_employee_promotions_pending/);
    assert.strictEqual(num((await one(`SELECT offered_salary FROM employees WHERE id = $1`, [TC])).offered_salary), 20000);
  });

  await test('Senior Manager: own team only, no 90 day rule, not for themselves', async () => {
    const sm = as('sm');
    const people = await good(sm, 'GET', '/people');
    assert.deepStrictEqual(people.rows.map((p) => p.code).sort(), ['CAND1', 'CAND2', 'CAND3', 'CAND4']); // CAND1 only through the Team Leader
    assert.strictEqual(people.rows.find((p) => p.code === 'CAND2').has_pending, true);
    const details = await good(sm, 'GET', `/people/${NEW}`);
    assert.deepStrictEqual([details.employee.salary, details.manager_id, details.managers.some((m) => m.id === NEW)], [15000, TL, false]);
    await refused(404, /not found in your team/, sm, 'GET', `/people/${OTHER}`);
    await refused(404, /not found in your team/, sm, 'POST', '/requests', ask({ employee_id: OTHER }));
    await refused(403, /cannot promote yourself/, sm, 'POST', '/requests', ask({ employee_id: SM, new_designation: 'Branch Head', new_salary: 80000 }));
    await good(sm, 'POST', '/requests', ask({ employee_id: NEW, new_salary: 18000 }));
    assert.strictEqual((await one(`SELECT requester_role FROM employee_promotions WHERE employee_id = $1`, [NEW])).requester_role, 'SENIOR_MANAGER');
    assert.strictEqual((await good(sm, 'GET', '/raised')).length, 1);
  });

  await test('HR and Senior HR can ask for anybody, others cannot', async () => {
    assert.ok(!(await good(hr, 'GET', '/people')).rows.some((p) => p.code === 'CAND8'));
    await refused(403, /cannot promote yourself/, hr, 'POST', '/requests', ask({ employee_id: HRP, new_salary: 40000 }));
    await good(hr, 'POST', '/requests', ask({ employee_id: OTHER, new_salary: 20000 }));
    await good(as('senior', 'SENIOR_HR'), 'POST', '/requests', ask({ employee_id: AWAY, new_salary: 20000 }));
    for (const who of [as('tc'), as('tl'), as('mgr'), sub, as('admin', 'ADMIN')]) {
      await refused(403, /Only a Senior Manager/, who, 'GET', '/people');
      await refused(403, /Only a Senior Manager/, who, 'POST', '/requests', ask({ employee_id: OTHER }));
    }
  });

  await test('only a Super Admin reviews; a Sub Admin can only look', async () => {
    for (const who of [as('tc'), as('sm'), hr, as('senior', 'SENIOR_HR'), as('admin', 'ADMIN')]) {
      await refused(403, /denied/, who, 'GET', '/');
      await refused(403, /denied/, who, 'POST', `/${requestId}/approve`, {});
      await refused(403, /denied/, who, 'POST', '/direct', ask({ employee_id: TL }));
    }
    assert.strictEqual((await good(sub, 'GET', '/')).counts.PENDING, 4);
    for (const url of [`/${requestId}/approve`, `/${requestId}/reject`, '/direct']) await refused(403, /only view/, sub, 'POST', url, { remark: 'x', ...ask({ employee_id: TL }) });
    assert.strictEqual((await one(`SELECT COUNT(*)::int AS n FROM employee_promotions WHERE status <> 'PENDING'`)).n, 0);
  });

  await test('list: counts, filter, search, performance', async () => {
    const all = await good(admin, 'GET', '/');
    assert.deepStrictEqual(all.counts, { PENDING: 4, APPROVED: 0, REJECTED: 0, REVOKED: 0, ALL: 4 });
    assert.strictEqual((await good(admin, 'GET', '/pending-count')).pending, 4);
    const found = await good(admin, 'GET', '/?status=PENDING&search=cand2');
    assert.deepStrictEqual([found.rows.length, found.rows[0].full_name, found.rows[0].hike_percentage, found.rows[0].performance.approved_cards, found.rows[0].old_manager], [1, 'Asha TC', 25, 2, 'Tara TL']);
    assert.strictEqual((await good(admin, 'GET', '/?search=%25')).rows.length, 0);
  });

  await test('reject needs a remark and changes nothing else', async () => {
    const { id: other } = await one(`SELECT id FROM employee_promotions WHERE employee_id = $1`, [OTHER]);
    await refused(400, /why/, admin, 'POST', `/${other}/reject`, { remark: ' ' });
    await good(admin, 'POST', `/${other}/reject`, { remark: 'Next quarter' });
    const row = await one(`SELECT * FROM employee_promotions WHERE id = $1`, [other]);
    assert.deepStrictEqual([row.status, row.review_remark, row.reviewed_by, row.email_sent_at], ['REJECTED', 'Next quarter', U.admin, null]);
    assert.deepStrictEqual(await one(`SELECT designation, offered_salary::int AS s FROM employees WHERE id = $1`, [OTHER]), { designation: 'Telecaller', s: 18000 });
    await refused(409, /already rejected/, admin, 'POST', `/${other}/approve`, {});
    assert.strictEqual(mail.sent.length, 0);
  });

  // Four payrolls of the TC: approved, pending, pending in the month of the promotion, paid
  const [M0, M1, M2, M3] = [0, 1, 2, 3].map(monthAgo);
  const recordOf = (employee, m) => one(`SELECT *, gross_earnings::float AS gross FROM payroll_records WHERE employee_id = $1 AND year = $2 AND month = $3`, [employee, m.year, m.month]);
  const setStatus = (employee, m, status) => run(`UPDATE payroll_records SET status = $4::varchar, approved_at = CASE WHEN $4::varchar IN ('APPROVED', 'PAID') THEN NOW() END WHERE employee_id = $1 AND year = $2 AND month = $3`, [employee, m.year, m.month, status]);
  for (const m of [M0, M1, M2, M3]) await payroll.generateMonthlyPayroll(m.year, m.month, [TC, TL], U.admin);
  await setStatus(TC, M3, 'APPROVED');
  await setStatus(TC, M0, 'PAID');
  await setStatus(TL, M1, 'APPROVED');
  await setStatus(TL, M0, 'REJECTED');

  await test('a failure in the middle of an approval saves nothing', async () => {
    await run(`ALTER TABLE employee_hierarchy ADD CONSTRAINT broken CHECK (hierarchy_level <> 'TEAM_LEADER') NOT VALID`);
    const res = await call(admin, 'POST', `/${requestId}/approve`, {});
    assert.strictEqual(res.status, 500);
    await run(`ALTER TABLE employee_hierarchy DROP CONSTRAINT broken`);
    assert.deepStrictEqual(await one(`SELECT e.designation, e.offered_salary::int AS s, p.status, (SELECT COUNT(*)::int FROM employee_salary_structures WHERE basic = 12500) AS n FROM employees e JOIN employee_promotions p ON p.id = $2 WHERE e.id = $1`, [TC, requestId]),
      { designation: 'Telecaller', s: 20000, status: 'PENDING', n: 0 });
    assert.strictEqual(mail.sent.length, 0);
  });

  await test('approve: designation, salary, copies, structure and reporting line', async () => {
    await run(`UPDATE employee_promotions SET effective_date = $2 WHERE id = $1`, [requestId, M1.day(10)]);
    const result = await good(admin, 'POST', `/${requestId}/approve`, { remark: 'Well done' });
    assert.strictEqual(result.email_sent, true);
    assert.match(result.message, /Pending payrolls calculated again: 1\./);
    const e = await one(`SELECT designation, offered_salary::float AS s, annual_ctc::float AS ctc FROM employees WHERE id = $1`, [TC]);
    assert.deepStrictEqual(e, { designation: 'Team Leader', s: 25000, ctc: 300000 });
    assert.strictEqual((await one(`SELECT designation FROM employees WHERE id = $1`, [TWIN])).designation, 'Team Leader');
    assert.deepStrictEqual(await one(`SELECT designation, offered_salary::float AS s FROM employee_joining_details WHERE employee_id = $1`, [TC]), { designation: 'Team Leader', s: 25000 });
    assert.strictEqual(num((await one(`SELECT offered_salary FROM employee_candidates`)).offered_salary), 25000);
    assert.strictEqual((await one(`SELECT designation FROM users WHERE id = $1`, [U.tc])).designation, 'Team Leader');
    const s = await one(`SELECT basic::float AS basic, hra::float AS hra, conveyance::float AS conveyance, other_fixed_allowance::float AS other FROM employee_salary_structures WHERE employee_id = $1 AND is_active`, [TC]);
    assert.deepStrictEqual(s, { basic: 12500, hra: 5000, conveyance: 2500, other: 5000 });
    // A Team Leader no longer reports to a Team Leader; the Manager and above stay
    const { rows: h } = await run(`SELECT hierarchy_level, team_leader_id, manager_id, senior_manager_id, branch_head_id FROM employee_hierarchy WHERE employee_id = $1 AND is_active`, [TC]);
    assert.deepStrictEqual(h, [{ hierarchy_level: 'TEAM_LEADER', team_leader_id: null, manager_id: MGR, senior_manager_id: SM, branch_head_id: BH }]);
    const p = await one(`SELECT status, reviewed_by, review_remark, email_sent_at IS NOT NULL AS mailed, old_hierarchy->>'hierarchy_level' AS old_level, CARDINALITY(profile_ids) AS profiles FROM employee_promotions WHERE id = $1`, [requestId]);
    assert.deepStrictEqual(p, { status: 'APPROVED', reviewed_by: U.admin, review_remark: 'Well done', mailed: true, old_level: 'TC', profiles: 2 });
    assert.ok(audits.some((a) => a.action === 'PROMOTION_APPROVED' && a.target === requestId));
    await refused(409, /already approved/, admin, 'POST', `/${requestId}/approve`, {});
  });

  await test('payroll: only pending months from the effective month on get the new salary', async () => {
    const seen = [];
    for (const m of [M3, M2, M1, M0]) { const r = await recordOf(TC, m); seen.push([r.status, r.gross]); }
    assert.deepStrictEqual(seen, [['APPROVED', 20000], ['PENDING_APPROVAL', 20000], ['PENDING_APPROVAL', 25000], ['PAID', 20000]]);
    // An approved month before the promotion can still be paid, and generating again does not raise or reopen it
    await payroll.requireCurrentSalary(await recordOf(TC, M3));
    assert.strictEqual((await payroll.outdatedApprovedPayrolls(M3.year, M3.month)).size, 0);
    await payroll.generateMonthlyPayroll(M3.year, M3.month, [TC], U.admin);
    await payroll.generateMonthlyPayroll(M2.year, M2.month, [TC], U.admin);
    assert.deepStrictEqual([(await recordOf(TC, M3)).status, (await recordOf(TC, M2)).gross], ['APPROVED', 20000]);
    assert.strictEqual((await payroll.getEmployeeMonthView(TC, M3.year, M3.month)).record.status, 'APPROVED');
    assert.strictEqual((await payroll.getEmployeeMonthView(TC, M1.year, M1.month)).offered_salary, 25000);
  });

  await test('incentives: the months before keep designation, team and salary', async () => {
    const before = await incentives.calculateEmployeeMonth(TC, M2.year, M2.month);
    const after = await incentives.calculateEmployeeMonth(TC, M1.year, M1.month);
    assert.deepStrictEqual([before.role, before.profile.hierarchy.team_leader_id, after.role, after.profile.hierarchy.team_leader_id], ['TC', TL, 'TL', null]);
    const { loadEmployeeIncentiveRules } = require('../utils/helpers/employeeIncentiveRules');
    assert.deepStrictEqual([(await loadEmployeeIncentiveRules(TC, M2.day(1), M2.day(28))).monthlyGross, (await loadEmployeeIncentiveRules(TC, M1.day(1), M1.day(28))).monthlyGross], [20000, 25000]);
  });

  await test('the email shows all details, and escapes them', () => {
    const [message] = mail.sent;
    assert.strictEqual(message.to, 'asha@x.test');
    for (const part of ['Asha TC (CAND2)', 'Previous Designation', 'Telecaller', 'New Designation', 'Team Leader', '₹20,000', '₹25,000', '+₹5,000 / +25.0%', 'Effective Date', 'Yohesa Marketing &amp; Consultation Pvt. Ltd.']) assert.ok(message.html.includes(part), part);
    assert.ok(message.text.includes('Yohesa Marketing & Consultation Pvt. Ltd.'));
    const { html } = buildPromotionEmail({ full_name: '<b>A</b>', code: 'C', old_designation: 'TC', new_designation: 'TL', old_salary: 100, new_salary: 100, hike_amount: 0, hike_percentage: 0, effective_date: today });
    assert.ok(!html.includes('<b>A</b>') && !html.includes('Hike'));
  });

  await test('direct promotion: new manager, approved and rejected payrolls stay, a failed email does not undo it', async () => {
    await refused(400, /higher position/, admin, 'POST', '/direct', ask({ employee_id: TL, new_designation: 'Manager', new_salary: 36000, new_manager_id: MGR }));
    await refused(400, /reports to this employee|higher position/, admin, 'POST', '/direct', ask({ employee_id: SM, new_designation: 'Manager', new_salary: 70000, new_manager_id: MGR }));
    await refused(400, /themselves/, admin, 'POST', '/direct', ask({ employee_id: TL, new_designation: 'Manager', new_manager_id: TL, new_salary: 36000 }));
    mail.mode = 'error';
    const result = await good(admin, 'POST', '/direct', { employee_id: TL, new_designation: 'Manager', new_salary: 36000, effective_date: M1.day(1), new_manager_id: SM });
    assert.strictEqual(result.email_sent, false);
    assert.match(result.message, /could not be sent/);
    assert.ok(!logged.some((l) => l.includes('tl@x.test')), 'no email address in the log');
    const p = await one(`SELECT status, requester_role, email_sent_at, hike_percentage::float AS pct, new_manager_id FROM employee_promotions WHERE employee_id = $1`, [TL]);
    assert.deepStrictEqual(p, { status: 'APPROVED', requester_role: 'SUPER_ADMIN', email_sent_at: null, pct: 20, new_manager_id: SM });
    const h = await one(`SELECT hierarchy_level, team_leader_id, manager_id, senior_manager_id, branch_head_id FROM employee_hierarchy WHERE employee_id = $1 AND is_active`, [TL]);
    assert.deepStrictEqual(h, { hierarchy_level: 'MANAGER', team_leader_id: null, manager_id: null, senior_manager_id: SM, branch_head_id: BH });
    const approved = await recordOf(TL, M1);
    assert.deepStrictEqual([approved.status, approved.gross, (await recordOf(TL, M0)).status, (await recordOf(TL, M0)).gross], ['APPROVED', 30000, 'REJECTED', 30000]);
    await payroll.requireCurrentSalary(approved); // approved before the promotion: can be paid as it is
    assert.strictEqual((await payroll.outdatedApprovedPayrolls(M1.year, M1.month)).size, 0);
    // A correction of the salary afterwards still reopens a payroll approved after the promotion
    await setStatus(TC, M1, 'APPROVED');
    await run(`UPDATE employees SET offered_salary = 26000 WHERE id = $1`, [TC]);
    assert.deepStrictEqual([...(await payroll.outdatedApprovedPayrolls(M1.year, M1.month))], [TC]);
    await run(`UPDATE employees SET offered_salary = 25000 WHERE id = $1`, [TC]);
  });

  await test('an undelivered email is not recorded as sent; designation only keeps the salary', async () => {
    mail.mode = 'undelivered';
    const result = await good(admin, 'POST', '/direct', { employee_id: OTHER, new_designation: 'Senior Telecaller', effective_date: today });
    assert.strictEqual(result.email_sent, false);
    const p = await one(`SELECT old_salary::float AS a, new_salary::float AS b, hike_amount::float AS c, email_sent_at FROM employee_promotions WHERE id = $1`, [result.id]);
    assert.deepStrictEqual(p, { a: 18000, b: 18000, c: 0, email_sent_at: null });
    assert.strictEqual((await one(`SELECT COUNT(*)::int AS n FROM employee_salary_structures WHERE employee_id = $1`, [OTHER])).n, 0);
  });

  await test('not before the last promotion, not for people who left, not below a salary raised meanwhile', async () => {
    await refused(409, /cannot be earlier/, admin, 'POST', '/direct', { employee_id: TC, new_designation: 'Manager', new_salary: 30000, effective_date: M2.day(5) });
    const { id: pending } = await one(`SELECT id FROM employee_promotions WHERE employee_id = $1`, [NEW]);
    await run(`UPDATE employees SET offered_salary = 19000 WHERE id = $1`, [NEW]);
    await refused(409, /now higher/, admin, 'POST', `/${pending}/approve`, {});
    await run(`UPDATE employees SET offered_salary = 15000, employee_status = 'INACTIVE' WHERE id = $1`, [NEW]);
    await refused(409, /not an active/, admin, 'POST', `/${pending}/approve`, {});
    await refused(400, /not found/, admin, 'POST', '/not-an-id/approve', {});
    await refused(404, /not found/, admin, 'POST', `/${id(777)}/approve`, {});
    await refused(404, /not found/, admin, 'POST', '/direct', ask());
  });

  // ── Revoke and delete ──
  const stateOf = async (employee) => ({
    ...(await one(`SELECT designation, offered_salary::float AS salary FROM employees WHERE id = $1`, [employee])),
    structure: (await one(`SELECT (basic + hra + conveyance + COALESCE(da, 0) + COALESCE(medical_allowance, 0) + COALESCE(special_allowance, 0) + COALESCE(other_fixed_allowance, 0))::float AS n FROM employee_salary_structures WHERE employee_id = $1 AND is_active`, [employee]))?.n ?? null,
    hierarchy: (await run(`SELECT hierarchy_level, team_leader_id, manager_id, senior_manager_id, branch_head_id FROM employee_hierarchy WHERE employee_id = $1 AND is_active`, [employee])).rows
  });
  const TC_LINE = [{ hierarchy_level: 'TC', team_leader_id: TL, manager_id: MGR, senior_manager_id: SM, branch_head_id: BH }];

  await test('/me says who can ask for a team', async () => {
    assert.strictEqual((await good(as('sm'), 'GET', '/me')).can_request_team, true);
    assert.strictEqual((await good(hr, 'GET', '/me')).can_request_team, true);
    for (const key of ['tc', 'mgr', 'bh', 'late']) assert.strictEqual((await good(as(key), 'GET', '/me')).can_request_team, false, key);
  });

  await test('revoke and delete: only a Super Admin, revoke needs a reason and an approved promotion', async () => {
    for (const who of [as('tc'), as('sm'), hr, as('senior', 'SENIOR_HR'), as('admin', 'ADMIN')]) {
      await refused(403, /denied/, who, 'POST', `/${requestId}/revoke`, { reason: 'x' });
      await refused(403, /denied/, who, 'DELETE', `/${requestId}`);
    }
    await refused(403, /only view/, sub, 'POST', `/${requestId}/revoke`, { reason: 'x' });
    await refused(403, /only view/, sub, 'DELETE', `/${requestId}`);
    await refused(400, /why/, admin, 'POST', `/${requestId}/revoke`, { reason: ' ' });
    const { id: pending } = await one(`SELECT id FROM employee_promotions WHERE status = 'PENDING' AND employee_id = $1`, [NEW]);
    const { id: rejected } = await one(`SELECT id FROM employee_promotions WHERE status = 'REJECTED' LIMIT 1`);
    await refused(409, /is pending/, admin, 'POST', `/${pending}/revoke`, { reason: 'x' });
    await refused(409, /is rejected/, admin, 'POST', `/${rejected}/revoke`, { reason: 'x' });
    await refused(404, /not found/, admin, 'POST', `/${id(777)}/revoke`, { reason: 'x' });
  });

  await test('revoke: a newer promotion goes first', async () => {
    const before = await stateOf(TC);
    const { id: newer } = await good(admin, 'POST', '/direct', { employee_id: TWIN, new_designation: 'Manager', new_salary: 30000, effective_date: today });
    assert.strictEqual((await stateOf(TC)).salary, 30000);
    await refused(409, /newer approved promotion/, admin, 'POST', `/${requestId}/revoke`, { reason: 'Mistake' });
    await good(admin, 'POST', `/${newer}/revoke`, { reason: 'Mistake' });
    assert.deepStrictEqual(await stateOf(TC), before);
  });

  await test('a failure in the middle of a revocation changes nothing', async () => {
    const before = await stateOf(TC);
    await run(`ALTER TABLE employee_hierarchy ADD CONSTRAINT broken CHECK (hierarchy_level <> 'TC') NOT VALID`);
    assert.strictEqual((await call(admin, 'POST', `/${requestId}/revoke`, { reason: 'Mistake' })).status, 500);
    await run(`ALTER TABLE employee_hierarchy DROP CONSTRAINT broken`);
    assert.deepStrictEqual(await stateOf(TC), before);
    assert.strictEqual((await one(`SELECT status FROM employee_promotions WHERE id = $1`, [requestId])).status, 'APPROVED');
  });

  await test('revoke: designation, salary, copies, structure, reporting line and pending payrolls go back, approved ones stay', async () => {
    await setStatus(TC, M0, 'PENDING_APPROVAL');
    await payroll.generateMonthlyPayroll(M0.year, M0.month, [TC], U.admin);
    assert.deepStrictEqual([(await recordOf(TC, M0)).gross, (await recordOf(TC, M1)).gross, (await recordOf(TC, M1)).status], [25000, 25000, 'APPROVED']);
    const mails = mail.sent.length;
    const listed = (await good(admin, 'GET', '/?search=cand2&status=APPROVED')).rows[0];
    assert.deepStrictEqual([listed.current_designation, listed.current_salary, listed.old_designation, listed.old_salary], ['Team Leader', 25000, 'Telecaller', 20000]);
    const result = await good(admin, 'POST', `/${requestId}/revoke`, { reason: 'Entered for the wrong person' });
    assert.match(result.message, /Pending payrolls calculated again: 1\./);
    assert.match(result.warning, /Already approved with the higher salary and not changed: \w{3} \d{4}\./);
    assert.ok(!/Already paid/.test(result.warning));
    assert.deepStrictEqual(await stateOf(TC), { designation: 'Telecaller', salary: 20000, structure: 20000, hierarchy: TC_LINE });
    assert.strictEqual(num((await one(`SELECT annual_ctc FROM employees WHERE id = $1`, [TC])).annual_ctc), 240000);
    assert.strictEqual((await one(`SELECT designation FROM employees WHERE id = $1`, [TWIN])).designation, 'Telecaller');
    assert.deepStrictEqual(await one(`SELECT designation, offered_salary::float AS s FROM employee_joining_details WHERE employee_id = $1`, [TC]), { designation: 'Telecaller', s: 20000 });
    assert.strictEqual(num((await one(`SELECT offered_salary FROM employee_candidates`)).offered_salary), 20000);
    assert.strictEqual((await one(`SELECT designation FROM users WHERE id = $1`, [U.tc])).designation, 'Telecaller');
    const seen = [];
    for (const m of [M3, M2, M1, M0]) { const r = await recordOf(TC, m); seen.push([r.status, r.gross]); }
    assert.deepStrictEqual(seen, [['APPROVED', 20000], ['PENDING_APPROVAL', 20000], ['APPROVED', 25000], ['PENDING_APPROVAL', 20000]]);
    const p = await one(`SELECT status, revoked_by, revoke_reason, revoked_at IS NOT NULL AS at, review_remark FROM employee_promotions WHERE id = $1`, [requestId]);
    assert.deepStrictEqual(p, { status: 'REVOKED', revoked_by: U.admin, revoke_reason: 'Entered for the wrong person', at: true, review_remark: 'Well done' });
    assert.ok(audits.some((a) => a.action === 'PROMOTION_REVOKED' && a.target === requestId));
    assert.strictEqual(mail.sent.length, mails);
    await refused(409, /is revoked/, admin, 'POST', `/${requestId}/revoke`, { reason: 'again' });
    // The approved month is not paid with the wrong salary by accident: the payment asks to generate it again
    await assert.rejects(async () => payroll.requireCurrentSalary(await recordOf(TC, M1)));
    assert.strictEqual((await incentives.calculateEmployeeMonth(TC, M1.year, M1.month)).role, 'TC');
    assert.strictEqual((await good(as('tc'), 'GET', '/me')).history.find((h) => h.id === requestId).status, 'REVOKED');
  });

  await test('revoke: a paid month stays with a warning, a month paid with the old salary is not named', async () => {
    await setStatus(TL, M0, 'PENDING_APPROVAL');
    await payroll.generateMonthlyPayroll(M0.year, M0.month, [TL], U.admin);
    await setStatus(TL, M0, 'PAID');
    const { id: promotion } = await one(`SELECT id FROM employee_promotions WHERE employee_id = $1 AND status = 'APPROVED'`, [TL]);
    const { warning } = await good(admin, 'POST', `/${promotion}/revoke`, { reason: 'Mistake' });
    assert.match(warning, /Already paid with the higher salary and not changed/);
    assert.ok(!/Already approved/.test(warning));
    assert.match(warning, /still report to Tara TL: \d/);
    assert.deepStrictEqual([(await recordOf(TL, M0)).status, (await recordOf(TL, M0)).gross], ['PAID', 36000]);
    assert.deepStrictEqual(await stateOf(TL), { designation: 'Team Leader', salary: 30000, structure: 30000, hierarchy: [{ hierarchy_level: 'TEAM_LEADER', team_leader_id: null, manager_id: MGR, senior_manager_id: SM, branch_head_id: BH }] });
  });

  await test('revoke: a first salary goes back to none; designation only keeps the salary', async () => {
    const { id: first } = await good(admin, 'POST', '/direct', { employee_id: LATE, new_designation: 'Quality Analyst', new_salary: 21000, effective_date: today });
    assert.strictEqual((await stateOf(LATE)).structure, 21000);
    await good(admin, 'POST', `/${first}/revoke`, { reason: 'Mistake' });
    assert.deepStrictEqual(await stateOf(LATE), { designation: 'Telecaller', salary: null, structure: null, hierarchy: [] });
    const { id: title } = await one(`SELECT id FROM employee_promotions WHERE employee_id = $1 AND status = 'APPROVED'`, [OTHER]);
    await run(`UPDATE employees SET offered_salary = 18500 WHERE id = $1`, [OTHER]); // raised later, not by the promotion
    await good(admin, 'POST', `/${title}/revoke`, { reason: 'Mistake' });
    assert.deepStrictEqual(await stateOf(OTHER), { designation: 'Telecaller', salary: 18500, structure: null, hierarchy: [] });
  });

  await test('delete: pending and rejected requests only', async () => {
    const before = await stateOf(NEW);
    const { id: pending } = await one(`SELECT id FROM employee_promotions WHERE status = 'PENDING' AND employee_id = $1`, [NEW]);
    const { id: rejected } = await one(`SELECT id FROM employee_promotions WHERE status = 'REJECTED' LIMIT 1`);
    for (const target of [pending, rejected]) {
      await good(admin, 'DELETE', `/${target}`);
      assert.strictEqual(await one(`SELECT 1 FROM employee_promotions WHERE id = $1`, [target]), undefined);
      assert.ok(audits.some((a) => a.action === 'PROMOTION_DELETED' && a.target === target));
      await refused(404, /not found/, admin, 'DELETE', `/${target}`);
    }
    assert.deepStrictEqual(await stateOf(NEW), before);
    await refused(409, /pending and rejected/, admin, 'DELETE', `/${requestId}`);
    const { id: approved } = await good(admin, 'POST', '/direct', { employee_id: OTHER, new_designation: 'Senior Telecaller', effective_date: today });
    await refused(409, /Revoke it instead/, admin, 'DELETE', `/${approved}`);
    await refused(400, /not found/, admin, 'DELETE', '/not-an-id');
    assert.strictEqual((await good(admin, 'GET', '/?status=REVOKED')).rows.length, (await good(admin, 'GET', '/')).counts.REVOKED);
  });

  server.close();
  console.log(`\n${passed} promotion tests passed`);
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
