import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { ATTENDANCE, branchLabel, downloadSeniorHr, formatDate, formatNumber, formatTime, initialsOf, istToday, toQuery, useSeniorHr } from './seniorHr.api';
import { LoadError, Pager, SearchField, Select, StatusChip, Tabs } from './SeniorHrParts';

const TABS = [{ key: 'today', label: 'Today' }, { key: 'history', label: 'History' }, { key: 'exemptions', label: 'Exemptions' }];
const REFRESH_MS = 60000;
const STATUS_KEYS = ['PRESENT', 'LATE', 'HALF_DAY', 'LEAVE', 'ABSENT'];
const optionsFor = (keys) => keys.map((value) => ({ value, label: ATTENDANCE[value].label }));
const EXEMPTION_STATES = {
  ACTIVE: { label: 'Active', tone: 'good' },
  UPCOMING: { label: 'Starts later', tone: 'info' },
  ENDED: { label: 'Ended', tone: 'none' },
  REVOKED: { label: 'Revoked', tone: 'bad' },
};
const SOURCES = { WEB: 'Web', MOBILE: 'Mobile app', ADMIN_MANUAL: 'Marked by hand', SUPER_ADMIN_MANUAL: 'Marked by hand', SYSTEM: 'System' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CALENDAR_TONE = { PRESENT: 'good', LATE: 'warn', HALF_DAY: 'half', LEAVE: 'leave', ABSENT: 'bad' };
const CALENDAR_LEGEND = [
  { key: 'present', label: 'Present' },
  { key: 'late', label: 'Late' },
  { key: 'half', label: 'Half Day' },
  { key: 'leave', label: 'On Leave' },
  { key: 'absent', label: 'Absent' },
  { key: 'holiday', label: 'Holiday / Future' },
];

const shiftMonth = (month, by) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

// ── Shared pieces ──
const KPI_META = {
  TOTAL: { label: 'Total', tone: 'total' },
  PRESENT: { label: 'Present', tone: 'present' },
  LATE: { label: 'Late', tone: 'late' },
  HALF_DAY: { label: 'Half Day', tone: 'half' },
  LEAVE: { label: 'On Leave', tone: 'leave' },
  ABSENT: { label: 'Absent', tone: 'absent' },
  NOT_MARKED: { label: 'Not Checked In', tone: 'not-marked' },
};

const Counts = ({ summary, keys, activeStatus, onSelect }) => {
  const cards = ['TOTAL', ...keys];
  return (
    <div className="shr-att-kpis" role="region" aria-label="Attendance summary">
      {cards.map((k) => {
        const meta = KPI_META[k] || { label: ATTENDANCE[k]?.label || k, tone: 'not-marked' };
        const value = k === 'TOTAL' ? summary.TOTAL : summary[k];
        const isActive = k === 'TOTAL' ? !activeStatus : activeStatus === k;
        return (
          <button
            key={k}
            type="button"
            className={`shr-att-kpi is-${meta.tone}${isActive ? ' is-active' : ''}`}
            onClick={() => onSelect(k === 'TOTAL' ? '' : (activeStatus === k ? '' : k))}
          >
            <span>{meta.label}</span>
            <strong>{formatNumber(value)}</strong>
          </button>
        );
      })}
    </div>
  );
};

const Person = ({ row }) => (
  <span className="shr-person">
    <span className="shr-avatar shr-att-avatar" aria-hidden="true">{initialsOf(row.full_name)}</span>
    <span>
      <strong className="shr-att-name">{row.full_name}</strong>
      <small className="shr-att-sub">{row.code}{row.designation && ` • ${row.designation}`}</small>
    </span>
  </span>
);
// ── Tabs ──
const rowKeyProps = (row, selectedId, onSelect) => {
  const empId = row.employee_id || row.id;
  return {
    className: `shr-att-row-clickable${selectedId === empId ? ' is-selected' : ''}`,
    tabIndex: 0,
    onClick: () => onSelect(row),
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect(row);
      }
    },
  };
};

