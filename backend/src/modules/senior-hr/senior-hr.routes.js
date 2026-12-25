const express = require('express');
const router = express.Router();
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const roleCheck = require('../../middleware/authorization/role.middleware.js');
const { success, forbidden, notFound, error } = require('../../utils/response/response');
const service = require('./senior-hr.service');

// A Sub Admin passes every SUPER_ADMIN role check, but may not see staff payroll and KYC data here
const denySubAdmin = (req, res, next) => {
  const isSubAdmin = req.user?.is_sub_admin === true || [req.user?.role, req.user?.actual_role].some(r => String(r || '').toUpperCase() === 'SUB_ADMIN');
  return isSubAdmin ? forbidden(res, 'Only Senior HR and Super Admin can open the Senior HR Command Center') : next();
};

router.use(jwtAuth, roleCheck('SENIOR_HR', 'SUPER_ADMIN'), denySubAdmin);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
router.param('id', (req, res, next, id) => (UUID_RE.test(id) ? next() : error(res, 'Invalid employee id', 400)));

/** Sends what the handler returns; null means the employee does not exist. */
const send = (handler) => async (req, res, next) => {
  try {
    const data = await handler(req);
    return data === null ? notFound(res, 'Employee not found') : success(res, data);
  } catch (err) {
    return next(err);
  }
};

router.get('/overview', send(req => service.getOverview({ branch: req.query.branch })));
router.get('/branches', send(() => service.listBranches()));
router.get('/employees', send(req => service.listEmployees(req.query)));
router.get('/employees/:id', send(req => service.getEmployee(req.params.id)));
router.get('/employees/:id/attendance', send(req => service.getEmployeeAttendance(req.params.id, req.query.month)));
router.get('/employees/:id/work', send(req => service.getEmployeeWork(req.params.id)));

router.use('/attendance', require('./senior-hr.attendance.routes'));
router.use('/payroll', require('./senior-hr.payroll.routes'));

module.exports = router;
