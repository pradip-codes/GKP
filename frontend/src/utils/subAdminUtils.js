/**
 * SUB_ADMIN role helpers.
 * SUB_ADMIN mirrors SUPER_ADMIN for every workflow EXCEPT all
 * download/export actions, which are hidden in the UI and blocked
 * by the backend (403 SUB_ADMIN_EXPORT_RESTRICTED).
 */
export const isSubAdminUser = (user) =>
  String(user?.role || '').toUpperCase() === 'SUB_ADMIN';

/** True when the user is allowed to see/use download & export actions. */
export const canExportData = (user) => !isSubAdminUser(user);

/**
 * Sections hidden from SUB_ADMIN entirely (sidebar + direct URL guard).
 * Covers the /super-admin/* panel paths plus the /admin/* and /hr/*
 * aliases that render the same components, so the restriction cannot
 * be bypassed through alternate routes.
 */
export const SUB_ADMIN_BLOCKED_PATHS = [
  // 1. Admins / Manage Admins
  '/super-admin/dashboard',
  // 2. Payslip Requests
  '/super-admin/hr/payslip-requests',
  '/hr/payslip-requests',
  // 3. Working Hours
  '/super-admin/working-hours',
  // 4. Partners / Partner Management
  '/super-admin/partners',
  '/admin/partners',
  // 5. Wallet & Settlement
  '/super-admin/wallet',
  '/super-admin/wallet-settlement',
  '/admin/wallet',
  '/super-admin/service-desk',
  '/admin/service-desk',
  // 6. Partner Commissions
  '/super-admin/commissions',
  '/super-admin/commission-rules',
  '/admin/commissions',
  // 7. Employee Incentives
  '/super-admin/incentives',
  // 8. View Messages
  '/super-admin/view-messages',
  // 9. Bulk SMS
  '/super-admin/bulk-sms',
  '/admin/bulk-sms',
  // 10. WhatsApp Business
  '/super-admin/whatsapp',
  '/admin/whatsapp',
  // 11. Announcement Manager
  '/super-admin/announcements',
  // 12. Audit Logs
  '/super-admin/audit',
  '/super-admin/audit-logs',
  // 13. Reports
  '/super-admin/reports',
  '/admin/reports',
];

/** True when `pathname` belongs to a section hidden from SUB_ADMIN. */
export const isSubAdminBlockedPath = (pathname) => {
  const path = String(pathname || '').split('?')[0];
  return SUB_ADMIN_BLOCKED_PATHS.some(
    (p) => path === p || path.startsWith(`${p}/`)
  );
};
