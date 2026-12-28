const { query } = require('../../config/database');
const { requireValidIdentity } = require('../verification/identity-check.service.js');
const ctrl = require('./controller.js');

/**
 * Checks the PAN, bank account and GST number of a new partner. Each check is paid for, so it is only made for someone who
 * proved their email with an OTP and whose registration is not going to be refused as a duplicate.
 */
const checkRegistrationIdentity = requireValidIdentity(async ({ body }) => {
  const email = String(body.email || '').trim();
  const pan = String(body.pan || body.pan_number || '').trim().toUpperCase();
  if (!ctrl.isValidEmailProof(body.email_proof, email)) return null;
  const { rows } = await query(
    `SELECT 1 FROM users WHERE LOWER(email) = LOWER($1) OR mobile = $2
     UNION ALL SELECT 1 FROM partner_profiles WHERE pan_number = NULLIF($3, '') LIMIT 1`,
    [email, String(body.mobile || '').trim(), pan]
  );
  if (rows.length) return null;
  return { pan, account: body.account_number, ifsc: body.ifsc_code, holder: body.account_holder_name, gst: body.gst_number };
});

module.exports = { checkRegistrationIdentity };
