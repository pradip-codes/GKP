import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { ATTENDANCE, KYC, STAFF_STATUS, formatDate, formatNumber, formatTime, initialsOf, toQuery, useSeniorHr } from './seniorHr.api';
import { LoadError, StatusChip } from './SeniorHrParts';

const TABS = [
  { key: 'profile', label: 'Profile' },
  { key: 'kyc', label: 'KYC and video' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'work', label: 'CRM work' },
];
const ROLE_LABELS = { HR: 'HR', SENIOR_HR: 'Senior HR', ADMIN: 'Admin', SUPER_ADMIN: 'Super Admin', SUB_ADMIN: 'Sub Admin', KYC_OPERATOR: 'KYC Operator' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const Waiting = ({ error, reload }) => (error ? <LoadError message={error} onRetry={reload} /> : <p className="shr-muted" role="status">Loading…</p>);

function ProfileTab({ employee, branchName }) {
  const rows = [
    ['Mobile', employee.mobile_number], ['Email', employee.email_id], ['Branch', branchName(employee.branch)],
    ['Work location', employee.work_location], ['Department', employee.department], ['Reports to', employee.reports_to],
    ['Joined', formatDate(employee.joining_date)], ['Employment type', employee.employment_type],
    ['Date of birth', formatDate(employee.date_of_birth)], ['Gender', employee.gender],
    ['Access', ROLE_LABELS[employee.role] || 'Employee'],
    ['Login', employee.login_active === null ? 'No login' : employee.login_active ? 'Active' : 'Switched off'],
    ['Last login', !employee.last_login ? 'Never' : `${new Date(employee.last_login).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })}, ${formatTime(employee.last_login)}`],
  ];
  return (
    <dl className="shr-details">
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || <span className="shr-muted">Not set</span>}</dd></div>)}
    </dl>
  );
}

function KycTab({ kyc }) {
  return (
    <>
      <p className="shr-tab-head">Overall <StatusChip map={KYC} value={kyc.overall} /></p>
      <ul className="shr-kyc">
        {kyc.items.map((item) => (
          <li key={item.key}>
            <div>
              <strong>{item.label}</strong>
              {item.number && <small>{item.number}</small>}
              {item.reason && <small className="shr-reason">Reason: {item.reason}</small>}
            </div>
            <StatusChip map={KYC} value={item.status} />
          </li>
        ))}
      </ul>
    </>
  );
}

const shiftMonth = (month, by) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

function AttendanceTab({ id, joined }) {
  const [month, setMonth] = useState('');
  const { data, error, loading, reload } = useSeniorHr(`/employees/${id}/attendance${toQuery({ month })}`);
  if (!data) return <Waiting error={error} reload={reload} />;

  const [year, monthNo] = data.month.split('-').map(Number);
  const dayCount = new Date(Date.UTC(year, monthNo, 0)).getUTCDate();
  const leading = (new Date(Date.UTC(year, monthNo - 1, 1)).getUTCDay() + 6) % 7;
  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const summary = [['present', 'Present'], ['late', 'Late'], ['half_day', 'Half day'], ['leave', 'On leave'], ['absent', 'Absent']];

  return (
    <div className={loading ? 'shr-stale' : undefined} aria-busy={loading}>
      <div className="shr-month">
        <button type="button" className="shr-icon-btn" onClick={() => setMonth(shiftMonth(data.month, -1))} disabled={Boolean(joined) && data.month <= joined.slice(0, 7)} aria-label="Previous month"><ChevronLeft size={16} /></button>
        <strong>{formatDate(`${data.month}-01`, { month: 'long', year: 'numeric' })}</strong>
        <button type="button" className="shr-icon-btn" onClick={() => setMonth(shiftMonth(data.month, 1))} disabled={data.month >= data.today.slice(0, 7)} aria-label="Next month"><ChevronRight size={16} /></button>
      </div>
      {error && <LoadError message={error} onRetry={reload} />}
      <ul className="shr-month-summary">
        {summary.map(([key, label]) => <li key={key}><strong>{data.summary[key]}</strong> {label}</li>)}
      </ul>
      <div className="shr-calendar">
        {WEEKDAYS.map((d) => <span key={d} className="shr-weekday">{d}</span>)}
        {Array.from({ length: leading }, (_, i) => <span key={`blank-${i}`} />)}
        {Array.from({ length: dayCount }, (_, i) => {
          const date = `${data.month}-${String(i + 1).padStart(2, '0')}`;
          const day = byDate.get(date);
          const { label, tone } = ATTENDANCE[day?.status] || { label: '', tone: 'none' };
          return (
            <div key={date} className={`shr-day${day ? ` is-${tone}` : ''}${date === data.today ? ' is-today' : ''}`}>
              <b>{i + 1}</b>
              {day && <span>{label}</span>}
              {day?.check_in_time && <small>{formatTime(day.check_in_time)}{day.check_out_time && ` to ${formatTime(day.check_out_time)}`}</small>}
            </div>
          );
        })}
      </div>
      <p className="shr-muted shr-note">Empty days have no attendance record, for example Sundays and holidays.</p>
    </div>
  );
}

