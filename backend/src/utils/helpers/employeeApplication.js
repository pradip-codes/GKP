/**
 * An application sourced by an employee earns an employee incentive, never a partner commission as well.
 * Its employee is applications.employee_id, else the employee who submitted it (same owner as the stored incentive).
 */
const { query } = require('../../config/database');

/** SQL condition for the `applications` row with the given alias. */
const employeeApplicationSql = (alias) => `(${alias}.employee_id IS NOT NULL OR EXISTS (
  SELECT 1 FROM employees owner_emp WHERE owner_emp.user_id = ${alias}.submitted_by OR owner_emp.id = ${alias}.submitted_by))`;

/** `app`: a row of applications with at least employee_id and submitted_by. */
const isEmployeeApplication = async (app, db = query) => {
  if (!app) return false;
  if (app.employee_id) return true;
  if (!app.submitted_by) return false;
  const { rows } = await db(`SELECT 1 FROM employees WHERE user_id = $1 OR id = $1 LIMIT 1`, [app.submitted_by]);
  return rows.length > 0;
};

const NO_COMMISSION_MESSAGE = 'This application belongs to an employee. It earns an incentive (Employee Incentives), so a commission cannot be added, changed or released.';

// Statuses of a paid partner commission. An employee's card would stop counting for the incentive.
const COMMISSION_STATUSES = ['commission_processing', 'commission_released', 'commission_received'];
const isCommissionStatus = (status) => COMMISSION_STATUSES.includes(String(status || '').trim().toLowerCase());

module.exports = { employeeApplicationSql, isEmployeeApplication, isCommissionStatus, NO_COMMISSION_MESSAGE };
