const express = require('express');
const router = express.Router();
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const roleCheck = require('../../middleware/authorization/role.middleware.js');
const { denyAdministrativeOperator } = require('../../middleware/authentication/auth.middleware.js');
const { logAdminAction } = require('../../middleware/authorization/rowLevelSecurity.middleware.js');

const partnerCtrl = require('../partner/partner.controller.js');
const authCtrl = require('../auth/controller.js');
const appCtrl = require('../crm/application.controller.js');
const { query } = require('../../config/database');
const insuranceAccessGuard = require('../crm/insurance.service').createInsuranceAccessGuard(query);
const productCtrl = require('../products/controller.js');
const walletCtrl = require('../wallet/controller.js');
const superAdminCtrl = require('../super-admin/controller.js');
const designationAuditCtrl = require('./designationAudit.controller.js');
const { bulkUploadHdfcMis } = require('../crm/hdfc-mis-upload.controller.js');
const { bulkUploadApplications } = require('../crm/bulk-application-upload.controller.js');
const { listBulkUploads, getBulkUpload } = require('../crm/bulk-upload-audit.controller.js');
const multer = require('multer');
const hdfcMisUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

const { validate, commissionRules } = require('../../middleware/validation/validation.middleware.js');

// HDFC MIS bulk upload is restricted to SUPER_ADMIN (strictly — SUB_ADMIN is
// normalized to SUPER_ADMIN on req.user.role by syncUser, so the real DB role
// on actual_role/dbUser must be checked) or users whose designation is exactly
// ADMINISTRATIVE OPERATOR. Everyone else gets 403.
const hdfcMisUploadGuard = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }
  const realRole = String(req.user.actual_role || req.dbUser?.role || req.user.role || '').toUpperCase();
  const designation = String(req.user.designation || req.dbUser?.designation || '')
    .trim().toUpperCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
  if (realRole === 'SUPER_ADMIN' || designation === 'ADMINISTRATIVE OPERATOR') {
    return next();
  }
  return res.status(403).json({
    success: false,
    code: 'HDFC_MIS_UPLOAD_FORBIDDEN',
    message: 'HDFC MIS bulk upload is restricted to Super Admin and Administrative Operator.'
  });
};

// All admin routes require authenticated Firebase token
router.use(jwtAuth);

// ── GET /admin/designation-rules (Read-Only Audit API) ────────────────────────
router.get('/designation-rules', roleCheck('ADMIN', 'SUPER_ADMIN'), designationAuditCtrl.getDesignationRulesAudit);
router.get('/designation-audit', roleCheck('ADMIN', 'SUPER_ADMIN'), designationAuditCtrl.getDesignationRulesAudit);

// ── GET /admin/partners ──────────────────────────────────────────────────────
router.get('/partners', roleCheck('ADMIN', 'SUPER_ADMIN'), partnerCtrl.listPartners);
router.delete('/partners/:id', roleCheck('SUPER_ADMIN'), logAdminAction('DELETE_PARTNER'), superAdminCtrl.deleteAdmin);
router.delete('/users/:id', roleCheck('SUPER_ADMIN'), logAdminAction('DELETE_USER'), superAdminCtrl.deleteAdmin);

// ── POST /admin/approve-kyc ──────────────────────────────────────────────────
router.post('/approve-kyc', roleCheck('ADMIN', 'SUPER_ADMIN'), logAdminAction('APPROVE_KYC'), partnerCtrl.approvePartnerKYC);
router.post('/kyc/verify-document', roleCheck('ADMIN', 'SUPER_ADMIN'), superAdminCtrl.verifyDocument);
router.post('/kyc/request-changes', roleCheck('ADMIN', 'SUPER_ADMIN'), superAdminCtrl.requestChangesKYC);

// ── POST /admin/update-role ──────────────────────────────────────────────────
router.post('/update-role', roleCheck('ADMIN', 'SUPER_ADMIN'), denyAdministrativeOperator, logAdminAction('UPDATE_ROLE'), authCtrl.setRole);

