import React, { useMemo, useState } from 'react';

// Full downline for the logged-in supervisor: every employee below them at any
// level (Senior Manager -> Managers, Team Leaders, Telecallers, ...).

const LEVELS = [
  { key: 'ALL', label: 'All' },
  { key: 'SENIOR_MANAGER', label: 'Senior Managers' },
  { key: 'MANAGER', label: 'Managers' },
  { key: 'TEAM_LEADER', label: 'Team Leaders' },
  { key: 'TC', label: 'Telecallers' }
];

const LEVEL_NAMES = {
  BRANCH_HEAD: 'Branch Head',
  SENIOR_MANAGER: 'Senior Manager',
  MANAGER: 'Manager',
  TEAM_LEADER: 'Team Leader',
  TC: 'Telecaller'
};

export function downlineLevel(member) {
  const lvl = String(member?.hierarchy_level || member?.designation || '').toUpperCase();
  if (lvl.includes('BRANCH_HEAD') || lvl.includes('BRANCH HEAD')) return 'BRANCH_HEAD';
  if (lvl.includes('SENIOR_MANAGER') || lvl.includes('SENIOR MANAGER')) return 'SENIOR_MANAGER';
  if (lvl.includes('MANAGER')) return 'MANAGER';
  if (lvl.includes('TEAM_LEADER') || lvl.includes('TEAM LEADER') || lvl === 'TL') return 'TEAM_LEADER';
  return 'TC';
}

function attendanceColors(status) {
  const v = String(status || '').toUpperCase();
  if (v === 'PRESENT') return { background: '#D1FAE5', color: '#065F46' };
  if (v === 'LATE' || v === 'HALF_DAY') return { background: '#FEF3C7', color: '#92400E' };
  if (v === 'ABSENT') return { background: '#FEE2E2', color: '#991B1B' };
  return { background: '#E5E7EB', color: '#374151' };
}

function formatTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
}

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const parentIds = (m) => [m.branch_head_id, m.senior_manager_id, m.manager_id, m.team_leader_id]
  .filter(Boolean)
  .map(String);

// Everyone below `rootId` (any depth) within the loaded downline.
function descendantsOf(rootId, list) {
  const inTeam = new Set([String(rootId)]);
  const result = [];
  let added = true;
  while (added) {
    added = false;
    for (const m of list) {
      const id = String(m.id);
      if (inTeam.has(id)) continue;
      if (parentIds(m).some(pid => inTeam.has(pid))) {
        inTeam.add(id);
        result.push(m);
        added = true;
      }
    }
  }
  return result;
}

function reportsTo(member) {
  const level = downlineLevel(member);
  if (level === 'TC') return member.team_leader_name || member.manager_name || member.senior_manager_name;
  if (level === 'TEAM_LEADER') return member.manager_name || member.senior_manager_name;
  if (level === 'MANAGER') return member.senior_manager_name;
  return null;
}

