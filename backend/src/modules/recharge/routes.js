const express = require('express');
const router = express.Router();
const ctrl = require('./controller.js');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const requireSuperAdmin = require('../../middleware/authentication/requireSuperAdmin.middleware.js');
const requireDeskAdmin = require('../../middleware/authentication/requireDeskAdmin.middleware.js');
const { attachOwnWallet } = require('../wallet/middleware.js');
const { rechargeLimiter, billFetchLimiter } = require('../../middleware/rate-limit/rateLimit.middleware.js');

// Public: RechargKit calls it. The documentation gives no method or content type, so all are accepted.
router.all('/callback', express.text({ type: 'text/*' }), ctrl.callback);

router.use(jwtAuth);

// Admins read the list. Only a Super Admin settles a payment or sees the provider balance.
router.get('/admin/transactions', requireDeskAdmin, ctrl.listAll);
router.post('/admin/transactions/:id/resolve', requireSuperAdmin, ctrl.resolve);

router.get('/admin/balance', requireSuperAdmin, ctrl.getBalance);

router.get('/config', ctrl.getConfig);
// Employees pay from the wallet their incentives are released to
router.use(attachOwnWallet, ctrl.requireWalletOwner);
router.get('/plans/prepaid', ctrl.getPrepaidPlans);
router.get('/plans/ott', ctrl.getOttPlans);
router.get('/bill/:service', billFetchLimiter, ctrl.requireKyc, ctrl.getBill);
router.get('/transactions', ctrl.listMine);
// :service is prepaid, postpaid, dth, electricity or ott
router.post('/:service', rechargeLimiter, ctrl.requireKyc, ctrl.createRecharge);

module.exports = router;
