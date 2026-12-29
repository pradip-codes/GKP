const express = require('express');
const router = express.Router();
const { checkCustomerPan } = require('../verification/customer-identity.js');
const ctrl = require('./lead.controller.js');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const roleCheck = require('../../middleware/authorization/role.middleware.js');
const { requireApprovedPartner, requireApprovedPartnerOrAdmin } = require('../../middleware/authentication/auth.middleware.js');

// Require authentication for all lead endpoints
router.use(jwtAuth);

// Partner Share Tracking Leads (Super Admin only)
router.get('/partner-share-tracking', roleCheck('ADMIN', 'SUPER_ADMIN'), ctrl.listPartnerShareLeads);

// Core Lead Listing, Creation, & Bulk Actions
router.get('/', requireApprovedPartnerOrAdmin, ctrl.listLeads);
router.post('/', requireApprovedPartner, checkCustomerPan, ctrl.createLead);
router.post('/bulk-assign', roleCheck('ADMIN', 'SUPER_ADMIN'), ctrl.bulkAssignLeads);

// OTP & Lead-to-Application Conversion Endpoints
router.post('/:id/send-otp', requireApprovedPartnerOrAdmin, ctrl.requireLeadAccess, ctrl.sendLeadOtp);
router.post('/:id/verify-otp', requireApprovedPartnerOrAdmin, ctrl.requireLeadAccess, ctrl.verifyLeadOtp);

// 360 Lead Profile & Operations Details
router.get('/:id', requireApprovedPartnerOrAdmin, ctrl.requireLeadAccess, ctrl.get360LeadDetails);
router.patch('/:id', requireApprovedPartnerOrAdmin, ctrl.requireLeadAccess, ctrl.updateLead);
router.patch('/:id/process-type', roleCheck('ADMIN', 'SUPER_ADMIN'), ctrl.updateLeadProcessType);
router.patch('/:id/status', roleCheck('ADMIN', 'SUPER_ADMIN'), ctrl.updateLeadStatus);
router.post('/:id/application', requireApprovedPartnerOrAdmin, ctrl.requireLeadAccess, ctrl.convertLeadToApplication);

// Sub-resource Endpoints
router.post('/:id/document', requireApprovedPartnerOrAdmin, ctrl.requireLeadAccess, ctrl.addLeadDocument);
router.post('/:id/note', requireApprovedPartnerOrAdmin, ctrl.requireLeadAccess, ctrl.addLeadNote);
router.post('/:id/internal-note', roleCheck('ADMIN', 'SUPER_ADMIN'), (req, res, next) => { req.body.visibility = 'private'; ctrl.addLeadNote(req, res, next); });
router.post('/:id/assign', roleCheck('ADMIN', 'SUPER_ADMIN'), ctrl.assignLead);
router.post('/:id/bank-assign', roleCheck('ADMIN', 'SUPER_ADMIN'), ctrl.assignBankExecutive);
router.post('/:id/checklist', roleCheck('ADMIN', 'SUPER_ADMIN'), ctrl.updateLeadChecklist);
router.post('/:id/follow-ups', requireApprovedPartnerOrAdmin, ctrl.requireLeadAccess, ctrl.addLeadFollowUp);

module.exports = router;
