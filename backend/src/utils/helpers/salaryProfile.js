/**
 * One person can have two employee profiles, for example an automatic staff profile with a ₹0 salary next to the real one.
 * Payroll, My Salary, payslips and incentives all use the profile chosen here, so the salary is paid and shown once.
 */
const { query } = require('../../config/database');
const { PERSON_KEY_SQL, BRANCH_SQL } = require('./attendanceSql');

/** SQL: the profile `e` has an offered salary or an active salary structure. */
const HAS_SALARY_SQL = `(COALESCE(e.offered_salary, 0) > 0 OR EXISTS (SELECT 1 FROM employee_salary_structures s WHERE s.employee_id = e.id AND s.is_active))`;

/**
 * SQL ORDER BY for the profiles of one person (`e`, with `pr` = its payroll of the month), best first: a final payroll,
 * then active, then with a salary, then with a payroll, then with a login.
 */
const PROFILE_ORDER_SQL = `CASE WHEN UPPER(pr.status::text) IN ('APPROVED', 'PAID') THEN 0 ELSE 1 END,
    (COALESCE(e.employee_status::text, 'ACTIVE') = 'ACTIVE') DESC, ${HAS_SALARY_SQL} DESC, (pr.status IS NOT NULL) DESC, (e.user_id IS NOT NULL) DESC,
    CASE WHEN e.employee_id ~ '^CAND' THEN 0 WHEN e.employee_id ~ '^EMP' THEN 1 ELSE 2 END, e.created_at ASC NULLS LAST, e.id ASC`;

/** SQL: active staff who can get a payroll for the month, one profile per person. $1 = year, $2 = month. */
const PAYROLL_TARGETS_SQL = `(
  SELECT DISTINCT ON (${PERSON_KEY_SQL}) ${PERSON_KEY_SQL} AS person, e.id, e.full_name, e.employee_id AS code, ${BRANCH_SQL} AS branch, pr.status, e.joining_date::date AS joined
  FROM employees e
  LEFT JOIN users u ON u.id = e.user_id
  LEFT JOIN payroll_records pr ON pr.employee_id = e.id AND pr.year = $1 AND pr.month = $2
  WHERE e.employee_status = 'ACTIVE'
  ORDER BY ${PERSON_KEY_SQL}, ${PROFILE_ORDER_SQL}
) x`;

/** Of the profiles of one person, the one that gets the salary of the month. */
const payrollProfile = async (ids, year, month, db = query) => {
  if (ids.length === 1) return ids[0];
  const { rows: [row] } = await db(`
    SELECT e.id FROM employees e
    LEFT JOIN payroll_records pr ON pr.employee_id = e.id AND pr.year = $2 AND pr.month = $3
    WHERE e.id = ANY($1::uuid[])
    ORDER BY ${PROFILE_ORDER_SQL}
    LIMIT 1
  `, [ids, year, month]);
  return String(row?.id || ids[0]);
};

/** Profiles a logged-in employee may see: the own one and linked ones without a login. Never one that belongs to another login. */
const ownProfileIds = async (employee) => {
  const { resolveLinkedIncentiveEmployeeIds } = require('./employeeIncentiveRules');
  const linked = await resolveLinkedIncentiveEmployeeIds(employee.id);
  if (linked.length < 2) return [employee.id];
  const { rows } = await query(`SELECT id FROM employees WHERE id = ANY($1::uuid[]) AND id <> $2 AND user_id IS NULL`, [linked, employee.id]);
  return [String(employee.id), ...rows.map((r) => String(r.id))];
};

let ctcColumns = null;
/** annual_ctc exists on the salary tables (safe to repeat, runs once per start). */
const ensureSalaryCtcColumns = () => {
  if (!ctcColumns) {
    ctcColumns = Promise.allSettled(['employees', 'employee_joining_details', 'employee_candidates']
      .map((table) => query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS annual_ctc NUMERIC`))).then(() => {});
  }
  return ctcColumns;
};

module.exports = { PAYROLL_TARGETS_SQL, payrollProfile, ownProfileIds, ensureSalaryCtcColumns };
