import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { ATTENDANCE, branchLabel, downloadSeniorHr, formatDate, formatNumber, formatTime, istToday, sendSeniorHr, toQuery, useSeniorHr } from './seniorHr.api';
import { FormDialog, LoadError, Pager, SearchField, Select, StatusChip, Tabs } from './SeniorHrParts';

const TABS = [{ key: 'today', label: 'Today' }, { key: 'history', label: 'History' }, { key: 'exemptions', label: 'Exemptions' }];
const REFRESH_MS = 60000;
const STATUS_KEYS = ['PRESENT', 'LATE', 'HALF_DAY', 'LEAVE', 'ABSENT'];
const WORKED = ['PRESENT', 'LATE', 'HALF_DAY'];
const optionsFor = (keys) => keys.map((value) => ({ value, label: ATTENDANCE[value].label }));
const EXEMPTION_STATES = {
  ACTIVE: { label: 'Active', tone: 'good' },
  UPCOMING: { label: 'Starts later', tone: 'info' },
  ENDED: { label: 'Ended', tone: 'none' },
  REVOKED: { label: 'Revoked', tone: 'bad' },
};
const SOURCES = { WEB: 'Web', MOBILE: 'Mobile app', ADMIN_MANUAL: 'Marked by hand', SUPER_ADMIN_MANUAL: 'Marked by hand', SYSTEM: 'System' };

/** '09:05' in Indian time, for a time input. */
const timeInput = (v) => (v ? new Date(v).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '');

// ── Dialogs ──
function MarkDialog({ row, date: initialDate, onClose, onDone }) {
  const [form, setForm] = useState({
    date: initialDate,
    status: STATUS_KEYS.includes(row.status) && !row.is_missing ? row.status : 'PRESENT',
    check_in: timeInput(row.check_in_time),
    check_out: timeInput(row.check_out_time),
    attendance_type: row.attendance_type === 'PART_TIME' ? 'PART_TIME' : 'FULL_TIME',
    reason: '',
  });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const input = (key) => ({ value: form[key], onChange: (e) => set(key)(e.target.value) });
  const worked = WORKED.includes(form.status);

  return (
    <FormDialog
      title="Mark attendance" subtitle={`${row.full_name} · ${row.code}`} submitLabel="Save attendance" onClose={onClose}
      onSubmit={async () => onDone(await sendSeniorHr('/attendance/mark', { ...form, employee_id: row.id }))}
    >
      <div className="shr-form-row">
        <label className="shr-field"><span>Date</span><input type="date" required max={istToday()} {...input('date')} /></label>
        <Select label="Status" value={form.status} onChange={set('status')} options={optionsFor(STATUS_KEYS)} />
      </div>
      {worked && (
        <>
          <div className="shr-form-row">
            <label className="shr-field"><span>Check-in</span><input type="time" required {...input('check_in')} /></label>
            <label className="shr-field"><span>Check-out (optional)</span><input type="time" {...input('check_out')} /></label>
          </div>
          <Select label="Type" value={form.attendance_type} onChange={set('attendance_type')} options={[{ value: 'FULL_TIME', label: 'Full time' }, { value: 'PART_TIME', label: 'Part time' }]} />
        </>
      )}
      <label className="shr-field"><span>Reason</span><textarea required minLength={3} maxLength={500} rows={3} {...input('reason')} /></label>
      <p className="shr-muted shr-note">This replaces the saved attendance for the date. The old values stay in the audit log.</p>
    </FormDialog>
  );
}

function ReAttendanceDialog({ row, onClose, onDone }) {
  const [mode, setMode] = useState(row.check_out_time ? 'RESET_CHECKOUT' : 'FULL_RESET');
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      title="Allow re-attendance" subtitle={`${row.full_name} · today`} submitLabel="Allow re-attendance" onClose={onClose}
      onSubmit={async () => onDone(await sendSeniorHr('/attendance/re-attendance', { employee_id: row.id, mode, reason }))}
    >
      <fieldset className="shr-choices">
        <legend>What should be reset?</legend>
        {row.check_out_time && (
          <label><input type="radio" name="mode" checked={mode === 'RESET_CHECKOUT'} onChange={() => setMode('RESET_CHECKOUT')} /> <span>Check-out only<small>The check-in stays. The employee can check out again.</small></span></label>
        )}
        <label><input type="radio" name="mode" checked={mode === 'FULL_RESET'} onChange={() => setMode('FULL_RESET')} /> <span>Whole day<small>The employee must check in again.</small></span></label>
      </fieldset>
      <label className="shr-field"><span>Reason</span><textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    </FormDialog>
  );
}

