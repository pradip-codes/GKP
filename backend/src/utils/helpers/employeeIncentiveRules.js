/**
 * Employee card-incentive rules — one place for the monthly incentive report
 * (employee.routes.js → getMonthlyIncentiveReportData), the dashboard bonus progress
 * (/employee/my-bonus-progress) and the stored incentive transactions
 * (crm/application.controller.js → syncEmployeeIncentiveLifecycle).
 *
 * Rules:
 *  - Only the employee's ASSIGNED banks (employee_bank_assignments) earn card incentives.
 *  - A card counts only when the application status is 'approved' AND App File Generated = Yes.
 *  - Assigned bank with an active rule: cards 1..target earn ₹0, every card above the target
 *    earns the rule's per-card rate, i.e. max(0, eligible - target) × rate.
 *    Rule = active shared bank rule (bank_incentive_rules; SALARY_BASED target =
 *    floor(monthly gross / divisor); with no active salary structure the employee is not
 *    eligible and earns ₹0 for that bank), else the employee's own legacy rule (employee_bonus_rules).
 *  - Assigned bank without any rule: each eligible card earns the product incentive
 *    (employee product link amount, else the product commission).
 *  - Cards are numbered in application creation order within the month
 *    (month = DATE(COALESCE(approved_at, updated_at, created_at))).
 *
 * Read-only: salary structures and payroll are only read here, never written.
 */
const { query } = require('../../config/database');

const RELEASED_TX_STATUSES = ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'];

const isApprovedStatus = (status) => String(status || '').trim().toLowerCase() === 'approved';
const isAppFileYes = (value) => String(value || '').trim().toLowerCase() === 'yes';
const isIncentiveEligible = (status, appFile) => isApprovedStatus(status) && isAppFileYes(appFile);
const isReleasedTxStatus = (status) => RELEASED_TX_STATUSES.includes(String(status || '').trim().toUpperCase());