router.get('/applications', roleCheck('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE', 'OPERATIONAL_HEAD', 'OPERATIONS_HEAD', 'OPERATIONAL HEAD', 'OPERATIONS HEAD', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'PAN CHECKER', 'PAN_CHECKER', 'QD OPERATOR', 'QD_OPERATOR', 'REMARK OPERATOR', 'REMARK_OPERATOR', 'FINAL STATUS OPERATOR', 'FINAL_STATUS_OPERATOR', 'CARD_ACTIVATION', 'CARD ACTIVATION', 'CARD_ACTIVATION_OPERATOR', 'CARD ACTIVATION OPERATOR', 'QUERABLE OPERATOR', 'QUERABLE_OPERATOR', 'QUERYABLE OPERATOR', 'QUERYABLE_OPERATOR', 'PHYSICAL_CURABLE', 'PHYSICAL CURABLE', 'DIGITAL_CURABLE', 'DIGITAL CURABLE', 'EMAIL_CURABLE', 'EMAIL CURABLE', 'PHYSICAL_CURABLE_OPERATOR', 'PHYSICAL CURABLE OPERATOR', 'DIGITAL_CURABLE_OPERATOR', 'DIGITAL CURABLE OPERATOR', 'EMAIL_CURABLE_OPERATOR', 'EMAIL CURABLE OPERATOR'), appCtrl.listApplications);
router.post('/applications/:id/claim-request', roleCheck('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE_SALES_EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE_SALES_OPERATOR', 'ADMINISTRATIVE SALES OPERATOR'), insuranceAccessGuard, appCtrl.claimApplicationRequest);
router.put('/applications/:id/claim-request', roleCheck('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE_SALES_EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE_SALES_OPERATOR', 'ADMINISTRATIVE SALES OPERATOR'), insuranceAccessGuard, appCtrl.claimApplicationRequest);
router.patch('/applications/:id/claim-request', roleCheck('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE_SALES_EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE_SALES_OPERATOR', 'ADMINISTRATIVE SALES OPERATOR'), insuranceAccessGuard, appCtrl.claimApplicationRequest);
router.post('/applications/:id/assign-sales-executive', roleCheck('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE_SALES_EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE_SALES_OPERATOR', 'ADMINISTRATIVE SALES OPERATOR'), insuranceAccessGuard, appCtrl.assignApplicationToSalesExecutive);
router.get('/assignable-employees', roleCheck('ADMIN', 'SUPER_ADMIN', 'EMPLOYEE', 'ADMINISTRATIVE_OPERATOR', 'ADMINISTRATIVE OPERATOR', 'ADMINISTRATIVE_SALES_EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE_SALES_OPERATOR', 'ADMINISTRATIVE SALES OPERATOR'), appCtrl.getAssignableEmployees);

// ── POST /admin/applications/bulk-upload-hdfc (HDFC Bank MIS Excel/CSV upload) ──
router.post('/applications/bulk-upload-hdfc',
  hdfcMisUploadGuard,
  hdfcMisUpload.single('file'),
  bulkUploadHdfcMis
);

// ── POST /admin/applications/bulk-upload (update applications by Application ID) ──
// mode=preview (default) returns old → new per field without saving; mode=apply saves.
router.post('/applications/bulk-upload',
  hdfcMisUploadGuard,
  hdfcMisUpload.single('file'),
  bulkUploadApplications
);

// ── GET /admin/applications/bulk-uploads[/:id] (audit log of the bulk uploads) ──
router.get('/applications/bulk-uploads', hdfcMisUploadGuard, listBulkUploads);
router.get('/applications/bulk-uploads/:id', hdfcMisUploadGuard, getBulkUpload);

// ── POST /admin/commission-rule ──────────────────────────────────────────────
router.post('/commission-rule', roleCheck('SUPER_ADMIN'), commissionRules, validate, productCtrl.setCommission);
router.post('/commission-rules/bulk', roleCheck('SUPER_ADMIN'), productCtrl.bulkSetCommission);

// ── GET /admin/commission-rules ──────────────────────────────────────────────
router.get('/commission-rules', roleCheck('SUPER_ADMIN'), productCtrl.listCommissionRules);

// ── DELETE /admin/commission-rules/:id ─────────────────────────────────────────
router.delete('/commission-rules/:id', roleCheck('SUPER_ADMIN'), productCtrl.deleteCommissionRule);

// ── POST /admin/withdrawal/approve ───────────────────────────────────────────
router.post('/withdrawal/approve', roleCheck('ADMIN', 'SUPER_ADMIN'), denyAdministrativeOperator, logAdminAction('APPROVE_WITHDRAWAL'), walletCtrl.approveWithdrawalController);

// ── POST /admin/withdrawal/reject ────────────────────────────────────────────
router.post('/withdrawal/reject', roleCheck('ADMIN', 'SUPER_ADMIN'), denyAdministrativeOperator, logAdminAction('REJECT_WITHDRAWAL'), walletCtrl.rejectWithdrawalController);

// ── POST /admin/wallet/adjust ────────────────────────────────────────────────
router.post('/wallet/adjust', roleCheck('ADMIN', 'SUPER_ADMIN'), denyAdministrativeOperator, logAdminAction('ADJUST_WALLET'), walletCtrl.adminAdjustWalletController);

// ── Bulk SMS Sub-Router Compatibility ────────────────────────────────────────
const bulkSmsRoute = require('../bulk-sms/bulk-sms.routes.js');
router.use('/bulk-sms', bulkSmsRoute);

module.exports = router;
