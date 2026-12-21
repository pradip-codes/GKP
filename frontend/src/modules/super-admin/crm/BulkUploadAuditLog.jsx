import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronDown, ChevronRight, FileSpreadsheet, Loader2, Search } from 'lucide-react';
import api from '../../../services/api';
import { useTheme, makeS } from '../../../contexts/ThemeContext';

const UPLOADS_PER_PAGE = 20;
const ROWS_PER_PAGE = 50;

const STATUS_LABELS = {
  updated: 'Updated',
  no_change: 'No change',
  not_found: 'Not found',
  missing_id: 'No Application ID',
  duplicate: 'Duplicate row',
  ambiguous: 'Bank no. on many apps',
  wrong_bank: 'Wrong bank',
  invalid_id: 'Invalid number',
  not_credit_card: 'Not a credit card',
  failed: 'Failed'
};

// Bank-locked match modes → the bank they belong to.
const MATCH_MODE_BANK = { sbi_application_number: 'SBI', axis_application_no: 'AXIS' };

// What kind of file an upload was, for the uploads list.
const uploadKindLabel = (u) => {
  const bank = u.bank || MATCH_MODE_BANK[u.match_mode] || '';
  const kind = u.match_mode === 'application_id' || !u.match_mode ? 'Application ID file' : 'Bank dump';
  return bank ? `${bank} · ${kind}` : kind;
};

const formatDateTime = (v) => new Date(v).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'
});

const errorText = (e, fallback) => e.response?.data?.message || e.message || fallback;

function Pager({ page, total, limit, onChange, S, C }) {
  const pages = Math.max(Math.ceil(total / limit), 1);
  if (pages <= 1) return null;
  const btn = (disabled) => ({ ...S.btn('outline'), padding: '6px 12px', fontSize: 12, opacity: disabled ? 0.5 : 1, cursor: disabled ? 'not-allowed' : 'pointer' });
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 12.5, color: C.textLight }}>
      <span>Page {page} of {pages} ({total} total)</span>
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)} style={btn(page <= 1)}>Previous</button>
        <button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)} style={btn(page >= pages)}>Next</button>
      </div>
    </div>
  );
}