function ExemptionDialog({ row, onClose, onDone }) {
  const today = istToday();
  const [form, setForm] = useState({ start_date: today, end_date: today, location: true, face: false, reason: '' });
  const input = (key) => ({ value: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })) });
  const box = (key) => ({ checked: form[key], onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.checked })) });
  return (
    <FormDialog
      title="Give exemption" subtitle={`${row.full_name} · ${row.code}`} submitLabel="Give exemption" onClose={onClose}
      onSubmit={async () => onDone(await sendSeniorHr('/attendance/exemptions', { ...form, employee_id: row.id }))}
    >
      <fieldset className="shr-choices">
        <legend>Skip at check-in and check-out</legend>
        <label><input type="checkbox" {...box('location')} /> <span>Location check</span></label>
        <label><input type="checkbox" {...box('face')} /> <span>Face check</span></label>
      </fieldset>
      <div className="shr-form-row">
        <label className="shr-field"><span>From</span><input type="date" required min={today} {...input('start_date')} /></label>
        <label className="shr-field"><span>To</span><input type="date" required min={form.start_date || today} {...input('end_date')} /></label>
      </div>
      <label className="shr-field"><span>Reason</span><textarea required minLength={3} maxLength={500} rows={3} {...input('reason')} /></label>
      <p className="shr-muted shr-note">A new exemption replaces the current one.</p>
    </FormDialog>
  );
}

function RevokeDialog({ row, onClose, onDone }) {
  return (
    <FormDialog
      title="Revoke exemption" subtitle={row.full_name} submitLabel="Revoke exemption" danger onClose={onClose}
      onSubmit={async () => onDone(await sendSeniorHr(`/attendance/exemptions/${row.id}/revoke`))}
    >
      <p>{row.full_name} will need the normal location and face checks from now on.</p>
    </FormDialog>
  );
}

const DIALOGS = { mark: MarkDialog, reset: ReAttendanceDialog, exempt: ExemptionDialog, revoke: RevokeDialog };

// ── Shared pieces ──
const Counts = ({ summary, keys }) => (
  <ul className="shr-counts">
    <li><strong>{formatNumber(summary.TOTAL)}</strong> Total</li>
    {keys.map((k) => <li key={k}><strong>{formatNumber(summary[k])}</strong> {ATTENDANCE[k].label}</li>)}
  </ul>
);
const Person = ({ row }) => <>{row.full_name}<small>{row.code}{row.designation && ` · ${row.designation}`}</small></>;
const OwnRow = () => <span className="shr-muted">Your own record</span>;

/** Loading, error and empty states around a table. */
function Results({ request, empty, page, onPage, children }) {
  const { data, error, loading, reload } = request;
  return (
    <>
      {error && <LoadError message={error} onRetry={reload} />}
      {!data && !error && <p className="shr-muted" role="status">Loading…</p>}
      {data && (
        <section className={`shr-card shr-card-flush${loading ? ' shr-stale' : ''}`} aria-busy={loading}>
          {data.rows.length === 0
            ? <div className="shr-empty"><h2>{empty}</h2><p className="shr-muted">Try other filters.</p></div>
            : <div className="shr-table-wrap">{children(data.rows)}</div>}
          <Pager data={data} page={page} onPage={onPage} />
        </section>
      )}
    </>
  );
}

