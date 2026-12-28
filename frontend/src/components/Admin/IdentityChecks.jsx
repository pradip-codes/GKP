import { useEffect, useState } from 'react';
import api from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';

const TITLES = { pan: 'PAN', aadhaar: 'Aadhaar', bank: 'Bank account', gst: 'GST' };
const RESULTS = {
  verified: ['✓ Valid, name matches', 'green'],
  no_name: ['✓ Valid, no name returned', 'gold'],
  different_name: ['⚠ Valid, but the name is different', 'gold'],
  failed: ['✕ Not valid', 'red'],
  not_checked: ['Not checked yet', 'textLight'],
  no_details: ['No valid number saved', 'textLight'],
};

// Aadhaar needs the person's own OTP, so a reviewer cannot check it
const canCheck = (c) => c.status === 'not_checked' && c.kind !== 'aadhaar';

/** Document results for the person reviewing a partner, an employee or an application. Give it a key per person. */
export default function IdentityChecks({ person, id }) {
  const { C } = useTheme();
  const [checks, setChecks] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const url = `/verification/people/${person}/${id}`;

  useEffect(() => {
    let current = true;
    api.get(url)
      .then(res => { if (current) setChecks(res.data.data); })
      .catch(err => { if (current) setError([403, 404].includes(err.response?.status) ? 'hidden' : err.response?.data?.message || 'Could not load the checks.'); });
    return () => { current = false; };
  }, [url]);

  const checkNow = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = (await api.post(url)).data;
      setChecks(data);
      if (data.some(canCheck)) setError('Verification could not be completed. Please try again later.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not run the checks.');
    } finally {
      setBusy(false);
    }
  };

  if (error === 'hidden') return null; // not a reviewer, or a lead without an application
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '10px', padding: '12px', fontSize: '13px', color: C.text }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
        <strong>Document verification</strong>
        {checks?.some(c => canCheck(c) || c.status === 'failed') && (
          <button type="button" onClick={checkNow} disabled={busy} style={{ padding: '5px 10px', borderRadius: '8px', border: 'none', background: C.primaryButton, color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
            {busy ? 'Checking...' : 'Check now'}
          </button>
        )}
      </div>
      {!checks && !error && <div style={{ color: C.textLight }}>Loading...</div>}
      {checks?.map(c => (
        <div key={c.kind} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 12px', padding: '4px 0' }}>
          <span>{TITLES[c.kind]}{c.registered_name && <span style={{ color: C.textMid }}> · registered to <strong>{c.registered_name}</strong></span>}</span>
          <span style={{ fontWeight: 700, color: C[RESULTS[c.status][1]] }}>{c.kind === 'aadhaar' && c.status === 'not_checked' ? 'Not verified by OTP' : RESULTS[c.status][0]}</span>
        </div>
      ))}
      {error && <div role="alert" style={{ color: C.red, marginTop: '4px' }}>{error}</div>}
    </div>
  );
}
