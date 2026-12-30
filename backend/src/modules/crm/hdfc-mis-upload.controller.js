const ExcelJS = require('exceljs');
const { query, getClient } = require('../../config/database');
const { success, error } = require('../../utils/response/response');
const logger = require('../../config/logger');
const { classifyDecision, isApprovalStatus } = require('../../utils/helpers/applicationDecision');
const { TARGET_STATUS, loadKeepReasons, moveBackInProcessApprovals } = require('../../utils/helpers/inProcessApprovals');

const HDFC_BANK_ID = 'f0b5742d-f04d-4a91-b162-6009ddf6e345';

// ── HDFC MIS column mapping ──────────────────────────────────────────────────
// normalizedHeaderKey (lowercase, non-alnum stripped) -> hdfc_mis_details key
const MIS_FIELDS = {
  appno: 'app_no',
  arnno: 'arn_number',
  customername: 'customer_name',
  customertype: 'customer_type',
  origin: 'origin',
  cardname: 'card_name',
  promocode: 'promo_code',
  currentleadstage: 'current_lead_stage',
  currentleadstatusupdatedatetimeandtime: 'current_lead_status_update_at',
  onefamobileotpcompletiondatetimeandtime: 'one_fa_otp_completion_at',
  onefastatus: 'one_fa_status',
  customerdedupestatus: 'customer_dedupe_status',
  customerdedupecompletiondatetimeandtime: 'customer_dedupe_completion_at',
  preipacompletiondatetimeandtime: 'pre_ipa_completion_at',
  ipastatus: 'ipa_status',
  ipadatetimeandtime: 'ipa_at',
  isofferavailable: 'is_offer_available',
  officeemailvalidated: 'office_email_validated',
  personalemailverified: 'personal_email_verified',
  vkycstatus: 'vkyc_status',
  vkycdate: 'vkyc_date',
  bkycstatus: 'bkyc_status',
  bkycdate: 'bkyc_date',
  ekycstatus: 'ekyc_status',
  ekyccompletiondatetimeandtime: 'ekyc_completion_at',
  ekyccompletedat: 'ekyc_completed_at',
  idcomstatus: 'idcom_status',
  idcomstatusdatetimeandtime: 'idcom_at',
  finaldapstatus: 'final_dap_status',
  finaldapdate: 'final_dap_date',
  finaldecisionstatus: 'final_decision_status',
  communicationtext: 'communication_text',
  declinecategory: 'decline_category',
  apichannel: 'api_channel',
  channelsource: 'channel_source',
  journeytype: 'journey_type',
  leadtype: 'lead_type',
  sourcecode: 'source_code',
  dsename: 'dse_name',
  dsecode: 'dse_code',
  dsaname: 'dsa_name',
  dsacode: 'dsa_code',
  officename: 'office_name',
  officecode: 'office_code',
  dsaadminname: 'dsa_admin_name',
  dsaadmin: 'dsa_admin',
  salesmanagername: 'sales_manager_name',
  salesmanager: 'sales_manager',
  clusterheadname: 'cluster_head_name',
  clusterhead: 'cluster_head',
  regionalheadname: 'regional_head_name',
  regionalhead: 'regional_head',
  unitheadname: 'unit_head_name',
  unithead: 'unit_head',
  verticalheadname: 'vertical_head_name',
  verticalhead: 'vertical_head',
  channelheadname: 'channel_head_name',
  channelhead: 'channel_head',
  nationalsalesmanagername: 'national_sales_manager_name',
  nationalsalesmanager: 'national_sales_manager',
  nationalsalesheadname: 'national_sales_head_name',
  nationalsaleshead: 'national_sales_head',
  authtype: 'auth_type',
  addoncard: 'add_on_card',
  ltfselected: 'ltf_selected',
  cobrandname: 'co_brand_name',
  journeylink: 'journey_link',
  dsaref1: 'dsaref1',
  dsaref2: 'dsaref2'
};

const normalizeHeader = (h) =>
  String(h || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

const nz = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};

// ── File parsing ─────────────────────────────────────────────────────────────

function parseCsv(buffer) {
  const text = buffer.toString('utf8').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(c => String(c).trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.some(c => String(c).trim() !== '')) rows.push(row);
  }
  return rows;
}

async function parseWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const ws = workbook.worksheets[0];
  if (!ws) return [];
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = [];
    for (let c = 1; c <= row.cellCount; c++) {
      const v = row.getCell(c).value;
      if (v instanceof Date) {
        // Excel date cells: keep the calendar date instead of dropping the value.
        // Date-time cells (e.g. CREATION_DATE_TIME) also keep their clock time;
        // ExcelJS returns the sheet's wall-clock time in the UTC fields.
        if (Number.isNaN(v.getTime())) {
          vals.push('');
        } else {
          const iso = v.toISOString();
          const hasTime = v.getUTCHours() || v.getUTCMinutes() || v.getUTCSeconds();
          vals.push(hasTime ? `${iso.slice(0, 10)} ${iso.slice(11, 19)}` : iso.slice(0, 10));
        }
      } else if (v && typeof v === 'object' && (v.error || v.result?.error)) {
        // Error cells such as #N/A (typed in or a formula result): keep the text the sheet shows.
        vals.push(String(v.error || v.result.error));
      } else if (v && typeof v === 'object') {
        vals.push(v.text ?? v.result ?? v.richText?.map(t => t.text).join('') ?? '');
      } else {
        vals.push(v === null || v === undefined ? '' : v);
      }
    }
    rows.push(vals);
  });
  return rows;
}

