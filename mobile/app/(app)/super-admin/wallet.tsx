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
import { colors } from '../../../theme/colors';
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
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';


export default function SuperAdminWalletScreen() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'withdrawals' | 'ledger'>('overview');
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING');

  const [overview, setOverview] = useState<any>(null);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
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

  const walletTabs = [
    { id: 'overview', label: 'Overview', icon: '📊' },
    { id: 'withdrawals', label: 'Withdrawals', icon: '💳' },
    { id: 'ledger', label: 'Ledger', icon: '📜' },
  ];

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
      const csv = [headers.map(esc).join(','), ...rows].join('\n');
      const uri = `${FileSystem.cacheDirectory}wallet_withdrawals_${Date.now()}.csv`;
      await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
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
          <Icon name="chevron-left" size={24} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('wallet.super_admin','SUPER ADMIN')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('wallet.wallet_settlements','Wallet & Settlements')} </Text>
        </View>
      </View>

      {/* Tab Navigation */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabScroll}
      >
        {walletTabs.map((tab) => (
          <TouchableOpacity
            key={tab.id}
            style={[
              styles.tabButton,
              {
                backgroundColor: activeTab === tab.id ? '#008A60' : colors.card,
                borderColor: activeTab === tab.id ? '#008A60' : colors.border,
              },
            ]}
            onPress={() => setActiveTab(tab.id as any)}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 16 }}>{tab.icon}</Text>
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
            <Text style={styles.miniKpiValue}>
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
          <Text style={[styles.miniKpiValue, { color: '#008A60' }]}>
            {razorpayBalance !== null ? `₹${razorpayBalance.toLocaleString('en-IN')}` : '—'}
          </Text>
        </View>
      </View>

      {/* Action row — Manual Adjust + Export (website parity) */}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: spacing.md, marginBottom: 8 }}>
        <TouchableOpacity style={styles.actionRowBtn} onPress={() => setManualModalVisible(true)}>
          <Icon name="plus-circle" size={15} color="#008A60" />
          <Text style={styles.actionRowBtnText}>Manual Adjust</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.actionRowBtn, { backgroundColor: '#008A60' }]} onPress={handleExportCsv} disabled={exporting}>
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
            onPress={() => setStatusFilter(tab.key as any)}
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
          <ActivityIndicator size="large" color={'#008A60'} />
          <Text style={styles.loadingText}>{i18n.t('wallet.loading_settlements','Loading settlements...')} </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.contentList}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          {withdrawals.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Icon name="credit-card" size={48} color={colors.textLight} />
              <Text style={styles.emptyTitle}>{i18n.t('wallet.no_withdrawal_requests','No Withdrawal Requests')} </Text>
              <Text style={styles.emptyDesc}>No requests match the {statusFilter.toLowerCase()} filter.</Text>
            </View>
          ) : (
            withdrawals.map((req) => {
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
            })
          )}
        </ScrollView>
      )}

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
                  style={[styles.typeBtn, manualType === t && { backgroundColor: t === 'credit' ? '#059669' : '#DC2626', borderColor: t === 'credit' ? '#059669' : '#DC2626' }]}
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
              <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: manualType === 'credit' ? '#059669' : '#DC2626' }]} onPress={handleManualAdjust} disabled={manualLoading}>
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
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
    backgroundColor: '#0F172A',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl + 8,
    paddingBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    marginRight: spacing.md,
    padding: 4,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textLight,
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#fff',
  },
  overviewContainer: {
    padding: spacing.md,
    backgroundColor: '#0F172A',
    gap: spacing.sm,
  },
  overviewCard: {
    backgroundColor: '#1E293B',
    borderRadius: 8,
    padding: spacing.md,
  },
  overviewLabel: {
    fontSize: 11,
    color: colors.textLight,
    fontWeight: '600',
  },
  overviewAmount: {
    fontSize: 26,
    fontWeight: '800',
    marginVertical: 4,
  },
  overviewSub: {
    fontSize: 11,
    color: colors.inputBorder,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  miniKpi: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderRadius: 8,
    padding: spacing.sm,
  },
  miniKpiLabel: {
    fontSize: 10,
    color: colors.textLight,
    fontWeight: '600',
  },
  miniKpiValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
    marginTop: 2,
  },
  filterRow: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    padding: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 4,
  },
  filterBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
  },
  activeFilterBtn: {
    backgroundColor: `${'#008A60'}15`,
  },
  filterBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textLight,
  },
  activeFilterBtnText: {
    color: '#008A60',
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
    color: colors.textMid,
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
    color: colors.text,
    marginTop: spacing.md,
  },
  emptyDesc: {
    fontSize: 12,
    color: colors.textMid,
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
    color: '#008A60',
  },
  partnerName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  reqSub: {
    fontSize: 11,
    color: colors.textMid,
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
    backgroundColor: colors.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  amountLabel: {
    fontSize: 12,
    color: colors.textMid,
    fontWeight: '600',
  },
  amountValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#008A60',
  },
  bankBox: {
    backgroundColor: colors.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  bankLabel: {
    fontSize: 10,
    color: colors.textLight,
    fontWeight: '600',
  },
  bankValue: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginTop: 2,
  },
  bankSub: {
    fontSize: 11,
    color: colors.textMid,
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
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.lg,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  modalSub: {
    fontSize: 12,
    color: colors.textMid,
    marginTop: 4,
    marginBottom: spacing.md,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: colors.bgTertiary,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    marginBottom: spacing.md,
    color: colors.text,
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
    color: colors.textMid,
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
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: '#008A60',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  actionRowBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#008A60',
  },
  typeBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  typeBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textMid,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMid,
    marginBottom: 4,
    marginTop: 8,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: colors.text,
    backgroundColor: colors.bg,
  },
});
