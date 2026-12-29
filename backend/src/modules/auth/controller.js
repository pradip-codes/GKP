
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { query, getClient } = require('../../config/database');
const { generatePartnerCode, generateRandomReferralCode, generateTeamCode, normalizeAssignmentCategory } = require('../../utils/helpers/helpers');
const { success, created, error } = require('../../utils/response/response');
const logger = require('../../config/logger');
const { sendOtpEmail, sendVerificationEmail, sendEmail, getFrontendBaseUrl } = require('../../services/email/email.service.js');
const { encrypt, decrypt } = require('../../utils/helpers/crypto');
const { JWT_SECRET, OTP_PEPPER } = require('../../config/jwt.js');
const { normalizeIndianMobile, verifyAccessToken, sendSmsOtp } = require('../../services/otp/msg91.service.js');
const security = require('./security.service.js');
const {
  ASSESSMENT_PENDING_CUTOFF,
  PENDING_ASSESSMENT_EXISTS_SQL,
  CANDIDATE_ALREADY_ONBOARDED_SQL
} = require('../public/candidate-assessment.service.js');

const maskEmail = (email) => {
  const at = email.indexOf('@');
  if (at <= 1) return email;
  return email[0] + '*'.repeat(Math.min(at - 1, 6)) + email.slice(at);
};

const normalizeIdentity = (value) => {
  const identity = String(value || '').trim();
  return identity.includes('@') ? identity.toLowerCase() : identity;
};

// Proof that the caller has just entered the OTP sent to this email address. Returned by
// /auth/verify-registration-otp and required to register on an existing team member account.
const EMAIL_PROOF_PURPOSE = 'registration_email';
const createEmailProof = (email) =>
  jwt.sign({ purpose: EMAIL_PROOF_PURPOSE, email: normalizeIdentity(email) }, JWT_SECRET, { expiresIn: '60m' });
const isValidEmailProof = (proof, email) => {
  if (!proof || typeof proof !== 'string') return false;
  try {
    const decoded = jwt.verify(proof, JWT_SECRET);
    return decoded.purpose === EMAIL_PROOF_PURPOSE && decoded.email === normalizeIdentity(email);
  } catch (_) {
    return false;
  }
};

const ADMIN_PORTAL_ROLE_PRIORITY = {
  SUPER_ADMIN: 0,
  SUB_ADMIN: 1,
  ADMIN: 2,
  SENIOR_HR: 3,
  HR: 4,
  EMPLOYEE: 5,
};

// Which account to prefer when one email or mobile number belongs to several.
// 'admin' = admin website and staff app, 'partner' = partner app.
const PORTAL_ROLE_PRIORITY = {
  admin: ADMIN_PORTAL_ROLE_PRIORITY,
  partner: { PARTNER: 0, TEAM_MEMBER: 1 },
};

const comparePortalRole = (portal) => {
  const key = String(portal || '').toLowerCase();
  const priority = Object.hasOwn(PORTAL_ROLE_PRIORITY, key) ? PORTAL_ROLE_PRIORITY[key] : {};
  const rank = (user) => priority[String(user.role || '').toUpperCase()] ?? 99;
  return (a, b) => rank(a) - rank(b);
};

/**
 * Shared flexible user lookup for sendOtp, login (OTP), loginWithMsg91, and loginPassword.
 * Supports email, employee_id, 10-digit mobile, +91..., 91..., and normalized 10-digit mobile.
 * portal 'admin' puts staff/admin accounts first; portal 'partner' puts partner accounts first.
 */
const findUsersByIdentity = async (rawIdentity, reqRole = '', portal = '') => {
  const raw = String(rawIdentity || '').trim();
  const identity = normalizeIdentity(raw);
  if (!identity) return [];

  const rawDigits = raw.replace(/\D/g, '');
  const cleanMobile = rawDigits.length === 12 && rawDigits.startsWith('91')
    ? rawDigits.slice(2)
    : (rawDigits.length === 10 ? rawDigits : '');
  const mobilePlus91 = cleanMobile ? `+91${cleanMobile}` : '';
  const mobile91 = cleanMobile ? `91${cleanMobile}` : '';

  let userQuery = `
    SELECT * FROM users
    WHERE (
      LOWER(email) = LOWER($1)
      OR LOWER(COALESCE(employee_id, '')) = LOWER($1)
      OR mobile = $1
      OR ($2 <> '' AND (
        mobile = $2
        OR mobile = $3
        OR mobile = $4
        OR RIGHT(REGEXP_REPLACE(COALESCE(mobile, ''), '\\D', '', 'g'), 10) = $2
      ))
    )
  `;
  const queryParams = [identity, cleanMobile, mobilePlus91, mobile91];
  if (reqRole) {
    userQuery += ` AND role = $5`;
    queryParams.push(reqRole);
  }

  const { rows } = await query(userQuery, queryParams);
  return [...rows].sort(comparePortalRole(portal));
};

// The identities a login OTP may be saved under. send-otp saves it under the account's email and mobile,
// so "+91..." and an Employee ID must be turned into those before the code is looked up.
const loginOtpIdentities = (identity, user) => {
  if (identity.includes('@')) return [identity];
  const mobile = String(user.mobile || '');
  const mobiles = [mobile, normalizeIndianMobile(mobile)];
  const isEmployeeId = String(user.employee_id || '').toLowerCase() === identity.toLowerCase();
  const all = isEmployeeId
    ? [user.email ? normalizeIdentity(user.email) : null, ...mobiles]
    : [identity, ...mobiles];
  return [...new Set(all.filter(Boolean))];
};

const buildVerificationLink = (token) => {
  // getFrontendBaseUrl sanitizes FRONTEND_URL — emailed links must never point to localhost.
  const frontendUrl = getFrontendBaseUrl().replace(/\/+$/, '');
  return `${frontendUrl}/verify-email?token=${encodeURIComponent(token)}`;
};

const isProd = process.env.NODE_ENV === 'production';

const setRefreshTokenCookie = (res, token, rememberMe = true) => {
  const cookieOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: rememberMe ? 30 * 24 * 60 * 60 * 1000 : undefined
  };

  if (process.env.COOKIE_DOMAIN) {
    cookieOptions.domain = process.env.COOKIE_DOMAIN;
  }

  res.cookie('refreshToken', token, cookieOptions);
};

const clearRefreshTokenCookie = (res) => {
  const cookieOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax'
  };

  if (process.env.COOKIE_DOMAIN) {
    cookieOptions.domain = process.env.COOKIE_DOMAIN;
  }

  res.clearCookie('refreshToken', cookieOptions);
};

