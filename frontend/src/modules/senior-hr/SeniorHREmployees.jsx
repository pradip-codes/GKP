import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, RefreshCw, ShieldAlert, UserCheck, UserPlus, Users } from 'lucide-react';
import { ATTENDANCE, KYC, STAFF_STATUS, branchLabel, formatNumber, initialsOf, toQuery, useSeniorHr } from './seniorHr.api';
import { LoadError, Pager, SearchField, Select, StatusChip } from './SeniorHrParts';
import EmployeeDrawer from './EmployeeDrawer';
import PromotionRequestButton from '../promotions/PromotionRequestButton';

const PAGE_SIZE = 25;
const optionsOf = (map, first) => [{ value: '', label: first }, ...Object.entries(map).map(([value, { label }]) => ({ value, label }))];

const TEAMS = [{ value: '', label: 'Everyone' }, { value: 'HR', label: 'HR staff' }, { value: 'EMPLOYEE', label: 'Employees' }, { value: 'ADMIN', label: 'Admins and operators' }];
const STATUSES = [...optionsOf(STAFF_STATUS, 'Active').slice(1).map((o) => (o.value === 'ACTIVE' ? { ...o, value: '' } : o)), { value: 'ALL', label: 'All' }];
const ATTENDANCE_OPTIONS = [{ value: '', label: 'Any' }, { value: 'IN', label: 'Checked in' }, ...optionsOf(ATTENDANCE, '').slice(1)];
const KYC_OPTIONS = [{ value: '', label: 'Any' }, { value: 'INCOMPLETE', label: 'Incomplete' }, { value: 'UNDER_REVIEW', label: 'Under review' }, { value: 'REJECTED', label: 'Rejected' }, { value: 'COMPLETE', label: 'Complete' }];
const FILTERS = ['search', 'branch', 'team', 'status', 'attendance', 'kyc'];

