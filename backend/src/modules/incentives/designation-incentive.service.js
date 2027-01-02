/**
 * Bank + designation incentives for months from go-live (see utils/helpers/designationIncentiveCalc.js).
 *
 * One calculation (calculateEmployeeMonth) feeds the monthly report, the stored transactions and the salary:
 *  - TC: one transaction per card. TL / Manager / Senior Manager: own + team cards, one TEAM transaction per bank.
 *  - Rules come from one place, never mixed: the person's own incentive plan, else the plan for the whole designation,
 *    else the older bank + designation rules. A bank outside them pays ₹0; bank, employee and product rates are not used.
 *  - Plan: up to 3 main products, each with its own target. Reaching the target of the first one (First Priority)
 *    unlocks all cross-sale products of the plan. The plan's banks count without a bank assignment.
 *    Only cards dated inside the plan's From / To dates count. A plan for part of a month keeps its full monthly target.
 *  - Reports only read. Team rows and shortfall recoveries are written by settleIncentiveMonth after the month ends.
 *  - An approved or paid payroll freezes what it paid or deducted. A card approved, or an incentive released, after that
 *    keeps its own month (incentive_month: targets and reports) and is paid with the next open salary (payout_month).
 */
const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');
const incentiveRules = require('../../utils/helpers/employeeIncentiveRules');
const { matchBankIdsByDepartment } = require('../../utils/helpers/departmentBank');
const calc = require('../../utils/helpers/designationIncentiveCalc');
const { payrollProfile } = require('../../utils/helpers/salaryProfile');
const { profileBefore } = require('../../utils/helpers/promotionHistory');

const { money, monthKey, isGoLiveMonth } = calc;
const SETTLEMENT_MAX_AGE_MS = 60 * 60 * 1000;
const SETTLEMENT_RETRY_MS = 5 * 60 * 1000;
const RELEASED = `('RELEASE', 'RELEASED', 'PAID', 'COMPLETED')`;
const SUPERVISOR_COLUMNS = [['TL', 'team_leader_id'], ['MANAGER', 'manager_id'], ['SENIOR_MANAGER', 'senior_manager_id']];
const ABSCONDED = /^ABSCOND/;
const NO_RULE_REASON = 'No designation rule';
const NOT_IN_PLAN_REASON = 'Not in your incentive plan';
const OUTSIDE_DATES_REASON = 'Outside your plan dates';

/** SQL: the payroll of `employee` for the incentive month `month` is approved or paid. */
const payrollLocked = (employee, month) => `EXISTS (
  SELECT 1 FROM payroll_records pr WHERE pr.employee_id = ${employee} AND MAKE_DATE(pr.year, pr.month, 1) = ${month}
    AND UPPER(pr.status::text) IN ('APPROVED', 'PAID'))`;
/** SQL: the first month from `month` on whose salary is still open for `employee`. */
const openSalaryMonth = (employee, month) => `(SELECT g.m::date FROM generate_series(${month}::timestamp, ${month}::timestamp + INTERVAL '5 years', INTERVAL '1 month') AS g(m)
  WHERE NOT ${payrollLocked(employee, 'g.m::date')} ORDER BY g.m LIMIT 1)`;
/** SQL: a transaction that can no longer change: paid, in a wallet, released before go-live, or released into a final payroll. */
const txLocked = (t) => `(${t}.wallet_ledger_id IS NOT NULL OR UPPER(${t}.status::text) IN ('PAID', 'COMPLETED')
  OR (UPPER(${t}.status::text) IN ${RELEASED}
    AND (${t}.incentive_month IS NULL OR ${payrollLocked(`${t}.employee_id`, `COALESCE(${t}.payout_month, ${t}.incentive_month)`)})))`;

/**
 * Approving a payroll waits for incentive changes of that person that are being saved, and the other way round.
 * Changes do not block each other (shared); only an approval is alone (exclusive). Held until the transaction ends.
 */
const lockSalary = (db, employeeId, { exclusive = false } = {}) =>
  db(`SELECT pg_advisory_xact_lock${exclusive ? '' : '_shared'}(hashtext('salary-incentive:' || $1::text))`, [employeeId]);

// card_sources: everything that can describe the card, best source first: dump columns, then the product
const DESIGNATION_APPS_SQL = incentiveRules.buildMonthAppsSql(`,
    app.employee_id AS owner_employee_id, COALESCE(${txLocked('it')}, false) AS tx_final,
    TO_CHAR((${incentiveRules.INCENTIVE_MONTH_TS_SQL}) AT TIME ZONE '${incentiveRules.IST}', 'YYYY-MM-DD') AS incentive_date,
    ARRAY[
      r.j->'metadata'->>'card_category', r.j->>'etcc_no', r.j->>'customer_type', r.j->>'card_type',
      r.j->'metadata'->>'customer_type', r.j->'metadata'->>'card_type',
      to_jsonb(p)->'metadata'->>'card_category', to_jsonb(p)->>'sub_category', p.name
    ] AS card_sources`);

/** SQL: the person of the `employees` row still worked here in the month starting at `start` (or later). */
const employedSql = (start) => `(COALESCE(employee_status::text, 'ACTIVE') = 'ACTIVE' OR COALESCE(
          COALESCE(deactivated_at, CASE WHEN UPPER(employee_status::text) LIKE 'ABSCOND%' THEN updated_at END)
            >= ${start}::date::timestamp AT TIME ZONE 'Asia/Kolkata', false))`;

let ready = false;
/** The migration has run. Without its tables nothing here may write, or an application update would fail. */
const isReady = async (db = query) => {
  if (!ready) {
    const { rows: [r] } = await db(`SELECT to_regclass('public.ux_emp_incentive_tx_team_part') IS NOT NULL AS ok`);
    ready = r?.ok === true;
  }
  return ready;
};
/** For money of a go-live month: stops instead of paying it a different way (wallet) or leaving it out. */
const requireReady = async () => {
  if (await isReady()) return;
  throw Object.assign(new Error('The incentive tables are not up to date. Restart the server so the database update can run, then try again.'), { statusCode: 409 });
};

/** The person as in the month that starts at `start`: a promotion in a later month does not count yet. */
const loadProfile = async (employeeId, linkedIds, db, start) => {
  const { rows: [employee] } = await db(`
    SELECT e.id, e.full_name, e.designation, UPPER(COALESCE(e.employee_status::text, 'ACTIVE')) AS status,
      TO_CHAR(COALESCE(e.joining_date::date, (e.created_at AT TIME ZONE 'Asia/Kolkata')::date), 'YYYY-MM') AS joined
    FROM employees e WHERE e.id = $1
  `, [employeeId]);
  const { rows: [hierarchy] } = await db(`
    SELECT hierarchy_level, team_leader_id, manager_id, senior_manager_id FROM employee_hierarchy
    WHERE employee_id = ANY($1::uuid[]) AND is_active = true
    ORDER BY (employee_id = $2) DESC, assigned_at DESC NULLS LAST LIMIT 1
  `, [linkedIds, employeeId]);
  const before = await profileBefore(linkedIds, start.slice(0, 7), db);
  if (before) {
    const old = before.hierarchy || {};
    return { ...employee, designation: before.designation, hierarchy: old, role: calc.designationCode(before.designation, old.hierarchy_level) };
  }
  return { ...employee, hierarchy: hierarchy || {}, role: calc.designationCode(employee?.designation, hierarchy?.hierarchy_level) };
};

const loadDesignationRules = async (start, end, db) => {
  const { rows } = await db(`
    SELECT * FROM bank_designation_incentive_rules
    WHERE status = 'ACTIVE' AND effective_from <= $1::date AND effective_to >= $2::date
    ORDER BY effective_from DESC, updated_at DESC
  `, [end, start]);
  const map = new Map();
  for (const rule of rows) {
    const key = `${String(rule.bank_id).toLowerCase()}:${rule.designation}`;
    if (!map.has(key)) map.set(key, rule);
  }
  return (bankId, designation) => map.get(`${bankId}:${designation}`) || null;
};

