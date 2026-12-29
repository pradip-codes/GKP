/**
 * Salary-paid incentives end to end: application → incentive → release → payroll → screens, on real SQL.
 * The database is an in-process Postgres (PGlite) that exists only in memory. Your own database is never opened.
 *
 * PGlite is not a project dependency. Install it anywhere and point to it:
 *   npm i --prefix <folder> @electric-sql/pglite
 *   PGLITE_DIR=<folder>/node_modules/@electric-sql/pglite node src/tests/test_salary_incentive_flow.js
 * One connection is used, so this does not test two requests at the same moment.
 */
const assert = require('assert');
const http = require('http');
const path = require('path');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.SKIP_DB = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';
process.env.INCENTIVE_GO_LIVE_MONTH = '2026-10'; // October is the first salary month here, so every tested month is over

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
const audits = [];
stub('../modules/admin/audit.service.js', { logAction: async (...args) => { audits.push(args); } });
// Selecting a candidate sends an invitation: never for real
const sent = [];
stub('../services/email/email.service.js', new Proxy({}, { get: () => async (...args) => { sent.push(args); } }));
stub('../services/sms/sms.service.js', new Proxy({}, { get: () => async (...args) => { sent.push(args); } }));
stub('../middleware/authentication/jwtAuth.middleware.js', (req, res, next) => next());

const auth = require('../middleware/authentication/auth.middleware');
let currentUser;
auth.authenticate = (req, res, next) => { req.user = { ...currentUser }; next(); };
auth.syncUser = (req, res, next) => next();

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ADMIN, U_TC, U_TL, TC, TC_TWIN, TL, BANK, PRODUCT, PARTNER, U_PARTNER, OTHER] = Array.from({ length: 11 }, (_, i) => id(i + 1));

const SCHEMA = `
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  SET TIME ZONE 'UTC';
  CREATE TABLE users (id UUID PRIMARY KEY, full_name TEXT, role TEXT, email TEXT, mobile TEXT, department TEXT, designation TEXT, branch_office TEXT);
  CREATE TABLE banks (id UUID PRIMARY KEY, name TEXT, short_code TEXT, logo_url TEXT, is_active BOOLEAN DEFAULT true);
  CREATE TABLE products (id UUID PRIMARY KEY, bank_id UUID, name TEXT, slug TEXT, category TEXT, sub_category TEXT, commission_amount NUMERIC, commission_value NUMERIC, metadata JSONB);
  CREATE TABLE customers (id UUID PRIMARY KEY, full_name TEXT, mobile TEXT);
  CREATE TABLE leads (id UUID PRIMARY KEY, customer_name TEXT, created_by UUID);
  CREATE TABLE partner_profiles (id UUID PRIMARY KEY, user_id UUID);
  CREATE TABLE employees (id UUID PRIMARY KEY, user_id UUID REFERENCES users(id), employee_id TEXT, full_name TEXT, designation TEXT, department TEXT,
    mobile_number TEXT, email_id TEXT, employee_status TEXT DEFAULT 'ACTIVE', status TEXT, offered_salary NUMERIC, joining_date DATE, company_name TEXT,
    branch_office TEXT, deactivated_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT '2025-01-01', updated_at TIMESTAMPTZ DEFAULT '2025-01-01');
  CREATE TABLE applications (id UUID PRIMARY KEY, app_number TEXT, status TEXT, employee_id UUID, submitted_by UUID, partner_id UUID, lead_id UUID, customer_id UUID,
    product_id UUID, bank_id UUID, customer_name TEXT, customer_mobile TEXT, app_file_generated TEXT, process_type TEXT, final_status TEXT, approved_at TIMESTAMPTZ,
    commission_amount NUMERIC, commission_status TEXT DEFAULT 'pending', commission_released BOOLEAN DEFAULT false, commission_received_at TIMESTAMPTZ, commission_paid_at TIMESTAMPTZ,
    tracking_token TEXT, bank_application_number TEXT, bank_ref_number TEXT, metadata JSONB DEFAULT '{}', status_history JSONB DEFAULT '[]',
    created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE physical_application_details (application_id UUID, final_status TEXT);
  CREATE TABLE application_timeline (id UUID DEFAULT uuid_generate_v4(), application_id UUID, event_type TEXT, status TEXT, title TEXT, description TEXT, activity TEXT, remarks TEXT, actor_type TEXT, actor_id UUID, performed_by UUID, created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE employee_product_links (employee_id UUID, product_id UUID, incentive_amount NUMERIC, status TEXT);
  CREATE TABLE employee_hierarchy (employee_id UUID, team_leader_id UUID, manager_id UUID, branch_head_id UUID, hierarchy_level TEXT, assigned_at TIMESTAMPTZ DEFAULT NOW(), is_active BOOLEAN DEFAULT true);
  CREATE TABLE employee_bank_assignments (employee_id UUID, bank_id UUID);
  CREATE TABLE employee_salary_structures (employee_id UUID, basic NUMERIC, da NUMERIC, hra NUMERIC, conveyance NUMERIC, medical_allowance NUMERIC,
    special_allowance NUMERIC, other_fixed_allowance NUMERIC, effective_from DATE, is_active BOOLEAN DEFAULT true, id UUID DEFAULT uuid_generate_v4(), created_by UUID, updated_at TIMESTAMPTZ);
  ALTER TABLE employees ADD candidate_id UUID, ADD work_location TEXT, ADD whatsapp_number TEXT, ADD date_of_birth DATE, ADD gender TEXT, ADD employment_type TEXT, ADD emergency_contact_name TEXT,
    ADD emergency_contact_number TEXT, ADD current_address TEXT, ADD permanent_address TEXT, ADD bank_name TEXT, ADD epf_number TEXT, ADD uan_number TEXT;
  CREATE TABLE employee_joining_details (employee_id UUID, offered_salary NUMERIC, joining_date DATE, bank_account_number TEXT, full_name TEXT, mobile_number TEXT, email_id TEXT, designation TEXT, department TEXT,
    reporting_manager TEXT, work_location TEXT, date_of_birth DATE, gender TEXT, whatsapp_number TEXT, emergency_contact_name TEXT, emergency_contact_number TEXT, current_address TEXT, permanent_address TEXT,
    employment_type TEXT, bank_account_holder_name TEXT, ifsc_code TEXT, pan_number TEXT, aadhaar_number TEXT, updated_at TIMESTAMPTZ);
  CREATE TABLE employee_candidates (id UUID, reference_code TEXT, offered_salary NUMERIC, updated_at TIMESTAMPTZ, full_name TEXT, mobile_number TEXT, email_id TEXT, employee_id TEXT, date_of_birth DATE, current_address TEXT,
    how_did_you_hear TEXT, interview_feedback TEXT, fluent_languages TEXT, branch_office TEXT, expected_salary NUMERIC, interview_status TEXT, converted_to_employee_id UUID, conversion_date TIMESTAMP,
    offered_designation TEXT, offered_department TEXT, expected_joining_date DATE);
  ALTER TABLE users ALTER id SET DEFAULT uuid_generate_v4(), ADD status TEXT, ADD employee_id TEXT, ADD password_hash TEXT, ADD must_change_password BOOLEAN, ADD is_active BOOLEAN, ADD activated_at TIMESTAMPTZ,
    ADD deactivated_at TIMESTAMPTZ, ADD updated_at TIMESTAMPTZ;
  ALTER TABLE partner_profiles ADD partner_code TEXT;
  ALTER TABLE employees ALTER id SET DEFAULT uuid_generate_v4(), ADD recruitment_source TEXT, ADD interviewer_id UUID, ADD interview_feedback TEXT, ADD interview_result TEXT, ADD activation_status TEXT, ADD is_active BOOLEAN,
    ADD activated_at TIMESTAMPTZ, ADD activated_by UUID, ADD created_by UUID, ADD fluent_languages TEXT;
  CREATE TABLE employee_onboarding_checklist (employee_id UUID UNIQUE, interview_completed BOOLEAN, interview_completed_at TIMESTAMPTZ, employee_created BOOLEAN, employee_created_at TIMESTAMPTZ, activated BOOLEAN,
    activated_at TIMESTAMPTZ, overall_progress INTEGER, current_stage TEXT);
  CREATE TABLE payslip_requests (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID, payroll_record_id UUID UNIQUE, month INTEGER, year INTEGER, salary_month TEXT, status TEXT, rejection_reason TEXT,
    review_note TEXT, reviewed_by UUID, reviewed_at TIMESTAMPTZ, requested_at TIMESTAMPTZ, payslip_file_key TEXT, payslip_file_name TEXT, payslip_file_url TEXT, payroll_verified BOOLEAN,
    created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE employee_attendance (id UUID DEFAULT uuid_generate_v4(), employee_id UUID, attendance_date DATE, status TEXT);
  CREATE TABLE employee_bonus_transactions (employee_id UUID, bonus_amount NUMERIC, status TEXT, paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ);
  CREATE TABLE wallet_ledger (id UUID PRIMARY KEY, partner_id UUID, application_id UUID, credit NUMERIC, transaction_type TEXT, description TEXT, status TEXT, reference_number TEXT);
  CREATE TABLE employee_incentive_transactions (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID NOT NULL REFERENCES employees(id), product_id UUID,
    application_id UUID REFERENCES applications(id), transaction_type VARCHAR(50) NOT NULL, amount DECIMAL(10,2) NOT NULL, incentive_type VARCHAR(20), status VARCHAR(50) DEFAULT 'PENDING',
    hold_until DATE, release_date DATE, hold_reason TEXT, payment_method VARCHAR(50), payment_reference VARCHAR(100), paid_at TIMESTAMPTZ, released_at TIMESTAMPTZ, wallet_ledger_id UUID,
    application_status VARCHAR(50), customer_name VARCHAR(100), created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(), processed_by UUID);
  CREATE UNIQUE INDEX idx_emp_incentive_tx_app_id ON employee_incentive_transactions(application_id) WHERE application_id IS NOT NULL;
  CREATE TABLE payroll_records (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID NOT NULL, month INTEGER NOT NULL, year INTEGER NOT NULL, working_days INTEGER, present_days NUMERIC,
    leave_days NUMERIC, lop_days NUMERIC, late_count INTEGER, incentive_amount NUMERIC(12,2), overtime_amount NUMERIC(12,2), overtime_hours NUMERIC, bonus_amount NUMERIC(12,2), other_earnings_amount NUMERIC(12,2),
    advance_recovery_amount NUMERIC(12,2), earnings JSONB, deductions JSONB, employer_contributions JSONB, attendance_summary JSONB, gross_earnings NUMERIC(12,2), total_deductions NUMERIC(12,2), net_pay NUMERIC(12,2),
    status VARCHAR(20), rejection_reason TEXT, generated_by UUID, company_name TEXT, approved_by UUID, approved_at TIMESTAMPTZ, paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (employee_id, year, month));
  INSERT INTO users (id, full_name, role) VALUES ('${ADMIN}', 'Admin', 'SUPER_ADMIN'), ('${U_TC}', 'Asha TC', 'EMPLOYEE'), ('${U_TL}', 'Tara TL', 'EMPLOYEE'), ('${U_PARTNER}', 'Partner', 'PARTNER');
  INSERT INTO partner_profiles VALUES ('${PARTNER}', '${U_PARTNER}');
  INSERT INTO banks (id, name) VALUES ('${BANK}', 'IndusInd Bank');
  INSERT INTO products (id, bank_id, name, category) VALUES ('${PRODUCT}', '${BANK}', 'IndusInd Card', 'credit_card');
  INSERT INTO employees (id, user_id, employee_id, full_name, designation, offered_salary, joining_date) VALUES
    ('${TC}', '${U_TC}', 'E1', 'Asha TC', 'Telecaller', 25500, '2025-01-01'), ('${TL}', '${U_TL}', 'E2', 'Tara TL', 'Team Leader', 40000, '2025-01-01');
  INSERT INTO employee_hierarchy (employee_id, team_leader_id, hierarchy_level) VALUES ('${TC}', '${TL}', 'TC'), ('${TL}', NULL, 'TEAM_LEADER');
  INSERT INTO employee_bank_assignments VALUES ('${TC}', '${BANK}'), ('${TL}', '${BANK}');
`;

