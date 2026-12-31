import { useCallback, useEffect, useState } from 'react';
import api from '../../../services/api';
import { useTheme } from '../../../contexts/ThemeContext';
import { Button, Note } from '../../promotions/PromotionParts';
import { formatDay, messageOf, todayInIndia } from '../../promotions/promotionUtils';
import LeaveCard from '../../leave/LeaveCard';
import LeaveDetailDialog from '../../leave/LeaveDetailDialog';
import { DecisionPanel } from '../../leave/LeaveParts';
import { DAY_LABELS, MAX_FILE_BYTES, MEDICAL, REASONS, SESSION_LABELS, isPending, summaryOf } from '../../leave/leaveUtils';

const EMPTY = { leave_type: 'FULL_DAY', reason: '', description: '', start_date: '', end_date: '', half_day_session: '' };
const dayFrom = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

const TYPES = [['FULL_DAY', 'Full Day'], ['HALF_DAY', 'Half Day (0.5 day)'], ['MIXED', 'Combined / Mixed Days']];
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The days of the range with the weekly offs and holidays of the employee: { days, error }, days null while loading. */
function useCalendar(start, end) {
  const [state, setState] = useState({ key: '', days: null, error: '' });
  const key = start && end && start <= end ? `${start} ${end}` : '';
  useEffect(() => {
    if (!key) return undefined;
    let active = true;
    // Waits a moment: a typed year passes through 0002, 0020 and 0202
    const timer = setTimeout(() => {
      api.get('/employee/leave/calendar', { params: { start_date: start, end_date: end }, skipCache: true })
        .then((res) => { if (active) setState({ key, days: res.data.data.days, error: '' }); })
        .catch((err) => { if (active) setState({ key, days: null, error: messageOf(err, 'The working days could not be loaded. Please choose the dates again.') }); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [key, start, end]);
  return key && state.key === key ? state : { days: null, error: '' };
}

/** One choice per working day. */
function DayChoices({ days, typeOf, halfOnly, onChange, field }) {
  const { C } = useTheme();
  return (
    <fieldset style={{ minWidth: 0, margin: 0, padding: 0, border: 'none' }}>
      <legend style={{ padding: 0, marginBottom: '6px', fontSize: '13px', fontWeight: 700, color: C.text }}>Leave for each working day</legend>
      <div style={{ maxHeight: '340px', overflowY: 'auto', border: `1px solid ${C.border}`, borderRadius: '8px' }}>
        {days.map(({ date }, i) => (
          <label key={date} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '8px 12px', borderTop: i ? `1px solid ${C.border}` : 'none', fontSize: '13.5px', fontWeight: 700, color: C.text }}>
            <span>{new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}, {formatDay(date)}</span>
            <select required name={`day_${date}`} value={typeOf(date)} onChange={(e) => onChange(date, e.target.value)} style={{ ...field, width: 'auto', minWidth: '0' }}>
              {halfOnly(date) ? <option value="">Select half</option> : <option value="FULL_DAY">{DAY_LABELS.FULL_DAY} (1.0)</option>}
              {Object.entries(SESSION_LABELS).map(([value, text]) => <option key={value} value={value}>{text} (0.5)</option>)}
            </select>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function LeaveForm({ onSent }) {
  const { C, isDark } = useTheme();
  const [form, setForm] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [dayTypes, setDayTypes] = useState({}); // date: the choice of a mixed leave
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (changes) => setForm((f) => ({ ...f, ...changes }));

  const half = form.leave_type === 'HALF_DAY';
  const mixed = form.leave_type === 'MIXED';
  const medical = form.reason === MEDICAL;
  const today = todayInIndia();
  const calendar = useCalendar(form.start_date, half ? form.start_date : form.end_date);
  const workingDays = calendar.days?.filter((d) => !d.off) || [];
  // A past day can only be a half day, except for sick leave
  const halfOnly = (date) => date < today && !medical;
  const typeOf = (date) => {
    if (!mixed) return half ? 'HALF_DAY' : 'FULL_DAY';
    const chosen = dayTypes[date] || 'FULL_DAY';
    return chosen === 'FULL_DAY' && halfOnly(date) ? '' : chosen;
  };
  const types = workingDays.map((d) => typeOf(d.date)).filter(Boolean);
  const fullCount = types.filter((t) => t === 'FULL_DAY').length;
  const offs = ['WEEKLY_OFF', 'HOLIDAY'].map((off) => calendar.days?.filter((d) => d.off === off).length || 0);
  const notCounted = [offs[0] && count(offs[0], 'weekly off'), offs[1] && count(offs[1], 'holiday')].filter(Boolean).join(' and ');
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
      if (mixed) data.append('day_breakdown', JSON.stringify(workingDays.map(({ date }) => ({ date, type: typeOf(date) }))));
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
        {TYPES.map(([value, text]) => (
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
            type="date" name="start_date" required value={form.start_date} min={form.leave_type !== 'FULL_DAY' || medical ? dayFrom(today, -7) : today}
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

      {mixed && workingDays.length > 0 && <DayChoices days={workingDays} typeOf={typeOf} halfOnly={halfOnly} field={field} onChange={(date, type) => setDayTypes((d) => ({ ...d, [date]: type }))} />}
      {calendar.error && <Note tone="bad" role="alert">{calendar.error}</Note>}
      <div aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', fontSize: '12.5px', color: C.textMid }}>
        {types.length > 0 && <strong data-leave-total="" style={{ padding: '7px 14px', borderRadius: '999px', border: `1px solid ${C.primary}`, background: C.accentLight, color: C.text, fontSize: '13.5px' }}>{summaryOf(fullCount, types.length - fullCount)}</strong>}
        {calendar.days && !workingDays.length && <span>Only weekly offs and holidays: you do not need leave for this.</span>}
        {workingDays.length > 0 && notCounted && <span>Not counted: {notCounted}</span>}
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
        {half ? 'An approved half day counts as 0.5 day in attendance.' : 'Weekly offs and holidays between the dates are not counted.'}{mixed ? ' Choose a full day, first half or second half for each working day.' : ''} Sick leave and half days can be applied for up to 7 days back.
      </p>
      {error && <Note tone="bad" role="alert">{error}</Note>}
      <div><Button type="submit" kind="primary" disabled={busy || (mixed && !workingDays.length)}>{busy ? 'Sending…' : 'Submit Leave Application'}</Button></div>
    </form>
  );
}

export default function EmployeeLeaveApplications() {
  const { C } = useTheme();
  const [tab, setTab] = useState('apply');
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState(null); // { tone, text }
  const [viewId, setViewId] = useState('');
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
  const withdraw = (leave) => {
    if (!window.confirm('Withdraw this leave application? This cannot be undone.')) return;
    act(leave, async () => {
      try {
        const res = await api.post(`/employee/leave/${leave.id}/withdraw`);
        setNote({ tone: 'good', text: res.data.data.message });
      } finally {
        await load(); // also when it was decided meanwhile
      }
    });
  };
  const onDecided = (result) => { setViewId(''); setNote({ tone: 'good', text: result.message }); load(); };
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
        <LeaveCard key={leave.id} leave={leave} onView={() => setViewId(leave.id)}>
          {isPending(leave)
            ? <Button kind="danger" disabled={busyId === leave.id} onClick={() => withdraw(leave)}>Withdraw</Button>
            : <Button disabled={busyId === leave.id} onClick={() => hide(leave)}>Remove from my history</Button>}
        </LeaveCard>
      ))}
      {tab === 'approvals' && rows?.map((leave) => (
        <LeaveCard key={leave.id} leave={leave} withName onView={() => setViewId(leave.id)} decision={<DecisionPanel leave={leave} onDone={onDecided} />}>
          {leave.has_medical_report && <span style={{ fontSize: '12.5px', color: C.textMid }}>Medical report attached</span>}
        </LeaveCard>
      ))}
      {viewId && <LeaveDetailDialog id={viewId} onClose={() => setViewId('')} onDone={onDecided} />}
    </div>
  );
}
