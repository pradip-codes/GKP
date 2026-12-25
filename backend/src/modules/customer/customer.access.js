/**
 * Who may use the /customers API: Super Admin (and Sub Admin) and Admin for every customer, partners and team
 * members for their own. Other accounts (employees, HR, Senior HR) have no screen that uses it and are refused.
 */
const { query } = require('../../config/database');
const { forbidden, notFound } = require('../../utils/response/response');

const FULL_ACCESS_ROLES = ['SUPER_ADMIN', 'SUB_ADMIN', 'ADMIN'];
const OWN_ACCESS_ROLES = ['PARTNER', 'TEAM_MEMBER'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const requireCustomerAccess = (req, res, next) => {
  const role = String(req.user?.role || '').toUpperCase();
  if (FULL_ACCESS_ROLES.includes(role)) return next();
  if (!OWN_ACCESS_ROLES.includes(role)) return forbidden(res, 'You are not allowed to open customer records');
  if (!req.partner?.id) return forbidden(res, 'Partner profile not found');
  req.customerScope = { userId: req.user.id, partnerId: req.partner.id, isTeamMember: role === 'TEAM_MEMBER' };
  return next();
};

const TEAM_PARTNERS = `
  SELECT id FROM partner_profiles WHERE parent_partner_id = $3 OR referred_by_id = $3
  UNION SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $3 OR sponsor_id = $3`;

/**
 * The ids among customerIds that this user may open. Same visibility as the partner CRM list
 * (listPartnerCustomers), so every row a partner sees there can be opened, and nothing else.
 */
const visibleCustomerIds = async (scope, customerIds) => {
  const ids = [...new Set(customerIds.map(String))].filter(id => UUID_RE.test(id)).map(id => id.toLowerCase());
  if (!scope || !ids.length) return new Set(ids);
  const partners = scope.isTeamMember ? 'SELECT $3::uuid AS id' : `SELECT $3::uuid AS id UNION ${TEAM_PARTNERS}`;
  const { rows } = await query(`
    WITH partners AS (${partners}),
    members AS (
      SELECT $2::uuid AS id${scope.isTeamMember ? '' : ' UNION SELECT user_id FROM partner_profiles WHERE id IN (SELECT id FROM partners)'}
    )
    SELECT c.id FROM customers c
    WHERE c.id = ANY($1::uuid[]) AND (
      c.created_by IN (SELECT id FROM members)
      OR EXISTS (SELECT 1 FROM applications a WHERE a.customer_id = c.id AND (a.partner_id IN (SELECT id FROM partners) OR a.submitted_by = $2::uuid))
      OR EXISTS (SELECT 1 FROM leads l WHERE (l.customer_id = c.id OR l.mobile = c.mobile) AND (l.partner_id IN (SELECT id FROM partners) OR l.created_by = $2::uuid))
    )
  `, [ids, scope.userId, scope.partnerId]);
  return new Set(rows.map(r => String(r.id).toLowerCase()));
};

const canOpen = async (req, ...ids) => {
  const visible = await visibleCustomerIds(req.customerScope, ids);
  return ids.every(id => visible.has(String(id).toLowerCase()));
};

/** router.param('id'): a customer of someone else looks the same as one that does not exist. */
const checkCustomerId = async (req, res, next, id) => {
  try {
    return (await canOpen(req, id)) ? next() : notFound(res, 'Customer not found');
  } catch (err) {
    return next(err);
  }
};

module.exports = { requireCustomerAccess, visibleCustomerIds, canOpen, checkCustomerId };
