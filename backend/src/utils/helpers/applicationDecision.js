/**
 * What an application counts as: Approved, Rejected, Operational Verified, Pending Review or Cancelled.
 * One rule for every bank, for the list, its filter, the KPI cards, the badges and the WhatsApp reports,
 * once as SQL and once as JavaScript (test_application_decision.js keeps the two equal).
 *
 * The bank's decision counts first; applications.status counts only while the bank has not decided:
 *  - approved / sanctioned / disbursed / card delivered / APPL File Generated → Approved
 *  - declined / rejected / not approved                                       → Rejected
 *  - any other bank text (In Process, U/W, FI, Disbursement Pending, ...)     → Operational Verified
 *  - no decision → our own status: a manual approval or rejection counts, an application nobody has
 *    worked on is Pending Review, everything else is Operational Verified
 *
 * The decision is read in the same order as the incentive rules (employeeIncentiveRules.js). This file only
 * decides what is shown and counted: incentives and salaries keep their own rules.
 */

// ── Words ("_", "-" and repeated spaces count as one space, case is ignored) ──
const NO_DECISION_WORDS = ['', 'none', 'na', 'n/a', '#n/a', 'null', 'nil', 'undefined'];
// Our own workflow steps, which some forms saved in final_status. They are not a bank decision.
const WORKFLOW_WORDS = [
  'pending', 'new', 'draft', 'submitted', 'details submitted', 'bank form submitted', 'lead created', 'link sent',
  'operational verified', 'under review', 'verification', 'verification completed'
];
const NOT_A_DECISION = [...NO_DECISION_WORDS, ...WORKFLOW_WORDS];

// \b is written \y in PostgreSQL; everything else means the same in both
const CANCELLED = 'cancel';
const REJECTED = 'declin|reject|not approv|unapprov|disapprov';
const APPROVED = '\\bapproved?\\b|\\bsanction(ed)?\\b|\\bdisbursed\\b|^disbursement$|\\bcard delivered\\b|\\bappl? file generated\\b|^commission (received|released)$';
// "Approval pending", "IPA approved", "Disbursement Pending": the bank is still working on it
const NOT_FINAL = '\\b(pending|await(ed|ing)?|in ?process|in ?progress|on hold|not|pre|ipa|soft|in principle)\\b';

const APPROVED_STATUSES = ['approved', 'sanctioned', 'super_admin_approved', 'disbursed', 'commission_processing', 'commission_released', 'commission_received', 'released', 'credited', 'paid'];
const COMMISSION_STATUSES = ['commission_released', 'commission_received', 'released', 'credited', 'paid'];
const SUBMITTED_STATUSES = ['details_submitted', 'submitted', 'application_submitted', 'bank_form_submitted'];
const PENDING_STATUSES = [
  '', 'pending', 'lead_created', 'created', 'new', 'draft', 'initiated', 'link_sent', 'link_pending', 'confirmed',
  'application_started', 'application_number_received', ...SUBMITTED_STATUSES
];

// ── JavaScript ──
const normalize = (v) => String(v ?? '').toLowerCase().replace(/[_\s-]+/g, ' ').trim();
const word = (v) => { const t = normalize(v); return NOT_A_DECISION.includes(t) ? null : t; };
const matches = (text, pattern) => new RegExp(pattern).test(text);

/** 'approved' | 'rejected' | 'in_process' | 'cancelled' for one bank text, null when it is not a decision. */
const classifyDecision = (value) => {
  const text = word(value);
  if (text === null) return null;
  if (matches(text, CANCELLED)) return 'cancelled';
  if (matches(text, REJECTED)) return 'rejected';
  if (matches(text, APPROVED) && !matches(text, NOT_FINAL)) return 'approved';
  return 'in_process';
};

/** The bank's decision for an applications row and its physical_application_details row (or null). */
const getBankDecision = (app, form) => {
  const finals = [app?.final_status, form?.final_status];
  // SBI sent the application file: approved, unless somebody recorded a decline afterwards
  if (normalize(app?.bank_application_status) === 'appl file generated'
    && !finals.some((v) => ['rejected', 'cancelled'].includes(classifyDecision(v)))) return 'approved';
  const text = [...finals, app?.bank_final_status, app?.bank_application_status].find((v) => word(v) !== null);
  return classifyDecision(text);
};

/** Exact bucket: the five groups plus 'details_submitted' and 'commission_received', which belong to a group. */
const getStatusBucket = (decision, rawStatus) => {
  const status = String(rawStatus ?? '').trim().toLowerCase();
  if (status.startsWith('cancel') || decision === 'cancelled') return 'cancelled';
  if (decision === 'rejected') return 'rejected';
  if (decision === 'in_process') return 'operational_verified';
  if (decision === 'approved' || APPROVED_STATUSES.includes(status)) return COMMISSION_STATUSES.includes(status) ? 'commission_received' : 'approved';
  if (/declin|reject/.test(status)) return 'rejected';
  if (SUBMITTED_STATUSES.includes(status)) return 'details_submitted';
  return PENDING_STATUSES.includes(status) ? 'pending' : 'operational_verified';
};

// A paid commission is still an approved application, submitted details are still waiting for review
const GROUP_BUCKETS = { approved: ['approved', 'commission_received'], pending: ['pending', 'details_submitted'] };
const groupOfBucket = (bucket) => Object.keys(GROUP_BUCKETS).find((group) => GROUP_BUCKETS[group].includes(bucket)) || bucket;

/** The fields every screen shows: { bank_decision, status_bucket, status_group }. */
const describeApplicationStatus = (app, form) => {
  const decision = getBankDecision(app, form);
  const bucket = getStatusBucket(decision, app?.status);
  return { bank_decision: decision, status_bucket: bucket, status_group: groupOfBucket(bucket) };
};

