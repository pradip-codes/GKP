/**
 * Employee card-incentive rules — one place for the monthly incentive report
 * (employee.routes.js → getMonthlyIncentiveReportData), the dashboard bonus progress
 * (/employee/my-bonus-progress) and the stored incentive transactions
 * (crm/application.controller.js → syncEmployeeIncentiveLifecycle).
 *
 * Rules:
 *  - Only the employee's ASSIGNED banks earn card incentives. Assigned banks =
 *    employee_bank_assignments rows of every linked employee row, plus the bank named by
 *    the department ("Sales - <Bank>", see departmentBank.js).
 *  - Employee = every non-terminated employee row linked to the same person (same user,
 *    employee code, mobile or email), like resolveLinkedEmployeeIds.
 *  - Bank Dump decision first (same precedence as crm/employee-performance.controller.js):
 *    approved → approved and earning card; declined / rejected → never a card.
 *    SBI "APPL File Generated" is an approved decision, "Final Decline" a declined one.
 *    No decision or in process → approved card when status 'approved', earning when
 *    status 'approved' AND App File Generated = Yes.
 *  - Assigned bank with an active rule: cards 1..target earn ₹0, every card above the target
 *    earns the rule's per-card rate, i.e. max(0, eligible - target) × rate.
 *    Rule = active shared bank rule (bank_incentive_rules; SALARY_BASED target =
 *    floor(monthly gross / divisor); with no salary (offered salary or salary structure) the employee is not
 *    eligible and earns ₹0 for that bank), else the employee's own legacy rule (employee_bonus_rules).
 *  - Assigned bank without any rule: each eligible card earns the product incentive
 *    (employee product link amount, else the product commission).
 *  - Bank = COALESCE(products.bank_id, applications.bank_id).
 *  - Cards are numbered in application creation order within the IST month of
 *    COALESCE(approved_at, final_decision_date, submission_date, created_at).
 *
 * Read-only: salary structures and payroll are only read here, never written.
 */
const { query } = require('../../config/database');
const { matchBankIdsByDepartment } = require('./departmentBank');
const { OFFERED_SALARY_SQL, CANDIDATE_SALARY_SQL } = require('./salaryProfile');
const { profileBefore } = require('./promotionHistory');

const RELEASED_TX_STATUSES = ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'];
const IST = 'Asia/Kolkata';

const isApprovedStatus = (status) => String(status || '').trim().toLowerCase() === 'approved';
const isAppFileYes = (value) => String(value || '').trim().toLowerCase() === 'yes';
const isIncentiveEligible = (status, appFile) => isApprovedStatus(status) && isAppFileYes(appFile);
const isReleasedTxStatus = (status) => RELEASED_TX_STATUSES.includes(String(status || '').trim().toUpperCase());

// Bank Dump decision first (same precedence as the Employee Dashboard): an approved decision
// counts and earns, a declined / rejected decision never does (whatever the internal status);
// with no decision or an in-process one the internal status decides.
/** Card counted as approved. Row from EMPLOYEE_MONTH_APPS_SQL. */
const isCardApproved = (app) => {
  if (app?.dump_bucket === 'approved') return true;
  if (app?.dump_bucket === 'rejected') return false;
  return isApprovedStatus(app?.status);
};
/** Card earns: dump approved, else (no / in-process decision) status 'approved' with App File Generated = Yes. */
const isCardEligible = (app, appFileOverride) => {
  if (app?.dump_bucket === 'approved') return true;
  if (app?.dump_bucket === 'rejected') return false;
  const appFile = appFileOverride !== undefined && appFileOverride !== null ? appFileOverride : app?.app_file_generated;
  return isApprovedStatus(app?.status) && isAppFileYes(appFile);
};

// ── SQL fragments over `r.j` = to_jsonb(applications row) and `r.pj` = to_jsonb(physical details row) ──
// (to_jsonb keeps the query valid where a dump column has not been created yet.)

// Lower-cased, "_" / "-" / repeated spaces → one space, trimmed; placeholders become NULL.
// Same as crm/employee-performance.controller.js.
const meaningful = (expr) => `(CASE
    WHEN LOWER(TRIM(REGEXP_REPLACE(COALESCE(${expr}, ''), '[_\\s-]+', ' ', 'g'))) IN ('', 'none', 'na', 'n/a', 'null', 'nil') THEN NULL
    ELSE LOWER(TRIM(REGEXP_REPLACE(COALESCE(${expr}, ''), '[_\\s-]+', ' ', 'g')))
  END)`;

