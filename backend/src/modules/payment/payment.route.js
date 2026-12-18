const express = require('express');
const router = express.Router();
const paymentController = require('./payment.controller');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');

// PayU Payment Gateway
// Public: PayU posts here (verified by the PayU reverse hash + verify_payment API)
router.post('/payu/callback', paymentController.payuCallback);
router.post('/payu/webhook', paymentController.payuWebhook);

// Protected (JWT)
router.post('/payu/create-order', jwtAuth, paymentController.createPayuOrder);
router.get('/payu/status/:txnid', jwtAuth, paymentController.getPayuStatus);

module.exports = router;
