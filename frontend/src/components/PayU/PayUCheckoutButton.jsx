import React, { useState } from 'react';
import api from '../../services/api';

/**
 * PayU hosted checkout button.
 *
 * 1. Asks our server to create the order (the server signs it with the PayU
 *    merchant salt — the salt never reaches the browser).
 * 2. Posts the signed fields to PayU, which shows its payment page.
 * 3. PayU sends the customer back through our server to /payment/status,
 *    where the result is confirmed with PayU before anything is credited.
 *
 * Props:
 *   amount      number   amount in INR (required)
 *   purpose     string   payment purpose (default 'WALLET_TOPUP')
 *   buttonText  string
 *   disabled    boolean
 *   onError     (message) => void   optional; defaults to showing the message under the button
 *   style       object   extra button styles
 */
export default function PayUCheckoutButton({
  amount,
  purpose = 'WALLET_TOPUP',
  buttonText = 'Pay with PayU',
  disabled = false,
  onError,
  style = {}
}) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handlePay = async () => {
    setErrorMsg('');
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 1) {
      const msg = 'Please enter a valid amount (minimum ₹1).';
      if (onError) onError(msg); else setErrorMsg(msg);
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/payment/payu/create-order', { amount: value, purpose });
      const { action, fields } = res.data || {};
      if (!res.data?.success || !action || !fields) {
        throw new Error(res.data?.message || 'Could not start the payment.');
      }

      // Full-page POST to PayU's hosted checkout.
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = action;
      form.style.display = 'none';
      Object.entries(fields).forEach(([name, val]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = val == null ? '' : String(val);
        form.appendChild(input);
      });
      document.body.appendChild(form);
      form.submit();
      // Keep the button in its loading state while the browser leaves the page.
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Could not start the payment.';
      if (onError) onError(msg); else setErrorMsg(msg);
      setLoading(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={handlePay}
        disabled={disabled || loading}
        style={{
          padding: '12px 22px',
          borderRadius: 10,
          border: 'none',
          background: disabled || loading ? '#98A2B3' : '#0E9384',
          color: '#fff',
          fontWeight: 800,
          fontSize: 14,
          cursor: disabled || loading ? 'not-allowed' : 'pointer',
          ...style
        }}
      >
        {loading ? 'Redirecting to PayU…' : buttonText}
      </button>
      {errorMsg && (
        <div style={{ marginTop: 8, fontSize: 12.5, color: '#B42318', fontWeight: 600 }}>{errorMsg}</div>
      )}
    </div>
  );
}
