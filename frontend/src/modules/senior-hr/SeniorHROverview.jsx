import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDate, formatNumber, formatTime, toQuery, useSeniorHr } from './seniorHr.api';
import { LoadError, Select } from './SeniorHrParts';

const REFRESH_MS = 60000;
const CHART_BLUE = '#257de0';
// Fixed colour per status, validated for colour-blind separation in this order
const DAY_PARTS = [
  { key: 'present', label: 'Present', color: '#257de0' },
  { key: 'late', label: 'Late', color: '#f47230' },
  { key: 'half_day', label: 'Half day', color: '#00b894' },
  { key: 'leave', label: 'On leave', color: '#f2a600' },
  { key: 'absent', label: 'Absent', color: '#ee7fac' },
  { key: 'not_marked', label: 'Not checked in', color: '#c3cad8' },
];
const MAX_DEPARTMENTS = 8;

const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0);

function Tile({ label, value, note, to }) {
  return (
    <Link className="shr-tile" to={to}>
      <span className="shr-tile-label">{label}</span>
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
  return (
    <section className="shr-card">
      <div className="shr-card-head">
        <div>
          <h2>Staff checked in per day</h2>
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
              <CartesianGrid vertical={false} stroke="#e7e7e7" />
              <XAxis dataKey="date" tickFormatter={(d) => formatDate(d, { day: 'numeric', month: 'short' })} tick={{ fill: '#56627a', fontSize: 12 }} tickLine={false} axisLine={{ stroke: '#c2c2c2' }} minTickGap={24} />
              <YAxis allowDecimals={false} tick={{ fill: '#56627a', fontSize: 12 }} tickLine={false} axisLine={false} />
              <Tooltip content={<TrendTooltip />} cursor={{ stroke: '#c2c2c2' }} />
              <Area type="monotone" dataKey="checked_in" stroke={CHART_BLUE} strokeWidth={2} fill={CHART_BLUE} fillOpacity={0.1} dot={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} animationDuration={500} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function TodayCard({ today, date }) {
  return (
    <section className="shr-card">
      <h2>Today&apos;s attendance</h2>
      <p className="shr-muted">{formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <p className="shr-hero">{percent(today.checked_in, today.total)}%</p>
      <p className="shr-muted">{formatNumber(today.checked_in)} of {formatNumber(today.total)} active staff checked in</p>
      <div className="shr-segments" aria-hidden="true">
        {DAY_PARTS.filter((p) => today[p.key] > 0).map((p) => (
          <span key={p.key} style={{ flexGrow: today[p.key], background: p.color }} title={`${p.label}: ${today[p.key]}`} />
        ))}
      </div>
      <ul className="shr-legend">
        {DAY_PARTS.map((p) => (
          <li key={p.key}>
            <i style={{ background: p.color }} aria-hidden="true" /> {p.label} <strong>{formatNumber(today[p.key])}</strong>
          </li>
        ))}
      </ul>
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
  return (
    <>
      <div className="shr-toolbar">
        <Select
          label="Branch" value={branch} onChange={(v) => setParams(v ? { branch: v } : {}, { replace: true })}
          options={[{ value: '', label: 'All branches' }, ...data.branches]}
        />
        <span className="shr-updated shr-muted">Updated {formatTime(data.generated_at)}, refreshes every minute</span>
        <button type="button" className="shr-icon-btn" onClick={reload} aria-label="Refresh now"><RefreshCw size={16} /></button>
      </div>
      {error && <LoadError message={`${error} The figures below may be out of date.`} onRetry={reload} />}

      <div className={loading ? 'shr-stale' : undefined} aria-busy={loading}>
        <div className="shr-tiles">
          <Tile label="Active staff" value={kpis.active_staff} note={`${formatNumber(kpis.joined_this_month)} joined this month`} to={staffLink({})} />
          <Tile label="HR staff" value={kpis.hr_staff} to={staffLink({ team: 'HR' })} />
          <Tile label="Checked in today" value={today.checked_in} note={`${formatNumber(today.half_day)} half day`} to={staffLink({ attendance: 'IN' })} />
          <Tile label="Late today" value={today.late} to={staffLink({ attendance: 'LATE' })} />
          <Tile label="On leave" value={today.leave} note={`${formatNumber(today.absent)} absent`} to={staffLink({ attendance: 'LEAVE' })} />
          <Tile label="Not checked in" value={today.not_marked} to={staffLink({ attendance: 'NOT_MARKED' })} />
          <Tile label="KYC incomplete" value={kpis.kyc_incomplete} note={`${formatNumber(kpis.kyc_review)} waiting for review`} to={staffLink({ kyc: 'INCOMPLETE' })} />
          <Tile label="Onboarding" value={kpis.onboarding} to={staffLink({ status: 'ONBOARDING' })} />
        </div>
        <div className="shr-grid">
          <TrendCard trend={data.trend} />
          <TodayCard today={today} date={data.date} />
          <BranchCard rows={data.branch_split} />
          <DepartmentCard departments={data.departments} />
        </div>
      </div>
    </>
  );
}
