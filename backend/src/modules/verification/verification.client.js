const crypto = require('crypto');
const logger = require('../../config/logger');
const { send, isConfigured } = require('../recharge/rechargkit.client');

/**
 * RechargKit identity checks. Numbers are sent in a POST body, never in a URL, and are never logged.
 * Each function returns { verified, message, details }; an unclear reply throws, so it is never taken as a result.
 */
const TIMEOUT_MS = 45000;
// The documentation writes {{baseurl}} for PAN, Aadhaar and bank. The licence and GST pages use /validation.
const baseUrl = () => (process.env.RECHARGKIT_VERIFY_BASE_URL || 'https://verify.rechargkit.biz/validation').replace(/\/+$/, '');
const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode });
const NOT_ABOUT_THE_PERSON = /balance|token|unauthori[sz]ed|\bip\b|access denied|unavailable|\bdown\b|time[d ]*\s?out|technical|server error|something went wrong|not (activated|enabled|subscribed)/i;
const newRequestId = () => `GKV${crypto.randomBytes(10).toString('hex')}`;
const isTrue = (value) => String(value).toLowerCase() === 'true';
const text = (value) => (value && !/^(null?|na)$/i.test(String(value).trim()) ? String(value).trim() : '');

const call = async (path, body) => {
  if (!isConfigured()) throw fail('Verification is not available yet', 503);
  let reply;
  try {
    reply = await send('POST', path, { base: baseUrl(), body, timeout: TIMEOUT_MS });
  } catch (err) {
    logger.error(`RechargKit ${path}: ${err.cause?.code || err.name}`);
    throw fail('Verification could not be completed. Please try again.', 502);
  }
  const { httpStatus, data } = reply;
  logger.info(`RechargKit ${path}: HTTP ${httpStatus}, error ${data?.error}, status ${data?.status}`);
  if (httpStatus !== 200 || !data || data.error === undefined) {
    // The provider's own reason (for example an IP address or service that is not allowed), without account or ID numbers
    const reason = text(data?.msg || data?.message).replace(/\d{8,}/g, '#').slice(0, 200);
    logger.error(`RechargKit ${path} refused: HTTP ${httpStatus}, ${reason || 'no reason given'}`);
    throw fail('Verification is unavailable right now. Please try again.', 502);
  }
  const accepted = String(data.error) === '0' && Number(data.status) === 1;
  // Our own account problems with the provider and its outages are not a result for the person being checked
  if (!accepted && NOT_ABOUT_THE_PERSON.test(data.msg || '')) {
    logger.error(`RechargKit ${path}: ${data.msg}`);
    throw fail('Verification is unavailable right now. Please try again.', 502);
  }
  if (!accepted && Number(data.status) === 2) throw fail('The verification is still in progress. Please try again.', 409);
  return { accepted, message: text(data.msg).slice(0, 300), card: (Array.isArray(data.cardData) ? data.cardData[0] : data.cardData) || {} };
};

const result = ({ accepted, message }, verified, details) => (accepted && verified
  ? { verified: true, message, details }
  : { verified: false, message: accepted ? 'The details could not be verified' : message || 'The details could not be verified', details: {} });

const verifyPan = async (pan) => {
  const reply = await call('/verifyPANRequest', { pan_no: pan, partner_request_id: newRequestId() });
  return result(reply, isTrue(reply.card.valid), { name: text(reply.card.registered_name), type: text(reply.card.type) });
};

/**
 * Checks a bank account and returns the holder's name at the bank. pennyDrop deposits a small amount in the
 * account; without it the account is checked with no deposit. Both reply in the same format.
 */
