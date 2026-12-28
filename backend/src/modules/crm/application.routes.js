const express = require('express');
const router = express.Router();
const appCtrl = require('./application.controller.js');
const { authenticate, optionalAuth, syncUser, authorize, requireApprovedPartner, requireApprovedPartnerOrAdmin, denyAdministrativeOperator } = require('../../middleware/authentication/auth.middleware.js');
const { upload } = require('../../services/aws/s3.service.js');
const bulkUploadGuard = require('../../middleware/authorization/bulkUploadGuard.middleware.js');
const { uploadCsv } = require('../../middleware/upload/csvUpload.middleware.js');
const { query } = require('../../config/database');
const { createInsuranceAccessGuard } = require('./insurance.service.js');
const { checkCustomerPan, checkPublicCustomerPan } = require('../verification/customer-identity.js');
const { applicationRules, validate } = require('../../middleware/validation/validation.middleware.js');

// Public routes for homepage lead generation & public customer token completion
router.post('/public', applicationRules, validate, checkPublicCustomerPan, appCtrl.submitPublicApplication);
router.get('/apply-token/:token', appCtrl.getPublicApplyToken);
router.patch('/apply-token/:token', checkPublicCustomerPan, appCtrl.submitPublicApplyToken);
router.post('/apply-token/:token', checkPublicCustomerPan, appCtrl.submitPublicApplyToken);
router.get('/apply/:token', appCtrl.getPublicApplyToken);
router.patch('/apply/:token', checkPublicCustomerPan, appCtrl.submitPublicApplyToken);
router.post('/apply/:token', checkPublicCustomerPan, appCtrl.submitPublicApplyToken);

// Dedicated Physical Application Form Public Routes
router.get('/physical-application/:token', appCtrl.getPhysicalApplicationByToken);
router.post('/physical-application/:token/submit', optionalAuth, checkPublicCustomerPan, appCtrl.submitPhysicalApplicationByToken);

router.use(authenticate, syncUser);

// Insurance applications: every /:id endpoint below checks the insurance access of the user
const insuranceAccessGuard = createInsuranceAccessGuard(query);
router.param('id', (req, res, next) => insuranceAccessGuard(req, res, next));

// Configurable Bank Requirements & Customer Share Link
router.get('/bank-requirements', requireApprovedPartnerOrAdmin, appCtrl.getBankRequirements);
router.post('/bank-requirements', authorize('ADMIN', 'SUPER_ADMIN'), appCtrl.saveBankRequirements);
router.post('/generate-share-link', requireApprovedPartnerOrAdmin, appCtrl.generateShareLink);
router.post('/generate-physical-link', requireApprovedPartnerOrAdmin, appCtrl.generatePhysicalLink);
router.post('/:id/physical-link', requireApprovedPartnerOrAdmin, appCtrl.generatePhysicalLink);

// Dashboards, Search, and Analytics
router.get('/dashboard', requireApprovedPartnerOrAdmin, appCtrl.getApplicationsDashboard);
// Employee Dashboard → Monthly Performance (read-only; must stay before /:id)
router.get('/my-performance', requireApprovedPartnerOrAdmin, require('./employee-performance.controller.js').getMyPerformance);
router.get('/remark-operator/dashboard', authorize('ADMIN', 'SUPER_ADMIN'), appCtrl.getRemarkOperatorDashboard);
router.get('/analytics', requireApprovedPartnerOrAdmin, appCtrl.getAnalytics);
router.get('/search', requireApprovedPartnerOrAdmin, appCtrl.listApplications);
router.get('/assignable-employees', requireApprovedPartnerOrAdmin, appCtrl.getAssignableEmployees);
router.get('/admin/applications', authorize('ADMIN', 'SUPER_ADMIN', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'OPERATIONAL HEAD', 'OPERATIONS HEAD', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'PAN_CHECKER', 'PAN CHECKER', 'REMARK_OPERATOR', 'REMARK OPERATOR', 'QD_OPERATOR', 'QD OPERATOR', 'FINAL_STATUS_OPERATOR', 'FINAL STATUS OPERATOR', 'CARD_ACTIVATION', 'CARD ACTIVATION', 'CARD_ACTIVATION_OPERATOR', 'CARD ACTIVATION OPERATOR'), appCtrl.listApplications);
router.get('/super-admin/applications', authorize('SUPER_ADMIN', 'ADMIN', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'OPERATIONAL HEAD', 'OPERATIONS HEAD', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'PAN_CHECKER', 'PAN CHECKER', 'REMARK_OPERATOR', 'REMARK OPERATOR', 'QD_OPERATOR', 'QD OPERATOR', 'FINAL_STATUS_OPERATOR', 'FINAL STATUS OPERATOR', 'CARD_ACTIVATION', 'CARD ACTIVATION', 'CARD_ACTIVATION_OPERATOR', 'CARD ACTIVATION OPERATOR'), appCtrl.listApplications);

// Bulk Operations & Export (must be before /:id routes)
router.put('/bulk-status', requireApprovedPartnerOrAdmin, appCtrl.bulkUpdateStatus);
router.patch('/bulk-status', requireApprovedPartnerOrAdmin, appCtrl.bulkUpdateStatus);
router.post('/import', bulkUploadGuard, uploadCsv('file'), appCtrl.importApplications);
router.get('/export/csv', requireApprovedPartnerOrAdmin, appCtrl.exportApplicationsCSV);

