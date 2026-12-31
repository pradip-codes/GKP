import { useTheme } from '../../contexts/ThemeContext';
import { Facts, Note } from '../promotions/PromotionParts';
import { formatDay } from '../promotions/promotionUtils';
import { STATUS_COLORS, STATUS_LABELS, datesOf, isPending, lengthOf } from './leaveUtils';

/** One leave application. withName: of different employees. children: the buttons. */
export default function LeaveCard({ leave, withName = false, children }) {
  const { C, isDark } = useTheme();
  const color = STATUS_COLORS[leave.status][isDark ? 1 : 0];
  const { skipped = [] } = leave.attendance_result || {};
  return (
    <article data-leave={leave.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px', padding: '16px', background: C.card, color: C.text, border: `1px solid ${C.border}`, borderRadius: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: C.text, overflowWrap: 'anywhere' }}>{withName ? leave.employee_name : leave.reason}</h3>
          {withName && <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: C.textMid }}>{[leave.employee_code, leave.designation].filter(Boolean).join(' · ')}</p>}
        </div>
        <span style={{ padding: '3px 9px', borderRadius: '999px', background: `${color}1F`, color, fontSize: '11.5px', fontWeight: 800, whiteSpace: 'nowrap' }}>{STATUS_LABELS[leave.status]}</span>
      </div>
      <Facts items={[
        ...(withName ? [['Reason', leave.reason]] : []),
        ['Dates', datesOf(leave)],
        ['Length', lengthOf(leave)],
        ['Applied on', formatDay(leave.created_at)],
        ...(isPending(leave) && leave.waiting_with ? [['Waiting with', leave.waiting_with]] : []),
        ...(!isPending(leave) && leave.decided_by ? [['Decided by', leave.decided_by]] : [])
      ]} />
      <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.55, color: C.textMid, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{leave.description}</p>
      {leave.rejection_remark && <Note tone="bad">Rejected: {leave.rejection_remark}</Note>}
      {skipped.length > 0 && <Note tone="warn">Attendance was already saved and not changed for: {skipped.map(formatDay).join(', ')}</Note>}
      {children && <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>{children}</div>}
    </article>
  );
}
