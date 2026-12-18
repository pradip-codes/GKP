/**
 * Public external attendance routes — mounted at /api/v1/public/attendance
 *
 * No portal login: identity is established by liveness + KYC face match, and
 * every step after picking a name is bound to a short-lived signed token sent
 * in the X-Attendance-Token header.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const service = require('./external-attendance.service');
const logger = require('../../config/logger');

const router = express.Router();

const clientIp = (req) =>
  req.headers['cf-connecting-ip'] ||
  req.headers['x-real-ip'] ||
  (req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : null) ||
  req.ip ||
  '127.0.0.1';

const limiter = (windowMs, max, message) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `ext_att_${clientIp(req)}`,
    validate: { trustProxy: false },
    skip: (req) => req.method === 'OPTIONS',
    message: { success: false, reason: 'RATE_LIMITED', message },
  });

// Keystroke search (debounced client-side) — generous, but bounded per IP.
// Office Wi-Fi shares one IP, so keep this high enough for a whole team.
const searchLimiter = limiter(60 * 1000, 240, 'Too many searches. Please wait a moment.');
// Starting a face-verification session costs an AWS liveness session.
const sessionLimiter = limiter(10 * 60 * 1000, 60, 'Too many attempts. Please wait a few minutes and try again.');
const stepLimiter = limiter(10 * 60 * 1000, 300, 'Too many requests. Please wait a few minutes and try again.');

const tokenFrom = (req) => req.get('x-attendance-token') || req.body?.token || null;

const sendError = (res, err, fallbackReason) => {
  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    logger.error(`[EXTERNAL ATTENDANCE] ${fallbackReason}: ${err.message}`);
  }
  return res.status(statusCode).json({
    success: false,
    reason: err.reason || err.code || fallbackReason,
    code: err.code || err.reason || fallbackReason,
    message: statusCode >= 500 && !err.reason ? 'Something went wrong. Please try again.' : err.message,
    ...(err.data ? { data: err.data } : {}),
  });
};

// GET /search?q=rah — name / employee-code search
router.get('/search', searchLimiter, async (req, res) => {
  try {
    const q = String(req.query.q || '').slice(0, 60);
    const results = await service.searchEmployees(q);
    res.set('Cache-Control', 'no-store');
    return res.json({ success: true, data: results });
  } catch (err) {
    return sendError(res, err, 'SEARCH_FAILED');
  }
});

// POST /session { employee_id } — pick self, create verification session
router.post('/session', sessionLimiter, async (req, res) => {
  try {
    const result = await service.startSession({
      employeeId: req.body?.employee_id,
      ipAddress: clientIp(req),
    });
    return res.json({ success: true, data: result });
  } catch (err) {
    return sendError(res, err, 'SESSION_CREATION_FAILED');
  }
});

// POST /liveness/session { session_id }
router.post('/liveness/session', stepLimiter, async (req, res) => {
  try {
    const result = await service.initiateLiveness({ token: tokenFrom(req), sessionId: req.body?.session_id });
    return res.json({ success: true, data: result });
  } catch (err) {
    return sendError(res, err, 'LIVENESS_PROVIDER_ERROR');
  }
});

// POST /liveness/credentials { session_id }
router.post('/liveness/credentials', stepLimiter, async (req, res) => {
  try {
    const result = await service.getLivenessCredentials({ token: tokenFrom(req), sessionId: req.body?.session_id });
    return res.json({ success: true, data: result });
  } catch (err) {
    return sendError(res, err, 'LIVENESS_PROVIDER_ERROR');
  }
});

// POST /liveness/result { session_id, provider_session_id, latitude, longitude, accuracy, ... }
router.post('/liveness/result', stepLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const result = await service.validateLiveness({
      token: tokenFrom(req),
      sessionId: b.session_id,
      providerSessionId: b.provider_session_id,
      location: {
        latitude: b.latitude ?? b.lat,
        longitude: b.longitude ?? b.lng,
        accuracy: b.accuracy,
        mocked: b.mocked,
        timestamp: b.timestamp,
        speed: b.speed,
      },
      userAgent: req.get('user-agent'),
    });
    return res.json({ success: true, data: result });
  } catch (err) {
    if (err.diagnostic) logger.warn('[EXTERNAL ATTENDANCE REJECTION]', err.diagnostic);
    return sendError(res, err, 'VERIFICATION_FAILED');
  }
});

// POST /check-in { session_id }
router.post('/check-in', stepLimiter, async (req, res) => {
  try {
    const record = await service.checkIn({
      token: tokenFrom(req),
      sessionId: req.body?.session_id,
      ipAddress: clientIp(req),
    });
    return res.json({ success: true, message: 'Attendance marked successfully', data: record });
  } catch (err) {
    return sendError(res, err, 'CHECK_IN_FAILED');
  }
});

module.exports = router;