function rowsToObjects(matrix) {
  if (!matrix.length) return { headers: [], records: [] };
  const headers = matrix[0].map(h => String(h ?? '').trim());
  const normToHeader = {};
  headers.forEach(h => { normToHeader[normalizeHeader(h)] = h; });
  const records = [];
  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i];
    const rec = {};
    let hasValue = false;
    headers.forEach((h, idx) => {
      if (!h) return;
      const v = nz(cells[idx]);
      if (v !== null) hasValue = true;
      rec[h] = v;
    });
    if (hasValue) records.push(rec);
  }
  return { headers, records, normToHeader };
}

// ── Final Decision Status → our status and the Final form's "Final Card Approve" value ──
const MIS_DECISIONS = {
  approved: { status: 'approved', finalStatus: 'approve' },
  rejected: { status: 'rejected', finalStatus: 'decline' },
  in_process: { status: TARGET_STATUS, finalStatus: 'in process' }
};
function mapDecisionStatus(raw) {
  const kind = classifyDecision(raw);
  if (kind === 'approved' || kind === 'rejected') return MIS_DECISIONS[kind];
  // Only texts known to mean "still open"; any other text changes nothing
  return /HOLD|PROGRESS|PROCESS|REVIEW|VERIF|PEND/i.test(String(raw || '')) ? MIS_DECISIONS.in_process : null;
}

