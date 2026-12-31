import { useCallback, useEffect, useState } from 'react';
import api from '../../../services/api';
import { useTheme } from '../../../contexts/ThemeContext';
import { Button, Dialog, Note } from '../../promotions/PromotionParts';
import { messageOf, todayInIndia } from '../../promotions/promotionUtils';
import LeaveCard from '../../leave/LeaveCard';
import { MAX_FILE_BYTES, MEDICAL, REASONS, SESSION_LABELS, datesOf, isPending, openMedicalReport } from '../../leave/leaveUtils';

const EMPTY = { leave_type: 'FULL_DAY', reason: '', description: '', start_date: '', end_date: '', half_day_session: '' };
const dayFrom = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

function LeaveForm({ onSent }) {
  const { C, isDark } = useTheme();
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (changes) => setForm((f) => ({ ...f, ...changes }));

  const half = form.leave_type === 'HALF_DAY';
  const medical = form.reason === MEDICAL;
  const today = todayInIndia();
  const field = { width: '100%', minHeight: '42px', padding: '10px 12px', border: `1px solid ${C.inputBorder}`, borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', color: C.text, background: C.inputBg, colorScheme: isDark ? 'dark' : 'light', boxSizing: 'border-box' };
  const label = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', alignContent: 'start', gap: '6px', fontSize: '13px', fontWeight: 700, color: C.text };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = new FormData();
      Object.entries({ ...form, end_date: half ? form.start_date : form.end_date, half_day_session: half ? form.half_day_session : '' }).forEach(([key, value]) => data.append(key, value));
      if (medical && file) data.append('medical_report', file);
      const res = await api.post('/employee/leave', data, { headers: { 'Content-Type': 'multipart/form-data' } });
      onSent(res.data.data.message);
    } catch (err) {
      setError(messageOf(err, 'The leave application could not be sent. Please try again.'));
      setBusy(false);
    }
  };

  const pickFile = (e) => {
    const picked = e.target.files?.[0] || null;
    const tooLarge = picked && picked.size > MAX_FILE_BYTES;
    if (tooLarge) e.target.value = '';
    setError(tooLarge ? 'The medical report can be at most 10 MB.' : '');
    setFile(tooLarge ? null : picked);
  };

  return (
    <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', padding: '18px', background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px' }}>
      <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: C.text }}>New Leave Application</h2>
      <fieldset style={{ margin: 0, padding: 0, border: 'none', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <legend style={{ padding: 0, marginBottom: '6px', fontSize: '13px', fontWeight: 700, color: C.text }}>Leave type</legend>
        {[['FULL_DAY', 'Full Day'], ['HALF_DAY', 'Half Day (0.5 day)']].map(([value, text]) => (
          <label key={value} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minHeight: '42px', padding: '0 14px', border: `1px solid ${form.leave_type === value ? C.primary : C.inputBorder}`, borderRadius: '8px', background: form.leave_type === value ? C.accentLight : C.inputBg, color: C.text, fontSize: '13.5px', fontWeight: 700, cursor: 'pointer' }}>
            <input type="radio" name="leave_type" value={value} checked={form.leave_type === value} onChange={() => set({ leave_type: value })} style={{ accentColor: C.primary }} /> {text}
          </label>
        ))}
      </fieldset>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '14px' }}>
        <label style={label}>Leave reason
          <select name="reason" required value={form.reason} onChange={(e) => { set({ reason: e.target.value }); setFile(null); }} style={field}>
            <option value="">Select reason</option>
            {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label style={label}>{half ? 'Date' : 'From'}
          <input
            type="date" name="start_date" required value={form.start_date} min={half || medical ? dayFrom(today, -7) : today}
            onChange={(e) => set({ start_date: e.target.value, end_date: !form.end_date || form.end_date < e.target.value ? e.target.value : form.end_date })} style={field}
          />
        </label>
        {half ? (
          <label style={label}>Session
            <select name="half_day_session" required value={form.half_day_session} onChange={(e) => set({ half_day_session: e.target.value })} style={field}>
              <option value="">Select session</option>
              {Object.entries(SESSION_LABELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
        ) : (
          <label style={label}>To
            <input type="date" name="end_date" required value={form.end_date} min={form.start_date || undefined} onChange={(e) => set({ end_date: e.target.value })} style={field} />
          </label>
        )}
      </div>

      <label style={label}>Description
        <textarea name="description" required rows={4} minLength={3} maxLength={1000} value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="Briefly explain the reason for your leave" style={{ ...field, resize: 'vertical' }} />
      </label>

      {medical && (
        <label style={label}>Medical report
          <input key={form.reason} type="file" name="medical_report" required accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg" onChange={pickFile} style={field} />
          <span style={{ fontSize: '12.5px', fontWeight: 500, color: C.textMid }}>PDF, JPG or JPEG, at most 10 MB.</span>
        </label>
      )}

      <p style={{ margin: 0, fontSize: '12.5px', lineHeight: 1.55, color: C.textMid }}>
        {half ? 'An approved half day counts as 0.5 day in attendance.' : 'Weekly offs and holidays between the dates are not counted.'} Sick leave and half days can be applied for up to 7 days back.
      </p>
      {error && <Note tone="bad" role="alert">{error}</Note>}
      <div><Button type="submit" kind="primary" disabled={busy}>{busy ? 'Sending…' : 'Submit Leave Application'}</Button></div>
    </form>
  );
}

/** Asks before a decision. A rejection needs a remark. */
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
    <Dialog title={reject ? 'Reject leave' : 'Approve leave'} width={460} onClose={busy ? null : onClose}>
      <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.55 }}><strong>{leave.employee_name}</strong>, {datesOf(leave)}. {reject ? 'A rejection is final.' : 'It then goes to the next approver or the Super Admin.'}</p>
      <label style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px', fontSize: '13px', fontWeight: 700 }}>{reject ? 'Reason for the rejection' : 'Remark (optional)'}
        <textarea rows={3} maxLength={1000} value={remark} onChange={(e) => setRemark(e.target.value)} style={{ width: '100%', padding: '10px 12px', border: `1px solid ${C.inputBorder}`, borderRadius: '8px', fontSize: '14px', fontFamily: 'inherit', color: C.text, background: C.inputBg, boxSizing: 'border-box', resize: 'vertical' }} />
      </label>
      {error && <Note tone="bad" role="alert">{error}</Note>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
        <Button disabled={busy} onClick={onClose}>Cancel</Button>
        <Button kind={reject ? 'danger' : 'primary'} disabled={busy || (reject && !remark.trim())} onClick={submit}>{busy ? 'Saving…' : reject ? 'Reject' : 'Approve'}</Button>
      </div>
    </Dialog>
  );
}