/** First and last day ('YYYY-MM-DD') of a calendar month. */
const monthRange = (year, month) => {
  const y = parseInt(year, 10);
  const m = parseInt(month, 10);
  const lastDay = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, '0');
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(lastDay).padStart(2, '0')}` };
};

/**
 * Assigned banks, monthly gross and the incentive rule per ASSIGNED bank for a period.
 * Rules for banks the employee is not assigned to are ignored.
 * @returns {{ assignedBankIds: Set<string>, monthlyGross: number, ruleByBank: Object<string, object> }}
 */
async function loadEmployeeIncentiveRules(employeeId, startDateStr, endDateStr, db = query) {
  // Callers may run inside a transaction: a query on a missing table would abort it,
  // so check which tables exist first (to_regclass never throws).
  const { rows: [tables] } = await db(`
    SELECT
      to_regclass('public.employee_bank_assignments') IS NOT NULL AS has_assignments,
      to_regclass('public.employee_salary_structures') IS NOT NULL AS has_salary,
      to_regclass('public.bank_incentive_rules') IS NOT NULL AS has_bank_rules,
      to_regclass('public.employee_bonus_rules') IS NOT NULL AS has_legacy_rules
  `);
  const empty = () => Promise.resolve({ rows: [] });

  const assignRes = tables?.has_assignments
    ? await db(`SELECT bank_id FROM employee_bank_assignments WHERE employee_id = $1`, [employeeId])
    : await empty();
  const assignedBankIds = new Set(assignRes.rows.map((r) => String(r.bank_id)));

  // Active salary structure: same gross components as payroll (read only).
  const salaryRes = !tables?.has_salary ? await empty() : await db(`
    SELECT
      COALESCE(basic, 0) + COALESCE(da, 0) + COALESCE(hra, 0) + COALESCE(conveyance, 0) +
      COALESCE(medical_allowance, 0) + COALESCE(special_allowance, 0) + COALESCE(other_fixed_allowance, 0) AS monthly_gross
    FROM employee_salary_structures
    WHERE employee_id = $1 AND is_active = true
    ORDER BY effective_from DESC
    LIMIT 1
  `, [employeeId]);
  const monthlyGross = Number(salaryRes.rows[0]?.monthly_gross || 0);

  const ruleByBank = {};
  if (assignedBankIds.size === 0) return { assignedBankIds, monthlyGross, ruleByBank };

  // Shared bank-wise rules (Super Admin), latest effective rule first.
  const bankRulesRes = !tables?.has_bank_rules ? await empty() : await db(`
    SELECT * FROM bank_incentive_rules
    WHERE status = 'ACTIVE' AND effective_from <= $1::date AND effective_to >= $2::date
    ORDER BY effective_from DESC
  `, [endDateStr, startDateStr]);
  bankRulesRes.rows.forEach((rule) => {
    const bankId = String(rule.bank_id);
    if (!assignedBankIds.has(bankId) || ruleByBank[bankId]) return;
    const isSalaryBased = String(rule.target_type || '').toUpperCase() === 'SALARY_BASED';
    // Salary-based rule without an active salary structure: not eligible (₹0), never target 0.
    const salaryMissing = isSalaryBased && !(monthlyGross > 0);
    ruleByBank[bankId] = {
      ineligible: salaryMissing,
      ineligible_reason: salaryMissing ? 'No active salary structure' : null,
      source: 'BANK_RULE',
      rule_id: rule.id,
      target_type: isSalaryBased ? 'SALARY_BASED' : 'FIXED',
      salary_divisor: Number(rule.salary_divisor || 1000),
      target_count: isSalaryBased
        ? Math.floor(monthlyGross / Number(rule.salary_divisor || 1000))
        : Number(rule.fixed_target || 0),
      bonus_per_card: Number(rule.bonus_per_card || 0)
    };
  });

  // Legacy employee-specific rules: fallback for assigned banks without a shared rule.
  const legacyRes = !tables?.has_legacy_rules ? await empty() : await db(`
    SELECT * FROM employee_bonus_rules
    WHERE employee_id = $1 AND status = 'ACTIVE' AND start_date <= $2::date AND end_date >= $3::date
    ORDER BY start_date DESC
  `, [employeeId, endDateStr, startDateStr]);
  legacyRes.rows.forEach((rule) => {
    const bankId = String(rule.bank_id);
    if (!assignedBankIds.has(bankId) || ruleByBank[bankId]) return;
    ruleByBank[bankId] = {
      source: 'EMPLOYEE_RULE',
      rule_id: rule.id,
      target_type: 'FIXED',
      target_count: Number(rule.target_count || 0),
      bonus_per_card: Number(rule.bonus_per_card || 0),
      start_date: rule.start_date,
      end_date: rule.end_date
    };
  });

  return { assignedBankIds, monthlyGross, ruleByBank };
}

/**
 * Incentive for the n-th eligible card (1-based) of a bank in a month.
 * With a rule: ₹0 for cards 1..target, the rule rate for every card above it.
 * Without a rule: the product incentive.
 */
const cardIncentive = (rule, cardSeq, productIncentive) => {
  if (rule && rule.ineligible) return 0;
  if (rule) return cardSeq > Number(rule.target_count || 0) ? Number(rule.bonus_per_card || 0) : 0;
  return Number(productIncentive || 0);
};

/** SQL: one employee's applications for one or more banks in a period, oldest first. $1 employee, $2 bank ids, $3/$4 dates. */
const EMPLOYEE_MONTH_APPS_SQL = `
  SELECT
    app.id, app.app_number, app.status, app.app_file_generated, app.approved_at, app.created_at,
    app.product_id, p.bank_id,
    COALESCE(NULLIF(app.customer_name, ''), c.full_name, 'Customer') AS customer_name,
    COALESCE(NULLIF(epl.incentive_amount, 0), p.commission_amount, p.commission_value, 0) AS product_incentive
  FROM applications app
  JOIN products p ON p.id = app.product_id
  LEFT JOIN customers c ON c.id = app.customer_id
  LEFT JOIN LATERAL (
    SELECT incentive_amount FROM employee_product_links
    WHERE employee_id = $1 AND product_id = app.product_id AND status = 'ACTIVE'
    LIMIT 1
  ) epl ON true
  WHERE (app.employee_id = $1 OR app.submitted_by IN (SELECT user_id FROM employees WHERE id = $1))
    AND p.bank_id = ANY($2::uuid[])
    AND DATE(COALESCE(app.approved_at, app.updated_at, app.created_at)) >= $3::date
    AND DATE(COALESCE(app.approved_at, app.updated_at, app.created_at)) <= $4::date
  ORDER BY app.created_at ASC, app.id ASC
`;

module.exports = {
  RELEASED_TX_STATUSES,
  isApprovedStatus,
  isAppFileYes,
  isIncentiveEligible,
  isReleasedTxStatus,
  monthRange,
  loadEmployeeIncentiveRules,
  cardIncentive,
  EMPLOYEE_MONTH_APPS_SQL
};
