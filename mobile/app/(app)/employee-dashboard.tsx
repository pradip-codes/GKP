import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { StatusBadge } from '../../components/StatusBadge';
import { Icon } from '../../components/Icon';
import {
  fetchEmployeeProfile,
  fetchEmployeeApplications,
  fetchEmployeeVerificationStatus,
  fetchEmployeeOnboardingStatus,
  EmployeeProfileData,
  EmployeeApplicationItem,
  VerificationStatus,
  OnboardingChecklist,
} from '../../services/employee.service';
import { getTodayAttendance, AttendanceRecord } from '../../services/attendance.service';
import apiClient from '../../services/api';
import PerformanceSummary from '../../components/PerformanceSummary';
import ContestAnnouncementModal from '../../components/ContestAnnouncementModal';
import i18n from '../../i18n';
import { RechargeTravel } from '../../components/RechargeTravel';
import { useTranslation } from 'react-i18next';

// ── Monthly performance helpers — ported from website EmployeeDashboardRedesigned ──
const PERFORMANCE_PRODUCTS = [
  { key: 'credit_cards', label: 'Credit Cards' },
  { key: 'loan_on_credit_card', label: 'Loan on Credit Cards' },
  { key: 'loans', label: 'Loans' },
  { key: 'smart_emi', label: 'Smart EMI on Credit Cards' },
  { key: 'insurance', label: 'Insurance' },
];
const PERFORMANCE_PROCESSES = [
  { key: 'lead_punching', label: 'Lead Punching' },
  { key: 'linked_share', label: 'Linked Share' },
  { key: 'direct_bank', label: 'Direct Bank' },
];

