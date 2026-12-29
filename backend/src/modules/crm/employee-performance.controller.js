/**
 * Employee Dashboard → Monthly Performance.
 *
 * GET /api/v1/applications/my-performance?range=month&month=YYYY-MM
 * GET /api/v1/applications/my-performance?range=today
 * Optional &bank_id=<uuid> (bank = COALESCE(products.bank_id, applications.bank_id)) limits
 * every count, table and the trend to that bank. `banks` lists every active bank (plus any
 * bank in the period's applications); `bank_wise` covers the employee's applications for the
 * whole period, ignoring the bank filter, so banks can be compared.
 * When the selected bank is Axis Bank, `axis_breakdown` adds six sections from the Axis dump
 * and each application carries its row in every section (`axis`) for the drill-down.
 * For SBI, `sbi_breakdown` and `sbi` do the same: promo code and application status come from
 * the SBI dump; soft approval, VKYC and dispatch come from the application / remark forms.
 *
 * Read-only. Counts the logged-in employee's applications for one IST month or for
 * today (IST), using the bank dump values first and the internal status only when
 * the dump has no decision. Every application lands in exactly one status group,
 * so Approved + Pending + Rejected = Total, and the top cards and the Final Status
 * card read the same per-row group.
 *
 * Month: an approved application belongs to the month (day, hour) it was approved in, with the same date as the
 * incentive calculation, so a card created in November and approved in December is in December's Approved card and
 * target. Every other application belongs to the month it was created in. No application is in two months.
 *
 * Bank dump uploads (crm/bulk-application-upload.controller.js) do not create rows:
 * they update the matched application's own columns. So a manually punched
 * application and its later dump values are one row, never counted twice:
 *   HDFC  FINAL_DECISION → final_status, IPA_STATUS → ipa_stage, VKYC_STATUS → vkyc_stage,
 *         KYC Status → kyc_status, DECLINE_CODE → decline_code
 *   SBI   APPLICATION_STATUS → bank_application_status ("APPL File Generated" = approved, also sets
 *         final_status = 'approve'; "Final Decline" also sets final_status = 'Decline')
 *   Axis  FINAL STATUS → bank_final_status and final_status (approve / decline / in process),
 *         IPA STATUS → ipa_stage, VKYC STATUS → vkyc_stage
 *
 * Nothing here writes data, and listApplications, the dump upload/export and the
 * incentive calculation are not used or changed.
 */
const { query } = require('../../config/database');
const { success, error } = require('../../utils/response/response');
const logger = require('../../config/logger');
const { SBI_BANK_ID } = require('../../utils/helpers/sbiDump');
const { isGoLiveMonth } = require('../../utils/helpers/designationIncentiveCalc');
const { INCENTIVE_MONTH_TS_SQL } = require('../../utils/helpers/employeeIncentiveRules');

const IST = 'Asia/Kolkata';
const MAX_LIST_ROWS = 2000;

// Lower-cased, "_" / "-" / repeated spaces → one space, trimmed; placeholders become NULL.
const meaningful = (expr) => `(CASE
    WHEN LOWER(TRIM(REGEXP_REPLACE(COALESCE(${expr}, ''), '[_\\s-]+', ' ', 'g'))) IN ('', 'none', 'na', 'n/a', 'null', 'nil') THEN NULL
    ELSE LOWER(TRIM(REGEXP_REPLACE(COALESCE(${expr}, ''), '[_\\s-]+', ' ', 'g')))
  END)`;

// SBI APPLICATION_STATUS "APPL File Generated" = approved by the bank, also while the form still says
// in process; an explicit decline in either final_status wins. Only the SBI dump writes this column.
const SBI_APPROVED_SQL = `(COALESCE(${meaningful("r.j->>'bank_application_status'")}, '') = 'appl file generated'
    AND CONCAT_WS(' | ', ${meaningful("r.j->>'final_status'")}, ${meaningful("r.pj->>'final_status'")}) !~ '(declin|reject|cancel|not approv)')`;

// Text as entered (repeated spaces removed), NULL for blanks and placeholders.
const displayText = (expr) =>
  `(CASE WHEN ${meaningful(expr)} IS NOT NULL THEN TRIM(REGEXP_REPLACE(${expr}, '\\s+', ' ', 'g')) END)`;

