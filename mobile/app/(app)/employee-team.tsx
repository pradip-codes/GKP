import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  TextInput,
  useWindowDimensions,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { Icon } from '../../components/Icon';
import { spacing } from '../../theme/spacing';
import {
  fetchEmployeeProfile,
  fetchEmployeeTeam,
  EmployeeProfileData,
} from '../../services/employee.service';
import { buildCsvString, exportCsvFile, maskMobileLast4 } from '../../utils/csvExport';
import { canExportData } from '../../utils/subAdminUtils';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

const CHECKPOINT_TAGS: Record<string, string> = { '12PM': '12 PM', '4PM': '4 PM', '6PM': '6 PM' };
const LEVEL_LABELS: Record<string, string> = {
  BRANCH_HEAD: 'Branch Head',
  SENIOR_MANAGER: 'Senior Manager',
  MANAGER: 'Manager',
  TEAM_LEADER: 'Team Leader',
  TC: 'TC / Telecaller',
};

function istTodayDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function shiftDate(ymd: string, deltaDays: number): string {
  const parts = String(ymd || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return istTodayDate();
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return d.toISOString().slice(0, 10);
}

function formatTime(value: any): string {
  if (!value) return '—';
  const date = new Date(value);
  if (isNaN(date.getTime())) return String(value);
  return date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusColors(status: string) {
  const v = String(status || '').toUpperCase();
  if (['PRESENT', 'ACTIVE', 'COMPLETED'].includes(v)) return { bg: '#D1FAE5', text: '#065F46' };
  if (['LATE', 'HALF_DAY', 'PENDING', 'IN_PROGRESS'].includes(v)) return { bg: '#FEF3C7', text: '#92400E' };
  if (['ABSENT', 'REJECTED'].includes(v)) return { bg: '#FEE2E2', text: '#991B1B' };
  return { bg: '#E5E7EB', text: '#374151' };
}

function normalizeLevel(m: any): string {
  const raw = String(m?.hierarchy_level || m?.designation || '').toUpperCase();
  if (raw.includes('BRANCH')) return 'BRANCH_HEAD';
  if (raw.includes('SENIOR')) return 'SENIOR_MANAGER';
  if (raw.includes('MANAGER') && !raw.includes('SENIOR')) return 'MANAGER';
  if (raw.includes('TEAM') || raw === 'TL') return 'TEAM_LEADER';
  return 'TC';
}

export default function EmployeeTeamScreen() {
  useTranslation();
  const { user } = useAuth();
  const canExport = canExportData(user);
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profileData, setProfileData] = useState<EmployeeProfileData | null>(null);
  const [teamData, setTeamData] = useState<any>(null);
  const [selectedDate, setSelectedDate] = useState<string>(() => istTodayDate());
  const [levelFilter, setLevelFilter] = useState<string>('ALL');

  // Manager / Senior Manager drilldown states (mirrors MyTeam.jsx)
  const [selectedTl, setSelectedTl] = useState<any>(null);
  const [selectedSmManager, setSelectedSmManager] = useState<any>(null);
  const [selectedSmTl, setSelectedSmTl] = useState<any>(null);

  const load = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const params: any = { date: selectedDate };
      if (selectedTl?.id) params.team_leader_id = selectedTl.id;
      if (selectedSmManager?.id) params.senior_manager_manager_id = selectedSmManager.id;
      if (selectedSmTl?.id) params.senior_manager_team_leader_id = selectedSmTl.id;

      const [profileRes, res] = await Promise.all([
        fetchEmployeeProfile().catch(() => null),
        fetchEmployeeTeam(params),
      ]);
      if (profileRes) setProfileData(profileRes);
      if (res) setTeamData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load team data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedDate, selectedTl?.id, selectedSmManager?.id, selectedSmTl?.id]);

  useEffect(() => {
    load();
    const interval = setInterval(() => load(true), 60000);
    return () => clearInterval(interval);
  }, [load]);

  const cardBg = colors.card;
  const subCardBg = isDark ? colors.bg : '#F8FAFC';
  const borderCol = colors.border;

  const isTcView = Boolean(teamData?.is_tc_view);
  const isTlView = Boolean(teamData?.is_tl_view);
  const isManagerView = Boolean(teamData?.is_manager_view);
  const isSeniorManagerView = Boolean(teamData?.is_senior_manager_view);
  const isSuperAdminView = Boolean(teamData?.is_super_admin_view);

  const activeMembers: any[] = React.useMemo(() => {
    if (!teamData) return [];
    if (isSuperAdminView && Array.isArray(teamData.organization_team)) return teamData.organization_team;
    if (isSeniorManagerView) {
      if (selectedSmTl && Array.isArray(teamData.telecallers)) return teamData.telecallers;
      if (selectedSmManager && Array.isArray(teamData.team_leaders)) return teamData.team_leaders;
      if (Array.isArray(teamData.managers) && teamData.managers.length) return teamData.managers;
      if (Array.isArray(teamData.senior_managers) && teamData.senior_managers.length) return teamData.senior_managers;
    }
    if (isManagerView) {
      if (selectedTl && Array.isArray(teamData.telecallers)) return teamData.telecallers;
      if (Array.isArray(teamData.team_leaders) && teamData.team_leaders.length) return teamData.team_leaders;
      if (Array.isArray(teamData.managers) && teamData.managers.length) return teamData.managers;
    }
    if (isTlView) {
      const tls = Array.isArray(teamData.team_leaders) ? teamData.team_leaders : [];
      const tcs = Array.isArray(teamData.telecallers) ? teamData.telecallers : [];
      if (tls.length || tcs.length) return [...tls, ...tcs];
    }
    return Array.isArray(teamData.team) ? teamData.team : [];
  }, [teamData, isSuperAdminView, isSeniorManagerView, isManagerView, isTlView, selectedTl, selectedSmManager, selectedSmTl]);

  const filteredMembers = levelFilter === 'ALL'
    ? activeMembers
    : activeMembers.filter((m) => normalizeLevel(m) === levelFilter);

  const empCode = (m: any) => m.employee_code || m.employee_id || m.emp_code || (m.id ? String(m.id).slice(0, 8) : 'N/A');

  const renderCommitmentDetails = (m: any) => {
    const details = Array.isArray(m?.updated_task_details)
      ? m.updated_task_details.filter((d: any) => d && (d.bank_name || d.process_type || d.task_description))
      : [];
    if (!details.length) return null;

    return (
      <View style={{ marginTop: 8, gap: 4 }}>
        {details.slice(0, 4).map((d: any, i: number) => (
          <View
            key={i}
            style={{
              backgroundColor: subCardBg,
              borderColor: borderCol,
              borderWidth: 1,
              borderRadius: 8,
              padding: 7,
            }}
          >
            <Text style={{ fontSize: 11, color: colors.textMid }}>
              <Text style={{ fontWeight: '800', color: colors.text }}>{d.bank_name || '—'}</Text>
              {' · '}
              {d.process_type || '—'}
              {' · '}
              <Text style={{ fontWeight: '800', color: '#059669' }}>
                {Number(d.completed_tasks || 0)}/{Number(d.total_tasks || 0)}
              </Text>
              {d.checkpoint ? ` · ${CHECKPOINT_TAGS[d.checkpoint] || d.checkpoint}` : ''}
            </Text>
            {!!d.process_detail && (
              <Text style={{ fontSize: 10.5, color: colors.textLight, marginTop: 2 }}>{d.process_detail}</Text>
            )}
          </View>
        ))}
        {details.length > 4 && (
          <Text style={{ fontSize: 10.5, color: colors.textLight }}>+{details.length - 4} more commitments</Text>
        )}
      </View>
    );
  };

  const renderMemberCard = (m: any, i: number) => {
    const st = statusColors(m.attendance_status || m.activation_status || 'PENDING');
    const updatedCompleted = Number(m.updated_completed_tasks ?? m.completed_tasks ?? 0);
    const updatedTotal = Number(m.updated_total_tasks ?? m.assigned_tasks ?? 0);
    const progressPct = updatedTotal > 0 ? Math.min(100, Math.round((updatedCompleted / updatedTotal) * 100)) : (m.overall_progress ?? 0);

    const canDrillManager = isSeniorManagerView && !selectedSmManager && normalizeLevel(m) === 'MANAGER';
    const canDrillTl = (isManagerView || (isSeniorManagerView && selectedSmManager)) && !selectedTl && !selectedSmTl && normalizeLevel(m) === 'TEAM_LEADER';

    return (
      <View key={m.id || i} style={{ padding: 15, borderBottomWidth: i < filteredMembers.length - 1 ? 1 : 0, borderBottomColor: borderCol }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 11.5, fontWeight: '900', color: colors.primary }}>
              {empCode(m)} · {LEVEL_LABELS[normalizeLevel(m)] || m.designation || 'Member'}
            </Text>
            <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.text, marginTop: 2 }}>{m.full_name}</Text>
          </View>
          <View style={{ backgroundColor: st.bg, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 }}>
            <Text style={{ fontSize: 10.5, fontWeight: '800', color: st.text }}>
              {String(m.attendance_status || m.activation_status || 'NOT MARKED').replace(/_/g, ' ')}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
          {!!m.mobile_number && <Text style={{ fontSize: 11.5, color: colors.textMid }}>📱 {m.mobile_number}</Text>}
          {!!m.check_in_time && <Text style={{ fontSize: 11.5, color: colors.textMid }}>🟢 In: {formatTime(m.check_in_time)}</Text>}
          {!!m.check_out_time && <Text style={{ fontSize: 11.5, color: colors.textMid }}>🔴 Out: {formatTime(m.check_out_time)}</Text>}
          <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.primary }}>
            Tasks: {updatedCompleted}/{updatedTotal}
          </Text>
        </View>

        <View style={{ height: 5, borderRadius: 4, backgroundColor: isDark ? '#334155' : '#E2E8F0', marginTop: 8, overflow: 'hidden' }}>
          <View style={{ width: `${Math.min(100, Number(progressPct) || 0)}%`, height: '100%', backgroundColor: '#10B981', borderRadius: 4 }} />
        </View>

        {renderCommitmentDetails(m)}

        {(canDrillManager || canDrillTl) && (
          <TouchableOpacity
            onPress={() => {
              if (canDrillManager) setSelectedSmManager(m);
              else if (isSeniorManagerView) setSelectedSmTl(m);
              else setSelectedTl(m);
            }}
            style={{ marginTop: 8, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.primary + '15' }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.primary }}>
              {canDrillManager ? 'View Team Leaders →' : 'View Telecallers →'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.primary} />}
      >
        {/* Header */}
        <View style={{ marginBottom: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <View style={{ flex: 1, minWidth: 180 }}>
            <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              {i18n.t('employee_team.hierarchy_control', 'Daily Team Performance')}
            </Text>
            <Text style={{ fontSize: isTablet ? 26 : 21, fontWeight: '900', color: colors.text }}>
              {i18n.t('employee_team.my_team_reporting_hierarchy', 'My Team & Reporting Hierarchy')}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMid, marginTop: 2 }}>
              {teamData?.designation || (profileData as any)?.employee?.designation || 'Team Overview'}
            </Text>
          </View>
          {filteredMembers.length > 0 && canExport && (
            <TouchableOpacity
              onPress={async () => {
                try {
                  const headers = ['Employee Code', 'Member Name', 'Mobile', 'Level', 'Attendance', 'Tasks Done', 'Tasks Target'];
                  const rows = filteredMembers.map((m: any) => [
                    empCode(m),
                    m.full_name || 'N/A',
                    maskMobileLast4(m.mobile_number, false),
                    LEVEL_LABELS[normalizeLevel(m)] || m.designation || 'Member',
                    m.attendance_status || m.activation_status || 'NOT_MARKED',
                    String(m.updated_completed_tasks ?? m.completed_tasks ?? 0),
                    String(m.updated_total_tasks ?? m.assigned_tasks ?? 0),
                  ]);
                  await exportCsvFile(
                    `my_team_${selectedDate}.csv`,
                    buildCsvString(headers, rows),
                    'Export My Team CSV'
                  );
                } catch (e: any) {
                  Alert.alert('Export Failed', e?.message || 'Could not export team data');
                }
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 }}
            >
              <Icon name="download" size={14} color="#fff" />
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#fff' }}>CSV</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* IST Reporting Date Selector */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol, padding: 12, marginBottom: 14 }]}>
          <Text style={{ fontSize: 10.5, fontWeight: '800', color: colors.textMid, marginBottom: 8 }}>
            SELECT REPORTING DATE (IST)
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity
              onPress={() => setSelectedDate((d) => shiftDate(d, -1))}
              style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: borderCol, backgroundColor: subCardBg }}
            >
              <Icon name="chevron-left" size={16} color={colors.text} />
            </TouchableOpacity>
            <TextInput
              value={selectedDate}
              onChangeText={setSelectedDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.textLight}
              style={{ flex: 1, borderWidth: 1, borderColor: borderCol, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7, fontSize: 13.5, fontWeight: '700', color: colors.text, backgroundColor: subCardBg, textAlign: 'center' }}
            />
            <TouchableOpacity
              onPress={() => setSelectedDate((d) => {
                const next = shiftDate(d, 1);
                const today = istTodayDate();
                return next > today ? today : next;
              })}
              style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: borderCol, backgroundColor: subCardBg }}
            >
              <Icon name="chevron-right" size={16} color={colors.text} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setSelectedDate(istTodayDate())}
              style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: colors.primary }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#fff' }}>Today</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Breadcrumb / Back Navigation for Drilldowns */}
        {(selectedTl || selectedSmManager || selectedSmTl) && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            <TouchableOpacity
              onPress={() => {
                if (selectedSmTl) setSelectedSmTl(null);
                else if (selectedSmManager) setSelectedSmManager(null);
                else setSelectedTl(null);
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.primary + '15', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 }}
            >
              <Icon name="arrow-left" size={14} color={colors.primary} />
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.primary }}>
                Back ({selectedSmTl?.full_name || selectedSmManager?.full_name || selectedTl?.full_name})
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Reporting Supervisors Cards */}
        {(teamData?.reporting_branch_head || teamData?.reporting_manager || teamData?.team_leader) && (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol, padding: 14, marginBottom: 14, gap: 6 }]}>
            <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary, textTransform: 'uppercase' }}>
              Reporting Leadership
            </Text>
            {teamData?.reporting_branch_head && (
              <Text style={{ fontSize: 12.5, color: colors.text }}>
                <Text style={{ fontWeight: '800' }}>Branch Head:</Text> {teamData.reporting_branch_head.full_name} ({teamData.reporting_branch_head.employee_id || ''})
              </Text>
            )}
            {teamData?.reporting_manager && (
              <Text style={{ fontSize: 12.5, color: colors.text }}>
                <Text style={{ fontWeight: '800' }}>Manager:</Text> {teamData.reporting_manager.full_name} ({teamData.reporting_manager.employee_id || ''})
              </Text>
            )}
            {teamData?.team_leader && (
              <Text style={{ fontSize: 12.5, color: colors.text }}>
                <Text style={{ fontWeight: '800' }}>Team Leader:</Text> {teamData.team_leader.full_name} ({teamData.team_leader.employee_id || ''})
              </Text>
            )}
          </View>
        )}

        {/* TC Own Task Progress Summary */}
        {isTcView && teamData?.today && (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol, padding: 14, marginBottom: 14 }]}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text, marginBottom: 6 }}>Your Performance ({selectedDate})</Text>
            <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
              <Text style={{ fontSize: 12, color: colors.textMid }}>Status: <Text style={{ fontWeight: '800', color: colors.primary }}>{teamData.today.attendance_status || 'NOT MARKED'}</Text></Text>
              <Text style={{ fontSize: 12, color: colors.textMid }}>Tasks: <Text style={{ fontWeight: '800', color: colors.text }}>{teamData.today.updated_completed_tasks ?? teamData.today.completed_tasks ?? 0}/{teamData.today.updated_total_tasks ?? teamData.today.assigned_tasks ?? 0}</Text></Text>
            </View>
            {renderCommitmentDetails(teamData.today)}
          </View>
        )}

        {/* Level filter chips for general / org view */}
        {activeMembers.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginBottom: 12 }}>
            {['ALL', 'BRANCH_HEAD', 'SENIOR_MANAGER', 'MANAGER', 'TEAM_LEADER', 'TC'].map((lvl) => (
              <TouchableOpacity
                key={lvl}
                onPress={() => setLevelFilter(lvl)}
                style={{
                  paddingHorizontal: 11,
                  paddingVertical: 6,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: levelFilter === lvl ? colors.primary : borderCol,
                  backgroundColor: levelFilter === lvl ? colors.primary : cardBg,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: levelFilter === lvl ? '#fff' : colors.textMid }}>
                  {lvl === 'ALL' ? `All (${activeMembers.length})` : LEVEL_LABELS[lvl] || lvl}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Team Members Card */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol, padding: 0, overflow: 'hidden' }]}>
          <View style={{ padding: 16, borderBottomWidth: 1, borderBottomColor: borderCol }}>
            <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>
              Team Members ({filteredMembers.length})
            </Text>
          </View>

          {loading ? (
            <View style={{ paddingVertical: 50, alignItems: 'center' }}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={{ fontSize: 13, color: colors.textMid, marginTop: 10 }}>
                {i18n.t('employee_team.loading_team_data', 'Loading team data...')}
              </Text>
            </View>
          ) : error ? (
            <View style={{ paddingVertical: 40, alignItems: 'center' }}>
              <Text style={{ fontSize: 13, color: '#EF4444', marginBottom: 8 }}>{error}</Text>
              <TouchableOpacity onPress={() => load()}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primary }}>{i18n.t('employee_team.retry', 'Retry')}</Text>
              </TouchableOpacity>
            </View>
          ) : filteredMembers.length === 0 ? (
            <View style={{ paddingVertical: 50, alignItems: 'center' }}>
              <Icon name="users" size={36} color={colors.textLight} />
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.textMid, marginTop: 10 }}>
                {i18n.t('employee_team.no_team_members_assigned_yet', 'No team members found for this view.')}
              </Text>
            </View>
          ) : (
            filteredMembers.map(renderMemberCard)
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) =>
  StyleSheet.create({
    container: { padding: spacing.md, paddingBottom: 100 },
    card: { borderRadius: 16, borderWidth: 1 },
  });
