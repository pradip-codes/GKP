/**
 * Bulk Application Update (Excel / CSV) — Super Admin → Application Tracking.
 *
 * Each row is matched to an application by its Application ID (app_number /
 * application_number, or the internal UUID). For a matched row, every
 * recognised column with a value is written to the application; empty cells
 * (and the export placeholders NA / N/A / null / -) never change anything.
 *
 * Values are written to `applications` AND, when the application has one, to
 * its `physical_application_details` row — the same two places the Remark &
 * Stage Tracking and Final forms save to, and the same precedence the panels
 * read (physical details first), so the panels/exports show the new values.
 *
 * Two modes:
 *   mode=preview (default) — parses, matches and returns old → new per field; writes nothing.
 *   mode=apply             — performs the updates (one savepoint per row: a bad row never
 *                            blocks the others), writes the audit log entry in the same
 *                            transaction, and returns the same report.
 *
 * Deliberately NOT updatable from a file: identity data (customer name, mobile, PAN, email,
 * address), product/bank, status and money fields (status, approved / commission amounts) —
 * those drive commission and wallet flows that must go through their own screens.
 * One exception: an application approved here while the bank's decision is still In Process goes back to
 * operational_verified (utils/helpers/inProcessApprovals.js), unless App File is Yes or money was already paid.
 */
const { query, getClient } = require('../../config/database');
const { success, error } = require('../../utils/response/response');
const logger = require('../../config/logger');
const { parseCsv, parseWorkbook } = require('./hdfc-mis-upload.controller.js');
const { ensureBulkUploadAudit, recordBulkUpload } = require('./bulk-upload-audit.controller.js');
const { invalidateApplicationsCache } = require('../../services/applicationCache.service');
const { sbiBankConditionSql } = require('../../utils/helpers/sbiDump');
const { axisBankConditionSql } = require('../../utils/helpers/axisDump');
const { hdfcBankConditionSql } = require('../../utils/helpers/hdfcDump');
const { getBankDecision, isApprovalStatus } = require('../../utils/helpers/applicationDecision');
const { TARGET_STATUS, loadKeepReasons, moveBackInProcessApprovals } = require('../../utils/helpers/inProcessApprovals');
const { realDeclineCode } = require('../../constants/hdfcDeclineCodes');

const MAX_ROWS = 5000;
const MAX_REPORT_ROWS = 2000;
const STATUS_CHANGE_LABEL = 'Application Status (bank decision is In Process)';

/**
 * After a bulk / Bank Dump upload has been committed: recalculate the employee card
 * incentives (employee_incentive_transactions → Ledger / Wallet) of every updated
 * application, so they match the Monthly Incentive Report (Bank Dump decision approved
 * = approved card). Runs in the background after the response; every application in
 * its own transaction, every error only logged: the upload itself can never fail here.
 */
const scheduleIncentiveSync = (appIds, context = {}) => {
  const ids = [...new Set((appIds || []).filter(Boolean).map(String))];
  if (!ids.length) return;
  setImmediate(async () => {
    let synced = 0;
    let failed = 0;
    try {
      // Required here: application.controller.js is large and must not load at module start.
      const { syncEmployeeIncentiveLifecycle } = require('./application.controller');
      if (typeof syncEmployeeIncentiveLifecycle !== 'function') {
        logger.warn('[BULK APP UPLOAD] Incentive sync skipped: syncEmployeeIncentiveLifecycle not available');
        return;
      }
      for (const appId of ids) {
        let client = null;
        try {
          client = await getClient();
          await client.query('BEGIN');
          await syncEmployeeIncentiveLifecycle(client, appId);
          await client.query('COMMIT');
          synced++;
        } catch (syncErr) {
          failed++;
          if (client) await client.query('ROLLBACK').catch(() => {});
          logger.warn(`[BULK APP UPLOAD] Incentive sync failed for application ${appId}: ${syncErr.message}`);
        } finally {
          if (client) client.release();
        }
      }
    } catch (err) {
      logger.error('[BULK APP UPLOAD] Incentive sync error:', err.message);
    } finally {
      logger.info('[BULK APP UPLOAD] Incentive sync finished', { ...context, applications: ids.length, synced, failed });
    }
  });
};

const normalizeHeader = (h) => String(h || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

// Bank-wise export headers look like "HDFC Bank Final - Final Card Approve" or
// "SBI Remark - IQA Stage": keep only the field part.
const stripBankPrefix = (h) => {
  const m = String(h || '').match(/^.+\s(remark|final)\s-\s(.+)$/i);
  return m ? m[2] : String(h || '');
};

const EMPTY_TOKENS = new Set(['', 'na', 'n/a', 'null', 'undefined', '-', '--', 'nil']);
const cellValue = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return EMPTY_TOKENS.has(s.toLowerCase()) ? null : s;
};

// Columns that identify the application (matched against our Application ID)
const ID_HEADERS = ['applicationid', 'applicationno', 'applicationnumber', 'appid', 'appnumber', 'appno'];

