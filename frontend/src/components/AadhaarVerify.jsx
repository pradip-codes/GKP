import { useEffect, useState } from 'react';
import api from '../services/api';
import { useTheme } from '../contexts/ThemeContext';

const LONG = { timeout: 60000 };

/**
 * Aadhaar OTP, shown under the field that takes the number. Pass the number as `key` too, so editing it starts again.
 * onDone(aadhaar) is called when it is verified, or when verification is unavailable, so nobody gets stuck.
 * verifyUrl: where the OTP is checked. required: Aadhaar must be verified, so an outage does not count as done.
 */
export default function AadhaarVerify({ aadhaar, identity, onDone, verifyUrl = '/verification/aadhaar/verify', required = false }) {
  const { C } = useTheme();
  const [refId, setRefId] = useState('');
  const [otp, setOtp] = useState('');
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (seconds <= 0) return undefined;
    const timer = setTimeout(() => setSeconds(s => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  if (!/^[2-9]\d{11}$/.test(aadhaar)) return null;
  if (verified) return <div role="status" style={{ marginTop: '6px', fontSize: '12px', fontWeight: 700, color: C.green }}>✓ Aadhaar verified</div>;

  const finish = () => { setVerified(true); onDone(aadhaar); };
  const attempt = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      const status = err.response?.status;
      if (!status || status >= 500) {
        if (!required) onDone(aadhaar);
        setError(`Aadhaar could not be verified right now. ${required ? 'Please try again later.' : 'You can continue.'}`);
      } else setError(err.response.data?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const send = () => attempt(async () => {
    const { data } = (await api.post('/verification/aadhaar/otp', { aadhaar, ...identity?.() }, LONG)).data;
    if (data.verified) {
      // Verified earlier: no OTP is needed, but the KYC page still has to save the number
      if (required) await api.post(verifyUrl, { aadhaar, ...identity?.() }, LONG);
      return finish();
    }
    setRefId(data.ref_id);
    setOtp('');
    setSeconds(60);
  });
  const check = () => attempt(async () => {
    await api.post(verifyUrl, { aadhaar, ref_id: refId, otp, ...identity?.() }, LONG);
    finish();
  });
  const button = (disabled) => ({ padding: '7px 12px', borderRadius: '8px', border: `1px solid ${C.primary}`, background: 'transparent', color: C.primary, fontSize: '12px', fontWeight: 700, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.6 : 1 });

  return (
    <div style={{ marginTop: '6px', fontSize: '12px', color: C.textMid }}>
      {refId && <div style={{ marginBottom: '6px' }}>Enter the OTP sent to the mobile number linked with this Aadhaar.</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {refId && (
          <>
            <input aria-label="Aadhaar OTP" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
              style={{ width: '110px', padding: '7px 10px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, letterSpacing: '3px' }} />
            <button type="button" onClick={check} disabled={busy || otp.length < 6} style={button(busy || otp.length < 6)}>{busy ? 'Please wait...' : 'Verify OTP'}</button>
          </>
        )}
        <button type="button" onClick={send} disabled={busy || seconds > 0} style={button(busy || seconds > 0)}>
          {seconds > 0 ? `Resend in ${seconds}s` : refId ? 'Resend OTP' : busy ? 'Sending...' : 'Verify Aadhaar'}
        </button>
      </div>
      {error && <div role="alert" style={{ color: C.red, marginTop: '4px' }}>{error}</div>}
    </div>
  );
}
