const express = require('express');
const router = express.Router();
const walletCtrl = require('./controller.js');
const { authenticate, syncUser, authorize, requireApprovedPartner, requireApprovedPartnerOrAdmin, ownWalletOrAdmin, denyAdministrativeOperator } = require('../../middleware/authentication/auth.middleware.js');
const { withdrawalRules, validate } = require('../../middleware/validation/validation.middleware.js');
const { withdrawalOtpLimiter, validateBankDetails, validateWithdrawalAmount, attachOwnWallet } = require('./middleware.js');
const { walletWithdrawLimiter, adminActionLimiter, verificationLimiter } = require('../../middleware/rate-limit/rateLimit.middleware.js');

router.use(authenticate, syncUser, attachOwnWallet);
// No wallet administration for Administrative Operators (their account role is ADMIN)
router.use('/admin', denyAdministrativeOperator);

// Bank Details: All (Sub-routes declared first to eliminate path conflicts)
router.get('/bank-details/all', requireApprovedPartnerOrAdmin, walletCtrl.getAllBankDetails);
router.get('/bank-details/history', requireApprovedPartnerOrAdmin, walletCtrl.getBankEditHistory);
router.post('/bank-details/secondary', verificationLimiter, requireApprovedPartner, validateBankDetails, walletCtrl.addSecondaryBankDetail);
router.post('/bank-details/primary', requireApprovedPartner, walletCtrl.setPrimaryBank);
router.post('/bank-details/verify/penny-drop', verificationLimiter, requireApprovedPartner, walletCtrl.verifyBankPennyDrop);
router.post('/bank-details/verify/upi', requireApprovedPartner, walletCtrl.verifyBankUPI);
router.get('/bank-details', requireApprovedPartnerOrAdmin, walletCtrl.getBankDetails);
router.post('/bank-details', verificationLimiter, requireApprovedPartnerOrAdmin, validateBankDetails, walletCtrl.saveBankDetails);
router.put('/bank-details', verificationLimiter, requireApprovedPartnerOrAdmin, validateBankDetails, walletCtrl.saveBankDetails);

// Withdrawals Routing (Admin & Polymorphic Partner Handlers)
router.get('/admin/overview', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getWalletOverview);
router.get('/admin/audit-logs', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getWalletAuditLogs);
router.get('/admin/bonuses', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getWalletBonuses);
router.get('/admin/adjustments', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getWalletAdjustments);
router.get('/admin/reconciliation-records', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getReconciliationRecords);
router.get('/admin/partners-overview', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getPartnersOverview);
router.get('/admin/razorpay/balance', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getRazorpayAccountSummary);
router.get('/admin/cashfree/balance', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getCashfreeAccountSummary);
router.post('/admin/withdrawals/:id/cashfree-payout', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.processCashfreeWithdrawalPayout);

// Razorpay Add Funds Requests (Super Admin)
router.post('/admin/fund-requests', authorize('SUPER_ADMIN', 'ADMIN'), walletCtrl.createAddFundsRequest);
router.get('/admin/fund-requests', authorize('SUPER_ADMIN', 'ADMIN'), walletCtrl.getAddFundsRequests);
router.patch('/admin/fund-requests/:id/submit', authorize('SUPER_ADMIN', 'ADMIN'), walletCtrl.submitAddFundsUTR);
router.patch('/admin/fund-requests/:id/reconcile', authorize('SUPER_ADMIN', 'ADMIN'), walletCtrl.reconcileAddFundsRequest);

