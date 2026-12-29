import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  Linking,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { useAuth } from '../../contexts/AuthContext';
import { Icon } from '../../components/Icon';
import { fetchPartnerTeamMembers, fetchPartnerTeamDashboard } from '../../services/partner.service';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { buildCsvString, exportCsvFile } from '../../utils/csvExport';
import { Pills } from '../../components/ScreenKit';
import { TeamTreeTab, TeamAnalyticsTab, TeamGoalsTab, TeamActivityTab, TeamSettingsTab } from '../../components/team/TeamTabs';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

const TEAM_TABS = [
  { value: 'members', label: 'Members' },
  { value: 'tree', label: 'Tree' },
  { value: 'analytics', label: 'Analytics' },
  { value: 'goals', label: 'Goals' },
  { value: 'activity', label: 'Activity' },
  { value: 'settings', label: 'Settings' },
] as const;
type TeamTab = (typeof TEAM_TABS)[number]['value'];
const EXTRA_TABS: Record<Exclude<TeamTab, 'members'>, React.ComponentType> = {
  tree: TeamTreeTab, analytics: TeamAnalyticsTab, goals: TeamGoalsTab, activity: TeamActivityTab, settings: TeamSettingsTab,
};

export default function TeamScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const { user } = useAuth();
  const isTeamMember = (user?.role || '').toUpperCase() === 'TEAM_MEMBER';

  // Team Member upgrade flow — mirrors website PartnerTeam.jsx isTeamMember view
  const [upgradeStatus, setUpgradeStatus] = useState<string | null>(null);
  const [upgradeLoading, setUpgradeLoading] = useState(false);
  const [upgradeMsg, setUpgradeMsg] = useState('');

  const [tab, setTab] = useState<TeamTab>('members');
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [teamSummary, setTeamSummary] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  
  // Add Member Modal State
  const [showAddMemberModal, setShowAddMemberModal] = useState<boolean>(false);
  const [submittingInvite, setSubmittingInvite] = useState<boolean>(false);
  const [inviteForm, setInviteForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    mobile: '',
  });
  const [inviteResult, setInviteResult] = useState<any>(null);

  const loadTeamData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const [membersRes, dashRes] = await Promise.allSettled([
        fetchPartnerTeamMembers(),
        fetchPartnerTeamDashboard(),
      ]);

      if (membersRes.status === 'fulfilled' && membersRes.value.success) {
        setTeamMembers(membersRes.value.data || membersRes.value.members || []);
      }
      if (dashRes.status === 'fulfilled' && dashRes.value.success) {
        setTeamSummary(dashRes.value.data || dashRes.value);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load team details');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const checkUpgradeStatus = useCallback(async () => {
    try {
      const res = await apiClient.get('/team/upgrade-status');
      const status = res.data?.data?.status || res.data?.data || res.data?.status || null;
      setUpgradeStatus(typeof status === 'string' ? status.toUpperCase() : status?.upgrade_status?.toUpperCase?.() || null);
    } catch {
      setUpgradeStatus(null);
    }
  }, []);

  const handleRequestUpgrade = async () => {
    try {
      setUpgradeLoading(true);
      setUpgradeMsg('');
      await apiClient.post('/team/upgrade-request', {});
      setUpgradeStatus('PENDING');
      setUpgradeMsg('Upgrade request submitted successfully.');
    } catch (err: any) {
      setUpgradeMsg(err.response?.data?.message || 'Failed to submit upgrade request');
    } finally {
      setUpgradeLoading(false);
    }
  };

  useEffect(() => {
    if (isTeamMember) {
      checkUpgradeStatus();
      return;
    }
    loadTeamData();
  }, [loadTeamData, isTeamMember, checkUpgradeStatus]);

  const handleAddMember = async () => {
    // Validation
    if (!inviteForm.first_name.trim()) {
      Alert.alert(i18n.t('app_app_team.alert_validation_error','Validation Error'), i18n.t('app_app_team.alertmsg_first_name_is_required','First name is required'));
      return;
    }
    if (!inviteForm.email.trim()) {
      Alert.alert(i18n.t('app_app_team.alert_validation_error','Validation Error'), i18n.t('app_app_team.alertmsg_email_is_required','Email is required'));
      return;
    }
    if (!inviteForm.mobile.trim()) {
      Alert.alert(i18n.t('app_app_team.alert_validation_error','Validation Error'), i18n.t('app_app_team.alertmsg_mobile_number_is_required','Mobile number is required'));
      return;
    }
    if (!/^[6-9]\d{9}$/.test(inviteForm.mobile.trim())) {
      Alert.alert(i18n.t('app_app_team.alert_validation_error','Validation Error'), i18n.t('app_app_team.alertmsg_please_enter_a_valid_10_digit','Please enter a valid 10-digit Indian mobile number'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteForm.email.trim())) {
      Alert.alert(i18n.t('app_app_team.alert_validation_error','Validation Error'), i18n.t('app_app_team.alertmsg_please_enter_a_valid_email_add','Please enter a valid email address'));
      return;
    }

    try {
      setSubmittingInvite(true);
      const response = await apiClient.post('/partner/team/invite', {
        first_name: inviteForm.first_name.trim(),
        last_name: inviteForm.last_name.trim(),
        email: inviteForm.email.trim(),
        mobile: inviteForm.mobile.trim(),
      });

      if (response.data?.success) {
        setInviteResult(response.data);
        Alert.alert(
          'Invitation Sent!',
          'Team member has been invited successfully. You can share the invite link via WhatsApp.',
          [
            { text: 'OK', onPress: () => {
              setShowAddMemberModal(false);
              setInviteForm({ first_name: '', last_name: '', email: '', mobile: '' });
              setInviteResult(null);
              loadTeamData(true);
            }},
            { text: 'Share WhatsApp', onPress: () => {
              if (response.data?.whatsapp_link) {
                Linking.openURL(response.data.whatsapp_link);
              }
            }},
          ]
        );
      }
    } catch (err: any) {
      Alert.alert(
        'Error',
        err.response?.data?.message || 'Failed to send invitation. Please try again.'
      );
    } finally {
      setSubmittingInvite(false);
    }
  };

  const renderMemberCard = ({ item }: { item: any }) => {
    const name = item.full_name || item.name || 'Team Member';
    const role = item.role || item.designation || 'Member';
    const code = item.employee_code || item.partner_code || item.code || 'N/A';
    const status = item.status || (item.is_active ? 'ACTIVE' : 'INACTIVE');

    return (
      <View style={styles.card}>
        <View style={styles.avatarRow}>
          <View style={styles.avatarBg}>
            <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>
          </View>
          <View style={styles.memberInfo}>
            <Text style={styles.memberName}>{name}</Text>
            <Text style={styles.memberMeta}>Code: {code} • {role}</Text>
          </View>
          <View style={[styles.statusBadge, status === 'ACTIVE' ? styles.statusActive : styles.statusInactive]}>
            <Text style={[styles.statusText, status === 'ACTIVE' ? styles.statusTextActive : styles.statusTextInactive]}>
              {status}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  // ── Team Member view — mirrors website PartnerTeam.jsx isTeamMember branch ──
  if (isTeamMember) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={{ padding: spacing.md }}>
        <View style={styles.tmCard}>
          <View style={styles.tmHeaderRow}>
            <View style={styles.tmIconWrap}>
              <Text style={{ fontSize: 24 }}>⭐</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.tmTitle}>{i18n.t('team.team_member_portal','Team Member Portal')} </Text>
              <Text style={styles.tmSubtitle}>{i18n.t('team.you_are_registered_as_a_team_member','You are registered as a Team Member')} </Text>
            </View>
          </View>

          <View style={styles.tmInfoCard}>
            <Text style={styles.tmInfoTitle}>{i18n.t('team.what_you_can_do','What you can do:')} </Text>
            <Text style={styles.tmInfoLine}>{i18n.t('team.sell_products_directly_and_earn_product_commissi','• Sell products directly and earn product commissions.')} </Text>
            <Text style={styles.tmInfoLine}>
              • Refer new partners and earn <Text style={{ color: '#10B981', fontWeight: '700' }}>{i18n.t('team.500_bonus','₹500 bonus')} </Text> after 3 approvals.
            </Text>
            <Text style={styles.tmInfoLine}>{i18n.t('team.track_applications_and_wallet_earnings_in_real_t','• Track applications and wallet earnings in real time.')} </Text>
          </View>

          <View style={styles.tmUpgradeCard}>
            <Text style={styles.tmUpgradeTitle}>{i18n.t('team.upgrade_to_partner','Upgrade to Partner')} </Text>
            <Text style={styles.tmUpgradeText}>
              Build your own team network, manage downline partners, and earn multi-tier override commissions.
            </Text>
            {upgradeStatus === 'PENDING' ? (
              <View style={styles.tmPendingBox}>
                <Text style={styles.tmPendingText}>{i18n.t('team.upgrade_request_is_under_review_by_super_admin','⏳ Upgrade request is under review by Super Admin.')} </Text>
              </View>
            ) : upgradeStatus === 'APPROVED' ? (
              <View style={styles.tmApprovedBox}>
                <Text style={styles.tmApprovedText}>{i18n.t('team.upgrade_approved_please_refresh_your_session','✅ Upgrade approved! Please refresh your session.')} </Text>
              </View>
            ) : (
              <>
                <TouchableOpacity
                  style={[styles.tmUpgradeBtn, upgradeLoading && { opacity: 0.6 }]}
                  onPress={handleRequestUpgrade}
                  disabled={upgradeLoading}
                  activeOpacity={0.8}
                >
                  {upgradeLoading ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.tmUpgradeBtnText}>{i18n.t('team.request_partner_upgrade','🚀 Request Partner Upgrade')} </Text>
                  )}
                </TouchableOpacity>
                {!!upgradeMsg && <Text style={styles.tmUpgradeMsg}>{upgradeMsg}</Text>}
              </>
            )}
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{i18n.t('team.my_team','My Team')} </Text>
          <Text style={styles.subtitle}>{i18n.t('team.direct_network_team_members','Direct Network & Team Members')} </Text>
        </View>
        {teamMembers.length > 0 && (
          <TouchableOpacity
            style={[styles.addButton, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9', borderWidth: 1, borderColor: colors.border }]}
            onPress={async () => {
              try {
                const headers = ['Member Name', 'Partner Code', 'Mobile', 'Email', 'Status', 'Joined Date'];
                const rows = teamMembers.map((m: any) => [
                  m.full_name || `${m.first_name || ''} ${m.last_name || ''}`.trim() || 'Member',
                  m.partner_code || m.employee_code || 'N/A',
                  m.mobile || m.phone || 'N/A',
                  m.email || 'N/A',
                  m.status || (m.is_active ? 'ACTIVE' : 'INACTIVE'),
                  m.created_at ? new Date(m.created_at).toLocaleDateString('en-IN') : '',
                ]);
                await exportCsvFile(
                  `team_members_${new Date().toISOString().slice(0, 10)}.csv`,
                  buildCsvString(headers, rows),
                  'Export Team Members CSV'
                );
              } catch (e: any) {
                Alert.alert('Export Failed', e?.message || 'Could not export team members');
              }
            }}
          >
            <Icon name="download" size={18} color={colors.primary} />
          </TouchableOpacity>
        )}
        <TouchableOpacity 
          style={styles.addButton}
          onPress={() => setShowAddMemberModal(true)}
        >
          <Icon name="user-plus" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
        <Pills options={TEAM_TABS} selected={tab} onPress={setTab} />
      </View>

      {/* Summary Banner if available */}
      {tab === 'members' && teamSummary ? (
        <View style={styles.summaryBar}>
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>{i18n.t('team.total_members','Total Members')} </Text>
            <Text style={styles.summaryValue}>{teamSummary.total_members || teamMembers.length}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={styles.summaryLabel}>{i18n.t('team.active','Active')} </Text>
            <Text style={[styles.summaryValue, { color: colors.primary }]}>
              {teamSummary.active_members || teamMembers.filter((m: any) => m.is_active || m.status === 'ACTIVE').length}
            </Text>
          </View>
        </View>
      ) : null}

      {tab !== 'members' ? (
        React.createElement(EXTRA_TABS[tab])
      ) : loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : error ? (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : (
        <FlatList
          data={teamMembers}
          keyExtractor={(item, idx) => item.id || String(idx)}
          renderItem={renderMemberCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadTeamData(true)} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Icon name="users" size={32} color="#94A3B8" />
              <Text style={styles.emptyText}>{i18n.t('team.no_team_members_found','No team members found.')} </Text>
              <TouchableOpacity 
                style={styles.emptyButton}
                onPress={() => setShowAddMemberModal(true)}
              >
                <Text style={styles.emptyButtonText}>{i18n.t('team.add_your_first_team_member','Add Your First Team Member')} </Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}

      {/* Add Member Modal */}
      <Modal
        visible={showAddMemberModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowAddMemberModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('team.add_team_member','Add Team Member')} </Text>
              <TouchableOpacity onPress={() => setShowAddMemberModal(false)}>
                <Icon name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody}>
              <Text style={styles.formLabel}>{i18n.t('team.first_name','First Name *')} </Text>
              <TextInput
                style={styles.formInput}
                placeholder={i18n.t('team.enter_first_name','Enter first name')}
                value={inviteForm.first_name}
                onChangeText={(text) => setInviteForm({ ...inviteForm, first_name: text })}
              />

              <Text style={styles.formLabel}>{i18n.t('team.last_name','Last Name')} </Text>
              <TextInput
                style={styles.formInput}
                placeholder={i18n.t('team.enter_last_name_optional','Enter last name (optional)')}
                value={inviteForm.last_name}
                onChangeText={(text) => setInviteForm({ ...inviteForm, last_name: text })}
              />

              <Text style={styles.formLabel}>{i18n.t('team.email','Email *')} </Text>
              <TextInput
                style={styles.formInput}
                placeholder={i18n.t('team.enter_email_address','Enter email address')}
                keyboardType="email-address"
                autoCapitalize="none"
                value={inviteForm.email}
                onChangeText={(text) => setInviteForm({ ...inviteForm, email: text })}
              />

              <Text style={styles.formLabel}>{i18n.t('team.mobile_number','Mobile Number *')} </Text>
              <TextInput
                style={styles.formInput}
                placeholder={i18n.t('team.enter_10_digit_mobile_number','Enter 10-digit mobile number')}
                keyboardType="phone-pad"
                maxLength={10}
                value={inviteForm.mobile}
                onChangeText={(text) => setInviteForm({ ...inviteForm, mobile: text.replace(/\D/g, '') })}
              />

              <View style={styles.infoBox}>
                <Icon name="info" size={16} color={colors.primary} />
                <Text style={styles.infoText}>
                  An invitation with login credentials will be sent to the team member via SMS and email.
                </Text>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton]}
                onPress={() => setShowAddMemberModal(false)}
              >
                <Text style={styles.cancelButtonText}>{i18n.t('team.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.submitButton]}
                onPress={handleAddMember}
                disabled={submittingInvite}
              >
                {submittingInvite ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.submitButtonText}>{i18n.t('team.send_invitation','Send Invitation')} </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  header: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: typography.sizes.lg,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    fontSize: typography.sizes.xs,
    color: '#64748B',
    marginTop: 2,
  },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: spacing.sm,
  },
  summaryBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  summaryCol: {
    marginRight: spacing.xl,
  },
  summaryLabel: {
    fontSize: 11,
    color: '#64748B',
  },
  summaryValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  errorText: {
    fontSize: typography.sizes.sm,
    color: colors.error,
    textAlign: 'center',
  },
  listContent: {
    padding: spacing.md,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarBg: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#EEF2FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.sm,
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#4F46E5',
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    color: colors.text,
  },
  memberMeta: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusActive: {
    backgroundColor: '#D1FAE5',
  },
  statusInactive: {
    backgroundColor: '#F3F4F6',
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  statusTextActive: {
    color: colors.primary,
  },
  statusTextInactive: {
    color: '#4B5563',
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    marginTop: spacing.xs,
    fontSize: typography.sizes.sm,
    color: '#64748B',
  },
  emptyButton: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: 8,
  },
  emptyButtonText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.sm,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  modalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: '700',
    color: colors.text,
  },
  modalBody: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  formInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: typography.sizes.sm,
    color: colors.text,
    marginBottom: spacing.md,
  },
  infoBox: {
    flexDirection: 'row',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: spacing.sm,
  },
  infoText: {
    flex: 1,
    fontSize: 11,
    color: '#1E40AF',
    marginLeft: 8,
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderTopWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  modalButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: '#F1F5F9',
  },
  cancelButtonText: {
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    color: '#64748B',
  },
  submitButton: {
    backgroundColor: colors.primary,
  },
  submitButtonText: {
    fontSize: typography.sizes.sm,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  // Team Member portal styles (website PartnerTeam.jsx isTeamMember view)
  tmCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tmHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 24,
  },
  tmIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.primary + '20',
    borderWidth: 1,
    borderColor: colors.primary + '40',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tmTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.text,
  },
  tmSubtitle: {
    fontSize: 13,
    color: colors.textLight,
    marginTop: 4,
  },
  tmInfoCard: {
    backgroundColor: '#F8FAFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
  },
  tmInfoTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 12,
  },
  tmInfoLine: {
    fontSize: 13,
    color: colors.textLight,
    lineHeight: 22,
  },
  tmUpgradeCard: {
    backgroundColor: '#F0F4FF',
    borderWidth: 1,
    borderColor: colors.primary + '30',
    borderRadius: 16,
    padding: 24,
  },
  tmUpgradeTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 8,
  },
  tmUpgradeText: {
    fontSize: 13,
    color: colors.textLight,
    lineHeight: 22,
    marginBottom: 20,
  },
  tmUpgradeBtn: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 24,
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  tmUpgradeBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  tmUpgradeMsg: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 8,
  },
  tmPendingBox: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#F59E0B15',
    borderWidth: 1,
    borderColor: '#F59E0B40',
  },
  tmPendingText: {
    color: '#F59E0B',
    fontSize: 13,
    fontWeight: '600',
  },
  tmApprovedBox: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#10B98115',
    borderWidth: 1,
    borderColor: '#10B98140',
  },
  tmApprovedText: {
    color: '#10B981',
    fontSize: 13,
    fontWeight: '600',
  },
});