// The decision text read with `read`, best source first: the bank's own dump text when it is a decision (SBI
// APPLICATION_STATUS, Axis FINAL STATUS), then applications.final_status (HDFC FINAL_DECISION, or the form), then the
// physical form's final_status, then any other Axis text such as "U/W". The status groups and the "Final Status"
// column use this one order, so a row is always listed under the status it shows.
// Values in the codebase: approve, approved, decline, declined, rejected, in process,
// details_submitted, disbursed, CARD_DELIVERED, None (placeholder).
const decisionSql = (read) => `COALESCE(
    CASE WHEN ${SBI_APPROVED_SQL} OR ${meaningful("r.j->>'bank_application_status'")} ~ '(declin|reject)'
      THEN ${read("r.j->>'bank_application_status'")} END,
    CASE WHEN ${meaningful("r.j->>'bank_final_status'")} ~ '(declin|reject|cancel|approv)'
      THEN ${read("r.j->>'bank_final_status'")} END,
    ${read("r.j->>'final_status'")},
    ${read("r.pj->>'final_status'")},
    ${read("r.j->>'bank_final_status'")}
  )`;

// Exactly what the bank dump says, decision or not: Axis FINAL STATUS, SBI APPLICATION_STATUS, HDFC FINAL_DECISION.
// HDFC has no column of its own: its dump writes final_status, which the Final form can also fill in.
const BANK_LIVE_STATUS_SQL = `COALESCE(
    ${displayText("r.j->>'bank_final_status'")},
    ${displayText("r.j->>'bank_application_status'")},
    CASE WHEN b.name ILIKE '%hdfc%' OR r.j->>'final_decision_date' IS NOT NULL THEN ${displayText("r.j->>'final_status'")} END
  )`;

// KYC: dump KYC Status, then the dump VKYC Status, then the Remark form's KYC stage.
// Values in the codebase: VKYC Pending / Complete / Completed / Success / Failed / Link Send / Expired,
// BIO Pending / Complete / Success / Failed / Link Send, ID-COM Pending / Success / Failed,
// Awaiting, KYC Link Not Working, Error Occured, Pending, Completed, Failed, Initiated, Exempted, approved.
const KYC_VALUE_SQL = `COALESCE(
    ${meaningful("r.j->>'kyc_status'")},
    ${meaningful("r.j->>'vkyc_stage'")},
    ${meaningful("r.j->>'vkyc_status'")},
    ${meaningful("r.j->>'kyc_stage'")},
    ${meaningful("r.pj->>'vkyc_stage'")},
    ${meaningful("r.pj->>'kyc_stage'")}
  )`;

// IPA: dump IPA Status (ipa_stage), then the physical form, then the older iqa_stage.
// Values in the codebase: In Progress, Approved, Declined, Referred, Pending, Approve, Decline,
// Error, IPA Failed, IPA Success, IPA Approved Cibil / Income / Decline, STAGE_3_APPROVED.
const IPA_VALUE_SQL = `COALESCE(
    ${meaningful("r.j->>'ipa_stage'")},
    ${meaningful("r.pj->>'ipa_stage'")},
    ${meaningful("r.j->>'iqa_stage'")},
    ${meaningful("r.pj->>'iqa_stage'")}
  )`;

// Status 'approved' + App File Generated = Yes
const FILE_APPROVED_SQL = `(LOWER(TRIM(COALESCE(a.status::text, ''))) = 'approved'
      AND LOWER(TRIM(COALESCE(r.j->>'app_file_generated', ''))) = 'yes')`;

// One group per application. Cancelled counts as rejected. An approved card with its App File counts for the incentive
// while the dump still says "in process", so it is approved here too; only a declined dump decision wins over it.
const FINAL_BUCKET_SQL = `(CASE
    WHEN v.dump_decision IS NOT NULL THEN
      CASE
        WHEN v.dump_decision ~ '(declin|reject|cancel|technical error|not approv)' THEN 'rejected'
        WHEN v.dump_decision ~ '(approv|sanction|disburs|card delivered|^appl file generated$)' OR ${FILE_APPROVED_SQL} THEN 'approved'
        ELSE 'pending'
      END
    WHEN v.internal_status ~ '(cancel|declin|reject|technical error)' THEN 'rejected'
    WHEN v.internal_status IN ('approved', 'sanctioned', 'super admin approved', 'disbursed',
      'commission received', 'commission released', 'released', 'credited', 'paid') THEN 'approved'
    WHEN v.decline_code IS NOT NULL THEN 'rejected'
    ELSE 'pending'
  END)`;

const KYC_BUCKET_SQL = `(CASE
    WHEN v.kyc_value IS NULL THEN 'not_available'
    WHEN v.kyc_value ~ '(^| )not (approved|verified|done|completed?)' THEN 'pending'
    WHEN v.kyc_value ~ '(fail|expir|reject|declin)' THEN 'rejected'
    WHEN v.kyc_value ~ '(complete|success|approv|verified|exempt|done)' THEN 'approved'
    ELSE 'pending'
  END)`;

