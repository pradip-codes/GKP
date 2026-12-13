import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal,
  TextInput,
  FlatList,
} from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import { Button } from '../../../components/Button';
import {
  fetchSuperAdminWalletOverview,
  fetchWithdrawalRequests,
  approveWithdrawalRequest,
  rejectWithdrawalRequest,
  manualWalletAdjust,
  fetchRazorpayBalance,
} from '../../../services/super-admin.service';
import apiClient from '../../../services/api';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';


export default function SuperAdminWalletScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'commissions' | 'withdrawals' | 'incentives' | 'team' | 'partners' | 'add_funds' | 'ledger'>('overview');
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING');

  const [overview, setOverview] = useState<any>(null);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [wPage, setWPage] = useState(1);
  const [wPageSize, setWPageSize] = useState<number | 'ALL'>(15);
  const [razorpayBalance, setRazorpayBalance] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  // Manual wallet adjustment modal (website parity)
  const [manualModalVisible, setManualModalVisible] = useState(false);
  const [manualPartnerId, setManualPartnerId] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualType, setManualType] = useState<'credit' | 'debit'>('credit');
  const [manualDesc, setManualDesc] = useState('');
  const [manualLoading, setManualLoading] = useState(false);

  // Action Modal State
  const [actionModalVisible, setActionModalVisible] = useState(false);
  const [isApproving, setIsApproving] = useState(true);
  const [selectedWithdrawal, setSelectedWithdrawal] = useState<any>(null);
  const [noteOrReason, setNoteOrReason] = useState('');
  const [processing, setProcessing] = useState(false);

  const [commissions, setCommissions] = useState<any[]>([]);
  const [commSubTab, setCommSubTab] = useState<'pending' | 'approved'>('pending');
  const [incentives, setIncentives] = useState<any[]>([]);
  const [incSubTab, setIncSubTab] = useState<'pending' | 'paid' | 'all'>('pending');
  const [incKpi, setIncKpi] = useState<any>({});
  const [teamCommissions, setTeamCommissions] = useState<any[]>([]);
  const [partnersOverview, setPartnersOverview] = useState<any[]>([]);
  const [fundRequests, setFundRequests] = useState<any[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<any[]>([]);
  const [tabLoading, setTabLoading] = useState(false);

  const walletTabs = [
    { id: 'overview', label: 'Overview', icon: '📊' },
    { id: 'commissions', label: 'Commissions', icon: '💰' },
    { id: 'withdrawals', label: 'Withdrawals', icon: '💳' },
    { id: 'incentives', label: 'Incentives', icon: '🎁' },
    { id: 'team', label: 'Team', icon: '👥' },
    { id: 'partners', label: 'Partners', icon: '🤝' },
    { id: 'add_funds', label: 'Add Funds', icon: '➕' },
    { id: 'ledger', label: 'Ledger', icon: '📜' },
  ];

  // Lazy-load tab data — same endpoints as website ManageWallet
  useEffect(() => {
    if (activeTab === 'overview') return;
    const load = async () => {
      setTabLoading(true);
      try {
        switch (activeTab) {
          case 'commissions': {
            const res = await apiClient.get(commSubTab === 'pending' ? '/wallet/admin/commissions/pending' : '/wallet/admin/commissions/approved', { params: { limit: 200 } });
            setCommissions(res.data?.data || res.data || []);
            break;
          }
          case 'incentives': {
            const res = await apiClient.get('/employees/incentives/overview', { params: { limit: 500 } });
            const d = res.data?.data || res.data || {};
            setIncKpi(d.kpi || {});
            const table = d.table?.data || d.data || [];
            const arr = Array.isArray(table) ? table : [];
            setIncentives(incSubTab === 'pending'
              ? arr.filter((r: any) => ['PENDING','HOLD','ON_HOLD','HELD','HELD_APPFILE_PENDING','HELD_TARGET_PENDING','IN_REVIEW'].includes((r.status||'').toUpperCase()))
              : incSubTab === 'paid'
              ? arr.filter((r: any) => ['RELEASE','RELEASED','PAID','COMPLETED'].includes((r.status||'').toUpperCase()))
              : arr);
            break;
          }
          case 'team': {
            const res = await apiClient.get('/wallet/admin/team-commissions', { params: { limit: 200 } });
            setTeamCommissions(res.data?.data || res.data || []);
            break;
          }
          case 'partners': {
            const res = await apiClient.get('/wallet/admin/partners-overview');
            setPartnersOverview(res.data?.data || res.data || []);
            break;
          }
          case 'add_funds': {
            const res = await apiClient.get('/wallet/admin/fund-requests', { params: { limit: 200 } });
            setFundRequests(res.data?.data || res.data || []);
            break;
          }
          case 'ledger': {
            const res = await apiClient.get('/wallet/ledger', { params: { limit: 200 } });
            setLedgerEntries(res.data?.data || res.data || []);
            break;
          }
        }
      } catch (e) {
        console.warn('Tab load failed', e);
      } finally {
        setTabLoading(false);
      }
    };
    load();
  }, [activeTab, commSubTab, incSubTab]);

  const releaseCommission = async (id: any) => {
    try {
      await apiClient.post(`/wallet/admin/commissions/${id}/release`);
      Alert.alert('Released', 'Commission released');
      setActiveTab('overview'); setTimeout(() => setActiveTab('commissions'), 50);
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Release failed');
    }
  };

  const processWithdrawal = async (id: any, action: 'transfer' | 'reject') => {
    try {
      await apiClient.post(`/wallet/admin/withdrawals/${id}/process`, { action, approved: action === 'transfer' });
      Alert.alert('Done', `Withdrawal ${action === 'transfer' ? 'transferred' : 'rejected'}`);
      loadWalletData();
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Process failed');
    }
  };

  const updateIncentiveStatus = async (id: any, status: string) => {
    try {
      await apiClient.post(`/employees/incentives/${id}/update-status`, { status });
      Alert.alert('Updated', 'Incentive status updated');
      setActiveTab('overview'); setTimeout(() => setActiveTab('incentives'), 50);
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Update failed');
    }
  };

  const loadWalletData = useCallback(async () => {
    try {
      setLoading(true);
      const [overviewRes, withdrawalsRes, rzRes] = await Promise.all([
        fetchSuperAdminWalletOverview().catch(() => null),
        fetchWithdrawalRequests({
          status: statusFilter !== 'ALL' ? statusFilter : undefined,
        }).catch(() => ({ data: [] })),
        fetchRazorpayBalance(),
      ]);

      if (overviewRes?.data || overviewRes) {
        setOverview(overviewRes.data || overviewRes);
      }

      const list = Array.isArray(withdrawalsRes?.data)
        ? withdrawalsRes.data
        : Array.isArray(withdrawalsRes?.withdrawals)
        ? withdrawalsRes.withdrawals
        : Array.isArray(withdrawalsRes)
        ? withdrawalsRes
        : [];
      setWithdrawals(list);
      if (rzRes?.available_balance != null) setRazorpayBalance(rzRes.available_balance);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load wallet data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadWalletData();
  }, [loadWalletData]);

  const onRefresh = () => {
    setRefreshing(true);
    loadWalletData();
  };

  // Manual wallet adjustment — POST /superadmin/wallet/manual-credit|debit
  const handleManualAdjust = async () => {
    const amt = parseFloat(manualAmount);
    if (!manualPartnerId.trim()) return Alert.alert('Partner ID required', 'Enter the partner profile ID.');
    if (isNaN(amt) || amt <= 0) return Alert.alert('Invalid amount', 'Enter a valid amount greater than 0.');
    try {
      setManualLoading(true);
      await manualWalletAdjust(manualPartnerId.trim(), amt, manualType, manualDesc.trim() || undefined);
      Alert.alert('Success', `Wallet ${manualType === 'credit' ? 'credited' : 'debited'} by ₹${amt.toLocaleString('en-IN')}`);
      setManualModalVisible(false);
      setManualPartnerId(''); setManualAmount(''); setManualDesc('');
      loadWalletData();
    } catch (err: any) {
      Alert.alert('Failed', err.message || 'Could not adjust wallet');
    } finally {
      setManualLoading(false);
    }
  };

  // Export CSV — mirrors website wallet export
  const handleExportCsv = async () => {
    try {
      setExporting(true);
      if (!withdrawals.length) return Alert.alert('Export', 'No withdrawal records to export.');
      const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const headers = ['Partner', 'Amount', 'Status', 'Requested At', 'UTR', 'Notes'];
      const rows = withdrawals.map((w: any) => [
        w.partner_name || w.user_name || w.partner_code,
        w.amount,
        w.status,
        w.created_at ? new Date(w.created_at).toLocaleDateString('en-IN') : '',
        w.utr_number || w.transaction_reference || '',
        w.admin_note || w.rejection_reason || w.notes || '',
      ].map(esc).join(','));
      const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
      const uri = `${FileSystem.cacheDirectory}wallet_withdrawals_${Date.now()}.csv`;
      await FileSystem.writeAsStringAsync(uri, csv, { encoding: (FileSystem as any).EncodingType?.UTF8 ?? 'utf8' });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: 'Export Withdrawals' });
      } else {
        Alert.alert('Export', `Saved to ${uri}`);
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err.message || 'Could not export');
    } finally {
      setExporting(false);
    }
  };

  const handleAction = async () => {
    if (!selectedWithdrawal) return;
    try {
      setProcessing(true);
      if (isApproving) {
        await approveWithdrawalRequest(selectedWithdrawal.id, noteOrReason || 'Approved by Super Admin');
        // Website parity: trigger RazorpayX transfer via process endpoint
        try { await processWithdrawal(selectedWithdrawal.id, 'transfer'); } catch {}
        Alert.alert('Approved', `Withdrawal of ₹${selectedWithdrawal.amount} approved`);
      } else {
        if (!noteOrReason.trim()) {
          Alert.alert(i18n.t('app_app_super_admin_wallet.alert_required','Required'), i18n.t('app_app_super_admin_wallet.alertmsg_please_enter_a_reason_for_reje','Please enter a reason for rejection'));
          setProcessing(false);
          return;
        }
        await rejectWithdrawalRequest(selectedWithdrawal.id, noteOrReason);
        Alert.alert('Rejected', `Withdrawal request rejected`);
      }
      setActionModalVisible(false);
      loadWalletData();
    } catch (err: any) {
      Alert.alert('Action Failed', err.message || 'Could not process withdrawal');
    } finally {
      setProcessing(false);
    }
  };

  const filterTabs = [
    { key: 'PENDING', label: 'Pending' },
    { key: 'APPROVED', label: 'Approved' },
    { key: 'REJECTED', label: 'Rejected' },
    { key: 'ALL', label: 'All Requests' },
  ];

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{i18n.t('wallet.wallet_settlements','Wallet & Settlements')} </Text>
        </View>
        <TouchableOpacity
          style={{ padding: 7, borderRadius: 8, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border }}
          onPress={onRefresh}
        >
          <Icon name="refresh-cw" size={16} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
        keyboardShouldPersistTaps="handled"
      >
      {/* Tab Navigation */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.tabScroll}
      >
        {walletTabs.map((tab) => (
          <TouchableOpacity
            key={tab.id}
            style={[
              styles.tabButton,
              {
                backgroundColor: activeTab === tab.id ? colors.primary : colors.card,
                borderColor: activeTab === tab.id ? colors.primary : colors.border,
              },
            ]}
            onPress={() => setActiveTab(tab.id as any)}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 15 }}>{tab.icon}</Text>
            <Text
              style={[
                styles.tabButtonText,
                { color: activeTab === tab.id ? '#FFF' : colors.text },
              ]}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Tab content — overview/withdrawals vs new tabs */}
      {(activeTab === 'overview' || activeTab === 'withdrawals') ? (
      <>
      {/* Financial KPI Banner */}
      <View style={styles.overviewContainer}>
        <View style={styles.overviewCard}>
          <Text style={styles.overviewLabel}>{i18n.t('wallet.pending_settlements','Pending Settlements')} </Text>
          <Text style={[styles.overviewAmount, { color: '#F59E0B' }]}>
            ₹{(overview?.pending_payouts || overview?.pendingWithdrawalAmount || 0).toLocaleString('en-IN')}
          </Text>
          <Text style={styles.overviewSub}>
            {overview?.pending_count || withdrawals.filter((w) => (w.status || '').toUpperCase() === 'PENDING').length} Requests awaiting action
          </Text>
        </View>

        <View style={styles.kpiRow}>
          <View style={styles.miniKpi}>
            <Text style={styles.miniKpiLabel}>{i18n.t('wallet.total_disbursed','Total Disbursed')} </Text>
            <Text style={[styles.miniKpiValue, { color: colors.primary }]}>
              ₹{(overview?.total_paid_out || overview?.totalPaidOut || 0).toLocaleString('en-IN')}
            </Text>
          </View>
          <View style={styles.miniKpi}>
            <Text style={styles.miniKpiLabel}>{i18n.t('wallet.system_escrow','System Escrow')} </Text>
            <Text style={styles.miniKpiValue}>
              ₹{(overview?.system_balance || overview?.escrowBalance || 0).toLocaleString('en-IN')}
            </Text>
          </View>
        </View>

        {/* RazorpayX live balance — website parity */}
        <View style={styles.miniKpi}>
          <Text style={styles.miniKpiLabel}>RazorpayX Live Balance</Text>
          <Text style={[styles.miniKpiValue, { color: colors.primary }]}>
            {razorpayBalance !== null ? `₹${razorpayBalance.toLocaleString('en-IN')}` : '—'}
          </Text>
        </View>
      </View>

      {/* Action row — Manual Adjust + Export (website parity) */}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: spacing.md, marginBottom: 8 }}>
        <TouchableOpacity style={styles.actionRowBtn} onPress={() => setManualModalVisible(true)}>
          <Icon name="plus-circle" size={15} color={colors.primary} />
          <Text style={styles.actionRowBtnText}>Manual Adjust</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.actionRowBtn, { backgroundColor: colors.primary, borderColor: colors.primary }]} onPress={handleExportCsv} disabled={exporting}>
          {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={15} color="#fff" />}
          <Text style={[styles.actionRowBtnText, { color: '#fff' }]}>Export CSV</Text>
        </TouchableOpacity>
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterRow}>
        {filterTabs.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.filterBtn, statusFilter === tab.key && styles.activeFilterBtn]}
            onPress={() => { setStatusFilter(tab.key as any); setWPage(1); }}
          >
            <Text style={[styles.filterBtnText, statusFilter === tab.key && styles.activeFilterBtnText]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Withdrawals List */}
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>{i18n.t('wallet.loading_settlements','Loading settlements...')} </Text>
        </View>
      ) : (
        <View style={styles.contentList}>
          {withdrawals.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Icon name="credit-card" size={48} color={colors.textLight} />
              <Text style={styles.emptyTitle}>{i18n.t('wallet.no_withdrawal_requests','No Withdrawal Requests')} </Text>
              <Text style={styles.emptyDesc}>No requests match the {statusFilter.toLowerCase()} filter.</Text>
            </View>
          ) : (() => {
            const totalW = withdrawals.length;
            const effWSize = wPageSize === 'ALL' ? Math.max(totalW, 1) : wPageSize;
            const wTotalPages = Math.max(1, Math.ceil(totalW / effWSize));
            const wSafePage = Math.min(wPage, wTotalPages);
            const pagedWithdrawals = wPageSize === 'ALL'
              ? withdrawals
              : withdrawals.slice((wSafePage - 1) * effWSize, wSafePage * effWSize);

            return (
            <>
            {pagedWithdrawals.map((req) => {
              const status = (req.status || 'PENDING').toUpperCase();
              const isPending = status === 'PENDING';

              let badgeBg = colors.warningSoft;
              let badgeColor = '#B45309';
              if (status === 'APPROVED' || status === 'PAID') {
                badgeBg = '#DCFCE7';
                badgeColor = '#15803D';
              } else if (status === 'REJECTED') {
                badgeBg = colors.errorSoft;
                badgeColor = '#B91C1C';
              }

              return (
                <Card key={req.id} style={styles.reqCard}>
                  <View style={styles.cardHeader}>
                    <View style={styles.avatarCircle}>
                      <Text style={styles.avatarText}>₹</Text>
                    </View>
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={styles.partnerName}>{req.partner_name || req.user_name || 'Partner'}</Text>
                      <Text style={styles.reqSub}>
                        {req.partner_code ? `Code: ${req.partner_code} • ` : ''}
                        {new Date(req.created_at || Date.now()).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.statusBadgeText, { color: badgeColor }]}>{status}</Text>
                    </View>
                  </View>

                  <View style={styles.amountBox}>
                    <Text style={styles.amountLabel}>{i18n.t('wallet.requested_amount','Requested Amount')} </Text>
                    <Text style={styles.amountValue}>₹{(req.amount || 0).toLocaleString('en-IN')}</Text>
                  </View>

                  {/* Bank Info */}
                  <View style={styles.bankBox}>
                    <Text style={styles.bankLabel}>{i18n.t('wallet.bank_details','Bank Details')} </Text>
                    <Text style={styles.bankValue}>
                      {req.bank_name || 'Bank'} • A/C: {req.account_number || '••••••••'}
                    </Text>
                    <Text style={styles.bankSub}>IFSC: {req.ifsc_code || 'N/A'}</Text>
                  </View>

                  {/* Action Buttons */}
                  {isPending && (
                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        style={[styles.actionBtn, { backgroundColor: '#EF4444' }]}
                        onPress={() => {
                          setSelectedWithdrawal(req);
                          setIsApproving(false);
                          setNoteOrReason('');
                          setActionModalVisible(true);
                        }}
                      >
                        <Icon name="x" size={14} color="#fff" />
                        <Text style={styles.actionBtnText}>{i18n.t('wallet.reject','Reject')} </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.actionBtn, { backgroundColor: colors.success, flex: 2 }]}
                        onPress={() => {
                          setSelectedWithdrawal(req);
                          setIsApproving(true);
                          setNoteOrReason('');
                          setActionModalVisible(true);
                        }}
                      >
                        <Icon name="check" size={14} color="#fff" />
                        <Text style={styles.actionBtnText}>{i18n.t('wallet.approve_pay','Approve & Pay')} </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </Card>
              );
            })}

            {/* Pagination */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingVertical: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                {([10, 15, 25, 50, 'ALL'] as const).map((n) => (
                  <TouchableOpacity
                    key={String(n)}
                    onPress={() => { setWPageSize(n); setWPage(1); }}
                    style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: wPageSize === n ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0') }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: wPageSize === n ? '#fff' : colors.text }}>{n === 'ALL' ? 'All' : n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>Page {wSafePage} of {wTotalPages} • {totalW} requests</Text>
              {wPageSize !== 'ALL' && wTotalPages > 1 && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    disabled={wSafePage <= 1}
                    onPress={() => setWPage((p) => Math.max(1, p - 1))}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: wSafePage <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}
                  >
                    <Text style={{ color: wSafePage <= 1 ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Previous</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={wSafePage >= wTotalPages}
                    onPress={() => setWPage((p) => Math.min(wTotalPages, p + 1))}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: wSafePage >= wTotalPages ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}
                  >
                    <Text style={{ color: wSafePage >= wTotalPages ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
            </>
            );
          })()}
        </View>
      )}
      </>
      ) : (
      <View style={[styles.contentList, { padding: spacing.md }]}>
        {tabLoading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
        ) : activeTab === 'commissions' ? (
          <>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              {(['pending', 'approved'] as const).map((t) => (
                <TouchableOpacity key={t} style={[styles.filterBtn, commSubTab === t && styles.activeFilterBtn]} onPress={() => setCommSubTab(t)}>
                  <Text style={[styles.filterBtnText, commSubTab === t && styles.activeFilterBtnText]}>{t.toUpperCase()}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {commissions.length === 0 ? <Text style={styles.emptyDesc}>No {commSubTab} commissions</Text> : commissions.map((c: any, i: number) => (
              <Card key={c.id || i} style={styles.reqCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partnerName}>{c.partner_name || c.name || c.partner_id || 'Commission'}</Text>
                    <Text style={styles.reqSub}>{c.product || c.type || c.source || ''} • {c.created_at ? new Date(c.created_at).toLocaleDateString('en-IN') : ''}</Text>
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.primary }}>₹{(c.amount || c.commission_amount || 0).toLocaleString('en-IN')}</Text>
                </View>
                {commSubTab === 'pending' && (
                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.primary, alignSelf: 'flex-end', marginTop: 8 }]} onPress={() => releaseCommission(c.id)}>
                    <Icon name="check" size={13} color="#fff" />
                    <Text style={styles.actionBtnText}>Release</Text>
                  </TouchableOpacity>
                )}
              </Card>
            ))}
          </>
        ) : activeTab === 'incentives' ? (
          <>
            {/* KPI row — website incPayload.kpi parity */}
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              {[
                ['Pending', incKpi.pending ?? incKpi.pending_count ?? '—'],
                ['Paid', incKpi.paid ?? incKpi.paid_count ?? '—'],
                ['Total', incKpi.total ?? incKpi.total_count ?? incentives.length],
              ].map(([l, v]) => (
                <View key={l as string} style={{ flex: 1, backgroundColor: colors.card, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 10, alignItems: 'center' }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.primary }}>{v}</Text>
                  <Text style={{ fontSize: 9, fontWeight: '700', color: colors.textLight }}>{l}</Text>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              {(['pending', 'paid', 'all'] as const).map((t) => (
                <TouchableOpacity key={t} style={[styles.filterBtn, incSubTab === t && styles.activeFilterBtn]} onPress={() => setIncSubTab(t)}>
                  <Text style={[styles.filterBtnText, incSubTab === t && styles.activeFilterBtnText]}>{t.toUpperCase()}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {incentives.length === 0 ? <Text style={styles.emptyDesc}>No incentives</Text> : incentives.map((inc: any, i: number) => (
              <Card key={inc.id || i} style={styles.reqCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partnerName}>{inc.employee_name || inc.name || inc.employee_id || 'Incentive'}</Text>
                    <Text style={styles.reqSub}>{inc.type || inc.reason || ''} • {(inc.status || '').toUpperCase()}</Text>
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.primary }}>₹{(inc.amount || 0).toLocaleString('en-IN')}</Text>
                </View>
                {['PENDING', 'HOLD', 'ON_HOLD', 'IN_REVIEW'].includes((inc.status || '').toUpperCase()) && (
                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.primary, alignSelf: 'flex-end', marginTop: 8 }]} onPress={() => updateIncentiveStatus(inc.id, 'RELEASED')}>
                    <Text style={styles.actionBtnText}>Mark Paid</Text>
                  </TouchableOpacity>
                )}
              </Card>
            ))}
          </>
        ) : activeTab === 'team' ? (
          <>
            {teamCommissions.length === 0 ? <Text style={styles.emptyDesc}>No team commissions</Text> : teamCommissions.map((t: any, i: number) => (
              <Card key={t.id || i} style={styles.reqCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partnerName}>{t.member_name || t.name || t.team_member_id || 'Member'}</Text>
                    <Text style={styles.reqSub}>{t.role || t.level || ''} • {t.created_at ? new Date(t.created_at).toLocaleDateString('en-IN') : ''}</Text>
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.primary }}>₹{(t.amount || t.commission || 0).toLocaleString('en-IN')}</Text>
                </View>
                <Text style={styles.reqSub}>Rate: {t.commission_rate ?? t.rate ?? '—'}% • Status: {(t.status || 'PENDING').toUpperCase()}</Text>
              </Card>
            ))}
          </>
        ) : activeTab === 'partners' ? (
          <>
            {partnersOverview.length === 0 ? <Text style={styles.emptyDesc}>No partner wallets</Text> : partnersOverview.map((p: any, i: number) => (
              <Card key={p.id || p.partner_id || i} style={styles.reqCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partnerName}>{p.partner_name || p.name || 'Partner'}</Text>
                    <Text style={styles.reqSub}>{p.partner_code || p.mobile || ''}</Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginTop: 8 }}>
                  {[['Balance', p.balance ?? p.wallet_balance], ['Earned', p.total_earned], ['Pending', p.pending_amount]].map(([l, v]) => (
                    <View key={l as string} style={{ alignItems: 'center' }}>
                      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>₹{(Number(v) || 0).toLocaleString('en-IN')}</Text>
                      <Text style={{ fontSize: 9, fontWeight: '700', color: colors.textLight }}>{l}</Text>
                    </View>
                  ))}
                </View>
              </Card>
            ))}
          </>
        ) : activeTab === 'add_funds' ? (
          <>
            <Text style={styles.sectionTitle}>Fund Requests</Text>
            {fundRequests.length === 0 ? <Text style={styles.emptyDesc}>No fund requests</Text> : fundRequests.map((f: any, i: number) => (
              <Card key={f.id || i} style={styles.reqCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partnerName}>{f.partner_name || f.requested_by || 'Request'}</Text>
                    <Text style={styles.reqSub}>{f.created_at ? new Date(f.created_at).toLocaleDateString('en-IN') : ''} • {(f.status || 'PENDING').toUpperCase()}</Text>
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.primary }}>₹{(f.amount || 0).toLocaleString('en-IN')}</Text>
                </View>
                {['PENDING', 'REQUESTED'].includes((f.status || '').toUpperCase()) && (
                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.primary, alignSelf: 'flex-end', marginTop: 8 }]} onPress={() => Alert.alert('Approve', 'Approve this fund request?', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Approve', onPress: async () => { try { await apiClient.post(`/wallet/admin/fund-requests/${f.id}/approve`); loadWalletData(); } catch (e: any) { Alert.alert('Error', e?.response?.data?.message || 'Failed'); } } },
                  ])}>
                    <Text style={styles.actionBtnText}>Approve</Text>
                  </TouchableOpacity>
                )}
              </Card>
            ))}
          </>
        ) : activeTab === 'ledger' ? (
          <>
            {ledgerEntries.length === 0 ? <Text style={styles.emptyDesc}>No ledger entries</Text> : ledgerEntries.map((l: any, i: number) => (
              <Card key={l.id || i} style={styles.reqCard}>
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.partnerName}>{l.description || l.type || 'Transaction'}</Text>
                    <Text style={styles.reqSub}>{l.partner_name || l.user_name || ''} • {l.created_at ? new Date(l.created_at).toLocaleDateString('en-IN') : ''}</Text>
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: (l.type || '').toLowerCase() === 'credit' ? colors.primary : '#DC2626' }}>
                    {(l.type || '').toLowerCase() === 'credit' ? '+' : '−'}₹{(Math.abs(l.amount || 0)).toLocaleString('en-IN')}
                  </Text>
                </View>
                <Text style={styles.reqSub}>Balance: ₹{(l.balance_after ?? l.running_balance ?? 0).toLocaleString('en-IN')}</Text>
              </Card>
            ))}
          </>
        ) : null}
      </View>
      )}
      </ScrollView>

      {/* Confirmation Modal */}
      {/* Manual Wallet Adjustment Modal — website parity */}
      <Modal visible={manualModalVisible} transparent animationType="fade" onRequestClose={() => setManualModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Manual Wallet Adjustment</Text>
            <Text style={styles.modalSub}>Credit or debit a partner wallet directly (creates a ledger entry).</Text>

            <Text style={styles.modalLabel}>Type</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              {(['credit', 'debit'] as const).map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[styles.typeBtn, manualType === t && { backgroundColor: t === 'credit' ? colors.primary : '#DC2626', borderColor: t === 'credit' ? colors.primary : '#DC2626' }]}
                  onPress={() => setManualType(t)}
                >
                  <Text style={[styles.typeBtnText, manualType === t && { color: '#fff' }]}>{t === 'credit' ? 'Credit +' : 'Debit −'}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.modalLabel}>Partner Profile ID *</Text>
            <TextInput style={styles.modalInput} placeholder="e.g. 51a9086a-..." placeholderTextColor={colors.textLight} value={manualPartnerId} onChangeText={setManualPartnerId} autoCapitalize="none" />

            <Text style={styles.modalLabel}>Amount (₹) *</Text>
            <TextInput style={styles.modalInput} placeholder="0.00" placeholderTextColor={colors.textLight} value={manualAmount} onChangeText={setManualAmount} keyboardType="decimal-pad" />

            <Text style={styles.modalLabel}>Description</Text>
            <TextInput style={styles.modalInput} placeholder="Reason for adjustment" placeholderTextColor={colors.textLight} value={manualDesc} onChangeText={setManualDesc} />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setManualModalVisible(false)} disabled={manualLoading}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: manualType === 'credit' ? colors.primary : '#DC2626' }]} onPress={handleManualAdjust} disabled={manualLoading}>
                {manualLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmText}>{manualType === 'credit' ? 'Credit' : 'Debit'}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={actionModalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {isApproving ? 'Approve Settlement' : 'Reject Settlement'}
            </Text>
            <Text style={styles.modalSub}>
              {isApproving
                ? `Confirm payout of ₹${selectedWithdrawal?.amount} to ${selectedWithdrawal?.partner_name || 'partner'}.`
                : `Specify the reason for rejecting this payout request.`}
            </Text>

            <Text style={styles.inputLabel}>
              {isApproving ? 'Transaction Reference / Notes (Optional)' : 'Rejection Reason (Required)'}
            </Text>
            <TextInput
              style={styles.modalInput}
              value={noteOrReason}
              onChangeText={setNoteOrReason}
              placeholder={isApproving ? 'e.g. UTR12345678 or NEFT ref' : 'e.g. Invalid bank details / account mismatch'}
              multiline={!isApproving}
              numberOfLines={isApproving ? 1 : 3}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setActionModalVisible(false)}
                disabled={processing}
              >
                <Text style={styles.modalCancelText}>{i18n.t('wallet.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalConfirmBtn,
                  { backgroundColor: isApproving ? colors.success : '#EF4444' },
                ]}
                onPress={handleAction}
                disabled={processing}
              >
                {processing ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalConfirmText}>
                    {isApproving ? 'Confirm Approval' : 'Reject Request'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createThemedStyles = (C: ThemeColors) => {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  tabScroll: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
  },
  tabButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  header: {
    backgroundColor: C.card,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    color: C.textLight,
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: C.text,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
    marginBottom: 8,
  },
  overviewContainer: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  overviewCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: C.border,
  },
  overviewLabel: {
    fontSize: 11,
    color: C.textLight,
    fontWeight: '600',
  },
  overviewAmount: {
    fontSize: 24,
    fontWeight: '800',
    marginVertical: 4,
  },
  overviewSub: {
    fontSize: 11,
    color: C.textMid,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  miniKpi: {
    flex: 1,
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: C.border,
  },
  miniKpiLabel: {
    fontSize: 10,
    color: C.textLight,
    fontWeight: '600',
  },
  miniKpiValue: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
    marginTop: 2,
  },
  filterRow: {
    flexDirection: 'row',
    backgroundColor: C.card,
    padding: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    gap: 4,
  },
  filterBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
  },
  activeFilterBtn: {
    backgroundColor: `${C.primary}15`,
  },
  filterBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textLight,
  },
  activeFilterBtnText: {
    color: C.primary,
    fontWeight: '700',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.md,
    fontSize: 13,
    color: C.textMid,
  },
  contentList: {
    flex: 1,
    padding: spacing.md,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: C.text,
    marginTop: spacing.md,
  },
  emptyDesc: {
    fontSize: 12,
    color: C.textMid,
    marginTop: 4,
    textAlign: 'center',
  },
  reqCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '800',
    color: C.primary,
  },
  partnerName: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
  },
  reqSub: {
    fontSize: 11,
    color: C.textMid,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  amountBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  amountLabel: {
    fontSize: 12,
    color: C.textMid,
    fontWeight: '600',
  },
  amountValue: {
    fontSize: 16,
    fontWeight: '800',
    color: C.primary,
  },
  bankBox: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  bankLabel: {
    fontSize: 10,
    color: C.textLight,
    fontWeight: '600',
  },
  bankValue: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    marginTop: 2,
  },
  bankSub: {
    fontSize: 11,
    color: C.textMid,
    marginTop: 1,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.lg,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
  },
  modalSub: {
    fontSize: 12,
    color: C.textMid,
    marginTop: 4,
    marginBottom: spacing.md,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.inputBorder,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    marginBottom: spacing.md,
    color: C.text,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: C.textMid,
  },
  modalConfirmBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
  },
  modalConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  actionRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.primary,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  actionRowBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: C.primary,
  },
  typeBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  typeBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: C.textMid,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
    marginBottom: 4,
    marginTop: 8,
  },
});
};;
