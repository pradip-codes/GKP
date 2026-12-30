import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../../contexts/ThemeContext';
import { FaArrowLeft, FaSyncAlt } from 'react-icons/fa';
import api from '../../../services/api';
import FullTeamSection from './FullTeamSection';
import BirthdayBanner from './BirthdayBanner';
import PromotionRequestButton from '../../promotions/PromotionRequestButton';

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

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatDate(value) {
  if (!value) return 'Today';
  const date = new Date(`${value}T00:00:00+05:30`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
}

function statusStyle(status) {
  const value = String(status || '').toUpperCase();

  if (['PRESENT', 'ACTIVE', 'COMPLETED'].includes(value)) {
    return { background: '#D1FAE5', color: '#065F46' };
  }
  if (['LATE', 'HALF_DAY', 'PENDING', 'IN_PROGRESS'].includes(value)) {
    return { background: '#FEF3C7', color: '#92400E' };
  }
  if (['ABSENT', 'REJECTED'].includes(value)) {
    return { background: '#FEE2E2', color: '#991B1B' };
  }
  return { background: '#E5E7EB', color: '#374151' };
}

function StatusBadge({ status }) {
  const style = statusStyle(status);
  return (
    <span style={{
      display: 'inline-block',
      padding: '5px 10px',
      borderRadius: '20px',
      fontSize: '11px',
      fontWeight: 800,
      background: style.background,
      color: style.color,
      whiteSpace: 'nowrap'
    }}>
      {String(status || 'NOT MARKED').replace(/_/g, ' ')}
    </span>
  );
}

function SummaryCard({ title, value, subtitle, C }) {
  return (
    <div style={{
      background: C.card,
      border: `1px solid ${C.border}`,
      borderRadius: '10px',
      padding: '12px 14px',
      minHeight: '76px'
    }}>
      <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 600 }}>{title}</div>
      <div style={{ fontSize: '21px', fontWeight: 800, color: C.text, marginTop: '4px' }}>{value}</div>
      {subtitle && <div style={{ fontSize: '10px', color: C.textMid, marginTop: '2px' }}>{subtitle}</div>}
    </div>
  );
}

const CHECKPOINT_TAGS = { '12PM': '12 PM', '4PM': '4 PM', '6PM': '6 PM' };

function taskExtra(member) {
  return Number(member?.updated_extra_tasks ?? member?.extra_tasks ?? 0) || 0;
}

function ExtraTasksBadge({ extra }) {
  const count = Number(extra) || 0;
  if (count <= 0) return null;

  return (
    <span style={{
      display: 'block',
      marginTop: '3px',
      fontSize: '10px',
      fontWeight: 800,
      color: '#059669'
    }}>
      +{count} Extra
    </span>
  );
}

// Renders the employee's structured daily task commitments for the selected
// reporting date: bank, process type, process details and completed/total.
function CommitmentDetails({ member, C }) {
  const details = Array.isArray(member?.updated_task_details)
    ? member.updated_task_details.filter(d => d && (d.bank_name || d.process_type || d.task_description))
    : [];

  if (!details.length) return null;

  return (
    <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
      {details.slice(0, 4).map((d, i) => {
        const completed = Number(d.completed_tasks || 0);
        const total = Number(d.total_tasks || 0);
        const extra = Math.max(0, completed - total);

        return (
        <div key={i} style={{
          fontSize: '10.5px',
          lineHeight: 1.35,
          color: C.textMid,
          background: C.bgSecondary || '#F8FAFC',
          border: `1px solid ${C.border}`,
          borderRadius: '6px',
          padding: '4px 6px'
        }}>
          <span style={{ fontWeight: 800, color: C.text }}>
            {d.bank_name || '—'}
          </span>
          {' · '}{d.process_type || '—'}
          {' · '}
          <span style={{ fontWeight: 800, color: '#059669' }}>
            {completed}/{total}{extra > 0 ? ` (+${extra} Extra)` : ''}
          </span>
          {d.checkpoint ? ` · ${CHECKPOINT_TAGS[d.checkpoint] || d.checkpoint}` : ''}
          {d.process_detail ? (
            <div style={{ color: C.textMid, marginTop: '2px' }}>{d.process_detail}</div>
          ) : null}
        </div>
        );
      })}
      {details.length > 4 && (
        <div style={{ fontSize: '10px', color: C.textMid }}>+{details.length - 4} more</div>
      )}
    </div>
  );
}