const verifyBank = async (accountNumber, ifsc, holder, { pennyDrop = false } = {}) => {
  const reply = await call(pennyDrop ? '/penny-drop' : '/verifyBankRequest', {
    bank_account: accountNumber, ifsc_code: ifsc, ...(pennyDrop ? { payment_mode: 1 } : {}),
    benificiary_name: holder, partner_request_id: newRequestId(), // their spelling
  });
  const account = reply.card.response?.account_details;
  const old = reply.card.Data || {}; // the format of their earlier documentation
  const status = text(account?.account_status || reply.card.accountStatus).toUpperCase();
  // An answer without a status is not proof that the account is wrong
  if (reply.accepted && !status) throw fail('The bank gave no clear answer. Please try again.', 502);
  return result(reply, ['ACTIVE', 'VALID'].includes(status), {
    name: text(account?.beneficiary_name || old.nameAtBank), bank: text(account?.bank_name || old.bankName),
    branch: text(account?.branch_name || old.branch), city: text(old.city),
  });
};

const verifyGst = async (gstin) => {
  const reply = await call('/verifyGSTINRequest', { GSTIN: gstin, partner_request_id: newRequestId() });
  const { card } = reply;
  return result(reply, isTrue(card.valid), {
    name: text(card.trade_name_of_business || card.legal_name_of_business), status: text(card.gst_in_status), type: text(card.taxpayer_type),
    registered_on: text(card.date_of_registration), constitution: text(card.constitution_of_business), address: text(card.principal_place_address),
  });
};

const sendAadhaarOtp = async (aadhaar) => {
  const { accepted, message, card } = await call('/sendAadhaarOTP', { aadhaar_no: aadhaar });
  if (!accepted || !card.ref_id) throw fail(message || 'The OTP could not be sent', 422);
  return { ref_id: String(card.ref_id) };
};

// Their POST page shows the PAN address by mistake; the GET page gives this one
const verifyAadhaar = async (aadhaar, refId, otp) => {
  const reply = await call('/verifyAadhaarRequest', { ref_id: refId, otp, aadhaar_no: aadhaar, partner_request_id: newRequestId() });
  const { card } = reply;
  return result(reply, String(card.status).toUpperCase() === 'VALID',
    { name: text(card.name), date_of_birth: text(card.dob), gender: text(card.gender), state: text(card.split_address?.state) });
};

const requestLicence = async (licence, birthDate) => {
  const { accepted, message, card } = await call('/driverLicenseRequest', { license_no: licence, birth_date: birthDate });
  if (!accepted || !card.request_id) throw fail(message || 'The licence check could not be started', 422);
  return { request_no: String(card.request_id) };
};

const verifyLicence = async (licence, birthDate, requestNo) => {
  const reply = await call('/verifyLicenseRequest', {
    license_no: licence, birth_date: birthDate, partner_request_id: newRequestId(), request_no: requestNo,
  });
  if (reply.accepted && reply.card.status && reply.card.status !== 'completed') {
    throw fail('The licence check is still in progress. Please try again in a minute.', 409);
  }
  const licenceData = reply.card.result?.source_output || {};
  return result(reply, licenceData.status === 'id_found', {
    name: text(licenceData.name), status: text(licenceData.dl_status), issued_on: text(licenceData.date_of_issue),
    valid_until: text(licenceData.nt_validity_to), office: text(licenceData.issuing_rto_name), state: text(licenceData.state),
  });
};

const TITLES = ['MR', 'MRS', 'MS', 'MISS', 'DR', 'SHRI', 'SMT', 'KUMARI'];
/** Same person's name, allowing for titles, word order, initials and a missing middle name. */
const namesMatch = (a, b) => {
  const words = (name) => String(name || '').toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter((w) => w && !TITLES.includes(w));
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length);
  if (!short.length) return false;
  if (short.join('') === long.join('')) return true;
  if (short.length < 2 || !short.some((w) => w.length > 1 && long.includes(w))) return false;
  const left = [...long];
  return [...short].sort((x, y) => y.length - x.length).every((word) => {
    let at = left.indexOf(word);
    if (at < 0) at = left.findIndex((other) => (word.length === 1 || other.length === 1) && other[0] === word[0]);
    if (at < 0) return false;
    left.splice(at, 1);
    return true;
  });
};

module.exports = {
  isConfigured, verifyPan, verifyBank, verifyGst, sendAadhaarOtp, verifyAadhaar, requestLicence, verifyLicence, namesMatch,
};
