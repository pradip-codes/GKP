import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { motion as Motion, useReducedMotion } from 'framer-motion';
import { useTheme, makeS } from '../../../contexts/ThemeContext';

const LOOK = {
  SUCCESS: { color: '#059669', title: 'Payment successful', path: 'M30 52 L45 67 L72 37' },
  PENDING: { color: '#D97706', title: 'Payment is being processed', path: 'M50 30 L50 52 L64 61' },
  FAILED: { color: '#DC2626', title: 'Payment failed', path: 'M36 36 L64 64 M64 36 L36 64' },
};
const CONFETTI = ['#059669', '#8DC22F', '#F59E0B', '#3B82F6', '#EC4899'];
const PIECES = Array.from({ length: 20 }, (_, i) => {
  const angle = (i / 20) * Math.PI * 2;
  const distance = 85 + (i % 3) * 22;
  return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, color: CONFETTI[i % CONFETTI.length] };
});

/** Animated end of a payment. */
export default function RechargeResult({ txn, amount, onClose }) {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const still = useReducedMotion();
  const { color, title, path } = LOOK[txn.status] || LOOK.PENDING;

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const note = {
    PENDING: t('Do not repeat this payment. The status will update below.'),
    FAILED: `${txn.message ? `${txn.message}. ` : ''}${t('The amount is back in your wallet.')}`,
  }[txn.status];
  const rows = [[t('Operator'), txn.operator_name], [t('Number'), txn.customer_number], [t('Reference'), txn.operator_ref || txn.request_id]];

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.6)', display: 'grid', placeItems: 'center', padding: '16px' }}>
      <Motion.div role="dialog" aria-modal="true" aria-labelledby="rc-result"
        initial={still ? false : { opacity: 0, y: 40, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', damping: 20, stiffness: 240 }}
        style={{ ...S.card, transition: 'none', width: '100%', maxWidth: '380px', maxHeight: '92vh', overflow: 'hidden auto', boxSizing: 'border-box', padding: '32px 24px 24px', borderRadius: '24px', textAlign: 'center' }}>
        <div style={{ position: 'relative', width: '104px', height: '104px', margin: '0 auto 20px' }}>
          {!still && <Motion.span initial={{ scale: 0.8, opacity: 0.5 }} animate={{ scale: 1.8, opacity: 0 }} transition={{ duration: 1.2, repeat: txn.status === 'PENDING' ? Infinity : 1 }}
            style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: color }} />}
          {!still && txn.status === 'SUCCESS' && PIECES.map((p, i) => (
            <Motion.span key={i} initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }} animate={{ x: p.x, y: p.y, opacity: 0, rotate: 240 }} transition={{ duration: 1.1, delay: 0.3, ease: 'easeOut' }}
              style={{ position: 'absolute', left: '48px', top: '48px', width: '8px', height: '8px', borderRadius: i % 2 ? '50%' : '2px', background: p.color }} />
          ))}
          <Motion.svg viewBox="0 0 100 100" aria-hidden="true" initial={still ? false : { scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', damping: 11, stiffness: 190 }}
            style={{ position: 'relative', width: '104px', height: '104px' }}>
            <circle cx="50" cy="50" r="48" fill={color} />
            <Motion.path d={path} fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"
              initial={still ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.25 }} />
          </Motion.svg>
        </div>
        <h3 id="rc-result" style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: C.text }}>{t(title)}</h3>
        <div style={{ fontSize: '34px', fontWeight: 800, color: C.text, margin: '4px 0 8px' }}>{amount}</div>
        {note && <p style={{ margin: '0 0 8px', fontSize: '13px', lineHeight: 1.5, color: C.textMid }}>{note}</p>}
        <dl style={{ margin: '14px 0 20px', padding: '4px 14px', borderRadius: '14px', background: C.bgSecondary, fontSize: '13px' }}>
          {rows.map(([name, value]) => (
            <div key={name} style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', padding: '9px 0' }}>
              <dt style={{ color: C.textMid }}>{name}</dt>
              <dd style={{ margin: 0, fontWeight: 700, color: C.text, textAlign: 'right', overflowWrap: 'anywhere' }}>{value}</dd>
            </div>
          ))}
        </dl>
        <button type="button" autoFocus onClick={onClose} style={{ ...S.btn('primary'), width: '100%' }}>{t('Done')}</button>
      </Motion.div>
    </div>,
    document.body,
  );
}
