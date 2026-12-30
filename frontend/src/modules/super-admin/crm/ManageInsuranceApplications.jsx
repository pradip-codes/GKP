import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Eye, Hourglass, RefreshCw, Search, ShieldCheck, Umbrella, XCircle } from 'lucide-react';
import api from '../../../services/api';
import { useAuthStore } from '../../../app/store/authStore';
import { useTheme } from '../../../contexts/ThemeContext';
import InsuranceVerificationModal from '../../admin/reports/InsuranceVerificationModal';
import { STATUS_GROUP_LABELS, getStatusGroup } from '../../../utils/applicationStatus';
import { INSURANCE_TYPES, formatRupees, formatSumInsured, getInsuranceTypeLabel, maskInsuranceMobile, maskInsurancePan } from '../../../utils/insuranceConfig';
import { kpiCardProps } from '../../../utils/kpiCard';
import { canExportData } from '../../../utils/subAdminUtils';

const PAGE_SIZES = [25, 50, 100];
const EXPORT_LIMIT = 10000;
const NO_FILTERS = { type: 'all', status: 'all', from: '', to: '' };

// [light, dark] text color of each status; the background is the same color, faded
const STATUS_COLORS = {
  pending: ['#B45309', '#FBBF24'],
  operational_verified: ['#7C3AED', '#A78BFA'],
  approved: ['#15803D', '#4ADE80'],
  rejected: ['#DC2626', '#F87171'],
  cancelled: ['#475569', '#94A3B8']
};

const KPI_CARDS = [
  { status: 'all', label: 'Total Applications', count: 'all', Icon: Umbrella },
  { status: 'pending', label: 'Pending Review', count: 'pending', Icon: Hourglass },
  { status: 'operational_verified', label: 'Operational Verified', count: 'operational_verified', Icon: ShieldCheck },
  { status: 'approved', label: 'Approved', count: 'approved', Icon: CheckCircle2 },
  { status: 'rejected', label: 'Rejected', count: 'rejected', Icon: XCircle }
];

const formatDate = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

/** Who submitted the application: the employee or the partner, with their code. */
const getSource = (app) => {
  const partnerName = [app.partner_first_name, app.partner_last_name].filter(Boolean).join(' ');
  const role = String(app.submitter_role || '').toUpperCase();
  const isPartner = ['PARTNER', 'TEAM_MEMBER'].includes(role);
  if (!isPartner && (app.emp_code || app.employee_id)) {
    return { kind: 'Employee', name: app.employee_name || app.submitted_by_name || '', code: app.emp_code || '' };
  }
  if (isPartner || app.partner_code) {
    return { kind: 'Partner', name: partnerName || app.submitted_by_name || '', code: app.partner_code || '' };
  }
  return { kind: 'Other', name: app.submitted_by ? app.submitted_by_name || '' : '', code: '' };
};

