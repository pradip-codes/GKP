import React, { useState } from 'react';

export const HDFC_BANK_ID = 'f0b5742d-f04d-4a91-b162-6009ddf6e345';

// Same order and names as the HDFC bank dump file.
const HDFC_DUMP_FIELDS = [
  ['application_reference_number', 'APPLICATION_REFERENCE_NUMBER'],
  ['creation_date_time', 'CREATION_DATE_TIME', 'datetime'],
  ['customer_type', 'CUSTOMER_TYPE'],
  ['customer_name', 'CUSTOMER_NAME'],
  ['state', 'STATE'],
  ['pin_code', 'PIN_CODE'],
  ['sm_code', 'SM_CODE'],
  ['lc1_code', 'LC1_CODE'],
  ['lc2_code', 'LC2_CODE'],
  ['lg_code', 'LG_CODE'],
  ['variable_value', 'VARIABLE_VALUE'],
  ['ipa_status', 'IPA_STATUS'],
  ['dap_final_flag', 'DAP_FINAL_FLAG'],
  ['idcom_status', 'IDCOM_STATUS'],
  ['vkyc_status', 'VKYC_STATUS'],
  ['vkyc_consent_date', 'VKYC_CONSENT_DATE', 'datetime'],
  ['vkyc_expiry_date', 'VKYC_EXPIRY_DATE', 'datetime'],
  ['capture_link', 'CAPTURE_LINK', 'url'],
  ['promo_code', 'PROMO_CODE'],
  ['product_code', 'PRODUCT_CODE'],
  ['final_decision', 'FINAL_DECISION'],
  ['final_decision_date', 'FINAL_DECISION_DATE', 'datetime'],
  ['current_stage', 'CURRENT_STAGE'],
  ['decline_code', 'DECLINE_CODE'],
  ['decline_description', 'DECLINE_DESCRIPTION'],
  ['company_name', 'COMPANY_NAME'],
  ['bkyc_status_reason', 'BKYC Status Reason'],
  ['kyc_status', 'KYC Status'],
  ['decision_month', 'Decision Month'],
  ['product_des', 'Product Des'],
  ['card_type', 'Card Type'],
  ['card_activation_status', 'Card Activation Status'],
  ['application_no', 'Application No'],
  ['source_channel', 'Source Channel'],
  ['merged_defect_codes', 'Merged Defect Codes'],
  ['final_dap', 'Final DAP'],
  ['submission_date', 'Submission Date', 'datetime'],
  ['decision_filler_3', 'Decision Filler 3']
];

const formatDateTime = (v) => {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const hasTime = !/^\d{4}-\d{2}-\d{2}$/.test(String(v).trim());
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit', month: 'short', year: 'numeric',
    ...(hasTime ? { hour: '2-digit', minute: '2-digit', hour12: true } : {})
  });
};

/**
 * HDFC bank dump fields for one application.
 * Renders nothing unless the server sent `hdfc_dump`, which it does only for
 * applications whose bank is HDFC Bank (f0b5742d-f04d-4a91-b162-6009ddf6e345).
 */
export default function HdfcBankDumpDetails({ dump, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!dump || typeof dump !== 'object') return null;

  const filled = HDFC_DUMP_FIELDS.filter(([key]) => dump[key] != null && dump[key] !== '').length;

  return (
    <div style={{ background: '#ffffff', border: '1px solid #bfdbfe', borderRadius: '14px', marginBottom: '20px', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '12px 16px', background: '#eff6ff', border: 'none', cursor: 'pointer', textAlign: 'left' }}
      >
        <span style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#1e3a8a', textTransform: 'uppercase', letterSpacing: '0.4px' }}>HDFC Bank Details</span>
          <span style={{ fontSize: '11px', color: '#475569', fontWeight: 600 }}>
            From the HDFC bank dump · {filled} of {HDFC_DUMP_FIELDS.length} fields filled
          </span>
        </span>
        <span style={{ fontSize: '12px', fontWeight: 800, color: '#2563eb', whiteSpace: 'nowrap' }}>{open ? 'Hide ▲' : 'Show ▼'}</span>
      </button>

      {open && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '1px', background: '#e2e8f0' }}>
          {HDFC_DUMP_FIELDS.map(([key, label, type]) => {
            const raw = dump[key];
            const empty = raw == null || raw === '';
            let value = empty ? '—' : String(raw);
            if (!empty && type === 'datetime') value = formatDateTime(raw);
            return (
              <div key={key} style={{ background: '#ffffff', padding: '9px 12px', minWidth: 0 }}>
                <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '3px' }}>{label}</div>
                {!empty && type === 'url' && /^https?:\/\//i.test(value) ? (
                  <a href={value} target="_blank" rel="noopener noreferrer" style={{ fontSize: '12.5px', fontWeight: 700, color: '#2563eb', wordBreak: 'break-all' }}>Open link</a>
                ) : (
                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: empty ? '#94a3b8' : '#0f172a', wordBreak: 'break-word' }}>{value}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
