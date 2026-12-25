const express = require('express');
const router = express.Router();
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const roleCheck = require('../../middleware/authorization/role.middleware.js');
const ctrl = require('./controller.js');
const linkCtrl = require('../products/link-management.controller.js');
const walletCtrl = require('../wallet/controller.js');
const appCtrl = require('../crm/application.controller.js');
const notifCtrl = require('../notifications/controller.js');
const productCtrl = require('../products/controller.js');
const reportCtrl = require('../reports/controller.js');
const workingHoursCtrl = require('./workingHours.controller.js');
const accountCtrl = require('./accountStatus.controller.js');
const { upload } = require('../../services/aws/s3.service.js');
const { productUpload } = require('../products/brochure.service.js');
const candidateAssessmentCtrl = require('./candidateAssessment.controller.js');

// Require authentication and super_admin authorization globally for this router
router.use(jwtAuth);
router.use(roleCheck('SUPER_ADMIN'));

router.post('/create-admin', ctrl.createAdmin);
router.get('/admins', ctrl.listAdmins);
router.put('/admins/:id', ctrl.updateAdmin);
router.patch('/admins/:id', ctrl.updateAdmin);
router.get('/admins/:id/banks', ctrl.getAdminBanks);
router.put('/admins/:id/banks', ctrl.updateAdminBanks);
router.get('/operation-heads', ctrl.getOperationHeads);
router.put('/assign-bank-operation-head', ctrl.assignBankOperationHead);
router.delete('/admins/:id', ctrl.deleteAdmin);
router.delete('/users/:id', ctrl.deleteAdmin);
router.delete('/partners/:id', ctrl.deleteAdmin);
router.delete('/employees/:id', ctrl.deleteAdmin);
router.post('/block-user', ctrl.blockUser);
router.post('/unlock-user', ctrl.unlockUser);
router.post('/update-partner-status', ctrl.updatePartnerStatus);
router.get('/audit-logs', ctrl.getAuditLogs);
router.get('/referral-analytics', ctrl.getReferralAnalytics);
router.get('/reports/dashboard-stats', ctrl.getDashboardStats);

// Account Activation / Deactivation & Scheduled Lifecycle Management
router.get('/accounts', accountCtrl.listAccounts);
router.post('/accounts/bulk-status', accountCtrl.bulkUpdateAccountStatus);
router.post('/accounts/activate', accountCtrl.activateAccount);
router.post('/accounts/:id/activate', accountCtrl.activateAccount);
router.post('/accounts/deactivate', accountCtrl.deactivateAccount);
router.post('/accounts/:id/deactivate', accountCtrl.deactivateAccount);
router.post('/accounts/:id/schedule', accountCtrl.scheduleAccountStatus);
router.post('/accounts/:id/cancel-schedule', accountCtrl.cancelScheduledStatus);
router.get('/accounts/:id/audit-history', accountCtrl.getAccountAuditHistory);

// Working Hours Management
router.get('/working-hours', workingHoursCtrl.getWorkingHoursConfig);
router.put('/working-hours', workingHoursCtrl.updateWorkingHours);
router.post('/working-hours/extend', workingHoursCtrl.extendWorkingHours);
router.get('/working-hours/extensions', workingHoursCtrl.getExtensionHistory);
router.get('/working-hours/policies', workingHoursCtrl.getPolicies);
router.post('/working-hours/policy', workingHoursCtrl.savePolicy);
router.delete('/working-hours/policy/:id', workingHoursCtrl.deletePolicy);
router.get('/working-hours/holidays', workingHoursCtrl.getHolidays);
router.post('/working-hours/holiday', workingHoursCtrl.saveHoliday);
router.delete('/working-hours/holiday/:id', workingHoursCtrl.deleteHoliday);
router.delete('/working-hours/extension/:id', workingHoursCtrl.revokeExtension);

// Dynamic Product Link Management endpoints
router.post('/products/link', linkCtrl.saveProductLink);
router.put('/products/link/:id', linkCtrl.saveProductLink);
router.delete('/products/link/:id', linkCtrl.deleteProductLink);

// Bank-Specific Direct Process Link Management endpoints
const bankDirectLinksCtrl = require('./bankDirectLinks.controller.js');
router.get('/bank-direct-links', bankDirectLinksCtrl.listBankDirectProcessLinks);
router.get('/bank-direct-links/resolve-product/:productId', bankDirectLinksCtrl.resolveProductDirectProcessLink);
router.get('/bank-direct-links/:bankId', bankDirectLinksCtrl.getBankDirectProcessLinkByBankId);
router.post('/bank-direct-links', bankDirectLinksCtrl.upsertBankDirectProcessLink);
router.put('/bank-direct-links', bankDirectLinksCtrl.upsertBankDirectProcessLink);
router.put('/bank-direct-links/:bankId', bankDirectLinksCtrl.upsertBankDirectProcessLink);

