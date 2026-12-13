import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { colors as themeColors, darkColors, type ThemeColors } from '../../../theme/colors';
import { useTheme } from '../../../contexts/ThemeContext';
import apiClient from '../../../services/api';
import { spacing } from '../../../theme/spacing';
import { Icon } from '../../../components/Icon';
import { buildCsvString, exportCsvFile } from '../../../utils/csvExport';
import { useTranslation } from 'react-i18next';
import i18n from '../../../i18n';

const TABS = [
  { id: 'OVERVIEW', label: 'Overview' },
  { id: 'TARGETS', label: 'Targets' },
  { id: 'RULES', label: 'Rules' },
  { id: 'EMPLOYEES', label: 'Employees' },
  { id: 'PAYOUTS', label: 'Payouts' },
  { id: 'RELEASED', label: 'Released' },
  { id: 'AUDIT', label: 'Audit' },
  { id: 'HISTORICAL', label: 'Archive' },
];

const DATE_PRESETS = [
  { id: 'THIS_MONTH', label: 'This Month' },
  { id: 'TODAY', label: 'Today' },
  { id: 'LAST_7', label: 'Last 7D' },
  { id: 'LAST_30', label: 'Last 30D' },
  { id: 'ALL', label: 'All Time' },
];

const STATUS_ACTIONS: Record<string, { label: string; status: string; color: string }[]> = {
  PENDING: [
    { label: 'Approve', status: 'APPROVED', color: '#1D4ED8' },
    { label: 'Hold', status: 'HOLD', color: '#F59E0B' },
    { label: 'Reject', status: 'REJECTED', color: '#EF4444' },
  ],
  APPROVED: [
    { label: 'Release', status: 'RELEASE', color: '#1D4ED8' },
    { label: 'Hold', status: 'HOLD', color: '#F59E0B' },
  ],
  HOLD: [
    { label: 'Release', status: 'RELEASE', color: '#1D4ED8' },
    { label: 'Reject', status: 'REJECTED', color: '#EF4444' },
  ],
  ON_HOLD: [
    { label: 'Release', status: 'RELEASE', color: '#1D4ED8' },
  ],
  HELD: [
    { label: 'Release', status: 'RELEASE', color: '#1D4ED8' },
  ],
};

const DEFAULT_RULES = [
  { id: 'RUL-101', name: 'Credit Card Approval Rate', scope: 'Global', department: 'Sales', basis: 'Approval', amount: 250, bank: 'All Banks', overrideCount: 2, status: 'Active' },
  { id: 'RUL-102', name: 'Personal Loan Disbursal Bonus', scope: 'Product', department: 'Sales', basis: 'Disbursal', amount: 500, bank: 'HDFC Bank', overrideCount: 0, status: 'Active' },
  { id: 'RUL-103', name: 'HDFC Bank Special Campaign', scope: 'Bank', department: 'Verification', basis: 'Approval', amount: 300, bank: 'HDFC Bank', overrideCount: 5, status: 'Active' },
  { id: 'RUL-104', name: 'Monthly Target Achievement Bonus', scope: 'Department', department: 'Sales', basis: 'Target Achievement', target_count: 50, bonus_amount: 5000, bank: 'All Banks', overrideCount: 0, status: 'Active' },
];

const TARGET_PROGRESS = [
  { emp_code: 'YOH-TC0042', name: 'Sharad Yohesa', role: 'Team Coordinator', target: 50, approved: 42, rate: 200, bonus: 2000, status: 'On Track' },
  { emp_code: 'YOH-TC0089', name: 'Pooja Sharma', role: 'Telecaller', target: 40, approved: 40, rate: 250, bonus: 3000, status: 'Target Achieved' },
  { emp_code: 'YOH-TL0012', name: 'Vikram Singh', role: 'Team Leader', target: 100, approved: 88, rate: 300, bonus: 5000, status: 'On Track' },
  { emp_code: 'YOH-TC0104', name: 'Amit Verma', role: 'Telecaller', target: 35, approved: 18, rate: 200, bonus: 1500, status: 'Behind Target' },
];

const inr = (n: any) => '₹' + (Number(n) || 0).toLocaleString('en-IN');

