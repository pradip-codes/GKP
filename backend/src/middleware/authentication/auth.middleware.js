/**
 * auth.middleware.js
 * ──────────────────────────────────────────────────────────────────────────
 * Primary auth middleware. Verifies JWT token, auto-provisions
 * the user in PostgreSQL on first login (if needed), and attaches req.user.
 */
const jwt = require('jsonwebtoken');
const { query } = require('../../config/database');
const { unauthorized, forbidden } = require('../../utils/response/response');
const logger = require('../../config/logger');

const { JWT_SECRET } = require('../../config/jwt.js');
const { isAdministrativeOperator } = require('../../utils/helpers/operatorAccess');
const {
  PENDING_PARTNER_CODE, PENDING_PARTNER_MESSAGE, isPendingPartner, isAllowedForPendingPartner
} = require('./pendingPartner.js');

// ── Core: verify token ───────────────────────────────────────────────────
const authenticate = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1] || req.query?.token;

    if (!token) {
      return unauthorized(res, 'No token provided in Authorization header or query parameter');
    }

    const decodedToken = jwt.verify(token, JWT_SECRET);

    req.user = {
      id: decodedToken.id,
      email: decodedToken.email,
      phone: decodedToken.phone,
      role: decodedToken.role,
      client_type: decodedToken.client_type || 'WEB'
    };

    next();
  } catch (err) {
    return unauthorized(res, 'Invalid or expired token');
  }
};

// ── Sync User: map JWT user to PostgreSQL DB user ────────────────────
const syncUser = async (req, res, next) => {
  try {
    const { id } = req.user;
    const authClientType = req.user.client_type || 'WEB';

    let { rows: [user] } = await query(
      `SELECT * FROM users WHERE id = $1`,
      [id]
    );

    if (!user) {
      return unauthorized(res, 'User no longer exists');
    }

    if (user.is_active === false || user.status === 'inactive') return forbidden(res, 'Account deactivated. Contact administrator.');
    if (user.status === 'suspended') return forbidden(res, 'Account suspended. Contact support.');
    if (user.status === 'blocked') return forbidden(res, 'Account blocked. Contact support.');

    // Registered but not yet activated: limited access only
    if (isPendingPartner(user) && !isAllowedForPendingPartner(req.method, req.originalUrl)) {
      return res.status(403).json({ success: false, code: PENDING_PARTNER_CODE, message: PENDING_PARTNER_MESSAGE });
    }

    // Update last_active_at timestamp (throttled to once per 30 seconds)
    if (!user.last_active_at || (Date.now() - new Date(user.last_active_at).getTime() > 30000)) {
      query(`UPDATE users SET last_active_at = NOW() WHERE id = $1`, [user.id]).catch(() => {});
    }

    if (!user.designation) {
      try {
        const { rows: [emp] } = await query(
          `SELECT designation FROM employees WHERE user_id = $1 OR email_id = $2 LIMIT 1`,
          [user.id, user.email]
        );
        if (emp && emp.designation) {
          user.designation = emp.designation;
        }
      } catch (empDesigErr) {}
    }

    req.dbUser = { ...user };

    // Strip sensitive fields from req.user
    const { password_hash, verification_token, ...safeUser } = user;
    req.user = { ...safeUser, client_type: authClientType };

    // SUB_ADMIN mirrors SUPER_ADMIN for every authorization/business-logic
    // check (roleCheck, authorize, inline role comparisons). The real DB role
    // is preserved on req.user.actual_role / req.dbUser.role and flagged via
    // req.user.is_sub_admin so download/export guards can still identify it.
    const dbRoleUpper = String(user.role || '').toUpperCase();
    req.user.actual_role = dbRoleUpper;
    req.user.is_sub_admin = dbRoleUpper === 'SUB_ADMIN';
    if (dbRoleUpper === 'SUB_ADMIN') {
      req.user.role = 'SUPER_ADMIN';
    }

    // Attach partner profile for Partner role
    // Attach partner profile for Partner and Team Member roles
    if (['PARTNER', 'TEAM_MEMBER'].includes((user.role || '').toUpperCase())) {
      let { rows: [partner] } = await query(
        `SELECT id, kyc_status, first_name, last_name, partner_code
         FROM partner_profiles WHERE user_id = $1`,
        [user.id]
      );
      if (!partner) {
        const partnerCode = 'AG' + String(Math.floor(10000 + Math.random() * 90000));
        const { rows: [newP] } = await query(
          `INSERT INTO partner_profiles (user_id, partner_code, first_name, last_name, status, kyc_status, partner_type)
           VALUES ($1, $2, $3, $4, 'active', 'draft', $5)
           ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
           RETURNING id, kyc_status, first_name, last_name, partner_code`,
          [user.id, partnerCode, user.first_name || 'Partner', user.last_name || '', (user.role || '').toUpperCase()]
        );
        partner = newP;
      }
      req.partner = partner || null;
      if (partner) {
        req.dbUser.PartnerId = partner.id;
        req.dbUser.partner_id = partner.id;
        req.user.PartnerId = partner.id;
        req.user.partner_id = partner.id;
      }
    }

    next();
  } catch (err) {
    // A DB/infra failure is not an authentication failure. Returning 401 made the frontend log users out.
    logger.error('syncUser middleware error:', { message: err.message, code: err?.code });
    return next(err);
  }
};

