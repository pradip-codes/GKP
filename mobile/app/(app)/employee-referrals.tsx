import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Share,
  Alert,
  Clipboard,
  Linking,
  TextInput,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import {
  fetchEmployeeProfile,
  fetchEmployeeCreditCards,
  fetchEmployeeReferrals,
  fetchEmployeeReferralMeta,
  createEmployeeReferral,
  assignEmployeeReferralToHr,
  markReferralBonusCredited,
  EmployeeProfileData,
  EmployeeProductLink,
  EmployeeReferralItem,
  EmployeeReferralSummary,
  EmployeeReferralMeta,
} from '../../services/employee.service';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function EmployeeReferralsScreen() {
  useTranslation(); // subscribe to language changes
  const { isDark,  colors  } = useTheme();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const router = useRouter();
  const { user } = useAuth();
  const { type: typeParam } = useLocalSearchParams<{ type?: string }>();
  const role = String((user as any)?.role || '').toUpperCase();
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const isHR = role === 'HR';
  const isAdminOrHr = isSuperAdmin || isHR;

  // Website EmployeeLayout invite modal — EMPLOYEE (careers) or PARTNER register link
  const [inviteType, setInviteType] = useState<'EMPLOYEE' | 'PARTNER'>(
    typeParam === 'partner' ? 'PARTNER' : 'EMPLOYEE'
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [profileData, setProfileData] = useState<EmployeeProfileData | null>(null);
  const [productLinks, setProductLinks] = useState<EmployeeProductLink[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Referral tracking — mirrors website EmployeeReferralManagement
  const [referrals, setReferrals] = useState<EmployeeReferralItem[]>([]);
  const [refSummary, setRefSummary] = useState<EmployeeReferralSummary>({});
  const [refMeta, setRefMeta] = useState<EmployeeReferralMeta>({});
  const [refSearch, setRefSearch] = useState('');
  const [refSearchApplied, setRefSearchApplied] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [refForm, setRefForm] = useState({ candidate_name: '', mobile_number: '', relationship: '', preferred_hr_id: '' });
  const [refSubmitting, setRefSubmitting] = useState(false);
  const [refFormMsg, setRefFormMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);
  const [assignModalReferral, setAssignModalReferral] = useState<EmployeeReferralItem | null>(null);
  const [refPage, setRefPage] = useState(1);
  const [refPageSize, setRefPageSize] = useState<number | 'ALL'>(15);

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      if (isAdminOrHr) {
        await loadReferrals();
        setLoading(false);
        setRefreshing(false);
        return;
      }

      const [profileRes, cardsRes] = await Promise.all([
        fetchEmployeeProfile(),
        fetchEmployeeCreditCards(),
      ]);

      if (profileRes) {
        setProfileData(profileRes);
      }

      setProductLinks(cardsRes || []);
      setLoading(false);
      setRefreshing(false);
    } catch (err: any) {
      setError(err.message || 'Failed to load referral products and links.');
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAdminOrHr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Referral tracking list + meta — separate fetch like the website page
  const loadReferrals = useCallback(async () => {
    try {
      const [refRes, metaRes] = await Promise.all([
        fetchEmployeeReferrals(refSearchApplied || undefined).catch(() => null),
        fetchEmployeeReferralMeta().catch(() => null),
      ]);
      if (refRes?.success) {
        setReferrals(Array.isArray(refRes.data) ? refRes.data : []);
        setRefSummary(refRes.summary || {});
      }
      if (metaRes?.success && metaRes.data) {
        setRefMeta(metaRes.data);
      }
    } catch {
      /* silent — section shows empty state */
    }
  }, [refSearchApplied]);

  useEffect(() => {
    loadReferrals();
  }, [loadReferrals]);

  // Debounced referral search (same 250ms as website)
  useEffect(() => {
    const t = setTimeout(() => setRefSearchApplied(refSearch.trim()), 250);
    return () => clearTimeout(t);
  }, [refSearch]);

  const empCode = refMeta.referralCode || profileData?.employee?.employee_id || (user as any)?.emp_code || (user as any)?.employee_id || (user as any)?.id || 'EMP';

  // Same links as website EmployeeLayout
  const baseUrl = 'https://gharkapaisa.in';
  const careerInviteLink = `${baseUrl}/careers/register?ref=${encodeURIComponent(empCode)}`;
  const partnerInviteLink = `${baseUrl}/partner/register?ref=${encodeURIComponent(empCode)}`;
  const currentInviteLink = inviteType === 'EMPLOYEE' ? careerInviteLink : partnerInviteLink;

  const handleCopyInviteLink = () => {
    Clipboard.setString(currentInviteLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 3000);
  };

  const handleShareInviteWhatsApp = () => {
    const roleTitle = inviteType === 'EMPLOYEE' ? 'Candidate Employee' : 'Partner';
    const text = encodeURIComponent(`Join GharKaPaisa as a ${roleTitle}! Register using my official referral code (${empCode}): ${currentInviteLink}`);
    Linking.openURL(`https://api.whatsapp.com/send?text=${text}`).catch(() => {});
  };

  const handleShareLink = async (item: EmployeeProductLink) => {
    try {
      const shareMessage = `Apply for ${item.product_name} (${item.bank_name || 'Partner Bank'}) via GharKaPaisa!\n\nLink: ${item.referral_url}`;
      await Share.share({
        message: shareMessage,
        url: item.referral_url,
        title: `Share ${item.product_name}`,
      });
    } catch (err: any) {
      console.error('Failed to share link:', err);
    }
  };

  const handleCopyCode = (code: string) => {
    setCopiedId('code');
    Alert.alert('Code Copied', `Employee Referral Code: ${code}`);
    setTimeout(() => setCopiedId(null), 3000);
  };

  const handleCopyLink = (url: string, id: string) => {
    setCopiedId(id);
    Alert.alert('Referral Link Copied', url);
    setTimeout(() => setCopiedId(null), 3000);
  };

  // ── Referral tracking helpers (website EmployeeReferralManagement) ──
  const RELATIONSHIPS = ['Parent', 'Spouse', 'Sibling', 'Relative', 'Friend', 'Former colleague', 'Other'];

  const refStatusColors: Record<string, { bg: string; text: string }> = {
    'Verified': { bg: '#DCFCE7', text: '#166534' },
    'Different employee link': { bg: '#FEE2E2', text: '#991B1B' },
    'Pending': { bg: '#FEF3C7', text: '#92400E' },
    'Not registered': { bg: '#F1F5F9', text: '#475569' },
    'Selected': { bg: '#DBEAFE', text: '#1E40AF' },
    'Interview in progress': { bg: '#FEF3C7', text: '#92400E' },
    'Registered': { bg: '#E0E7FF', text: '#3730A3' },
    'Not selected': { bg: '#FEE2E2', text: '#991B1B' },
    'Awaiting registration': { bg: '#F1F5F9', text: '#475569' },
  };

  const refStatusBadge = (value?: string) => {
    const c = refStatusColors[value || ''] || { bg: '#F1F5F9', text: '#475569' };
    return (
      <View style={[styles.refBadge, { backgroundColor: c.bg }]}>
        <Text style={[styles.refBadgeText, { color: c.text }]}>{value || 'Pending'}</Text>
      </View>
    );
  };

  const bonusStatusText = (status?: string) =>
    status === 'credited' ? 'Manually credited'
    : status === 'eligible' ? 'Eligible — ₹1,000'
    : status === 'waiting_period' ? 'One-month wait'
    : 'Not eligible';

  const handleSubmitReferral = async () => {
    if (!refForm.candidate_name.trim()) {
      Alert.alert(i18n.t('app_app_employee_referrals.alert_required','Required'), i18n.t('app_app_employee_referrals.alertmsg_please_enter_candidate_name','Please enter candidate name'));
      return;
    }
    if (!refForm.mobile_number.trim()) {
      Alert.alert(i18n.t('app_app_employee_referrals.alert_required','Required'), i18n.t('app_app_employee_referrals.alertmsg_please_enter_mobile_number','Please enter mobile number'));
      return;
    }
    setRefSubmitting(true);
    setRefFormMsg(null);
    try {
      const res = await createEmployeeReferral({
        candidate_name: refForm.candidate_name.trim(),
        mobile_number: refForm.mobile_number.trim(),
        relationship: refForm.relationship || undefined,
        preferred_hr_id: refForm.preferred_hr_id && refForm.preferred_hr_id !== 'unassigned' ? refForm.preferred_hr_id : undefined,
      });
      if (!res?.success) throw new Error(res?.message || 'Referral could not be saved.');
      setRefForm({ candidate_name: '', mobile_number: '', relationship: '', preferred_hr_id: '' });
      setShowAddForm(false);
      setRefFormMsg({ type: 'success', text: `${res.data?.candidate_name || 'Referral'} was saved.` });
      loadReferrals();
    } catch (err: any) {
      setRefFormMsg({ type: 'error', text: err?.message || 'Referral could not be saved.' });
    } finally {
      setRefSubmitting(false);
    }
  };

  const handleAssignHr = async (referralId: string, preferredHrId: string) => {
    try {
      setActionId(referralId);
      const res = await assignEmployeeReferralToHr(referralId, preferredHrId);
      if (!res?.success) throw new Error(res?.message || 'Referral could not be assigned.');
      setAssignModalReferral(null);
      await loadReferrals();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Referral could not be assigned.');
    } finally {
      setActionId(null);
    }
  };

  const handleMarkBonusCredited = (referral: EmployeeReferralItem) => {
    Alert.alert(
      'Mark Bonus Credited',
      'Mark this ₹1,000 referral bonus as manually credited? This only records the status; it will not transfer money or create a wallet/payroll transaction.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: async () => {
            try {
              setActionId(referral.id);
              const res = await markReferralBonusCredited(referral.id);
              if (!res?.success) throw new Error(res?.message || 'Bonus status could not be updated.');
              await loadReferrals();
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Bonus status could not be updated.');
            } finally {
              setActionId(null);
            }
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={isAdminOrHr ? colors.primary : colors.primary} />
        <Text style={styles.loadingText}>{i18n.t('employee_referrals.loading_referral_links','Loading Referrals...')} </Text>
      </View>
    );
  }

  if (isAdminOrHr) {
    const totalRefs = referrals.length;
    const effRefSize = refPageSize === 'ALL' ? Math.max(totalRefs, 1) : refPageSize;
    const refTotalPages = Math.max(1, Math.ceil(totalRefs / effRefSize));
    const refSafePage = Math.min(refPage, refTotalPages);
    const pagedReferrals = refPageSize === 'ALL'
      ? referrals
      : referrals.slice((refSafePage - 1) * effRefSize, refSafePage * effRefSize);

    return (
      <View style={styles.container}>
        {/* Super Admin / HR Header */}
        <View style={styles.saHeader}>
          <TouchableOpacity onPress={() => router.back()} style={styles.saBackBtn}>
            <Icon name="chevron-left" size={24} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.saHeaderTitle}>
              {isHR ? 'Referrals Assigned to You' : 'Employee Referrals'}
            </Text>
          </View>
          <TouchableOpacity onPress={() => loadData(true)} style={styles.saRefreshBtn}>
            <Icon name="refresh-cw" size={17} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.contentContainer}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} colors={[colors.primary]} />}
          keyboardShouldPersistTaps="handled"
        >
          {/* 5 Summary KPI Cards (Website Parity, Super Admin Theme) */}
          <View style={styles.saKpiGrid}>
            {[
              { label: 'Total Referrals', value: refSummary.total ?? referrals.length, color: colors.primary },
              { label: 'Link Verified', value: refSummary.verified ?? 0, color: colors.primary },
              { label: 'Interview in Progress', value: refSummary.inPipeline ?? 0, color: '#D97706' },
              { label: 'Bonus Eligible', value: refSummary.bonusEligible ?? 0, color: '#6366F1' },
              { label: 'Manually Credited', value: refSummary.bonusCredited ?? 0, color: colors.primary },
            ].map((s) => (
              <View key={s.label} style={[styles.saKpiCard, isTablet && { width: '18.8%', flexGrow: 1 }]}>
                <Text style={styles.saKpiLabel}>{s.label}</Text>
                <Text style={[styles.saKpiValue, { color: s.color }]}>{s.value}</Text>
              </View>
            ))}
          </View>

          {/* Referral Activity */}
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              {i18n.t('employee_referrals.referral_activity','Referral Activity')}
            </Text>
          </View>

          <View style={[styles.saSearchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Icon name="search" size={16} color={colors.textLight} />
            <TextInput
              style={[styles.saSearchInput, { color: colors.text }]}
              placeholder="Search name, mobile, or employee code..."
              placeholderTextColor={colors.textLight}
              value={refSearch}
              onChangeText={(t) => {
                setRefSearch(t);
                setRefPage(1);
              }}
            />
            {refSearch.length > 0 && (
              <TouchableOpacity onPress={() => { setRefSearch(''); setRefPage(1); }}>
                <Icon name="x" size={15} color={colors.textLight} />
              </TouchableOpacity>
            )}
          </View>

          {pagedReferrals.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Icon name="people" size={28} color={colors.textLight} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>{i18n.t('employee_referrals.no_referrals_found','No referrals found')} </Text>
              <Text style={[styles.emptyDesc, { color: colors.textMid }]}>No employee referral records match your search.</Text>
            </View>
          ) : (
            pagedReferrals.map((r) => (
              <View key={r.id} style={[styles.refItemCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.refItemTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.refItemName, { color: colors.text }]}>{r.candidate_name}</Text>
                    <Text style={[styles.refItemMeta, { color: colors.textMid }]}>
                      {r.mobile_number || '—'}{r.relationship ? ` · ${r.relationship}` : ''}
                    </Text>
                  </View>
                  {refStatusBadge(r.recruitment_status || r.link_status)}
                </View>

                <View style={styles.refItemGrid}>
                  <View style={{ minWidth: '45%' }}>
                    <Text style={styles.refItemLabel}>Referral source</Text>
                    <Text style={[styles.refItemValue, { color: colors.text }]}>{r.referring_employee_name || '—'}</Text>
                    {r.referral_code ? <Text style={[styles.refItemSub, { color: colors.primary, fontWeight: '700' }]}>{r.referral_code}</Text> : null}
                  </View>
                  <View style={{ minWidth: '45%' }}>
                    <Text style={styles.refItemLabel}>Assigned HR</Text>
                    <Text style={[styles.refItemValue, { color: colors.text }]}>{r.preferred_hr_name || 'Other (unassigned)'}</Text>
                  </View>
                  <View style={{ minWidth: '45%' }}>
                    <Text style={styles.refItemLabel}>Link status</Text>
                    {refStatusBadge(r.link_status)}
                  </View>
                  <View style={{ minWidth: '45%' }}>
                    <Text style={styles.refItemLabel}>Bonus status</Text>
                    <Text style={[styles.refItemValue, { color: colors.text }]}>{bonusStatusText(r.bonus_status)}</Text>
                    {r.bonus_status === 'credited' && r.bonus_credited_at ? (
                      <Text style={styles.refItemSub}>{new Date(r.bonus_credited_at).toLocaleDateString('en-IN')}</Text>
                    ) : null}
                  </View>
                </View>

                {/* Super Admin Actions (Website Parity) */}
                {isSuperAdmin && (!r.preferred_hr_id || r.bonus_status === 'eligible') && (
                  <View style={styles.saActionRow}>
                    {!r.preferred_hr_id && (
                      <TouchableOpacity
                        style={styles.saAssignBtn}
                        disabled={actionId === r.id}
                        onPress={() => setAssignModalReferral(r)}
                      >
                        <Icon name="user-plus" size={13} color={colors.primary} />
                        <Text style={styles.saAssignBtnText}>Assign to HR</Text>
                      </TouchableOpacity>
                    )}
                    {r.bonus_status === 'eligible' && (
                      <TouchableOpacity
                        style={styles.saCreditBtn}
                        disabled={actionId === r.id}
                        onPress={() => handleMarkBonusCredited(r)}
                      >
                        {actionId === r.id ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Icon name="check-circle" size={13} color="#FFFFFF" />
                            <Text style={styles.saCreditBtnText}>Mark Credited (₹1,000)</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            ))
          )}

          {/* Pagination */}
          {totalRefs > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, flexWrap: 'wrap', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                {([10, 15, 25, 50, 'ALL'] as const).map((n) => (
                  <TouchableOpacity
                    key={String(n)}
                    onPress={() => { setRefPageSize(n); setRefPage(1); }}
                    style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: refPageSize === n ? colors.primary : (isDark ? colors.bg : '#E2E8F0') }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: refPageSize === n ? '#fff' : colors.text }}>{n === 'ALL' ? 'All' : n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>Page {refSafePage} of {refTotalPages} • {totalRefs} records</Text>
              {refPageSize !== 'ALL' && refTotalPages > 1 && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    disabled={refSafePage <= 1}
                    onPress={() => setRefPage((p) => Math.max(1, p - 1))}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: refSafePage <= 1 ? (isDark ? colors.bg : '#E2E8F0') : colors.primary }}
                  >
                    <Text style={{ color: refSafePage <= 1 ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Previous</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={refSafePage >= refTotalPages}
                    onPress={() => setRefPage((p) => Math.min(refTotalPages, p + 1))}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: refSafePage >= refTotalPages ? (isDark ? colors.bg : '#E2E8F0') : colors.primary }}
                  >
                    <Text style={{ color: refSafePage >= refTotalPages ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          <Text style={styles.refFootnote}>
            Bonus eligibility is based on verified referral attribution, employee selection, and one month from the recorded joining date. Marking credited is tracking only; no payment is made here.
          </Text>
        </ScrollView>

        {/* Assign to HR Modal */}
        <Modal visible={!!assignModalReferral} transparent animationType="fade" onRequestClose={() => setAssignModalReferral(null)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Assign Referral to HR</Text>
              <Text style={[styles.modalSub, { color: colors.textMid }]}>
                Select an HR representative for {assignModalReferral?.candidate_name}.
              </Text>
              <ScrollView style={{ maxHeight: 280 }}>
                {!(refMeta.hrOptions || []).length ? (
                  <Text style={{ color: colors.textMid, fontSize: 13, paddingVertical: 12 }}>No active HR accounts available.</Text>
                ) : (
                  (refMeta.hrOptions || []).map((hr) => (
                    <TouchableOpacity
                      key={hr.id}
                      style={[styles.hrOptionBtn, { borderColor: colors.border, backgroundColor: colors.bg }]}
                      disabled={actionId === assignModalReferral?.id}
                      onPress={() => assignModalReferral && handleAssignHr(assignModalReferral.id, hr.id)}
                    >
                      <Icon name="user-check" size={16} color={colors.primary} />
                      <Text style={[styles.hrOptionText, { color: colors.text }]}>{hr.full_name}</Text>
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
              <TouchableOpacity
                style={[styles.modalCloseBtn, { borderColor: colors.border }]}
                onPress={() => setAssignModalReferral(null)}
              >
                <Text style={[styles.modalCloseText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  const totalApps = profileData?.total_applications || profileData?.employee?.total_applications || 0;
  const approvedApps = profileData?.approved_applications || profileData?.employee?.approved_applications || 0;
  const totalLeads = profileData?.leads_count || profileData?.employee?.leads_count || 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} colors={[colors.primary]} />
      }
    >
      {/* Header Card */}
      <View style={styles.headerCard}>
        <View style={styles.headerLeft}>
          <Text style={styles.headerSubtitle}>{i18n.t('employee_referrals.product_referral_hub','PRODUCT REFERRAL HUB')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('employee_referrals.employee_referrals','Employee Referrals')} </Text>
          <Text style={styles.designationText}>
            Code: {empCode}
          </Text>
        </View>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Icon name="arrow-left" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {error ? (
        <View style={styles.errorCard}>
          <Icon name="alert-circle" size={18} color="#EF4444" />
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={() => loadData()}>
            <Text style={styles.retryText}>{i18n.t('employee_referrals.retry','Retry')} </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Invite card — mirrors website EmployeeLayout invite modal */}
      <View style={styles.inviteCard}>
        <View style={styles.inviteToggleRow}>
          <TouchableOpacity
            style={[styles.inviteToggleBtn, inviteType === 'EMPLOYEE' && styles.inviteToggleEmployee]}
            onPress={() => setInviteType('EMPLOYEE')}
          >
            <Text style={[styles.inviteToggleText, inviteType === 'EMPLOYEE' && { color: '#FFFFFF' }]}>{i18n.t('employee_referrals.invite_employee','Invite Employee')} </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.inviteToggleBtn, inviteType === 'PARTNER' && styles.inviteTogglePartner]}
            onPress={() => setInviteType('PARTNER')}
          >
            <Text style={[styles.inviteToggleText, inviteType === 'PARTNER' && { color: '#FFFFFF' }]}>{i18n.t('employee_referrals.invite_partner','Invite Partner')} </Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.inviteTitle}>
          {inviteType === 'EMPLOYEE' ? 'Invite Candidate / Employee' : 'Invite Partner / DSA'}
        </Text>
        <Text style={styles.inviteDesc}>
          {inviteType === 'EMPLOYEE'
            ? 'Share this link to register new candidate employees. Your referral ID will be tracked automatically upon registration.'
            : 'Share this link to onboard new financial partners/DSAs under your referral network.'}
        </Text>

        <View style={styles.inviteRefBadge}>
          <Text style={styles.inviteRefLabel}>{i18n.t('employee_referrals.your_official_referral_id','Your Official Referral ID:')} </Text>
          <Text style={styles.inviteRefValue}>{empCode || 'GKP-EMP'}</Text>
        </View>

        <Text style={styles.inviteLinkLabel}>
          {inviteType === 'EMPLOYEE' ? 'Careers Register Form Link:' : 'Partner Register Form Link:'}
        </Text>
        <View style={styles.inviteLinkRow}>
          <View style={styles.inviteLinkBox}>
            <Text style={styles.inviteLinkText} numberOfLines={1}>{currentInviteLink}</Text>
          </View>
          <TouchableOpacity style={styles.inviteCopyBtn} onPress={handleCopyInviteLink}>
            <Icon name={copiedLink ? 'check' : 'copy'} size={14} color="#FFFFFF" />
            <Text style={styles.inviteCopyText}>{copiedLink ? 'Copied' : 'Copy'}</Text>
          </TouchableOpacity>
        </View>
        {copiedLink && <Text style={styles.inviteCopiedMsg}>{i18n.t('employee_referrals.copied_to_clipboard','✓ Copied to Clipboard!')} </Text>}

        <View style={styles.inviteShareRow}>
          <TouchableOpacity style={styles.inviteWaBtn} onPress={handleShareInviteWhatsApp}>
            <Text style={styles.inviteWaText}>{i18n.t('employee_referrals.whatsapp','WhatsApp')} </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.inviteShareBtn}
            onPress={() => Share.share({ message: `Join GharKaPaisa as a ${inviteType === 'EMPLOYEE' ? 'Candidate Employee' : 'Partner'}! Register using my official referral code (${empCode}): ${currentInviteLink}` }).catch(() => {})}
          >
            <Text style={styles.inviteShareText}>{i18n.t('employee_referrals.more','More')} </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Referral stats — same 5 cards as website EmployeeReferralManagement */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.refStatsScroll} contentContainerStyle={{ gap: 8 }}>
        {[
          { label: 'Total referrals', value: refSummary.total ?? referrals.length },
          { label: 'Link verified', value: refSummary.verified ?? 0 },
          { label: 'Interview in progress', value: refSummary.inPipeline ?? 0 },
          { label: 'Bonus eligible', value: refSummary.bonusEligible ?? 0 },
          { label: 'Manually credited', value: refSummary.bonusCredited ?? 0 },
        ].map((s) => (
          <View key={s.label} style={[styles.refStatCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={styles.refStatLabel}>{s.label}</Text>
            <Text style={styles.refStatValue}>{s.value}</Text>
          </View>
        ))}
      </ScrollView>

      {/* Add referral form — same fields as website */}
      <View style={[styles.refCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <TouchableOpacity style={styles.refAddHeader} onPress={() => setShowAddForm((v) => !v)}>
          <Icon name="person-add" size={16} color={colors.primary} />
          <Text style={[styles.refAddTitle, { color: colors.text }]}>{i18n.t('employee_referrals.add_referral_manually','Add Referral Manually')} </Text>
          <Icon name={showAddForm ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textLight} />
        </TouchableOpacity>

        {showAddForm && (
          <View style={{ marginTop: 10 }}>
            <Text style={styles.refInputLabel}>{i18n.t('employee_referrals.candidate_name','Candidate Name *')} </Text>
            <TextInput
              style={[styles.refInput, { borderColor: colors.border, color: colors.text }]}
              placeholder={i18n.t('employee_referrals.full_name','Full name')}
              placeholderTextColor={colors.textLight}
              value={refForm.candidate_name}
              onChangeText={(t) => setRefForm({ ...refForm, candidate_name: t })}
            />
            <Text style={styles.refInputLabel}>{i18n.t('employee_referrals.mobile_number','Mobile Number *')} </Text>
            <TextInput
              style={[styles.refInput, { borderColor: colors.border, color: colors.text }]}
              placeholder={i18n.t('employee_referrals.10_digit_mobile','10-digit mobile')}
              placeholderTextColor={colors.textLight}
              keyboardType="phone-pad"
              maxLength={10}
              value={refForm.mobile_number}
              onChangeText={(t) => setRefForm({ ...refForm, mobile_number: t.replace(/\D/g, '') })}
            />
            <Text style={styles.refInputLabel}>{i18n.t('employee_referrals.relationship','Relationship')} </Text>
            <View style={styles.refChipRow}>
              {RELATIONSHIPS.map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.refChip, refForm.relationship === r && styles.refChipActive]}
                  onPress={() => setRefForm({ ...refForm, relationship: refForm.relationship === r ? '' : r })}
                >
                  <Text style={[styles.refChipText, refForm.relationship === r && styles.refChipTextActive]}>{r}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.refInputLabel}>{i18n.t('employee_referrals.preferred_hr_representative','Preferred HR Representative')} </Text>
            <View style={styles.refChipRow}>
              <TouchableOpacity
                style={[styles.refChip, !refForm.preferred_hr_id && styles.refChipActive]}
                onPress={() => setRefForm({ ...refForm, preferred_hr_id: '' })}
              >
                <Text style={[styles.refChipText, !refForm.preferred_hr_id && styles.refChipTextActive]}>{i18n.t('employee_referrals.unassigned','Unassigned')} </Text>
              </TouchableOpacity>
              {(refMeta.hrOptions || []).map((hr) => (
                <TouchableOpacity
                  key={hr.id}
                  style={[styles.refChip, refForm.preferred_hr_id === hr.id && styles.refChipActive]}
                  onPress={() => setRefForm({ ...refForm, preferred_hr_id: hr.id })}
                >
                  <Text style={[styles.refChipText, refForm.preferred_hr_id === hr.id && styles.refChipTextActive]}>{hr.full_name}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {refFormMsg && (
              <Text style={{ color: refFormMsg.type === 'success' ? '#15803D' : '#B91C1C', fontSize: 12, marginTop: 8 }}>{refFormMsg.text}</Text>
            )}

            <TouchableOpacity
              style={[styles.refSubmitBtn, refSubmitting && { opacity: 0.6 }]}
              onPress={handleSubmitReferral}
              disabled={refSubmitting}
            >
              {refSubmitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.refSubmitText}>{i18n.t('employee_referrals.save_referral','Save Referral')} </Text>}
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Referral activity — same data as website table, card layout */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{i18n.t('employee_referrals.referral_activity','Referral Activity')} </Text>
      </View>
      <TextInput
        style={[styles.refSearch, { borderColor: colors.border, color: colors.text }]}
        placeholder={i18n.t('employee_referrals.search_candidate_mobile_code','Search candidate, mobile, code...')}
        placeholderTextColor={colors.textLight}
        value={refSearch}
        onChangeText={setRefSearch}
      />

      {referrals.length === 0 ? (
        <View style={styles.emptyCard}>
          <Icon name="people" size={28} color={colors.textLight} />
          <Text style={styles.emptyTitle}>{i18n.t('employee_referrals.no_referrals_found','No referrals found')} </Text>
          <Text style={styles.emptyDesc}>{i18n.t('employee_referrals.candidates_you_refer_will_appear_here_with_their','Candidates you refer will appear here with their registration and bonus status.')} </Text>
        </View>
      ) : (
        referrals.map((r) => (
          <View key={r.id} style={[styles.refItemCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.refItemTop}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.refItemName, { color: colors.text }]}>{r.candidate_name}</Text>
                <Text style={[styles.refItemMeta, { color: colors.textMid }]}>
                  {r.mobile_number || '—'}{r.relationship ? ` · ${r.relationship}` : ''}
                </Text>
              </View>
              {refStatusBadge(r.recruitment_status || r.link_status)}
            </View>
            <View style={styles.refItemGrid}>
              <View>
                <Text style={styles.refItemLabel}>{i18n.t('employee_referrals.referral_source','Referral source')} </Text>
                <Text style={styles.refItemValue}>{r.referring_employee_name || '—'}</Text>
                {r.referral_code ? <Text style={styles.refItemSub}>{r.referral_code}</Text> : null}
              </View>
              <View>
                <Text style={styles.refItemLabel}>{i18n.t('employee_referrals.assigned_hr','Assigned HR')} </Text>
                <Text style={styles.refItemValue}>{r.preferred_hr_name || 'Other (unassigned)'}</Text>
              </View>
              <View>
                <Text style={styles.refItemLabel}>{i18n.t('employee_referrals.link_status','Link status')} </Text>
                {refStatusBadge(r.link_status)}
              </View>
              <View>
                <Text style={styles.refItemLabel}>{i18n.t('employee_referrals.bonus_status','Bonus status')} </Text>
                <Text style={styles.refItemValue}>{bonusStatusText(r.bonus_status)}</Text>
                {r.bonus_status === 'credited' && r.bonus_credited_at ? (
                  <Text style={styles.refItemSub}>{new Date(r.bonus_credited_at).toLocaleDateString('en-IN')}</Text>
                ) : null}
              </View>
            </View>
          </View>
        ))
      )}
      <Text style={styles.refFootnote}>
        Bonus eligibility is based on verified referral attribution, employee selection, and one month from the recorded joining date. Marking credited is tracking only; no payment is made here.
      </Text>

      {/* Employee Code Card - Website Style */}
      <View style={styles.codeCard}>
        <View style={styles.codeIconBg}>
          <Icon name="gift" size={24} color={colors.primary} />
        </View>
        <View style={styles.codeLeft}>
          <Text style={styles.codeLabel}>{i18n.t('employee_referrals.my_unique_employee_referral_code','My Unique Employee Referral Code')} </Text>
          <Text style={styles.codeValue}>{empCode}</Text>
        </View>
        <TouchableOpacity
          style={[styles.copyCodeButton, copiedId === 'code' && styles.copiedButton]}
          onPress={() => handleCopyCode(empCode)}
        >
          <Icon name={copiedId === 'code' ? 'check' : 'copy'} size={14} color="#FFFFFF" />
          <Text style={styles.copyCodeText}>{copiedId === 'code' ? 'Copied' : 'Copy Code'}</Text>
        </TouchableOpacity>
      </View>

      {/* Referral Performance KPIs - Website Style */}
      <Text style={styles.sectionTitle}>{i18n.t('employee_referrals.referral_tracking','Referral Tracking')} </Text>
      <View style={styles.statsRow}>
        <TouchableOpacity style={styles.statItem} onPress={() => router.push('/(app)/leads')}>
          <View style={[styles.iconCircle, { backgroundColor: '#EEF2FF' }]}>
            <Icon name="users" size={18} color="#4F46E5" />
          </View>
          <Text style={styles.statValue}>{totalLeads}</Text>
          <Text style={styles.statLabel}>{i18n.t('employee_referrals.punched_leads','Punched Leads')} </Text>
          <Text style={styles.statSublabel}>{i18n.t('employee_referrals.this_month','This Month')} </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.statItem} onPress={() => router.push('/(app)/applications')}>
          <View style={[styles.iconCircle, { backgroundColor: '#ECFDF5' }]}>
            <Icon name="file-text" size={18} color="#10B981" />
          </View>
          <Text style={[styles.statValue, { color: colors.primary }]}>{totalApps}</Text>
          <Text style={styles.statLabel}>{i18n.t('employee_referrals.applications','Applications')} </Text>
          <Text style={styles.statSublabel}>{i18n.t('employee_referrals.this_month','This Month')} </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.statItem} onPress={() => router.push('/(app)/applications')}>
          <View style={[styles.iconCircle, { backgroundColor: '#DCFCE7' }]}>
            <Icon name="check-circle" size={18} color={colors.primary} />
          </View>
          <Text style={[styles.statValue, { color: colors.primary }]}>{approvedApps}</Text>
          <Text style={styles.statLabel}>{i18n.t('employee_referrals.approved_cards','Approved Cards')} </Text>
          <Text style={styles.statSublabel}>{i18n.t('employee_referrals.this_month','This Month')} </Text>
        </TouchableOpacity>
      </View>

      {/* Product Referral Links List */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Product Referral Links ({productLinks.length})</Text>
      </View>

      {productLinks.length === 0 ? (
        <View style={styles.emptyCard}>
          <View style={[styles.iconCircle, { backgroundColor: colors.bg, width: 60, height: 60, borderRadius: 30 }]}>
            <Icon name="link-2" size={28} color={colors.textLight} />
          </View>
          <Text style={styles.emptyTitle}>{i18n.t('employee_referrals.no_product_links_available','No Product Links Available')} </Text>
          <Text style={styles.emptyDesc}>{i18n.t('employee_referrals.active_credit_card_loan_referral_links_will_appe','Active credit card & loan referral links will appear here once assigned.')} </Text>
        </View>
      ) : (
        productLinks.map((item) => (
          <View key={item.product_id} style={styles.productCard}>
            <View style={styles.productTop}>
              <View style={[styles.iconCircle, { backgroundColor: colors.primarySoft, width: 44, height: 44, borderRadius: 8 }]}>
                <Icon name="credit-card" size={22} color={colors.primary} />
              </View>
              <View style={styles.productMeta}>
                <Text style={styles.productName}>{item.product_name}</Text>
                <Text style={styles.bankName}>{item.bank_name || 'Partner Bank'}</Text>
              </View>
              {item.employee_incentive ? (
                <View style={styles.incentiveBadge}>
                  <Text style={styles.incentiveBadgeText}>+₹{item.employee_incentive}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.urlBox}>
              <Text style={styles.urlText} numberOfLines={1} ellipsizeMode="middle">
                {item.referral_url}
              </Text>
            </View>

            <View style={styles.cardActions}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.copyBtn]}
                onPress={() => handleCopyLink(item.referral_url, item.product_id)}
              >
                <Icon name={copiedId === item.product_id ? 'check' : 'copy'} size={14} color={colors.primary} />
                <Text style={styles.copyBtnText}>
                  {copiedId === item.product_id ? 'Copied' : 'Copy Link'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, styles.shareBtn]}
                onPress={() => handleShareLink(item)}
              >
                <Icon name="share-2" size={14} color="#FFFFFF" />
                <Text style={styles.shareBtnText}>{i18n.t('employee_referrals.share','Share')} </Text>
              </TouchableOpacity>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  contentContainer: {
    padding: spacing.md,
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  saHeader: {
    backgroundColor: colors.card,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  saBackBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  saHeaderTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.text,
  },
  saRefreshBtn: {
    padding: 7,
    borderRadius: 8,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  saKpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.md,
  },
  saKpiCard: {
    width: '48.5%',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
  },
  saKpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textLight,
  },
  saKpiValue: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 4,
  },
  saSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: spacing.sm,
    gap: 8,
  },
  saSearchInput: {
    flex: 1,
    fontSize: 13,
    padding: 0,
  },
  saActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  saAssignBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: `${colors.primary}15`,
  },
  saAssignBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  saCreditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.primary,
  },
  saCreditBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    borderRadius: 8,
    borderWidth: 1,
    padding: spacing.md,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  modalSub: {
    fontSize: 12,
    marginTop: 4,
    marginBottom: spacing.sm,
  },
  hrOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 8,
  },
  hrOptionText: {
    fontSize: 14,
    fontWeight: '700',
  },
  modalCloseBtn: {
    marginTop: 6,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  modalCloseText: {
    fontSize: 13,
    fontWeight: '700',
  },
  loadingText: {
    marginTop: spacing.sm,
    fontSize: typography.sizes.sm,
    color: colors.textLight,
  },
  headerCard: {
    backgroundColor: colors.navyMid,
    borderRadius: 8,
    padding: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  headerLeft: {
    flex: 1,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '700',
    color: '#A7F3D0',
    letterSpacing: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: 2,
  },
  designationText: {
    fontSize: 12,
    color: '#D1FAE5',
    marginTop: 2,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    padding: spacing.sm,
    borderRadius: 8,
    marginBottom: spacing.md,
  },
  errorText: {
    fontSize: 12,
    color: '#EF4444',
    marginLeft: 8,
    flex: 1,
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.xs,
    marginTop: spacing.xs,
  },
  sectionHeader: {
    marginTop: spacing.sm,
  },
  codeCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  codeIconBg: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: colors.primarySoft,
    justifyContent: 'center',
    alignItems: 'center',
  },
  codeLeft: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  codeLabel: {
    fontSize: 11,
    color: colors.textLight,
    fontWeight: '500',
  },
  codeValue: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primary,
    marginTop: 2,
    letterSpacing: 1,
  },
  copyCodeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  copiedButton: {
    backgroundColor: colors.primaryDark,
  },
  copyCodeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  statItem: {
    alignItems: 'center',
    flex: 1,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statValue: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
    marginTop: 4,
  },
  statLabel: {
    fontSize: 11,
    color: colors.text,
    marginTop: 2,
  },
  statSublabel: {
    fontSize: 9.5,
    color: colors.textLight,
    marginTop: 2,
  },
  emptyCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.lg,
    alignItems: 'center',
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textLight,
    marginTop: spacing.sm,
  },
  emptyDesc: {
    fontSize: 12,
    color: colors.textLight,
    textAlign: 'center',
    marginTop: 4,
  },
  productCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  productTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  productMeta: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  productName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  bankName: {
    fontSize: 11,
    color: colors.textLight,
  },
  incentiveBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  incentiveBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
  },
  urlBox: {
    backgroundColor: colors.bg,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: spacing.sm,
  },
  urlText: {
    fontSize: 11,
    color: colors.textLight,
    fontFamily: 'monospace',
  },
  cardActions: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  copyBtn: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: `${colors.primary}40`,
  },
  copyBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  shareBtn: {
    backgroundColor: colors.primary,
  },
  shareBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  // Invite card — website EmployeeLayout invite modal styles
  inviteCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  inviteToggleRow: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderRadius: 8,
    padding: 4,
    marginBottom: spacing.md,
  },
  inviteToggleBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  inviteToggleEmployee: {
    backgroundColor: colors.primary,
  },
  inviteTogglePartner: {
    backgroundColor: '#F59E0B',
  },
  inviteToggleText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textLight,
  },
  inviteTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.text,
    marginBottom: 4,
  },
  inviteDesc: {
    fontSize: 12,
    color: colors.textLight,
    lineHeight: 18,
    marginBottom: spacing.md,
  },
  inviteRefBadge: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: `${colors.primary}40`,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    marginBottom: spacing.md,
  },
  inviteRefLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textLight,
  },
  inviteRefValue: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.primary,
  },
  inviteLinkLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 6,
  },
  inviteLinkRow: {
    flexDirection: 'row',
    gap: 8,
  },
  inviteLinkBox: {
    flex: 1,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    justifyContent: 'center',
  },
  inviteLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  inviteCopyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  inviteCopyText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  inviteCopiedMsg: {
    fontSize: 12,
    fontWeight: '800',
    color: '#10B981',
    marginTop: 6,
  },
  inviteShareRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: spacing.md,
  },
  inviteWaBtn: {
    flex: 1,
    backgroundColor: '#25D366',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  inviteWaText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  inviteShareBtn: {
    flex: 1,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  inviteShareText: {
    color: colors.textLight,
    fontSize: 14,
    fontWeight: '800',
  },
  // ── Referral tracking (website EmployeeReferralManagement) ──
  refStatsScroll: { flexGrow: 0, marginBottom: spacing.sm },
  refStatCard: {
    minWidth: 130,
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  refStatLabel: { fontSize: 10.5, fontWeight: '700', color: colors.textLight, textTransform: 'uppercase', letterSpacing: 0.4 },
  refStatValue: { fontSize: 22, fontWeight: '900', color: colors.text, marginTop: 6 },
  refCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    marginBottom: spacing.sm,
  },
  refAddHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  refAddTitle: { flex: 1, fontSize: 14, fontWeight: '800' },
  refInputLabel: { fontSize: 11.5, fontWeight: '700', color: colors.textLight, marginTop: 10, marginBottom: 4 },
  refInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    backgroundColor: colors.bg,
  },
  refChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  refChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  refChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  refChipText: { fontSize: 11.5, fontWeight: '700', color: colors.textLight },
  refChipTextActive: { color: '#FFFFFF' },
  refSubmitBtn: {
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  refSubmitText: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  refSearch: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    backgroundColor: colors.card,
    marginBottom: spacing.sm,
  },
  refBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  refBadgeText: { fontSize: 10, fontWeight: '800' },
  refItemCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  refItemTop: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  refItemName: { fontSize: 14, fontWeight: '800' },
  refItemMeta: { fontSize: 11.5, marginTop: 2 },
  refItemGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  refItemLabel: { fontSize: 9.5, fontWeight: '700', color: colors.textLight, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 3 },
  refItemValue: { fontSize: 12, fontWeight: '700', color: colors.text },
  refItemSub: { fontSize: 10.5, color: colors.textLight, marginTop: 2 },
  refFootnote: { fontSize: 10.5, color: colors.textLight, lineHeight: 15, marginTop: 4, marginBottom: spacing.sm },
});
