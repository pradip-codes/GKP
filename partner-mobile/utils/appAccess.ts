/** This is the partner app. Staff sign in with the app in the "mobile" folder. */
export const PARTNER_HOME = '/(app)/partner-dashboard';

const PARTNER_ROLES = ['PARTNER', 'TEAM_MEMBER'];

/** Tells the server which account to prefer when one email or mobile number has several. */
export const LOGIN_PORTAL = 'partner';

export const isRoleForThisApp = (role?: string | null): boolean =>
  PARTNER_ROLES.includes(String(role || '').toUpperCase());

export const WRONG_APP_MESSAGE = 'This is a staff account. Please sign in with the Yohesa app.';
