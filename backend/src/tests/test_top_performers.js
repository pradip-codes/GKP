/**
 * Monthly Top Performers on real SQL: ranking rules, routes, cache, and the same numbers as the incentive calculation.
 * The database is an in-process Postgres (PGlite) that exists only in memory. Your own database is never opened.
 * Setup of PGlite: see the top of test_salary_incentive_flow.js.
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
  console.log(`SKIPPED: PGlite is not installed (see the top of test_salary_incentive_flow.js). ${err.code || err.message}`);
  process.exit(0);
}

const pg = new PGlite({ extensions: { uuid_ossp: uuid } });
let queries = 0;
let writes = [];
const query = async (sql, params) => {
  queries += 1;
  if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) writes.push(sql);
  const res = params?.length ? await pg.query(sql, params.map((p) => (p === undefined ? null : p))) : (await pg.exec(sql)).at(-1) || { rows: [] };
  return { rows: res.rows, rowCount: res.rows.length || res.affectedRows || 0 };
};
const stub = (file, exports) => { const p = require.resolve(file); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../config/database', { query, getClient: async () => ({ query, release() {} }), pool: { on() {}, query } });
stub('../config/logger', { info() {}, debug() {}, http() {}, warn() {}, error() {} });
stub('../services/aws/s3.service.js', { getSignedDownloadUrl: async (key) => { if (key === 'broken') throw new Error('no such file'); return `signed:${key}`; }, uploadToS3: async () => ({}) });
let currentUser;
stub('../middleware/authentication/jwtAuth.middleware.js', (req, res, next) => { req.user = { ...currentUser }; next(); });

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [HDFC, AXIS, SBI] = [1, 2, 3].map(id);
const SCHEMA = `
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  SET TIME ZONE 'UTC';
  CREATE TABLE users (id UUID PRIMARY KEY, full_name TEXT, role TEXT, email TEXT, mobile TEXT, department TEXT, designation TEXT);
  CREATE TABLE banks (id UUID PRIMARY KEY, name TEXT, logo_url TEXT, is_active BOOLEAN DEFAULT true);
  CREATE TABLE products (id UUID PRIMARY KEY, bank_id UUID, name TEXT, sub_category TEXT, commission_amount NUMERIC, commission_value NUMERIC, metadata JSONB);
  CREATE TABLE customers (id UUID PRIMARY KEY, full_name TEXT);
  CREATE TABLE employees (id UUID PRIMARY KEY, user_id UUID, employee_id TEXT, candidate_id UUID, full_name TEXT, designation TEXT, department TEXT, mobile_number TEXT, email_id TEXT, employee_status TEXT DEFAULT 'ACTIVE',
    activation_status TEXT DEFAULT 'APPROVED', is_active BOOLEAN DEFAULT true, offered_salary NUMERIC, joining_date DATE, profile_photo_url TEXT, deactivated_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT '2025-01-01', updated_at TIMESTAMPTZ);
  CREATE TABLE employee_candidates (id UUID, reference_code TEXT, mobile_number TEXT, offered_salary NUMERIC);
  CREATE TABLE applications (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), app_number TEXT, status TEXT, employee_id UUID, submitted_by UUID, customer_id UUID, product_id UUID, bank_id UUID, customer_name TEXT,
    customer_mobile TEXT, app_file_generated TEXT, final_status TEXT, approved_at TIMESTAMPTZ, metadata JSONB DEFAULT '{}', created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE physical_application_details (application_id UUID, final_status TEXT);
  CREATE TABLE employee_product_links (employee_id UUID, product_id UUID, incentive_amount NUMERIC, status TEXT);
  CREATE TABLE employee_hierarchy (employee_id UUID, team_leader_id UUID, manager_id UUID, hierarchy_level TEXT, assigned_at TIMESTAMPTZ DEFAULT NOW(), is_active BOOLEAN DEFAULT true);
  CREATE TABLE employee_bank_assignments (employee_id UUID, bank_id UUID);
  CREATE TABLE employee_salary_structures (employee_id UUID, basic NUMERIC, da NUMERIC, hra NUMERIC, conveyance NUMERIC, medical_allowance NUMERIC, special_allowance NUMERIC, other_fixed_allowance NUMERIC, effective_from DATE, is_active BOOLEAN DEFAULT true);
  CREATE TABLE wallet_ledger (id UUID PRIMARY KEY);
  CREATE TABLE employee_incentive_transactions (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID, application_id UUID, transaction_type VARCHAR(50), amount NUMERIC, status VARCHAR(50), wallet_ledger_id UUID, processed_by UUID,
    created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE payroll_records (id UUID PRIMARY KEY, employee_id UUID, month INTEGER, year INTEGER, status TEXT);
  INSERT INTO banks (id, name) VALUES ('${HDFC}', 'HDFC Bank'), ('${AXIS}', 'Axis Bank'), ('${SBI}', 'SBI Card');
`;

let passed = 0;
const test = async (name, work) => {
  try { await work(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { console.error(`  FAILED - ${name}\n`, err); process.exit(1); }
};

(async () => {
  await pg.exec(SCHEMA);
  await require('../database/migrations/migrate_bank_designation_incentives').migrateBankDesignationIncentives();
  const service = require('../modules/incentives/top-performers.service');
  const { calculateEmployeeMonth } = require('../modules/incentives/designation-incentive.service');
  const cache = require('../services/cache.service');
  const MONTH = '2026-12';

  let next = 100;
  const person = async (name, designation, extra = {}) => {
    next += 1;
    const row = { id: id(next), user_id: id(next + 50000), employee_id: `CAND${next}`, full_name: name, designation, mobile_number: `98${String(next).padStart(8, '0')}`, offered_salary: 25000, ...extra };
    if (row.user_id) await query(`INSERT INTO users (id, full_name, role) VALUES ($1, $2, 'EMPLOYEE') ON CONFLICT DO NOTHING`, [row.user_id, name]);
    const keys = Object.keys(row);
    await query(`INSERT INTO employees (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
    return row;
  };
  const cards = async (count, extra) => {
    const row = { status: 'approved', app_file_generated: 'Yes', bank_id: HDFC, approved_at: '2026-12-10T10:00:00Z', ...extra };
    const keys = Object.keys(row);
    for (let i = 0; i < count; i += 1) await query(`INSERT INTO applications (${keys.join(', ')}) VALUES (${keys.map((_, k) => `$${k + 1}`).join(', ')})`, Object.values(row));
  };
  const plan = async (designation, products, { people = [], from = '2026-12-01', to = '2026-12-31', cross = [] } = {}) => {
    const { rows: [p] } = await query(`INSERT INTO incentive_plans (designation, applies_to, effective_from, effective_to) VALUES ($1, $2, $3, $4) RETURNING id`, [designation, people.length ? 'SELECTED' : 'ALL', from, to]);
    for (const [i, [bank, type, value]] of products.entries()) {
      await query(`INSERT INTO incentive_plan_products (plan_id, bank_id, priority_order, target_type, fixed_target, salary_divisor, card_categories) VALUES ($1, $2, $3, $4, $5, $6, '[{"category":"All Cards","incentive_rate":100}]')`,
        [p.id, bank, i + 1, type, type === 'FIXED' ? value : 0, type === 'FIXED' ? 1000 : value]);
    }
    for (const bank of cross) await query(`INSERT INTO incentive_plan_cross_sales (plan_id, bank_id) VALUES ($1, $2)`, [p.id, bank]);
    for (const who of people) await query(`INSERT INTO incentive_plan_employees VALUES ($1, $2)`, [p.id, who.id]);
  };
  const under = (member, leaders) => query(`INSERT INTO employee_hierarchy (employee_id, team_leader_id, manager_id, senior_manager_id, hierarchy_level) VALUES ($1, $2, $3, $4, 'TC')`, [member.id, leaders.tl?.id, leaders.manager?.id, leaders.sm?.id]);
  const reset = () => query(`TRUNCATE applications, physical_application_details, employee_hierarchy, employee_bank_assignments, bank_designation_incentive_rules, incentive_plans, incentive_plan_products, incentive_plan_cross_sales,
    incentive_plan_employees, employee_salary_structures, employee_candidates, employees, users CASCADE`);
  const lists = async (month = MONTH) => {
    const data = await service.buildTopPerformers(month);
    return Object.fromEntries(['tc', 'tl', 'manager', 'senior_manager'].map((k) => [k, data[k].map((p) => `${p.full_name} ${p.approved_cards}/${p.target_count} ${p.achievement_percentage}`)]));
  };
  /** Every ranked person has the numbers of the incentive calculation, and everybody with such numbers is ranked. */
  const sameAsIncentives = async (staff, month = MONTH) => {
    const ranked = new Map((await service.rankPerformers(month)).map((r) => [r.person.id, `${r.count}/${r.target}`]));
    const [year, m] = month.split('-').map(Number);
    for (const p of staff) {
      const { banks, role } = await calculateEmployeeMonth(p.id, year, m);
      const main = role ? banks.filter((b) => b.mode === 'DESIGNATION' && !b.ineligible && b.target > 0) : [];
      const count = main.reduce((sum, b) => sum + b.count, 0);
      assert.strictEqual(ranked.get(p.id), count > 0 ? `${count}/${main.reduce((sum, b) => sum + b.target, 0)}` : undefined, `${p.full_name} (${p.designation})`);
    }
    return ranked.size;
  };

  await test('only APPROVED + App File YES cards, not declined by the bank, count; no limit at 100%; nobody with 0 cards', async () => {
    await plan('TC', [[HDFC, 'FIXED', 10]], { cross: [SBI] });
    const best = await person('Best', 'Telecaller');
    const good = await person('Good', 'TC');
    const none = await person('None', 'TC');
    await cards(15, { employee_id: best.id });
    await cards(4, { employee_id: best.id, bank_id: SBI }); // cross-sale: no target
    await cards(6, { employee_id: good.id });
    await cards(9, { employee_id: good.id, final_status: 'Declined' });
    await cards(3, { employee_id: none.id, app_file_generated: 'No' });
    await cards(3, { employee_id: none.id, status: 'pending' });
    await cards(1, { employee_id: none.id, bank_id: AXIS }); // not in the plan
    assert.deepStrictEqual((await lists()).tc, ['Best 15/10 150', 'Good 6/10 60']);
    assert.strictEqual(await sameAsIncentives([best, good, none]), 2);
  });

  await test('the person\'s own plan wins over the plan for everybody, and only cards inside its dates count', async () => {
    const [good] = (await query(`SELECT * FROM employees WHERE full_name = 'Good'`)).rows;
    await plan('TC', [[HDFC, 'FIXED', 4], [AXIS, 'FIXED', 2]], { people: [good], from: '2026-12-15' });
    await cards(5, { employee_id: good.id, approved_at: '2026-12-20T10:00:00Z' });
    await cards(1, { employee_id: good.id, bank_id: AXIS, approved_at: '2026-12-20T10:00:00Z' });
    assert.deepStrictEqual((await lists()).tc, ['Best 15/10 150', 'Good 6/6 100']);
    await sameAsIncentives([good]);
  });

  await test('months follow India time', async () => {
    const best = (await query(`SELECT * FROM employees WHERE full_name = 'Best'`)).rows[0];
    await cards(1, { employee_id: best.id, approved_at: '2026-11-30T19:00:00Z' }); // 1 December, 00:30 in India
    await cards(1, { employee_id: best.id, approved_at: '2026-12-31T19:00:00Z' }); // 1 January in India
    assert.strictEqual((await lists()).tc[0], 'Best 16/10 160');
    await sameAsIncentives([best]);
    assert.strictEqual(service.currentMonth(), new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7));
  });

  await test('leaders rank on own + team cards, each person once, without former staff', async () => {
    await reset();
    await plan('TC', [[HDFC, 'FIXED', 5]]); await plan('TL', [[HDFC, 'FIXED', 10]]); await plan('MANAGER', [[HDFC, 'FIXED', 20]]); await plan('SENIOR_MANAGER', [[HDFC, 'FIXED', 40]]);
    const [tl, manager, sm] = [await person('Lead', 'Team Lead'), await person('Mana', 'Manager'), await person('Senior', 'Sr Manager')];
    const [a, b] = [await person('Ann', 'TC'), await person('Bob', 'TC')];
    const left = await person('Left', 'TC', { employee_status: 'TERMINATED' });
    const blocked = await person('Blocked', 'TC', { is_active: false });
    const twin = await person('Ann second profile', 'TC', { mobile_number: a.mobile_number, offered_salary: 0 });
    for (const p of [a, b, left]) await under(p, { tl, manager, sm });
    await cards(6, { employee_id: a.id }); await cards(2, { employee_id: twin.id }); await cards(3, { submitted_by: b.user_id }); await cards(4, { employee_id: left.id }); await cards(9, { employee_id: blocked.id });
    await cards(1, { employee_id: tl.id });
    // The cards of the person who left still belong to the team, as in the team incentive
    const result = await lists();
    assert.deepStrictEqual(result.tc, ['Ann 8/5 160', 'Bob 3/5 60']);
    await sameAsIncentives([tl, manager, sm, a, b]);
    assert.deepStrictEqual([result.tl.length, result.manager.length, result.senior_manager.length], [1, 1, 1]);
    assert.match(result.tl[0], /^Lead 1\d\/10/);
  });

  await test('older bank rules: only the person\'s own banks; salary-based targets use the offered salary, also from the candidate', async () => {
    await reset();
    const rule = (bank, type, target, divisor = 1000) => query(`INSERT INTO bank_designation_incentive_rules (bank_id, designation, target_type, fixed_target, salary_divisor, effective_from, effective_to) VALUES ($1, 'TC', $2, $3, $4, '2026-12-01', '2026-12-31')`, [bank, type, target, divisor]);
    await rule(HDFC, 'FIXED', 10); await rule(AXIS, 'FIXED', 30); await rule(SBI, 'SALARY_BASED', 0, 2500);
    const own = await person('Own', 'TC', { department: 'Sales - HDFC Bank' });
    const paid = await person('Paid', 'TC');
    const candidate = await person('Candidate', 'TC', { offered_salary: 0 });
    const noSalary = await person('NoSalary', 'TC', { offered_salary: 0 });
    await query(`INSERT INTO employee_salary_structures (employee_id, basic, effective_from) VALUES ($1, 3540, '2026-01-01')`, [candidate.id]);
    await query(`INSERT INTO employee_candidates VALUES ($1, $2, NULL, 20000)`, [id(9), candidate.employee_id]);
    for (const p of [paid, candidate, noSalary]) await query(`INSERT INTO employee_bank_assignments VALUES ($1, $2)`, [p.id, SBI]);
    await cards(10, { employee_id: own.id });
    for (const p of [paid, candidate, noSalary]) await cards(6, { employee_id: p.id, bank_id: SBI });
    assert.deepStrictEqual((await lists()).tc, ['Own 10/10 100', 'Candidate 6/8 75', 'Paid 6/10 60']);
    await sameAsIncentives([own, paid, candidate, noSalary]);
  });

  await test('60 random people with plans, older rules and teams: the same numbers as the incentive calculation', async () => {
    await reset();
    let seed = 7;
    const pick = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const banks = [HDFC, AXIS, SBI];
    for (const designation of ['TC', 'TL', 'MANAGER', 'SENIOR_MANAGER']) {
      for (const bank of banks.slice(0, 2)) await query(`INSERT INTO bank_designation_incentive_rules (bank_id, designation, target_type, fixed_target, effective_from, effective_to) VALUES ($1, $2, 'FIXED', $3, '2026-12-01', '2026-12-31')`, [bank, designation, 3 + pick(20)]);
    }
    await plan('MANAGER', [[SBI, 'FIXED', 12], [HDFC, 'FIXED', 7]]);
    const titles = ['Telecaller', 'TC', 'TC', 'TC', 'TC', 'TC', 'Team Leader', 'TL', 'Manager', 'Senior Manager', 'HR Manager'];
    const staff = [];
    for (let i = 0; i < 60; i += 1) {
      staff.push(await person(`P${i}`, titles[pick(titles.length)], {
        offered_salary: pick(5) ? 15000 + pick(20) * 1000 : 0, department: pick(3) ? null : ['Sales - HDFC Bank', 'Sales - Axis Bank', 'Accounts'][pick(3)]
      }));
    }
    const of = (pattern) => staff.filter((p) => pattern.test(p.designation) && !/HR/.test(p.designation));
    const any = (list) => list[pick(list.length)];
    for (const p of staff) {
      if (pick(4)) await under(p, { tl: pick(5) ? any(of(/^(TL|Team)/)) : null, manager: pick(5) ? any(of(/^Manager/)) : null, sm: pick(3) ? any(of(/Senior/)) : null });
      if (pick(3)) await query(`INSERT INTO employee_bank_assignments VALUES ($1, $2)`, [p.id, any(banks)]);
      const n = pick(9);
      const who = pick(3) ? { employee_id: p.id } : { submitted_by: p.user_id };
      await cards(n, { ...who, bank_id: any(banks), final_status: pick(5) ? null : 'Rejected', approved_at: pick(6) ? `2026-12-${10 + pick(20)}T10:00:00Z` : null, created_at: '2026-12-05T10:00:00Z' });
    }
    const chosen = of(/^(TC|Telecaller)$/).slice(0, 6);
    await plan('TC', [[AXIS, 'SALARY_BASED', 2500], [SBI, 'FIXED', 4]], { people: chosen, from: '2026-12-12' });
    const ranked = await sameAsIncentives(staff);
    assert.ok(ranked > 20, `only ${ranked} ranked`);
    queries = 0;
    const data = await service.buildTopPerformers(MONTH);
    assert.ok(queries < 15, `${queries} queries for 60 people`);
    assert.ok(data.tc.length <= 20 && data.tl.length <= 5 && data.manager.length <= 5);
    assert.deepStrictEqual(data.tc.map((p) => p.rank), data.tc.map((_, i) => i + 1));
  });

  await test('photos are links to the live profile photo; without one, or with a broken one, there is none', async () => {
    await reset();
    await plan('TC', [[HDFC, 'FIXED', 1]]);
    for (const [name, photo] of [['A', 'https://b.s3.ap-south-1.amazonaws.com/photos/a%20b.jpg?X-Amz-Signature=old'], ['B', 'photos/b.jpg'], ['C', null], ['D', 'broken']]) {
      await cards(1, { employee_id: (await person(name, 'TC', { profile_photo_url: photo })).id });
    }
    const { tc } = await service.buildTopPerformers(MONTH);
    assert.deepStrictEqual(tc.map((p) => p.profile_photo_url), ['signed:photos/a b.jpg', 'signed:photos/b.jpg', null, null]);
    assert.deepStrictEqual(Object.keys(tc[0]).sort(), ['achievement_percentage', 'approved_cards', 'designation', 'employee_code', 'full_name', 'profile_photo_url', 'rank', 'target_count']);
  });

  await test('both routes: open before check-in, no employee record for a Super Admin, one calculation in 10 minutes', async () => {
    const commitments = require('../modules/employee/employee-commitments.service');
    commitments.getDayStatus = async () => ({ state: 'NOT_CHECKED_IN' });
    await cache.initCacheClient();
    const app = express();
    app.use('/api/v1/employee', require('../modules/employee/employee.routes'));
    app.use('/api/v1/employees', require('../modules/employee-management/employee-management.routes'));
    app.use((err, req, res, next) => res.status(500).json({ message: err.stack })); // eslint-disable-line no-unused-vars
    const server = http.createServer(app);
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const get = async (url, user) => {
      currentUser = user;
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1${url}`);
      return { status: res.status, body: await res.json() };
    };
    const { rows: [staff] } = await query(`SELECT * FROM employees LIMIT 1`);
    const employee = { id: staff.user_id, role: 'EMPLOYEE' };
    const admin = { id: id(99999), role: 'SUPER_ADMIN' };
    const count = async () => Number((await query('SELECT COUNT(*) AS n FROM employees')).rows[0].n);
    const before = await count();
    writes = [];

    queries = 0;
    const answers = await Promise.all(Array.from({ length: 5 }, () => get('/employees/top-performers', admin)));
    assert.ok(answers.every((a) => a.status === 200 && a.body.data.month === service.currentMonth()), JSON.stringify(answers[0]));
    assert.ok(queries < 15, `${queries} queries for 5 dashboards at once`);
    queries = 0;
    assert.strictEqual((await get('/employees/top-performers', admin)).status, 200);
    assert.strictEqual(queries, 0, 'from the cache');
    assert.deepStrictEqual([await count(), writes.length], [before, 0], 'nothing was written');

    assert.strictEqual((await get('/employee/top-performers', employee)).status, 200);
    const locked = await get('/employee/product-links', employee);
    assert.deepStrictEqual([locked.status, locked.body.code], [403, 'DAY_LOCKED'], 'everything else stays locked');
    assert.strictEqual((await get('/employees/top-performers', employee)).status, 403, 'the Super Admin route is not for employees');
    server.close();
  });

  console.log(`\n${passed} passed, 0 failed`);
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