export default function EmployeeLeaveApplications() {
  const { C } = useTheme();
  const [tab, setTab] = useState('apply');
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState(null); // { tone, text }
  const [asking, setAsking] = useState(null); // { leave, action }
  const [busyId, setBusyId] = useState('');

  const load = useCallback(() => Promise.all(['/employee/leave/my', '/employee/leave/approvals/pending'].map((url) => api.get(url, { skipCache: true })))
    .then(([mine, team]) => { setData({ mine: mine.data.data, team: team.data.data }); setLoadError(''); })
    .catch((err) => setLoadError(messageOf(err, 'The leave applications could not be loaded.'))), []);
  useEffect(() => { load(); }, [load]);

  const act = async (leave, work) => {
    setBusyId(leave.id);
    setNote(null);
    try { await work(); } catch (err) { setNote({ tone: 'bad', text: messageOf(err, err.message) }); } finally { setBusyId(''); }
  };
  const hide = (leave) => {
    if (!window.confirm('Remove this application from your history?')) return;
    act(leave, async () => {
      const res = await api.delete(`/employee/leave/${leave.id}`);
      setNote({ tone: 'good', text: res.data.data.message });
      await load();
    });
  };

  const tabs = [['apply', 'Apply for Leave'], ['history', `My Applications${data ? ` (${data.mine.length})` : ''}`], ['approvals', `Team Approvals${data ? ` (${data.team.length})` : ''}`]];
  const rows = tab === 'history' ? data?.mine : data?.team;

  return (
    <div style={{ width: '100%', maxWidth: '980px', margin: '0 auto', padding: '16px', boxSizing: 'border-box', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', color: C.text, textAlign: 'left' }}>
      <header>
        <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 800, color: C.text }}>Leave Management</h1>
        <p style={{ margin: '4px 0 0', fontSize: '13.5px', color: C.textMid }}>Apply for leave and follow its approval.</p>
      </header>
      <div role="group" aria-label="Leave views" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {tabs.map(([key, text]) => <Button key={key} kind={tab === key ? 'primary' : 'plain'} aria-pressed={tab === key} onClick={() => { setTab(key); setNote(null); }}>{text}</Button>)}
      </div>
      {note && <Note tone={note.tone} role="status">{note.text}</Note>}

      {tab === 'apply' && <LeaveForm onSent={(text) => { setNote({ tone: 'good', text }); setTab('history'); load(); }} />}
      {tab !== 'apply' && loadError && <Note tone="bad" role="alert">{loadError} <Button onClick={load} style={{ marginLeft: '8px' }}>Try again</Button></Note>}
      {tab !== 'apply' && !data && !loadError && <Note role="status">Loading…</Note>}
      {tab !== 'apply' && rows?.length === 0 && <Note>{tab === 'history' ? 'You have not applied for leave yet.' : 'No leave applications are waiting for you.'}</Note>}
      {tab === 'history' && rows?.map((leave) => (
        <LeaveCard key={leave.id} leave={leave}>
          {(leave.has_medical_report || !isPending(leave)) && (
            <>
              {leave.has_medical_report && <Button disabled={busyId === leave.id} onClick={() => act(leave, () => openMedicalReport(leave.id))}>View medical report</Button>}
              {!isPending(leave) && <Button disabled={busyId === leave.id} onClick={() => hide(leave)}>Remove from my history</Button>}
            </>
          )}
        </LeaveCard>
      ))}
      {tab === 'approvals' && rows?.map((leave) => (
        <LeaveCard key={leave.id} leave={leave} withName>
          <Button kind="primary" onClick={() => setAsking({ leave, action: 'APPROVE' })}>Approve</Button>
          <Button kind="danger" onClick={() => setAsking({ leave, action: 'REJECT' })}>Reject</Button>
          {leave.has_medical_report && <span style={{ fontSize: '12.5px', color: C.textMid }}>Medical report attached. The Super Admin can open it.</span>}
        </LeaveCard>
      ))}
      {asking && <DecideDialog {...asking} onClose={() => setAsking(null)} onDone={(result) => { setAsking(null); setNote({ tone: 'good', text: result.message }); load(); }} />}
    </div>
  );
}