/** SQL: the plan item `t` is a credit card. Loan on Card and Insurance items are plan setup only: never calculated, never paid. */
const isCardItem = (t) => `COALESCE(to_jsonb(${t})->>'product_category', 'CREDIT_CARD') = 'CREDIT_CARD'`;
/**
 * SQL: the plan `p` takes part in the calculation. One with only Loan on Card / Insurance products does not,
 * so it never replaces the credit card plan or the older rules of its employees.
 */
const PLAN_IS_LIVE_SQL = `(EXISTS (SELECT 1 FROM incentive_plan_products x WHERE x.plan_id = p.id AND ${isCardItem('x')})
  OR NOT EXISTS (SELECT 1 FROM incentive_plan_products x WHERE x.plan_id = p.id))`;

/**
 * SQL: the credit card products of the plan `p` (first priority first) and its credit card cross-sale products, as JSON.
 * Their priority is counted among the cards only, so the first card is the First Priority also below a loan or insurance.
 */
const PLAN_ITEMS_SQL = `
  (SELECT COALESCE(json_agg(json_build_object('bank_id', pp.bank_id, 'bank_name', b.name, 'priority_order', pp.priority_order
        - (SELECT COUNT(*)::int FROM incentive_plan_products x WHERE x.plan_id = pp.plan_id AND x.priority_order < pp.priority_order AND NOT ${isCardItem('x')}),
      'target_type', pp.target_type, 'fixed_target', pp.fixed_target, 'salary_divisor', pp.salary_divisor::float, 'card_categories', pp.card_categories,
      'priority_category', pp.priority_category, 'target_slabs', pp.target_slabs) ORDER BY pp.priority_order), '[]'::json)
    FROM incentive_plan_products pp JOIN banks b ON b.id = pp.bank_id WHERE pp.plan_id = p.id AND ${isCardItem('pp')}) AS products,
  (SELECT COALESCE(json_agg(json_build_object('bank_id', pc.bank_id, 'bank_name', b.name, 'card_categories', pc.card_categories,
      'sort_order', pc.sort_order) ORDER BY pc.sort_order), '[]'::json)
    FROM incentive_plan_cross_sales pc JOIN banks b ON b.id = pc.bank_id WHERE pc.plan_id = p.id AND ${isCardItem('pc')}) AS cross_sales`;

let plansReady = false;
/** The plan of a person for a month: the one that names the person, else the one for the whole designation, else null. */
const loadPlan = async (linkedIds, designation, start, end, db) => {
  if (!plansReady) {
    const { rows: [r] } = await db(`SELECT to_regclass('public.incentive_plan_employees') IS NOT NULL AS ok`);
    plansReady = r?.ok === true;
    if (!plansReady) return null;
  }
  // to_jsonb: works also while the description column has not been created yet
  const { rows: [plan] } = await db(`
    SELECT p.id, p.applies_to, to_jsonb(p)->>'description' AS description, TO_CHAR(p.effective_from, 'YYYY-MM-DD') AS effective_from, TO_CHAR(p.effective_to, 'YYYY-MM-DD') AS effective_to, ${PLAN_ITEMS_SQL}
    FROM incentive_plans p
    WHERE p.status = 'ACTIVE' AND p.designation = $2 AND p.effective_from <= $4::date AND p.effective_to >= $3::date AND ${PLAN_IS_LIVE_SQL}
      AND (p.applies_to = 'ALL' OR EXISTS (SELECT 1 FROM incentive_plan_employees pe WHERE pe.plan_id = p.id AND pe.employee_id = ANY($1::uuid[])))
    ORDER BY (p.applies_to = 'SELECTED') DESC, p.effective_from DESC, p.updated_at DESC
    LIMIT 1
  `, [linkedIds, designation, start, end]);
  return plan || null;
};
const planRuleOf = (plan) => (bankId) => plan.products.find((p) => p.bank_id === bankId) || null;

/** Everybody below a TL / Manager / Senior Manager, with their other profiles, and the banks they are assigned to. */
const loadTeam = async (linkedIds, role, db) => {
  const column = SUPERVISOR_COLUMNS.find(([code]) => code === role)[1];
  const { rows } = await db(`
    WITH members AS (
      SELECT e.id, e.user_id, NULLIF(TRIM(e.employee_id), '') AS code FROM employees e
      JOIN employee_hierarchy h ON h.employee_id = e.id AND h.is_active = true
      WHERE h.${column} = ANY($1::uuid[])
    )
    SELECT DISTINCT e.id, e.department FROM employees e JOIN members m
      ON e.id = m.id OR e.user_id = m.user_id OR NULLIF(TRIM(e.employee_id), '') = m.code
    WHERE NOT (e.id = ANY($1::uuid[]))
  `, [linkedIds]);
  const ids = rows.map((r) => String(r.id));
  const bankIds = new Set();
  if (ids.length) {
    const assigned = await db(`SELECT DISTINCT bank_id FROM employee_bank_assignments WHERE employee_id = ANY($1::uuid[])`, [ids]);
    assigned.rows.forEach((r) => bankIds.add(String(r.bank_id).toLowerCase()));
    for (const department of new Set(rows.map((r) => r.department).filter(Boolean))) {
      (await matchBankIdsByDepartment(department, db)).forEach((id) => bankIds.add(id));
    }
  }
  return { ids, bankIds };
};

/** Months' applications of the given people. A card belongs to its employee, else to the person who submitted it. */
const loadApplications = async (ids, bankIds, start, end, db, appFile) => {
  if (!bankIds.length) return [];
  const { rows } = await db(DESIGNATION_APPS_SQL, [ids, bankIds, start, end]);
  const owners = new Set(ids);
  return rows.filter((app) => !app.owner_employee_id || owners.has(String(app.owner_employee_id))).map((app) => {
    if (appFile && String(app.id) === String(appFile.id)) app.app_file_generated = appFile.value;
    // Strict: APPROVED + App File YES. A card the bank declined never counts either.
    app.eligible = incentiveRules.isIncentiveEligible(app.status, app.app_file_generated) && app.dump_bucket !== 'rejected';
    return app;
  });
};

/**
 * The incentive of one person for one month. Read only.
 * banks[]: { bankId, mode: 'DESIGNATION' | 'NO_RULE' | 'CROSS_SALE', priority (1-3, plans only), team, rule, apps, target, count, achieved, gross, lines }
 */
