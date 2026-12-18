import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import { useAuthStore } from '../../app/store/authStore';

const POLL_MS = 4000;
const MAX_POLLS = 15; // ~1 minute

const homeFor = (role) => {
  const r = String(role || '').toUpperCase();
  if (r === 'PARTNER' || r === 'TEAM_MEMBER') return { path: '/partner/wallet', label: 'Go to Wallet' };
  if (r === 'SUPER_ADMIN' || r === 'SUB_ADMIN') return { path: '/super-admin/overview', label: 'Go to Dashboard' };
  if (r === 'ADMIN') return { path: '/admin/dashboard', label: 'Go to Dashboard' };
  if (r === 'HR') return { path: '/hr/dashboard', label: 'Go to Dashboard' };
  if (r === 'EMPLOYEE') return { path: '/employee/dashboard', label: 'Go to Dashboard' };
  return { path: '/', label: 'Go to Home' };
};

const VIEW = {
  SUCCESS: { icon: '✓', color: '#067647', bg: '#ECFDF3', title: 'Payment successful' },
  FAILED: { icon: '✕', color: '#B42318', bg: '#FEF3F2', title: 'Payment failed' },
  PENDING: { icon: '⏳', color: '#B54708', bg: '#FFFAEB', title: 'Payment is being confirmed' },
  INITIATED: { icon: '⏳', color: '#B54708', bg: '#FFFAEB', title: 'Payment not completed yet' }
};

/**
 * /payment/status?txnid=... — PayU returns the customer here (via our server).
 * The status shown always comes from our server, which confirms it with PayU.
 */
export default function PaymentStatus() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const txnid = params.get('txnid') || '';
  const [data, setData] = useState(null);
  const [fetchError, setFetchError] = useState('');
  const [polls, setPolls] = useState(0);
  const timer = useRef(null);

  const load = useCallback(() => {
    if (!txnid) return Promise.resolve();
    return api.get(`/payment/payu/status/${encodeURIComponent(txnid)}`)
      .then((res) => { setData(res.data?.data || null); setFetchError(''); })
      .catch((err) => setFetchError(err.response?.data?.message || 'Could not load the payment status.'));
  }, [txnid]);

  useEffect(() => { load(); }, [load]);
  const error = txnid ? fetchError : 'No payment reference found.';

  // Keep checking while PayU has not given a final answer.
  useEffect(() => {
    const status = data?.status;
    const final = status === 'SUCCESS' || status === 'FAILED';
    if (!data || final || polls >= MAX_POLLS) return undefined;
    timer.current = setTimeout(() => { setPolls((n) => n + 1); load(); }, POLL_MS);
    return () => clearTimeout(timer.current);
  }, [data, polls, load]);

  const home = homeFor(user?.role);
  const view = VIEW[data?.status] || VIEW.PENDING;
  const stillChecking = data && !['SUCCESS', 'FAILED'].includes(data.status) && polls < MAX_POLLS;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F9FAFB', padding: 20, fontFamily: "'Inter', sans-serif" }}>
      <div style={{ width: '100%', maxWidth: 440, background: '#fff', borderRadius: 16, boxShadow: '0 10px 30px rgba(16,24,40,0.08)', padding: 28, textAlign: 'center' }}>
        {error ? (
          <>
            <div style={{ fontSize: 17, fontWeight: 800, color: '#B42318', marginBottom: 8 }}>Unable to show payment</div>
            <div style={{ fontSize: 13.5, color: '#475467', marginBottom: 20 }}>{error}</div>
          </>
        ) : !data ? (
          <div style={{ fontSize: 14, color: '#475467', padding: '30px 0' }}>Checking your payment…</div>
        ) : (
          <>
            <div style={{ width: 64, height: 64, borderRadius: '50%', background: view.bg, color: view.color, fontSize: 30, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
              {view.icon}
            </div>
            <div style={{ fontSize: 19, fontWeight: 800, color: view.color }}>{view.title}</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: '#101828', margin: '10px 0 4px' }}>
              ₹{Number(data.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: 12.5, color: '#667085', marginBottom: 18 }}>{data.productinfo}</div>

            {data.status === 'SUCCESS' && data.purpose === 'WALLET_TOPUP' && (
              <div style={{ fontSize: 13, color: '#067647', fontWeight: 700, marginBottom: 14 }}>
                {data.credited ? 'The amount has been added to your wallet.' : 'Your wallet will be updated shortly.'}
              </div>
            )}
            {data.status === 'FAILED' && (
              <div style={{ fontSize: 13, color: '#B42318', marginBottom: 14 }}>
                {data.error_message || 'The payment was not completed. No money was taken; if it was, it will be refunded by your bank.'}
              </div>
            )}
            {stillChecking && (
              <div style={{ fontSize: 12.5, color: '#B54708', marginBottom: 14 }}>Waiting for confirmation from PayU…</div>
            )}
            {data && !['SUCCESS', 'FAILED'].includes(data.status) && !stillChecking && (
              <div style={{ fontSize: 12.5, color: '#B54708', marginBottom: 14 }}>
                Still not confirmed. If money was debited, it will be updated automatically once PayU confirms.
                <div>
                  <button type="button" onClick={() => { setPolls(0); load(); }} style={{ marginTop: 8, background: 'none', border: 'none', color: '#0E9384', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}>
                    Check again
                  </button>
                </div>
              </div>
            )}

            <table style={{ width: '100%', fontSize: 12.5, color: '#475467', borderTop: '1px solid #EAECF0', marginBottom: 18 }}>
              <tbody>
                <tr><td style={{ textAlign: 'left', padding: '8px 0' }}>Reference</td><td style={{ textAlign: 'right', fontWeight: 700, color: '#101828' }}>{data.txnid}</td></tr>
                {data.mihpayid && <tr><td style={{ textAlign: 'left', padding: '4px 0' }}>PayU ID</td><td style={{ textAlign: 'right' }}>{data.mihpayid}</td></tr>}
                {data.payment_mode && <tr><td style={{ textAlign: 'left', padding: '4px 0' }}>Paid via</td><td style={{ textAlign: 'right' }}>{data.payment_mode}</td></tr>}
                {data.bank_ref_num && <tr><td style={{ textAlign: 'left', padding: '4px 0' }}>Bank ref.</td><td style={{ textAlign: 'right' }}>{data.bank_ref_num}</td></tr>}
              </tbody>
            </table>
          </>
        )}
        <button type="button" onClick={() => navigate(home.path, { replace: true })} style={{ width: '100%', padding: 12, borderRadius: 10, border: 'none', background: '#0E9384', color: '#fff', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>
          {home.label}
        </button>
      </div>
    </div>
  );
}
