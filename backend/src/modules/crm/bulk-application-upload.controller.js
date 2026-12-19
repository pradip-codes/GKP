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
 *                            blocks the others) and returns the same report.
 *
 * Deliberately NOT updatable from a file: identity data (customer name, mobile, PAN, email,
 * address), product/bank, status and money fields (status, approved / commission amounts) —
 * those drive commission and wallet flows that must go through their own screens.
 */
const { query, getClient } = require('../../config/database');
const { success, error } = require('../../utils/response/response');
const logger = require('../../config/logger');
const { parseCsv, parseWorkbook } = require('./hdfc-mis-upload.controller.js');

const MAX_ROWS = 5000;
const MAX_REPORT_ROWS = 2000;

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
  { label: 'VKYC Link', columns: ['vkyc_url'], headers: ['vkyclink', 'kyclink', 'vkycurl'], type: 'url' },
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
    for (const key of ID_HEADERS) {
      idIndex = headers.findIndex(h => normalizeHeader(h) === key);
      if (idIndex !== -1) break;
    }
    if (idIndex === -1) {
      return error(res, 'No "Application ID" column found. Add a column named "Application ID" (or "Application No") with values like APP2026121542502.', 400);
    }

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
    const usedFields = new Set();
    headers.forEach((h, idx) => {
      if (idx === idIndex || !h) return;
      const field = HEADER_TO_FIELD.get(normalizeHeader(stripBankPrefix(h)));
      const storable = field && field.columns.some(c => tableCols.applications.has(c) || tableCols.physical_application_details.has(c));
      if (field && storable && !usedFields.has(field.label)) {
        usedFields.add(field.label);
        recognised.push({ index: idx, header: h, field });
      } else {
        ignored.push(h);
      }
    });
    if (!recognised.length) {
      return error(res, 'No updatable columns found in the file. Use the column names from the Export file (e.g. "KYC Stage", "Final Status", "Bank Remark").', 400);
    }

    // ── Rows → application ids ──────────────────────────────────────────────
    const parsed = [];
    for (let i = 1; i < matrix.length; i++) {
      const cells = matrix[i] || [];
      if (!cells.some(c => String(c ?? '').trim() !== '')) continue;
      const values = {};
      recognised.forEach(({ index, field }) => {
        const v = cellValue(cells[index]);
        if (v !== null) values[field.label] = v;
      });
      parsed.push({ rowNumber: i + 1, appId: cellValue(cells[idIndex]), values });
    }

    const keys = [...new Set(parsed.map(r => r.appId).filter(Boolean).map(s => s.toLowerCase()))];
    const appByKey = new Map();
    const current = new Map();
    if (keys.length) {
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

    // ── Build the plan per row ──────────────────────────────────────────────
    const seen = new Map();
    const report = [];
    const counts = { total_rows: parsed.length, matched: 0, not_found: 0, missing_id: 0, duplicate: 0, to_update: 0, no_change: 0, updated: 0, failed: 0 };

    for (const r of parsed) {
      const entry = { row: r.rowNumber, application_id: r.appId || '', status: '', changes: [], errors: [] };
      report.push(entry);

      if (!r.appId) { entry.status = 'missing_id'; counts.missing_id++; continue; }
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

        let tooLong = false;
        const targets = [];
        for (const col of field.columns) {
          for (const table of ['applications', 'physical_application_details']) {
            if (table === 'physical_application_details' && !padRow) continue;
            const meta = tableCols[table].get(col);
            if (!meta) continue;
            if (meta.character_maximum_length && value.length > meta.character_maximum_length) tooLong = meta.character_maximum_length;
            targets.push({ table, col });
          }
        }
        if (tooLong) { entry.errors.push(`${field.label}: value is longer than ${tooLong} characters — skipped.`); continue; }
        if (!targets.length) continue;

        const oldPrimary = padRow && cellValue(padRow[field.columns[0]]) !== null
          ? padRow[field.columns[0]]
          : aRow[field.columns[0]];
        const differs = targets.some(({ table, col }) => {
          const src = table === 'applications' ? aRow : padRow;
          const oldVal = field.type === 'date' && src[col] ? String(src[col]).slice(0, 10) : src[col];
          return !sameValue(oldVal, value);
        });
        if (!differs) continue;

        targets.forEach(({ table, col }) => { sets[table][col] = value; });
        entry.changes.push({
          field: field.label,
          old: oldPrimary === null || oldPrimary === undefined ? '' : String(field.type === 'date' ? String(oldPrimary).slice(0, 10) : oldPrimary),
          new: value
        });
      }

      entry._sets = sets;
      entry._appId = app.id;
      if (entry.changes.length) { entry.status = 'update'; counts.to_update++; } else { entry.status = 'no_change'; counts.no_change++; }
    }

    // ── Apply ───────────────────────────────────────────────────────────────
    if (mode === 'apply' && counts.to_update) {
      const client = await getClient();
      try {
        await client.query('BEGIN');
        for (const entry of report) {
          if (entry.status !== 'update') continue;
          await client.query('SAVEPOINT bulk_row');
          try {
            for (const table of ['applications', 'physical_application_details']) {
              const cols = Object.keys(entry._sets[table]);
              if (!cols.length) continue;
              const params = [entry._appId];
              const assigns = cols.map(col => { params.push(entry._sets[table][col]); return `"${col}" = $${params.length}`; });
              if (tableCols[table].has('updated_at')) assigns.push('updated_at = NOW()');
              const where = table === 'applications' ? 'id = $1' : 'application_id = $1';
              await client.query(`UPDATE ${table} SET ${assigns.join(', ')} WHERE ${where}`, params);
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
        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
      } finally {
        client.release();
      }
      logger.info('[BULK APP UPLOAD] Applied', {
        userId: req.user?.id, file: file.originalname, updated: counts.updated, failed: counts.failed, not_found: counts.not_found
      });
    }

    report.forEach(e => { delete e._sets; delete e._appId; });

    const message = mode === 'apply'
      ? `${counts.updated} application(s) updated, ${counts.no_change} unchanged, ${counts.not_found} not found${counts.failed ? `, ${counts.failed} failed` : ''}.`
      : `Preview: ${counts.to_update} application(s) will be updated, ${counts.no_change} unchanged, ${counts.not_found} not found.`;

    return success(res, {
      mode,
      ...counts,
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

module.exports = { bulkUploadApplications, FIELDS, parseDateValue, stripBankPrefix, cellValue };
