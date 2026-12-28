import { FaTimes } from 'react-icons/fa';
import { useUi } from './whatsappUi';

export function Notice({ notice }) {
  const { C } = useUi();
  if (!notice) return null;
  const color = notice.error ? C.red : C.primary;
  return (
    <div role={notice.error ? 'alert' : 'status'} style={{ padding: '9px 12px', borderRadius: '8px', fontSize: '13px', whiteSpace: 'pre-line', overflowWrap: 'anywhere', background: `${color}14`, color, border: `1px solid ${color}40` }}>
      {notice.text}
    </div>
  );
}

export function Table({ columns, children }) {
  const { C, cell, line } = useUi();
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', color: C.text }}>
        <thead>
          <tr style={{ background: C.bgSecondary, borderBottom: line, textAlign: 'left', color: C.textMid }}>
            {columns.map((c, i) => <th key={c || i} style={{ ...cell, fontWeight: 800, whiteSpace: 'nowrap' }}>{c}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function EmptyRow({ span, children }) {
  const { C, cell } = useUi();
  return <tr><td colSpan={span} style={{ ...cell, padding: '24px', textAlign: 'center', color: C.textLight }}>{children}</td></tr>;
}

export function Modal({ title, onClose, width = '560px', children }) {
  const { C, card, heading } = useUi();
  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '12px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ ...card, width: '100%', maxWidth: width, maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box', padding: '16px', color: C.text, fontSize: '13px', display: 'block' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
          <h3 style={{ ...heading, overflowWrap: 'anywhere' }}>{title}</h3>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'transparent', border: 'none', fontSize: '16px', cursor: 'pointer', color: C.textLight }}><FaTimes /></button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>{children}</div>
      </div>
    </div>
  );
}