// Video KYC review endpoints
router.post('/kyc/approve', ctrl.approveKYC);
router.post('/kyc/reject', ctrl.rejectKYC);
router.post('/kyc/request-changes', ctrl.requestChangesKYC);
router.post('/kyc/verify-document', ctrl.verifyDocument);

router.post('/commission-rules', ctrl.createCommissionRule);
router.get('/commission-rules', ctrl.getCommissionRules);
router.put('/commission-rules/:id', ctrl.updateCommissionRule);
router.delete('/commission-rules/:id', ctrl.deleteCommissionRule);
router.get('/partners-commission-overview', ctrl.getPartnersCommissionOverview);

// Wallet Management & Settlements
router.get('/wallet/overview', walletCtrl.getWalletOverview);
router.get('/wallet/ledger', walletCtrl.getWalletLedger);
router.get('/wallet/withdrawals', walletCtrl.listWithdrawals);
router.get('/wallet/bank-details/all', walletCtrl.getAllBankDetails);
router.post('/wallet/approve', walletCtrl.approveWithdrawalController);
router.post('/wallet/reject', walletCtrl.rejectWithdrawalController);
router.post('/wallet/manual-credit', walletCtrl.walletManualCredit);
router.post('/wallet/manual-debit', walletCtrl.walletManualDebit);
router.post('/wallet/withdrawals/:id/approve', walletCtrl.approveWithdrawalController);
router.post('/wallet/withdrawals/:id/reject', walletCtrl.rejectWithdrawalController);
router.post('/wallet/adjust', walletCtrl.adminAdjustWalletController);

// Customer Application Lifecycles (Task 9)
router.post('/application/approve', appCtrl.approveApplication);
router.post('/application/reject', appCtrl.rejectApplication);
router.post('/application/reassign', appCtrl.reassignApplication);
router.post('/application/manual-commission', appCtrl.manualCommission);

// Announcements & Broadcast Notifications
router.get('/announcements', notifCtrl.getAnnouncements);
router.get('/announcements/stats', notifCtrl.getAnnouncementStats);
router.get('/announcements/history', notifCtrl.getAnnouncementHistoryController);
router.get('/announcement/:id/analytics', notifCtrl.getAnnouncementAnalytics);
router.post('/announcement', notifCtrl.createAnnouncement);
router.put('/announcement/:id', notifCtrl.updateAnnouncement);
router.post('/announcement/:id/publish', notifCtrl.publishAnnouncement);
router.post('/announcement/:id/schedule', notifCtrl.scheduleAnnouncement);
router.post('/announcement/:id/cancel', notifCtrl.cancelAnnouncement);
router.delete('/announcement/:id', notifCtrl.deleteAnnouncement);
router.post('/notification/broadcast', notifCtrl.broadcastNotification);
router.get('/notification/reports', notifCtrl.getNotificationReports);

// Product Management System (Task 7)
router.post('/products', productUpload, productCtrl.createProduct);
router.put('/products/status', productCtrl.updateStatus);
router.put('/products/featured', productCtrl.updateFeatured);
router.put('/products/:id', productUpload, productCtrl.updateProduct);
router.delete('/products/:id', productCtrl.deleteProduct);

// CRM Bulk Export
router.get('/crm/bulk-export', appCtrl.exportApplicationsCSV);

// Upgrade Requests (Task 27)
const teamService = require('../team/team.service.js');

router.get('/upgrade-requests', async (req, res, next) => {
  try {
    const status = req.query.status || null;
    const data = await teamService.getAllUpgradeRequests(status);
    return res.json({ success: true, data });
  } catch (err) { next(err); }
});

router.post('/upgrade-requests/:id/approve', async (req, res, next) => {
  try {
    const data = await teamService.approveUpgradeRequest(req.params.id, req.user.id);
    return res.json({ success: true, ...data });
  } catch (err) { next(err); }
});

router.post('/upgrade-requests/:id/reject', async (req, res, next) => {
  try {
    const reason = req.body.reason || 'Rejected by super admin';
    const data = await teamService.rejectUpgradeRequest(req.params.id, req.user.id, reason);
    return res.json({ success: true, ...data });
  } catch (err) { next(err); }
});

// Reports
router.get('/reports/payouts/export', reportCtrl.exportPayoutsReport);

// Candidate Assessment review & reassignment (Technical + HR Round)
router.post('/candidate-assessments/:candidateId/re-exam', candidateAssessmentCtrl.approveReExam);
router.get('/candidate-assessments', candidateAssessmentCtrl.listAssessments);
router.get('/candidate-assessments/:candidateId/results', candidateAssessmentCtrl.getCandidateResults);
router.post('/candidate-assessments/:candidateId/reassign', candidateAssessmentCtrl.reassignTests);

// ── Bulk SMS Sub-Router Compatibility ────────────────────────────────────────
const bulkSmsRoute = require('../bulk-sms/bulk-sms.routes.js');
router.use('/bulk-sms', bulkSmsRoute);

module.exports = router;
