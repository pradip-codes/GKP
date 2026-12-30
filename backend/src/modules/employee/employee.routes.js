const express = require('express');
const router = express.Router();
const path = require('path');
const { query, getClient } = require('../../config/database');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware');
const roleCheck = require('../../middleware/authorization/role.middleware');
const candidateOnboardingGuard = require('../../middleware/authorization/candidateOnboarding.middleware');
const logger = require('../../config/logger');
const {
  isCardApproved,
  isCardEligible,
  isReleasedTxStatus,
  loadEmployeeIncentiveRules,
  cardIncentive,
  EMPLOYEE_MONTH_APPS_SQL
} = require('../../utils/helpers/employeeIncentiveRules');
const { isGoLiveMonth, monthKey } = require('../../utils/helpers/designationIncentiveCalc');
const designationIncentives = require('../incentives/designation-incentive.service');
const { uploadToS3 } = require('../../services/aws/s3.service');
const { isInsuranceProduct } = require('../crm/insurance.service');
const multer = require('multer');

// Allowed MIME types for file uploads
const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4', 'video/webm', 'video/quicktime', 'video/3gpp', 'video/3gpp2',
  'video/x-matroska', 'video/x-msvideo', 'video/avi', 'video/ogg', 'video/x-m4v'
];
const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const ALLOWED_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB limit for video & KYC uploads
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const allowedExts = [
      '.mp4', '.webm', '.mov', '.3gp', '.3gpp', '.avi', '.mkv',
      '.jpg', '.jpeg', '.png', '.webp',
      '.pdf', '.txt', '.doc', '.docx'
    ];
    const allowedMimeTypes = [
      ...ALLOWED_VIDEO_MIME_TYPES,
      ...ALLOWED_IMAGE_MIME_TYPES,
      ...ALLOWED_DOCUMENT_MIME_TYPES,
      'application/octet-stream'
    ];

    if (
      allowedMimeTypes.includes(file.mimetype) ||
      allowedExts.includes(ext) ||
      file.mimetype.startsWith('video/') ||
      file.mimetype.startsWith('image/') ||
      file.mimetype === 'text/plain'
    ) {
      cb(null, true);
    } else {
      const err = new Error(`Invalid file type: ${file.mimetype}. Allowed types: ${allowedMimeTypes.join(', ')}`);
      err.statusCode = 400;
      cb(err, false);
    }
  }
});

const { calculateEmployeeVerificationState } = require('../employee-management/verification.service');
const cache = require('../../services/cache.service');
const { requireValidIdentity } = require('../verification/identity-check.service');

// The joining form and the KYC step carry the same numbers; the second time the saved result is used
const checkEmployeeIdentity = requireValidIdentity(({ body, employee }) => ({
  pan: body.pan_number, account: body.bank_account_number, ifsc: body.ifsc_code, holder: body.bank_account_holder_name || employee.full_name,
}));
const {
  DOCUMENT_TYPES,
  normalizeDocumentType,
  isVideoDocument,
  isBankDocument,
  isPanDocument,
  isAadhaarDocument
} = require('../../constants/documentTypes');

// ── Public Employee Authentication (OTP Flow) ──────────────────────────────

// POST /api/v1/employee/send-otp — Request 6-digit OTP for Employee Login
router.post('/send-otp', async (req, res, next) => {
  try {
    const { employee_id, mobile_number, reference_code } = req.body;
    
    if (!mobile_number && !employee_id && !reference_code) {
      return res.status(400).json({ success: false, message: 'Mobile number, Employee ID, or Reference code is required' });
    }

    let empRes;
    if (employee_id) {
      empRes = await query(`SELECT e.*, u.id as user_id, u.email, u.is_active, u.status FROM employees e JOIN users u ON u.id = e.user_id WHERE e.employee_id = $1 OR e.mobile_number = $2`, [employee_id, mobile_number || employee_id]);
    } else if (reference_code) {
      empRes = await query(`
        SELECT e.*, u.id as user_id, u.email, u.is_active, u.status
        FROM employees e
        JOIN employee_candidates c ON c.id = e.candidate_id
        JOIN users u ON u.id = e.user_id
        WHERE c.reference_code = $1 OR e.mobile_number = $2
      `, [reference_code, mobile_number || reference_code]);
    } else {
      empRes = await query(`SELECT e.*, u.id as user_id, u.email, u.is_active, u.status FROM employees e JOIN users u ON u.id = e.user_id WHERE e.mobile_number = $1`, [mobile_number]);
    }

    if (empRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'No employee account found matching provided details' });
    }

    const employee = empRes.rows[0];

    // Check if user account is active
    if (employee.is_active === false || employee.status === 'inactive') {
      return res.status(403).json({ success: false, message: 'Your account has been deactivated. Please contact administrator.' });
    }
    if (employee.status === 'suspended') {
      return res.status(403).json({ success: false, message: 'Your account has been suspended. Please contact support.' });
    }
    if (employee.status === 'blocked') {
      return res.status(403).json({ success: false, message: 'Your account has been blocked by the administrator. Please contact support.' });
    }
    const mobile = employee.mobile_number;
    const crypto = require('crypto');
    const { OTP_PEPPER } = require('../../config/jwt');
    const { sendSmsOtp } = require('../../services/otp/msg91.service');

    // Generate random 6-digit OTP
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHmac('sha256', OTP_PEPPER || 'gkp-otp-secret-key').update(otp).digest('hex');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 min

    // Save to otp_verifications table
    await query(`
      INSERT INTO otp_verifications (identity, otp_hash, expires_at)
      VALUES ($1, $2, $3)
      ON CONFLICT (identity) DO UPDATE SET otp_hash = EXCLUDED.otp_hash, expires_at = EXCLUDED.expires_at
    `, [mobile, otpHash, expiresAt]);

    if (employee.employee_id) {
      await query(`
        INSERT INTO otp_verifications (identity, otp_hash, expires_at)
        VALUES ($1, $2, $3)
        ON CONFLICT (identity) DO UPDATE SET otp_hash = EXCLUDED.otp_hash, expires_at = EXCLUDED.expires_at
      `, [employee.employee_id, otpHash, expiresAt]);
    }

    // Try sending SMS OTP
    try {
      if (process.env.NODE_ENV === 'production') {
        await sendSmsOtp(mobile, otp);
      } else {
        logger.info(`[EMPLOYEE-OTP-DEV] Mobile: ${mobile}, Employee: ${employee.employee_id}, OTP: ${otp}`);
      }
    } catch (smsErr) {
      logger.warn(`Failed to send SMS OTP: ${smsErr.message}`);
    }

    const maskedMobile = '******' + mobile.slice(-4);
    res.json({
      success: true,
      message: `OTP sent successfully to ${maskedMobile}`,
      dev_otp: process.env.NODE_ENV !== 'production' ? otp : undefined,
      mobile: maskedMobile,
      employee_id: employee.employee_id
    });

  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/verify-otp — Verify OTP & Issue Access (15m) + Refresh Token
router.post('/verify-otp', async (req, res, next) => {
  try {
    const { identity, mobile_number, employee_id, otp } = req.body;
    const lookupKey = identity || mobile_number || employee_id;

    if (!lookupKey || !otp) {
      return res.status(400).json({ success: false, message: 'Identity/Mobile/Employee ID and OTP are required' });
    }

    const crypto = require('crypto');
    const jwt = require('jsonwebtoken');
    const { JWT_SECRET, OTP_PEPPER } = require('../../config/jwt');

    // 1. Verify OTP Hash
    const otpHash = crypto.createHmac('sha256', OTP_PEPPER || 'gkp-otp-secret-key').update(String(otp)).digest('hex');
    const { rows: otpRows } = await query(
      `SELECT * FROM otp_verifications WHERE (identity = $1 OR identity = $2) AND otp_hash = $3 AND expires_at > NOW()`,
      [lookupKey, lookupKey.replace(/\D/g, ''), otpHash]
    );

    const isDev = process.env.NODE_ENV !== 'production';
    if (otpRows.length === 0 && (!isDev || otp !== '123456')) {
      return res.status(400).json({ success: false, message: 'Invalid or expired OTP code' });
    }

    // Clean up OTP record
    if (otpRows.length > 0) {
      await query(`DELETE FROM otp_verifications WHERE id = $1`, [otpRows[0].id]);
    }

    // 2. Fetch Employee details
    const empRes = await query(`
      SELECT e.*, u.id as user_id, u.email, u.role as user_role, u.is_active, u.status 
      FROM employees e 
      JOIN users u ON u.id = e.user_id 
      WHERE e.employee_id = $1 OR e.mobile_number = $2 OR e.mobile_number = $3
    `, [lookupKey, lookupKey, lookupKey.replace(/\D/g, '')]);

    if (empRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Employee profile not found' });
    }

    const employee = empRes.rows[0];

    // Check if user account is active
    if (employee.is_active === false || employee.status === 'inactive') {
      return res.status(403).json({ success: false, message: 'Your account has been deactivated. Please contact administrator.' });
    }
    if (employee.status === 'suspended') {
      return res.status(403).json({ success: false, message: 'Your account has been suspended. Please contact support.' });
    }
    if (employee.status === 'blocked') {
      return res.status(403).json({ success: false, message: 'Your account has been blocked by the administrator. Please contact support.' });
    }

    const role = (employee.designation === 'HR' || employee.user_role === 'HR') ? 'HR' : (employee.user_role || 'EMPLOYEE');

    if (!JWT_SECRET) {
      throw new Error('JWT_SECRET configuration is missing');
    }

    // 3. Issue 15-minute Access Token
    const token = jwt.sign(
      { 
        id: employee.user_id, 
        role: role, 
        employee_id: employee.id, 
        emp_code: employee.employee_id,
        designation: employee.designation 
      },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    // 4. Issue Refresh Token (30 days)
    const refreshToken = crypto.randomBytes(40).toString('hex');
    const refreshTokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await query(`
      INSERT INTO refresh_tokens (user_id, token_hash, expires_at, device_name, ip_address)
      VALUES ($1, $2, $3, 'Employee Portal', $4)
    `, [employee.user_id, refreshTokenHash, expiresAt, req.ip]);

    // Update last_login timestamp and log successful login history record
    await query(`UPDATE users SET last_login = NOW() WHERE id = $1`, [employee.user_id]).catch(() => {});
    try {
      const security = require('../auth/security.service');
      await security.loginRecord(employee.user_id, req, 'success');
    } catch (secErr) {
      // Non-blocking log failure fallback
    }

    // Set Refresh Token Cookie
    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000
    });

    res.json({
      success: true,
      token,
      user: {
        id: employee.user_id,
        employee_id: employee.id,
        emp_code: employee.employee_id,
        full_name: employee.full_name,
        email: employee.email_id || employee.email,
        mobile: employee.mobile_number,
        role: role,
        designation: employee.designation,
        employee_status: employee.employee_status,
        activation_status: employee.activation_status
      }
    });

  } catch (err) {
    next(err);
  }
});

// Legacy backward-compatible endpoint redirecting to send-otp
router.post('/login', async (req, res, next) => {
  req.url = '/send-otp';
  return router.handle(req, res, next);
});

// ── Authenticated Employee Endpoints ─────────────────────────────────────────
router.use(jwtAuth);

// GET /day-status — registered BEFORE resolveEmployee so it can NEVER 404 on
// profile resolution. Self-provisions/links the employees row via the shared
// resolver, then returns today's IST attendance/commitments state.
router.get('/day-status', candidateOnboardingGuard, async (req, res, next) => {
  try {
    const commitmentsService = require('./employee-commitments.service');
    const { resolveEmployeeId } = require('../attendance/resolve-employee.helper');
    const run = () => commitmentsService.getDayStatus({ reqUser: req.user });
    try {
      return res.json(await run());
    } catch (firstErr) {
      // Profile may not exist yet — provision once and retry before failing.
      if (firstErr.statusCode === 400 || /not linked/i.test(firstErr.message || '')) {
        await resolveEmployeeId(req.user).catch(() => null);
        return res.json(await run());
      }
      throw firstErr;
    }
  } catch (err) {
    next(err);
  }
});

// Middleware to resolve employee table record id for authenticated user
async function resolveEmployee(req, res, next) {
  try {
    let rows = [];

    // 1. Primary & Authoritative: Match by authenticated user_id
    if (req.user?.id) {
      const { rows: matched } = await query(`SELECT * FROM employees WHERE user_id = $1 LIMIT 1`, [req.user.id]);
      if (matched.length > 0) rows = matched;
    }

    // 2. Fallback: If req.user specifies employee_id / emp_code / employeeCode
    if (rows.length === 0) {
      const reqEmpCode = req.user?.employee_id || req.user?.emp_code || req.user?.employeeCode;
      if (reqEmpCode && typeof reqEmpCode === 'string' && reqEmpCode.trim()) {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reqEmpCode.trim());
        if (isUuid) {
          const { rows: matched } = await query(`SELECT * FROM employees WHERE id = $1::uuid OR user_id = $1::uuid LIMIT 1`, [reqEmpCode.trim()]);
          if (matched.length > 0) rows = matched;
        } else {
          const { rows: matched } = await query(`SELECT * FROM employees WHERE LOWER(TRIM(employee_id)) = LOWER(TRIM($1)) LIMIT 1`, [reqEmpCode.trim()]);
          if (matched.length > 0) rows = matched;
        }
      }
    }

    // 3. Fallback: Match by normalized 10-digit mobile or case-insensitive email
    if (rows.length === 0 && (req.user?.mobile || req.user?.email)) {
      const rawMobile = req.user.mobile || '';
      const cleanMobile = rawMobile ? String(rawMobile).replace(/\D/g, '').slice(-10) : '';
      const email = (req.user.email || '').trim().toLowerCase();

      const { rows: matched } = await query(
        `SELECT * FROM employees 
         WHERE (LENGTH($1) = 10 AND RIGHT(REGEXP_REPLACE(mobile_number, '\\D', '', 'g'), 10) = $1)
            OR (LENGTH($2) > 0 AND email_id IS NOT NULL AND LOWER(TRIM(email_id)) = $2)
         ORDER BY created_at DESC LIMIT 1`, 
        [cleanMobile, email]
      );
      if (matched.length > 0) rows = matched;
    }

    if (rows.length === 0) {
      const userRole = String(req.user?.role || '').toUpperCase();
      const isStaffUser = ['ADMIN', 'HR', 'SUPER_ADMIN', 'SUPERADMIN', 'SUB_ADMIN', 'KYC_OPERATOR'].includes(userRole) || userRole.startsWith('HR_');
      let attemptedEmpCode = null;

      // Staff accounts (ADMIN/HR/SUPER_ADMIN/operators) must NEVER go through
      // the candidate ONBOARDING/PENDING flow — provision/link an ACTIVE,
      // APPROVED employees profile via the shared attendance helper instead.
      if (isStaffUser) {
        try {
          const { resolveEmployeeId } = require('../attendance/resolve-employee.helper');
          const staffEmpId = await resolveEmployeeId(req.user);
          if (staffEmpId) {
            const { rows: staffRows } = await query(`SELECT * FROM employees WHERE id = $1 LIMIT 1`, [staffEmpId]);
            if (staffRows.length > 0) rows = staffRows;
          }
        } catch (staffErr) {
          logger.warn('[EMPLOYEE ROUTE] Staff employee provisioning notice:', staffErr.message);
        }
      }

      // Auto-create employee record if user registered via candidate portal
      if (rows.length === 0) {
      const rawMobile = req.user?.mobile || '';
      const cleanMobile = rawMobile ? String(rawMobile).replace(/\D/g, '').slice(-10) : '';
      const email = (req.user?.email || '').trim().toLowerCase();

      const candRes = await query(
        `SELECT * FROM employee_candidates 
         WHERE (LENGTH($1) = 10 AND RIGHT(REGEXP_REPLACE(mobile_number, '\\D', '', 'g'), 10) = $1)
            OR (LENGTH($2) > 0 AND email_id IS NOT NULL AND LOWER(TRIM(email_id)) = $2)
         ORDER BY created_at DESC LIMIT 1`,
        [cleanMobile, email]
      ).catch(() => ({ rows: [] }));
      
      const cand = candRes.rows[0] || {};
      let empCode = cand.reference_code || cand.employee_id || '';
      if (!empCode || !/^CAND\d+$/.test(empCode)) {
        const seqRes = await query(`SELECT nextval('candidate_reference_seq') AS seq`).catch(() => ({ rows: [] }));
        empCode = seqRes.rows[0]?.seq ? `CAND${seqRes.rows[0].seq}` : `CAND${Math.floor(10000 + Math.random() * 90000)}`;
      }
      attemptedEmpCode = empCode;

      // mobile_number is VARCHAR(15) — normalize to digits (last 10) so raw
      // "+91 98xxx xxxxx" style values can never overflow the column.
      const rawMobileValue = rawMobile || cand.mobile_number || cleanMobile || '';
      const mobileDigits = String(rawMobileValue).replace(/\D/g, '');
      const effectiveMobile = mobileDigits.length >= 10
        ? mobileDigits.slice(-10)
        : (String(rawMobileValue).trim().slice(0, 15) || `emp${Date.now().toString().slice(-10)}`);
      const effectiveEmail = (email || cand.email_id || `employee_${empCode.toLowerCase()}@internal.local`).slice(0, 100);
      const empStatus = isStaffUser ? 'ACTIVE' : 'ONBOARDING';
      const actStatus = isStaffUser ? 'APPROVED' : 'PENDING';

      const createRes = await query(
        `INSERT INTO employees (
          employee_id, user_id, candidate_id, full_name, mobile_number, email_id,
          designation, department, joining_date, employment_type, offered_salary,
          employee_status, activation_status, activated_at, branch_office, gender
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, 'Sales & Support', CURRENT_DATE, 'Full-time', $11,
          $8, $9, $10, $12, $13
        ) ON CONFLICT (mobile_number) DO UPDATE SET
          user_id = COALESCE(employees.user_id, EXCLUDED.user_id),
          employee_status = CASE WHEN EXCLUDED.employee_status = 'ACTIVE' THEN 'ACTIVE' ELSE employees.employee_status END,
          activation_status = CASE WHEN EXCLUDED.activation_status = 'APPROVED' THEN 'APPROVED' ELSE employees.activation_status END,
          activated_at = COALESCE(employees.activated_at, EXCLUDED.activated_at)
        RETURNING *`,
        [
          empCode, req.user?.id || null, cand.id || null, req.user?.full_name || cand.full_name || 'Employee',
          effectiveMobile, effectiveEmail,
          cand.target_role || (isStaffUser ? (userRole === 'HR' || userRole.startsWith('HR_') ? 'HR Manager' : 'Administrator') : 'TC'),
          empStatus, actStatus, isStaffUser ? new Date() : null, Number(cand.offered_salary) || 18000, cand.branch_office || null, cand.gender || null
        ]
      ).catch(e => {
        logger.warn('[EMPLOYEE ROUTE] Auto-create employee fallback notice:', e.message);
        return { rows: [] };
      });
      rows = createRes.rows;
      }

      // Last resort: the INSERT above can still fail on OTHER unique columns
      // (employee_id / email_id / user_id) — adopt the conflicting existing
      // row instead of returning 404.
      if (rows.length === 0) {
        const rawMobile = req.user?.mobile || '';
        const cleanMobile = rawMobile ? String(rawMobile).replace(/\D/g, '').slice(-10) : '';
        const email = (req.user?.email || '').trim().toLowerCase();
        const { rows: adopted } = await query(
          `SELECT * FROM employees
           WHERE user_id = $1
              OR employee_id = $4
              OR (LENGTH($2) = 10 AND RIGHT(REGEXP_REPLACE(COALESCE(mobile_number, ''), '\\D', '', 'g'), 10) = $2)
              OR (LENGTH($3) > 0 AND email_id IS NOT NULL AND LOWER(TRIM(email_id)) = $3)
           ORDER BY CASE WHEN employee_status != 'TERMINATED' THEN 0 ELSE 1 END, created_at DESC
           LIMIT 1`,
          [req.user?.id || null, cleanMobile, email, attemptedEmpCode || '']
        ).catch(() => ({ rows: [] }));
        if (adopted.length > 0) {
          rows = adopted;
          if (req.user?.id && !rows[0].user_id) {
            await query(`UPDATE employees SET user_id = $1 WHERE id = $2`, [req.user.id, rows[0].id]).catch(() => {});
            rows[0].user_id = req.user.id;
          }
        }
      }
    }

    if (rows.length > 0) {
      req.employee = rows[0];
      // Ensure user_id is linked to employee record
      if (!req.employee.user_id && req.user?.id) {
        await query(`UPDATE employees SET user_id = $1 WHERE id = $2`, [req.user.id, req.employee.id]).catch(() => {});
        req.employee.user_id = req.user.id;
      }
      // Ensure users table employee_id is strictly in sync with the employee's true code (skip if another user already owns that code)
      if (req.user?.id && req.employee.employee_id && req.user.employee_id !== req.employee.employee_id) {
        await query(
          `UPDATE users
              SET employee_id = $1
            WHERE id = $2
              AND employee_id IS DISTINCT FROM $1
              AND NOT EXISTS (
                SELECT 1 FROM users u2 WHERE u2.employee_id = $1 AND u2.id <> $2
              )`,
          [req.employee.employee_id, req.user.id]
        ).catch(() => {});
        req.user.employee_id = req.employee.employee_id;
      }
      return next();
    }

    if (['SUPER_ADMIN', 'SUPERADMIN', 'SUB_ADMIN'].includes(String(req.user?.role || '').toUpperCase())) {
      req.employee = { id: null, user_id: req.user?.id || null, designation: req.user?.role || 'SUPER_ADMIN' };
      return next();
    }

    return res.status(404).json({ success: false, message: 'Employee profile record not found' });
  } catch (err) {
    next(err);
  }
}

