import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../../contexts/ThemeContext';
import { FaArrowLeft } from 'react-icons/fa';
import api from '../../../services/api';

const LEVEL_LABELS = {
  ALL: 'All Members',
  SENIOR_MANAGER: 'Senior Managers',
  MANAGER: 'Managers',
  TEAM_LEADER: 'Team Leaders',
  TC: 'Telecallers'
};

function normalizeLevel(member) {
  const lvl = String(member.hierarchy_level || member.designation || '').toUpperCase();
  if (lvl.includes('SENIOR_MANAGER') || lvl.includes('SENIOR MANAGER')) return 'SENIOR_MANAGER';
  if (lvl.includes('MANAGER')) return 'MANAGER';
  if (lvl.includes('TEAM_LEADER') || lvl.includes('TEAM LEADER') || lvl === 'TL') return 'TEAM_LEADER';
  return 'TC';
}

export default function MyTeam() {
  const { C } = useTheme();
  const navigate = useNavigate();

  const [team, setTeam] = useState([]);
  const [designation, setDesignation] = useState('');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const fetchTeam = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/employee/team');
      if (res.data?.success) {
        setTeam(res.data.team || res.data.data || []);
        setDesignation(res.data.designation || res.data.employee_designation || '');
      } else {
        setError(res.data?.message || 'Unable to load team hierarchy.');
      }
    } catch (err) {
      console.error('Fetch employee team error:', err);
      setError(err.response?.data?.message || err.message || 'Unable to load team hierarchy.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTeam();
  }, []);

  const levelCounts = team.reduce((acc, m) => {
    const k = normalizeLevel(m);
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
  const visibleTeam = levelFilter === 'ALL'
    ? team
    : team.filter((m) => normalizeLevel(m) === levelFilter);

  return (
    <div style={{ background: C.bg, minHeight: '100vh', padding: isMobile ? '16px 8px 60px' : '32px 24px 80px', fontFamily: "'Inter', sans-serif", color: C.text }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
          <button onClick={() => navigate('/employee/dashboard')} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '50%', width: '38px', height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: C.textMid, flexShrink: 0 }}>
            <FaArrowLeft />
          </button>
          <div>
            <span style={{ fontSize: '11px', fontWeight: 700, color: C.teal, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Hierarchy Control</span>
            <h1 style={{ fontSize: isMobile ? '18px' : '26px', fontWeight: 900, color: C.text, margin: 0 }}>My Team & Reporting Hierarchy</h1>
          </div>
        </div>

        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.02)' }}>
          <div style={{ padding: '20px', borderBottom: `1px solid ${C.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 800, margin: 0, color: C.text }}>
              Team Hierarchy for {designation || 'Supervisor'} ({team.length})
            </h3>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {Object.entries(LEVEL_LABELS).map(([key, label]) => {
                const count = key === 'ALL' ? team.length : (levelCounts[key] || 0);
                if (key !== 'ALL' && count === 0) return null;
                const active = levelFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLevelFilter(key)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: `1px solid ${active ? (C.teal || '#0F766E') : C.border}`,
                      background: active ? (C.teal || '#0F766E') : C.bgSecondary,
                      color: active ? '#fff' : C.textMid
                    }}
                  >
                    {label} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {error ? (
            <div style={{ padding: '32px 20px', textAlign: 'center', color: '#B91C1C', fontWeight: 700 }}>{error}</div>
          ) : loading ? (
            <div style={{ padding: '60px', textAlign: 'center', color: C.textMid }}>Loading team data...</div>
          ) : visibleTeam.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center', color: C.textMid }}>No team members assigned yet.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
                <thead>
                  <tr style={{ background: C.bgSecondary, borderBottom: `1px solid ${C.border}`, color: C.textMid, fontWeight: 700 }}>
                    <th style={{ padding: '14px 20px' }}>Employee Code</th>
                    <th style={{ padding: '14px 20px' }}>Member Name</th>
                    <th style={{ padding: '14px 20px' }}>Contact</th>
                    <th style={{ padding: '14px 20px' }}>Role</th>
                    <th style={{ padding: '14px 20px' }}>Reporting Line</th>
                    <th style={{ padding: '14px 20px' }}>Onboarding</th>
                    <th style={{ padding: '14px 20px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTeam.map(member => {
                    const reportingChain = [
                      member.senior_manager_name ? `SM: ${member.senior_manager_name}` : null,
                      member.manager_name ? `Mgr: ${member.manager_name}` : null,
                      member.team_leader_name ? `TL: ${member.team_leader_name}` : null,
                    ].filter(Boolean).join(' · ') || 'Direct';
                    const st = member.activation_status || member.employee_status || 'PENDING';
                    return (
                      <tr key={member.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: '14px 20px', fontWeight: 900, color: C.teal }}>{member.employee_code || member.employee_id || member.emp_code || member.code || (member.id ? String(member.id).slice(0, 8) : 'N/A')}</td>
                        <td style={{ padding: '14px 20px', fontWeight: 700, color: C.text }}>{member.full_name}</td>
                        <td style={{ padding: '14px 20px', color: C.textMid }}>{member.mobile_number}</td>
                        <td style={{ padding: '14px 20px' }}>{member.designation || member.hierarchy_level}</td>
                        <td style={{ padding: '14px 20px', fontSize: '12px', color: C.textMid }}>{reportingChain}</td>
                        <td style={{ padding: '14px 20px' }}>{member.overall_progress || 20}%</td>
                        <td style={{ padding: '14px 20px' }}>
                          <span style={{ 
                            padding: '4px 10px', borderRadius: '12px', fontSize: '12px', fontWeight: 800,
                            background: ['APPROVED', 'ACTIVE'].includes(String(st).toUpperCase()) ? '#D1FAE5' : '#FEF3C7',
                            color: ['APPROVED', 'ACTIVE'].includes(String(st).toUpperCase()) ? '#065F46' : '#92400E'
                          }}>
                            {st}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
