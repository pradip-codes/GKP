/**
 * The offered salary of an employee: which one is right, how it is split, and where its copies are saved.
 * One person can have two employee profiles, for example an automatic staff profile with a ₹0 salary next to the real one.
 * Payroll, My Salary, payslips and incentives all use the profile chosen here, so the salary is paid and shown once.
 */
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { PERSON_KEY_SQL, BRANCH_SQL } = require('./attendanceSql');

const digits = (column) => `REGEXP_REPLACE(COALESCE(${column}, ''), '[^0-9]', '', 'g')`;
/** SQL: the candidate `c` became the employee `e`. The linked candidate comes first, then the same code, then the same mobile. */
const CANDIDATE_MATCH_SQL = `(c.id = e.candidate_id OR c.reference_code = e.employee_id
    OR (LENGTH(${digits('e.mobile_number')}) >= 10 AND RIGHT(${digits('c.mobile_number')}, 10) = RIGHT(${digits('e.mobile_number')}, 10)))`;
const CANDIDATE_ORDER_SQL = `(c.id = e.candidate_id) DESC NULLS LAST, (c.reference_code = e.employee_id) DESC NULLS LAST, c.id`;

/** SQL: the salary offered to the candidate who became the employee `e`, or NULL. */
const CANDIDATE_SALARY_SQL = `(SELECT c.offered_salary FROM employee_candidates c WHERE c.offered_salary > 0 AND ${CANDIDATE_MATCH_SQL} ORDER BY ${CANDIDATE_ORDER_SQL} LIMIT 1)`;

/** SQL: the offered salary of the employee `e`, else the one from the selection as a candidate, else NULL. */
const OFFERED_SALARY_SQL = `(CASE WHEN e.offered_salary > 0 THEN e.offered_salary ELSE ${CANDIDATE_SALARY_SQL} END)`;

/** SQL: the profile `e` has an offered salary (own or as a candidate) or an active salary structure. */
const HAS_SALARY_SQL = `(COALESCE(e.offered_salary, 0) > 0 OR ${CANDIDATE_SALARY_SQL} IS NOT NULL OR EXISTS (SELECT 1 FROM employee_salary_structures s WHERE s.employee_id = e.id AND s.is_active))`;

/**
 * SQL ORDER BY for the profiles of one person (`e`, with `pr` = its payroll of the month), best first: a final payroll,
 * then active, then with an offered salary, then with any salary, then with a payroll, then with a login.
 */
