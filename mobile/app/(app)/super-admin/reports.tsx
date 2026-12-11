import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Modal,
  FlatList,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import apiClient from '../../../services/api';
import { useAuth } from '../../../contexts/AuthContext';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors as lightThemeColors, darkColors, ThemeColors } from '../../../theme/colors';
import { spacing } from '../../../theme/spacing';

type ReportCategory =
  | 'employees'
  | 'customers'
  | 'admins'
  | 'partners'
  | 'applications'
  | 'complete';

type EmployeeVariant = 'summary' | 'detailed';

interface OverviewData {
  applications?: {
    total?: number;
    approved?: number;
    pending?: number;
    rejected?: number;
    total_commission?: number;
    growth?: string;
    approved_growth?: string;
    rate_growth?: string;
  };
  Partners?: {
    total?: number;
    growth?: string;
  };
  partners?: {
    total?: number;
    growth?: string;
  };
  wallet?: {
    total_earned?: number;
    growth?: string;
  };
  leads?: {
    pending_leads?: number;
  };
}

interface TopPerformer {
  id?: string | number;
  name?: string;
  partner_code?: string;
  employee_code?: string;
  type?: string;
  role?: string;
  designation?: string;
  applications?: number;
  total_apps?: number;
  approved?: number;
  approved_apps?: number;
  commission?: number;
  total_commission?: number;
  incentives?: number;
}

interface ProductDistItem {
  category?: string;
  count?: number | string;
}

interface DailyAnalyticsItem {
  date?: string;
  day?: string;
  total?: number;
  count?: number;
  applications?: number;
  approved?: number;
}

interface ReportFiltersState {
  from_date: string;
  to_date: string;
  status: string;
  designation: string;
  department: string;
  branch: string;
  search: string;
}

const DATE_RANGE_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: 'this_week', label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'this_quarter', label: 'This Quarter' },
  { key: 'custom', label: 'Custom Date Range' },
];

const HIERARCHY_ROLE_OPTIONS = [
  { key: 'ALL', label: 'All Hierarchy Levels' },
  { key: 'MANAGER', label: 'Managers Only' },
  { key: 'TEAM_LEADER', label: 'Team Leaders Only' },
  { key: 'TELECALLER', label: 'Telecallers Only' },
];

const REPORT_CATEGORIES: {
  id: ReportCategory;
  label: string;
  shortLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'employees', label: 'Employees Report', shortLabel: 'Employees', icon: 'people-outline' },
  { id: 'customers', label: 'Customers Report', shortLabel: 'Customers', icon: 'person-outline' },
  { id: 'admins', label: 'Admins Report', shortLabel: 'Admins', icon: 'shield-checkmark-outline' },
  { id: 'partners', label: 'Partners Report', shortLabel: 'Partners', icon: 'briefcase-outline' },
  { id: 'applications', label: 'Applications Report', shortLabel: 'Applications', icon: 'document-text-outline' },
  { id: 'complete', label: 'Complete System Export', shortLabel: 'Complete', icon: 'layers-outline' },
];

const STATUS_OPTIONS = [
  { key: 'ALL', label: 'All Statuses' },
  { key: 'active', label: 'Active' },
  { key: 'approved', label: 'Approved' },
  { key: 'pending', label: 'Pending' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'disbursed', label: 'Disbursed' },
];

const DESIGNATION_OPTIONS = [
  { key: 'ALL', label: 'All Designations' },
  { key: 'Manager', label: 'Manager' },
  { key: 'Team Leader', label: 'Team Leader' },
  { key: 'Telecaller', label: 'Telecaller' },
  { key: 'Sales Executive', label: 'Sales Executive' },
  { key: 'KYC Operator', label: 'KYC Operator' },
  { key: 'Admin', label: 'Admin' },
];

function getStatusPillColors(status: string | undefined, isDark: boolean, C: ThemeColors) {
  const s = (status || '').toLowerCase();
  if (s === 'active' || s === 'approved' || s === 'disbursed') {
    return {
      bg: isDark ? 'rgba(156, 216, 61, 0.16)' : '#DCFCE7',
      text: isDark ? C.accent : '#15803D',
    };
  }
  if (s === 'rejected' || s === 'inactive' || s === 'failed') {
    return {
      bg: isDark ? 'rgba(239, 68, 68, 0.16)' : '#FEE2E2',
      text: isDark ? '#F87171' : '#DC2626',
    };
  }
  return {
    bg: isDark ? 'rgba(27, 116, 187, 0.16)' : '#DBEAFE',
    text: isDark ? '#60A5FA' : C.primary,
  };
}