// Updatable fields: export / form headers → database column(s)
const FIELDS = [
  { label: 'Bank Application Number', columns: ['bank_application_number'], headers: ['bankapplicationnumber', 'bankapplicationno', 'bankappno', 'bankappnumber'] },
  { label: 'Bank Ref / ARN Number', columns: ['bank_ref_number'], headers: ['bankrefnumber', 'bankrefno', 'arnno', 'arnnumber'] },
  { label: 'IPA Stage', columns: ['ipa_stage'], headers: ['ipastage'] },
  { label: 'IQA Stage', columns: ['iqa_stage'], headers: ['iqastage'] },
  { label: 'KYC Stage', columns: ['kyc_stage'], headers: ['kycstage'] },
  { label: 'VKYC Stage', columns: ['vkyc_stage'], headers: ['vkycstage'] },
  { label: 'VKYC Status', columns: ['vkyc_status'], headers: ['vkycstatus'] },
  { label: 'VKYC Link', columns: ['vkyc_url', 'vkyc_link'], headers: ['vkyclink', 'kyclink', 'vkycurl', 'capturelink'], type: 'url' },
  { label: 'VKYC Executive Code', columns: ['vkyc_executive_code'], headers: ['vkycexecutivecode'] },
  { label: 'APPCODE Status', columns: ['appcode_status'], headers: ['appcodestatus'] },
  { label: 'Soft Approval Status', columns: ['soft_approval_status'], headers: ['softapprovalstatus', 'softapprovalstage'] },
  { label: 'Dispatch Status', columns: ['dispatch_status'], headers: ['dispatchstatus', 'dispatchstage'] },
  { label: 'Bank Current Lead Status', columns: ['bank_current_lead_status'], headers: ['bankcurrentleadstatus'] },
  { label: 'Final Status / Final Card Approve', columns: ['final_status'], headers: ['finalstatus', 'finalstatusformbank', 'finalcardapprove', 'finalbankstage'] },
  { label: 'Card Approval Stage', columns: ['card_approval_stage'], headers: ['finalcardapproval', 'cardapproval', 'cardapprovalstage'] },
  { label: 'Card Activation Stage', columns: ['card_activation_stage'], headers: ['cardactivationstage'] },
  { label: 'Current Stage (In Process Stage)', columns: ['in_process_stage'], headers: ['currentstage', 'inprocessstage'] },
  { label: 'Digital Card Issued', columns: ['digital_card_issued'], headers: ['digitalcardissued', 'digitalcardissuedfinal'] },
  { label: 'App File Generated', columns: ['app_file_generated'], headers: ['appfilegenerated'] },
  { label: 'Calling Stage Remark', columns: ['calling_stage_remark'], headers: ['callingstageremark'] },
  { label: 'User Remark', columns: ['user_remark'], headers: ['userremark'] },
  { label: 'Bank Remark', columns: ['bank_remark'], headers: ['bankremark'] },
  { label: 'Backend Remark', columns: ['backend_remark'], headers: ['backendremark'] },
  { label: 'Decline Reason', columns: ['decline_reason'], headers: ['declinereason', 'rejectionreason'] },
  { label: 'Primary Decline Code', columns: ['primary_decline_code', 'decline_code'], headers: ['primarycode', 'primarydeclinecode', 'declinecode'] },
  { label: 'Secondary Decline Code', columns: ['secondary_decline_code'], headers: ['secondarycode', 'secondarydeclinecode'] },
  { label: 'Decline Description', columns: ['decline_description'], headers: ['declinedescription'] },
  { label: 'Curable Remark', columns: ['queryable_remark'], headers: ['curableremark', 'queryableremark', 'querableremark'] },
  { label: 'Curable Sales Remark', columns: ['queryable_sales_remark'], headers: ['curablesalesremark', 'queryablesalesremark'] },
  { label: 'Eligible Re-QD', columns: ['eligible_reqd'], headers: ['eligiblereqd', 'eligiblerqd'] },
  { label: 'Re-QD Date', columns: ['requery_date'], headers: ['reqddate', 'requerydate'], type: 'date' },
];

const HEADER_TO_FIELD = new Map();
FIELDS.forEach(f => f.headers.forEach(h => HEADER_TO_FIELD.set(h, f)));

// ── Bank application DUMP (detected by an APPLICATION_REFERENCE_NUMBER column) ──
// Each dump row is matched on bank_application_number OR bank_ref_number. Only
// the columns below are read; every other dump column is ignored. Empty cells
// never change the stored value. `tables` limits where a value is written
// (default: applications + physical_application_details where the column exists).
const DUMP_ID_HEADERS = ['applicationreferencenumber', 'applicationrefnumber', 'applicationrefno'];
const APP_ONLY = ['applications'];
const DUMP_FIELDS = [
  // The bank's creation time goes to submission_date: created_at stays the time the record was created here.
  { label: 'Creation Date Time', columns: ['submission_date'], headers: ['creationdatetime', 'creationdate'], type: 'datetime', tables: APP_ONLY },
  { label: 'Customer Type', columns: ['customer_type'], headers: ['customertype'], tables: APP_ONLY },
  { label: 'Customer Name', columns: ['customer_name'], headers: ['customername'] },
  { label: 'State', columns: ['state'], headers: ['state'] },
  { label: 'Pin Code', columns: ['pincode'], headers: ['pincode'] },
  { label: 'SM Code', columns: ['sm_code'], headers: ['smcode'], tables: APP_ONLY },
  { label: 'LC1 Code', columns: ['lc1_code'], headers: ['lc1code'], tables: APP_ONLY },
  { label: 'LC2 Code', columns: ['lc2_code'], headers: ['lc2code'], tables: APP_ONLY },
  { label: 'LG Code', columns: ['lg_code'], headers: ['lgcode'], tables: APP_ONLY },
  { label: 'Variable Value', columns: ['variable_value'], headers: ['variablevalue'], tables: APP_ONLY },
  { label: 'IPA Status → IPA Stage', columns: ['ipa_stage'], headers: ['ipastatus'] },
  { label: 'DAP Final Flag', columns: ['dap_final_flag'], headers: ['dapfinalflag'], tables: APP_ONLY },
  { label: 'IDCOM Status', columns: ['idcom_status'], headers: ['idcomstatus'], tables: APP_ONLY },
  { label: 'VKYC Status → VKYC Stage', columns: ['vkyc_stage'], headers: ['vkycstatus'] },
  { label: 'VKYC Consent Date', columns: ['vkyc_consent_date'], headers: ['vkycconsentdate'], type: 'datetime', tables: APP_ONLY },
  { label: 'VKYC Expiry Date', columns: ['vkyc_expiry_date'], headers: ['vkycexpirydate'], type: 'datetime', tables: APP_ONLY },
  // CAPTURE_LINK → vkyc_url (the Remark form's VKYC Link); vkyc_link is kept in step.
  { label: 'Capture Link → VKYC Link', columns: ['vkyc_url', 'vkyc_link'], headers: ['capturelink'], type: 'url' },
  { label: 'Promo Code', columns: ['promo_code'], headers: ['promocode'], tables: APP_ONLY },
  { label: 'Product Code', columns: ['product_code'], headers: ['productcode'], tables: APP_ONLY },
  { label: 'Final Decision → Final Status', columns: ['final_status'], headers: ['finaldecision'] },
  { label: 'Final Decision Date', columns: ['final_decision_date'], headers: ['finaldecisiondate'], type: 'datetime', tables: APP_ONLY },
  { label: 'Current Stage', columns: ['current_stage'], headers: ['currentstage'], tables: APP_ONLY },
  { label: 'Decline Code', columns: ['decline_code'], headers: ['declinecode'] },
  { label: 'Decline Description → Decline Reason', columns: ['decline_reason'], headers: ['declinedescription'] },
  { label: 'Company Name', columns: ['company_name'], headers: ['companyname'] },
  { label: 'BKYC Status', columns: ['bkyc_status'], headers: ['bkycstatus'], tables: APP_ONLY },
  { label: 'Reason', columns: ['bkyc_reason'], headers: ['reason'], tables: APP_ONLY },
  { label: 'KYC Status', columns: ['kyc_status'], headers: ['kycstatus'], tables: APP_ONLY },
  { label: 'Decision Month', columns: ['decision_month'], headers: ['decisionmonth'], tables: APP_ONLY },
  { label: 'Product Description', columns: ['product_description'], headers: ['productdes', 'productdesc', 'productdescription'], tables: APP_ONLY },
  { label: 'Card Type', columns: ['card_type'], headers: ['cardtype'], tables: APP_ONLY },
  // Existing stage column whose options include "V+ active", "Transaction active", ...
  { label: 'Card Activation Status → Card Activation Stage', columns: ['card_activation_stage'], headers: ['cardactivationstatus', 'cardactivationstaus'] },
  { label: 'Application No', columns: ['application_no'], headers: ['applicationno'], tables: APP_ONLY },
  { label: 'Source Channel', columns: ['source_channel'], headers: ['sourcechannel'], tables: APP_ONLY },
  { label: 'Merged Defect Codes', columns: ['merged_defect_codes'], headers: ['mergeddefectcodes'], tables: APP_ONLY },
  { label: 'Final DAP Submission Date', columns: ['final_dap'], headers: ['finaldapsubmissiondate'], type: 'datetime', tables: APP_ONLY },
  { label: 'Decision Filler 3', columns: ['decision_filler_3'], headers: ['decisionfiller3'], tables: APP_ONLY },
];
const DUMP_HEADER_TO_FIELD = new Map();
DUMP_FIELDS.forEach(f => f.headers.forEach(h => DUMP_HEADER_TO_FIELD.set(h, f)));

