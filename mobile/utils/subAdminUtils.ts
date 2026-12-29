/**
 * Utilities for the SUB_ADMIN role.
 * Mirrors frontend/src/utils/subAdminUtils.js.
 *
 * SUB_ADMIN mirrors SUPER_ADMIN across the app except:
 *   1. All export / download actions are blocked (client + backend 403)
 *   2. The 13 restricted sections below are hidden from navigation and
 *      redirected safely to /(app)/super-admin/overview on direct access.
 */

export const isSubAdminUser = (user: any): boolean => {
  if (!user) return false;
  const role = String(user?.role || '').toUpperCase();
  const actualRole = String(user?.actual_role || '').toUpperCase();
  return role === 'SUB_ADMIN' || actualRole === 'SUB_ADMIN' || user?.is_sub_admin === true;
};

/** True when the role behaves like Super Admin (SUPER_ADMIN or SUB_ADMIN). */
export const isSuperAdminPanelRole = (roleOrUser: any): boolean => {
  if (!roleOrUser) return false;
  if (typeof roleOrUser === 'string') {
    const r = roleOrUser.toUpperCase();
    return r === 'SUPER_ADMIN' || r === 'SUB_ADMIN';
  }
  const r = String(roleOrUser?.role || '').toUpperCase();
  return r === 'SUPER_ADMIN' || r === 'SUB_ADMIN' || isSubAdminUser(roleOrUser);
};

/** True when the user is allowed to see/use download & export actions. */
export const canExportData = (user: any): boolean => !isSubAdminUser(user);

/**
 * Mobile route pathnames hidden from SUB_ADMIN (13 restricted sections + aliases).
 */
export const SUB_ADMIN_BLOCKED_ROUTES = [
  // Bulk upload audit log (the server allows full Super Admin and Administrative Operator only)
  '/bulk-upload-audit',
  // 1. Admins / Manage Admins
  '/super-admin/dashboard',
  // 2. Payslip Requests (web blocks /super-admin/hr/payslip-requests & /hr/payslip-requests)
  '/super-admin/hr/payslip-requests',
  '/hr/payslip-requests',
  // 3. Working Hours
  '/super-admin/working-hours',
  // 4. Partners / Partner Management
  '/super-admin/partners',
  '/admin-partners',
  // 5. Wallet & Settlement
  '/super-admin/wallet',
  '/super-admin/recharges',
  '/admin-withdrawals',
  '/admin-service-desk',
  '/admin-recharges',
  '/wallet',
  // 6. Partner Commissions / Commission Rules
  '/super-admin/commissions',
  '/commission-rules',
  // 7. Employee Incentives
  '/super-admin/incentives',
  '/employee-incentives',
  // 8. View Messages
  '/view-messages',
  // 9. Bulk SMS
  '/bulk-sms-dashboard',
  // 10. WhatsApp Business
  '/whatsapp',
  // 11. Announcements Manager
  '/super-admin/announcements',
  // 12. Audit Logs
  '/super-admin/audit-logs',
  // 13. Reports
  '/super-admin/reports',
  '/reports',
];

/** Normalizes expo-router route or pathname and checks if blocked for SUB_ADMIN. */
export const isSubAdminBlockedRoute = (routeOrPath?: string | null): boolean => {
  const raw = String(routeOrPath || '')
    .split('?')[0]
    .replace(/^\/\(app\)/, '');
  if (!raw) return false;
  return SUB_ADMIN_BLOCKED_ROUTES.some((p) => raw === p || raw.startsWith(`${p}/`));
};

/** Safe helper to check whether a User role/designation is pure EMPLOYEE (not operator/admin). */
export const isPureEmployeeRole = (user: any): boolean => {
  if (!user) return false;
  const role = String(user?.role || '').toUpperCase();
  if (role !== 'EMPLOYEE') return false;
  const desg = String(user?.designation || '').toUpperCase().replace(/[_-]+/g, ' ').trim();
  const nonPureRe = /SUPER\s*ADMIN|SUB\s*ADMIN|OPERATIONAL\s*HEAD|OPERATIONS\s*HEAD|ADMINISTRATIVE\s*OPERATOR|ADMINISTRATIVE\s*SALES\s*EXECUTIVE|PAN\s*CHECKER|REMARK\s*OPERATOR|QD\s*OPERATOR|KYC\s*OPERATOR|FINAL\s*STATUS\s*OPERATOR|CARD\s*ACTIVATION|QUERABLE\s*OPERATOR|QUERYABLE\s*OPERATOR|PHYSICAL\s*CURABLE|DIGITAL\s*CURABLE|EMAIL\s*CURABLE|BACKEND/;
  return !nonPureRe.test(desg);
};

/** True if stage label corresponds to Stage 5 (Card Approval) or Stage 6 (Digital Card Issued). */
export const isLockedEmployeeStageLabel = (user: any, stageLabel = ''): boolean => {
  if (!isPureEmployeeRole(user)) return false;
  const norm = String(stageLabel || '').toLowerCase();
  return norm.includes('card approval') || norm.includes('digital card issued');
};
