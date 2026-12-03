import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Modal,
  Alert,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import {
  fetchSuperAdminApplications,
  approveApplication,
  rejectApplication,
} from '../../../services/super-admin.service';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';


export default function SuperAdminApplicationsScreen() {
  useTranslation(); // subscribe to language changes
  const router = useRouter();
  const [applications, setApplications] = useState<any[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [activeTab, setActiveTab] = useState('applications'); // applications | bulk_actions
  
  // Action state
  const [selectedApp, setSelectedApp] = useState<any>(null);
  const [actionType, setActionType] = useState<'APPROVE' | 'REJECT' | 'DETAILS' | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  
  // Advanced filters
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [productFilter, setProductFilter] = useState('all');
  const [bankFilter, setBankFilter] = useState('all');
  const [processTypeFilter, setProcessTypeFilter] = useState('all');
  const [dateRange, setDateRange] = useState('all');
  
  // Bulk selection
  const [selectedAppIds, setSelectedAppIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);

  // Export CSV — mirrors website Export CSV (client-side CSV from fetched records)
  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const params: any = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter !== 'ALL') params.status = statusFilter.toLowerCase();
      params.limit = 1000;
      const res = await fetchSuperAdminApplications(params);
      const list = Array.isArray(res) ? res : res.data || res.applications || [];
      if (!list.length) return Alert.alert('Export', 'No applications to export.');

      const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const headers = ['App ID', 'Customer', 'Mobile', 'Email', 'Product', 'Bank', 'Partner', 'Process', 'Status', 'Amount', 'Commission', 'Created At'];
      const rows = list.map((a: any) => [
        a.application_number || a.app_number || a.id,
        a.customer_name || a.name,
        a.mobile || a.phone,
        a.email,
        a.product_name || a.product,
        a.bank_name || a.bank,
        a.partner_code || a.partner_name,
        a.process_type,
        a.status,
        a.amount ?? a.loan_amount,
        a.commission_amount,
        a.created_at ? new Date(a.created_at).toLocaleDateString('en-IN') : '',
      ].map(esc).join(','));
      const csv = [headers.map(esc).join(','), ...rows].join('\n');

      const uri = `${FileSystem.cacheDirectory}applications_${Date.now()}.csv`;
      await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: 'Export Applications' });
      } else {
        Alert.alert('Export', `Saved to ${uri}`);
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err.message || 'Could not export applications');
    } finally {
      setExporting(false);
    }
  };

  const statuses = ['ALL', 'SUBMITTED', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'DISBURSED'];

  const loadApplications = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      const params: any = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter !== 'ALL') params.status = statusFilter.toLowerCase();

      const res = await fetchSuperAdminApplications(params);
      const payload = res?.data || res;
      const list = Array.isArray(res) ? res : payload.data || payload.applications || [];
      setApplications(list);
      if (payload?.status_counts) setStatusCounts(payload.status_counts);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load applications');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const handleApprove = async () => {
    if (!selectedApp) return;
    setActionLoading(true);
    try {
      await approveApplication(selectedApp.id || selectedApp._id, actionReason);
      Alert.alert(i18n.t('app_app_super_admin_applicatio.alert_success','Success'), i18n.t('app_app_super_admin_applicatio.alertmsg_application_approved_successfu','Application approved successfully'));
      setActionType(null);
      setSelectedApp(null);
      loadApplications();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to approve application');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!selectedApp) return;
    if (!actionReason.trim()) {
      Alert.alert(i18n.t('app_app_super_admin_applicatio.alert_validation','Validation'), i18n.t('app_app_super_admin_applicatio.alertmsg_please_enter_a_rejection_reaso','Please enter a rejection reason.'));
      return;
    }
    setActionLoading(true);
    try {
      await rejectApplication(selectedApp.id || selectedApp._id, actionReason);
      Alert.alert(i18n.t('app_app_super_admin_applicatio.alert_success','Success'), i18n.t('app_app_super_admin_applicatio.alertmsg_application_marked_as_rejected','Application marked as rejected'));
      setActionType(null);
      setSelectedApp(null);
      loadApplications();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to reject application');
    } finally {
      setActionLoading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const s = status?.toUpperCase() || 'SUBMITTED';
    switch (s) {
      case 'APPROVED':
      case 'DISBURSED':
        return { bg: colors.successSoft, text: '#065F46' };
      case 'IN_REVIEW':
      case 'PROCESSING':
        return { bg: colors.warningSoft, text: '#92400E' };
      case 'REJECTED':
        return { bg: colors.errorSoft, text: '#991B1B' };
      default:
        return { bg: '#E0F2FE', text: '#0369A1' };
    }
  };

  const renderAppCard = ({ item }: { item: any }) => {
    const sBadge = getStatusBadge(item.status);
    const appId = item.application_no || item.id || item._id;
    const isSelected = selectedAppIds.includes(appId);

    return (
      <Card style={styles.appCard}>
        <View style={styles.cardHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity onPress={() => {
              if (isSelected) {
                setSelectedAppIds(selectedAppIds.filter(id => id !== appId));
              } else {
                setSelectedAppIds([...selectedAppIds, appId]);
              }
            }}>
              <View style={[styles.checkbox, { 
                backgroundColor: isSelected ? '#008A60' : colors.bgSecondary,
                borderColor: isSelected ? '#008A60' : colors.border 
              }]}>
                {isSelected && <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '900' }}>✓</Text>}
              </View>
            </TouchableOpacity>
            <View>
              <Text style={styles.appNumber}>APP #{String(appId).slice(-8)}</Text>
              <Text style={styles.customerName}>{item.customer_name || item.fullName || 'Applicant'}</Text>
            </View>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: sBadge.bg }]}>
            <Text style={[styles.statusText, { color: sBadge.text }]}>
              {item.status?.toUpperCase() || 'SUBMITTED'}
            </Text>
          </View>
        </View>

        <View style={styles.detailsGrid}>
          <View style={styles.gridCol}>
            <Text style={styles.label}>{i18n.t('applications.product_bank','Product & Bank')} </Text>
            <Text style={styles.val} numberOfLines={1}>
              {item.bank_name || 'Bank'} • {item.product_name || item.product_type || 'Credit Card'}
            </Text>
          </View>
          <View style={styles.gridCol}>
            <Text style={styles.label}>{i18n.t('applications.partner_agent','Partner / Agent')} </Text>
            <Text style={styles.val} numberOfLines={1}>{item.partner_name || item.agent_name || 'Direct Lead'}</Text>
          </View>
          <View style={styles.gridCol}>
            <Text style={styles.label}>{i18n.t('applications.phone_mobile','Phone / Mobile')} </Text>
            <Text style={styles.val}>{item.mobile || item.phone || 'N/A'}</Text>
          </View>
          <View style={styles.gridCol}>
            <Text style={styles.label}>{i18n.t('applications.pan_income','PAN / Income')} </Text>
            <Text style={styles.val}>{item.pan_number || item.pan || 'N/A'}</Text>
          </View>
        </View>

        <View style={styles.cardFooter}>
          <TouchableOpacity
            style={styles.detailsBtn}
            onPress={() => {
              setSelectedApp(item);
              setActionType('DETAILS');
            }}
          >
            <Icon name="eye" size={14} color="#475569" />
            <Text style={styles.detailsBtnText}>{i18n.t('applications.details','Details')} </Text>
          </TouchableOpacity>

          <View style={styles.actionGroup}>
            <TouchableOpacity
              style={styles.rejectBtn}
              onPress={() => {
                setSelectedApp(item);
                setActionReason('');
                setActionType('REJECT');
              }}
            >
              <Icon name="x" size={14} color="#DC2626" />
              <Text style={styles.rejectBtnText}>{i18n.t('applications.reject','Reject')} </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.approveBtn}
              onPress={() => {
                setSelectedApp(item);
                setActionReason('');
                setActionType('APPROVE');
              }}
            >
              <Icon name="check" size={14} color="#16A34A" />
              <Text style={styles.approveBtnText}>{i18n.t('applications.approve','Approve')} </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="arrow-left" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{i18n.t('applications.applications_control','Applications Control')} </Text>
          <Text style={styles.headerSubtitle}>{i18n.t('applications.super_admin_loan_credit_card_review','Super admin loan & credit card review')} </Text>
        </View>
      </View>

      {/* Tab Navigation */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'applications' && styles.activeTab]}
          onPress={() => setActiveTab('applications')}
        >
          <Text style={[styles.tabText, activeTab === 'applications' && styles.activeTabText]}>
            Applications
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'bulk_actions' && styles.activeTab]}
          onPress={() => setActiveTab('bulk_actions')}
        >
          <Text style={[styles.tabText, activeTab === 'bulk_actions' && styles.activeTabText]}>
            Bulk Actions {selectedAppIds.length > 0 && `(${selectedAppIds.length})`}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Search & Status Filters */}
      <View style={styles.searchBarWrap}>
        <View style={styles.searchInputWrap}>
          <Icon name="search" size={16} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder={i18n.t('applications.search_by_customer_name_phone_pan_or_app','Search by customer name, phone, PAN, or app #...')}
            placeholderTextColor="#94A3B8"
            value={search}
            onChangeText={setSearch}
            onSubmitEditing={() => loadApplications()}
          />
        </View>

        <TouchableOpacity style={styles.exportBtn} onPress={handleExportCsv} disabled={exporting}>
          {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={14} color="#fff" />}
          <Text style={styles.exportBtnText}>Export CSV</Text>
        </TouchableOpacity>

        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={statuses}
          keyExtractor={(item) => item}
          contentContainerStyle={styles.filterList}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.filterChip, statusFilter === item && styles.activeFilterChip]}
              onPress={() => setStatusFilter(item)}
            >
              <Text style={[styles.filterChipText, statusFilter === item && styles.activeFilterChipText]}>
                {item}
              </Text>
              {(() => {
                const key = item === 'ALL' ? 'all' : item.toLowerCase().replace(/ /g, '_');
                const cnt = statusCounts[key];
                return cnt !== undefined ? (
                  <Text style={[styles.filterChipCount, statusFilter === item && { color: '#fff' }]}>{cnt}</Text>
                ) : null;
              })()}
            </TouchableOpacity>
          )}
        />
      </View>

      {/* Main List */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={'#008A60'} />
          <Text style={styles.loadingText}>{i18n.t('applications.fetching_live_applications','Fetching live applications...')} </Text>
        </View>
      ) : (
        <FlatList
          data={applications}
          keyExtractor={(item, index) => item.id || item._id || String(index)}
          renderItem={renderAppCard}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadApplications(true)} colors={['#008A60']} />
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Icon name="inbox" size={40} color="#94A3B8" />
              <Text style={styles.emptyTitle}>{i18n.t('applications.no_applications_found','No applications found')} </Text>
              <Text style={styles.emptySub}>{i18n.t('applications.no_records_match_current_filter_criteria','No records match current filter criteria.')} </Text>
            </View>
          }
        />
      )}

      {/* Action Modal (Approve / Reject / Details) */}
      <Modal visible={!!actionType} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {actionType === 'APPROVE' && 'Approve Application'}
                {actionType === 'REJECT' && 'Reject Application'}
                {actionType === 'DETAILS' && 'Application Overview'}
              </Text>
              <TouchableOpacity onPress={() => setActionType(null)}>
                <Icon name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {actionType === 'DETAILS' && selectedApp && (
              <View style={styles.detailsModalBody}>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>{i18n.t('applications.applicant','Applicant:')} </Text>
                  {selectedApp.customer_name || selectedApp.fullName}
                </Text>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>{i18n.t('applications.mobile','Mobile:')} </Text>
                  {selectedApp.mobile || selectedApp.phone}
                </Text>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>{i18n.t('applications.email','Email:')} </Text>
                  {selectedApp.email || 'N/A'}
                </Text>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>{i18n.t('applications.bank_product','Bank & Product:')} </Text>
                  {selectedApp.bank_name} - {selectedApp.product_name}
                </Text>
                <Text style={styles.detailRow}>
                  <Text style={styles.bold}>{i18n.t('applications.current_status','Current Status:')} </Text>
                  {selectedApp.status?.toUpperCase()}
                </Text>
                {selectedApp.remarks ? (
                  <Text style={styles.detailRow}>
                    <Text style={styles.bold}>{i18n.t('applications.remarks','Remarks:')} </Text>
                    {selectedApp.remarks}
                  </Text>
                ) : null}
              </View>
            )}

            {(actionType === 'APPROVE' || actionType === 'REJECT') && (
              <View>
                <Text style={styles.modalLabel}>
                  {actionType === 'APPROVE' ? 'Approval Remarks (Optional):' : 'Rejection Reason (Required):'}
                </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder={actionType === 'APPROVE' ? 'e.g. Verified by Super Admin' : 'e.g. Low CIBIL score / Invalid PAN'}
                  placeholderTextColor="#94A3B8"
                  value={actionReason}
                  onChangeText={setActionReason}
                  multiline
                  numberOfLines={3}
                />
              </View>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setActionType(null)}>
                <Text style={styles.modalCancelText}>{i18n.t('applications.close','Close')} </Text>
              </TouchableOpacity>

              {actionType === 'APPROVE' && (
                <TouchableOpacity
                  style={[styles.modalSubmitBtn, { backgroundColor: '#16A34A' }]}
                  onPress={handleApprove}
                  disabled={actionLoading}
                >
                  {actionLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSubmitText}>{i18n.t('applications.confirm_approve','Confirm Approve')} </Text>}
                </TouchableOpacity>
              )}

              {actionType === 'REJECT' && (
                <TouchableOpacity
                  style={[styles.modalSubmitBtn, { backgroundColor: '#DC2626' }]}
                  onPress={handleReject}
                  disabled={actionLoading}
                >
                  {actionLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSubmitText}>{i18n.t('applications.confirm_reject','Confirm Reject')} </Text>}
                </TouchableOpacity>
              )}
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
    backgroundColor: colors.bgTertiary,
  },
  header: {
    backgroundColor: '#0F172A',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    marginRight: spacing.md,
    padding: spacing.xs,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#fff',
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 2,
  },
  searchBarWrap: {
    backgroundColor: colors.card,
    padding: spacing.md,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.borderLight,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.sm,
  },
  searchInput: {
    flex: 1,
    height: 40,
    marginLeft: spacing.xs,
    fontSize: 14,
    color: '#1E293B',
  },
  filterList: {
    gap: spacing.xs,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.borderLight,
    marginRight: 6,
  },
  activeFilterChip: {
    backgroundColor: '#008A60',
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#008A60',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginLeft: 'auto',
  },
  exportBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  filterChipCount: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.textLight,
    marginLeft: 5,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMid,
  },
  activeFilterChipText: {
    color: '#fff',
  },
  listContent: {
    padding: spacing.md,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.sm,
    fontSize: 14,
    color: colors.textMid,
  },
  appCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
  },
  appNumber: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMid,
    textTransform: 'uppercase',
  },
  customerName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  detailsGrid: {
    backgroundColor: colors.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: spacing.sm,
  },
  gridCol: {
    width: '50%',
    marginBottom: 6,
  },
  label: {
    fontSize: 10,
    color: colors.textLight,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  val: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    marginTop: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.xs,
  },
  detailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  detailsBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  actionGroup: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  rejectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: colors.errorSoft,
    gap: 4,
  },
  rejectBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#DC2626',
  },
  approveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: '#DCFCE7',
    gap: 4,
  },
  approveBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#16A34A',
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#475569',
    marginTop: spacing.sm,
  },
  emptySub: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1E293B',
  },
  detailsModalBody: {
    marginBottom: spacing.md,
  },
  detailRow: {
    fontSize: 14,
    color: '#334155',
    marginBottom: 8,
  },
  bold: {
    fontWeight: '700',
    color: '#0F172A',
  },
  modalLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
    marginBottom: spacing.xs,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: 8,
    padding: spacing.sm,
    fontSize: 14,
    color: '#1E293B',
    height: 70,
    textAlignVertical: 'top',
    marginBottom: spacing.md,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.borderLight,
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMid,
  },
  modalSubmitBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  modalSubmitText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  activeTab: {
    borderBottomWidth: 2,
    borderBottomColor: '#2563EB',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMid,
  },
  activeTabText: {
    color: '#2563EB',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterModalContent: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    maxHeight: '80%',
  },
  filterLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 16,
    marginBottom: 8,
  },
  filterOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterOption: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colors.borderLight,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterOptionActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  filterOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMid,
  },
  filterOptionTextActive: {
    color: '#fff',
  },
  applyFilterBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 20,
  },
  applyFilterBtnText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
});
