/**
 * Incentive plans with Loan on Card and Insurance products: saved and shown, but never calculated or paid.
 * The database is an in-process Postgres (PGlite) that exists only in memory. Your own database is never opened.
 * Setup of PGlite: see the top of test_salary_incentive_flow.js.
 */
const assert = require('assert');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.SKIP_DB = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';
process.env.INCENTIVE_GO_LIVE_MONTH = '2026-12';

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
const query = async (sql, params) => {
  const res = params?.length ? await pg.query(sql, params.map((p) => (p === undefined ? null : p))) : (await pg.exec(sql)).at(-1) || { rows: [] };
  return { rows: res.rows, rowCount: res.rows.length || res.affectedRows || 0 };
};
const stub = (file, exports) => { const p = require.resolve(file); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../config/database', { query, getClient: async () => ({ query, release() {} }), pool: { on() {}, query } });
stub('../config/logger', { info() {}, debug() {}, http() {}, warn() {}, error() {} });

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [HDFC, AXIS, LOAN, ADMIN, ANN, TWIN, BOB, CARA, OLD_PLAN] = [1, 2, 3, 4, 11, 12, 13, 14, 21].map(id);
const SCHEMA = `
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  SET TIME ZONE 'UTC';
  CREATE TABLE users (id UUID PRIMARY KEY, full_name TEXT, role TEXT, email TEXT, mobile TEXT, department TEXT);
  CREATE TABLE banks (id UUID PRIMARY KEY, name TEXT, logo_url TEXT, is_active BOOLEAN DEFAULT true);
  CREATE TABLE products (id UUID PRIMARY KEY, bank_id UUID, name TEXT, category TEXT, sub_category TEXT, is_active BOOLEAN DEFAULT true, commission_amount NUMERIC, commission_value NUMERIC);
  CREATE TABLE customers (id UUID PRIMARY KEY, full_name TEXT);
  CREATE TABLE employees (id UUID PRIMARY KEY, user_id UUID, employee_id TEXT, candidate_id UUID, full_name TEXT, designation TEXT, department TEXT, mobile_number TEXT, email_id TEXT, employee_status TEXT DEFAULT 'ACTIVE',
    is_active BOOLEAN DEFAULT true, offered_salary NUMERIC, joining_date DATE, profile_photo_url TEXT, deactivated_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT '2025-01-01', updated_at TIMESTAMPTZ);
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
  INSERT INTO users (id, full_name, role) VALUES ('${ADMIN}', 'Admin', 'SUPER_ADMIN');
  INSERT INTO banks (id, name) VALUES ('${HDFC}', 'HDFC Bank'), ('${AXIS}', 'Axis Bank');
  INSERT INTO products (id, bank_id, name, category, sub_category) VALUES ('${LOAN}', '${HDFC}', 'HDFC Bank EMI on Credit Card', 'loc_eoc', 'EOC');
  INSERT INTO employees (id, employee_id, full_name, designation, department, mobile_number) VALUES
    ('${ANN}', 'E1', 'Ann', 'TC', 'Sales - HDFC Bank', '9800000001'), ('${TWIN}', 'E1', 'Ann', 'TC', NULL, '9800000001'),
    ('${BOB}', 'E2', 'Bob', 'TC', 'Backend', '9800000002'), ('${CARA}', 'E3', 'Cara', 'TC', NULL, '9800000003');
  INSERT INTO employee_bank_assignments VALUES ('${TWIN}', '${AXIS}'), ('${BOB}', '${AXIS}');
  -- The plan tables as they were before product categories
  CREATE TABLE incentive_plans (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), designation VARCHAR(30) NOT NULL, applies_to VARCHAR(20) NOT NULL DEFAULT 'SELECTED', effective_from DATE NOT NULL, effective_to DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE', created_by UUID, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE incentive_plan_products (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), plan_id UUID NOT NULL REFERENCES incentive_plans(id) ON DELETE CASCADE, bank_id UUID NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
    priority_order SMALLINT NOT NULL, target_type VARCHAR(20) NOT NULL DEFAULT 'FIXED', fixed_target INTEGER NOT NULL DEFAULT 0, salary_divisor NUMERIC(12,2) NOT NULL DEFAULT 1000, card_categories JSONB NOT NULL DEFAULT '[]',
    priority_category VARCHAR(100), target_slabs JSONB NOT NULL DEFAULT '[]', CONSTRAINT uq_incentive_plan_product UNIQUE (plan_id, bank_id), CONSTRAINT uq_incentive_plan_priority UNIQUE (plan_id, priority_order));
  CREATE TABLE incentive_plan_cross_sales (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), plan_id UUID NOT NULL REFERENCES incentive_plans(id) ON DELETE CASCADE, bank_id UUID NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
    card_categories JSONB NOT NULL DEFAULT '[]', sort_order SMALLINT NOT NULL DEFAULT 1, CONSTRAINT uq_incentive_plan_cross_sale UNIQUE (plan_id, bank_id));
  INSERT INTO incentive_plans (id, designation, effective_from, effective_to) VALUES ('${OLD_PLAN}', 'TC', '2026-12-01', '2026-12-31');
  INSERT INTO incentive_plan_products (plan_id, bank_id, priority_order, fixed_target) VALUES ('${OLD_PLAN}', '${HDFC}', 1, 7);
`;

let passed = 0;
const test = async (name, work) => {
  try { await work(); passed += 1; console.log(`  ok - ${name}`); } catch (err) { console.error(`  FAILED - ${name}\n`, err); process.exit(1); }
};

(async () => {
  await pg.exec(SCHEMA);
  const { migrateBankDesignationIncentives } = require('../database/migrations/migrate_bank_designation_incentives');
  await migrateBankDesignationIncentives();
  await migrateBankDesignationIncentives(); // safe to repeat
  const plans = require('../modules/incentives/incentive-plan.service');
  const { calculateEmployeeMonth } = require('../modules/incentives/designation-incentive.service');
  const { rankPerformers } = require('../modules/incentives/top-performers.service');

  const hdfcCard = { product_category: 'CREDIT_CARD', bank_id: HDFC, target_type: 'FIXED', fixed_target: 2, priority_category: 'Classic', target_slabs: [],
    card_categories: [{ category: 'Classic', incentive_rate: 100 }, { category: 'Premium Mix', incentive_rate: 200 }, { category: 'Super Premium', incentive_rate: 300 }] };
  const axisCard = { product_category: 'CREDIT_CARD', bank_id: AXIS, card_categories: ['NTB', 'ETB', 'ETCC'].map((category) => ({ category, incentive_rate: 50 })) };
  const loan = { product_category: 'LOAN_ON_CARD', bank_id: HDFC, fixed_target: '', card_categories: [{ incentive_rate: '250' }] };
  const insurance = (type, target = '') => ({ product_category: 'INSURANCE', insurance_type: type, fixed_target: target, card_categories: [{ incentive_rate: 400 }] });
  const body = (extra) => ({ designation: 'TC', applies_to: 'SELECTED', employee_ids: [ANN], effective_from: '2026-12-01', effective_to: '2026-12-31', products: [hdfcCard], cross_sales: [], ...extra });
  const refused = (extra, pattern) => assert.rejects(plans.savePlan(body(extra), ADMIN), (err) => err instanceof plans.PlanError && pattern.test(err.message));
  const month = async (who = ANN) => {
    const { plan, banks } = await calculateEmployeeMonth(who, 2026, 12);
    return { planned: !!plan, banks: banks.map((b) => [b.bankId, b.mode, b.priority ?? null, b.target, b.count, b.gross]) };
  };

  await test('a plan from before the change is a credit card plan', async () => {
    const [old] = (await plans.listPlans()).data;
    assert.deepStrictEqual(old.products.map((p) => [p.product_category, p.insurance_type, p.bank_name, p.fixed_target]), [['CREDIT_CARD', null, 'HDFC Bank', 7]]);
    await plans.removePlan(OLD_PLAN);
  });

  await test('the form gets department and banks of each person, from every profile and the department', async () => {
    const { employees, banks } = (await plans.planOptions()).data;
    const of = (name) => employees.filter((e) => e.name === name).map((e) => [e.department, [...e.bank_ids].sort()]);
    assert.deepStrictEqual(of('Ann'), [['Sales - HDFC Bank', [HDFC, AXIS]]]);
    assert.deepStrictEqual(of('Bob'), [['Backend', [AXIS]]]);
    assert.deepStrictEqual(of('Cara'), [[null, []]]);
    assert.deepStrictEqual((await plans.planOptions()).data.departments.teams, ['SPT'], 'offered also while nobody is in it');
    assert.deepStrictEqual(banks.map((b) => [b.name, b.credit_card, b.loan_on_card]), [['Axis Bank', false, false], ['HDFC Bank', false, true]]);
  });

  await test('the department filter has no banks; sales staff are found by every way a bank is saved', async () => {
    const [RBL, AU, OLD, IT_BANK] = [31, 32, 33, 34].map(id);
    await query(`INSERT INTO banks (id, name, is_active) VALUES ($1, 'RBL Bank', true), ($2, 'AU Bank', true), ($3, 'Old Bank', false), ($4, 'IT Bank', true)`, [RBL, AU, OLD, IT_BANK]);
    await query(`INSERT INTO products (id, bank_id, category, is_active) VALUES ($1, $5, 'credit_card', true), ($2, $6, 'credit_card', true), ($3, $6, 'loc_eoc', true), ($4, $7, 'credit_card', false)`, [id(61), id(62), id(63), id(64), HDFC, RBL, AU]);
    const staff = [['IT', 41], ['HR', 42], ['hr', 43], ['Sales & Support', 44], ['Sales - hdfc', 45], ['Sales - Old Bank', 46], ['Sales - Unknown', 47], ['SPT', 48], ['spt', 49], ['Sales & Distribution', 50], ['RBL Bank', 51], ['Sales', 52], ['MIS', 53]];
    for (const [department, n] of staff) await query(`INSERT INTO employees (id, employee_id, full_name, designation, department) VALUES ($1, $2, $2, 'TC', $3)`, [id(n), `X${n}`, department]);
    // A second profile of X50 names the bank
    await query(`INSERT INTO employees (id, employee_id, full_name, designation, department, created_at) VALUES ($1, 'X50', 'X50', 'TC', 'Sales - AU Bank', '2026-01-01')`, [id(54)]);
    const { departments, employees, banks } = (await plans.planOptions()).data;
    assert.deepStrictEqual(departments, { teams: ['SPT'], others: ['Backend', 'HR', 'IT', 'MIS'] });
    assert.deepStrictEqual(employees.filter((e) => e.sales).map((e) => e.name), ['Ann', 'X44', 'X45', 'X46', 'X47', 'X50', 'X51', 'X52']);
    const bankIds = Object.fromEntries(employees.map((e) => [e.name, e.bank_ids]));
    assert.deepStrictEqual([bankIds.X45, bankIds.X50, bankIds.X51, bankIds.X41, bankIds.X48], [[HDFC], [AU], [RBL], [], []]);
    assert.deepStrictEqual(banks.map((b) => [b.name, b.credit_card, b.loan_on_card]), [['AU Bank', false, false], ['Axis Bank', false, false], ['HDFC Bank', true, true], ['IT Bank', false, false], ['RBL Bank', true, true]]);
    await query('DELETE FROM employees WHERE id = ANY($1::uuid[])', [[id(54), ...staff.map(([, n]) => id(n))]]);
    await query('DELETE FROM products WHERE id = ANY($1::uuid[])', [[61, 62, 63, 64].map(id)]);
    await query('DELETE FROM banks WHERE id = ANY($1::uuid[])', [[RBL, AU, OLD, IT_BANK]]);
  });

  await test('Credit Card offers only banks with an active card product and co-brand banks; Loan on Card only banks with that product', async () => {
    // name: [[category, active], ...]
    const offers = {
      'TATA CO-BRAND HDFC BANK': [['co_branded_card', true]], 'TATA CO-BRAND SBI BANK': [], 'Tata Cobrand Test': [['loc_eoc', true]],
      'IDFC FIRST Bank': [['credit_card', true], ['personal_loan', true]], 'FD Card Bank': [['fd_card', true], ['smart_emi', true]],
      'LOC/EOC (Loan on Card & Smart EMI)': [['loc_eoc', true], ['credit_card', true]], KreditBee: [['personal_loan', true]], 'Tata Capital': [['personal_loan', true]], 'Punawalla Finance': [['instant_loan', true]],
      'SMB Bank': [], Unity: [['credit_card', false]], 'Archived Loan Bank': [['loc_eoc', false]]
    };
    const names = Object.keys(offers);
    for (const [i, name] of names.entries()) {
      await query('INSERT INTO banks (id, name) VALUES ($1, $2)', [id(71 + i), name]);
      for (const [category, active] of offers[name]) await query('INSERT INTO products (id, bank_id, category, is_active) VALUES (uuid_generate_v4(), $1, $2, $3)', [id(71 + i), category, active]);
    }
    await query(`INSERT INTO banks (id, name, is_active) VALUES ($1, 'Closed Co-Brand Bank', false)`, [id(70)]);
    const { banks } = (await plans.planOptions()).data;
    const listed = (flag) => banks.filter((b) => b[flag]).map((b) => b.name).sort();
    assert.deepStrictEqual(listed('credit_card'), ['FD Card Bank', 'IDFC FIRST Bank', 'TATA CO-BRAND HDFC BANK', 'TATA CO-BRAND SBI BANK', 'Tata Cobrand Test']);
    assert.deepStrictEqual(listed('loan_on_card'), ['FD Card Bank', 'HDFC Bank', 'LOC/EOC (Loan on Card & Smart EMI)', 'Tata Cobrand Test']);
    const ids = names.map((_, i) => id(71 + i));
    await query('DELETE FROM products WHERE bank_id = ANY($1::uuid[])', [ids]);
    await query('DELETE FROM banks WHERE id = ANY($1::uuid[])', [[id(70), ...ids]]);
  });

  for (let i = 0; i < 4; i += 1) await query(`INSERT INTO applications (status, app_file_generated, employee_id, bank_id, approved_at) VALUES ('approved', 'Yes', $1, $2, '2026-12-10T10:00:00Z')`, [ANN, HDFC]);
  await query(`INSERT INTO applications (status, app_file_generated, employee_id, bank_id, approved_at) VALUES ('approved', 'Yes', $1, $2, '2026-12-11T10:00:00Z')`, [ANN, AXIS]);

  let cardPlan;
  await test('loan and insurance products are saved and listed, and change nothing in the calculation', async () => {
    cardPlan = (await plans.savePlan(body({ cross_sales: [axisCard] }), ADMIN)).data;
    const before = await month();
    assert.deepStrictEqual(before.banks, [[HDFC, 'DESIGNATION', 1, 2, 4, 200], [AXIS, 'CROSS_SALE', null, 0, 1, 50]]);
    const target = (await rankPerformers('2026-12')).find((r) => r.person.full_name === 'Ann').target;

    // Loan and insurance above the card: the card stays the First Priority that unlocks the cross-sale
    const { data } = await plans.savePlan(body({ id: cardPlan.id, products: [loan, insurance('HEALTH', 5), hdfcCard], cross_sales: [insurance('MOTOR', 3), axisCard, { ...loan, bank_id: AXIS }] }), ADMIN);
    assert.deepStrictEqual(data.products.map((p) => [p.priority_order, p.product_category, p.insurance_type, p.bank_id, p.bank_name, p.fixed_target, Number(p.card_categories[0].incentive_rate)]), [
      [1, 'LOAN_ON_CARD', null, HDFC, 'HDFC Bank Loan on Card', 0, 250], [2, 'INSURANCE', 'HEALTH', null, 'Health Insurance', 5, 400], [3, 'CREDIT_CARD', null, HDFC, 'HDFC Bank', 2, 100]]);
    assert.deepStrictEqual(data.cross_sales.map((c) => [c.bank_name, c.fixed_target]), [['Motor Insurance', 3], ['Axis Bank', 0], ['Axis Bank Loan on Card', 0]]);
    assert.deepStrictEqual(await month(), before);
    assert.strictEqual((await rankPerformers('2026-12')).find((r) => r.person.full_name === 'Ann').target, target);
  });

  await test('an older screen cannot turn a loan into a credit card', async () => {
    const { product_category: _, ...withoutCategory } = hdfcCard;
    await refused({ id: cardPlan.id, products: [withoutCategory] }, /edit it on the website/);
    assert.strictEqual((await plans.listPlans()).data[0].products.length, 3);
  });

  await test('a plan without a credit card does not replace the plan or older rules that pay', async () => {
    await plans.removePlan(cardPlan.id);
    await query(`INSERT INTO bank_designation_incentive_rules (bank_id, designation, fixed_target, card_categories, effective_from, effective_to) VALUES ($1, 'TC', 1, '[{"category":"All Cards","incentive_rate":10}]', '2026-12-01', '2026-12-31')`, [HDFC]);
    const older = await month();
    assert.deepStrictEqual([older.planned, older.banks[0]], [false, [HDFC, 'DESIGNATION', null, 1, 4, 30]]);
    const { data } = await plans.savePlan(body({ products: ['HEALTH', 'LIFE', 'TERM'].map((t) => insurance(t)), cross_sales: ['GENERAL', 'MOTOR'].map((t) => insurance(t)) }), ADMIN);
    assert.deepStrictEqual(await month(), older);
    await plans.savePlan(body({ applies_to: 'ALL', employee_ids: [] }), ADMIN);
    assert.deepStrictEqual((await month()).banks[0], [HDFC, 'DESIGNATION', 1, 2, 4, 200], 'the plan for everybody applies');
    await plans.removePlan(data.id);
  });

  await test('wrong input is refused; credit cards keep their rules', async () => {
    await refused({ products: [{ ...hdfcCard, fixed_target: 0 }] }, /above zero/);
    await refused({ products: [{ ...hdfcCard, product_category: 'GOLD' }] }, /product category/);
    await refused({ products: [insurance('PET')] }, /insurance type/);
    await refused({ products: [{ ...loan, bank_id: null }] }, /active bank/);
    await refused({ products: [{ ...loan, card_categories: [] }] }, /rate must be/);
    await refused({ products: [{ ...loan, fixed_target: 1.5 }] }, /whole number/);
    await refused({ products: [hdfcCard, loan], cross_sales: [loan] }, /HDFC Bank Loan on Card can be used only once/);
    await refused({ products: [hdfcCard], cross_sales: [{ ...axisCard, bank_id: HDFC }] }, /HDFC Bank can be used only once/);
    await refused({ products: [loan], cross_sales: [axisCard] }, /needs a Credit Card product/);
    await refused({ products: [loan], effective_from: '2026-02-31' }, /From Date/);
    await refused({ products: [loan], designation: 'HR' }, /designation/);
  });

  console.log(`\n${passed} passed, 0 failed`);
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