// ── Controller ───────────────────────────────────────────────────────────────
const bulkUploadHdfcMis = async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) return error(res, 'No file uploaded. Please attach an .xlsx, .xls or .csv file.', 400);

    const originalName = String(file.originalname || '').toLowerCase();
    const isCsv = file.mimetype === 'text/csv' || originalName.endsWith('.csv');
    const isExcel = /\.(xlsx|xls)$/.test(originalName) ||
      /spreadsheet|excel/.test(file.mimetype || '');

    if (!isCsv && !isExcel) {
      return error(res, 'Unsupported file type. Please upload an Excel (.xlsx/.xls) or CSV (.csv) file.', 400);
    }

    let matrix;
    try {
      matrix = isCsv ? parseCsv(file.buffer) : await parseWorkbook(file.buffer);
    } catch (parseErr) {
      logger.warn('[HDFC MIS UPLOAD] File parse failed:', parseErr.message);
      return error(res, 'Could not parse the uploaded file. For legacy .xls files please re-save as .xlsx or .csv.', 400);
    }

    const { records, normToHeader } = rowsToObjects(matrix);
    if (!records.length) {
      return error(res, 'No data rows found in the uploaded file.', 400);
    }

    // Resolve each record's canonical MIS values (non-empty cells only)
    const parsedRows = [];
    for (const rec of records) {
      const mis = {};
      let appNo = null;
      for (const [normKey, misKey] of Object.entries(MIS_FIELDS)) {
        const header = normToHeader[normKey];
        if (!header) continue;
        const val = nz(rec[header]);
        if (val !== null) mis[misKey] = val;
      }
      const appNoHeader = normToHeader['appno'];
      appNo = appNoHeader ? nz(rec[appNoHeader]) : null;
      parsedRows.push({ appNo, mis });
    }

    const appNos = [...new Set(parsedRows.map(r => r.appNo).filter(Boolean).map(s => s.toLowerCase()))];

    // Batch-match HDFC applications only
    const appMap = new Map();
    const statusById = new Map();
    if (appNos.length) {
      const { rows } = await query(
        `SELECT a.id, a.status::text AS status,
                LOWER(TRIM(a.app_number)) AS k_app,
                LOWER(TRIM(COALESCE(a.application_number, ''))) AS k_appnum,
                LOWER(TRIM(COALESCE(a.bank_application_number, ''))) AS k_bankapp,
                LOWER(TRIM(COALESCE(a.bank_ref_number, ''))) AS k_bankref
         FROM applications a
         LEFT JOIN products p ON p.id = a.product_id
         LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
         WHERE (
           LOWER(TRIM(a.app_number)) = ANY($1::text[])
           OR LOWER(TRIM(COALESCE(a.application_number, ''))) = ANY($1::text[])
           OR LOWER(TRIM(COALESCE(a.bank_application_number, ''))) = ANY($1::text[])
           OR LOWER(TRIM(COALESCE(a.bank_ref_number, ''))) = ANY($1::text[])
         )
         AND (
           COALESCE(a.bank_id, p.bank_id)::text = $2
           OR b.id::text = $2
           OR (b.name ILIKE '%hdfc%' AND b.name NOT ILIKE '%tata%')
         )`,
        [appNos, HDFC_BANK_ID]
      );
      for (const r of rows) {
        statusById.set(r.id, r.status);
        for (const k of [r.k_app, r.k_appnum, r.k_bankapp, r.k_bankref]) {
          if (k) appMap.set(k, r.id);
        }
      }
    }

    const client = await getClient();
    let matched = 0;
    let skipped = 0;
    let failed = 0;
    const skippedSamples = [];

    try {
      await client.query('BEGIN');
      const keepReasons = await loadKeepReasons(client, [...statusById.keys()]);

      for (const { appNo, mis } of parsedRows) {
        const key = appNo ? appNo.toLowerCase() : null;
        const applicationId = key ? appMap.get(key) : null;

        if (!applicationId) {
          skipped++;
          if (appNo && skippedSamples.length < 50) skippedSamples.push(appNo);
          continue;
        }

        const hasData = Object.keys(mis).length > 0;
        if (!hasData) { skipped++; continue; }

        const misPayload = { ...mis, last_mis_upload_at: new Date().toISOString() };
        const decision = mapDecisionStatus(mis.final_decision_status);
        // The bank's decision is always saved. Our own status stays when it is already approved and the bank still is
        // deciding (moved back below where that is allowed) or approves too, and when App File is Yes or money was paid.
        const newStatus = decision && !keepReasons.has(applicationId)
          && !(isApprovalStatus(statusById.get(applicationId)) && decision.status !== 'rejected') ? decision.status : null;
        const arnNo = mis.arn_number || null;
        const commText = mis.communication_text || null;
        const declineCat = mis.decline_category || null;

        // Strict non-null partial update: SET clauses are only emitted for
        // fields that arrived non-empty in this row.
        const sets = [
          `hdfc_mis_details = COALESCE(hdfc_mis_details, '{}'::jsonb) || $2::jsonb`,
          `updated_at = NOW()`
        ];
        const params = [applicationId, JSON.stringify(misPayload)];
        let idx = 3;

        if (arnNo) {
          sets.push(`bank_ref_number = $${idx++}`);
          params.push(arnNo.slice(0, 100));
        }
        if (decision) {
          sets.push(`final_status = $${idx++}`);
          params.push(decision.finalStatus);
        }
        if (newStatus) {
          sets.push(`status = $${idx++}`);
          params.push(newStatus);
          sets.push(`status_history = COALESCE(status_history, '[]'::jsonb) || jsonb_build_object('status', $${idx++}::text, 'at', NOW(), 'by', 'HDFC_MIS_UPLOAD', 'source', 'hdfc_mis')`);
          params.push(newStatus);
        }
        if (commText) {
          // Append bank remark only when it does not already contain the text
          sets.push(
            `bank_remark = CASE
               WHEN COALESCE(bank_remark, '') = '' THEN $${idx}
               WHEN bank_remark ILIKE '%' || $${idx} || '%' THEN bank_remark
               ELSE bank_remark || E'\\n' || $${idx}
             END`
          );
          params.push(commText.slice(0, 4000));
          idx++;
        }
        if (declineCat) {
          sets.push(`decline_category = $${idx++}`);
          params.push(declineCat.slice(0, 255));
        }

        // One savepoint per row: a row that cannot be saved never cancels the others
        await client.query('SAVEPOINT mis_row');
        try {
          await client.query(
            `UPDATE applications SET ${sets.join(', ')} WHERE id = $1`,
            params
          );
          if (decision) {
            await client.query('UPDATE physical_application_details SET final_status = $2 WHERE application_id = $1', [applicationId, decision.finalStatus]);
            if (decision === MIS_DECISIONS.in_process) {
              await moveBackInProcessApprovals(client, { ids: [applicationId], source: 'hdfc_mis', userId: req.user?.id || null });
            }
            statusById.set(applicationId, newStatus || statusById.get(applicationId));
          }
          await client.query('RELEASE SAVEPOINT mis_row');
          matched++;
        } catch (rowErr) {
          await client.query('ROLLBACK TO SAVEPOINT mis_row');
          failed++;
          logger.warn('[HDFC MIS UPLOAD] Row not saved:', rowErr.message);
        }
      }

      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    return success(res, {
      total_rows: parsedRows.length,
      matched_updated: matched,
      unmatched_or_non_hdfc_skipped: skipped,
      failed,
      skipped_app_numbers: skippedSamples
    }, `HDFC MIS upload complete: ${matched} application(s) updated, ${skipped} row(s) skipped${failed ? `, ${failed} row(s) could not be saved` : ''}.`);
  } catch (err) {
    logger.error('[HDFC MIS UPLOAD] Error:', err);
    return error(res, err.message || 'Bulk HDFC MIS upload failed', 500);
  }
};

module.exports = { bulkUploadHdfcMis, parseCsv, parseWorkbook };
