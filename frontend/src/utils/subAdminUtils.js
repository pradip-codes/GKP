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
