import React, { useState } from 'react';

// Same order and names as the Axis Bank dump file.
export const AXIS_DUMP_FIELDS = [
  ['application_no', 'APPLICATION_NO'],
  ['intro_date', 'INTRO DATE', 'date'],
  ['blaze_output', 'BLAZE_OUTPUT'],
  ['name', 'NAME'],
  ['card_type', 'CARDTYPE'],
  ['channel', 'CHANNEL'],
  ['ipa_status', 'IPA STATUS'],
  ['decline_reason', 'DECLINE REASON'],
  ['final_status', 'FINAL STATUS'],
  ['existing_c', 'EXISTING_C'],
  ['vkyc_status', 'VKYC STATUS'],
  ['core_non_core', 'CORE/NON-CORE'],
  ['etcc_no', 'ETCC NO']
];

// Dump key → application column(s), first non-empty wins.
// Mirrors backend/src/utils/helpers/axisDump.js; used when the server did not send `axis_dump`.
const AXIS_DUMP_SOURCE_COLUMNS = {
  application_no: ['bank_application_number', 'bank_ref_number'],
  intro_date: ['intro_date'],
  blaze_output: ['blaze_output'],
  name: ['customer_name'],
  card_type: ['card_type'],
  channel: ['source_channel'],
  ipa_status: ['ipa_stage'],
  decline_reason: ['decline_reason'],
  final_status: ['bank_final_status'],
  existing_c: ['customer_type'],
  vkyc_status: ['vkyc_stage'],
  core_non_core: ['core_non_core'],
  etcc_no: ['etcc_no']
};

const isBlank = (v) => v == null || (typeof v !== 'object' && String(v).trim() === '');

/** True for Axis Bank applications: bank short code AXIS, or a bank named "...Axis...". */
export const isAxisBankApplication = (app) => {
  if (!app) return false;
  const code = String(app.bank_code || app.bank?.short_code || '').trim();
  const bank = String(app.bank_name || app.bank?.name || '');
  return /^axis$/i.test(code) || /axis/i.test(bank);
};

/** Axis dump values for an application: the server's `axis_dump` when sent, else read from the application row. */
export const resolveAxisDumpValues = (app) => {
  if (!app || typeof app !== 'object') return {};
  const sent = app.axis_dump && typeof app.axis_dump === 'object' ? app.axis_dump : {};
  const out = {};
  Object.entries(AXIS_DUMP_SOURCE_COLUMNS).forEach(([key, cols]) => {
    if (!isBlank(sent[key])) { out[key] = sent[key]; return; }
    const col = cols.find((c) => !isBlank(app[c]));
    out[key] = col ? app[col] : null;
  });
  return out;
};

/** A DATE value as "01 Dec 2026" (India time), from "2026-12-01" or an ISO timestamp. */
const formatAxisDate = (v) => {
  const s = String(v ?? '').trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00+05:30`) : new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
};

/** Display text for one Axis dump field ('' when empty). */
export const formatAxisDumpValue = (raw, type) => {
  if (isBlank(raw)) return '';
  return type === 'date' ? formatAxisDate(raw) : String(raw).trim();
};

/**
 * Axis Bank dump fields for one application.
 * Renders nothing unless `dump` is an object, which the server sends only for
 * Axis Bank applications, and never to external partners.
 */
export default function AxisBankDumpDetails({ dump, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!dump || typeof dump !== 'object') return null;

  const filled = AXIS_DUMP_FIELDS.filter(([key]) => !isBlank(dump[key])).length;

  return (
    <div style={{ background: '#ffffff', border: '1px solid #fbcfe8', borderRadius: '14px', marginBottom: '20px', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '12px 16px', background: '#fdf2f8', border: 'none', cursor: 'pointer', textAlign: 'left' }}
      >
        <span style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#831843', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Axis Bank Details</span>
          <span style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            From the Axis Bank dump · {filled} of {AXIS_DUMP_FIELDS.length} fields filled
          </span>
        </span>
        <span style={{ fontSize: '12px', fontWeight: 800, color: '#be185d', whiteSpace: 'nowrap' }}>{open ? 'Hide ▲' : 'Show ▼'}</span>
      </button>

      {open && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1px', background: '#e2e8f0' }}>
          {AXIS_DUMP_FIELDS.map(([key, label, type]) => {
            const value = formatAxisDumpValue(dump[key], type);
            return (
              <div key={key} style={{ background: '#ffffff', padding: '9px 12px', minWidth: 0 }}>
                <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '3px' }}>{label}</div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: value ? '#0f172a' : '#94a3b8', wordBreak: 'break-word', fontFamily: key === 'application_no' ? 'monospace' : undefined }}>{value || '—'}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