let passed = 0;
const test = async (name, work) => {
  try { await work(); passed += 1; console.log(`  ok - ${name}`); } catch (err) {
    console.error(`  FAILED - ${name}\n`, err, '\nLogged:', logged.slice(-6));
    process.exit(1);
  }
};
const one = async (sql, params) => (await run(sql, params)).rows[0];

(async () => {
  await pg.exec(SCHEMA);
  const { migrateBankDesignationIncentives } = require('../database/migrations/migrate_bank_designation_incentives');
  await migrateBankDesignationIncentives();
  await migrateBankDesignationIncentives(); // safe to repeat

  const incentives = require('../modules/incentives/designation-incentive.service');
  const payroll = require('../modules/payroll/payroll.service');
  const applications = require('../modules/crm/application.controller');
  const { getMyPerformance } = require('../modules/crm/employee-performance.controller');
  const walletService = require('../modules/wallet/service');
  const partnerCommission = require('../modules/partner/commission.service');

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.user = { ...currentUser }; next(); });
  app.use('/employees', require('../modules/employee-management/employee-management.routes'));
  app.use('/hr/payroll', require('../modules/payroll/payroll.hr.routes'));
  app.use('/hr', require('../modules/hr/hr.payslips-attendance.routes'));
  app.use('/office', require('../modules/hr/hr.routes'));
  // What employee.routes.js does before these routers: the profile of the login
  const asEmployee = async (req, res, next) => { req.employee = await one(`SELECT * FROM employees WHERE user_id = $1`, [req.user.id]); next(); };
  app.use('/employee/payroll', asEmployee, require('../modules/payroll/payroll.employee.routes'));
  app.use('/employee', asEmployee, require('../modules/employee/employee.hr.routes'));
  app.get('/my-performance', getMyPerformance);
  app.put('/app/:id/commission', applications.updateCommission);
  app.post('/app/manual', applications.manualCommission);
  app.post('/app/:id/release', applications.releaseCommission);
  app.post('/app/:id/hold', applications.holdCommission);
  app.post('/app/bulk', applications.bulkUpdateStatus);
  app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message, stack: err.stack })); // eslint-disable-line no-unused-vars
  const server = http.createServer(app);
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const admin = { id: ADMIN, role: 'SUPER_ADMIN' };
  const call = async (method, url, body, user = admin) => {
    currentUser = user;
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const good = async (...args) => { const res = await call(...args); assert.strictEqual(res.status, 200, JSON.stringify(res.body)); return res.body; };

  const rule = (designation, extra) => run(`
    INSERT INTO bank_designation_incentive_rules (bank_id, designation, target_type, fixed_target, salary_divisor, card_categories, priority_category, effective_from, effective_to)
    VALUES ($1, $2, $3, $4, $5, $6, 'All Cards', '2026-10-01', '2026-12-31')`,
  [BANK, designation, extra.type, extra.target || 0, extra.divisor || 1000, JSON.stringify([{ category: 'All Cards', incentive_rate: extra.rate }])]);
  await rule('TC', { type: 'SALARY_BASED', divisor: 10000, rate: 500 }); // 25,500 / 10,000 = 2 cards
  await rule('TL', { type: 'FIXED', target: 1, rate: 100 });

  let cardNo = 100;
  /** A card created in September, approved by a Super Admin through the real bulk status change. */
  const approveCard = async (approvedAt, extra = {}) => {
    cardNo += 1;
    const row = { employee_id: TC, submitted_by: U_TC, final_status: null, ...extra };
    await run(`INSERT INTO applications (id, app_number, status, employee_id, submitted_by, product_id, app_file_generated, final_status, approved_at, created_at, customer_name, commission_amount)
      VALUES ($1, $2, 'details_submitted', $3, $4, $5, 'Yes', $6, $7, $8, 'Customer', 900)`,
    [id(cardNo), `A${cardNo}`, row.employee_id, row.submitted_by, PRODUCT, row.final_status, approvedAt, `2026-09-2${cardNo % 10}T10:00:00Z`]);
    await good('POST', '/app/bulk', { ids: [id(cardNo)], status: 'approved' });
    return id(cardNo);
  };
  const tx = (appId) => one(`SELECT *, TO_CHAR(incentive_month, 'YYYY-MM') AS earned, TO_CHAR(payout_month, 'YYYY-MM') AS payout, amount::float AS amount FROM employee_incentive_transactions WHERE application_id = $1`, [appId]);
  const release = async (...ids) => good('POST', '/employees/incentives/bulk-update-status', { incentive_ids: ids, status: 'RELEASE', payment_reference: 'T' });
  const generate = async (employeeId, month, status = 'PENDING_APPROVAL') => {
    const computed = await payroll.computePayroll(employeeId, 2026, month);
    return payroll.upsertPayrollRecord(employeeId, computed, ADMIN, status);
  };
  const incentiveLine = (record) => record.earnings.find((e) => e.label === 'Incentives');
  const kpi = async (month) => (await good('GET', `/my-performance?range=month&month=${month}`, null, { id: U_TC, role: 'EMPLOYEE' })).data;
  const overview = async (month) => {
    const last = new Date(2026, Number(month.slice(5)), 0).getDate();
    return good('GET', `/employees/incentives/overview?startDate=${month}-01&endDate=${month}-${last}&limit=100&trend_freq=monthly`);
  };
  const fromPayroll = async (month) => (await one(`SELECT COALESCE(SUM(incentive_amount), 0)::float AS total FROM payroll_records WHERE month = $1`, [month])).total;

  const cards = [];
  await test('salary-based target uses the offered salary when there is no salary structure', async () => {
    for (const day of ['05', '06', '07', '08']) cards.push(await approveCard(`2026-10-${day}T06:00:00Z`, day === '08' ? { final_status: 'In Process' } : {}));
    const report = await incentives.getMonthlyReport(TC, 2026, 10);
    const [bank] = report.bank_breakdown;
    assert.deepStrictEqual(bank.salary_working, { monthly_gross: 25500, divisor: 10000 });
    assert.deepStrictEqual([bank.target_count, bank.app_file_yes_cards_count, bank.earned_incentive], [2, 4, 1000]);
    await run(`UPDATE employees SET offered_salary = NULL WHERE id = $1`, [TC]);
    await run(`INSERT INTO employee_salary_structures (employee_id, basic, effective_from, is_active) VALUES ($1, 30000, '2025-01-01', true)`, [TC]);
    assert.strictEqual((await incentives.getMonthlyReport(TC, 2026, 10)).bank_breakdown[0].target_count, 3, 'structure when no salary was offered');
    await run(`UPDATE employees SET offered_salary = 25500 WHERE id = $1`, [TC]);
  });

  await test('cards count in the month they are approved, on the dashboard and in the application list behind it', async () => {
    const october = await kpi('2026-10');
    assert.deepStrictEqual([october.status.approved, october.applications.length, october.incentive_eligible], [4, 4, 4]);
    assert.ok(october.applications.every((a) => a.final_status === 'Approved' && a.counted_on.startsWith('2026-10')));
    assert.strictEqual((await kpi('2026-09')).total, 0, 'not in the month of creation as well');
  });

  await test('/hr/payroll refuses a running month, a rejected payroll and changed amounts', async () => {
    const approve = (record) => call('POST', `/hr/payroll/records/${record.id}/approve`);
    const now = new Date(Date.now() + 5.5 * 3600 * 1000);
    const running = await one(`INSERT INTO payroll_records (employee_id, month, year, gross_earnings, total_deductions, net_pay, status) VALUES ($1, $2, $3, 0, 0, 0, 'PENDING_APPROVAL') RETURNING *`,
      [TL, now.getUTCMonth() + 1, now.getUTCFullYear()]);
    const refused = await approve(running);
    assert.deepStrictEqual([refused.status, /month ends/.test(refused.body.message)], [409, true]);
    await run(`DELETE FROM payroll_records`);

    const record = await generate(TC, 10);
    await run(`UPDATE payroll_records SET status = 'REJECTED' WHERE id = $1`, [record.id]);
    assert.match((await approve(record)).body.message, /rejected/);
    await run(`UPDATE payroll_records SET status = 'PENDING_APPROVAL', net_pay = net_pay + 5 WHERE id = $1`, [record.id]);
    const changed = await approve(record);
    assert.deepStrictEqual([changed.status, /changed after/.test(changed.body.message)], [409, true], JSON.stringify(changed.body));
    const bulk = await good('POST', '/hr/payroll/records/bulk-approve', { month: 10, year: 2026 });
    assert.deepStrictEqual([bulk.data.count, bulk.data.failed.length], [0, 1]);
    assert.strictEqual((await one(`SELECT status FROM payroll_records WHERE id = $1`, [record.id])).status, 'PENDING_APPROVAL');
    await generate(TC, 10);

    // The same person under a second code: one approved payroll per month
    await run(`INSERT INTO employees (id, user_id, employee_id, full_name, designation, employee_status) VALUES ($1, $2, 'E1B', 'Asha TC', 'Telecaller', 'TERMINATED')`, [TC_TWIN, U_TC]);
    await run(`INSERT INTO payroll_records (employee_id, month, year, status) VALUES ($1, 10, 2026, 'APPROVED')`, [TC_TWIN]);
    assert.match((await approve(record)).body.message, /already has an approved payroll/);
    await run(`DELETE FROM payroll_records WHERE employee_id = $1`, [TC_TWIN]);
    await run(`DELETE FROM employees WHERE id = $1`, [TC_TWIN]);
  });

  await test('an incentive released in time is in that salary, and an approved payroll cannot be changed any more', async () => {
    const third = await tx(cards[2]);
    assert.deepStrictEqual([third.amount, third.status, third.earned, third.payout], [500, 'PENDING', '2026-10', null]);
    await release(third.id);
    const record = await one(`SELECT * FROM payroll_records WHERE employee_id = $1 AND month = 10`, [TC]); // refreshed by the release
    assert.strictEqual(incentiveLine(record).amount, 500);
    await good('POST', `/hr/payroll/records/${record.id}/approve`);
    const again = await payroll.upsertPayrollRecord(TC, { ...(await payroll.computePayroll(TC, 2026, 10)), netPay: 1 }, ADMIN);
    assert.deepStrictEqual([again.status, again.net_pay], ['APPROVED', record.net_pay]);
  });

  let late;
  await test('released after the approval, or approved late: paid with the next open salary, still an October card', async () => {
    await release((await tx(cards[3])).id);
    const fourth = await tx(cards[3]);
    assert.deepStrictEqual([fourth.status, fourth.earned, fourth.payout, fourth.wallet_ledger_id], ['RELEASE', '2026-10', '2026-11', null]);

    late = await approveCard('2026-10-30T06:00:00Z', { employee_id: null }); // the employee submitted it, employee_id is empty
    assert.deepStrictEqual([(await tx(late)).status, (await tx(late)).amount, (await tx(late)).earned], ['PENDING', 500, '2026-10']);
    assert.strictEqual((await kpi('2026-10')).status.approved, 5);
    assert.strictEqual((await incentives.getSalaryIncentive(TC, 2026, 11)).pending, 500);
    await release((await tx(late)).id);

    const november = await generate(TC, 11);
    assert.strictEqual(incentiveLine(november).amount, 1000);
    assert.match(incentiveLine(november).note, /1000\.00 from earlier months/);
    assert.strictEqual((await incentives.getSalaryIncentive(TC, 2026, 10)).amount, 500, 'October is not paid twice');
    const report = await incentives.getMonthlyReport(TC, 2026, 10);
    assert.deepStrictEqual([report.salary_month, report.carried_out], ['2026-11', [{ incentive_month: '2026-10', salary_month: '2026-11', amount: 1000 }]]);
    assert.strictEqual((await incentives.getMonthlyReport(TC, 2026, 11)).carried_in[0].amount, 1000);
  });

  await test('team incentive: late team cards become a second row, paid with the next open salary', async () => {
    await incentives.settleIncentiveMonth(2026, 10);
    const rows = async () => (await run(`SELECT id, carry_no, amount::float AS amount, status, TO_CHAR(payout_month, 'YYYY-MM') AS payout FROM employee_incentive_transactions WHERE employee_id = $1 ORDER BY carry_no`, [TL])).rows;
    let [first] = await rows();
    assert.strictEqual(first.amount, 400); // 5 cards, target 1, 100 each
    await release(first.id);
    const record = await generate(TL, 10);
    assert.strictEqual(incentiveLine(record).amount, 400);
    await good('POST', `/hr/payroll/records/${record.id}/approve`);
    await approveCard('2026-10-31T06:00:00Z');
    await incentives.settleIncentiveMonth(2026, 10);
    await incentives.settleIncentiveMonth(2026, 10); // repeating adds nothing
    const all = await rows();
    assert.deepStrictEqual(all.map((r) => [r.carry_no, r.amount, r.status]), [[0, 400, 'RELEASE'], [1, 100, 'PENDING']]);
    await release(all[1].id);
    assert.strictEqual((await rows())[1].payout, '2026-11');
    await generate(TL, 11);
    await release((await run(`SELECT id FROM employee_incentive_transactions WHERE status = 'PENDING'`)).rows[0].id);
    await generate(TC, 11);
  });

  await test('Employee Incentives and Wallet & Settlements totals match payroll, month by month', async () => {
    for (const [month, number, total] of [['2026-10', 10, 900], ['2026-11', 11, 1600]]) {
      const data = await overview(month);
      assert.strictEqual(Number(data.kpi.total_paid ?? data.kpi.paid ?? data.kpi.released), total, `${month} ${JSON.stringify(data.kpi)}`);
      assert.strictEqual(await fromPayroll(number), total);
      assert.ok(data.table.data.length && data.table.data.every((r) => r.salary_month === month));
    }
    assert.strictEqual((await overview('2026-09')).table.data.length, 0);
    assert.strictEqual((await good('GET', `/employees/incentives/employee/${TC}/breakdown`)).success, true);
    const history = await good('GET', '/employees/incentive-history?year=2026&month=11');
    const october = (history.monthly_comparison || history.data?.monthly_comparison || []).find((m) => m.month === 10);
    assert.deepStrictEqual([october.approved_cards, october.total_incentive], [6, 2500], 'by earned month: 4 cards x 500 + team 500');
  });

  await test('marking a salary as paid pays only the incentives of that salary', async () => {
    const october = await one(`SELECT id FROM payroll_records WHERE employee_id = $1 AND month = 10`, [TC]);
    await good('POST', `/hr/payroll/records/${october.id}/mark-paid`);
    assert.deepStrictEqual([(await tx(cards[2])).status, (await tx(cards[3])).status], ['PAID', 'RELEASE']);
    const november = await one(`SELECT id FROM payroll_records WHERE employee_id = $1 AND month = 11`, [TC]);
    await good('POST', `/hr/payroll/records/${november.id}/approve`);
    await good('POST', `/hr/payroll/records/${november.id}/mark-paid`);
    assert.strictEqual((await tx(cards[3])).status, 'PAID');
  });

  await test('a salary-month incentive created earlier is not in the payroll of the month before go-live', async () => {
    await run(`UPDATE employee_incentive_transactions SET created_at = '2026-09-29T10:00:00Z' WHERE application_id = $1`, [cards[2]]);
    assert.strictEqual(incentiveLine(await payroll.computePayroll(TC, 2026, 9)).amount, 0);
    await run(`INSERT INTO employee_incentive_transactions (employee_id, transaction_type, amount, status, created_at) VALUES ($1, 'DIRECT', 70, 'RELEASE', '2026-09-15')`, [TC]);
    assert.strictEqual(incentiveLine(await payroll.computePayroll(TC, 2026, 9)).amount, 70, 'an older one still is');
  });

  await test('plan with slabs: only cards above the target are paid, in the report, the transactions and the salary', async () => {
    const [user, person, plan] = [id(50), id(51), id(52)];
    await run(`INSERT INTO users (id, full_name, role) VALUES ($1, 'Slab TC', 'EMPLOYEE')`, [user]);
    await run(`INSERT INTO employees (id, user_id, employee_id, full_name, designation, offered_salary, joining_date) VALUES ($1, $2, 'E3', 'Slab TC', 'Telecaller', 20000, '2025-01-01')`, [person, user]);
    await run(`INSERT INTO incentive_plans (id, designation, effective_from, effective_to) VALUES ($1, 'TC', '2026-10-01', '2026-10-31')`, [plan]);
    await run(`INSERT INTO incentive_plan_employees VALUES ($1, $2)`, [plan, person]);
    await run(`INSERT INTO incentive_plan_products (plan_id, bank_id, priority_order, target_type, salary_divisor, card_categories, priority_category, target_slabs)
      VALUES ($1, $2, 1, 'SALARY_BASED', 10000, $3, 'All Cards', $4)`,
    [plan, BANK, JSON.stringify([{ category: 'All Cards', incentive_rate: 999 }]), JSON.stringify([{ min_target: 0, max_target: 1, incentive: 100 }, { min_target: 1, max_target: null, incentive: 150 }])]);
    const mine = [];
    const add = async (day) => mine.push(await approveCard(`2026-10-${day}T06:00:00Z`, { employee_id: person, submitted_by: user }));
    const reportBank = async () => (await incentives.getMonthlyReport(person, 2026, 10)).bank_breakdown[0];
    await add('11');
    await add('12');
    assert.deepStrictEqual([(await reportBank()).target_count, (await reportBank()).target_achieved, (await reportBank()).earned_incentive], [2, true, 0]);
    assert.strictEqual(await tx(mine[1]), undefined, 'a target card has no transaction');
    await add('13');
    await add('14');
    const bank = await reportBank();
    assert.deepStrictEqual(bank.slab_breakdown.map((s) => [s.from, s.to, s.cards, s.amount]), [[1, 1, 1, 100], [2, null, 1, 150]]);
    assert.strictEqual(bank.earned_incentive, 250);
    const info = await incentives.getApplicationIncentives(mine);
    // Cards are numbered by creation date, not by approval date
    assert.deepStrictEqual(mine.map((a) => [info.get(a).employee_incentive, info.get(a).employee_incentive_reason]).sort((a, b) => a[0] - b[0]),
      [[0, 'Counts towards target'], [0, 'Counts towards target'], [100, null], [150, null]]);
    const stored = (await run(`SELECT id, amount::float AS amount FROM employee_incentive_transactions WHERE employee_id = $1 ORDER BY amount`, [person])).rows;
    assert.deepStrictEqual(stored.map((r) => r.amount), [100, 150]);
    await release(...stored.map((r) => r.id));
    assert.strictEqual(incentiveLine(await generate(person, 10)).amount, 250);
  });

  // ── Offered salary → My Salary → payroll → payslip ──
  const [U_DUP, DUP, REAL, U_STRANGER, STRANGER, SOLO] = [60, 61, 62, 63, 64, 65].map(id);
  const workDays = (month, from = 1) => run(`
    INSERT INTO employee_attendance (employee_id, attendance_date, status)
    SELECT $1, d::date, 'PRESENT' FROM generate_series(MAKE_DATE(2026, $2, $3)::timestamp, MAKE_DATE(2026, $2, 1) + INTERVAL '1 month' - INTERVAL '1 day', INTERVAL '1 day') d WHERE EXTRACT(DOW FROM d) <> 0`,
  [month.employee, month.month, from]);
  const asDup = { id: U_DUP, role: 'EMPLOYEE' };
  const mySalary = async (month) => (await good('GET', `/employee/payroll/salary?year=2026&month=${month}`, null, asDup)).data;
  const recordOf = (employeeId, month) => one(`SELECT * FROM payroll_records WHERE employee_id = $1 AND year = 2026 AND month = $2`, [employeeId, month]);

  await test('two profiles: My Salary, payroll and payslip use the one with the salary, with the attendance of the login', async () => {
    await run(`INSERT INTO users (id, full_name, role, mobile, email) VALUES ($1, 'Dina', 'EMPLOYEE', '+91 98765 00001', 'dina@example.test'), ($2, 'Other', 'EMPLOYEE', '9876500002', 'other@example.test')`, [U_DUP, U_STRANGER]);
    await run(`INSERT INTO employees (id, user_id, employee_id, full_name, designation, mobile_number, email_id, offered_salary, joining_date, bank_name, branch_office, epf_number, uan_number) VALUES
      ($1, $2, 'ADM-0001', 'Dina', 'Admin', 'ADMOBA1B2C', 'staff-1@staff.local', 0, '2026-10-20', NULL, NULL, NULL, NULL),
      ($3, NULL, 'CAND1', 'Dina', 'Admin', '9876500001', 'dina@example.test', 25000, '2025-01-01', 'HDFC Bank', 'PUNE - MAHARASHTRA', 'EPF1', 'UAN1'),
      ($4, $5, 'CAND2', 'Other', 'Admin', '9876500002', 'DINA@example.test ', 99000, '2025-01-01', NULL, NULL, NULL, NULL)`, [DUP, U_DUP, REAL, STRANGER, U_STRANGER]);
    await workDays({ employee: DUP, month: 10 });
    const october = await mySalary(10);
    assert.deepStrictEqual([october.offered_salary, october.computed.grossEarnings, october.computed.netPay, october.notes], [25000, 25000, 23300, []]);
    assert.strictEqual((await mySalary(9)).notes.length, 1, 'no attendance in September is explained');

    await good('POST', '/hr/payroll/generate', { year: 2026, month: 10, employee_ids: [DUP, REAL] });
    assert.strictEqual(await recordOf(DUP, 10), undefined, 'no payroll for the ₹0 profile');
    assert.strictEqual(Number((await recordOf(REAL, 10)).net_pay), 23300);

    const asked = await call('POST', '/employee/payslip-requests', { salary_month: '2026-10' }, asDup);
    assert.strictEqual(asked.status, 201, JSON.stringify(asked.body));
    const requestId = asked.body.data.id;
    assert.strictEqual((await one(`SELECT employee_id FROM payslip_requests WHERE id = $1`, [requestId])).employee_id, REAL);
    const early = await call('POST', `/hr/payroll/payslip-requests/${requestId}/approve`);
    assert.deepStrictEqual([early.status, /payroll of this month first/.test(early.body.message)], [409, true]);

    // HR preview: every detail of the employee reaches the PDF
    const pdf = require('../modules/payroll/payslipPdf.service');
    const draw = pdf.streamPayslipPdf;
    let shown;
    pdf.streamPayslipPdf = (doc, record, employee, attendance) => { shown = employee; return draw(doc, record, employee, attendance); };
    const file = async (url, user) => { currentUser = user; const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`); return [res.status, Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString()]; };
    assert.deepStrictEqual(await file(`/hr/payslip-requests/${requestId}/pdf`, admin), [200, '%PDF']);
    assert.deepStrictEqual([shown.bank_name, shown.branch_office, shown.epf_number, shown.uan_number], ['HDFC Bank', 'PUNE - MAHARASHTRA', 'EPF1', 'UAN1']);

    const record = await recordOf(REAL, 10);
    await good('POST', `/hr/payroll/records/${record.id}/approve`);
    await good('POST', `/hr/payroll/payslip-requests/${requestId}/approve`);
    const list = (await good('GET', '/employee/payroll/payslips', null, asDup)).data;
    assert.deepStrictEqual(list.map((p) => [p.id, p.netPay, p.downloadable]), [[record.id, 23300, true]]);
    assert.deepStrictEqual(await file(`/employee/payroll/payslips/${record.id}/download`, asDup), [200, '%PDF']);
    assert.strictEqual(shown.bank_name, 'HDFC Bank');
    assert.strictEqual((await file(`/employee/payroll/payslips/${record.id}/download`, { id: U_STRANGER, role: 'EMPLOYEE' }))[0], 404, 'another login never sees it');
  });

  // Everything that a change of SOLO must not touch: paid and rejected payrolls, and the approved ones of others
  const frozen = async () => JSON.stringify((await run(`SELECT * FROM payroll_records WHERE status IN ('PAID', 'REJECTED') OR (status = 'APPROVED' AND employee_id <> $1) ORDER BY id`, [SOLO])).rows);
  await test('a new salary recalculates unpaid payrolls, approved ones need approval again; paid and rejected ones stay identical', async () => {
    await run(`INSERT INTO employees (id, employee_id, full_name, designation, mobile_number, email_id, offered_salary, joining_date) VALUES ($1, 'CAND3', 'Solo', 'Admin', '9876500003', 'solo@example.test', 0, '2025-01-01')`, [SOLO]);
    await run(`INSERT INTO employee_joining_details (employee_id, offered_salary) VALUES ($1, 11000)`, [SOLO]);
    for (const month of [7, 8, 9, 10]) { await workDays({ employee: SOLO, month }); await generate(SOLO, month); }
    const zero = await recordOf(SOLO, 10);
    assert.strictEqual(Number(zero.net_pay), 0);
    const refused = await call('POST', `/hr/payroll/records/${zero.id}/approve`);
    assert.deepStrictEqual([refused.status, /No salary is set/.test(refused.body.message)], [409, true]);
    for (const [month, status] of [[7, 'PAID'], [8, 'APPROVED'], [9, 'REJECTED']]) await run(`UPDATE payroll_records SET status = $2 WHERE employee_id = $1 AND month = $3`, [SOLO, status, month]);
    const before = await frozen();

    const url = `/hr/payroll/salary-structure/${SOLO}`;
    for (const body of [{}, { basic: '0' }, { basic: 'abc' }, { basic: 20000, hra: -5 }]) assert.strictEqual((await call('PUT', url, body)).status, 400, JSON.stringify(body));
    assert.strictEqual((await call('PUT', `/hr/payroll/salary-structure/${id(999)}`, { basic: 20000 })).status, 404);
    assert.strictEqual((await call('PUT', url, { basic: 20000, effective_from: 'nonsense' })).status, 500);
    assert.strictEqual((await one(`SELECT offered_salary::float AS s FROM employees WHERE id = $1`, [SOLO])).s, 0, 'a failed save changes nothing');

    const saved = await good('PUT', url, { basic: 12500, hra: 5000, conveyance: 2500, other_fixed_allowance: 5000 });
    assert.match(saved.message, /Pending payrolls calculated again: 1\. Approved but unpaid payrolls calculated again, approve them again: 1\./);
    const august = await recordOf(SOLO, 8);
    assert.deepStrictEqual([august.status, Number(august.gross_earnings), august.approved_by], ['PENDING_APPROVAL', 25000, null]);
    const copies = await one(`SELECT e.offered_salary::float AS e, e.annual_ctc::float AS ctc, j.offered_salary::float AS j, j.annual_ctc::float AS jctc FROM employees e JOIN employee_joining_details j ON j.employee_id = e.id WHERE e.id = $1`, [SOLO]);
    assert.deepStrictEqual(copies, { e: 25000, ctc: 300000, j: 25000, jctc: 300000 });
    assert.strictEqual(Number((await recordOf(SOLO, 10)).net_pay), 23300);
    // Opening and saving the form again keeps the salary
    const { resolved } = (await good('GET', url)).data;
    assert.strictEqual(resolved.basic + resolved.hra + resolved.conveyance + resolved.otherFixedAllowance, 25000);

    const edited = await good('PUT', `/employees/${SOLO}`, { offered_salary: 30000 });
    assert.match(edited.message, /Pending payrolls calculated again: 2/);
    assert.strictEqual(Number((await recordOf(SOLO, 10)).gross_earnings), 30000);
    const kept = await good('PUT', `/employees/${SOLO}`, { offered_salary: 0 });
    assert.match(kept.message, /salary was not changed/);
    assert.deepStrictEqual([(await one(`SELECT offered_salary::float AS s FROM employees WHERE id = $1`, [SOLO])).s, (await one(`SELECT basic::float + hra::float + conveyance::float + other_fixed_allowance::float AS s FROM employee_salary_structures WHERE employee_id = $1 AND is_active`, [SOLO])).s], [30000, 30000]);
    assert.strictEqual(await frozen(), before, 'paid and rejected payrolls are identical');
  });

  await test('only a Super Admin corrects the joining date, and pending payrolls follow it', async () => {
    const before = await frozen();
    const put = (joining_date, user) => call('PUT', `/employees/${SOLO}`, { joining_date }, user);
    assert.strictEqual((await put('2026-10-19', { id: ADMIN, role: 'ADMIN' })).status, 403);
    assert.strictEqual((await put('2025-01-01', { id: ADMIN, role: 'ADMIN' })).status, 200, 'unchanged date is fine');
    assert.strictEqual((await put('2026-02-31')).status, 400);
    await run(`DELETE FROM employee_attendance WHERE employee_id = $1 AND attendance_date BETWEEN '2026-10-01' AND '2026-10-18'`, [SOLO]);
    await good('PUT', `/employees/${SOLO}`, { joining_date: '2026-10-19' });
    const deductions = (await recordOf(SOLO, 10)).deductions.filter((d) => d.amount > 0).map((d) => d.label);
    assert.ok(deductions.some((l) => l.startsWith('Days Before Joining')) && !deductions.some((l) => l.startsWith('Absent')), deductions.join());
    assert.strictEqual((await one(`SELECT TO_CHAR(joining_date, 'YYYY-MM-DD') AS d FROM employee_joining_details WHERE employee_id = $1`, [SOLO])).d, '2026-10-19');
    assert.strictEqual(await frozen(), before);
  });

  await test('a salary that is only in the structure pays ESI like the same offered salary', async () => {
    await run(`UPDATE employees SET offered_salary = 0, joining_date = '2025-01-01' WHERE id = $1`, [SOLO]);
    await run(`UPDATE employee_salary_structures SET is_active = false`);
    await run(`INSERT INTO employee_salary_structures (employee_id, basic, effective_from, is_active) VALUES ($1, 20000, '2025-01-01', true)`, [SOLO]);
    const month = await payroll.computePayroll(SOLO, 2026, 7);
    assert.deepStrictEqual([month.offeredSalary, month.deductions.find((d) => d.label === 'Employee ESI').amount], [20000, 150]);
  });

  // ── The offered salary, from the selection of a candidate to the payslip ──
  const structureOf = async (employeeId) => {
    const { rows } = await run(`SELECT basic::float AS basic, hra::float AS hra, conveyance::float AS conveyance, other_fixed_allowance::float AS other FROM employee_salary_structures WHERE employee_id = $1 AND is_active`, [employeeId]);
    assert.strictEqual(rows.length, 1, 'exactly one active structure');
    return Object.values(rows[0]);
  };
  const candidateSalary = async (candidateId) => Number((await one(`SELECT offered_salary FROM employee_candidates WHERE id = $1`, [candidateId])).offered_salary);
  const parts = (list) => Object.fromEntries(list.filter((e) => e.amount > 0).map((e) => [e.label, e.amount]));

  await test('selecting a candidate saves the offered salary on the employee, in the structure and on the candidate', async () => {
    await run('CREATE UNIQUE INDEX one_profile_per_login ON employees (user_id)');
    const [typed, saved] = [id(70), id(71)];
    await run(`INSERT INTO employee_candidates (id, reference_code, full_name, mobile_number, email_id, expected_salary, offered_salary) VALUES
      ($1, 'CAND70', 'Nita', '9876500070', 'nita@example.test', 15000, NULL), ($2, 'CAND71', 'Omkar', '9876500071', 'omkar@example.test', 15000, 28000)`, [typed, saved]);
    const select = async (candidateId, body) => (await good('POST', `/office/candidates/${candidateId}/select`, body)).data.employee_record;
    for (const [candidateId, body, salary, split] of [[typed, { offered_salary: 25000 }, 25000, [12500, 5000, 2500, 5000]], [saved, {}, 28000, [14000, 5600, 2800, 5600]]]) {
      const employee = await select(candidateId, body);
      assert.deepStrictEqual([Number(employee.offered_salary), await candidateSalary(candidateId)], [salary, salary]);
      assert.deepStrictEqual(await structureOf(employee.id), split);
    }
    // Selected again with another salary: the structure follows, there is still only one
    const again = await select(typed, { offered_salary: 26001 });
    assert.deepStrictEqual(await structureOf(again.id), [13001, 5200, 2600, 5200]);
    assert.ok(sent.length > 0, 'the invitations went to the stub');
  });

  const [U_OLD, OLD, CAND_OLD] = [72, 73, 74].map(id);
  const asOld = { id: U_OLD, role: 'EMPLOYEE' };
  const oldSalary = async (month) => (await good('GET', `/employee/payroll/salary?year=2026&month=${month}`, null, asOld)).data;
  const status = async (method, url, user) => { currentUser = user; const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method }); return [res.status, Buffer.from(await res.arrayBuffer()).toString('latin1')]; };
  let paidJuly;

  await test('₹0 on the employee and an old ₹3,540 structure: the salary offered to the candidate is used everywhere', async () => {
    await run(`INSERT INTO users (id, full_name, role, mobile, email) VALUES ($1, 'Pooja', 'EMPLOYEE', '9876500072', 'pooja@example.test')`, [U_OLD]);
    await run(`INSERT INTO employee_candidates (id, reference_code, full_name, mobile_number, offered_salary) VALUES ($1, 'CAND74', 'Pooja', '+91 9876500072', 26000)`, [CAND_OLD]);
    await run(`INSERT INTO employees (id, user_id, employee_id, full_name, designation, mobile_number, email_id, offered_salary, joining_date) VALUES ($1, $2, 'EMP-OLD', 'Pooja', 'Admin', '9876500072', 'pooja@example.test', 0, '2025-01-01')`, [OLD, U_OLD]);
    await run(`INSERT INTO employee_salary_structures (employee_id, basic, effective_from) VALUES ($1, 3540, '2025-01-01')`, [OLD]);
    for (const month of [7, 8, 10]) await workDays({ employee: OLD, month });

    // As it was saved before: ₹3,540, all of it Basic Salary. July is paid, August is approved, both payslips are released.
    for (const [month, state] of [[7, 'PAID'], [8, 'APPROVED']]) {
      await run(`INSERT INTO payroll_records (employee_id, month, year, working_days, present_days, leave_days, lop_days, late_count, earnings, deductions, employer_contributions, attendance_summary, gross_earnings, total_deductions, net_pay, status, approved_by, approved_at)
        VALUES ($1, $2, 2026, 27, 27, 0, 0, 0, '[{"label":"Basic Salary","amount":3540},{"label":"Incentives","amount":0}]', '[]', '[]', '{}', 3540, 0, 3540, $3, $4, NOW())`, [OLD, month, state, ADMIN]);
      const record = await recordOf(OLD, month);
      await run(`INSERT INTO payslip_requests (employee_id, payroll_record_id, year, month, salary_month, status) VALUES ($1, $2, 2026, $3, $4, 'APPROVED')`, [OLD, record.id, month, `2026-0${month}`]);
    }
    paidJuly = JSON.stringify(await recordOf(OLD, 7));

    const october = await oldSalary(10);
    assert.deepStrictEqual([october.offered_salary, october.computed.grossEarnings], [26000, 26000]);
    assert.deepStrictEqual(parts(october.computed.earnings), { 'Basic Salary': 13000, HRA: 5200, 'Conveyance Allowance': 2600, 'Other Allowance': 5200 });
    assert.strictEqual((await one('SELECT offered_salary::float AS s FROM employees WHERE id = $1', [OLD])).s, 0, 'looking at a salary changes nothing');

    // Approved but not paid: the old amount is neither shown, downloaded nor paid
    const stale = await recordOf(OLD, 8);
    const august = await oldSalary(8);
    assert.deepStrictEqual([august.offered_salary, august.computed.grossEarnings, august.record.status, august.computed.isEstimate], [26000, 26000, 'PENDING_APPROVAL', true]);
    assert.match(august.notes[0], /calculate and approve it again/);
    assert.strictEqual((await status('GET', `/employee/payroll/payslips/${stale.id}/download`, asOld))[0], 409);
    assert.strictEqual((await call('POST', `/hr/payroll/records/${stale.id}/mark-paid`)).status, 409);
    const list = (await good('GET', '/employee/payroll/payslips', null, asOld)).data;
    assert.deepStrictEqual(list.map((p) => [p.month, p.downloadable]), [[8, false], [7, true]]);
    const [row] = (await good('GET', '/hr/payroll/records?year=2026&month=8')).data.filter((r) => r.employee_id === OLD);
    assert.deepStrictEqual([row.offered_salary, row.salary_outdated], [26000, true]);

    // Paid: what was paid stays, and the page says so
    const july = await oldSalary(7);
    assert.deepStrictEqual([july.offered_salary, july.computed.grossEarnings, july.record.status], [26000, 3540, 'PAID']);
    assert.match(july.notes[0], /paid with a monthly salary of ₹3,540/);
  });

  await test('Generate corrects an approved, unpaid payroll with an old salary, and the payslip after the new approval', async () => {
    const senior = require('../modules/senior-hr/senior-hr.payroll.service');
    const actor = { id: ADMIN, role: 'SUPER_ADMIN' };
    const stale = await recordOf(OLD, 8);
    const plan = await senior.getPlan(actor, { month: '2026-08' });
    assert.deepStrictEqual([plan.reopen, plan.generate.includes(OLD)], [1, true]);
    const listed = (await senior.listRecords(actor, { month: '2026-08', search: 'Pooja' })).rows[0];
    assert.deepStrictEqual([listed.offered_salary, listed.gross, listed.salary_outdated], [26000, 3540, true]);

    const othersBefore = JSON.stringify((await run(`SELECT * FROM payroll_records WHERE status = 'APPROVED' AND employee_id <> $1 ORDER BY id`, [OLD])).rows);
    audits.length = 0;
    assert.strictEqual((await senior.generate(actor, { month: '2026-08', employee_ids: [OLD] })).generated, 1);
    const fixed = await recordOf(OLD, 8);
    assert.deepStrictEqual([fixed.id, fixed.status, Number(fixed.gross_earnings), fixed.approved_by, fixed.approved_at], [stale.id, 'PENDING_APPROVAL', 26000, null, null]);
    const reopened = audits.find(([, action]) => action === 'PAYROLL_REOPENED');
    assert.deepStrictEqual([reopened[3].previous.salary, Number(reopened[3].previous.net), reopened[3].offered_salary], [3540, 3540, 26000]);
    const request = await one('SELECT * FROM payslip_requests WHERE payroll_record_id = $1', [stale.id]);
    assert.strictEqual(request.status, 'PENDING', 'the payslip waits for the new approval');

    // The salary is now also saved on the employee
    assert.strictEqual((await one('SELECT offered_salary::float AS s FROM employees WHERE id = $1', [OLD])).s, 26000);
    assert.deepStrictEqual(await structureOf(OLD), [13000, 5200, 2600, 5200]);

    await good('POST', `/hr/payroll/records/${stale.id}/approve`);
    await good('POST', `/hr/payroll/payslip-requests/${request.id}/approve`);
    const pdf = require('../modules/payroll/payslipPdf.service');
    const draw = pdf.streamPayslipPdf;
    const texts = [];
    pdf.streamPayslipPdf = (doc, ...rest) => { const text = doc.text; doc.text = function (t, ...a) { texts.push(String(t)); return text.call(this, t, ...a); }; return draw(doc, ...rest); };
    const [code, file] = await status('GET', `/employee/payroll/payslips/${stale.id}/download`, asOld);
    pdf.streamPayslipPdf = draw;
    assert.deepStrictEqual([code, file.slice(0, 4)], [200, '%PDF']);
    for (const text of [': Rs. 26,000.00 / month', 'Rs. 13,000.00', 'HRA', 'Conveyance Allowance', 'Other Allowance', 'Rs. 26,000.00']) assert.ok(texts.includes(text), `${text} is not on the payslip: ${texts.join(' | ')}`);

    // Right now: generating or calculating again leaves the approved payroll alone
    const approved = JSON.stringify(await recordOf(OLD, 8));
    await good('POST', '/hr/payroll/generate', { year: 2026, month: 8, employee_ids: [OLD] });
    await assert.rejects(senior.recalculate({ id: U_TL, role: 'SENIOR_HR' }, stale.id), /already approved/);
    assert.strictEqual(JSON.stringify(await recordOf(OLD, 8)), approved);
    // A paid payroll with the old salary is locked for everyone
    const july = await recordOf(OLD, 7);
    await good('POST', '/hr/payroll/generate', { year: 2026, month: 7, employee_ids: [OLD] });
    await assert.rejects(senior.recalculate({ id: U_TL, role: 'SENIOR_HR' }, july.id), /already paid/);
    assert.strictEqual(JSON.stringify(await recordOf(OLD, 7)), paidJuly);
    assert.strictEqual(JSON.stringify((await run(`SELECT * FROM payroll_records WHERE status = 'APPROVED' AND employee_id <> $1 ORDER BY id`, [OLD])).rows), othersBefore);
  });

  await test('a salary edit by the Super Admin reaches the candidate, the structure, My Salary and every unpaid payroll', async () => {
    const edited = await good('PUT', `/employees/${OLD}`, { offered_salary: 32000 });
    assert.match(edited.message, /approve them again: 1/);
    assert.deepStrictEqual([await candidateSalary(CAND_OLD), await structureOf(OLD)], [32000, [16000, 6400, 3200, 6400]]);
    const august = await recordOf(OLD, 8);
    assert.deepStrictEqual([august.status, Number(august.gross_earnings)], ['PENDING_APPROVAL', 32000]);
    const view = await oldSalary(10);
    assert.deepStrictEqual([view.offered_salary, view.computed.grossEarnings], [32000, 32000]);
    assert.strictEqual(JSON.stringify(await recordOf(OLD, 7)), paidJuly, 'paid stays paid');
  });

  await test('activation copies the salary of the candidate, and never replaces a salary that is set', async () => {
    const [EMPTY, SET] = [75, 76].map(id);
    await run(`INSERT INTO employee_candidates (id, reference_code, offered_salary) VALUES ($1, 'CAND75', 21000), ($2, 'CAND76', 99000)`, [id(77), id(78)]);
    await run(`INSERT INTO employees (id, employee_id, candidate_id, full_name, designation, offered_salary, joining_date) VALUES ($1, 'X75', $3, 'Empty', 'Admin', 0, '2025-01-01'), ($2, 'CAND76', NULL, 'Set', 'Admin', 18000, '2025-01-01')`, [EMPTY, SET, id(77)]);
    for (const employeeId of [EMPTY, SET]) await good('POST', `/employees/${employeeId}/activate`, {});
    const { rows } = await run(`SELECT offered_salary::float AS s, annual_ctc::float AS ctc FROM employees WHERE id IN ($1, $2) ORDER BY id`, [EMPTY, SET]);
    assert.deepStrictEqual(rows, [{ s: 21000, ctc: 252000 }, { s: 18000, ctc: null }]);
    assert.deepStrictEqual(await structureOf(EMPTY), [10500, 4200, 2100, 4200]);
  });

  await test('an employee application never gets a commission, by employee_id or by who submitted it', async () => {
    const before = JSON.stringify((await run(`SELECT id, status, commission_status, commission_amount FROM applications ORDER BY id`)).rows);
    for (const appId of [cards[0], late]) {
      const answers = [
        await call('PUT', `/app/${appId}/commission`, { status: 'approved', amount: 10 }),
        await call('POST', '/app/manual', { id: appId, amount: 10 }),
        await call('POST', `/app/${appId}/release`, {}),
        await call('POST', `/app/${appId}/hold`, {}),
        await call('POST', '/app/bulk', { ids: [appId], status: 'commission_received' })
      ];
      for (const answer of answers) assert.deepStrictEqual([answer.status, /belongs to an employee/.test(answer.body.message)], [400, true], JSON.stringify(answer.body));
      await assert.rejects(partnerCommission.releaseCommission(appId, ADMIN), /belongs to an employee/);
      const entry = id(900 + cardNo + (appId === late ? 1 : 0));
      await run(`INSERT INTO wallet_ledger (id, partner_id, application_id, credit, status) VALUES ($1, $2, $3, 10, 'Pending Approval')`, [entry, PARTNER, appId]);
      await assert.rejects(walletService.manualReleaseCommission(entry, ADMIN), /belongs to an employee/);
    }
    assert.strictEqual(JSON.stringify((await run(`SELECT id, status, commission_status, commission_amount FROM applications ORDER BY id`)).rows), before);
    assert.strictEqual(depth, 0, 'every refused request closed its transaction');
  });

  await test('a partner application is not blocked', async () => {
    await run(`INSERT INTO applications (id, app_number, status, submitted_by, partner_id, product_id) VALUES ($1, 'P1', 'approved', $2, $3, $4)`, [OTHER, U_PARTNER, PARTNER, PRODUCT]);
    await good('PUT', `/app/${OTHER}/commission`, { status: 'received', amount: 10 });
    assert.strictEqual((await one(`SELECT commission_status FROM applications WHERE id = $1`, [OTHER])).commission_status, 'received');
  });

  console.log(`\n${passed} passed, 0 failed`);
  process.exit(0);
})().catch((err) => { console.error(err, logged.slice(-6)); process.exit(1); });
