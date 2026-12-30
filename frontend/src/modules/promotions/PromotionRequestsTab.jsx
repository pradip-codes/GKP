import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Plus, RefreshCw, Trash2, Undo2, X } from 'lucide-react';
import api from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import PromotionFormModal from './PromotionFormModal';
import { Button, Dialog, Facts, Note, StatusBadge } from './PromotionParts';
import { ROLE_LABELS, STATUS_COLORS, STATUS_LABELS, formatDay, hikeText, messageOf, rupees } from './promotionUtils';

const FILTERS = [['ALL', 'All'], ...Object.entries(STATUS_LABELS)];

function Designations({ row }) {
  return <span>{row.old_designation || 'Not set'} <ArrowRight size={13} aria-label="to" style={{ display: 'inline', verticalAlign: '-2px' }} /> <strong>{row.new_designation}</strong></span>;
}

function Salaries({ row }) {
  const { isDark } = useTheme();
  const green = STATUS_COLORS.APPROVED[isDark ? 1 : 0];
  if (!(row.hike_amount > 0)) return <span>{rupees(row.new_salary)} (no change)</span>;
  return (
    <span>
      {rupees(row.old_salary)} <ArrowRight size={13} aria-label="to" style={{ display: 'inline', verticalAlign: '-2px' }} /> <strong>{rupees(row.new_salary)}</strong>{' '}
      {row.hike_percentage !== null && <span data-hike-badge="" style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '999px', background: `${green}1F`, color: green, fontSize: '11.5px', fontWeight: 800, whiteSpace: 'nowrap' }}>{hikeText(row.hike_percentage)} Hike</span>}
    </span>
  );
}

const performanceText = (p) => `${p.approved_cards} approved cards, ${p.approved_applications} of ${p.total_applications} applications approved, ${p.present_days} days present, ${p.late_days} late`;

const APPROVE_NOTE = 'Designation, salary and reporting line change immediately. Pending payrolls from the effective month on are calculated again, approved and paid ones stay as they are. The employee gets a congratulations email.';
// remark: label of the text field, required unless optional
const ACTIONS = {
  approve: { title: 'Approve promotion', button: 'Approve', remark: 'Remark (optional)', optional: true, note: APPROVE_NOTE },
  reject: { title: 'Reject promotion request', button: 'Reject', remark: 'Reason for the rejection' },
  revoke: { title: 'Revoke promotion', button: 'Revoke Promotion', remark: 'Reason for revoking', note: 'These changes happen immediately. Pending payrolls from the effective month on are calculated again, approved and paid ones stay as they are. The employee does not get an email.' },
  delete: { title: 'Delete promotion request', button: 'Delete', note: 'The request is removed from the list for good. Designation and salary do not change.' }
};

/** Exactly what goes back when the promotion is revoked, from the values saved now. */
function Rollback({ row }) {
  const arrow = <ArrowRight size={13} aria-label="to" style={{ display: 'inline', verticalAlign: '-2px' }} />;
  const title = String(row.old_designation || '').toLowerCase() !== String(row.new_designation || '').toLowerCase();
  const salary = row.hike_amount > 0;
  const corrected = (title && row.current_designation !== row.new_designation) || (salary && Math.abs(Number(row.current_salary || 0) - row.new_salary) >= 0.01);
  return (
    <>
      <div data-rollback="">
        <Facts items={[
          ['Designation', title ? <span key="d">{row.current_designation || 'Not set'} {arrow} <strong>{row.old_designation || 'Not set'}</strong></span> : 'Stays as it is'],
          ['Monthly salary', salary ? <span key="s">{rupees(row.current_salary)} {arrow} <strong>{rupees(row.old_salary)}</strong></span> : 'Stays as it is'],
          ['Reporting line', row.new_manager ? <span key="m">{row.new_manager} {arrow} <strong>{row.old_manager || 'Nobody'}</strong></span> : 'As before the promotion'],
          ['Effective date', formatDay(row.effective_date)]
        ]} />
      </div>
      {corrected && <Note tone="warn">Designation or salary was changed again after this promotion. Revoking also replaces that change with the values from before the promotion.</Note>}
    </>
  );
}