/** Applications of one uploaded file, with old → new per field. */
function UploadDetails({ uploadId, initialSearch }) {
  const { C } = useTheme();
  const S = makeS(C);
  const [status, setStatus] = useState('updated');
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr('');
    api.get(`/admin/applications/bulk-uploads/${uploadId}`, { params: { status, search: search || undefined, page, limit: ROWS_PER_PAGE } })
      .then((res) => { if (active) setData(res.data?.data || { items: [], total: 0 }); })
      .catch((e) => { if (active) setErr(errorText(e, 'Failed to load the changes of this upload')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [uploadId, status, search, page]);

  const statusColor = (s) => (s === 'updated' ? C.green : ['failed', 'ambiguous', 'wrong_bank', 'invalid_id', 'not_credit_card'].includes(s) ? C.red : s === 'no_change' ? C.textLight : C.gold);
  const cell = { padding: '10px 12px', verticalAlign: 'top' };

  return (
    <div style={{ padding: 16, background: C.bg }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
        {[['updated', 'Updated'], ['problems', 'Problems'], ['all', 'All rows']].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => { setStatus(key); setPage(1); }}
            style={{ padding: '5px 12px', borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: 'pointer', border: `1px solid ${status === key ? C.teal : C.border}`, background: status === key ? `${C.teal}18` : C.card, color: status === key ? C.teal : C.textMid }}
          >
            {label}
          </button>
        ))}
        <form onSubmit={(e) => { e.preventDefault(); setSearch(searchInput.trim()); setPage(1); }} style={{ flex: '1 1 200px', maxWidth: 320, marginLeft: 'auto' }}>
          <input style={{ ...S.input, padding: '7px 10px', fontSize: 12.5 }} aria-label="Find application in this upload" placeholder="Find application no. and press Enter" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
        </form>
      </div>

      {err && <div style={{ color: C.red, fontSize: 13, padding: '8px 0' }}>{err}</div>}
      {loading ? (
        <div style={{ padding: 24, textAlign: 'center', color: C.textLight, fontSize: 13 }}>Loading changes…</div>
      ) : !err && (
        <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 10, background: C.card }}>
          <table style={{ width: '100%', minWidth: 640, borderCollapse: 'collapse', fontSize: 12.5, color: C.text, textAlign: 'left' }}>
            <thead>
              <tr style={{ background: C.bgSecondary, color: C.textMid }}>
                {['File row', 'Application', 'Result', 'Changes (old → new)'].map(h => <th key={h} style={{ padding: '9px 12px' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 ? (
                <tr><td colSpan={4} style={{ padding: 20, textAlign: 'center', color: C.textLight }}>No rows in this view.</td></tr>
              ) : data.items.map(item => (
                <tr key={item.id} style={{ borderTop: `1px solid ${C.border}` }}>
                  <td style={{ ...cell, color: C.textLight }}>{item.row_number}</td>
                  <td style={{ ...cell, fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {item.application_number || '—'}
                    {item.reference_number && item.reference_number !== item.application_number && (
                      <div style={{ fontWeight: 500, fontSize: 11, color: C.textLight }}>Bank ref: {item.reference_number}</div>
                    )}
                  </td>
                  <td style={{ ...cell, fontWeight: 700, whiteSpace: 'nowrap', color: statusColor(item.status) }}>{STATUS_LABELS[item.status] || item.status}</td>
                  <td style={{ ...cell, wordBreak: 'break-word' }}>
                    {item.changes.map((c, i) => (
                      <div key={i}>
                        <strong>{c.field}:</strong>{' '}
                        <span style={{ color: C.red, textDecoration: c.old ? 'line-through' : 'none' }}>{c.old || '(empty)'}</span>{' → '}
                        <span style={{ color: C.green, fontWeight: 700 }}>{c.new}</span>
                      </div>
                    ))}
                    {item.errors.map((e, i) => <div key={`e${i}`} style={{ color: C.gold }}>⚠ {e}</div>)}
                    {!item.changes.length && !item.errors.length && <span style={{ color: C.textLight }}>—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} total={data.total} limit={ROWS_PER_PAGE} onChange={setPage} S={S} C={C} />
    </div>
  );
}

/** Audit log of "Upload Bulk Application": who uploaded which file, when, and what it changed. */
export default function BulkUploadAuditLog() {
  const { C } = useTheme();
  const S = makeS(C);
  const navigate = useNavigate();
  const location = useLocation();
  // Opened from /admin/applications (Administrative Operator) or /super-admin/applications
  const backPath = location.pathname.startsWith('/admin/') ? '/admin/applications' : '/super-admin/applications';

  const emptyFilters = { search: '', from_date: '', to_date: '' };
  const [form, setForm] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [uploads, setUploads] = useState([]);
  const [total, setTotal] = useState(0);
  const [openId, setOpenId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const fetchUploads = useCallback(async (isActive) => {
    setLoading(true);
    setErr('');
    try {
      const res = await api.get('/admin/applications/bulk-uploads', {
        params: {
          page, limit: UPLOADS_PER_PAGE,
          search: filters.search.trim() || undefined,
          from_date: filters.from_date || undefined,
          to_date: filters.to_date || undefined
        }
      });
      if (!isActive()) return;
      setUploads(res.data?.data || []);
      setTotal(res.data?.pagination?.total || 0);
    } catch (e) {
      if (isActive()) setErr(errorText(e, 'Failed to load the audit log'));
    } finally {
      if (isActive()) setLoading(false);
    }
  }, [page, filters]);

  useEffect(() => {
    let active = true;
    fetchUploads(() => active);
    return () => { active = false; };
  }, [fetchUploads]);

  const applyFilters = (next) => { setForm(next); setFilters(next); setPage(1); setOpenId(null); };
  const label = { fontSize: 11, fontWeight: 700, color: C.textLight, display: 'block', marginBottom: 4 };
  const cell = { padding: '12px 14px', verticalAlign: 'top' };

  return (
    <div style={{ fontFamily: 'Inter, sans-serif', paddingBottom: 80 }}>
      <button type="button" onClick={() => navigate(backPath)} style={{ background: 'none', border: 'none', padding: 0, marginBottom: 10, color: C.teal, fontSize: 13, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
        <ArrowLeft size={16} /> Applications Tracking
      </button>
      <h2 style={{ fontSize: 24, fontWeight: 900, color: C.text, margin: 0 }}>Bulk Upload Audit Log</h2>
      <p style={{ fontSize: 13, color: C.textLight, margin: '4px 0 20px' }}>
        Every applied bulk application file: when it was uploaded, by which account, and what changed in each application.
      </p>

      <form onSubmit={(e) => { e.preventDefault(); applyFilters(form); }} style={{ ...S.card, padding: 16, marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        <div style={{ flex: '1 1 240px' }}>
          <label htmlFor="bua-search" style={label}>Search</label>
          <input id="bua-search" style={S.input} placeholder="Application no., bank ref, file name or account" value={form.search} onChange={(e) => setForm({ ...form, search: e.target.value })} />
        </div>
        <div style={{ flex: '0 1 150px' }}>
          <label htmlFor="bua-from" style={label}>From</label>
          <input id="bua-from" type="date" style={S.input} value={form.from_date} onChange={(e) => setForm({ ...form, from_date: e.target.value })} />
        </div>
        <div style={{ flex: '0 1 150px' }}>
          <label htmlFor="bua-to" style={label}>To</label>
          <input id="bua-to" type="date" style={S.input} value={form.to_date} onChange={(e) => setForm({ ...form, to_date: e.target.value })} />
        </div>
        <button type="submit" style={{ ...S.btn('primary'), padding: '10px 18px', display: 'flex', alignItems: 'center', gap: 6 }}><Search size={15} /> Search</button>
        <button type="button" onClick={() => applyFilters(emptyFilters)} style={{ ...S.btn('outline'), padding: '10px 16px' }}>Reset</button>
      </form>

      {err && <div role="alert" style={{ padding: 14, background: `${C.red}10`, border: `1px solid ${C.red}30`, borderRadius: 12, color: C.red, marginBottom: 16, fontSize: 13 }}>{err}</div>}

      <div style={{ ...S.card, padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: C.textLight, fontSize: 13 }}>
            <Loader2 size={20} className="animate-spin" style={{ marginBottom: 6 }} /><div>Loading uploads…</div>
          </div>
        ) : uploads.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: C.textLight, fontSize: 13 }}>
            {err ? 'Nothing to show.' : filters.search || filters.from_date || filters.to_date ? 'No uploads match these filters.' : 'No bulk uploads recorded yet. New uploads appear here after you apply them.'}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 860, borderCollapse: 'collapse', textAlign: 'left', fontSize: 13, color: C.text }}>
              <thead>
                <tr style={{ background: C.bgSecondary, color: C.textMid, fontSize: 12 }}>
                  {['', 'Uploaded at', 'Uploaded by', 'File', 'Rows', 'Updated', 'No change', 'Not found', 'Other problems'].map((h, i) => <th key={i} style={{ padding: '12px 14px' }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {uploads.map((u) => {
                  const open = openId === u.id;
                  const n = u.counts || {};
                  const others = (n.failed || 0) + (n.ambiguous || 0) + (n.duplicate || 0) + (n.missing_id || 0) + (n.wrong_bank || 0) + (n.invalid_id || 0) + (n.not_credit_card || 0);
                  return (
                    <React.Fragment key={u.id}>
                      <tr onClick={() => setOpenId(open ? null : u.id)} style={{ borderTop: `1px solid ${C.border}`, cursor: 'pointer', background: open ? `${C.teal}0D` : 'transparent' }}>
                        <td style={{ ...cell, width: 30 }}>
                          <button type="button" aria-expanded={open} aria-label={open ? 'Hide changes' : 'Show changes'} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: C.textMid }}>
                            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          </button>
                        </td>
                        <td style={{ ...cell, whiteSpace: 'nowrap' }}>{formatDateTime(u.created_at)}</td>
                        <td style={cell}>
                          <div style={{ fontWeight: 700 }}>{u.uploaded_by_name || u.uploaded_by_email || 'Unknown account'}</div>
                          {u.uploaded_by_name && u.uploaded_by_email && <div style={{ fontSize: 11.5, color: C.textLight }}>{u.uploaded_by_email}</div>}
                          <div style={{ fontSize: 11.5, color: C.textLight }}>{[String(u.uploaded_by_role || '').replace(/_/g, ' '), u.ip_address && `IP ${u.ip_address}`].filter(Boolean).join(' · ')}</div>
                        </td>
                        <td style={{ ...cell, wordBreak: 'break-word' }}>
                          <span style={{ display: 'flex', gap: 6 }}><FileSpreadsheet size={15} color={C.teal} style={{ flexShrink: 0, marginTop: 1 }} /> {u.file_name || '—'}</span>
                          <div style={{ fontSize: 11.5, color: C.textLight }}>{uploadKindLabel(u)}</div>
                        </td>
                        <td style={cell}>{n.total_rows ?? 0}</td>
                        <td style={{ ...cell, fontWeight: 800, color: C.green }}>{n.updated ?? 0}</td>
                        <td style={cell}>{n.no_change ?? 0}</td>
                        <td style={cell}>{n.not_found ?? 0}</td>
                        <td style={{ ...cell, color: others ? C.red : C.text }}>{others}</td>
                      </tr>
                      {open && (
                        <tr><td colSpan={9} style={{ padding: 0, borderTop: `1px solid ${C.border}` }}>
                          {/* Keep the searched application in focus when the search was an application number */}
                          <UploadDetails uploadId={u.id} initialSearch={/\d{5,}/.test(filters.search) && !/\.(xlsx?|csv)$|@/i.test(filters.search) ? filters.search.trim() : ''} />
                        </td></tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Pager page={page} total={total} limit={UPLOADS_PER_PAGE} onChange={(p) => { setPage(p); setOpenId(null); }} S={S} C={C} />
    </div>
  );
}
