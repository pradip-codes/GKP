const express = require('express');
const router = express.Router();
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware');
const roleCheck = require('../../middleware/authorization/role.middleware');
const { success, forbidden, error } = require('../../utils/response/response');
const service = require('./promotion.service');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requireIds = (req, res, next) => {
  const ids = [req.params.id, req.body?.employee_id, req.body?.new_manager_id].filter(Boolean);
  return ids.every((id) => UUID_RE.test(id)) ? next() : error(res, 'Employee or request not found', 400);
};
// A Sub Admin passes the SUPER_ADMIN role check, but may only read here
const denySubAdmin = (req, res, next) => (req.user?.is_sub_admin === true || req.user?.role === 'SUB_ADMIN' ? forbidden(res, 'Sub Admins can only view promotion requests') : next());
const send = (handler) => async (req, res, next) => {
  try { return success(res, await handler(req)); } catch (err) { return next(err); }
};

router.use(jwtAuth);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }); // salaries

// The logged-in employee
router.get('/me', send((req) => service.getOwn(req.user)));
router.post('/me', send((req) => service.requestOwn(req.user, req.body)));

// Senior Manager (own team), HR, Senior HR. The Super Admin uses the lists for a direct promotion. The service checks who may do what.
router.get('/people', send((req) => service.listPeople(req.user, req.query)));
router.get('/people/:id', requireIds, send((req) => service.getPerson(req.user, req.params.id)));
router.get('/raised', send((req) => service.listRaised(req.user)));
router.post('/requests', requireIds, send((req) => service.requestForOther(req.user, req.body)));

// Super Admin
router.use(roleCheck('SUPER_ADMIN'));
router.get('/', send((req) => service.listAll(req.query)));
router.get('/pending-count', send(async () => ({ pending: await service.countPending() })));
router.post('/direct', denySubAdmin, requireIds, send((req) => service.promoteDirectly(req.user, req.body)));
router.post('/:id/approve', denySubAdmin, requireIds, send((req) => service.approve(req.user, req.params.id, req.body)));
router.post('/:id/reject', denySubAdmin, requireIds, send((req) => service.reject(req.user, req.params.id, req.body)));
router.post('/:id/revoke', denySubAdmin, requireIds, send((req) => service.revoke(req.user, req.params.id, req.body)));
router.delete('/:id', denySubAdmin, requireIds, send((req) => service.remove(req.user, req.params.id)));

module.exports = router;