/** Confirms one action on one request. */
function ReviewDialog({ row, action, onClose, onDone }) {
  const { C } = useTheme();
  const [remark, setRemark] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { title, button, remark: label, optional, note } = ACTIONS[action];
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { data } = action === 'delete' ? await api.delete(`/promotions/${row.id}`)
        : await api.post(`/promotions/${row.id}/${action}`, action === 'revoke' ? { reason: remark } : { remark });
      onDone(data.data.message, data.data.warning);
    } catch (err) {
      setError(messageOf(err, 'It could not be saved. Please try again.'));
      setSaving(false);
    }
  };
  return (
    <Dialog title={title} width={560} onClose={saving ? null : onClose}>
      <strong style={{ overflowWrap: 'anywhere' }}>{row.full_name} ({row.code})</strong>
      {action === 'revoke' ? <Rollback row={row} /> : <Facts items={[['Designation', <Designations key="d" row={row} />], ['Salary', <Salaries key="s" row={row} />], ['Effective date', formatDay(row.effective_date)], ...(row.new_manager ? [['Reports to', row.new_manager]] : [])]} />}
      {row.justification && <Note><strong>Justification:</strong> {row.justification}</Note>}
      {note && <Note>{note}</Note>}
      <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' }}>
        {label && <label style={{ fontSize: '12.5px', fontWeight: 700, color: C.textMid }}>
          {label}
          <textarea name="remark" rows={3} required={!optional} maxLength={1000} value={remark} onChange={(e) => setRemark(e.target.value)}
            style={{ width: '100%', boxSizing: 'border-box', marginTop: '5px', padding: '9px 11px', borderRadius: '8px', border: `1px solid ${C.inputBorder}`, background: C.inputBg, color: C.text, fontSize: '14px', fontFamily: 'inherit', resize: 'vertical' }} />
        </label>}
        {error && <Note tone="bad" role="alert">{error}</Note>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
          <Button disabled={saving} onClick={onClose}>Cancel</Button>
          <Button kind={action === 'approve' ? 'primary' : 'danger'} type="submit" disabled={saving}>{saving ? 'Saving…' : button}</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Super Admin → Employee Management → Promotion Requests. canReview false (Sub Admin): only looking. */
export default function PromotionRequestsTab({ canReview, onPendingCount }) {
  const { C, isDark } = useTheme();
  const [status, setStatus] = useState('ALL');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState({});
  const [review, setReview] = useState(null);
  const [direct, setDirect] = useState(false);
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1100);
  const latest = useRef(0);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 1100);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => { if (text.trim() !== search) { setSearch(text.trim()); setPage(1); } }, 400);
    return () => clearTimeout(timer);
  }, [text, search]);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    setLoading(true);
    setError('');
    try {
      const { data: res } = await api.get('/promotions', { params: { status: status === 'ALL' ? '' : status, search, page }, skipCache: true });
      if (mine !== latest.current) return;
      setData(res.data);
      if (!search) onPendingCount?.(res.data.counts.PENDING);
    } catch (err) {
      if (mine === latest.current) setError(messageOf(err, 'The promotion requests could not be loaded.'));
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [status, search, page, onPendingCount]);
  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const done = (message, warning) => {
    setReview(null);
    setDirect(false);
    setNotice({ message, warning });
    load();
    if (search) api.get('/promotions/pending-count', { skipCache: true }).then(({ data: res }) => onPendingCount?.(res.data.pending)).catch(() => {});
  };

  const box = { background: C.card, border: `1px solid ${C.border}`, color: C.text };
  const cell = { padding: '12px', verticalAlign: 'top', fontSize: '13px', lineHeight: 1.5, overflowWrap: 'anywhere' };
  const small = { display: 'block', fontSize: '12px', color: C.textMid };
  const actions = (row) => (canReview && row.status !== 'REVOKED' ? (
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
      {row.status === 'PENDING' && <Button kind="primary" onClick={() => setReview({ row, action: 'approve' })}><Check size={15} aria-hidden="true" /> Approve</Button>}
      {row.status === 'PENDING' && <Button onClick={() => setReview({ row, action: 'reject' })}><X size={15} aria-hidden="true" /> Reject</Button>}
      {row.status === 'APPROVED'
        ? <Button onClick={() => setReview({ row, action: 'revoke' })} style={{ whiteSpace: 'normal' }}><Undo2 size={15} aria-hidden="true" style={{ flexShrink: 0 }} /> Revoke Promotion</Button>
        : <Button onClick={() => setReview({ row, action: 'delete' })}><Trash2 size={15} aria-hidden="true" /> Delete</Button>}
    </div>
  ) : null);
  const outcome = (row) => (
    <>
      <StatusBadge status={row.status} />
      {row.reviewed_at && <span style={small}>{row.reviewed_by || 'Super Admin'}, {formatDay(row.reviewed_at)}</span>}
      {row.review_remark && <span style={small}>{row.review_remark}</span>}
      {row.status === 'APPROVED' && <span style={small}>{row.email_sent_at ? 'Email sent' : 'Email not sent'}</span>}
      {row.revoked_at && <span style={small}>Revoked by {row.revoked_by || 'Super Admin'}, {formatDay(row.revoked_at)}: {row.revoke_reason}</span>}
    </>
  );
  const requester = (row) => <>{row.requested_by || 'Deleted user'}<span style={small}>{ROLE_LABELS[row.requester_role]}, {formatDay(row.created_at)}</span></>;

  return (
    <section aria-label="Promotion requests" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '14px' }}>
      <div style={{ ...box, padding: '14px 16px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>Promotion Requests</h2>
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button onClick={load} disabled={loading}><RefreshCw size={15} aria-hidden="true" /> Refresh</Button>
            {canReview && <Button kind="primary" onClick={() => setDirect(true)}><Plus size={15} aria-hidden="true" /> Direct Promote</Button>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div role="group" aria-label="Status" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {FILTERS.map(([key, label]) => (
              <Button key={key} data-filter={key} aria-pressed={status === key} onClick={() => { setStatus(key); setPage(1); }}
                style={{ padding: '6px 10px', ...(status === key ? { background: C.primaryButton, color: isDark ? '#0A0F0D' : '#fff', borderColor: C.primaryButton } : {}) }}>
                {label} ({data?.counts[key] ?? '…'})
              </Button>
            ))}
          </div>
          <input type="search" aria-label="Search by employee name or code" placeholder="Search by employee name or code" value={text} onChange={(e) => setText(e.target.value)}
            style={{ flex: '1 1 220px', minWidth: 0, minHeight: '38px', boxSizing: 'border-box', padding: '8px 11px', borderRadius: '8px', border: `1px solid ${C.inputBorder}`, background: C.inputBg, color: C.text, fontSize: '14px' }} />
        </div>
      </div>

      {notice.message && <Note tone="good" role="status">{notice.message}</Note>}
      {notice.warning && <Note tone="warn" role="alert">{notice.warning}</Note>}
      {error && <Note tone="bad" role="alert">{error}</Note>}

      <div aria-busy={loading} style={{ opacity: loading && data ? 0.6 : 1 }}>
        {!data && !error && <Note>Loading…</Note>}
        {data?.rows.length === 0 && <Note>{search || status !== 'ALL' ? 'No promotion request matches.' : 'There are no promotion requests yet.'}</Note>}
        {data?.rows.length > 0 && !narrow && (
          <table style={{ ...box, width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', textAlign: 'left' }}>
            <colgroup>{['15%', '17%', '17%', '13%', '10%', '14%', '14%'].map((width, i) => <col key={i} style={{ width }} />)}</colgroup>
            <thead>
              <tr style={{ background: C.bgSecondary, color: C.textMid }}>
                {['Employee', 'Designation', 'Salary', 'Requested by', 'Effective', 'Last 90 days', 'Status'].map((h) => <th key={h} scope="col" style={{ padding: '10px 12px', fontSize: '12px', fontWeight: 800 }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.id} data-promotion={row.code} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={cell}><strong>{row.full_name}</strong><span style={small}>{row.code}{row.department ? ` · ${row.department}` : ''}</span></td>
                  <td style={cell}><Designations row={row} />{row.new_manager && <span style={small}>Reports to: {row.old_manager || 'nobody'} → {row.new_manager}</span>}{row.justification && <span style={small} title={row.justification}>{row.justification.length > 90 ? `${row.justification.slice(0, 90)}…` : row.justification}</span>}</td>
                  <td style={cell}><Salaries row={row} /></td>
                  <td style={cell}>{requester(row)}</td>
                  <td style={cell}>{formatDay(row.effective_date)}</td>
                  <td style={cell}>{row.performance.approved_cards} approved cards<span style={small}>{row.performance.approved_applications} of {row.performance.total_applications} applications approved</span><span style={small}>{row.performance.present_days} days present, {row.performance.late_days} late</span></td>
                  <td style={cell}>{outcome(row)}<div style={{ marginTop: '8px' }}>{actions(row)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data?.rows.length > 0 && narrow && data.rows.map((row) => (
          <article key={row.id} data-promotion={row.code} style={{ ...box, padding: '14px', marginBottom: '10px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '8px', fontSize: '13.5px', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
            <div><strong style={{ fontSize: '15px' }}>{row.full_name}</strong><span style={small}>{row.code}{row.department ? ` · ${row.department}` : ''}</span></div>
            <div><Designations row={row} /></div>
            <div><Salaries row={row} /></div>
            {row.new_manager && <div>Reports to: {row.old_manager || 'nobody'} → {row.new_manager}</div>}
            <div>Effective {formatDay(row.effective_date)}</div>
            <div>Requested by {requester(row)}</div>
            <div style={{ color: C.textMid }}>Last 90 days: {performanceText(row.performance)}</div>
            {row.justification && <div style={{ color: C.textMid }}>{row.justification}</div>}
            <div>{outcome(row)}</div>
            {actions(row)}
          </article>
        ))}
      </div>
      {data?.total_pages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', fontSize: '13px' }}>
          <Button disabled={loading || data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</Button>
          Page {data.page} of {data.total_pages}
          <Button disabled={loading || data.page >= data.total_pages} onClick={() => setPage(data.page + 1)}>Next</Button>
        </div>
      )}

      {direct && <PromotionFormModal mode="direct" onClose={() => setDirect(false)} onSaved={done} />}
      {review && <ReviewDialog {...review} onClose={() => setReview(null)} onDone={done} />}
    </section>
  );
}
