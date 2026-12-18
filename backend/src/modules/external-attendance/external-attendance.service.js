/**
 * External (link-only) attendance service.
 *
 * Lets an employee who has trouble marking attendance inside the portal
 * mark it from a standalone public page:
 *   name search -> pick self -> GPS -> AWS liveness -> KYC face match
 *   -> office geofence -> check-in.
 *
 * Identity is proven by the face match against the employee's enrolled KYC
 * biometric template (same pipeline as the portal). Every step after the
 * employee is picked is bound to a short-lived signed token that carries the
 * verification session id and employee id, so a session cannot be swapped
 * to another person mid-flow.
 *
 * Once checked in, the employee logs into the portal normally; the portal's
 * day-status sees today's check-in and goes straight to the daily
 * task/commitment screen without asking for attendance again.
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { JWT_SECRET } = require('../../config/jwt');
const { logAction } = require('../admin/audit.service');
const verificationService = require('../attendance-verification/attendance-verification.service');
const attendanceService = require('../attendance/attendance.service');
const searchIndex = require('./employee-search.index');

const TOKEN_TTL_SECONDS = 10 * 60;
const TOKEN_TYPE = 'external_attendance';

// Derived key: this token must never be accepted by the normal auth middleware
// (which verifies with JWT_SECRET directly), and vice-versa.
const TOKEN_KEY = crypto.createHmac('sha256', JWT_SECRET).update('gkp-external-attendance-v1').digest('hex');

const isUuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const httpError = (statusCode, reason, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.reason = reason;
  return err;
};

/**
 * Synthetic request-user for the existing services. resolveEmployeeId() looks
 * up by user_id first, then by employee UUID, so this resolves to the same
 * canonical profile the employee gets when logged into the portal.
 */
const buildReqUser = (employee) => ({
  id: employee.userId || null,
  employeeId: employee.id,
  employee_id: employee.id,
  role: 'EMPLOYEE',
  client_type: 'WEB',
  via: 'EXTERNAL_ATTENDANCE_LINK',
});

const signToken = ({ sessionId, employeeId, userId }) =>
  jwt.sign({ typ: TOKEN_TYPE, sid: sessionId, eid: employeeId, uid: userId || null }, TOKEN_KEY, {
    expiresIn: TOKEN_TTL_SECONDS,
  });

const readToken = (token) => {
  if (!token || typeof token !== 'string') {
    throw httpError(401, 'TOKEN_REQUIRED', 'Your attendance session is missing. Please start again.');
  }
  let payload;
  try {
    payload = jwt.verify(token, TOKEN_KEY);
  } catch (e) {
    throw httpError(401, 'TOKEN_EXPIRED', 'Your attendance session has expired. Please start again.');
  }
  if (payload?.typ !== TOKEN_TYPE || !isUuid(payload.sid) || !isUuid(payload.eid)) {
    throw httpError(401, 'TOKEN_INVALID', 'Invalid attendance session. Please start again.');
  }
  return payload;
};

/** Resolve token -> { sessionId, reqUser } and assert the session belongs to it. */
const resolveContext = (token, sessionId) => {
  const payload = readToken(token);
  if (sessionId && sessionId !== payload.sid) {
    throw httpError(403, 'SESSION_MISMATCH', 'This verification session does not belong to the selected employee.');
  }
  const reqUser = buildReqUser({ id: payload.eid, userId: payload.uid });
  return { sessionId: payload.sid, employeeId: payload.eid, reqUser };
};

async function hasCheckedInToday(employee) {
  const { rows: [row] } = await query(
    `SELECT ea.check_in_time
       FROM employee_attendance ea
       JOIN employees e ON e.id = ea.employee_id
      WHERE (e.id = $1 OR ($2::uuid IS NOT NULL AND e.user_id = $2::uuid))
        AND ea.attendance_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
        AND ea.check_in_time IS NOT NULL
      LIMIT 1`,
    [employee.id, employee.userId || null]
  );
  return row ? row.check_in_time : null;
}

// ─── Public operations ──────────────────────────────────────────────────────

async function searchEmployees(q) {
  return searchIndex.search(q);
}

