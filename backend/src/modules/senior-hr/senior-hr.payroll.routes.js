const express = require('express');
const router = express.Router();
const { uuidParam, read, write, file } = require('./senior-hr.http');
const service = require('./senior-hr.payroll.service');

// Mounted inside senior-hr.routes.js, which already checks the login and the role.
// There is no route to mark a salary as paid or to edit a salary.
router.param('id', uuidParam);

router.get('/records', read(req => service.listRecords(req.user, req.query)));
router.get('/plan', read(req => service.getPlan(req.user, req.query)));
router.get('/export', file(req => service.exportCsv(req.user, req.query)));
router.post('/generate', write(req => service.generate(req.user, req.body)));
router.post('/records/approve', write(req => service.approveMany(req.user, req.body)));
router.get('/records/:id/pdf', file(req => service.payslipPdf(req.params.id)));
router.post('/records/:id/recalculate', write(req => service.recalculate(req.user, req.params.id)));
router.post('/records/:id/approve', write(req => service.approve(req.user, req.params.id)));
router.post('/records/:id/reject', write(req => service.reject(req.user, req.params.id, req.body)));

router.get('/requests', read(req => service.listRequests(req.user, req.query)));
router.post('/requests/:id/review', write(req => service.reviewRequest(req.user, req.params.id, req.body)));

module.exports = router;
