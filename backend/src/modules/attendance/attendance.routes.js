const express = require('express');
const router = express.Router();
const { authenticate, syncUser } = require('../../middleware/authentication/auth.middleware');
const ctrl = require('./attendance.controller');

// Require authentication for all attendance endpoints
router.use(authenticate, syncUser);

router.post('/check-in', ctrl.checkIn);
router.post('/check-out', ctrl.checkOut);
router.get('/today', ctrl.getTodayAttendance);
router.get('/my-attendance', ctrl.getMyAttendance);
router.get('/my-summary', ctrl.getMySummary);

// Task management routes
router.post('/tasks', ctrl.saveTasks);
router.get('/tasks/today', ctrl.getTodayTasks);
router.patch('/tasks/:taskId', ctrl.updateTaskStatus);
router.post('/tasks/commitments', ctrl.saveDailyTaskCommitments);
router.post('/tasks/progress', ctrl.saveTaskProgress);

// Biometric Face Enrollment routes & fallbacks
const attendanceEnrollmentRoute = require('../attendance-enrollment/attendance-enrollment.routes.js');
const attendanceVerificationRoute = require('../attendance-verification/attendance-verification.routes.js');
const attendanceAdminRoute = require('../attendance-admin/attendance-admin.routes.js');
router.use('/admin', attendanceAdminRoute);
router.use('/enrollment', attendanceEnrollmentRoute);
router.use(['/verification', '/attendance-verification'], attendanceVerificationRoute);

// Explicit route fallbacks for enrollment sessions and commits
router.post(['/enrollment/session', '/enrollment/session/'], (req, res, next) => {
  try {
    const enrollmentCtrl = require('../attendance-enrollment/attendance-enrollment.controller');
    return enrollmentCtrl.createSession(req, res, next);
  } catch (err) {
    next(err);
  }
});

router.post(['/enrollment/commit', '/enrollment/commit/'], (req, res, next) => {
  try {
    const { upload } = require('../../services/aws/s3.service');
    return upload.single('face_image')(req, res, (uploadErr) => {
      if (uploadErr) return next(uploadErr);
      const enrollmentCtrl = require('../attendance-enrollment/attendance-enrollment.controller');
      return enrollmentCtrl.commitFaceEnrollment(req, res, next);
    });
  } catch (err) {
    next(err);
  }
});

router.post(['/enrollment/re-enrollment/session', '/enrollment/re-enrollment/session/'], (req, res, next) => {
  try {
    const enrollmentCtrl = require('../attendance-enrollment/attendance-enrollment.controller');
    return enrollmentCtrl.createReEnrollmentSession(req, res, next);
  } catch (err) {
    next(err);
  }
});

router.post(['/enrollment/re-enrollment/commit', '/enrollment/re-enrollment/commit/'], (req, res, next) => {
  try {
    const { upload } = require('../../services/aws/s3.service');
    return upload.single('face_image')(req, res, (uploadErr) => {
      if (uploadErr) return next(uploadErr);
      const enrollmentCtrl = require('../attendance-enrollment/attendance-enrollment.controller');
      return enrollmentCtrl.commitReEnrollment(req, res, next);
    });
  } catch (err) {
    next(err);
  }
});

// Fallback alias routes for enrollment & verification status
router.get(['/enrollment/status', '/enrollment/status/'], (req, res, next) => {
  try {
    const enrollmentCtrl = require('../attendance-enrollment/attendance-enrollment.controller');
    return enrollmentCtrl.getMyStatus(req, res, next);
  } catch (err) {
    next(err);
  }
});

router.post(['/enrollment/reminder', '/enrollment/reminders', '/reminder', '/reminders'], (req, res, next) => {
  try {
    const enrollmentCtrl = require('../attendance-enrollment/attendance-enrollment.controller');
    return enrollmentCtrl.sendReminder(req, res, next);
  } catch (err) {
    next(err);
  }
});

router.get(['/enrollment/reminders/:employeeId', '/enrollment/reminder/:employeeId', '/reminders/:employeeId', '/reminder/:employeeId'], (req, res, next) => {
  try {
    const enrollmentCtrl = require('../attendance-enrollment/attendance-enrollment.controller');
    return enrollmentCtrl.getReminderHistory(req, res, next);
  } catch (err) {
    next(err);
  }
});

// Verification fallback routes
const verificationCtrl = require('../attendance-verification/attendance-verification.controller');
const { upload } = require('../../services/aws/s3.service');
const livenessFrames = require('../attendance-verification/livenessFrames.middleware');

router.post(['/verification/session', '/verification/session/', '/verification-session', '/verification-session/', '/session', '/session/'], verificationCtrl.createSession);
router.post(['/verification/liveness/session', '/verification/liveness/session/', '/liveness/session', '/liveness/session/'], verificationCtrl.createLivenessSession);
router.post(['/verification/liveness/credentials', '/verification/liveness/credentials/', '/liveness/credentials', '/liveness/credentials/'], verificationCtrl.getLivenessCredentials);
router.post(['/verification/liveness/result', '/verification/liveness/result/', '/liveness/result', '/liveness/result/'], livenessFrames, verificationCtrl.validateLivenessResult);
router.post(['/verification/complete', '/verification/complete/', '/complete', '/complete/'], upload.single('face_image'), verificationCtrl.completeVerification);
router.get(['/verification/session/:sessionId', '/verification/session/:sessionId/', '/session/:sessionId', '/session/:sessionId/'], verificationCtrl.getSessionStatus);

module.exports = router;