// ── SBI application DUMP (bank = SBI; identified by its APPLICATION_NUMBER column) ──
// Each row is matched on bank_application_number OR bank_ref_number, and ONLY against
// SBI applications: a number that belongs to another bank's application is reported
// as "wrong bank" and never updated.
const SBI_ID_HEADER = 'applicationnumber';
const SBI_DUMP_HEADERS = ['APPLICATION_NUMBER', 'PROMO_CODE', 'CARD_TYPE', 'SOURCE_CODE', 'APPLICATION_STATUS',
  'RESI_CITY', 'EMP_DESIGNATION', 'APPL_FILE_SENT_DATE', 'Sub CHANNEL_NAME'];
const SBI_DUMP_FIELDS = [
  { label: 'Promo Code', columns: ['promo_code'], headers: ['promocode'], tables: APP_ONLY },
  { label: 'Card Type', columns: ['card_type'], headers: ['cardtype'], tables: APP_ONLY },
  { label: 'Source Code', columns: ['source_code'], headers: ['sourcecode'], tables: APP_ONLY },
  // The exact bank text; never written to applications.status (internal workflow / commission enum).
  { label: 'Application Status', columns: ['bank_application_status'], headers: ['applicationstatus'], tables: APP_ONLY },
  { label: 'Resi City → City', columns: ['city'], headers: ['resicity'] },
  { label: 'Emp Designation → Designation', columns: ['designation'], headers: ['empdesignation'] },
  { label: 'Appl File Sent Date', columns: ['appl_file_sent_date'], headers: ['applfilesentdate'], type: 'date', tables: APP_ONLY },
  { label: 'Sub Channel Name', columns: ['sub_channel_name'], headers: ['subchannelname'], tables: APP_ONLY },
];
// Fields of the SBI Final form kept in step with APPLICATION_STATUS (only for these two values):
// "APPL File Generated" = approved by the bank with the file generated, "Final Decline" = declined.
const sbiStatusText = (v) => String(v ?? '').trim().toLowerCase().replace(/[_\s-]+/g, ' ');
const SBI_FINAL_STATUS_MAP = { 'appl file generated': 'approve', 'final decline': 'Decline' };
const SBI_DERIVED_FIELDS = [
  {
    label: 'App File Generated (from Application Status)', columns: ['app_file_generated'], derivedFrom: 'Application Status',
    derive: (v) => (sbiStatusText(v) === 'appl file generated' ? 'Yes' : undefined)
  },
  {
    label: 'Final Bank Stage (from Application Status)', columns: ['final_status'], derivedFrom: 'Application Status',
    derive: (v) => SBI_FINAL_STATUS_MAP[sbiStatusText(v)],
    keepDecision: true
  },
];
// Stored final decisions an SBI approval must not replace. final_status has no decision date, so a
// stored decline always stays (and is reported); later stages (e.g. Commission Received) stay as they are.
const DECLINED_DECISION = /declin|reject|cancel|not[\s_-]*approv/i;
const APPROVED_DECISION = /approv|sanction|disburs|commission|released|credited|paid|card[\s_-]*delivered/i;
const SBI_HEADER_TO_FIELD = new Map();
SBI_DUMP_FIELDS.forEach(f => f.headers.forEach(h => SBI_HEADER_TO_FIELD.set(h, f)));

// SBI application numbers are exactly 13 digits. Excel can turn them into "2.92591E+12".
const normalizeSbiNumber = (v) => (v === null ? null : String(v).replace(/\s+/g, '').replace(/\.0+$/, ''));
const sbiNumberError = (v) => {
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(v)) {
    return `"${v}" is in scientific notation — Excel changed the 13-digit number. Format the APPLICATION_NUMBER column as Text, re-enter the numbers and save again.`;
  }
  if (!/^\d{13}$/.test(v)) return `"${v}" is not a valid SBI application number (must be exactly 13 digits).`;
  return null;
};

// ── Axis Bank application DUMP (bank = Axis; identified by its APPLICATION_NO column) ──
// Same rules as SBI: matched on bank_application_number OR bank_ref_number of Axis
// credit card applications only. "APPLICATION_NO" alone does not identify the file
// (the HDFC dump and our export have an "Application No" column too): the columns
// below that only the Axis dump has do.
const AXIS_ID_HEADER = 'applicationno';
const AXIS_DUMP_HEADERS = ['APPLICATION_NO', 'INTRO DATE', 'BLAZE_OUTPUT', 'NAME', 'CARDTYPE', 'CHANNEL', 'IPA STATUS',
  'DECLINE REASON', 'FINAL STATUS', 'EXISTING_C', 'VKYC STATUS', 'CORE/NON-CORE', 'ETCC NO'];
