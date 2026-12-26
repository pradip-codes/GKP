import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import apiClient from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { colors as lightThemeColors, darkColors, ThemeColors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { buildCsvString, exportCsvFile, isInsuranceRow, maskMobileLast4, maskPanLast4 } from '../../utils/csvExport';

type ReportTabId =
  | 'dashboard'
  | 'applications'
  | 'customers'
  | 'wallet'
  | 'commission'
  | 'team'
  | 'withdrawals'
  | 'products'
  | 'banks';

const REPORT_TABS: {
  id: ReportTabId;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'dashboard', label: 'Dashboard Overview', icon: 'grid-outline' },
  { id: 'applications', label: 'Applications', icon: 'document-text-outline' },
  { id: 'customers', label: 'Customers', icon: 'people-outline' },
  { id: 'wallet', label: 'Wallet Ledger', icon: 'wallet-outline' },
  { id: 'commission', label: 'Commission Ledger', icon: 'trending-up-outline' },
  { id: 'team', label: 'Team Downline', icon: 'git-network-outline' },
  { id: 'withdrawals', label: 'Withdrawals', icon: 'business-outline' },
  { id: 'products', label: 'Products', icon: 'apps-outline' },
  { id: 'banks', label: 'Bank Partners', icon: 'pie-chart-outline' },
];

const DATE_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'year', label: 'This Year' },
  { id: 'custom', label: 'Custom Range' },
];