// A leading = + - @ would run as a formula in Excel
const csvCell = (value) => {
  const text = String(value ?? '');
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

const CSV_COLUMNS = [
  ['Application No', (a) => a.app_number],
  ['Date', (a) => formatDate(a.created_at)],
  ['Customer', (a) => a.customer_name],
  ['Mobile', (a) => maskInsuranceMobile(a.customer_mobile)],
  ['PAN', (a) => maskInsurancePan(a.pan_number)],
  ['Insurance Type', getInsuranceTypeLabel],
  ['Policy', (a) => a.product_name],
  ['Provider', (a) => a.insurance_provider || a.bank_name],
  ['Policy Type', (a) => a.policy_type],
  ['Sum Assured', (a) => a.sum_insured],
  ['Tenure', (a) => a.policy_tenure],
  ['Premium', (a) => a.premium_amount],
  ['Policy Number', (a) => a.policy_number],
  ['Submitted By', (a) => getSource(a).kind],
  ['Employee / Partner Name', (a) => getSource(a).name],
  ['Employee / Partner Code', (a) => getSource(a).code],
  ['Status', (a) => STATUS_GROUP_LABELS[getStatusGroup(a)]]
];

const downloadCsv = (rows) => {
  const lines = [CSV_COLUMNS.map(([title]) => csvCell(title)), ...rows.map((row) => CSV_COLUMNS.map(([, value]) => csvCell(value(row))))];
  // The BOM makes Excel read names in Hindi and the rupee sign correctly
  const url = URL.createObjectURL(new Blob([`\uFEFF${lines.map((l) => l.join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `insurance-applications-${new Date().toLocaleDateString('en-CA')}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** Insurance applications submitted by employees and partners, for all five insurance types. */
export default function ManageInsuranceApplications() {
  const { C, isDark } = useTheme();
  const user = useAuthStore((state) => state.user);
  const canExport = canExportData(user);

  const [filters, setFilters] = useState(NO_FILTERS);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);

  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState(null);
  const [isNarrow, setIsNarrow] = useState(() => window.innerWidth < 900);
  const lastRequest = useRef(0);

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 900);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchText.trim() === search) return;
      setSearch(searchText.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchText, search]);

  const datesInvalid = Boolean(filters.from && filters.to && filters.from > filters.to);

  const buildParams = useCallback(() => ({
    category: 'insurance',
    insurance_type: filters.type,
    ...(filters.status !== 'all' ? { status: filters.status } : {}),
    ...(filters.from ? { from_date: filters.from } : {}),
    ...(filters.to ? { to_date: filters.to } : {}),
    ...(search ? { search } : {})
  }), [filters, search]);

  const load = useCallback(async () => {
    if (datesInvalid) return;
    // Only the answer to the newest request is shown
    lastRequest.current += 1;
    const request = lastRequest.current;
    setLoading(true);
    try {
      const { data: body } = await api.get('/applications', { params: { ...buildParams(), page, limit: pageSize }, skipCache: true }); // Refresh must ask the server
      if (request !== lastRequest.current) return;
      const pages = Math.max(1, body?.pagination?.totalPages || 1);
      setRows(Array.isArray(body?.data) ? body.data : []);
      setCounts(body?.status_counts || {});
      setTotal(Number(body?.pagination?.total) || 0);
      setError('');
      if (page > pages) setPage(pages);
    } catch (err) {
      if (request !== lastRequest.current) return;
      setRows([]);
      setCounts({});
      setTotal(0);
      setError(err.response?.data?.message || 'Insurance applications could not be loaded. Please try again.');
    } finally {
      if (request === lastRequest.current) setLoading(false);
    }
  }, [buildParams, datesInvalid, page, pageSize]);

  useEffect(() => {
    const timer = setTimeout(load, 0); // filters changed together make one request
    return () => clearTimeout(timer);
  }, [load]);

  const setFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };
  const clearFilters = () => {
    setFilters(NO_FILTERS);
    setSearchText('');
    setSearch('');
    setPage(1);
  };
  const hasFilters = Boolean(searchText || Object.keys(NO_FILTERS).some((key) => filters[key] !== NO_FILTERS[key]));

  const handleExport = async () => {
    setExporting(true);
    setNotice('');
    try {
      const { data: body } = await api.get('/applications', { params: { ...buildParams(), export: 'true', limit: EXPORT_LIMIT, page: 1 }, skipCache: true });
      const list = Array.isArray(body?.data) ? body.data : [];
      if (list.length === 0) {
        setNotice('There are no applications to export.');
        return;
      }
      downloadCsv(list);
      setNotice(body.pagination?.is_truncated
        ? `Exported the newest ${list.length} of ${body.pagination.total_matching} applications. Use the date filter to export the rest.`
        : `Exported ${list.length} application${list.length === 1 ? '' : 's'}.`);
    } catch (err) {
      setNotice(err.response?.data?.message || 'The export failed. Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const cardStyle = { background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px' };
  const fieldStyle = { width: '100%', height: '40px', padding: '0 10px', borderRadius: '9px', border: `1px solid ${C.border}`, background: C.inputBg || C.card, color: C.text, fontSize: '13.5px', boxSizing: 'border-box', colorScheme: isDark ? 'dark' : 'light' };
  const labelStyle = { display: 'block', fontSize: '11.5px', fontWeight: 700, color: C.textMid, marginBottom: '5px' };
  const buttonStyle = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '7px', height: '38px', padding: '0 14px', borderRadius: '9px', border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: '13px', fontWeight: 700, cursor: 'pointer' };
  const muted = { fontSize: '12px', color: C.textMid };
  const strong = { fontSize: '13.5px', fontWeight: 700, color: C.text, overflowWrap: 'anywhere' };
  const cell = { padding: '12px 14px', verticalAlign: 'top', borderBottom: `1px solid ${C.border}` };

  const renderStatus = (app) => {
    const group = getStatusGroup(app);
    const color = (STATUS_COLORS[group] || STATUS_COLORS.pending)[isDark ? 1 : 0];
    return <span style={{ display: 'inline-block', padding: '4px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 700, color, background: `${color}1F`, whiteSpace: 'nowrap' }}>{STATUS_GROUP_LABELS[group] || group}</span>;
  };
  const renderApplication = (app) => (
    <>
      <div style={{ ...strong, color: C.primary, whiteSpace: isNarrow ? 'normal' : 'nowrap' }}>{app.app_number || '—'}</div>
      <div style={muted}>{formatDate(app.created_at)}</div>
    </>
  );
  const renderCustomer = (app) => (
    <>
      <div style={strong}>{app.customer_name || '—'}</div>
      <div style={muted}>{app.customer_mobile || '—'}</div>
    </>
  );
  const renderPolicy = (app) => (
    <>
      <div style={strong}>{getInsuranceTypeLabel(app)}</div>
      <div style={{ ...muted, overflowWrap: 'anywhere' }}>{[app.product_name, app.insurance_provider || app.bank_name].filter(Boolean).join(' · ') || '—'}</div>
      {app.policy_type && <div style={muted}>{app.policy_type}</div>}
      {app.policy_number && <div style={{ ...muted, overflowWrap: 'anywhere' }}>Policy No: {app.policy_number}</div>}
    </>
  );
  const renderCover = (app) => (
    <>
      <div style={strong}>{app.sum_insured ? formatSumInsured(app.sum_insured) : '—'}</div>
      <div style={muted}>Tenure: {app.policy_tenure || '—'}</div>
      <div style={muted}>Premium: {app.premium_amount ? formatRupees(app.premium_amount) : '—'}</div>
    </>
  );
  const renderSource = (app) => {
    const source = getSource(app);
    return (
      <>
        <div style={strong}>{source.name || '—'}</div>
        <div style={muted}>{[source.kind, source.code].filter(Boolean).join(' · ')}</div>
      </>
    );
  };
  const renderAction = (app) => (
    <button type="button" onClick={() => setSelected(app)} style={{ ...buttonStyle, height: '34px', padding: '0 12px', color: C.primary, whiteSpace: 'nowrap' }}>
      <Eye size={15} /> View / Update
    </button>
  );

  const emptyText = hasFilters ? 'No insurance applications match these filters.' : 'No insurance applications yet.';

  return (
    <div style={{ color: C.text }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '16px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 800, color: C.text }}>Insurance Applications</h1>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: C.textMid }}>Applications submitted by employees and partners</p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button type="button" onClick={load} disabled={loading} style={buttonStyle}><RefreshCw size={15} /> Refresh</button>
          {canExport && (
            <button type="button" onClick={handleExport} disabled={exporting || datesInvalid} style={{ ...buttonStyle, background: C.primaryButton, borderColor: C.primaryButton, color: '#fff', opacity: exporting ? 0.7 : 1 }}>
              <Download size={15} /> {exporting ? 'Exporting...' : 'Export CSV'}
            </button>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? 'repeat(2, minmax(0, 1fr))' : 'repeat(5, minmax(0, 1fr))', gap: '12px', marginBottom: '16px' }}>
        {KPI_CARDS.map(({ status, label, count, Icon }) => {
          const active = filters.status === status;
          const color = status === 'all' ? C.primary : STATUS_COLORS[status][isDark ? 1 : 0];
          return (
            <div key={status} {...kpiCardProps(active, () => setFilter('status', status))} data-kpi={status} style={{ ...cardStyle, borderColor: active ? color : C.border, boxShadow: active ? `0 0 0 1px ${color}` : 'none', padding: '14px 16px', cursor: 'pointer', gridColumn: isNarrow && status === 'all' ? '1 / -1' : 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '12.5px', fontWeight: 700, color: C.textMid }}>{label}</span>
                <Icon size={18} color={color} aria-hidden="true" />
              </div>
              <div style={{ marginTop: '8px', fontSize: '24px', fontWeight: 800, color: C.text }}>{Number(counts[count]) || 0}</div>
            </div>
          );
        })}
      </div>

      <div style={{ ...cardStyle, padding: '14px 16px', marginBottom: '16px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: isNarrow ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 2fr) repeat(4, minmax(0, 1fr))', gap: '12px' }}>
          <div style={{ gridColumn: isNarrow ? '1 / -1' : 'auto' }}>
            <label htmlFor="ins-search" style={labelStyle}>Search</label>
            <div style={{ position: 'relative' }}>
              <Search size={16} color={C.textMid} aria-hidden="true" style={{ position: 'absolute', left: '11px', top: '12px' }} />
              <input id="ins-search" type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Name, mobile, App No, emp/partner code" style={{ ...fieldStyle, paddingLeft: '34px' }} />
            </div>
          </div>
          <div>
            <label htmlFor="ins-type" style={labelStyle}>Insurance Type</label>
            <select id="ins-type" value={filters.type} onChange={(e) => setFilter('type', e.target.value)} style={fieldStyle}>
              <option value="all">All Insurance Types</option>
              {INSURANCE_TYPES.map((t) => <option key={t.slug} value={t.slug}>{t.title}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ins-status" style={labelStyle}>Status</label>
            <select id="ins-status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} style={fieldStyle}>
              <option value="all">All Statuses</option>
              {Object.entries(STATUS_GROUP_LABELS).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ins-from" style={labelStyle}>From Date</label>
            <input id="ins-from" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} style={fieldStyle} />
          </div>
          <div>
            <label htmlFor="ins-to" style={labelStyle}>To Date</label>
            <input id="ins-to" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} style={fieldStyle} />
          </div>
        </div>
        {(hasFilters || datesInvalid || notice) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px', marginTop: '12px' }}>
            {hasFilters && <button type="button" onClick={clearFilters} style={{ ...buttonStyle, height: '32px' }}>Clear filters</button>}
            {datesInvalid && <span role="alert" style={{ fontSize: '13px', fontWeight: 600, color: STATUS_COLORS.rejected[isDark ? 1 : 0] }}>The From date must be on or before the To date.</span>}
            {notice && <span role="status" style={{ fontSize: '13px', fontWeight: 600, color: C.textMid }}>{notice}</span>}
          </div>
        )}
      </div>

      <div style={{ ...cardStyle, overflow: 'hidden' }} aria-busy={loading}>
        {error || rows.length === 0 ? (
          <div role={error ? 'alert' : undefined} style={{ padding: '44px 20px', textAlign: 'center', fontSize: '14px', fontWeight: 600, color: error ? STATUS_COLORS.rejected[isDark ? 1 : 0] : C.textMid }}>
            {error || (loading ? 'Loading insurance applications...' : emptyText)}
          </div>
        ) : isNarrow ? (
          <div style={{ opacity: loading ? 0.55 : 1 }}>
            {rows.map((app) => (
              <article key={app.id} data-app-row style={{ padding: '14px 16px', borderBottom: `1px solid ${C.border}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                  <div style={{ minWidth: 0 }}>{renderApplication(app)}</div>
                  {renderStatus(app)}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', margin: '12px 0' }}>
                  <div>{renderCustomer(app)}</div>
                  <div>{renderPolicy(app)}</div>
                  <div>{renderCover(app)}</div>
                  <div>{renderSource(app)}</div>
                </div>
                {renderAction(app)}
              </article>
            ))}
          </div>
        ) : (
          <div style={{ overflowX: 'auto', opacity: loading ? 0.55 : 1 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: C.bgSecondary }}>
                  {['Application', 'Customer', 'Insurance Type & Policy', 'Cover & Premium', 'Employee / Partner', 'Status', 'Action'].map((title) => (
                    <th key={title} scope="col" style={{ padding: '11px 14px', fontSize: '12px', fontWeight: 700, color: C.textMid, whiteSpace: 'nowrap' }}>{title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((app) => (
                  <tr key={app.id} data-app-row>
                    <td style={cell}>{renderApplication(app)}</td>
                    <td style={cell}>{renderCustomer(app)}</td>
                    <td style={cell}>{renderPolicy(app)}</td>
                    <td style={cell}>{renderCover(app)}</td>
                    <td style={cell}>{renderSource(app)}</td>
                    <td style={cell}>{renderStatus(app)}</td>
                    <td style={cell}>{renderAction(app)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 16px' }}>
            <span style={{ fontSize: '13px', color: C.textMid }}>
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <select aria-label="Rows per page" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} style={{ ...fieldStyle, width: 'auto', height: '34px' }}>
                {PAGE_SIZES.map((size) => <option key={size} value={size}>{size} / page</option>)}
              </select>
              <button type="button" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)} style={{ ...buttonStyle, height: '34px', opacity: page <= 1 ? 0.5 : 1 }}>Previous</button>
              <button type="button" disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)} style={{ ...buttonStyle, height: '34px', opacity: page >= totalPages ? 0.5 : 1 }}>Next</button>
            </div>
          </div>
        )}
      </div>

      {selected && <InsuranceVerificationModal application={selected} onClose={() => setSelected(null)} onRefresh={load} />}
    </div>
  );
}