export default function FullTeamSection({ members, C, isMobile }) {
  const allMembers = Array.isArray(members) ? members : [];
  const [level, setLevel] = useState('ALL');
  const [search, setSearch] = useState('');
  // Drill-down path: [] = my whole team; [Manager] = that manager's team; [Manager, TL] = ...
  const [path, setPath] = useState([]);

  const currentRoot = path.length ? path[path.length - 1] : null;
  const list = useMemo(
    () => (currentRoot ? descendantsOf(currentRoot.id, allMembers) : allMembers),
    [currentRoot, allMembers]
  );
  const teamSizeOf = useMemo(() => {
    const cache = new Map();
    return (m) => {
      const key = String(m.id);
      if (!cache.has(key)) cache.set(key, descendantsOf(m.id, allMembers).length);
      return cache.get(key);
    };
  }, [allMembers]);

  const openTeam = (m) => { setPath(prev => [...prev, m]); setLevel('ALL'); setSearch(''); };
  const goTo = (index) => { setPath(prev => prev.slice(0, index)); setLevel('ALL'); setSearch(''); };

  const counts = useMemo(() => list.reduce((acc, m) => {
    const key = downlineLevel(m);
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, { ALL: list.length }), [list]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return list.filter(m => (level === 'ALL' || downlineLevel(m) === level) && (
      !q
      || String(m.full_name || '').toLowerCase().includes(q)
      || String(m.employee_id || '').toLowerCase().includes(q)
      || String(m.mobile_number || '').includes(q)
    ));
  }, [list, level, search]);

  const tabs = LEVELS.filter(t => t.key === 'ALL' || counts[t.key]);

  const th = { textAlign: 'left', padding: '10px 12px', fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase', letterSpacing: '0.04em', whiteSpace: 'nowrap' };
  const td = { padding: '10px 12px', fontSize: '13px', color: C.text, borderTop: `1px solid ${C.border}`, verticalAlign: 'top' };

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '18px', overflow: 'hidden', marginTop: '18px', marginBottom: '18px' }}>
      <div style={{ padding: '16px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '16px', fontWeight: 900, color: C.text }}>
            {currentRoot ? `${currentRoot.full_name || 'Member'}'s Team` : 'My Full Team'}
          </div>
          <div style={{ fontSize: '12px', color: C.textMid, marginTop: '2px' }}>
            {currentRoot
              ? `Everyone below ${currentRoot.full_name || 'this member'} (${list.length} ${list.length === 1 ? 'member' : 'members'})`
              : `Everyone assigned below you, at every level (${list.length} ${list.length === 1 ? 'member' : 'members'})`}
          </div>
          {path.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '8px', fontSize: '12px' }}>
              <button type="button" onClick={() => goTo(0)} style={{ background: 'none', border: 'none', padding: 0, color: C.teal, fontWeight: 800, cursor: 'pointer' }}>
                My Team
              </button>
              {path.map((p, i) => (
                <React.Fragment key={p.id}>
                  <span style={{ color: C.textMid }}>›</span>
                  {i === path.length - 1 ? (
                    <span style={{ color: C.text, fontWeight: 800 }}>{p.full_name}</span>
                  ) : (
                    <button type="button" onClick={() => goTo(i + 1)} style={{ background: 'none', border: 'none', padding: 0, color: C.teal, fontWeight: 800, cursor: 'pointer' }}>
                      {p.full_name}
                    </button>
                  )}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search name, code or mobile"
          style={{ width: isMobile ? '100%' : '240px', padding: '8px 12px', borderRadius: '10px', border: `1px solid ${C.border}`, background: C.bgSecondary || C.card, color: C.text, fontSize: '13px' }}
        />
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '0 18px 14px' }}>
        {tabs.map(t => {
          const active = level === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setLevel(t.key)}
              style={{
                padding: '7px 12px',
                borderRadius: '999px',
                border: `1px solid ${active ? C.teal : C.border}`,
                background: active ? C.teal : 'transparent',
                color: active ? '#fff' : C.text,
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              {t.label} ({counts[t.key] || 0})
            </button>
          );
        })}
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1100px' }}>
          <thead>
            <tr style={{ background: C.bgSecondary || 'transparent' }}>
              <th style={th}>Employee</th>
              <th style={th}>Level</th>
              <th style={th}>Reports To</th>
              <th style={th}>Attendance</th>
              <th style={th}>Check In</th>
              <th style={th}>Check Out</th>
              <th style={th}>Tasks Done</th>
              <th style={{ ...th, textAlign: 'center' }}>12 PM</th>
              <th style={{ ...th, textAlign: 'center' }}>4 PM</th>
              <th style={{ ...th, textAlign: 'center' }}>6 PM</th>
              <th style={th}>Team</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={11} style={{ ...td, textAlign: 'center', color: C.textMid, padding: '24px' }}>
                  {list.length === 0
                    ? (currentRoot ? `No employees are assigned below ${currentRoot.full_name || 'this member'}.` : 'No employees are assigned below you yet.')
                    : 'No team members match this filter.'}
                </td>
              </tr>
            ) : visible.map(m => {
              const colors = attendanceColors(m.attendance_status);
              const total = Number(m.updated_total_tasks || m.assigned_tasks || 0);
              const done = Number(m.updated_completed_tasks || m.completed_tasks || 0);
              const checkpoints = [num(m.cp_12pm), num(m.cp_4pm), num(m.cp_6pm)];
              const teamSize = teamSizeOf(m);
              return (
                <tr key={m.id}>
                  <td style={td}>
                    <div style={{ fontWeight: 800 }}>{m.full_name || '—'}</div>
                    <div style={{ fontSize: '11px', color: C.textMid }}>{m.employee_id || ''}</div>
                  </td>
                  <td style={td}>{LEVEL_NAMES[downlineLevel(m)] || m.designation || '—'}</td>
                  <td style={td}>{reportsTo(m) || '—'}</td>
                  <td style={td}>
                    <span style={{ display: 'inline-block', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 800, whiteSpace: 'nowrap', ...colors }}>
                      {String(m.attendance_status || 'NOT MARKED').replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{formatTime(m.check_in_time)}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{formatTime(m.check_out_time)}</td>
                  <td style={{ ...td, fontWeight: 800 }}>{done}/{total}</td>
                  {checkpoints.map((value, i) => (
                    <td key={i} style={{ ...td, textAlign: 'center', fontWeight: 800, color: value === null ? C.textMid : '#059669' }}>
                      {value === null ? '—' : (total ? `${value}/${total}` : value)}
                    </td>
                  ))}
                  <td style={td}>
                    {teamSize > 0 ? (
                      <button
                        type="button"
                        onClick={() => openTeam(m)}
                        style={{ padding: '6px 10px', borderRadius: '8px', border: `1px solid ${C.teal}`, background: 'transparent', color: C.teal, fontSize: '12px', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        View Team ({teamSize})
                      </button>
                    ) : (
                      <span style={{ color: C.textMid, fontSize: '12px' }}>—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
