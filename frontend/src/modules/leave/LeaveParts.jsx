import { useState } from 'react';
import api from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { Button, Note } from '../promotions/PromotionParts';
import { formatDay, messageOf } from '../promotions/promotionUtils';
import { STATUS_COLORS, STATUS_LABELS } from './leaveUtils';

export function LeaveStatus({ status }) {
  const { isDark } = useTheme();
  const color = STATUS_COLORS[status][isDark ? 1 : 0];
  return <span style={{ padding: '3px 9px', borderRadius: '999px', background: `${color}1F`, color, fontSize: '11.5px', fontWeight: 800, whiteSpace: 'nowrap' }}>{STATUS_LABELS[status]}</span>;
}

export function ReasonBox({ leave }) {
  const { C } = useTheme();
  return (
    <section aria-label="Reason and justification" style={{ padding: '12px 14px', border: `1px solid ${C.inputBorder}`, borderLeft: `4px solid ${C.primary}`, borderRadius: '8px', background: C.bgSecondary, color: C.text }}>
      <h4 style={{ margin: 0, fontSize: '11.5px', fontWeight: 700, color: C.textMid }}>Reason &amp; Justification</h4>
      <p style={{ margin: '4px 0 0', fontSize: '14px', fontWeight: 800, color: C.text }}>{leave.reason}</p>
      <p style={{ margin: '4px 0 0', fontSize: '13.5px', lineHeight: 1.6, color: C.text, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{leave.description}</p>
    </section>
  );
}

/** What the approvers wrote. */
export function Remarks({ remarks }) {
  const { C, isDark } = useTheme();
  return (
    <ul aria-label="Approver remarks" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px' }}>
      {remarks.map((r) => {
        const rejected = r.action === 'REJECT';
        const color = STATUS_COLORS[rejected ? 'REJECTED' : 'APPROVED'][isDark ? 1 : 0];
        return (
          <li key={r.at} style={{ padding: '9px 12px', border: `1px solid ${color}55`, borderRadius: '8px', background: `${color}14`, fontSize: '13px', lineHeight: 1.5, color: C.text, overflowWrap: 'anywhere' }}>
            <span style={{ display: 'block', fontSize: '12px', color: C.textMid }}>
              <strong style={{ color }}>{rejected ? 'Rejected' : 'Approved'}</strong> by {r.by || 'an approver'}{r.role === 'SUPER_ADMIN' ? ' (Super Admin)' : ''}, {formatDay(r.at)}
            </span>
            <span style={{ whiteSpace: 'pre-wrap' }}>{r.remark}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Remark and the two decisions, on a card and in the details. Each decision is confirmed in place.
 * isFinal: of the Super Admin. onDone gets the answer of the server, onBusy whether it is saving.
 */
export function DecisionPanel({ leave, isFinal = false, onDone, onBusy }) {
  const { C } = useTheme();
  const [remark, setRemark] = useState('');
  const [action, setAction] = useState(''); // the decision that waits for its confirmation
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const approveText = isFinal ? 'Final Approve' : 'Approve & Forward';

  const submit = async () => {
    setBusy(true);
    onBusy?.(true);
    setError('');
    try {
      const res = await api.post(`/employee/leave/approvals/${leave.id}/action`, { action, remark });
      onBusy?.(false);
      onDone(res.data.data);
    } catch (err) {
      setError(messageOf(err, 'The decision could not be saved. Please try again.'));
      setBusy(false);
      onBusy?.(false);
    }
  };

  let effect = 'It then goes to the next approver or the Super Admin.';
  if (action === 'REJECT') effect = 'A rejection is final.';
  else if (isFinal) effect = 'Full days are marked as paid Leave, half days as Half Day (0.5). Days with saved attendance stay as they are.';

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '10px', paddingTop: '12px', borderTop: `1px solid ${C.border}` }}>
      <label style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px', fontSize: '13px', fontWeight: 700, color: C.text }}>Remark (optional)
        <textarea
          rows={2} maxLength={1000} value={remark} disabled={busy} onChange={(e) => setRemark(e.target.value)} placeholder="The employee can read this"
          style={{ width: '100%', padding: '10px 12px', border: `1px solid ${C.inputBorder}`, borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', color: C.text, background: C.inputBg, boxSizing: 'border-box', resize: 'vertical' }}
        />
      </label>
      {action && (
        <Note tone={action === 'REJECT' ? 'bad' : 'warn'} role="status">
          {action === 'REJECT' ? 'Reject' : 'Approve'} the leave of {leave.employee_name}? {effect}
          {isFinal && leave.status === 'PENDING_APPROVAL' && ` It still waits with ${leave.waiting_with || 'an approver'}: your decision skips the approvers.`}
        </Note>
      )}
      {error && <Note tone="bad" role="alert">{error}</Note>}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {action ? (
          <>
            <Button kind={action === 'REJECT' ? 'danger' : 'primary'} disabled={busy} onClick={submit}>{busy ? 'Saving…' : action === 'REJECT' ? 'Confirm Reject' : `Confirm ${approveText}`}</Button>
            <Button disabled={busy} onClick={() => { setAction(''); setError(''); }}>Back</Button>
          </>
        ) : (
          <>
            <Button kind="primary" onClick={() => setAction('APPROVE')}>{approveText}</Button>
            <Button kind="danger" onClick={() => setAction('REJECT')}>Reject</Button>
          </>
        )}
      </div>
    </div>
  );
}
