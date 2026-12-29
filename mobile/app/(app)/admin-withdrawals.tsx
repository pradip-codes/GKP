import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, TextInput } from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { typography } from '../../theme/typography';
import { Icon } from '../../components/Icon';
import { buildCsvString, exportCsvFile } from '../../utils/csvExport';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface Withdrawal {
  id: string;
  partner_id?: string;
  partner_code?: string;
  first_name?: string;
  last_name?: string;
  mobile?: string;
  amount: number;
  net_amount?: number;
  bank_name?: string;
  account_number?: string;
  ifsc_code?: string;
  upi_id?: string;
  status: string;
  requested_at?: string;
  processed_at?: string;
  rejection_reason?: string;
  admin_note?: string;
  utr_number?: string;
}

export default function AdminWithdrawalsScreen() {
  useTranslation(); // subscribe to language changes
  const { isDark,  colors  } = useTheme();
  const accent = isDark ? colors.primaryDark : colors.primary; // solid enough for white text in dark mode
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('pending');

  // Action modal state
  const [selectedWithdrawal, setSelectedWithdrawal] = useState<Withdrawal | null>(null);
  const [actionModalVisible, setActionModalVisible] = useState(false);
  const [actionType, setActionType] = useState<'approve' | 'reject'>('approve');
  const [utrNumber, setUtrNumber] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetchWithdrawals();
  }, [statusFilter]);

  const fetchWithdrawals = async () => {
    try {
      setLoading(true);
      const params = { status: statusFilter, limit: '100' };
      const response = await apiClient.get('/wallet/withdrawals', { params });
      setWithdrawals(response.data?.data || []);
    } catch (error) {
      console.error('Failed to fetch withdrawals:', error);
      Alert.alert(i18n.t('app_app_admin_withdrawals.alert_error','Error'), i18n.t('app_app_admin_withdrawals.alertmsg_failed_to_load_withdrawals','Failed to load withdrawals'));
    } finally {
      setLoading(false);
    }
  };

  const calculateTDS = (amount: number) => {
    return amount * 0.05; // 5% TDS
  };

  const calculateNetAmount = (amount: number) => {
    return amount - calculateTDS(amount);
  };

  const handleApprove = (withdrawal: Withdrawal) => {
    setSelectedWithdrawal(withdrawal);
    setActionType('approve');
    setUtrNumber('');
    setAdminNote('');
    setActionModalVisible(true);
  };

  const handleReject = (withdrawal: Withdrawal) => {
    setSelectedWithdrawal(withdrawal);
    setActionType('reject');
    setRejectionReason('');
    setAdminNote('');
    setActionModalVisible(true);
  };

  const submitAction = async () => {
    if (!selectedWithdrawal) return;

    if (actionType === 'reject' && !rejectionReason.trim()) {
      Alert.alert(i18n.t('app_app_admin_withdrawals.alert_error','Error'), i18n.t('app_app_admin_withdrawals.alertmsg_rejection_reason_is_required','Rejection reason is required'));
      return;
    }

    setSubmitting(true);
    try {
      if (actionType === 'approve') {
        await apiClient.post(`/wallet/admin/withdrawals/${selectedWithdrawal.id}/approve`, {
          utr_number: utrNumber.trim() || undefined,
          admin_note: adminNote.trim() || undefined,
        });
        Alert.alert(i18n.t('app_app_admin_withdrawals.alert_success','Success'), i18n.t('app_app_admin_withdrawals.alertmsg_withdrawal_approved_successful','Withdrawal approved successfully'));
      } else {
        await apiClient.post(`/wallet/admin/withdrawals/${selectedWithdrawal.id}/reject`, {
          rejection_reason: rejectionReason.trim(),
          admin_note: adminNote.trim() || undefined,
        });
        Alert.alert(i18n.t('app_app_admin_withdrawals.alert_success','Success'), i18n.t('app_app_admin_withdrawals.alertmsg_withdrawal_rejected_successful','Withdrawal rejected successfully'));
      }
      setActionModalVisible(false);
      fetchWithdrawals();
    } catch (error) {
      console.error('Failed to process withdrawal:', error);
      Alert.alert(i18n.t('app_app_admin_withdrawals.alert_error','Error'), i18n.t('app_app_admin_withdrawals.alertmsg_failed_to_process_withdrawal','Failed to process withdrawal'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryPayout = async (withdrawalId: string) => {
    Alert.alert(
      'Confirm Retry',
      'Retry payout for this withdrawal?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Retry',
          style: 'default',
          onPress: async () => {
            try {
              await apiClient.post(`/wallet/withdrawals/${withdrawalId}/retry`);
              Alert.alert(i18n.t('app_app_admin_withdrawals.alert_success','Success'), i18n.t('app_app_admin_withdrawals.alertmsg_payout_retry_submitted','Payout retry submitted'));
              fetchWithdrawals();
            } catch (error: any) {
              console.error('Failed to retry payout:', error);
              Alert.alert(i18n.t('app_app_admin_withdrawals.alert_error','Error'), error?.response?.data?.message || i18n.t('app_app_admin_withdrawals.alertmsg_failed_to_retry_payout','Failed to retry payout'));
            }
          },
        },
      ]
    );
  };

  const handleViewPartner = (partnerId?: string) => {
    if (!partnerId) return;
    router.push({
      pathname: '/customer-details',
      params: { id: partnerId, type: 'partner' }
    });
  };

  const statusOptions = ['pending', 'processed', 'all'];

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={accent} />
        <Text style={styles.loadingText}>{i18n.t('admin_withdrawals.loading_withdrawals','Loading withdrawals...')} </Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container}>
      <View style={[styles.header, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }]}>
        <Text style={[styles.title, { flex: 1 }]}>{i18n.t('admin_withdrawals.withdrawal_management','Withdrawal Management')} </Text>
        <TouchableOpacity
          onPress={async () => {
            if (!withdrawals.length) {
              Alert.alert('Export', 'No withdrawal records to export.');
              return;
            }
            try {
              const headers = ['Partner Name', 'Partner Code', 'Mobile', 'Gross Amount', 'Net Amount', 'Bank Name', 'Account No', 'IFSC', 'UPI', 'Status', 'UTR', 'Requested At'];
              const rows = withdrawals.map((w) => [
                `${w.first_name || 'Partner'} ${w.last_name || ''}`.trim(),
                w.partner_code || 'N/A',
                w.mobile || 'N/A',
                w.amount || 0,
                w.net_amount ?? w.amount ?? 0,
                w.bank_name || 'N/A',
                w.account_number || 'N/A',
                w.ifsc_code || 'N/A',
                w.upi_id || 'N/A',
                w.status || 'pending',
                w.utr_number || 'N/A',
                w.requested_at ? new Date(w.requested_at).toLocaleDateString('en-IN') : '',
              ]);
              await exportCsvFile(
                `Settlement_Payout_Report_${new Date().toISOString().split('T')[0]}.csv`,
                buildCsvString(headers, rows),
                'Export Settlement CSV'
              );
            } catch (e: any) {
              Alert.alert('Export Failed', e?.message || 'Could not export settlement report');
            }
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: accent, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 }}
        >
          <Icon name="download" size={14} color="#FFFFFF" />
          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>Export CSV</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filterContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {statusOptions.map((status) => (
            <TouchableOpacity
              key={status}
              style={[
                styles.filterChip,
                statusFilter === status && styles.filterChipActive
              ]}
              onPress={() => setStatusFilter(status)}
            >
              <Text
                style={[
                  styles.filterChipText,
                  statusFilter === status && styles.filterChipTextActive
                ]}
              >
                {status.charAt(0).toUpperCase() + status.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={styles.withdrawalsContainer}>
        {withdrawals.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>{i18n.t('admin_withdrawals.no_withdrawals_found','No withdrawals found')} </Text>
          </View>
        ) : (
          withdrawals.map((withdrawal) => (
            <View key={withdrawal.id} style={styles.withdrawalCard}>
              <View style={styles.withdrawalHeader}>
                <View style={styles.partnerInfo}>
                  <Text style={styles.partnerName}>
                    {`${withdrawal.first_name || 'Partner'} ${withdrawal.last_name || ''}`.trim()}
                  </Text>
                  <Text style={styles.partnerEmail}>
                    {withdrawal.mobile || withdrawal.partner_code || ''}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: getStatusColor(withdrawal.status) }
                  ]}
                >
                  <Text style={styles.statusText}>
                    {withdrawal.status.charAt(0).toUpperCase() + withdrawal.status.slice(1)}
                  </Text>
                </View>
              </View>

              <View style={styles.amountContainer}>
                <Text style={styles.amountLabel}>{i18n.t('admin_withdrawals.gross_amount','Gross Amount')} </Text>
                <Text style={styles.amountValue}>
                  ₹{Number(withdrawal.amount || 0).toLocaleString('en-IN')}
                </Text>
                <Text style={styles.tdsLabel}>{i18n.t('admin_withdrawals.tds_5_sec_194h','TDS (5% Sec 194H)')} </Text>
                <Text style={styles.tdsValue}>
                  ₹{calculateTDS(withdrawal.amount || 0).toFixed(2)}
                </Text>
                <Text style={styles.netLabel}>{i18n.t('admin_withdrawals.net_disbursement','Net Disbursement')} </Text>
                <Text style={styles.netValue}>
                  ₹{calculateNetAmount(withdrawal.amount || 0).toFixed(2)}
                </Text>
              </View>

              <View style={styles.bankDetails}>
                <Text style={styles.bankLabel}>{i18n.t('admin_withdrawals.bank_account_details','Bank Account Details')} </Text>
                <Text style={styles.bankName}>{withdrawal.bank_name || '—'}</Text>
                <Text style={styles.accountNumber}>A/C: {withdrawal.account_number || '—'}</Text>
                <Text style={styles.ifscCode}>IFSC: {withdrawal.ifsc_code || '—'}</Text>
              </View>

              <View style={styles.timestamps}>
                {!!withdrawal.requested_at && (
                  <Text style={styles.timestampLabel}>
                    Requested: {new Date(withdrawal.requested_at).toLocaleDateString()}
                  </Text>
                )}
                {!!withdrawal.processed_at && (
                  <Text style={styles.timestampLabel}>
                    Processed: {new Date(withdrawal.processed_at).toLocaleDateString()}
                  </Text>
                )}
                {!!withdrawal.rejection_reason && (
                  <Text style={styles.timestampLabel}>
                    Reason: {withdrawal.rejection_reason}
                  </Text>
                )}
              </View>

              {withdrawal.status === 'pending' && (
                <View style={styles.actionsContainer}>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.approveButton]}
                    onPress={() => handleApprove(withdrawal)}
                  >
                    <Text style={styles.actionButtonText}>{i18n.t('admin_withdrawals.approve','Approve')} </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.actionButton, styles.rejectButton]}
                    onPress={() => handleReject(withdrawal)}
                  >
                    <Text style={styles.actionButtonText}>{i18n.t('admin_withdrawals.reject','Reject')} </Text>
                  </TouchableOpacity>
                </View>
              )}

              {withdrawal.status === 'rejected' && (
                <TouchableOpacity
                  style={styles.retryButton}
                  onPress={() => handleRetryPayout(withdrawal.id)}
                >
                  <Text style={styles.retryButtonText}>{i18n.t('admin_withdrawals.retry_payout','Retry Payout')} </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.viewPartnerButton}
                onPress={() => handleViewPartner(withdrawal.partner_id)}
              >
                <Text style={styles.viewPartnerButtonText}>{i18n.t('admin_withdrawals.view_partner_details','View Partner Details')} </Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>

      {/* Action Modal */}
      <Modal visible={actionModalVisible} animationType="slide" onRequestClose={() => setActionModalVisible(false)}>
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {actionType === 'approve' ? 'Approve Withdrawal' : 'Reject Withdrawal'}
            </Text>
            <TouchableOpacity onPress={() => setActionModalVisible(false)}>
              <Text style={styles.closeButton}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalContent}>
            {selectedWithdrawal && (
              <>
                <View style={styles.withdrawalSummary}>
                  <Text style={styles.summaryLabel}>{i18n.t('admin_withdrawals.partner','Partner')} </Text>
                  <Text style={styles.summaryValue}>
                    {selectedWithdrawal.first_name} {selectedWithdrawal.last_name}
                  </Text>
                  <Text style={styles.summaryLabel}>{i18n.t('admin_withdrawals.amount','Amount')} </Text>
                  <Text style={styles.summaryValue}>
                    ₹{Number(selectedWithdrawal.amount || 0).toLocaleString('en-IN')}
                  </Text>
                  <Text style={styles.summaryLabel}>{i18n.t('admin_withdrawals.tds_5','TDS (5%)')} </Text>
                  <Text style={styles.summaryValue}>
                    ₹{calculateTDS(selectedWithdrawal.amount || 0).toFixed(2)}
                  </Text>
                  <Text style={styles.summaryLabel}>{i18n.t('admin_withdrawals.net_disbursement','Net Disbursement')} </Text>
                  <Text style={styles.summaryValue}>
                    ₹{calculateNetAmount(selectedWithdrawal.amount || 0).toFixed(2)}
                  </Text>
                </View>

                {actionType === 'approve' && (
                  <View style={styles.formSection}>
                    <Text style={styles.formLabel}>{i18n.t('admin_withdrawals.utr_number_optional','UTR Number (Optional)')} </Text>
                    <TextInput
                      style={styles.formInput}
                      placeholder={i18n.t('admin_withdrawals.enter_utr_number','Enter UTR number...')}
                      value={utrNumber}
                      onChangeText={setUtrNumber}
                      placeholderTextColor={colors.textLight}
                    />
                  </View>
                )}

                {actionType === 'reject' && (
                  <View style={styles.formSection}>
                    <Text style={styles.formLabel}>{i18n.t('admin_withdrawals.rejection_reason','Rejection Reason *')} </Text>
                    <TextInput
                      style={[styles.formInput, styles.textArea]}
                      placeholder={i18n.t('admin_withdrawals.enter_rejection_reason','Enter rejection reason...')}
                      value={rejectionReason}
                      onChangeText={setRejectionReason}
                      multiline
                      numberOfLines={4}
                      placeholderTextColor={colors.textLight}
                    />
                  </View>
                )}

                <View style={styles.formSection}>
                  <Text style={styles.formLabel}>{i18n.t('admin_withdrawals.admin_note_optional','Admin Note (Optional)')} </Text>
                  <TextInput
                    style={[styles.formInput, styles.textArea]}
                    placeholder={i18n.t('admin_withdrawals.add_admin_notes','Add admin notes...')}
                    value={adminNote}
                    onChangeText={setAdminNote}
                    multiline
                    numberOfLines={3}
                    placeholderTextColor={colors.textLight}
                  />
                </View>

                <TouchableOpacity
                  style={[styles.submitButton, actionType === 'approve' ? styles.approveSubmitButton : styles.rejectSubmitButton]}
                  onPress={submitAction}
                  disabled={submitting}
                >
                  <Text style={styles.submitButtonText}>
                    {submitting ? 'Processing...' : actionType === 'approve' ? 'Approve' : 'Reject'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
}

const getStatusColor = (status: string) => {
  switch (status) {
    case 'approved': return '#10B981';
    case 'rejected': return '#EF4444';
    case 'processing': return '#EA580C';
    case 'pending': return '#F59E0B';
    default: return '#6B7280';
  }
};

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  loadingText: {
    marginTop: 12,
    color: colors.textLight,
    fontSize: typography.sizes.sm,
  },
  header: {
    padding: 20,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  filterContainer: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    backgroundColor: colors.card,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.bg,
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: (isDark ? colors.primaryDark : colors.primary),
    borderColor: (isDark ? colors.primaryDark : colors.primary),
  },
  filterChipText: {
    fontSize: typography.sizes.sm,
    color: colors.text,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: typography.weights.bold,
  },
  withdrawalsContainer: {
    padding: 16,
    gap: 12,
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: typography.sizes.md,
    color: colors.textLight,
  },
  withdrawalCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  withdrawalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  partnerInfo: {
    flex: 1,
  },
  partnerName: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 4,
  },
  partnerEmail: {
    fontSize: typography.sizes.sm,
    color: colors.textLight,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
  },
  amountContainer: {
    backgroundColor: colors.bg,
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
    alignItems: 'center',
  },
  amountLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginBottom: 4,
  },
  amountValue: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.bold,
    color: (isDark ? colors.primaryDark : colors.primary),
  },
  bankDetails: {
    marginBottom: 12,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  bankLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginBottom: 4,
  },
  bankName: {
    fontSize: typography.sizes.sm,
    color: colors.text,
    fontWeight: typography.weights.semibold,
    marginBottom: 2,
  },
  accountNumber: {
    fontSize: typography.sizes.sm,
    color: colors.textLight,
    marginBottom: 2,
  },
  ifscCode: {
    fontSize: typography.sizes.sm,
    color: colors.textLight,
  },
  timestamps: {
    marginBottom: 12,
  },
  timestampLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginBottom: 2,
  },
  actionsContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  actionButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  approveButton: {
    backgroundColor: '#10B981',
  },
  rejectButton: {
    backgroundColor: '#EF4444',
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
  },
  viewPartnerButton: {
    backgroundColor: colors.bg,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  viewPartnerButtonText: {
    color: (isDark ? colors.primaryDark : colors.primary),
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
  },
  tdsLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginTop: 8,
  },
  tdsValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: '#F59E0B',
  },
  netLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginTop: 8,
  },
  netValue: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.extrabold,
    color: '#10B981',
  },
  retryButton: {
    backgroundColor: (isDark ? colors.primaryDark : colors.primary),
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  closeButton: {
    fontSize: 24,
    color: colors.text,
    padding: 8,
  },
  modalContent: {
    flex: 1,
    padding: 16,
  },
  withdrawalSummary: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
  },
  summaryLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginTop: 8,
  },
  summaryValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  formSection: {
    marginBottom: 16,
  },
  formLabel: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 8,
  },
  formInput: {
    backgroundColor: colors.bg,
    borderRadius: 8,
    padding: 12,
    fontSize: typography.sizes.sm,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  submitButton: {
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: 'center',
  },
  approveSubmitButton: {
    backgroundColor: '#10B981',
  },
  rejectSubmitButton: {
    backgroundColor: '#EF4444',
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
  },
});
