const crypto = require('crypto');
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { error } = require('../../utils/response/response');
const { decrypt } = require('../../utils/helpers/crypto');
const client = require('./verification.client');

/**
 * Checks PAN, bank and GST details while someone registers or submits KYC. Only a clear "not valid" stops them.
 * If the provider is slow or down they continue, and the reviewer sees "Not checked".
 */
const WAIT_MS = 8000; // the partner app gives up on a request after 15 seconds
const FAILED_AGAIN_AFTER_MS = 60 * 60 * 1000; // a failed check is paid for again only after an hour
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const ACCOUNT = /^[A-Z0-9]{6,20}$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const GST = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/;
const clean = (value) => String(value ?? '').replace(/[\s-]/g, '').toUpperCase();

const hash = (kind, number) => crypto
  .createHmac('sha256', process.env.ENCRYPTION_KEY || 'oitstack-encryption-key-fallback').update(`${kind}:${number}`).digest('hex');

/** The checks that can be made with these details; badly formatted ones are left to the form's own validation. */
const checksFor = ({ pan, account, ifsc, holder, gst }) => {
  const [panNo, accountNo, ifscCode, gstNo] = [pan, account, ifsc, gst].map(clean);
  const checks = [];
  if (PAN.test(panNo)) checks.push({ kind: 'pan', key: hash('pan', panNo), run: () => client.verifyPan(panNo) });
  if (ACCOUNT.test(accountNo) && !/^0+$/.test(accountNo) && IFSC.test(ifscCode)) {
    checks.push({ kind: 'bank', key: hash('bank', `${accountNo}:${ifscCode}`), run: () => client.verifyBank(accountNo, ifscCode, String(holder || '').trim()) });
  }
  if (GST.test(gstNo)) checks.push({ kind: 'gst', key: hash('gst', gstNo), run: () => client.verifyGst(gstNo) });
  return checks;
};

// Aadhaar is tied to the person's email: an OTP given by one person proves nothing about another who types the same number
const aadhaarCheck = (aadhaar, owner) => ({ kind: 'aadhaar', key: hash('aadhaar', `${clean(aadhaar)}:${String(owner || '').trim().toLowerCase()}`) });

const saved = async (check) => (await query('SELECT * FROM identity_checks WHERE kind = $1 AND number_hash = $2', [check.kind, check.key])).rows[0];

const runCheck = async (check) => {
  const known = await saved(check);
  if (known && (known.verified || Date.now() - new Date(known.checked_at).getTime() < FAILED_AGAIN_AFTER_MS)) return known;
  return save(check, await check.run());
};

const save = async (check, { verified, message, details }) => {
  const { rows } = await query(
    `INSERT INTO identity_checks (kind, number_hash, verified, registered_name, message) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (kind, number_hash) DO UPDATE SET verified = EXCLUDED.verified, registered_name = EXCLUDED.registered_name,
       message = EXCLUDED.message, checked_at = NOW()
     RETURNING *`,
    [check.kind, check.key, verified, (details.name || '').slice(0, 200) || null, (message || '').slice(0, 300) || null]
  );
  return rows[0];
};

/** Runs the checks together. An unclear or late answer gives nothing for that check. */
const runChecks = async (details, waitMs = WAIT_MS) => {
  if (!client.isConfigured()) return [];
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(resolve, waitMs, null); });
  const results = await Promise.all(checksFor(details).map((check) => Promise.race([
    runCheck(check).catch((err) => { logger.warn(`Identity check (${check.kind}) not completed: ${err.message}`); return null; }), late,
  ])));
  clearTimeout(timer);
  return results.filter(Boolean);
};

const FAILURES = {
  pan: { field: 'pan', message: 'This PAN could not be verified. Please check the number.' },
  bank: { field: 'account_number', message: 'This bank account could not be verified. Please check the account number and IFSC code.' },
  gst: { field: 'gst_number', message: 'This GST number could not be verified. Please check the number.' },
};

/** Middleware: stops the request when a PAN or bank account is not valid. readDetails returns null to skip the checks. */
const requireValidIdentity = (readDetails) => async (req, res, next) => {
  try {
    const details = await readDetails(req);
    const errors = details ? (await runChecks(details)).filter((r) => !r.verified).map((r) => FAILURES[r.kind]) : [];
    if (errors.length) return error(res, errors.map((e) => e.message).join(' '), 400, errors);
  } catch (err) {
    logger.error(`Identity check skipped: ${err.message}`);
  }
  next();
};

