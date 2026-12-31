/**
 * /employee/leave. Mounted before /employee, so staff can apply from home: the day lock of /employee needs a check-in first.
 * Candidates who are still in onboarding stay blocked, as on /employee.
 */
const express = require('express');
const multer = require('multer');
const router = express.Router();
const { query } = require('../../config/database');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware');
const roleCheck = require('../../middleware/authorization/role.middleware');
const candidateOnboardingGuard = require('../../middleware/authorization/candidateOnboarding.middleware');
const { resolveEmployeeId } = require('../attendance/resolve-employee.helper');
const { success, forbidden, error } = require('../../utils/response/response');
const service = require('./leave.service');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (['application/pdf', 'image/jpeg', 'image/jpg'].includes(file.mimetype) ? cb(null, true) : cb(new Error('Only PDF, JPG and JPEG files are allowed.')))
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
router.param('id', (req, res, next, id) => (UUID_RE.test(id) ? next() : error(res, 'Leave application not found', 404)));

const send = (handler) => async (req, res, next) => {
  try { return success(res, await handler(req)); } catch (err) { return next(err); }
};
const denySubAdmin = (req, res, next) => (service.isSubAdmin(req.user) ? forbidden(res, 'Sub Admins can only view leave applications') : next());
/** The onboarding guard reads the employee record from the request. */
const loadEmployee = async (req, res, next) => {
  if (!['EMPLOYEE', 'CANDIDATE'].includes(String(req.user?.role || '').toUpperCase())) return next();
  try {
    const { rows } = await query(`SELECT * FROM employees WHERE id = $1`, [await resolveEmployeeId(req.user)]);
    req.employee = rows[0];
    return next();
  } catch (err) { return next(err); }
};

router.use(jwtAuth, roleCheck('EMPLOYEE', 'CANDIDATE', 'HR', 'ADMIN', 'SUPER_ADMIN'));
router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
router.use(loadEmployee, candidateOnboardingGuard);

const staff = roleCheck('EMPLOYEE', 'CANDIDATE', 'HR', 'ADMIN');

// The logged-in employee
router.post('/', staff, upload.single('medical_report'), send((req) => service.apply(req.user, req.body, req.file)));
router.get('/my', staff, send((req) => service.listOwn(req.user)));
router.get('/calendar', staff, send((req) => service.getCalendar(req.user, req.query)));
router.post('/:id/withdraw', staff, send((req) => service.withdraw(req.user, req.params.id)));
router.delete('/:id', staff, send((req) => service.hideOwn(req.user, req.params.id)));

// Reporting line, and the Super Admin at any stage. The service checks whose turn it is.
router.get('/approvals/pending', staff, send((req) => service.listForApprover(req.user)));
router.post('/approvals/:id/action', denySubAdmin, send((req) => service.decide(req.user, req.params.id, req.body)));

// Super Admin; a Sub Admin only reads
router.get('/admin/all', roleCheck('SUPER_ADMIN'), send((req) => service.listAll(req.user, req.query)));

// One application: the employee, their reporting line, the Super Admin, and a Sub Admin without the medical report
router.get('/:id/details', send((req) => service.getDetails(req.user, req.params.id)));
router.get('/:id/medical-report', denySubAdmin, async (req, res, next) => {
  try {
    const { file, type, name } = await service.getMedicalReport(req.user, req.params.id);
    res.set({ 'Content-Type': type, 'Content-Disposition': `inline; filename="${name}"`, 'X-Content-Type-Options': 'nosniff' });
    return res.send(file);
  } catch (err) { return next(err); }
});

module.exports = router;
