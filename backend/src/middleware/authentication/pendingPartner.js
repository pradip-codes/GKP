/**
 * pendingPartner.js
 * ──────────────────────────────────────────────────────────────────────────
 * A partner who has just registered has users.status = 'pending' until the team
 * activates the account. They may sign in, but only reach what the dashboard,
 * KYC, profile, training, notifications and settings pages need.
 *
 * This is an allow-list: any route not named here is refused, so a new route is
 * closed to pending partners until it is added. Team members are not affected
 * ('pending' means "onboarding not finished" for them).
 */
const PENDING_PARTNER_CODE = 'PARTNER_NOT_ACTIVATED';
const PENDING_PARTNER_MESSAGE = 'This will be available once our team activates your account.';

const ID = '[^/]+';
const ANY = null;
const RULES = [
  // Own login, password, email/mobile and devices
  [ANY, '/auth/(?!admin(?:/|$)).+'],
  // Own profile and KYC
  [['GET', 'PUT'], '/partner/profile'],
  [['POST'], '/partner/profile/(photo|logo)'],
  [['GET', 'PUT'], `/partners/${ID}/profile`],
  [['GET'], `/partners/${ID}/dashboard`],
  [['POST'], `/partners/${ID}/kyc`],
  [['POST'], '/partner/upload-docs'],
  [['GET', 'POST'], '/partner/kyc/.+'],
  [['GET'], '/kyc/me'],
  [['POST'], '/kyc/me/documents'],
  // Training, notifications and help
  [['GET'], '/partner/training'],
  [['POST'], `/partner/training/${ID}/complete`],
  [ANY, '/partner/notifications(/.*)?'],
  [ANY, '/notifications(/.*)?'],
  [['GET', 'POST'], '/partner/support-tickets(/.*)?'],
  [['GET', 'POST'], '/support/tickets(/.*)?'],
  // Read-only figures shown on the dashboard
  [['GET'], '/applications(/dashboard)?'],
  [['GET'], '/leads'],
  [['GET'], '/wallet'],
  [['GET'], '/partner/wallet(/transactions)?'],
  [['GET'], '/team/dashboard'],
  [['GET'], '/partner/team-dashboard'],
  [['GET'], '/messenger/unread-count'],
  // Shared catalogue and look-ups
  [['GET'], '/(products|banks|banners|location|settings|contests)(/.*)?'],
].map(([methods, path]) => ({ methods, pattern: new RegExp(`^${path}$`, 'i') }));

const isPendingPartner = (user) =>
  String(user?.role || '').toUpperCase() === 'PARTNER' &&
  String(user?.status || '').toLowerCase() === 'pending';

const isAllowedForPendingPartner = (method, originalUrl) => {
  let path = String(originalUrl || '').split(/[?#]/)[0];
  // Same routers are mounted under /api/v1, /api and /team (see server.js).
  const mounted = path.match(/^\/(?:api\/v1|api)(\/.*)$/i) || path.match(/^\/team(\/.*)$/i);
  if (mounted) path = mounted[1];
  path = path.replace(/\/$/, '');
  const verb = String(method || '').toUpperCase() === 'HEAD' ? 'GET' : String(method || '').toUpperCase();
  return RULES.some((r) => (!r.methods || r.methods.includes(verb)) && r.pattern.test(path));
};

module.exports = {
  PENDING_PARTNER_CODE,
  PENDING_PARTNER_MESSAGE,
  isPendingPartner,
  isAllowedForPendingPartner,
};
