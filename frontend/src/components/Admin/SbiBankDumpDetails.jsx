import React, { useState } from 'react';

export const SBI_BANK_ID = 'e7c2c604-139d-4fcf-a87c-695633535a02';

// Same order and names as the SBI bank dump file.
export const SBI_DUMP_FIELDS = [
  ['application_number', 'APPLICATION_NUMBER'],
  ['promo_code', 'PROMO_CODE'],
  ['card_type', 'CARD_TYPE'],
  ['source_code', 'SOURCE_CODE'],
  ['application_status', 'APPLICATION_STATUS'],
  ['resi_city', 'RESI_CITY'],
  ['emp_designation', 'EMP_DESIGNATION'],
  ['appl_file_sent_date', 'APPL_FILE_SENT_DATE', 'date'],
  ['sub_channel_name', 'Sub CHANNEL_NAME']
];

// Dump key → application column(s), first non-empty wins.
// Mirrors backend/src/utils/helpers/sbiDump.js; used when the server did not send `sbi_dump`.
const SBI_DUMP_SOURCE_COLUMNS = {
  application_number: ['bank_application_number', 'bank_ref_number'],
  promo_code: ['promo_code'],
  card_type: ['card_type'],
  source_code: ['source_code'],
  application_status: ['bank_application_status'],
  resi_city: ['city'],
  emp_designation: ['designation'],
  appl_file_sent_date: ['appl_file_sent_date'],
  sub_channel_name: ['sub_channel_name']
};

const isBlank = (v) => v == null || (typeof v !== 'object' && String(v).trim() === '');

// SBI group companies whose names contain "SBI" but that are not SBI Card / SBI bank.
const NON_CARD_SBI = /life|general|insurance|mutual|securities|caps/i;

/** True for SBI (card) applications: the SBI bank id, or a bank named SBI / State Bank. */
export const isSbiBankApplication = (app) => {
  if (!app) return false;
  if (String(app.bank_id || app.bank?.id || '').toLowerCase() === SBI_BANK_ID) return true;
  const bank = String(app.bank_name || app.bank?.name || app.bank_code || '');
  return /sbi|state bank/i.test(bank) && !NON_CARD_SBI.test(bank);
};

/** SBI dump values for an application: the server's `sbi_dump` when sent, else read from the application row. */
export const resolveSbiDumpValues = (app) => {
  if (!app || typeof app !== 'object') return {};
  const sent = app.sbi_dump && typeof app.sbi_dump === 'object' ? app.sbi_dump : {};
  const out = {};
  Object.entries(SBI_DUMP_SOURCE_COLUMNS).forEach(([key, cols]) => {
    if (!isBlank(sent[key])) { out[key] = sent[key]; return; }
    const col = cols.find((c) => !isBlank(app[c]));
    out[key] = col ? app[col] : null;
  });
  return out;
};

/** A DATE value as "01 Dec 2026" (India time), from "2026-12-01" or an ISO timestamp. */
export const formatSbiDate = (v) => {
  const s = String(v ?? '').trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00+05:30`) : new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
};

/** Display text for one SBI dump field ('' when empty). */
export const formatSbiDumpValue = (raw, type) => {
  if (isBlank(raw)) return '';
  return type === 'date' ? formatSbiDate(raw) : String(raw).trim();
};

/**
 * SBI bank dump fields for one application.
 * Renders nothing unless `dump` is an object, which the server sends only for
 * SBI applications, and never to external partners.
 */
export default function SbiBankDumpDetails({ dump, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!dump || typeof dump !== 'object') return null;

  const filled = SBI_DUMP_FIELDS.filter(([key]) => !isBlank(dump[key])).length;

  return (
    <div style={{ background: '#ffffff', border: '1px solid #bae6fd', borderRadius: '14px', marginBottom: '20px', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '12px 16px', background: '#f0f9ff', border: 'none', cursor: 'pointer', textAlign: 'left' }}
      >
        <span style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#075985', textTransform: 'uppercase', letterSpacing: '0.4px' }}>SBI Bank Details</span>
          <span style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            From the SBI bank dump · {filled} of {SBI_DUMP_FIELDS.length} fields filled
          </span>
        </span>
        <span style={{ fontSize: '12px', fontWeight: 800, color: '#0284c7', whiteSpace: 'nowrap' }}>{open ? 'Hide ▲' : 'Show ▼'}</span>
      </button>

      {open && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1px', background: '#e2e8f0' }}>
          {SBI_DUMP_FIELDS.map(([key, label, type]) => {
            const value = formatSbiDumpValue(dump[key], type);
            return (
              <div key={key} style={{ background: '#ffffff', padding: '9px 12px', minWidth: 0 }}>
                <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '3px' }}>{label}</div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: value ? '#0f172a' : '#94a3b8', wordBreak: 'break-word', fontFamily: key === 'application_number' ? 'monospace' : undefined }}>{value || '—'}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