// ── Tabs ──
function Today({ request, page, onPage, labelOf, open }) {
  const { data } = request;
  return (
    <>
      {data && <Counts summary={data.summary} keys={[...STATUS_KEYS, 'NOT_MARKED']} />}
      <Results request={request} empty="No employees found" page={page} onPage={onPage}>
        {(rows) => (
          <table className="shr-table">
            <thead><tr><th>Employee</th><th>Branch</th><th>Status</th><th>In</th><th>Out</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Person row={r} /></td>
                  <td>{labelOf(r.branch)}</td>
                  <td><StatusChip map={ATTENDANCE} value={r.status} />{r.is_re_attendance && <small>Re-attendance allowed</small>}</td>
                  <td>{formatTime(r.check_in_time) || '–'}</td>
                  <td>{formatTime(r.check_out_time) || '–'}</td>
                  <td>
                    {r.is_self ? <OwnRow /> : (
                      <span className="shr-actions">
                        <button type="button" className="shr-btn" onClick={() => open('mark', r, data.date)} aria-label={`Mark attendance for ${r.full_name}`}>Mark</button>
                        <button type="button" className="shr-btn" onClick={() => open('exempt', r)} aria-label={`Give exemption to ${r.full_name}`}>Exempt</button>
                        {r.check_in_time && <button type="button" className="shr-btn" onClick={() => open('reset', r)} aria-label={`Allow re-attendance for ${r.full_name}`}>Reset</button>}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Results>
    </>
  );
}

function History({ request, page, onPage, labelOf, open }) {
  const { data } = request;
  return (
    <>
      {data && <Counts summary={data.summary} keys={STATUS_KEYS} />}
      <Results request={request} empty="No attendance found" page={page} onPage={onPage}>
        {(rows) => (
          <table className="shr-table">
            <thead><tr><th>Date</th><th>Employee</th><th>Branch</th><th>Status</th><th>In</th><th>Out</th><th>Hours</th><th>Source</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.id}-${r.date}`}>
                  <td className="shr-nowrap">{formatDate(r.date)}</td>
                  <td><Person row={r} /></td>
                  <td>{labelOf(r.branch)}</td>
                  <td><StatusChip map={ATTENDANCE} value={r.status} /></td>
                  <td>{formatTime(r.check_in_time) || '–'}</td>
                  <td>{formatTime(r.check_out_time) || '–'}</td>
                  <td>{r.duration || '–'}</td>
                  <td>{r.is_missing ? 'No record' : SOURCES[r.source] || r.source || '–'}</td>
                  <td>{r.is_self ? <OwnRow /> : <button type="button" className="shr-btn" onClick={() => open('mark', r, r.date)} aria-label={`Correct ${r.full_name} on ${formatDate(r.date)}`}>Correct</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Results>
    </>
  );
}

function Exemptions({ request, page, onPage, labelOf, open }) {
  return (
    <>
      <p className="shr-muted shr-tab-note">An exemption lets an employee check in without the location or face check. To give one, find the employee under Today.</p>
      <Results request={request} empty="No exemptions found" page={page} onPage={onPage}>
        {(rows) => (
          <table className="shr-table">
            <thead><tr><th>Employee</th><th>Branch</th><th>Skips</th><th>Dates</th><th>Reason</th><th>State</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Person row={r} /></td>
                  <td>{labelOf(r.branch)}</td>
                  <td>{[r.location && 'Location', r.face && 'Face'].filter(Boolean).join(' and ')}</td>
                  <td>{r.start_date === r.end_date ? formatDate(r.start_date) : `${formatDate(r.start_date)} to ${formatDate(r.end_date)}`}</td>
                  <td className="shr-reason-cell">{r.reason}{r.approved_by && <small>By {r.approved_by}</small>}</td>
                  <td><StatusChip map={EXEMPTION_STATES} value={r.state} /></td>
                  <td>
                    {r.is_self ? <OwnRow /> : ['ACTIVE', 'UPCOMING'].includes(r.state)
                      ? <button type="button" className="shr-btn" onClick={() => open('revoke', r)} aria-label={`Revoke exemption of ${r.full_name}`}>Revoke</button> : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Results>
    </>
  );
}

const VIEWS = { today: Today, history: History, exemptions: Exemptions };

function ExportButtons({ query, from, to }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = async (format) => {
    setBusy(format); setError('');
    try {
      await downloadSeniorHr(`/attendance/history/export${toQuery({ ...query, format })}`, `attendance-${from}-to-${to}.${format}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      {['csv', 'xlsx'].map((format) => (
        <button key={format} type="button" className="shr-btn" disabled={Boolean(busy)} onClick={() => run(format)}>
          <Download size={16} aria-hidden="true" /> {busy === format ? 'Preparing…' : format === 'csv' ? 'CSV' : 'Excel'}
        </button>
      ))}
      {error && <p className="shr-form-error" role="alert">{error}</p>}
    </>
  );
}

export default function SeniorHRAttendance() {
  const [params, setParams] = useSearchParams();
  const tab = VIEWS[params.get('tab')] ? params.get('tab') : 'today';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const today = istToday();
  const from = params.get('from') || `${today.slice(0, 7)}-01`;
  const to = params.get('to') || today;
  const shared = { search: params.get('search') || '', branch: params.get('branch') || '' };
  const status = params.get('status') || '';
  const historyQuery = { ...shared, status, start_date: from, end_date: to };

  const path = {
    today: `/attendance/today${toQuery({ ...shared, status, page })}`,
    history: `/attendance/history${toQuery({ ...historyQuery, page })}`,
    exemptions: `/attendance/exemptions${toQuery({ ...shared, state: status, page })}`,
  }[tab];
  const request = useSeniorHr(path, tab === 'today' ? REFRESH_MS : 0);
  const { data: branches } = useSeniorHr('/branches');
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');

  const update = useCallback((changes) => setParams((current) => {
    const next = new URLSearchParams(current);
    Object.entries({ page: '', ...changes }).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    return next;
  }, { replace: true }), [setParams]);
  const setSearch = useCallback((search) => update({ search }), [update]);

  const statusOptions = {
    today: optionsFor([...STATUS_KEYS, 'NOT_MARKED']),
    history: optionsFor(STATUS_KEYS),
    exemptions: Object.entries(EXEMPTION_STATES).map(([value, { label }]) => ({ value, label })),
  }[tab];
  const View = VIEWS[tab];
  const Dialog = dialog && DIALOGS[dialog.kind];
  const onDone = (message) => { setDialog(null); setNotice(message); request.reload(); };
  // The hook keeps the previous answer while loading; the answer of another tab has other columns
  const shown = request.loading && request.loadedPath?.split('?')[0] !== path.split('?')[0] ? { ...request, data: null } : request;

  return (
    <>
      <section className="shr-page-banner" aria-label="Attendance Console">
        <div>
          <span className="shr-page-banner-kicker">Attendance Operations</span>
          <h2>Daily Attendance &amp; Exemptions</h2>
          <p>Monitor live check-ins, review historical records, export logs, and manage biometric/location exemptions.</p>
        </div>
      </section>
      <Tabs label="Attendance" tabs={TABS} value={tab} onChange={(key) => { setNotice(''); update({ tab: key === 'today' ? '' : key, status: '' }); }} />
      <div className="shr-toolbar">
        <SearchField value={shared.search} onSearch={setSearch} placeholder="Name or employee code" />
        <Select label="Branch" value={shared.branch} onChange={(branch) => update({ branch })} options={[{ value: '', label: 'All branches' }, ...(branches || [])]} />
        <Select label="Status" value={status} onChange={(value) => update({ status: value })} options={[{ value: '', label: 'Any' }, ...statusOptions]} />
        {tab === 'history' && (
          <>
            <label className="shr-field"><span>From</span><input type="date" value={from} max={to} onChange={(e) => e.target.value && update({ from: e.target.value })} /></label>
            <label className="shr-field"><span>To</span><input type="date" value={to} max={today} onChange={(e) => e.target.value && update({ to: e.target.value })} /></label>
            <ExportButtons query={historyQuery} from={from} to={to} />
          </>
        )}
      </div>
      <div role="status">{notice && <p className="shr-notice">{notice}</p>}</div>
      <div id="shr-tab-panel" role="tabpanel" aria-labelledby={`shr-tab-${tab}`}>
        <View
          request={shown} page={page} onPage={(n) => update({ page: n > 1 ? String(n) : '' })}
          labelOf={(value) => branchLabel(branches, value)}
          open={(kind, row, date) => { setNotice(''); setDialog({ kind, row, date }); }}
        />
      </div>
      {Dialog && <Dialog row={dialog.row} date={dialog.date} onClose={() => setDialog(null)} onDone={onDone} />}
    </>
  );
}