export default function PartnerReportsScreen() {
  const insets = useSafeAreaInsets();
  const { user, userRole } = useAuth();
  const { isDark } = useTheme();
  const baseC = isDark ? darkColors : lightThemeColors;
  const C = useMemo(
    () => ({
      ...baseC,
      primary: '#0D5CAB',
      bg: isDark ? '#0B1220' : '#F4F7FB',
      bgSecondary: isDark ? '#152238' : '#EFF6FF',
      border: isDark ? '#1E3A5F' : '#DCE6F2',
    }),
    [baseC, isDark]
  );
  const styles = useMemo(() => createThemedStyles(isDark, C), [isDark, C]);

  const [activeTab, setActiveTab] = useState<ReportTabId>('dashboard');
  const [datePreset, setDatePreset] = useState('month');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'excel' | null>(null);
  const [reportData, setReportData] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if ((userRole || '').toUpperCase() === 'TEAM_MEMBER') {
      router.replace('/(app)/partner-dashboard' as any);
    }
  }, [userRole]);

  const fetchReport = useCallback(
    async (isRefresh = false) => {
      if (!user) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg('');

      try {
        const params: Record<string, string> = { date_preset: datePreset };
        if (datePreset === 'custom') {
          if (fromDate.trim()) params.from_date = fromDate.trim();
          if (toDate.trim()) params.to_date = toDate.trim();
        }
        if (search.trim()) params.search = search.trim();

        const res = await apiClient.get(`/reports/${activeTab}`, { params });
        if (res.data?.success) {
          setReportData(res.data.data);
        } else {
          setReportData(null);
          setErrorMsg(res.data?.message || 'Failed to load report');
        }
      } catch (err: any) {
        setReportData(null);
        setErrorMsg(
          err?.response?.data?.message || err?.message || 'Failed to load partner report'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, activeTab, datePreset, fromDate, toDate, search]
  );

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handleExport = async (format: 'csv' | 'excel') => {
    setExportingFormat(format);
    try {
      const list = Array.isArray(reportData)
        ? reportData
        : Array.isArray(reportData?.rows)
        ? reportData.rows
        : Array.isArray(reportData?.applications)
        ? reportData.applications
        : reportData && typeof reportData === 'object'
        ? [reportData]
        : [];
      if (list.length === 0) {
        Alert.alert('No Data', 'No report records available to export for the current filters.');
        return;
      }
      // Best-effort log export event on backend to match website audit trail
      apiClient.post('/reports/export', {
        report_type: activeTab,
        format,
        date_preset: datePreset,
        from_date: fromDate.trim() || undefined,
        to_date: toDate.trim() || undefined,
      }).catch(() => {});

      const isSuperAdmin = ['SUPER_ADMIN', 'SUPERADMIN'].includes(String(user?.role || '').toUpperCase());
      const keys = Object.keys(list[0] || {}).filter((k) => k !== 'is_insurance'); // only used for masking
      const headers = keys.map((k) => k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
      const rows = list.map((row: any) =>
        keys.map((k) => {
          const kl = k.toLowerCase();
          if (kl.includes('mobile') || kl === 'phone') return maskMobileLast4(row[k], isSuperAdmin && !isInsuranceRow(row));
          if (kl.includes('pan')) return maskPanLast4(row[k], isSuperAdmin && !isInsuranceRow(row));
          return row[k] ?? '';
        })
      );
      const csv = buildCsvString(headers, rows);
      const dateStr = new Date().toISOString().split('T')[0];
      const ext = format === 'excel' ? 'csv' : 'csv';
      await exportCsvFile(
        `partner_${activeTab}_report_${dateStr}.${ext}`,
        csv,
        `Export ${activeTab} (${format.toUpperCase()})`
      );
    } catch (err: any) {
      Alert.alert(
        'Export Error',
        err?.response?.data?.message || err?.message || 'Failed to generate export file'
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const rowsList = Array.isArray(reportData) ? reportData : [];
  const columnKeys = rowsList.length > 0 ? Object.keys(rowsList[0] || {}).slice(0, 7) : [];

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchReport(true)}
            colors={[C.primary]}
            tintColor={C.primary}
          />
        }
      >
        {/* Export Action Row */}
        <View style={styles.exportRow}>
          <TouchableOpacity
            style={styles.exportOutlineBtn}
            onPress={() => handleExport('csv')}
            disabled={exportingFormat !== null}
          >
            {exportingFormat === 'csv' ? (
              <ActivityIndicator size="small" color={C.primary} />
            ) : (
              <Ionicons name="cloud-download-outline" size={16} color={C.primary} />
            )}
            <Text style={styles.exportOutlineText}>Export CSV</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.exportPrimaryBtn}
            onPress={() => handleExport('excel')}
            disabled={exportingFormat !== null}
          >
            {exportingFormat === 'excel' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="cloud-download-outline" size={16} color="#FFFFFF" />
            )}
            <Text style={styles.exportPrimaryText}>Export Excel</Text>
          </TouchableOpacity>
        </View>

        {/* Universal Filter Card */}
        <View style={styles.filterCard}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.presetRow}
          >
            {DATE_PRESETS.map((p) => {
              const active = datePreset === p.id;
              return (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.presetBtn, active && styles.presetBtnActive]}
                  onPress={() => setDatePreset(p.id)}
                >
                  <Text style={[styles.presetText, active && styles.presetTextActive]}>
                    {p.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {datePreset === 'custom' && (
            <View style={styles.customDatesRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={fromDate}
                onChangeText={setFromDate}
                placeholder="From (YYYY-MM-DD)"
                placeholderTextColor={C.textLight}
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={toDate}
                onChangeText={setToDate}
                placeholder="To (YYYY-MM-DD)"
                placeholderTextColor={C.textLight}
              />
            </View>
          )}

          <View style={styles.searchWrap}>
            <Ionicons name="search-outline" size={17} color={C.textLight} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Search report records..."
              placeholderTextColor={C.textLight}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')}>
                <Ionicons name="close-circle" size={17} color={C.textLight} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* 9 Report Navigation Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
        >
          {REPORT_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
                onPress={() => setActiveTab(tab.id)}
              >
                <Ionicons
                  name={tab.icon}
                  size={15}
                  color={active ? C.primary : C.textLight}
                />
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {errorMsg ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle-outline" size={18} color={C.error} />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {/* Content Body */}
        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={C.primary} />
            <Text style={styles.loadingText}>Loading report payload...</Text>
          </View>
        ) : activeTab === 'dashboard' ? (
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>TOTAL APPLICATIONS</Text>
              <Text style={styles.kpiValue}>{reportData?.applications || 0}</Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>APPROVED APPLICATIONS</Text>
              <Text
                style={[styles.kpiValue, { color: isDark ? C.accent : '#15803D' }]}
              >
                {reportData?.approved || 0}
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>REJECTED APPLICATIONS</Text>
              <Text style={[styles.kpiValue, { color: C.error }]}>
                {reportData?.rejected || 0}
              </Text>
            </View>

            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>LIFETIME COMMISSION</Text>
              <Text style={[styles.kpiValue, { color: C.primary }]}>
                ₹{parseFloat(String(reportData?.commission || 0)).toLocaleString('en-IN')}
              </Text>
            </View>
          </View>
        ) : rowsList.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="document-text-outline" size={32} color={C.textLight} />
            <Text style={styles.emptyText}>
              No report records found matching filter criteria.
            </Text>
          </View>
        ) : (
          <View style={styles.tableCard}>
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View>
                <View style={styles.tableHeaderRow}>
                  {columnKeys.map((key) => (
                    <Text key={key} style={styles.thCell} numberOfLines={1}>
                      {key.replace(/_/g, ' ').toUpperCase()}
                    </Text>
                  ))}
                </View>

                {rowsList.map((row: any, idx: number) => (
                  <View
                    key={idx}
                    style={[
                      styles.tableDataRow,
                      idx % 2 === 1 && styles.tableDataRowAlt,
                    ]}
                  >
                    {columnKeys.map((key) => {
                      const val = row[key];
                      const displayVal =
                        typeof val === 'boolean'
                          ? val
                            ? 'TRUE'
                            : 'FALSE'
                          : String(val ?? 'N/A');
                      return (
                        <Text key={key} style={styles.tdCell} numberOfLines={2}>
                          {displayVal}
                        </Text>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const createThemedStyles = (isDark: boolean, C: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      gap: 8,
    },
    iconBtn: {
      width: 34,
      height: 34,
      borderRadius: 9,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTextWrap: { flex: 1 },
    headerTitle: { fontSize: 15.5, fontWeight: '800', color: C.text },
    headerSubtitle: { fontSize: 11, color: C.textMid, marginTop: 1 },
    scroll: { flex: 1 },
    scrollContent: { padding: 12, paddingBottom: 28, gap: 10 },
    exportRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
    },
    exportOutlineBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.primary,
      borderRadius: 8,
      paddingHorizontal: 11,
      paddingVertical: 6.5,
    },
    exportOutlineText: { fontSize: 11.5, fontWeight: '700', color: C.primary },
    exportPrimaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: C.primary,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    exportPrimaryText: { fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' },
    filterCard: {
      backgroundColor: C.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      padding: 10,
      gap: 8,
    },
    presetRow: { gap: 6 },
    presetBtn: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 7,
      backgroundColor: C.bgSecondary,
      borderWidth: 1,
      borderColor: C.border,
    },
    presetBtnActive: { backgroundColor: C.primary, borderColor: C.primary },
    presetText: { fontSize: 11, fontWeight: '700', color: C.text },
    presetTextActive: { color: '#FFFFFF' },
    customDatesRow: { flexDirection: 'row', gap: 6 },
    input: {
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 8,
      paddingHorizontal: 9,
      paddingVertical: 6,
      fontSize: 12,
      color: C.text,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.inputBg,
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 8,
      paddingHorizontal: 9,
      paddingVertical: 2,
    },
    searchInput: { flex: 1, fontSize: 12, color: C.text, paddingVertical: 5 },
    tabsRow: {
      gap: 2,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      paddingBottom: 1,
    },
    tabBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderBottomWidth: 2.5,
      borderBottomColor: 'transparent',
    },
    tabBtnActive: { borderBottomColor: C.primary },
    tabText: { fontSize: 11.5, fontWeight: '700', color: C.textLight },
    tabTextActive: { color: C.primary },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.errorSoft,
      borderWidth: 1,
      borderColor: isDark ? 'rgba(248,113,113,0.35)' : '#FECACA',
      borderRadius: 8,
      padding: 10,
    },
    errorText: { flex: 1, fontSize: 12, color: C.error, fontWeight: '600' },
    loadingCard: {
      backgroundColor: C.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      padding: 24,
      alignItems: 'center',
      gap: 8,
    },
    loadingText: { fontSize: 12, color: C.textLight },
    kpiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    kpiCard: {
      width: '48.5%',
      flexGrow: 1,
      minWidth: 138,
      backgroundColor: C.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      padding: 12,
    },
    kpiLabel: {
      fontSize: 9.5,
      fontWeight: '800',
      color: C.textLight,
      letterSpacing: 0.3,
    },
    kpiValue: {
      fontSize: 20,
      fontWeight: '800',
      color: C.text,
      marginTop: 4,
    },
    emptyCard: {
      backgroundColor: C.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      padding: 26,
      alignItems: 'center',
      gap: 6,
    },
    emptyText: { fontSize: 12, color: C.textLight, textAlign: 'center' },
    tableCard: {
      backgroundColor: C.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.border,
      overflow: 'hidden',
    },
    tableHeaderRow: {
      flexDirection: 'row',
      backgroundColor: C.bgSecondary,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    thCell: {
      width: 112,
      fontSize: 10.5,
      fontWeight: '700',
      color: C.primary,
      paddingRight: 8,
    },
    tableDataRow: {
      flexDirection: 'row',
      backgroundColor: C.card,
      borderBottomWidth: 1,
      borderBottomColor: C.borderLight,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    tableDataRowAlt: {
      backgroundColor: isDark ? C.bgTertiary : '#F8FAFC',
    },
    tdCell: {
      width: 112,
      fontSize: 11.5,
      color: C.text,
      paddingRight: 8,
    },
  });