function WorkTab({ id }) {
  const { data, error, reload } = useSeniorHr(`/employees/${id}/work`);
  if (!data) return <Waiting error={error} reload={reload} />;
  return (
    <>
      <p className="shr-tab-head"><span><strong>{formatNumber(data.total)}</strong> applications in total, <strong>{formatNumber(data.approved)}</strong> approved</span></p>
      <div className="shr-table-wrap">
        <table className="shr-table">
          <thead><tr><th>Product</th><th className="shr-num">This month</th><th className="shr-num">All time</th><th className="shr-num">Approved</th></tr></thead>
          <tbody>
            {data.categories.map((c) => (
              <tr key={c.key}>
                <td>{c.label}</td><td className="shr-num">{formatNumber(c.this_month)}</td><td className="shr-num">{formatNumber(c.total)}</td><td className="shr-num">{formatNumber(c.approved)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="shr-muted shr-note">Counts only. Customer details are not shown here.</p>
    </>
  );
}

export default function EmployeeDrawer({ id, branchName, onClose }) {
  const dialog = useRef(null);
  const [tab, setTab] = useState('profile');
  const { data: employee, error, reload } = useSeniorHr(`/employees/${encodeURIComponent(id)}`);

  // A native modal dialog keeps the focus inside, closes with Escape and returns the focus on close
  useEffect(() => {
    const el = dialog.current;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);

  const onTabKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(TABS.findIndex((t) => t.key === tab) + step + TABS.length) % TABS.length].key;
    setTab(next);
    document.getElementById(`shr-tab-${next}`)?.focus();
  };

  return (
    <dialog
      ref={dialog} className="shr-drawer" aria-label={employee ? `${employee.full_name}, employee details` : 'Employee details'}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === dialog.current) onClose(); }}
    >
      <div className="shr-drawer-panel">
        <header className="shr-drawer-head">
          {employee && (
            <>
              <span className="shr-avatar" aria-hidden="true">{initialsOf(employee.full_name)}</span>
              <div>
                <h2>{employee.full_name}</h2>
                <p className="shr-muted">{employee.code} · {employee.designation}</p>
              </div>
              <StatusChip map={STAFF_STATUS} value={employee.employee_status} />
            </>
          )}
          <button type="button" className="shr-icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="shr-tabs" role="tablist" aria-label="Employee details" onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" id={`shr-tab-${t.key}`} aria-selected={tab === t.key} aria-controls="shr-tab-panel" tabIndex={tab === t.key ? 0 : -1} onClick={() => setTab(t.key)}>{t.label}</button>
          ))}
        </div>
        <div className="shr-drawer-body" id="shr-tab-panel" role="tabpanel" aria-labelledby={`shr-tab-${tab}`}>
          {!employee ? <Waiting error={error} reload={reload} /> : (
            <>
              {tab === 'profile' && <ProfileTab employee={employee} branchName={branchName} />}
              {tab === 'kyc' && <KycTab kyc={employee.kyc} />}
              {tab === 'attendance' && <AttendanceTab id={employee.id} joined={employee.joining_date} />}
              {tab === 'work' && <WorkTab id={employee.id} />}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