// SBI APPLICATION_STATUS "APPL File Generated" = approved by the bank, also while the form still says
// in process; an explicit decline in either final_status wins. Only the SBI dump writes this column.
const SBI_APPROVED_SQL = `(COALESCE(${meaningful("r.j->>'bank_application_status'")}, '') = 'appl file generated'
    AND CONCAT_WS(' | ', ${meaningful("r.j->>'final_status'")}, ${meaningful("r.pj->>'final_status'")}) !~ '(declin|reject|cancel|not approv)')`;

// Bank dump decision first: an SBI approval, applications.final_status, then the physical form's final_status,
// then the Axis raw FINAL STATUS text, then the SBI APPLICATION_STATUS only when it is a decline.
const DUMP_DECISION_SQL = `COALESCE(
    CASE WHEN ${SBI_APPROVED_SQL} THEN 'approved' END,
    ${meaningful("r.j->>'final_status'")},
    ${meaningful("r.pj->>'final_status'")},
    ${meaningful("r.j->>'bank_final_status'")},
    CASE WHEN ${meaningful("r.j->>'bank_application_status'")} ~ '(declin|reject)'
      THEN ${meaningful("r.j->>'bank_application_status'")} END
  )`;

// 'approved' | 'rejected' | 'pending' | NULL (no dump decision). Rejection is checked first,
// exactly like the Employee Dashboard's final status group.
const DUMP_BUCKET_SQL = `(CASE
    WHEN ${DUMP_DECISION_SQL} IS NULL THEN NULL
    WHEN ${DUMP_DECISION_SQL} ~ '(declin|reject|cancel|technical error|not approv)' THEN 'rejected'
    WHEN ${DUMP_DECISION_SQL} ~ '(approv|sanction|disburs|card delivered)' THEN 'approved'
    ELSE 'pending'
  END)`;

// ISO-looking text → timestamptz, anything else → NULL (never a cast error).
const safeTs = (expr) => `(CASE WHEN (${expr}) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN (${expr})::timestamptz END)`;

/** The instant that places an application in an incentive month (compare in IST). Needs `app` and `r`. */
const INCENTIVE_MONTH_TS_SQL = `COALESCE(
    app.approved_at,
    ${safeTs("r.j->>'final_decision_date'")},
    ${safeTs("r.j->>'submission_date'")},
    app.created_at
  )`;

/**
 * Every non-terminated employee row of the same person as `employeeId` (same user,
 * employee code, 10-digit mobile or email — the criteria of resolveLinkedEmployeeIds),
 * `employeeId` first. An automatic staff profile can hold a placeholder instead of the mobile and email
 * (they are unique, and the real profile has them): then the mobile and email of its login count.
 * Two different mobiles are two people, even with the same email.
 */
async function resolveLinkedIncentiveEmployeeIds(employeeId, db = query) {
  if (!employeeId) return [];
  const { rows } = await db(`
    WITH people AS (
      SELECT e.id, e.user_id, e.employee_status,
             NULLIF(TRIM(COALESCE(e.employee_id, '')), '') AS code,
             RIGHT(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
               THEN REGEXP_REPLACE(e.mobile_number, '[^0-9]', '', 'g')
               ELSE REGEXP_REPLACE(COALESCE(u.mobile, ''), '[^0-9]', '', 'g') END, 10) AS mobile10,
             ARRAY_REMOVE(ARRAY[NULLIF(LOWER(TRIM(e.email_id::text)), ''), NULLIF(LOWER(TRIM(u.email::text)), '')], NULL) AS emails
      FROM employees e LEFT JOIN users u ON u.id = e.user_id
    ), me AS (SELECT * FROM people WHERE id = $1)
    SELECT e.id
    FROM people e, me
    WHERE e.id = me.id
       OR (COALESCE(e.employee_status::text, 'ACTIVE') <> 'TERMINATED' AND (
            (me.user_id IS NOT NULL AND e.user_id = me.user_id)
         OR (me.code IS NOT NULL AND e.code = me.code)
         OR (LENGTH(me.mobile10) = 10 AND e.mobile10 = me.mobile10)
         OR (e.emails && me.emails AND (LENGTH(e.mobile10) < 10 OR LENGTH(me.mobile10) < 10 OR e.mobile10 = me.mobile10))
       ))
    ORDER BY (e.id = me.id) DESC
  `, [employeeId]);
  const ids = rows.map((r) => String(r.id));
  return ids.length ? ids : [String(employeeId)];
}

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
 * Assigned banks = explicit employee_bank_assignments of every linked employee row, plus
 * the department's bank ("Sales - <Bank>"); explicit assignments are never removed.
 * @returns {{ assignedBankIds: Set<string>, departmentBankIds: Set<string>, linkedEmployeeIds: string[],
 *             monthlyGross: number, ruleByBank: Object<string, object> }}
 */