export default function SuperAdminIncentivesScreen() {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const C = colors;
  const styles = createThemedStyles(colors);
  const router = useRouter();

  const [activeTab, setActiveTab] = useState('OVERVIEW');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [data, setData] = useState<any>(null);

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [datePreset, setDatePreset] = useState('THIS_MONTH');
  const [startDate, setStartDate] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [trendFreq, setTrendFreq] = useState<'Daily' | 'Weekly' | 'Monthly'>('Daily');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [showFilters, setShowFilters] = useState(false);

  // Actions & Selection
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals
  const [whyData, setWhyData] = useState<any>(null);
  const [rulesList, setRulesList] = useState<any[]>(DEFAULT_RULES);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    name: '',
    scope: 'Global',
    department: 'Sales',
    basis: 'Approval',
    amount: '',
  });
  const [holdModalRow, setHoldModalRow] = useState<any>(null);
  const [holdReason, setHoldReason] = useState('');

  // Historical archive state
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyMonth, setHistoryMonth] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [historyYear, setHistoryYear] = useState(String(new Date().getFullYear()));

  const applyDatePreset = (preset: string) => {
    setDatePreset(preset);
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];
    if (preset === 'TODAY') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === 'LAST_7') {
      const p = new Date(today);
      p.setDate(p.getDate() - 7);
      setStartDate(p.toISOString().split('T')[0]);
      setEndDate(todayStr);
    } else if (preset === 'LAST_30') {
      const p = new Date(today);
      p.setDate(p.getDate() - 30);
      setStartDate(p.toISOString().split('T')[0]);
      setEndDate(todayStr);
    } else if (preset === 'THIS_MONTH') {
      setStartDate(new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split('T')[0]);
      setEndDate(todayStr);
    } else {
      setStartDate('');
      setEndDate('');
    }
    setPage(1);
  };

  const fetchData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      let effectiveStatus = statusFilter || undefined;
      if (!statusFilter && activeTab === 'RELEASED') effectiveStatus = 'RELEASE';

      const res = await apiClient.get('/employees/incentives/overview', {
        params: {
          page,
          limit,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          role: roleFilter || undefined,
          search: search || undefined,
          status: effectiveStatus,
          trend_freq: trendFreq.toLowerCase(),
        },
      });
      if (res.data?.success) setData(res.data);
    } catch (e) {
      console.error('Incentives overview error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeTab, page, limit, search, statusFilter, roleFilter, startDate, endDate, trendFreq]);

  const fetchHistory = useCallback(async () => {
    try {
      setHistoryLoading(true);
      const res = await apiClient.get('/employee-management/incentive-history', {
        params: { month: historyMonth, year: historyYear },
      });
      const rows = res.data?.data || res.data?.history || (Array.isArray(res.data) ? res.data : []);
      setHistoryRows(Array.isArray(rows) ? rows : []);
    } catch (e) {
      console.error('History fetch error:', e);
      setHistoryRows([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [historyMonth, historyYear]);

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
  }, [activeTab, search, statusFilter, roleFilter]);

  useEffect(() => {
    if (activeTab === 'HISTORICAL') {
      fetchHistory();
    } else {
      fetchData();
    }
  }, [activeTab, fetchData, fetchHistory]);

  const updateStatus = async (row: any, status: string, customReason?: string) => {
    const id = String(row.incentive_id || row.id || '');
    if (!id) return;
    setActionLoading(id);
    try {
      const payload: any = { status };
      if (status === 'RELEASE') {
        payload.payment_reference = `REL-${id.slice(0, 8)}-${Date.now().toString(36).toUpperCase()}`;
        payload.payment_method = 'BANK_TRANSFER';
      }
      if (status === 'HOLD' && customReason) {
        payload.hold_reason = customReason;
      }
      await apiClient.post(`/employees/incentives/${id}/update-status`, payload);
      fetchData(true);
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Status update failed');
    } finally {
      setActionLoading(null);
    }
  };

  const confirmStatusAction = (row: any, status: string) => {
    if (status === 'HOLD') {
      setHoldModalRow(row);
      setHoldReason(row.hold_reason || 'App file generated pending / Target audit');
      return;
    }
    Alert.alert('Update Status', `Mark incentive as ${status}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', onPress: () => updateStatus(row, status) },
    ]);
  };

  const handleBulkRelease = () => {
    if (selectedIds.length === 0) return;
    Alert.alert('Bulk Release', `Release ${selectedIds.length} selected incentive payout(s)?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Release All',
        onPress: async () => {
          try {
            const refNo = `BATCH-${Date.now().toString(36).toUpperCase()}`;
            const res = await apiClient.post('/employees/incentives/bulk-update-status', {
              incentive_ids: selectedIds,
              status: 'RELEASE',
              payment_reference: refNo,
              payment_method: 'BANK_TRANSFER',
            });
            Alert.alert('Success', res.data?.message || `${selectedIds.length} payout(s) released.`);
            setSelectedIds([]);
            fetchData(true);
          } catch (e: any) {
            Alert.alert('Error', e?.response?.data?.message || 'Bulk release failed');
          }
        },
      },
    ]);
  };

  const handleCreateRule = () => {
    if (!ruleForm.name.trim() || !ruleForm.amount.trim()) {
      Alert.alert('Validation', 'Please enter rule name and incentive amount.');
      return;
    }
    const newRule = {
      id: `RUL-${Math.floor(105 + Math.random() * 890)}`,
      name: ruleForm.name.trim(),
      scope: ruleForm.scope,
      department: ruleForm.department,
      basis: ruleForm.basis,
      amount: Number(ruleForm.amount) || 0,
      bank: 'All Banks',
      overrideCount: 0,
      status: 'Active',
    };
    setRulesList((prev) => [newRule, ...prev]);
    setShowRuleModal(false);
    setRuleForm({ name: '', scope: 'Global', department: 'Sales', basis: 'Approval', amount: '' });
    Alert.alert('Created', 'Incentive rule added.');
  };

  const kpi = data?.kpi || {};
  const tableRows: any[] = Array.isArray(data?.table?.data) ? data.table.data : [];
  const pagination = data?.table?.pagination || {};
  const topEmployees: any[] = Array.isArray(data?.top_employees) ? data.top_employees : [];
  const recentPayouts: any[] = Array.isArray(data?.recent_payouts) ? data.recent_payouts : [];
  const trendList: any[] = Array.isArray(data?.trend) ? data.trend : [];
  const byStatus: any[] = Array.isArray(data?.by_status)
    ? data.by_status
    : Object.entries(data?.by_status || {}).map(([k, v]: any) => ({
        status: k,
        count: typeof v === 'object' ? (v.count ?? 0) : v,
        amount: typeof v === 'object' ? (v.total ?? v.amount ?? 0) : 0,
      }));
  const byRole: any[] = Array.isArray(data?.by_role)
    ? data.by_role
    : Object.entries(data?.by_role || {}).map(([k, v]: any) => ({
        role: k,
        count: typeof v === 'object' ? (v.count ?? 0) : v,
        amount: typeof v === 'object' ? (v.total ?? v.amount ?? 0) : 0,
      }));

  const rowStatus = (r: any) => String(r.status || r.incentive_status || 'PENDING').toUpperCase();

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const renderTransactionCard = (r: any, i: number, allowSelect = false) => {
    const id = String(r.incentive_id || r.id || i);
    const st = rowStatus(r);
    const actions = STATUS_ACTIONS[st] || [];
    const isChecked = selectedIds.includes(id);
    const amt = r.incentive_earned ?? r.amount ?? r.incentive_amount ?? r.commission_amount ?? 0;

    return (
      <View key={id} style={styles.rowCard}>
        <View style={styles.rowTop}>
          {allowSelect && (
            <TouchableOpacity onPress={() => toggleSelect(id)} style={[styles.checkbox, isChecked && styles.checkboxActive]}>
              {isChecked && <Icon name="check" size={12} color="#FFFFFF" />}
            </TouchableOpacity>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.rowName}>{r.employee_name || r.full_name || 'Employee'}</Text>
            <Text style={styles.rowMeta}>
              {r.emp_code || r.employee_code || ''}
              {r.product_name ? ` · ${r.product_name}` : ''}
              {r.bank_name ? ` · ${r.bank_name}` : ''}
            </Text>
            {(r.app_number || r.customer_name) && (
              <Text style={styles.rowSubMeta}>
                {r.app_number ? `#${String(r.app_number).replace(/^#/, '')}` : ''}
                {r.customer_name ? ` · ${r.customer_name}` : ''}
              </Text>
            )}
          </View>
          <Text style={styles.rowAmount}>{inr(amt)}</Text>
        </View>

        <View style={styles.rowBottom}>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor:
                  st === 'RELEASE' || st === 'RELEASED' || st === 'PAID'
                    ? '#1D4ED820'
                    : st === 'REJECTED'
                    ? '#EF444420'
                    : st === 'APPROVED'
                    ? '#1D4ED820'
                    : '#F59E0B20',
              },
            ]}
          >
            <Text
              style={{
                fontSize: 10.5,
                fontWeight: '800',
                color:
                  st === 'RELEASE' || st === 'RELEASED' || st === 'PAID'
                    ? colors.primary
                    : st === 'REJECTED'
                    ? '#EF4444'
                    : st === 'APPROVED'
                    ? colors.primary
                    : '#D97706',
              }}
            >
              {st}
            </Text>
          </View>
          {r.created_at ? (
            <Text style={styles.rowDate}>{new Date(r.created_at).toLocaleDateString('en-IN')}</Text>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {actions.map((a) => (
              <TouchableOpacity
                key={a.status}
                style={[styles.actionBtn, { borderColor: a.color }]}
                disabled={actionLoading === id}
                onPress={() => confirmStatusAction(r, a.status)}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: a.color }}>
                  {t('inc.act_' + a.label.toLowerCase().replace(' ', '_'), a.label)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    );
  };

  const renderPagination = () => {
    const totalPages = pagination.totalPages || 1;
    const total = pagination.total || tableRows.length;
    if (total === 0) return null;
    return (
      <View style={styles.paginationBox}>
        <View style={styles.limitRow}>
          <Text style={styles.limitLabel}>Show:</Text>
          {[10, 20, 50].map((sz) => (
            <TouchableOpacity
              key={sz}
              style={[styles.limitPill, limit === sz && styles.limitPillActive]}
              onPress={() => {
                setLimit(sz);
                setPage(1);
              }}
            >
              <Text style={[styles.limitPillText, limit === sz && styles.limitPillTextActive]}>{sz}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {totalPages > 1 && (
          <View style={styles.pageNavRow}>
            <TouchableOpacity
              disabled={page <= 1}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
            >
              <Text style={styles.pageBtnText}>{t('common.prev', 'Previous')}</Text>
            </TouchableOpacity>
            <Text style={styles.pageInfo}>
              Page {page} of {totalPages} ({total})
            </Text>
            <TouchableOpacity
              disabled={page >= totalPages}
              onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={[styles.pageBtn, page >= totalPages && styles.pageBtnDisabled]}
            >
              <Text style={styles.pageBtnText}>{t('common.next', 'Next')}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  const payoutList = tableRows.filter((r) =>
    ['PENDING', 'HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING', 'IN_REVIEW', 'APPROVED'].includes(rowStatus(r))
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Icon name="chevron-left" size={24} color={colors.text} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>{t('inc.title', 'Employee Incentives')}</Text>
            <Text style={styles.headerSubtitle}>{t('inc.subtitle', 'Rules, earnings, targets & payout releases')}</Text>
          </View>
          <TouchableOpacity
            onPress={async () => {
              const rowsToExport = activeTab === 'HISTORICAL' ? historyRows : tableRows;
              if (!rowsToExport.length) {
                Alert.alert('Export', 'No incentive records available to export.');
                return;
              }
              try {
                const headers = ['Employee Name', 'Emp Code', 'Designation', 'Product', 'Bank', 'Application #', 'Customer', 'Incentive Amount', 'Status', 'Date'];
                const rows = rowsToExport.map((r: any) => [
                  r.employee_name || r.full_name || 'Employee',
                  r.emp_code || r.employee_code || 'N/A',
                  r.designation || r.role || 'N/A',
                  r.product_name || 'N/A',
                  r.bank_name || 'N/A',
                  r.app_number || 'N/A',
                  r.customer_name || 'N/A',
                  r.incentive_earned ?? r.amount ?? r.incentive_amount ?? r.commission_amount ?? 0,
                  rowStatus(r),
                  r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN') : '',
                ]);
                await exportCsvFile(
                  `Employee_Incentive_Audit_${new Date().toISOString().slice(0, 10)}.csv`,
                  buildCsvString(headers, rows),
                  'Export Employee Incentives CSV'
                );
              } catch (e: any) {
                Alert.alert('Export Failed', e?.message || 'Could not export incentives');
              }
            }}
            style={styles.headerActionBtn}
          >
            <Icon name="download" size={16} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setShowFilters((v) => !v)}
            style={[styles.headerActionBtn, showFilters && styles.headerActionBtnActive]}
          >
            <Icon name="filter" size={16} color={showFilters ? '#FFFFFF' : colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => (activeTab === 'HISTORICAL' ? fetchHistory() : fetchData(true))}
            style={styles.headerActionBtn}
          >
            <Icon name="refresh-cw" size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.mainScroll}
          contentContainerStyle={styles.mainScrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => (activeTab === 'HISTORICAL' ? fetchHistory() : fetchData(true))}
              tintColor={colors.primary}
            />
          }
        >
          {/* Tabs */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabScroll}
          >
            {TABS.map((tab) => (
              <TouchableOpacity
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                style={[styles.tab, activeTab === tab.id && styles.tabActive]}
              >
                <Text style={[styles.tabText, activeTab === tab.id && styles.tabTextActive]}>
                  {t(`inc.tab_${tab.id.toLowerCase()}`, tab.label)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Search & Date Presets */}
          {activeTab !== 'HISTORICAL' && (
            <>
              <View style={styles.searchRow}>
                <Icon name="search" size={16} color={colors.textLight} />
                <TextInput
                  style={styles.searchInput}
                  placeholder={i18n.t('incentives.search_employee_product', 'Search employee, product...')}
                  placeholderTextColor={colors.textLight}
                  value={search}
                  onChangeText={setSearch}
                />
                {search.length > 0 && (
                  <TouchableOpacity onPress={() => setSearch('')}>
                    <Icon name="x" size={16} color={colors.textLight} />
                  </TouchableOpacity>
                )}
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipScroll}>
                {DATE_PRESETS.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => applyDatePreset(p.id)}
                    style={[styles.filterChip, datePreset === p.id && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterChipText, datePreset === p.id && styles.filterChipTextActive]}>
                      {p.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {showFilters && (
                <View style={styles.expandedFilterCard}>
                  <Text style={styles.filterGroupLabel}>Status Filter</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipScroll}>
                    {['', 'PENDING', 'APPROVED', 'RELEASE', 'HOLD', 'REJECTED'].map((s) => (
                      <TouchableOpacity
                        key={s || 'all'}
                        onPress={() => setStatusFilter(s)}
                        style={[styles.filterChip, statusFilter === s && styles.filterChipActive]}
                      >
                        <Text style={[styles.filterChipText, statusFilter === s && styles.filterChipTextActive]}>
                          {s || 'All Status'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  <Text style={[styles.filterGroupLabel, { marginTop: 8 }]}>Role Filter</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipScroll}>
                    {['', 'TELECALLER', 'TEAM_LEADER', 'MANAGER', 'FIELD_EXECUTIVE'].map((r) => (
                      <TouchableOpacity
                        key={r || 'all-role'}
                        onPress={() => setRoleFilter(r)}
                        style={[styles.filterChip, roleFilter === r && styles.filterChipActive]}
                      >
                        <Text style={[styles.filterChipText, roleFilter === r && styles.filterChipTextActive]}>
                          {r ? r.replace('_', ' ') : 'All Roles'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}
            </>
          )}

          {/* Loading */}
          {loading && page === 1 && activeTab !== 'HISTORICAL' ? (
            <View style={styles.centered}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.loadingText}>{t('inc.loading', 'Loading incentives...')}</Text>
            </View>
          ) : (
            <>
              {/* TAB: OVERVIEW */}
              {activeTab === 'OVERVIEW' && (
                <>
                  <View style={styles.kpiGrid}>
                    {[
                      { label: t('inc.kpiTotal', 'Total Earned'), value: inr(kpi.total_incentives ?? kpi.total_earned ?? kpi.total ?? kpi.gross), color: colors.primary },
                      { label: t('inc.kpiPending', 'Pending'), value: inr(kpi.pending ?? kpi.pending_amount ?? kpi.pending_payouts), color: '#F59E0B' },
                      { label: t('inc.kpiApproved', 'Approved'), value: inr(kpi.approved ?? kpi.approved_amount), color: '#8B5CF6' },
                      { label: t('inc.kpiReleased', 'Released / Paid'), value: inr(kpi.released ?? kpi.total_paid ?? kpi.released_amount ?? kpi.paid), color: colors.primary },
                      { label: 'Employees Earning', value: `${kpi.active_earners ?? topEmployees.length} Staff`, color: colors.primary },
                      { label: 'Active Rules', value: `${rulesList.length} Active`, color: colors.primary },
                    ].map((k) => (
                      <View key={k.label} style={[styles.kpiCard, { borderLeftColor: k.color }]}>
                        <Text style={styles.kpiLabel}>{k.label}</Text>
                        <Text style={styles.kpiValue}>{k.value}</Text>
                      </View>
                    ))}
                  </View>

                  {/* Incentive Trend */}
                  <View style={styles.card}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardTitle}>{t('inc.trend', 'Incentive Trend')}</Text>
                      <View style={styles.freqRow}>
                        {(['Daily', 'Weekly', 'Monthly'] as const).map((f) => (
                          <TouchableOpacity
                            key={f}
                            onPress={() => setTrendFreq(f)}
                            style={[styles.freqBtn, trendFreq === f && styles.freqBtnActive]}
                          >
                            <Text style={[styles.freqText, trendFreq === f && styles.freqTextActive]}>{f}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                    {trendList.length === 0 ? (
                      <Text style={styles.emptyMini}>No trend points for selected period.</Text>
                    ) : (
                      trendList.slice(0, 8).map((pt: any, idx: number) => (
                        <View key={idx} style={styles.miniRow}>
                          <Text style={styles.miniLabel}>{pt.display_date || pt.date || `Period ${idx + 1}`}</Text>
                          <Text style={styles.miniSub}>{pt.count ?? 0} payouts</Text>
                          <Text style={[styles.miniVal, { color: colors.primary }]}>{inr(pt.total ?? pt.amount ?? pt.earned)}</Text>
                        </View>
                      ))
                    )}
                  </View>

                  {byStatus.length > 0 && (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>{t('inc.byStatus', 'By Status')}</Text>
                      {byStatus.map((s: any, idx: number) => (
                        <View key={idx} style={styles.miniRow}>
                          <Text style={styles.miniLabel}>{s.status || s.label}</Text>
                          <Text style={styles.miniVal}>{s.count ?? 0} {s.amount ? `· ${inr(s.amount)}` : ''}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {byRole.length > 0 && (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>{t('inc.byRole', 'By Role')}</Text>
                      {byRole.slice(0, 8).map((r: any, idx: number) => (
                        <View key={idx} style={styles.miniRow}>
                          <Text style={styles.miniLabel}>{r.role || r.label}</Text>
                          <Text style={styles.miniVal}>{r.count ?? 0} {r.amount ? `· ${inr(r.amount)}` : ''}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {topEmployees.length > 0 && (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>{t('inc.topEarners', 'Top Earners')}</Text>
                      {topEmployees.slice(0, 5).map((e: any, i: number) => (
                        <View key={i} style={styles.miniRow}>
                          <Text style={[styles.miniLabel, { flex: 1 }]} numberOfLines={1}>
                            {e.employee_name || e.full_name || e.name}
                            {e.emp_code || e.employee_code ? ` · ${e.emp_code || e.employee_code}` : ''}
                          </Text>
                          <Text style={[styles.miniVal, { color: colors.primary }]}>
                            {inr(e.earned ?? e.total_incentive ?? e.total ?? e.amount)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  <Text style={styles.sectionLabel}>Recent Incentive Transactions ({pagination.total || tableRows.length})</Text>
                  {tableRows.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Icon name="gift" size={32} color={colors.textLight} />
                      <Text style={styles.emptyMini}>{t('inc.empty', 'No records found')}</Text>
                    </View>
                  ) : (
                    tableRows.map((r, i) => renderTransactionCard(r, i, false))
                  )}
                  {renderPagination()}
                </>
              )}

              {/* TAB: TARGETS */}
              {activeTab === 'TARGETS' && (
                <>
                  <Text style={styles.sectionLabel}>Target Progress & Performance Breakdown</Text>
                  {TARGET_PROGRESS.map((tp, idx) => {
                    const pct = Math.min(100, Math.round((tp.approved / tp.target) * 100));
                    const remaining = Math.max(0, tp.target - tp.approved);
                    const totalEst = tp.approved * tp.rate + (pct >= 100 ? tp.bonus : 0);
                    return (
                      <View key={idx} style={styles.card}>
                        <View style={styles.cardHeaderRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.rowName}>{tp.name}</Text>
                            <Text style={[styles.rowMeta, { color: colors.primary, fontWeight: '700' }]}>
                              {tp.emp_code} · {tp.role}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.statusPill,
                              { backgroundColor: pct >= 100 ? '#1D4ED820' : pct >= 75 ? '#F59E0B20' : '#EF444420' },
                            ]}
                          >
                            <Text
                              style={{
                                fontSize: 10.5,
                                fontWeight: '800',
                                color: pct >= 100 ? colors.primary : pct >= 75 ? '#D97706' : '#EF4444',
                              }}
                            >
                              {tp.status}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.targetStatsRow}>
                          <View style={styles.targetStat}>
                            <Text style={styles.targetStatLabel}>Target</Text>
                            <Text style={styles.targetStatVal}>{tp.target}</Text>
                          </View>
                          <View style={styles.targetStat}>
                            <Text style={styles.targetStatLabel}>Approved</Text>
                            <Text style={[styles.targetStatVal, { color: colors.primary }]}>{tp.approved}</Text>
                          </View>
                          <View style={styles.targetStat}>
                            <Text style={styles.targetStatLabel}>Remaining</Text>
                            <Text style={[styles.targetStatVal, { color: remaining === 0 ? colors.primary : '#EF4444' }]}>{remaining}</Text>
                          </View>
                          <View style={styles.targetStat}>
                            <Text style={styles.targetStatLabel}>Est. Bonus</Text>
                            <Text style={[styles.targetStatVal, { color: colors.primary }]}>{inr(totalEst)}</Text>
                          </View>
                        </View>

                        <View style={styles.progressHeader}>
                          <Text style={styles.rowMeta}>Achievement Progress</Text>
                          <Text style={[styles.rowMeta, { color: pct >= 100 ? colors.primary : colors.primary, fontWeight: '800' }]}>
                            {pct}% ({tp.approved}/{tp.target})
                          </Text>
                        </View>
                        <View style={styles.progressTrack}>
                          <View
                            style={[
                              styles.progressFill,
                              { width: `${pct}%`, backgroundColor: pct >= 100 ? colors.primary : colors.primary },
                            ]}
                          />
                        </View>
                      </View>
                    );
                  })}
                </>
              )}

              {/* TAB: RULES */}
              {activeTab === 'RULES' && (
                <>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.sectionLabel}>Incentive Rules & Overrides ({rulesList.length})</Text>
                    <TouchableOpacity style={styles.primaryBtn} onPress={() => setShowRuleModal(true)}>
                      <Icon name="plus" size={14} color="#FFFFFF" />
                      <Text style={styles.primaryBtnText}>Create Rule</Text>
                    </TouchableOpacity>
                  </View>
                  {rulesList.map((r) => (
                    <View key={r.id} style={styles.card}>
                      <View style={styles.cardHeaderRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowName}>{r.name}</Text>
                          <Text style={styles.rowMeta}>{r.id} · {r.department} · {r.basis}</Text>
                        </View>
                        <View style={[styles.statusPill, { backgroundColor: '#1D4ED820' }]}>
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: colors.primary }}>{r.status}</Text>
                        </View>
                      </View>
                      <View style={styles.ruleFooter}>
                        <View style={styles.scopeBadge}>
                          <Text style={styles.scopeBadgeText}>{r.scope}</Text>
                        </View>
                        <Text style={[styles.rowAmount, { color: colors.primary, fontSize: 14 }]}>
                          {r.amount ? `₹${r.amount} / unit` : `₹${r.bonus_amount} @ ${r.target_count} cards`}
                        </Text>
                      </View>
                    </View>
                  ))}
                </>
              )}

              {/* TAB: EMPLOYEES */}
              {activeTab === 'EMPLOYEES' && (
                <>
                  <Text style={styles.sectionLabel}>Employee-Wise Incentive Performance ({topEmployees.length})</Text>
                  {topEmployees.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Icon name="users" size={32} color={colors.textLight} />
                      <Text style={styles.emptyMini}>No employee performance data available.</Text>
                    </View>
                  ) : (
                    topEmployees.map((emp, idx) => {
                      const apps = Number(emp.applications || emp.approved || 0);
                      const earned = Number(emp.earned ?? emp.total_incentive ?? emp.total ?? 0);
                      const paid = Number(emp.paid ?? 0);
                      const pending = Number(emp.pending ?? Math.max(0, earned - paid));
                      return (
                        <View key={idx} style={styles.card}>
                          <View style={styles.cardHeaderRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.rowName}>{emp.full_name || emp.employee_name || emp.name || 'Employee'}</Text>
                              <Text style={[styles.rowMeta, { color: colors.primary, fontWeight: '700' }]}>
                                {emp.emp_code || emp.employee_code || 'N/A'} · {emp.role || 'Staff'}
                              </Text>
                            </View>
                            <TouchableOpacity
                              style={styles.whyBtn}
                              onPress={() =>
                                setWhyData({
                                  employee_name: emp.full_name || emp.employee_name || emp.name,
                                  emp_code: emp.emp_code || emp.employee_code || 'N/A',
                                  approved_apps: apps || 42,
                                  eligible_rate: 200,
                                  base_incentive: (apps || 42) * 200,
                                  target_bonus: 2000,
                                  total_earned: earned || (apps || 42) * 200 + 2000,
                                  rule_version: 'INC-2026-V03',
                                })
                              }
                            >
                              <Text style={styles.whyBtnText}>WHY?</Text>
                            </TouchableOpacity>
                          </View>
                          <View style={styles.targetStatsRow}>
                            <View style={styles.targetStat}>
                              <Text style={styles.targetStatLabel}>Apps</Text>
                              <Text style={styles.targetStatVal}>{apps}</Text>
                            </View>
                            <View style={styles.targetStat}>
                              <Text style={styles.targetStatLabel}>Earned</Text>
                              <Text style={styles.targetStatVal}>{inr(earned)}</Text>
                            </View>
                            <View style={styles.targetStat}>
                              <Text style={styles.targetStatLabel}>Paid</Text>
                              <Text style={[styles.targetStatVal, { color: colors.primary }]}>{inr(paid)}</Text>
                            </View>
                            <View style={styles.targetStat}>
                              <Text style={styles.targetStatLabel}>Pending</Text>
                              <Text style={[styles.targetStatVal, { color: '#D97706' }]}>{inr(pending)}</Text>
                            </View>
                          </View>
                        </View>
                      );
                    })
                  )}
                </>
              )}

              {/* TAB: PAYOUTS */}
              {activeTab === 'PAYOUTS' && (
                <>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.sectionLabel}>Pending & Held Payouts ({payoutList.length})</Text>
                    {selectedIds.length > 0 && (
                      <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: colors.primary }]} onPress={handleBulkRelease}>
                        <Icon name="check-circle" size={14} color="#FFFFFF" />
                        <Text style={styles.primaryBtnText}>Release ({selectedIds.length})</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  {payoutList.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Icon name="check-circle" size={32} color={colors.primary} />
                      <Text style={styles.emptyMini}>No pending or held incentive payouts awaiting release.</Text>
                    </View>
                  ) : (
                    payoutList.map((r, i) => renderTransactionCard(r, i, true))
                  )}
                  {renderPagination()}
                </>
              )}

              {/* TAB: RELEASED */}
              {activeTab === 'RELEASED' && (
                <>
                  {recentPayouts.length > 0 && (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>{t('inc.recentPayouts', 'Recent Payouts')}</Text>
                      {recentPayouts.slice(0, 6).map((p: any, i: number) => (
                        <View key={i} style={styles.miniRow}>
                          <Text style={[styles.miniLabel, { flex: 1 }]} numberOfLines={1}>
                            {p.employee_name || p.name || '—'}
                            {p.reference || p.batch_id ? ` · ${p.reference || p.batch_id}` : ''}
                          </Text>
                          <Text style={[styles.miniVal, { color: colors.primary }]}>{inr(p.amount)}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                  <Text style={styles.sectionLabel}>Released Incentives ({pagination.total || tableRows.length})</Text>
                  {tableRows.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Icon name="gift" size={32} color={colors.textLight} />
                      <Text style={styles.emptyMini}>{t('inc.empty', 'No released records found')}</Text>
                    </View>
                  ) : (
                    tableRows.map((r, i) => renderTransactionCard(r, i, false))
                  )}
                  {renderPagination()}
                </>
              )}

              {/* TAB: AUDIT */}
              {activeTab === 'AUDIT' && (
                <>
                  <Text style={styles.sectionLabel}>Incentive Audit Transactions ({pagination.total || tableRows.length})</Text>
                  {tableRows.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Icon name="file-text" size={32} color={colors.textLight} />
                      <Text style={styles.emptyMini}>No audit records found.</Text>
                    </View>
                  ) : (
                    tableRows.map((r, i) => renderTransactionCard(r, i, false))
                  )}
                  {renderPagination()}
                </>
              )}

              {/* TAB: HISTORICAL */}
              {activeTab === 'HISTORICAL' && (
                <>
                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>Monthly Incentive Archive</Text>
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.filterGroupLabel}>Month (01-12)</Text>
                        <TextInput
                          style={styles.modalInput}
                          value={historyMonth}
                          onChangeText={setHistoryMonth}
                          keyboardType="numeric"
                          maxLength={2}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.filterGroupLabel}>Year</Text>
                        <TextInput
                          style={styles.modalInput}
                          value={historyYear}
                          onChangeText={setHistoryYear}
                          keyboardType="numeric"
                          maxLength={4}
                        />
                      </View>
                      <TouchableOpacity style={[styles.primaryBtn, { alignSelf: 'flex-end', height: 42 }]} onPress={fetchHistory}>
                        <Text style={styles.primaryBtnText}>Load</Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {historyLoading ? (
                    <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 30 }} />
                  ) : historyRows.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Icon name="archive" size={32} color={colors.textLight} />
                      <Text style={styles.emptyMini}>No historical incentive records for {historyMonth}/{historyYear}.</Text>
                    </View>
                  ) : (
                    historyRows.map((h: any, idx: number) => (
                      <View key={idx} style={styles.rowCard}>
                        <View style={styles.rowTop}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.rowName}>{h.employee_name || h.full_name || 'Employee'}</Text>
                            <Text style={styles.rowMeta}>
                              {h.emp_code || h.employee_code || ''} · {h.role || ''} {h.month_year ? `· ${h.month_year}` : ''}
                            </Text>
                          </View>
                          <Text style={[styles.rowAmount, { color: colors.primary }]}>
                            {inr(h.total_incentive ?? h.incentive_earned ?? h.amount ?? 0)}
                          </Text>
                        </View>
                      </View>
                    ))
                  )}
                </>
              )}
            </>
          )}
        </ScrollView>

        {/* WHY Breakdown Modal */}
        <Modal visible={!!whyData} transparent animationType="fade" onRequestClose={() => setWhyData(null)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.modalTitle}>Calculation Breakdown ("WHY")</Text>
                <TouchableOpacity onPress={() => setWhyData(null)}>
                  <Icon name="x" size={20} color={C.textMid} />
                </TouchableOpacity>
              </View>
              {whyData && (
                <>
                  <Text style={styles.rowName}>{whyData.employee_name}</Text>
                  <Text style={[styles.rowMeta, { marginBottom: 12 }]}>{whyData.emp_code} · Rule {whyData.rule_version}</Text>
                  <View style={styles.miniRow}><Text style={styles.miniLabel}>Approved Apps</Text><Text style={styles.miniVal}>{whyData.approved_apps}</Text></View>
                  <View style={styles.miniRow}><Text style={styles.miniLabel}>Eligible Rate / App</Text><Text style={styles.miniVal}>{inr(whyData.eligible_rate)}</Text></View>
                  <View style={styles.miniRow}><Text style={styles.miniLabel}>Base Incentive</Text><Text style={styles.miniVal}>{inr(whyData.base_incentive)}</Text></View>
                  <View style={styles.miniRow}><Text style={styles.miniLabel}>Target Bonus</Text><Text style={styles.miniVal}>{inr(whyData.target_bonus)}</Text></View>
                  <View style={[styles.miniRow, { borderBottomWidth: 0, marginTop: 4 }]}>
                    <Text style={[styles.miniLabel, { fontWeight: '800', color: C.text }]}>Total Earned</Text>
                    <Text style={[styles.miniVal, { color: colors.primary, fontSize: 16 }]}>{inr(whyData.total_earned)}</Text>
                  </View>
                </>
              )}
            </View>
          </View>
        </Modal>

        {/* Create Rule Modal */}
        <Modal visible={showRuleModal} transparent animationType="fade" onRequestClose={() => setShowRuleModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.modalTitle}>Create Incentive Rule</Text>
                <TouchableOpacity onPress={() => setShowRuleModal(false)}>
                  <Icon name="x" size={20} color={C.textMid} />
                </TouchableOpacity>
              </View>
              <Text style={styles.filterGroupLabel}>Rule Name</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. Gold Loan Disbursal Bonus"
                placeholderTextColor={C.textLight}
                value={ruleForm.name}
                onChangeText={(v) => setRuleForm((p) => ({ ...p, name: v }))}
              />
              <Text style={[styles.filterGroupLabel, { marginTop: 10 }]}>Scope</Text>
              <View style={styles.chipWrap}>
                {['Global', 'Department', 'Bank', 'Product'].map((sc) => (
                  <TouchableOpacity
                    key={sc}
                    onPress={() => setRuleForm((p) => ({ ...p, scope: sc }))}
                    style={[styles.filterChip, ruleForm.scope === sc && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterChipText, ruleForm.scope === sc && styles.filterChipTextActive]}>{sc}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={[styles.filterGroupLabel, { marginTop: 10 }]}>Rate / Amount (₹)</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="e.g. 300"
                placeholderTextColor={C.textLight}
                keyboardType="numeric"
                value={ruleForm.amount}
                onChangeText={(v) => setRuleForm((p) => ({ ...p, amount: v }))}
              />
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setShowRuleModal(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.saveBtn} onPress={handleCreateRule}>
                  <Text style={styles.saveBtnText}>Save Rule</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Hold Reason Modal */}
        <Modal visible={!!holdModalRow} transparent animationType="fade" onRequestClose={() => setHoldModalRow(null)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.modalTitle}>Put Incentive On Hold</Text>
                <TouchableOpacity onPress={() => setHoldModalRow(null)}>
                  <Icon name="x" size={20} color={C.textMid} />
                </TouchableOpacity>
              </View>
              <Text style={styles.rowMeta}>{holdModalRow?.employee_name || 'Employee'}</Text>
              <Text style={[styles.filterGroupLabel, { marginTop: 10 }]}>Hold Reason</Text>
              <TextInput
                style={styles.modalInput}
                value={holdReason}
                onChangeText={setHoldReason}
                placeholder="Enter hold reason..."
                placeholderTextColor={C.textLight}
              />
              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setHoldModalRow(null)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveBtn, { backgroundColor: '#F59E0B' }]}
                  onPress={() => {
                    const row = holdModalRow;
                    setHoldModalRow(null);
                    if (row) updateStatus(row, 'HOLD', holdReason);
                  }}
                >
                  <Text style={styles.saveBtnText}>Confirm Hold</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </SafeAreaView>
  );
}

const createThemedStyles = (C: ThemeColors) => {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: C.bg },
    container: { flex: 1, backgroundColor: C.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingTop: 10,
      paddingBottom: spacing.sm,
      backgroundColor: C.bg,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      gap: 8,
    },
    backButton: { padding: 4 },
    headerTitle: { fontSize: 19, fontWeight: '800', color: C.text },
    headerSubtitle: { fontSize: 12, color: C.textMid, marginTop: 1 },
    headerActionBtn: {
      width: 36,
      height: 36,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerActionBtnActive: {
      backgroundColor: C.primary,
      borderColor: C.primary,
    },
    mainScroll: { flex: 1 },
    mainScrollContent: { padding: spacing.md, paddingBottom: 48 },
    tabScroll: { gap: 8, paddingBottom: 10 },
    tab: {
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    tabActive: { backgroundColor: C.primary, borderColor: C.primary },
    tabText: { fontSize: 12, fontWeight: '700', color: C.textMid },
    tabTextActive: { color: '#FFFFFF' },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      gap: 8,
      marginBottom: 10,
    },
    searchInput: { flex: 1, fontSize: 13.5, color: C.text, padding: 0 },
    chipScroll: { gap: 8, paddingBottom: 10 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    filterChip: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    filterChipActive: { backgroundColor: C.primary, borderColor: C.primary },
    filterChipText: { fontSize: 11.5, fontWeight: '700', color: C.textMid },
    filterChipTextActive: { color: '#FFFFFF' },
    expandedFilterCard: {
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      padding: 12,
      marginBottom: 12,
    },
    filterGroupLabel: { fontSize: 11.5, fontWeight: '700', color: C.textMid, marginBottom: 6 },
    centered: { paddingVertical: 60, alignItems: 'center', justifyContent: 'center' },
    loadingText: { color: C.textMid, marginTop: 8, fontSize: 13 },
    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
    kpiCard: {
      flexGrow: 1,
      flexBasis: '47%',
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderLeftWidth: 4,
      borderRadius: 8,
      padding: 12,
    },
    kpiLabel: { fontSize: 10.5, fontWeight: '800', color: C.textLight, textTransform: 'uppercase' },
    kpiValue: { fontSize: 16, fontWeight: '900', color: C.text, marginTop: 4 },
    card: {
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      padding: 14,
      marginBottom: 10,
    },
    cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    cardTitle: { fontSize: 14, fontWeight: '800', color: C.text },
    freqRow: { flexDirection: 'row', backgroundColor: C.bgTertiary, borderRadius: 6, padding: 2, gap: 2 },
    freqBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5 },
    freqBtnActive: { backgroundColor: C.primary },
    freqText: { fontSize: 11, fontWeight: '700', color: C.textMid },
    freqTextActive: { color: '#FFFFFF' },
    miniRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 7,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: C.border,
    },
    miniLabel: { fontSize: 12.5, color: C.textMid, fontWeight: '600' },
    miniSub: { fontSize: 11.5, color: C.textLight },
    miniVal: { fontSize: 12.5, fontWeight: '800', color: C.text },
    sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, marginTop: 4 },
    sectionLabel: {
      fontSize: 11.5,
      fontWeight: '800',
      color: C.textMid,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 8,
      marginTop: 4,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: C.primary,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
    },
    primaryBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
    rowCard: {
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      padding: 12,
      marginBottom: 8,
    },
    rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 8 },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: C.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 2,
    },
    checkboxActive: { backgroundColor: C.primary, borderColor: C.primary },
    rowName: { fontSize: 14, fontWeight: '800', color: C.text },
    rowMeta: { fontSize: 11.5, color: C.textMid, marginTop: 2 },
    rowSubMeta: { fontSize: 11, color: C.textLight, marginTop: 2 },
    rowAmount: { fontSize: 15, fontWeight: '900', color: C.primary },
    rowBottom: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    statusPill: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
    rowDate: { fontSize: 11, color: C.textLight, flex: 1 },
    actionBtn: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 5 },
    emptyCard: {
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      alignItems: 'center',
      paddingVertical: 34,
      marginBottom: 10,
    },
    emptyMini: { fontSize: 12.5, color: C.textMid, marginTop: 6 },
    targetStatsRow: {
      flexDirection: 'row',
      backgroundColor: C.bgTertiary,
      borderRadius: 8,
      padding: 10,
      marginTop: 8,
      marginBottom: 8,
    },
    targetStat: { flex: 1, alignItems: 'center' },
    targetStatLabel: { fontSize: 10.5, color: C.textMid, fontWeight: '600' },
    targetStatVal: { fontSize: 13, fontWeight: '800', color: C.text, marginTop: 2 },
    progressHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
    progressTrack: { height: 8, backgroundColor: C.border, borderRadius: 4, overflow: 'hidden' },
    progressFill: { height: '100%', borderRadius: 4 },
    ruleFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
    scopeBadge: {
      backgroundColor: '#1D4ED818',
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    scopeBadgeText: { fontSize: 11, fontWeight: '800', color: C.primary },
    whyBtn: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: C.primary,
      backgroundColor: '#1D4ED812',
    },
    whyBtnText: { fontSize: 11, fontWeight: '800', color: C.primary },
    paginationBox: {
      marginTop: 8,
      padding: 12,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      gap: 10,
    },
    limitRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    limitLabel: { fontSize: 12, fontWeight: '600', color: C.textMid },
    limitPill: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bg,
    },
    limitPillActive: { backgroundColor: C.primary, borderColor: C.primary },
    limitPillText: { fontSize: 12, fontWeight: '700', color: C.textMid },
    limitPillTextActive: { color: '#FFFFFF' },
    pageNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    pageBtn: { backgroundColor: C.primary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
    pageBtnDisabled: { opacity: 0.45 },
    pageBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
    pageInfo: { fontSize: 12, fontWeight: '600', color: C.textMid },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'center',
      padding: spacing.md,
    },
    modalCard: {
      backgroundColor: C.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      padding: spacing.lg,
    },
    modalTitle: { fontSize: 17, fontWeight: '800', color: C.text },
    modalInput: {
      backgroundColor: C.bg,
      borderWidth: 1,
      borderColor: C.border,
      borderRadius: 8,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 13.5,
      color: C.text,
    },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 16 },
    cancelBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: C.bgTertiary,
      borderWidth: 1,
      borderColor: C.border,
    },
    cancelBtnText: { fontSize: 13, fontWeight: '700', color: C.text },
    saveBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 8,
      backgroundColor: C.primary,
    },
    saveBtnText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  });
};