// ── Role-based access control ──────────────────────────────────────────────
// Real account roles come from users.role only. A designation is free text, so it can satisfy an operator
// title listed on a route (e.g. 'PAN CHECKER') but never one of these, and only as a whole title:
// "ADMINISTRATIVE OPERATOR" contains "ADMIN" and used to pass as an admin.
const ACCOUNT_ROLES = ['SUPER_ADMIN', 'SUPER ADMIN', 'SUPERADMIN', 'SUB_ADMIN', 'SUB ADMIN', 'ADMIN', 'HR', 'EMPLOYEE', 'PARTNER', 'TEAM_MEMBER', 'TEAM MEMBER'];

const authorize = (...roles) => {
  const upperRoles = roles.map(r => r.toUpperCase());
  const designationTitles = upperRoles.filter(r => !ACCOUNT_ROLES.includes(r));
  return (req, res, next) => {
    if (!req.user) return unauthorized(res);
    const userRole = (req.user.role || '').toUpperCase();
    // SUB_ADMIN satisfies every SUPER_ADMIN permission check (mirrors Super
    // Admin). The real role remains available on req.user.actual_role.
    const effectiveRole = userRole === 'SUB_ADMIN' ? 'SUPER_ADMIN' : userRole;
    const userDesignation = (req.user?.designation || '').trim().toUpperCase();
    const roleMatches = upperRoles.includes(userRole) || upperRoles.includes(effectiveRole);
    const designationMatches = designationTitles.includes(userDesignation);
    if (!roleMatches && !designationMatches) {
      return forbidden(res, `Role '${req.user.role}' is not allowed to access this resource`);
    }
    next();
  };
};

// Administrative Operators have role ADMIN, so a role check lets them through. They get no wallet
// administration, payout, incentive, payroll or role-change actions.
const denyAdministrativeOperator = (req, res, next) => {
  if (!req.user) return unauthorized(res);
  if (isAdministrativeOperator(req.user)) {
    return forbidden(res, 'Administrative Operators are not allowed to perform wallet or payout actions');
  }
  next();
};

