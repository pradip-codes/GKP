/**
 * Incentive plans (Super Admin → Employees → Bonus & Targets): who gets which main and cross-sale products.
 * The calculation reads them through loadPlan in designation-incentive.service.js.
 *
 *  - A plan is for selected employees of one designation, or for everybody of it, also people who join later.
 *  - A plan can start and end on any day. Targets and salaries are monthly, so one person has at most one plan of their own
 *    per calendar month, and a designation at most one plan for everybody.
 *  - Products are credit cards, loans on card or insurance. Only credit cards are calculated and paid; the others are
 *    saved and shown as plan setup.
 */
const { query, getClient } = require('../../config/database');
const calc = require('../../utils/helpers/designationIncentiveCalc');
const { matchBankIdsByDepartment } = require('../../utils/helpers/departmentBank');
const { markMonthsForSettlement } = require('./designation-incentive.service');

/** A refusal the screen shows as it is. */
class PlanError extends Error {
  constructor(message, code = 400) {
    super(message);
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LABELS = { TC: 'TC', TL: 'TL', MANAGER: 'Manager', SENIOR_MANAGER: 'Senior Manager' };
// Dates are sent as plain 'YYYY-MM-DD' text: a DATE turned into a JS Date moves back one day in India.
const PERIOD_SQL = `TO_CHAR(p.effective_from, 'YYYY-MM-DD') AS effective_from, TO_CHAR(p.effective_to, 'YYYY-MM-DD') AS effective_to`;
/** Name of a plan item, clear also where only the name is shown: "HDFC Bank", "HDFC Bank Loan on Card", "Health Insurance" */
const itemNameSql = (t) => `CASE ${t}.product_category WHEN 'INSURANCE' THEN INITCAP(${t}.insurance_type) || ' Insurance' WHEN 'LOAN_ON_CARD' THEN b.name || ' Loan on Card' ELSE b.name END`;
// Every item of the plan `p`. The calculation reads only the credit cards (PLAN_ITEMS_SQL in designation-incentive.service.js).
const ALL_ITEMS_SQL = `
  (SELECT COALESCE(json_agg(json_build_object('product_category', pp.product_category, 'insurance_type', pp.insurance_type, 'bank_id', pp.bank_id, 'bank_name', ${itemNameSql('pp')},
      'priority_order', pp.priority_order, 'target_type', pp.target_type, 'fixed_target', pp.fixed_target, 'salary_divisor', pp.salary_divisor::float,
      'card_categories', pp.card_categories, 'priority_category', pp.priority_category, 'target_slabs', pp.target_slabs) ORDER BY pp.priority_order), '[]'::json)
    FROM incentive_plan_products pp LEFT JOIN banks b ON b.id = pp.bank_id WHERE pp.plan_id = p.id) AS products,
  (SELECT COALESCE(json_agg(json_build_object('product_category', pc.product_category, 'insurance_type', pc.insurance_type, 'bank_id', pc.bank_id, 'bank_name', ${itemNameSql('pc')},
      'fixed_target', pc.fixed_target, 'card_categories', pc.card_categories, 'sort_order', pc.sort_order) ORDER BY pc.sort_order), '[]'::json)
    FROM incentive_plan_cross_sales pc LEFT JOIN banks b ON b.id = pc.bank_id WHERE pc.plan_id = p.id) AS cross_sales`;
const PLANS_SQL = `
  SELECT p.id, p.designation, p.applies_to, to_jsonb(p)->>'description' AS description, p.updated_at, ${PERIOD_SQL}, ${ALL_ITEMS_SQL},
    (SELECT COALESCE(json_agg(json_build_object('id', e.id, 'name', e.full_name, 'code', e.employee_id) ORDER BY e.full_name), '[]'::json)
      FROM incentive_plan_employees pe JOIN employees e ON e.id = pe.employee_id WHERE pe.plan_id = p.id) AS employees
  FROM incentive_plans p WHERE p.status = 'ACTIVE'`;

/**
 * Active sales staff, one entry per person: { id, ids, name, code, designation, department, departments }. `ids` = every employee row of the person
 * (same user, code, mobile or email, like resolveLinkedIncentiveEmployeeIds). The designation is read as in the calculation.
 */
const listSalesStaff = async (db = query) => {
  const { rows } = await db(`
    SELECT e.id, e.full_name, e.designation, COALESCE(NULLIF(TRIM(e.department), ''), NULLIF(TRIM(to_jsonb(u)->>'department'), '')) AS department, h.hierarchy_level, COALESCE(e.employee_status::text, 'ACTIVE') AS status,
      e.user_id, NULLIF(TRIM(COALESCE(e.employee_id, '')), '') AS code,
      RIGHT(REGEXP_REPLACE(COALESCE(e.mobile_number, ''), '[^0-9]', '', 'g'), 10) AS mobile, NULLIF(LOWER(TRIM(COALESCE(e.email_id, ''))), '') AS email
    FROM employees e
    LEFT JOIN users u ON u.id = e.user_id
    LEFT JOIN LATERAL (
      SELECT hierarchy_level FROM employee_hierarchy WHERE employee_id = e.id AND is_active = true ORDER BY assigned_at DESC NULLS LAST LIMIT 1
    ) h ON true
    WHERE COALESCE(e.employee_status::text, 'ACTIVE') <> 'TERMINATED'
    ORDER BY (COALESCE(e.employee_status::text, 'ACTIVE') = 'ACTIVE') DESC,
      EXISTS (SELECT 1 FROM employee_salary_structures s WHERE s.employee_id = e.id AND s.is_active) DESC,
      (e.user_id IS NOT NULL) DESC, e.created_at ASC NULLS LAST, e.id
  `);
  const byKey = new Map();
  const people = new Set();
  for (const row of rows) {
    const keys = [row.user_id && `u:${row.user_id}`, row.code && `c:${row.code}`, row.mobile.length === 10 && `m:${row.mobile}`, row.email && `e:${row.email}`].filter(Boolean);
    const known = [...new Set(keys.map((k) => byKey.get(k)).filter(Boolean))];
    const person = known[0] || { row, ids: [], keys: [], departments: [] };
    // This row connects entries that looked like different people
    for (const other of known.slice(1)) {
      person.ids.push(...other.ids);
      person.keys.push(...other.keys);
      person.departments.push(...other.departments);
      people.delete(other);
    }
    person.ids.push(String(row.id));
    person.keys.push(...keys);
    if (row.department) person.departments.push(row.department);
    person.keys.forEach((k) => byKey.set(k, person));
    people.add(person);
  }
  return [...people].filter((p) => p.row.status === 'ACTIVE').map(({ row, ids, departments }) => ({
    id: String(row.id), ids, name: row.full_name, code: row.code, designation: calc.designationCode(row.designation, row.hierarchy_level),
    department: row.department || departments[0] || null, departments
  })).filter((p) => p.designation).sort((a, b) => String(a.name).localeCompare(String(b.name)));
};

const listPlans = async () => {
  const [plans, older] = await Promise.all([
    query(`${PLANS_SQL} ORDER BY ARRAY_POSITION(ARRAY['TC', 'TL', 'MANAGER', 'SENIOR_MANAGER'], p.designation::text), p.effective_from DESC, p.created_at DESC`),
    query(`
      SELECT p.id, p.designation, p.target_type, p.fixed_target, p.salary_divisor::float AS salary_divisor, p.card_categories, p.priority_category, p.target_slabs,
        p.cross_sale_incentive_rate::float AS cross_sale_incentive_rate, b.name AS bank_name, cb.name AS cross_sale_bank_name, ${PERIOD_SQL}
      FROM bank_designation_incentive_rules p JOIN banks b ON b.id = p.bank_id LEFT JOIN banks cb ON cb.id = p.cross_sale_bank_id
      WHERE p.status = 'ACTIVE' ORDER BY b.name, ARRAY_POSITION(ARRAY['TC', 'TL', 'MANAGER', 'SENIOR_MANAGER'], p.designation::text), p.effective_from DESC
    `)
  ]);
  return { go_live_month: calc.goLiveMonth(), data: plans.rows, older_rules: older.rows };
};

/** Department name → ids (lower case) of the banks it names, for every department of the staff. */
const banksByDepartment = async (staff) => {
  const names = [...new Set(staff.flatMap((p) => p.departments))];
  return new Map(await Promise.all(names.map(async (name) => [name, await matchBankIdsByDepartment(name)])));
};

/** Always offered in the department filter, also while nobody is in it. */
const TEAM_DEPARTMENTS = ['SPT'];
/** Never read as the name of a bank, whatever short codes the banks have. */
const PLAIN_DEPARTMENTS = [...TEAM_DEPARTMENTS, 'Backend', 'MIS', 'IT', 'HR', 'Accounts', 'Trainer', 'Other'].map((name) => name.toLowerCase());

/**
 * What the form needs to filter a person. sales: the department is "Sales", "Sales - <Bank>", "Sales & ..." or only the name of a bank.
 * bank_ids (lower case): the banks assigned to any profile of the person, and the banks their departments name.
 */
const withFilters = async (staff) => {
  const [{ rows }, named] = await Promise.all([
    query(`SELECT employee_id::text AS employee_id, LOWER(bank_id::text) AS bank_id FROM employee_bank_assignments`), banksByDepartment(staff)
  ]);
  const assigned = new Map();
  for (const row of rows) assigned.set(row.employee_id, [...(assigned.get(row.employee_id) || []), row.bank_id]);
  const plain = (name) => PLAIN_DEPARTMENTS.includes(name.toLowerCase());
  const banksOf = (name) => (plain(name) ? [] : named.get(name) || []);
  return staff.map(({ departments, ...p }) => ({
    ...p, sales: !!p.department && (/^sales\b/i.test(p.department) || banksOf(p.department).length > 0),
    bank_ids: [...new Set([...p.ids.flatMap((id) => assigned.get(id) || []), ...departments.flatMap(banksOf)])]
  }));
};

/** The department filter of the form, next to "All" and "Sales". others: the departments of the staff outside sales. Banks have their own filter. */
const departmentOptions = (staff) => {
  const others = new Map();
  for (const { department: name, sales } of staff) {
    if (name && !sales && !TEAM_DEPARTMENTS.includes(name.toUpperCase()) && !others.has(name.toLowerCase())) others.set(name.toLowerCase(), name);
  }
  return { teams: TEAM_DEPARTMENTS, others: [...others.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })) };
};