const isAadhaarVerified = async (aadhaar, owner) => Boolean((await saved(aadhaarCheck(aadhaar, owner)))?.verified);

/** Checks the OTP and remembers a success. With keepFailure a failed check is remembered too, but never over a success. */
const confirmAadhaar = async (aadhaar, owner, refId, otp, { keepFailure = false } = {}) => {
  const outcome = await client.verifyAadhaar(clean(aadhaar), refId, otp);
  if (outcome.verified || (keepFailure && !await isAadhaarVerified(aadhaar, owner))) await save(aadhaarCheck(aadhaar, owner), outcome);
  return outcome.verified;
};

const PEOPLE = {
  partner: `SELECT pp.pan_number AS pan, b.account_number AS account, b.ifsc_code AS ifsc, b.account_holder_name AS holder,
      pp.gst_number AS gst, pp.aadhaar_number AS aadhaar, COALESCE(NULLIF(u.email, ''), u.id::text) AS owner,
      ARRAY[CONCAT_WS(' ', pp.first_name, pp.last_name), pp.company_name] AS names
    FROM partner_profiles pp
    LEFT JOIN users u ON u.id = pp.user_id
    LEFT JOIN LATERAL (SELECT * FROM partner_bank_details WHERE partner_id = pp.id ORDER BY is_primary DESC NULLS LAST LIMIT 1) b ON true
    WHERE pp.id::text = $1`,
  employee: `SELECT COALESCE(k.pan_number, j.pan_number) AS pan, COALESCE(k.bank_account_number, j.bank_account_number) AS account,
      COALESCE(k.ifsc_code, j.ifsc_code) AS ifsc, COALESCE(k.bank_account_holder_name, j.bank_account_holder_name, e.full_name) AS holder,
      COALESCE(k.aadhaar_number, j.aadhaar_number) AS aadhaar, COALESCE(NULLIF(u.email, ''), u.id::text) AS owner,
      ARRAY[e.full_name] AS names
    FROM employees e
    LEFT JOIN users u ON u.id = e.user_id
    LEFT JOIN employee_kyc k ON k.employee_id = e.id
    LEFT JOIN employee_joining_details j ON j.employee_id = e.id
    WHERE e.id::text = $1`,
  application: `SELECT COALESCE(NULLIF(d.pan_number, ''), c.pan_number) AS pan, c.aadhaar_number AS aadhaar,
      'mobile:' || RIGHT(REGEXP_REPLACE(c.mobile, '[^0-9]', '', 'g'), 10) AS owner, ARRAY[c.full_name, d.pan_name] AS names
    FROM applications a
    JOIN customers c ON c.id = a.customer_id
    LEFT JOIN physical_application_details d ON d.application_id = a.id
    WHERE a.id::text = $1`,
};

/** What a reviewer sees for one person, or null when there is no such person. With run, missing checks are made now. kinds limits it to some of them. */
const reviewPerson = async (type, id, { run = false, kinds: only, waitMs = 40000 } = {}) => {
  const { rows: [person] } = await query(PEOPLE[type], [id]);
  if (!person) return null;
  const wanted = (kind) => !only || only.includes(kind);
  const details = {
    ...person, account: wanted('bank') ? decrypt(person.account) : null,
    ...(wanted('pan') ? {} : { pan: null }), ...(wanted('gst') ? {} : { gst: null }),
  };
  if (run) await runChecks(details, waitMs);
  const checks = checksFor(details);
  if (/^\d{12}$/.test(clean(person.aadhaar))) checks.push(aadhaarCheck(person.aadhaar, person.owner));
  const kinds = type === 'application' ? ['pan', ...(person.aadhaar ? ['aadhaar'] : [])] : ['pan', 'aadhaar', 'bank', ...(person.gst ? ['gst'] : [])];
  return Promise.all(kinds.filter(wanted).map(async (kind) => {
    const check = checks.find((c) => c.kind === kind);
    if (!check) return { kind, status: 'no_details' };
    const found = await saved(check);
    if (!found) return { kind, status: 'not_checked' };
    const base = { kind, checked_at: found.checked_at };
    if (!found.verified) return { ...base, status: 'failed', message: found.message };
    const name = found.registered_name;
    const matches = person.names.some((n) => n && client.namesMatch(n, name));
    return { ...base, registered_name: name, status: !name ? 'no_name' : matches ? 'verified' : 'different_name' };
  }));
};

module.exports = { requireValidIdentity, reviewPerson, isAadhaarVerified, confirmAadhaar, PEOPLE };
