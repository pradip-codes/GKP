import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { Button, Dialog, Facts, Note, StatusBadge } from './PromotionParts';
import { POLICY, calculateHike, formatDay, hikeText, messageOf, rupees, todayInIndia } from './promotionUtils';

const KEEP = '__keep__';
const OTHER = '__other__';
const TEXT = {
  self: { title: 'Request Promotion', submit: 'Send request' },
  request: { title: 'Request a Promotion for an Employee', submit: 'Send to Super Admin' },
  direct: { title: 'Direct Promote', submit: 'Promote now' }
};
const yearFromToday = (years) => { const d = new Date(`${todayInIndia()}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() + years); return d.toISOString().slice(0, 10); };

function Field({ label, hint, children }) {
  const { C } = useTheme();
  return (
    <label style={{ display: 'block', minWidth: 0, fontSize: '12.5px', fontWeight: 700, color: C.textMid }}>
      {label}
      <div style={{ marginTop: '5px' }}>{children}</div>
      {hint && <span style={{ display: 'block', marginTop: '4px', fontSize: '11.5px', fontWeight: 500 }}>{hint}</span>}
    </label>
  );
}

/** Search and list of the employees this person can promote. */
function EmployeePicker({ inputStyle, onPick, showRaised }) {
  const { C } = useTheme();
  const [text, setText] = useState('');
  const [state, setState] = useState({ rows: null, more: false, error: '' });
  const [raised, setRaised] = useState([]);
  const latest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const mine = ++latest.current;
      try {
        const { data } = await api.get('/promotions/people', { params: { search: text.trim() }, skipCache: true });
        if (mine === latest.current) setState({ rows: data.data.rows, more: data.data.has_more, error: '' });
      } catch (err) {
        if (mine === latest.current) setState({ rows: [], more: false, error: messageOf(err, 'The employees could not be loaded.') });
      }
    }, text ? 350 : 0);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    if (!showRaised) return undefined;
    let open = true;
    api.get('/promotions/raised', { skipCache: true }).then(({ data }) => { if (open) setRaised(data.data); }).catch(() => {});
    return () => { open = false; };
  }, [showRaised]);

  return (
    <>
      <Field label="Employee">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name or employee code" style={inputStyle} />
      </Field>
      {state.error && <Note tone="bad" role="alert">{state.error}</Note>}
      <div aria-busy={!state.rows} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px', maxHeight: '300px', overflowY: 'auto' }}>
        {!state.rows && <Note>Loading employees…</Note>}
        {state.rows?.length === 0 && !state.error && <Note>No employee found.</Note>}
        {state.rows?.map((p) => (
          <button
            key={p.id} type="button" data-person={p.code} disabled={p.has_pending} onClick={() => onPick(p.id)}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '10px 12px', textAlign: 'left', border: `1px solid ${C.border}`, borderRadius: '8px', background: C.bgSecondary, color: C.text, cursor: p.has_pending ? 'not-allowed' : 'pointer' }}
          >
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <strong style={{ fontSize: '13.5px' }}>{p.full_name}</strong>
              <span style={{ display: 'block', fontSize: '12px', color: C.textMid }}>{p.code} · {p.designation || 'No designation'}</span>
            </span>
            {p.has_pending && <StatusBadge status="PENDING" />}
          </button>
        ))}
        {state.more && <Note>More employees match. Please type more of the name or code.</Note>}
      </div>
      {raised.length > 0 && (
        <div>
          <h3 style={{ margin: '0 0 6px', fontSize: '13px', fontWeight: 800 }}>Requests you sent</h3>
          <History rows={raised} withName />
        </div>
      )}
    </>
  );
}

function History({ rows, withName = false }) {
  const { C } = useTheme();
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '6px' }}>
      {rows.map((r) => (
        <li key={r.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '9px 11px', border: `1px solid ${C.border}`, borderRadius: '8px', fontSize: '12.5px' }}>
          <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {withName && <strong>{r.full_name} ({r.code}): </strong>}
            {r.old_designation || 'Not set'} → {r.new_designation}{r.hike_amount > 0 ? `, ${rupees(r.new_salary)}` : ''}
            <span style={{ display: 'block', color: C.textMid }}>{formatDay(r.created_at)}{r.review_remark ? ` · ${r.review_remark}` : ''}</span>
          </span>
          <span><StatusBadge status={r.status} /></span>
        </li>
      ))}
    </ul>
  );
}

/**
 * One form for all three ways to ask for or give a promotion.
 * mode: 'self' (the logged-in employee), 'request' (Senior Manager, HR, Senior HR), 'direct' (Super Admin).
 */
export default function PromotionFormModal({ mode, onClose, onSaved }) {
  const { C, isDark } = useTheme();
  const [employeeId, setEmployeeId] = useState(null);
  const [details, setDetails] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ choice: '', other: '', salary: '', date: todayInIndia(), manager: '', reason: '' });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const load = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.get(mode === 'self' ? '/promotions/me' : `/promotions/people/${employeeId}`, { skipCache: true });
      setDetails(data.data);
    } catch (err) {
      setError(messageOf(err, 'The employee details could not be loaded.'));
    }
  }, [mode, employeeId]);
  useEffect(() => {
    if (mode !== 'self' && !employeeId) return undefined;
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [mode, employeeId, load]);

  const inputStyle = { width: '100%', boxSizing: 'border-box', minHeight: '42px', padding: '9px 11px', borderRadius: '8px', border: `1px solid ${C.inputBorder}`, background: C.inputBg, color: C.text, fontSize: '14px', fontFamily: 'inherit', colorScheme: isDark ? 'dark' : 'light' };
  const { employee, performance, eligibility, history = [], managers = [], designations = [], manager_id: managerId } = details || {};
  const blocked = Boolean(eligibility && !eligibility.eligible);
  const pending = Boolean(details?.has_pending);

  const newDesignation = form.choice === KEEP ? employee?.designation : form.choice === OTHER ? form.other.trim() : form.choice;
  const newRank = form.choice === KEEP ? employee?.rank : designations.find((d) => d.value === form.choice)?.rank ?? -1;
  const possibleManagers = managers.filter((m) => m.rank > newRank);
  const manager = possibleManagers.some((m) => m.id === form.manager) ? form.manager : '';
  const hike = Number(form.salary) > 0 ? calculateHike(employee?.salary, form.salary) : null;
  const lower = Boolean(hike && hike.amount < 0);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!newDesignation) { setError('Please choose the new designation'); return; }
    setSaving(true);
    try {
      const body = {
        new_designation: newDesignation, new_salary: form.salary, effective_date: form.date, justification: form.reason,
        ...(mode === 'self' ? {} : { employee_id: employee.id, new_manager_id: manager || null })
      };
      const { data } = await api.post({ self: '/promotions/me', request: '/promotions/requests', direct: '/promotions/direct' }[mode], body);
      onSaved(data.data.message);
    } catch (err) {
      setError(messageOf(err, 'It could not be saved. Please try again.'));
      setSaving(false);
    }
  };

  return (
    <Dialog title={TEXT[mode].title} onClose={saving ? null : onClose}>
      {mode !== 'direct' && <Note><strong>Policy:</strong> {POLICY}</Note>}
      {mode !== 'self' && !employeeId && <EmployeePicker inputStyle={inputStyle} onPick={setEmployeeId} showRaised={mode === 'request'} />}
      {(mode === 'self' || employeeId) && !details && !error && <div aria-busy="true"><Note>Loading…</Note></div>}

      {details && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '15px', overflowWrap: 'anywhere' }}>{employee.full_name} ({employee.code})</strong>
            {mode !== 'self' && <Button disabled={saving} onClick={() => { setEmployeeId(null); setDetails(null); setError(''); setForm((f) => ({ ...f, choice: '', other: '', salary: '', manager: '' })); }}>Change employee</Button>}
          </div>
          <Facts items={[['Current designation', employee.designation || 'Not set'], ['Current offered salary', employee.salary > 0 ? `${rupees(employee.salary)} / month` : 'Not set'], ['Joining date', formatDay(employee.joining_date) || 'Not set']]} />
          <div>
            <h3 style={{ margin: '0 0 6px', fontSize: '13px', fontWeight: 800 }}>Last {performance.days} days</h3>
            <Facts items={[['Approved cards', performance.approved_cards], ['Approved applications', `${performance.approved_applications} of ${performance.total_applications}`], ['Days present', performance.present_days], ['Late marks', performance.late_days]]} />
          </div>
          {blocked && (
            <Note tone="warn" role="status">
              <strong>{eligibility.message}</strong>
              {eligibility.eligible_date && <span style={{ display: 'block' }}>You can send a request from {formatDay(eligibility.eligible_date)}.</span>}
            </Note>
          )}
          {eligibility?.eligible && !pending && <Note tone="good">You have completed {eligibility.days_completed} days of service and can request a promotion.</Note>}
          {pending && <Note tone="warn" role="status">A promotion request is already waiting for the Super Admin.</Note>}

          {!blocked && !pending && (
            <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: '14px' }}>
                <Field label={mode === 'direct' ? 'New designation' : 'Proposed designation'}>
                  <select name="designation" required value={form.choice} onChange={set('choice')} style={inputStyle}>
                    <option value="">Choose…</option>
                    {designations.filter((d) => d.rank > employee.rank).map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                    {employee.designation && <option value={KEEP}>Keep {employee.designation} (salary only)</option>}
                    <option value={OTHER}>Other…</option>
                  </select>
                </Field>
                {form.choice === OTHER && (
                  <Field label="Name of the designation">
                    <input name="other" required minLength={2} maxLength={60} value={form.other} onChange={set('other')} style={inputStyle} />
                  </Field>
                )}
                <Field label={`${mode === 'direct' ? 'New' : 'Proposed'} monthly salary (₹)`} hint="Leave empty to keep the current salary.">
                  <input name="salary" type="number" inputMode="decimal" min="1" step="0.01" value={form.salary} onChange={set('salary')} style={inputStyle} />
                </Field>
                <Field label="Effective date" hint="The new salary counts for the whole month of this date.">
                  <input name="date" type="date" required min={yearFromToday(-1)} max={yearFromToday(1)} value={form.date} onChange={set('date')} style={inputStyle} />
                </Field>
                {mode !== 'self' && (
                  <Field label="Reports to">
                    <select name="manager" value={manager} onChange={set('manager')} style={inputStyle}>
                      <option value="">Keep the current reporting line{managers.find((m) => m.id === managerId) ? ` (${managers.find((m) => m.id === managerId).full_name})` : ''}</option>
                      {possibleManagers.map((m) => <option key={m.id} value={m.id}>{m.full_name} ({m.code}), {m.designation}</option>)}
                    </select>
                  </Field>
                )}
              </div>
              <div aria-live="polite" data-hike="">
                {hike && (lower
                  ? <Note tone="bad">The new salary cannot be lower than the current salary.</Note>
                  : <Note tone="good"><strong>Hike: +₹{hike.amount.toLocaleString('en-IN')} per month{hike.percentage === null ? '' : ` (${hikeText(hike.percentage)})`}</strong></Note>)}
              </div>
              <Field label={mode === 'direct' ? 'Reason (optional)' : 'Justification'}>
                <textarea name="reason" rows={3} required={mode !== 'direct'} minLength={mode === 'direct' ? undefined : 10} maxLength={1000} value={form.reason} onChange={set('reason')} placeholder="Achievements, targets, responsibilities" style={{ ...inputStyle, resize: 'vertical' }} />
              </Field>
              {mode === 'direct' && <Note>Designation, salary and reporting line change immediately. Pending payrolls from the effective month on are calculated again, approved and paid ones stay as they are. The employee gets a congratulations email.</Note>}
              {error && <Note tone="bad" role="alert">{error}</Note>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
                <Button disabled={saving} onClick={onClose}>Cancel</Button>
                <Button kind="primary" type="submit" disabled={saving || lower}>{saving ? 'Saving…' : TEXT[mode].submit}</Button>
              </div>
            </form>
          )}
          {history.length > 0 && (
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: '13px', fontWeight: 800 }}>Earlier requests and promotions</h3>
              <History rows={history} />
            </div>
          )}
        </>
      )}
      {error && !details && (
        <Note tone="bad" role="alert">
          {error} <button type="button" onClick={() => (employeeId && mode !== 'self' ? (setEmployeeId(null), setError('')) : load())} style={{ border: 'none', background: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>{mode === 'self' ? 'Try again' : 'Back'}</button>
        </Note>
      )}
    </Dialog>
  );
}