const calculateEmployeeMonth = async (employeeId, year, month, db = query, { appFile = null } = {}) => {
  const { start, end } = incentiveRules.monthRange(year, month);
  const base = await incentiveRules.loadEmployeeIncentiveRules(employeeId, start, end, db);
  const profile = await loadProfile(employeeId, base.linkedEmployeeIds, db, start);
  const { role } = profile;
  const plan = role ? await loadPlan(base.linkedEmployeeIds, role, start, end, db) : null;
  const ruleOf = plan ? planRuleOf(plan) : await loadDesignationRules(start, end, db);
  const planCrossIds = plan ? plan.cross_sales.map((c) => c.bank_id) : [];
  const isLeader = !!role && role !== 'TC';
  const team = isLeader ? await loadTeam(base.linkedEmployeeIds, role, db) : { ids: [], bankIds: new Set() };

  const ownBanks = [...base.assignedBankIds];
  const ruled = plan ? plan.products.map((p) => p.bank_id)
    : role ? [...new Set([...ownBanks, ...team.bankIds])].filter((id) => ruleOf(id, role)) : [];
  const unruled = ownBanks.filter((id) => !ruled.includes(id) && !planCrossIds.includes(id));
  const crossTargets = plan ? [] : ruled.map((id) => ruleOf(id, role).cross_sale_bank_id).filter(Boolean)
    .map((id) => String(id).toLowerCase()).filter((id) => !ruled.includes(id) && !unruled.includes(id));

  const people = [...base.linkedEmployeeIds, ...team.ids];
  const ruledApps = await loadApplications(people, [...new Set([...ruled, ...crossTargets, ...planCrossIds])], start, end, db, appFile);
  // Still listed in the report, but such a card neither fills a target nor earns
  if (plan) {
    for (const app of ruledApps) {
      app.outside_plan_dates = app.incentive_date < plan.effective_from || app.incentive_date > plan.effective_to;
      if (app.outside_plan_dates) app.eligible = false;
    }
  }
  const unruledApps = await loadApplications(base.linkedEmployeeIds, unruled, start, end, db, appFile);
  const ofBank = (apps, bankId) => apps.filter((a) => String(a.bank_id).toLowerCase() === bankId);
  const absconded = role === 'TC' && ABSCONDED.test(profile.status || '');

  const cardsOf = (apps) => apps.filter((a) => a.eligible).map((a) => ({ id: a.id, created_at: a.created_at, sources: a.card_sources, app: a }));
  const banks = [];
  for (const bankId of ruled) {
    const rule = ruleOf(bankId, role);
    const apps = ofBank(ruledApps, bankId);
    const cards = cardsOf(apps);
    banks.push({ bankId, mode: 'DESIGNATION', priority: plan ? rule.priority_order : null, team: isLeader, rule, apps, ...calc.calculateBank(rule, cards, base.monthlyGross) });
  }
  // No rule for this bank and designation: the cards are listed, but pay nothing
  for (const bankId of unruled) {
    const apps = ofBank(unruledApps, bankId);
    const lines = apps.filter((a) => a.eligible).map((app, index) => ({
      card: { id: app.id, app }, category: null, matched: true, sequence: index + 1, amount: 0
    }));
    banks.push({ bankId, mode: 'NO_RULE', team: false, rule: null, apps, lines, target: 0, count: lines.length, shortfall: 0, ineligible: false, achieved: false });
  }
  // Cross-sale products of a plan: all unlocked by the target of the First Priority product
  const unlocked = !!plan && !!banks.find((b) => b.priority === 1)?.achieved;
  for (const rule of plan ? plan.cross_sales : []) {
    const apps = ofBank(ruledApps, rule.bank_id);
    const lines = calc.calculateCrossSale(rule, cardsOf(apps), unlocked);
    banks.push({ bankId: rule.bank_id, mode: 'CROSS_SALE', team: isLeader, rule, apps, lines, target: 0, count: lines.length, shortfall: 0, ineligible: false, achieved: unlocked });
  }
  // Cross-sale of the older rules: cards of a bank that is not the person's own. Paid when the target of the configuring bank is met.
  for (const bankId of new Set(crossTargets)) {
    const rates = banks.filter((b) => b.mode === 'DESIGNATION' && b.achieved && String(b.rule.cross_sale_bank_id || '').toLowerCase() === bankId)
      .map((b) => Number(b.rule.cross_sale_incentive_rate || 0));
    const rate = Math.max(0, ...rates);
    const apps = ofBank(ruledApps, bankId);
    const lines = apps.filter((a) => a.eligible).map((app, index) => ({
      card: { id: app.id, app }, category: 'Cross-Sale', matched: true, sequence: index + 1, amount: money(rate)
    }));
    banks.push({ bankId, mode: 'CROSS_SALE', team: isLeader, rule: null, rate, apps, lines, target: 0, count: lines.length, shortfall: 0, ineligible: false, achieved: rates.length > 0 });
  }
  for (const bank of banks) {
    if (absconded) bank.lines.forEach((line) => { line.amount = 0; });
    bank.gross = money(bank.lines.reduce((sum, line) => sum + line.amount, 0));
    if (bank.team) continue;
    // A late card can move the target to other cards. What a final salary already paid is part of the bank's total,
    // so the other cards only get the rest of it and nothing is paid twice.
    const paid = bank.apps.filter((a) => a.tx_final);
    if (!paid.length) continue;
    const paidIds = new Set(paid.map((a) => String(a.id)));
    let rest = money(bank.gross - paid.reduce((sum, a) => sum + Number(a.tx_amount || 0), 0));
    for (const line of bank.lines) {
      if (paidIds.has(String(line.card.id))) continue;
      line.amount = money(Math.max(0, Math.min(line.amount, rest)));
      rest = money(rest - line.amount);
    }
  }
  return { employeeId: String(employeeId), year: Number(year), month: Number(month), start, end, profile, role, absconded, linkedIds: base.linkedEmployeeIds, monthlyGross: base.monthlyGross, plan, banks, crossTargets };
};

/** Team rows of the month per bank: `paid` = in a final salary, `carryNo` = the row that takes the rest. */
const loadTeamRows = async (linkedIds, employeeId, start, db) => {
  const { rows } = await db(`
    SELECT t.bank_id, t.employee_id, t.carry_no, t.amount::float AS amount, t.status::text AS status, t.payout_month, ${txLocked('t')} AS final
    FROM employee_incentive_transactions t
    WHERE t.employee_id = ANY($1::uuid[]) AND t.incentive_month = $2::date AND t.transaction_type = 'TEAM'
    ORDER BY t.carry_no
  `, [linkedIds, start]);
  return (bankId) => {
    const own = rows.filter((r) => String(r.bank_id).toLowerCase() === bankId);
    const mine = own.filter((r) => String(r.employee_id) === String(employeeId));
    const open = mine.find((r) => !r.final);
    return {
      rows: own, paid: money(own.filter((r) => r.final).reduce((sum, r) => sum + r.amount, 0)),
      carryNo: open ? open.carry_no : mine.length ? Math.max(...mine.map((r) => r.carry_no)) + 1 : 0
    };
  };
};

/** Saves the calculated amounts. Rows that no longer earn are removed, final rows are never touched. */
const storeEmployeeMonth = async (db, result, { includeTeam, extraAppIds = [] }) => {
  const { year, month, start, end, linkedIds, banks } = result;
  const employeeId = await payrollProfile(linkedIds, year, month, db);
  await lockSalary(db, employeeId);
  const { rows: [state] } = await db(`SELECT ${payrollLocked('$1::uuid', '$2::date')} AS locked, TO_CHAR(${openSalaryMonth('$1::uuid', '$2::date')}, 'YYYY-MM-DD') AS open_month`, [employeeId, start]);

  const cards = banks.filter((b) => !b.team).flatMap((b) => b.lines.filter((l) => l.amount > 0).map((l) => ({ bankId: b.bankId, app: l.card.app, amount: l.amount })));
  const teamRowsOf = includeTeam ? await loadTeamRows(linkedIds, employeeId, start, db) : null;
  const teamBanks = !includeTeam ? [] : banks.filter((b) => b.team).map((bank) => {
    const { paid, carryNo } = teamRowsOf(bank.bankId);
    return { bank, carryNo, amount: money(bank.gross - paid) };
  }).filter((t) => t.amount > 0);
  const ownAppIds = [...new Set([...banks.filter((b) => !b.team).flatMap((b) => b.apps.map((a) => String(a.id))), ...extraAppIds.map(String)])];

  await db(`
    DELETE FROM employee_incentive_transactions t
    WHERE ((t.employee_id = ANY($1::uuid[]) AND t.incentive_month = $2::date) OR t.application_id = ANY($3::uuid[]))
      AND NOT ${txLocked('t')}
      AND (CASE WHEN t.transaction_type = 'TEAM' THEN $6::boolean AND NOT (t.employee_id = $7 AND t.bank_id = ANY($5::uuid[]))
           ELSE t.application_id IS NOT NULL AND NOT (t.application_id = ANY($4::uuid[])) END)
  `, [linkedIds, start, ownAppIds, cards.map((c) => c.app.id), teamBanks.map((t) => t.bank.bankId), includeTeam, employeeId]);

  // A release stays valid while the amount follows the cards. A hold set by an admin stays too.
  // A release is always for an open salary: $8 = the first open one from this month on.
  const onConflict = `DO UPDATE SET
      payout_month = CASE WHEN t.employee_id = EXCLUDED.employee_id AND UPPER(t.status::text) IN ${RELEASED}
          AND GREATEST(t.payout_month, $8::date) > EXCLUDED.incentive_month THEN GREATEST(t.payout_month, $8::date) END,
      amount = EXCLUDED.amount, bank_id = EXCLUDED.bank_id, incentive_month = EXCLUDED.incentive_month, employee_id = EXCLUDED.employee_id,
      status = CASE WHEN t.employee_id = EXCLUDED.employee_id
          AND (UPPER(t.status::text) IN ${RELEASED} OR (UPPER(t.status::text) = 'HOLD' AND t.processed_by IS NOT NULL)) THEN t.status ELSE 'PENDING' END,
      hold_reason = CASE WHEN UPPER(t.status::text) = 'HOLD' AND t.processed_by IS NOT NULL THEN t.hold_reason END,
      updated_at = NOW()
    WHERE NOT ${txLocked('t')}`;
  for (const { bankId, app, amount } of cards) {
    await db(`
      INSERT INTO employee_incentive_transactions AS t (employee_id, product_id, application_id, transaction_type, amount, status, customer_name, bank_id, incentive_month)
      VALUES ($1, $2, $3, 'DIRECT', $4, 'PENDING', $5, $6, $7::date)
      ON CONFLICT (application_id) WHERE application_id IS NOT NULL ${onConflict}
    `, [employeeId, app.product_id, app.id, amount, String(app.customer_name || 'Customer').slice(0, 100), bankId, start, state.open_month]);
  }
  for (const { bank, carryNo, amount } of teamBanks) {
    // Dated inside its month, so the month filters of the incentive screens find it
    await db(`
      INSERT INTO employee_incentive_transactions AS t (employee_id, transaction_type, amount, status, customer_name, bank_id, incentive_month, created_at, carry_no)
      VALUES ($1, 'TEAM', $2, 'PENDING', $3, $4, $5::date, LEAST(NOW(), ($6::date + TIME '12:00') AT TIME ZONE 'Asia/Kolkata'), $7)
      ON CONFLICT (employee_id, bank_id, incentive_month, carry_no) WHERE transaction_type = 'TEAM' ${onConflict}
    `, [employeeId, amount, `Team incentive: ${bank.count} cards${carryNo > 0 ? ' (late cards)' : ''}`, bank.bankId, start, end, carryNo, state.open_month]);
  }
  return { employeeId, locked: state.locked };
};

