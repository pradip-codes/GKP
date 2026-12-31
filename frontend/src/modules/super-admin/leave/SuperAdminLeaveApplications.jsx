import { useCallback, useEffect, useState } from 'react';
import api from '../../../services/api';
import { useTheme } from '../../../contexts/ThemeContext';
import { Button, Dialog, Note } from '../../promotions/PromotionParts';
import { messageOf } from '../../promotions/promotionUtils';
import LeaveCard from '../../leave/LeaveCard';
import { datesOf, isPending, lengthOf, openMedicalReport } from '../../leave/leaveUtils';

const TABS = [['PENDING_SUPER_ADMIN', 'Pending'], ['PENDING_APPROVAL', 'With approver'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected']];
const EMPTY_TEXT = { PENDING_SUPER_ADMIN: 'No leave applications are waiting for you.', PENDING_APPROVAL: 'No leave applications are with an approver.', APPROVED: 'No approved leave applications.', REJECTED: 'No rejected leave applications.' };

function DecideDialog({ leave, action, onClose, onDone }) {
  const { C } = useTheme();
  const [remark, setRemark] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reject = action === 'REJECT';

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      onDone((await api.post(`/employee/leave/approvals/${leave.id}/action`, { action, remark })).data.data);
    } catch (err) {
      setError(messageOf(err, 'The decision could not be saved. Please try again.'));
      setBusy(false);
    }
  };

  return (
    <Dialog title={reject ? 'Reject leave' : 'Approve leave'} width={480} onClose={busy ? null : onClose}>
      <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.55 }}><strong>{leave.employee_name}</strong> ({leave.employee_code}), {datesOf(leave)}, {lengthOf(leave)}.</p>
      {leave.status === 'PENDING_APPROVAL' && <Note tone="warn">Still waiting with {leave.waiting_with || 'an approver'}. Your decision is final and skips the approvers.</Note>}
      {!reject && <Note>{leave.leave_type === 'HALF_DAY' ? 'Attendance is marked as Half Day (0.5 day).' : 'Attendance is marked as paid Leave on the working days.'} Days with saved attendance stay as they are.</Note>}
      <label style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px', fontSize: '13px', fontWeight: 700 }}>{reject ? 'Reason for the rejection' : 'Remark (optional)'}
        <textarea rows={3} maxLength={1000} value={remark} onChange={(e) => setRemark(e.target.value)} style={{ width: '100%', padding: '10px 12px', border: `1px solid ${C.inputBorder}`, borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', color: C.text, background: C.inputBg, boxSizing: 'border-box', resize: 'vertical' }} />
      </label>
      {error && <Note tone="bad" role="alert">{error}</Note>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
        <Button disabled={busy} onClick={onClose}>Cancel</Button>
        <Button kind={reject ? 'danger' : 'primary'} disabled={busy || (reject && !remark.trim())} onClick={submit}>{busy ? 'Saving…' : reject ? 'Reject' : 'Final approve'}</Button>
      </div>
    </Dialog>
  );
}

/** All leave applications. A Sub Admin only reads: the server sends can_decide false and refuses the rest. */
export default function SuperAdminLeaveApplications() {
  const { C } = useTheme();
  const [status, setStatus] = useState(TABS[0][0]);
  const [term, setTerm] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [reloads, setReloads] = useState(0);
  const [state, setState] = useState({ key: '', data: null, error: '' });
  const [note, setNote] = useState(null); // { tone, text, warning }
  const [asking, setAsking] = useState(null); // { leave, action }

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(term.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [term]);

  const key = JSON.stringify([status, search, page, reloads]);
  useEffect(() => {
    let active = true; // an answer that comes late must not replace a newer one
    api.get('/employee/leave/admin/all', { params: { status, search, page }, skipCache: true })
      .then((res) => { if (active) setState({ key, data: res.data.data, error: '' }); })
      .catch((err) => { if (active) setState({ key, data: null, error: messageOf(err, 'The leave applications could not be loaded.') }); });
    return () => { active = false; };
  }, [key, status, search, page]);

  const reload = useCallback(() => setReloads((n) => n + 1), []);
  const { data, error } = state;
  const loading = state.key !== key;
  const rows = data?.rows.filter((r) => r.status === status) || [];
  const openReport = async (leave) => {
    setNote(null);
    try { await openMedicalReport(leave.id); } catch (err) { setNote({ tone: 'bad', text: err.message }); }
  };

  return (
    <div style={{ width: '100%', maxWidth: '1100px', margin: '0 auto', padding: '16px', boxSizing: 'border-box', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', color: C.text, textAlign: 'left' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 800, color: C.text }}>Leave Applications</h1>
          <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: C.textMid }}>{data && !data.can_decide ? 'You can view leave applications. Only the Super Admin can decide.' : 'Approved leave is written to attendance and payroll.'}</p>
        </div>
        <Button onClick={reload} disabled={loading}>Refresh</Button>
      </header>
      <div role="group" aria-label="Status" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {TABS.map(([value, text]) => (
          <Button key={value} kind={status === value ? 'primary' : 'plain'} aria-pressed={status === value} onClick={() => { setStatus(value); setPage(1); setNote(null); }}>{text}{data ? ` (${data.counts[value]})` : ''}</Button>
        ))}
      </div>
      <input
        type="search" aria-label="Search" value={term} maxLength={80} onChange={(e) => setTerm(e.target.value)} placeholder="Search name, code or reason"
        style={{ width: '100%', maxWidth: '420px', minHeight: '42px', padding: '10px 12px', border: `1px solid ${C.inputBorder}`, borderRadius: '8px', fontSize: '14px', color: C.text, background: C.inputBg, boxSizing: 'border-box' }}
      />
      {note && <Note tone={note.tone} role="status">{note.text}</Note>}
      {note?.warning && <Note tone="warn" role="alert">{note.warning}</Note>}
      {error && <Note tone="bad" role="alert">{error}</Note>}
      {loading && rows.length === 0 && <Note role="status">Loading…</Note>}
      {!loading && data && rows.length === 0 && <Note>{search ? 'No leave applications match your search.' : EMPTY_TEXT[status]}</Note>}
      {rows.map((leave) => {
        const canDecide = data.can_decide && isPending(leave);
        const canOpen = data.can_decide && leave.has_medical_report;
        return (
          <LeaveCard key={leave.id} leave={leave} withName>
            {(canDecide || leave.has_medical_report) && (
              <>
                {canDecide && <Button kind="primary" onClick={() => setAsking({ leave, action: 'APPROVE' })}>Final approve</Button>}
                {canDecide && <Button kind="danger" onClick={() => setAsking({ leave, action: 'REJECT' })}>Reject</Button>}
                {canOpen && <Button onClick={() => openReport(leave)}>View medical report</Button>}
                {leave.has_medical_report && !canOpen && <span style={{ fontSize: '12.5px', color: C.textMid }}>Medical report attached</span>}
              </>
            )}
          </LeaveCard>
        );
      })}
      {data?.total_pages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', fontSize: '13px' }}>
          <Button disabled={loading || data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</Button>
          <span>Page {data.page} of {data.total_pages}</span>
          <Button disabled={loading || data.page >= data.total_pages} onClick={() => setPage(data.page + 1)}>Next</Button>
        </div>
      )}
      {asking && <DecideDialog {...asking} onClose={() => setAsking(null)} onDone={(result) => { setAsking(null); setNote({ tone: 'good', text: result.message, warning: result.warning }); reload(); }} />}
    </div>
  );
}