const PROFILE_ORDER_SQL = `CASE WHEN UPPER(pr.status::text) IN ('APPROVED', 'PAID') THEN 0 ELSE 1 END,
    (COALESCE(e.employee_status::text, 'ACTIVE') = 'ACTIVE') DESC, (COALESCE(e.offered_salary, 0) > 0) DESC, ${HAS_SALARY_SQL} DESC, (pr.status IS NOT NULL) DESC, (e.user_id IS NOT NULL) DESC,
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

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Basic 50%, HRA 40% of Basic, Conveyance 10%, Other Allowance the rest. The parts always add up to the salary. */
const splitSalary = (salary) => {
  const basic = Math.round(salary * 0.50);
  const hra = Math.round(basic * 0.40);
  const conveyance = Math.round(salary * 0.10);
  return { basic, da: 0, hra, conveyance, medicalAllowance: 0, specialAllowance: 0, otherFixedAllowance: round2(salary - basic - hra - conveyance) };
};

const FIXED_EARNINGS = ['Basic Salary', 'Dearness Allowance', 'HRA', 'Conveyance Allowance', 'Medical Allowance', 'Special Allowance', 'Other Allowance'];
/** The monthly salary a saved payroll was calculated from: its fixed earnings, without incentives and overtime. */
const salaryOfPayroll = (record) => (Array.isArray(record?.earnings) && record.earnings.length
  ? round2(record.earnings.filter((e) => FIXED_EARNINGS.includes(e.label)).reduce((sum, e) => sum + Number(e.amount || 0), 0))
  : round2(record?.gross_earnings || 0));

/** A payroll that is not paid and was calculated from another salary than the offered one. A paid one is final. */
const isSalaryOutdated = (record, offeredSalary) => Boolean(record) && String(record.status || '').toUpperCase() !== 'PAID'
  && Number(offeredSalary) > 0 && Math.abs(salaryOfPayroll(record) - Number(offeredSalary)) >= 0.01;

/** The offered salary when the profile itself has none: from its candidate, or from another profile of the same person. 0: none. */
const findOfferedSalary = async (employeeId) => {
  const { resolveLinkedIncentiveEmployeeIds } = require('./employeeIncentiveRules');
  const { rows: [row] } = await query(`
    SELECT x.salary::float AS salary FROM (
      SELECT e.id, e.created_at, (COALESCE(e.offered_salary, 0) > 0) AS own, ${OFFERED_SALARY_SQL} AS salary FROM employees e WHERE e.id = ANY($2::uuid[])
    ) x WHERE x.salary > 0
    ORDER BY x.own DESC, (x.id = $1) DESC, x.created_at ASC NULLS LAST, x.id LIMIT 1
  `, [employeeId, await resolveLinkedIncentiveEmployeeIds(employeeId)]);
  return Number(row?.salary) || 0;
};

/** Saves the split of the salary as the active salary structure. db: a query function, inside a transaction where there is one. */
const saveSalaryStructure = async (db, employeeId, salary, createdBy = null) => {
  const s = splitSalary(salary);
  const parts = [s.basic, s.da, s.hra, s.conveyance, s.medicalAllowance, s.specialAllowance, s.otherFixedAllowance];
  const { rows } = await db(`
    UPDATE employee_salary_structures
    SET basic = $2, da = $3, hra = $4, conveyance = $5, medical_allowance = $6, special_allowance = $7, other_fixed_allowance = $8, updated_at = NOW()
    WHERE employee_id = $1 AND is_active = true RETURNING id
  `, [employeeId, ...parts]);
  if (rows.length) return;
  await db(`
    INSERT INTO employee_salary_structures (employee_id, basic, da, hra, conveyance, medical_allowance, special_allowance, other_fixed_allowance, effective_from, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_DATE, $9)
  `, [employeeId, ...parts, createdBy]);
};

/** Saves the offered salary on the joining form and on the candidate, so no old copy is shown anywhere. */
const saveSalaryCopies = async (db, employeeId, salary, annualCtc = null) => {
  const params = [employeeId, salary, annualCtc || Math.round(salary * 12)];
  await db(`UPDATE employee_joining_details SET offered_salary = $2, annual_ctc = $3, updated_at = NOW() WHERE employee_id = $1`, params);
  await db(`
    UPDATE employee_candidates SET offered_salary = $2, annual_ctc = $3, updated_at = NOW()
    WHERE id = (SELECT c.id FROM employee_candidates c JOIN employees e ON e.id = $1 WHERE ${CANDIDATE_MATCH_SQL} ORDER BY ${CANDIDATE_ORDER_SQL} LIMIT 1)
  `, params);
};

/**
 * Employees without an offered salary get the one from their selection as a candidate. A salary that is set is never changed.
 * employeeIds null: everyone. Never throws: payroll reads the candidate's salary also when this fails.
 */
const backfillOfferedSalaries = async (employeeIds = null) => {
  try {
    await ensureSalaryCtcColumns();
    const { rows } = await query(`
      UPDATE employees t SET offered_salary = x.salary, annual_ctc = ROUND(x.salary * 12), updated_at = NOW()
      FROM (
        SELECT e.id, ${CANDIDATE_SALARY_SQL} AS salary FROM employees e
        WHERE COALESCE(e.offered_salary, 0) <= 0 AND ($1::uuid[] IS NULL OR e.id = ANY($1::uuid[]))
      ) x
      WHERE t.id = x.id AND x.salary > 0 AND COALESCE(t.offered_salary, 0) <= 0
      RETURNING t.id, t.offered_salary::float AS salary
    `, [employeeIds]);
    for (const row of rows) await saveSalaryStructure(query, row.id, row.salary);
    if (rows.length) logger.info(`[SALARY] offered salary copied from the candidate for ${rows.length} employee(s)`);
    return rows.length;
  } catch (err) {
    logger.warn(`[SALARY] offered salaries were not copied from the candidates: ${err.message}`);
    return 0;
  }
};

module.exports = {
  PAYROLL_TARGETS_SQL, OFFERED_SALARY_SQL, CANDIDATE_SALARY_SQL, payrollProfile, ownProfileIds, ensureSalaryCtcColumns,
  splitSalary, salaryOfPayroll, isSalaryOutdated, findOfferedSalary, saveSalaryStructure, saveSalaryCopies, backfillOfferedSalaries
};