/** Called when an application changes. Keeps the owner's card transactions of the month up to date. */
const syncApplicationMonth = async (db, application, employeeId, appFileValue = null) => {
  if (!(await isReady(db))) {
    logger.error('[INCENTIVE] Designation incentive tables are missing, nothing was stored');
    return;
  }
  const appFile = appFileValue !== null && appFileValue !== undefined ? appFileValue : application.app_file_generated;
  if (!incentiveRules.isIncentiveEligible(application.status, appFile)) {
    // Not a card and never stored as one: nothing to recalculate
    const { rows } = await db(`SELECT 1 FROM employee_incentive_transactions WHERE application_id = $1 LIMIT 1`, [application.id]);
    if (!rows.length) return;
  }
  const [year, month] = application.incentive_month.split('-').map(Number);
  const result = await calculateEmployeeMonth(employeeId, year, month, db, { appFile: { id: application.id, value: appFile } });
  await storeEmployeeMonth(db, result, { includeTeam: false, extraAppIds: [application.id] });
  // Month already calculated: the team incentives and recoveries have to follow (settleOpenMonths). Outside the caller's
  // transaction and not awaited, so saving an application never waits for it.
  query(`UPDATE incentive_month_settlements SET dirty_at = NOW() WHERE incentive_month = $1::date`, [result.start])
    .catch((err) => logger.error(`[INCENTIVE] Could not mark ${application.incentive_month} for recalculation: ${err.message}`));
};

/** The rule a supervisor is deducted by: their own plan (null when the bank is not a main product of it), else the older rule. */
const supervisorRule = async (supervisorId, designation, bankId, { start, end }, db, cache) => {
  const key = `${supervisorId}:${designation}`;
  if (!cache.has(key)) {
    const linkedIds = await incentiveRules.resolveLinkedIncentiveEmployeeIds(supervisorId, db);
    const { role } = await loadProfile(supervisorId, linkedIds, db, start);
    const plan = await loadPlan(linkedIds, role && role !== 'TC' ? role : designation, start, end, db);
    if (!plan && !cache.has('older')) cache.set('older', await loadDesignationRules(start, end, db));
    cache.set(key, plan ? planRuleOf(plan) : cache.get('older'));
  }
  return cache.get(key)(bankId, designation);
};

/**
 * What a missed TC target costs each supervisor, at that supervisor's own rate. The TC is never deducted.
 * `cache`: supervisors' rules, shared by the calls for one month. `only`: just these supervisors.
 */
const shortfallsOf = async (result, db, cache, only = null) => {
  const { role, profile, start, banks } = result;
  const monthOf = start.slice(0, 7);
  // Joined in this month (or later): no deduction for anybody
  if (role !== 'TC' || !profile.joined || profile.joined >= monthOf) return [];
  const items = [];
  for (const bank of banks.filter((b) => b.mode === 'DESIGNATION' && b.shortfall > 0)) {
    for (const [designation, column] of SUPERVISOR_COLUMNS) {
      const supervisorId = profile.hierarchy[column] ? String(profile.hierarchy[column]) : null;
      if (!supervisorId || (only && !only.includes(supervisorId))) continue;
      const rate = calc.recoveryRate(await supervisorRule(supervisorId, designation, bank.bankId, result, db, cache));
      if (rate > 0) items.push({ bank, designation, supervisorId, rate });
    }
  }
  return items;
};

const storeRecoveries = async (db, result, sourceId, profileOf, supervisorRules) => {
  const { start, linkedIds, absconded } = result;
  const references = [];
  const charged = new Set();
  for (const { bank, designation, supervisorId, rate } of await shortfallsOf(result, db, supervisorRules)) {
    const deductedId = await profileOf(supervisorId);
    // One person in two supervisor columns is charged once per bank
    if (linkedIds.includes(deductedId) || charged.has(`${bank.bankId}:${deductedId}`)) continue;
    charged.add(`${bank.bankId}:${deductedId}`);
    const reference = `${sourceId}:${bank.bankId}:${start.slice(0, 7)}:${designation}`;
    references.push(reference);
    await lockSalary(db, deductedId);
    await db(`
      INSERT INTO incentive_shortfall_recoveries AS r (recovery_reference, incentive_month, source_employee_id, bank_id, deducted_employee_id, designation,
        recovery_type, target_cards, eligible_cards, shortfall_cards, rate, amount)
      SELECT $1::varchar, $2::date, $3::uuid, $4::uuid, $5::uuid, $6::varchar, $7::varchar, $8::int, $9::int, $10::int, $11::numeric, $12::numeric
      WHERE NOT ${payrollLocked('$5::uuid', '$2::date')}
      ON CONFLICT (recovery_reference) DO UPDATE SET
        deducted_employee_id = EXCLUDED.deducted_employee_id, recovery_type = EXCLUDED.recovery_type, target_cards = EXCLUDED.target_cards,
        eligible_cards = EXCLUDED.eligible_cards, shortfall_cards = EXCLUDED.shortfall_cards, rate = EXCLUDED.rate, amount = EXCLUDED.amount,
        status = 'PROCESSED', reversed_at = NULL, updated_at = NOW()
      WHERE NOT ${payrollLocked('r.deducted_employee_id', 'r.incentive_month')}
    `, [reference, start, sourceId, bank.bankId, deductedId, designation, absconded ? 'ABSCONDING' : 'TARGET_FAILURE',
      bank.target, bank.count, bank.shortfall, rate, money(bank.shortfall * rate)]);
  }
  // Target met after all, promoted, moved to another team or bank: the deduction is taken back
  await db(`
    UPDATE incentive_shortfall_recoveries r SET status = 'REVERSED', reversed_at = NOW(), updated_at = NOW()
    WHERE r.source_employee_id = ANY($1::uuid[]) AND r.incentive_month = $2::date AND r.status = 'PROCESSED'
      AND NOT (r.recovery_reference = ANY($3::varchar[])) AND NOT ${payrollLocked('r.deducted_employee_id', 'r.incentive_month')}
  `, [linkedIds, start, references]);
};

const inTransaction = async (work) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const value = await work(client.query.bind(client));
    await client.query('COMMIT');
    return value;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
};

