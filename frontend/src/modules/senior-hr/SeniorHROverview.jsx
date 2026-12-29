import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  Building2,
  CalendarCheck,
  CalendarOff,
  Clock,
  IndianRupee,
  LogIn,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDate, formatNumber, formatTime, toQuery, useSeniorHr } from './seniorHr.api';
import { LoadError, Select } from './SeniorHrParts';

const REFRESH_MS = 60000;
const CHART_SAGE = '#648F83';
const CHART_GOLD = '#B18A65';
// Fixed colour per status, aligned with the Warm Ivory + Sage + Plum + Gold palette
const DAY_PARTS = [
  { key: 'present', label: 'Present', color: '#648F83' },
  { key: 'late', label: 'Late', color: '#C18A36' },
  { key: 'half_day', label: 'Half day', color: '#27866B' },
  { key: 'leave', label: 'On leave', color: '#B18A65' },
  { key: 'absent', label: 'Absent', color: '#CE5D68' },
  { key: 'not_marked', label: 'Not checked in', color: '#B8C8C0' },
];
const MAX_DEPARTMENTS = 8;

const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);

function Tile({ label, value, note, to, Icon, tone = 'blue' }) {
  return (
    <Link className={`shr-tile shr-ov-tile is-${tone}`} to={to}>
      <div className="shr-ov-tile-top">
        <span className="shr-tile-label">{label}</span>
        {Icon && (
          <span className="shr-ov-tile-icon" aria-hidden="true">
            <Icon size={16} />
          </span>
        )}
      </div>
      <strong>{formatNumber(value)}</strong>
      <span className="shr-tile-note">{note || '\u00a0'}</span>
    </Link>
  );
}

function TrendTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const day = payload[0].payload;
  return (
    <div className="shr-tooltip">
      <span>{formatDate(day.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
      <div><strong>{formatNumber(day.checked_in)}</strong> checked in</div>
      <div><strong>{formatNumber(day.on_leave)}</strong> on leave</div>
    </div>
  );
}

function TrendCard({ trend }) {
  const [asTable, setAsTable] = useState(false);
  const latest = trend.length ? trend[trend.length - 1] : null;
  const prev = trend.length > 1 ? trend[trend.length - 2] : null;
  const delta = latest && prev ? (latest.checked_in - prev.checked_in) : null;
  const deltaClass = delta > 0 ? ' is-good' : delta < 0 ? ' is-bad' : '';

  return (
    <section className="shr-card">
      <div className="shr-card-head">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2>Staff checked in per day</h2>
            {delta !== null && (
              <span className={`shr-trend-badge${deltaClass}`}>
                {delta > 0 ? `+${formatNumber(delta)}` : formatNumber(delta)} vs previous day
              </span>
            )}
          </div>
          <p className="shr-muted">Last 14 days, including today so far</p>
        </div>
        <button type="button" className="shr-btn" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
          {asTable ? 'Show chart' : 'Show table'}
        </button>
      </div>
      {asTable ? (
        <div className="shr-table-wrap shr-trend-table">
          <table className="shr-table">
            <thead><tr><th>Date</th><th className="shr-num">Checked in</th><th className="shr-num">On leave</th></tr></thead>
            <tbody>
              {[...trend].reverse().map((d) => (
                <tr key={d.date}>
                  <td>{formatDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                  <td className="shr-num">{formatNumber(d.checked_in)}</td>
                  <td className="shr-num">{formatNumber(d.on_leave)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="shr-chart">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trend} margin={{ top: 12, right: 16, bottom: 0, left: -12 }} accessibilityLayer>
              <defs>
                <linearGradient id="shrTrendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART_SAGE} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={CHART_SAGE} stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#CFDED6" />
              <XAxis dataKey="date" tickFormatter={(d) => formatDate(d, { day: 'numeric', month: 'short' })} tick={{ fill: '#71827B', fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#CFDED6' }} minTickGap={24} />
              <YAxis allowDecimals={false} tick={{ fill: '#71827B', fontSize: 12 }} tickLine={false} axisLine={false} />
              <Tooltip content={<TrendTooltip />} cursor={{ stroke: '#B18A65' }} />
              <Area type="monotone" dataKey="checked_in" stroke={CHART_SAGE} strokeWidth={2.5} fill="url(#shrTrendFill)" dot={false} activeDot={{ r: 5, fill: CHART_GOLD, stroke: '#FBFAF6', strokeWidth: 2 }} animationDuration={500} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function DonutTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const item = payload[0].payload;
  return (
    <div className="shr-tooltip">
      <span>{item.label}</span>
      <div><strong>{formatNumber(item.value)}</strong> staff</div>
    </div>
  );
}

function TodayCard({ today, date }) {
  const segments = DAY_PARTS.map((p) => ({ ...p, value: Number(today[p.key] || 0) }));
  const chartData = segments.filter((s) => s.value > 0);
  const displayData = chartData.length ? chartData : [{ key: 'empty', label: 'No active staff', value: 1, color: '#CFDED6' }];
  const checkedInPct = percent(today.checked_in, today.total);

  return (
    <section className="shr-card shr-card-sage">
      <h2>Today&apos;s attendance</h2>
      <p className="shr-muted">{formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <div className="shr-donut-wrap">
        <div className="shr-donut-box">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={displayData}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius={68}
                outerRadius={96}
                paddingAngle={chartData.length > 1 ? 2 : 0}
                stroke="none"
                animationDuration={650}
              >
                {displayData.map((entry) => (
                  <Cell key={entry.key} fill={entry.color} />
                ))}
              </Pie>
              {chartData.length > 0 && <Tooltip content={<DonutTooltip />} />}
            </PieChart>
          </ResponsiveContainer>
          <div className="shr-donut-center">
            <span className="shr-donut-pct">{checkedInPct}%</span>
            <span className="shr-donut-sub">
              {formatNumber(today.checked_in)} / {formatNumber(today.total)} expected
            </span>
          </div>
        </div>
        <ul className="shr-donut-legend">
          {segments.map((p) => (
            <li key={p.key}>
              <i style={{ background: p.color }} aria-hidden="true" />
              <span>{p.label}</span>
              <strong>{formatNumber(p.value)}</strong>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function StatusComparisonCard({ today }) {
  const compareRows = [
    { name: 'Present', count: Number(today.present || 0), fill: '#648F83' },
    { name: 'Late', count: Number(today.late || 0), fill: '#C18A36' },
    { name: 'Half day', count: Number(today.half_day || 0), fill: '#27866B' },
    { name: 'On leave', count: Number(today.leave || 0), fill: '#B18A65' },
    { name: 'Absent', count: Number(today.absent || 0), fill: '#CE5D68' },
  ];
  const checkedIn = Number(today.checked_in || 0);
  return (
    <section className="shr-card">
      <h2>Attendance status &amp; late distribution</h2>
      <p className="shr-muted">Present vs absent breakdown and arrival punctuality today</p>
      <div className="shr-mix-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={compareRows} layout="vertical" margin={{ top: 6, right: 20, bottom: 0, left: 6 }}>
            <CartesianGrid horizontal={false} stroke="#CFDED6" />
            <XAxis type="number" allowDecimals={false} tick={{ fill: '#71827B', fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#CFDED6' }} />
            <YAxis type="category" dataKey="name" width={74} tick={{ fill: '#293B36', fontSize: 12, fontWeight: 600 }} tickLine={false} axisLine={false} />
            <Tooltip
              cursor={{ fill: '#F5F1E8' }}
              formatter={(value) => [`${formatNumber(value)} staff`, 'Count']}
              contentStyle={{ background: '#FBFAF6', borderRadius: 10, borderColor: '#CFDED6', fontSize: 13, color: '#293B36' }}
            />
            <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={20} animationDuration={550}>
              {compareRows.map((entry) => (
                <Cell key={entry.name} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="shr-late-strip">
        <div className="shr-late-stat">
          <span>On-time share</span>
          <strong>{percent(today.present, checkedIn)}%</strong>
        </div>
        <div className="shr-late-stat">
          <span>Late arrival share</span>
          <strong>{percent(today.late, checkedIn)}%</strong>
        </div>
        <div className="shr-late-stat">
          <span>Absent + Leave</span>
          <strong>{formatNumber(Number(today.absent || 0) + Number(today.leave || 0))}</strong>
        </div>
      </div>
    </section>
  );
}

function BranchCard({ rows }) {
  return (
    <section className="shr-card">
      <h2>Branches today</h2>
      <div className="shr-table-wrap">
        <table className="shr-table">
          <thead>
            <tr><th>Branch</th><th className="shr-num">Staff</th><th>Checked in</th><th className="shr-num">On leave</th><th className="shr-num">Not checked in</th></tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.value}>
                <td><Link className="shr-link" to={`/senior-hr/employees${toQuery({ branch: b.value })}`}>{b.label}</Link></td>
                <td className="shr-num">{formatNumber(b.total)}</td>
                <td>
                  <span className="shr-meter-row">
                    <span className="shr-meter" aria-hidden="true"><span style={{ width: `${percent(b.checked_in, b.total)}%` }} /></span>
                    {formatNumber(b.checked_in)} ({percent(b.checked_in, b.total)}%)
                  </span>
                </td>
                <td className="shr-num">{formatNumber(b.leave)}</td>
                <td className="shr-num">{formatNumber(b.not_marked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function DepartmentCard({ departments }) {
  const rest = departments.slice(MAX_DEPARTMENTS);
  const rows = departments.slice(0, MAX_DEPARTMENTS);
  if (rest.length) rows.push({ name: `Other (${rest.length})`, staff: rest.reduce((n, d) => n + d.staff, 0) });
  const max = Math.max(1, ...rows.map((d) => d.staff));
  return (
    <section className="shr-card">
      <h2>Active staff by department</h2>
      <ul className="shr-bars">
        {rows.map((d) => (
          <li key={d.name}>
            <span className="shr-bar-name" title={d.name}>{d.name}</span>
            <span className="shr-bar-track"><span style={{ width: `${(d.staff / max) * 100}%` }} /><strong>{formatNumber(d.staff)}</strong></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function SeniorHROverview() {
  const [params, setParams] = useSearchParams();
  const branch = params.get('branch') || '';
  const { data, error, loading, reload } = useSeniorHr(`/overview${toQuery({ branch })}`, REFRESH_MS);
  const staffLink = (filters) => `/senior-hr/employees${toQuery({ branch, ...filters })}`;

  if (!data) return error ? <LoadError message={error} onRetry={reload} /> : <p className="shr-muted" role="status">Loading overview…</p>;

  const { kpis, today } = data;
  const activeBranchLabel = branch
    ? (data.branches.find((b) => b.value === branch)?.label || branch)
    : 'All branches';

  return (
    <div className="shr-ov-shell">
      <section className="shr-ov-banner" aria-label="Senior HR Command Center summary">
        <div className="shr-ov-banner-main">
          <span className="shr-ov-pill">
            <Activity size={13} aria-hidden="true" />
            SENIOR HR COMMAND CENTER
          </span>
          <h2>Workforce &amp; Attendance Command</h2>
          <p className="shr-ov-banner-sub">
            {formatDate(data.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            {' · '}
            <span>{activeBranchLabel}</span>
          </p>
        </div>

        <div className="shr-ov-banner-controls">
          <Select
            label="Branch"
            value={branch}
            onChange={(v) => setParams(v ? { branch: v } : {}, { replace: true })}
            options={[{ value: '', label: 'All branches' }, ...data.branches]}
          />
          <div className="shr-ov-refresh-group">
            <span className="shr-ov-status">
              <i aria-hidden="true" /> Updated {formatTime(data.generated_at)} · 60s auto-refresh
            </span>
            <button type="button" className="shr-btn shr-ov-refresh-btn" onClick={reload} aria-label="Refresh now">
              <RefreshCw size={15} aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>
      </section>

      {error && <LoadError message={`${error} The figures below may be out of date.`} onRetry={reload} />}

      <div className={loading ? 'shr-stale' : undefined} aria-busy={loading}>
        <div className="shr-tiles">
          <Tile label="Active staff" value={kpis.active_staff} note={`${formatNumber(kpis.joined_this_month)} joined this month`} to={staffLink({})} Icon={Users} tone="sage-pale" />
          <Tile label="HR staff" value={kpis.hr_staff} to={staffLink({ team: 'HR' })} Icon={UserCheck} tone="gold" />
          <Tile label="Checked in today" value={today.checked_in} note={`${formatNumber(today.half_day)} half day`} to={staffLink({ attendance: 'IN' })} Icon={LogIn} tone="sage-pale" />
          <Tile label="Late today" value={today.late} to={staffLink({ attendance: 'LATE' })} Icon={Clock} tone="amber" />
          <Tile label="On leave" value={today.leave} note={`${formatNumber(today.absent)} absent`} to={staffLink({ attendance: 'LEAVE' })} Icon={CalendarOff} tone="gold" />
          <Tile label="Not checked in" value={today.not_marked} to={staffLink({ attendance: 'NOT_MARKED' })} Icon={UserX} tone="slate" />
          <Tile label="KYC incomplete" value={kpis.kyc_incomplete} note={`${formatNumber(kpis.kyc_review)} waiting for review`} to={staffLink({ kyc: 'INCOMPLETE' })} Icon={ShieldAlert} tone="rose" />
          <Tile label="Onboarding" value={kpis.onboarding} to={staffLink({ status: 'ONBOARDING' })} Icon={UserPlus} tone="emerald" />
        </div>

        <section className="shr-ov-actions-card" aria-label="Quick Actions">
          <div className="shr-ov-actions-head">
            <h3>Quick Actions</h3>
            <span className="shr-muted">Jump directly to Senior HR operations</span>
          </div>
          <div className="shr-ov-actions-grid">
            <Link className="shr-ov-action" to={staffLink({})}>
              <Users size={16} aria-hidden="true" />
              <span>Employee Directory</span>
              <ArrowUpRight size={14} className="shr-ov-action-arrow" aria-hidden="true" />
            </Link>
            <Link className="shr-ov-action" to="/senior-hr/attendance">
              <CalendarCheck size={16} aria-hidden="true" />
              <span>Attendance Console</span>
              <ArrowUpRight size={14} className="shr-ov-action-arrow" aria-hidden="true" />
            </Link>
            <Link className="shr-ov-action" to="/senior-hr/payroll">
              <IndianRupee size={16} aria-hidden="true" />
              <span>Payroll Center</span>
              <ArrowUpRight size={14} className="shr-ov-action-arrow" aria-hidden="true" />
            </Link>
            <Link className="shr-ov-action" to={staffLink({ kyc: 'INCOMPLETE' })}>
              <ShieldAlert size={16} aria-hidden="true" />
              <span>KYC Review Queue</span>
              <ArrowUpRight size={14} className="shr-ov-action-arrow" aria-hidden="true" />
            </Link>
            <Link className="shr-ov-action" to={staffLink({ status: 'ONBOARDING' })}>
              <Building2 size={16} aria-hidden="true" />
              <span>Onboarding Pipeline</span>
              <ArrowUpRight size={14} className="shr-ov-action-arrow" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <div className="shr-grid">
          <TrendCard trend={data.trend} />
          <TodayCard today={today} date={data.date} />
          <StatusComparisonCard today={today} />
          <DepartmentCard departments={data.departments} />
        </div>
        <BranchCard rows={data.branch_split} />
      </div>
    </div>
  );
}