// Sub-resource & lifecycle endpoints (MUST be defined before generic /:id)
router.post('/:id/claim-request', requireApprovedPartnerOrAdmin, appCtrl.claimApplicationRequest);
router.put('/:id/claim-request', requireApprovedPartnerOrAdmin, appCtrl.claimApplicationRequest);
router.patch('/:id/claim-request', requireApprovedPartnerOrAdmin, appCtrl.claimApplicationRequest);
router.put('/:id/remark', requireApprovedPartnerOrAdmin, appCtrl.updateRemarkOperatorApplication);
router.patch('/:id/remark', requireApprovedPartnerOrAdmin, appCtrl.updateRemarkOperatorApplication);
router.post('/:id/remark', requireApprovedPartnerOrAdmin, appCtrl.updateRemarkOperatorApplication);
router.put('/:id/bank-status', requireApprovedPartnerOrAdmin, appCtrl.updateBankProcessingStatus);
router.patch('/:id/bank-status', requireApprovedPartnerOrAdmin, appCtrl.updateBankProcessingStatus);
router.post('/:id/bank-status', requireApprovedPartnerOrAdmin, appCtrl.updateBankProcessingStatus);

router.put('/:id/status', requireApprovedPartnerOrAdmin, appCtrl.updateStatus);
router.patch('/:id/status', requireApprovedPartnerOrAdmin, appCtrl.updateStatus);
router.patch('/:id/process-type', authorize('ADMIN', 'SUPER_ADMIN'), appCtrl.updateProcessType);
router.put('/:id/commission', authorize('ADMIN', 'SUPER_ADMIN'), denyAdministrativeOperator, appCtrl.updateCommission);
router.patch('/:id/vkyc', requireApprovedPartnerOrAdmin, appCtrl.updateVkyc);

// Super Admin Commission Management
router.post('/:id/release-commission', authorize('SUPER_ADMIN'), appCtrl.releaseCommission);
router.post('/:id/hold-commission', authorize('SUPER_ADMIN'), appCtrl.holdCommission);

// Timeline & logs & 360 Traceability & Operator Audit History
router.get('/:id/timeline', requireApprovedPartnerOrAdmin, appCtrl.getTimeline);
router.get('/:id/trace', requireApprovedPartnerOrAdmin, appCtrl.get360ApplicationTrace);
router.get('/:id/operator-history', requireApprovedPartnerOrAdmin, appCtrl.getApplicationOperatorHistory);

// Notes & Comments
router.post('/:id/notes', requireApprovedPartnerOrAdmin, appCtrl.addNote);

// Documents Verification
router.get('/:id/documents', requireApprovedPartnerOrAdmin, appCtrl.getDocuments);
router.post('/:id/documents', requireApprovedPartnerOrAdmin, upload.single('document'), appCtrl.uploadApplicationDoc);

// Customer Document Workflow
router.post('/partner-apply', requireApprovedPartnerOrAdmin, checkCustomerPan, appCtrl.submitPartnerApplication);
router.post('/:id/send-link', requireApprovedPartnerOrAdmin, appCtrl.sendUploadLink);
router.all('/:id/send-link', requireApprovedPartnerOrAdmin, appCtrl.sendUploadLink);
router.post('/:id/assign', requireApprovedPartnerOrAdmin, appCtrl.reassignApplication);
router.post('/:id/reassign', requireApprovedPartnerOrAdmin, appCtrl.reassignApplication);
router.post('/:id/assign-employee', requireApprovedPartnerOrAdmin, appCtrl.assignApplicationToEmployee);
router.post('/:id/assign-sales-executive', requireApprovedPartnerOrAdmin, appCtrl.assignApplicationToSalesExecutive);
router.put('/:id/documents/:docId/verify', authorize('ADMIN', 'SUPER_ADMIN'), appCtrl.verifyDocument);
router.put('/:id/verification-complete', authorize('ADMIN', 'SUPER_ADMIN'), appCtrl.markVerificationComplete);
router.put('/:id/verification', requireApprovedPartnerOrAdmin, appCtrl.updateApplicationDetails);
router.patch('/:id/verification', requireApprovedPartnerOrAdmin, appCtrl.updateApplicationDetails);
router.post('/:id/verification', requireApprovedPartnerOrAdmin, appCtrl.updateApplicationDetails);

// Basic CRUD (generic /:id defined after all sub-resources)
router.get('/', requireApprovedPartnerOrAdmin, appCtrl.listApplications);
router.get('/:id', requireApprovedPartnerOrAdmin, appCtrl.getApplication);
router.post('/', requireApprovedPartner, applicationRules, validate, checkCustomerPan, appCtrl.submitApplication);
router.put('/:id', requireApprovedPartnerOrAdmin, appCtrl.updateApplicationDetails);
router.patch('/:id', requireApprovedPartnerOrAdmin, appCtrl.updateApplicationDetails);
router.delete('/:id', requireApprovedPartnerOrAdmin, appCtrl.deleteApplication);

module.exports = router;
