const express = require('express');
const router = express.Router();
const client = require('./verification.client');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const requireSuperAdmin = require('../../middleware/authentication/requireSuperAdmin.middleware.js');
const { verificationLimiter } = require('../../middleware/rate-limit/rateLimit.middleware.js');
const { success, error } = require('../../utils/response/response');
const { logAction } = require('../admin/audit.service.js');

const FORMATS = {
  pan: [/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid PAN'],
  account_number: [/^[A-Z0-9]{6,20}$/, 'Enter a valid account number'],
  ifsc: [/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC'],
  holder: [/^[A-Z][A-Z .'-]{1,99}$/i, 'Enter the account holder name'],
  gstin: [/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/, 'Enter a valid GSTIN'],
  aadhaar: [/^[2-9]\d{11}$/, 'Enter a valid 12-digit Aadhaar number'],
  otp: [/^\d{4,8}$/, 'Enter the OTP'],
  ref_id: [/^[A-Z0-9-]{1,64}$/i, 'Request a new OTP'],
  licence: [/^[A-Z0-9]{8,20}$/, 'Enter a valid driving licence number'],
  birth_date: [/^\d{4}-\d{2}-\d{2}$/, 'Enter the date of birth'],
  request_no: [/^[A-Z0-9-]{1,64}$/i, 'Start the licence check again'],
};
const KEEP_CASE = ['ref_id', 'request_no', 'holder'];

// field order: the first field is the number that is masked in the audit log
const CHECKS = {
  pan: { fields: ['pan'], run: (v) => client.verifyPan(v.pan) },
  bank: { fields: ['account_number', 'ifsc', 'holder'], run: (v) => client.verifyBank(v.account_number, v.ifsc, v.holder) },
  'bank-penny-drop': {
    fields: ['account_number', 'ifsc', 'holder'], run: (v) => client.verifyBank(v.account_number, v.ifsc, v.holder, { pennyDrop: true }),
  },
  gst: { fields: ['gstin'], run: (v) => client.verifyGst(v.gstin) },
  'aadhaar-otp': { fields: ['aadhaar'], run: (v) => client.sendAadhaarOtp(v.aadhaar) },
  aadhaar: { fields: ['aadhaar', 'ref_id', 'otp'], run: (v) => client.verifyAadhaar(v.aadhaar, v.ref_id, v.otp) },
  'licence-request': { fields: ['licence', 'birth_date'], run: (v) => client.requestLicence(v.licence, v.birth_date) },
  licence: { fields: ['licence', 'birth_date', 'request_no'], run: (v) => client.verifyLicence(v.licence, v.birth_date, v.request_no) },
};

/** POST /verification/:type. The full number and the returned personal details are not stored. */
const runCheck = async (req, res, next) => {
  try {
    const check = Object.hasOwn(CHECKS, req.params.type) ? CHECKS[req.params.type] : null;
    if (!check) return error(res, 'Unknown verification type', 404);
    const values = {};
    for (const field of check.fields) {
      const raw = String(req.body?.[field] ?? '').trim();
      const value = KEEP_CASE.includes(field) || field === 'birth_date' ? raw : raw.replace(/[\s-]/g, '').toUpperCase();
      const [format, message] = FORMATS[field];
      if (!format.test(value)) return error(res, message);
      values[field] = value;
    }
    if (req.body.consent !== true) return error(res, "Confirm that you have the person's consent");

    const outcome = await check.run(values);
    await logAction(req, 'IDENTITY_VERIFICATION', null, {
      type: req.params.type, number: `XXXX${values[check.fields[0]].slice(-4)}`, consent: true,
      ...(outcome.verified === undefined ? {} : { verified: outcome.verified }),
    });
    return success(res, outcome);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

router.post('/:type', jwtAuth, requireSuperAdmin, verificationLimiter, runCheck);

module.exports = router;
