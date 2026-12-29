const express = require('express');
const router = express.Router();
const { checkCustomerPan } = require('../verification/customer-identity.js');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const partnerCtrl = require('./partner.controller.js');
const partnerShareCtrl = require('./partner-share.controller.js');
const authCtrl = require('../auth/controller.js');
const { checkRegistrationIdentity } = require('../auth/registration-identity.js');
const { requireValidIdentity } = require('../verification/identity-check.service.js');
const { upload, uploadVideo } = require('../../services/aws/s3.service.js');
const { validate, registerRules } = require('../../middleware/validation/validation.middleware.js');

const kycUpload = upload.fields([
  { name: 'aadhaar', maxCount: 1 },
  { name: 'pan', maxCount: 1 },
  { name: 'gst_cert', maxCount: 1 },
  { name: 'cancelled_cheque', maxCount: 1 },
  { name: 'video', maxCount: 1 },
  { name: 'selfie', maxCount: 1 },
]);

const { requirePartner, requireApprovedPartner } = require('../../middleware/authentication/auth.middleware.js');

// Public validation routes (No jwtAuth required)
router.post('/validate-pan', partnerCtrl.validatePan);
router.post('/validate-aadhaar', partnerCtrl.validateAadhaar);
router.post('/validate-gst', partnerCtrl.validateGst);

// All routes require authenticated Firebase token
router.use(jwtAuth);

router.post('/register', registerRules, validate, checkRegistrationIdentity, authCtrl.register);
router.post('/upload-docs', requirePartner, kycUpload, partnerCtrl.uploadSelfKYC);

const kycCtrl = require('./kyc.controller.js');
const { verificationLimiter, verifyOtpLimiter } = require('../../middleware/rate-limit/rateLimit.middleware.js');

// Unified KYC upload is handled by POST Partners/:id/kyc 
router.post('/kyc/submit', requirePartner, verificationLimiter, partnerCtrl.submitKyc);
router.get('/kyc/status', requirePartner, partnerCtrl.getKycStatus);
router.get('/kyc/details', requirePartner, partnerCtrl.getKycDetails);
router.get('/kyc/documents/:docId/view', kycCtrl.viewDocument);
router.post('/kyc/upload-pan', requirePartner, verificationLimiter, upload.any(), partnerCtrl.uploadPan);
router.post('/kyc/upload-cheque', requirePartner, verificationLimiter, upload.any(), partnerCtrl.uploadCheque);
// The OTP itself is sent by POST /verification/aadhaar/otp
router.post('/kyc/verify-aadhaar', requirePartner, verifyOtpLimiter, partnerCtrl.verifyKycAadhaar);
router.post('/kyc/upload-video', requirePartner, uploadVideo.single('video'), partnerCtrl.uploadVideo);
router.get('/profile', requirePartner, partnerCtrl.getSelfProfile);
router.post('/profile/photo', requirePartner, upload.single('photo'), partnerCtrl.uploadProfilePhoto);
router.post('/profile/logo', requirePartner, upload.single('logo'), partnerCtrl.uploadCompanyLogo);
// Legacy OCR/Face Match routes removed as they are unhandled by FE
router.get('/customers', requireApprovedPartner, partnerCtrl.listPartnerCustomers);
router.post('/customers', requireApprovedPartner, checkCustomerPan, partnerCtrl.createPartnerCustomer);
router.get('/training', requirePartner, partnerCtrl.getTrainingModules);
router.post('/training/:moduleId/complete', requirePartner, partnerCtrl.completeTrainingModule);
router.get('/referral', requireApprovedPartner, partnerCtrl.getReferralInfo);
router.put('/referral-message', requireApprovedPartner, partnerCtrl.updateReferralMessage);
router.get('/invitations', requireApprovedPartner, partnerCtrl.getInvitationHistory);
router.post('/invitations', requireApprovedPartner, partnerCtrl.createInvitation);
router.post('/invitations/:id/resend', requireApprovedPartner, partnerCtrl.resendInvitation);
router.get('/referral-campaigns', requireApprovedPartner, partnerCtrl.getReferralCampaigns);
router.post('/referral-campaigns', requireApprovedPartner, partnerCtrl.createReferralCampaign);
const teamCtrl = require('../team/team.controller.js');

router.get('/team-tree', requireApprovedPartner, teamCtrl.getTree);
router.get('/team-dashboard', requireApprovedPartner, teamCtrl.getDashboard);
router.get('/team-earnings', requireApprovedPartner, teamCtrl.getAnalytics);
router.get('/team-members', requireApprovedPartner, teamCtrl.getMembersList);
router.post('/team/invite', requireApprovedPartner, partnerCtrl.addTeamMember);
router.post('/team/complete-onboarding', requirePartner, requireValidIdentity(({ body }) => ({
  pan: body.pan_number, account: body.account_number, ifsc: body.ifsc_code, gst: body.gst_number,
  holder: body.account_holder_name || `${body.first_name || ''} ${body.last_name || ''}`,
})), partnerCtrl.completeTeamOnboarding);

// Partner Share Link Routes
router.post('/share-link', requireApprovedPartner, partnerShareCtrl.generateShareLink);
router.get('/share-tracking', requireApprovedPartner, partnerShareCtrl.getPartnerShareTracking);

// Wallet Routes
const walletCtrl = require('../wallet/controller.js');
router.get('/wallet', requirePartner, walletCtrl.getWallet);
router.get('/wallet/transactions', requirePartner, walletCtrl.getTransactions);
router.post('/wallet/withdraw', requireApprovedPartner, walletCtrl.requestWithdrawal);

// Notifications Routes
const notifCtrl = require('../notifications/controller.js');
router.get('/notifications', requirePartner, notifCtrl.getNotifications);
router.patch('/notifications/:id/read', requirePartner, notifCtrl.markRead);
router.patch('/notifications/read-all', requirePartner, notifCtrl.markAllRead);

// Support Routes
const supportCtrl = require('../support/support.controller.js');
router.get('/support-tickets', requirePartner, supportCtrl.listTickets);
router.post('/support-tickets', requirePartner, supportCtrl.createTicket);
router.get('/support-tickets/:id', requirePartner, supportCtrl.getTicketDetail);
router.post('/support-tickets/:id/reply', requirePartner, supportCtrl.addReply);

// Settings Routes (Profile, Password, Bank Details)
router.put('/profile', requirePartner, partnerCtrl.updateProfile);

module.exports = router;
