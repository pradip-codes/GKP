const express = require('express');
const router = express.Router();
const client = require('./verification.client');
const { reviewPerson, isAadhaarVerified, confirmAadhaar, PEOPLE } = require('./identity-check.service');
const roleCheck = require('../../middleware/authorization/role.middleware.js');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware.js');
const requireSuperAdmin = require('../../middleware/authentication/requireSuperAdmin.middleware.js');
const { verificationLimiter, aadhaarOtpLimiter, verifyOtpLimiter } = require('../../middleware/rate-limit/rateLimit.middleware.js');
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

/**
 * Aadhaar by OTP, for the person it belongs to: a customer on the apply form (known by mobile), a partner registering
 * with a verified email, or someone signed in. Sets req.aadhaarOwner to what the result is tied to.
 */
const aadhaarOwner = (req, res, next) => {
  const customerMobile = String(req.body?.customer_mobile ?? '').replace(/\D/g, '').slice(-10);
  if (/^[6-9]\d{9}$/.test(customerMobile)) {
    req.aadhaarOwner = `mobile:${customerMobile}`;
    return next();
  }
  const { isValidEmailProof } = require('../auth/controller.js');
  if (req.body?.email_proof && isValidEmailProof(req.body.email_proof, req.body.email)) {
    req.aadhaarOwner = req.body.email;
    return next();
  }
  if (!req.headers.authorization) return error(res, 'Please verify your email with the OTP first', 409);
  return jwtAuth(req, res, (err) => {
    if (err) return next(err);
    req.aadhaarOwner = req.user.email || req.user.id;
    return next();
  });
};
const readAadhaar = (req, res, next) => {
  req.aadhaar = String(req.body?.aadhaar ?? '').replace(/[\s-]/g, '');
  return FORMATS.aadhaar[0].test(req.aadhaar) ? next() : error(res, FORMATS.aadhaar[1]);
};
const answer = (handler) => (req, res, next) => handler(req, res).catch((err) => (err.statusCode ? error(res, err.message, err.statusCode) : next(err)));

router.post('/aadhaar/otp', aadhaarOtpLimiter, readAadhaar, aadhaarOwner, answer(async (req, res) => {
  if (await isAadhaarVerified(req.aadhaar, req.aadhaarOwner)) return success(res, { verified: true });
  try {
    return success(res, await client.sendAadhaarOtp(req.aadhaar), 'OTP sent');
  } catch (err) {
    if (err.statusCode === 422) return error(res, 'The OTP could not be sent. Please check the Aadhaar number.', 422);
    throw err;
  }
}));
router.post('/aadhaar/verify', verifyOtpLimiter, readAadhaar, aadhaarOwner, answer(async (req, res) => {
  const [refId, otp] = [req.body.ref_id, req.body.otp].map((v) => String(v ?? '').trim());
  if (!FORMATS.ref_id[0].test(refId)) return error(res, FORMATS.ref_id[1]);
  if (!FORMATS.otp[0].test(otp)) return error(res, FORMATS.otp[1]);
  if (!await confirmAadhaar(req.aadhaar, req.aadhaarOwner, refId, otp)) return error(res, 'The OTP is not correct or has expired.', 422);
  return success(res, { verified: true }, 'Aadhaar verified');
}));

/** Document results of one partner, employee or application, for the people who review them. POST also makes missing checks. */
const reviewPersonHandler = (run) => async (req, res, next) => {
  try {
    if (!Object.hasOwn(PEOPLE, req.params.person)) return error(res, 'Not found', 404);
    const checks = await reviewPerson(req.params.person, req.params.id, { run });
    if (!checks) return error(res, 'Not found', 404);
    if (run) await logAction(req, 'IDENTITY_VERIFICATION', req.params.id, { type: req.params.person, result: checks.map((c) => `${c.kind}: ${c.status}`) });
    return success(res, checks);
  } catch (err) {
    next(err);
  }
};
const reviewers = roleCheck('SUPER_ADMIN', 'ADMIN');
router.get('/people/:person/:id', jwtAuth, reviewers, reviewPersonHandler(false));
router.post('/people/:person/:id', jwtAuth, reviewers, verificationLimiter, reviewPersonHandler(true));

router.post('/:type', jwtAuth, requireSuperAdmin, verificationLimiter, runCheck);

module.exports = router;