// Any IPA value containing decline / reject (e.g. "IPA Approved Decline") or fail is rejected,
// checked before the approval words; "IPA Approved Cibil / Income" stay approved.
const IPA_BUCKET_SQL = `(CASE
    WHEN v.ipa_value IS NULL THEN 'not_available'
    WHEN v.ipa_value ~ '(declin|reject|fail)' THEN 'rejected'
    WHEN v.ipa_value ~ '(^| )not approv' THEN 'pending'
    WHEN v.ipa_value ~ '(approv|success)' THEN 'approved'
    ELSE 'pending'
  END)`;

// SBI VKYC: the form's VKYC status (kyc_stage / vkyc_stage) first. applications.vkyc_status is
// 'pending' from creation, so it is read last and cannot hide a later value.
const SBI_VKYC_SQL = `COALESCE(
    ${meaningful("r.j->>'kyc_stage'")},
    ${meaningful("r.j->>'vkyc_stage'")},
    ${meaningful("r.pj->>'kyc_stage'")},
    ${meaningful("r.pj->>'vkyc_stage'")},
    ${meaningful("r.j->>'kyc_status'")},
    ${meaningful("r.j->>'vkyc_status'")}
  )`;

const PERFORMANCE_SQL = `
  SELECT
    a.id,
    COALESCE(NULLIF(a.app_number, ''), NULLIF(r.j->>'application_number', '')) AS app_number,
    COALESCE(NULLIF(l.customer_name, ''), NULLIF(c.full_name, ''), 'Customer') AS customer_name,
    p.name AS product_name,
    COALESCE(NULLIF(a.metadata->>'category', ''), p.category::text) AS category,
    COALESCE(p.sub_category, a.metadata->>'product_type') AS sub_category,
    COALESCE(p.bank_id, a.bank_id) AS bank_id,
    COALESCE(NULLIF(b.name, ''), NULLIF(a.metadata->>'bank_name', ''), NULLIF(a.metadata->>'bankName', '')) AS bank_name,
    a.status::text AS status,
    COALESCE(NULLIF(r.j->>'process_type', ''), NULLIF(r.j->>'source', ''), 'lead_punching') AS process_by,
    ${decisionSql(displayText)} AS final_decision,
    ${BANK_LIVE_STATUS_SQL} AS bank_live_status,
    a.created_at,
    TO_CHAR(t.counted_at AT TIME ZONE '${IST}', 'YYYY-MM-DD') AS ist_date,
    EXTRACT(HOUR FROM t.counted_at AT TIME ZONE '${IST}')::int AS ist_hour,
    f.final_bucket,
    ${KYC_BUCKET_SQL} AS kyc_bucket,
    ${IPA_BUCKET_SQL} AS ipa_bucket,
    -- Axis dump columns (same columns as utils/helpers/axisDump.js), used by axis_breakdown only
    ${meaningful("r.j->>'blaze_output'")} AS axis_blaze,
    COALESCE(${meaningful("r.j->>'vkyc_stage'")}, ${meaningful("r.j->>'vkyc_status'")}) AS axis_vkyc,
    ${meaningful("r.j->>'etcc_no'")} AS axis_etcc,
    ${displayText("r.j->>'card_type'")} AS axis_card_type,
    -- Used by sbi_breakdown only
    COALESCE(${displayText("r.j->>'soft_approval_status'")}, ${displayText("r.pj->>'soft_approval_status'")}) AS sbi_soft_approval,
    ${displayText("r.j->>'promo_code'")} AS sbi_promo_code,
    ${SBI_VKYC_SQL} AS sbi_vkyc,
    COALESCE(${meaningful("r.j->>'dispatch_status'")}, ${meaningful("r.pj->>'dispatch_status'")}) AS sbi_dispatch,
    ${displayText("r.j->>'bank_application_status'")} AS sbi_application_status,
    -- Status 'approved' + App File Generated = Yes, or approved with the file generated by the SBI dump
    (${FILE_APPROVED_SQL} OR ${SBI_APPROVED_SQL}) AS incentive_eligible,
    -- Months paid through salary: only status + App File, and never a card the bank declined
    ${FILE_APPROVED_SQL} AS incentive_eligible_strict
  FROM applications a
  LEFT JOIN LATERAL (
    SELECT d.* FROM physical_application_details d WHERE d.application_id = a.id LIMIT 1
  ) pad ON true
  LEFT JOIN leads l ON l.id = a.lead_id
  LEFT JOIN customers c ON c.id = a.customer_id
  LEFT JOIN products p ON p.id = a.product_id
  LEFT JOIN banks b ON b.id = COALESCE(p.bank_id, a.bank_id)
  CROSS JOIN LATERAL (SELECT to_jsonb(a) AS j, to_jsonb(pad) AS pj) r
  CROSS JOIN LATERAL (
    SELECT
      ${decisionSql(meaningful)} AS dump_decision,
      ${KYC_VALUE_SQL} AS kyc_value,
      ${IPA_VALUE_SQL} AS ipa_value,
      ${meaningful('a.status::text')} AS internal_status,
      ${meaningful("COALESCE(NULLIF(r.j->>'decline_code', ''), r.pj->>'decline_code')")} AS decline_code
  ) v
  CROSS JOIN LATERAL (SELECT ${FINAL_BUCKET_SQL} AS final_bucket) f
  CROSS JOIN LATERAL (
    SELECT CASE WHEN f.final_bucket = 'approved' THEN ${INCENTIVE_MONTH_TS_SQL.replace(/\bapp\./g, 'a.')} ELSE a.created_at END AS counted_at
  ) t
  WHERE (
      a.submitted_by = $1::uuid
      OR a.employee_id IN (SELECT e.id FROM employees e WHERE e.user_id = $1::uuid)
      OR ($2::uuid IS NOT NULL AND a.partner_id = $2::uuid AND a.submitted_by IS NULL)
    )
    AND t.counted_at >= ($3::date)::timestamp AT TIME ZONE '${IST}'
    AND t.counted_at < (($4::date) + 1)::timestamp AT TIME ZONE '${IST}'
  ORDER BY t.counted_at DESC
`;