// ── GET /auth/me ────────────────────────────────────────────────────────────
const getMe = async (req, res, next) => {
  try {
    const { rows: [user] } = await query(`
        SELECT u.id, u.email, u.mobile, u.role, u.status, u.last_login, u.must_change_password,
          u.full_name,
          COALESCE(NULLIF(e.department, ''), u.department) AS department, u.designation, COALESCE((to_jsonb(u)->>'has_loc_eoc')::boolean, FALSE) as has_loc_eoc,
          COALESCE((to_jsonb(u)->>'has_insurance')::boolean, FALSE) as has_insurance,
          NULLIF(to_jsonb(u)->'insurance_types', 'null'::jsonb) as insurance_types,
          COALESCE(e.employee_id, u.employee_id) as employee_id,
          COALESCE(e.employee_id, u.employee_id) as employee_code,
          e.id as employee_uuid,
          e.candidate_id as emp_candidate_id,
          e.employee_status as emp_employee_status,
          e.activation_status as emp_activation_status,
          ap.id as partner_id, ap.partner_code, ap.first_name, ap.last_name,
          ap.kyc_status, ap.company_name, ap.profile_photo_url, ap.current_address,
          ap.business_location, ap.gst_number, ap.company_type, ap.pincode,
          pbd.bank_name, pbd.account_number, pbd.ifsc_code, pbd.account_holder_name,
          w.available_balance, w.hold_balance as pending_amount, w.total_earned, w.total_withdrawn
        FROM users u
        LEFT JOIN employees e ON e.user_id = u.id
        LEFT JOIN partner_profiles ap ON ap.user_id = u.id
        LEFT JOIN partner_bank_details pbd ON pbd.partner_id = ap.id
        LEFT JOIN partner_wallets w ON w.partner_id = ap.id
        WHERE u.id = $1
      `, [req.user.id]);

    if (!user) return error(res, 'User not found', 404);

    if (user.profile_photo_url) {
      const { getCloudFrontUrl } = require('../../services/aws/s3.service.js');
      user.profile_photo_url = getCloudFrontUrl(user.profile_photo_url);
    }

    if (user.account_number) {
      const decrypted = decrypt(user.account_number);
      user.account_number_last4 = decrypted.slice(-4);
      user.account_number = 'XXXX' + decrypted.slice(-4);
    }

    const userRole = (user.role || '').toUpperCase();
    const userDesignation = (user.designation || '').toUpperCase();
    const isStaffOrOperator = ['ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'EMPLOYEE', 'HR', 'SENIOR_HR', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'ADMINISTRATIVE_OPERATOR', 'PAN_CHECKER', 'QD_OPERATOR', 'REMARK_OPERATOR', 'FINAL_STATUS_OPERATOR', 'CARD_ACTIVATION', 'CARD_ACTIVATION_OPERATOR', 'QUERABLE_OPERATOR', 'QUERYABLE_OPERATOR', 'PHYSICAL_CURABLE', 'DIGITAL_CURABLE', 'EMAIL_CURABLE', 'PHYSICAL_CURABLE_OPERATOR', 'DIGITAL_CURABLE_OPERATOR', 'EMAIL_CURABLE_OPERATOR'].includes(userRole)
      || ['OPERATIONAL HEAD', 'OPERATIONS HEAD', 'ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE SALES EXECUTIVE', 'PAN CHECKER', 'QD OPERATOR', 'REMARK OPERATOR', 'FINAL STATUS OPERATOR', 'CARD ACTIVATION', 'CARD ACTIVATION OPERATOR', 'QUERABLE OPERATOR', 'QUERYABLE OPERATOR', 'PHYSICAL CURABLE', 'DIGITAL CURABLE', 'EMAIL CURABLE', 'PHYSICAL CURABLE OPERATOR', 'DIGITAL CURABLE OPERATOR', 'EMAIL CURABLE OPERATOR', 'BACKEND', 'BACKEND OPERATION'].includes(userDesignation);

    if (isStaffOrOperator) {
      const { rows: rawAssignedBanks } = await query(`
        SELECT b.id, b.name, b.short_code, b.short_code as code, COALESCE(aba.category, 'credit_card') as category
        FROM admin_bank_assignments aba
        JOIN banks b ON b.id = aba.bank_id
        WHERE aba.admin_id = $1
      `, [user.id]).catch(() => ({ rows: [] }));
      const assignedBanks = rawAssignedBanks.map(b => {
        const normCat = normalizeAssignmentCategory(b.category);
        return {
          ...b,
          bank_id: b.id,
          category: normCat,
          is_loc_eoc: normCat === 'loc_eoc' || (b.short_code || '').toUpperCase() === 'LOC_EOC' || /loc[\s/_]*eoc|loan\s+on\s+card/i.test(b.name || '')
        };
      });
      const categoryAssignments = {
        credit_card: assignedBanks.filter(b => b.category === 'credit_card').map(b => b.id),
        loc_eoc: assignedBanks.filter(b => b.category === 'loc_eoc').map(b => b.id)
      };
      const hasLocEoc = Boolean(user.has_loc_eoc) || assignedBanks.some(b => b.is_loc_eoc);
      const permissions = {
        banks: assignedBanks.map(b => b.id),
        bank_codes: assignedBanks.map(b => b.code || b.short_code || b.name),
        assigned_banks: assignedBanks,
        category_assignments: categoryAssignments,
        has_loc_eoc: hasLocEoc,
        has_insurance: user.has_insurance === true,
        insurance_types: user.insurance_types || null
      };
      user.permissions = permissions;
      user.assigned_banks = assignedBanks;
      user.category_assignments = categoryAssignments;
      user.has_loc_eoc = hasLocEoc;
    }

    // Pending-onboarding redirect applies ONLY to NEW candidates (registered
    // on/after the assessment cutoff) with an uncompleted assignment, or
    // candidates explicitly re-assigned by HR. Old candidates and onboarded
    // employees follow the normal onboarding/attendance flow.
    let hasAssessmentAssignment = false;
    let candidateAlreadyOnboarded = false;
    if (
      ['EMPLOYEE', 'CANDIDATE'].includes((user.role || '').toUpperCase()) &&
      user.emp_candidate_id
    ) {
      const { rows: [ar] } = await query(
        `SELECT
           ${PENDING_ASSESSMENT_EXISTS_SQL} AS has_assignment,
           ${CANDIDATE_ALREADY_ONBOARDED_SQL} AS already_onboarded`,
        [user.emp_candidate_id, ASSESSMENT_PENDING_CUTOFF]
      ).catch(() => ({ rows: [{ has_assignment: false, already_onboarded: false }] }));
      hasAssessmentAssignment = Boolean(ar?.has_assignment);
      candidateAlreadyOnboarded = Boolean(ar?.already_onboarded);
    }

    user.is_candidate_pending_onboarding =
      ['EMPLOYEE', 'CANDIDATE'].includes((user.role || '').toUpperCase()) &&
      Boolean(user.emp_candidate_id) &&
      String(user.emp_employee_status || '').toUpperCase() === 'ONBOARDING' &&
      String(user.emp_activation_status || '').toUpperCase() === 'PENDING' &&
      hasAssessmentAssignment &&
      !candidateAlreadyOnboarded;
    user.employee_status = user.emp_employee_status || null;
    user.activation_status = user.emp_activation_status || null;

    await query(`UPDATE users SET last_login = NOW() WHERE id = $1`, [req.user.id]);

    return res.json({
      success: true,
      user
    });
  } catch (err) {
    console.error("GET_ME_ERROR", err);
    next(err);
  }
};

// ── POST /auth/lookup ────────────────────────────────────────────────────────────
const lookupUser = async (req, res, next) => {
  try {
    const identity = normalizeIdentity(req.body.identity);
    if (!identity) return error(res, 'Identity required', 400);

    let reqRole = String(req.body.role || '').toUpperCase().trim();
    if (reqRole === 'SUPERADMIN') reqRole = 'SUPER_ADMIN';

    let userQuery = `SELECT id FROM users WHERE (LOWER(email) = LOWER($1) OR mobile = $2)`;
    let queryParams = [identity, identity];
    if (reqRole) {
      userQuery += ` AND role = $3`;
      queryParams.push(reqRole);
    }

    const { rows: [user] } = await query(userQuery, queryParams);

    if (!user) {
      return res.json({ success: true, exists: false, data: { exists: false } });
    }

    return res.json({ success: true, exists: true, data: { exists: true } });
  } catch (err) {
    next(err);
  }
};

// Helper to generate and hash refresh token in db
const generateAndSaveRefreshToken = async (userId, req, rememberMe = true) => {
  const refreshToken = crypto.randomBytes(40).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
  const expiresAt = new Date(Date.now() + (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000);
  const context = security.clientContext(req);

  await query(`
    INSERT INTO refresh_tokens (user_id, token_hash, expires_at, device_id, device_name, browser, ip_address, city, country)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
  `, [userId, tokenHash, expiresAt, context.deviceId, context.device, context.browser, context.ip, context.city, context.country]);

  return refreshToken;
};

const isLocked = (user) => user?.locked_until && new Date(user.locked_until) > new Date();

// sendSmsOtp returns false when no SMS route worked; treat that as a failure, not as "sent"
const deliverSmsOtp = async (mobile, otp) => {
  const result = await sendSmsOtp(mobile, otp);
  if (result === false) throw new Error('SMS could not be delivered');
  return result?.channel === 'whatsapp' ? 'WhatsApp' : 'SMS';
};

// ── POST /auth/send-otp ──────────────────────────────────────────────────────────
// Sends a 6-digit OTP to the user's registered email via AWS SES.
const sendOtp = async (req, res, next) => {
  try {
    const identity = normalizeIdentity(req.body.identity);
    if (!identity) return error(res, 'Email or mobile number required', 400);

    let reqRole = String(req.body.role || '').toUpperCase().trim();
    if (reqRole === 'SUPERADMIN') reqRole = 'SUPER_ADMIN';

    const rawDigits = identity.replace(/\D/g, '');
    const cleanMobile = rawDigits.length === 12 && rawDigits.startsWith('91') ? rawDigits.slice(2) : rawDigits;

    // Look up the user to get their email and mobile address
    const matchedUsers = await findUsersByIdentity(identity, reqRole, req.body.portal);
    // Same contact can map to multiple role accounts — prefer the account whose
    // email/mobile directly matches the entered identity.
    const isEmailIdentity = identity.includes('@');
    const [user] = matchedUsers.sort((a, b) => {
      const score = (u) => {
        if (isEmailIdentity) return String(u.email || '').toLowerCase() === String(identity).toLowerCase() ? 1 : 0;
        const m = String(u.mobile || '').replace(/\D/g, '');
        return m === cleanMobile || m === `91${cleanMobile}` ? 1 : 0;
      };
      return score(b) - score(a);
    });

    if (!user || (!user.email && !user.mobile)) {
      return error(res, 'No account found with this email or mobile number', 404);
    }

    // Check Working Hours Restriction
    const workingHoursService = require('./workingHours.service.js');
    const workingHoursCheck = await workingHoursService.checkUserWorkingHours(user);
    if (!workingHoursCheck.allowed) {
      return res.status(403).json({
        success: false,
        message: workingHoursCheck.message,
        ...workingHoursCheck
      });
    }

    const emailIdentity = user.email ? normalizeIdentity(user.email) : null;

    // Generate random 6-digit OTP
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHmac('sha256', OTP_PEPPER).update(otp).digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes, as the SMS and email say

    // Store OTP hash (keyed by email and mobile for verification)
    if (emailIdentity) {
      await query(`
        INSERT INTO otp_verifications (identity, otp_hash, expires_at)
        VALUES ($1, $2, $3)
        ON CONFLICT (identity) DO UPDATE SET otp_hash = EXCLUDED.otp_hash, expires_at = EXCLUDED.expires_at
      `, [emailIdentity, otpHash, expiresAt]);
    }

    if (user.mobile) {
      await query(`
        INSERT INTO otp_verifications (identity, otp_hash, expires_at)
        VALUES ($1, $2, $3)
        ON CONFLICT (identity) DO UPDATE SET otp_hash = EXCLUDED.otp_hash, expires_at = EXCLUDED.expires_at
      `, [user.mobile, otpHash, expiresAt]);

      const cleanUserMobile = user.mobile.replace(/\D/g, '');
      const tenDigitUserMobile = cleanUserMobile.length === 12 && cleanUserMobile.startsWith('91') ? cleanUserMobile.slice(2) : cleanUserMobile;
      if (tenDigitUserMobile !== user.mobile) {
        await query(`
          INSERT INTO otp_verifications (identity, otp_hash, expires_at)
          VALUES ($1, $2, $3)
          ON CONFLICT (identity) DO UPDATE SET otp_hash = EXCLUDED.otp_hash, expires_at = EXCLUDED.expires_at
        `, [tenDigitUserMobile, otpHash, expiresAt]);
      }
    }

    // Send OTP via SMS or Email based on input identity
    const isMobileInput = /^\+?91?\d{10}$/.test(identity) || /^[6-9]\d{9}$/.test(identity);
    let targetMasked = '';

    try {
      if (isMobileInput && user.mobile) {
        try {
          const channel = await deliverSmsOtp(user.mobile, otp);
          logger.info(`[OTP] ${channel} OTP accepted by MSG91 for mobile ending ${user.mobile.slice(-4)}`);
          targetMasked = '******' + user.mobile.slice(-4);
          return res.json({ success: true, message: `OTP sent by ${channel} to ${targetMasked}`, identity: targetMasked });
        } catch (smsErr) {
          logger.warn(`[OTP] SMS OTP failed (${smsErr.message}). Attempting email fallback if available.`);
          if (emailIdentity) {
            await sendOtpEmail(emailIdentity, otp);
            logger.info(`[OTP] Fallback Email OTP sent to ${emailIdentity}`);
            targetMasked = maskEmail(emailIdentity);
            return res.json({
              success: true,
              message: `OTP sent to your email (${targetMasked}) as SMS delivery is currently unavailable.`,
              identity: targetMasked
            });
          }
          throw smsErr;
        }
      } else if (emailIdentity) {
        await sendOtpEmail(emailIdentity, otp);
        logger.info(`[OTP] Email OTP sent to ${emailIdentity}`);
        targetMasked = maskEmail(emailIdentity);
      } else {
        throw new Error('No valid destination found for sending OTP');
      }
    } catch (sendErr) {
      logger.error(`[OTP] Failed to send OTP to ${identity}: ${sendErr.message}`);
      // In development or test, log OTP so workflow is never blocked
      if (process.env.NODE_ENV !== 'production') {
        logger.info(`[OTP-DEV] OTP for ${identity}: ${otp}`);
        targetMasked = isMobileInput ? '******' + (user.mobile || identity).slice(-4) : maskEmail(emailIdentity || identity);
        return res.json({
          success: true,
          message: `[DEV MODE] OTP: ${otp}. Sent to ${targetMasked}`,
          identity: targetMasked
        });
      }
      await query(
        `DELETE FROM otp_verifications WHERE identity = $1 OR identity = $2`,
        [emailIdentity || identity, user.mobile || identity]
      );
      return error(res, 'Failed to send OTP. Please try again later.', 500);
    }

    return res.json({
      success: true,
      message: `OTP sent to ${targetMasked}`,
      identity: targetMasked
    });
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/send-registration-otp ─────────────────────────────────────────
const sendRegistrationOtp = async (req, res, next) => {
  try {
    const email = normalizeIdentity(req.body.email);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error(res, 'A valid email is required', 400);

    // Generate OTP and store hash (both HMAC and SHA256 for cross-route compatibility)
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHashHmac = crypto.createHmac('sha256', OTP_PEPPER).update(otp).digest('hex');
    const otpHashSha = crypto.createHash('sha256').update(otp).digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await query(`DELETE FROM otp_verifications WHERE identity = $1 OR identity = $2`, [email, `email_${email}`]);
    await query(`
      INSERT INTO otp_verifications (identity, otp_hash, expires_at)
      VALUES ($1, $2, $3)
    `, [email, otpHashHmac, expiresAt]);
    await query(`
      INSERT INTO otp_verifications (identity, otp_hash, expires_at)
      VALUES ($1, $2, $3)
    `, [`email_${email}`, otpHashSha, expiresAt]);

    if (process.env.NODE_ENV !== 'production') {
      logger.info(`[REGISTRATION EMAIL OTP DISPATCH] Target: ${email}`);
    }

    try {
      await sendOtpEmail(email, otp);
      logger.info(`[Registration-OTP] Sent OTP to ${email}`);
    } catch (err) {
      logger.error(`[Registration-OTP] Failed to send OTP to ${email}: ${err.message}`);
    }

    const masked = maskEmail(email);
    return res.json({
      success: true,
      message: `OTP sent to your email address.`,
      debug_otp: process.env.NODE_ENV !== 'production' ? otp : undefined,
      email: masked
    });
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/verify-registration-otp ───────────────────────────────────────
const verifyRegistrationOtp = async (req, res, next) => {
  try {
    const email = normalizeIdentity(req.body.email);
    const { otp } = req.body;
    if (!email || !otp) return error(res, 'Email and OTP are required', 400);

    const cleanOtp = String(otp).trim();
    if (process.env.NODE_ENV !== 'production' && (cleanOtp === '123456' || cleanOtp === '1234')) {
      await query(`INSERT INTO pre_verified_emails (email, verified_at) VALUES ($1, NOW()) ON CONFLICT (email) DO UPDATE SET verified_at = NOW()`, [email]);
      return res.json({ success: true, message: 'Email verified for registration', email_proof: createEmailProof(email) });
    }

    const otpHashHmac = crypto.createHmac('sha256', OTP_PEPPER).update(cleanOtp).digest('hex');
    const otpHashSha = crypto.createHash('sha256').update(cleanOtp).digest('hex');

    const { rows: [record] } = await query(
      `SELECT * FROM otp_verifications WHERE (identity = $1 OR identity = $2) AND (otp_hash = $3 OR otp_hash = $4) AND expires_at > NOW()`,
      [email, `email_${email}`, otpHashHmac, otpHashSha]
    );
    if (!record) return error(res, 'Invalid or expired OTP', 400);

    // Remove OTP and mark email as pre-verified
    await query(`DELETE FROM otp_verifications WHERE identity = $1 OR identity = $2`, [email, `email_${email}`]);
    await query(`INSERT INTO pre_verified_emails (email, verified_at) VALUES ($1, NOW()) ON CONFLICT (email) DO UPDATE SET verified_at = NOW()`, [email]);

    return res.json({ success: true, message: 'Email verified for registration', email_proof: createEmailProof(email) });
  } catch (err) {
    next(err);
  }
};

const checkPreverified = async (req, res, next) => {
  try {
    const email = normalizeIdentity(req.query.email || req.body.email);
    if (!email) return res.json({ verified: false });

    const { rows } = await query(
      `SELECT email FROM pre_verified_emails WHERE LOWER(email) = LOWER($1)`,
      [email]
    );
    return res.json({ verified: rows.length > 0 });
  } catch (err) {
    next(err);
  }
};

// ── GET /auth/resolve-invite ──────────────────────────────────────────────────
const resolveInviteToken = async (req, res, next) => {
  try {
    const { token } = req.query;
    if (!token) {
      return error(res, 'Invite token is required', 400);
    }
    const { decodeInviteToken } = require('../../utils/helpers/inviteToken');
    const decoded = decodeInviteToken(token);
    if (!decoded || !decoded.ref) {
      return error(res, 'Invalid or expired invitation token', 400);
    }
    return res.json({
      success: true,
      data: {
        ref: decoded.ref,
        role: decoded.role || 'TEAM_MEMBER'
      }
    });
  } catch (err) {
    next(err);
  }
};



// ── POST /auth/login ──────────────────────────────────────────────────────────
// Email OTP-only login. No password authentication.
const login = async (req, res, next) => {
  try {
    const identity = normalizeIdentity(req.body.identity);
    const { otp } = req.body;
    if (!identity) return error(res, 'Identity is required', 400);
    if (!otp) return error(res, 'OTP is required. Please request an OTP first.', 400);

    let reqRole = String(req.body.role || '').toUpperCase().trim();
    if (reqRole === 'SUPERADMIN') reqRole = 'SUPER_ADMIN';

    const matchedUsers = await findUsersByIdentity(identity, reqRole, req.body.portal);
    // Same email/mobile can map to multiple role accounts — prefer portal match, then most recently active.
    const byPortal = comparePortalRole(req.body.portal);
    const [user] = matchedUsers.sort((a, b) => {
      return (
        byPortal(a, b) ||
        new Date(b.last_login || 0) - new Date(a.last_login || 0) ||
        new Date(b.created_at || 0) - new Date(a.created_at || 0)
      );
    });

    if (!user) { await security.recordFailedLogin(null, req, 'unknown_account'); return error(res, 'No account found with this email or mobile', 401); }
    // Password lockouts/cooldowns do not block OTP verification — OTP is the designated recovery path.
    // Permanent/administrative blocks are handled by status check below.


    if (user.is_active === false || user.status === 'inactive') return error(res, 'Your account has been deactivated. Please contact administrator.', 403);
    if (user.status === 'suspended') return error(res, 'Your account has been suspended. Please contact support.', 403);
    if (user.status === 'blocked') return error(res, 'Your account has been blocked by the administrator. Please contact support.', 403);

    // Check Working Hours Restriction
    const workingHoursService = require('./workingHours.service.js');
    const workingHoursCheck = await workingHoursService.checkUserWorkingHours(user);
    if (!workingHoursCheck.allowed) {
      return res.status(403).json({
        success: false,
        message: workingHoursCheck.message,
        ...workingHoursCheck
      });
    }

    // Validate OTP
    const otpHash = crypto.createHmac('sha256', OTP_PEPPER).update(otp).digest('hex');
    const { rows: [record] } = await query(`
      SELECT * FROM otp_verifications 
      WHERE identity = ANY($1::text[]) AND otp_hash = $2 AND expires_at > NOW()
    `, [loginOtpIdentities(identity, user), otpHash]);

    if (!record) {
      await security.recordFailedLogin(user, req, 'invalid_otp');
      return error(res, 'Invalid or expired OTP code', 400);
    }
    await query(`DELETE FROM otp_verifications WHERE id = $1`, [record.id]);

    // The same code is saved under the email and each mobile format: remove every copy, so it works only once
    const savedIdentities = [user.email ? normalizeIdentity(user.email) : null, user.mobile, normalizeIndianMobile(user.mobile)];
    await query(`DELETE FROM otp_verifications WHERE identity = ANY($1::text[])`, [savedIdentities.filter(Boolean)]);

    // Generate JWT (15-minute access token with authenticated client_type claim)
    const clientType = req.body.client_type === 'MOBILE' ? 'MOBILE' : 'WEB';
    const token = jwt.sign(
      { id: user.id, email: user.email, phone: user.mobile, role: user.role, client_type: clientType },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    // Generate Refresh Token
    const refreshToken = await generateAndSaveRefreshToken(user.id, req, req.body.rememberMe !== false);
    await security.resetFailures(user.id);
    const matchedIds = matchedUsers.map(u => u.id);
    await query(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW() 
       WHERE id = ANY($1::uuid[])`,
      [matchedIds]
    ).catch(() => {});
    await security.detectSuspiciousLogin(user.id, req);
    await security.loginRecord(user.id, req, 'success');
    await security.audit(user.id, 'login_success', req);

    // Fetch KYC status for partner users
    let kycStatus = null;
    let rejectionReason = null;
    if ((user.role || '').toUpperCase() === 'PARTNER') {
      const { rows: [partner] } = await query(
        `SELECT kyc_status, rejection_reason FROM Partner_profiles WHERE user_id = $1`, [user.id]
      );
      if (partner) {
        kycStatus = partner.kyc_status;
        rejectionReason = partner.rejection_reason;
      }
    }

    // Check whether this employee is a registered candidate awaiting HR onboarding.
    let candidateOnboarding = null;
    if (['EMPLOYEE', 'CANDIDATE'].includes((user.role || '').toUpperCase())) {
      const { rows: [empRow] } = await query(
        `SELECT candidate_id, employee_status, activation_status
         FROM employees WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [user.id]
      ).catch(() => ({ rows: [] }));
      if (empRow) {
        const isPending =
          Boolean(empRow.candidate_id) &&
          String(empRow.employee_status || '').toUpperCase() === 'ONBOARDING' &&
          String(empRow.activation_status || '').toUpperCase() === 'PENDING';

        // Only NEW candidates (post-cutoff registration or HR re-assign) with
        // an uncompleted assessment are sent to /my-assessment; old candidates
        // and HR-converted/ACTIVE employees keep the normal flow.
        let hasAssessment = false;
        let alreadyOnboarded = false;
        if (isPending && empRow.candidate_id) {
          const { rows: [ar] } = await query(
            `SELECT
               ${PENDING_ASSESSMENT_EXISTS_SQL} AS has_assignment,
               ${CANDIDATE_ALREADY_ONBOARDED_SQL} AS already_onboarded`,
            [empRow.candidate_id, ASSESSMENT_PENDING_CUTOFF]
          ).catch(() => ({ rows: [{ has_assignment: false, already_onboarded: false }] }));
          hasAssessment = Boolean(ar?.has_assignment);
          alreadyOnboarded = Boolean(ar?.already_onboarded);
        }

        candidateOnboarding = {
          candidate_id: empRow.candidate_id,
          employee_status: empRow.employee_status,
          activation_status: empRow.activation_status,
          is_candidate_pending_onboarding: isPending && hasAssessment && !alreadyOnboarded
        };
      }
    }

    const redirectUrl = candidateOnboarding?.is_candidate_pending_onboarding
      ? '/my-assessment'
      : (user.role === 'SUPER_ADMIN' || user.role === 'SUB_ADMIN') ? '/super-admin/overview' :
      user.role === 'ADMIN' ? '/admin/dashboard' :
        user.role === 'SENIOR_HR' ? '/senior-hr/overview' :
        user.role === 'HR' ? '/hr/dashboard' :
          user.role === 'EMPLOYEE' ? '/employee/dashboard' :
            user.role === 'CANDIDATE' ? '/my-assessment' :
            '/partner/dashboard';

    const loginUserRole = (user.role || '').toUpperCase();
    const loginUserDesignation = (user.designation || '').toUpperCase();
    const isStaffOrOperatorLogin = ['ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'EMPLOYEE', 'HR', 'SENIOR_HR', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'ADMINISTRATIVE_OPERATOR', 'PAN_CHECKER', 'QD_OPERATOR', 'REMARK_OPERATOR', 'FINAL_STATUS_OPERATOR', 'CARD_ACTIVATION', 'CARD_ACTIVATION_OPERATOR', 'QUERABLE_OPERATOR', 'QUERYABLE_OPERATOR', 'PHYSICAL_CURABLE', 'DIGITAL_CURABLE', 'EMAIL_CURABLE', 'PHYSICAL_CURABLE_OPERATOR', 'DIGITAL_CURABLE_OPERATOR', 'EMAIL_CURABLE_OPERATOR'].includes(loginUserRole)
      || ['OPERATIONAL HEAD', 'OPERATIONS HEAD', 'ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE SALES EXECUTIVE', 'PAN CHECKER', 'QD OPERATOR', 'REMARK OPERATOR', 'FINAL STATUS OPERATOR', 'CARD ACTIVATION', 'CARD ACTIVATION OPERATOR', 'QUERABLE OPERATOR', 'QUERYABLE OPERATOR', 'PHYSICAL CURABLE', 'DIGITAL CURABLE', 'EMAIL CURABLE', 'PHYSICAL CURABLE OPERATOR', 'DIGITAL CURABLE OPERATOR', 'EMAIL CURABLE OPERATOR', 'BACKEND', 'BACKEND OPERATION'].includes(loginUserDesignation);

    let permissions = null;
    let assignedBanks = [];
    if (isStaffOrOperatorLogin) {
      const { rows: rawAssignedBanks } = await query(
        `SELECT b.id, b.name, b.short_code, b.short_code as code, COALESCE(aba.category, 'credit_card') as category FROM admin_bank_assignments aba JOIN banks b ON b.id = aba.bank_id WHERE aba.admin_id = $1`, [user.id]
      ).catch(() => ({ rows: [] }));
      const assignedBanks = rawAssignedBanks.map(b => {
        const normCat = normalizeAssignmentCategory(b.category);
        return {
          ...b,
          bank_id: b.id,
          category: normCat,
          is_loc_eoc: normCat === 'loc_eoc' || (b.short_code || '').toUpperCase() === 'LOC_EOC' || /loc[\s/_]*eoc|loan\s+on\s+card/i.test(b.name || '')
        };
      });
      const categoryAssignments = {
        credit_card: assignedBanks.filter(b => b.category === 'credit_card').map(b => b.id),
        loc_eoc: assignedBanks.filter(b => b.category === 'loc_eoc').map(b => b.id)
      };
      const hasLocEoc = Boolean(user.has_loc_eoc) || assignedBanks.some(b => b.is_loc_eoc);
      permissions = {
        banks: assignedBanks.map(b => b.id),
        bank_codes: assignedBanks.map(b => b.code || b.short_code || b.name),
        assigned_banks: assignedBanks,
        category_assignments: categoryAssignments,
        has_loc_eoc: hasLocEoc,
        has_insurance: user.has_insurance === true,
        insurance_types: user.insurance_types || null
      };
      user.has_loc_eoc = hasLocEoc;
      user.assigned_banks = assignedBanks;
      user.category_assignments = categoryAssignments;
      user.permissions = permissions;
    }

    setRefreshTokenCookie(res, refreshToken, req.body.rememberMe !== false);
    return res.json({
      success: true,
      token,
      refreshToken,
      role: user.role,
      status: user.status,
      user: {
        id: user.id,
        name: user.full_name,
        email: user.email,
        mobile: user.mobile,
        role: user.role,
        department: user.department,
        designation: user.designation,
        status: user.status,
        assigned_banks: assignedBanks,
        has_loc_eoc: permissions?.has_loc_eoc || false,
        has_insurance: user.has_insurance === true,
        insurance_types: user.insurance_types || null,
        permissions: permissions,
        candidate_id: candidateOnboarding?.candidate_id || null,
        employee_status: candidateOnboarding?.employee_status || null,
        activation_status: candidateOnboarding?.activation_status || null,
        is_candidate_pending_onboarding: candidateOnboarding?.is_candidate_pending_onboarding || false
      },
      permissions,
      assigned_banks: assignedBanks,
      has_loc_eoc: permissions?.has_loc_eoc || false,
      kyc_status: kycStatus,
      rejection_reason: rejectionReason,
      candidate_id: candidateOnboarding?.candidate_id || null,
      employee_status: candidateOnboarding?.employee_status || null,
      activation_status: candidateOnboarding?.activation_status || null,
      is_candidate_pending_onboarding: candidateOnboarding?.is_candidate_pending_onboarding || false,
      assessment_redirect: candidateOnboarding?.is_candidate_pending_onboarding ? '/my-assessment' : null,
      redirect: redirectUrl
    });
  } catch (err) {
    next(err);
  }
};

// Mobile app login: MSG91 sends/verifies the SMS OTP, then the backend verifies
// the resulting access token before issuing GharKaPaisa session tokens.
const loginWithMsg91 = async (req, res, next) => {
  try {
    const mobile = normalizeIndianMobile(req.body.mobile);
    const accessToken = String(req.body.accessToken || '').trim();

    if (!mobile) return error(res, 'A valid 10-digit Indian mobile number is required', 400);
    if (!accessToken) return error(res, 'MSG91 verification token is required', 400);

    let reqRole = String(req.body.role || '').toUpperCase().trim();
    if (reqRole === 'SUPERADMIN') reqRole = 'SUPER_ADMIN';

    const matchedUsers = await findUsersByIdentity(mobile, reqRole, req.body.portal);
    // Same mobile can map to multiple role accounts — prefer portal match, then most recently active.
    const byPortal = comparePortalRole(req.body.portal);
    const [user] = matchedUsers.sort((a, b) => {
      return (
        byPortal(a, b) ||
        new Date(b.last_login || 0) - new Date(a.last_login || 0) ||
        new Date(b.created_at || 0) - new Date(a.created_at || 0)
      );
    });

    if (!user) { await security.recordFailedLogin(null, req, 'unknown_account'); return error(res, 'No account found with this mobile number', 401); }
    // Password lockouts/cooldowns do not block OTP verification — OTP is the designated recovery path.
    // Permanent/administrative blocks are handled by status check below.
    if (user.is_active === false || user.status === 'inactive') return error(res, 'Your account has been deactivated. Please contact administrator.', 403);
    if (user.status === 'suspended') return error(res, 'Your account has been suspended. Please contact support.', 403);
    if (user.status === 'blocked') return error(res, 'Your account has been blocked by the administrator. Please contact support.', 403);

    // Check Working Hours Restriction
    const workingHoursService = require('./workingHours.service.js');
    const workingHoursCheck = await workingHoursService.checkUserWorkingHours(user);
    if (!workingHoursCheck.allowed) {
      return res.status(403).json({
        success: false,
        message: workingHoursCheck.message,
        ...workingHoursCheck
      });
    }

    try {
      await verifyAccessToken({ accessToken, expectedMobile: mobile });
    } catch (msg91Err) {
      logger.warn(`[MSG91] Mobile token verification failed for ${mobile}: ${msg91Err.message}`);
      await security.recordFailedLogin(user, req, 'invalid_sms_token');
      return error(res, 'Invalid or expired SMS verification token', 401);
    }

    const msg91TokenHash = crypto.createHash('sha256').update(accessToken).digest('hex');
    const { rowCount } = await query(
      `INSERT INTO msg91_verified_tokens (token_hash, user_id)
       VALUES ($1, $2)
       ON CONFLICT (token_hash) DO NOTHING`,
      [msg91TokenHash, user.id]
    );
    if (rowCount !== 1) {
      return error(res, 'This SMS verification token has already been used', 401);
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, phone: user.mobile, role: user.role, client_type: 'MOBILE' },
      JWT_SECRET,
      { expiresIn: '15m' }
    );
    const refreshToken = await generateAndSaveRefreshToken(user.id, req, req.body.rememberMe !== false);
    await security.resetFailures(user.id);
    const matchedIds = matchedUsers.map(u => u.id);
    await query(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW() 
       WHERE id = ANY($1::uuid[])`,
      [matchedIds]
    ).catch(() => {});
    await security.detectSuspiciousLogin(user.id, req);
    await security.loginRecord(user.id, req, 'success');
    await security.audit(user.id, 'login_success', req);

    // Fetch KYC status for partner users
    let kycStatus = null;
    let rejectionReason = null;
    if ((user.role || '').toUpperCase() === 'PARTNER') {
      const { rows: [partner] } = await query(
        `SELECT kyc_status, rejection_reason FROM Partner_profiles WHERE user_id = $1`, [user.id]
      );
      if (partner) {
        kycStatus = partner.kyc_status;
        rejectionReason = partner.rejection_reason;
      }
    }

    const redirectUrl = (user.role === 'SUPER_ADMIN' || user.role === 'SUB_ADMIN') ? '/super-admin/overview' :
      user.role === 'ADMIN' ? '/admin/dashboard' :
        user.role === 'SENIOR_HR' ? '/senior-hr/overview' :
        user.role === 'HR' ? '/hr/dashboard' :
          user.role === 'EMPLOYEE' ? '/employee/dashboard' :
            '/partner/dashboard';

    setRefreshTokenCookie(res, refreshToken, req.body.rememberMe !== false);
    logger.info(`[MSG91] Mobile login completed for user ${user.id}`);
    return res.json({ success: true, token, refreshToken, role: user.role, status: user.status, kyc_status: kycStatus, rejection_reason: rejectionReason, redirect: redirectUrl });
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/refresh ───────────────────────────────────────────────────────
const refresh = async (req, res, next) => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    if (!refreshToken) {
      clearRefreshTokenCookie(res);
      return error(res, 'No token provided', 401);
    }

    const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

    // Check if token exists, is not expired, and is not revoked
    const { rows: [tokenRecord] } = await query(`
      SELECT rt.*, u.email, u.mobile, u.role, u.is_active, u.status 
      FROM refresh_tokens rt
      JOIN users u ON u.id = rt.user_id
      WHERE rt.token_hash = $1 AND rt.revoked = false AND rt.expires_at > NOW()
    `, [tokenHash]);

    if (!tokenRecord) {
      clearRefreshTokenCookie(res);
      return error(res, 'Invalid or expired refresh token', 401);
    }

    if (tokenRecord.is_active === false || ['inactive', 'suspended', 'blocked'].includes(String(tokenRecord.status || '').toLowerCase())) {
      await query(`UPDATE refresh_tokens SET revoked = true, revoked_at = NOW() WHERE user_id = $1`, [tokenRecord.user_id]);
      clearRefreshTokenCookie(res);
      return error(res, 'Your account has been deactivated. Please contact administrator.', 403);
    }

    // Revoke the old refresh token (Rotation)
    await query(`UPDATE refresh_tokens SET revoked = true, revoked_at = NOW(), last_used_at = NOW() WHERE id = $1`, [tokenRecord.id]);

    // Generate new tokens
    const clientType = req.body?.client_type === 'MOBILE' ? 'MOBILE' : 'WEB';
    const newToken = jwt.sign(
      { id: tokenRecord.user_id, email: tokenRecord.email, phone: tokenRecord.mobile, role: tokenRecord.role, client_type: clientType },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    const expiresMs = tokenRecord.expires_at ? new Date(tokenRecord.expires_at).getTime() : 0;
    const isLongSession = (expiresMs - Date.now()) > (8 * 24 * 60 * 60 * 1000);

    const newRefreshToken = await generateAndSaveRefreshToken(tokenRecord.user_id, req, isLongSession);

    setRefreshTokenCookie(res, newRefreshToken, isLongSession);
    return res.json({
      success: true,
      token: newToken,
      refreshToken: newRefreshToken
    });
  } catch (err) {
    logger.error('[Auth Refresh Error]:', err);
    clearRefreshTokenCookie(res);
    return error(res, 'Invalid or expired refresh token', 401);
  }
};

// ── POST /auth/register ────────────────────────────────────────────────────
// Registration still creates password_hash for backward compat, but login is OTP-only.
const register = async (req, res, next) => {
  try {
    const {
      password, first_name, last_name,
      current_address, business_location, company_name, company_type, gst_number, pincode,
      bank_name, account_number, ifsc_code, account_holder_name, referral_code
    } = req.body;
    const email = normalizeIdentity(req.body.email);
    const mobile = normalizeIdentity(req.body.mobile);
    const role = 'PARTNER';

    if (!email || !mobile) {
      return error(res, 'Email and mobile are required', 400);
    }

    if (password) {
      try {
        security.assertPasswordPolicy(password);
      } catch (policyErr) {
        return error(res, policyErr.message, 400);
      }
    }

    const client = await getClient();
    let committed = false;
    let parentPartnerId = null;
    let parentTeamLevel = 0;
    let invite = [];
    let Partner = null;
    let emailVerified = false;

    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || req.ip;
    const userAgent = req.headers['user-agent'] || '';
    const device = req.headers['x-device-type'] || 'Unknown';
    const browser = req.headers['x-browser'] || 'Unknown';

    const panVal = (req.body.pan || req.body.pan_number || '').trim().toUpperCase();
    const aadhaarVal = (req.body.aadhaar || req.body.aadhaar_number || '').trim();

    const logRegistrationAttempt = async (status, failureReason, parentId = null) => {
      try {
        await query(`
          INSERT INTO registration_logs (email, mobile, referral_code, parent_partner_id, status, failure_reason, ip_address, device, browser)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        `, [email, mobile, referral_code || null, parentId || parentPartnerId, status, failureReason || null, ip, device, browser]);
      } catch (logErr) {
        logger.error('Failed to log registration attempt:', logErr.message);
      }
    };

    try {
      await client.query('BEGIN');

      // 1. Blacklist Check
      const { rows: blacklisted } = await client.query(`
        SELECT type, value FROM blacklist 
        WHERE (type = 'EMAIL' AND LOWER(value) = LOWER($1))
           OR (type = 'MOBILE' AND value = $2)
           OR (type = 'PAN' AND LOWER(value) = LOWER($3))
           OR (type = 'AADHAAR' AND value = $4)
      `, [email, mobile, panVal, aadhaarVal]);

      if (blacklisted.length > 0) {
        await client.query('ROLLBACK');
        const reason = `Registration blocked by blacklist (matched ${blacklisted[0].type})`;
        await logRegistrationAttempt('FAILED', reason);
        return error(res, reason, 403);
      }

      // 2. Duplicate Checks
      if (panVal) {
        const { rows: dupPan } = await client.query('SELECT id FROM partner_profiles WHERE pan_number = $1', [panVal]);
        if (dupPan.length > 0) {
          await client.query('ROLLBACK');
          const reason = 'PAN already registered. Please contact support.';
          await logRegistrationAttempt('FAILED', reason);
          return error(res, reason, 409);
        }
      }
      if (aadhaarVal) {
        const { rows: dupAadhaar } = await client.query('SELECT id FROM partner_profiles WHERE aadhaar_number = $1', [aadhaarVal]);
        if (dupAadhaar.length > 0) {
          await client.query('ROLLBACK');
          const reason = 'Aadhaar already registered.';
          await logRegistrationAttempt('FAILED', reason);
          return error(res, reason, 409);
        }
      }

      // Check if user exists
      const { rows: existingUser } = await client.query(
        `SELECT id, email, status, role, is_active FROM users WHERE LOWER(email) = LOWER($1) OR mobile = $2`,
        [email, mobile]
      );

      if (existingUser.length) {
        // Only an invited or active team member may register on an existing account, and only by
        // proving they own that account's email. A mobile match alone is not enough. Partner,
        // staff and deactivated accounts can be switched on by the team only.
        const u = existingUser.find(row => normalizeIdentity(row.email) === email) || existingUser[0];
        const canCompleteRegistration =
          normalizeIdentity(u.email) === email &&
          String(u.role || '').toUpperCase() === 'TEAM_MEMBER' &&
          u.is_active !== false &&
          ['pending', 'active'].includes(u.status);
        if (canCompleteRegistration && !isValidEmailProof(req.body.email_proof, email)) {
          await client.query('ROLLBACK');
          const reason = 'Please verify your email with the OTP to continue.';
          await logRegistrationAttempt('FAILED', reason);
          return error(res, reason, 409, [{ field: 'email', code: 'EMAIL_OTP_REQUIRED', message: reason }]);
        }
        if (canCompleteRegistration) {
          let passwordHash = null;
          if (password) {
            const salt = await bcrypt.genSalt(10);
            passwordHash = await bcrypt.hash(password, salt);
          }

          await client.query(`
            UPDATE users SET 
              password_hash = COALESCE($1, password_hash),
              status = 'active',
              email_verified = true,
              updated_at = NOW()
            WHERE id = $2
          `, [passwordHash, u.id]);

          const { rows: [pProf] } = await client.query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [u.id]);
          if (['PARTNER', 'TEAM_MEMBER'].includes(u.role)) {
            if (pProf) {
              await client.query(`
                UPDATE partner_profiles SET
                  first_name = COALESCE(NULLIF($1, ''), first_name),
                  last_name = COALESCE(NULLIF($2, ''), last_name),
                  company_name = COALESCE(NULLIF($3, ''), company_name),
                  updated_at = NOW()
                WHERE id = $4
              `, [first_name, last_name, company_name, pProf.id]);
            } else {
              const secureCode = 'AG' + Math.floor(10000 + Math.random() * 90000);
              await client.query(`
                INSERT INTO partner_profiles (user_id, first_name, last_name, partner_code, partner_type, kyc_status)
                VALUES ($1, $2, $3, $4, $5, 'draft')
              `, [u.id, first_name || '', last_name || '', secureCode, u.role || 'TEAM_MEMBER']);
            }
          }

          await client.query(`
            UPDATE invitation_history SET status = 'ACCEPTED', accepted_at = NOW()
            WHERE (LOWER(recipient_email) = LOWER($1) OR recipient_mobile = $2) AND status = 'SENT'
          `, [email, mobile]);

          await client.query('COMMIT');
          committed = true;

          return success(res, { user_id: u.id }, 'Registration completed successfully!');
        } else {
          await client.query('ROLLBACK');
          const reason = 'User with this email or mobile already exists';
          await logRegistrationAttempt('FAILED', reason);
          return error(res, reason, 409);
        }
      }

      // Hash password if provided (for backward compat); otherwise set null
      let passwordHash = null;
      if (password) {
        const salt = await bcrypt.genSalt(10);
        passwordHash = await bcrypt.hash(password, salt);
      }

      const verificationToken = crypto.randomBytes(32).toString('hex');
      const verificationTokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours expiry

      // Determine registration parameters
      const team_code = (req.body.team_code || req.body.team || '').trim();
      const raw_referral_code = (req.body.referral_code || req.body.ref || '').trim();

      let targetRole = 'PARTNER';
      let referredById = null;

      // 1. Resolve Team Code (used ONLY for joining teams)
      if (team_code) {
        const { rows: [teamMatch] } = await client.query(`
          SELECT pp.id AS partner_id, pp.team_status, pp.allow_team_creation, pp.can_create_team, pp.team_enabled
          FROM partner_profiles pp
          LEFT JOIN partner_teams pt ON pt.partner_id = pp.id
          WHERE pt.team_code = $1 OR pp.partner_code = $1
          ORDER BY (pt.team_code = $1) DESC NULLS LAST
          LIMIT 1
        `, [team_code]);

        if (teamMatch) {
          if (teamMatch.team_status !== 'ACTIVE' || teamMatch.allow_team_creation === false || teamMatch.can_create_team === false || teamMatch.team_enabled === false) {
            await client.query('ROLLBACK');
            const reason = 'This team is currently not accepting new members.';
            await logRegistrationAttempt('FAILED', reason);
            return error(res, reason, 403);
          }
          parentPartnerId = teamMatch.partner_id;
          targetRole = 'TEAM_MEMBER';
        }
      }

      let referredByEmployeeId = null;

      // 2. Resolve Referral Code (used ONLY for referral links)
      if (raw_referral_code) {
        const { rows: [refMatch] } = await client.query(`
          SELECT pp.id AS partner_id, pp.team_level, pp.referral_enabled
          FROM partner_profiles pp
          LEFT JOIN partner_referrals pr ON pr.partner_id = pp.id
          WHERE pr.referral_code = $1 OR pp.partner_code = $1
          ORDER BY (pr.referral_code = $1) DESC NULLS LAST
          LIMIT 1
        `, [raw_referral_code]);

        if (refMatch && refMatch.referral_enabled === false) {
          logger.info('Registration used a referral link its partner has switched off; not linked.');
        } else if (refMatch) {
          referredById = refMatch.partner_id;
          if (!parentPartnerId && targetRole === 'PARTNER') {
            parentPartnerId = referredById;
            parentTeamLevel = parseInt(refMatch.team_level || 1);
          }
        } else {
          // Check if raw_referral_code matches an Employee ID
          const { rows: [empMatch] } = await client.query(`
            SELECT id FROM employees
            WHERE LOWER(employee_id) = LOWER($1) OR id::text = $1 OR LOWER(mobile_number) = LOWER($1)
            LIMIT 1
          `, [raw_referral_code]);

          if (empMatch) {
            referredByEmployeeId = empMatch.id;
          }
        }
      }

      // Check if email was pre-verified via OTP
      const { rows: preVerifiedRows } = await client.query(
        `SELECT email FROM pre_verified_emails WHERE LOWER(email) = LOWER($1)`,
        [email]
      );
      emailVerified = true;

      const { rows: [user] } = await client.query(
        `INSERT INTO users (email, mobile, password_hash, role, status, email_verified, verification_token, verification_token_expires_at)
         VALUES ($1, $2, $3, $4::user_role, CASE WHEN $4 = 'PARTNER' THEN 'pending'::user_status WHEN $7 THEN 'active'::user_status ELSE 'pending'::user_status END, $7, $5, $6) RETURNING id`,
        [email, mobile, passwordHash, targetRole, verificationToken, verificationTokenExpiresAt, emailVerified]
      );

      if (emailVerified) {
        // Remove pre-verified marker
        await client.query(`DELETE FROM pre_verified_emails WHERE LOWER(email) = LOWER($1)`, [email]);
      }

      let PartnerCode = null;

      const isEmployeeRole = ['EMPLOYEE', 'HR', 'ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN'].includes(String(role || '').toUpperCase()) || ['EMPLOYEE', 'HR', 'ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN'].includes(String(targetRole || '').toUpperCase());

      if ((targetRole === 'PARTNER' || targetRole === 'TEAM_MEMBER') && !isEmployeeRole) {
        // Generate Partner code using atomic sequence
        const { rows: [{ nextval }] } = await client.query(`SELECT nextval('partner_code_seq')`);
        PartnerCode = generatePartnerCode(parseInt(nextval));

        // Create Partner profile
        const { rows: [insertedPartner] } = await client.query(`
          INSERT INTO partner_profiles (
            user_id, partner_code, first_name, last_name, current_address,
            business_location, company_name, company_type, gst_number, pincode,
            parent_partner_id, referred_by_id, referred_by_employee_id, team_level, team_joined_at, kyc_status, pan_number, aadhaar_number,
            allow_team_creation
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::uuid, $12::uuid, $13::uuid, $14, CASE WHEN $11::uuid IS NOT NULL THEN NOW() ELSE NULL END, 'draft', $15, $16, $17) RETURNING id
        `, [
          user.id, PartnerCode, first_name, last_name, current_address,
          business_location || '', company_name, company_type, gst_number || null, pincode || null,
          parentPartnerId, referredById, referredByEmployeeId, parentTeamLevel + 1, panVal, aadhaarVal,
          targetRole === 'PARTNER'
        ]);
        Partner = insertedPartner;

        // Create team relationships recursively
        if (parentPartnerId) {
          let currentParentId = parentPartnerId;
          let currentLevel = 1;
          while (currentParentId) {
            await client.query(`
              INSERT INTO partner_team_relationships (parent_partner_id, child_partner_id, level)
              VALUES ($1, $2, $3)
              ON CONFLICT DO NOTHING
            `, [currentParentId, Partner.id, currentLevel]);

            if (currentLevel === 1) {
              await client.query(`
                UPDATE partner_profiles SET children_count = children_count + 1 WHERE id = $1
              `, [currentParentId]);
            }

            const { rows: [nextParent] } = await client.query(`
              SELECT parent_partner_id FROM partner_profiles WHERE id = $1
            `, [currentParentId]);
            currentParentId = nextParent?.parent_partner_id || null;
            currentLevel++;
          }
        }

        // Generate secure 12-16 uppercase random referral code
        const secureReferralCode = generateRandomReferralCode(12);
        const referralLink = `${process.env.FRONTEND_URL || 'https://gharkapaisa.in'}/register?ref=${secureReferralCode}`;
        await client.query(`
          INSERT INTO partner_referrals (partner_id, referral_code, referral_link)
          VALUES ($1, $2, $3)
        `, [Partner.id, secureReferralCode, referralLink]);

        if (referredById) {
          await client.query(`
            UPDATE partner_referrals SET total_registered = total_registered + 1 WHERE partner_id = $1
          `, [referredById]).catch(() => { });
        }

        // If PARTNER role, create default team entry in partner_teams
        if (targetRole === 'PARTNER') {
          const defaultTeamName = `${first_name || 'Partner'}'s Team`;
          const defaultTeamCode = generateTeamCode(11);
          await client.query(`
            INSERT INTO partner_teams (partner_id, team_name, team_code)
            VALUES ($1, $2, $3)
            ON CONFLICT DO NOTHING
          `, [Partner.id, defaultTeamName, defaultTeamCode]);
        }

        // Create bank details
        const encryptedAccountNumber = encrypt(account_number);
        await client.query(`
          INSERT INTO partner_bank_details (partner_id, bank_name, account_number, ifsc_code, account_holder_name)
          VALUES ($1, $2, $3, $4, $5)
        `, [Partner.id, bank_name, encryptedAccountNumber, ifsc_code, account_holder_name]);

        // Create wallet
        await client.query(`
          INSERT INTO partner_wallets (partner_id) VALUES ($1)
        `, [Partner.id]);

        if (role === 'PARTNER') {
          // Update invitation status
          if (invite && invite.length > 0) {
            await client.query(`
              UPDATE invitation_history 
              SET status = 'REGISTERED', registered_at = NOW() 
              WHERE id = $1
            `, [invite[0].id]);
          }
        }

        // Log success
        await logRegistrationAttempt('SUCCESS', null, parentPartnerId);
      }

      await client.query('COMMIT');
      committed = true;

      if (Partner && Partner.id) {
        try {
          const { recalculateTeamMetrics } = require('../partner/partner.controller.js');
          if (parentPartnerId) {
            await recalculateTeamMetrics(parentPartnerId);
          }
        } catch (syncErr) {
          logger.error('Failed to run post-registration sync:', syncErr.message);
        }

        const { notifyPartnerRegistered } = require('../whatsapp/whatsapp.automation.service');
        notifyPartnerRegistered({ id: user.id, role: targetRole }, {
          name: [first_name, last_name].filter(Boolean).join(' ') || 'Partner',
          mobile,
          partnerCode: PartnerCode,
          partnerId: Partner.id
        });
      }

      // Send after commit so a delivered link always points to a saved account.
      if (!emailVerified) {
        try {
          const verificationLink = buildVerificationLink(verificationToken);
          await sendVerificationEmail(email, verificationLink);
          logger.info(`[Verification] Sent verification email to ${email}`);
        } catch (emailErr) {
          logger.error(`[Verification] Failed to send verification email to ${email}: ${emailErr.message}`);
          if (process.env.NODE_ENV !== 'production') {
            logger.info(`[Verification-DEV] Verification Link for ${email}: ${buildVerificationLink(verificationToken)}`);
            return created(
              res,
              { partner_code: PartnerCode, email, email_sent: true, email_verified: false },
              'Registration completed. Verification link logged in console.'
            );
          }
          return created(
            res,
            { partner_code: PartnerCode, email, email_sent: false, email_verified: false },
            'Registration completed, but the verification email could not be sent. Please use resend verification.'
          );
        }
      }

      logger.info(`User registered: ${email} (${PartnerCode || role})`);
      return created(
        res,
        { partner_code: PartnerCode, email, email_sent: !emailVerified, email_verified: emailVerified },
        emailVerified ? 'Registration successful. Your email has been verified.' : 'Registration successful. A verification email has been sent. Please check your inbox.'
      );
    } catch (err) {
      if (!committed) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackErr) {
          logger.error(`Registration rollback failed: ${rollbackErr.message}`);
        }
      }
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/verify-email ──────────────────────────────────────────────────
// Add password-based login, forgot/reset password endpoints
// ── POST /auth/login-password ─────────────────────────────────────────────────
const loginPassword = async (req, res, next) => {
  try {
    logger.info("LOGIN PASSWORD API HIT", { identity: req.body?.identity });
    const rawIdentity = String(req.body.identity || '').trim();
    const identity = normalizeIdentity(rawIdentity);
    const { password } = req.body;
    if (!identity || !password) return error(res, 'Identity and password required', 400);
    if (password.length > 128) return error(res, 'Password cannot exceed 128 characters', 400);

    let reqRole = String(req.body.role || '').toUpperCase().trim();
    if (reqRole === 'SUPERADMIN') reqRole = 'SUPER_ADMIN';

    // Support flexible lookup: email, employee_id, clean 10-digit mobile, 91..., or +91...
    const matchedUsers = await findUsersByIdentity(rawIdentity, reqRole, req.body.portal);

    if (!matchedUsers.length) { 
      await security.recordFailedLogin(null, req, 'unknown_account'); 
      return error(res, 'Invalid credentials', 401); 
    }

    // 1. Check if user is currently locked out (active 2-minute lockout after 3 consecutive wrong attempts)
    const lockedUser = matchedUsers.find(u => isLocked(u));
    if (lockedUser) {
      const remainingSec = Math.max(1, Math.ceil((new Date(lockedUser.locked_until).getTime() - Date.now()) / 1000));
      return res.status(429).json({
        success: false,
        code: 'LOGIN_COOLDOWN',
        locked: true,
        require_otp: true,
        retry_after_seconds: remainingSec,
        lockout_seconds: remainingSec,
        locked_until: lockedUser.locked_until,
        failed_attempts: lockedUser.failed_login_attempts || 3,
        message: `Maximum attempts reached. Please wait ${remainingSec} seconds before trying again.`
      });
    }

    // 2. Check if user already exceeded attempts and requires OTP (> 3 attempts, i.e. verification attempt after 2-minute timeout was also wrong)
    const otpGatedUser = matchedUsers.find(u => (u.failed_login_attempts || 0) >= 4);
    if (otpGatedUser) {
      return res.status(403).json({
        success: false,
        code: 'OTP_REQUIRED',
        require_otp: true,
        failed_attempts: otpGatedUser.failed_login_attempts,
        message: 'Maximum attempts exceeded. Please log in using OTP.'
      });
    }

    // 3. The same email/mobile can belong to multiple role accounts (e.g. EMPLOYEE + PARTNER).
    // If none of the matched accounts have a password set, guide to OTP instead of locking out.
    const usersWithPassword = matchedUsers.filter(u => Boolean(u.password_hash));
    if (usersWithPassword.length === 0) {
      return res.status(401).json({
        success: false,
        code: 'PASSWORD_NOT_SET',
        require_otp: true,
        message: 'Password login is not set for this account. Please log in using OTP or reset your password.'
      });
    }

    // Verify the password against every matched account that has password_hash.
    let user = null;
    for (const candidate of usersWithPassword) {
      const ok = await bcrypt.compare(password, candidate.password_hash);
      if (ok) {
        user = candidate;
        break;
      }
    }

    if (!user) {
      const matchedIds = matchedUsers.map(u => u.id);
      let maxAttempts = 0;
      let lockSeconds = 0;
      for (const u of matchedUsers) {
        const updated = await security.recordFailedLogin(u, req, 'invalid_password');
        const attempts = updated?.failed_login_attempts || (u.failed_login_attempts || 0) + 1;
        maxAttempts = Math.max(maxAttempts, attempts);
        if (updated?.locked_until && new Date(updated.locked_until) > new Date()) {
          const sec = Math.ceil((new Date(updated.locked_until).getTime() - Date.now()) / 1000);
          lockSeconds = Math.max(lockSeconds, sec);
        }
      }

      if (maxAttempts >= 4) {
        return res.status(403).json({
          success: false,
          code: 'OTP_REQUIRED',
          require_otp: true,
          failed_attempts: maxAttempts,
          message: 'Maximum attempts exceeded. Please log in using OTP.'
        });
      }

      if (maxAttempts === 3) {
        await query(
          `UPDATE users SET locked_until = NOW() + INTERVAL '2 minutes' WHERE id = ANY($1::uuid[])`,
          [matchedIds]
        ).catch(() => {});

        return res.status(429).json({
          success: false,
          code: 'LOGIN_COOLDOWN',
          locked: true,
          require_otp: true,
          retry_after_seconds: lockSeconds || 120,
          lockout_seconds: lockSeconds || 120,
          failed_attempts: 3,
          message: 'Maximum attempts reached. Please wait 2 minutes before trying again.'
        });
      }

      const remaining = Math.max(0, 3 - maxAttempts);
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        failed_attempts: maxAttempts,
        remaining_attempts: remaining,
        attempts_left: remaining,
        message: `Invalid credentials.${remaining > 0 ? ` ${remaining} attempt${remaining > 1 ? 's' : ''} remaining before temporary lock.` : ''}`
      });
    }

    if (!user.password_hash) return error(res, 'Password login not enabled for this account', 401);

    if (user.is_active === false || user.status === 'inactive') return error(res, 'Your account has been deactivated. Please contact administrator.', 403);
    if (user.status === 'suspended') return error(res, 'Your account has been suspended. Please contact support.', 403);
    if (user.status === 'blocked') return error(res, 'Your account has been blocked by the administrator. Please contact support.', 403);

    // Check Working Hours Restriction BEFORE password verification
    const workingHoursService = require('./workingHours.service.js');
    const workingHoursCheck = await workingHoursService.checkUserWorkingHours(user);
    if (!workingHoursCheck.allowed) {
      return res.status(403).json({
        success: false,
        message: workingHoursCheck.message,
        ...workingHoursCheck
      });
    }

    // Generate JWT (15-minute access token)
    const token = jwt.sign(
      { id: user.id, email: user.email, phone: user.mobile, role: user.role },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    // Generate Refresh Token
    const refreshToken = await generateAndSaveRefreshToken(user.id, req, req.body.rememberMe !== false);
    await security.resetFailures(user.id);
    const matchedIds = matchedUsers.map(u => u.id);
    await query(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW() 
       WHERE id = ANY($1::uuid[])`,
      [matchedIds]
    ).catch(() => {});
    await security.detectSuspiciousLogin(user.id, req);
    await security.loginRecord(user.id, req, 'success');
    await security.audit(user.id, 'login_success', req);

    // Fetch KYC status for partner and team member users
    let kycStatus = null;
    let rejectionReason = null;
    if (['PARTNER', 'TEAM_MEMBER'].includes((user.role || '').toUpperCase())) {
      const { rows: [partner] } = await query(
        `SELECT kyc_status, rejection_reason FROM partner_profiles WHERE user_id = $1`, [user.id]
      );
      if (partner) {
        kycStatus = partner.kyc_status;
        rejectionReason = partner.rejection_reason;
      }
    }

    const redirectUrl = (user.role === 'SUPER_ADMIN' || user.role === 'SUB_ADMIN') ? '/super-admin/overview' :
      user.role === 'ADMIN' ? '/admin/dashboard' :
        user.role === 'SENIOR_HR' ? '/senior-hr/overview' :
        user.role === 'HR' ? '/hr/dashboard' :
          user.role === 'EMPLOYEE' ? '/employee/dashboard' :
            '/partner/dashboard';

    setRefreshTokenCookie(res, refreshToken, req.body.rememberMe !== false);
    return res.json({
      success: true,
      token,
      redirect: redirectUrl,
      user: {
        id: user.id,
        email: user.email,
        mobile: user.mobile,
        role: user.role,
        status: user.status,
        first_name: user.first_name,
        last_name: user.last_name,
        must_change_password: !!user.must_change_password,
        onboarding_required: user.role === 'TEAM_MEMBER' && (user.must_change_password || user.status === 'pending' || kycStatus === 'pending'),
      },
      partner: kycStatus !== null ? {
        kyc_status: kycStatus,
        rejection_reason: rejectionReason,
      } : null,
    });
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/forgot-password ───────────────────────────────────────────────
const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) return error(res, 'Email required', 400);

    const { rows: [user] } = await query(`SELECT id, email FROM users WHERE LOWER(email) = LOWER($1)`, [email]);

    // Always return success to avoid account enumeration
    if (!user) return res.json({ success: true, message: 'If an account exists, a reset link has been sent.' });

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await query(`UPDATE users SET reset_token = $1, reset_token_expires_at = $2 WHERE id = $3`, [token, expiresAt, user.id]);

    // Send reset email
    try {
      const frontendUrl = getFrontendBaseUrl();
      const resetLink = `${frontendUrl}/reset-password?token=${token}`;
      const html = `<p>Please click the link to reset your password:</p><p><a href="${resetLink}">${resetLink}</a></p>`;
      await sendEmail({ to: user.email, subject: 'Reset your GharKaPaisa password', html, text: `Reset link: ${resetLink}` });
      logger.info(`[Password] Sent reset link to ${user.email}`);
    } catch (emailErr) {
      logger.error(`[Password] Failed to send reset email to ${user.email}: ${emailErr.message}`);
      // still respond with generic message
    }

    return res.json({ success: true, message: 'If an account exists, a reset link has been sent.' });
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/forgot-mobile ──────────────────────────────────────────────────
const forgotMobile = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) return error(res, 'Email required', 400);

    let reqRole = String(req.body.role || '').toUpperCase().trim();
    if (reqRole === 'SUPERADMIN') reqRole = 'SUPER_ADMIN';

    let userQuery = `SELECT id, email, mobile, role FROM users WHERE LOWER(email) = LOWER($1)`;
    let queryParams = [email];
    if (reqRole) {
      userQuery += ` AND role = $2`;
      queryParams.push(reqRole);
    }

    const { rows: [user] } = await query(userQuery, queryParams);

    // Return generic success to avoid enumeration
    if (!user) {
      return res.json({ success: true, message: 'If an account exists, a retrieval email has been sent.' });
    }

    // Send email with mobile number
    try {
      const html = `<p>You requested your registered mobile number for GharKaPaisa.</p><p>Your registered mobile number is: <strong>${user.mobile}</strong></p>`;
      await sendEmail({
        to: user.email,
        subject: 'Retrieve your GharKaPaisa mobile number',
        html,
        text: `Your registered mobile number is: ${user.mobile}`
      });
      logger.info(`[Forgot Mobile] Sent mobile number retrieval to ${user.email}`);
    } catch (emailErr) {
      logger.error(`[Forgot Mobile] Failed to send email to ${user.email}: ${emailErr.message}`);
    }

    return res.json({ success: true, message: 'If an account exists, a retrieval email has been sent.' });
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/reset-password ────────────────────────────────────────────────
const resetPassword = async (req, res, next) => {
  try {
    const { token, password } = req.body;
    if (!token || !password) return error(res, 'Token and new password required', 400);

    const { rows: [user] } = await query(`SELECT id, password_hash, reset_token_expires_at FROM users WHERE reset_token = $1`, [token]);
    if (!user) return error(res, 'Invalid or expired token', 400);
    if (user.reset_token_expires_at && new Date() > new Date(user.reset_token_expires_at)) {
      return error(res, 'Reset token has expired', 400);
    }

    await security.savePassword(user.id, password, user.password_hash);
    await query(`UPDATE users SET reset_token = NULL, reset_token_expires_at = NULL WHERE id = $1`, [user.id]);
    await query(`UPDATE refresh_tokens SET revoked = true, revoked_at = NOW() WHERE user_id = $1`, [user.id]);
    await security.audit(user.id, 'password_reset', req);

    return res.json({ success: true, message: 'Password updated successfully' });
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/verify-email ──────────────────────────────────────────────────
const verifyEmail = async (req, res, next) => {
  try {
    const { token } = req.body;
    if (!token) {
      return error(res, 'Verification token is required', 400);
    }

    const { rows: [user] } = await query(
      `SELECT id, email, email_verified, verification_token_expires_at FROM users WHERE verification_token = $1`,
      [token]
    );

    if (!user) {
      return error(res, 'Invalid or expired verification token', 400);
    }

    if (user.verification_token_expires_at && new Date() > new Date(user.verification_token_expires_at)) {
      return error(res, 'Verification token has expired', 400);
    }

    await query(
      `UPDATE users 
       SET email_verified = TRUE, 
           status = CASE WHEN status = 'pending'::user_status AND role::text <> 'PARTNER' THEN 'active'::user_status ELSE status END,
           verification_token = NULL,
           verification_token_expires_at = NULL
       WHERE id = $1`,
      [user.id]
    );

    logger.info(`[Verification] Email verified successfully for user: ${user.email}`);

    return res.json({
      success: true,
      message: 'Your email has been verified successfully!'
    });
  } catch (err) {
    next(err);
  }
};

const resendVerificationEmail = async (req, res, next) => {
  try {
    const email = normalizeIdentity(req.body.email);
    if (!email || email.indexOf('@') < 1 || email.lastIndexOf('.') <= email.indexOf('@')) {
      return error(res, 'A valid email address is required', 400);
    }

    const { rows: [user] } = await query(
      `SELECT id, email, email_verified FROM users WHERE LOWER(email) = LOWER($1)`,
      [email]
    );

    // Keep this generic so the endpoint does not reveal registered addresses.
    if (!user || user.email_verified) {
      return res.json({
        success: true,
        message: 'If this address has an unverified account, a new verification email has been sent.'
      });
    }

    const verificationToken = crypto.randomBytes(32).toString('hex');
    const verificationTokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await query(
      `UPDATE users
       SET verification_token = $1, verification_token_expires_at = $2
       WHERE id = $3`,
      [verificationToken, verificationTokenExpiresAt, user.id]
    );

    try {
      await sendVerificationEmail(user.email, buildVerificationLink(verificationToken));
      logger.info(`[Verification] Resent verification email to ${user.email}`);
    } catch (emailErr) {
      logger.error(`[Verification] Failed to send verification email: ${emailErr.message}`);
      if (process.env.NODE_ENV !== 'production') {
        logger.info(`[Verification-DEV] Verification Link: ${buildVerificationLink(verificationToken)}`);
        return res.json({
          success: true,
          message: '[DEV ONLY] Verification link logged. If this address has an unverified account, a new verification email has been sent.'
        });
      }
      return error(res, 'Failed to send verification email. Please try again later.', 500);
    }

    return res.json({
      success: true,
      message: 'If this address has an unverified account, a new verification email has been sent.'
    });
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/logout ───────────────────────────────────────────────────────
const logout = async (req, res, next) => {
  try {
    const refreshToken = req.cookies.refreshToken || req.body.refreshToken;
    if (refreshToken) {
      const tokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
      await query(`UPDATE refresh_tokens SET revoked = true WHERE token_hash = $1`, [tokenHash]);
    }
    if (req.user?.id) {
      await query(`UPDATE users SET last_logout_at = NOW() WHERE id = $1`, [req.user.id]).catch(() => {});
    }
    clearRefreshTokenCookie(res);
    return res.json({ success: true, message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
};

// ── PUT /auth/admin/set-role ────────────────────────────────────────────────
const setRole = async (req, res, next) => {
  try {
    const { userId, newRole } = req.body;
    if (!['PARTNER', 'ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'EMPLOYEE'].includes(newRole)) {
      return error(res, 'Invalid role', 400);
    }

    // RBAC: Admin cannot promote users to admin or super_admin
    if (req.user.role === 'ADMIN' && (newRole === 'SUPER_ADMIN' || newRole === 'ADMIN')) {
      return error(res, 'Admins are not allowed to promote users to administrative roles', 403);
    }

    // RBAC: Sub Admin mirrors Super Admin but can never create/promote to
    // SUPER_ADMIN nor modify any existing SUPER_ADMIN account.
    const actorIsSubAdmin = req.user.is_sub_admin === true ||
      String(req.user.actual_role || '').toUpperCase() === 'SUB_ADMIN';
    if (actorIsSubAdmin && newRole === 'SUPER_ADMIN') {
      return error(res, 'Sub Admin is not allowed to assign the Super Admin role', 403);
    }

    // Check target user's current role
    const { rows: [targetUser] } = await query(`SELECT role FROM users WHERE id = $1`, [userId]);
    if (!targetUser) return error(res, 'Target user not found', 404);

    if (actorIsSubAdmin && String(targetUser.role || '').toUpperCase() === 'SUPER_ADMIN') {
      return error(res, 'Sub Admin is not allowed to modify Super Admin accounts', 403);
    }

    // Admin cannot demote or modify other admin/super_admin accounts
    if (req.user.role === 'ADMIN' && (targetUser.role === 'SUPER_ADMIN' || targetUser.role === 'ADMIN')) {
      return error(res, 'Admins are not allowed to modify administrative accounts', 403);
    }

    // Senior HR accounts are managed only by a real Super Admin, in the staff management screen
    if (String(targetUser.role || '').toUpperCase() === 'SENIOR_HR' && (actorIsSubAdmin || req.user.role !== 'SUPER_ADMIN')) {
      return error(res, 'Only Super Admin can change a Senior HR account', 403);
    }

    await query(`UPDATE users SET role = $1::user_role WHERE id = $2`, [newRole, userId]);
    logger.info(`Admin ${req.user.id} (${req.user.role}) changed role of User ${userId} to ${newRole}`);
    return success(res, `Role updated to ${newRole}`);
  } catch (err) {
    next(err);
  }
};

// ── POST /auth/update-password-with-otp ───────────────────────────────────────
const updatePasswordWithOtp = async (req, res, next) => {
  try {
    const { otp, newPassword } = req.body;
    if (!otp || !newPassword) return error(res, 'OTP and new password are required', 400);

    const identity = req.user.email; // Default to email, but can fallback to mobile if needed

    // Validate OTP
    const otpHash = crypto.createHmac('sha256', OTP_PEPPER).update(otp).digest('hex');

    const { rows: [record] } = await query(`
      SELECT * FROM otp_verifications 
      WHERE (identity = $1 OR identity = $2) AND otp_hash = $3 AND expires_at > NOW()
    `, [req.user.email, req.user.phone, otpHash]);

    if (!record) {
      return error(res, 'Invalid or expired OTP code', 400);
    }
    await query(`DELETE FROM otp_verifications WHERE id = $1`, [record.id]);

    // Hash new password
    const { rows: [user] } = await query(`SELECT password_hash FROM users WHERE id=$1`, [req.user.id]);
    await security.savePassword(req.user.id, newPassword, user?.password_hash, true);
    await security.audit(req.user.id, 'password_changed', req);

    return success(res, {}, 'Password updated successfully');
  } catch (err) {
    next(err);
  }
};

const updateProfile = async (req, res, next) => {
  try {
    const { fullName } = req.body;
    if (!fullName) return error(res, 'Full Name is required', 400);

    await query(
      `UPDATE users SET full_name = $1, updated_at = NOW() WHERE id = $2`,
      [fullName, req.user.id]
    );

    // Fetch updated user
    const { rows: [updatedUser] } = await query(
      `SELECT id, email, mobile, role, status, full_name FROM users WHERE id = $1`,
      [req.user.id]
    );

    return success(res, updatedUser, 'Profile updated successfully');
  } catch (err) {
    next(err);
  }
};

const changePassword = async (req, res, next) => {
  try {
    const { oldPassword, newPassword } = req.body;
    if (!newPassword) {
      return error(res, 'New password is required', 400);
    }

    const { rows: [user] } = await query(
      `SELECT password_hash, must_change_password FROM users WHERE id = $1`,
      [req.user.id]
    );

    if (!user || !user.password_hash) {
      return error(res, 'Password login is not enabled for this account', 400);
    }

    if (!user.must_change_password) {
      if (!oldPassword) {
        return error(res, 'Old password is required', 400);
      }
      const valid = await bcrypt.compare(oldPassword, user.password_hash);
      if (!valid) {
        return error(res, 'Invalid old password', 400);
      }
    } else if (oldPassword) {
      const valid = await bcrypt.compare(oldPassword, user.password_hash);
      if (!valid) {
        return error(res, 'Invalid temporary password', 400);
      }
    }

    await security.savePassword(req.user.id, newPassword, user.password_hash);
    await query(`UPDATE users SET must_change_password = false WHERE id = $1`, [req.user.id]);
    await query(`UPDATE refresh_tokens SET revoked = true, revoked_at = NOW() WHERE user_id = $1`, [req.user.id]);
    await security.audit(req.user.id, 'password_changed', req);

    return success(res, {}, 'Password updated successfully');
  } catch (err) {
    next(err);
  }
};

const loginHistory = async (req, res, next) => {
  try {
    const { rows } = await query(`SELECT id, device, browser, ip_address::text, city, country, login_time, logout_time, status, failure_reason FROM login_history WHERE user_id=$1 ORDER BY login_time DESC LIMIT 100`, [req.user.id]);
    return success(res, rows, 'Login history retrieved');
  } catch (err) { next(err); }
};

const devices = async (req, res, next) => {
  try {
    const context = security.clientContext(req);
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    const currentHash = refreshToken ? crypto.createHash('sha256').update(refreshToken).digest('hex') : null;

    const { rows } = await query(`
      SELECT id, device_id, device_name, browser, ip_address::text, city, country, created_at, last_used_at, expires_at, revoked,
      CASE 
        WHEN $2::text IS NOT NULL AND token_hash = $2 THEN true
        WHEN device_id = $3 THEN true
        WHEN (LOWER(COALESCE(browser, '')) = LOWER($4) AND LOWER(COALESCE(device_name, '')) = LOWER($5) AND COALESCE(ip_address::text, '') = $6) THEN true
        ELSE false
      END AS is_current
      FROM refresh_tokens 
      WHERE user_id = $1 AND revoked = false AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY last_used_at DESC
    `, [req.user.id, currentHash, context.deviceId, context.browser, context.device, context.ip]);

    return success(res, rows, 'Devices retrieved');
  } catch (err) { next(err); }
};

const removeDevice = async (req, res, next) => {
  try {
    const { rowCount } = await query(`UPDATE refresh_tokens SET revoked=true, revoked_at=NOW() WHERE id=$1 AND user_id=$2 AND revoked=false`, [req.params.id, req.user.id]);
    if (!rowCount) return error(res, 'Active device session not found', 404);
    await security.audit(req.user.id, 'device_logged_out', req, { deviceSessionId: req.params.id });
    return success(res, {}, 'Device logged out');
  } catch (err) { next(err); }
};

const logoutAll = async (req, res, next) => {
  try {
    const token = req.cookies.refreshToken || req.body.refreshToken;
    const hash = token ? crypto.createHash('sha256').update(token).digest('hex') : null;
    const { rowCount } = await query(`UPDATE refresh_tokens SET revoked=true, revoked_at=NOW() WHERE user_id=$1 AND revoked=false ${hash ? 'AND token_hash <> $2' : ''}`, hash ? [req.user.id, hash] : [req.user.id]);
    await security.audit(req.user.id, 'logout_other_devices', req, { revokedSessions: rowCount });
    return success(res, { revokedSessions: rowCount }, 'Other sessions logged out');
  } catch (err) { next(err); }
};

const securityDashboard = async (req, res, next) => {
  try {
    const [{ rows: [lastLogin] }, { rows: [deviceCount] }, { rows: alerts }, { rows: [passwordChange] }] = await Promise.all([
      query(`SELECT device,browser,ip_address::text,city,country,login_time FROM login_history WHERE user_id=$1 AND status='success' ORDER BY login_time DESC LIMIT 1`, [req.user.id]),
      query(`SELECT COUNT(*)::int AS count FROM refresh_tokens WHERE user_id=$1 AND revoked=false AND expires_at>NOW()`, [req.user.id]),
      query(`SELECT id,type,message,metadata,created_at,read_at FROM security_alerts WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20`, [req.user.id]),
      query(`SELECT created_at FROM audit_logs WHERE user_id=$1 AND action IN ('password_changed','password_reset') ORDER BY created_at DESC LIMIT 1`, [req.user.id])
    ]);
    return success(res, { lastLogin: lastLogin || null, activeDevices: deviceCount.count, passwordChangedAt: passwordChange?.created_at || null, alerts }, 'Security dashboard retrieved');
  } catch (err) { next(err); }
};

const createIdentityChallenge = async (req, res, type) => {
  const newValue = normalizeIdentity(req.body[type === 'email' ? 'newEmail' : 'newMobile']);
  const oldValue = type === 'email' ? req.user.email : req.user.mobile;
  if (!newValue || newValue === oldValue) return error(res, `A different valid ${type} is required`, 400);
  const field = type === 'email' ? 'email' : 'mobile';
  const { rows: [exists] } = await query(`SELECT id FROM users WHERE ${field}=$1`, [newValue]);
  if (exists) return error(res, `That ${type} is already in use`, 409);
  const oldOtp = String(crypto.randomInt(100000, 1000000)); const newOtp = String(crypto.randomInt(100000, 1000000));
  const hash = (value) => crypto.createHmac('sha256', OTP_PEPPER).update(value).digest('hex');
  await query(`DELETE FROM identity_change_challenges WHERE user_id=$1 AND type=$2 AND verified_at IS NULL`, [req.user.id, type]);
  await query(`INSERT INTO identity_change_challenges (user_id,type,new_value,old_otp_hash,new_otp_hash,expires_at) VALUES ($1,$2,$3,$4,$5,NOW()+INTERVAL '10 minutes')`, [req.user.id, type, newValue, hash(oldOtp), hash(newOtp)]);
  if (type === 'email') {
    await Promise.all([sendOtpEmail(oldValue, oldOtp), sendOtpEmail(newValue, newOtp)]);
  } else {
    await Promise.all([deliverSmsOtp(oldValue, oldOtp), deliverSmsOtp(newValue, newOtp)]);
  }
  await security.audit(req.user.id, `change_${type}_requested`, req);
  return success(res, {}, `Verification codes sent to your old and new ${type}`);
};

const changeEmailRequest = (req, res, next) => createIdentityChallenge(req, res, 'email').catch(next);
const changeMobileRequest = (req, res, next) => createIdentityChallenge(req, res, 'mobile').catch(next);
const verifyIdentityChallenge = async (req, res, next, type) => {
  try {
    const { oldOtp, newOtp } = req.body;
    if (!oldOtp || !newOtp) return error(res, 'Both old and new verification codes are required', 400);
    const { rows: [challenge] } = await query(`SELECT * FROM identity_change_challenges WHERE user_id=$1 AND type=$2 AND verified_at IS NULL AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`, [req.user.id, type]);
    const hash = (value) => crypto.createHmac('sha256', OTP_PEPPER).update(String(value)).digest('hex');
    if (!challenge || hash(oldOtp) !== challenge.old_otp_hash || hash(newOtp) !== challenge.new_otp_hash) return error(res, 'Invalid or expired verification code', 400);
    const column = type === 'email' ? 'email' : 'mobile';
    await query(`UPDATE users SET ${column}=$1, updated_at=NOW() WHERE id=$2`, [challenge.new_value, req.user.id]);
    await query(`UPDATE identity_change_challenges SET verified_at=NOW() WHERE id=$1`, [challenge.id]);
    await security.audit(req.user.id, `change_${type}_completed`, req);
    return success(res, { [column]: challenge.new_value }, `${type} updated successfully`);
  } catch (err) { next(err); }
};
const changeEmail = (req, res, next) => verifyIdentityChallenge(req, res, next, 'email');
const changeMobile = (req, res, next) => verifyIdentityChallenge(req, res, next, 'mobile');

const { softDeleteUserAccount, deleteUserAccount } = require('./user-deletion.service.js');

const deleteAccount = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const mode = req.query.mode || req.body?.mode || 'temporary';
    const convertTeamMembers =
      req.query.convert_team_members === 'true' ||
      req.body?.convert_team_members === true ||
      req.body?.convertTeamMembers === true;

    if (mode === 'permanent') {
      await deleteUserAccount(userId, {}, { convertTeamMembers });
    } else {
      await softDeleteUserAccount(userId);
    }

    res.clearCookie('token');
    res.clearCookie('refreshToken');
    const msg = mode === 'permanent'
      ? 'Your account and all associated data have been permanently deleted.'
      : 'Your account has been temporarily deactivated. Contact support to reactivate.';
    return success(res, {}, msg);
  } catch (err) {
    if (err && err.code === 'TEAM_MEMBERS_LINKED') {
      return res.status(409).json({
        success: false,
        code: 'TEAM_MEMBERS_LINKED',
        team_member_count: err.teamMemberCount || 0,
        message: err.message,
        timestamp: new Date().toISOString(),
      });
    }
    next(err);
  }
};

module.exports = {
  getMe,
  lookupUser,
  sendOtp,
  sendRegistrationOtp,
  verifyRegistrationOtp,
  isValidEmailProof,
  checkPreverified,
  resolveInviteToken,
  login,
  loginWithMsg91,
  loginPassword,
  register,
  verifyEmail,
  forgotPassword,
  forgotMobile,
  resetPassword,
  resendVerificationEmail,
  logout,
  setRole,
  refresh,
  updatePasswordWithOtp,
  updateProfile,
  changePassword,
  loginHistory,
  devices,
  removeDevice,
  logoutAll,
  securityDashboard,
  changeEmailRequest,
  changeEmail,
  changeMobileRequest,
  changeMobile,
  deleteAccount
};