const CARD_CATEGORIES = ['credit_card', 'co_branded_card', 'fd_card'];
const LOAN_ON_CARD_CATEGORIES = ['loc_eoc', 'loan_on_credit_card', 'smart_emi', 'card_on_loan'];
/** Ids of the banks with an active card product, and of those with an active Loan on Card product. */
const offeringBankIds = async () => {
  const { rows } = await query(`
    SELECT DISTINCT LOWER(p.bank_id::text) AS id, to_jsonb(p)->>'category' = ANY($1::text[]) AS card FROM products p
    WHERE p.bank_id IS NOT NULL AND to_jsonb(p)->>'category' = ANY($2::text[]) AND COALESCE(to_jsonb(p)->>'is_active', 'true') = 'true'`, [CARD_CATEGORIES, [...CARD_CATEGORIES, ...LOAN_ON_CARD_CATEGORIES]]);
  const ids = (card) => new Set(rows.filter((r) => r.card === card).map((r) => r.id));
  return { cards: ids(true), loans: ids(false) };
};

/**
 * Banks for a credit card plan: with an active card product, or a co-brand bank by its name.
 * The "LOC/EOC (Loan on Card & Smart EMI)" entry is never one, whatever products it has.
 */
const isCardBank = (bank, { cards }) => !/\bloc\s*\/\s*eoc\b|\bloan\s+on\s+(credit\s+)?card/i.test(bank.name)
  && (cards.has(String(bank.id).toLowerCase()) || /\bco[\s-]?brand/i.test(bank.name));

