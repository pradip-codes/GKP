import React, { useState } from 'react';
import api from '../../../services/api';
import { useTheme, makeS } from '../../../contexts/ThemeContext';

const BANK_FIELDS = [['account_number', 'Account number'], ['ifsc', 'IFSC'], ['holder', 'Account holder name']];
const CHECKS = [
  { id: 'pan', label: 'PAN', fields: [['pan', 'PAN number']] },
  { id: 'bank', label: 'Bank Account', fields: BANK_FIELDS },
  { id: 'bank-penny-drop', label: 'Bank (Penny Drop)', fields: BANK_FIELDS, note: 'This deposits a small amount in the account to confirm it.' },
  { id: 'aadhaar', label: 'Aadhaar', fields: [['aadhaar', 'Aadhaar number']], first: 'aadhaar-otp', firstLabel: 'Send OTP', key: 'ref_id', second: ['otp', 'OTP received by the person'] },
  { id: 'gst', label: 'GST', fields: [['gstin', 'GSTIN']] },
  { id: 'licence', label: 'Driving Licence', fields: [['licence', 'Licence number'], ['birth_date', 'Date of birth', 'date']], first: 'licence-request', firstLabel: 'Start check', key: 'request_no' },
];
const title = (key) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export default function VerificationPage() {
  const { C } = useTheme();
  const S = makeS(C);
  const [active, setActive] = useState(CHECKS[0]);
  const [form, setForm] = useState({});
  const [consent, setConsent] = useState(false);
  const [reference, setReference] = useState(''); // from the first of two steps
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const open = (check) => { setActive(check); setForm({}); setConsent(false); setReference(''); setResult(null); setError(''); };
  const waiting = Boolean(active.first) && !reference;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(''); setResult(null);
    try {
      const { data } = await api.post(`/verification/${waiting ? active.first : active.id}`, {
        ...form, consent, ...(reference ? { [active.key]: reference } : {}),
      });
      if (waiting) setReference(data.data[active.key]);
      else setResult(data.data);
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'The check could not be made.');
    } finally {
      setBusy(false);
    }
  };

  const input = ([name, label, type = 'text'], locked) => (
    <div key={name}>
      <label htmlFor={`vf-${name}`} style={S.label}>{label}</label>
      <input id={`vf-${name}`} type={type} required autoComplete="off" disabled={busy || locked} value={form[name] || ''} style={S.input}
        onChange={(e) => { setForm((f) => ({ ...f, [name]: e.target.value })); setResult(null); }} />
    </div>
  );

  return (
    <div style={{ ...S.card, maxWidth: '640px', margin: '0 auto' }}>
      <h2 style={{ fontSize: '20px', fontWeight: 800, color: C.text, margin: '0 0 16px' }}>Verification</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '18px' }}>
        {CHECKS.map((check) => (
          <button key={check.id} type="button" disabled={busy} aria-pressed={active.id === check.id} onClick={() => open(check)}
            style={{ padding: '9px 14px', borderRadius: '10px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '13px', fontWeight: 700, border: `1px solid ${active.id === check.id ? C.primary : C.border}`, background: active.id === check.id ? C.primary : C.bgSecondary, color: active.id === check.id ? '#fff' : C.text }}>
            {check.label}
          </button>
        ))}
      </div>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {active.note && <p style={{ margin: 0, fontSize: '13px', color: C.textMid }}>{active.note}</p>}
        {active.fields.map((field) => input(field, Boolean(reference)))}
        {reference && active.second && input(active.second)}
        <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', color: C.text }}>
          <input type="checkbox" required checked={consent} disabled={busy} onChange={(e) => setConsent(e.target.checked)} />
          The person has agreed to this check.
        </label>
        <div style={{ display: 'flex', gap: '10px' }}>
          {reference && <button type="button" disabled={busy} onClick={() => open(active)} style={S.btn('outline')}>Start again</button>}
          <button type="submit" disabled={busy} style={{ ...S.btn('primary'), flex: 1, opacity: busy ? 0.6 : 1 }}>
            {busy ? 'Checking...' : waiting ? active.firstLabel : reference && !active.second ? 'Get result' : 'Verify'}
          </button>
        </div>
      </form>
      {error && <p role="alert" style={{ color: '#DC2626', fontSize: '14px', fontWeight: 600, margin: '14px 0 0' }}>{error}</p>}
      {result && (
        <div role="status" style={{ marginTop: '16px', padding: '14px', borderRadius: '10px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '14px' }}>
          <strong style={{ color: result.verified ? C.green : '#DC2626' }}>{result.verified ? 'Verified' : 'Not verified'}</strong>
          {!result.verified && <div style={{ marginTop: '6px' }}>{result.message}</div>}
          {Object.entries(result.details).filter(([, value]) => value).map(([key, value]) => (
            <div key={key} style={{ marginTop: '6px', overflowWrap: 'anywhere' }}><span style={{ color: C.textMid }}>{title(key)}:</span> {value}</div>
          ))}
        </div>
      )}
    </div>
  );
}
