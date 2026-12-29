/**
 * Who a staff account is, from users.role and designation (compared as whole titles, never as part of one).
 * Operators usually have role ADMIN plus a designation, so the role alone does not tell them apart from an admin.
 */
const normTitle = (v) => String(v || '').trim().toUpperCase().replace(/[_\s]+/g, ' ');

const SUPER_ROLES = ['SUPER ADMIN', 'SUPERADMIN', 'SUB ADMIN'];
// "Backend" and "Operator" are older names of the same panel (see AdminLayout and listApplications).
const ADMINISTRATIVE_OPERATOR_TITLES = ['ADMINISTRATIVE OPERATOR', 'OPERATOR', 'BACKEND', 'BACKEND OPERATION', 'BACKEND OPERATOR'];
const DECISION_TITLES = [...ADMINISTRATIVE_OPERATOR_TITLES, 'OPERATIONAL HEAD', 'OPERATIONS HEAD', 'FINAL STATUS OPERATOR'];
const SALES_EXEC_TITLES = ['ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE SALES OPERATOR'];
// These teams work on HDFC applications only.
const HDFC_ONLY_TITLES = [
  'KYC OPERATOR', 'CARD ACTIVATION', 'CARD ACTIVATION OPERATOR',
  'PHYSICAL CURABLE', 'PHYSICAL CURABLE OPERATOR', 'DIGITAL CURABLE', 'DIGITAL CURABLE OPERATOR', 'EMAIL CURABLE', 'EMAIL CURABLE OPERATOR'
];
const QUEUE_TITLES = [
  ...SALES_EXEC_TITLES, ...HDFC_ONLY_TITLES, 'PAN CHECKER', 'QD OPERATOR', 'QD CHECKER', 'REMARK OPERATOR',
  'QUERABLE OPERATOR', 'QUERYABLE OPERATOR'
];

const isSuperAdminUser = (user) => SUPER_ROLES.includes(normTitle(user?.role));

/** True when the user's role or designation is exactly one of these titles. */
const hasTitle = (user, titles) => titles.includes(normTitle(user?.role)) || titles.includes(normTitle(user?.designation));

/** Handles recharge and travel records: a Super Admin, or an admin without an operator or operational head title. */
const isDeskAdmin = (user) => isSuperAdminUser(user)
  || (normTitle(user?.role) === 'ADMIN' && !hasTitle(user, [...DECISION_TITLES, ...QUEUE_TITLES]));

const isAdministrativeOperator = (user) => !isSuperAdminUser(user) && hasTitle(user, ADMINISTRATIVE_OPERATOR_TITLES);

/**
 * What a user may do with an application's status:
 * 'super'    everything
 * 'decision' final decisions (approve / reject), but not the Super Admin statuses
 * 'queue'    operators who work on a queue: no final decision
 * 'own'      partners, team members and plain employees: their own applications only
 * 'none'     everyone else (for example HR)
 */
const getStatusAccessLevel = (user) => {
  if (isSuperAdminUser(user)) return 'super';
  const role = normTitle(user?.role);
  if (['PARTNER', 'TEAM MEMBER'].includes(role)) return 'own';
  if (hasTitle(user, QUEUE_TITLES)) return 'queue';
  if (role === 'ADMIN' || hasTitle(user, DECISION_TITLES)) return 'decision';
  return role === 'EMPLOYEE' ? 'own' : 'none';
};

module.exports = {
  normTitle, hasTitle, isSuperAdminUser, isDeskAdmin, isAdministrativeOperator, getStatusAccessLevel, SALES_EXEC_TITLES, HDFC_ONLY_TITLES
};
