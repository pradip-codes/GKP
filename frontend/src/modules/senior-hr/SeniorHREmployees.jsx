import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { ATTENDANCE, KYC, STAFF_STATUS, formatNumber, initialsOf, toQuery, useSeniorHr } from './seniorHr.api';
import { LoadError, Select, StatusChip } from './SeniorHrParts';
import EmployeeDrawer from './EmployeeDrawer';

const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;
const optionsOf = (map, first) => [{ value: '', label: first }, ...Object.entries(map).map(([value, { label }]) => ({ value, label }))];

const TEAMS = [{ value: '', label: 'Everyone' }, { value: 'HR', label: 'HR staff' }, { value: 'EMPLOYEE', label: 'Employees' }, { value: 'ADMIN', label: 'Admins and operators' }];
const STATUSES = [...optionsOf(STAFF_STATUS, 'Active').slice(1).map((o) => (o.value === 'ACTIVE' ? { ...o, value: '' } : o)), { value: 'ALL', label: 'All' }];
const ATTENDANCE_OPTIONS = [{ value: '', label: 'Any' }, { value: 'IN', label: 'Checked in' }, ...optionsOf(ATTENDANCE, '').slice(1)];
const KYC_OPTIONS = [{ value: '', label: 'Any' }, { value: 'INCOMPLETE', label: 'Incomplete' }, { value: 'UNDER_REVIEW', label: 'Under review' }, { value: 'REJECTED', label: 'Rejected' }, { value: 'COMPLETE', label: 'Complete' }];
const FILTERS = ['search', 'branch', 'team', 'status', 'attendance', 'kyc'];

const branchLabel = (branches, value) => branches?.find((b) => b.value === (value || 'NOT_SET'))?.label || value || 'Not set';

export default function SeniorHREmployees() {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k) || '']));
  const page = Math.max(1, Number(params.get('page')) || 1);
  const openId = params.get('id');

  const [term, setTerm] = useState(filters.search);
  const { data: branches } = useSeniorHr('/branches');
  const { data, error, loading, reload } = useSeniorHr(`/employees${toQuery({ ...filters, page, limit: PAGE_SIZE })}`);

  // Filters live in the address bar, so a filtered list can be bookmarked and Back works
  const update = useCallback((changes, options) => setParams((current) => {
    const next = new URLSearchParams(current);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    return next;
  }, options), [setParams]);
  const setFilter = (key) => (value) => update({ [key]: value, page: '' }, { replace: true });

  useEffect(() => {
    if (term.trim() === filters.search) return undefined;
    const timer = setTimeout(() => update({ search: term.trim(), page: '' }, { replace: true }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [term, filters.search, update]);

  const clear = () => { setTerm(''); setParams({}, { replace: true }); };
  const hasFilters = FILTERS.some((k) => filters[k]);
  const first = data ? (data.page - 1) * data.limit + 1 : 0;

  return (
    <>
      <div className="shr-toolbar">
        <label className="shr-field shr-search">
          <span>Search</span>
          <Search size={16} aria-hidden="true" />
          <input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Name, code, branch, mobile or email" maxLength={80} />
        </label>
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
          <div className="shr-pager">
            <span className="shr-muted" role="status">
              {data.rows.length > 0 ? `${formatNumber(first)}–${formatNumber(first + data.rows.length - 1)} of ${formatNumber(data.total)}` : `${formatNumber(data.total)} found`}
            </span>
            <button type="button" className="shr-icon-btn" disabled={page <= 1} onClick={() => update({ page: page > 2 ? String(page - 1) : '' })} aria-label="Previous page"><ChevronLeft size={16} /></button>
            <button type="button" className="shr-icon-btn" disabled={page >= data.total_pages} onClick={() => update({ page: String(page + 1) })} aria-label="Next page"><ChevronRight size={16} /></button>
          </div>
        </section>
      )}

      {openId && <EmployeeDrawer key={openId} id={openId} branchName={(value) => branchLabel(branches, value)} onClose={() => update({ id: '' }, { replace: true })} />}
    </>
  );
}