const isMonthEnded = async (start, db = query) => {
  const { rows: [r] } = await db(`SELECT (NOW() AT TIME ZONE 'Asia/Kolkata')::date >= ($1::date + INTERVAL '1 month')::date AS ended`, [start]);
  return r.ended;
};

/** Salary-relevant totals per employee and salary month ("employee|YYYY-MM"), to find the payrolls a settlement changed. */
const monthTotals = async (start) => {
  const { rows } = await query(`
    SELECT employee_id, TO_CHAR(salary_month, 'YYYY-MM') AS month, SUM(amount)::text AS total FROM (
      SELECT employee_id, COALESCE(payout_month, incentive_month) AS salary_month, amount
      FROM employee_incentive_transactions WHERE incentive_month = $1::date AND UPPER(status::text) IN ${RELEASED}
      UNION ALL SELECT deducted_employee_id, incentive_month, -amount FROM incentive_shortfall_recoveries WHERE incentive_month = $1::date AND status = 'PROCESSED'
    ) x GROUP BY employee_id, salary_month
  `, [start]);
  return new Map(rows.map((r) => [`${r.employee_id}|${r.month}`, Number(r.total)]));
};

/** Payrolls waiting for approval are calculated again, so an approval never uses old incentive amounts. */
const refreshPendingPayrolls = async (year, month, employeeIds) => {
  await require('../payroll/payroll.service').recalculatePendingPayrolls(employeeIds, { year, month, incentivesSettled: true });
};

// Requests that need the same month share one run, so waiting for the lock never uses up the connections
const running = new Map();
/**
 * Month-end calculation: card and team incentives, shortfall recoveries and their reversal.
 * Can run any number of times. Each person is one transaction; one failure does not stop the others.
 */
const settleIncentiveMonth = (year, month) => {
  const key = monthKey(year, month);
  if (!running.has(key)) running.set(key, runSettlement(year, month).finally(() => running.delete(key)));
  return running.get(key);
};

const runSettlement = async (year, month) => {
  const key = monthKey(year, month);
  const { start } = incentiveRules.monthRange(year, month);
  if (!isGoLiveMonth(key) || !(await isReady()) || !(await isMonthEnded(start))) return null;

  const lock = await getClient();
  try {
    await lock.query('BEGIN');
    await lock.query(`SELECT pg_advisory_xact_lock(hashtext('incentive-settlement'))`); // one settlement at a time
    const { rows: [{ started_at: startedAt }] } = await query(`SELECT NOW()::text AS started_at`);
    const before = await monthTotals(start);
    const { rows: staff } = await query(`
      SELECT id, employed FROM (
        SELECT id, ${employedSql('$1')} AS employed
        FROM employees
      ) e
      WHERE employed
        OR id IN (SELECT employee_id FROM employee_incentive_transactions WHERE incentive_month = $1::date)
        OR id IN (SELECT source_employee_id FROM incentive_shortfall_recoveries WHERE incentive_month = $1::date)
      ORDER BY id
    `, [start]);
    const employedIds = new Set(staff.filter((r) => r.employed).map((r) => String(r.id)));

    const profiles = new Map();
    const profileOf = async (id) => {
      if (!profiles.has(id)) profiles.set(id, await payrollProfile(await incentiveRules.resolveLinkedIncentiveEmployeeIds(id), year, month, query));
      return profiles.get(id);
    };
    const seen = new Set();
    const supervisorRules = new Map();
    const summary = { people: 0, locked: 0, failed: 0 };
    for (const { id } of staff) {
      if (seen.has(String(id))) continue;
      try {
        const employeeId = await profileOf(String(id));
        await inTransaction(async (db) => {
          // An application being saved right now has priority; this person is calculated again later
          await db(`SET LOCAL lock_timeout = '500ms'`);
          const result = await calculateEmployeeMonth(employeeId, year, month, db);
          [String(id), ...result.linkedIds].forEach((linked) => seen.add(linked));
          const stored = await storeEmployeeMonth(db, result, { includeTeam: true });
          // Somebody who had already left is not short of a target
          if (!result.linkedIds.some((linked) => employedIds.has(linked))) result.banks.forEach((b) => { b.shortfall = 0; });
          await storeRecoveries(db, result, employeeId, profileOf, supervisorRules);
          summary.people += 1;
          if (stored.locked) summary.locked += 1;
        });
      } catch (err) {
        summary.failed += 1;
        logger.error(`[INCENTIVE] Month-end calculation of ${key} failed for employee ${id}: ${err.message}`);
      }
    }

    const { rows: [recoveries] } = await query(`
      SELECT COUNT(*)::int AS recoveries, COALESCE(SUM(amount), 0)::float AS recovered
      FROM incentive_shortfall_recoveries WHERE incentive_month = $1::date AND status = 'PROCESSED'
    `, [start]);
    Object.assign(summary, recoveries);
    await query(`
      INSERT INTO incentive_month_settlements (incentive_month, settled_at, summary) VALUES ($1::date, CASE WHEN $2 THEN $4::timestamptz END, $3::jsonb)
      ON CONFLICT (incentive_month) DO UPDATE SET settled_at = EXCLUDED.settled_at, summary = EXCLUDED.summary, updated_at = NOW()
    `, [start, summary.failed === 0, JSON.stringify(summary), startedAt]);
    const after = await monthTotals(start);
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter((k) => before.get(k) !== after.get(k)).map((k) => k.split('|'));
    for (const salaryMonth of new Set(changed.map(([, m]) => m))) {
      await refreshPendingPayrolls(...salaryMonth.split('-').map(Number), changed.filter(([, m]) => m === salaryMonth).map(([id]) => id));
    }
    logger.info(`[INCENTIVE] Month-end calculation of ${key}: ${JSON.stringify(summary)}`);
    return summary;
  } finally {
    await lock.query('ROLLBACK').catch(() => {});
    lock.release();
  }
};

/** Before payroll: settles the month unless that was done within the last hour (or failed within the last 5 minutes). */
const ensureIncentiveMonthSettled = async (year, month) => {
  if (!isGoLiveMonth(monthKey(year, month)) || !(await isReady())) return;
  const { start } = incentiveRules.monthRange(year, month);
  const { rows: [row] } = await query(`SELECT settled_at, updated_at, summary FROM incentive_month_settlements WHERE incentive_month = $1::date`, [start]);
  const age = (time) => Date.now() - new Date(time).getTime();
  if (row?.settled_at && age(row.settled_at) < SETTLEMENT_MAX_AGE_MS) return;
  if (row?.summary?.failed > 0 && age(row.updated_at) < SETTLEMENT_RETRY_MS) return;
  await settleIncentiveMonth(year, month);
};

/** Changed rules: the months they cover, also partly, have to be calculated again. */
const markMonthsForSettlement = (from, to) => {
  estimates.clear();
  return query(
    `UPDATE incentive_month_settlements SET settled_at = NULL, summary = '{}'::jsonb WHERE incentive_month BETWEEN DATE_TRUNC('month', $1::date)::date AND $2::date`, [from, to]
  );
};

/**
 * Background job: last month's incentives, and older months with a card or rule changed since they were calculated.
 * The 10 minutes cover a change that was still being saved while its month was calculated.
 */
const settlePreviousMonth = async () => {
  if (!(await isReady())) return;
  const { rows } = await query(`
    SELECT TO_CHAR((NOW() AT TIME ZONE 'Asia/Kolkata') - INTERVAL '1 month', 'YYYY-MM') AS key
    UNION SELECT TO_CHAR(incentive_month, 'YYYY-MM') FROM incentive_month_settlements
      WHERE settled_at IS NULL OR dirty_at > settled_at - INTERVAL '10 minutes'
    ORDER BY key
  `);
  for (const { key } of rows) await settleIncentiveMonth(...key.split('-').map(Number));
};

/**
 * Incentive and recovery that go into the salary of a go-live month. Wallet-credited incentives are never included.
 * amount: released for this salary, `carried` of it from earlier months. pending / on_hold: would be paid with this salary if released now.
 */
