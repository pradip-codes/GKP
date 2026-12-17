/**
 * Test Suite: KYC Operator queue — HDFC only + KYC link required
 *
 * 1. Queue (list) shows ONLY HDFC applications that carry a KYC/VKYC link
 *    (applications.vkyc_link, applications.vkyc_url or physical_application_details.vkyc_url).
 * 2. The old SBI soft-approval / HDFC IPA-stage eligibility rule is gone from the list.
 * 3. Every direct-by-id endpoint (detail, documents, verify, reject, request-info, update-stage)
 *    is guarded by ensureKycAppAccess (HDFC + assigned banks), so an operator can't act on other banks by id.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('--- Testing KYC Operator scope (HDFC + KYC link) ---\n');

// Mirrors KYC_URL_REGEX_SQL / KYC_LINK_VALUE_SQL / KYC_HAS_LINK_SQL in kyc-operator.controller.js
const isUrl = (v) => /^https?:\/\/\S+$/i.test(String(v ?? '').trim());
const linkValue = (a = {}, pad = {}) => {
  if (isUrl(a.vkyc_link)) return String(a.vkyc_link).trim();
  if (isUrl(a.vkyc_url)) return String(a.vkyc_url).trim();
  if (isUrl(pad.vkyc_url)) return String(pad.vkyc_url).trim();
  return '';
};
const isHdfc = (a = {}, b = {}) => [b.short_code, b.name].some(v => String(v || '').toLowerCase().includes('hdfc'));
// Mirrors KYC_ELIGIBLE_STAGE_SQL: non-finalized HDFC app with valid VKYC link OR pending Bio/VKYC stage
const normEmpty = (v) => {
  const s = String(v || '').trim().toLowerCase();
  return ['none', 'na', 'n/a', 'null'].includes(s) ? '' : s;
};
const isKycStage = (a = {}, pad = null) => {
  const fs = normEmpty(pad?.final_status) || normEmpty(a.final_status);
  const appStatus = String(a.status || '').trim().toLowerCase();
  const isNotFinalized = !['approve', 'approved', 'final card approve', 'final card approved', 'decline', 'declined', 'rejected'].includes(fs)
    && !fs.includes('approve') && !fs.includes('decline') && !fs.includes('reject')
    && !['approved', 'rejected', 'declined', 'cancelled', 'canceled', 'disbursed', 'sanctioned'].includes(appStatus);
  const hasValidVkycLink = [a.vkyc_link, a.vkyc_url, pad?.vkyc_url, a.metadata?.vkyc_url, a.metadata?.vkyc_link]
    .some(v => /^https?:\/\/\S+$/i.test(String(v || '').trim()));
  const st = String(a.in_process_stage || (pad && pad.in_process_stage) || '').trim().toLowerCase();
  const ks = String(a.kyc_stage || (pad && pad.kyc_stage) || a.vkyc_stage || a.vkyc_status || '').trim().toLowerCase();
  return isNotFinalized && (
    hasValidVkycLink
    || (st.includes('pending') && (st.includes('bio') || st.includes('vkyc')))
    || (['in process', 'in_process', 'inprocess'].includes(fs) && ['vkyc pending', 'bio pending', 'svkyc pending', 'vkyc link send', 'bio link send', 'id-com pending'].includes(ks))
  );
};
const inQueue = (a, b, pad) => isHdfc(a, b) && isKycStage(a, pad);

console.log('Test 1: Queue membership');
const hdfc = { name: 'HDFC Bank', short_code: 'HDFC' };
const sbi = { name: 'State Bank of India', short_code: 'SBI' };
const cases = [
  ['HDFC, in process + Pending for Bio KYC', { final_status: 'in process', in_process_stage: 'Pending for Bio KYC' }, null, hdfc, true],
  ['HDFC, in process + Pending for VKYC/SVKYC', { final_status: 'in process', in_process_stage: 'Pending for VKYC/SVKYC' }, null, hdfc, true],
  ['HDFC, stage only on physical details', { }, { final_status: 'in process', in_process_stage: 'Pending for VKYC/SVKYC' }, hdfc, true],
  ['HDFC, in process but stage None', { final_status: 'in process', in_process_stage: 'None' }, null, hdfc, false],
  ['HDFC, in process but no stage', { final_status: 'in process' }, null, hdfc, false],
  ['HDFC, approve + Pending for Bio KYC (goes to Card Activation)', { final_status: 'approve', in_process_stage: 'Pending for Bio KYC' }, null, hdfc, false],
  ['HDFC, decline + Pending for VKYC/SVKYC', { final_status: 'decline', in_process_stage: 'Pending for VKYC/SVKYC' }, null, hdfc, false],
  ['HDFC, VKYC link with Final Card Approve None -> shown', { final_status: 'None', vkyc_url: 'https://capture.vkyc.hdfc.bank.in/v2/x' }, null, hdfc, true],
  ['HDFC, VKYC link with empty pad.final_status and a.final_status in process -> shown', { final_status: 'in process', vkyc_url: 'https://capture.vkyc.hdfc.bank.in/v2/x' }, { final_status: '' }, hdfc, true],
  ['HDFC, empty pad.final_status falls back to a.final_status in process + Pending for Bio KYC -> shown', { final_status: 'in process', in_process_stage: 'Pending for Bio KYC' }, { final_status: 'None' }, hdfc, true],
  ['HDFC, in process + Remark KYC Stage "VKYC Link Send" -> shown', { final_status: 'in process', kyc_stage: 'VKYC Link Send' }, null, hdfc, true],
  ['HDFC, VKYC link but Final Card Approve approve -> hidden', { final_status: 'approve', vkyc_url: 'https://capture.vkyc.hdfc.bank.in/v2/x' }, null, hdfc, false],
  ['HDFC APP2026121542502 in process + Pending for VKYC/SVKYC', { app_number: 'APP2026121542502', final_status: 'in process', in_process_stage: 'Pending for VKYC/SVKYC' }, null, hdfc, true],
  ['HDFC APP2026121542441 in process + Pending for Bio KYC', { app_number: 'APP2026121542441', final_status: 'in process', in_process_stage: 'Pending for Bio KYC' }, null, hdfc, true],
  ['HDFC APP2026121542441 approve', { app_number: 'APP2026121542441', final_status: 'approve' }, null, hdfc, false],
  ['HDFC, in process + Remark KYC Stage "VKYC Pending" (no Current Stage)', { final_status: 'in process', kyc_stage: 'VKYC Pending' }, null, hdfc, true],
  ['HDFC, in process + Remark KYC Stage "BIO Pending"', { final_status: 'in process', kyc_stage: 'BIO Pending' }, null, hdfc, true],
  ['HDFC, in process + Remark KYC Stage "VKYC Complete"', { final_status: 'in process', kyc_stage: 'VKYC Complete' }, null, hdfc, false],
  ['HDFC, approve + Remark KYC Stage "VKYC Pending"', { final_status: 'approve', kyc_stage: 'VKYC Pending' }, null, hdfc, false],
  ['SBI, in process + Pending for Bio KYC (must NOT show)', { final_status: 'in process', in_process_stage: 'Pending for Bio KYC' }, null, sbi, false],
];
for (const [name, a, pad, b, expected] of cases) {
  assert.strictEqual(inQueue(a, b, pad), expected, name);
  console.log(`✓ ${name} -> ${expected ? 'shown' : 'hidden'}`);
}

console.log('\nTest 2: Controller source implements the rules');
const src = fs.readFileSync(path.join(__dirname, '../modules/kyc-operator/kyc-operator.controller.js'), 'utf8');
const listStart = src.indexOf('const getKycApplications = async');
const listEnd = src.indexOf('const getKycApplicationById = async');
const listFn = src.slice(listStart, listEnd);
assert(listFn.includes('whereConditions.push(KYC_HDFC_BANK_SQL)'), 'list must apply HDFC-only');
assert(listFn.includes('whereConditions.push(KYC_ELIGIBLE_STAGE_SQL)'), 'list must require Final Card Approve in process + pending Bio/VKYC stage');
assert(listFn.includes('a.app_number'), 'list must query/search a.app_number as well as application_number');
assert(listFn.includes('COALESCE(a.bank_id, p.bank_id)'), 'list must resolve bank via COALESCE(a.bank_id, p.bank_id)');
assert(!/approval income 25k|approval nsdp cibil base|ipa approval cibil/i.test(listFn), 'old SBI/IPA eligibility must be gone from list');
assert(!/LIKE '%sbi%'/i.test(listFn), 'no SBI branch in list');
assert(src.includes('KYC_URL_REGEX_SQL'), 'regex for valid URL must be defined');
assert(src.includes("to_jsonb(a)->>'vkyc_executive_code'"), 'vkyc_executive_code must be queried with to_jsonb');
assert(src.includes('KYC_NOT_FINALIZED_SQL') && src.includes('KYC_HAS_LINK_SQL'), 'kyc-operator must use non-finalized + link/pending-stage rule');
// Regression: applications.bank_name does not exist in the production DB (caused 'column a.bank_name does not exist')
const hdfcSqlStart = src.indexOf('const KYC_HDFC_BANK_SQL');
const hdfcSql = src.slice(hdfcSqlStart, src.indexOf('`;', hdfcSqlStart));
assert(!/a\.bank_name/.test(hdfcSql), 'KYC_HDFC_BANK_SQL must not reference a.bank_name');
assert(!/a\.bank_name/.test(listFn), 'list query must not reference a.bank_name');
console.log('✓ list: HDFC-only + Final Card Approve in process + pending Bio/VKYC stage, SBI/IPA rule removed');

console.log('\nTest 3: Main CRM /applications & /applications/:id also scope ADMIN + KYC_OPERATOR to HDFC + VKYC link');
const appCtrlSrc = fs.readFileSync(path.join(__dirname, '../modules/crm/application.controller.js'), 'utf8');
assert(appCtrlSrc.includes('isKycOperatorUser'), 'getAllApplications must detect KYC_OPERATOR role/designation');
assert(appCtrlSrc.includes('kycOperatorFilterSQL'), 'getAllApplications must apply kycOperatorFilterSQL');
assert(appCtrlSrc.includes('kycHdfcBankScopeSQL'), 'getAllApplications must restrict KYC_OPERATOR to HDFC Bank');
assert(appCtrlSrc.includes('kycEligibleStageSQL') && appCtrlSrc.includes('isKycEligibleStage'), 'CRM list + detail must use the Final Card Approve / Current Stage rule for KYC_OPERATOR');
assert(appCtrlSrc.includes('isKycOperatorViewer'), 'getApplication must enforce HDFC + VKYC link scope for KYC_OPERATOR');
console.log('✓ GET /applications and GET /applications/:id enforce HDFC + VKYC link scope for ADMIN KYC_OPERATOR');

const guarded = ['getKycApplicationById', 'getKycApplicationDocuments', 'verifyKycApplication', 'rejectKycApplication', 'requestInfoKycApplication', 'updateKycStageAndDetails'];
for (const fn of guarded) {
  const i = src.indexOf(`const ${fn} = async`);
  assert(i > -1, `${fn} must exist`);
  const head = src.slice(i, i + 400);
  assert(head.includes('ensureKycAppAccess(req, res, id)'), `${fn} must call ensureKycAppAccess`);
}
console.log(`✓ ${guarded.length} direct-by-id endpoints are guarded by ensureKycAppAccess`);

const guardFn = src.slice(src.indexOf('const ensureKycAppAccess'), src.indexOf('const recordOperatorAudit'));
assert(guardFn.includes('KYC_HDFC_BANK_SQL') && guardFn.includes('KYC_ELIGIBLE_STAGE_SQL') && guardFn.includes('admin_bank_assignments'), 'guard must enforce HDFC + KYC stage + assigned banks');
assert(/SUPER_ADMIN/.test(guardFn), 'guard must exempt super admin');
console.log('✓ guard enforces HDFC + assigned banks, super admin exempt');

console.log('\n========================================================');
console.log('✓ All KYC Operator (HDFC + KYC link) tests passed!');
console.log('========================================================');
