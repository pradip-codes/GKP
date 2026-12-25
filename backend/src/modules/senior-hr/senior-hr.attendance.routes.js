const express = require('express');
const router = express.Router();
const { isUuid, uuidParam, read, write, file } = require('./senior-hr.http');
const service = require('./senior-hr.attendance.service');

// Mounted inside senior-hr.routes.js, which already checks the login and the role
router.param('id', uuidParam);

/** For actions on one employee: { employee_id, ... } in the body. */
const forEmployee = (action) => write((req) => {
  if (!isUuid(req.body?.employee_id)) throw service.fail('Please choose an employee');
  return action(req.user, req.body);
});

router.get('/today', read(req => service.getToday(req.user, req.query)));
router.get('/history', read(req => service.getHistory(req.user, req.query)));
router.get('/history/export', file(service.exportHistory));
router.post('/mark', forEmployee(service.markAttendance));
router.post('/re-attendance', forEmployee(service.grantReAttendance));

router.get('/exemptions', read(req => service.listExemptions(req.user, req.query)));
router.post('/exemptions', forEmployee(service.grantExemption));
router.post('/exemptions/:id/revoke', write(req => service.revokeExemption(req.user, req.params.id)));

module.exports = router;