const getSalaryIncentive = async (employeeId, year, month) => {
  const { start } = incentiveRules.monthRange(year, month);
  const { rows: [r] } = await query(`
    SELECT
      COALESCE(SUM(it.amount) FILTER (WHERE UPPER(it.status::text) IN ${RELEASED}), 0)::float AS amount,
      COALESCE(SUM(it.amount) FILTER (WHERE UPPER(it.status::text) IN ${RELEASED} AND it.incentive_month < $2::date), 0)::float AS carried,
      (COUNT(*) FILTER (WHERE UPPER(it.status::text) IN ${RELEASED}))::int AS count,
      COALESCE(SUM(it.amount) FILTER (WHERE UPPER(it.status::text) = 'PENDING'), 0)::float AS pending,
      COALESCE(SUM(it.amount) FILTER (WHERE UPPER(it.status::text) IN ('HOLD', 'ON_HOLD', 'HELD')), 0)::float AS on_hold,
      (SELECT COALESCE(SUM(amount), 0)::float FROM incentive_shortfall_recoveries
        WHERE deducted_employee_id = $1 AND incentive_month = $2::date AND status = 'PROCESSED') AS recovery,
      (SELECT settled_at IS NOT NULL FROM incentive_month_settlements WHERE incentive_month = $2::date) AS settled
    FROM employee_incentive_transactions it
    LEFT JOIN applications a ON a.id = it.application_id
    WHERE it.employee_id = $1 AND it.incentive_month <= $2::date AND it.wallet_ledger_id IS NULL
      AND CASE WHEN UPPER(it.status::text) IN ${RELEASED} THEN COALESCE(it.payout_month, it.incentive_month) = $2::date
        ELSE ${openSalaryMonth('it.employee_id', 'it.incentive_month')} = $2::date END
      AND (it.application_id IS NULL OR (UPPER(a.status::text) = 'APPROVED' AND LOWER(TRIM(COALESCE(a.app_file_generated::text, ''))) = 'yes'))
  `, [employeeId, start]);
  return { ...r, settled: r.settled === true };
};

/** Cards and amount per slab (its card numbers start above the target) and per card category of one bank. `amountOf` = what a card really pays. */
const describeRates = (bank, amountOf) => {
  const { rule, mode, lines } = bank;
  if (mode === 'NO_RULE' || !rule) return { slab_breakdown: [], category_breakdown: [] };
  const total = (list) => ({ cards: list.length, amount: money(list.reduce((sum, line) => sum + amountOf(line), 0)) });
  const priority = mode === 'DESIGNATION' ? calc.priorityCategory(rule) : null; // cross-sale has no target to fill
  return {
    slab_breakdown: calc.slabsOf(rule).map((slab) => {
      const from = Number(slab.min_target || 0) + 1;
      const to = slab.max_target === null || slab.max_target === undefined ? null : Number(slab.max_target);
      return { from, to, rate: Number(slab.incentive || 0), ...total(lines.filter((l) => l.sequence - bank.target >= from && (to === null || l.sequence - bank.target <= to))) };
    }),
    category_breakdown: (rule.card_categories || []).map(({ category }) => {
      const own = lines.filter((l) => l.category === category);
      return {
        category, rate: calc.categoryRate(rule, category), is_priority: category === priority, ...total(own),
        target_cards: own.filter((l) => l.sequence <= bank.target).length, assumed_cards: own.filter((l) => !l.matched).length
      };
    })
  };
};

const ESTIMATE_MAX_AGE_MS = 5 * 60 * 1000;
const ESTIMATE_PARALLEL = 3;
const estimates = new Map();
/**
 * What a TL / Manager / Senior Manager would be deducted if no further card of the team counted. Read only, nothing is
 * stored. Every TC of the team is calculated, so the answer is kept for some minutes. null: not a supervisor.
 */
const getRecoveryEstimate = (employeeId, year, month) => {
  const key = `${employeeId}:${monthKey(year, month)}`;
  for (const [k, entry] of estimates) if (Date.now() - entry.at > ESTIMATE_MAX_AGE_MS) estimates.delete(k);
  if (!estimates.has(key)) {
    const value = estimateRecovery(employeeId, year, month);
    estimates.set(key, { at: Date.now(), value });
    value.catch(() => estimates.delete(key));
  }
  return estimates.get(key).value;
};

const estimateRecovery = async (employeeId, year, month) => {
  if (!isGoLiveMonth(monthKey(year, month)) || !(await isReady())) return null;
  const { start, end } = incentiveRules.monthRange(year, month);
  const mine = (await incentiveRules.resolveLinkedIncentiveEmployeeIds(employeeId)).map(String);
  const { role } = await loadProfile(employeeId, mine, query, start);
  if (!role || role === 'TC') return null;
  const { rows: members } = await query(`
    SELECT DISTINCT e.id FROM employees e JOIN employee_hierarchy h ON h.employee_id = e.id AND h.is_active = true
    WHERE (h.team_leader_id = ANY($1::uuid[]) OR h.manager_id = ANY($1::uuid[]) OR h.senior_manager_id = ANY($1::uuid[]))
      AND ${employedSql('$2').replace(/employee_status|deactivated_at|updated_at/g, 'e.$&')}
    ORDER BY e.id
  `, [mine, start]);

  const { rows: bankRows } = await query(`SELECT id, name FROM banks`);
  const bankName = new Map(bankRows.map((b) => [String(b.id).toLowerCase(), b.name]));
  const items = [];
  const seen = new Set();
  const supervisorRules = new Map();
  const queue = members.map((m) => String(m.id));
  const work = async () => {
    while (queue.length) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      const result = await calculateEmployeeMonth(id, year, month);
      if (result.linkedIds.some((linked) => seen.has(String(linked)) || mine.includes(String(linked)))) continue;
      result.linkedIds.forEach((linked) => seen.add(String(linked)));
      const charged = new Set(); // one person in two supervisor columns is charged once per bank
      for (const { bank, rate } of await shortfallsOf(result, query, supervisorRules, mine)) {
        if (charged.has(bank.bankId)) continue;
        charged.add(bank.bankId);
        items.push({
          bank_id: bank.bankId, bank_name: bankName.get(bank.bankId), employee_name: result.profile.full_name,
          target_cards: bank.target, eligible_cards: bank.count, shortfall_cards: bank.shortfall, rate, amount: money(bank.shortfall * rate)
        });
      }
    }
  };
  await Promise.all(Array.from({ length: ESTIMATE_PARALLEL }, work));
  items.sort((a, b) => String(a.employee_name).localeCompare(String(b.employee_name)) || String(a.bank_name).localeCompare(String(b.bank_name)));
  return { period: { start_date: start, end_date: end }, total: money(items.reduce((sum, i) => sum + i.amount, 0)), items };
};