router.use(resolveEmployee);
router.use(candidateOnboardingGuard);

// ── Daily Commitments & Attendance Gated Endpoints ─────────────────────────
const commitmentsService = require('./employee-commitments.service');
const requireDayUnlocked = require('../../middleware/attendance/requireDayUnlocked.middleware');
const { sendTopPerformers } = require('../incentives/top-performers.service');
const { sendTeamBirthdaysToday } = require('../employee-management/birthday.service');

// GET /day-status is registered earlier (right after jwtAuth) so it never
// depends on resolveEmployee succeeding — see the dedicated handler above.

// POST /attendance/check-in & /check-in — Mark attendance
const handleCheckIn = async (req, res, next) => {
  try {
    const result = await commitmentsService.executeCheckIn({ reqUser: req.user, body: req.body });
    return res.json(result);
  } catch (err) {
    next(err);
  }
};
router.post('/attendance/check-in', handleCheckIn);
router.post('/check-in', handleCheckIn);

// Save structured daily task commitments (morning targets: bank/process/count)
router.post('/tasks/commitments', async (req, res, next) => {
  try {
    const result = await commitmentsService.saveDailyTaskCommitments({
      reqUser: req.user,
      tasks: req.body?.tasks
    });
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message, code: err.code });
  }
});

// Submit cumulative checkpoint progress (12 PM / 4 PM / 6 PM IST windows)
router.post('/tasks/progress', async (req, res, next) => {
  try {
    const result = await commitmentsService.saveTaskProgress({
      reqUser: req.user,
      checkpoint: req.body?.checkpoint,
      updates: req.body?.updates
    });
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message, code: err.code });
  }
});

// GET /tasks/today & /tasks — Get today's tasks and carry-over tasks
const handleGetTasks = async (req, res, next) => {
  try {
    const result = await commitmentsService.getTodayTasks({ reqUser: req.user });
    return res.json({ success: true, data: result, carryOver: result.carryOver, today: result.today, commitments: result.commitments });
  } catch (err) {
    next(err);
  }
};
router.get('/tasks/today', handleGetTasks);
router.get('/tasks', handleGetTasks);

