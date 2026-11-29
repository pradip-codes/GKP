import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, ActivityIndicator, RefreshControl, Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import apiClient from '../../../services/api';
import { spacing } from '../../../theme/spacing';
import { Icon } from '../../../components/Icon';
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

const STATUS_ACTIONS: Record<string, { label: string; status: string; color: string }[]> = {
  PENDING: [
    { label: 'Approve', status: 'APPROVED', color: '#10B981' },
    { label: 'Reject', status: 'REJECTED', color: '#EF4444' },
  ],
  APPROVED: [
    { label: 'Release', status: 'RELEASE', color: '#3B82F6' },
    { label: 'Hold', status: 'HOLD', color: '#F59E0B' },
  ],
};

const inr = (n: any) => '₹' + (Number(n) || 0).toLocaleString('en-IN');

export default function SuperAdminIncentivesScreen() {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const cardBg = isDark ? '#1E293B' : '#FFFFFF';
  const borderCol = colors.border;

  const [activeTab, setActiveTab] = useState('OVERVIEW');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [data, setData] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const fetchData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true); else setLoading(true);
      let effectiveStatus = statusFilter || undefined;
      if (!statusFilter && activeTab === 'RELEASED') effectiveStatus = 'RELEASE';
      const res = await apiClient.get('/employees/incentives/overview', {
        params: {
          page, limit: 20, search: search || undefined,
          status: effectiveStatus,
        },
      });
      if (res.data?.success) setData(res.data);
    } catch (e) {
      console.error('Incentives overview error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeTab, page, search, statusFilter]);

  useEffect(() => { setPage(1); }, [activeTab, search, statusFilter]);
  useEffect(() => { fetchData(); }, [fetchData]);

  const updateStatus = async (row: any, status: string) => {
    const id = row.incentive_id || row.id;
    if (!id) return;
    Alert.alert('Update Status', `Mark incentive as ${status}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        onPress: async () => {
          setActionLoading(String(id));
          try {
            await apiClient.post(`/employees/incentives/${id}/update-status`, { status });
            fetchData(true);
          } catch (e: any) {
            Alert.alert('Error', e?.response?.data?.message || 'Status update failed');
          } finally {
            setActionLoading(null);
          }
        },
      },
    ]);
  };

  const kpi = data?.kpi || {};
  const tableRows: any[] = data?.table?.data || [];
  const pagination = data?.table?.pagination || {};
  const topEmployees: any[] = data?.top_employees || [];
  const recentPayouts: any[] = data?.recent_payouts || [];
  const trend: any = data?.trend;
  const byStatus: any = data?.by_status || {};
  const byRole: any = data?.by_role || {};

  const rowStatus = (r: any) => String(r.status || r.incentive_status || 'PENDING').toUpperCase();

  const renderRow = (r: any, i: number) => {
    const st = rowStatus(r);
    const actions = STATUS_ACTIONS[st] || [];
    return (
      <View key={r.incentive_id || r.id || i} style={[styles.rowCard, { backgroundColor: cardBg, borderColor: borderCol }]}>
        <View style={styles.rowTop}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.rowName, { color: colors.text }]}>{r.employee_name || r.full_name || 'Employee'}</Text>
            <Text style={[styles.rowMeta, { color: colors.textMid }]}>
              {r.employee_code || r.emp_code || ''} {r.product_name ? `· ${r.product_name}` : ''} {r.bank_name ? `· ${r.bank_name}` : ''}
            </Text>
          </View>
          <Text style={[styles.rowAmount, { color: colors.primary }]}>{inr(r.amount ?? r.incentive_amount ?? r.commission_amount)}</Text>
        </View>
        <View style={styles.rowBottom}>
          <View style={[styles.statusPill, { backgroundColor: st === 'RELEASE' || st === 'RELEASED' || st === 'PAID' ? '#DCFCE7' : st === 'REJECTED' ? '#FEE2E2' : st === 'APPROVED' ? '#DBEAFE' : '#FEF3C7' }]}>
            <Text style={{ fontSize: 10.5, fontWeight: '800', color: st === 'RELEASE' || st === 'RELEASED' || st === 'PAID' ? '#166534' : st === 'REJECTED' ? '#991B1B' : st === 'APPROVED' ? '#1E40AF' : '#92400E' }}>{st}</Text>
          </View>
          {r.created_at ? <Text style={[styles.rowDate, { color: colors.textLight }]}>{new Date(r.created_at).toLocaleDateString('en-IN')}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {actions.map((a) => (
              <TouchableOpacity
                key={a.status}
                style={[styles.actionBtn, { borderColor: a.color }]}
                disabled={actionLoading === String(r.incentive_id || r.id)}
                onPress={() => updateStatus(r, a.status)}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: a.color }}>{t('inc.act_'+a.label.toLowerCase().replace(' ','_'), a.label)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, paddingTop: spacing.lg }}>
        <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 10 }}>
          <Icon name="arrow-left" size={22} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{t('inc.title',t('inc.title','Employee Incentives'))}</Text>
          <Text style={{ fontSize: 11.5, color: colors.textMid }}>{t('inc.subtitle',t('inc.subtitle','Rules, earnings, targets & payout releases'))}</Text>
        </View>
      </View>

      {/* Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: spacing.md, gap: 6, paddingBottom: 8 }}>
        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab.id}
            onPress={() => setActiveTab(tab.id)}
            style={[styles.tab, activeTab === tab.id && { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.tabText, { color: activeTab === tab.id ? '#fff' : colors.textMid }]}>{t(`inc.tab_${tab.id.toLowerCase()}`, tab.label)}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Search + status filter */}
      <View style={{ flexDirection: 'row', paddingHorizontal: spacing.md, gap: 8, marginBottom: 6 }}>
        <TextInput
          style={[styles.search, { borderColor: borderCol, color: colors.text, backgroundColor: cardBg }]}
          placeholder={i18n.t('incentives.search_employee_product','Search employee, product...')}
          placeholderTextColor={colors.textLight}
          value={search}
          onChangeText={setSearch}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {['', 'PENDING', 'APPROVED', 'RELEASE', 'REJECTED'].map((s) => (
            <TouchableOpacity key={s || 'all'} onPress={() => setStatusFilter(s)} style={[styles.filterChip, statusFilter === s && { backgroundColor: colors.primary }]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: statusFilter === s ? '#fff' : colors.textMid }}>{s || 'All'}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {loading && page === 1 ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: colors.textMid, marginTop: 8, fontSize: 12.5 }}>{t('inc.loading',t('inc.loading','Loading incentives...'))}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: spacing.md, paddingBottom: 60 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchData(true)} tintColor={colors.primary} />}
        >
          {/* KPI cards — Overview tab */}
          {(activeTab === 'OVERVIEW' || activeTab === 'PAYOUTS' || activeTab === 'RELEASED') && (
            <View style={styles.kpiGrid}>
              {[
                { label: t('inc.kpiTotal','Total Incentives'), value: inr(kpi.total_incentives ?? kpi.total ?? kpi.gross), color: '#3B82F6' },
                { label: t('inc.kpiPending','Pending'), value: inr(kpi.pending ?? kpi.pending_amount), color: '#F59E0B' },
                { label: t('inc.kpiApproved','Approved'), value: inr(kpi.approved ?? kpi.approved_amount), color: '#8B5CF6' },
                { label: t('inc.kpiReleased','Released'), value: inr(kpi.released ?? kpi.released_amount ?? kpi.paid), color: '#10B981' },
              ].map((k) => (
                <View key={k.label} style={[styles.kpiCard, { backgroundColor: cardBg, borderColor: borderCol, borderLeftColor: k.color }]}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: colors.textLight, textTransform: 'uppercase' }}>{k.label}</Text>
                  <Text style={{ fontSize: 16, fontWeight: '900', color: colors.text, marginTop: 4 }}>{k.value}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Status breakdown */}
          {activeTab === 'OVERVIEW' && Object.keys(byStatus).length > 0 && (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>{t('inc.byStatus',t('inc.byStatus','By Status'))}</Text>
              {Object.entries(byStatus).map(([k, v]: any) => (
                <View key={k} style={styles.miniRow}>
                  <Text style={{ fontSize: 12.5, color: colors.textMid }}>{k}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>{typeof v === 'object' ? (v.count ?? v.total ?? JSON.stringify(v)) : v}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Role breakdown */}
          {activeTab === 'OVERVIEW' && Object.keys(byRole).length > 0 && (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>{t('inc.byRole',t('inc.byRole','By Role'))}</Text>
              {Object.entries(byRole).slice(0, 8).map(([k, v]: any) => (
                <View key={k} style={styles.miniRow}>
                  <Text style={{ fontSize: 12.5, color: colors.textMid }}>{k}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>{typeof v === 'object' ? (v.count ?? v.total ?? JSON.stringify(v)) : v}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Top employees */}
          {activeTab === 'OVERVIEW' && topEmployees.length > 0 && (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>{t('inc.topEarners',t('inc.topEarners','Top Earners'))}</Text>
              {topEmployees.slice(0, 5).map((e: any, i: number) => (
                <View key={i} style={styles.miniRow}>
                  <Text style={{ fontSize: 12.5, color: colors.textMid, flex: 1 }} numberOfLines={1}>{e.employee_name || e.full_name || e.name}{e.employee_code ? ` · ${e.employee_code}` : ''}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.primary }}>{inr(e.total_incentive ?? e.total ?? e.amount)}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Recent payouts */}
          {(activeTab === 'PAYOUTS' || activeTab === 'RELEASED') && recentPayouts.length > 0 && (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>{t('inc.recentPayouts',t('inc.recentPayouts','Recent Payouts'))}</Text>
              {recentPayouts.slice(0, 10).map((p: any, i: number) => (
                <View key={i} style={styles.miniRow}>
                  <Text style={{ fontSize: 12.5, color: colors.textMid, flex: 1 }} numberOfLines={1}>{p.employee_name || p.name || '—'}{p.reference || p.batch_id ? ` · ${p.reference || p.batch_id}` : ''}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#10B981' }}>{inr(p.amount)}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Trend */}
          {activeTab === 'OVERVIEW' && trend && (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>{t('inc.trend',t('inc.trend','Incentive Trend'))}</Text>
              <Text style={{ fontSize: 12, color: colors.textMid }}>
                {typeof trend === 'object' ? JSON.stringify(trend).slice(0, 300) : String(trend)}
              </Text>
            </View>
          )}

          {/* Main table — all tabs list incentives */}
          <Text style={[styles.sectionLabel, { color: colors.textMid }]}>
            {TABS.find((x) => x.id === activeTab)?.label} {t('inc.records','Records')}{pagination.total ? ` (${pagination.total})` : ''}
          </Text>
          {tableRows.length === 0 ? (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderCol, alignItems: 'center', paddingVertical: 30 }]}>
              <Icon name="gift" size={32} color={colors.textLight} />
              <Text style={{ color: colors.textMid, fontSize: 12.5, marginTop: 8 }}>{t('inc.empty',t('inc.empty','No records found'))}</Text>
            </View>
          ) : (
            tableRows.map(renderRow)
          )}

          {/* Pagination */}
          {(pagination.totalPages || 0) > 1 && (
            <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 10 }}>
              <TouchableOpacity disabled={page <= 1} onPress={() => setPage((p) => p - 1)} style={[styles.pageBtn, { borderColor: borderCol, opacity: page <= 1 ? 0.4 : 1 }]}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{t('common.prev',t('common.prev','Prev'))}</Text>
              </TouchableOpacity>
              <Text style={{ color: colors.textMid, fontSize: 12.5 }}>Page {page} / {pagination.totalPages}</Text>
              <TouchableOpacity disabled={page >= (pagination.totalPages || 1)} onPress={() => setPage((p) => p + 1)} style={[styles.pageBtn, { borderColor: borderCol, opacity: page >= (pagination.totalPages || 1) ? 0.4 : 1 }]}>
                <Text style={{ color: colors.text, fontWeight: '700' }}>{t('common.next',t('common.next','Next'))}</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tab: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: '#F1F5F9' },
  tabText: { fontSize: 11.5, fontWeight: '700' },
  search: { flex: 1, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, fontSize: 13 },
  filterChip: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, backgroundColor: '#F1F5F9', justifyContent: 'center' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  kpiCard: { flexGrow: 1, flexBasis: '47%', borderWidth: 1, borderLeftWidth: 4, borderRadius: 12, padding: 10 },
  card: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10 },
  cardTitle: { fontSize: 13.5, fontWeight: '800', marginBottom: 8 },
  miniRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#E2E8F0' },
  sectionLabel: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8, marginTop: 4 },
  rowCard: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 8 },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  rowName: { fontSize: 13.5, fontWeight: '800' },
  rowMeta: { fontSize: 11, marginTop: 2 },
  rowAmount: { fontSize: 15, fontWeight: '900' },
  rowBottom: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusPill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  rowDate: { fontSize: 10.5, flex: 1 },
  actionBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5 },
  pageBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 7 },
});