async function loadEmployeeIncentiveRules(employeeId, startDateStr, endDateStr, db = query) {
  const linkedEmployeeIds = await resolveLinkedIncentiveEmployeeIds(employeeId, db);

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
    ? await db(`SELECT bank_id FROM employee_bank_assignments WHERE employee_id = ANY($1::uuid[])`, [linkedEmployeeIds])
    : await empty();
  const assignedBankIds = new Set(assignRes.rows.map((r) => String(r.bank_id).toLowerCase()));

  // Department "Sales - <Bank>" (employee row first, else the user's department) adds its bank.
  const { rows: [deptRow] } = await db(`
    SELECT COALESCE(NULLIF(TRIM(e.department), ''), NULLIF(TRIM(to_jsonb(u)->>'department'), ''), '') AS department
    FROM employees e
    LEFT JOIN users u ON u.id = e.user_id
    WHERE e.id = $1
  `, [employeeId]);
  const departmentBankIds = new Set(await matchBankIdsByDepartment(deptRow?.department, db));
  departmentBankIds.forEach((id) => assignedBankIds.add(id));

  // Monthly salary, same source as payroll (resolveSalaryStructure): the offered salary, else the one as a candidate, else the
  // active salary structure. For each, the employee's own row first, else a linked row's. Read only.
  const structureGross = !tables?.has_salary ? '0' : `COALESCE((
      SELECT COALESCE(s.basic, 0) + COALESCE(s.da, 0) + COALESCE(s.hra, 0) + COALESCE(s.conveyance, 0) +
        COALESCE(s.medical_allowance, 0) + COALESCE(s.special_allowance, 0) + COALESCE(s.other_fixed_allowance, 0)
      FROM employee_salary_structures s WHERE s.employee_id = e.id AND s.is_active = true
      ORDER BY s.effective_from DESC LIMIT 1), 0)`;
  const salaryRes = await db(`
    SELECT monthly_gross FROM (
      SELECT e.id, CASE WHEN e.offered_salary > 0 THEN 0 WHEN ${CANDIDATE_SALARY_SQL} > 0 THEN 1 ELSE 2 END AS source,
        COALESCE(${OFFERED_SALARY_SQL}, ${structureGross}) AS monthly_gross
      FROM employees e WHERE e.id = ANY($2::uuid[])
    ) x
    WHERE monthly_gross > 0
    ORDER BY source, (id = $1) DESC, id
    LIMIT 1
  `, [employeeId, linkedEmployeeIds]);
  // Months before a promotion keep the salary from before it
  const before = await profileBefore(linkedEmployeeIds, String(startDateStr).slice(0, 7), db);
  const monthlyGross = Number(before?.salary || salaryRes.rows[0]?.monthly_gross || 0);

  const ruleByBank = {};
  const result = { assignedBankIds, departmentBankIds, linkedEmployeeIds, monthlyGross, ruleByBank };
  if (assignedBankIds.size === 0) return result;

  // Shared bank-wise rules (Super Admin), latest effective rule first.
  const bankRulesRes = !tables?.has_bank_rules ? await empty() : await db(`
    SELECT * FROM bank_incentive_rules
    WHERE status = 'ACTIVE' AND effective_from <= $1::date AND effective_to >= $2::date
    ORDER BY effective_from DESC
  `, [endDateStr, startDateStr]);
  bankRulesRes.rows.forEach((rule) => {
    const bankId = String(rule.bank_id).toLowerCase();
    if (!assignedBankIds.has(bankId) || ruleByBank[bankId]) return;
    const isSalaryBased = String(rule.target_type || '').toUpperCase() === 'SALARY_BASED';
    // Salary-based rule without a salary: not eligible (₹0), never target 0.
    const salaryMissing = isSalaryBased && !(monthlyGross > 0);
    ruleByBank[bankId] = {
      ineligible: salaryMissing,
      ineligible_reason: salaryMissing ? 'No salary set' : null,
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
    WHERE employee_id = ANY($1::uuid[]) AND status = 'ACTIVE' AND start_date <= $2::date AND end_date >= $3::date
    ORDER BY start_date DESC
  `, [linkedEmployeeIds, endDateStr, startDateStr]);
  legacyRes.rows.forEach((rule) => {
    const bankId = String(rule.bank_id).toLowerCase();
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

  return result;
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

/**
 * SQL: one employee's applications for one or more banks in an IST month, oldest first.
 * Used by both the Monthly Incentive Report and syncEmployeeIncentiveLifecycle, so the
 * screen and the stored transactions always see the same cards.
 * $1 linked employee ids (uuid[]), $2 bank ids (uuid[]), $3 first day, $4 last day ('YYYY-MM-DD').
 */
const buildMonthAppsSql = (extraColumns = '') => `
  SELECT
    app.id, app.app_number, app.status, app.app_file_generated, app.approved_at, app.created_at,
    app.customer_mobile, app.product_id, p.name AS product_name,
    COALESCE(p.bank_id, app.bank_id) AS bank_id,
    b.name AS bank_name, b.logo_url AS bank_logo_url,
    COALESCE(NULLIF(app.customer_name, ''), c.full_name, 'Customer') AS customer_name,
    COALESCE(NULLIF(epl.incentive_amount, 0), p.commission_amount, p.commission_value, 0) AS product_incentive,
    ${DUMP_DECISION_SQL} AS dump_decision,
    ${DUMP_BUCKET_SQL} AS dump_bucket,
    it.amount AS tx_amount, it.status AS tx_status${extraColumns}
  FROM applications app
  LEFT JOIN products p ON p.id = app.product_id
  JOIN banks b ON b.id = COALESCE(p.bank_id, app.bank_id)
  LEFT JOIN physical_application_details pd ON pd.application_id = app.id
  CROSS JOIN LATERAL (SELECT to_jsonb(app) AS j, to_jsonb(pd) AS pj) r
  LEFT JOIN customers c ON c.id = app.customer_id
  LEFT JOIN LATERAL (
    SELECT incentive_amount FROM employee_product_links
    WHERE employee_id = ANY($1::uuid[]) AND product_id = app.product_id AND status = 'ACTIVE'
    ORDER BY (employee_id = ($1::uuid[])[1]) DESC
    LIMIT 1
  ) epl ON true
  LEFT JOIN employee_incentive_transactions it
    ON it.application_id = app.id AND it.employee_id = ANY($1::uuid[])
  WHERE (app.employee_id = ANY($1::uuid[])
         OR app.submitted_by IN (SELECT user_id FROM employees WHERE id = ANY($1::uuid[]) AND user_id IS NOT NULL))
    AND COALESCE(p.bank_id, app.bank_id) = ANY($2::uuid[])
    AND ${INCENTIVE_MONTH_TS_SQL} >= ($3::date)::timestamp AT TIME ZONE '${IST}'
    AND ${INCENTIVE_MONTH_TS_SQL} < (($4::date) + 1)::timestamp AT TIME ZONE '${IST}'
  ORDER BY app.created_at ASC, app.id ASC
`;
const EMPLOYEE_MONTH_APPS_SQL = buildMonthAppsSql();

module.exports = {
  RELEASED_TX_STATUSES,
  isApprovedStatus,
  isAppFileYes,
  isIncentiveEligible,
  isReleasedTxStatus,
  isCardApproved,
  isCardEligible,
  monthRange,
  resolveLinkedIncentiveEmployeeIds,
  loadEmployeeIncentiveRules,
  cardIncentive,
  IST,
  DUMP_DECISION_SQL,
  DUMP_BUCKET_SQL,
  INCENTIVE_MONTH_TS_SQL,
  EMPLOYEE_MONTH_APPS_SQL,
  buildMonthAppsSql
};
