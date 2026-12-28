/**
 * auth.routes.js — Email OTP Auth
 * ─────────────────────────────────────────────────────────────────────────
 * All login is via email OTP. No password-based login.
 */
const express = require('express');
const router  = express.Router();
const { query } = require('../../config/database');
const { startTechnicalAssessment, submitTechnicalAssessment, saveTechnicalAssessmentAnswer, ASSESSMENT_PENDING_CUTOFF } = require('../public/candidate-assessment.service');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const roleCheck = require('../../middleware/authorization/role.middleware.js');
const { denyAdministrativeOperator } = require('../../middleware/authentication/auth.middleware.js');
const {
  loginLimiter,
  refreshLimiter,
  sendOtpLimiter,
  verifyOtpLimiter,
  registerLimiter,
  forgotPasswordLimiter
} = require('../../middleware/rate-limit/rateLimit.middleware.js');
const ctrl = require('./controller.js');
const { validate, registerRules } = require('../../middleware/validation/validation.middleware.js');
const { checkRegistrationIdentity } = require('./registration-identity.js');

// ── Public Auth Routes ──────────────────────────────────────────────────────────
router.post('/login',                    loginLimiter,          ctrl.login);
router.post('/login-msg91',              loginLimiter,          ctrl.loginWithMsg91);
router.post('/login-password',           loginLimiter,          ctrl.loginPassword);
router.post('/send-otp',                 sendOtpLimiter,        ctrl.sendOtp);
router.post('/send-registration-otp',    sendOtpLimiter,        ctrl.sendRegistrationOtp);
router.post('/verify-otp',               verifyOtpLimiter,      ctrl.login);
router.post('/verify-registration-otp',  verifyOtpLimiter,      ctrl.verifyRegistrationOtp);
router.get('/check-preverified',                                   ctrl.checkPreverified);
router.get('/resolve-invite',                                     ctrl.resolveInviteToken);
router.post('/lookup',                   loginLimiter,          ctrl.lookupUser);
router.post('/register',                 registerLimiter,       registerRules, validate, checkRegistrationIdentity, ctrl.register);
router.post('/forgot-password',          forgotPasswordLimiter, ctrl.forgotPassword);
router.post('/forgot-mobile',            forgotPasswordLimiter, ctrl.forgotMobile);
router.post('/reset-password',           forgotPasswordLimiter, ctrl.resetPassword);
router.post('/verify-email',             verifyOtpLimiter,      ctrl.verifyEmail);
router.post('/resend-verification',      sendOtpLimiter,        ctrl.resendVerificationEmail);
router.post('/refresh',                  refreshLimiter,        ctrl.refresh);

// ── Protected Auth Routes ───────────────────────────────────────────────────────
router.get('/me', jwtAuth, ctrl.getMe);
router.post('/logout', jwtAuth, ctrl.logout);
router.get('/login-history', jwtAuth, ctrl.loginHistory);
router.get('/devices', jwtAuth, ctrl.devices);
router.get('/security-dashboard', jwtAuth, ctrl.securityDashboard);
router.delete('/device/:id', jwtAuth, ctrl.removeDevice);
router.post('/logout-all', jwtAuth, ctrl.logoutAll);
router.post('/change-email/request', jwtAuth, ctrl.changeEmailRequest);
router.post('/change-email', jwtAuth, ctrl.changeEmail);
router.post('/change-mobile/request', jwtAuth, ctrl.changeMobileRequest);
router.post('/change-mobile', jwtAuth, ctrl.changeMobile);

// Admin-only route to set role
router.put('/admin/set-role', loginLimiter, jwtAuth, roleCheck('ADMIN', 'SUPER_ADMIN'), denyAdministrativeOperator, ctrl.setRole);

// Password update with OTP (Requires JWT Auth)
router.post('/update-password-with-otp', verifyOtpLimiter, jwtAuth, ctrl.updatePasswordWithOtp);

// User profile update (Requires JWT Auth)
router.put('/profile', jwtAuth, ctrl.updateProfile);

// User password change directly (Requires JWT Auth)
router.post('/change-password', jwtAuth, ctrl.changePassword);

// Self account deletion (Requires JWT Auth)
router.delete('/delete-account', jwtAuth, ctrl.deleteAccount);

