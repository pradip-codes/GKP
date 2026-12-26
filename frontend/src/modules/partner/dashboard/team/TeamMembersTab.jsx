import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Pencil, RefreshCw, Search, UserCheck, UserX } from 'lucide-react';
import { useTheme } from '../../../../contexts/ThemeContext';
import api from '../../../../services/api';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'pending', label: 'Pending' },
  { value: 'inactive', label: 'Removed' }
];

const fmt = (v) => `₹${(Number(v) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

// "Off" means the company switched the account off
const memberState = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'active') return 'Active';
  if (s.startsWith('pending')) return 'Pending';
  return s === 'inactive' ? 'Removed' : 'Off';
};

export default function TeamMembersTab({ onSelectMember, onChanged }) {
  const { C, isDark } = useTheme();
  const border = isDark ? '#1f1f1f' : C.border;
  const cardBg = isDark ? '#0f0f0f' : '#fff';
  const inputBg = isDark ? '#1a1a1a' : '#f8faff';
  const accent = C.primary;

  const [members, setMembers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState(null); // { id, rate }
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null); // { ok, text }
  const request = useRef(0); // only the newest request may fill the list

  const load = useCallback(async (page = 1) => {
    const mine = ++request.current;
    setLoading(true); setError('');
    try {
      const params = { page, limit: 20 };
      if (search) params.search = search;
      if (filter) params.status = filter; else params.hide_removed = '1';
      const res = await api.get('/team/members', { params });
      if (mine !== request.current) return;
      setMembers(res.data?.data || []);
      setPagination(res.data?.pagination || { page: 1, total: 0, total_pages: 1 });
    } catch (err) {
      if (mine !== request.current) return;
      setMembers([]);
      setError(err.response?.data?.message || 'Could not load your members.');
    } finally { if (mine === request.current) setLoading(false); }
  }, [search, filter]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setTimeout(() => setSearch(text.trim()), 350); return () => clearTimeout(t); }, [text]);

  const change = async (key, action, done) => {
    setBusy(key); setNotice(null);
    try {
      await action();
      setNotice({ ok: true, text: done });
      setEditing(null);
      load(pagination.page);
      onChanged?.();
    } catch (err) {
      setNotice({ ok: false, text: err.response?.data?.message || 'Not saved. Please try again.' });
    } finally { setBusy(''); }
  };

  const saveRate = (m) => {
    const rate = Number(editing.rate);
    if (String(editing.rate).trim() === '' || !(rate >= 0 && rate <= 100)) return setNotice({ ok: false, text: 'Enter a number from 0 to 100.' });
    return change(m.id, () => api.patch(`/team/${m.id}/commission-rate`, { commission_rate: rate }), `${m.full_name} now keeps ${rate}%.`);
  };
  const remove = (m) => {
    if (window.confirm(`Remove ${m.full_name}? They will not be able to log in. You can bring them back later.`)) {
      change(m.id, () => api.patch(`/team/${m.id}/status`, { status: 'inactive' }), `${m.full_name} was removed.`);
    }
  };
  const bringBack = (m) => change(m.id, () => api.patch(`/team/${m.id}/status`, { status: 'active' }), `${m.full_name} is back in your team.`);

  const exportCSV = async () => {
    setBusy('csv'); setNotice(null);
    try {
      const all = [];
      for (let page = 1, last = 1; page <= last; page += 1) {
        const res = await api.get('/team/members', { params: { page, limit: 100 } });
        all.push(...(res.data?.data || []));
        last = res.data?.pagination?.total_pages || 1;
      }
      // A leading = + - @ would run as a formula in Excel
      const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
      const rows = all.map((m) => [m.full_name, m.partner_code, m.level, memberState(m.status), m.applications_count, m.total_business, m.total_commission, m.joined_at ? new Date(m.joined_at).toLocaleDateString('en-IN') : '']);
      const csv = [['Name', 'Code', 'Level', 'Status', 'Applications', 'Business', 'You Earned', 'Joined'], ...rows].map((r) => r.map(cell).join(',')).join('\n');
      const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url; a.download = `team_members_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click(); URL.revokeObjectURL(url);
    } catch (err) {
      setNotice({ ok: false, text: err.response?.data?.message || 'Could not download the list.' });
    } finally { setBusy(''); }
  };

  const button = (color, filled) => ({ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 38, padding: '0 14px', borderRadius: 10, border: `1px solid ${filled ? color : `${color}50`}`, background: filled ? color : 'transparent', color: filled ? '#fff' : color, fontWeight: 700, fontSize: 13, cursor: 'pointer' });
  const tones = { Active: isDark ? '#34d399' : '#00694A', Pending: isDark ? '#fbbf24' : '#8A5200' };

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div style={{ position: 'relative', flex: '1 1 220px' }}>
          <Search size={15} color={C.textMid} style={{ position: 'absolute', left: 14, top: 14 }} />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or code" aria-label="Search members"
            style={{ width: '100%', boxSizing: 'border-box', height: 44, padding: '0 14px 0 38px', borderRadius: 12, border: `1px solid ${border}`, background: cardBg, color: C.text, fontSize: 14 }} />
        </div>
        <button onClick={exportCSV} disabled={busy === 'csv' || !members.length} style={{ ...button(accent), minHeight: 44, opacity: members.length ? 1 : 0.5 }}>
          {busy === 'csv' ? <RefreshCw size={15} className="animate-spin" /> : <Download size={15} />} Download
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        {FILTERS.map((f) => (
          <button key={f.label} aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}
            style={{ minHeight: 36, padding: '0 16px', borderRadius: 18, border: `1px solid ${filter === f.value ? accent : border}`, background: filter === f.value ? accent : cardBg, color: filter === f.value ? '#fff' : C.textMid, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>{f.label}</button>
        ))}
      </div>

      {notice && <div role="status" style={{ marginBottom: 12, padding: '10px 14px', borderRadius: 12, fontSize: 13.5, fontWeight: 600, background: notice.ok ? '#10b98115' : '#ef444415', color: notice.ok ? tones.Active : '#dc2626' }}>{notice.text}</div>}

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center' }}><RefreshCw size={26} color={accent} className="animate-spin" style={{ margin: '0 auto' }} aria-label="Loading members" /></div>
      ) : error || !members.length ? (
        <div style={{ padding: '40px 20px', textAlign: 'center', borderRadius: 16, background: cardBg, border: `1px solid ${border}`, color: C.textMid, fontSize: 14 }}>
          {error || (search || filter ? 'No member matches.' : 'No members yet. Use Add Member to start.')}
          {error && <div style={{ marginTop: 14 }}><button onClick={() => load()} style={button(accent)}>Try again</button></div>}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 330px), 1fr))', gap: 14 }}>
          {members.map((m) => {
            const state = memberState(m.status);
            const tone = tones[state] || (isDark ? '#f87171' : '#B42318');
            const rate = m.commission_rate ?? 90;
            const direct = Number(m.level) === 1;
            return (
              <article key={m.id} style={{ padding: 16, borderRadius: 16, background: cardBg, border: `1px solid ${border}`, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 44, height: 44, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: `${accent}18`, color: accent, fontWeight: 800, fontSize: 14 }}>
                    {m.profile_photo_url ? <img src={m.profile_photo_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (m.full_name || 'M').slice(0, 2).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 15, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.full_name || m.partner_code}</div>
                    <div style={{ fontSize: 12.5, color: C.textMid, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.partner_code}{direct ? '' : `, added by ${m.parent_name}`}</div>
                  </div>
                  <span style={{ padding: '4px 10px', borderRadius: 10, fontSize: 11.5, fontWeight: 800, color: tone, background: `${tone}18` }}>{state}</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                  {[['Applications', m.applications_count || 0], ['Business', fmt(m.total_business)], ['You earned', fmt(m.total_commission)]].map(([label, value]) => (
                    <div key={label}>
                      <div style={{ fontWeight: 800, fontSize: 14.5, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</div>
                      <div style={{ fontSize: 12, color: C.textMid }}>{label}</div>
                    </div>
                  ))}
                </div>

                {direct && (editing?.id === m.id ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <label style={{ fontSize: 13, color: C.textMid }}>Member keeps %{' '}
                      <input type="number" min="0" max="100" autoFocus value={editing.rate} onChange={(e) => setEditing({ id: m.id, rate: e.target.value })}
                        style={{ width: 66, height: 36, marginLeft: 4, padding: '0 8px', borderRadius: 8, border: `1px solid ${border}`, background: inputBg, color: C.text, fontSize: 14 }} />
                    </label>
                    <button disabled={busy === m.id} onClick={() => saveRate(m)} style={button(accent, true)}>Save</button>
                    <button onClick={() => setEditing(null)} style={button(C.textMid)}>Cancel</button>
                  </div>
                ) : (
                  <button onClick={() => { setNotice(null); setEditing({ id: m.id, rate: rate }); }} aria-label={`Change commission share of ${m.full_name}`}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%', minHeight: 38, padding: '0 12px', borderRadius: 10, border: 'none', background: inputBg, color: C.text, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                    <span>Member keeps {rate}%, you get {Math.round((100 - rate) * 100) / 100}%</span><Pencil size={14} color={accent} />
                  </button>
                ))}

                <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                  <button onClick={() => onSelectMember(m.id)} style={{ ...button(accent), flex: 1 }}>View</button>
                  {direct && state === 'Removed' && <button disabled={busy === m.id} onClick={() => bringBack(m)} style={{ ...button(accent, true), flex: 1 }}><UserCheck size={15} /> Bring Back</button>}
                  {direct && (state === 'Active' || state === 'Pending') && <button disabled={busy === m.id} onClick={() => remove(m)} style={{ ...button(isDark ? '#f87171' : '#dc2626'), flex: 1 }}><UserX size={15} /> Remove</button>}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {!loading && pagination.total_pages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, marginTop: 18, fontSize: 13.5, color: C.textMid }}>
          <button aria-label="Previous page" disabled={pagination.page <= 1} onClick={() => load(pagination.page - 1)} style={{ ...button(accent), opacity: pagination.page <= 1 ? 0.4 : 1 }}><ChevronLeft size={16} /></button>
          Page {pagination.page} of {pagination.total_pages}
          <button aria-label="Next page" disabled={pagination.page >= pagination.total_pages} onClick={() => load(pagination.page + 1)} style={{ ...button(accent), opacity: pagination.page >= pagination.total_pages ? 0.4 : 1 }}><ChevronRight size={16} /></button>
        </div>
      )}
    </div>
  );
}