const AXIS_ONLY_HEADERS = ['introdate', 'blazeoutput', 'corenoncore', 'etccno'];
const AXIS_DUMP_FIELDS = [
  { label: 'Intro Date', columns: ['intro_date'], headers: ['introdate'], type: 'date', tables: APP_ONLY },
  { label: 'Blaze Output', columns: ['blaze_output'], headers: ['blazeoutput'], tables: APP_ONLY },
  { label: 'Name → Customer Name', columns: ['customer_name'], headers: ['name'] },
  { label: 'Card Type', columns: ['card_type'], headers: ['cardtype'], tables: APP_ONLY },
  { label: 'Channel → Source Channel', columns: ['source_channel'], headers: ['channel'], tables: APP_ONLY },
  { label: 'IPA Status → IPA Stage', columns: ['ipa_stage'], headers: ['ipastatus'] },
  // Text reason only: decline_code is never written (a decline code moves the application to "rejected").
  { label: 'Decline Reason', columns: ['decline_reason'], headers: ['declinereason'] },
  // The exact bank text; never written to applications.status (internal workflow / commission enum).
  { label: 'Final Status (bank text)', columns: ['bank_final_status'], headers: ['finalstatus'], tables: APP_ONLY },
  { label: 'Existing Customer → Customer Type', columns: ['customer_type'], headers: ['existingc'], tables: APP_ONLY },
  { label: 'VKYC Status → VKYC Stage', columns: ['vkyc_stage'], headers: ['vkycstatus'] },
  { label: 'Core / Non-Core', columns: ['core_non_core'], headers: ['corenoncore'], tables: APP_ONLY },
  { label: 'ETCC No', columns: ['etcc_no'], headers: ['etccno'], tables: APP_ONLY },
];
// The Axis Final form's "Final Card Approve" (final_status) in its own values, so the form and
// the KPIs read it and a later form save does not lose it. Other bank texts leave it unchanged.
const AXIS_FINAL_STATUS_MAP = { approved: 'approve', declined: 'decline', ipa: 'in process', 'u/w': 'in process', fi: 'in process', rcu: 'in process' };
const AXIS_DERIVED_FIELDS = [
  {
    label: 'Final Card Approve (from Final Status)', columns: ['final_status'], derivedFrom: 'Final Status (bank text)',
    derive: (v) => AXIS_FINAL_STATUS_MAP[String(v).trim().toLowerCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ')]
  },
];
const AXIS_HEADER_TO_FIELD = new Map();
AXIS_DUMP_FIELDS.forEach(f => f.headers.forEach(h => AXIS_HEADER_TO_FIELD.set(h, f)));

// Axis application numbers look like C1-00000083326347-C1.
const normalizeAxisNumber = (v) => (v === null ? null : String(v).replace(/\s+/g, '').toUpperCase());
const axisNumberError = (v) => (/^[A-Z0-9]{1,4}-\d{6,20}-[A-Z0-9]{1,4}$/.test(v)
  ? null
  : `"${v}" is not a valid Axis Bank application number (expected a format like C1-00000083326347-C1).`);

// Only credit card applications can be updated from a card dump: same category rule as the
// applications list (no category counts as a card), LOC / EOC / Smart EMI excluded.
const CREDIT_CARD_APP_SQL = `((
    LOWER(COALESCE(NULLIF(a.metadata->>'category', ''), p.category::text, 'credit_card')) IN ('credit_card', 'creditcard', 'cards', 'card', 'co_branded_card', 'fd_card')
    OR LOWER(COALESCE(NULLIF(a.metadata->>'category', ''), p.category::text, '')) LIKE '%credit%card%'
  )
  AND LOWER(COALESCE(NULLIF(p.sub_category, ''), NULLIF(a.metadata->>'product_type', ''), '')) NOT IN ('loc', 'eoc', 'loc_eoc', 'loan_on_credit_card', 'smart_emi', 'loan_on_card', 'card_on_loan'))`;

const UPLOAD_BANKS = { hdfc: 'HDFC', sbi: 'SBI', axis: 'AXIS' };

// Banks whose dump is matched ONLY against that bank's credit card applications.
const LOCKED_BANK_PROFILES = {
  sbi: {
    label: 'SBI', idHeader: SBI_ID_HEADER, idHeaderName: 'APPLICATION_NUMBER', headerNames: SBI_DUMP_HEADERS,
    headerToField: SBI_HEADER_TO_FIELD, derived: SBI_DERIVED_FIELDS, normalizeId: normalizeSbiNumber, idError: sbiNumberError,
    matchMode: 'sbi_application_number', bankConditionSql: sbiBankConditionSql('COALESCE(a.bank_id, p.bank_id)', 'b.name')
  },
  axis: {
    label: 'Axis', idHeader: AXIS_ID_HEADER, idHeaderName: 'APPLICATION_NO', headerNames: AXIS_DUMP_HEADERS,
    headerToField: AXIS_HEADER_TO_FIELD, derived: AXIS_DERIVED_FIELDS, normalizeId: normalizeAxisNumber, idError: axisNumberError,
    matchMode: 'axis_application_no', bankConditionSql: axisBankConditionSql('b.name', 'b.short_code')
  }
};

// The HDFC dump updates HDFC and Tata Co-Brand HDFC applications only, of any product
const TATA_HDFC_BANK_ID = '1eacfa67-1187-48c7-adde-8a6edcfe9969';
const HDFC_DUMP_BANK_SQL = `(${hdfcBankConditionSql('COALESCE(a.bank_id, p.bank_id)', "COALESCE(b.name, a.metadata->>'bank_name')")}
  OR COALESCE(a.bank_id, p.bank_id)::text = '${TATA_HDFC_BANK_ID}')`;

// Make sure the dump-only columns exist (same as the boot migration), once per process.
let dumpColumnsReady = null;
const ensureDumpColumns = () => {
  if (!dumpColumnsReady) {
    const migrate = require('../../database/migrations/migrate_application_dump_columns.js');
    dumpColumnsReady = migrate().catch((err) => {
      dumpColumnsReady = null;
      logger.warn('[BULK APP UPLOAD] Could not ensure dump columns:', err.message);
    });
  }
  return dumpColumnsReady;
};

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/**
 * Parse a bank date / date-time into an ISO string in IST (+05:30).
 * Accepts YYYY-MM-DD[ HH:mm[:ss]], DD/MM/YYYY[ HH:mm[:ss]], DD-MMM-YYYY[ HH:mm[:ss]]
 * (2- or 4-digit year), optional AM/PM, and Excel serial numbers.
 */
function parseDateTimeValue(raw) {
  const s = String(raw).trim().replace(/\s+/g, ' ');
  // Full ISO timestamp with its own timezone (Z / +hh:mm): keep that instant.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const t = new Date(s);
    return Number.isNaN(t.getTime()) ? null : t.toISOString();
  }
  let y; let mo; let d; let rest = '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](.*))?$/);
  if (m) {
    [, y, mo, d, rest = ''] = m;
  } else if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?: (.*))?$/))) {
    [, d, mo, y, rest = ''] = m; // DD/MM/YYYY (Indian format)
  } else if ((m = s.match(/^(\d{1,2})[ /.-]([A-Za-z]{3,9})[ /.-](\d{2,4})(?: (.*))?$/))) {
    [, d, mo, y, rest = ''] = m;
    mo = MONTHS[mo.toLowerCase()] || MONTHS[mo.toLowerCase().slice(0, 3)];
    if (!mo) return null;
  } else if (/^\d{5}(\.\d+)?$/.test(s)) {
    const ms = Math.round((Number(s) - 25569) * 86400 * 1000); // Excel serial → wall clock
    const dt = new Date(ms);
    if (Number.isNaN(dt.getTime())) return null;
    const iso = dt.toISOString();
    return `${iso.slice(0, 10)}T${iso.slice(11, 19)}+05:30`;
  } else {
    return null;
  }
  y = Number(y); mo = Number(mo); d = Number(d);
  if (y < 100) y += 2000;

  let hh = 0; let mi = 0; let ss = 0;
  rest = String(rest).trim();
  if (rest) {
    const t = rest.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:\s*(AM|PM))?(?:\s*(?:Z|[+-]\d{2}:?\d{2}|IST))?$/i);
    if (!t) return null;
    hh = Number(t[1]); mi = Number(t[2]); ss = Number(t[3] || 0);
    if (t[4]) {
      if (hh < 1 || hh > 12) return null;
      if (t[4].toUpperCase() === 'PM' && hh !== 12) hh += 12;
      if (t[4].toUpperCase() === 'AM' && hh === 12) hh = 0;
    }
    if (hh > 23 || mi > 59 || ss > 59) return null;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${y}-${pad(mo)}-${pad(d)}`;
  const check = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== date) return null;
  return `${date}T${pad(hh)}:${pad(mi)}:${pad(ss)}+05:30`;
}

// Show a stored/parsed timestamp as IST "YYYY-MM-DD HH:mm:ss".
const formatIst = (v) => {
  if (v === null || v === undefined || v === '') return '';
  const t = new Date(v).getTime();
  if (Number.isNaN(t)) return String(v);
  return new Date(t + 330 * 60000).toISOString().slice(0, 19).replace('T', ' ');
};
const sameInstant = (a, b) => {
  if (a === null || a === undefined || a === '') return false;
  return Math.floor(new Date(a).getTime() / 1000) === Math.floor(new Date(b).getTime() / 1000);
};

function parseDateValue(raw) {
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let y; let mo; let d;
  if (m) { [, y, mo, d] = m; } else {
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // DD/MM/YYYY (Indian format, as exported)
    if (!m) return null;
    [, d, mo, y] = m;
  }
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso ? null : iso;
}

const sameValue = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();

const bulkUploadApplications = async (req, res) => {
  try {
    const file = req.file;
    if (!file) return error(res, 'No file uploaded. Please attach an Excel (.xlsx) or CSV (.csv) file.', 400);

    const mode = String(req.body?.mode || req.query?.mode || 'preview').toLowerCase() === 'apply' ? 'apply' : 'preview';

    // The bank the file belongs to must be chosen explicitly: a file is only ever
    // applied to that bank's applications.
    const bankKey = String(req.body?.bank || req.query?.bank || '').trim().toLowerCase();
    if (!UPLOAD_BANKS[bankKey]) return error(res, 'Choose the bank (HDFC, SBI or Axis Bank) this file belongs to before uploading.', 400);
    // SBI / Axis: matched only against that bank's credit card applications
    const profile = LOCKED_BANK_PROFILES[bankKey] || null;
    const name = String(file.originalname || '').toLowerCase();
    const isCsv = name.endsWith('.csv');
    const isExcel = /\.(xlsx|xls)$/.test(name);
    if (!isCsv && !isExcel) {
      return error(res, 'Only Excel (.xlsx, .xls) and CSV (.csv) files are allowed.', 400);
    }

    let matrix;
    try {
      matrix = isCsv ? parseCsv(file.buffer) : await parseWorkbook(file.buffer);
    } catch (parseErr) {
      logger.warn('[BULK APP UPLOAD] File parse failed:', parseErr.message);
      return error(res, 'Could not read the file. Old .xls files: please re-save as .xlsx or .csv and upload again.', 400);
    }
    if (!matrix || matrix.length < 2) return error(res, 'The file has no data rows.', 400);
    if (matrix.length - 1 > MAX_ROWS) return error(res, `Too many rows (${matrix.length - 1}). Upload at most ${MAX_ROWS} rows per file.`, 400);

    // ── Header analysis ────────────────────────────────────────────────────
    const headers = matrix[0].map(h => String(h ?? '').trim());
    let idIndex = -1;

    // ── File ↔ selected bank check: never apply one bank's dump as another's ──
    const normalizedHeaders = headers.map(normalizeHeader);
    const hasHdfcDumpId = normalizedHeaders.some(h => DUMP_ID_HEADERS.includes(h));
    const hasSbiDumpId = normalizedHeaders.includes(SBI_ID_HEADER);
    const axisOnlyHeaders = headers.filter((h, i) => AXIS_ONLY_HEADERS.includes(normalizedHeaders[i]));
    if (bankKey !== 'axis' && axisOnlyHeaders.length) {
      return error(res, `Axis Bank file detected (it has ${axisOnlyHeaders.join(', ')}), but ${UPLOAD_BANKS[bankKey]} is selected. Nothing was read. Select Axis Bank for this file.`, 400);
    }
    if (profile) {
      if (hasHdfcDumpId) {
        return error(res, `This is an HDFC dump file (it has an APPLICATION_REFERENCE_NUMBER column), but ${profile.label} is selected. Nothing was read. Select HDFC for this file, or upload the ${profile.label} dump.`, 400);
      }
      if (bankKey === 'axis' && hasSbiDumpId) {
        return error(res, 'This is an SBI dump file (it has an APPLICATION_NUMBER column), but Axis Bank is selected. Nothing was read. Select SBI for this file.', 400);
      }
      if (!normalizedHeaders.includes(profile.idHeader)) {
        return error(res, `This is not an ${profile.label} dump file: the ${profile.idHeaderName} column is missing. Expected columns: ${profile.headerNames.join(', ')}.`, 400);
      }
      const unknown = headers.filter((h, i) => h && normalizedHeaders[i] !== profile.idHeader && !profile.headerToField.has(normalizedHeaders[i]));
      if (unknown.length) {
        return error(res, `These columns are not part of the ${profile.label} dump format: ${unknown.join(', ')}. Nothing was read. Expected columns: ${profile.headerNames.join(', ')}.`, 400);
      }
    } else if (hasSbiDumpId && !hasHdfcDumpId) {
      return error(res, 'This looks like an SBI dump file (APPLICATION_NUMBER without APPLICATION_REFERENCE_NUMBER), but HDFC is selected. Nothing was read. Select SBI for this file.', 400);
    }

    // A bank dump carries APPLICATION_REFERENCE_NUMBER: match rows on the bank
    // application / reference number and read only the dump columns.
    if (profile) {
      idIndex = normalizedHeaders.indexOf(profile.idHeader);
    } else {
      for (const key of DUMP_ID_HEADERS) {
        idIndex = headers.findIndex(h => normalizeHeader(h) === key);
        if (idIndex !== -1) break;
      }
    }
    const isDump = !profile && idIndex !== -1;
    const isBankDump = isDump || !!profile;
    const headerToField = profile ? profile.headerToField : isDump ? DUMP_HEADER_TO_FIELD : HEADER_TO_FIELD;

    if (!isBankDump) {
      for (const key of ID_HEADERS) {
        idIndex = headers.findIndex(h => normalizeHeader(h) === key);
        if (idIndex !== -1) break;
      }
    }
    if (idIndex === -1) {
      return error(res, 'No "Application ID" or "APPLICATION_REFERENCE_NUMBER" column found. Add a column named "Application ID" (our ID, e.g. APP2026121542502) or upload the bank dump with its APPLICATION_REFERENCE_NUMBER column.', 400);
    }

    const matchMode = profile ? profile.matchMode : isDump ? 'bank_reference' : 'application_id';

    if (isBankDump) await ensureDumpColumns();

    const { rows: colRows } = await query(
      `SELECT table_name, column_name, data_type, character_maximum_length
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND table_name IN ('applications', 'physical_application_details')`
    );
    const tableCols = { applications: new Map(), physical_application_details: new Map() };
    colRows.forEach(r => tableCols[r.table_name].set(r.column_name, r));

    const recognised = []; // { index, header, field }
    const ignored = [];
    const unstorable = []; // dump headers we know, whose database column does not exist yet
    const usedFields = new Set();
    headers.forEach((h, idx) => {
      if (idx === idIndex || !h) return;
      const field = headerToField.get(normalizeHeader(isBankDump ? h : stripBankPrefix(h)));
      const fieldTables = field?.tables || ['applications', 'physical_application_details'];
      const storable = field && field.columns.some(c => fieldTables.some(t => tableCols[t].has(c)));
      if (field && storable && !usedFields.has(field.label)) {
        usedFields.add(field.label);
        recognised.push({ index: idx, header: h, field });
      } else {
        if (isBankDump && field && !storable) unstorable.push(`${h} → ${field.columns.join(' / ')}`);
        ignored.push(h);
      }
    });
    // SBI: APPLICATION_STATUS, Axis: FINAL STATUS also keep that bank's Final form fields in step.
    if (profile) {
      profile.derived.forEach((field) => {
        const source = recognised.find(r => r.field.label === field.derivedFrom);
        if (!source) return;
        const storable = field.columns.some(c => ['applications', 'physical_application_details'].some(t => tableCols[t].has(c)));
        if (!storable) { unstorable.push(`${source.header} → ${field.columns.join(' / ')}`); return; }
        recognised.push({ index: -1, header: `${source.header} → ${field.columns.join(' / ')}`, field });
      });
    }
    // A bank dump must never be applied with some of its columns silently dropped
    // (e.g. when the dump-column migration could not run): stop and say which ones.
    if (unstorable.length) {
      logger.error('[BULK APP UPLOAD] Dump columns missing in the database', { missing: unstorable });
      return error(res, `The database is missing columns for these dump fields: ${unstorable.join(', ')}. Nothing was saved. Run the application dump column migration (migrate_application_dump_columns.js) and upload again.`, 503);
    }
    if (!recognised.length) {
      return error(res, profile
        ? `No ${profile.label} dump columns besides ${profile.idHeaderName} found in the file. Expected columns: ${profile.headerNames.join(', ')}.`
        : isDump
        ? 'No updatable dump columns found in the file (e.g. CUSTOMER_NAME, IPA_STATUS, VKYC_STATUS, FINAL_DECISION).'
        : 'No updatable columns found in the file. Use the column names from the Export file (e.g. "KYC Stage", "Final Status", "Bank Remark").', 400);
    }

    // ── Rows → application ids ──────────────────────────────────────────────
    const parsed = [];
    for (let i = 1; i < matrix.length; i++) {
      const cells = matrix[i] || [];
      if (!cells.some(c => String(c ?? '').trim() !== '')) continue;
      const values = {};
      recognised.forEach(({ index, field }) => {
        if (field.derive) return;
        const v = cellValue(cells[index]);
        if (v !== null) values[field.label] = v;
      });
      recognised.forEach(({ field }) => {
        if (!field.derive || values[field.derivedFrom] === undefined) return;
        const v = field.derive(values[field.derivedFrom]);
        if (v !== undefined) values[field.label] = v;
      });
      let appId = cellValue(cells[idIndex]);
      let idError = null;
      if (profile && appId !== null) {
        appId = profile.normalizeId(appId);
        idError = profile.idError(appId);
      }
      parsed.push({ rowNumber: i + 1, appId, idError, values });
    }

    const keys = [...new Set(parsed.filter(r => !r.idError).map(r => r.appId).filter(Boolean).map(s => s.toLowerCase()))];
    const appByKey = new Map();
    const ambiguousKeys = new Map(); // key -> number of applications sharing it
    const wrongBankKeys = new Map(); // bank dumps: key -> bank name(s) of the other-bank application(s) holding it
    const notCardKeys = new Set(); // SBI / Axis: key held only by that bank's non-credit-card applications
    const current = new Map();
    const bankLabel = profile?.label || 'HDFC';
    if (keys.length && isBankDump) {
      const { rows } = await query(
        `SELECT a.id,
                COALESCE(NULLIF(a.app_number, ''), NULLIF(a.application_number, ''), a.id::text) AS display_id,
                LOWER(TRIM(COALESCE(a.bank_application_number, ''))) AS k_bankapp,
                LOWER(TRIM(COALESCE(a.bank_ref_number, ''))) AS k_bankref,
                COALESCE(${profile ? profile.bankConditionSql : HDFC_DUMP_BANK_SQL}, false) AS in_bank,
                COALESCE(${profile ? CREDIT_CARD_APP_SQL : 'true'}, false) AS is_credit_card,
                b.name AS bank_name,
                to_jsonb(a) AS a_row,
                to_jsonb(pad) AS pad_row
         FROM applications a
         LEFT JOIN physical_application_details pad ON pad.application_id = a.id
         LEFT JOIN products p ON p.id = a.product_id
         LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
         WHERE LOWER(TRIM(COALESCE(a.bank_application_number, ''))) = ANY($1::text[])
            OR LOWER(TRIM(COALESCE(a.bank_ref_number, ''))) = ANY($1::text[])`,
        [keys]
      );
      // Only the selected bank's applications can be matched (SBI / Axis: credit cards). bank_application_number
      // wins over bank_ref_number; a number shared by several applications is never guessed.
      const byBankApp = new Map();
      const byBankRef = new Map();
      const otherBank = new Map();
      const notCard = new Set();
      const add = (map, k, r) => { if (!k) return; if (!map.has(k)) map.set(k, new Map()); map.get(k).set(r.id, r); };
      rows.forEach(r => {
        if (r.in_bank && r.is_credit_card) {
          add(byBankApp, r.k_bankapp, r);
          add(byBankRef, r.k_bankref, r);
          current.set(r.id, r);
        } else if (r.in_bank) {
          [r.k_bankapp, r.k_bankref].forEach(k => { if (k) notCard.add(k); });
        } else {
          [r.k_bankapp, r.k_bankref].forEach(k => {
            if (!k) return;
            if (!otherBank.has(k)) otherBank.set(k, new Set());
            otherBank.get(k).add(r.bank_name || 'an unknown bank');
          });
        }
      });
      keys.forEach(k => {
        const hits = byBankApp.get(k) || byBankRef.get(k);
        if (hits) {
          if (hits.size === 1) appByKey.set(k, [...hits.values()][0]);
          else ambiguousKeys.set(k, hits.size);
        } else if (notCard.has(k)) {
          notCardKeys.add(k);
        } else if (otherBank.has(k)) {
          wrongBankKeys.set(k, [...otherBank.get(k)].join(', '));
        }
      });
    } else if (keys.length) {
      const { rows } = await query(
        `SELECT a.id,
                COALESCE(NULLIF(a.app_number, ''), NULLIF(a.application_number, ''), a.id::text) AS display_id,
                LOWER(TRIM(COALESCE(a.app_number, ''))) AS k1,
                LOWER(TRIM(COALESCE(a.application_number, ''))) AS k2,
                LOWER(a.id::text) AS k3,
                to_jsonb(a) AS a_row,
                to_jsonb(pad) AS pad_row
         FROM applications a
         LEFT JOIN physical_application_details pad ON pad.application_id = a.id
         WHERE LOWER(TRIM(COALESCE(a.app_number, ''))) = ANY($1::text[])
            OR LOWER(TRIM(COALESCE(a.application_number, ''))) = ANY($1::text[])
            OR LOWER(a.id::text) = ANY($1::text[])`,
        [keys]
      );
      rows.forEach(r => {
        [r.k1, r.k2, r.k3].forEach(k => { if (k && !appByKey.has(k)) appByKey.set(k, r); });
        current.set(r.id, r);
      });
    }

    // Approved applications that must stay approved even if the bank is still In Process
    const keepReasons = await loadKeepReasons({ query }, [...current.values()].filter(r => isApprovalStatus(r.a_row?.status)).map(r => r.id));

    // ── Build the plan per row ──────────────────────────────────────────────
    const seen = new Map();
    const report = [];
    const counts = { total_rows: parsed.length, matched: 0, not_found: 0, missing_id: 0, duplicate: 0, ambiguous: 0, to_update: 0, no_change: 0, updated: 0, failed: 0 };
    if (isBankDump) counts.wrong_bank = 0;
    if (profile) Object.assign(counts, { not_credit_card: 0, invalid_id: 0 });

    for (const r of parsed) {
      const entry = { row: r.rowNumber, application_id: r.appId || '', status: '', changes: [], errors: [] };
      if (isBankDump) entry.reference_number = r.appId || '';
      report.push(entry);

      if (!r.appId) { entry.status = 'missing_id'; counts.missing_id++; continue; }
      if (r.idError) {
        entry.status = 'invalid_id';
        entry.errors.push(`${r.idError} Not updated.`);
        counts.invalid_id++;
        continue;
      }
      if (notCardKeys.has(r.appId.toLowerCase())) {
        entry.status = 'not_credit_card';
        entry.errors.push(`${profile.label} application, but not a credit card. Not updated.`);
        counts.not_credit_card++;
        continue;
      }
      const wrongBank = wrongBankKeys.get(r.appId.toLowerCase());
      if (wrongBank) {
        entry.status = 'wrong_bank';
        entry.errors.push(`This number belongs to a ${wrongBank} application, not an ${bankLabel} application. Not updated.`);
        counts.wrong_bank++;
        continue;
      }
      const sharedBy = ambiguousKeys.get(r.appId.toLowerCase());
      if (sharedBy) {
        entry.status = 'ambiguous';
        entry.errors.push(`${sharedBy} applications have this bank reference number — not updated. Fix the duplicate bank number first.`);
        counts.ambiguous++;
        continue;
      }
      const app = appByKey.get(r.appId.toLowerCase());
      if (!app) { entry.status = 'not_found'; counts.not_found++; continue; }
      counts.matched++;
      entry.application_id = app.display_id;

      if (seen.has(app.id)) {
        entry.status = 'duplicate';
        entry.errors.push(`Same application as row ${seen.get(app.id)} — only the first row is used.`);
        counts.duplicate++;
        continue;
      }
      seen.set(app.id, r.rowNumber);

      const aRow = app.a_row || {};
      const padRow = app.pad_row || null;
      const sets = { applications: {}, physical_application_details: {} };

      for (const { field } of recognised) {
        let value = r.values[field.label];
        if (value === undefined) continue; // empty cell → never touch the field

        if (field.type === 'url' && !/^https?:\/\/\S+$/i.test(value)) {
          entry.errors.push(`${field.label}: "${value}" is not a valid link (must start with http:// or https://) — skipped.`);
          continue;
        }
        if (field.type === 'date') {
          const iso = parseDateValue(value);
          if (!iso) { entry.errors.push(`${field.label}: "${value}" is not a valid date (use DD/MM/YYYY or YYYY-MM-DD) — skipped.`); continue; }
          value = iso;
        }
        if (field.type === 'datetime') {
          const iso = parseDateTimeValue(value);
          if (!iso) { entry.errors.push(`${field.label}: "${value}" is not a valid date/time (use DD/MM/YYYY HH:mm or YYYY-MM-DD HH:mm) — skipped.`); continue; }
          value = iso;
        }

        let tooLong = false;
        let targets = [];
        for (const col of field.columns) {
          for (const table of (field.tables || ['applications', 'physical_application_details'])) {
            if (table === 'physical_application_details' && !padRow) continue;
            const meta = tableCols[table].get(col);
            if (!meta) continue;
            if (meta.character_maximum_length && value.length > meta.character_maximum_length) tooLong = meta.character_maximum_length;
            targets.push({ table, col });
          }
        }
        if (tooLong) { entry.errors.push(`${field.label}: value is longer than ${tooLong} characters — skipped.`); continue; }
        if (field.keepDecision && value === 'approve') {
          const stored = (table) => String((table === 'applications' ? aRow : padRow)?.[field.columns[0]] ?? '');
          const declined = ['applications', 'physical_application_details'].map(stored).find(v => DECLINED_DECISION.test(v));
          if (declined) {
            entry.errors.push(`${field.label}: already "${declined}", kept. If SBI has now approved it, change the Final Status on the application.`);
            continue;
          }
          targets = targets.filter(({ table }) => !APPROVED_DECISION.test(stored(table)));
        }
        if (!targets.length) continue;

        const usesPad = !field.tables || field.tables.includes('physical_application_details');
        const oldPrimary = usesPad && padRow && cellValue(padRow[field.columns[0]]) !== null
          ? padRow[field.columns[0]]
          : aRow[field.columns[0]];
        const stale = targets.find(({ table, col }) => {
          const src = table === 'applications' ? aRow : padRow;
          if (field.type === 'datetime') return !sameInstant(src[col], value);
          const oldVal = field.type === 'date' && src[col] ? String(src[col]).slice(0, 10) : src[col];
          return !sameValue(oldVal, value);
        });
        if (!stale) continue;

        targets.forEach(({ table, col }) => { sets[table][col] = value; });
        const show = (v) => {
          if (v === null || v === undefined) return '';
          if (field.type === 'datetime') return formatIst(v);
          if (field.type === 'date') return String(v).slice(0, 10);
          return String(v);
        };
        entry.changes.push({
          field: field.label,
          // When the displayed copy already matches, report the copy that is being corrected.
          old: show(oldPrimary) === show(value) ? show((stale.table === 'applications' ? aRow : padRow)[stale.col]) : show(oldPrimary),
          new: show(value)
        });
      }

      // HDFC dump: also fill primary_decline_code when it is empty / None (a real primary code is never replaced)
      const dumpDeclineCode = isDump ? realDeclineCode(r.values['Decline Code']) : null;
      if (dumpDeclineCode) {
        const primaryTables = [['applications', aRow], ['physical_application_details', padRow]].filter(([table, row]) => {
          const meta = tableCols[table].get('primary_decline_code');
          return row && meta && !realDeclineCode(row.primary_decline_code)
            && !(meta.character_maximum_length && dumpDeclineCode.length > meta.character_maximum_length);
        });
        primaryTables.forEach(([table]) => { sets[table].primary_decline_code = dumpDeclineCode; });
        if (primaryTables.length) {
          entry.changes.push({ field: 'Primary Decline Code (from Decline Code)', old: String(primaryTables[0][1].primary_decline_code ?? ''), new: dumpDeclineCode });
        }
      }

      const isStillInProcess = isApprovalStatus(aRow.status) && getBankDecision(
        { ...aRow, ...sets.applications }, padRow && { ...padRow, ...sets.physical_application_details }
      ) === 'in_process';
      if (isStillInProcess) {
        const isAppFileYes = String(sets.applications.app_file_generated ?? '').trim().toLowerCase() === 'yes';
        const keepReason = keepReasons.get(app.id) || (isAppFileYes && 'App File Generated is Yes');
        if (keepReason) {
          entry.errors.push(`Application Status stays "${aRow.status}" although the bank decision is In Process: ${keepReason}.`);
        } else {
          entry._moveBack = true;
          entry.changes.push({ field: STATUS_CHANGE_LABEL, old: aRow.status, new: TARGET_STATUS });
        }
      }

      entry._sets = sets;
      entry._appId = app.id;
      if (entry.changes.length) { entry.status = 'update'; counts.to_update++; } else { entry.status = 'no_change'; counts.no_change++; }
    }

    // ── Apply ───────────────────────────────────────────────────────────────
    if (mode === 'apply' && counts.to_update) {
      await ensureBulkUploadAudit();
      const client = await getClient();
      try {
        await client.query('BEGIN');
        for (const entry of report) {
          if (entry.status !== 'update') continue;
          await client.query('SAVEPOINT bulk_row');
          try {
            for (const table of ['applications', 'physical_application_details']) {
              const cols = Object.keys(entry._sets[table]);
              // applications.updated_at is the "last changed" time, also when only
              // the physical details row changed.
              if (!cols.length && table !== 'applications') continue;
              const params = [entry._appId];
              const assigns = cols.map(col => { params.push(entry._sets[table][col]); return `"${col}" = $${params.length}`; });
              if (tableCols[table].has('updated_at')) assigns.push('updated_at = NOW()');
              if (!assigns.length) continue;
              const where = table === 'applications' ? 'id = $1' : 'application_id = $1';
              await client.query(`UPDATE ${table} SET ${assigns.join(', ')} WHERE ${where}`, params);
            }
            if (entry._moveBack) {
              const { moved } = await moveBackInProcessApprovals(client, { ids: [entry._appId], source: 'bank_dump_upload', userId: req.user?.id || null });
              // Changed by somebody else since the file was read
              if (!moved.length) entry.changes = entry.changes.filter(c => c.field !== STATUS_CHANGE_LABEL);
            }
            await client.query('RELEASE SAVEPOINT bulk_row');
            entry.status = 'updated';
            counts.updated++;
          } catch (rowErr) {
            await client.query('ROLLBACK TO SAVEPOINT bulk_row');
            entry.status = 'failed';
            entry.errors.push(`Not saved: ${rowErr.message}`);
            counts.failed++;
          }
        }
        await recordBulkUpload(client, req, {
          fileName: file.originalname,
          matchMode,
          bank: UPLOAD_BANKS[bankKey],
          counts,
          entries: report
        });
        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
      } finally {
        client.release();
      }
      await invalidateApplicationsCache({ action: 'bulk_application_upload', count: counts.updated });
      logger.info('[BULK APP UPLOAD] Applied', {
        userId: req.user?.id, file: file.originalname, updated: counts.updated, failed: counts.failed, not_found: counts.not_found
      });

      // Keep the employee incentive Ledger / Wallet in step with the new dump values.
      try {
        scheduleIncentiveSync(
          report.filter(e => e.status === 'updated').map(e => e._appId),
          { file: file.originalname, bank: UPLOAD_BANKS[bankKey] }
        );
      } catch (syncErr) {
        logger.warn('[BULK APP UPLOAD] Could not schedule incentive sync:', syncErr.message);
      }
    }

    report.forEach(e => { delete e._sets; delete e._appId; delete e._moveBack; });

    const bankProblems = isBankDump
      ? `${counts.wrong_bank ? `, ${counts.wrong_bank} wrong bank` : ''}${counts.not_credit_card ? `, ${counts.not_credit_card} not a credit card` : ''}${counts.invalid_id ? `, ${counts.invalid_id} invalid number` : ''}`
      : '';
    const message = mode === 'apply'
      ? `${counts.updated} application(s) updated, ${counts.no_change} unchanged, ${counts.not_found} not found${counts.ambiguous ? `, ${counts.ambiguous} ambiguous` : ''}${bankProblems}${counts.failed ? `, ${counts.failed} failed` : ''}.`
      : `Preview: ${counts.to_update} application(s) will be updated, ${counts.no_change} unchanged, ${counts.not_found} not found${counts.ambiguous ? `, ${counts.ambiguous} ambiguous` : ''}${bankProblems}.`;

    return success(res, {
      mode,
      bank: UPLOAD_BANKS[bankKey],
      ...counts,
      match_mode: matchMode,
      id_column: headers[idIndex],
      recognised_columns: recognised.map(r => ({ header: r.header, field: r.field.label })),
      ignored_columns: ignored,
      rows: report.slice(0, MAX_REPORT_ROWS),
      rows_truncated: report.length > MAX_REPORT_ROWS
    }, message);
  } catch (err) {
    logger.error('[BULK APP UPLOAD] Error:', err);
    return error(res, err.message || 'Bulk application upload failed', 500);
  }
};

module.exports = { bulkUploadApplications, FIELDS, DUMP_FIELDS, SBI_DUMP_FIELDS, SBI_DERIVED_FIELDS, sbiNumberError, normalizeSbiNumber,
  AXIS_DUMP_FIELDS, AXIS_DERIVED_FIELDS, axisNumberError, normalizeAxisNumber, parseDateValue, parseDateTimeValue, stripBankPrefix, cellValue };