// POST /tasks — Add one draft task
router.post('/tasks', async (req, res, next) => {
  try {
    const result = await commitmentsService.addDraftTask({ reqUser: req.user, title: req.body?.title });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
});

// DELETE /tasks/:id — Remove draft task
router.delete('/tasks/:id', async (req, res, next) => {
  try {
    const result = await commitmentsService.deleteDraftTask({ reqUser: req.user, taskId: req.params.id });
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
});

// POST /tasks/submit & /commitments/submit — Submit commitments and unlock panel
const handleSubmitCommitments = async (req, res, next) => {
  try {
    const result = await commitmentsService.submitCommitments({ reqUser: req.user });
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};
router.post('/tasks/submit', handleSubmitCommitments);
router.post('/commitments/submit', handleSubmitCommitments);

// POST /tasks/extra & /attendance/tasks/extra — Add extra task during end-of-day review
const handleCreateExtraTask = async (req, res, next) => {
  try {
    const result = await commitmentsService.addExtraTask({
      reqUser: req.user,
      title: req.body?.title,
      isCompleted: req.body?.isCompleted !== false
    });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};
router.post('/tasks/extra', handleCreateExtraTask);
router.post('/attendance/tasks/extra', handleCreateExtraTask);

// POST /attendance/check-out & /check-out — Submit end-of-day review and check out
const handleCheckOut = async (req, res, next) => {
  try {
    const result = await commitmentsService.executeCheckOut({
      reqUser: req.user,
      completedTaskIds: req.body?.completedTaskIds || [],
      extraTasks: req.body?.extraTasks || [],
      verificationSessionId: req.body?.verificationSessionId
    });
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};
router.post('/attendance/check-out', handleCheckOut);
router.post('/check-out', handleCheckOut);

// POST /attendance/cancel-check-out & /cancel-check-out — Cancel check-out within 10-minute window
const handleCancelCheckOut = async (req, res, next) => {
  try {
    const result = await commitmentsService.cancelCheckOut({ reqUser: req.user });
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
};
router.post('/attendance/cancel-check-out', handleCancelCheckOut);
router.post('/cancel-check-out', handleCancelCheckOut);

// Protect all downstream employee routes with Attendance & Commitments Gate
router.use(requireDayUnlocked);

// GET /api/v1/employee/top-performers — this month's best sales staff per designation
router.get('/top-performers', sendTopPerformers);

// GET /api/v1/employee/birthdays/today — today's birthdays in the employee's own reporting line
router.get('/birthdays/today', sendTeamBirthdaysToday);

// GET /api/v1/employee/onboarding-status — Check onboarding progress
router.get('/onboarding-status', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { rows } = await query(`SELECT * FROM employee_onboarding_checklist WHERE employee_id = $1`, [empId]);
    
    if (rows.length === 0) {
      const newChecklist = await query(
        `INSERT INTO employee_onboarding_checklist (employee_id, overall_progress, current_stage) VALUES ($1, 20, 'JOINING_FORM_PENDING') RETURNING *`,
        [empId]
      );
      return res.json({ success: true, data: newChecklist.rows[0] });
    }

    res.json({ success: true, data: rows[0] });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/profile — Employee personal profile 360 details
router.get('/profile', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const empCode = req.employee.employee_id || req.employee.emp_code;
    const empMobile = req.employee.mobile_number || req.employee.mobile;

    // Try cache first (5 minute TTL)
    const cacheKey = `employee:profile:${empId}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      logger.debug(`[Cache] Employee profile cache hit for empId: ${empId}`);
      return res.json({
        success: true,
        data: cached,
        employee: cached.employee,
        joining_details: cached.joining_details,
        kyc: cached.kyc,
        terms: cached.terms,
        documents: cached.documents,
        hierarchy: cached.hierarchy,
        incentives_summary: cached.incentives_summary,
        total_applications: cached.total_applications,
        approved_applications: cached.approved_applications,
        leads_count: cached.leads_count,
        team_size: cached.team_size,
        active_members: cached.active_members,
        cached: true
      });
    }

    // Execute all 10 independent sub-queries in parallel via Promise.all to eliminate sequential waterfall
    const [
      empRes,
      joiningRes,
      kycRes,
      docsRes,
      termsRes,
      hierarchyRes,
      incRes,
      appsRes,
      leadsRes,
      teamRes
    ] = await Promise.all([
      // 1. Employee profile record (strict join on candidate_id or exact reference_code)
      query(`
        SELECT e.*, c.resume_url,
               COALESCE(e.fluent_languages, c.fluent_languages) AS fluent_languages,
               COALESCE(NULLIF(TRIM(e.branch_office), ''), NULLIF(TRIM(c.branch_office), '')) AS branch_office
        FROM employees e
        LEFT JOIN employee_candidates c ON (e.candidate_id IS NOT NULL AND c.id = e.candidate_id) OR (e.candidate_id IS NULL AND c.reference_code = e.employee_id)
        WHERE e.id = $1
      `, [empId]),

      // 2. Joining details
      query(
        `SELECT * FROM employee_joining_details WHERE employee_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [empId]
      ),

      // 3. KYC details
      query(
        `SELECT * FROM employee_kyc WHERE employee_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [empId]
      ),

      // 4. Documents
      query(
        `SELECT * FROM employee_documents WHERE employee_id = $1 ORDER BY created_at DESC`,
        [empId]
      ),

      // 5. Terms acceptance
      query(
        `SELECT * FROM employee_terms_acceptance WHERE employee_id = $1 ORDER BY accepted_at DESC LIMIT 1`,
        [empId]
      ),

      // 6. Hierarchy
      query(`
        SELECT h.*,
               bh.full_name as branch_head_name,
               sm.full_name as senior_manager_name,
               tl.full_name as team_leader_name,
               mgr.full_name as manager_name
        FROM employee_hierarchy h
        LEFT JOIN employees bh ON bh.id = h.branch_head_id
        LEFT JOIN employees sm ON sm.id = h.senior_manager_id
        LEFT JOIN employees tl ON tl.id = h.team_leader_id
        LEFT JOIN employees mgr ON mgr.id = h.manager_id
        WHERE h.employee_id = $1 AND h.is_active = true
      `, [empId]),

      // 7. Incentives summary
      query(`
        SELECT 
          COALESCE(SUM(amount), 0) as total_incentives,
          COALESCE(SUM(CASE WHEN UPPER(status::text) IN ('PAID', 'COMPLETED') THEN amount ELSE 0 END), 0) as paid_incentives,
          COALESCE(SUM(CASE WHEN UPPER(status::text) = 'PENDING' THEN amount ELSE 0 END), 0) as pending_incentives
        FROM employee_incentive_transactions
        WHERE employee_id = $1
      `, [empId]).catch(() => ({ rows: [{ total_incentives: 0, paid_incentives: 0, pending_incentives: 0 }] })),

      // 8. Dynamic performance & team statistics
      query(`
        SELECT 
          COUNT(*) as total_applications,
          COUNT(*) FILTER (WHERE UPPER(status::text) IN ('APPROVED', 'DISBURSED', 'COMPLETED')) as approved_applications
        FROM applications
        WHERE employee_id = $1 OR submitted_by = $2
      `, [empId, req.user.id]),

      // 9. Leads count
      query(`
        SELECT COUNT(*) as leads_count
        FROM customers
        WHERE created_by = $1
      `, [req.user.id]),

      // 10. Team size (across all hierarchy tiers)
      query(`
        SELECT 
          COUNT(*) as team_size,
          COUNT(*) FILTER (WHERE is_active = true) as active_members
        FROM employee_hierarchy
        WHERE is_active = true
          AND employee_id <> $1
          AND (
            branch_head_id = $1
            OR senior_manager_id = $1
            OR manager_id = $1
            OR team_leader_id = $1
          )
      `, [empId])
    ]);

    const employee = empRes.rows[0] || req.employee;
    let kycData = kycRes.rows[0] || null;
    if (kycData) {
      if (!kycData.kyc_status) {
        kycData.kyc_status = (kycData.pan_number || kycData.aadhaar_number || kycData.bank_account_number) ? 'SUBMITTED' : 'NOT_SUBMITTED';
      }
    } else if (joiningRes.rows[0]) {
      const jData = joiningRes.rows[0];
      if (jData.pan_number || jData.aadhaar_number || jData.bank_account_number) {
        kycData = {
          pan_number: jData.pan_number || null,
          aadhaar_number: jData.aadhaar_number || null,
          bank_account_number: jData.bank_account_number || null,
          ifsc_code: jData.ifsc_code || null,
          kyc_status: 'SUBMITTED'
        };
      }
    }

    const appsData = appsRes.rows[0] || {};
    const leadsData = leadsRes.rows[0] || {};
    const teamData = teamRes.rows[0] || {};

    const responseData = {
      employee: {
        ...employee,
        total_applications: parseInt(appsData.total_applications || 0),
        approved_applications: parseInt(appsData.approved_applications || 0),
        leads_count: parseInt(leadsData.leads_count || 0),
        team_size: parseInt(teamData.team_size || 0),
        active_members: parseInt(teamData.active_members || 0)
      },
      joining_details: joiningRes.rows[0] || null,
      kyc: kycData,
      terms: termsRes.rows[0] || null,
      documents: docsRes.rows || [],
      hierarchy: {
        ...(hierarchyRes.rows[0] || {}),
        team_size: parseInt(teamData.team_size || 0),
        active_members: parseInt(teamData.active_members || 0)
      },
      incentives_summary: incRes.rows[0] || null,
      total_applications: parseInt(appsData.total_applications || 0),
      approved_applications: parseInt(appsData.approved_applications || 0),
      leads_count: parseInt(leadsData.leads_count || 0),
      team_size: parseInt(teamData.team_size || 0),
      active_members: parseInt(teamData.active_members || 0)
    };

    // Cache the response for 5 minutes
    await cache.set(cacheKey, responseData, 300).catch(err => {
      logger.warn('[Cache] Failed to cache employee profile:', err.message);
    });

    res.json({
      success: true,
      data: responseData,
      employee: responseData.employee,
      joining_details: responseData.joining_details,
      kyc: responseData.kyc,
      terms: responseData.terms,
      documents: responseData.documents,
      hierarchy: responseData.hierarchy,
      incentives_summary: responseData.incentives_summary,
      total_applications: responseData.total_applications,
      approved_applications: responseData.approved_applications,
      leads_count: responseData.leads_count,
      team_size: responseData.team_size,
      active_members: responseData.active_members
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/profile/photo — Upload own profile photo
router.post('/profile/photo', upload.single('photo'), async (req, res, next) => {
  try {
    const empId = req.employee.id;
    if (!req.file) return res.status(400).json({ success: false, message: 'Photo file is required' });

    const { url, key } = await uploadToS3(req.file.buffer, req.file.originalname, `employee-profile/${empId}`);
    const { getCloudFrontUrl } = require('../../services/aws/s3.service.js');
    const photoUrl = getCloudFrontUrl(url) || url;

    await query(`UPDATE employees SET profile_photo_url = $1, updated_at = NOW() WHERE id = $2`, [photoUrl, empId]);
    await cache.del(`employee:profile:${empId}`).catch(() => {});

    return res.json({ success: true, message: 'Profile photo uploaded successfully', data: { url: photoUrl, key } });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/joining-form — Submit Joining Registration Form
router.post('/joining-form', checkEmployeeIdentity, async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const {
      full_name, mobile_number, whatsapp_number, email_id, date_of_birth, gender,
      current_address, permanent_address, emergency_contact_name, emergency_contact_number,
      designation, department, joining_date, work_location, reporting_manager,
      employment_type, highest_qualification, passing_year, experience_type,
      previous_company, previous_designation, total_experience_years,
      offered_salary, incentive_structure, target_applicable, notice_period_days,
      referred_by, recruitment_source, bank_account_holder_name, bank_account_number,
      ifsc_code, pan_number, aadhaar_number, declaration_accepted
    } = req.body;

    const oversizedField = [
      ['experience_type', experience_type],
      ['ifsc_code', ifsc_code],
      ['pan_number', pan_number],
      ['aadhaar_number', aadhaar_number]
    ].find(([, value]) => value != null && String(value).length > 20);
    if (oversizedField) {
      return res.status(400).json({
        success: false,
        message: `${oversizedField[0]} must not exceed 20 characters.`
      });
    }

    // Invalidate cache when joining form is submitted
    await cache.del(`employee:profile:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate employee profile cache:', err.message);
    });
    await cache.del(`employee:verification:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate verification status cache:', err.message);
    });

    const safeParseInt = (val, defaultVal = null) => {
      if (val === null || val === undefined || val === '') return defaultVal;
      const str = String(val).trim().toUpperCase();
      if (['NAN', 'NONE', 'N/A', 'UNDEFINED', 'NULL'].includes(str)) return defaultVal;
      const parsed = parseInt(str, 10);
      return Number.isNaN(parsed) ? defaultVal : parsed;
    };

    const safeParseFloat = (val, defaultVal = 0) => {
      if (val === null || val === undefined || val === '') return defaultVal;
      const str = String(val).trim().toUpperCase();
      if (['NAN', 'NONE', 'N/A', 'UNDEFINED', 'NULL'].includes(str)) return defaultVal;
      const parsed = parseFloat(str);
      return Number.isNaN(parsed) ? defaultVal : parsed;
    };

    const validJoiningDate = (joining_date && joining_date !== 'CURRENT_DATE') 
      ? joining_date 
      : (req.employee.joining_date || new Date().toISOString().split('T')[0]);

    const { rows } = await query(
      `INSERT INTO employee_joining_details (
        employee_id, full_name, mobile_number, whatsapp_number, email_id, date_of_birth, gender,
        current_address, permanent_address, emergency_contact_name, emergency_contact_number,
        designation, department, joining_date, work_location, reporting_manager,
        employment_type, highest_qualification, passing_year, experience_type,
        previous_company, previous_designation, total_experience_years,
        offered_salary, incentive_structure, target_applicable, notice_period_days,
        referred_by, recruitment_source, bank_account_holder_name, bank_account_number,
        ifsc_code, pan_number, aadhaar_number, declaration_accepted, declaration_date,
        signature_ip_address, form_status, submitted_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        $12, $13, $14, $15, $16,
        $17, $18, $19, $20,
        $21, $22, $23,
        $24, $25, $26, $27,
        $28, $29, $30, $31,
        $32, $33, $34, $35, CURRENT_DATE,
        $36, 'SUBMITTED', NOW()
      )
      ON CONFLICT (employee_id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        current_address = EXCLUDED.current_address,
        bank_account_number = EXCLUDED.bank_account_number,
        ifsc_code = EXCLUDED.ifsc_code,
        form_status = 'SUBMITTED',
        updated_at = NOW()
      RETURNING *`,
      [
        empId, full_name || req.employee.full_name, mobile_number || req.employee.mobile_number, whatsapp_number || null, email_id || req.employee.email_id, date_of_birth || req.employee.date_of_birth || '1995-01-01', gender || req.employee.gender || 'Other',
        current_address || req.employee.current_address || 'Address', permanent_address || null, emergency_contact_name || 'Emergency Contact', emergency_contact_number || req.employee.mobile_number,
        designation || req.employee.designation, department || req.employee.department, validJoiningDate, work_location || 'Office', reporting_manager || null,
        employment_type || req.employee.employment_type || 'Full-time', highest_qualification || 'Graduate', safeParseInt(passing_year, null), experience_type || 'Fresher',
        previous_company || null, previous_designation || null, safeParseFloat(total_experience_years, 0),
        safeParseFloat(offered_salary, safeParseFloat(req.employee.offered_salary, 0)), incentive_structure || null, target_applicable || null, safeParseInt(notice_period_days, 0),
        referred_by || null, recruitment_source || null, bank_account_holder_name || req.employee.full_name, bank_account_number || '0000000000',
        ifsc_code || 'BANK0000000', pan_number || null, aadhaar_number || null, declaration_accepted !== false,
        req.ip
      ]
    );

    // Update onboarding progress
    await query(
      `UPDATE employee_onboarding_checklist SET joining_form_completed = true, joining_form_completed_at = NOW(), overall_progress = 40, current_stage = 'TERMS_PENDING' WHERE employee_id = $1`,
      [empId]
    );

    res.json({ success: true, message: 'Joining Form submitted successfully', data: rows[0] });

  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/terms-acceptance — Submit Terms & Video Verification
router.post('/terms-acceptance', upload.single('video'), async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { terms_version = '1.0', terms_content, accepted = true } = req.body;

    // Invalidate cache when terms are accepted
    await cache.del(`employee:profile:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate employee profile cache:', err.message);
    });
    await cache.del(`employee:verification:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate verification status cache:', err.message);
    });

    let video_url = null;
    let video_key = null;
    let video_file_name = null;
    let video_size = null;

    if (req.file) {
      video_file_name = req.file.originalname;
      video_size = req.file.size;
      const s3Res = await uploadToS3(req.file.buffer, req.file.originalname, 'employee-terms-videos');
      video_url = s3Res.url;
      video_key = s3Res.key;
    }

    const { rows } = await query(
      `INSERT INTO employee_terms_acceptance (
        employee_id, terms_version, terms_content, accepted, accepted_at, acceptance_ip_address,
        video_url, video_key, video_uploaded_at, video_file_name, video_size, verification_status
      ) VALUES ($1, $2, $3, $4, NOW(), $5, $6, $7, $8, $9, $10, $11)
      ON CONFLICT (employee_id) DO UPDATE SET
        accepted = EXCLUDED.accepted,
        accepted_at = NOW(),
        video_url = COALESCE(EXCLUDED.video_url, employee_terms_acceptance.video_url),
        verification_status = 'SUBMITTED',
        updated_at = NOW()
      RETURNING *`,
      [
        empId, terms_version, terms_content || 'GharKaPaisa Employee Terms & Conditions', accepted !== 'false', req.ip,
        video_url, video_key, video_url ? new Date() : null, video_file_name, video_size, video_url ? 'SUBMITTED' : 'PENDING'
      ]
    );

    // Update checklist
    await query(
      `UPDATE employee_onboarding_checklist SET terms_completed = true, terms_completed_at = NOW(), overall_progress = 60, current_stage = 'KYC_PENDING' WHERE employee_id = $1`,
      [empId]
    );

    res.json({ success: true, message: 'Terms and video accepted successfully', data: rows[0] });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/kyc — Submit KYC Details & Documents
router.post('/kyc', upload.fields([
  { name: 'pan_document', maxCount: 1 },
  { name: 'aadhaar_document', maxCount: 1 },
  { name: 'bank_document', maxCount: 1 }
]), checkEmployeeIdentity, async (req, res, next) => {
  try {
    const empId = req.employee.id;

    // Invalidate cache when KYC is submitted
    await cache.del(`employee:profile:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate employee profile cache:', err.message);
    });
    await cache.del(`employee:verification:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate verification status cache:', err.message);
    });

    // 1. Mandatory 3-Step Pre-requisite Check: Joining Form and Terms Acceptance must be completed first
    const checklistRes = await query(`SELECT * FROM employee_onboarding_checklist WHERE employee_id = $1`, [empId]);
    const checklist = checklistRes.rows[0] || {};

    const joiningRes = await query(`SELECT id, form_status FROM employee_joining_details WHERE employee_id = $1`, [empId]);
    const isJoiningDone = checklist.joining_form_completed || joiningRes.rows.length > 0;

    const termsRes = await query(`SELECT id, accepted FROM employee_terms_acceptance WHERE employee_id = $1`, [empId]);
    const isTermsDone = checklist.terms_completed || (termsRes.rows.length > 0 && termsRes.rows[0].accepted);

    if (!isJoiningDone || !isTermsDone) {
      const pendingSteps = [];
      if (!isJoiningDone) pendingSteps.push('Employee Joining Form');
      if (!isTermsDone) pendingSteps.push('Terms & Video Verification');
      return res.status(400).json({
        success: false,
        message: `Cannot submit KYC. Please complete the following prior steps first: ${pendingSteps.join(' and ')}.`
      });
    }

    const { pan_number, aadhaar_number, bank_account_number, bank_account_holder_name, ifsc_code } = req.body;

    // Fetch existing KYC record to preserve individual VERIFIED statuses when re-uploading other documents
    const existingKycRes = await query(`SELECT * FROM employee_kyc WHERE employee_id = $1`, [empId]);
    const existingKyc = existingKycRes.rows[0] || {};

    let pan_url = existingKyc.pan_document_url || null;
    let pan_key = existingKyc.pan_document_key || null;
    let aadhaar_url = existingKyc.aadhaar_document_url || null;
    let aadhaar_key = existingKyc.aadhaar_document_key || null;
    let bank_url = existingKyc.bank_document_url || null;
    let bank_key = existingKyc.bank_document_key || null;

    let pan_status = existingKyc.pan_status || 'PENDING';
    let pan_verified = existingKyc.pan_verified || false;
    let pan_rejection_reason = existingKyc.pan_rejection_reason || null;

    let aadhaar_status = existingKyc.aadhaar_status || 'PENDING';
    let aadhaar_verified = existingKyc.aadhaar_verified || false;
    let aadhaar_rejection_reason = existingKyc.aadhaar_rejection_reason || null;

    let bank_status = existingKyc.bank_status || 'PENDING';
    let bank_verified = existingKyc.bank_verified || false;
    let bank_rejection_reason = existingKyc.bank_rejection_reason || null;

    // If new PAN document uploaded: reset PAN status to UNDER_REVIEW
    if (req.files?.pan_document?.[0]) {
      const s3Res = await uploadToS3(req.files.pan_document[0].buffer, req.files.pan_document[0].originalname, 'employee-kyc');
      pan_url = s3Res.url;
      pan_key = s3Res.key;
      pan_status = 'UNDER_REVIEW';
      pan_verified = false;
      pan_rejection_reason = null;
    }

    // If new Aadhaar document uploaded: reset Aadhaar status to UNDER_REVIEW
    if (req.files?.aadhaar_document?.[0]) {
      const s3Res = await uploadToS3(req.files.aadhaar_document[0].buffer, req.files.aadhaar_document[0].originalname, 'employee-kyc');
      aadhaar_url = s3Res.url;
      aadhaar_key = s3Res.key;
      aadhaar_status = 'UNDER_REVIEW';
      aadhaar_verified = false;
      aadhaar_rejection_reason = null;
    }

    // If new Bank document uploaded: reset Bank status to UNDER_REVIEW
    if (req.files?.bank_document?.[0]) {
      const s3Res = await uploadToS3(req.files.bank_document[0].buffer, req.files.bank_document[0].originalname, 'employee-kyc');
      bank_url = s3Res.url;
      bank_key = s3Res.key;
      bank_status = 'UNDER_REVIEW';
      bank_verified = false;
      bank_rejection_reason = null;
    }

    // If initial submission (or newly provided number without prior status)
    if (pan_number && pan_status === 'PENDING') pan_status = 'UNDER_REVIEW';
    if (aadhaar_number && aadhaar_status === 'PENDING') aadhaar_status = 'UNDER_REVIEW';
    if (bank_account_number && bank_status === 'PENDING') bank_status = 'UNDER_REVIEW';

    // Determine overall KYC status
    let overallKycStatus = 'UNDER_REVIEW';
    if (pan_status === 'VERIFIED' && aadhaar_status === 'VERIFIED' && bank_status === 'VERIFIED') {
      overallKycStatus = 'VERIFIED';
    } else if (pan_status === 'REJECTED' || aadhaar_status === 'REJECTED' || bank_status === 'REJECTED') {
      // If any document is still rejected and hasn't been re-uploaded
      overallKycStatus = 'REJECTED';
    }

    const { rows } = await query(
      `INSERT INTO employee_kyc (
        employee_id, pan_number, pan_document_url, pan_document_key, pan_status, pan_verified, pan_rejection_reason,
        aadhaar_number, aadhaar_document_url, aadhaar_document_key, aadhaar_status, aadhaar_verified, aadhaar_rejection_reason,
        bank_account_number, bank_account_holder_name, ifsc_code,
        bank_document_url, bank_document_key, bank_status, bank_verified, bank_rejection_reason,
        kyc_status, submitted_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, NOW(), NOW())
      ON CONFLICT (employee_id) DO UPDATE SET
        pan_number = COALESCE(EXCLUDED.pan_number, employee_kyc.pan_number),
        pan_document_url = COALESCE(EXCLUDED.pan_document_url, employee_kyc.pan_document_url),
        pan_document_key = COALESCE(EXCLUDED.pan_document_key, employee_kyc.pan_document_key),
        pan_status = EXCLUDED.pan_status,
        pan_verified = EXCLUDED.pan_verified,
        pan_rejection_reason = EXCLUDED.pan_rejection_reason,
        aadhaar_number = COALESCE(EXCLUDED.aadhaar_number, employee_kyc.aadhaar_number),
        aadhaar_document_url = COALESCE(EXCLUDED.aadhaar_document_url, employee_kyc.aadhaar_document_url),
        aadhaar_document_key = COALESCE(EXCLUDED.aadhaar_document_key, employee_kyc.aadhaar_document_key),
        aadhaar_status = EXCLUDED.aadhaar_status,
        aadhaar_verified = EXCLUDED.aadhaar_verified,
        aadhaar_rejection_reason = EXCLUDED.aadhaar_rejection_reason,
        bank_account_number = COALESCE(EXCLUDED.bank_account_number, employee_kyc.bank_account_number),
        bank_account_holder_name = COALESCE(EXCLUDED.bank_account_holder_name, employee_kyc.bank_account_holder_name),
        ifsc_code = COALESCE(EXCLUDED.ifsc_code, employee_kyc.ifsc_code),
        bank_document_url = COALESCE(EXCLUDED.bank_document_url, employee_kyc.bank_document_url),
        bank_document_key = COALESCE(EXCLUDED.bank_document_key, employee_kyc.bank_document_key),
        bank_status = EXCLUDED.bank_status,
        bank_verified = EXCLUDED.bank_verified,
        bank_rejection_reason = EXCLUDED.bank_rejection_reason,
        kyc_status = EXCLUDED.kyc_status,
        submitted_at = NOW(),
        updated_at = NOW()
      RETURNING *`,
      [
        empId,
        pan_number || existingKyc.pan_number || null, pan_url, pan_key, pan_status, pan_verified, pan_rejection_reason,
        aadhaar_number || existingKyc.aadhaar_number || null, aadhaar_url, aadhaar_key, aadhaar_status, aadhaar_verified, aadhaar_rejection_reason,
        bank_account_number || existingKyc.bank_account_number || null, bank_account_holder_name || req.employee.full_name, ifsc_code || existingKyc.ifsc_code || null,
        bank_url, bank_key, bank_status, bank_verified, bank_rejection_reason,
        overallKycStatus
      ]
    );

    // Update checklist
    await query(
      `UPDATE employee_onboarding_checklist 
       SET kyc_submitted = true, kyc_submitted_at = NOW(), 
           overall_progress = 75, current_stage = $1 
       WHERE employee_id = $2`,
      [overallKycStatus === 'VERIFIED' ? 'ACTIVE' : 'KYC_UNDER_REVIEW', empId]
    );

    // Sync into employee_documents for individual document tracking
    if (req.files?.pan_document?.[0]) {
      await query(
        `INSERT INTO employee_documents (employee_id, document_type, document_url, document_key, document_file_name, verification_status)
         VALUES ($1, 'pan', $2, $3, $4, 'PENDING')`,
        [empId, pan_url, pan_key, req.files.pan_document[0].originalname]
      ).catch(() => {});
    }

    if (req.files?.aadhaar_document?.[0]) {
      await query(
        `INSERT INTO employee_documents (employee_id, document_type, document_url, document_key, document_file_name, verification_status)
         VALUES ($1, 'aadhaar', $2, $3, $4, 'PENDING')`,
        [empId, aadhaar_url, aadhaar_key, req.files.aadhaar_document[0].originalname]
      ).catch(() => {});
    }

    if (req.files?.bank_document?.[0]) {
      await query(
        `INSERT INTO employee_documents (employee_id, document_type, document_url, document_key, document_file_name, verification_status)
         VALUES ($1, 'bank_proof', $2, $3, $4, 'PENDING')`,
        [empId, bank_url, bank_key, req.files.bank_document[0].originalname]
      ).catch(() => {});
    }

    res.json({ success: true, message: 'KYC documents submitted for review', data: rows[0] });

  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/credit-cards — Get products list with Employee Incentive (distinct from Partner commission)
router.get('/credit-cards', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    
    // Fetch assigned bank IDs for this employee
    const assignedBanksRes = await query(`SELECT bank_id FROM employee_bank_assignments WHERE employee_id = $1`, [empId]);
    const assignedBankIds = new Set(assignedBanksRes.rows.map(r => r.bank_id));

    // Fetch active bonus rules for current date
    const activeRulesRes = await query(`
      SELECT bank_id, bonus_per_card, start_date, end_date, target_count
      FROM employee_bonus_rules
      WHERE employee_id = $1
        AND status = 'ACTIVE'
        AND CURRENT_DATE >= start_date
        AND CURRENT_DATE <= end_date
    `, [empId]);
    const activeRulesMap = new Map();
    activeRulesRes.rows.forEach(r => activeRulesMap.set(r.bank_id, r));

    // Fetch employee assigned links or default system products
    const { rows } = await query(`
      SELECT 
        p.id as product_id,
        p.bank_id,
        p.name as product_name,
        p.category,
        p.image_url,
        p.logo,
        p.description,
        p.features,
        p.eligibility_criteria,
        b.name as bank_name,
        b.logo_url as bank_logo,
        COALESCE(pl.incentive_amount, p.commission_amount, 500) as base_incentive,
        COALESCE(pl.employee_referral_url, CONCAT($2::text, '/apply/', p.id, '?emp=', $3::text)) as referral_url,
        COALESCE(pl.status, 'ACTIVE') as link_status
      FROM products p
      LEFT JOIN banks b ON b.id = p.bank_id
      LEFT JOIN employee_product_links pl ON pl.product_id = p.id AND pl.employee_id = $1
      WHERE p.is_active = true
      ORDER BY p.display_order ASC, p.created_at DESC
    `, [empId, process.env.FRONTEND_URL || 'https://gharkapaisa.in', req.employee.employee_id]);

    const enrichedProducts = rows.map(p => {
      let isBankAssigned = true;
      if (assignedBankIds.size > 0 && p.bank_id) {
        isBankAssigned = assignedBankIds.has(p.bank_id);
      }

      let bonusAmount = 0;
      if (isBankAssigned) {
        if (p.bank_id && activeRulesMap.has(p.bank_id)) {
          bonusAmount = parseFloat(activeRulesMap.get(p.bank_id).bonus_per_card || 0);
        } else {
          bonusAmount = parseFloat(p.base_incentive || 500);
        }
      } else {
        bonusAmount = 0; // If not assigned to bank -> Bonus = 0
      }

      return {
        ...p,
        is_bank_assigned: isBankAssigned,
        employee_incentive: bonusAmount
      };
    });

    res.json({ success: true, data: enrichedProducts });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/my-bonus-progress — Get active target & bonus progress for employee dashboard
// Same calculation as the Monthly Incentive Report (current month): assigned banks only,
// status 'approved' + App File Generated = Yes, cards 1..target ₹0, cards above target earn the rate.
router.get('/my-bonus-progress', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const now = new Date();
    const report = await getMonthlyIncentiveReportData(empId, now.getFullYear(), now.getMonth() + 1);
    const { start_date: periodStart, end_date: periodEnd } = report.period;

    let totalDepartmentUnlockedBonus = 0;
    let totalDepartmentPendingBonus = 0;

    // 1. Assigned banks with a target rule (shared bank rule, else the employee's own rule)
    const departmentBonusProgress = report.bank_breakdown
      .filter(bm => bm.rule_source)
      .map(bm => {
        const eligibleCount = bm.app_file_yes_cards_count;
        const targetCount = parseInt(bm.target_count || 0, 10);
        const bonusPerCard = parseFloat(bm.bonus_per_card || 0);
        const targetAchieved = eligibleCount >= targetCount;
        const earnedBonus = bm.earned_incentive;
        const remainingCount = Math.max(0, targetCount - eligibleCount);
        const percentage = targetCount > 0 ? Math.min(100, Math.round((eligibleCount / targetCount) * 100)) : 100;

        if (targetAchieved) {
          totalDepartmentUnlockedBonus += earnedBonus;
        } else {
          totalDepartmentPendingBonus += earnedBonus;
        }

        return {
          id: bm.bank_id,
          bank_id: bm.bank_id,
          bank_name: bm.bank_name,
          bank_logo: bm.bank_logo_url,
          rule_source: bm.rule_source,
          target_type: bm.target_type,
          start_date: periodStart,
          end_date: periodEnd,
          target_count: targetCount,
          approved_count: eligibleCount,
          bonus_per_card: bonusPerCard,
          projected_bonus: earnedBonus,
          earned_bonus: earnedBonus,
          is_department_bank: true,
          bonus_status: targetAchieved ? 'UNLOCKED' : 'HELD_TARGET_PENDING',
          remaining_count: remainingCount,
          remaining_bonus: remainingCount * bonusPerCard,
          target_achieved: targetAchieved,
          progress_percentage: percentage
        };
      });

    // 2. Assigned banks without a target rule: product incentive per eligible card
    const nonDepartmentIncentives = report.bank_breakdown
      .filter(bm => !bm.rule_source && bm.app_file_yes_cards_count > 0)
      .map(bm => ({
        bank_id: bm.bank_id,
        bank_name: bm.bank_name,
        bank_logo: bm.bank_logo_url,
        approved_count: bm.app_file_yes_cards_count,
        total_incentive: bm.earned_incentive,
        is_department_bank: false,
        bonus_status: 'IMMEDIATE_RELEASED'
      }));

    const totalNonDepartmentIncentive = nonDepartmentIncentives.reduce((sum, item) => sum + item.total_incentive, 0);

    res.json({
      success: true,
      period: report.period,
      summary: {
        total_earned_now: report.summary.total_incentive_earned,
        non_department_immediate_incentive: totalNonDepartmentIncentive,
        department_unlocked_bonus: totalDepartmentUnlockedBonus,
        department_pending_bonus: totalDepartmentPendingBonus
      },
      department_bonus_progress: departmentBonusProgress,
      non_department_incentives: nonDepartmentIncentives,
      // Fields read by the employee dashboard bonus widget
      bonus_rules: departmentBonusProgress,
      total_earned_bonus: report.summary.total_incentive_earned,
      data: departmentBonusProgress // Backward compatibility
    });
  } catch (err) {
    next(err);
  }
});


// POST /api/v1/employee/leads — Add Lead / Application by Employee
router.post('/leads', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    let { 
      full_name, mobile, email, product_id, city, state, pincode, 
      monthly_income, employment_type, card_bank, card_name, product_type,
      smart_emi_amount, loan_required_amount, tenure, process_by
    } = req.body;

    if (!full_name || !mobile) {
      return res.status(400).json({ success: false, message: 'Customer name and mobile number are required' });
    }

    const leadCategory = product_type || 'credit_card';
    const bankNameInput = card_bank || '';
    const cardNameInput = card_name || '';


    // 1. Resolve product_id and bank_id accurately
    let matchedProductId = null;
    let matchedBankId = null;
    let matchedProductName = cardNameInput || 'Loan / Card Application';

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(product_id);
    if (isUuid) {
      const prodRes = await query(`SELECT p.id, p.bank_id, p.name FROM products p WHERE p.id = $1`, [product_id]);
      if (prodRes.rows.length > 0) {
        matchedProductId = prodRes.rows[0].id;
        matchedBankId = prodRes.rows[0].bank_id;
        matchedProductName = prodRes.rows[0].name;
      }
    }

    if (!matchedProductId && (bankNameInput || cardNameInput || leadCategory)) {
      // Try to find matching product by bank and category/name
      const searchRes = await query(`
        SELECT p.id, p.bank_id, p.name 
        FROM products p
        LEFT JOIN banks b ON b.id = p.bank_id
        WHERE (
          (p.category::text = $1 OR p.name ILIKE $2)
          AND (b.name ILIKE $3 OR $3 IS NULL OR $3 = '')
        )
        ORDER BY p.display_order ASC, p.created_at DESC
        LIMIT 1
      `, [leadCategory, `%${cardNameInput}%`, `%${bankNameInput}%`]);

      if (searchRes.rows.length > 0) {
        matchedProductId = searchRes.rows[0].id;
        matchedBankId = searchRes.rows[0].bank_id;
        matchedProductName = searchRes.rows[0].name;
      }
    }

    if (!matchedBankId && bankNameInput) {
      const bankRes = await query(`SELECT id FROM banks WHERE LOWER(name) ILIKE $1 LIMIT 1`, [`%${bankNameInput.trim()}%`]);
      if (bankRes.rows.length > 0) {
        matchedBankId = bankRes.rows[0].id;
      }
    }

    // Fallback if still no product_id
    if (!matchedProductId) {
      const defaultProd = await query(`SELECT id, bank_id, name FROM products WHERE is_active = true ORDER BY display_order ASC LIMIT 1`);
      if (defaultProd.rows.length > 0) {
        matchedProductId = defaultProd.rows[0].id;
        matchedBankId = matchedBankId || defaultProd.rows[0].bank_id;
        matchedProductName = matchedProductName !== 'Loan / Card Application' ? matchedProductName : defaultProd.rows[0].name;
      } else {
        return res.status(400).json({ success: false, message: 'No active product found for lead mapping' });
      }
    }
    const { rows: [leadProduct] } = await query(`SELECT category::text AS category FROM products WHERE id = $1`, [matchedProductId]);
    if (isInsuranceProduct(leadProduct)) {
      return res.status(400).json({ success: false, message: 'Please use the insurance application form for this policy' });
    }

    // 2. Create or get customer
    let custRes = await query(`SELECT id FROM customers WHERE mobile = $1`, [mobile]);
    let customerId = null;
    if (custRes.rows.length > 0) {
      customerId = custRes.rows[0].id;
    } else {
      const newCust = await query(
        `INSERT INTO customers (full_name, mobile, email, city, state, pincode, monthly_income, employment_type, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [full_name, mobile, email || null, city || null, state || null, pincode || null, monthly_income ? parseFloat(monthly_income) : 0, employment_type || 'salaried', req.user.id]
      );
      customerId = newCust.rows[0].id;
    }

    // 3. Fetch employee product link if assigned
    const linkRes = await query(`SELECT id, incentive_amount FROM employee_product_links WHERE employee_id = $1 AND product_id = $2`, [empId, matchedProductId]);
    const linkId = linkRes.rows[0]?.id || null;
    const incentiveAmt = linkRes.rows[0]?.incentive_amount || 500;

    // 4. Generate App Number
    const appSeq = await query(`SELECT nextval('app_number_seq') as seq`);
    const date = new Date();
    const datePart = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
    const app_number = `APP${datePart}${appSeq.rows[0].seq}`;

    // 5. Dual-sync to direct_card_applications so it appears under Super Admin "Credit Card Loan Applications" / "ManageLoanApplications"
    try {
      await query(
        `INSERT INTO direct_card_applications (customer_name, mobile, bank_name, card_name, category, status)
         VALUES ($1, $2, $3, $4, $5, 'verified')`,
        [
          full_name.trim(),
          mobile.trim(),
          bankNameInput || 'Partner Bank',
          cardNameInput || matchedProductName,
          leadCategory
        ]
      );
    } catch (directErr) {
      logger.warn('Employee lead direct_card_applications sync warning:', directErr.message);
    }

    const processByVal = process_by || 'Punching Only';

    const cleanNumeric = (val) => {
      if (val === null || val === undefined || val === '') return null;
      const num = parseFloat(String(val).replace(/[^0-9.]/g, ''));
      return isNaN(num) ? null : num;
    };
    const parsedSmartEmiAmount = cleanNumeric(smart_emi_amount);
    const parsedLoanRequired = cleanNumeric(loan_required_amount);
    const parsedTenure = tenure ? (parseInt(String(tenure).replace(/[^0-9]/g, '')) || null) : null;

    const metadataObj = {
      smart_emi_amount: parsedSmartEmiAmount,
      loan_required_amount: parsedLoanRequired,
      tenure: parsedTenure,
      card_bank: bankNameInput,
      card_name: cardNameInput,
      product_type: leadCategory,
      process_by: processByVal
    };

    // 6. Create Application record with employee attribution
    const { rows } = await query(
      `INSERT INTO applications (
        app_number, customer_id, product_id, bank_id, partner_id, submitted_by, employee_id, employee_link_id,
        source_type, process_type, process_by, status, commission_amount, customer_name, customer_mobile,
        smart_emi_amount, loan_required_amount, tenure, metadata
      ) VALUES (
        $1, $2, $3, $4, '00000000-0000-0000-0000-000000000000', $5, $6, $7,
        'EMPLOYEE', 'lead_punching', $15, 'submitted', $8, $9, $10,
        $11, $12, $13, $14::jsonb
      ) RETURNING *`,
      [
        app_number, customerId, matchedProductId, matchedBankId, req.user.id, empId, linkId, incentiveAmt, full_name, mobile,
        parsedSmartEmiAmount, parsedLoanRequired, parsedTenure, JSON.stringify(metadataObj), processByVal
      ]
    );

    res.status(201).json({
      success: true,
      message: 'Lead created successfully under employee tracking',
      data: rows[0]
    });

  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/applications — My applications list
router.get('/applications', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { rows } = await query(`
      SELECT 
        a.*,
        c.full_name as customer_name, c.mobile as customer_mobile, c.email as customer_email,
        p.name as product_name, p.logo as product_logo, b.name as bank_name
      FROM applications a
      JOIN customers c ON c.id = a.customer_id
      JOIN products p ON p.id = a.product_id
      LEFT JOIN banks b ON b.id = p.bank_id
      WHERE a.employee_id = $1
      ORDER BY a.created_at DESC
    `, [empId]);

    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/team — Branch Head, Senior Manager, Manager & TL Team Members view

// Supervisors: existing hierarchy view
// TC: own Team Leader + active TCs in the same team with today's performance
router.get('/team', async (req, res, next) => {
  try {
    const empId = req.employee?.id || null;
    const designation = req.employee?.designation || '';
    const desgUpper = String(designation).toUpperCase();
    const isSuperAdmin = ['SUPER_ADMIN', 'SUPERADMIN', 'SUB_ADMIN'].includes(String(req.user?.role || '').toUpperCase());

    // --------------------------------------------------
    // SELECTED REPORTING DATE (IST)
    // --------------------------------------------------
    const requestedDate = String(req.query.date || '').trim();

    const selectedDate = requestedDate ||
      new Date().toLocaleDateString('en-CA', {
        timeZone: 'Asia/Kolkata'
      });

    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid date. Expected YYYY-MM-DD.'
      });
    }

    const parsedDate = new Date(`${selectedDate}T00:00:00.000Z`);

    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== selectedDate
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid calendar date.'
      });
    }

    // --------------------------------------------------
    // ATTACH UPDATED TASK PROGRESS TO EMPLOYEE ROWS
    // --------------------------------------------------
    const attachUpdatedTaskProgress = async (members) => {
      if (!members || !members.length) return members || [];

      const employeeIds = members
        .map(member => member.id)
        .filter(Boolean);

      if (!employeeIds.length) return members;

      let progressRows = [];
      try {
        const result = await query(
          `SELECT
             c.employee_id,
             COALESCE(SUM(c.committed_count), 0)::int AS updated_total_tasks,
             COALESCE(SUM(lp.completed_count), 0)::int AS updated_completed_tasks,
             COALESCE(SUM(GREATEST(COALESCE(lp.completed_count, 0) - c.committed_count, 0)), 0)::int AS updated_extra_tasks,
             COALESCE(
               jsonb_agg(
                 jsonb_build_object(
                   'commitment_id', c.id,
                   'bank_name', c.bank_name,
                   'process_type', c.task_category,
                   'process_detail', c.task_description,
                   'task_description', c.task_description,
                   'total_tasks', c.committed_count,
                   'completed_tasks', COALESCE(lp.completed_count, 0),
                   'extra_tasks', GREATEST(COALESCE(lp.completed_count, 0) - c.committed_count, 0),
                   'checkpoint', lp.checkpoint,
                   -- Department-wise payloads (schema-safe: NULL / {} when unmigrated)
                   'department', NULLIF(TRIM(to_jsonb(c)->>'department'), ''),
                   'commitment_data', COALESCE(to_jsonb(c)->'commitment_data', '{}'::jsonb),
                   'progress_data', COALESCE(lp.progress_data, '{}'::jsonb),
                   'checkpoints', COALESCE(cps.checkpoints, '{}'::jsonb)
                 )
                 ORDER BY c.created_at
               ),
               '[]'::jsonb
             ) AS updated_task_details
           FROM employee_task_commitments c
           LEFT JOIN LATERAL (
             SELECT
               p.completed_count,
               p.checkpoint,
               to_jsonb(p)->'progress_data' AS progress_data
             FROM employee_task_progress p
             WHERE p.commitment_id = c.id
               AND p.task_date = $1::date
             ORDER BY p.submitted_at DESC
             LIMIT 1
           ) lp ON true
           -- Every checkpoint snapshot (12PM / 4PM / 6PM / CHECKOUT) for this commitment
           LEFT JOIN LATERAL (
             SELECT jsonb_object_agg(
                      UPPER(p2.checkpoint),
                      jsonb_build_object(
                        'completed_count', p2.completed_count,
                        'progress_data', COALESCE(to_jsonb(p2)->'progress_data', '{}'::jsonb),
                        'submitted_at', p2.submitted_at
                      )
                    ) AS checkpoints
             FROM employee_task_progress p2
             WHERE p2.commitment_id = c.id
               AND p2.task_date = $1::date
           ) cps ON true
           WHERE c.task_date = $1::date
             AND c.employee_id = ANY($2::uuid[])
           GROUP BY c.employee_id`,
          [selectedDate, employeeIds]
        );
        progressRows = result.rows || [];
      } catch (progressErr) {
        logger.warn('attachUpdatedTaskProgress query failed:', progressErr.message);
        return members;
      }

      const progressMap = new Map(
        progressRows.map(row => [String(row.employee_id), row])
      );

      return members.map(member => {
        const progress = progressMap.get(String(member.id));
        const details = Array.isArray(progress?.updated_task_details)
          ? progress.updated_task_details
          : [];

        // Employee-level checkpoint totals (sum of every commitment's
        // cumulative completed_count submitted at that checkpoint).
        const checkpointTotals = {};
        for (const cp of ['12PM', '4PM', '6PM', 'CHECKOUT']) {
          const submitted = details.filter(d => d?.checkpoints && d.checkpoints[cp]);
          checkpointTotals[cp] = submitted.length
            ? submitted.reduce((sum, d) => sum + (Number(d.checkpoints[cp].completed_count) || 0), 0)
            : null;
        }

        const commitmentDepartments = [...new Set(
          details.map(d => d?.department).filter(Boolean)
        )];

        return {
          ...member,
          department: member.department || commitmentDepartments[0] || null,
          commitment_departments: commitmentDepartments,
          checkpoint_totals: checkpointTotals,
          updated_total_tasks: Number(progress?.updated_total_tasks || 0),
          updated_completed_tasks: Number(progress?.updated_completed_tasks || 0),
          updated_extra_tasks: Number(progress?.updated_extra_tasks || 0),
          updated_task_details: details
        };
      });
    };

    // --------------------------------------------------
    // SUPER ADMIN — ORGANIZATION-WIDE TEAM DATA
    // Handled before employee hierarchy/designation lookups so Super Admins
    // and Sub Admins always receive the organization-wide overview.
    // --------------------------------------------------
    if (isSuperAdmin) {
      // Schema-tolerant: columns added by boot migrations (branch_office,
      // branch_head_id, senior_manager_id) are read via to_jsonb() so a
      // missing column yields NULL instead of a SQL error. users.role is the
      // user_role ENUM, so it must be cast to text before UPPER().
      const organizationSql =
        `WITH selected_day AS (
          SELECT $1::date AS report_date
        ),
        active_hierarchy AS (
          SELECT DISTINCT ON (h.employee_id)
            h.employee_id,
            h.hierarchy_level,
            NULLIF(to_jsonb(h)->>'branch_head_id', '')::uuid AS branch_head_id,
            NULLIF(to_jsonb(h)->>'senior_manager_id', '')::uuid AS senior_manager_id,
            h.manager_id,
            h.team_leader_id
          FROM employee_hierarchy h
          WHERE h.is_active = true
          ORDER BY h.employee_id, h.updated_at DESC NULLS LAST
        ),
        attendance_today AS (
          SELECT DISTINCT ON (a.employee_id)
            a.employee_id,
            a.status,
            a.check_in_time,
            a.check_out_time
          FROM employee_attendance a
          CROSS JOIN selected_day d
          WHERE a.attendance_date = d.report_date
          ORDER BY a.employee_id, a.check_in_time DESC NULLS LAST
        ),
        tasks_today AS (
          SELECT
            t.employee_id,
            COUNT(*)::int AS assigned_tasks,
            COUNT(*) FILTER (
              WHERE LOWER(t.status) = 'completed'
            )::int AS completed_tasks
          FROM employee_tasks t
          CROSS JOIN selected_day d
          WHERE t.task_date = d.report_date
          GROUP BY t.employee_id
        ),
        org_members AS (
          SELECT
            e.id,
            e.full_name,
            e.employee_id,
            e.designation,
            e.mobile_number,
            COALESCE(
              NULLIF(TRIM(to_jsonb(e)->>'branch_office'), ''),
              NULLIF(TRIM(to_jsonb(c)->>'branch_office'), '')
            ) AS branch_code,
            COALESCE(
              NULLIF(TRIM(to_jsonb(e)->>'department'), ''),
              NULLIF(TRIM(to_jsonb(u)->>'department'), '')
            ) AS department,
            CASE REPLACE(COALESCE(
              NULLIF(UPPER(TRIM(h.hierarchy_level)), ''),
              CASE
                WHEN e.designation ILIKE '%branch head%' THEN 'BRANCH_HEAD'
                WHEN e.designation ILIKE '%senior manager%' THEN 'SENIOR_MANAGER'
                WHEN e.designation ILIKE '%team leader%' OR UPPER(TRIM(e.designation)) = 'TL' THEN 'TEAM_LEADER'
                WHEN e.designation ILIKE '%telecaller%' OR UPPER(TRIM(e.designation)) = 'TC' THEN 'TC'
                WHEN UPPER(TRIM(e.designation)) = 'MANAGER' OR (e.designation ILIKE '%manager%' AND e.designation NOT ILIKE '%hr%' AND e.designation NOT ILIKE '%human resource%') THEN 'MANAGER'
              END,
              ''
            ), ' ', '_')
              WHEN 'TL' THEN 'TEAM_LEADER'
              WHEN 'TELECALLER' THEN 'TC'
              ELSE NULLIF(REPLACE(COALESCE(
                NULLIF(UPPER(TRIM(h.hierarchy_level)), ''),
                CASE
                  WHEN e.designation ILIKE '%branch head%' THEN 'BRANCH_HEAD'
                  WHEN e.designation ILIKE '%senior manager%' THEN 'SENIOR_MANAGER'
                  WHEN e.designation ILIKE '%team leader%' OR UPPER(TRIM(e.designation)) = 'TL' THEN 'TEAM_LEADER'
                  WHEN e.designation ILIKE '%telecaller%' OR UPPER(TRIM(e.designation)) = 'TC' THEN 'TC'
                  WHEN UPPER(TRIM(e.designation)) = 'MANAGER' OR (e.designation ILIKE '%manager%' AND e.designation NOT ILIKE '%hr%' AND e.designation NOT ILIKE '%human resource%') THEN 'MANAGER'
                END,
                ''
              ), ' ', '_'), '')
            END AS hierarchy_level,
            h.branch_head_id,
            h.senior_manager_id,
            h.manager_id,
            h.team_leader_id
          FROM employees e
          LEFT JOIN users u ON u.id = e.user_id
          LEFT JOIN active_hierarchy h ON h.employee_id = e.id
          LEFT JOIN employee_candidates c ON c.id = e.candidate_id
          WHERE (
            UPPER(COALESCE(e.employee_status, 'ACTIVE')) = 'ACTIVE'
            OR UPPER(COALESCE(e.activation_status, '')) IN ('APPROVED', 'ACTIVE')
          )
            AND UPPER(COALESCE(e.employee_status, '')) NOT IN ('TERMINATED', 'INACTIVE', 'SUSPENDED', 'RESIGNED', 'REJECTED')
            AND (u.role IS NULL OR UPPER(u.role::text) = 'EMPLOYEE' OR h.employee_id IS NOT NULL)
            AND COALESCE(e.designation, '') NOT ILIKE '%HR%'
            AND COALESCE(e.designation, '') NOT ILIKE '%Human Resource%'
        )
        SELECT
          e.id,
          e.full_name,
          e.employee_id,
          e.employee_id AS employee_code,
          e.designation,
          e.mobile_number,
          e.branch_code,
          e.department,
          e.hierarchy_level,
          e.branch_head_id,
          e.senior_manager_id,
          e.manager_id,
          e.team_leader_id,
          COALESCE(a.status, 'NOT_MARKED') AS attendance_status,
          a.check_in_time,
          a.check_out_time,
          COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
          COALESCE(t.completed_tasks, 0)::int AS completed_tasks
        FROM org_members e
        LEFT JOIN attendance_today a ON a.employee_id = e.id
        LEFT JOIN tasks_today t ON t.employee_id = e.id
        ORDER BY
          CASE e.hierarchy_level
            WHEN 'BRANCH_HEAD' THEN 1
            WHEN 'SENIOR_MANAGER' THEN 2
            WHEN 'MANAGER' THEN 3
            WHEN 'TEAM_LEADER' THEN 4
            WHEN 'TC' THEN 5
            ELSE 6
          END,
          e.full_name ASC`;

      // Never 500 the overview: on any SQL failure fall back to a minimal
      // base-schema query (employees + that day's attendance) and flag it.
      let organizationRows = [];
      let degraded = false;
      try {
        ({ rows: organizationRows } = await query(organizationSql, [selectedDate]));
      } catch (orgErr) {
        degraded = true;
        logger.error('Super Admin team overview query failed; using fallback', {
          message: orgErr.message,
          code: orgErr.code
        });
        try {
          ({ rows: organizationRows } = await query(
            `SELECT
               e.id,
               e.full_name,
               e.employee_id,
               e.employee_id AS employee_code,
               e.designation,
               e.mobile_number,
               NULL::text AS branch_code,
               NULLIF(TRIM(e.department), '') AS department,
               NULL::text AS hierarchy_level,
               NULL::uuid AS branch_head_id,
               NULL::uuid AS senior_manager_id,
               NULL::uuid AS manager_id,
               NULL::uuid AS team_leader_id,
               COALESCE(a.status, 'NOT_MARKED') AS attendance_status,
               a.check_in_time,
               a.check_out_time,
               0 AS assigned_tasks,
               0 AS completed_tasks
             FROM employees e
             LEFT JOIN employee_attendance a
               ON a.employee_id = e.id AND a.attendance_date = $1::date
             WHERE UPPER(COALESCE(e.employee_status, 'ACTIVE')) = 'ACTIVE'
             ORDER BY e.full_name ASC`,
            [selectedDate]
          ));
        } catch (fallbackErr) {
          logger.error('Super Admin team overview fallback query failed', {
            message: fallbackErr.message,
            code: fallbackErr.code
          });
          organizationRows = [];
        }
      }

      const enrichedOrganizationRows =
        await attachUpdatedTaskProgress(organizationRows);

      return res.json({
        success: true,
        is_super_admin_view: true,
        designation: req.user?.role || 'Super Admin',
        today: selectedDate,
        organization_team: enrichedOrganizationRows,
        ...(degraded ? { degraded: true } : {})
      });
    }


    // --------------------------------------------------
    // FULL DOWNLINE: every employee below the logged-in employee at any level
    // (e.g. Senior Manager -> Managers, Team Leaders, Telecallers). Walks the
    // reporting chain recursively, so a TC linked only to a TL that reports to
    // a Manager under this Senior Manager is still included.
    // --------------------------------------------------
    const fetchFullDownline = async () => {
      try {
        const { rows } = await query(
          `WITH RECURSIVE ah AS (
             SELECT DISTINCT ON (h.employee_id)
               h.employee_id, h.hierarchy_level, h.branch_head_id,
               h.senior_manager_id, h.manager_id, h.team_leader_id
             FROM employee_hierarchy h
             WHERE h.is_active = true
             ORDER BY h.employee_id, h.updated_at DESC NULLS LAST
           ),
           down AS (
             SELECT ah.employee_id, ah.hierarchy_level, ah.branch_head_id, ah.senior_manager_id,
                    ah.manager_id, ah.team_leader_id, 1 AS depth
             FROM ah
             WHERE ah.employee_id <> $1::uuid
               AND $1::uuid IN (ah.branch_head_id, ah.senior_manager_id, ah.manager_id, ah.team_leader_id)
             UNION
             SELECT c.employee_id, c.hierarchy_level, c.branch_head_id, c.senior_manager_id,
                    c.manager_id, c.team_leader_id, d.depth + 1
             FROM ah c
             JOIN down d ON d.employee_id IN (c.branch_head_id, c.senior_manager_id, c.manager_id, c.team_leader_id)
             WHERE c.employee_id <> $1::uuid AND d.depth < 6
           ),
           members AS (
             SELECT DISTINCT ON (employee_id) *
             FROM down
             ORDER BY employee_id, depth
           ),
           attendance_day AS (
             SELECT DISTINCT ON (a.employee_id)
               a.employee_id, a.status, a.check_in_time, a.check_out_time
             FROM employee_attendance a
             WHERE a.attendance_date = $2::date
             ORDER BY a.employee_id, a.check_in_time DESC NULLS LAST
           ),
           tasks_day AS (
             SELECT t.employee_id,
                    COUNT(*)::int AS assigned_tasks,
                    COUNT(*) FILTER (WHERE LOWER(t.status) = 'completed')::int AS completed_tasks
             FROM employee_tasks t
             WHERE t.task_date = $2::date
             GROUP BY t.employee_id
           ),
           -- Cumulative completed count submitted at each checkpoint (12 PM / 4 PM / 6 PM)
           checkpoint_day AS (
             SELECT p.employee_id,
                    SUM(p.completed_count) FILTER (WHERE UPPER(p.checkpoint) = '12PM') AS cp_12pm,
                    SUM(p.completed_count) FILTER (WHERE UPPER(p.checkpoint) = '4PM') AS cp_4pm,
                    SUM(p.completed_count) FILTER (WHERE UPPER(p.checkpoint) = '6PM') AS cp_6pm
             FROM employee_task_progress p
             WHERE p.task_date = $2::date
             GROUP BY p.employee_id
           )
           SELECT
             e.id,
             e.full_name,
             e.employee_id,
             e.employee_id AS employee_code,
             e.designation,
             e.mobile_number,
             NULLIF(TRIM(to_jsonb(e)->>'department'), '') AS department,
             m.hierarchy_level,
             m.depth,
             m.branch_head_id,
             m.senior_manager_id,
             m.manager_id,
             m.team_leader_id,
             cp.cp_12pm,
             cp.cp_4pm,
             cp.cp_6pm,
             sm.full_name AS senior_manager_name,
             mgr.full_name AS manager_name,
             tl.full_name AS team_leader_name,
             COALESCE(a.status, 'NOT_MARKED') AS attendance_status,
             a.check_in_time,
             a.check_out_time,
             COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
             COALESCE(t.completed_tasks, 0)::int AS completed_tasks
           FROM members m
           JOIN employees e ON e.id = m.employee_id
           LEFT JOIN employees sm ON sm.id = m.senior_manager_id
           LEFT JOIN employees mgr ON mgr.id = m.manager_id
           LEFT JOIN employees tl ON tl.id = m.team_leader_id
           LEFT JOIN attendance_day a ON a.employee_id = e.id
           LEFT JOIN tasks_day t ON t.employee_id = e.id
           LEFT JOIN checkpoint_day cp ON cp.employee_id = e.id
           WHERE UPPER(COALESCE(e.employee_status, 'ACTIVE')) = 'ACTIVE'
           ORDER BY
             CASE UPPER(COALESCE(m.hierarchy_level, ''))
               WHEN 'BRANCH_HEAD' THEN 1
               WHEN 'SENIOR_MANAGER' THEN 2
               WHEN 'MANAGER' THEN 3
               WHEN 'TEAM_LEADER' THEN 4
               WHEN 'TL' THEN 4
               ELSE 5
             END,
             e.full_name ASC`,
          [empId, selectedDate]
        );
        return await attachUpdatedTaskProgress(rows);
      } catch (downlineErr) {
        logger.warn('My Team full downline query failed:', downlineErr.message);
        return [];
      }
    };

    // Remaining hierarchy levels require an employee row
    if (!empId) {
      return res.status(404).json({ success: false, message: 'Employee profile record not found' });
    }

    const { rows: ownHRows } = await query(
      `SELECT
        hierarchy_level,
        team_leader_id,
        manager_id,
        senior_manager_id,
        branch_head_id
      FROM employee_hierarchy
      WHERE employee_id = $1 AND is_active = true
      LIMIT 1`,
      [empId]
    );

    const ownH = ownHRows[0] || {};
    const hLevel = String(ownH.hierarchy_level || '').toUpperCase();

    const isTC = !isSuperAdmin && (
      hLevel === 'TC' ||
      hLevel === 'TELECALLER' ||
      desgUpper === 'TC' ||
      desgUpper.includes('TELECALLER')
    );

    // TC-specific daily team view
    if (isTC) {
      const teamLeaderId = ownH.team_leader_id;

      if (!teamLeaderId) {
        return res.json({
          success: true,
          is_tc_view: true,
          designation: designation || 'TC',
          today: null,
          team_leader: null,
          team: [],
          message: 'No Team Leader is assigned to your team yet.'
        });
      }

      const { rows: leaderRows } = await query(
        `SELECT id, full_name, employee_id, designation, mobile_number
         FROM employees
         WHERE id = $1
         LIMIT 1`,
        [teamLeaderId]
      );

      const { rows: teamRows } = await query(
        `WITH today AS (
            SELECT $3::date AS today_date
         ),
         team_members AS (
           SELECT
             e.id,
             e.full_name,
             e.employee_id,
             e.designation,
             e.mobile_number,
             e.employee_status,
             e.activation_status,
             h.hierarchy_level
           FROM employees e
           INNER JOIN employee_hierarchy h
             ON h.employee_id = e.id
            AND h.is_active = true
           WHERE h.team_leader_id = $1
             AND UPPER(COALESCE(h.hierarchy_level, '')) IN ('TC', 'TELECALLER')
             AND e.id <> $2
         ),
         attendance_today AS (
          SELECT
            a.employee_id,
            CASE
              WHEN COALESCE(a.status, 'ABSENT') IN ('LEAVE', 'ABSENT', 'PART_TIME')
                THEN COALESCE(a.status, 'ABSENT')

              WHEN a.status = 'HALF_DAY'
                OR (
                  a.check_in_time IS NOT NULL
                  AND (a.check_in_time AT TIME ZONE 'Asia/Kolkata')::time
                      BETWEEN TIME '11:00' AND TIME '17:00'
                )
                OR (
                  a.check_out_time IS NOT NULL
                  AND (a.check_out_time AT TIME ZONE 'Asia/Kolkata')::time
                      BETWEEN TIME '11:00' AND TIME '17:00'
                )
                THEN 'HALF_DAY'

              WHEN a.status = 'LATE'
                OR (
                  a.check_in_time IS NOT NULL
                  AND (a.check_in_time AT TIME ZONE 'Asia/Kolkata')::time
                      > TIME '09:35'
                )
                THEN 'LATE'

              ELSE COALESCE(a.status, 'ABSENT')
            END AS attendance_status,
            a.check_in_time,
            a.check_out_time
          FROM employee_attendance a
          CROSS JOIN today d
          WHERE a.attendance_date = d.today_date
        ),
         tasks_today AS (
           SELECT
             t.employee_id,
             COUNT(*)::int AS assigned_tasks,
             COUNT(*) FILTER (
               WHERE LOWER(t.status) = 'completed'
             )::int AS completed_tasks,
             COUNT(*) FILTER (
               WHERE LOWER(t.status) <> 'completed'
             )::int AS pending_tasks
           FROM employee_tasks t
           CROSS JOIN today d
           WHERE t.task_date = d.today_date
           GROUP BY t.employee_id
         ),
         sales_today AS (
           SELECT
             s.employee_id,
             COALESCE(SUM(s.total_cards), 0)::int AS cards_sold,
             COUNT(*)::int AS reports_submitted
           FROM employee_sales_reports s
           CROSS JOIN today d
           WHERE s.report_date = d.today_date
           GROUP BY s.employee_id
         )
         SELECT
           tm.*,
           COALESCE(a.attendance_status, 'NOT_MARKED') AS attendance_status,
           a.check_in_time,
           a.check_out_time,
           COALESCE(t.assigned_tasks, 0) AS assigned_tasks,
           COALESCE(t.completed_tasks, 0) AS completed_tasks,
           COALESCE(t.pending_tasks, 0) AS pending_tasks,
           COALESCE(s.cards_sold, 0) AS cards_sold,
           COALESCE(s.reports_submitted, 0) AS reports_submitted
         FROM team_members tm
         LEFT JOIN attendance_today a ON a.employee_id = tm.id
         LEFT JOIN tasks_today t ON t.employee_id = tm.id
         LEFT JOIN sales_today s ON s.employee_id = tm.id
         ORDER BY tm.full_name ASC`,
        [teamLeaderId, empId, selectedDate]
      );

      const enrichedTeamRows = await attachUpdatedTaskProgress(teamRows);

      const summary = enrichedTeamRows.reduce((acc, member) => {
        const attendance = String(member.attendance_status).toUpperCase();

        acc.total_members += 1;
        if (attendance === 'PRESENT' || attendance === 'LATE') {
          acc.present += 1;
        }
        if (attendance === 'LATE') acc.late += 1;
        if (attendance === 'HALF_DAY') acc.half_day += 1;
        if (attendance === 'ABSENT') acc.absent += 1;
        if (attendance === 'NOT_MARKED') acc.not_marked += 1;

        acc.assigned_tasks += Number(member.assigned_tasks || 0);
        acc.completed_tasks += Number(member.completed_tasks || 0);
        acc.pending_tasks += Number(member.pending_tasks || 0);
        acc.cards_sold += Number(member.cards_sold || 0);

        return acc;
      }, {
        total_members: 0,
        present: 0,
        late: 0,
        half_day: 0,
        absent: 0,
        not_marked: 0,
        assigned_tasks: 0,
        completed_tasks: 0,
        pending_tasks: 0,
        cards_sold: 0
      });

      return res.json({
        success: true,
        is_tc_view: true,
        designation: designation || 'TC',
        hierarchy_level: hLevel,
        today: selectedDate,
        team_leader: leaderRows[0] || null,
        team: enrichedTeamRows,
        summary,
        daily_target_configured: false
      });
    }

    // --------------------------------------------------
    // TEAM LEADER-SPECIFIC MY TEAM VIEW
    // --------------------------------------------------
    const isTeamLeader = !isSuperAdmin && (
      hLevel === 'TEAM_LEADER' ||
      hLevel === 'TL' ||
      desgUpper.includes('TEAM LEADER') ||
      desgUpper === 'TL'
    );

    if (isTeamLeader) {
      const managerId = ownH.manager_id || null;

      // Reporting Manager
      let reportingManager = null;

      if (managerId) {
        const { rows } = await query(
          `SELECT id, full_name, employee_id, designation
          FROM employees
          WHERE id = $1
          LIMIT 1`,
          [managerId]
        );

        reportingManager = rows[0] || null;
      }

      // Other TLs under the same Manager + TCs directly under this TL
      const { rows: memberRows } = await query(
        `WITH today AS (
          SELECT $3::date AS today_date
        ),
        team_members AS (
          -- Other Team Leaders reporting to the same Manager
          SELECT
            e.id,
            e.full_name,
            e.employee_id,
            e.designation,
            e.mobile_number,
            h.hierarchy_level,
            'TEAM_LEADER' AS team_group
          FROM employees e
          INNER JOIN employee_hierarchy h
            ON h.employee_id = e.id
            AND h.is_active = true
          WHERE $1::uuid IS NOT NULL
            AND h.manager_id = $1
            AND e.id <> $2
            AND UPPER(COALESCE(h.hierarchy_level, ''))
                IN ('TEAM_LEADER', 'TL')

          UNION ALL

          -- TCs directly reporting to the logged-in TL
          SELECT
            e.id,
            e.full_name,
            e.employee_id,
            e.designation,
            e.mobile_number,
            h.hierarchy_level,
            'TC' AS team_group
          FROM employees e
          INNER JOIN employee_hierarchy h
            ON h.employee_id = e.id
            AND h.is_active = true
          WHERE h.team_leader_id = $2
            AND UPPER(COALESCE(h.hierarchy_level, ''))
                IN ('TC', 'TELECALLER')
        ),
        attendance_today AS (
          SELECT
            a.employee_id,
            CASE
              WHEN COALESCE(a.status, 'ABSENT')
                    IN ('LEAVE', 'ABSENT', 'PART_TIME')
                THEN COALESCE(a.status, 'ABSENT')

              WHEN a.status = 'HALF_DAY'
                OR (
                  a.check_in_time IS NOT NULL
                  AND (a.check_in_time AT TIME ZONE 'Asia/Kolkata')::time
                      BETWEEN TIME '11:00' AND TIME '17:00'
                )
                OR (
                  a.check_out_time IS NOT NULL
                  AND (a.check_out_time AT TIME ZONE 'Asia/Kolkata')::time
                      BETWEEN TIME '11:00' AND TIME '17:00'
                )
                THEN 'HALF_DAY'

              WHEN a.status = 'LATE'
                OR (
                  a.check_in_time IS NOT NULL
                  AND (a.check_in_time AT TIME ZONE 'Asia/Kolkata')::time
                      > TIME '09:35'
                )
                THEN 'LATE'

              ELSE COALESCE(a.status, 'ABSENT')
            END AS attendance_status,
            a.check_in_time,
            a.check_out_time
          FROM employee_attendance a
          CROSS JOIN today d
          WHERE a.attendance_date = d.today_date
        ),
        tasks_today AS (
          SELECT
            t.employee_id,
            COUNT(*)::int AS assigned_tasks,
            COUNT(*) FILTER (
              WHERE LOWER(t.status) = 'completed'
            )::int AS completed_tasks,
            COUNT(*) FILTER (
              WHERE LOWER(t.status) <> 'completed'
            )::int AS pending_tasks
          FROM employee_tasks t
          CROSS JOIN today d
          WHERE t.task_date = d.today_date
          GROUP BY t.employee_id
        )
        SELECT
          tm.id,
          tm.full_name,
          tm.employee_id,
          tm.employee_id AS employee_code,
          tm.designation,
          tm.mobile_number,
          tm.hierarchy_level,
          tm.team_group,
          COALESCE(a.attendance_status, 'NOT_MARKED') AS attendance_status,
          a.check_in_time,
          a.check_out_time,
          COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
          COALESCE(t.completed_tasks, 0)::int AS completed_tasks
        FROM team_members tm
        LEFT JOIN attendance_today a
          ON a.employee_id = tm.id
        LEFT JOIN tasks_today t
          ON t.employee_id = tm.id
        ORDER BY
          CASE WHEN tm.team_group = 'TEAM_LEADER' THEN 1 ELSE 2 END,
          tm.full_name ASC`,
        [managerId, empId, selectedDate]
      );

      const enrichedMemberRows = await attachUpdatedTaskProgress(memberRows);

      const calculateSummary = (members) => {
        return members.reduce((acc, member) => {
          const attendance = String(
            member.attendance_status || ''
          ).toUpperCase();

          acc.total_members += 1;

          if (attendance === 'PRESENT' || attendance === 'LATE') {
            acc.present += 1;
          }

          if (attendance === 'LATE') acc.late += 1;
          if (attendance === 'HALF_DAY') acc.half_day += 1;
          if (attendance === 'ABSENT') acc.absent += 1;
          if (attendance === 'NOT_MARKED') acc.not_marked += 1;

          acc.assigned_tasks += Number(member.assigned_tasks || 0);
          acc.completed_tasks += Number(member.completed_tasks || 0);

          return acc;
        }, {
          total_members: 0,
          present: 0,
          late: 0,
          half_day: 0,
          absent: 0,
          not_marked: 0,
          assigned_tasks: 0,
          completed_tasks: 0
        });
      };

      const teamLeaders = enrichedMemberRows.filter(
        member => member.team_group === 'TEAM_LEADER'
      );

      const telecallers = enrichedMemberRows.filter(
        member => member.team_group === 'TC'
      );

      return res.json({
        success: true,
        is_tc_view: false,
        is_tl_view: true,
        designation: designation || 'Team Leader',
        hierarchy_level: hLevel,
        today: selectedDate,
        reporting_manager: reportingManager,
        team_leaders: teamLeaders,
        team_leader_summary: calculateSummary(teamLeaders),
        telecallers,
        tc_summary: calculateSummary(telecallers),
        downline: await fetchFullDownline()
      });
    }

    // --------------------------------------------------
    // SENIOR MANAGER-SPECIFIC MY TEAM VIEW
    // --------------------------------------------------
    const isSeniorManager =
      hLevel === 'SENIOR_MANAGER' ||
      desgUpper.includes('SENIOR MANAGER') ||
      desgUpper.includes('SENIOR_MANAGER');

    if (isSeniorManager) {
      const branchHeadId = ownH.branch_head_id || null;

      // --------------------------------------------------
      // REPORTING BRANCH HEAD
      // --------------------------------------------------
      let reportingBranchHead = null;

      if (branchHeadId) {
        const { rows: branchHeadRows } = await query(
          `SELECT
            id,
            full_name,
            employee_id,
            designation,
            mobile_number
          FROM employees
          WHERE id = $1
          LIMIT 1`,
          [branchHeadId]
        );

        reportingBranchHead = branchHeadRows[0] || null;
      }
      // --------------------------------------------------
      // SENIOR MANAGER: SELECTED TEAM LEADER → TCs
      // --------------------------------------------------
      const selectedSeniorManagerManagerId = String(
        req.query.senior_manager_manager_id || ''
      ).trim();

      const selectedSeniorManagerTlId = String(
        req.query.senior_manager_team_leader_id || ''
      ).trim();

      if (selectedSeniorManagerTlId) {
        const { rows: selectedTlRows } = await query(
          `SELECT
            e.id,
            e.full_name,
            e.employee_id,
            e.designation,
            h.manager_id
          FROM employees e
          INNER JOIN employee_hierarchy h
            ON h.employee_id = e.id
            AND h.is_active = true
          WHERE e.id = $1
            AND h.manager_id = $2
            AND h.senior_manager_id = $3
            AND UPPER(COALESCE(h.hierarchy_level, ''))
                IN ('TEAM_LEADER', 'TL')
          LIMIT 1`,
          [
            selectedSeniorManagerTlId,
            selectedSeniorManagerManagerId,
            empId
          ]
        );

        if (!selectedTlRows.length) {
          return res.status(404).json({
            success: false,
            message: 'Team Leader not found under this Manager.'
          });
        }

        const selectedSeniorTl = selectedTlRows[0];

        const { rows: tcRows } = await query(
          `WITH selected_day AS (
            SELECT $2::date AS report_date
          ),
          telecallers AS (
            SELECT
              e.id,
              e.full_name,
              e.employee_id,
              e.designation,
              e.mobile_number,
              h.hierarchy_level
            FROM employees e
            INNER JOIN employee_hierarchy h
              ON h.employee_id = e.id
              AND h.is_active = true
            WHERE h.team_leader_id = $1
          ),
          attendance_selected AS (
            SELECT
              a.employee_id,
              COALESCE(a.status, 'ABSENT') AS attendance_status,
              a.check_in_time,
              a.check_out_time
            FROM employee_attendance a
            CROSS JOIN selected_day d
            WHERE a.attendance_date = d.report_date
          ),
          tasks_selected AS (
            SELECT
              t.employee_id,
              COUNT(*)::int AS assigned_tasks,
              COUNT(*) FILTER (
                WHERE LOWER(t.status) = 'completed'
              )::int AS completed_tasks
            FROM employee_tasks t
            CROSS JOIN selected_day d
            WHERE t.task_date = d.report_date
            GROUP BY t.employee_id
          )
          SELECT
            tc.id,
            tc.full_name,
            tc.employee_id,
            tc.employee_id AS employee_code,
            tc.designation,
            tc.mobile_number,
            tc.hierarchy_level,
            COALESCE(a.attendance_status, 'NOT_MARKED') AS attendance_status,
            a.check_in_time,
            a.check_out_time,
            COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
            COALESCE(t.completed_tasks, 0)::int AS completed_tasks
          FROM telecallers tc
          LEFT JOIN attendance_selected a
            ON a.employee_id = tc.id
          LEFT JOIN tasks_selected t
            ON t.employee_id = tc.id
          ORDER BY tc.full_name ASC`,
          [selectedSeniorTl.id, selectedDate]
        );
        const enrichedTcRows = await attachUpdatedTaskProgress(tcRows);

        return res.json({
          success: true,
          is_tc_view: false,
          is_tl_view: false,
          is_manager_view: false,
          is_senior_manager_view: true,
          is_senior_manager_tc_view: true,
          selected_manager_id: selectedSeniorManagerManagerId,
          team_leader: selectedSeniorTl,
          telecallers: enrichedTcRows,
          today: selectedDate
        });
      }

      // --------------------------------------------------
      // SENIOR MANAGER: SELECTED MANAGER → TEAM LEADERS
      // --------------------------------------------------
      if (selectedSeniorManagerManagerId) {
        const { rows: selectedManagerRows } = await query(
          `SELECT
            e.id,
            e.full_name,
            e.employee_id,
            e.designation
          FROM employees e
          INNER JOIN employee_hierarchy h
            ON h.employee_id = e.id
            AND h.is_active = true
          WHERE e.id = $1
            AND h.senior_manager_id = $2
            AND UPPER(COALESCE(h.hierarchy_level, '')) = 'MANAGER'
          LIMIT 1`,
          [selectedSeniorManagerManagerId, empId]
        );

        if (!selectedManagerRows.length) {
          return res.status(404).json({
            success: false,
            message: 'Manager not found under this Senior Manager.'
          });
        }

        const { rows: seniorManagerTlRows } = await query(
          `WITH selected_day AS (
            SELECT $2::date AS report_date
          ),
          team_leaders AS (
            SELECT
              e.id,
              e.full_name,
              e.employee_id,
              e.designation,
              e.mobile_number,
              h.hierarchy_level
            FROM employees e
            INNER JOIN employee_hierarchy h
              ON h.employee_id = e.id
              AND h.is_active = true
            WHERE h.manager_id = $1
              AND h.senior_manager_id = $3
              AND UPPER(COALESCE(h.hierarchy_level, ''))
                  IN ('TEAM_LEADER', 'TL')
          ),
          attendance_selected AS (
            SELECT
              a.employee_id,
              COALESCE(a.status, 'ABSENT') AS attendance_status,
              a.check_in_time,
              a.check_out_time
            FROM employee_attendance a
            CROSS JOIN selected_day d
            WHERE a.attendance_date = d.report_date
          ),
          tasks_selected AS (
            SELECT
              t.employee_id,
              COUNT(*)::int AS assigned_tasks,
              COUNT(*) FILTER (
                WHERE LOWER(t.status) = 'completed'
              )::int AS completed_tasks
            FROM employee_tasks t
            CROSS JOIN selected_day d
            WHERE t.task_date = d.report_date
            GROUP BY t.employee_id
          )
          SELECT
            tl.id,
            tl.full_name,
            tl.employee_id,
            tl.employee_id AS employee_code,
            tl.designation,
            tl.mobile_number,
            tl.hierarchy_level,
            COALESCE(a.attendance_status, 'NOT_MARKED') AS attendance_status,
            a.check_in_time,
            a.check_out_time,
            COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
            COALESCE(t.completed_tasks, 0)::int AS completed_tasks
          FROM team_leaders tl
          LEFT JOIN attendance_selected a
            ON a.employee_id = tl.id
          LEFT JOIN tasks_selected t
            ON t.employee_id = tl.id
          ORDER BY tl.full_name ASC`,
          [
            selectedSeniorManagerManagerId,
            selectedDate,
            empId
          ]
        );
        const enrichedSeniorManagerTlRows =
          await attachUpdatedTaskProgress(seniorManagerTlRows);

        return res.json({
          success: true,
          is_tc_view: false,
          is_tl_view: false,
          is_manager_view: false,
          is_senior_manager_view: true,
          is_senior_manager_manager_view: true,
          selected_manager: selectedManagerRows[0],
          team_leaders: enrichedSeniorManagerTlRows,
          today: selectedDate
        });
      }


      // --------------------------------------------------
      // OTHER SENIOR MANAGERS UNDER THE SAME BRANCH HEAD
      // --------------------------------------------------
      const { rows: seniorManagerRows } = await query(
        `WITH selected_day AS (
          SELECT $3::date AS report_date
        ),
        members AS (
          SELECT
            e.id,
            e.full_name,
            e.employee_id,
            e.designation,
            e.mobile_number,
            h.hierarchy_level
          FROM employees e
          INNER JOIN employee_hierarchy h
            ON h.employee_id = e.id
            AND h.is_active = true
          WHERE $1::uuid IS NOT NULL
            AND h.branch_head_id = $1
            AND UPPER(COALESCE(h.hierarchy_level, '')) = 'SENIOR_MANAGER'
            AND e.id <> $2
        ),
        attendance_selected AS (
          SELECT
            a.employee_id,
            COALESCE(a.status, 'ABSENT') AS attendance_status,
            a.check_in_time,
            a.check_out_time
          FROM employee_attendance a
          CROSS JOIN selected_day d
          WHERE a.attendance_date = d.report_date
        ),
        tasks_selected AS (
          SELECT
            t.employee_id,
            COUNT(*)::int AS assigned_tasks,
            COUNT(*) FILTER (
              WHERE LOWER(t.status) = 'completed'
            )::int AS completed_tasks
          FROM employee_tasks t
          CROSS JOIN selected_day d
          WHERE t.task_date = d.report_date
          GROUP BY t.employee_id
        )
        SELECT
          m.id,
          m.full_name,
          m.employee_id,
          m.employee_id AS employee_code,
          m.designation,
          m.mobile_number,
          m.hierarchy_level,
          COALESCE(a.attendance_status, 'NOT_MARKED') AS attendance_status,
          a.check_in_time,
          a.check_out_time,
          COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
          COALESCE(t.completed_tasks, 0)::int AS completed_tasks
        FROM members m
        LEFT JOIN attendance_selected a
          ON a.employee_id = m.id
        LEFT JOIN tasks_selected t
          ON t.employee_id = m.id
        ORDER BY m.full_name ASC`,
        [branchHeadId, empId, selectedDate]
      );
      const enrichedSeniorManagerRows =
        await attachUpdatedTaskProgress(seniorManagerRows);
      const seniorManagerSummary = {
        total_members: enrichedSeniorManagerRows.length,
        present: enrichedSeniorManagerRows.filter(
          row => row.attendance_status === 'PRESENT'
        ).length,
        absent: enrichedSeniorManagerRows.filter(
          row => row.attendance_status === 'ABSENT'
        ).length,
        not_marked: enrichedSeniorManagerRows.filter(
          row => row.attendance_status === 'NOT_MARKED'
        ).length,
        total_tasks: enrichedSeniorManagerRows.reduce(
          (sum, row) => sum + Number(row.assigned_tasks || 0),
          0
        ),
        completed_tasks: enrichedSeniorManagerRows.reduce(
          (sum, row) => sum + Number(row.completed_tasks || 0),
          0
        )
      };

      // --------------------------------------------------
      // MANAGERS REPORTING TO THIS SENIOR MANAGER
      // --------------------------------------------------
      const { rows: managerRows } = await query(
        `WITH selected_day AS (
          SELECT $2::date AS report_date
        ),
        managers AS (
          SELECT
            e.id,
            e.full_name,
            e.employee_id,
            e.designation,
            e.mobile_number,
            h.hierarchy_level
          FROM employees e
          INNER JOIN employee_hierarchy h
            ON h.employee_id = e.id
            AND h.is_active = true
          WHERE h.senior_manager_id = $1
            AND UPPER(COALESCE(h.hierarchy_level, '')) = 'MANAGER'
        ),
        attendance_selected AS (
          SELECT
            a.employee_id,
            COALESCE(a.status, 'ABSENT') AS attendance_status,
            a.check_in_time,
            a.check_out_time
          FROM employee_attendance a
          CROSS JOIN selected_day d
          WHERE a.attendance_date = d.report_date
        ),
        tasks_selected AS (
          SELECT
            t.employee_id,
            COUNT(*)::int AS assigned_tasks,
            COUNT(*) FILTER (
              WHERE LOWER(t.status) = 'completed'
            )::int AS completed_tasks
          FROM employee_tasks t
          CROSS JOIN selected_day d
          WHERE t.task_date = d.report_date
          GROUP BY t.employee_id
        )
        SELECT
          m.id,
          m.full_name,
          m.employee_id,
          m.employee_id AS employee_code,
          m.designation,
          m.mobile_number,
          m.hierarchy_level,
          COALESCE(a.attendance_status, 'NOT_MARKED') AS attendance_status,
          a.check_in_time,
          a.check_out_time,
          COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
          COALESCE(t.completed_tasks, 0)::int AS completed_tasks
        FROM managers m
        LEFT JOIN attendance_selected a
          ON a.employee_id = m.id
        LEFT JOIN tasks_selected t
          ON t.employee_id = m.id
        ORDER BY m.full_name ASC`,
        [empId, selectedDate]
      );
      const enrichedManagerRows =
        await attachUpdatedTaskProgress(managerRows);

      const managerSummary = enrichedManagerRows.reduce((acc, member) => {
        const attendance = String(
          member.attendance_status || ''
        ).toUpperCase();

        acc.total_members += 1;

        if (attendance === 'PRESENT' || attendance === 'LATE') {
          acc.present += 1;
        }

        if (attendance === 'LATE') acc.late += 1;
        if (attendance === 'HALF_DAY') acc.half_day += 1;
        if (attendance === 'ABSENT') acc.absent += 1;
        if (attendance === 'NOT_MARKED') acc.not_marked += 1;

        acc.assigned_tasks += Number(member.assigned_tasks || 0);
        acc.completed_tasks += Number(member.completed_tasks || 0);

        return acc;
      }, {
        total_members: 0,
        present: 0,
        late: 0,
        half_day: 0,
        absent: 0,
        not_marked: 0,
        assigned_tasks: 0,
        completed_tasks: 0
      });

      return res.json({
        success: true,
        is_tc_view: false,
        is_tl_view: false,
        is_manager_view: false,
        is_senior_manager_view: true,
        designation: designation || 'Senior Manager',
        hierarchy_level: hLevel,
        today: selectedDate,
        reporting_branch_head: reportingBranchHead,
        senior_managers: enrichedSeniorManagerRows,
        senior_manager_summary: seniorManagerSummary,
        managers: enrichedManagerRows,
        manager_summary: managerSummary,
        downline: await fetchFullDownline()
      });
    }

    // --------------------------------------------------
  // MANAGER-SPECIFIC MY TEAM VIEW
  // --------------------------------------------------
  const isManager =
    hLevel === 'MANAGER' ||
    (
      desgUpper.includes('MANAGER') &&
      !desgUpper.includes('SENIOR MANAGER') &&
      !desgUpper.includes('SENIOR_MANAGER')
    );

  if (isManager) {
    const seniorManagerId = ownH.senior_manager_id || null;

    // Assigned Senior Manager
    let reportingManager = null;

    if (seniorManagerId) {
      const { rows } = await query(
        `SELECT id, full_name, employee_id, designation
        FROM employees
        WHERE id = $1
        LIMIT 1`,
        [seniorManagerId]
      );

      reportingManager = rows[0] || null;
    }

    // --------------------------------------------------
    // MANAGER: VIEW TCs UNDER A SELECTED TEAM LEADER
    // --------------------------------------------------
    const selectedTeamLeaderId = String(
      req.query.team_leader_id || ''
    ).trim();

    if (selectedTeamLeaderId) {
      const { rows: selectedLeaderRows } = await query(
        `SELECT e.id, e.full_name, e.employee_id, e.designation
        FROM employees e
        INNER JOIN employee_hierarchy h
          ON h.employee_id = e.id
          AND h.is_active = true
        WHERE e.id = $1
          AND h.manager_id = $2
          AND UPPER(COALESCE(h.hierarchy_level, ''))
              IN ('TEAM_LEADER', 'TL')
        LIMIT 1`,
        [selectedTeamLeaderId, empId]
      );

      const selectedLeader = selectedLeaderRows[0];

      if (!selectedLeader) {
        return res.status(404).json({
          success: false,
          message: 'Team Leader not found under your team.'
        });
      }

      const { rows: tcRows } = await query(
        `WITH selected_day AS (
          SELECT $2::date AS report_date
        ),
        attendance_selected AS (
          SELECT
            a.employee_id,
            CASE
              WHEN COALESCE(a.status, 'ABSENT')
                  IN ('LEAVE', 'ABSENT', 'PART_TIME')
                THEN COALESCE(a.status, 'ABSENT')

              WHEN a.status = 'HALF_DAY'
                OR (
                  a.check_in_time IS NOT NULL
                  AND (a.check_in_time AT TIME ZONE 'Asia/Kolkata')::time
                      BETWEEN TIME '11:00' AND TIME '17:00'
                )
                OR (
                  a.check_out_time IS NOT NULL
                  AND (a.check_out_time AT TIME ZONE 'Asia/Kolkata')::time
                      BETWEEN TIME '11:00' AND TIME '17:00'
                )
                THEN 'HALF_DAY'

              WHEN a.status = 'LATE'
                OR (
                  a.check_in_time IS NOT NULL
                  AND (a.check_in_time AT TIME ZONE 'Asia/Kolkata')::time
                      > TIME '09:35'
                )
                THEN 'LATE'

              ELSE COALESCE(a.status, 'ABSENT')
            END AS attendance_status,
            a.check_in_time,
            a.check_out_time
          FROM employee_attendance a
          CROSS JOIN selected_day d
          WHERE a.attendance_date = d.report_date
        ),
        tasks_selected AS (
          SELECT
            t.employee_id,
            COUNT(*)::int AS assigned_tasks,
            COUNT(*) FILTER (
              WHERE LOWER(t.status) = 'completed'
            )::int AS completed_tasks
          FROM employee_tasks t
          CROSS JOIN selected_day d
          WHERE t.task_date = d.report_date
          GROUP BY t.employee_id
        )
        SELECT
          e.id,
          e.full_name,
          e.employee_id,
          e.employee_id AS employee_code,
          e.designation,
          e.mobile_number,
          h.hierarchy_level,
          COALESCE(a.attendance_status, 'NOT_MARKED') AS attendance_status,
          a.check_in_time,
          a.check_out_time,
          COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
          COALESCE(t.completed_tasks, 0)::int AS completed_tasks
        FROM employees e
        INNER JOIN employee_hierarchy h
          ON h.employee_id = e.id
        AND h.is_active = true
        LEFT JOIN attendance_selected a
          ON a.employee_id = e.id
        LEFT JOIN tasks_selected t
          ON t.employee_id = e.id
        WHERE h.team_leader_id = $1
          AND UPPER(COALESCE(h.hierarchy_level, ''))
              IN ('TC', 'TELECALLER')
        ORDER BY e.full_name ASC`,
        [selectedTeamLeaderId, selectedDate]
      );
      const enrichedTcRows = await attachUpdatedTaskProgress(tcRows);

      return res.json({
        success: true,
        is_tc_view: false,
        is_tl_view: false,
        is_manager_view: true,
        is_manager_tc_view: true,
        designation: designation || 'Manager',
        today: selectedDate,
        team_leader: selectedLeader,
        telecallers: enrichedTcRows
      });
    }

  // --------------------------------------------------
  // MANAGERS UNDER SAME SENIOR MANAGER + TLs UNDER THIS MANAGER
  // --------------------------------------------------
  const { rows: memberRows } = await query(
    `WITH selected_day AS (
      SELECT $3::date AS report_date
    ),
    team_members AS (
      SELECT
        e.id,
        e.full_name,
        e.employee_id,
        e.designation,
        e.mobile_number,
        h.hierarchy_level,
        'MANAGER' AS team_group
      FROM employees e
      INNER JOIN employee_hierarchy h
        ON h.employee_id = e.id
       AND h.is_active = true
      WHERE $2::uuid IS NOT NULL
        AND h.senior_manager_id = $2
        AND UPPER(COALESCE(h.hierarchy_level, '')) = 'MANAGER'
        AND e.id <> $1

      UNION ALL

      SELECT
        e.id,
        e.full_name,
        e.employee_id,
        e.designation,
        e.mobile_number,
        h.hierarchy_level,
        'TEAM_LEADER' AS team_group
      FROM employees e
      INNER JOIN employee_hierarchy h
        ON h.employee_id = e.id
       AND h.is_active = true
      WHERE h.manager_id = $1
        AND UPPER(COALESCE(h.hierarchy_level, ''))
            IN ('TEAM_LEADER', 'TL')
    ),
    attendance_selected AS (
      SELECT
        a.employee_id,
        CASE
          WHEN COALESCE(a.status, 'ABSENT')
               IN ('LEAVE', 'ABSENT', 'PART_TIME')
            THEN COALESCE(a.status, 'ABSENT')

          WHEN a.status = 'HALF_DAY'
            OR (
              a.check_in_time IS NOT NULL
              AND (a.check_in_time AT TIME ZONE 'Asia/Kolkata')::time
                  BETWEEN TIME '11:00' AND TIME '17:00'
            )
            OR (
              a.check_out_time IS NOT NULL
              AND (a.check_out_time AT TIME ZONE 'Asia/Kolkata')::time
                  BETWEEN TIME '11:00' AND TIME '17:00'
            )
            THEN 'HALF_DAY'

          WHEN a.status = 'LATE'
            OR (
              a.check_in_time IS NOT NULL
              AND (a.check_in_time AT TIME ZONE 'Asia/Kolkata')::time
                  > TIME '09:35'
            )
            THEN 'LATE'

          ELSE COALESCE(a.status, 'ABSENT')
        END AS attendance_status,
        a.check_in_time,
        a.check_out_time
      FROM employee_attendance a
      CROSS JOIN selected_day d
      WHERE a.attendance_date = d.report_date
    ),
    tasks_selected AS (
      SELECT
        t.employee_id,
        COUNT(*)::int AS assigned_tasks,
        COUNT(*) FILTER (
          WHERE LOWER(t.status) = 'completed'
        )::int AS completed_tasks
      FROM employee_tasks t
      CROSS JOIN selected_day d
      WHERE t.task_date = d.report_date
      GROUP BY t.employee_id
    )
    SELECT
      tm.id,
      tm.full_name,
      tm.employee_id,
      tm.employee_id AS employee_code,
      tm.designation,
      tm.mobile_number,
      tm.hierarchy_level,
      tm.team_group,
      COALESCE(a.attendance_status, 'NOT_MARKED') AS attendance_status,
      a.check_in_time,
      a.check_out_time,
      COALESCE(t.assigned_tasks, 0)::int AS assigned_tasks,
      COALESCE(t.completed_tasks, 0)::int AS completed_tasks
    FROM team_members tm
    LEFT JOIN attendance_selected a
      ON a.employee_id = tm.id
    LEFT JOIN tasks_selected t
      ON t.employee_id = tm.id
    ORDER BY
      CASE WHEN tm.team_group = 'MANAGER' THEN 1 ELSE 2 END,
      tm.full_name ASC`,
    [empId, seniorManagerId, selectedDate]
  );
  const enrichedMemberRows = await attachUpdatedTaskProgress(memberRows);

  const managers = enrichedMemberRows.filter(
    member => member.team_group === 'MANAGER'
  );

  const teamLeaders = enrichedMemberRows.filter(
    member => member.team_group === 'TEAM_LEADER'
  );

  const calculateManagerSummary = (members) => {
    return members.reduce((acc, member) => {
      const attendance = String(
        member.attendance_status || ''
      ).toUpperCase();

      acc.total_members += 1;

      if (attendance === 'PRESENT' || attendance === 'LATE') {
        acc.present += 1;
      }

      if (attendance === 'LATE') acc.late += 1;
      if (attendance === 'HALF_DAY') acc.half_day += 1;
      if (attendance === 'ABSENT') acc.absent += 1;
      if (attendance === 'NOT_MARKED') acc.not_marked += 1;

      acc.assigned_tasks += Number(member.assigned_tasks || 0);
      acc.completed_tasks += Number(member.completed_tasks || 0);

      return acc;
    }, {
      total_members: 0,
      present: 0,
      late: 0,
      half_day: 0,
      absent: 0,
      not_marked: 0,
      assigned_tasks: 0,
      completed_tasks: 0
    });
  };

  return res.json({
    success: true,
    is_tc_view: false,
    is_tl_view: false,
    is_manager_view: true,
    designation: designation || 'Manager',
    hierarchy_level: hLevel,
    today: selectedDate,
    reporting_manager: reportingManager,
    managers,
    manager_summary: calculateManagerSummary(managers),
    team_leaders: teamLeaders,
    team_leader_summary: calculateManagerSummary(teamLeaders),
    downline: await fetchFullDownline()
  });
}
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                
    // Existing supervisor access
    const isSupervisor =
      desgUpper.includes('BRANCH HEAD') ||
      desgUpper.includes('BRANCH_HEAD') ||
      hLevel === 'BRANCH_HEAD' ||
      desgUpper.includes('SENIOR MANAGER') ||
      desgUpper.includes('SENIOR_MANAGER') ||
      hLevel === 'SENIOR_MANAGER' ||
      desgUpper.includes('MANAGER') ||
      hLevel === 'MANAGER' ||
      desgUpper.includes('TEAM LEADER') ||
      desgUpper === 'TL' ||
      hLevel === 'TEAM_LEADER' ||
      hLevel === 'TL';

    let teamMembers = [];

    if (isSupervisor) {
      const { rows } = await query(`
        SELECT e.*,
               h.hierarchy_level,
               h.branch_head_id,
               h.senior_manager_id,
               h.manager_id,
               h.team_leader_id,
               c.overall_progress,
               bh.full_name AS branch_head_name,
               sm.full_name AS senior_manager_name,
               mgr.full_name AS manager_name,
               tl.full_name AS team_leader_name
        FROM employees e
        JOIN employee_hierarchy h
          ON h.employee_id = e.id AND h.is_active = true
        LEFT JOIN employee_onboarding_checklist c
          ON c.employee_id = e.id
        LEFT JOIN employees bh ON bh.id = h.branch_head_id
        LEFT JOIN employees sm ON sm.id = h.senior_manager_id
        LEFT JOIN employees mgr ON mgr.id = h.manager_id
        LEFT JOIN employees tl ON tl.id = h.team_leader_id
        WHERE e.id <> $1
          AND (
            h.branch_head_id = $1
            OR h.senior_manager_id = $1
            OR h.manager_id = $1
            OR h.team_leader_id = $1
          )
        ORDER BY
          CASE UPPER(COALESCE(h.hierarchy_level, ''))
            WHEN 'BRANCH_HEAD' THEN 1
            WHEN 'SENIOR_MANAGER' THEN 2
            WHEN 'MANAGER' THEN 3
            WHEN 'TEAM_LEADER' THEN 4
            WHEN 'TL' THEN 4
            ELSE 5
          END ASC,
          e.created_at DESC
      `, [empId]);

      teamMembers = rows;
    }

    return res.json({
      success: true,
      is_tc_view: false,
      designation: designation || hLevel,
      hierarchy_level: hLevel || desgUpper,
      team: await attachUpdatedTaskProgress(teamMembers),
      downline: isSupervisor ? await fetchFullDownline() : [],
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/incentives — My Incentive Transactions
router.get('/incentives', resolveEmployee, async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { rows } = await query(`
      SELECT 
        it.*,
        TO_CHAR((to_jsonb(it)->>'incentive_month')::date, 'YYYY-MM') as incentive_month_key,
        LEFT(to_jsonb(it)->>'payout_month', 7) as payout_month_key,
        p.name as product_name,
        b.name as bank_name,
        a.app_number
      FROM employee_incentive_transactions it
      LEFT JOIN products p ON p.id = it.product_id
      LEFT JOIN applications a ON a.id = it.application_id
      LEFT JOIN banks b ON b.id = COALESCE((to_jsonb(it)->>'bank_id')::uuid, p.bank_id)
      WHERE it.employee_id = $1
      ORDER BY it.created_at DESC
    `, [empId]);

    const stats = await query(`
      SELECT 
        COALESCE(SUM(amount) FILTER (WHERE UPPER(status::text) IN ('RELEASE', 'RELEASED', 'PAID', 'COMPLETED')), 0) as total_paid,
        COALESCE(SUM(amount) FILTER (WHERE UPPER(status::text) IN ('PENDING', 'HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING', 'IN_REVIEW')), 0) as pending_incentive,
        COUNT(*) as total_leads_converted
      FROM employee_incentive_transactions
      WHERE employee_id = $1
    `, [empId]);

    res.json({
      success: true,
      stats: stats.rows[0],
      transactions: rows
    });

  } catch (err) {
    next(err);
  }
});
// GET /api/v1/employee/monthly-incentive-report — Monthly Incentive & Target Matrix
router.get('/monthly-incentive-report', resolveEmployee, async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { year, month } = req.query;
    const report = await getMonthlyIncentiveReportData(empId, year, month);
    if (req.query.summary === '1') delete report.applications; // dashboard: targets only
    res.json({
      success: true,
      ...report
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/incentive-recovery-estimate — TL / Manager / Senior Manager: possible deduction of a running month
router.get('/incentive-recovery-estimate', resolveEmployee, async (req, res, next) => {
  try {
    const key = `${req.query.year}-${String(req.query.month || '').padStart(2, '0')}`;
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(key)) return res.status(400).json({ success: false, message: 'year and month are required' });
    const [year, month] = key.split('-').map(Number);
    res.json({ success: true, data: await designationIncentives.getRecoveryEstimate(req.employee.id, year, month) });
  } catch (err) {
    next(err);
  }
});

// Helper to save sales report proof photo
async function saveReportPhoto(file) {
  if (!file) return { url: null, key: null };
  try {
    const { uploadToS3 } = require('../../services/aws/s3.service');
    if (process.env.AWS_S3_BUCKET && process.env.AWS_ACCESS_KEY_ID) {
      return await uploadToS3(file.buffer, file.originalname, 'sales-reports');
    }
  } catch (e) {
    logger.warn(`S3 upload fallback to local storage: ${e.message}`);
  }

  const fs = require('fs');
  const uploadsDir = path.join(__dirname, '../../../public/uploads/sales-reports');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  const ext = path.extname(file.originalname) || '.jpg';
  const filename = `${uuidv4()}${ext}`;
  const filePath = path.join(uploadsDir, filename);
  fs.writeFileSync(filePath, file.buffer);
  return { url: `/uploads/sales-reports/${filename}`, key: filename };
}

// ── 1. POST /api/v1/employee/sales-reports — Submit Daily Sales Report ──
router.post('/sales-reports', resolveEmployee, upload.single('photo'), async (req, res, next) => {
  let client = null;
  try {
    const empId = req.employee.id;
    const { report_date, remark } = req.body;
    let banks = req.body.banks;

    if (typeof banks === 'string') {
      try { banks = JSON.parse(banks); } catch (e) { banks = []; }
    }

    if (!Array.isArray(banks) || banks.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one bank with cards sold must be provided.' });
    }

    const totalCards = banks.reduce((sum, b) => sum + parseInt(b.cards_sold || 0), 0);
    const photoData = req.file ? await saveReportPhoto(req.file) : { url: null, key: null };

    client = await getClient();
    await client.query('BEGIN');

    const reportRes = await client.query(`
      INSERT INTO employee_sales_reports (
        employee_id, report_date, total_cards, remark, photo_url, photo_key, status, submitted_at
      ) VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6, 'Submitted', NOW())
      RETURNING *
    `, [empId, report_date || new Date().toISOString().split('T')[0], totalCards, remark || '', photoData.url, photoData.key]);

    const report = reportRes.rows[0];

    for (const b of banks) {
      await client.query(`
        INSERT INTO employee_sales_report_banks (report_id, bank_id, bank_name, cards_sold)
        VALUES ($1, $2, $3, $4)
      `, [report.id, b.bank_id || null, b.bank_name || 'Bank', parseInt(b.cards_sold || 0)]);
    }

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Sales report submitted successfully!',
      data: report
    });
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    next(err);
  } finally {
    if (client) {
      client.release();
    }
  }
});

// ── 2. GET /api/v1/employee/sales-reports — Hierarchical Reports Dashboard ──
router.get('/sales-reports', resolveEmployee, async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { status, start_date, end_date, employee_id } = req.query;

    // Get recursive downline employee IDs for hierarchical visibility
    const downlineRes = await query(`
      WITH RECURSIVE downline AS (
        SELECT id FROM employees WHERE id = $1
        UNION ALL
        SELECT e.id FROM employees e
        JOIN employee_hierarchy eh ON eh.employee_id = e.id AND eh.is_active = true
        JOIN downline d ON (
          eh.team_leader_id = d.id OR 
          eh.manager_id = d.id OR 
          eh.senior_manager_id = d.id OR 
          eh.branch_head_id = d.id
        )
      )
      SELECT DISTINCT id FROM downline;
    `, [empId]);

    const downlineIds = downlineRes.rows.map(r => r.id);

    let whereConds = [`sr.employee_id = ANY($1::uuid[])`];
    let params = [downlineIds];

    if (employee_id && downlineIds.includes(employee_id)) {
      params.push(employee_id);
      whereConds.push(`sr.employee_id = $${params.length}`);
    }

    if (status) {
      params.push(status);
      whereConds.push(`sr.status = $${params.length}`);
    }

    if (start_date) {
      params.push(start_date);
      whereConds.push(`sr.report_date >= $${params.length}::date`);
    }

    if (end_date) {
      params.push(end_date);
      whereConds.push(`sr.report_date <= $${params.length}::date`);
    }

    const whereClause = `WHERE ${whereConds.join(' AND ')}`;

    const { rows: reports } = await query(`
      SELECT 
        sr.*,
        e.full_name as employee_name,
        e.employee_id as emp_code,
        e.designation as employee_designation,
        u.full_name as reviewed_by_name
      FROM employee_sales_reports sr
      JOIN employees e ON e.id = sr.employee_id
      LEFT JOIN users u ON u.id = sr.reviewed_by
      ${whereClause}
      ORDER BY sr.report_date DESC, sr.created_at DESC
    `, params);

    // Fetch bank breakdown for each report
    const enrichedReports = await Promise.all(reports.map(async (report) => {
      const bankRes = await query(`
        SELECT 
          srb.bank_id, 
          COALESCE(NULLIF(srb.bank_name, ''), b.name, 'Unknown Bank') as bank_name, 
          srb.cards_sold
        FROM employee_sales_report_banks srb
        LEFT JOIN banks b ON b.id = srb.bank_id
        WHERE srb.report_id = $1
        ORDER BY srb.cards_sold DESC
      `, [report.id]);

      return {
        ...report,
        banks: bankRes.rows,
        is_mine: report.employee_id === empId
      };
    }));

    const myReports = enrichedReports.filter(r => r.is_mine);
    const teamReports = enrichedReports.filter(r => !r.is_mine);

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const myMonthCards = myReports
      .filter(r => {
        const d = new Date(r.report_date);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
      })
      .reduce((sum, r) => sum + parseInt(r.total_cards || 0), 0);

    const teamMonthCards = teamReports
      .filter(r => {
        const d = new Date(r.report_date);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
      })
      .reduce((sum, r) => sum + parseInt(r.total_cards || 0), 0);

    res.json({
      success: true,
      stats: {
        my_total_reports: myReports.length,
        my_total_cards: myReports.reduce((sum, r) => sum + parseInt(r.total_cards || 0), 0),
        my_this_month_cards: myMonthCards,
        team_total_reports: teamReports.length,
        team_total_cards: teamReports.reduce((sum, r) => sum + parseInt(r.total_cards || 0), 0),
        team_this_month_cards: teamMonthCards,
        has_downline: downlineIds.length > 1
      },
      my_reports: myReports,
      team_reports: teamReports,
      data: enrichedReports
    });
  } catch (err) {
    next(err);
  }
});

// ── 3. PUT /api/v1/employee/sales-reports/:id/review — Supervisor Review Report ──
router.put('/sales-reports/:id/review', resolveEmployee, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, review_remark } = req.body;
    const reviewerEmpId = req.employee.id;

    const reportRes = await query(`SELECT employee_id FROM employee_sales_reports WHERE id = $1`, [id]);
    if (reportRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Sales report not found.' });
    }

    const reportOwnerId = reportRes.rows[0].employee_id;

    const downlineRes = await query(`
      WITH RECURSIVE downline AS (
        SELECT id FROM employees WHERE id = $1
        UNION ALL
        SELECT e.id FROM employees e
        JOIN employee_hierarchy eh ON eh.employee_id = e.id AND eh.is_active = true
        JOIN downline d ON (
          eh.team_leader_id = d.id OR eh.manager_id = d.id OR eh.senior_manager_id = d.id OR eh.branch_head_id = d.id
        )
      )
      SELECT DISTINCT id FROM downline;
    `, [reviewerEmpId]);

    const downlineIds = downlineRes.rows.map(r => r.id);
    if (!downlineIds.includes(reportOwnerId)) {
      return res.status(403).json({ success: false, message: 'Access denied. You do not have permission to review this report.' });
    }

    const updateRes = await query(`
      UPDATE employee_sales_reports
      SET 
        status = COALESCE($1, status),
        review_remark = $2,
        reviewed_by = (SELECT user_id FROM employees WHERE id = $3 LIMIT 1),
        reviewed_at = NOW(),
        updated_at = NOW()
      WHERE id = $4
      RETURNING *
    `, [status || 'Reviewed', review_remark || '', reviewerEmpId, id]);

    res.json({
      success: true,
      message: `Report status updated to ${status || 'Reviewed'}`,
      data: updateRes.rows[0]
    });
  } catch (err) {
    next(err);
  }
});

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** The last 12 months for the report's month list, newest first. */
const recentMonths = (now) => Array.from({ length: 12 }, (_, i) => {
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1, label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`, is_current: i === 0 };
});

async function getMonthlyIncentiveReportData(employeeId, targetYear, targetMonth) {
  const now = new Date();
  const year = parseInt(targetYear || now.getFullYear());
  const month = parseInt(targetMonth || (now.getMonth() + 1));

  const startDateStr = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDateStr = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const empRes = await query(`
    SELECT e.id, e.employee_id as emp_code, e.full_name, e.designation, e.department, u.email
    FROM employees e
    LEFT JOIN users u ON u.id = e.user_id
    WHERE e.id = $1
  `, [employeeId]);

  if (empRes.rows.length === 0) {
    throw new Error('Employee not found');
  }
  const employee = empRes.rows[0];

  // From go-live: bank + designation rules, paid through salary
  if (isGoLiveMonth(monthKey(year, month)) && await designationIncentives.isReady()) {
    return {
      employee,
      period: { year, month, month_name: MONTH_NAMES[month - 1], start_date: startDateStr, end_date: endDateStr },
      ...await designationIncentives.getMonthlyReport(employeeId, year, month),
      available_months: recentMonths(now)
    };
  }

  const banksRes = await query(`SELECT id, name, COALESCE(short_code, '') as code, logo_url FROM banks ORDER BY name ASC`);
  const allBanks = banksRes.rows;

  // Assigned banks (explicit assignments of every linked employee row + the "Sales - <Bank>"
  // department's bank) and the rule per ASSIGNED bank (shared bank rule, else legacy employee rule).
  // Rules for banks the employee is not assigned to never apply.
  const { assignedBankIds, ruleByBank, linkedEmployeeIds } = await loadEmployeeIncentiveRules(employeeId, startDateStr, endDateStr);

  // Only applications of the employee's assigned banks are part of the report. Same query as
  // syncEmployeeIncentiveLifecycle (linked employee rows, bank from product else application,
  // IST month, Bank Dump decision).
  const appsRes = assignedBankIds.size === 0
    ? { rows: [] }
    : await query(EMPLOYEE_MONTH_APPS_SQL, [linkedEmployeeIds, [...assignedBankIds], startDateStr, endDateStr]);

  const newBankMetrics = (bankId, bankName, bankLogoUrl) => {
    const rule = ruleByBank[bankId] || null;
    return {
      bank_id: bankId,
      bank_name: bankName,
      bank_logo_url: bankLogoUrl,
      is_department: assignedBankIds.has(String(bankId)),
      rule_source: rule ? rule.source : null,
      target_type: rule ? rule.target_type : null,
      incentive_ineligible: !!(rule && rule.ineligible),
      ineligible_reason: rule && rule.ineligible ? rule.ineligible_reason : null,
      target_count: rule ? parseInt(rule.target_count || 0, 10) : 0,
      bonus_per_card: rule ? parseFloat(rule.bonus_per_card || 0) : 0,
      total_apps: 0,
      approved_cards_count: 0,
      app_file_yes_cards_count: 0,
      target_achieved: false,
      direct_incentive_earned: 0,
      department_bonus_earned: 0,
      earned_incentive: 0,
      released_incentive: 0,
      held_incentive: 0
    };
  };

  const bankMetricsMap = {};
  allBanks.forEach(b => {
    if (assignedBankIds.has(String(b.id))) bankMetricsMap[b.id] = newBankMetrics(b.id, b.name, b.logo_url);
  });

  appsRes.rows.forEach(app => {
    const bId = app.bank_id;
    if (!bankMetricsMap[bId]) bankMetricsMap[bId] = newBankMetrics(bId, app.bank_name, app.bank_logo_url);
    const bm = bankMetricsMap[bId];
    const rule = ruleByBank[bId] || null;
    bm.total_apps += 1;
    // No target rule for this bank: show the product incentive as its per-card rate.
    if (!rule && !bm.bonus_per_card) bm.bonus_per_card = parseFloat(app.product_incentive || 0);

    // Bank Dump decision first: approved → approved and earning card, declined → never a card.
    // No / in-process decision: status 'approved' counts, and earns with App File Generated = Yes.
    const isApproved = isCardApproved(app);
    app.card_approved = isApproved;
    // For the Applications Log badge: the card counts because the bank dump approved it.
    app.dump_approved = app.dump_bucket === 'approved';
    if (isApproved) bm.approved_cards_count += 1;

    let calculatedIncentive = 0;
    let isDeptBonus = false;
    if (isCardEligible(app)) {
      bm.app_file_yes_cards_count += 1;
      const cardSeq = bm.app_file_yes_cards_count;
      app.approval_sequence = cardSeq;
      app.bank_target = bm.target_count;
      // Cards 1..target earn ₹0; each card above the target earns the rule rate.
      // No rule for this assigned bank: the product incentive per card.
      calculatedIncentive = cardIncentive(rule, cardSeq, app.product_incentive);
      isDeptBonus = !!rule && calculatedIncentive > 0;
    } else {
      app.approval_sequence = null;
      app.bank_target = bm.target_count;
    }

    // An incentive already released was paid at its stored amount: show what was paid.
    const isReleased = isReleasedTxStatus(app.tx_status);
    if (isReleased && app.tx_amount !== null && app.tx_amount !== undefined) {
      calculatedIncentive = parseFloat(app.tx_amount) || 0;
      isDeptBonus = !!rule && calculatedIncentive > 0;
    }

    app.tx_amount = calculatedIncentive;
    if (isDeptBonus) {
      bm.department_bonus_earned += calculatedIncentive;
    } else {
      bm.direct_incentive_earned += calculatedIncentive;
    }
    bm.earned_incentive = bm.direct_incentive_earned + bm.department_bonus_earned;

    if (isReleased) {
      bm.released_incentive += calculatedIncentive;
    } else if (calculatedIncentive > 0) {
      bm.held_incentive += calculatedIncentive;
    }
  });

  let totalApprovedCards = 0;
  let directIncentiveEarned = 0;
  let departmentBonusEarned = 0;
  let totalIncentiveEarned = 0;
  let totalIncentiveReleased = 0;
  let totalIncentiveHeld = 0;

  const bankBreakdown = Object.values(bankMetricsMap).map(bm => {
    bm.target_achieved = bm.rule_source
      ? (!bm.incentive_ineligible && bm.app_file_yes_cards_count >= bm.target_count)
      : true;

    totalApprovedCards += bm.approved_cards_count;
    directIncentiveEarned += bm.direct_incentive_earned;
    departmentBonusEarned += bm.department_bonus_earned;
    totalIncentiveEarned += bm.earned_incentive;
    totalIncentiveReleased += bm.released_incentive;
    totalIncentiveHeld += bm.held_incentive;

    return bm;
  });

  const availableMonths = [];
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mNum = d.getMonth() + 1;
    const yNum = d.getFullYear();
    availableMonths.push({
      year: yNum,
      month: mNum,
      label: `${monthNames[mNum - 1]} ${yNum}`,
      is_current: yNum === now.getFullYear() && mNum === (now.getMonth() + 1)
    });
  }

  return {
    employee,
    period: {
      year,
      month,
      month_name: monthNames[month - 1],
      start_date: startDateStr,
      end_date: endDateStr
    },
    summary: {    
      total_approved_cards: totalApprovedCards,
      direct_incentive_earned: directIncentiveEarned,
      department_bonus_earned: departmentBonusEarned,
      total_incentive_earned: totalIncentiveEarned,
      total_incentive_released: totalIncentiveReleased,
      total_incentive_held: totalIncentiveHeld,
      department_banks_count: bankBreakdown.filter(b => b.is_department).length,
      targets_achieved_count: bankBreakdown.filter(b => b.is_department && b.target_achieved).length
    },
    bank_breakdown: bankBreakdown,
    applications: appsRes.rows,
    available_months: availableMonths
  };
}

// GET /api/v1/employee/verification-status — Get complete employee verification status
router.get('/verification-status', async (req, res, next) => {
  try {
    const empId = req.employee.id;

    // Try cache first (5 minute TTL)
    const cacheKey = `employee:verification:${empId}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      logger.debug(`[Cache] Verification status cache hit for empId: ${empId}`);
      return res.json({
        success: true,
        data: cached,
        employee: cached.employee,
        joining_details: cached.joining_details,
        kyc: cached.kyc,
        terms: cached.terms,
        documents: cached.documents,
        hierarchy: cached.hierarchy,
        incentives_summary: cached.incentives_summary,
        total_applications: cached.total_applications,
        approved_applications: cached.approved_applications,
        leads_count: cached.leads_count,
        team_size: cached.team_size,
        active_members: cached.active_members,
        cached: true
      });
    }

    const vState = await calculateEmployeeVerificationState(empId);

    // Fetch latest reminder sent to this employee
    const reminderRes = await query(
      `SELECT * FROM employee_verification_reminders WHERE employee_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [empId]
    );

    const responseData = {
      ...vState,
      latest_reminder: reminderRes.rows[0] || null
    };

    // Cache the response for 5 minutes
    await cache.set(cacheKey, responseData, 300).catch(err => {
      logger.warn('[Cache] Failed to cache verification status:', err.message);
    });

    res.json({
      success: true,
      data: responseData,
      employee: responseData.employee,
      joining_details: responseData.joining_details,
      kyc: responseData.kyc,
      terms: responseData.terms,
      documents: responseData.documents,
      hierarchy: responseData.hierarchy,
      incentives_summary: responseData.incentives_summary,
      total_applications: responseData.total_applications,
      approved_applications: responseData.approved_applications,
      leads_count: responseData.leads_count,
      team_size: responseData.team_size,
      active_members: responseData.active_members
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/joining-terms-acceptance
// Save branch-specific joining terms acceptance
router.post('/joining-terms-acceptance', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { checked_items } = req.body;

    // Resolve the employee's registered branch from branch_office / branch_name /
    // work_location across the employee row, joining details and candidate record.
    const empRes = await query(
      `SELECT e.branch_office, e.work_location, e.candidate_id,
              jd.work_location AS joining_work_location,
              c.branch_office AS candidate_branch_office
       FROM employees e
       LEFT JOIN employee_joining_details jd ON jd.employee_id = e.id
       LEFT JOIN employee_candidates c ON c.id = e.candidate_id
       WHERE e.id = $1
       ORDER BY jd.created_at DESC NULLS LAST
       LIMIT 1`,
      [empId]
    );

    if (!empRes.rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Employee not found.'
      });
    }

    const emp = empRes.rows[0];
    const branchText = [
      emp.branch_office,
      emp.branch_name,
      emp.work_location,
      emp.joining_work_location,
      emp.candidate_branch_office
    ].filter(Boolean).join(' ').toUpperCase();

    const isPatna = branchText.includes('PATNA');
    const branchCode = isPatna ? 'PATNA' : 'PUNE';

    // Expected joining term identifiers by registered branch
    const expectedItems = isPatna
      ? [
          'working_hours',
          'training_period',
          'late_login_policy',
          'salary_cycle',
          'notice_period',
          'leave_policy',
          'fraud_misconduct',
          'performance_termination',
          'policy_acceptance'
        ]
      : [
          'login_time',
          'notice_period',
          'sandwich_leave',
          'salary_date',
          'unplanned_leave',
          'policy_acceptance'
        ];

    if (
      !Array.isArray(checked_items) ||
      checked_items.length !== expectedItems.length ||
      !expectedItems.every(item => checked_items.includes(item))
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please acknowledge every applicable joining term.'
      });
    }

    const termsVersion = '1.0';

    // Upsert into the onboarding checklist (employee_id is UNIQUE)
    const { rows } = await query(
      `INSERT INTO employee_onboarding_checklist (
         employee_id,
         joining_terms_accepted,
         joining_terms_accepted_at,
         joining_terms_version,
         joining_terms_branch,
         joining_terms_checked_items
       ) VALUES ($1, true, NOW(), $2, $3, $4::jsonb)
       ON CONFLICT (employee_id) DO UPDATE SET
         joining_terms_accepted = true,
         joining_terms_accepted_at = NOW(),
         joining_terms_version = EXCLUDED.joining_terms_version,
         joining_terms_branch = EXCLUDED.joining_terms_branch,
         joining_terms_checked_items = EXCLUDED.joining_terms_checked_items,
         updated_at = NOW()
       RETURNING joining_terms_accepted,
                 joining_terms_accepted_at,
                 joining_terms_version,
                 joining_terms_branch,
                 joining_terms_checked_items`,
      [empId, termsVersion, branchCode, JSON.stringify(expectedItems)]
    );

    // Invalidate verification cache
    await cache.del(`employee:verification:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate verification cache:', err.message);
    });

    res.json({
      success: true,
      message: 'Joining terms accepted successfully.',
      data: rows[0]
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/upload-document — Upload individual document with guard for approved docs
router.post('/upload-document', upload.single('file'), async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { document_type } = req.body;

    // Invalidate cache when document is uploaded
    await cache.del(`employee:profile:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate employee profile cache:', err.message);
    });
    await cache.del(`employee:verification:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate verification status cache:', err.message);
    });

    if (!document_type || !req.file) {
      return res.status(400).json({ success: false, message: 'document_type and file are required' });
    }

    const canonicalDocType = normalizeDocumentType(document_type);

    // 1. BACKEND GUARD: Check if this document is already APPROVED / VERIFIED
    const vState = await calculateEmployeeVerificationState(empId);
    const targetDoc = vState.documents.find(d => normalizeDocumentType(d.type) === canonicalDocType);

    if (targetDoc && targetDoc.status === 'APPROVED') {
      return res.status(400).json({
        success: false,
        message: `The ${targetDoc.label || document_type} has already been verified and approved. Editing approved documents is locked and not allowed.`
      });
    }

    // 2. Upload file to S3
    const s3Res = await uploadToS3(req.file.buffer, req.file.originalname, `employee-docs/${empId}`);

    // 3. Upsert into employee_documents table
    const existingDocRes = isBankDocument(canonicalDocType)
      ? await query(
          `SELECT id FROM employee_documents WHERE employee_id = $1 AND LOWER(document_type) IN ('bank', 'bank_proof', 'bank_passbook', 'cheque', 'passbook') ORDER BY created_at DESC LIMIT 1`,
          [empId]
        )
      : isVideoDocument(canonicalDocType)
      ? await query(
          `SELECT id FROM employee_documents WHERE employee_id = $1 AND LOWER(document_type) IN ('video', 'terms_video', 'video_verification') ORDER BY created_at DESC LIMIT 1`,
          [empId]
        )
      : await query(
          `SELECT id FROM employee_documents WHERE employee_id = $1 AND LOWER(document_type) = LOWER($2)`,
          [empId, canonicalDocType]
        );

    if (existingDocRes.rows.length > 0) {
      await query(`
        UPDATE employee_documents 
        SET document_url = $1, document_key = $2, document_file_name = $3, 
            document_type = $4, verification_status = 'UNDER_REVIEW', rejection_reason = NULL, updated_at = NOW()
        WHERE id = $5
      `, [s3Res.url, s3Res.key, req.file.originalname, canonicalDocType, existingDocRes.rows[0].id]);
    } else {
      await query(`
        INSERT INTO employee_documents (employee_id, document_type, document_url, document_key, document_file_name, verification_status)
        VALUES ($1, $2, $3, $4, $5, 'UNDER_REVIEW')
      `, [empId, canonicalDocType, s3Res.url, s3Res.key, req.file.originalname]);
    }

    // Also update legacy employee_kyc if applicable
    if (isPanDocument(canonicalDocType)) {
      await query(`
        UPDATE employee_kyc 
        SET pan_document_url = $1, pan_document_key = $2, pan_status = 'UNDER_REVIEW', pan_verified = false, pan_rejection_reason = NULL 
        WHERE employee_id = $3
      `, [s3Res.url, s3Res.key, empId]).catch(() => {});
    } else if (isAadhaarDocument(canonicalDocType)) {
      await query(`
        UPDATE employee_kyc 
        SET aadhaar_document_url = $1, aadhaar_document_key = $2, aadhaar_status = 'UNDER_REVIEW', aadhaar_verified = false, aadhaar_rejection_reason = NULL 
        WHERE employee_id = $3
      `, [s3Res.url, s3Res.key, empId]).catch(() => {});
    } else if (isBankDocument(canonicalDocType)) {
      await query(`
        UPDATE employee_kyc 
        SET bank_document_url = $1, bank_document_key = $2, bank_status = 'UNDER_REVIEW', bank_verified = false, bank_rejection_reason = NULL 
        WHERE employee_id = $3
      `, [s3Res.url, s3Res.key, empId]).catch(() => {});
    }

    // Recalculate complete state
    const updatedState = await calculateEmployeeVerificationState(empId);

    res.json({
      success: true,
      message: `Document ${canonicalDocType} uploaded successfully and sent for verification.`,
      data: updatedState
    });

  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/submit-verification — Submit all completed verification steps for review
router.post('/submit-verification', async (req, res, next) => {
  try {
    const empId = req.employee.id;

    // Block verification submission until branch joining terms are accepted
    const joiningTermsRes = await query(`
      SELECT joining_terms_accepted, joining_terms_branch
      FROM employee_onboarding_checklist
      WHERE employee_id = $1
      LIMIT 1
    `, [empId]);

    const joiningTermsRecord = joiningTermsRes.rows[0];

    if (!joiningTermsRecord || joiningTermsRecord.joining_terms_accepted !== true) {
      return res.status(403).json({
        success: false,
        message: 'Please accept all Employee Joining Terms & Conditions before submitting verification.'
      });
    }

    // Ensure acceptance belongs to the employee's currently registered branch
    const empBranchRes = await query(
      `SELECT e.branch_office, e.work_location,
              jd.work_location AS joining_work_location,
              c.branch_office AS candidate_branch_office
       FROM employees e
       LEFT JOIN employee_joining_details jd ON jd.employee_id = e.id
       LEFT JOIN employee_candidates c ON c.id = e.candidate_id
       WHERE e.id = $1
       ORDER BY jd.created_at DESC NULLS LAST
       LIMIT 1`,
      [empId]
    );

    const empBranch = empBranchRes.rows[0] || {};
    const currentBranchText = [
      empBranch.branch_office,
      empBranch.branch_name,
      empBranch.work_location,
      empBranch.joining_work_location,
      empBranch.candidate_branch_office
    ].filter(Boolean).join(' ').toUpperCase();
    const currentBranch = currentBranchText.includes('PATNA') ? 'PATNA' : 'PUNE';

    const acceptedBranch = String(
      joiningTermsRecord.joining_terms_branch || ''
    ).trim().toUpperCase();

    if (acceptedBranch !== currentBranch) {
      return res.status(403).json({
        success: false,
        message: 'Your branch joining terms acceptance is missing or outdated. Please contact HR.'
      });
    }

    const vState = await calculateEmployeeVerificationState(empId);

    // Invalidate cache when verification is submitted
    await cache.del(`employee:profile:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate employee profile cache:', err.message);
    });
    await cache.del(`employee:verification:${empId}`).catch(err => {
      logger.warn('[Cache] Failed to invalidate verification status cache:', err.message);
    });

    // Transition any uploaded documents in NOT_STARTED to UNDER_REVIEW
    await query(`
      UPDATE employee_documents
      SET verification_status = 'UNDER_REVIEW', updated_at = NOW()
      WHERE employee_id = $1 AND verification_status = 'NOT_STARTED' AND document_url IS NOT NULL
    `, [empId]).catch(() => {});

    // Update employee activation status to PENDING only if not already VERIFIED / APPROVED / ACTIVE
    const isAlreadyActivated =
      String(req.employee.activation_status || '').toUpperCase() === 'APPROVED' ||
      String(req.employee.employee_status || '').toUpperCase() === 'ACTIVE';
    if (!isAlreadyActivated && vState.overall_status !== 'VERIFIED') {
      await query(`
        UPDATE employees 
        SET activation_status = 'PENDING', updated_at = NOW()
        WHERE id = $1
      `, [empId]).catch(() => {});
    }

    const updatedState = await calculateEmployeeVerificationState(empId);

    res.json({
      success: true,
      message: 'Verification submitted successfully! Your submission is now under review by Super Admin / HR.',
      data: updatedState
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/settings — Fetch employee notification preferences
router.get('/settings', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { rows } = await query(`
      SELECT 
        push_notifications_enabled,
        email_alerts_enabled,
        sms_alerts_enabled,
        sound_enabled
      FROM employee_settings
      WHERE employee_id = $1
    `, [empId]);

    if (rows.length === 0) {
      // Return default settings if none exist
      return res.json({
        success: true,
        data: {
          push_notifications_enabled: true,
          email_alerts_enabled: true,
          sms_alerts_enabled: true,
          sound_enabled: true
        }
      });
    }

    res.json({
      success: true,
      data: rows[0]
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/v1/employee/settings — Update employee notification preferences
router.put('/settings', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const {
      push_notifications_enabled,
      email_alerts_enabled,
      sms_alerts_enabled,
      sound_enabled
    } = req.body;

    const { rows } = await query(`
      INSERT INTO employee_settings (
        employee_id,
        push_notifications_enabled,
        email_alerts_enabled,
        sms_alerts_enabled,
        sound_enabled,
        updated_at
      ) VALUES ($1, $2, $3, $4, $5, NOW())
      ON CONFLICT (employee_id) DO UPDATE SET
        push_notifications_enabled = COALESCE(EXCLUDED.push_notifications_enabled, employee_settings.push_notifications_enabled),
        email_alerts_enabled = COALESCE(EXCLUDED.email_alerts_enabled, employee_settings.email_alerts_enabled),
        sms_alerts_enabled = COALESCE(EXCLUDED.sms_alerts_enabled, employee_settings.sms_alerts_enabled),
        sound_enabled = COALESCE(EXCLUDED.sound_enabled, employee_settings.sound_enabled),
        updated_at = NOW()
      RETURNING *
    `, [
      empId,
      push_notifications_enabled !== undefined ? push_notifications_enabled : null,
      email_alerts_enabled !== undefined ? email_alerts_enabled : null,
      sms_alerts_enabled !== undefined ? sms_alerts_enabled : null,
      sound_enabled !== undefined ? sound_enabled : null
    ]);

    res.json({
      success: true,
      message: 'Settings updated successfully',
      data: rows[0]
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/employee/request-deletion — Request account deletion
router.post('/request-deletion', async (req, res, next) => {
  try {
    const empId = req.employee.id;
    const { reason } = req.body;

    // Insert deletion request
    const { rows } = await query(`
      INSERT INTO employee_deletion_requests (
        employee_id,
        user_id,
        reason,
        status,
        requested_at
      ) VALUES ($1, $2, $3, 'PENDING', NOW())
      RETURNING *
    `, [empId, req.user.id, reason || 'User requested deletion']);

    // Log the request
    logger.info(`[EMPLOYEE] Account deletion requested by employee_id: ${empId}, user_id: ${req.user.id}`);

    res.json({
      success: true,
      message: 'Account deletion request submitted successfully. You will receive a confirmation email shortly.',
      data: rows[0]
    });
  } catch (err) {
    next(err);
  }
});

// ── Employee HR Department Data, Documents & Payslip Requests ──
const employeeHrRouter = require('./employee.hr.routes.js');
router.use('/', employeeHrRouter);

// ── Payroll / Salary / Payslips / Documents (mounted after jwtAuth + resolveEmployee) ──
const employeePayrollRouter = require('../payroll/payroll.employee.routes.js');
router.use('/payroll', employeePayrollRouter);

module.exports = router;
module.exports.getMonthlyIncentiveReportData = getMonthlyIncentiveReportData;