export default function SuperAdminReportsScreen() {
  const insets = useSafeAreaInsets();
  const { user, token } = useAuth();
  const { isDark } = useTheme();
  const C = isDark ? darkColors : lightThemeColors;
  const styles = useMemo(() => createThemedStyles(isDark, C), [isDark, C]);

  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [exportCenterY, setExportCenterY] = useState(0);

  // Global Dashboard & Filter States (matching website SuperAdminReports.jsx)
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dateRange, setDateRange] = useState<string>('this_month');
  const [showFilters, setShowFilters] = useState(false);
  const [customDates, setCustomDates] = useState({ from: '', to: '' });
  const [selectedRole, setSelectedRole] = useState<string>('ALL');

  const [overviewData, setOverviewData] = useState<OverviewData | null>(null);
  const [productDistData, setProductDistData] = useState<ProductDistItem[]>([]);
  const [dailyAnalytics, setDailyAnalytics] = useState<DailyAnalyticsItem[]>([]);
  const [topEmployeesList, setTopEmployeesList] = useState<TopPerformer[]>([]);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  // Multi-Category Report Generator & Export Center States
  const [exportReportType, setExportReportType] = useState<ReportCategory>('employees');
  const [employeeVariant, setEmployeeVariant] = useState<EmployeeVariant>('summary');
  const [reportFilters, setReportFilters] = useState<ReportFiltersState>({
    from_date: '',
    to_date: '',
    status: 'ALL',
    designation: 'ALL',
    department: '',
    branch: '',
    search: '',
  });
  const [previewData, setPreviewData] = useState<any[]>([]);
  const [previewCount, setPreviewCount] = useState<number>(0);
  const [previewPage, setPreviewPage] = useState<number>(1);
  const [previewPageSize, setPreviewPageSize] = useState<number | 'ALL'>(10);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [hasRequestedPreview, setHasRequestedPreview] = useState<boolean>(false);
  const [exportingType, setExportingType] = useState<'excel' | 'csv' | null>(null);

  // Dropdown Picker Modal State
  const [pickerModal, setPickerModal] = useState<{
    visible: boolean;
    title: string;
    options: { key: string; label: string }[];
    selected: string;
    onSelect: (val: string) => void;
  }>({
    visible: false,
    title: '',
    options: [],
    selected: '',
    onSelect: () => {},
  });

  // Security check matching audit-logs.tsx & website
  useEffect(() => {
    if (user && user.role && user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
      router.replace('/(app)/dashboard' as any);
    }
  }, [user]);

  const fetchAnalyticsData = useCallback(async () => {
    setAnalyticsError(null);
    try {
      let queryStr = `date_range=${encodeURIComponent(dateRange)}`;
      if (dateRange === 'custom' && customDates.from && customDates.to) {
        queryStr += `&from_date=${encodeURIComponent(customDates.from)}&to_date=${encodeURIComponent(customDates.to)}`;
      }
      if (selectedRole && selectedRole !== 'ALL') {
        queryStr += `&role=${encodeURIComponent(selectedRole)}`;
      }

      const [overviewRes, productRes, dailyRes, topPartnersRes] = await Promise.allSettled([
        apiClient.get(`/reports/overview?${queryStr}`),
        apiClient.get('/reports/applications-by-product'),
        apiClient.get('/reports/daily-analytics?days=14'),
        apiClient.get('/reports/top-partners?limit=10'),
      ]);

      if (overviewRes.status === 'fulfilled' && overviewRes.value?.data?.success) {
        setOverviewData(overviewRes.value.data.data || {});
      }
      if (productRes.status === 'fulfilled' && productRes.value?.data?.success) {
        const list = productRes.value.data.data;
        setProductDistData(Array.isArray(list) ? list : []);
      }
      if (dailyRes.status === 'fulfilled' && dailyRes.value?.data?.success) {
        const list = dailyRes.value.data.data;
        setDailyAnalytics(Array.isArray(list) ? list : []);
      }
      if (topPartnersRes.status === 'fulfilled' && topPartnersRes.value?.data?.success) {
        const list = topPartnersRes.value.data.data;
        setTopEmployeesList(Array.isArray(list) ? list : []);
      }
    } catch (err: any) {
      setAnalyticsError(err?.response?.data?.message || err?.message || 'Failed to load analytics overview');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dateRange, customDates, selectedRole]);

  useEffect(() => {
    fetchAnalyticsData();
  }, [fetchAnalyticsData]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchAnalyticsData();
  };

  // Build URLSearchParams for preview/export matching SuperAdminReports.jsx
  const buildReportQueryString = useCallback(
    (typeOverride?: ReportCategory) => {
      const targetType = typeOverride || exportReportType;
      const params: string[] = [];
      const add = (k: string, v: string) => {
        if (v && v !== 'ALL') {
          params.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
        }
      };
      add('from_date', reportFilters.from_date.trim());
      add('to_date', reportFilters.to_date.trim());
      add('status', reportFilters.status);
      add('designation', reportFilters.designation);
      add('department', reportFilters.department.trim());
      add('branch', reportFilters.branch.trim());
      add('search', reportFilters.search.trim());
      if (targetType === 'employees') {
        params.push(`variant=${encodeURIComponent(employeeVariant)}`);
      }
      return params.join('&');
    },
    [exportReportType, employeeVariant, reportFilters]
  );

  // Preview JSON Data for the Selected Report Category
  const handleFetchPreview = async (categoryOverride?: ReportCategory) => {
    const targetType = categoryOverride || exportReportType;
    if (targetType === 'complete') {
      setPreviewData([]);
      setPreviewCount(0);
      setPreviewError(null);
      setHasRequestedPreview(true);
      return;
    }

    setPreviewLoading(true);
    setPreviewError(null);
    setHasRequestedPreview(true);
    try {
      const q = buildReportQueryString(targetType);
      const res = await apiClient.get(`/super-admin/reports/${targetType}${q ? `?${q}` : ''}`);
      if (res.data?.success) {
        const rows = Array.isArray(res.data.data) ? res.data.data : [];
        setPreviewData(rows);
        setPreviewPage(1);
        setPreviewCount(typeof res.data.count === 'number' ? res.data.count : rows.length);
      } else {
        setPreviewData([]);
        setPreviewCount(0);
        setPreviewError(res.data?.message || 'Failed to fetch preview data');
      }
    } catch (err: any) {
      setPreviewData([]);
      setPreviewCount(0);
      setPreviewError(err?.response?.data?.message || err?.message || 'Failed to load preview data');
    } finally {
      setPreviewLoading(false);
    }
  };

  // Download Excel (.xlsx) from Super Admin Export endpoint
  const handleDownloadExcel = async (typeOverride?: ReportCategory) => {
    const targetType = typeOverride || exportReportType;
    setExportingType('excel');
    try {
      const q = buildReportQueryString(targetType);
      const baseURL = apiClient.defaults.baseURL || '';
      const exportUrl = `${baseURL}/super-admin/reports/${targetType}/export${q ? `?${q}` : ''}`;
      const dateStr = new Date().toISOString().split('T')[0];
      const fileUri = `${FileSystem.cacheDirectory}${targetType}-report-${dateStr}.xlsx`;

      const downloadRes = await FileSystem.downloadAsync(exportUrl, fileUri, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (downloadRes.status >= 200 && downloadRes.status < 300) {
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(downloadRes.uri, {
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            dialogTitle: `Save ${targetType.toUpperCase()} Report (.xlsx)`,
          });
        } else {
          Alert.alert('Report Ready', `Saved to: ${downloadRes.uri}`);
        }
      } else {
        Alert.alert('Download Failed', `Server returned status ${downloadRes.status}. Please check filters or try again.`);
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err?.message || 'Could not download Excel report');
    } finally {
      setExportingType(null);
    }
  };

  // Download Applications CSV (existing mobile endpoint)
  const handleDownloadCsv = async () => {
    setExportingType('csv');
    try {
      const baseURL = apiClient.defaults.baseURL || '';
      const exportUrl = `${baseURL}/applications/export/csv`;
      const dateStr = new Date().toISOString().split('T')[0];
      const fileUri = `${FileSystem.cacheDirectory}applications_report_${dateStr}.csv`;

      const downloadRes = await FileSystem.downloadAsync(exportUrl, fileUri, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (downloadRes.status >= 200 && downloadRes.status < 300) {
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(downloadRes.uri, {
            mimeType: 'text/csv',
            dialogTitle: 'Export Applications CSV',
          });
        } else {
          Alert.alert('CSV Ready', `Saved to: ${downloadRes.uri}`);
        }
      } else {
        Alert.alert('Download Failed', `Server returned status ${downloadRes.status}.`);
      }
    } catch (err: any) {
      Alert.alert('Export Error', err?.message || 'Failed to export CSV report');
    } finally {
      setExportingType(null);
    }
  };

  const handleCategoryChange = (catId: ReportCategory) => {
    setExportReportType(catId);
    setPreviewData([]);
    setPreviewCount(0);
    setPreviewError(null);
    setHasRequestedPreview(false);
  };

  const handleClearReportFilters = () => {
    setReportFilters({
      from_date: '',
      to_date: '',
      status: 'ALL',
      designation: 'ALL',
      department: '',
      branch: '',
      search: '',
    });
  };

  const scrollToExportCenter = () => {
    scrollViewRef.current?.scrollTo({
      y: Math.max(0, exportCenterY - 12),
      animated: true,
    });
  };

  const openPicker = (
    title: string,
    options: { key: string; label: string }[],
    selected: string,
    onSelect: (val: string) => void
  ) => {
    setPickerModal({
      visible: true,
      title,
      options,
      selected,
      onSelect,
    });
  };

  // Dynamic KPI Metrics matching SuperAdminReports.jsx
  const appsStats = overviewData?.applications || {};
  const partnerStats = overviewData?.Partners || overviewData?.partners || {};
  const walletStats = overviewData?.wallet || {};

  const totalEmployees = partnerStats.total ?? 0;
  const totalApplications = appsStats.total ?? 0;
  const approvedApplications = appsStats.approved ?? 0;
  const pendingApplications = appsStats.pending ?? 0;
  const rejectedApplications = appsStats.rejected ?? 0;
  const approvalRate =
    totalApplications > 0 ? ((approvedApplications / totalApplications) * 100).toFixed(1) : '0.0';
  const totalIncentives = Number(walletStats.total_earned || appsStats.total_commission || 0);

  const employeeGrowth = partnerStats.growth || '+12%';
  const appGrowth = appsStats.growth || '+8%';
  const approvedGrowth = appsStats.approved_growth || '+15%';
  const rateGrowth = appsStats.rate_growth || '+2.4%';
  const incentiveGrowth = walletStats.growth || '+18%';

  // Category Distribution calculation matching website SuperAdminReports.jsx
  const categoryStats = useMemo(() => {
    const categoryMap: Record<string, number> = {
      'Credit Cards': 0,
      Loans: 0,
      Insurance: 0,
    };
    productDistData.forEach((item) => {
      const cat = (item.category || '').toLowerCase();
      const count = parseInt(String(item.count || 0), 10) || 0;
      if (cat.includes('card')) categoryMap['Credit Cards'] += count;
      else if (cat.includes('loan')) categoryMap.Loans += count;
      else categoryMap.Insurance += count;
    });
    const totalCatCount = Object.values(categoryMap).reduce((a, b) => a + b, 0) || 1;
    return [
      {
        name: 'Credit Cards',
        count: categoryMap['Credit Cards'],
        pct: Math.round((categoryMap['Credit Cards'] / totalCatCount) * 100),
        color: C.primary,
      },
      {
        name: 'Loans',
        count: categoryMap.Loans,
        pct: Math.round((categoryMap.Loans / totalCatCount) * 100),
        color: C.primaryDark,
      },
      {
        name: 'Insurance',
        count: categoryMap.Insurance,
        pct: Math.round((categoryMap.Insurance / totalCatCount) * 100),
        color: C.accent,
      },
    ];
  }, [productDistData, C]);

  // Status Distribution matching website SuperAdminReports.jsx
  const statusBreakdown = useMemo(() => {
    const denom = totalApplications > 0 ? totalApplications : 1;
    const inReview = overviewData?.leads?.pending_leads || 0;
    return [
      {
        label: 'Approved',
        count: approvedApplications,
        pct: Math.round((approvedApplications / denom) * 100),
        color: C.accent,
      },
      {
        label: 'In Review',
        count: inReview,
        pct: Math.round((inReview / denom) * 100),
        color: C.primary,
      },
      {
        label: 'Rejected',
        count: rejectedApplications,
        pct: Math.round((rejectedApplications / denom) * 100),
        color: C.error,
      },
      {
        label: 'Pending',
        count: pendingApplications,
        pct: Math.round((pendingApplications / denom) * 100),
        color: C.warning,
      },
    ];
  }, [totalApplications, approvedApplications, rejectedApplications, pendingApplications, overviewData, C]);

  const activeCategoryObj = REPORT_CATEGORIES.find((c) => c.id === exportReportType) || REPORT_CATEGORIES[0];
  const currentDateRangeLabel = DATE_RANGE_OPTIONS.find((d) => d.key === dateRange)?.label || 'This Month';
  const currentRoleLabel = HIERARCHY_ROLE_OPTIONS.find((r) => r.key === selectedRole)?.label || 'All Hierarchy Levels';

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.iconBtn}
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={22} color={C.text} />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Reports & Export Center
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Analytics, performance & secure data exports
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleRefresh}
          style={styles.iconBtn}
          accessibilityLabel="Refresh reports"
        >
          <Ionicons name="refresh-outline" size={20} color={C.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollViewRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={C.primary}
            colors={[C.primary]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Top Action Controls: Date Range, Filters Toggle, Export Center Jump */}
        <View style={styles.topControlsRow}>
          <TouchableOpacity
            style={styles.controlSelectBtn}
            onPress={() =>
              openPicker('Select Date Range', DATE_RANGE_OPTIONS, dateRange, (val) => {
                setDateRange(val);
                if (val === 'custom') setShowFilters(true);
              })
            }
          >
            <Ionicons name="calendar-outline" size={16} color={C.primary} />
            <Text style={styles.controlSelectText} numberOfLines={1}>
              {currentDateRangeLabel}
            </Text>
            <Ionicons name="chevron-down" size={15} color={C.textMid} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.controlOutlineBtn,
              showFilters && { borderColor: C.primary, backgroundColor: C.primarySoft },
            ]}
            onPress={() => setShowFilters((prev) => !prev)}
          >
            <Ionicons name="options-outline" size={16} color={showFilters ? C.primary : C.text} />
            <Text style={[styles.controlOutlineText, showFilters && { color: C.primary }]}>
              Filters
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.exportCenterJumpBtn} onPress={scrollToExportCenter}>
            <Ionicons name="download-outline" size={16} color="#FFFFFF" />
            <Text style={styles.exportCenterJumpText}>Export Center</Text>
          </TouchableOpacity>
        </View>

        {/* Collapsible Global Filter Drawer (matches website) */}
        {showFilters && (
          <View style={styles.filterDrawer}>
            <View style={styles.filterDrawerHeader}>
              <Text style={styles.filterDrawerTitle}>Analytics Filter Drawer</Text>
              <TouchableOpacity onPress={() => setShowFilters(false)}>
                <Ionicons name="close" size={18} color={C.textMid} />
              </TouchableOpacity>
            </View>
            <View style={styles.filterRowTwoCol}>
              <View style={styles.filterFieldHalf}>
                <Text style={styles.fieldLabel}>From Date</Text>
                <TextInput
                  style={styles.input}
                  value={customDates.from}
                  onChangeText={(txt) => {
                    setCustomDates((prev) => ({ ...prev, from: txt }));
                    setDateRange('custom');
                  }}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={C.textLight}
                />
              </View>
              <View style={styles.filterFieldHalf}>
                <Text style={styles.fieldLabel}>To Date</Text>
                <TextInput
                  style={styles.input}
                  value={customDates.to}
                  onChangeText={(txt) => {
                    setCustomDates((prev) => ({ ...prev, to: txt }));
                    setDateRange('custom');
                  }}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={C.textLight}
                />
              </View>
            </View>

            <View style={styles.filterFieldFull}>
              <Text style={styles.fieldLabel}>Hierarchy Role</Text>
              <TouchableOpacity
                style={styles.pickerTrigger}
                onPress={() =>
                  openPicker('Hierarchy Role', HIERARCHY_ROLE_OPTIONS, selectedRole, setSelectedRole)
                }
              >
                <Text style={styles.pickerTriggerText}>{currentRoleLabel}</Text>
                <Ionicons name="chevron-down" size={16} color={C.textMid} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.applyFilterBtn} onPress={fetchAnalyticsData}>
              <Ionicons name="checkmark-circle-outline" size={17} color="#FFFFFF" />
              <Text style={styles.applyFilterBtnText}>Apply Filters</Text>
            </TouchableOpacity>
          </View>
        )}

        {analyticsError ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color={C.error} />
            <Text style={styles.errorBannerText}>{analyticsError}</Text>
          </View>
        ) : null}

        {/* 5 KPI Summary Cards (exact website parity) */}
        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={C.primary} />
            <Text style={styles.loadingText}>Loading reports & analytics...</Text>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.kpiScrollRow}
          >
            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <View style={[styles.kpiIconBox, { backgroundColor: C.primarySoft }]}>
                  <Ionicons name="people" size={18} color={C.primary} />
                </View>
                <View style={[styles.growthPill, { backgroundColor: C.successSoft }]}>
                  <Text style={[styles.growthText, { color: isDark ? C.accent : '#15803D' }]}>
                    {employeeGrowth}
                  </Text>
                </View>
              </View>
              <Text style={styles.kpiValue}>{totalEmployees.toLocaleString('en-IN')}</Text>
              <Text style={styles.kpiLabel}>Total Employees</Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <View style={[styles.kpiIconBox, { backgroundColor: C.primarySoft }]}>
                  <Ionicons name="document-text" size={18} color={C.primaryDark} />
                </View>
                <View style={[styles.growthPill, { backgroundColor: C.successSoft }]}>
                  <Text style={[styles.growthText, { color: isDark ? C.accent : '#15803D' }]}>
                    {appGrowth}
                  </Text>
                </View>
              </View>
              <Text style={styles.kpiValue}>{totalApplications.toLocaleString('en-IN')}</Text>
              <Text style={styles.kpiLabel}>Total Applications</Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <View style={[styles.kpiIconBox, { backgroundColor: C.successSoft }]}>
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={isDark ? C.accent : '#15803D'}
                  />
                </View>
                <View style={[styles.growthPill, { backgroundColor: C.successSoft }]}>
                  <Text style={[styles.growthText, { color: isDark ? C.accent : '#15803D' }]}>
                    {approvedGrowth}
                  </Text>
                </View>
              </View>
              <Text style={styles.kpiValue}>{approvedApplications.toLocaleString('en-IN')}</Text>
              <Text style={styles.kpiLabel}>Approved Apps</Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <View style={[styles.kpiIconBox, { backgroundColor: C.primarySoft }]}>
                  <Ionicons name="trending-up" size={18} color={C.primary} />
                </View>
                <View style={[styles.growthPill, { backgroundColor: C.successSoft }]}>
                  <Text style={[styles.growthText, { color: isDark ? C.accent : '#15803D' }]}>
                    {rateGrowth}
                  </Text>
                </View>
              </View>
              <Text style={styles.kpiValue}>{approvalRate}%</Text>
              <Text style={styles.kpiLabel}>Approval Rate</Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiTopRow}>
                <View style={[styles.kpiIconBox, { backgroundColor: C.successSoft }]}>
                  <Ionicons name="wallet" size={18} color={isDark ? C.accent : '#15803D'} />
                </View>
                <View style={[styles.growthPill, { backgroundColor: C.successSoft }]}>
                  <Text style={[styles.growthText, { color: isDark ? C.accent : '#15803D' }]}>
                    {incentiveGrowth}
                  </Text>
                </View>
              </View>
              <Text style={styles.kpiValue}>₹{totalIncentives.toLocaleString('en-IN')}</Text>
              <Text style={styles.kpiLabel}>Total Incentives</Text>
            </View>
          </ScrollView>
        )}

        {/* Quick Related Super Admin Links */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.quickNavRow}
        >
          <TouchableOpacity
            style={styles.quickNavChip}
            onPress={() => router.push('/(app)/super-admin/wallet')}
          >
            <Ionicons name="wallet-outline" size={15} color={C.primary} />
            <Text style={styles.quickNavText}>Wallet & Settlements</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickNavChip}
            onPress={() => router.push('/(app)/super-admin/commissions')}
          >
            <Ionicons name="cash-outline" size={15} color={C.primary} />
            <Text style={styles.quickNavText}>Partner Commissions</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickNavChip}
            onPress={() => router.push('/(app)/super-admin/audit-logs')}
          >
            <Ionicons name="shield-checkmark-outline" size={15} color={C.primary} />
            <Text style={styles.quickNavText}>Audit Logs</Text>
          </TouchableOpacity>
        </ScrollView>

        {/* Product Category Distribution & Application Status Breakdown */}
        <View style={styles.analyticsGrid}>
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitle}>Applications by Category</Text>
                <Text style={styles.sectionSub}>Credit Cards, Loans & Insurance distribution</Text>
              </View>
              <Ionicons name="pie-chart-outline" size={19} color={C.primary} />
            </View>
            <View style={styles.barsList}>
              {categoryStats.map((cat) => (
                <View key={cat.name} style={styles.progressItem}>
                  <View style={styles.progressLabelRow}>
                    <Text style={styles.progressName}>{cat.name}</Text>
                    <Text style={styles.progressMeta}>
                      {cat.count} ({cat.pct}%)
                    </Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${Math.min(100, Math.max(cat.count > 0 ? 4 : 0, cat.pct))}%`, backgroundColor: cat.color },
                      ]}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>

          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitle}>Application Status Breakdown</Text>
                <Text style={styles.sectionSub}>Approved, In Review, Rejected & Pending</Text>
              </View>
              <Ionicons name="stats-chart-outline" size={19} color={C.primary} />
            </View>
            <View style={styles.barsList}>
              {statusBreakdown.map((st) => (
                <View key={st.label} style={styles.progressItem}>
                  <View style={styles.progressLabelRow}>
                    <Text style={styles.progressName}>{st.label}</Text>
                    <Text style={styles.progressMeta}>
                      {st.count} ({st.pct}%)
                    </Text>
                  </View>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${Math.min(100, Math.max(st.count > 0 ? 4 : 0, st.pct))}%`, backgroundColor: st.color },
                      ]}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* 14-Day Daily Trend (if data returned from /reports/daily-analytics) */}
        {dailyAnalytics.length > 0 && (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitle}>14-Day Application Trend</Text>
                <Text style={styles.sectionSub}>Daily volume & approvals</Text>
              </View>
              <Ionicons name="pulse-outline" size={19} color={C.primary} />
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dailyScrollRow}
            >
              {dailyAnalytics.map((d, idx) => {
                const countVal = Number(d.total ?? d.applications ?? d.count ?? 0);
                const approvedVal = Number(d.approved ?? 0);
                const dateLabel = d.date
                  ? new Date(d.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
                  : d.day || `D${idx + 1}`;
                return (
                  <View key={`${dateLabel}-${idx}`} style={styles.dailyPill}>
                    <Text style={styles.dailyDate}>{dateLabel}</Text>
                    <Text style={styles.dailyCount}>{countVal}</Text>
                    <Text style={styles.dailyApproved}>{approvedVal} appr.</Text>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Multi-Category Report Generator & Export Center (Full Website Parity) */}
        <View
          style={styles.sectionCard}
          onLayout={(e) => setExportCenterY(e.nativeEvent.layout.y)}
        >
          <View style={styles.exportHeaderWrap}>
            <View style={styles.exportHeaderText}>
              <Text style={styles.exportCenterTitle}>
                Multi-Category Report Generator & Export Center
              </Text>
              <Text style={styles.exportCenterSub}>
                Select category, customize filters, preview masked data, and download Excel (.xlsx) reports
              </Text>
            </View>
            <TouchableOpacity
              style={styles.multiSheetBtn}
              onPress={() => handleDownloadExcel('complete')}
              disabled={exportingType !== null}
            >
              <Ionicons name="layers-outline" size={16} color="#FFFFFF" />
              <Text style={styles.multiSheetBtnText}>Multi-Sheet Workbook</Text>
            </TouchableOpacity>
          </View>

          {/* 6 Report Category Tabs */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryTabsRow}
          >
            {REPORT_CATEGORIES.map((tab) => {
              const active = exportReportType === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.categoryTabBtn, active && styles.categoryTabBtnActive]}
                  onPress={() => handleCategoryChange(tab.id)}
                >
                  <Ionicons
                    name={tab.icon}
                    size={16}
                    color={active ? '#FFFFFF' : C.textMid}
                  />
                  <Text
                    style={[
                      styles.categoryTabText,
                      active && styles.categoryTabTextActive,
                    ]}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Employee Report Format Variant Selector (Summary vs Detailed) */}
          {exportReportType === 'employees' && (
            <View style={styles.variantBox}>
              <Text style={styles.fieldLabel}>Employee Report Format:</Text>
              <View style={styles.variantRow}>
                <TouchableOpacity
                  style={[
                    styles.variantBtn,
                    employeeVariant === 'summary' && styles.variantBtnActive,
                  ]}
                  onPress={() => setEmployeeVariant('summary')}
                >
                  <Ionicons
                    name={employeeVariant === 'summary' ? 'radio-button-on' : 'radio-button-off'}
                    size={16}
                    color={employeeVariant === 'summary' ? C.primary : C.textMid}
                  />
                  <Text
                    style={[
                      styles.variantBtnText,
                      employeeVariant === 'summary' && { color: C.primary, fontWeight: '700' },
                    ]}
                  >
                    Summary Report (Employee Master)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.variantBtn,
                    employeeVariant === 'detailed' && styles.variantBtnActive,
                  ]}
                  onPress={() => setEmployeeVariant('detailed')}
                >
                  <Ionicons
                    name={employeeVariant === 'detailed' ? 'radio-button-on' : 'radio-button-off'}
                    size={16}
                    color={employeeVariant === 'detailed' ? C.primary : C.textMid}
                  />
                  <Text
                    style={[
                      styles.variantBtnText,
                      employeeVariant === 'detailed' && { color: C.primary, fontWeight: '700' },
                    ]}
                  >
                    Detailed Report (Employee + Linked Customers)
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Filter Grid */}
          <View style={styles.generatorFilterGrid}>
            <View style={styles.filterRowTwoCol}>
              <View style={styles.filterFieldHalf}>
                <Text style={styles.fieldLabel}>From Date</Text>
                <TextInput
                  style={styles.input}
                  value={reportFilters.from_date}
                  onChangeText={(txt) =>
                    setReportFilters((prev) => ({ ...prev, from_date: txt }))
                  }
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={C.textLight}
                />
              </View>
              <View style={styles.filterFieldHalf}>
                <Text style={styles.fieldLabel}>To Date</Text>
                <TextInput
                  style={styles.input}
                  value={reportFilters.to_date}
                  onChangeText={(txt) =>
                    setReportFilters((prev) => ({ ...prev, to_date: txt }))
                  }
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={C.textLight}
                />
              </View>
            </View>

            <View style={styles.filterRowTwoCol}>
              <View style={styles.filterFieldHalf}>
                <Text style={styles.fieldLabel}>Status Filter</Text>
                <TouchableOpacity
                  style={styles.pickerTrigger}
                  onPress={() =>
                    openPicker(
                      'Select Status Filter',
                      STATUS_OPTIONS,
                      reportFilters.status,
                      (val) => setReportFilters((prev) => ({ ...prev, status: val }))
                    )
                  }
                >
                  <Text style={styles.pickerTriggerText} numberOfLines={1}>
                    {STATUS_OPTIONS.find((s) => s.key === reportFilters.status)?.label || 'All Statuses'}
                  </Text>
                  <Ionicons name="chevron-down" size={15} color={C.textMid} />
                </TouchableOpacity>
              </View>

              <View style={styles.filterFieldHalf}>
                <Text style={styles.fieldLabel}>Designation</Text>
                <TouchableOpacity
                  style={styles.pickerTrigger}
                  onPress={() =>
                    openPicker(
                      'Select Designation',
                      DESIGNATION_OPTIONS,
                      reportFilters.designation,
                      (val) => setReportFilters((prev) => ({ ...prev, designation: val }))
                    )
                  }
                >
                  <Text style={styles.pickerTriggerText} numberOfLines={1}>
                    {DESIGNATION_OPTIONS.find((d) => d.key === reportFilters.designation)?.label ||
                      'All Designations'}
                  </Text>
                  <Ionicons name="chevron-down" size={15} color={C.textMid} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.filterRowTwoCol}>
              <View style={styles.filterFieldHalf}>
                <Text style={styles.fieldLabel}>Department</Text>
                <TextInput
                  style={styles.input}
                  value={reportFilters.department}
                  onChangeText={(txt) =>
                    setReportFilters((prev) => ({ ...prev, department: txt }))
                  }
                  placeholder="e.g. Sales, Ops"
                  placeholderTextColor={C.textLight}
                />
              </View>
              <View style={styles.filterFieldHalf}>
                <Text style={styles.fieldLabel}>Branch</Text>
                <TextInput
                  style={styles.input}
                  value={reportFilters.branch}
                  onChangeText={(txt) =>
                    setReportFilters((prev) => ({ ...prev, branch: txt }))
                  }
                  placeholder="e.g. Mumbai, Pune"
                  placeholderTextColor={C.textLight}
                />
              </View>
            </View>

            <View style={styles.filterFieldFull}>
              <Text style={styles.fieldLabel}>Search Keyword</Text>
              <View style={styles.searchInputWrap}>
                <Ionicons name="search-outline" size={16} color={C.textLight} />
                <TextInput
                  style={styles.searchInput}
                  value={reportFilters.search}
                  onChangeText={(txt) =>
                    setReportFilters((prev) => ({ ...prev, search: txt }))
                  }
                  placeholder="Name, Code, Mobile, Email..."
                  placeholderTextColor={C.textLight}
                />
                {reportFilters.search.length > 0 && (
                  <TouchableOpacity
                    onPress={() => setReportFilters((prev) => ({ ...prev, search: '' }))}
                  >
                    <Ionicons name="close-circle" size={16} color={C.textLight} />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          {/* Generator Action Bar */}
          <View style={styles.generatorActionsRow}>
            <TouchableOpacity style={styles.clearFilterBtn} onPress={handleClearReportFilters}>
              <Text style={styles.clearFilterBtnText}>Clear Filters</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.previewBtn,
                exportReportType === 'complete' && styles.disabledBtn,
              ]}
              onPress={() => handleFetchPreview()}
              disabled={previewLoading || exportReportType === 'complete'}
            >
              {previewLoading ? (
                <ActivityIndicator size="small" color={C.primary} />
              ) : (
                <Ionicons name="eye-outline" size={16} color={C.primary} />
              )}
              <Text style={styles.previewBtnText}>
                {previewLoading ? 'Loading...' : 'Preview Report Data'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.downloadExcelBtn}
              onPress={() => handleDownloadExcel()}
              disabled={exportingType !== null}
            >
              {exportingType === 'excel' ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="document-outline" size={16} color="#FFFFFF" />
              )}
              <Text style={styles.downloadExcelBtnText}>
                {exportingType === 'excel' ? 'Downloading...' : 'Download Excel (.xlsx)'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.csvBtn}
              onPress={handleDownloadCsv}
              disabled={exportingType !== null}
            >
              {exportingType === 'csv' ? (
                <ActivityIndicator size="small" color={C.primaryDark} />
              ) : (
                <Ionicons name="download-outline" size={16} color={isDark ? C.accent : C.primaryDark} />
              )}
              <Text style={styles.csvBtnText}>
                {exportingType === 'csv' ? 'Exporting...' : 'Apps CSV'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Masked Fields Security Notice (matching website) */}
          <View style={styles.maskedNoticeBox}>
            <Ionicons name="lock-closed-outline" size={15} color={C.primary} />
            <Text style={styles.maskedNoticeText}>
              <Text style={{ fontWeight: '700', color: C.text }}>Masked Fields: </Text>
              PAN (XXXXXX1234), Aadhaar (XXXX-XXXX-1234), Bank Account (XXXX1234)
            </Text>
          </View>

          {/* Live Data Preview Area */}
          {exportReportType === 'complete' ? (
            <View style={styles.completeExportBanner}>
              <Ionicons name="layers" size={34} color={C.primary} />
              <Text style={styles.completeBannerTitle}>
                Multi-Sheet Complete System Export Ready
              </Text>
              <Text style={styles.completeBannerSub}>
                Includes Executive Summary KPIs, Employee Master, Customer Leads, Admin Roster,
                Partner Directory, and Application Logs across separate Excel worksheets with masked PII.
              </Text>
              <TouchableOpacity
                style={[styles.downloadExcelBtn, { marginTop: 12 }]}
                onPress={() => handleDownloadExcel('complete')}
                disabled={exportingType !== null}
              >
                <Ionicons name="download-outline" size={16} color="#FFFFFF" />
                <Text style={styles.downloadExcelBtnText}>Generate Complete System Workbook (.xlsx)</Text>
              </TouchableOpacity>
            </View>
          ) : previewError ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={18} color={C.error} />
              <Text style={styles.errorBannerText}>{previewError}</Text>
            </View>
          ) : previewData.length > 0 ? (
            <View style={styles.previewTableWrapper}>
              <View style={styles.previewMetaBar}>
                <Text style={styles.previewMetaText}>
                  {activeCategoryObj.label}: Showing {Math.min(50, previewData.length)} of{' '}
                  {previewCount} matching records
                </Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View>
                  <View style={styles.tableHeaderRow}>
                    <Text style={[styles.thCell, { width: 42 }]}>#</Text>
                    <Text style={[styles.thCell, { width: 110 }]}>ID / Code</Text>
                    <Text style={[styles.thCell, { width: 150 }]}>Full Name</Text>
                    <Text style={[styles.thCell, { width: 115 }]}>Mobile</Text>
                    <Text style={[styles.thCell, { width: 185 }]}>Email</Text>
                    <Text style={[styles.thCell, { width: 140 }]}>Designation / Role</Text>
                    <Text style={[styles.thCell, { width: 120 }]}>PAN (Masked)</Text>
                    <Text style={[styles.thCell, { width: 100 }]}>Status</Text>
                    <Text style={[styles.thCell, { width: 110 }]}>Created Date</Text>
                  </View>

                  {(previewPageSize === 'ALL'
                    ? previewData
                    : previewData.slice((previewPage - 1) * previewPageSize, previewPage * previewPageSize)
                  ).map((row, idx) => {
                    const rowIndex =
                      previewPageSize === 'ALL' ? idx : (previewPage - 1) * previewPageSize + idx;
                    const rowCode =
                      row.employee_code ||
                      row.customer_code ||
                      row.partner_code ||
                      row.admin_id ||
                      row.application_number ||
                      `#${rowIndex + 1}`;
                    const rowName =
                      row.employee_name ||
                      row.full_name ||
                      row.customer_name ||
                      row.partner_name ||
                      '—';
                    const rowRole =
                      row.designation || row.role || row.product_name || row.company_name || '—';
                    const rowPan = row.pan_masked || row.pan_number || '—';
                    const rowDate = row.created_at
                      ? new Date(row.created_at).toLocaleDateString('en-IN')
                      : '—';
                    const statusColors = getStatusPillColors(row.status, isDark, C);

                    return (
                      <View
                        key={`${rowCode}-${idx}`}
                        style={[styles.tableDataRow, idx % 2 === 1 && styles.tableDataRowAlt]}
                      >
                        <Text style={[styles.tdCell, { width: 42, color: C.textLight }]}>
                          {rowIndex + 1}
                        </Text>
                        <Text
                          style={[
                            styles.tdCell,
                            { width: 110, fontWeight: '700', color: C.primary },
                          ]}
                          numberOfLines={1}
                        >
                          {rowCode}
                        </Text>
                        <Text
                          style={[styles.tdCell, { width: 150, fontWeight: '600' }]}
                          numberOfLines={1}
                        >
                          {rowName}
                        </Text>
                        <Text style={[styles.tdCell, { width: 115 }]} numberOfLines={1}>
                          {row.mobile || row.customer_mobile || '—'}
                        </Text>
                        <Text
                          style={[styles.tdCell, { width: 185, color: C.textMid }]}
                          numberOfLines={1}
                        >
                          {row.email || '—'}
                        </Text>
                        <Text
                          style={[styles.tdCell, { width: 140, color: C.textMid }]}
                          numberOfLines={1}
                        >
                          {rowRole}
                        </Text>
                        <Text style={[styles.tdCell, { width: 120 }]} numberOfLines={1}>
                          {rowPan}
                        </Text>
                        <View style={{ width: 100, justifyContent: 'center' }}>
                          <View
                            style={[styles.statusBadge, { backgroundColor: statusColors.bg }]}
                          >
                            <Text style={[styles.statusBadgeText, { color: statusColors.text }]}>
                              {(row.status || 'ACTIVE').toUpperCase()}
                            </Text>
                          </View>
                        </View>
                        <Text
                          style={[styles.tdCell, { width: 110, color: C.textMid }]}
                          numberOfLines={1}
                        >
                          {rowDate}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>

              {/* Preview Pagination */}
              <View style={styles.paginationBox}>
                <View style={styles.limitRow}>
                  <Text style={styles.limitLabel}>Show:</Text>
                  {([10, 25, 50, 'ALL'] as const).map((sz) => (
                    <TouchableOpacity
                      key={String(sz)}
                      style={[styles.limitPill, previewPageSize === sz && styles.limitPillActive]}
                      onPress={() => {
                        setPreviewPageSize(sz);
                        setPreviewPage(1);
                      }}
                    >
                      <Text style={[styles.limitPillText, previewPageSize === sz && styles.limitPillTextActive]}>
                        {sz === 'ALL' ? 'All' : sz}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {previewPageSize !== 'ALL' && Math.ceil(previewData.length / previewPageSize) > 1 && (
                  <View style={styles.pageNavRow}>
                    <TouchableOpacity
                      disabled={previewPage <= 1}
                      onPress={() => setPreviewPage((p) => Math.max(1, p - 1))}
                      style={[styles.pageBtn, previewPage <= 1 && styles.pageBtnDisabled]}
                    >
                      <Text style={styles.pageBtnText}>Previous</Text>
                    </TouchableOpacity>
                    <Text style={styles.pageInfo}>
                      Page {previewPage} of {Math.ceil(previewData.length / previewPageSize)} ({previewData.length})
                    </Text>
                    <TouchableOpacity
                      disabled={previewPage >= Math.ceil(previewData.length / previewPageSize)}
                      onPress={() => setPreviewPage((p) => Math.min(Math.ceil(previewData.length / previewPageSize), p + 1))}
                      style={[
                        styles.pageBtn,
                        previewPage >= Math.ceil(previewData.length / previewPageSize) && styles.pageBtnDisabled,
                      ]}
                    >
                      <Text style={styles.pageBtnText}>Next</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          ) : (
            <View style={styles.emptyPreviewBox}>
              <Ionicons name="document-text-outline" size={28} color={C.textLight} />
              <Text style={styles.emptyPreviewText}>
                {hasRequestedPreview
                  ? 'No matching records found for selected filters.'
                  : 'Click "Preview Report Data" above to verify records matching your filters before downloading.'}
              </Text>
            </View>
          )}
        </View>

        {/* Top Performing Partners & Employees Leaderboard (Full Website Parity) */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Top Performing Partners & Employees</Text>
              <Text style={styles.sectionSub}>
                Best performers by approved applications & incentives earned
              </Text>
            </View>
            <View style={[styles.kpiIconBox, { backgroundColor: C.successSoft }]}>
              <Ionicons name="trophy-outline" size={18} color={isDark ? C.accent : '#15803D'} />
            </View>
          </View>

          {topEmployeesList.length === 0 ? (
            <View style={styles.emptyPreviewBox}>
              <Ionicons name="people-outline" size={26} color={C.textLight} />
              <Text style={styles.emptyPreviewText}>
                No partner or employee performance data available for this period.
              </Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View>
                <View style={styles.tableHeaderRow}>
                  <Text style={[styles.thCell, { width: 64 }]}>Rank</Text>
                  <Text style={[styles.thCell, { width: 170 }]}>Name</Text>
                  <Text style={[styles.thCell, { width: 95 }]}>Type</Text>
                  <Text style={[styles.thCell, { width: 120 }]}>Role / Designation</Text>
                  <Text style={[styles.thCell, { width: 90 }]}>Applications</Text>
                  <Text style={[styles.thCell, { width: 85 }]}>Approved</Text>
                  <Text style={[styles.thCell, { width: 130, textAlign: 'right' }]}>
                    Incentives / Comm.
                  </Text>
                </View>

                {topEmployeesList.map((item, index) => {
                  const rankBadge =
                    index === 0
                      ? '🥇 1'
                      : index === 1
                      ? '🥈 2'
                      : index === 2
                      ? '🥉 3'
                      : `#${index + 1}`;
                  const isPartner = (item.type || 'Partner') === 'Partner';
                  const appCount = item.applications ?? item.total_apps ?? 0;
                  const approvedCount = item.approved ?? item.approved_apps ?? 0;
                  const commissionVal = Number(
                    item.commission ?? item.total_commission ?? item.incentives ?? 0
                  );
                  const codeLabel = item.partner_code || item.employee_code || item.id || 'N/A';

                  return (
                    <View
                      key={`${codeLabel}-${index}`}
                      style={[styles.tableDataRow, index % 2 === 1 && styles.tableDataRowAlt]}
                    >
                      <Text
                        style={[
                          styles.tdCell,
                          { width: 64, fontWeight: '700', color: C.text },
                        ]}
                      >
                        {rankBadge}
                      </Text>
                      <View style={{ width: 170, justifyContent: 'center' }}>
                        <Text
                          style={{ fontSize: 13, fontWeight: '700', color: C.text }}
                          numberOfLines={1}
                        >
                          {item.name || 'Partner / Employee'}
                        </Text>
                        <Text
                          style={{ fontSize: 11, color: C.textMid }}
                          numberOfLines={1}
                        >
                          ID: {codeLabel}
                        </Text>
                      </View>
                      <View style={{ width: 95, justifyContent: 'center' }}>
                        <View
                          style={[
                            styles.statusBadge,
                            {
                              backgroundColor: isPartner
                                ? C.primarySoft
                                : isDark
                                ? 'rgba(139, 92, 246, 0.2)'
                                : '#EDE9FE',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusBadgeText,
                              {
                                color: isPartner
                                  ? C.primary
                                  : isDark
                                  ? '#C4B5FD'
                                  : '#6D28D9',
                              },
                            ]}
                          >
                            {item.type || 'Partner'}
                          </Text>
                        </View>
                      </View>
                      <View style={{ width: 120, justifyContent: 'center' }}>
                        <Text
                          style={{ fontSize: 12, fontWeight: '600', color: C.textMid }}
                          numberOfLines={1}
                        >
                          {item.role || item.designation || 'Partner'}
                        </Text>
                      </View>
                      <Text
                        style={[styles.tdCell, { width: 90, fontWeight: '700' }]}
                      >
                        {appCount}
                      </Text>
                      <Text
                        style={[
                          styles.tdCell,
                          {
                            width: 85,
                            fontWeight: '700',
                            color: isDark ? C.accent : '#15803D',
                          },
                        ]}
                      >
                        {approvedCount}
                      </Text>
                      <Text
                        style={[
                          styles.tdCell,
                          {
                            width: 130,
                            textAlign: 'right',
                            fontWeight: '700',
                            color: C.primary,
                          },
                        ]}
                      >
                        ₹{commissionVal.toLocaleString('en-IN')}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          )}
        </View>
      </ScrollView>

      {/* Reusable Selection Modal */}
      <Modal
        visible={pickerModal.visible}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerModal((prev) => ({ ...prev, visible: false }))}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setPickerModal((prev) => ({ ...prev, visible: false }))}
        >
          <View style={styles.modalSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{pickerModal.title}</Text>
              <TouchableOpacity
                onPress={() => setPickerModal((prev) => ({ ...prev, visible: false }))}
              >
                <Ionicons name="close" size={20} color={C.textMid} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={pickerModal.options}
              keyExtractor={(item) => item.key}
              renderItem={({ item }) => {
                const isSelected = pickerModal.selected === item.key;
                return (
                  <TouchableOpacity
                    style={[styles.modalOption, isSelected && styles.modalOptionActive]}
                    onPress={() => {
                      pickerModal.onSelect(item.key);
                      setPickerModal((prev) => ({ ...prev, visible: false }));
                    }}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        isSelected && { color: C.primary, fontWeight: '700' },
                      ]}
                    >
                      {item.label}
                    </Text>
                    {isSelected && <Ionicons name="checkmark" size={18} color={C.primary} />}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const createThemedStyles = (isDark: boolean, C: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: C.bg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      gap: 10,
    },
    iconBtn: {
      width: 38,
      height: 38,
      borderRadius: 10,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTextWrap: {
      flex: 1,
    },
    headerTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: C.text,
    },
    headerSubtitle: {
      fontSize: 12,
      color: C.textMid,
      marginTop: 1,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      padding: spacing.md,
      paddingBottom: 40,
      gap: 14,
    },
    topControlsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      alignItems: 'center',
    },
    controlSelectBtn: {
      flex: 1,
      minWidth: 140,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    controlSelectText: {
      flex: 1,
      fontSize: 13,
      fontWeight: '600',
      color: C.text,
    },
    controlOutlineBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    controlOutlineText: {
      fontSize: 13,
      fontWeight: '600',
      color: C.text,
    },
    exportCenterJumpBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.primary,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    exportCenterJumpText: {
      fontSize: 13,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    filterDrawer: {
      backgroundColor: C.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: C.border,
      padding: 14,
      gap: 12,
    },
    filterDrawerHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    filterDrawerTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: C.text,
    },
    filterRowTwoCol: {
      flexDirection: 'row',
      gap: 10,
    },
    filterFieldHalf: {
      flex: 1,
    },
    filterFieldFull: {
      width: '100%',
    },
    fieldLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: C.textMid,
      marginBottom: 5,
    },
    input: {
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 9,
      fontSize: 13,
      color: C.text,
    },
    pickerTrigger: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 10,
      gap: 6,
    },
    pickerTriggerText: {
      flex: 1,
      fontSize: 13,
      color: C.text,
      fontWeight: '500',
    },
    applyFilterBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: C.primary,
      borderRadius: 10,
      paddingVertical: 11,
    },
    applyFilterBtnText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEE2E2',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#FECACA',
      borderRadius: 10,
      padding: 12,
    },
    errorBannerText: {
      flex: 1,
      fontSize: 13,
      color: C.error,
      fontWeight: '500',
    },
    loadingCard: {
      backgroundColor: C.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: C.border,
      padding: 28,
      alignItems: 'center',
      gap: 10,
    },
    loadingText: {
      fontSize: 13,
      color: C.textMid,
    },
    kpiScrollRow: {
      gap: 10,
      paddingVertical: 2,
    },
    kpiCard: {
      width: 152,
      backgroundColor: C.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: C.border,
      padding: 13,
    },
    kpiTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    kpiIconBox: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    growthPill: {
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 999,
    },
    growthText: {
      fontSize: 11,
      fontWeight: '700',
    },
    kpiValue: {
      fontSize: 20,
      fontWeight: '800',
      color: C.text,
    },
    kpiLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: C.textMid,
      marginTop: 2,
    },
    quickNavRow: {
      gap: 8,
    },
    quickNavChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    quickNavText: {
      fontSize: 12,
      fontWeight: '600',
      color: C.text,
    },
    analyticsGrid: {
      gap: 14,
    },
    sectionCard: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      padding: 15,
      gap: 12,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    sectionTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: C.text,
    },
    sectionSub: {
      fontSize: 12,
      color: C.textMid,
      marginTop: 2,
    },
    barsList: {
      gap: 10,
    },
    progressItem: {
      gap: 5,
    },
    progressLabelRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    progressName: {
      fontSize: 13,
      fontWeight: '600',
      color: C.text,
    },
    progressMeta: {
      fontSize: 12,
      fontWeight: '600',
      color: C.textMid,
    },
    progressTrack: {
      height: 8,
      borderRadius: 999,
      backgroundColor: C.bgSecondary,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      borderRadius: 999,
    },
    dailyScrollRow: {
      gap: 8,
    },
    dailyPill: {
      minWidth: 76,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 12,
      padding: 10,
      alignItems: 'center',
    },
    dailyDate: {
      fontSize: 11,
      fontWeight: '600',
      color: C.textMid,
    },
    dailyCount: {
      fontSize: 16,
      fontWeight: '800',
      color: C.primary,
      marginVertical: 2,
    },
    dailyApproved: {
      fontSize: 10,
      fontWeight: '600',
      color: isDark ? C.accent : '#15803D',
    },
    exportHeaderWrap: {
      gap: 10,
    },
    exportHeaderText: {
      gap: 3,
    },
    exportCenterTitle: {
      fontSize: 16,
      fontWeight: '800',
      color: C.text,
    },
    exportCenterSub: {
      fontSize: 12,
      color: C.textMid,
      lineHeight: 17,
    },
    multiSheetBtn: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.primaryDark,
      borderRadius: 10,
      paddingHorizontal: 13,
      paddingVertical: 9,
    },
    multiSheetBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
    categoryTabsRow: {
      gap: 8,
      paddingVertical: 2,
    },
    categoryTabBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    categoryTabBtnActive: {
      backgroundColor: C.primary,
      borderColor: C.primary,
    },
    categoryTabText: {
      fontSize: 12,
      fontWeight: '600',
      color: C.textMid,
    },
    categoryTabTextActive: {
      color: '#FFFFFF',
      fontWeight: '700',
    },
    variantBox: {
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 12,
      padding: 12,
      gap: 6,
    },
    variantRow: {
      gap: 8,
    },
    variantBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 9,
    },
    variantBtnActive: {
      borderColor: C.primary,
      backgroundColor: C.primarySoft,
    },
    variantBtnText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '600',
      color: C.text,
    },
    generatorFilterGrid: {
      gap: 10,
    },
    searchInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 4,
    },
    searchInput: {
      flex: 1,
      fontSize: 13,
      color: C.text,
      paddingVertical: 7,
    },
    generatorActionsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      alignItems: 'center',
    },
    clearFilterBtn: {
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    clearFilterBtnText: {
      fontSize: 12,
      fontWeight: '600',
      color: C.textMid,
    },
    previewBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.primarySoft,
      borderWidth: 1,
      borderColor: C.primary,
      borderRadius: 10,
      paddingHorizontal: 13,
      paddingVertical: 10,
    },
    previewBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: C.primary,
    },
    disabledBtn: {
      opacity: 0.45,
    },
    downloadExcelBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: C.primary,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    downloadExcelBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: '#FFFFFF',
    },
    csvBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.successSoft,
      borderWidth: 1,
      borderColor: C.accent,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    csvBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: isDark ? C.accent : C.primaryDark,
    },
    maskedNoticeBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 9,
    },
    maskedNoticeText: {
      flex: 1,
      fontSize: 11,
      color: C.textMid,
      lineHeight: 16,
    },
    completeExportBanner: {
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      borderStyle: 'dashed',
      borderRadius: 12,
      padding: 20,
      alignItems: 'center',
    },
    completeBannerTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: C.text,
      marginTop: 8,
      textAlign: 'center',
    },
    completeBannerSub: {
      fontSize: 12,
      color: C.textMid,
      textAlign: 'center',
      marginTop: 4,
      lineHeight: 17,
    },
    previewTableWrapper: {
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 12,
      overflow: 'hidden',
    },
    previewMetaBar: {
      backgroundColor: C.primarySoft,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
    },
    previewMetaText: {
      fontSize: 12,
      fontWeight: '700',
      color: C.primary,
    },
    tableHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.bgSecondary,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      paddingHorizontal: 10,
      paddingVertical: 10,
    },
    thCell: {
      fontSize: 11,
      fontWeight: '700',
      color: C.textMid,
      textTransform: 'uppercase',
    },
    tableDataRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      borderBottomWidth: 1,
      borderBottomColor: C.borderLight,
      paddingHorizontal: 10,
      paddingVertical: 10,
    },
    tableDataRowAlt: {
      backgroundColor: isDark ? C.bgTertiary : '#F8FAFC',
    },
    tdCell: {
      fontSize: 12,
      color: C.text,
      paddingRight: 6,
    },
    statusBadge: {
      alignSelf: 'flex-start',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
    },
    statusBadgeText: {
      fontSize: 10,
      fontWeight: '700',
    },
    emptyPreviewBox: {
      backgroundColor: C.bgSecondary,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      padding: 20,
      alignItems: 'center',
      gap: 6,
    },
    emptyPreviewText: {
      fontSize: 12,
      color: C.textMid,
      textAlign: 'center',
      lineHeight: 18,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 23, 42, 0.55)',
      justifyContent: 'center',
      paddingHorizontal: 24,
    },
    modalSheet: {
      backgroundColor: C.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: C.border,
      maxHeight: '70%',
      overflow: 'hidden',
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
    },
    modalTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: C.text,
    },
    modalOption: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 13,
      borderBottomWidth: 1,
      borderBottomColor: C.borderLight,
    },
    modalOptionActive: {
      backgroundColor: C.primarySoft,
    },
    modalOptionText: {
      fontSize: 14,
      color: C.text,
    },
    paginationBox: {
      padding: 12,
      borderTopWidth: 1,
      borderTopColor: C.border,
      backgroundColor: C.card,
      gap: 10,
    },
    limitRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexWrap: 'wrap',
    },
    limitLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: C.textMid,
    },
    limitPill: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
    },
    limitPillActive: {
      backgroundColor: C.primary,
      borderColor: C.primary,
    },
    limitPillText: {
      fontSize: 12,
      fontWeight: '700',
      color: C.textMid,
    },
    limitPillTextActive: {
      color: '#FFFFFF',
    },
    pageNavRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    pageBtn: {
      backgroundColor: C.primary,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 6,
    },
    pageBtnDisabled: {
      opacity: 0.45,
    },
    pageBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
    pageInfo: {
      fontSize: 12,
      fontWeight: '600',
      color: C.textMid,
    },
  });