/** Same, but reading stays allowed. */
const denyAdministrativeOperatorWrites = (req, res, next) =>
  (['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? next() : denyAdministrativeOperator(req, res, next));

const requirePartner = async (req, res, next) => {
  try {
    const role = (req.user?.role || '').toUpperCase();
    const designation = (req.user?.designation || '').toUpperCase();
    const adminRoles = [
      'ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'EMPLOYEE', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'OPERATIONAL HEAD', 'OPERATIONS HEAD',
      'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'OPERATOR', 'BACKEND', 'BACKEND OPERATION', 'BACKEND_OPERATION', 'BACKEND OPERATOR',
      'ADMINISTRATIVE_SALES_EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE_SALES_OPERATOR', 'ADMINISTRATIVE SALES OPERATOR',
      'PAN_CHECKER', 'PAN CHECKER', 'QD_OPERATOR', 'QD OPERATOR', 'REMARK_OPERATOR', 'REMARK OPERATOR', 'FINAL_STATUS_OPERATOR', 'FINAL STATUS OPERATOR',
      'CARD_ACTIVATION', 'CARD ACTIVATION', 'CARD_ACTIVATION_OPERATOR', 'CARD ACTIVATION OPERATOR',
      'QUERABLE_OPERATOR', 'QUERABLE OPERATOR', 'QUERYABLE_OPERATOR', 'QUERYABLE OPERATOR',
      'PHYSICAL_CURABLE', 'PHYSICAL CURABLE', 'DIGITAL_CURABLE', 'DIGITAL CURABLE', 'EMAIL_CURABLE', 'EMAIL CURABLE',
      'PHYSICAL_CURABLE_OPERATOR', 'PHYSICAL CURABLE OPERATOR', 'DIGITAL_CURABLE_OPERATOR', 'DIGITAL CURABLE OPERATOR', 'EMAIL_CURABLE_OPERATOR', 'EMAIL CURABLE OPERATOR'
    ];
    if (adminRoles.includes(role) || adminRoles.some(r => designation.includes(r))) return next();
    if (!req.partner && req.user) {
      const { rows: [p] } = await query(`SELECT id, kyc_status FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) {
        req.partner = p;
      } else {
        req.partner = { id: req.user.id, kyc_status: 'approved' };
      }
    }
    next();
  } catch (err) {
    next(err);
  }
};

const requireApprovedPartner = async (req, res, next) => {
  try {
    const role = (req.user?.role || '').toUpperCase();
    const designation = (req.user?.designation || '').toUpperCase();
    const adminRoles = [
      'ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'EMPLOYEE', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'OPERATIONAL HEAD', 'OPERATIONS HEAD',
      'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'OPERATOR', 'BACKEND', 'BACKEND OPERATION', 'BACKEND_OPERATION', 'BACKEND OPERATOR',
      'ADMINISTRATIVE_SALES_EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE_SALES_OPERATOR', 'ADMINISTRATIVE SALES OPERATOR',
      'PAN_CHECKER', 'PAN CHECKER', 'QD_OPERATOR', 'QD OPERATOR', 'REMARK_OPERATOR', 'REMARK OPERATOR', 'FINAL_STATUS_OPERATOR', 'FINAL STATUS OPERATOR',
      'CARD_ACTIVATION', 'CARD ACTIVATION', 'CARD_ACTIVATION_OPERATOR', 'CARD ACTIVATION OPERATOR',
      'QUERABLE_OPERATOR', 'QUERABLE OPERATOR', 'QUERYABLE_OPERATOR', 'QUERYABLE OPERATOR',
      'PHYSICAL_CURABLE', 'PHYSICAL CURABLE', 'DIGITAL_CURABLE', 'DIGITAL CURABLE', 'EMAIL_CURABLE', 'EMAIL CURABLE',
      'PHYSICAL_CURABLE_OPERATOR', 'PHYSICAL CURABLE OPERATOR', 'DIGITAL_CURABLE_OPERATOR', 'DIGITAL CURABLE OPERATOR', 'EMAIL_CURABLE_OPERATOR', 'EMAIL CURABLE OPERATOR'
    ];
    if (adminRoles.includes(role) || adminRoles.some(r => designation.includes(r))) return next();
    if (!req.partner && req.user) {
      const { rows: [p] } = await query(`SELECT id, kyc_status FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) {
        req.partner = p;
      } else {
        req.partner = { id: req.user.id, kyc_status: 'draft' };
      }
    }
    if (req.partner && req.partner.kyc_status !== 'approved') {
      req.kycUnapproved = true;
    }
    next();
  } catch (err) {
    next(err);
  }
};

const requireApprovedPartnerOrAdmin = (req, res, next) => {
  const role = (req.user?.role || '').toUpperCase();
  const designation = (req.user?.designation || '').toUpperCase();
  const adminRoles = [
    'ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'EMPLOYEE', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'OPERATIONAL HEAD', 'OPERATIONS HEAD',
    'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'OPERATOR', 'BACKEND', 'BACKEND OPERATION', 'BACKEND_OPERATION', 'BACKEND OPERATOR',
    'ADMINISTRATIVE_SALES_EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE_SALES_OPERATOR', 'ADMINISTRATIVE SALES OPERATOR',
    'PAN_CHECKER', 'PAN CHECKER', 'QD_OPERATOR', 'QD OPERATOR', 'REMARK_OPERATOR', 'REMARK OPERATOR', 'FINAL_STATUS_OPERATOR', 'FINAL STATUS OPERATOR',
    'CARD_ACTIVATION', 'CARD ACTIVATION', 'CARD_ACTIVATION_OPERATOR', 'CARD ACTIVATION OPERATOR',
    'QUERABLE_OPERATOR', 'QUERABLE OPERATOR', 'QUERYABLE_OPERATOR', 'QUERYABLE OPERATOR',
    'PHYSICAL_CURABLE', 'PHYSICAL CURABLE', 'DIGITAL_CURABLE', 'DIGITAL CURABLE', 'EMAIL_CURABLE', 'EMAIL CURABLE',
    'PHYSICAL_CURABLE_OPERATOR', 'PHYSICAL CURABLE OPERATOR', 'DIGITAL_CURABLE_OPERATOR', 'DIGITAL CURABLE OPERATOR', 'EMAIL_CURABLE_OPERATOR', 'EMAIL CURABLE OPERATOR'
  ];
  if (adminRoles.includes(role) || adminRoles.some(r => designation.includes(r))) return next();
  return requireApprovedPartner(req, res, next);
};

/** True when targetId is the user's own users.id, partner_profiles.id or employees.id. */
const isOwnId = async (user, targetId) => {
  const target = String(targetId || '').toLowerCase();
  const userId = String(user?.id || '').toLowerCase();
  if (!target || !userId) return false;
  if ([userId, String(user.PartnerId || user.partner_id || '').toLowerCase()].includes(target)) return true;
  const { rows } = await query(
    `SELECT id FROM employees WHERE user_id = $1 UNION ALL SELECT id FROM partner_profiles WHERE user_id = $1`,
    [user.id]
  );
  return rows.some(r => String(r.id).toLowerCase() === target);
};

/**
 * Wallet routes with an id: the owner, or an admin who may manage wallets. Stricter than selfOrAdmin:
 * colleagues, parent partners and team members cannot open (or withdraw from) each other's wallet.
 */
const ownWalletOrAdmin = (paramName = 'PartnerId') => async (req, res, next) => {
  try {
    const targetId = req.params[paramName];
    if (!targetId || targetId.toLowerCase() === 'me') return next();
    const role = (req.user?.role || '').toUpperCase();
    if (['ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN'].includes(role) && !isAdministrativeOperator(req.user)) return next();
    if (await isOwnId(req.user, targetId)) return next();
    return forbidden(res, 'You can only access your own wallet');
  } catch (err) {
    next(err);
  }
};

const selfOrAdmin = (paramName = 'id') => async (req, res, next) => {
  try {
    const rawTargetId = req.params[paramName];
    if (!rawTargetId || rawTargetId.toLowerCase() === 'me') return next();

    const userRole = (req.user?.role || '').toUpperCase();
    if (userRole === 'ADMIN' || userRole === 'SUPER_ADMIN' || userRole === 'SUB_ADMIN') return next();

    const targetId = String(rawTargetId).toLowerCase();
    const userId = String(req.user?.id || '').toLowerCase();
    const userPartnerId = String(req.user?.PartnerId || req.user?.partner_id || '').toLowerCase();

    // Direct match with user ID or partner ID on req.user
    if (userId && userId === targetId) return next();
    if (userPartnerId && userPartnerId === targetId) return next();

    // The user's own employee or partner profile. Another employee's id must never pass here.
    if (await isOwnId(req.user, rawTargetId)) return next();

    // Fetch partner profile for current user
    const { rows: [currentUserProfile] } = await query(
      `SELECT id, user_id, parent_partner_id FROM partner_profiles WHERE user_id = $1 OR id = $1 LIMIT 1`,
      [req.user?.id]
    );

    if (currentUserProfile) {
      const pId = String(currentUserProfile.id).toLowerCase();
      const pUserId = String(currentUserProfile.user_id).toLowerCase();
      const pParentId = currentUserProfile.parent_partner_id ? String(currentUserProfile.parent_partner_id).toLowerCase() : null;

      if (pId === targetId || pUserId === targetId) return next();
      if (pParentId && pParentId === targetId) return next();
    }

    // Fetch partner profile for target ID (target could be user_id or partner_profiles.id)
    const { rows: [targetProfile] } = await query(
      `SELECT id, user_id, parent_partner_id FROM partner_profiles WHERE id = $1 OR user_id = $1 LIMIT 1`,
      [rawTargetId]
    );

    if (targetProfile) {
      const tId = String(targetProfile.id).toLowerCase();
      const tUserId = String(targetProfile.user_id).toLowerCase();
      const tParentId = targetProfile.parent_partner_id ? String(targetProfile.parent_partner_id).toLowerCase() : null;

      if (userId && (userId === tUserId || userId === tId)) return next();
      if (userPartnerId && (userPartnerId === tId || userPartnerId === tUserId)) return next();

      if (currentUserProfile) {
        const cId = String(currentUserProfile.id).toLowerCase();
        if (cId === tId || cId === tUserId) return next();
        if (cId === tParentId || (cId && String(currentUserProfile.parent_partner_id).toLowerCase() === tId)) return next();
      }

      // Check team relationships in both directions
      const cPartnerId = currentUserProfile?.id || req.user?.PartnerId || req.user?.partner_id;
      if (cPartnerId && targetProfile.id) {
        const { rows } = await query(`
          SELECT 1 FROM partner_team_relationships
          WHERE (parent_partner_id = $1 AND child_partner_id = $2)
             OR (parent_partner_id = $2 AND child_partner_id = $1)
          LIMIT 1
        `, [cPartnerId, targetProfile.id]);
        if (rows.length > 0) return next();
      }
    }

    return forbidden(res);
  } catch (err) {
    next(err);
  }
};

const optionalAuth = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1] || req.query?.token;
    if (!token) return next();

    const decodedToken = jwt.verify(token, JWT_SECRET);
    req.user = {
      id: decodedToken.id,
      email: decodedToken.email,
      phone: decodedToken.phone,
      role: decodedToken.role
    };

    const { rows: [user] } = await query(`SELECT * FROM users WHERE id = $1`, [decodedToken.id]);
    if (user) {
      const { password_hash, verification_token, ...safeUser } = user;
      req.user = safeUser;
      const optDbRole = String(user.role || '').toUpperCase();
      req.user.actual_role = optDbRole;
      req.user.is_sub_admin = optDbRole === 'SUB_ADMIN';
      if (optDbRole === 'SUB_ADMIN') {
        req.user.role = 'SUPER_ADMIN';
      }
      if (['PARTNER', 'TEAM_MEMBER'].includes((user.role || '').toUpperCase())) {
        const { rows: [partner] } = await query(
          `SELECT id, kyc_status, first_name, last_name, partner_code
           FROM partner_profiles WHERE user_id = $1`,
          [user.id]
        );
        req.partner = partner || null;
        if (partner) {
          req.user.PartnerId = partner.id;
          req.user.partner_id = partner.id;
        }
      }
    }
  } catch (err) {
    // Ignore auth errors — proceed unauthenticated
  }
  next();
};

module.exports = {
  authenticate,
  syncUser,
  authorize,
  requirePartner,
  requireApprovedPartner,
  requireApprovedPartnerOrAdmin,
  selfOrAdmin,
  ownWalletOrAdmin,
  denyAdministrativeOperator,
  denyAdministrativeOperatorWrites,
  optionalAuth
};