const activeBanks = async () => (await query(`SELECT id, name FROM banks WHERE is_active = true ORDER BY name`)).rows;

/** Everything the form offers: active banks with their card categories, the departments, and the sales staff. */
const planOptions = async () => {
  const [banks, staff, offering] = await Promise.all([activeBanks(), listSalesStaff().then(withFilters), offeringBankIds()]);
  return {
    data: {
      go_live_month: calc.goLiveMonth(),
      banks: banks.map((b) => ({
        id: String(b.id), name: b.name, credit_card: isCardBank(b, offering), loan_on_card: offering.loans.has(String(b.id).toLowerCase()), category_sets: calc.bankCategorySets(b.name).map((set) => set.map(([category, rate]) => ({ category, incentive_rate: rate })))
      })),
      departments: departmentOptions(staff),
      employees: staff
    }
  };
};

/** Another active plan of the same designation that touches the same calendar months and already covers one of these people (or everybody). */
const assertNoClash = async (db, plan, people) => {
  const { rows } = await db(`
    SELECT ${PERIOD_SQL}, ARRAY(SELECT pe.employee_id::text FROM incentive_plan_employees pe WHERE pe.plan_id = p.id AND pe.employee_id = ANY($5::uuid[])) AS shared
    FROM incentive_plans p
    WHERE p.status = 'ACTIVE' AND p.designation = $1 AND p.applies_to = $2 AND p.effective_from < DATE_TRUNC('month', $4::date) + INTERVAL '1 month' AND p.effective_to >= DATE_TRUNC('month', $3::date)
      AND ($6::uuid IS NULL OR p.id <> $6::uuid)
  `, [plan.designation, plan.applies_to, plan.effective_from, plan.effective_to, people.flatMap((p) => p.ids), plan.id]);
  const clash = rows.find((r) => plan.applies_to === 'ALL' || r.shared.length);
  if (!clash) return;
  const day = (date) => date.split('-').reverse().join('/');
  const period = `${day(clash.effective_from)} to ${day(clash.effective_to)}`;
  const advice = 'Only one plan can apply in a calendar month. Edit that plan or change the dates.';
  const label = LABELS[plan.designation];
  if (plan.applies_to === 'ALL') throw new PlanError(`Another plan for all ${label} employees runs from ${period}. ${advice}`, 409);
  const names = people.filter((p) => p.ids.some((id) => clash.shared.includes(id))).map((p) => p.name);
  throw new PlanError(`Already in another ${label} plan from ${period}: ${names.join(', ')}. ${advice}`, 409);
};