export default function SeniorHREmployees() {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) || '']));
  const page = Math.max(1, Number(params.get('page')) || 1);
  const openId = params.get('id');

  const [searchKey, setSearchKey] = useState(0);
  const { data: branches } = useSeniorHr('/branches');
  const { data: overview } = useSeniorHr(`/overview${toQuery({ branch: filters.branch })}`);
  const { data, error, loading, reload } = useSeniorHr(`/employees${toQuery({ ...filters, page, limit: PAGE_SIZE })}`);

  // Filters live in the address bar, so a filtered list can be bookmarked and Back works
  const update = useCallback((changes, options) => setParams((current) => {
    const next = new URLSearchParams(current);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    return next;
  }, options), [setParams]);
  const setFilter = (key) => (value) => update({ [key]: value, page: '' }, { replace: true });

  const setSearch = useCallback((search) => update({ search, page: '' }, { replace: true }), [update]);

  // The new key empties the search box
  const clear = () => { setSearchKey((n) => n + 1); setParams({}, { replace: true }); };
  const hasFilters = FILTERS.some((k) => filters[k]);

  const kpiCards = [
    {
      label: 'Total Employees',
      value: data ? formatNumber(data.total) : '—',
      note: hasFilters ? 'Matching current filters' : 'Active directory',
      Icon: Users,
      tone: 'blue',
      onClick: () => update({ status: 'ALL', page: '' }, { replace: true }),
    },
    {
      label: 'Active Employees',
      value: overview ? formatNumber(overview.kpis.active_staff) : '—',
      note: overview ? `${formatNumber(overview.kpis.joined_this_month)} joined this month` : 'Active status',
      Icon: UserCheck,
      tone: 'blue',
      onClick: () => update({ status: '', attendance: '', kyc: '', page: '' }, { replace: true }),
    },
    {
      label: "Today's Checked-in",
      value: overview ? formatNumber(overview.today.checked_in) : '—',
      note: overview ? `${formatNumber(overview.today.late)} late today` : 'Checked in',
      Icon: CalendarCheck,
      tone: 'good',
      onClick: () => update({ attendance: 'IN', page: '' }, { replace: true }),
    },
    {
      label: 'KYC Pending',
      value: overview ? formatNumber(overview.kpis.kyc_incomplete) : '—',
      note: overview ? `${formatNumber(overview.kpis.kyc_review)} waiting review` : 'Verification queue',
      Icon: ShieldAlert,
      tone: 'warn',
      onClick: () => update({ kyc: 'INCOMPLETE', page: '' }, { replace: true }),
    },
    {
      label: 'Onboarding',
      value: overview ? formatNumber(overview.kpis.onboarding) : '—',
      note: 'Pre-activation pipeline',
      Icon: UserPlus,
      tone: 'indigo',
      onClick: () => update({ status: 'ONBOARDING', page: '' }, { replace: true }),
    },
  ];

  return (
    <div className="shr-emp-shell">
      <section className="shr-emp-hero" aria-label="Employee Workforce Directory">
        <div>
          <span className="shr-emp-kicker">Enterprise Workforce Management</span>
          <h2>Employee Workforce Directory</h2>
          <p>Search staff across branches, track daily check-ins, inspect KYC status, and open complete employee profiles.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <PromotionRequestButton mode="request" />
          <button type="button" className="shr-btn shr-emp-refresh" onClick={reload} aria-label="Refresh directory">
            <RefreshCw size={15} aria-hidden="true" /> Refresh
          </button>
        </div>
      </section>

      <div className="shr-emp-kpis">
        {kpiCards.map(({ label, value, note, Icon, tone, onClick }) => (
          <button key={label} type="button" className={`shr-emp-kpi is-${tone}`} onClick={onClick}>
            <div className="shr-emp-kpi-top">
              <span>{label}</span>
              <span className="shr-emp-kpi-icon" aria-hidden="true"><Icon size={19} /></span>
            </div>
            <strong>{value}</strong>
            <small className="shr-emp-kpi-pill">{note}</small>
          </button>
        ))}
      </div>

      <section className="shr-emp-filters" aria-label="Directory filters">
        <div className="shr-toolbar" style={{ marginBottom: 0 }}>
          <SearchField key={searchKey} value={searchKey ? '' : filters.search} onSearch={setSearch} placeholder="Name, code, branch, mobile or email" />
          <Select label="Branch" value={filters.branch} onChange={setFilter('branch')} options={[{ value: '', label: 'All branches' }, ...(branches || [])]} />
          <Select label="Team" value={filters.team} onChange={setFilter('team')} options={TEAMS} />
          <Select label="Status" value={filters.status} onChange={setFilter('status')} options={STATUSES} />
          <Select label="Today" value={filters.attendance} onChange={setFilter('attendance')} options={ATTENDANCE_OPTIONS} />
          <Select label="KYC" value={filters.kyc} onChange={setFilter('kyc')} options={KYC_OPTIONS} />
          {hasFilters && <button type="button" className="shr-btn" onClick={clear}>Clear</button>}
        </div>
      </section>

      {error && <LoadError message={error} onRetry={reload} />}
      {!data && !error && <p className="shr-muted" role="status">Loading employees…</p>}
      {data && (
        <section className={`shr-card shr-card-flush shr-emp-table-card${loading ? ' shr-stale' : ''}`} aria-busy={loading}>
          {data.rows.length === 0 ? (
            <div className="shr-empty">
              <h2>No employees found</h2>
              <p className="shr-muted">Try another name, or clear the filters.</p>
            </div>
          ) : (
            <div className="shr-table-wrap">
              <table className="shr-table shr-people shr-emp-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Designation &amp; Team</th>
                    <th>Branch</th>
                    <th>Today&apos;s Status</th>
                    <th>KYC</th>
                    <th>Video</th>
                    <th>Employment</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((e) => {
                    const resolvedBranch = branchLabel(branches, e.branch);
                    const isBranchUnset = !resolvedBranch || resolvedBranch === 'Not set';
                    return (
                      <tr
                        key={e.id}
                        className={openId === e.id ? 'is-selected' : undefined}
                        onClick={() => update({ id: e.id })}
                      >
                        <td>
                          <span className="shr-person">
                            <span className="shr-avatar shr-emp-avatar" aria-hidden="true">{initialsOf(e.full_name)}</span>
                            <span>
                              <button type="button" className="shr-link shr-emp-name" onClick={(ev) => { ev.stopPropagation(); update({ id: e.id }); }}>{e.full_name}</button>
                              <small className="shr-emp-subline">{e.code}{e.login_active === false && ' • Login off'}</small>
                            </span>
                          </span>
                        </td>
                        <td>
                          <strong className="shr-emp-desig">{e.designation || '—'}</strong>
                          <span className="shr-emp-team-pill">{e.department || 'Unassigned'}</span>
                        </td>
                        <td className={isBranchUnset ? 'shr-emp-branch-empty' : undefined}>{resolvedBranch}</td>
                        <td><StatusChip map={ATTENDANCE} value={e.today_status} /></td>
                        <td><StatusChip map={KYC} value={e.kyc_status} /></td>
                        <td><StatusChip map={KYC} value={e.video_status} /></td>
                        <td><StatusChip map={STAFF_STATUS} value={e.employee_status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pager data={data} page={page} onPage={(n) => update({ page: n > 1 ? String(n) : '' })} />
        </section>
      )}

      {openId && <EmployeeDrawer key={openId} id={openId} branchName={(value) => branchLabel(branches, value)} onClose={() => update({ id: '' }, { replace: true })} />}
    </div>
  );
}
