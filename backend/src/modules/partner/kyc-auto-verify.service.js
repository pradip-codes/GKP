const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { reviewPerson } = require('../verification/identity-check.service.js');

/**
 * Sets a partner's PAN and bank proof to approved or rejected from the RechargKit result.
 * Only a clear answer changes a status: no answer, or a name that is not the partner's, stays pending for a reviewer.
 * Only pending documents are changed, so a reviewer's decision is never replaced.
 */
const DOCS = { pan: 'pan', bank: 'cancelled_cheque' };
const LABELS = { pan: 'PAN', bank: 'Bank account', aadhaar: 'Aadhaar' };
const FAILED = {
  pan: 'This PAN could not be verified. Please check the number and save it again.',
  bank: 'This bank account could not be verified. Please check the account number and IFSC code and save them again.',
  aadhaar: 'Aadhaar verification failed. Please check the number and try again with a new OTP.',
};
const WAIT_MS = 8000;

const toResult = ({ kind, status }) => {
  const label = LABELS[kind];
  if (status === 'verified') return { status: 'approved', message: `${label} verified successfully.` };
  if (status === 'failed') return { status: 'rejected', message: FAILED[kind] };
  if (status === 'different_name') {
    return { status: 'pending', message: `The name on this ${label} is different from the name on your account. Our team will check it.` };
  }
  if (status === 'no_details') return { status: 'pending', message: `${label} details are incomplete.` };
  return { status: 'pending', message: `${label} saved. It could not be verified right now, so our team will check it.` };
};

/** Returns { pan, bank } results for the kinds asked for, or {} when nothing could be checked. */
const autoVerifyPartnerKyc = async (partnerId, kinds = ['pan', 'bank']) => {
  const results = {};
  try {
    // Read first: a result is saved only if these details are still the ones on file
    const { rows: [profile] } = await query('SELECT pan_number FROM partner_profiles WHERE id = $1', [partnerId]);
    if (!profile) return results;
    const { rows: [panDoc] } = await query(`SELECT doc_number FROM kyc_documents WHERE partner_id = $1 AND doc_type = 'pan'`, [partnerId]);
    const { rows: [bank] } = await query(
      `SELECT id, account_number, ifsc_code FROM partner_bank_details WHERE partner_id = $1 ORDER BY is_primary DESC NULLS LAST LIMIT 1`, [partnerId]
    );

    for (const check of await reviewPerson('partner', partnerId, { run: true, kinds, waitMs: WAIT_MS }) || []) {
      const { kind } = check;
      const result = toResult(check);
      // The PAN is unique per partner, so a PAN of another partner stays on the document only. It must not pass on the profile's PAN.
      if (kind === 'pan' && panDoc?.doc_number && panDoc.doc_number !== profile.pan_number) {
        results.pan = { status: 'pending', message: 'This PAN could not be linked to your account. Our team will check it.' };
        continue;
      }
      results[kind] = result;
      if (result.status === 'pending') continue;
      const approved = result.status === 'approved';

      if (kind === 'bank') {
        const { rowCount } = await query(
          `UPDATE partner_bank_details SET is_verified = $1, verification_status = $2, updated_at = NOW()
           WHERE id = $3 AND account_number = $4 AND ifsc_code = $5`,
          [approved, approved ? 'VERIFIED' : 'FAILED', bank?.id, bank?.account_number, bank?.ifsc_code]
        );
        if (!rowCount) { delete results.bank; continue; }
      }
      const { rowCount: changed } = await query(
        `UPDATE kyc_documents SET verified = $1, verification_status = $2, rejection_reason = $3, verified_by = NULL, verified_at = NOW()
         WHERE partner_id = $4 AND doc_type = $5 AND verification_status = 'pending'
           AND ($5 <> 'pan' OR doc_number IS NULL OR doc_number = $6)`,
        [approved, result.status, approved ? null : result.message, partnerId, DOCS[kind], profile.pan_number]
      );
      // A KYC already sent for review goes back to the partner; a draft has nothing to send back
      if (changed && !approved) {
        await query(
          `UPDATE partner_profiles SET kyc_status = 'rejected', rejection_reason = $1, kyc_rejection_reason = $1
           WHERE id = $2 AND kyc_status IN ('under_review', 'pending')`,
          [result.message, partnerId]
        );
      }
    }
  } catch (err) {
    logger.error(`Partner KYC auto verification not completed: ${err.message}`);
  }
  return results;
};

/** Aadhaar status from the OTP check of the number on the profile. An uploaded Aadhaar photo does not replace the OTP. */
const getAadhaarKyc = async (partnerId) => {
  const { rows: [profile] } = await query('SELECT aadhaar_number FROM partner_profiles WHERE id = $1', [partnerId]);
  const number = String(profile?.aadhaar_number || '').replace(/\D/g, '');
  const last4 = number.length === 12 ? number.slice(-4) : null;
  const [check] = await reviewPerson('partner', partnerId, { kinds: ['aadhaar'] }) || [];
  if (!check || ['no_details', 'not_checked'].includes(check.status)) return { status: 'missing', last4, message: null };
  const { status, message } = toResult(check);
  return { status, last4, message };
};

module.exports = { autoVerifyPartnerKyc, getAadhaarKyc, AADHAAR_FAILED: FAILED.aadhaar };