export default function MyTeam() {
  const { C } = useTheme();
  const navigate = useNavigate();

  const [team, setTeam] = useState([]);
  const [designation, setDesignation] = useState('');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [tcView, setTcView] = useState(false);
  const [teamLeader, setTeamLeader] = useState(null);
  const [summary, setSummary] = useState({});
  const [today, setToday] = useState(null);
  const [targetConfigured, setTargetConfigured] = useState(false);

  // Team Leader view
  const [isTlView, setIsTlView] = useState(false);
  const [reportingManager, setReportingManager] = useState(null);
  const [teamLeaders, setTeamLeaders] = useState([]);
  const [telecallers, setTelecallers] = useState([]);
  const [tlSummary, setTlSummary] = useState({});
  const [tcSummary, setTcSummary] = useState({});
  const [showTeamLeaders, setShowTeamLeaders] = useState(false);
  const [showTelecallers, setShowTelecallers] = useState(false);

  const [selectedDate, setSelectedDate] = useState(() =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata'
    }).format(new Date())
  );

  const [isManagerView, setIsManagerView] = useState(false);
  const [managers, setManagers] = useState([]);
  const [managerSummary, setManagerSummary] = useState({});
  const [managerSection, setManagerSection] = useState('DASHBOARD');
  const [selectedTl, setSelectedTl] = useState(null);
  const [selectedTlTcs, setSelectedTlTcs] = useState([]);

  const [isSeniorManagerView, setIsSeniorManagerView] = useState(false);
  const [reportingBranchHead, setReportingBranchHead] = useState(null);
  const [peerSeniorManagers, setPeerSeniorManagers] = useState([]);
  const [peerSeniorManagerSummary, setPeerSeniorManagerSummary] = useState({});
  const [seniorManagerSection, setSeniorManagerSection] = useState('DASHBOARD');
  const [selectedManager, setSelectedManager] = useState(null);
  const [seniorManagerTeamLeaders, setSeniorManagerTeamLeaders] = useState([]);
  const [seniorManagerTcs, setSeniorManagerTcs] = useState([]);
  const [selectedSeniorManagerTl, setSelectedSeniorManagerTl] = useState(null);
  // Everyone below the logged-in supervisor at every level (from /employee/team → downline)
  const [downline, setDownline] = useState([]);

  const [isMobile, setIsMobile] = useState(
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const fetchTeam = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);

    setError('');

    try {
      const res = await api.get('/employee/team', {
      params: {
        date: selectedDate,

        // Existing Manager drill-down
        ...(selectedTl?.id && managerSection === 'TCS'
          ? { team_leader_id: selectedTl.id }
          : {}),

        // Senior Manager: selected Manager
        ...(isSeniorManagerView &&
          selectedManager?.id &&
          seniorManagerSection !== 'DASHBOARD'
            ? { senior_manager_manager_id: selectedManager.id }
            : {}),

        // Senior Manager: selected Team Leader
        ...(isSeniorManagerView &&
          selectedSeniorManagerTl?.id &&
          seniorManagerSection === 'TCS'
            ? { senior_manager_team_leader_id: selectedSeniorManagerTl.id }
            : {})
      }
      });
      const data = res.data || {};

    if (data.success) {
      setTeam(data.team || data.data || []);
      setDesignation(data.designation || data.employee_designation || '');
      setTcView(Boolean(data.is_tc_view));
      setIsTlView(Boolean(data.is_tl_view));

      setTeamLeader(data.team_leader || null);
      setTlSummary(data.team_leader_summary || {});
      setTcSummary(data.tc_summary || {});

      setSummary(data.summary || {});
      setToday(data.today || null);
      setTargetConfigured(Boolean(data.daily_target_configured));

      setIsManagerView(Boolean(data.is_manager_view));
      // Drill-down responses don't carry the downline — keep the last full list.
      if (Array.isArray(data.downline)) setDownline(data.downline);
      setIsSeniorManagerView(Boolean(data.is_senior_manager_view));

      if (
        data.is_senior_manager_view &&
        !data.is_senior_manager_manager_view &&
        !data.is_senior_manager_tc_view
      ) {
        setReportingBranchHead(data.reporting_branch_head || null);

        setPeerSeniorManagers(data.senior_managers || []);
        setPeerSeniorManagerSummary(data.senior_manager_summary || {});

        setManagers(data.managers || []);
        setManagerSummary(data.manager_summary || {});
      }

      if (data.is_senior_manager_manager_view) {
        setSeniorManagerTeamLeaders(data.team_leaders || []);
      }

      if (data.is_senior_manager_tc_view) {
        setSeniorManagerTcs(data.telecallers || []);
      }

      if (!data.is_manager_tc_view && !data.is_senior_manager_view) {
        setReportingManager(data.reporting_manager || null);
        setManagers(data.managers || []);
        setManagerSummary(data.manager_summary || {});
        setTeamLeaders(data.team_leaders || []);
      }

      setSelectedTlTcs(
        data.is_manager_tc_view ? data.telecallers || [] : []
      );
    } else {
      setError(data.message || 'Unable to load team hierarchy.');
    }
    } catch (err) {
      console.error('Fetch employee team error:', err);
      setError(err.response?.data?.message || err.message || 'Unable to load team hierarchy.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
}, [
  selectedDate,
  selectedTl?.id,
  managerSection,
  isSeniorManagerView,
  selectedManager?.id,
  selectedSeniorManagerTl?.id,
  seniorManagerSection
]);

  useEffect(() => {
    fetchTeam();

    // Refresh today's team performance every minute.
    const interval = setInterval(() => fetchTeam(true), 60000);
    return () => clearInterval(interval);
  }, [fetchTeam]);

  const levelCounts = team.reduce((acc, member) => {
    const key = normalizeLevel(member);
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const visibleTeam = levelFilter === 'ALL'
    ? team
    : team.filter(member => normalizeLevel(member) === levelFilter);

  const pageStyle = {
    background: C.bg,
    minHeight: '100vh',
    padding: isMobile ? '16px 8px 60px' : '32px 24px 80px',
    fontFamily: "'Inter', sans-serif",
    color: C.text
  };

  const cardStyle = {
    background: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: '18px',
    overflow: 'hidden',
    marginBottom: '18px'
  };

  // --------------------------------------------------
  // SENIOR MANAGER MY TEAM VIEW
  // --------------------------------------------------
  if (isSeniorManagerView) {
    const seniorManagerMembers =
      seniorManagerSection === 'SENIOR_MANAGERS'
        ? peerSeniorManagers
        : seniorManagerSection === 'MANAGERS'
          ? managers
          : seniorManagerSection === 'TLS'
            ? seniorManagerTeamLeaders
            : seniorManagerTcs;

    const seniorManagerTitle =
      seniorManagerSection === 'SENIOR_MANAGERS'
        ? 'Senior Managers under the Same Branch'
        : seniorManagerSection === 'MANAGERS'
          ? 'Managers'
          : seniorManagerSection === 'TLS'
            ? `Team Leaders under ${selectedManager?.full_name || 'Manager'}`
            : `TCs under ${selectedSeniorManagerTl?.full_name || 'Team Leader'}`;

    const seniorManagerOpenSection = (section) => {
      setSeniorManagerSection(section);
    };

    return (
      <div style={pageStyle}>
        <BirthdayBanner />
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>

          {/* Header */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '20px'
          }}>
            <div>
              <div style={{
                fontSize: '11px',
                fontWeight: 800,
                color: C.teal,
                textTransform: 'uppercase'
              }}>
                Daily Team Performance
              </div>
              <h1 style={{
                fontSize: isMobile ? '20px' : '26px',
                fontWeight: 900,
                margin: '4px 0'
              }}>
                My Team
              </h1>
              <div style={{ fontSize: '12px', color: C.textMid }}>
                Senior Manager Dashboard
              </div>
            </div>

            <PromotionRequestButton mode="request" kind="primary" label="Request Team Promotion" plus style={{ marginLeft: 'auto' }} />
            <button
              onClick={() => fetchTeam(true)}
              disabled={refreshing}
              style={{
                padding: '10px 15px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                background: C.card,
                color: C.text,
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              <FaSyncAlt /> {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          {/* Date Filter */}
          <div style={{
            ...cardStyle,
            padding: '16px 18px',
            marginBottom: '16px'
          }}>
            <label style={{
              display: 'block',
              fontSize: '12px',
              fontWeight: 800,
              color: C.textMid,
              marginBottom: '8px'
            }}>
              SELECT REPORTING DATE
            </label>
            <input
              type="date"
              value={selectedDate}
              max={new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kolkata'
              }).format(new Date())}
              onChange={e => setSelectedDate(e.target.value)}
              style={{
                width: '100%',
                maxWidth: '260px',
                padding: '11px 12px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                background: C.card,
                color: C.text,
                fontSize: '14px',
                fontWeight: 700
              }}
            />
          </div>

          {error && (
            <div style={{
              ...cardStyle,
              padding: '16px',
              color: '#B91C1C'
            }}>
              {error}
            </div>
          )}

          {loading ? (
            <div style={{
              ...cardStyle,
              padding: '45px',
              textAlign: 'center',
              color: C.textMid
            }}>
              Loading team data...
            </div>
          ) : (
            <>
              {/* Reporting Branch Head */}
              <div style={{
                ...cardStyle,
                padding: '18px 20px',
                marginBottom: '16px'
              }}>
                <div style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: C.teal,
                  textTransform: 'uppercase'
                }}>
                  Your Reporting Branch Head
                </div>
                <div style={{
                  fontSize: '18px',
                  fontWeight: 900,
                  marginTop: '7px'
                }}>
                  {reportingBranchHead?.full_name || 'Not assigned'}
                </div>
                {reportingBranchHead && (
                  <div style={{
                    fontSize: '12px',
                    color: C.textMid,
                    marginTop: '4px'
                  }}>
                    {reportingBranchHead.designation || 'Branch Head'}
                    {reportingBranchHead.employee_id
                      ? ` · ${reportingBranchHead.employee_id}`
                      : ''}
                  </div>
                )}
              </div>

              {/* Dashboard Cards */}
              {seniorManagerSection === 'DASHBOARD' ? (
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
                  gap: '14px'
                }}>
                  {/* Managers Card */}
                  <button
                    type="button"
                    onClick={() => seniorManagerOpenSection('MANAGERS')}
                    style={{
                      ...cardStyle,
                      padding: '22px',
                      textAlign: 'left',
                      cursor: 'pointer',
                      color: C.text,
                      border: `1px solid ${C.border}`
                    }}
                  >
                    <div style={{ fontSize: '15px', fontWeight: 900 }}>
                      Managers
                    </div>
                    <div style={{
                      fontSize: '12px',
                      color: C.textMid,
                      marginTop: '7px'
                    }}>
                      Managers reporting to you.
                    </div>
                    <div style={{
                      fontSize: '28px',
                      fontWeight: 900,
                      color: C.teal,
                      marginTop: '16px'
                    }}>
                      {managers.length}
                    </div>
                    <div style={{
                      fontSize: '11px',
                      color: C.textMid
                    }}>
                      Team members
                    </div>
                    <div style={{
                      marginTop: '14px',
                      color: C.teal,
                      fontSize: '12px',
                      fontWeight: 900
                    }}>
                      View Managers →
                    </div>
                  </button>

                  {/* Senior Managers Card */}
                  <button
                    type="button"
                    onClick={() => seniorManagerOpenSection('SENIOR_MANAGERS')}
                    style={{
                      ...cardStyle,
                      padding: '22px',
                      textAlign: 'left',
                      cursor: 'pointer',
                      color: C.text,
                      border: `1px solid ${C.border}`
                    }}
                  >
                    <div style={{ fontSize: '15px', fontWeight: 900 }}>
                      Senior Managers
                    </div>
                    <div style={{
                      fontSize: '12px',
                      color: C.textMid,
                      marginTop: '7px'
                    }}>
                      Other Senior Managers under your Branch Head.
                    </div>
                    <div style={{
                      fontSize: '28px',
                      fontWeight: 900,
                      color: C.teal,
                      marginTop: '16px'
                    }}>
                      {peerSeniorManagers.length}
                    </div>
                    <div style={{
                      fontSize: '11px',
                      color: C.textMid
                    }}>
                      Team members
                    </div>
                    <div style={{
                      marginTop: '14px',
                      color: C.teal,
                      fontSize: '12px',
                      fontWeight: 900
                    }}>
                      View Senior Managers →
                    </div>
                  </button>
                </div>
              ) : (
                <>
                  {/* Back Navigation */}
                  <button
                    type="button"
                    onClick={() => {
                      if (seniorManagerSection === 'TCS') {
                        setSeniorManagerSection('TLS');
                        setSelectedSeniorManagerTl(null);
                      } else if (seniorManagerSection === 'TLS') {
                        setSeniorManagerSection('MANAGERS');
                        setSelectedManager(null);
                      } else {
                        setSeniorManagerSection('DASHBOARD');
                      }
                    }}
                    style={{
                      marginBottom: '14px',
                      padding: '9px 13px',
                      borderRadius: '9px',
                      border: `1px solid ${C.border}`,
                      background: C.card,
                      color: C.text,
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    ← Back
                  </button>

                  <div style={{
                    ...cardStyle,
                    padding: '18px',
                    marginBottom: '14px'
                  }}>
                    <div style={{ fontWeight: 900, fontSize: '16px' }}>
                      {seniorManagerTitle}
                    </div>
                    <div style={{
                      fontSize: '12px',
                      color: C.textMid,
                      marginTop: '5px'
                    }}>
                      {seniorManagerMembers.length} member(s) · {formatDate(selectedDate)}
                    </div>
                  </div>

                  {seniorManagerMembers.length === 0 ? (
                    <div style={{
                      ...cardStyle,
                      padding: '35px',
                      textAlign: 'center',
                      color: C.textMid
                    }}>
                      No members found.
                    </div>
                  ) : (
                    <div style={cardStyle}>
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{
                          width: '100%',
                          minWidth: '760px',
                          borderCollapse: 'collapse',
                          textAlign: 'left',
                          fontSize: '13px'
                        }}>
                          <thead>
                            <tr style={{
                              background: C.bgSecondary,
                              color: C.textMid
                            }}>
                              {[
                                'Employee',
                                'Attendance',
                                'Check In',
                                'Check Out',
                                'Tasks',
                                'Completed',
                                ...(seniorManagerSection === 'MANAGERS'
                                  ? ['Team Leaders']
                                  : seniorManagerSection === 'TLS'
                                    ? ['TCs']
                                    : [])
                              ].map(label => (
                                <th key={label} style={{
                                  padding: '13px 15px',
                                  whiteSpace: 'nowrap'
                                }}>
                                  {label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {seniorManagerMembers.map(member => (
                              <tr key={member.id} style={{
                                borderTop: `1px solid ${C.border}`
                              }}>
                                <td style={{ padding: '14px 15px' }}>
                                  <div style={{ fontWeight: 800 }}>
                                    {member.full_name}
                                  </div>
                                  <div style={{
                                    fontSize: '11px',
                                    color: C.textMid,
                                    marginTop: '4px'
                                  }}>
                                    {member.employee_code || member.employee_id || '—'}
                                  </div>
                                  <CommitmentDetails member={member} C={C} />
                                </td>
                                <td style={{ padding: '14px 15px' }}>
                                  <StatusBadge status={member.attendance_status} />
                                </td>
                                <td style={{ padding: '14px 15px' }}>
                                  {formatTime(member.check_in_time)}
                                </td>
                                <td style={{ padding: '14px 15px' }}>
                                  {formatTime(member.check_out_time)}
                                </td>
                                <td style={{ padding: '14px 15px', fontWeight: 800 }}>
                                  {member.updated_total_tasks ?? member.assigned_tasks ?? 0}
                                </td>
                                <td style={{
                                  padding: '14px 15px',
                                  color: '#059669',
                                  fontWeight: 800
                                }}>
                                  {member.updated_completed_tasks ?? member.completed_tasks ?? 0}
                                  <ExtraTasksBadge extra={taskExtra(member)} />
                                </td>

                                {seniorManagerSection === 'MANAGERS' && (
                                  <td style={{ padding: '14px 15px' }}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedManager(member);
                                        setSelectedSeniorManagerTl(null);
                                        setSeniorManagerSection('TLS');
                                      }}
                                      style={{
                                        border: 'none',
                                        borderRadius: '8px',
                                        background: C.teal,
                                        color: '#fff',
                                        padding: '8px 11px',
                                        fontSize: '11px',
                                        fontWeight: 800,
                                        cursor: 'pointer'
                                      }}
                                    >
                                      View Team Leaders
                                    </button>
                                  </td>
                                )}

                                {seniorManagerSection === 'TLS' && (
                                  <td style={{ padding: '14px 15px' }}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedSeniorManagerTl(member);
                                        setSeniorManagerSection('TCS');
                                      }}
                                      style={{
                                        border: 'none',
                                        borderRadius: '8px',
                                        background: C.teal,
                                        color: '#fff',
                                        padding: '8px 11px',
                                        fontSize: '11px',
                                        fontWeight: 800,
                                        cursor: 'pointer'
                                      }}
                                    >
                                      View All TCs
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          <FullTeamSection members={downline} C={C} isMobile={isMobile} />
        </div>
      </div>
    );
  }

  // --------------------------------------------------
  // MANAGER MY TEAM VIEW
  // --------------------------------------------------
  if (isManagerView) {
    const managerMembers =
      managerSection === 'MANAGERS'
        ? managers
        : managerSection === 'TLS'
          ? teamLeaders
          : selectedTlTcs;

    const sectionTitle =
      managerSection === 'MANAGERS'
        ? 'Managers'
        : managerSection === 'TLS'
          ? 'Team Leaders'
          : `TCs under ${selectedTl?.full_name || 'Team Leader'}`;

    return (
      <div style={pageStyle}>
        <BirthdayBanner />
        {!loading && (
          <div style={{ maxWidth: '1200px', margin: '0 auto 12px', display: 'flex', justifyContent: 'flex-end' }}>
            <PromotionRequestButton mode="self" plus />
          </div>
        )}
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>

          {/* Header */}
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '20px'
          }}>
            <div>
              <div style={{
                fontSize: '11px',
                fontWeight: 800,
                color: C.teal,
                textTransform: 'uppercase'
              }}>
                Daily Team Performance
              </div>
              <h1 style={{
                fontSize: isMobile ? '20px' : '26px',
                fontWeight: 900,
                margin: '4px 0'
              }}>
                My Team
              </h1>
              <div style={{ fontSize: '12px', color: C.textMid }}>
                Manager Dashboard
              </div>
            </div>

            <button
              onClick={() => fetchTeam(true)}
              disabled={refreshing}
              style={{
                padding: '10px 15px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                background: C.card,
                color: C.text,
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              <FaSyncAlt /> {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          {/* Date Filter */}
          <div style={{
            ...cardStyle,
            padding: '16px 18px',
            marginBottom: '16px'
          }}>
            <label style={{
              display: 'block',
              fontSize: '12px',
              fontWeight: 800,
              color: C.textMid,
              marginBottom: '8px'
            }}>
              SELECT REPORTING DATE
            </label>
            <input
              type="date"
              value={selectedDate}
              max={new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Kolkata'
              }).format(new Date())}
              onChange={e => setSelectedDate(e.target.value)}
              style={{
                width: '100%',
                maxWidth: '260px',
                padding: '11px 12px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                background: C.card,
                color: C.text,
                fontSize: '14px',
                fontWeight: 700
              }}
            />
          </div>

          {error && (
            <div style={{
              ...cardStyle,
              padding: '16px',
              color: '#B91C1C'
            }}>
              {error}
            </div>
          )}

          {loading ? (
            <div style={{
              ...cardStyle,
              padding: '45px',
              textAlign: 'center',
              color: C.textMid
            }}>
              Loading team data...
            </div>
          ) : (
            <>
              {/* Reporting Senior Manager */}
              <div style={{
                ...cardStyle,
                padding: '18px 20px',
                marginBottom: '16px'
              }}>
                <div style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: C.teal,
                  textTransform: 'uppercase'
                }}>
                  Your Reporting Senior Manager
                </div>
                <div style={{
                  fontSize: '18px',
                  fontWeight: 900,
                  marginTop: '7px'
                }}>
                  {reportingManager?.full_name || 'Not assigned'}
                </div>
                {reportingManager && (
                  <div style={{
                    fontSize: '12px',
                    color: C.textMid,
                    marginTop: '4px'
                  }}>
                    {reportingManager.designation || 'Senior Manager'}
                    {reportingManager.employee_id
                      ? ` · ${reportingManager.employee_id}`
                      : ''}
                  </div>
                )}
              </div>

              {/* Dashboard cards */}
              {managerSection === 'DASHBOARD' ? (
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
                  gap: '14px'
                }}>
                  {[
                    {
                      key: 'MANAGERS',
                      title: 'Managers',
                      description: 'Explore Managers in your Senior Manager’s team.',
                      count: managers.length,
                      summary: managerSummary
                    },
                    {
                      key: 'TLS',
                      title: 'Team Leaders',
                      description: 'Explore Team Leaders reporting directly to you.',
                      count: teamLeaders.length,
                      summary: managerSummary && {}
                    }
                  ].map(item => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setManagerSection(item.key)}
                      style={{
                        ...cardStyle,
                        padding: '22px',
                        textAlign: 'left',
                        cursor: 'pointer',
                        color: C.text,
                        border: `1px solid ${C.border}`
                      }}
                    >
                      <div style={{
                        fontSize: '15px',
                        fontWeight: 900
                      }}>
                        {item.title}
                      </div>
                      <div style={{
                        fontSize: '12px',
                        color: C.textMid,
                        marginTop: '7px',
                        lineHeight: 1.5
                      }}>
                        {item.description}
                      </div>
                      <div style={{
                        fontSize: '28px',
                        fontWeight: 900,
                        color: C.teal,
                        marginTop: '16px'
                      }}>
                        {item.count}
                      </div>
                      <div style={{
                        fontSize: '11px',
                        color: C.textMid
                      }}>
                        Team members
                      </div>
                      <div style={{
                        marginTop: '14px',
                        color: C.teal,
                        fontSize: '12px',
                        fontWeight: 900
                      }}>
                        Explore Team →
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (managerSection === 'TCS') {
                        setManagerSection('TLS');
                        setSelectedTl(null);
                      } else {
                        setManagerSection('DASHBOARD');
                      }
                    }}
                    style={{
                      marginBottom: '14px',
                      padding: '9px 13px',
                      borderRadius: '9px',
                      border: `1px solid ${C.border}`,
                      background: C.card,
                      color: C.text,
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    ← Back to Dashboard
                  </button>

                  <div style={{
                    ...cardStyle,
                    padding: '18px',
                    marginBottom: '14px'
                  }}>
                    <div style={{ fontWeight: 900, fontSize: '16px' }}>
                      {sectionTitle}
                    </div>
                    <div style={{
                      fontSize: '12px',
                      color: C.textMid,
                      marginTop: '5px'
                    }}>
                      {managerMembers.length} member(s) · {formatDate(selectedDate)}
                    </div>
                  </div>

                  {managerMembers.length === 0 ? (
                    <div style={{
                      ...cardStyle,
                      padding: '35px',
                      textAlign: 'center',
                      color: C.textMid
                    }}>
                      No members found.
                    </div>
                  ) : (
                    <div style={cardStyle}>
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{
                          width: '100%',
                          minWidth: '760px',
                          borderCollapse: 'collapse',
                          textAlign: 'left',
                          fontSize: '13px'
                        }}>
                          <thead>
                            <tr style={{
                              background: C.bgSecondary,
                              color: C.textMid
                            }}>
                              {[
                                'Employee',
                                'Attendance',
                                'Check In',
                                'Check Out',
                                'Tasks',
                                'Completed',
                                ...(managerSection === 'TLS' ? ['TCs'] : [])
                              ].map(label => (
                                <th key={label} style={{
                                  padding: '13px 15px',
                                  whiteSpace: 'nowrap'
                                }}>
                                  {label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {managerMembers.map(member => (
                              <tr key={member.id} style={{
                                borderTop: `1px solid ${C.border}`
                              }}>
                                <td style={{ padding: '14px 15px' }}>
                                  <div style={{ fontWeight: 800 }}>
                                    {member.full_name}
                                  </div>
                                  <div style={{
                                    fontSize: '11px',
                                    color: C.textMid,
                                    marginTop: '4px'
                                  }}>
                                    {member.employee_code || member.employee_id || '—'}
                                  </div>
                                  <CommitmentDetails member={member} C={C} />
                                </td>
                                <td style={{ padding: '14px 15px' }}>
                                  <StatusBadge status={member.attendance_status} />
                                </td>
                                <td style={{ padding: '14px 15px' }}>
                                  {formatTime(member.check_in_time)}
                                </td>
                                <td style={{ padding: '14px 15px' }}>
                                  {formatTime(member.check_out_time)}
                                </td>
                                <td style={{ padding: '14px 15px', fontWeight: 800 }}>
                                  {member.updated_total_tasks ?? member.assigned_tasks ?? 0}
                                </td>
                                <td style={{
                                  padding: '14px 15px',
                                  color: '#059669',
                                  fontWeight: 800
                                }}>
                                  {member.updated_completed_tasks ?? member.completed_tasks ?? 0}
                                  <ExtraTasksBadge extra={taskExtra(member)} />
                                </td>
                                {managerSection === 'TLS' && (
                                  <td style={{ padding: '14px 15px' }}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedTl(member);
                                        setManagerSection('TCS');
                                      }}
                                      style={{
                                        border: 'none',
                                        borderRadius: '8px',
                                        background: C.teal,
                                        color: '#fff',
                                        padding: '8px 11px',
                                        fontSize: '11px',
                                        fontWeight: 800,
                                        cursor: 'pointer'
                                      }}
                                    >
                                      View All TCs
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          <FullTeamSection members={downline} C={C} isMobile={isMobile} />
        </div>
      </div>
    );
  }

  // --------------------------------------------------
  // TEAM LEADER MY TEAM VIEW
  // --------------------------------------------------
  if (isTlView) {
    const SummaryCards = ({ summary: s }) => (
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
        gap: '10px',
        marginBottom: '16px'
      }}>
        <SummaryCard
          title="Team Members"
          value={s.total_members ?? 0}
          subtitle="Active members"
          C={C}
        />
        <SummaryCard
          title="Present"
          value={s.present ?? 0}
          subtitle="Present or late"
          C={C}
        />
        <SummaryCard title="Late" value={s.late ?? 0} C={C} />
        <SummaryCard title="Half Day" value={s.half_day ?? 0} C={C} />
        <SummaryCard title="Absent" value={s.absent ?? 0} C={C} />
      </div>
    );

    const TeamTable = ({ members, emptyMessage }) => (
      members.length === 0 ? (
        <div style={{
          padding: '28px 16px',
          textAlign: 'center',
          color: C.textMid,
          fontSize: '13px'
        }}>
          {emptyMessage}
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{
            width: '100%',
            minWidth: '760px',
            borderCollapse: 'collapse',
            textAlign: 'left',
            fontSize: '13px'
          }}>
            <thead>
              <tr style={{
                background: C.bgSecondary,
                color: C.textMid
              }}>
                {[
                  'Employee',
                  'Attendance',
                  'Check In',
                  'Check Out',
                  'Tasks',
                  'Completed'
                ].map(label => (
                  <th key={label} style={{
                    padding: '13px 15px',
                    whiteSpace: 'nowrap',
                    fontWeight: 800
                  }}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {members.map(member => (
                <tr
                  key={member.id}
                  style={{ borderTop: `1px solid ${C.border}` }}
                >
                  <td style={{ padding: '14px 15px', minWidth: '170px' }}>
                    <div style={{ fontWeight: 800 }}>
                      {member.full_name || '—'}
                    </div>
                    <div style={{
                      fontSize: '11px',
                      color: C.textMid,
                      marginTop: '4px'
                    }}>
                      {member.employee_code || member.employee_id || '—'}
                    </div>
                    <CommitmentDetails member={member} C={C} />
                  </td>

                  <td style={{ padding: '14px 15px' }}>
                    <StatusBadge status={member.attendance_status} />
                  </td>

                  <td style={{ padding: '14px 15px', whiteSpace: 'nowrap' }}>
                    {formatTime(member.check_in_time)}
                  </td>

                  <td style={{ padding: '14px 15px', whiteSpace: 'nowrap' }}>
                    {formatTime(member.check_out_time)}
                  </td>

                  <td style={{ padding: '14px 15px', fontWeight: 800 }}>
                    {member.updated_total_tasks ?? member.assigned_tasks ?? 0}
                  </td>

                  <td style={{
                    padding: '14px 15px',
                    color: '#059669',
                    fontWeight: 800
                  }}>
                    {member.updated_completed_tasks ?? member.completed_tasks ?? 0}
                    <ExtraTasksBadge extra={taskExtra(member)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    );

    const TeamSection = ({
      title,
      members,
      summary: sectionSummary,
      expanded,
      onToggle,
      emptyMessage
    }) => (
      <div style={cardStyle}>
        <button
          type="button"
          onClick={onToggle}
          style={{
            width: '100%',
            padding: '17px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            border: 'none',
            background: 'transparent',
            color: C.text,
            cursor: 'pointer',
            textAlign: 'left'
          }}
        >
          <div>
            <div style={{ fontSize: '15px', fontWeight: 900 }}>
              {title}
            </div>
            <div style={{
              fontSize: '12px',
              color: C.textMid,
              marginTop: '4px'
            }}>
              View all {title.toLowerCase()} in your team · {members.length} member(s)
            </div>
          </div>

          <span style={{
            color: C.teal,
            fontSize: '13px',
            fontWeight: 900,
            whiteSpace: 'nowrap'
          }}>
            {expanded ? '▲ Hide' : '▼ View All'}
          </span>
        </button>

        {expanded && (
          <div style={{ borderTop: `1px solid ${C.border}`, padding: '16px' }}>
            <SummaryCards summary={sectionSummary} />
            <TeamTable
              members={members}
              emptyMessage={emptyMessage}
            />
          </div>
        )}
      </div>
    );

    return (
      <div style={pageStyle}>
        <BirthdayBanner />
        {!loading && (
          <div style={{ maxWidth: '1200px', margin: '0 auto 12px', display: 'flex', justifyContent: 'flex-end' }}>
            <PromotionRequestButton mode="self" plus />
          </div>
        )}
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>

          {/* Header */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            marginBottom: '20px',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <button
                onClick={() => navigate('/employee/dashboard')}
                style={{
                  background: C.card,
                  border: `1px solid ${C.border}`,
                  borderRadius: '50%',
                  width: '38px',
                  height: '38px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: C.textMid
                }}
              >
                <FaArrowLeft />
              </button>

              <div>
                <div style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: C.teal,
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px'
                }}>
                  Daily Team Performance
                </div>
                <h1 style={{
                  fontSize: isMobile ? '19px' : '26px',
                  fontWeight: 900,
                  margin: 0
                }}>
                  My Team
                </h1>
                <div style={{
                  fontSize: '12px',
                  color: C.textMid,
                  marginTop: '4px'
                }}>
                  {formatDate(today)} · Team Leader
                </div>
              </div>
            </div>

            <button
              onClick={() => fetchTeam(true)}
              disabled={refreshing}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 14px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                background: C.card,
                color: C.text,
                fontWeight: 700,
                cursor: refreshing ? 'wait' : 'pointer'
              }}
            >
              <FaSyncAlt />
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          {error && (
            <div style={{
              ...cardStyle,
              padding: '18px',
              color: '#B91C1C',
              fontWeight: 700
            }}>
              {error}
            </div>
          )}

          {loading ? (
            <div style={{
              ...cardStyle,
              padding: '50px',
              textAlign: 'center',
              color: C.textMid
            }}>
              Loading team data...
            </div>
          ) : (
            <>
              {/* Reporting Manager */}
              <div style={{
                ...cardStyle,
                padding: '18px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap'
              }}>
                <div>
                  <div style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: C.teal,
                    textTransform: 'uppercase',
                    letterSpacing: '0.4px'
                  }}>
                    Your Reporting Manager
                  </div>

                  <div style={{
                    fontSize: '18px',
                    fontWeight: 900,
                    marginTop: '6px'
                  }}>
                    {reportingManager?.full_name || 'Not assigned'}
                  </div>

                  {reportingManager && (
                    <div style={{
                      fontSize: '12px',
                      color: C.textMid,
                      marginTop: '4px'
                    }}>
                      {reportingManager.designation || 'Manager'}
                      {reportingManager.employee_id
                        ? ` · ${reportingManager.employee_id}`
                        : ''}
                    </div>
                  )}
                </div>

                <StatusBadge status="REPORTING MANAGER" />
              </div>

              {/* Other Team Leaders */}
              <TeamSection
                title="TLs"
                members={teamLeaders}
                summary={tlSummary}
                expanded={showTeamLeaders}
                onToggle={() => setShowTeamLeaders(v => !v)}
                emptyMessage="No other active Team Leaders are assigned under your Manager."
              />

              {/* Direct Telecallers */}
              <TeamSection
                title="TCs"
                members={telecallers}
                summary={tcSummary}
                expanded={showTelecallers}
                onToggle={() => setShowTelecallers(v => !v)}
                emptyMessage="No active Telecallers are assigned under you."
              />

              <div style={{
                padding: '14px 16px',
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: '12px',
                fontSize: '12px',
                color: C.textMid,
                lineHeight: 1.6
              }}>
                This is a read-only team performance view. Attendance and task
                figures refresh automatically every minute.
              </div>
            </>
          )}
          <FullTeamSection members={downline} C={C} isMobile={isMobile} />
        </div>
      </div>
    );
  }

  if (tcView) {
    return (
      <div style={pageStyle}>
        <BirthdayBanner />
        {!loading && (
          <div style={{ maxWidth: '1200px', margin: '0 auto 12px', display: 'flex', justifyContent: 'flex-end' }}>
            <PromotionRequestButton mode="self" plus />
          </div>
        )}
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>

          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            marginBottom: '22px',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <button
                onClick={() => navigate('/employee/dashboard')}
                style={{
                  background: C.card,
                  border: `1px solid ${C.border}`,
                  borderRadius: '50%',
                  width: '38px',
                  height: '38px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: C.textMid
                }}
              >
                <FaArrowLeft />
              </button>
              <div>
                <div style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: C.teal,
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px'
                }}>
                  Daily Team Performance
                </div>
                <h1 style={{
                  fontSize: isMobile ? '19px' : '26px',
                  fontWeight: 900,
                  margin: 0
                }}>
                  My Team
                </h1>
                <div style={{ fontSize: '12px', color: C.textMid, marginTop: '4px' }}>
                  {formatDate(today)} · {designation || 'Telecaller'}
                </div>
              </div>
            </div>

            <button
              onClick={() => fetchTeam(true)}
              disabled={refreshing}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 14px',
                borderRadius: '10px',
                border: `1px solid ${C.border}`,
                background: C.card,
                color: C.text,
                fontWeight: 700,
                cursor: refreshing ? 'wait' : 'pointer'
              }}
            >
              <FaSyncAlt />
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          {error && (
            <div style={{
              ...cardStyle,
              padding: '20px',
              color: '#B91C1C',
              fontWeight: 700
            }}>
              {error}
            </div>
          )}

          {loading ? (
            <div style={{ ...cardStyle, padding: '55px', textAlign: 'center', color: C.textMid }}>
              Loading today's team performance...
            </div>
          ) : (
            <>
              <div style={cardStyle}>
                <div style={{
                  padding: '17px 20px',
                  borderBottom: `1px solid ${C.border}`,
                  fontWeight: 800
                }}>
                  Your Team Leader
                </div>
                {teamLeader ? (
                  <div style={{
                    padding: '18px 20px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '12px'
                  }}>
                    <div>
                      <div style={{ fontWeight: 900, fontSize: '16px' }}>
                        {teamLeader.full_name}
                      </div>
                      <div style={{ fontSize: '12px', color: C.textMid, marginTop: '5px' }}>
                        {teamLeader.employee_code || 'No employee code'} · {teamLeader.designation || 'Team Leader'}
                      </div>
                      {teamLeader.mobile_number && (
                        <div style={{ fontSize: '12px', color: C.textMid, marginTop: '4px' }}>
                          {teamLeader.mobile_number}
                        </div>
                      )}
                    </div>
                    <StatusBadge status="TEAM LEADER" />
                  </div>
                ) : (
                  <div style={{ padding: '20px', color: C.textMid, fontSize: '13px' }}>
                    No Team Leader is assigned to your team yet.
                  </div>
                )}
              </div>

              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                gap: '12px',
                marginBottom: '18px'
              }}>
                <SummaryCard title="Team Members" value={summary.total_members ?? team.length} subtitle="Other active TCs" C={C} />
                <SummaryCard title="Present" value={summary.present ?? 0} subtitle="Present or late" C={C} />
                <SummaryCard title="Late" value={summary.late ?? 0} C={C} />
                <SummaryCard title="Half Day" value={summary.half_day ?? 0} C={C} />
                <SummaryCard title="Absent" value={summary.absent ?? 0} C={C} />
                <SummaryCard title="Not Marked" value={summary.not_marked ?? 0} C={C} />
              </div>

              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
                gap: '12px',
                marginBottom: '18px'
              }}>
                <SummaryCard title="Tasks Assigned" value={summary.assigned_tasks ?? 0} C={C} />
                <SummaryCard title="Tasks Completed" value={summary.completed_tasks ?? 0} C={C} />
                <SummaryCard title="Tasks Pending" value={summary.pending_tasks ?? 0} C={C} />
                <SummaryCard title="Cards Sold" value={summary.cards_sold ?? 0} subtitle="Today's reported sales" C={C} />
              </div>

              <div style={cardStyle}>
                <div style={{
                  padding: '18px 20px',
                  borderBottom: `1px solid ${C.border}`,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px'
                }}>
                  <div style={{ fontWeight: 900, fontSize: '16px' }}>Team Members</div>
                    <div style={{ color: C.textMid, fontSize: '12px', marginTop: '4px' }}>
                      {team.length} team member(s) · Read-only view
                    </div>
                  </div>

                {team.length === 0 ? (
                  <div style={{ padding: '45px 20px', textAlign: 'center', color: C.textMid }}>
                    No other active telecallers are assigned to your team yet.
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{
                      width: '100%',
                      borderCollapse: 'collapse',
                      textAlign: 'left',
                      fontSize: '13px',
                      minWidth: '900px'
                    }}>
                      <thead>
                        <tr style={{
                          background: C.bgSecondary,
                          color: C.textMid,
                          fontWeight: 800
                        }}>
                          {[
                            'Employee',
                            'Attendance',
                            'Check In',
                            'Check Out',
                            'Tasks',
                            'Completed',
                            
                          ].map(label => (
                            <th key={label} style={{ padding: '14px 15px', whiteSpace: 'nowrap' }}>
                              {label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {team.map(member => (
                          <tr key={member.id} style={{ borderTop: `1px solid ${C.border}` }}>
                            <td style={{ padding: '15px', minWidth: '170px' }}>
                              <div style={{ fontWeight: 800, color: C.text }}>
                                {member.full_name}
                              </div>
                              <div style={{ fontSize: '11px', color: C.textMid, marginTop: '4px' }}>
                                {member.employee_code || '—'}
                              </div>
                              <CommitmentDetails member={member} C={C} />
                            </td>
                            <td style={{ padding: '15px' }}>
                              <StatusBadge status={member.attendance_status} />
                            </td>
                            <td style={{ padding: '15px', whiteSpace: 'nowrap' }}>
                              {formatTime(member.check_in_time)}
                            </td>
                            <td style={{ padding: '15px', whiteSpace: 'nowrap' }}>
                              {formatTime(member.check_out_time)}
                            </td>
                            <td style={{ padding: '15px', fontWeight: 800 }}>
                              {member.updated_total_tasks ?? member.assigned_tasks ?? 0}
                            </td>
                            <td style={{ padding: '15px', color: '#059669', fontWeight: 800 }}>
                              {member.updated_completed_tasks ?? member.completed_tasks ?? 0}
                              <ExtraTasksBadge extra={taskExtra(member)} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div style={{
                padding: '14px 16px',
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: '12px',
                fontSize: '12px',
                color: C.textMid,
                lineHeight: 1.6
              }}>
                <strong>Daily target:</strong>{' '}
                {targetConfigured
                  ? 'A daily target is configured.'
                  : 'No dedicated daily target is configured yet.'}
                {' '}Sales and task figures show today's recorded data only. This page refreshes automatically every minute.
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // Existing supervisor hierarchy view
  return (
    <div style={pageStyle}>
      <BirthdayBanner />
        {!loading && (
          <div style={{ maxWidth: '1200px', margin: '0 auto 12px', display: 'flex', justifyContent: 'flex-end' }}>
            <PromotionRequestButton mode="self" plus />
          </div>
        )}
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '20px'
        }}>
          <button
            onClick={() => navigate('/employee/dashboard')}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: '50%',
              width: '38px',
              height: '38px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: C.textMid,
              flexShrink: 0
            }}
          >
            <FaArrowLeft />
          </button>
          <div>
            <span style={{
              fontSize: '11px',
              fontWeight: 700,
              color: C.teal,
              textTransform: 'uppercase',
              letterSpacing: '0.5px'
            }}>
              Hierarchy Control
            </span>
            <h1 style={{
              fontSize: isMobile ? '18px' : '26px',
              fontWeight: 900,
              color: C.text,
              margin: 0
            }}>
              My Team & Reporting Hierarchy
            </h1>
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{
            padding: '20px',
            borderBottom: `1px solid ${C.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px'
          }}>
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
            <div style={{ padding: '32px 20px', textAlign: 'center', color: '#B91C1C', fontWeight: 700 }}>
              {error}
            </div>
          ) : loading ? (
            <div style={{ padding: '60px', textAlign: 'center', color: C.textMid }}>
              Loading team data...
            </div>
          ) : visibleTeam.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center', color: C.textMid }}>
              No team members assigned yet.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{
                width: '100%',
                borderCollapse: 'collapse',
                textAlign: 'left',
                fontSize: '14px'
              }}>
                <thead>
                  <tr style={{
                    background: C.bgSecondary,
                    borderBottom: `1px solid ${C.border}`,
                    color: C.textMid,
                    fontWeight: 700
                  }}>
                    {[
                      'Employee Code',
                      'Member Name',
                      'Contact',
                      'Role',
                      'Reporting Line',
                      'Onboarding',
                      'Status'
                    ].map(label => (
                      <th key={label} style={{ padding: '14px 20px' }}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleTeam.map(member => {
                    const reportingChain = [
                      member.senior_manager_name ? `SM: ${member.senior_manager_name}` : null,
                      member.manager_name ? `Mgr: ${member.manager_name}` : null,
                      member.team_leader_name ? `TL: ${member.team_leader_name}` : null
                    ].filter(Boolean).join(' · ') || 'Direct';

                    const st = member.activation_status || member.employee_status || 'PENDING';
                    const active = ['APPROVED', 'ACTIVE'].includes(String(st).toUpperCase());

                    return (
                      <tr key={member.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: '14px 20px', fontWeight: 900, color: C.teal }}>
                          {member.employee_code || member.employee_id || member.emp_code || member.code || (member.id ? String(member.id).slice(0, 8) : 'N/A')}
                        </td>
                        <td style={{ padding: '14px 20px', fontWeight: 700, color: C.text }}>
                          {member.full_name}
                          <CommitmentDetails member={member} C={C} />
                        </td>
                        <td style={{ padding: '14px 20px', color: C.textMid }}>
                          {member.mobile_number}
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          {member.designation || member.hierarchy_level}
                        </td>
                        <td style={{ padding: '14px 20px', fontSize: '12px', color: C.textMid }}>
                          {reportingChain}
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          {member.overall_progress || 20}%
                        </td>
                        <td style={{ padding: '14px 20px' }}>
                          <span style={{
                            padding: '4px 10px',
                            borderRadius: '12px',
                            fontSize: '12px',
                            fontWeight: 800,
                            background: active ? '#D1FAE5' : '#FEF3C7',
                            color: active ? '#065F46' : '#92400E'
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
        <FullTeamSection members={downline} C={C} isMobile={isMobile} />
      </div>
    </div>
  );
}