/** Creates a plan, or replaces the content of the plan `body.id`. All of it is saved, or nothing. */
const savePlan = async (body, userId) => {
  const banks = new Map((await activeBanks()).map((b) => [String(b.id).toLowerCase(), b]));
  const { plan, message } = calc.validateIncentivePlan(body, banks);
  if (message) throw new PlanError(message);

  const client = await getClient();
  let previous = null;
  try {
    const db = client.query.bind(client);
    await db('BEGIN');
    // Two saves for the same designation wait for each other, so they cannot create a clash together
    await db(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`incentive-plan:${plan.designation}`]);
    let kept = [];
    if (plan.id) {
      ({ rows: [previous] } = await db(`SELECT p.id, p.designation, ${PERIOD_SQL} FROM incentive_plans p WHERE p.id = $1 AND p.status = 'ACTIVE' FOR UPDATE`, [plan.id]));
      if (!previous) throw new PlanError('This plan no longer exists. Please reload the page.', 404);
      // A screen that does not know product categories (older app) would save a loan as a credit card
      if ([...body.products, ...(Array.isArray(body.cross_sales) ? body.cross_sales : [])].some((item) => !item.product_category)) {
        const { rows: others } = await db(`
          SELECT 1 FROM incentive_plan_products WHERE plan_id = $1 AND product_category <> 'CREDIT_CARD'
          UNION ALL SELECT 1 FROM incentive_plan_cross_sales WHERE plan_id = $1 AND product_category <> 'CREDIT_CARD'`, [plan.id]);
        if (others.length) throw new PlanError('This plan has Loan on Card or Insurance products. Please edit it on the website.', 409);
      }
      if (previous.designation === plan.designation) {
        ({ rows: kept } = await db(`SELECT e.id::text AS id, e.full_name AS name FROM incentive_plan_employees pe JOIN employees e ON e.id = pe.employee_id WHERE pe.plan_id = $1`, [plan.id]));
      }
    }

    const staff = plan.employee_ids.length ? await listSalesStaff(db) : [];
    const people = plan.employee_ids.map((id) => {
      const person = staff.find((s) => s.ids.includes(id));
      if (person?.designation === plan.designation) return person;
      // Somebody who was promoted or left after the plan was made may stay in it: the plan no longer applies to them
      const old = kept.find((k) => k.id === id);
      if (old) return { id, ids: [id], name: old.name };
      throw new PlanError(`${person?.name || 'A selected employee'} is not an active ${LABELS[plan.designation]}. Please select again.`);
    });
    await assertNoClash(db, plan, people);

    if (plan.id) {
      await db(`UPDATE incentive_plans SET designation = $2, applies_to = $3, effective_from = $4, effective_to = $5, description = $6, updated_at = NOW() WHERE id = $1`,
        [plan.id, plan.designation, plan.applies_to, plan.effective_from, plan.effective_to, plan.description]);
      for (const table of ['incentive_plan_products', 'incentive_plan_cross_sales', 'incentive_plan_employees']) await db(`DELETE FROM ${table} WHERE plan_id = $1`, [plan.id]);
    } else {
      const { rows: [created] } = await db(`INSERT INTO incentive_plans (designation, applies_to, effective_from, effective_to, created_by, description) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [plan.designation, plan.applies_to, plan.effective_from, plan.effective_to, userId, plan.description]);
      plan.id = created.id;
    }
    for (const p of plan.products) {
      await db(`
        INSERT INTO incentive_plan_products (plan_id, bank_id, priority_order, target_type, fixed_target, salary_divisor, card_categories, priority_category, target_slabs, product_category, insurance_type)
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10, $11)
      `, [plan.id, p.bank_id, p.priority_order, p.target_type, p.fixed_target, p.salary_divisor, JSON.stringify(p.card_categories), p.priority_category, JSON.stringify(p.target_slabs), p.product_category, p.insurance_type]);
    }
    for (const c of plan.cross_sales) {
      await db(`INSERT INTO incentive_plan_cross_sales (plan_id, bank_id, card_categories, sort_order, product_category, insurance_type, fixed_target) VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)`,
        [plan.id, c.bank_id, JSON.stringify(c.card_categories), c.sort_order, c.product_category, c.insurance_type, c.fixed_target]);
    }
    if (people.length) {
      await db(`INSERT INTO incentive_plan_employees (plan_id, employee_id) SELECT $1, x FROM UNNEST($2::uuid[]) x ON CONFLICT DO NOTHING`, [plan.id, people.map((p) => p.id)]);
    }
    await db('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  for (const period of [plan, previous].filter(Boolean)) await markMonthsForSettlement(period.effective_from, period.effective_to);
  const { rows: [saved] } = await query(`${PLANS_SQL} AND p.id = $1`, [plan.id]);
  return { message: `${LABELS[plan.designation]} incentive plan saved`, data: saved };
};

/** Switches a plan or an older rule off. The row stays in the database. */
const deactivate = async (table, id, what) => {
  if (!UUID.test(id)) throw new PlanError('Invalid id');
  const { rows: [row] } = await query(`UPDATE ${table} p SET status = 'INACTIVE', updated_at = NOW() WHERE p.id = $1 AND p.status = 'ACTIVE' RETURNING ${PERIOD_SQL}`, [id]);
  if (!row) throw new PlanError(`This ${what} no longer exists`, 404);
  await markMonthsForSettlement(row.effective_from, row.effective_to);
  return { message: `Incentive ${what} removed` };
};
const removePlan = (id) => deactivate('incentive_plans', id, 'plan');
const removeOlderRule = (id) => deactivate('bank_designation_incentive_rules', id, 'rule');

module.exports = { PlanError, listPlans, planOptions, savePlan, removePlan, removeOlderRule };
