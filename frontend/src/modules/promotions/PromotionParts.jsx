import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { STATUS_COLORS, STATUS_LABELS, formatDay, rupees } from './promotionUtils';

/** Dialog on top of the page. onClose null: it cannot be closed right now (saving). */
export function Dialog({ title, onClose, children, width = 640 }) {
  const { C } = useTheme();
  const box = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') close.current?.(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(2, 6, 23, 0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px' }}>
      <div
        ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} data-promotion-dialog=""
        style={{ width: '100%', maxWidth: `${width}px`, maxHeight: 'calc(100dvh - 24px)', display: 'flex', flexDirection: 'column', background: C.card, color: C.text, border: `1px solid ${C.border}`, borderRadius: '14px', outline: 'none', fontFamily: "'Inter', -apple-system, sans-serif", textAlign: 'left' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px 18px', borderBottom: `1px solid ${C.border}` }}>
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: C.text }}>{title}</h2>
          <button type="button" aria-label="Close" disabled={!onClose} onClick={() => onClose?.()} style={{ display: 'inline-flex', padding: '8px', border: 'none', background: 'transparent', color: C.textMid, cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <div style={{ padding: '16px 18px', overflowY: 'auto', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '14px' }}>{children}</div>
      </div>
    </div>,
    document.body
  );
}

/** kind: 'primary' | 'danger' | 'plain' */
export function Button({ kind = 'plain', style, ...props }) {
  const { C, isDark } = useTheme();
  const looks = {
    primary: { background: C.primaryButton, color: isDark ? '#0A0F0D' : '#fff', border: '1px solid transparent' },
    danger: { background: isDark ? '#F87171' : '#DC2626', color: isDark ? '#0A0F0D' : '#fff', border: '1px solid transparent' },
    plain: { background: C.card, color: C.text, border: `1px solid ${C.border}` }
  };
  return (
    <button
      type="button" {...props}
      style={{ ...looks[kind], display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', minHeight: '38px', padding: '8px 14px', borderRadius: '8px', fontSize: '13px', fontWeight: 700, whiteSpace: 'nowrap', cursor: props.disabled ? 'not-allowed' : 'pointer', opacity: props.disabled ? 0.6 : 1, ...style }}
    />
  );
}

export function StatusBadge({ status }) {
  const { isDark } = useTheme();
  const color = STATUS_COLORS[status][isDark ? 1 : 0];
  return <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: '999px', background: `${color}1F`, color, fontSize: '11.5px', fontWeight: 800, whiteSpace: 'nowrap' }}>{STATUS_LABELS[status]}</span>;
}

/** tone: 'info' | 'good' | 'warn' | 'bad' */
export function Note({ tone = 'info', children, ...props }) {
  const { C, isDark } = useTheme();
  const color = { info: C.textMid, good: STATUS_COLORS.APPROVED[isDark ? 1 : 0], warn: STATUS_COLORS.PENDING[isDark ? 1 : 0], bad: STATUS_COLORS.REJECTED[isDark ? 1 : 0] }[tone];
  return (
    <div {...props} style={{ padding: '10px 12px', borderRadius: '8px', border: `1px solid ${tone === 'info' ? C.border : `${color}55`}`, background: tone === 'info' ? C.bgSecondary : `${color}14`, color: tone === 'info' ? C.text : color, fontSize: '13px', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
      {children}
    </div>
  );
}

/** Requests with their status. withName: of different employees. */
export function History({ rows, withName = false }) {
  const { C } = useTheme();
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px' }}>
      {rows.map((r) => (
        <li key={r.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '9px 11px', border: `1px solid ${C.border}`, borderRadius: '8px', fontSize: '12.5px' }}>
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {withName && <strong>{r.full_name} ({r.code}): </strong>}
            {r.old_designation || 'Not set'} → {r.new_designation}{r.hike_amount > 0 ? `, ${rupees(r.new_salary)}` : ''}
            <span style={{ display: 'block', color: C.textMid }}>{formatDay(r.created_at)}{r.revoke_reason || r.review_remark ? ` · ${r.revoke_reason || r.review_remark}` : ''}</span>
          </span>
          <span><StatusBadge status={r.status} /></span>
        </li>
      ))}
    </ul>
  );
}

/** Small boxes with a label and a value: [[label, value], ...] */
export function Facts({ items }) {
  const { C } = useTheme();
  return (
    <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px', margin: 0 }}>
      {items.map(([label, value]) => (
        <div key={label} style={{ padding: '9px 11px', border: `1px solid ${C.border}`, borderRadius: '8px', background: C.bgSecondary, minWidth: 0 }}>
          <dt style={{ fontSize: '11px', fontWeight: 700, color: C.textMid }}>{label}</dt>
          <dd style={{ margin: '2px 0 0', fontSize: '14px', fontWeight: 800, color: C.text, overflowWrap: 'anywhere' }}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
