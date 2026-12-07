import React, { useEffect, useState } from 'react';
import { FaCalendarAlt, FaSearch } from 'react-icons/fa';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../services/api';

const AVATAR_COLORS = [
  '#0F766E', '#1D4ED8', '#7C3AED', '#B45309', '#BE185D', '#047857', '#4338CA', '#0369A1'
];

const STATUS_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'LATE', label: 'Late' },
  { key: 'HALF_DAY', label: 'Half-Day' },
  { key: 'ABSENT', label: 'Absent' }
];

function getTodayInputDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getAvatarColor(name) {
  const text = String(name || '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i);
    hash |= 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getStatusBadgeStyle(status) {
  const normalized = String(status || '').toUpperCase();
  if (normalized === 'PRESENT') return { background: '#ECFDF5', color: '#065F46', border: '1px solid #A7F3D0' };
  if (normalized === 'LATE') return { background: '#FFFBEB', color: '#92400E', border: '1px solid #FDE68A' };
  if (normalized === 'HALF_DAY') return { background: '#FFF7ED', color: '#C2410C', border: '1px solid #FDBA74' };
  if (normalized === 'ABSENT') return { background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA' };
  if (normalized === 'LEAVE') return { background: '#F5F3FF', color: '#5B21B6', border: '1px solid #DDD6FE' };
  return { background: 'rgba(100, 116, 139, 0.1)', color: '#475569', border: '1px solid rgba(100, 116, 139, 0.25)' };
}

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 5);
  return date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function HRAttendanceHistory() {
  const { C } = useTheme();
  const [selectedDate, setSelectedDate] = useState(getTodayInputDate);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState({ data: [], pagination: { total: 0, total_pages: 1 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    api.get('/hr/attendance-history', {
      params: { date: selectedDate, status: statusFilter, search, page, limit: 50 }
    })
      .then((response) => {
        if (active && response.data?.success) setResult(response.data.data);
        else if (active) setError(response.data?.message || 'Unable to load attendance history.');
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.message || 'Unable to load attendance history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [selectedDate, statusFilter, search, page]);

  const cardStyle = {
    background: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: 16,
    padding: 18
  };
  const inputStyle = {
    minHeight: 42,
    padding: '9px 12px',
    border: `1px solid ${C.border}`,
    borderRadius: 10,
    background: C.bgSecondary,
    color: C.text,
    fontSize: 14
  };
  const pagination = result?.pagination || {};
  const records = result?.data || [];

  return (
    <div style={{ background: C.bg, minHeight: '100%', padding: '22px 24px', color: C.text }}>
      <div style={{ maxWidth: 1320, margin: '0 auto' }}>
        <header style={{ marginBottom: 20 }}>
          <div style={{ color: C.employeePrimary || C.teal || '#0F766E', fontSize: 12, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase' }}>HR Department</div>
          <h1 style={{ fontSize: 27, fontWeight: 900, margin: '6px 0' }}>Attendance History</h1>
          <p style={{ color: C.textMid, margin: 0 }}>Review employee check-ins, check-outs, working hours, and attendance status.</p>
        </header>

        <section style={{ ...cardStyle, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <label style={{ position: 'relative', flex: '1 1 260px' }}>
            <FaSearch style={{ position: 'absolute', left: 13, top: 14, color: C.textMid }} />
            <input
              aria-label="Search employees"
              placeholder="Search employee name, ID, or email"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              style={{ ...inputStyle, width: '100%', paddingLeft: 38 }}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: C.textMid }}>
            <FaCalendarAlt />
            <input
              type="date"
              aria-label="Attendance date"
              value={selectedDate}
              onChange={(event) => {
                if (event.target.value) {
                  setSelectedDate(event.target.value);
                  setPage(1);
                }
              }}
              style={inputStyle}
            />
          </label>
          <span style={{ color: C.textMid, fontSize: 13, fontWeight: 700 }}>
            {pagination.total || 0} records
          </span>
        </section>

        <div
          role="tablist"
          aria-label="Attendance status filter"
          style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}
        >
          {STATUS_TABS.map((tab) => {
            const isActive = statusFilter === tab.key;
            const activeColor = C.employeePrimary || C.teal || '#0F766E';
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => { setStatusFilter(tab.key); setPage(1); }}
                style={{
                  padding: '8px 16px',
                  borderRadius: 999,
                  fontSize: 13,
                  fontWeight: isActive ? 700 : 600,
                  cursor: 'pointer',
                  border: isActive ? `1px solid ${activeColor}` : `1px solid ${C.border}`,
                  background: isActive ? activeColor : C.card,
                  color: isActive ? '#FFFFFF' : C.textMid,
                  transition: 'all 0.15s ease'
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <section style={{ ...cardStyle, padding: 0, overflow: 'hidden' }}>
          {loading ? (
            <div style={{ padding: 36, textAlign: 'center', color: C.textMid }}>Loading attendance records...</div>
          ) : error ? (
            <div role="alert" style={{ padding: 24, color: '#B91C1C' }}>{error}</div>
          ) : records.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', color: C.textMid }}>
              No attendance records found for {formatDate(selectedDate)}.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', minWidth: 880, borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead>
                  <tr style={{ color: C.textMid, background: C.bgSecondary, fontSize: 12 }}>
                    {['Employee', 'Employee ID', 'Date', 'Check-in', 'Check-out', 'Working hours', 'Status'].map((heading) => (
                      <th key={heading} style={{ padding: '13px 15px', borderBottom: `1px solid ${C.border}` }}>{heading}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {records.map((record) => {
                    const isCurrentlyWorking = Boolean(record.check_in_time && !record.check_out_time);
                    return (
                      <tr key={record.attendance_id || `${record.employee_code}-${record.date}`} style={{ color: C.text, fontSize: 13 }}>
                        <td style={{ padding: '13px 15px', borderBottom: `1px solid ${C.border}`, fontWeight: 800 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span
                              aria-hidden="true"
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: '50%',
                                background: getAvatarColor(record.employee_name),
                                color: '#FFFFFF',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: 12,
                                fontWeight: 800,
                                flexShrink: 0
                              }}
                            >
                              {getInitials(record.employee_name)}
                            </span>
                            <div>
                              <div>{record.employee_name || '—'}</div>
                              <div style={{ color: C.textMid, fontSize: 11, fontWeight: 500, marginTop: 2 }}>{record.department || '—'}</div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '13px 15px', borderBottom: `1px solid ${C.border}` }}>{record.employee_code || '—'}</td>
                        <td style={{ padding: '13px 15px', borderBottom: `1px solid ${C.border}` }}>{formatDate(record.date)}</td>
                        <td style={{ padding: '13px 15px', borderBottom: `1px solid ${C.border}` }}>{formatTime(record.check_in_time)}</td>
                        <td style={{ padding: '13px 15px', borderBottom: `1px solid ${C.border}` }}>
                          {isCurrentlyWorking ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                padding: '3px 9px',
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 700,
                                background: '#EFF6FF',
                                color: '#1D4ED8',
                                border: '1px solid #BFDBFE',
                                whiteSpace: 'nowrap'
                              }}
                            >
                              Currently Working
                            </span>
                          ) : (
                            formatTime(record.check_out_time)
                          )}
                        </td>
                        <td style={{ padding: '13px 15px', borderBottom: `1px solid ${C.border}` }}>{record.duration_display || '—'}</td>
                        <td style={{ padding: '13px 15px', borderBottom: `1px solid ${C.border}` }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '3px 9px',
                              borderRadius: 6,
                              fontSize: 11,
                              fontWeight: 800,
                              ...getStatusBadgeStyle(record.status)
                            }}
                          >
                            {record.status || '—'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!loading && !error && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderTop: `1px solid ${C.border}`, color: C.textMid, fontSize: 13 }}>
              <span>Page {pagination.page || 1} of {pagination.total_pages || 1}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" disabled={(pagination.page || 1) <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} style={{ ...inputStyle, cursor: 'pointer' }}>Previous</button>
                <button type="button" disabled={(pagination.page || 1) >= (pagination.total_pages || 1)} onClick={() => setPage((value) => value + 1)} style={{ ...inputStyle, cursor: 'pointer' }}>Next</button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