/**
 * Start: employee picked their name. Rejects if already checked in today,
 * then creates the standard 5-minute verification session.
 */
async function startSession({ employeeId, ipAddress }) {
  if (!isUuid(employeeId)) {
    throw httpError(400, 'INVALID_EMPLOYEE', 'Please select your name from the list.');
  }

  const employee = await searchIndex.getById(employeeId);
  if (!employee) {
    throw httpError(404, 'EMPLOYEE_NOT_FOUND', 'Employee not found or not active.');
  }

  const checkedInAt = await hasCheckedInToday(employee);
  if (checkedInAt) {
    const err = httpError(
      409,
      'ALREADY_CHECKED_IN',
      'Your attendance is already marked for today. Log in to the portal to submit today\u2019s tasks.'
    );
    err.data = { checkInTime: checkedInAt, employeeName: employee.name };
    throw err;
  }

  const reqUser = buildReqUser(employee);
  const session = await verificationService.createVerificationSession({ reqUser });

  // createVerificationSession resolves the canonical profile; bind the token to it.
  const canonicalEmployeeId = session.employeeId || employee.id;
  const token = signToken({ sessionId: session.sessionId, employeeId: canonicalEmployeeId, userId: employee.userId });

  await logAction(reqUser, 'ATTENDANCE_EXTERNAL_LINK_STARTED', canonicalEmployeeId, {
    verification_session_id: session.sessionId,
    ip_address: ipAddress || null,
  }, 'EMPLOYEE', ipAddress || null).catch(() => {});

  return {
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    expiresInSeconds: session.expiresInSeconds,
    token,
    employee: {
      name: employee.name,
      designation: employee.designation || null,
    },
  };
}

async function initiateLiveness({ token, sessionId }) {
  const ctx = resolveContext(token, sessionId);
  return verificationService.initiateLivenessSession({ sessionId: ctx.sessionId, reqUser: ctx.reqUser });
}

async function getLivenessCredentials({ token, sessionId }) {
  const ctx = resolveContext(token, sessionId);
  return verificationService.getLivenessCredentials({ sessionId: ctx.sessionId, reqUser: ctx.reqUser });
}

async function validateLiveness({ token, sessionId, providerSessionId, location, userAgent }) {
  const ctx = resolveContext(token, sessionId);
  if (!providerSessionId) {
    throw httpError(400, 'INVALID_REQUEST', 'provider_session_id is required');
  }
  return verificationService.validateLivenessResult({
    sessionId: ctx.sessionId,
    providerSessionId,
    latitude: location.latitude,
    longitude: location.longitude,
    accuracy: location.accuracy ?? 0,
    mocked: location.mocked,
    timestamp: location.timestamp,
    speed: location.speed,
    userAgent,
    reqUser: ctx.reqUser,
  });
}

async function checkIn({ token, sessionId, ipAddress }) {
  const ctx = resolveContext(token, sessionId);

  // Same consume-once, geofence-verified check-in as the portal.
  const record = await attendanceService.checkIn({
    verificationSessionId: ctx.sessionId,
    reqUser: ctx.reqUser,
    source: 'WEB',
  });

  await logAction(ctx.reqUser, 'ATTENDANCE_CHECK_IN_EXTERNAL_LINK', ctx.employeeId, {
    attendance_id: record?.id || null,
    verification_session_id: ctx.sessionId,
    ip_address: ipAddress || null,
  }, 'EMPLOYEE', ipAddress || null).catch(() => {});

  logger.info(`[EXTERNAL ATTENDANCE] Check-in via external link for employee ${ctx.employeeId}`);

  // Public endpoint: return only what the page displays.
  return {
    attendance_date: record?.attendance_date || null,
    check_in_time: record?.check_in_time || null,
    status: record?.status || 'PRESENT',
    attendance_type: record?.attendance_type || null,
    already_checked_in: record?.already_checked_in === true,
  };
}

module.exports = {
  searchEmployees,
  startSession,
  initiateLiveness,
  getLivenessCredentials,
  validateLiveness,
  checkIn,
  // exported for tests
  _readToken: readToken,
  _signToken: signToken,
};