/** Monthly report of a go-live month, in the shape of getMonthlyIncentiveReportData. Read only. */
const getMonthlyReport = async (employeeId, year, month) => {
  const result = await calculateEmployeeMonth(employeeId, year, month);
  const { rows: bankRows } = await query(`SELECT id, name, logo_url FROM banks`);
  const bankById = new Map(bankRows.map((b) => [String(b.id).toLowerCase(), b]));
  const salaryProfile = await payrollProfile(result.linkedIds, year, month, query);
  const teamRowsOf = await loadTeamRows(result.linkedIds, salaryProfile, result.start, query);
  // Moved between salaries: out = cards of this month paid with a later salary, in = earlier cards paid with this one
  const { rows: carryRows } = await query(`
    SELECT TO_CHAR(incentive_month, 'YYYY-MM') AS incentive_month, TO_CHAR(payout_month, 'YYYY-MM') AS salary_month, SUM(amount)::float AS amount
    FROM employee_incentive_transactions
    WHERE employee_id = ANY($1::uuid[]) AND $2::date IN (incentive_month, payout_month) AND payout_month > incentive_month
      AND wallet_ledger_id IS NULL AND UPPER(status::text) IN ${RELEASED}
    GROUP BY 1, 2 ORDER BY 1, 2
  `, [result.linkedIds, result.start]);
  const { rows: recoveries } = await query(`
    SELECT r.bank_id, b.name AS bank_name, e.full_name AS employee_name, r.shortfall_cards, r.rate::float AS rate, r.amount::float AS amount
    FROM incentive_shortfall_recoveries r JOIN banks b ON b.id = r.bank_id JOIN employees e ON e.id = r.source_employee_id
    WHERE r.deducted_employee_id = ANY($1::uuid[]) AND r.incentive_month = $2::date AND r.status = 'PROCESSED' ORDER BY e.full_name, b.name
  `, [result.linkedIds, result.start]);

  const { rows: [payroll] } = await query(`
    SELECT (SELECT status::text FROM payroll_records WHERE employee_id = $1 AND year = $2 AND month = $3) AS status,
      (SELECT settled_at IS NOT NULL FROM incentive_month_settlements WHERE incentive_month = $4::date) AS settled,
      TO_CHAR(${openSalaryMonth('$1::uuid', '$4::date')}, 'YYYY-MM') AS open_month
  `, [salaryProfile, year, month, result.start]);
  const ended = await isMonthEnded(result.start);
  // Only when the plan covers a part of this month
  const planDates = result.plan && (result.plan.effective_from > result.start || result.plan.effective_to < result.end)
    ? { from: result.plan.effective_from, to: result.plan.effective_to } : null;

  const nameOf = (bankId) => bankById.get(String(bankId).toLowerCase())?.name;
  const crossBankOf = (rule) => (rule?.cross_sale_bank_id ? String(rule.cross_sale_bank_id).toLowerCase() : null);
  const applications = [];
  const { plan } = result;
  const firstPriority = result.banks.find((b) => b.priority === 1);
  const ratesOf = (rule) => rule.card_categories.map((c) => ({ category: c.category, rate: Number(c.incentive_rate || 0) }));
  // What reaching this bank's target unlocks
  const crossSalesOf = (bank) => {
    if (plan) return bank === firstPriority ? plan.cross_sales.map((c) => ({ bank_name: c.bank_name, rates: ratesOf(c) })) : [];
    const crossBank = bank.mode === 'DESIGNATION' ? crossBankOf(bank.rule) : null;
    return result.crossTargets.includes(crossBank) ? [{ bank_name: nameOf(crossBank), rates: [{ category: null, rate: Number(bank.rule.cross_sale_incentive_rate || 0) }] }] : [];
  };
  const unlockedBy = (bank) => {
    if (bank.mode !== 'CROSS_SALE') return [];
    if (plan) return firstPriority ? [{ bank_name: nameOf(firstPriority.bankId), rate: null, unlocked: firstPriority.achieved }] : [];
    return result.banks.filter((b) => b.mode === 'DESIGNATION' && crossBankOf(b.rule) === bank.bankId)
      .map((b) => ({ bank_name: nameOf(b.bankId), rate: Number(b.rule.cross_sale_incentive_rate || 0), unlocked: b.achieved }));
  };
  const breakdown = result.banks.map((bank) => {
    const { rule, mode } = bank;
    const lineByApp = new Map(bank.lines.map((l) => [String(l.card.id), l]));
    const paidByApp = new Map();
    let earned = 0;
    let released = 0;
    for (const app of bank.apps) {
      const line = lineByApp.get(String(app.id));
      const isReleased = !bank.team && incentiveRules.isReleasedTxStatus(app.tx_status);
      // Released but not paid yet: month end still corrects it to the calculated amount
      const amount = isReleased && app.tx_final ? Number(app.tx_amount || 0) : (line?.amount || 0);
      paidByApp.set(String(app.id), amount);
      earned += amount;
      if (isReleased) released += amount;
      const { card_sources, owner_employee_id, eligible, tx_final, incentive_date, ...visible } = app;
      applications.push({
        ...visible, card_approved: incentiveRules.isApprovedStatus(app.status), dump_approved: false,
        approval_sequence: line?.sequence || null, bank_target: bank.target, card_category: line?.category || null,
        category_matched: line ? line.matched : null, tx_amount: amount
      });
    }
    if (bank.team) {
      const team = teamRowsOf(bank.bankId);
      earned = Math.max(bank.gross, team.paid);
      released = Math.min(earned, team.rows.filter((t) => incentiveRules.isReleasedTxStatus(t.status)).reduce((total, t) => total + t.amount, 0));
    }
    const perCard = mode === 'CROSS_SALE' ? (rule ? Math.max(...ratesOf(rule).map((r) => r.rate)) : bank.rate)
      : mode === 'NO_RULE' ? 0
        : calc.slabsOf(rule).length ? calc.slabRate(rule, Math.max(1, bank.count - bank.target)) : calc.categoryRate(rule, calc.priorityCategory(rule));
    const amountOf = (line) => paidByApp.get(String(line.card.id)) ?? line.amount;
    const salaryBased = rule?.target_type === 'SALARY_BASED';
    return {
      mode, in_plan: !!plan, priority_order: bank.priority || null, shortfall_count: bank.ineligible ? 0 : Math.max(0, bank.target - bank.count),
      salary_working: salaryBased && !bank.ineligible ? { monthly_gross: result.monthlyGross, divisor: Number(rule.salary_divisor || 1000) } : null,
      ...describeRates(bank, amountOf),
      // A final amount stays as it was paid, also when the cards changed afterwards
      amount_is_final: money(bank.lines.reduce((total, line) => total + amountOf(line), 0)) !== money(earned),
      cross_sales: crossSalesOf(bank), unlocked_by: unlockedBy(bank),
      bank_id: bank.bankId, bank_name: bankById.get(bank.bankId)?.name, bank_logo_url: bankById.get(bank.bankId)?.logo_url || null,
      is_department: mode !== 'CROSS_SALE',
      rule_source: mode === 'DESIGNATION' ? 'DESIGNATION_RULE' : null,
      target_type: rule?.target_type || null, incentive_ineligible: bank.ineligible,
      ineligible_reason: bank.ineligible ? 'No salary set' : null,
      target_count: bank.target, bonus_per_card: perCard, target_slabs: calc.slabsOf(rule),
      priority_category: mode === 'DESIGNATION' ? calc.priorityCategory(rule) : null, is_team: bank.team,
      total_apps: bank.apps.length,
      approved_cards_count: bank.apps.filter((a) => incentiveRules.isApprovedStatus(a.status)).length,
      app_file_yes_cards_count: bank.count, target_achieved: bank.achieved,
      direct_incentive_earned: mode === 'DESIGNATION' ? 0 : money(earned), department_bonus_earned: mode === 'DESIGNATION' ? money(earned) : 0,
      earned_incentive: money(earned), released_incentive: money(released), held_incentive: money(earned - released)
    };
  });
  const sum = (field) => money(breakdown.reduce((total, b) => total + b[field], 0));
  const deduction = money(recoveries.reduce((total, r) => total + r.amount, 0));
  const own = breakdown.filter((b) => b.is_department);
  return {
    role: result.role,
    plan_dates: planDates,
    plan_description: result.plan?.description || null,
    payroll_status: payroll.status,
    // FINAL: recoveries are calculated. CALCULATING: the month is over, but not calculated yet.
    month_status: !ended ? 'RUNNING' : payroll.settled ? 'FINAL' : 'CALCULATING',
    summary: {
      total_approved_cards: sum('approved_cards_count'), direct_incentive_earned: sum('direct_incentive_earned'),
      department_bonus_earned: sum('department_bonus_earned'), total_incentive_earned: sum('earned_incentive'),
      total_incentive_released: sum('released_incentive'), total_incentive_held: sum('held_incentive'),
      hierarchy_deduction: deduction, net_incentive: money(sum('earned_incentive') - deduction),
      department_banks_count: own.length, targets_achieved_count: own.filter((b) => b.target_achieved).length,
      paid_through_salary: true
    },
    // The salary that pays what is released from now on: a later one once this month's salary is approved
    salary_month: payroll.open_month,
    carried_out: carryRows.filter((r) => r.incentive_month === monthKey(year, month)),
    carried_in: carryRows.filter((r) => r.salary_month === monthKey(year, month)),
    // A plan keeps its own order: main products by priority, cross-sale, then assigned banks outside the plan
    bank_breakdown: breakdown.map((bank, index) => ({ bank, rank: !plan ? 0 : bank.priority_order || (bank.mode === 'CROSS_SALE' ? 100 + index : 1000) }))
      .sort((a, b) => a.rank - b.rank || String(a.bank.bank_name).localeCompare(String(b.bank.bank_name))).map(({ bank }) => bank),
    recoveries,
    applications: applications.sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
  };
};

