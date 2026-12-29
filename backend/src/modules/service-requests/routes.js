const express = require('express');
const router = express.Router();
const { success, error, forbidden } = require('../../utils/response/response');
const { authorize, denyAdministrativeOperator } = require('../../middleware/authentication/auth.middleware.js');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const { rechargeLimiter } = require('../../middleware/rate-limit/rateLimit.middleware.js');
const { attachOwnWallet } = require('../wallet/middleware.js');
const { requireWalletOwner, requireKyc } = require('../recharge/controller.js');
const { logAction } = require('../admin/audit.service.js');
const requireDeskAdmin = require('../../middleware/authentication/requireDeskAdmin.middleware.js');
const { SERVICES } = require('./catalog');
const service = require('./service');

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const handle = (work) => async (req, res, next) => {
  try {
    if (req.params.id && !UUID.test(req.params.id)) return error(res, 'Invalid request');
    await work(req, res);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};
const paging = ({ page, limit }) => ({ page: Math.max(parseInt(page, 10) || 1, 1), limit: Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100) });
const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

router.use(jwtAuth);

// ── Staff: the same people who may handle withdrawals ──
const staff = [authorize('ADMIN', 'SUPER_ADMIN'), denyAdministrativeOperator, (req, res, next) => (req.user.is_sub_admin ? forbidden(res, 'Sub Admins cannot handle payments') : next())];
router.get('/admin', staff, handle(async (req, res) => {
  const status = req.query.status === 'OPEN' || service.STATUSES.includes(req.query.status) ? req.query.status : null;
  const id = Object.hasOwn(SERVICES, String(req.query.service)) ? req.query.service : null;
  return success(res, await service.listAll({ status, service: id, ...paging(req.query) }));
}));
router.get('/admin/summary', staff, requireDeskAdmin, handle(async (req, res) => success(res, await service.getSummary())));
const TOLD = {
  quote: (r) => ['Your price is ready', `${r.service_label} (${r.summary}): ${inr(r.amount)}. Open it to pay from your wallet.`],
  decline: (r) => ['Request not possible', `${r.service_label} (${r.summary}): ${r.staff_note}`],
  complete: (r) => [r.category === 'travel' ? 'Booking confirmed' : 'Payment completed', `${r.service_label} (${r.summary}). Reference: ${r.reference}`],
  refund: (r) => ['Money returned to your wallet', `${r.service_label}: ${inr(r.amount)} is back in your wallet. ${r.staff_note}`],
};
router.post('/admin/:id/:action', staff, handle(async (req, res) => {
  const { action, id } = req.params;
  if (!Object.hasOwn(TOLD, action)) return error(res, 'Unknown action', 404);
  const { amount, note, reference } = req.body || {};
  const { request, userId } = await service[action]({ id, staffId: req.user.id, amount, note, reference });
  await logAction(req, `SERVICE_REQUEST_${action.toUpperCase()}`, request.id, { request_no: request.request_no, amount: request.amount, reference: request.reference });
  service.notifyOwner(userId, request, ...TOLD[action](request));
  return success(res, request, 'Request updated');
}));

// ── Partners and employees ──
router.get('/catalog', (req, res) => success(res, service.getCatalog()));
router.use(attachOwnWallet);
router.get('/', handle(async (req, res) => {
  const category = ['recharge', 'travel'].includes(req.query.category) ? req.query.category : null;
  if (!req.partner?.id) return success(res, { requests: [], page: 1, limit: 20, total: 0 });
  return success(res, await service.listMine({ partnerId: req.partner.id, category, ...paging(req.query) }));
}));
router.use(requireWalletOwner, requireKyc);
router.post('/', rechargeLimiter, handle(async (req, res) => {
  const { request, isNew } = await service.createRequest({ partnerId: req.partner.id, userId: req.user.id, body: req.body || {} });
  if (isNew) service.notifyStaff(request, request.status === 'PAID' ? 'Paid request to complete' : 'New booking request');
  return success(res, request, request.status === 'PAID' ? 'Paid. Our team is completing it.' : 'Request sent. We will send you the price.');
}));
router.post('/:id/pay', rechargeLimiter, handle(async (req, res) => {
  const { request } = await service.payQuote({ id: req.params.id, partnerId: req.partner.id, userId: req.user.id, amount: req.body?.amount });
  service.notifyStaff(request, 'Paid booking to complete');
  return success(res, request, 'Paid. Our team is booking it.');
}));
router.post('/:id/cancel', handle(async (req, res) => {
  const { request } = await service.cancelRequest({ id: req.params.id, partnerId: req.partner.id });
  return success(res, request, 'Request cancelled');
}));

module.exports = router;
