/**
 * What an employee had before a promotion: salary, designation and supervisors.
 * A promotion counts from the month of its effective date on, for the whole month. Payroll and incentives of the months
 * before keep the old values. A payroll that was approved before the promotion was approved keeps its salary too.
 */
const { query } = require('../../config/database');

let ready = false;
/** Checked first: a query on a missing table would abort the caller's transaction. */
const hasTable = async (db) => {
  if (!ready) {
    const { rows: [r] } = await db(`SELECT to_regclass('public.employee_promotions') IS NOT NULL AS ok`);
    ready = r?.ok === true;
  }
  return ready;
};

/** Approved promotions of the given profiles, oldest first. */
const loadPromotions = async (employeeIds, db = query) => {
  if (!employeeIds.length || !(await hasTable(db))) return [];
  const { rows } = await db(`
    SELECT employee_id, profile_ids, old_designation, old_hierarchy, old_salary::float AS old_salary, new_salary::float AS new_salary,
      TO_CHAR(effective_date, 'YYYY-MM') AS month, reviewed_at
    FROM employee_promotions
    WHERE status = 'APPROVED' AND (employee_id = ANY($1::uuid[]) OR profile_ids && $1::uuid[])
    ORDER BY effective_date, reviewed_at, id
  `, [employeeIds]);
  return rows;
};

const keyOf = ({ year, month }) => `${year}-${String(month).padStart(2, '0')}`;
const changesSalary = (p) => p.old_salary > 0 && p.new_salary > 0 && Math.abs(p.new_salary - p.old_salary) >= 0.01;

/** The salary before a promotion that does not count for this payroll yet, or null: the current salary is right. */
const salaryBefore = (promotions, record) => {
  const approvedAt = String(record.status || '').toUpperCase() === 'APPROVED' && record.approved_at ? new Date(record.approved_at) : null;
  const later = promotions.find((p) => changesSalary(p) && (p.month > keyOf(record) || (approvedAt && approvedAt <= new Date(p.reviewed_at))));
  return later ? later.old_salary : null;
};

/** Designation, supervisors and salary (or null) before the first promotion after the month 'YYYY-MM'. Null: nothing changed since. */
const profileBefore = async (employeeIds, monthKey, db = query) => {
  const promotions = (await loadPromotions(employeeIds, db)).filter((p) => p.month > monthKey);
  if (!promotions.length) return null;
  const [year, month] = monthKey.split('-').map(Number);
  return { designation: promotions[0].old_designation, hierarchy: promotions[0].old_hierarchy, salary: salaryBefore(promotions, { year, month }) };
};

/**
 * For lists of payrolls: a function (record, offeredSalary) → the salary that is right for that record.
 * A record needs employee_id, year, month, and status + approved_at when it can be approved.
 */
const salaryResolver = async (records) => {
  const promotions = await loadPromotions([...new Set(records.map((r) => r.employee_id))]);
  return (record, offeredSalary) => salaryBefore(
    promotions.filter((p) => p.employee_id === record.employee_id || (p.profile_ids || []).includes(record.employee_id)), record
  ) ?? offeredSalary;
};

module.exports = { profileBefore, salaryResolver };
