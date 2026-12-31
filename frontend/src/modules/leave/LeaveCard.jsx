import { useTheme } from '../../contexts/ThemeContext';
import { Button, Facts, Note } from '../promotions/PromotionParts';
import { formatDay } from '../promotions/promotionUtils';
import { LeaveStatus, ReasonBox, Remarks } from './LeaveParts';
import { datesOf, isPending, lengthOf } from './leaveUtils';

/** One leave application. withName: of different employees. children: more buttons. decision: the DecisionPanel of an approver. */
export default function LeaveCard({ leave, withName = false, onView, decision, children }) {
  const { C } = useTheme();
  const { skipped = [] } = leave.attendance_result || {};
  return (
    <article data-leave={leave.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px', padding: '16px', background: C.card, color: C.text, border: `1px solid ${C.border}`, borderRadius: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: C.text, overflowWrap: 'anywhere' }}>{withName ? leave.employee_name : datesOf(leave)}</h3>
          {withName && <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: C.textMid }}>{[leave.employee_code, leave.designation].filter(Boolean).join(' · ')}</p>}
        </div>
        <LeaveStatus status={leave.status} />
      </div>
      <Facts items={[
        ...(withName ? [['Dates', datesOf(leave)]] : []),
        ['Length', lengthOf(leave)],
        ['Applied on', formatDay(leave.created_at)],
        ...(isPending(leave) && leave.waiting_with ? [['Waiting with', leave.waiting_with]] : []),
        ...(!isPending(leave) && leave.decided_by ? [['Decided by', leave.decided_by]] : [])
      ]} />
      <ReasonBox leave={leave} />
      {leave.remarks.length > 0 && <Remarks remarks={leave.remarks} />}
      {leave.rejection_remark && !leave.remarks.some((r) => r.action === 'REJECT') && <Note tone="bad">Rejected: {leave.rejection_remark}</Note>}
      {skipped.length > 0 && <Note tone="warn">Attendance was already saved and not changed for: {skipped.map(formatDay).join(', ')}</Note>}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <Button onClick={onView}>View Application</Button>
        {children}
      </div>
      {decision}
    </article>
  );
}