router.post('/admin/adjust', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.adminAdjustWalletController);
router.get('/admin/withdrawals', requireApprovedPartnerOrAdmin, walletCtrl.listWithdrawals);
router.post('/admin/withdrawals/:id/approve', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.approveWithdrawalController);
router.post('/admin/withdrawals/:id/reject', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.rejectWithdrawalController);
router.post('/admin/withdrawals/:id/process', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.processWithdrawalRequest);
router.get('/my-withdrawals', requireApprovedPartner, walletCtrl.listPartnerWithdrawals);
router.get('/withdrawals', requireApprovedPartnerOrAdmin, walletCtrl.listWithdrawals);
router.patch('/withdrawals/:id/process', authorize('ADMIN', 'SUPER_ADMIN'), denyAdministrativeOperator, walletCtrl.processWithdrawalRequest);
router.get('/admin/commissions/pending', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getPendingCommissions);
router.get('/admin/commissions/approved', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getReleasedCommissions);
router.get('/admin/team-commissions', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.getTeamCommissionsBreakdown);
router.post('/admin/commissions/:transactionId/release', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.releaseCommission);
router.post('/admin/commissions/:transactionId/reject', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.rejectCommission);
router.post('/admin/wallet/release/:transactionId', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.releaseCommission);
router.post('/admin/wallet/reject/:transactionId', authorize('ADMIN', 'SUPER_ADMIN'), walletCtrl.rejectCommission);
router.post('/withdrawals/:id/cancel', requireApprovedPartner, walletCtrl.cancelWithdrawal);
router.post('/withdrawals/:id/retry', requireApprovedPartner, walletCtrl.retryWithdrawal);
router.get('/withdrawals/:id', requireApprovedPartnerOrAdmin, walletCtrl.getWithdrawalDetail);

// Partner self-endpoints (no ID needed in URL)
router.get('/', requireApprovedPartnerOrAdmin, walletCtrl.getWallet);
router.get('/dashboard', requireApprovedPartnerOrAdmin, walletCtrl.getWalletDashboard);
router.get('/balance', requireApprovedPartnerOrAdmin, walletCtrl.getWallet);
router.get('/ledger', requireApprovedPartnerOrAdmin, walletCtrl.getWalletLedger);
router.get('/transactions', requireApprovedPartnerOrAdmin, walletCtrl.getTransactions);
router.get('/commission-summary', requireApprovedPartnerOrAdmin, walletCtrl.getCommissionSummary);
router.get('/analytics', requireApprovedPartnerOrAdmin, walletCtrl.getWalletAnalyticsController);
router.get('/reconciliation', requireApprovedPartnerOrAdmin, walletCtrl.getWalletReconciliationController);
router.get('/statement', requireApprovedPartnerOrAdmin, walletCtrl.getWalletStatementController);

// Statement Export
router.get('/statement/pdf', requireApprovedPartnerOrAdmin, walletCtrl.exportStatementPDF);
router.get('/statement/excel', requireApprovedPartnerOrAdmin, walletCtrl.exportStatementExcel);

// OTP & Withdrawals (Partner)
router.post('/withdraw/otp/send', withdrawalOtpLimiter, requireApprovedPartnerOrAdmin, validateWithdrawalAmount, walletCtrl.sendWithdrawalOTP);
// Limited, so a 6-digit code cannot be guessed
router.post('/withdraw/otp/verify', walletWithdrawLimiter, requireApprovedPartnerOrAdmin, validateWithdrawalAmount, walletCtrl.verifyWithdrawalOTP);
router.post('/withdraw', walletWithdrawLimiter, requireApprovedPartnerOrAdmin, validateWithdrawalAmount, withdrawalRules, validate, walletCtrl.requestWithdrawal);

// Parameterized Partner ID Routes (placed at the end to prevent route conflicts)
router.get('/:PartnerId', ownWalletOrAdmin('PartnerId'), requireApprovedPartnerOrAdmin, walletCtrl.getWallet);
router.get('/:PartnerId/transactions', ownWalletOrAdmin('PartnerId'), requireApprovedPartnerOrAdmin, walletCtrl.getTransactions);
router.get('/:PartnerId/case-summary', ownWalletOrAdmin('PartnerId'), requireApprovedPartnerOrAdmin, walletCtrl.getCaseSummary);
router.post('/:PartnerId/withdraw', ownWalletOrAdmin('PartnerId'), requireApprovedPartnerOrAdmin, withdrawalRules, validate, walletCtrl.requestWithdrawal);

module.exports = router;