const isApprovalStatus = (status) => APPROVED_STATUSES.includes(String(status ?? '').trim().toLowerCase());

const BANK_IN_PROCESS_MESSAGE = 'The bank decision is still In Process, so this application cannot be approved yet. '
  + 'When the bank has approved it, set the Final Decision to Approve in the Final form (or upload the new bank dump).';

// ── SQL ──
const list = (words) => `(${words.map((w) => `'${w}'`).join(', ')})`;
const regex = (pattern) => `'${pattern.replace(/\\b/g, '\\y')}'`;
const normalizeSQL = (expr) => `LOWER(TRIM(REGEXP_REPLACE(COALESCE(${expr}, ''), '[_\\s-]+', ' ', 'g')))`;
const wordSQL = (expr) => `(CASE WHEN ${normalizeSQL(expr)} IN ${list(NOT_A_DECISION)} THEN NULL ELSE ${normalizeSQL(expr)} END)`;

/**
 * Same as getBankDecision, from four SQL text expressions.
 * OFFSET 0 keeps the text in a subquery of its own, so PostgreSQL builds it once per row instead of once per use.
 */
const bankDecisionSQL = ({ final, form, axis, sbi }) => `(SELECT CASE
    WHEN d.t IS NULL THEN NULL
    WHEN d.t ~ ${regex(CANCELLED)} THEN 'cancelled'
    WHEN d.t ~ ${regex(REJECTED)} THEN 'rejected'
    WHEN d.t ~ ${regex(APPROVED)} AND d.t !~ ${regex(NOT_FINAL)} THEN 'approved'
    ELSE 'in_process'
  END FROM (SELECT COALESCE(
    CASE WHEN ${normalizeSQL(sbi)} = 'appl file generated'
      AND CONCAT_WS(' | ', ${normalizeSQL(final)}, ${normalizeSQL(form)}) !~ ${regex(`${CANCELLED}|${REJECTED}`)} THEN 'approved' END,
    ${wordSQL(final)}, ${wordSQL(form)}, ${wordSQL(axis)}, ${wordSQL(sbi)}
  ) AS t OFFSET 0) d)`;

/** Same as getStatusBucket. `decision` and `status` are SQL expressions; use plain columns, they are repeated. */
const statusBucketSQL = (decision, status) => {
  const st = `LOWER(TRIM(COALESCE(${status}, '')))`;
  return `(CASE
    WHEN ${st} LIKE 'cancel%' OR ${decision} = 'cancelled' THEN 'cancelled'
    WHEN ${decision} = 'rejected' THEN 'rejected'
    WHEN ${decision} = 'in_process' THEN 'operational_verified'
    WHEN ${decision} = 'approved' OR ${st} IN ${list(APPROVED_STATUSES)}
      THEN CASE WHEN ${st} IN ${list(COMMISSION_STATUSES)} THEN 'commission_received' ELSE 'approved' END
    WHEN ${st} ~ 'declin|reject' THEN 'rejected'
    WHEN ${st} IN ${list(SUBMITTED_STATUSES)} THEN 'details_submitted'
    WHEN ${st} IN ${list(PENDING_STATUSES)} THEN 'pending'
    ELSE 'operational_verified'
  END)`;
};

/** The bank decision of an applications row by its alias alone; the physical form is looked up. */
const applicationDecisionSQL = (alias) => bankDecisionSQL({
  final: `to_jsonb(${alias})->>'final_status'`,
  form: `(SELECT to_jsonb(form_row)->>'final_status' FROM physical_application_details form_row WHERE form_row.application_id = ${alias}.id LIMIT 1)`,
  axis: `to_jsonb(${alias})->>'bank_final_status'`,
  sbi: `to_jsonb(${alias})->>'bank_application_status'`
});

/** The bucket of an applications row by its alias alone. */
const applicationBucketSQL = (alias) => `(SELECT ${statusBucketSQL('b.decision', 'b.status')}
  FROM (SELECT ${applicationDecisionSQL(alias)} AS decision, to_jsonb(${alias})->>'status' AS status OFFSET 0) b)`;

/** App File Generated = Yes is saved on the application or its physical form. */
const appFileYesSQL = (alias) => `(LOWER(TRIM(COALESCE(to_jsonb(${alias})->>'app_file_generated', ''))) = 'yes'
  OR EXISTS (SELECT 1 FROM physical_application_details form_row WHERE form_row.application_id = ${alias}.id
    AND LOWER(TRIM(COALESCE(to_jsonb(form_row)->>'app_file_generated', ''))) = 'yes'))`;

/** What is stored now: { decision, isAppFileYes }. runQuery(sql, params) → pg result. */
const loadBankState = async (runQuery, app) => {
  if (!app?.id) return { decision: null, isAppFileYes: false };
  const { rows: [form] } = await runQuery(
    `SELECT to_jsonb(pad)->>'final_status' AS final_status, to_jsonb(pad)->>'app_file_generated' AS app_file_generated
     FROM physical_application_details pad WHERE pad.application_id = $1 LIMIT 1`, [app.id]
  );
  return { decision: getBankDecision(app, form), isAppFileYes: [app, form].some((r) => normalize(r?.app_file_generated) === 'yes') };
};
const loadBankDecision = async (runQuery, app) => (await loadBankState(runQuery, app)).decision;

module.exports = {
  APPROVED_STATUSES, COMMISSION_STATUSES, GROUP_BUCKETS, BANK_IN_PROCESS_MESSAGE,
  classifyDecision, getBankDecision, getStatusBucket, groupOfBucket, describeApplicationStatus, isApprovalStatus,
  bankDecisionSQL, statusBucketSQL, applicationDecisionSQL, applicationBucketSQL, appFileYesSQL, loadBankState, loadBankDecision
};