/** What an application is worth to its employee, and why it is worth nothing. */
const cardReason = (app) => {
  if (app.dump_bucket === 'rejected' || /reject|declin|cancel/i.test(app.status || '')) return 'Application rejected';
  if (!incentiveRules.isApprovedStatus(app.status)) return 'Not approved yet';
  return incentiveRules.isAppFileYes(app.app_file_generated) ? null : 'App File not generated';
};
const lineReason = (result, bank, line, applicationId) => {
  if (result.plan && (!bank || bank.mode === 'NO_RULE')) return NOT_IN_PLAN_REASON;
  if (!bank) return result.role ? 'Bank not assigned' : NO_RULE_REASON;
  if (bank.mode === 'NO_RULE') return NO_RULE_REASON;
  if (bank.apps.find((a) => String(a.id) === String(applicationId))?.outside_plan_dates) return OUTSIDE_DATES_REASON;
  if (result.absconded) return 'Not eligible';
  if (bank.ineligible) return 'No salary set';
  if (!bank.achieved) return bank.mode === 'CROSS_SALE' ? 'Cross-sale locked' : `Target not reached: ${bank.count} of ${bank.target}`;
  return line && bank.mode === 'DESIGNATION' && line.sequence <= bank.target ? 'Counts towards target' : 'No rate for this card';
};
const payState = (tx) => {
  const status = String(tx?.status || '').toUpperCase();
  if (tx?.wallet_ledger_id || ['PAID', 'COMPLETED'].includes(status)) return 'PAID';
  if (incentiveRules.isReleasedTxStatus(status)) return 'RELEASED';
  return ['HOLD', 'ON_HOLD', 'HELD'].includes(status) ? 'HOLD' : 'PENDING';
};

/** One person's month, with everything needed to price single applications. */
const loadMonthForApplications = async (employeeId, key) => {
  const [year, month] = key.split('-').map(Number);
  const result = await calculateEmployeeMonth(employeeId, year, month);
  const teamRowsOf = await loadTeamRows(result.linkedIds, await payrollProfile(result.linkedIds, year, month, query), result.start, query);
  return { result, teamRowsOf };
};

/** The team row that contains a card: rows are filled with the cards in order, so late cards belong to the later row. */
const teamRowOfCard = (bank, line, rows) => {
  let upTo = 0;
  for (const other of bank.lines) {
    upTo += other.amount;
    if (other === line) break;
  }
  let filled = 0;
  return rows.find((row) => { filled += row.amount; return upTo <= filled + 0.001; });
};

/**
 * The incentive of single applications, for the application lists. Read only.
 * From go-live it is calculated like the report and the salary; earlier months show what was stored.
 * A TL / Manager / Senior Manager sees the share of the own card in the bank's team incentive.
 * @param {{ viewerUserId?: string }} options viewerUserId: only this person's own applications have an amount
 * @returns {Promise<Map<string, { is_employee_application, commission_released, employee_incentive, employee_incentive_status, employee_incentive_reason }>>}
 */
const getApplicationIncentives = async (applicationIds, { viewerUserId = null } = {}) => {
  const out = new Map();
  if (!applicationIds.length || !(await isReady())) return out;
  const { rows: apps } = await query(`
    SELECT app.id, app.status::text AS status, app.app_file_generated, app.employee_id, owner.id AS owner_id,
      COALESCE(p.bank_id, app.bank_id) AS bank_id, COALESCE(r.j->>'commission_released', 'false') = 'true' AS commission_released,
      ${incentiveRules.DUMP_BUCKET_SQL} AS dump_bucket,
      TO_CHAR((${incentiveRules.INCENTIVE_MONTH_TS_SQL}) AT TIME ZONE '${incentiveRules.IST}', 'YYYY-MM') AS month,
      it.id AS tx_id, it.amount::float AS tx_amount, it.status::text AS tx_status, it.wallet_ledger_id, it.hold_reason,
      COALESCE(${txLocked('it')}, false) AS tx_final
    FROM applications app
    LEFT JOIN products p ON p.id = app.product_id
    LEFT JOIN physical_application_details pd ON pd.application_id = app.id
    CROSS JOIN LATERAL (SELECT to_jsonb(app) AS j, to_jsonb(pd) AS pj) r
    LEFT JOIN LATERAL (
      -- Same owner as the stored incentive: the application's employee, else the employee who submitted it
      SELECT e.id FROM employees e
      WHERE CASE WHEN app.employee_id IS NOT NULL THEN e.id = app.employee_id ELSE e.user_id = app.submitted_by OR e.id = app.submitted_by END
      LIMIT 1
    ) owner ON true
    LEFT JOIN employee_incentive_transactions it ON it.application_id = app.id
    WHERE app.id = ANY($1::uuid[])
  `, [applicationIds]);

  let own = null;
  if (viewerUserId) {
    const { rows } = await query(`SELECT id FROM employees WHERE user_id = $1`, [viewerUserId]);
    own = new Set((await Promise.all(rows.map((r) => incentiveRules.resolveLinkedIncentiveEmployeeIds(r.id)))).flat().map(String));
  }

  const waiting = new Map();
  for (const app of apps) {
    const isEmployee = !!(app.employee_id || app.owner_id);
    const set = (amount, status, reason) => out.set(String(app.id), {
      is_employee_application: isEmployee, commission_released: app.commission_released,
      employee_incentive: money(amount), employee_incentive_status: amount > 0 ? status : null, employee_incentive_reason: amount > 0 ? null : reason
    });
    const tx = app.tx_id ? { status: app.tx_status, wallet_ledger_id: app.wallet_ledger_id } : null;
    if (own && !own.has(String(app.owner_id))) { set(0, null, 'Belongs to the sourcing employee'); continue; }
    if (!isEmployee) {
      out.set(String(app.id), { is_employee_application: false, commission_released: app.commission_released });
      continue;
    }
    if (tx && app.tx_final) { set(app.tx_amount, payState(tx), 'No incentive earned'); continue; }
    if (!isGoLiveMonth(app.month)) {
      const counts = incentiveRules.isCardApproved(app);
      const held = payState(tx) === 'HOLD' && app.hold_reason === 'App File Pending';
      if (tx && counts && !held) set(app.tx_amount, payState(tx), 'No incentive earned');
      else set(0, null, (counts && !held ? null : cardReason(app)) || 'No incentive earned');
      continue;
    }
    const reason = cardReason(app);
    if (reason || !app.owner_id) { set(0, null, reason || 'Employee record not found'); continue; }
    const key = `${app.owner_id}|${app.month}`;
    waiting.set(key, [...(waiting.get(key) || []), { app, tx, set }]);
  }

  const queue = [...waiting];
  const work = async () => {
    while (queue.length) {
      const [key, items] = queue.shift();
      const { result, teamRowsOf } = await loadMonthForApplications(...key.split('|'));
      for (const { app, tx, set } of items) {
        const bank = result.banks.find((b) => b.bankId === String(app.bank_id).toLowerCase());
        const line = bank?.lines.find((l) => String(l.card.id) === String(app.id));
        const stored = bank?.team ? line && teamRowOfCard(bank, line, teamRowsOf(bank.bankId).rows) : tx;
        set(line?.amount || 0, payState(stored), lineReason(result, bank, line, app.id));
      }
    }
  };
  await Promise.all(Array.from({ length: ESTIMATE_PARALLEL }, work));
  return out;
};

module.exports = {
  isReady, requireReady, payrollLocked, openSalaryMonth, lockSalary, calculateEmployeeMonth, syncApplicationMonth, settleIncentiveMonth, ensureIncentiveMonthSettled, settlePreviousMonth,
  markMonthsForSettlement, refreshPendingPayrolls, getSalaryIncentive, getMonthlyReport, getRecoveryEstimate,
  getApplicationIncentives, PLAN_ITEMS_SQL, PLAN_IS_LIVE_SQL, loadDesignationRules
};