const normalizePerformanceValue = (value: any) =>
  String(value || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

const getApplicationPerformanceStatus = (application: any): 'approved' | 'pending' | 'rejected' | null => {
  const status = normalizePerformanceValue(application.status);
  const finalStatus = normalizePerformanceValue(application.final_status);
  const declinedStatuses = ['declined', 'decline', 'rejected', 'technical error'];
  const approvedStatuses = [
    'approved', 'sanctioned', 'super admin approved', 'disbursed',
    'commission received', 'commission released', 'released', 'credited', 'paid',
  ];
  if (declinedStatuses.some((v) => status.includes(v) || finalStatus.includes(v))) return 'rejected';
  if (status.includes('cancel')) return null;
  if (approvedStatuses.includes(status) || approvedStatuses.some((v) => finalStatus.includes(v))) return 'approved';
  const pendingStatuses = [
    'lead created', 'new', 'draft', 'initiated', 'link sent', 'confirmed',
    'link pending', 'details submitted', 'submitted', 'bank form submitted',
    'operational verified', 'under review', 'verification', 'in process',
    'in progress', 'bank verification', 'vkyc completed', 'applied',
  ];
  if (
    status.includes('pending') ||
    finalStatus.includes('pending') ||
    pendingStatuses.includes(status) ||
    pendingStatuses.includes(finalStatus)
  ) return 'pending';
  return null;
};

const getApplicationPerformanceProduct = (application: any): string | null => {
  const category = normalizePerformanceValue(application.category);
  const subCategory = normalizePerformanceValue(application.sub_category);
  const productName = normalizePerformanceValue(application.product_name);
  const productText = `${category} ${subCategory} ${productName}`;
  if (productText.includes('insurance')) return 'insurance';
  if (
    subCategory === 'eoc' ||
    category === 'smart emi' ||
    productText.includes('smart emi') ||
    productText.includes('emi on credit card')
  ) return 'smart_emi';
  if (
    ['loc', 'loan on card', 'loan on credit card'].includes(subCategory) ||
    productText.includes('loan on card') ||
    productText.includes('loan on credit card') ||
    (category === 'loc eoc' &&
      ['loan', 'insta loan', 'instant loan', 'jumbo loan', 'encash', 'dial a draft']
        .some((v) => productName.includes(v)))
  ) return 'loan_on_credit_card';
  if (category === 'loc eoc' || category === 'loc' || category === 'eoc') return null;
  if (category.includes('loan') || subCategory.includes('loan') || productName.includes('loan')) return 'loans';
  if (
    category.includes('credit card') ||
    ['creditcard', 'cards', 'card', 'co branded card', 'fd card'].includes(category) ||
    subCategory.includes('credit card') ||
    productName.includes('credit card')
  ) return 'credit_cards';
  return null;
};

const getApplicationPerformanceProcess = (application: any): string | null => {
  const process = normalizePerformanceValue(application.process_type || application.process_by);
  if (process.includes('direct bank') || process === 'direct') return 'direct_bank';
  if (process.includes('share') || process.includes('link')) return 'linked_share';
  if (process.includes('lead') || process.includes('punch')) return 'lead_punching';
  return null;
};

const getPerformanceStageStatus = (value: any): 'pending' | 'approved' | null => {
  const status = normalizePerformanceValue(value);
  if (!status) return null;
  if (status.includes('not approved') || status.includes('not verified')) return 'pending';
  if (status.includes('rejected') || status.includes('declined')) return null;
  if (status.includes('approved') || status.includes('verified') || status.includes('completed') || status.includes('success')) return 'approved';
  if (status.includes('pending') || status.includes('review') || status.includes('progress') || status.includes('submitted')) return 'pending';
  return null;
};

// HR Department modules — same 5 modules as the website dashboard
const HR_MODULES = [
  { id: 'incentive', title: 'My Incentive', desc: 'Earnings, contests, bonus ledger & commission payouts', icon: 'gift', color: '#EC4899', bg: '#FCE7F3', route: '/(app)/employee-incentives' },
  { id: 'salary', title: 'My Salary', desc: 'Monthly salary structure, base pay, earnings & deductions', icon: 'cash', color: '#059669', bg: '#E8F7EF', route: '/(app)/employee-payroll?tab=salary' },
  { id: 'payslip', title: 'Payslip', desc: 'Download, print & view official monthly salary payslips', icon: 'receipt', color: '#047857', bg: '#EAF2FF', route: '/(app)/employee-payroll?tab=payslips' },
  { id: 'document', title: 'Document', desc: 'Payroll documents, PF statements, tax Form-16 & HR certificates', icon: 'folder', color: '#8B5CF6', bg: '#F1EBFF', route: '/(app)/employee-payroll?tab=documents' },
  { id: 'report', title: 'Report', desc: 'Sales performance reports, card sales & operational insights', icon: 'stats-chart', color: '#F59E0B', bg: '#FFF1DF', route: '/(app)/employee-sales-report' },
];

export default function EmployeeDashboardScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const isTablet = screenWidth >= 768;
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { user, reloadUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [profileData, setProfileData] = useState<EmployeeProfileData | null>(null);
  const [applications, setApplications] = useState<EmployeeApplicationItem[]>([]);
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus | null>(null);
  const [, setOnboardingChecklist] = useState<OnboardingChecklist | null>(null);
  const [todayAttendance, setTodayAttendance] = useState<AttendanceRecord | null>(null);

  // Banner carousel — API banners (/banners?page=offer) with static fallback, like the website
  const [apiBanners, setApiBanners] = useState<any[]>([]);
  const [currentBannerIndex, setCurrentBannerIndex] = useState(0);

  // Monthly Performance — mirrors website EmployeeDashboardRedesigned
  const now = new Date();
  const [performanceMonth, setPerformanceMonth] = useState(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  );
  const [monthlyApps, setMonthlyApps] = useState<any[]>([]);
  const [monthlyPerfLoading, setMonthlyPerfLoading] = useState(true);
  const [monthlyPerfError, setMonthlyPerfError] = useState(false);
  const [hrOpen, setHrOpen] = useState(false);

  const STATIC_BANNERS = [
    { id: 1, title: 'Credit Card Bonus', subtitle: 'Earn up to ₹3,500 per card', color: '#0F766E' },
    { id: 2, title: 'Loan Contest', subtitle: 'Top performers win rewards', color: '#7C3AED' },
    { id: 3, title: 'Smart EMI', subtitle: 'Convert spends to EMIs', color: colors.primary },
  ];
  const banners = apiBanners.length > 0
    ? apiBanners.map((b: any, i: number) => ({
        id: b.id ?? i,
        title: b.title || b.name || 'Offer',
        subtitle: b.subtitle || b.description || '',
        color: b.theme_color || b.color || ['#0F766E', '#7C3AED', colors.primary, '#B45309'][i % 4],
      }))
    : STATIC_BANNERS;

  const loadDashboardData = async () => {
    try {
      setError(null);
      const [profileRes, appsRes, verRes, onboardRes, attRes, bannersRes] = await Promise.allSettled([
        fetchEmployeeProfile(),
        fetchEmployeeApplications(),
        fetchEmployeeVerificationStatus(),
        fetchEmployeeOnboardingStatus(),
        getTodayAttendance().catch(() => null),
        apiClient.get('/banners', { params: { page: 'offer' } }).catch(() => null),
      ]);

      if (profileRes.status === 'fulfilled') {
        setProfileData(profileRes.value);
      }
      if (appsRes.status === 'fulfilled') {
        setApplications(appsRes.value);
      }
      if (verRes.status === 'fulfilled') {
        setVerificationStatus(verRes.value);
      }
      if (onboardRes.status === 'fulfilled') {
        setOnboardingChecklist(onboardRes.value);
      }
      if (attRes.status === 'fulfilled') {
        setTodayAttendance(attRes.value);
      }
      if (bannersRes.status === 'fulfilled') {
        const data = bannersRes.value?.data?.data ?? bannersRes.value?.data;
        if (Array.isArray(data) && data.length > 0) {
          setApiBanners(data);
        }
      }
    } catch (err) {
      console.error('[EmployeeDashboard] Load error:', err);
      setError('Failed to load performance metrics. Please tap retry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, []);

  // Monthly performance — same paginated /applications fetch as the website
  useEffect(() => {
    let cancelled = false;
    const fetchMonthly = async () => {
      setMonthlyPerfLoading(true);
      setMonthlyPerfError(false);
      const [year, month] = performanceMonth.split('-').map(Number);
      const fromDate = `${performanceMonth}-01`;
      const toDate = `${performanceMonth}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
      try {
        const first = await apiClient.get('/applications', {
          params: { scope: 'my', from_date: fromDate, to_date: toDate, page: 1, limit: 200 },
        });
        const payload = first.data;
        if (!payload?.success || !Array.isArray(payload.data)) throw new Error('bad payload');
        const pagination = payload.pagination || {};
        const pageCount = Math.max(Number(pagination.totalPages) || 0, 1);
        const all = [...payload.data];
        for (let p = 2; p <= pageCount; p += 1) {
          const res = await apiClient.get('/applications', {
            params: { scope: 'my', from_date: fromDate, to_date: toDate, page: p, limit: 200 },
          });
          const list = res.data?.data;
          if (!Array.isArray(list) || list.length === 0) break;
          all.push(...list);
        }
        const unique = new Map<string, any>();
        for (const app of all) {
          if (app?.id) unique.set(String(app.id), app);
        }
        if (!cancelled) setMonthlyApps(Array.from(unique.values()));
      } catch (e) {
        if (!cancelled) {
          console.error('Employee monthly performance fetch error:', e);
          setMonthlyPerfError(true);
        }
      } finally {
        if (!cancelled) setMonthlyPerfLoading(false);
      }
    };
    fetchMonthly();
    return () => { cancelled = true; };
  }, [performanceMonth]);

  const onRefresh = async () => {
    setRefreshing(true);
    await reloadUser();
    await loadDashboardData();
  };

  // Auto-scroll banner
  useEffect(() => {
    const interval = setInterval(() => {
      if (banners.length > 0) {
        setCurrentBannerIndex((prev) => (prev + 1) % banners.length);
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [banners.length]);

  const totalApps = profileData?.total_applications ?? applications.length;

  // Website parity: greeting, date, attendance + tasks status
  const firstName = (user?.full_name || user?.name || 'Employee').split(' ')[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const currentDate = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const isPunchedIn = !!todayAttendance?.check_in_time;
  const isPunchedOut = !!todayAttendance?.check_out_time;
  const attStatusLabel = isPunchedOut ? 'Completed' : isPunchedIn ? 'Working' : 'Not Marked';
  const attStatusColor = isPunchedOut ? colors.primaryDark : isPunchedIn ? colors.primary : '#92400E';
  const attStatusBg = isPunchedOut ? '#D1FAE5' : isPunchedIn ? '#DBEAFE' : '#FEF3C7';
  const attSubtitle = isPunchedOut
    ? 'Attendance completed for today'
    : isPunchedIn
      ? `Checked in at ${String(todayAttendance?.check_in_time || '').slice(0, 5)}`
      : 'Mark your daily attendance';

  const pendingTasksCount = (verificationStatus?.missing_items || []).length;
  const taskStatusLabel = pendingTasksCount > 0 ? `${pendingTasksCount} Action Reqd` : 'Completed';
  const taskStatusColor = pendingTasksCount > 0 ? '#92400E' : colors.primaryDark;
  const taskStatusBg = pendingTasksCount > 0 ? '#FEF3C7' : '#D1FAE5';

  // Check if employee needs onboarding
  const isVerified = verificationStatus?.overall_status === 'VERIFIED';
  const missingItems = verificationStatus?.missing_items || [];
  const isVideoRejected = verificationStatus?.video_status?.toUpperCase() === 'REJECTED' ||
                          missingItems.some(i => (i.type === 'video' || i.type === 'terms_video') && String(i.status || '').toUpperCase() === 'REJECTED');
  const needsOnboarding = !isVerified || isVideoRejected;

  // Monthly performance aggregation — identical logic to the website dashboard
  const monthlyStatusCounts = { approved: 0, pending: 0, rejected: 0 };
  const monthlyProductCounts: Record<string, number> = Object.fromEntries(PERFORMANCE_PRODUCTS.map(({ key }) => [key, 0]));
  const monthlyProcessCounts: Record<string, number> = Object.fromEntries(PERFORMANCE_PROCESSES.map(({ key }) => [key, 0]));
  const monthlyKycCounts = { pending: 0, approved: 0 };
  const monthlyIpaCounts = { pending: 0, approved: 0 };
  const monthlyFinalCounts = { approved: 0, declined: 0 };
  const dailyCounts: Record<string, number> = {};

  const [perfYear, perfMonth] = performanceMonth.split('-').map(Number);
  const daysInMonth = new Date(perfYear, perfMonth, 0).getDate();

  for (const application of monthlyApps) {
    const status = getApplicationPerformanceStatus(application);
    if (status) monthlyStatusCounts[status] += 1;

    const product = getApplicationPerformanceProduct(application);
    if (product && product in monthlyProductCounts) monthlyProductCounts[product] += 1;

    const process = getApplicationPerformanceProcess(application);
    if (process && process in monthlyProcessCounts) monthlyProcessCounts[process] += 1;

    const kycStatus = getPerformanceStageStatus(application.kyc_stage || application.vkyc_stage || application.vkyc_status);
    if (kycStatus) monthlyKycCounts[kycStatus] += 1;

    const ipaStatus = getPerformanceStageStatus(application.ipa_stage || application.iqa_stage);
    if (ipaStatus) monthlyIpaCounts[ipaStatus] += 1;

    const finalStatus = normalizePerformanceValue(application.final_status);
    if (finalStatus.includes('approved') || finalStatus.includes('sanctioned') || finalStatus.includes('disbursed')) {
      monthlyFinalCounts.approved += 1;
    } else if (finalStatus.includes('declin') || finalStatus.includes('reject')) {
      monthlyFinalCounts.declined += 1;
    }

    const createdAt = application.created_at ? new Date(application.created_at) : null;
    if (createdAt && !Number.isNaN(createdAt.getTime())) {
      const key = `${createdAt.getFullYear()}-${String(createdAt.getMonth() + 1).padStart(2, '0')}-${String(createdAt.getDate()).padStart(2, '0')}`;
      dailyCounts[key] = (dailyCounts[key] || 0) + 1;
    }
  }

  // Last 12 months for the selector
  const monthOptions = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return {
      value,
      label: d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
    };
  });

  const perfMonthLabel = new Date(perfYear, perfMonth - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const maxDailyCount = Math.max(1, ...Object.values(dailyCounts));

  const renderPerfTable = (title: string, rows: { label: string; count: number }[]) => (
    <View key={title} style={[styles.perfTable, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: colors.border }]}>
      <Text style={[styles.perfTableTitle, { color: colors.text }]}>{title}</Text>
      {rows.map((row) => (
        <View key={row.label} style={[styles.perfTableRow, { borderBottomColor: colors.border }]}>
          <Text style={[styles.perfTableRowLabel, { color: colors.text }]}>{row.label}</Text>
          <Text style={[styles.perfTableRowValue, { color: colors.text }]}>{row.count}</Text>
        </View>
      ))}
    </View>
  );

  const renderBannerCarousel = () => {
    return (
      <View style={styles.bannerContainer}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => {
            const cardW = Math.max(240, screenWidth - spacing.md * 2);
            const index = Math.round(e.nativeEvent.contentOffset.x / cardW);
            setCurrentBannerIndex(index);
          }}
          style={styles.bannerScroll}
        >
          {banners.map((banner, index) => (
            <TouchableOpacity
              key={banner.id}
              style={[styles.bannerCard, { width: Math.max(240, screenWidth - spacing.md * 2), backgroundColor: banner.color }]}
              onPress={() => {
                // Navigate to relevant page based on banner
                if (banner.title.includes('Credit Card')) {
                  router.push('/(app)/employee-credit-cards');
                } else if (banner.title.includes('Loan')) {
                  router.push('/(app)/employee-loan-on-card');
                } else if (banner.title.includes('EMI')) {
                  router.push('/(app)/employee-smart-emi');
                }
              }}
            >
              <View style={styles.bannerContent}>
                <Text style={styles.bannerTitle}>{banner.title}</Text>
                <Text style={styles.bannerSubtitle}>{banner.subtitle}</Text>
                <View style={styles.bannerAction}>
                  <Text style={styles.bannerActionText}>{i18n.t('employee_dashboard.explore','Explore →')} </Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <View style={styles.bannerDots}>
          {banners.map((_, index) => (
            <View
              key={index}
              style={[
                styles.bannerDot,
                index === currentBannerIndex && styles.bannerDotActive,
              ]}
            />
          ))}
        </View>
      </View>
    );
  };

  if (loading && !refreshing) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>{i18n.t('employee_dashboard.loading_personal_performance_workspace','Loading Personal Performance Workspace...')} </Text>
      </View>
    );
  }

  // Show onboarding checklist if verification is incomplete
  if (needsOnboarding) {
    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        <Card style={styles.onboardingCard}>
          <Text style={styles.onboardingTitle}>{i18n.t('employee_dashboard.complete_your_onboarding','⚠️ Complete Your Onboarding')} </Text>
          <Text style={styles.onboardingSubtitle}>
            Please complete the following steps to activate your employee account.
          </Text>

          <View style={styles.checklistContainer}>
            {missingItems.length > 0 ? (
              missingItems.map((item, index) => (
                <View key={index} style={styles.checklistItem}>
                  <Icon
                    name={String(item.status || '').toUpperCase() === 'COMPLETED' ? 'check-circle' : 'circle'}
                    size={20}
                    color={String(item.status || '').toUpperCase() === 'COMPLETED' ? colors.success : colors.textLight}
                  />
                  <Text style={styles.checklistText}>{item.description || item.type}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.checklistText}>{i18n.t('employee_dashboard.no_missing_items_verification_in_progress','No missing items. Verification in progress.')} </Text>
            )}
          </View>

          <Button
            title={i18n.t('employee_dashboard.go_to_profile','Go to Profile')}
            onPress={() => router.push('/(app)/profile')}
            style={styles.onboardingButton}
          />
        </Card>
      </ScrollView>
    );
  }

  return (
    <>
    {/* Mandatory contest announcement (website parity) — blocks the dashboard until confirmed */}
    {String(user?.role || '').toUpperCase() === 'EMPLOYEE' && <ContestAnnouncementModal />}
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      {/* Welcome Section — mirrors website EmployeeDashboard */}
      <View style={[styles.welcomeRow, { flexWrap: 'wrap', gap: 10 }]}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Text style={styles.greeting}>{greeting}, {firstName}</Text>
          <View style={styles.welcomeMetaRow}>
            <TouchableOpacity style={styles.appChip} onPress={() => router.push('/(app)/applications')} activeOpacity={0.7}>
              <Icon name="file-text" size={12} color="#7C3AED" />
              <Text style={styles.appChipLabel}>{i18n.t('employee_dashboard.applications','Applications:')} </Text>
              <Text style={styles.appChipValue}>{totalApps}</Text>
            </TouchableOpacity>
            <Text style={styles.welcomeSub}>{i18n.t('employee_dashboard.total_submitted_from_your_account','Total submitted from your account')} </Text>
          </View>
        </View>
        <View style={styles.dateChip}>
          <Icon name="calendar" size={12} color={colors.primary} />
          <Text style={styles.dateChipText} numberOfLines={1}>{currentDate}</Text>
        </View>
      </View>

      {/* Top 3 Summary Cards — Attendance / Applications / Tasks */}
      <View style={[styles.summaryCol, isTablet && { flexDirection: 'row', flexWrap: 'wrap' }]}>
        <TouchableOpacity style={styles.summaryCard} onPress={() => router.push('/(app)/attendance')} activeOpacity={0.7}>
          <View style={[styles.summaryIcon, { backgroundColor: '#E8F7EF' }]}>
            <Icon name="calendar" size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.summaryTitleRow}>
              <Text style={styles.summaryTitle}>{i18n.t('employee_dashboard.attendance','Attendance')} </Text>
              <View style={[styles.summaryBadge, { backgroundColor: attStatusBg }]}>
                <Text style={[styles.summaryBadgeText, { color: attStatusColor }]}>{attStatusLabel}</Text>
              </View>
            </View>
            <Text style={styles.summarySub} numberOfLines={1}>{attSubtitle}</Text>
          </View>
          <Icon name="chevron-right" size={16} color={colors.primary} />
        </TouchableOpacity>

        <TouchableOpacity style={styles.summaryCard} onPress={() => router.push('/(app)/applications')} activeOpacity={0.7}>
          <View style={[styles.summaryIcon, { backgroundColor: '#F1EBFF' }]}>
            <Icon name="file-text" size={20} color="#8B5CF6" />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.summaryTitleRow}>
              <Text style={styles.summaryTitle}>{i18n.t('employee_dashboard.applications','Applications')} </Text>
              <View style={[styles.summaryBadge, { backgroundColor: '#F1EBFF' }]}>
                <Text style={[styles.summaryBadgeText, { color: '#8B5CF6' }]}>{totalApps} Applications</Text>
              </View>
            </View>
            <Text style={styles.summarySub} numberOfLines={1}>
              {totalApps} total application{totalApps === 1 ? '' : 's'} on this account
            </Text>
          </View>
          <Icon name="chevron-right" size={16} color="#8B5CF6" />
        </TouchableOpacity>

        <TouchableOpacity style={styles.summaryCard} onPress={() => router.push('/(app)/profile')} activeOpacity={0.7}>
          <View style={[styles.summaryIcon, { backgroundColor: '#FFF1DF' }]}>
            <Icon name="checkmark-circle" size={20} color="#F59E0B" />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.summaryTitleRow}>
              <Text style={styles.summaryTitle}>{i18n.t('employee_dashboard.tasks','Tasks')} </Text>
              <View style={[styles.summaryBadge, { backgroundColor: taskStatusBg }]}>
                <Text style={[styles.summaryBadgeText, { color: taskStatusColor }]}>{taskStatusLabel}</Text>
              </View>
            </View>
            <Text style={styles.summarySub} numberOfLines={1}>
              {pendingTasksCount > 0 ? 'KYC / verification pending' : 'All compliance tasks completed'}
            </Text>
          </View>
          <Icon name="chevron-right" size={16} color="#F59E0B" />
        </TouchableOpacity>
      </View>

      {/* Banner Carousel */}
      {renderBannerCarousel()}

      {/* Performance worked out by the server from the bank dumps */}
      <PerformanceSummary />

      {/* Monthly Performance — mirrors website EmployeeDashboardRedesigned */}
      <View style={[styles.perfCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.perfHeader}>
          <Text style={[styles.perfTitle, { color: colors.text }]}>{i18n.t('employee_dashboard.monthly_performance','Monthly Performance')} </Text>
          <Text style={[styles.perfSubtitle, { color: colors.textMid }]}>{perfMonthLabel} · {monthlyApps.length} applications</Text>
        </View>

        {/* Month selector — last 12 months */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.monthScroll} contentContainerStyle={{ gap: 6 }}>
          {monthOptions.map((m) => {
            const active = m.value === performanceMonth;
            return (
              <TouchableOpacity
                key={m.value}
                onPress={() => setPerformanceMonth(m.value)}
                style={[styles.monthChip, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
              >
                <Text style={[styles.monthChipText, { color: active ? '#fff' : colors.textMid }]}>{m.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {monthlyPerfLoading ? (
          <View style={styles.perfLoading}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.perfLoadingText, { color: colors.textMid }]}>{i18n.t('employee_dashboard.loading_performance','Loading performance...')} </Text>
          </View>
        ) : monthlyPerfError ? (
          <View style={styles.perfLoading}>
            <Text style={[styles.perfLoadingText, { color: '#EF4444' }]}>{i18n.t('employee_dashboard.could_not_load_monthly_performance','Could not load monthly performance.')} </Text>
            <TouchableOpacity onPress={() => setPerformanceMonth((p) => p)}>
              <Text style={{ color: colors.primary, fontWeight: '700', marginTop: 4 }}>{i18n.t('employee_dashboard.retry','Retry')} </Text>
            </TouchableOpacity>
          </View>
        ) : monthlyApps.length === 0 ? (
          <Text style={[styles.perfEmpty, { color: colors.textLight }]}>No applications in {perfMonthLabel}.</Text>
        ) : (
          <>
            {/* Status summary chips */}
            <View style={styles.perfStatusRow}>
              {[
                { label: 'Approved', count: monthlyStatusCounts.approved, color: colors.primary },
                { label: 'Pending', count: monthlyStatusCounts.pending, color: '#F59E0B' },
                { label: 'Rejected', count: monthlyStatusCounts.rejected, color: '#EF4444' },
              ].map((s) => (
                <View key={s.label} style={[styles.perfStatusChip, { borderColor: s.color }]}>
                  <Text style={[styles.perfStatusCount, { color: s.color }]}>{s.count}</Text>
                  <Text style={[styles.perfStatusLabel, { color: colors.textMid }]}>{s.label}</Text>
                </View>
              ))}
            </View>

            {/* Daily application trend */}
            <Text style={[styles.perfSectionLabel, { color: colors.textMid }]}>{i18n.t('employee_dashboard.monthly_application_trend','Monthly Application Trend')} </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.trendRow}>
              {Array.from({ length: daysInMonth }, (_, i) => {
                const key = `${performanceMonth}-${String(i + 1).padStart(2, '0')}`;
                const count = dailyCounts[key] || 0;
                const barHeight = count > 0 ? Math.max(4, Math.round((count / maxDailyCount) * 44)) : 3;
                return (
                  <View key={key} style={styles.trendDay}>
                    <Text style={[styles.trendCount, { color: colors.textLight }]}>{count > 0 ? count : ''}</Text>
                    <View style={[styles.trendBar, { height: barHeight, backgroundColor: count > 0 ? colors.primary : (isDark ? '#334155' : '#E2E8F0') }]} />
                    <Text style={[styles.trendDayLabel, { color: colors.textLight }]}>{i + 1}</Text>
                  </View>
                );
              })}
            </ScrollView>

            {/* Breakdown tables — same 5 tables as the website */}
            {renderPerfTable('Product-wise', PERFORMANCE_PRODUCTS.map((p) => ({ label: p.label, count: monthlyProductCounts[p.key] })))}
            {renderPerfTable('Process-wise', PERFORMANCE_PROCESSES.map((p) => ({ label: p.label, count: monthlyProcessCounts[p.key] })))}
            {renderPerfTable('KYC', [{ label: 'Pending', count: monthlyKycCounts.pending }, { label: 'Approved', count: monthlyKycCounts.approved }])}
            {renderPerfTable('IPA', [{ label: 'Pending', count: monthlyIpaCounts.pending }, { label: 'Approved', count: monthlyIpaCounts.approved }])}
            {renderPerfTable('Final Status', [{ label: 'Approved', count: monthlyFinalCounts.approved }, { label: 'Declined', count: monthlyFinalCounts.declined }])}
          </>
        )}
      </View>

      {/* Error Alert with Retry */}
      {error ? (
        <Card style={styles.errorCard}>
          <Text style={styles.errorText}>{error}</Text>
          <Button title={i18n.t('employee_dashboard.retry_loading','Retry Loading')} onPress={loadDashboardData} variant="outline" style={{ marginTop: spacing.xs }} />
        </Card>
      ) : null}

      <RechargeTravel />

      {/* Explore services — mirrors website EmployeeDashboard grid */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>{i18n.t('employee_dashboard.explore_services','Explore services')} </Text>
        <TouchableOpacity onPress={() => router.push('/(app)/employee-credit-cards')}>
          <Text style={styles.sectionLink}>{i18n.t('employee_dashboard.view_all_services','View all services →')} </Text>
        </TouchableOpacity>
      </View>
      <View style={styles.servicesGrid}>
        {[
          { icon: 'card', color: '#8B5CF6', bg: '#F1EBFF', title: 'Credit Cards', desc: 'Premium pre-approved credit cards', route: '/(app)/employee-credit-cards' },
          { icon: 'cash', color: colors.primary, bg: '#E8F7EF', title: 'Personal Loan', desc: 'Instant disbursement with lowest rate', route: '/(app)/employee-loans' },
          { icon: 'card', color: colors.primary, bg: '#EAF2FF', title: 'Loan on Credit Card', desc: 'Instant limit-backed cash loans', route: '/(app)/employee-loan-on-card' },
          { icon: 'phone-portrait', color: '#F59E0B', bg: '#FFF1DF', title: 'Smart EMI', desc: 'Convert transactions to monthly EMI', route: '/(app)/employee-smart-emi' },
          { icon: 'shield', color: '#F97316', bg: '#FFF1DF', title: 'Insurance', desc: 'Life, health & vehicle insurance', route: '/(app)/employee-insurance' },
          { icon: 'business', color: '#0D9488', bg: '#CCFBF1', title: 'All Loans', desc: 'Business, home & collateral loans', route: '/(app)/employee-loans' },
        ].map((service) => (
          <TouchableOpacity
            key={service.title}
            style={[styles.serviceCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push(service.route as any)}
            activeOpacity={0.7}
          >
            <View style={[styles.serviceIconBox, { backgroundColor: service.bg }]}>
              <Icon name={service.icon as any} size={20} color={service.color} />
            </View>
            <Text style={[styles.serviceTitle, { color: colors.text }]}>{service.title}</Text>
            <Text style={[styles.serviceDesc, { color: colors.textMid }]} numberOfLines={2}>{service.desc}</Text>
            <View style={styles.serviceExploreRow}>
              <Text style={[styles.serviceExplore, { color: colors.primary }]}>{i18n.t('employee_dashboard.explore','Explore')} </Text>
              <Icon name="arrow-forward" size={11} color={colors.primary} />
            </View>
          </TouchableOpacity>
        ))}
      </View>

      {/* Quick actions — mirrors website EmployeeDashboard list */}
      <Text style={styles.sectionTitle}>{i18n.t('employee_dashboard.quick_actions','Quick actions')} </Text>
      <View style={styles.quickActionsCol}>
        {[
          { icon: 'file-text', color: '#8B5CF6', bg: '#F1EBFF', title: 'My Applications', desc: 'Track and submit client applications', route: '/(app)/applications' },
          { icon: 'calendar', color: colors.primary, bg: '#E8F7EF', title: 'Mark Attendance', desc: 'Daily check-in & check-out', route: '/(app)/attendance' },
          { icon: 'stats-chart', color: '#F59E0B', bg: '#FFF1DF', title: 'View Sales Report', desc: 'Commission & performance insights', route: '/(app)/employee-sales-report' },
          { icon: 'people', color: colors.primary, bg: '#EAF2FF', title: 'My Team', desc: 'Team members & partner network', route: '/(app)/employee-team' },
          { icon: 'gift', color: '#EC4899', bg: '#FCE7F3', title: 'My Incentives', desc: 'Earnings, contests & bonus ledger', route: '/(app)/employee-incentives' },
          { icon: 'chatbubble', color: '#6366F1', bg: '#EEF2FF', title: 'Team Messenger', desc: 'Direct staff messaging & queries', route: '/(app)/messenger' },
        ].map((action) => (
          <TouchableOpacity
            key={action.title}
            style={[styles.actionRow, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push(action.route as any)}
            activeOpacity={0.7}
          >
            <View style={[styles.actionIconBox, { backgroundColor: action.bg }]}>
              <Icon name={action.icon as any} size={18} color={action.color} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.actionTitle, { color: colors.text }]}>{action.title}</Text>
              <Text style={[styles.actionDesc, { color: colors.textMid }]} numberOfLines={1}>{action.desc}</Text>
            </View>
            <Icon name="chevron-right" size={16} color={colors.textLight} />
          </TouchableOpacity>
        ))}
      </View>

      {/* Account Applications — mirrors website "Account Applications" card */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>{i18n.t('employee_dashboard.account_applications','Account Applications')} </Text>
        <TouchableOpacity onPress={() => router.push('/(app)/applications')}>
          <Text style={styles.sectionLink}>{i18n.t('employee_dashboard.view_all','View all →')} </Text>
        </TouchableOpacity>
      </View>
      {applications.length === 0 ? (
        <Card style={[styles.emptyCard, { backgroundColor: colors.bg }]}>
          <Text style={{ fontSize: 26, marginBottom: 6 }}>📂</Text>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>{i18n.t('employee_dashboard.no_recent_activity','No recent activity')} </Text>
          <Text style={[styles.emptyText, { marginBottom: 12 }]}>
            Submit leads for credit cards and loans to start earning incentives.
          </Text>
          <Button
            title={i18n.t('employee_dashboard.submit_first_application','Submit First Application')}
            onPress={() => router.push('/(app)/employee-credit-cards')}
            style={{ marginTop: 0 }}
          />
        </Card>
      ) : (
        applications.slice(0, 5).map((app) => (
          <TouchableOpacity
            key={app.id}
            onPress={() => router.push(`/(app)/application-details?id=${app.id}` as any)}
            activeOpacity={0.7}
          >
            <Card style={styles.appItemCard}>
              <View style={styles.appHeader}>
                <Text style={styles.appNumber}>{app.app_number}</Text>
                <StatusBadge status={app.status} />
              </View>
              <Text style={styles.appCustomer}>{app.customer_name} ({app.customer_mobile})</Text>
              <Text style={styles.appProduct}>{app.product_name} {app.bank_name ? `• ${app.bank_name}` : ''}</Text>
            </Card>
          </TouchableOpacity>
        ))
      )}

      {/* HR Department — same collapsible module hub as the website dashboard */}
      <TouchableOpacity
        style={[styles.hrCard, { backgroundColor: colors.card, borderColor: hrOpen ? colors.primary : colors.border }]}
        onPress={() => setHrOpen((v) => !v)}
        activeOpacity={0.8}
      >
        <View style={styles.hrHeader}>
          <View style={styles.hrIconBox}>
            <Icon name="briefcase" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.hrTitleRow}>
              <Text style={[styles.hrTitle, { color: colors.text }]}>{i18n.t('employee_dashboard.hr_department','HR Department')} </Text>
              <View style={styles.hrBadge}>
                <Text style={styles.hrBadgeText}>{i18n.t('employee_dashboard.5_modules','5 Modules')} </Text>
              </View>
            </View>
            <Text style={[styles.hrSubtitle, { color: colors.textMid }]}>
              Employee services hub: My Incentive, My Salary, Payslip, Document & Report
            </Text>
          </View>
          <Icon name={hrOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMid} />
        </View>

        {hrOpen && (
          <View style={styles.hrGrid}>
            {HR_MODULES.map((mod) => (
              <TouchableOpacity
                key={mod.id}
                style={[styles.hrModule, { backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderColor: colors.border }]}
                onPress={() => router.push(mod.route as any)}
                activeOpacity={0.7}
              >
                <View style={[styles.hrModuleIcon, { backgroundColor: mod.bg }]}>
                  <Icon name={mod.icon as any} size={18} color={mod.color} />
                </View>
                <Text style={[styles.hrModuleTitle, { color: colors.text }]}>{mod.title}</Text>
                <Text style={[styles.hrModuleDesc, { color: colors.textMid }]} numberOfLines={2}>{mod.desc}</Text>
                <View style={styles.hrModuleOpen}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>{i18n.t('employee_dashboard.open','Open →')} </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </TouchableOpacity>

      {/* Tips / Action Required — mirrors website dashboard tip card */}
      <View style={[styles.tipCard, { backgroundColor: isDark ? colors.card : '#F0FDF4', borderColor: isDark ? colors.border : '#BBF7D0' }]}>
        <View style={styles.tipHeader}>
          <View style={[styles.tipIcon, { backgroundColor: colors.primary }]}>
            <Icon name="flash" size={16} color="#fff" />
          </View>
          <View>
            <Text style={[styles.tipTitle, { color: colors.text }]}>
              {pendingTasksCount > 0 ? 'Action Required' : !isPunchedIn ? 'Daily Reminder' : 'Performance Tip'}
            </Text>
            <Text style={[styles.tipSub, { color: colors.textMid }]}>{i18n.t('employee_dashboard.gharkapaisa_employee_portal','Yohesa Employee Portal')} </Text>
          </View>
        </View>
        <Text style={[styles.tipBody, { color: colors.textMid }]}>
          {pendingTasksCount > 0
            ? 'Complete your KYC documents and teleprompter video verification to unlock full privileges and instant commission payouts.'
            : !isPunchedIn
              ? "You haven't punched today's attendance. Press Start Work on the Attendance page to begin your day."
              : 'Pre-approved lifetime free credit cards and instant personal loans are currently offering high payout rates. Recommend them to your clients today.'}
        </Text>
        <TouchableOpacity
          style={[styles.tipBtn, { backgroundColor: colors.primary }]}
          onPress={() => {
            if (pendingTasksCount > 0) router.push('/(app)/profile' as any);
            else if (!isPunchedIn) router.push('/(app)/attendance' as any);
            else router.push('/(app)/employee-credit-cards' as any);
          }}
          activeOpacity={0.85}
        >
          <Text style={styles.tipBtnText}>
            {pendingTasksCount > 0 ? 'Complete Verification' : !isPunchedIn ? 'Punch Attendance' : 'Explore Products'}
          </Text>
          <Icon name="arrow-forward" size={13} color="#fff" />
        </TouchableOpacity>
      </View>
    </ScrollView>
    </>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: spacing.md,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  centerContainer: {
    flex: 1,
    backgroundColor: colors.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  loadingText: {
    marginTop: spacing.md,
    color: colors.textMid,
    fontSize: typography.sizes.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarTouchable: {
    marginRight: spacing.md,
  },
  avatarText: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: '#FFF',
  },
  logoutMenu: {
    position: 'absolute',
    top: 56,
    left: 0,
    backgroundColor: colors.card,
    borderRadius: 8,
    paddingVertical: spacing.xs,
    minWidth: 140,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
    zIndex: 1000,
  },
  logoutMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  logoutMenuText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
  },
  errorCard: {
    borderColor: colors.danger,
    marginBottom: spacing.md,
  },
  errorText: {
    color: colors.danger,
    fontSize: typography.sizes.xs,
  },
  sectionTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  statItem: {
    alignItems: 'center',
    flex: 1,
    padding: spacing.sm,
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
  performanceCard: {
    marginTop: spacing.xs,
  },
  cardHeader: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  perfRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: spacing.xs,
  },
  perfItem: {
    alignItems: 'center',
  },
  perfValue: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.primary,
  },
  perfLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginTop: 2,
  },
  perfDivider: {
    width: 1,
    height: 35,
    backgroundColor: colors.border,
  },
  incentiveCard: {
    backgroundColor: colors.card,
    borderColor: colors.primary,
  },
  incentiveHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  incentiveTitle: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  incentiveTotal: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.success,
  },
  incentiveGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  incBox: {
    flex: 1,
    backgroundColor: colors.bg,
    padding: spacing.xs,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  incBoxLabel: {
    fontSize: typography.sizes.xs - 1,
    color: colors.textLight,
  },
  incBoxValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    marginTop: 2,
  },
  quickActionsScroll: {
    marginBottom: spacing.lg,
  },
  serviceItem: {
    alignItems: 'center',
    marginRight: spacing.md,
  },
  serviceItemText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
    marginTop: 4,
  },
  actionCard: {
    marginTop: spacing.xs,
  },
  actionGrid: {
    gap: spacing.xs,
  },
  actionBtn: {
    marginTop: spacing.xs,
  },
  emptyCard: {
    alignItems: 'center',
    padding: spacing.md,
  },
  emptyText: {
    color: colors.textMid,
    fontSize: typography.sizes.xs,
    textAlign: 'center',
  },
  emptyTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginTop: spacing.xs,
  },
  appItemCard: {
    marginBottom: spacing.xs,
  },
  appHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  appNumber: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.primary,
  },
  appCustomer: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.medium,
    color: colors.text,
  },
  appProduct: {
    fontSize: typography.sizes.xs,
    color: colors.textMid,
    marginTop: 2,
  },
  onboardingCard: {
    alignItems: 'center',
    padding: spacing.lg,
    borderColor: colors.warning,
    borderWidth: 2,
  },
  onboardingTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginTop: spacing.md,
  },
  onboardingSubtitle: {
    fontSize: typography.sizes.sm,
    color: colors.textMid,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  checklistContainer: {
    width: '100%',
    marginTop: spacing.md,
  },
  checklistItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  checklistText: {
    fontSize: typography.sizes.sm,
    color: colors.text,
    marginLeft: spacing.sm,
  },
  onboardingButton: {
    marginTop: spacing.md,
  },
  // Banner Carousel Styles
  bannerContainer: {
    marginBottom: spacing.md,
  },
  bannerScroll: {
    flexDirection: 'row',
  },
  bannerCard: {
    height: 140,
    borderRadius: 8,
    marginHorizontal: spacing.md,
    padding: spacing.lg,
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
  },
  bannerContent: {
    flex: 1,
    justifyContent: 'center',
  },
  bannerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  bannerSubtitle: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.9)',
    marginBottom: spacing.sm,
  },
  bannerAction: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  bannerActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  bannerDots: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  bannerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
    marginHorizontal: 3,
  },
  bannerDotActive: {
    backgroundColor: colors.primary,
    width: 20,
  },
  // Website-parity dashboard styles
  welcomeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  greeting: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 6,
  },
  welcomeMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  appChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F3E8FF',
    borderWidth: 1,
    borderColor: '#7C3AED30',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
  },
  appChipLabel: { fontSize: 12, fontWeight: '700', color: '#7C3AED' },
  appChipValue: {
    fontSize: 12,
    fontWeight: '800',
    color: '#7C3AED',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  welcomeSub: { fontSize: 11, color: colors.textMid, fontWeight: '500' },
  dateChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    maxWidth: 190,
  },
  dateChipText: { fontSize: 11, color: colors.textMid, fontWeight: '600', flexShrink: 1 },
  summaryCol: { gap: spacing.sm, marginBottom: spacing.md },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 14,
  },
  summaryIcon: {
    width: 46,
    height: 46,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  summaryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3 },
  summaryTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  summaryBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  summaryBadgeText: { fontSize: 10, fontWeight: '800' },
  summarySub: { fontSize: 12, color: colors.textMid },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  sectionLink: { fontSize: 12, fontWeight: '600', color: colors.primary },
  servicesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.sm,
  },
  serviceCard: {
    width: '48.5%',
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    marginBottom: 2,
  },
  serviceIconBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  serviceTitle: { fontSize: 14, fontWeight: '700', marginBottom: 3 },
  serviceDesc: { fontSize: 11.5, lineHeight: 16, marginBottom: 8, minHeight: 32 },
  serviceExploreRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  serviceExplore: { fontSize: 12, fontWeight: '600' },
  quickActionsCol: { gap: spacing.sm, marginBottom: spacing.md },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
  },
  actionIconBox: {
    width: 42,
    height: 42,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionTitle: { fontSize: 13.5, fontWeight: '700', marginBottom: 1 },
  actionDesc: { fontSize: 11.5 },
  tipCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 18,
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
  tipHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  tipIcon: { width: 40, height: 40, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  tipTitle: { fontSize: 15, fontWeight: '700' },
  tipSub: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  tipBody: { fontSize: 13, lineHeight: 20, marginBottom: 14 },
  tipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 8,
    paddingVertical: 12,
  },
  tipBtnText: { color: '#fff', fontSize: 13.5, fontWeight: '600' },
  // Monthly Performance
  perfCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginBottom: spacing.md,
  },
  perfHeader: { marginBottom: 10 },
  perfTitle: { fontSize: 17, fontWeight: '800' },
  perfSubtitle: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  monthScroll: { flexGrow: 0, marginBottom: 10 },
  monthChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  monthChipText: { fontSize: 11.5, fontWeight: '700' },
  perfLoading: { alignItems: 'center', paddingVertical: 18 },
  perfLoadingText: { fontSize: 12.5, marginTop: 6 },
  perfEmpty: { fontSize: 12.5, textAlign: 'center', paddingVertical: 14 },
  perfStatusRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  perfStatusChip: {
    flex: 1,
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 8,
    paddingVertical: 8,
    backgroundColor: colors.bg,
  },
  perfStatusCount: { fontSize: 17, fontWeight: '900' },
  perfStatusLabel: { fontSize: 10.5, fontWeight: '700', marginTop: 1 },
  perfSectionLabel: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
  trendRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, paddingBottom: 4, marginBottom: 12 },
  trendDay: { alignItems: 'center', width: 18 },
  trendCount: { fontSize: 7, height: 10 },
  trendBar: { width: 10, borderRadius: 3, minHeight: 3 },
  trendDayLabel: { fontSize: 8, marginTop: 3 },
  perfTable: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  perfTableTitle: { fontSize: 12.5, fontWeight: '800', marginBottom: 6 },
  perfTableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  perfTableRowLabel: { fontSize: 12, fontWeight: '600' },
  perfTableRowValue: { fontSize: 12, fontWeight: '800' },
  // HR Department
  hrCard: {
    borderWidth: 1.5,
    borderRadius: 8,
    padding: 16,
    marginBottom: spacing.md,
  },
  hrHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  hrIconBox: {
    width: 46,
    height: 46,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hrTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hrTitle: { fontSize: 18, fontWeight: '800' },
  hrBadge: {
    backgroundColor: '#E6F4EA',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  hrBadgeText: { fontSize: 10, fontWeight: '800', color: colors.primary },
  hrSubtitle: { fontSize: 12, marginTop: 3 },
  hrGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  hrModule: {
    width: '48%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  hrModuleIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  hrModuleTitle: { fontSize: 13, fontWeight: '800', marginBottom: 3 },
  hrModuleDesc: { fontSize: 11, lineHeight: 15, minHeight: 30 },
  hrModuleOpen: { marginTop: 8 },
});