// ── Candidate: My Assessment ────────────────────────────────────────────────
router.get('/my-assessments', jwtAuth, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const { rows: employees } = await query(
      `SELECT candidate_id, employee_status, activation_status
       FROM employees WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    const employee = employees[0];
    const isPendingEmployee =
      String(employee?.employee_status || '').toUpperCase() === 'ONBOARDING' &&
      String(employee?.activation_status || '').toUpperCase() === 'PENDING';

    // Pre-onboarding candidates always qualify. Anyone else (e.g. an ACTIVE
    // employee with an approved re-exam, or an older candidate reassigned by
    // HR) qualifies only while holding a freshly (re)assigned pending round.
    let hasFreshPendingRound = false;
    if (employee?.candidate_id && !isPendingEmployee) {
      const { rows: [ar] } = await query(
        `SELECT EXISTS (
           SELECT 1
           FROM candidate_assessment_assignments pa
           WHERE pa.candidate_id = $1
             AND pa.assessment_type IN ('TECHNICAL', 'HR_ROUND')
             AND pa.status IN ('ASSIGNED', 'IN_PROGRESS')
             AND pa.assigned_at >= $2::date
         ) AS has_pending`,
        [employee.candidate_id, ASSESSMENT_PENDING_CUTOFF]
      ).catch(() => ({ rows: [{ has_pending: false }] }));
      hasFreshPendingRound = Boolean(ar?.has_pending);
    }

    if (!employee?.candidate_id || (!isPendingEmployee && !hasFreshPendingRound)) {
      return res.status(403).json({ success: false, message: 'Candidate assessment access is not available.' });
    }
    const { rows: assignments } = await query(
      `SELECT a.id, a.assessment_type, a.status, a.assigned_at, a.due_at, a.completed_at, a.round_number,
              latest_attempt.score_percentage, latest_attempt.total_questions,
              latest_attempt.correct_answers, latest_attempt.submitted_at,
              latest_submitted.score_percentage AS latest_submitted_score
       FROM candidate_assessment_assignments a
       LEFT JOIN LATERAL (
         SELECT score_percentage, total_questions, correct_answers, submitted_at
         FROM candidate_assessment_attempts
         WHERE assignment_id = a.id ORDER BY attempt_number DESC LIMIT 1
       ) latest_attempt ON TRUE
       LEFT JOIN LATERAL (
         SELECT score_percentage
         FROM candidate_assessment_attempts
         WHERE assignment_id = a.id AND submitted_at IS NOT NULL
         ORDER BY attempt_number DESC LIMIT 1
       ) latest_submitted ON TRUE
       WHERE a.candidate_id = $1
       ORDER BY CASE a.assessment_type WHEN 'TECHNICAL' THEN 1 WHEN 'HR_ROUND' THEN 2 WHEN 'AI_VOICE' THEN 3 ELSE 4 END, a.created_at ASC`,
      [employee.candidate_id]
    );
    return res.json({
      success: true,
      message: assignments.length ? 'Assessments retrieved successfully.' : 'No assessments assigned yet.',
      assessments: assignments
    });
  } catch (error) {
    console.error('[Candidate My Assessments] Error:', error.message, error.stack);
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/my-assessments/:assignmentId/start', jwtAuth, async (req, res) => {
  try {
    const result = await startTechnicalAssessment(req.user.id, req.params.assignmentId);
    return res.json({ success: true, data: result });
  } catch (error) {
    console.error('[Assessment Start]', error);
    return res.status(error.statusCode || 400).json({ success: false, message: error.message || 'Unable to start assessment.' });
  }
});

router.post('/my-assessments/attempts/:attemptId/submit', jwtAuth, async (req, res) => {
  try {
    const result = await submitTechnicalAssessment(req.user.id, req.params.attemptId, req.body?.answers || {});
    return res.json({ success: true, data: result });
  } catch (error) {
    console.error('[Assessment Submit]', error);
    return res.status(error.statusCode || 400).json({ success: false, message: error.message || 'Unable to submit assessment.' });
  }
});

router.post('/my-assessments/attempts/:attemptId/answer', jwtAuth, async (req, res) => {
  try {
    const { questionId, selectedOption } = req.body || {};
    const result = await saveTechnicalAssessmentAnswer(req.user.id, req.params.attemptId, questionId, selectedOption);
    return res.json({ success: true, data: result });
  } catch (error) {
    console.error('[Assessment Answer Save]', error);
    return res.status(error.statusCode || 400).json({ success: false, message: error.message || 'Unable to save answer.' });
  }
});

module.exports = router;