function Today({ request, page, onPage, labelOf, selectedId, onSelect }) {
  return (
    <Results request={request} empty="No employees found" page={page} onPage={onPage}>
      {(rows) => (
        <table className="shr-table shr-att-table">
          <thead><tr><th>Employee</th><th>Branch</th><th>Status</th><th>In</th><th>Out</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} {...rowKeyProps(r, selectedId, onSelect)}>
                <td><Person row={r} /></td>
                <td>{labelOf(r.branch)}</td>
                <td><StatusChip map={ATTENDANCE} value={r.status} />{r.is_re_attendance && <small>Re-attendance allowed</small>}</td>
                <td>{formatTime(r.check_in_time) || '–'}</td>
                <td>{formatTime(r.check_out_time) || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Results>
  );
}

function History({ request, page, onPage, labelOf, selectedId, onSelect }) {
  return (
    <Results request={request} empty="No attendance found" page={page} onPage={onPage}>
      {(rows) => (
        <table className="shr-table shr-att-table">
          <thead><tr><th>Date</th><th>Employee</th><th>Branch</th><th>Status</th><th>In</th><th>Out</th><th>Hours</th><th>Source</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.id}-${r.date}`} {...rowKeyProps(r, selectedId, onSelect)}>
                <td className="shr-nowrap">{formatDate(r.date)}</td>
                <td><Person row={r} /></td>
                <td>{labelOf(r.branch)}</td>
                <td><StatusChip map={ATTENDANCE} value={r.status} /></td>
                <td>{formatTime(r.check_in_time) || '–'}</td>
                <td>{formatTime(r.check_out_time) || '–'}</td>
                <td>{r.duration || '–'}</td>
                <td>{r.is_missing ? 'No record' : SOURCES[r.source] || r.source || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Results>
  );
}

function Exemptions({ request, page, onPage, labelOf, selectedId, onSelect }) {
  return (
    <>
      <p className="shr-muted shr-tab-note">Employees listed below have active or scheduled location/face check exemptions.</p>
      <Results request={request} empty="No exemptions found" page={page} onPage={onPage}>
        {(rows) => (
          <table className="shr-table shr-att-table">
            <thead><tr><th>Employee</th><th>Branch</th><th>Skips</th><th>Dates</th><th>Reason</th><th>State</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} {...rowKeyProps(r, selectedId, onSelect)}>
                  <td><Person row={r} /></td>
                  <td>{labelOf(r.branch)}</td>
                  <td>{[r.location && 'Location', r.face && 'Face'].filter(Boolean).join(' and ')}</td>
                  <td>{r.start_date === r.end_date ? formatDate(r.start_date) : `${formatDate(r.start_date)} to ${formatDate(r.end_date)}`}</td>
                  <td className="shr-reason-cell">{r.reason}{r.approved_by && <small>By {r.approved_by}</small>}</td>
                  <td><StatusChip map={EXEMPTION_STATES} value={r.state} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Results>
    </>
  );
}

function AttendanceCalendarDrawer({ employee, onClose }) {
  const empId = employee.employee_id || employee.id;
  const [month, setMonth] = useState('');
  const closeRef = useRef(null);
  const { data, error, loading, reload } = useSeniorHr(`/employees/${encodeURIComponent(empId)}/attendance${toQuery({ month })}`);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const calendar = React.useMemo(() => {
    if (!data) return null;
    const [year, monthNo] = data.month.split('-').map(Number);
    const dayCount = new Date(Date.UTC(year, monthNo, 0)).getUTCDate();
    const leading = (new Date(Date.UTC(year, monthNo - 1, 1)).getUTCDay() + 6) % 7;
    const byDate = new Map((data.days || []).map((d) => [d.date, d]));
    const counts = { present: 0, late: 0, half_day: 0, leave: 0, absent: 0 };

    const cells = Array.from({ length: dayCount }, (_, idx) => {
      const day = idx + 1;
      const date = `${data.month}-${String(day).padStart(2, '0')}`;
      const rec = byDate.get(date);
      const isSunday = new Date(Date.UTC(year, monthNo - 1, day)).getUTCDay() === 0;
      const isFutureOrToday = date >= data.today;

      if (rec) {
        const tone = CALENDAR_TONE[rec.status] || 'future';
        const label = ATTENDANCE[rec.status]?.label || rec.status;
        const timeText = rec.check_in_time
          ? (rec.check_out_time ? `${formatTime(rec.check_in_time)} to ${formatTime(rec.check_out_time)}` : formatTime(rec.check_in_time))
          : '';
        if (rec.status === 'PRESENT') counts.present += 1;
        else if (rec.status === 'LATE') counts.late += 1;
        else if (rec.status === 'HALF_DAY') counts.half_day += 1;
        else if (rec.status === 'LEAVE') counts.leave += 1;
        else if (rec.status === 'ABSENT') counts.absent += 1;
        return { day, date, tone, label, timeText };
      }

      if (isSunday) return { day, date, tone: 'holiday', label: 'Holiday', timeText: '' };
      if (!isFutureOrToday) {
        counts.absent += 1;
        return { day, date, tone: 'bad', label: 'Absent', timeText: '' };
      }
      return { day, date, tone: 'future', label: '—', timeText: '' };
    });

    return { leading, counts, cells };
  }, [data]);

  const summaryItems = [
    ['present', 'Present'],
    ['late', 'Late'],
    ['half_day', 'Half day'],
    ['leave', 'On leave'],
    ['absent', 'Absent'],
  ];

  return (
    <div className="shr-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="shr-drawer shr-att-drawer" role="dialog" aria-modal="true" aria-label={`Attendance calendar for ${employee.full_name}`}>
        <header className="shr-drawer-head shr-att-drawer-head">
          <span className="shr-avatar shr-att-drawer-avatar" aria-hidden="true">{initialsOf(employee.full_name)}</span>
          <div className="shr-att-drawer-meta">
            <h2>{employee.full_name}</h2>
            <p>{[employee.code, employee.designation].filter(Boolean).join(' • ') || 'Employee'}</p>
          </div>
          <button ref={closeRef} type="button" className="shr-icon-btn shr-att-drawer-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="shr-drawer-body">
          {error && !data && <LoadError message={error} onRetry={reload} />}
          {!data && !error && <p className="shr-muted" role="status">Loading attendance…</p>}
          {data && calendar && (
            <div className={`shr-att-cal-card${loading ? ' shr-stale' : ''}`} aria-busy={loading}>
              <div className="shr-month">
                <button type="button" className="shr-icon-btn" onClick={() => setMonth(shiftMonth(data.month, -1))} aria-label="Previous month">
                  <ChevronLeft size={16} />
                </button>
                <strong>{formatDate(`${data.month}-01`, { month: 'long', year: 'numeric' })}</strong>
                <button type="button" className="shr-icon-btn" onClick={() => setMonth(shiftMonth(data.month, 1))} disabled={data.month >= data.today.slice(0, 7)} aria-label="Next month">
                  <ChevronRight size={16} />
                </button>
              </div>

              {error && <LoadError message={error} onRetry={reload} />}

              <ul className="shr-month-summary shr-att-month-summary">
                {summaryItems.map(([key, label]) => (
                  <li key={key}><strong>{calendar.counts[key]}</strong> {label}</li>
                ))}
              </ul>

              <div className="shr-calendar">
                {WEEKDAYS.map((w) => <span key={w} className="shr-weekday">{w}</span>)}
                {Array.from({ length: calendar.leading }, (_, i) => <span key={`lead-${i}`} />)}
                {calendar.cells.map((cell) => (
                  <div key={cell.date} className={`shr-day is-${cell.tone}`}>
                    <b>{cell.day}</b>
                    <span>{cell.label}</span>
                    {cell.timeText && <small>{cell.timeText}</small>}
                  </div>
                ))}
              </div>

              <div className="shr-att-cal-legend" aria-label="Calendar status legend">
                {CALENDAR_LEGEND.map((item) => (
                  <span key={item.key} className={`shr-att-legend-pill is-${item.key}`}>
                    <i aria-hidden="true" />
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

/** Loading, error and empty states around a table. */
function Results({ request, empty, page, onPage, children }) {
  const { data, error, loading, reload } = request;
  return (
    <>
      {error && <LoadError message={error} onRetry={reload} />}
      {!data && !error && <p className="shr-muted" role="status">Loading…</p>}
      {data && (
        <section className={`shr-card shr-card-flush shr-att-table-card${loading ? ' shr-stale' : ''}`} aria-busy={loading}>
          {data.rows.length === 0
            ? <div className="shr-empty"><h2>{empty}</h2><p className="shr-muted">Try other filters.</p></div>
            : <div className="shr-table-wrap">{children(data.rows)}</div>}
          <Pager data={data} page={page} onPage={onPage} />
        </section>
      )}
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
  const [selectedEmployee, setSelectedEmployee] = useState(null);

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
  // The hook keeps the previous answer while loading; the answer of another tab has other columns
  const shown = request.loading && request.loadedPath?.split('?')[0] !== path.split('?')[0] ? { ...request, data: null } : request;

  const kpiKeys = tab === 'today' ? [...STATUS_KEYS, 'NOT_MARKED'] : (tab === 'history' ? STATUS_KEYS : null);
  const selectedId = selectedEmployee ? (selectedEmployee.employee_id || selectedEmployee.id) : null;

  return (
    <div className="shr-att-shell">
      <section className="shr-att-hero" aria-label="Attendance Console">
        <div>
          <span className="shr-att-kicker">ATTENDANCE OPERATIONS</span>
          <h2>Daily Attendance &amp; Exemptions</h2>
          <p>Monitor live check-ins, review historical records, export logs, and inspect employee attendance calendars.</p>
        </div>
      </section>

      {tab !== 'exemptions' && shown.data?.summary && kpiKeys && (
        <Counts
          summary={shown.data.summary}
          keys={kpiKeys}
          activeStatus={status}
          onSelect={(val) => update({ status: val })}
        />
      )}

      <div className="shr-att-tabs-wrap">
        <Tabs label="Attendance" tabs={TABS} value={tab} onChange={(key) => update({ tab: key === 'today' ? '' : key, status: '' })} />
      </div>

      <section className="shr-att-filters" aria-label="Attendance filters">
        <div className="shr-toolbar" style={{ marginBottom: 0 }}>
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
      </section>

      <div id="shr-tab-panel" role="tabpanel" aria-labelledby={`shr-tab-${tab}`}>
        <View
          request={shown} page={page} onPage={(n) => update({ page: n > 1 ? String(n) : '' })}
          labelOf={(value) => branchLabel(branches, value)}
          selectedId={selectedId}
          onSelect={(row) => setSelectedEmployee(row)}
        />
      </div>
      {selectedEmployee && <AttendanceCalendarDrawer key={selectedId} employee={selectedEmployee} onClose={() => setSelectedEmployee(null)} />}
    </div>
  );
}
