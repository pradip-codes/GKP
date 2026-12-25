/** This is the staff app: employee, HR, admin, super admin and operators. Partners use the app in the "partner-mobile" folder. */
const PARTNER_ROLES = ['PARTNER', 'TEAM_MEMBER'];

/** Tells the server which account to prefer when one email or mobile number has several. */
export const LOGIN_PORTAL = 'admin';

export const isRoleForThisApp = (role?: string | null): boolean =>
  !PARTNER_ROLES.includes(String(role || '').toUpperCase());

export const WRONG_APP_MESSAGE = 'This is a partner account. Please sign in with the GharKaPaisa app.';
