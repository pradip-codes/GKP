import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ATTENDANCE, KYC, STAFF_STATUS, branchLabel, initialsOf, toQuery, useSeniorHr } from './seniorHr.api';
import { LoadError, Pager, SearchField, Select, StatusChip } from './SeniorHrParts';
import EmployeeDrawer from './EmployeeDrawer';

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

  return (
    <>
      <section className="shr-page-banner" aria-label="Employee Directory">
        <div>
          <span className="shr-page-banner-kicker">Workforce Directory</span>
          <h2>Employees &amp; Onboarding</h2>
          <p>Search staff across branches, inspect KYC &amp; video verification, and review attendance calendars.</p>
        </div>
      </section>
      <div className="shr-toolbar">
        <SearchField key={searchKey} value={searchKey ? '' : filters.search} onSearch={setSearch} placeholder="Name, code, branch, mobile or email" />
        <Select label="Branch" value={filters.branch} onChange={setFilter('branch')} options={[{ value: '', label: 'All branches' }, ...(branches || [])]} />
        <Select label="Team" value={filters.team} onChange={setFilter('team')} options={TEAMS} />
        <Select label="Status" value={filters.status} onChange={setFilter('status')} options={STATUSES} />
        <Select label="Today" value={filters.attendance} onChange={setFilter('attendance')} options={ATTENDANCE_OPTIONS} />
        <Select label="KYC" value={filters.kyc} onChange={setFilter('kyc')} options={KYC_OPTIONS} />
        {hasFilters && <button type="button" className="shr-btn" onClick={clear}>Clear</button>}
      </div>

      {error && <LoadError message={error} onRetry={reload} />}
      {!data && !error && <p className="shr-muted" role="status">Loading employees…</p>}
      {data && (
        <section className={`shr-card shr-card-flush${loading ? ' shr-stale' : ''}`} aria-busy={loading}>
          {data.rows.length === 0 ? (
            <div className="shr-empty">
              <h2>No employees found</h2>
              <p className="shr-muted">Try another name, or clear the filters.</p>
            </div>
          ) : (
            <div className="shr-table-wrap">
              <table className="shr-table shr-people">
                <thead>
                  <tr><th>Employee</th><th>Branch</th><th>Designation</th><th>Today</th><th>KYC</th><th>Video</th></tr>
                </thead>
                <tbody>
                  {data.rows.map((e) => (
                    <tr key={e.id} onClick={() => update({ id: e.id })}>
                      <td>
                        <span className="shr-person">
                          <span className="shr-avatar" aria-hidden="true">{initialsOf(e.full_name)}</span>
                          <span>
                            <button type="button" className="shr-link" onClick={(ev) => { ev.stopPropagation(); update({ id: e.id }); }}>{e.full_name}</button>
                            <small>{e.code}{e.employee_status !== 'ACTIVE' && ` · ${STAFF_STATUS[e.employee_status]?.label || e.employee_status}`}{e.login_active === false && ' · Login off'}</small>
                          </span>
                        </span>
                      </td>
                      <td>{branchLabel(branches, e.branch)}</td>
                      <td>{e.designation}<small>{e.department}</small></td>
                      <td><StatusChip map={ATTENDANCE} value={e.today_status} /></td>
                      <td><StatusChip map={KYC} value={e.kyc_status} /></td>
                      <td><StatusChip map={KYC} value={e.video_status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager data={data} page={page} onPage={(n) => update({ page: n > 1 ? String(n) : '' })} />
        </section>
      )}

      {openId && <EmployeeDrawer key={openId} id={openId} branchName={(value) => branchLabel(branches, value)} onClose={() => update({ id: '' }, { replace: true })} />}
    </>
  );
}