const normalize = (value) =>
  String(value || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

// Same product rules the dashboard used before, with "other" for anything unmatched.
const productBucket = (row) => {
  const category = normalize(row.category);
  const subCategory = normalize(row.sub_category);
  const productName = normalize(row.product_name);
  const productText = `${category} ${subCategory} ${productName}`;

  if (productText.includes('insurance')) return 'insurance';
  if (subCategory === 'eoc' || category === 'smart emi' || productText.includes('smart emi') || productText.includes('emi on credit card')) {
    return 'smart_emi';
  }
  if (
    ['loc', 'loan on card', 'loan on credit card'].includes(subCategory) ||
    productText.includes('loan on card') ||
    productText.includes('loan on credit card') ||
    (category === 'loc eoc' && ['loan', 'insta loan', 'instant loan', 'jumbo loan', 'encash', 'dial a draft'].some((v) => productName.includes(v)))
  ) {
    return 'loan_on_credit_card';
  }
  if (category === 'loc eoc' || category === 'loc' || category === 'eoc') return 'other';
  if (category.includes('loan') || subCategory.includes('loan') || productName.includes('loan')) return 'loans';
  if (
    category.includes('credit card') ||
    ['creditcard', 'cards', 'card', 'co branded card', 'fd card'].includes(category) ||
    subCategory.includes('credit card') ||
    productName.includes('credit card')
  ) {
    return 'credit_cards';
  }
  return 'other';
};

// process_type values in the codebase: lead_punching, partner_punch, linked_share, link_sharing,
// direct_link, direct_bank, customer_sell, physical_process, co_browsing, partner_cell.
// When process_type is empty, applications.source: partner_portal, share_link, bank_redirect, physical.
const processBucket = (row) => {
  const process = normalize(row.process_by);
  if (process.includes('physical')) return 'physical';
  if (process === 'direct' || process.includes('direct bank') || process === 'customer sell' || process === 'bank redirect') {
    return 'direct_bank';
  }
  if (process.includes('share') || process.includes('link')) return 'linked_share';
  if (process.includes('punch') || process.includes('lead') || process === 'partner portal') return 'lead_punching';
  return 'other';
};

// "Final Status" of a row: the decision, or the internal status while there is none.
const finalStatusText = (row) => {
  // Approved by status and App File while the dump still has an older text such as "In Process"
  if (row.final_bucket === 'approved' && row.final_decision && !/approv|sanction|disburs|card delivered|appl file generated/.test(normalize(row.final_decision))) return 'Approved';
  if (row.final_decision) return row.final_decision;
  const status = normalize(row.status);
  // Only a decline code is stored: counted as rejected
  if (row.final_bucket === 'rejected' && !/cancel|declin|reject|technical error/.test(status)) return 'Declined';
  return status.replace(/\b[a-z]/g, (letter) => letter.toUpperCase()) || null;
};

const istToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const resolveRange = (req) => {
  const range = String(req.query.range || 'month').toLowerCase();
  if (range === 'today') {
    const today = istToday();
    return { range: 'today', fromDate: today, toDate: today };
  }
  if (range !== 'month') return { invalid: 'range must be "month" or "today".' };

  const month = String(req.query.month || istToday().slice(0, 7));
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { invalid: 'month must be in YYYY-MM format.' };
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { range: 'month', month, fromDate: `${month}-01`, toDate: `${month}-${String(lastDay).padStart(2, '0')}` };
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Optional ?bank_id=<uuid>: '' / 'all' mean every bank.
const resolveBankFilter = (req) => {
  const raw = String(req.query.bank_id || '').trim();
  if (!raw || raw.toLowerCase() === 'all') return { bankId: null };
  if (!UUID_RE.test(raw)) return { invalid: 'bank_id must be a bank UUID.' };
  return { bankId: raw.toLowerCase() };
};

// Bank-wise totals over every application of the period (never bank-filtered), so the
// employee can compare banks. Applications without a resolvable bank form one "No bank" row.
const buildBankWise = (rows) => {
  const byBank = new Map();
  rows.forEach((row) => {
    const bankId = row.bank_id ? String(row.bank_id).toLowerCase() : null;
    const key = bankId || 'none';
    if (!byBank.has(key)) {
      byBank.set(key, {
        bank_id: bankId,
        bank_name: bankId ? (row.bank_name || 'Unknown bank') : 'No bank',
        total: 0, approved: 0, pending: 0, rejected: 0
      });
    }
    const entry = byBank.get(key);
    entry.total += 1;
    if (entry[row.final_bucket] !== undefined) entry[row.final_bucket] += 1;
  });
  return Array.from(byBank.values()).sort((x, y) =>
    (y.total - x.total) || String(x.bank_name).localeCompare(String(y.bank_name)));
};

// Order of the bank pills and dropdown: HDFC (HDFC Bank, then co-brands), SBI, Axis, ICICI,
// IndusInd, then every other bank by name.
const BANK_ORDER = [/^hdfc( bank)?( ltd\.?| limited)?$/i, /hdfc/i, /\bsbi\b|state bank of india/i, /\baxis\b/i, /\bicici\b/i, /indus\s*ind/i];
const bankRank = (name) => {
  const rank = BANK_ORDER.findIndex((pattern) => pattern.test(String(name || '').trim()));
  return rank === -1 ? BANK_ORDER.length : rank;
};
const compareBanks = (x, y) =>
  (bankRank(x.name) - bankRank(y.name)) || String(x.name).localeCompare(String(y.name));

// Same rule as axisBankConditionSql: short code AXIS, or a name containing "axis".
const isAxisBank = (bank) =>
  String(bank?.short_code || '').toLowerCase() === 'axis' || /axis/i.test(String(bank?.name || ''));

// Same rule as sbiBankConditionSql: the SBI bank id, or an SBI / State Bank name that is not
// another SBI company (SBI Life, SBI General, ...).
const isSbiBank = (bank) =>
  String(bank?.id || '').toLowerCase() === SBI_BANK_ID
  || (/sbi|state bank/i.test(String(bank?.name || '')) && !/life|general|insurance|mutual|securities|caps/i.test(String(bank.name)));

// Rows of a section with fixed values; `optional` rows are left out when they are empty
const countFixedRows = (items, keys) => items
  .map(({ optional, ...item }) => ({ optional, ...item, count: keys.filter((key) => key === item.key).length }))
  .filter((item) => item.count > 0 || !item.optional)
  .map(({ optional: _optional, ...item }) => item);

// Rows of a section listing every distinct value ({ key, label }), largest first
const countDistinctRows = (values) => {
  const rows = new Map();
  values.forEach(({ key, label }) => {
    if (!rows.has(key)) rows.set(key, { key, label, count: 0 });
    rows.get(key).count += 1;
  });
  return Array.from(rows.values()).sort((x, y) => (y.count - x.count) || x.label.localeCompare(y.label));
};

// Axis sections. Rows marked `optional` are returned only when they have applications, so
// every section adds up to the total.
const AXIS_SECTIONS = {
  ipa_status: [
    { key: 'approved', label: 'APPROVED' },
    { key: 'decline', label: 'DECLINE' },
    { key: 'pending', label: 'PENDING' }
  ],
  blaze_output: [
    { key: 'accept', label: 'ACCEPT' },
    { key: 'refer with fi', label: 'REFER WITH FI' },
    { key: 'stpi', label: 'STPI' },
    { key: 'stpk', label: 'STPK' },
    { key: 'stpt', label: 'STPT' },
    { key: 'other', label: 'Other / Blank', optional: true }
  ],
  final_status: [
    { key: 'approve', label: 'APPROVE' },
    { key: 'decline', label: 'DECLINE' },
    { key: 'pending', label: 'Pending / In Process', optional: true }
  ],
  vkyc_status: [
    { key: 'hard reject', label: 'HARD REJECT' },
    { key: 'hard accept', label: 'HARD ACCEPT' },
    { key: 'pending', label: 'PENDING' },
    { key: 'other', label: 'Drop-off / Other', optional: true }
  ],
  etcc_number: [
    { key: 'ntb', label: 'NTB' },
    { key: 'etb', label: 'ETB' },
    { key: 'etcc', label: 'ETCC' },
    { key: 'other', label: 'Other / Blank', optional: true }
  ]
};
const AXIS_NO_CARD_TYPE = 'Not specified';

const knownOrOther = (section, value) =>
  (AXIS_SECTIONS[section].some((item) => item.key === value) ? value : 'other');

const axisVkycKey = (value) => {
  if (!value || value.includes('pending')) return 'pending';
  return knownOrOther('vkyc_status', value);
};

// The row of each section an Axis application belongs to. IPA and FINAL STATUS use the same
// groups as the rest of the dashboard, so FINAL STATUS always matches the KPI cards.
const axisTags = (row) => ({
  ipa_status: { approved: 'approved', rejected: 'decline' }[row.ipa_bucket] || 'pending',
  blaze_output: knownOrOther('blaze_output', row.axis_blaze),
  final_status: { approved: 'approve', rejected: 'decline' }[row.final_bucket] || 'pending',
  vkyc_status: axisVkycKey(row.axis_vkyc),
  etcc_number: knownOrOther('etcc_number', row.axis_etcc),
  card_type: String(row.axis_card_type || AXIS_NO_CARD_TYPE).toLowerCase()
});

const buildAxisBreakdown = (rows) => {
  const tags = rows.map(axisTags);
  const breakdown = {};
  Object.entries(AXIS_SECTIONS).forEach(([section, items]) => {
    breakdown[section] = countFixedRows(items, tags.map((tag) => tag[section]));
  });
  // Card types as written in the dump; the same name in different letter case is one type
  breakdown.card_type = countDistinctRows(rows.map((row, index) => ({
    key: tags[index].card_type, label: row.axis_card_type || AXIS_NO_CARD_TYPE
  })));
  return breakdown;
};

// SBI sections with fixed rows
const SBI_TOTAL_ROWS = [
  { key: 'all', label: 'Total SBI Applications' },
  { key: 'status:approved', label: 'Status: Approved' },
  { key: 'status:pending', label: 'Status: Pending' },
  { key: 'status:rejected', label: 'Status: Rejected' },
  { key: 'source:lead_punching', label: 'Source: Lead Punching', optional: true },
  { key: 'source:linked_share', label: 'Source: Linked Share', optional: true },
  { key: 'source:direct_bank', label: 'Source: Direct Bank', optional: true },
  { key: 'source:physical', label: 'Source: Physical', optional: true },
  { key: 'source:other', label: 'Source: Other', optional: true }
];
const SBI_VKYC_ROWS = [
  { key: 'pending', label: 'VKYC Pending', highlight: true },
  { key: 'completed', label: 'Verified / Completed' },
  { key: 'rejected', label: 'Rejected / Expired' }
];
const SBI_DISPATCH_ROWS = [
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'pending', label: 'Pending Dispatch / Not Dispatched' },
  { key: 'esign complete', label: 'E-Sign Complete', optional: true },
  { key: 'esign pending', label: 'E-Sign Pending', optional: true },
  { key: 'other', label: 'RTB Error / Returned / Other', optional: true }
];

// The forms spell some statuses differently; these are the same status
const SBI_STATUS_ALIASES = [
  { match: /^approved?$/, key: 'approved', label: 'Approved' },
  { match: /^(declined?|rejected)$/, key: 'declined', label: 'Declined' },
  { match: /^decline ?s5$/, key: 'decline s5', label: 'Decline S5' },
  { match: /^approval nsdp ci[vb]il based?$/, key: 'approval nsdp cibil base', label: 'Approval NSDP Cibil Base' },
  { match: /^(eqt|etq)$/, key: 'eqt', label: 'EQT' },
  { match: /^in process$/, key: 'in process', label: 'In Process' },
  { match: /^technical error$/, key: 'technical error', label: 'Technical Error' }
];
const sbiStatus = (value, blankLabel) => {
  const key = normalize(value);
  if (!key) return { key: 'blank', label: blankLabel };
  const alias = SBI_STATUS_ALIASES.find((item) => item.match.test(key));
  return alias ? { key: alias.key, label: alias.label } : { key, label: value };
};
const sbiSoftApproval = (row) =>
  sbiStatus(/^pending$/i.test(row.sbi_soft_approval || '') ? null : row.sbi_soft_approval, 'Pending / Not Updated');
// APPLICATION_STATUS from the dump; the form's final status only when the dump has none
const sbiApplicationStatus = (row) => {
  if (normalize(row.sbi_application_status) === 'appl file generated' && row.final_bucket === 'approved') {
    return { key: 'appl file generated:approved', label: 'APPL File Generated (Approved)' };
  }
  return sbiStatus(row.sbi_application_status || row.final_decision, 'Not Updated / Blank');
};
const sbiPromoCode = (row) => {
  const code = String(row.sbi_promo_code || '').toUpperCase();
  return code ? { key: `code:${code}`, label: code } : { key: 'blank', label: 'No Promo Code / Blank' };
};

const sbiVkycKey = (value) => {
  if (!value || /(^| )not (approved|verified|done|completed?)/.test(value)) return 'pending';
  if (/fail|expir|reject|declin/.test(value)) return 'rejected';
  return /complete|success|approv|verified|exempt|done/.test(value) ? 'completed' : 'pending';
};

const sbiDispatchKey = (value) => {
  if (!value) return 'pending';
  if (/^e ?sign/.test(value)) return /complete|done/.test(value) ? 'esign complete' : 'esign pending';
  if (/pending|hold|not (available|dispatched)/.test(value)) return 'pending';
  return /^(dispatch )?completed?$|^(digital|physical) dispatch$|^dispatched$|^delivered$|^in transit$/.test(value)
    ? 'dispatched' : 'other';
};

// The row(s) of each section an SBI application belongs to
const sbiTags = (row) => ({
  total_applications: ['all', `status:${row.final_bucket}`, `source:${processBucket(row)}`],
  soft_approval: sbiSoftApproval(row).key,
  promo_code: sbiPromoCode(row).key,
  vkyc_status: sbiVkycKey(row.sbi_vkyc),
  dispatch_status: sbiDispatchKey(row.sbi_dispatch),
  application_status: sbiApplicationStatus(row).key
});

const buildSbiBreakdown = (rows) => {
  const tags = rows.map(sbiTags);
  return {
    total_applications: countFixedRows(SBI_TOTAL_ROWS, tags.flatMap((tag) => tag.total_applications)),
    soft_approval: countDistinctRows(rows.map(sbiSoftApproval)),
    promo_code: countDistinctRows(rows.map(sbiPromoCode)),
    vkyc_status: countFixedRows(SBI_VKYC_ROWS, tags.map((tag) => tag.vkyc_status)),
    dispatch_status: countFixedRows(SBI_DISPATCH_ROWS, tags.map((tag) => tag.dispatch_status)),
    application_status: countDistinctRows(rows.map(sbiApplicationStatus))
  };
};

const getMyPerformance = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    if (!userId) return error(res, 'Not authenticated.', 401);

    const period = resolveRange(req);
    if (period.invalid) return error(res, period.invalid, 400);
    const bankFilter = resolveBankFilter(req);
    if (bankFilter.invalid) return error(res, bankFilter.invalid, 400);

    const { rows: [partner] } = await query('SELECT id FROM partner_profiles WHERE user_id = $1 LIMIT 1', [userId]);
    const { rows: periodRows } = await query(PERFORMANCE_SQL, [userId, partner?.id || null, period.fromDate, period.toDate]);

    // Dropdown: every active bank, plus any (possibly inactive) bank in the employee's
    // applications for the period, sorted by BANK_ORDER. Bank-wise: the employee's applications only.
    const bankWise = buildBankWise(periodRows);
    const { rows: activeBanks } = await query(
      `SELECT id, name, short_code FROM banks WHERE COALESCE(is_active, true) = true AND NULLIF(TRIM(name), '') IS NOT NULL`
    );
    const bankMap = new Map();
    activeBanks.forEach((b) => bankMap.set(String(b.id).toLowerCase(), { id: String(b.id).toLowerCase(), name: b.name }));
    bankWise
      .filter((b) => b.bank_id && !bankMap.has(b.bank_id))
      .forEach((b) => bankMap.set(b.bank_id, { id: b.bank_id, name: b.bank_name }));
    const banks = Array.from(bankMap.values()).sort(compareBanks);
    const isAxis = Boolean(bankFilter.bankId) && (
      isAxisBank(bankMap.get(bankFilter.bankId))
      || activeBanks.some((b) => String(b.id).toLowerCase() === bankFilter.bankId && isAxisBank(b))
    );
    const isSbi = Boolean(bankFilter.bankId) && isSbiBank(bankMap.get(bankFilter.bankId));
    const rows = bankFilter.bankId
      ? periodRows.filter((row) => row.bank_id && String(row.bank_id).toLowerCase() === bankFilter.bankId)
      : periodRows;

    const status = { approved: 0, pending: 0, rejected: 0 };
    const kyc = { approved: 0, pending: 0, rejected: 0, not_available: 0 };
    const ipa = { approved: 0, pending: 0, rejected: 0, not_available: 0 };
    const products = { credit_cards: 0, loan_on_credit_card: 0, loans: 0, smart_emi: 0, insurance: 0, other: 0 };
    const processes = { lead_punching: 0, linked_share: 0, direct_bank: 0, physical: 0, other: 0 };
    let incentiveEligible = 0;

    const daily = new Map();
    if (period.range === 'month') {
      const lastDay = Number(period.toDate.slice(-2));
      for (let day = 1; day <= lastDay; day += 1) daily.set(`${period.month}-${String(day).padStart(2, '0')}`, 0);
    }
    const hourly = Array.from({ length: 24 }, () => 0);

    const strictEligibility = isGoLiveMonth(period.fromDate);
    const applications = rows.map((row) => {
      if (strictEligibility) row.incentive_eligible = row.incentive_eligible_strict && row.final_bucket !== 'rejected';
      const product = productBucket(row);
      const process = processBucket(row);
      status[row.final_bucket] += 1;
      kyc[row.kyc_bucket] += 1;
      ipa[row.ipa_bucket] += 1;
      products[product] += 1;
      processes[process] += 1;
      if (row.incentive_eligible) incentiveEligible += 1;
      if (daily.has(row.ist_date)) daily.set(row.ist_date, daily.get(row.ist_date) + 1);
      if (row.ist_hour >= 0 && row.ist_hour < 24) hourly[row.ist_hour] += 1;

      return {
        id: row.id,
        app_number: row.app_number,
        customer_name: row.customer_name,
        product_name: row.product_name,
        bank_id: row.bank_id || null,
        bank_name: row.bank_name,
        status: row.status,
        final_decision: row.final_decision,
        bank_live_status: row.bank_live_status,
        final_status: finalStatusText(row),
        final_bucket: row.final_bucket,
        incentive_eligible: row.incentive_eligible,
        created_at: row.created_at,
        counted_on: row.ist_date, // approval day of an approved application, else the day it was created
        ...(isAxis ? { axis: axisTags(row) } : {}),
        ...(isSbi ? { sbi: sbiTags(row) } : {})
      };
    });

    return success(res, {
      range: period.range,
      month: period.month || null,
      from_date: period.fromDate,
      to_date: period.toDate,
      timezone: IST,
      bank_id: bankFilter.bankId,
      // Dropdown options: all active banks merged with banks in this period's applications.
      banks,
      // Per-bank Total / Approved / Pending / Rejected for the whole period (not bank-filtered).
      bank_wise: bankWise,
      total: rows.length,
      status,
      // Same per-row group as `status`; "rejected" is shown as "Declined" on this card.
      final_status: { approved: status.approved, declined: status.rejected, pending: status.pending },
      kyc,
      ipa,
      products,
      processes,
      incentive_eligible: incentiveEligible,
      // Axis Bank only, otherwise null
      axis_breakdown: isAxis ? buildAxisBreakdown(rows) : null,
      // SBI only, otherwise null
      sbi_breakdown: isSbi ? buildSbiBreakdown(rows) : null,
      daily: Array.from(daily, ([date, count]) => ({ date, count })),
      hourly: period.range === 'today' ? hourly.map((count, hour) => ({ hour, count })) : [],
      applications: applications.slice(0, MAX_LIST_ROWS),
      applications_truncated: applications.length > MAX_LIST_ROWS
    });
  } catch (err) {
    logger.error(`[my-performance] ${err.message}`);
    return next(err);
  }
};

module.exports = { getMyPerformance, productBucket, processBucket };
