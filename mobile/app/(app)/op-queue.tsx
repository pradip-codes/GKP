import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator, ScrollView
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { ApplicationItem } from '../../types';
import {
  fetchKycApplications,
  fetchGeneralApplicationsQueue,
  fetchPhysicalCurableApplications,
  fetchDigitalCurableApplications,
  fetchEmailCurableApplications,
  verifyKycApplication,
  rejectKycApplication,
  requestInfoKycApplication,
  updateKycStage,
  updateApplicationVerification,
  updateRemarkOperatorRemark,
  KycStats,
} from '../../services/operations.service';
import { OperationalQueueCard } from '../../components/operations/OperationalQueueCard';
import { QueueHeader } from '../../components/operations/QueueHeader';
import { QueueFilterSheet } from '../../components/operations/QueueFilterSheet';
import { LoadingState } from '../../components/LoadingState';
import { Button } from '../../components/Button';
import { isOperatorDesignation } from '../../components/PanelChrome';
import HdfcMisUploadModal, { canUserUploadHdfcMis } from '../../components/HdfcMisUploadModal';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function OperationalQueueScreen() {
  const { colors, isDark } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const { user, userRole, userDesignation } = useAuth();
  const searchParams = useLocalSearchParams<{ queue?: string }>();

  // Determine active workspace mode
  const desigUpper = (userDesignation || '').toUpperCase();
  const roleUpper = (userRole || '').toUpperCase();
  const opIdentity = `${desigUpper} ${roleUpper}`;
  const isSuperAdmin = roleUpper === 'SUPER_ADMIN';
  const canUploadHdfcMis = canUserUploadHdfcMis(user);
  const [hdfcUploadOpen, setHdfcUploadOpen] = useState(false);
  const isRestrictedOperator = isOperatorDesignation(userDesignation, userRole);

  // State for active queue tab (for Admins / Super Admins)
  const initialMode = searchParams.queue || (
    opIdentity.includes('KYC') ? 'KYC' :
    opIdentity.includes('PAN') ? 'PAN' :
    opIdentity.includes('QD') ? 'QD' :
    opIdentity.includes('REMARK') ? 'REMARK' :
    opIdentity.includes('FINAL') ? 'FINAL' :
    opIdentity.includes('CARD ACTIVATION') || opIdentity.includes('CARD_ACTIVATION') ? 'CARD_ACTIVATION' :
    opIdentity.includes('QUERABLE') || opIdentity.includes('QUERYABLE') ? 'QUERABLE' :
    opIdentity.includes('PHYSICAL_CURABLE') || opIdentity.includes('PHYSICAL CURABLE') ? 'PHYSICAL' :
    opIdentity.includes('DIGITAL_CURABLE') || opIdentity.includes('DIGITAL CURABLE') ? 'DIGITAL' :
    opIdentity.includes('EMAIL_CURABLE') || opIdentity.includes('EMAIL CURABLE') ? 'EMAIL' : 'ALL'
  );
  const [activeQueueTab, setActiveQueueTab] = useState<string>(initialMode);

  // Listing State
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [kycStats, setKycStats] = useState<KycStats | undefined>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [totalCount, setTotalCount] = useState(0);

  // Search & Filter State
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [isFilterVisible, setIsFilterVisible] = useState(false);
  const [activeFilters, setActiveFilters] = useState<any>({});

  // Action Modal State
  const [selectedApp, setSelectedApp] = useState<ApplicationItem | null>(null);
  const [actionType, setActionType] = useState<string | null>(null);
  const [actionRemarks, setActionRemarks] = useState('');
  const [vkycStageInput, setVkycStageInput] = useState('');
  const [bankRefInput, setBankRefInput] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  const isFetchingRef = useRef(false);
  const searchTimeoutRef = useRef<any>(null);

  // Debounce search input (400ms)
  const handleSearchChange = (text: string) => {
    setSearch(text);
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    searchTimeoutRef.current = setTimeout(() => {
      setAppliedSearch(text.trim());
      setPage(1);
    }, 400);
  };

  // Main Queue Fetching Logic
  const loadQueueData = useCallback(async (targetPage: number, resetList = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    setErrorMsg(null);

    if (targetPage === 1 && !refreshing) {
      setLoading(true);
    }

    try {
      const params = {
        page: targetPage,
        limit: 15,
        search: appliedSearch || undefined,
        ...activeFilters,
      };

      let result;
      if (activeQueueTab === 'KYC' || opIdentity.includes('KYC')) {
        result = await fetchKycApplications(params);
        setKycStats(result.stats);
      } else if (activeQueueTab === 'QUERABLE' || opIdentity.includes('QUERABLE') || opIdentity.includes('QUERYABLE')) {
        // Querable Operator sees rejected applications
        result = await fetchGeneralApplicationsQueue({
          ...params,
          status: 'rejected',
        });
      } else if (activeQueueTab === 'CARD_ACTIVATION' || opIdentity.includes('CARD ACTIVATION') || opIdentity.includes('CARD_ACTIVATION')) {
        result = await fetchGeneralApplicationsQueue({
          ...params,
          // Server scopes Card Activation to HDFC Bank (f0b5742d-f04d-4a91-b162-6009ddf6e345) credit-card apps
          bank_id: 'f0b5742d-f04d-4a91-b162-6009ddf6e345',
          category: 'credit_card',
        });
      } else if (activeQueueTab === 'PHYSICAL' || opIdentity.includes('PHYSICAL_CURABLE') || opIdentity.includes('PHYSICAL CURABLE')) {
        result = await fetchGeneralApplicationsQueue({
          ...params,
          curing_designation: 'PHYSICAL_CURABLE',
        });
      } else if (activeQueueTab === 'DIGITAL' || opIdentity.includes('DIGITAL_CURABLE') || opIdentity.includes('DIGITAL CURABLE')) {
        result = await fetchGeneralApplicationsQueue({
          ...params,
          curing_designation: 'DIGITAL_CURABLE',
        });
      } else if (activeQueueTab === 'EMAIL' || opIdentity.includes('EMAIL_CURABLE') || opIdentity.includes('EMAIL CURABLE')) {
        result = await fetchGeneralApplicationsQueue({
          ...params,
          curing_designation: 'EMAIL_CURABLE',
        });
      } else {
        // Fetch general queue filtered for PAN, QD, REMARK, FINAL, or ALL
        let statusFilter = activeFilters.status;
        if (!statusFilter) {
          if (activeQueueTab === 'PAN') statusFilter = 'details_submitted';
          else if (activeQueueTab === 'QD') statusFilter = 'details_submitted';
          else if (activeQueueTab === 'REMARK') statusFilter = 'details_submitted';
          else if (activeQueueTab === 'FINAL') statusFilter = 'operational_verified';
        }

        result = await fetchGeneralApplicationsQueue({
          ...params,
          status: statusFilter,
        });
      }

      if (result.success) {
        if (resetList || targetPage === 1) {
          setApplications(result.data);
        } else {
          setApplications(prev => [...prev, ...result.data]);
        }

        setTotalCount(result.pagination.total);
        setHasMore(targetPage < result.pagination.totalPages);
        setPage(targetPage);
      }
    } catch (err: any) {
      console.error('[OpQueue] Load error:', err);
      if (err.response?.status === 429) {
        setErrorMsg('Too many requests. Please wait a moment and try again.');
      } else if (err.response?.status === 403) {
        setErrorMsg('Access Denied: You do not have permission for this operational queue.');
      } else {
        setErrorMsg(err.response?.data?.message || 'Failed to load operational queue.');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      isFetchingRef.current = false;
    }
  }, [activeQueueTab, appliedSearch, activeFilters, opIdentity]);

  useEffect(() => {
    loadQueueData(1, true);
  }, [loadQueueData]);

  const onRefresh = () => {
    setRefreshing(true);
    loadQueueData(1, true);
  };

  const loadMore = () => {
    if (hasMore && !isFetchingRef.current && !loading) {
      loadQueueData(page + 1);
    }
  };

  // Open Action Modal for chosen action
  const handleOpenAction = (app: ApplicationItem, type: string) => {
    setSelectedApp(app);
    setActionType(type);
    setActionRemarks('');
    setVkycStageInput(app.vkyc_stage || app.kyc_stage || '');
    setBankRefInput(app.bank_application_number || '');
  };

  // Execute Action Submission
  const submitOperatorAction = async () => {
    if (!selectedApp || !actionType) return;
    setSubmittingAction(true);

    try {
      const appId = selectedApp.id;

      if (actionType === 'VERIFY_KYC') {
        await verifyKycApplication(appId, actionRemarks);
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_kyc_verified_successfully','KYC Verified successfully!'));
      } else if (actionType === 'REJECT_KYC') {
        if (!actionRemarks.trim()) {
          Alert.alert(i18n.t('app_app_op_queue.alert_required','Required'), i18n.t('app_app_op_queue.alertmsg_rejection_reason_is_required','Rejection reason is required'));
          setSubmittingAction(false);
          return;
        }
        await rejectKycApplication(appId, actionRemarks);
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_kyc_rejected','KYC Rejected'));
      } else if (actionType === 'REQUEST_INFO_KYC') {
        if (!actionRemarks.trim()) {
          Alert.alert(i18n.t('app_app_op_queue.alert_required','Required'), i18n.t('app_app_op_queue.alertmsg_details_are_required_for_info','Details are required for info request'));
          setSubmittingAction(false);
          return;
        }
        await requestInfoKycApplication(appId, actionRemarks);
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_requested_additional_info','Requested additional info'));
      } else if (actionType === 'UPDATE_KYC_STAGE') {
        await updateKycStage(appId, {
          vkyc_stage: vkycStageInput,
          kyc_remarks: actionRemarks,
          bank_application_number: bankRefInput || undefined,
        });
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_kyc_stage_updated','KYC Stage Updated'));
      } else if (actionType === 'VERIFY_PAN') {
        await updateApplicationVerification(appId, {
          status: 'operational_verified',
          user_remark: actionRemarks || 'PAN Verified by PAN Checker',
          backend_remark: actionRemarks,
        });
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_pan_verified_successfully','PAN Verified successfully'));
      } else if (actionType === 'UPDATE_QD') {
        await updateApplicationVerification(appId, {
          user_remark: actionRemarks || 'QD Updated by Operator',
          bank_application_number: bankRefInput || undefined,
        });
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_qd_information_saved','QD Information Saved'));
      } else if (actionType === 'UPDATE_REMARK') {
        if (!actionRemarks.trim()) {
          Alert.alert('Required', 'Enter a remark');
          setSubmittingAction(false);
          return;
        }
        // The operator endpoint needs a bank assignment, which full admins may not have
        const saveRemark = isFullAdmin ? updateApplicationVerification : updateRemarkOperatorRemark;
        await saveRemark(appId, {
          bank_remark: actionRemarks,
          user_remark: actionRemarks,
        });
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_remark_saved','Remark Saved'));
      } else if (actionType === 'APPROVE_FINAL') {
        await updateApplicationVerification(appId, {
          status: 'approved',
          final_status: 'Approved',
          user_remark: actionRemarks || 'Approved by Final Status Operator',
          bank_remark: actionRemarks || 'Approved by Final Status Operator',
        });
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_application_approved','Application Approved'));
      } else if (actionType === 'DECLINE_FINAL') {
        if (!actionRemarks.trim()) {
          Alert.alert(i18n.t('app_app_op_queue.alert_required','Required'), i18n.t('app_app_op_queue.alertmsg_decline_reason_is_required','Decline reason is required'));
          setSubmittingAction(false);
          return;
        }
        await updateApplicationVerification(appId, {
          status: 'rejected',
          final_status: 'Declined',
          decline_reason: actionRemarks,
          user_remark: actionRemarks,
        });
        Alert.alert(i18n.t('app_app_op_queue.alert_success','Success'), i18n.t('app_app_op_queue.alertmsg_application_declined','Application Declined'));
      }

      // Refresh Queue after action
      setSelectedApp(null);
      setActionType(null);
      loadQueueData(1, true);
    } catch (err: any) {
      console.error('[OpQueue] Action error:', err);
      Alert.alert('Action Failed', err.response?.data?.message || 'Failed to process operator action');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Full admins have no operator designation, so their buttons follow the selected tab
  const isFullAdmin = isSuperAdmin || (roleUpper === 'ADMIN' && !isRestrictedOperator);
  const tabActions: Record<string, string[]> = {
    ALL: ['UPDATE_REMARK', 'APPROVE_FINAL', 'DECLINE_FINAL'],
    KYC: ['VERIFY_KYC'],
    PAN: ['VERIFY_PAN'],
    QD: ['UPDATE_QD'],
    REMARK: ['UPDATE_REMARK'],
    FINAL: ['APPROVE_FINAL', 'DECLINE_FINAL'],
  };
  const adminActions = isFullAdmin ? (tabActions[activeQueueTab] || ['UPDATE_REMARK']) : undefined;

  const getWorkspaceTitle = () => {
    if (opIdentity.includes('KYC')) return 'KYC Operator Queue';
    if (opIdentity.includes('PAN')) return 'PAN Checker Review Desk';
    if (opIdentity.includes('QD')) return 'QD Operator Verification Queue';
    if (opIdentity.includes('REMARK')) return 'Remark Operator Desk';
    if (opIdentity.includes('FINAL')) return 'Final Status Approval Desk';
    if (opIdentity.includes('CARD ACTIVATION') || opIdentity.includes('CARD_ACTIVATION')) return 'Card Activation Queue';
    if (opIdentity.includes('QUERABLE') || opIdentity.includes('QUERYABLE')) return 'Querable Operator Queue';
    if (opIdentity.includes('PHYSICAL_CURABLE') || opIdentity.includes('PHYSICAL CURABLE')) return 'Physical Curable Operator Queue';
    if (opIdentity.includes('DIGITAL_CURABLE') || opIdentity.includes('DIGITAL CURABLE')) return 'Digital Curable Operator Queue';
    if (opIdentity.includes('EMAIL_CURABLE') || opIdentity.includes('EMAIL CURABLE')) return 'Email Curable Operator Queue';
    return 'Operational Applications Hub';
  };

  return (
    <View style={styles.container}>
      {/* Queue Header */}
      <QueueHeader
        title={getWorkspaceTitle()}
        subtitle={
          (activeQueueTab === 'KYC' || opIdentity.includes('KYC'))
            ? `HDFC Bank • VKYC Link Applications Only`
            : `Role: ${userRole}${userDesignation ? ' • ' + userDesignation : ''}`
        }
        totalCount={totalCount}
        pendingCount={kycStats?.pending_kyc}
        verifiedCount={kycStats?.verified_kyc}
        searchValue={search}
        onSearchChange={handleSearchChange}
        onFilterPress={() => setIsFilterVisible(true)}
        hasActiveFilters={Object.keys(activeFilters).length > 0}
      />

      {canUploadHdfcMis && (
        <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.xs }}>
          <Button
            title="Upload Bulk Application — HDFC MIS"
            onPress={() => setHdfcUploadOpen(true)}
            size="sm"
          />
        </View>
      )}

      {/* Admin Queue Selector Bar — hidden for designation-locked operators */}
      {isFullAdmin && (
        <View style={styles.adminBar}>
          {['ALL', 'KYC', 'PAN', 'QD', 'REMARK', 'FINAL', 'CARD_ACTIVATION', 'QUERABLE', 'PHYSICAL', 'DIGITAL', 'EMAIL']
            // The backend limits the KYC queue to KYC Operators and Super Admin
            .filter(q => q !== 'KYC' || isSuperAdmin)
            .map(q => (
            <TouchableOpacity
              key={q}
              style={[styles.adminTab, activeQueueTab === q && styles.adminTabActive]}
              onPress={() => setActiveQueueTab(q)}
            >
              <Text style={[styles.adminTabText, activeQueueTab === q && styles.adminTabTextActive]}>
                {q}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Main List / Error State */}
      {loading && page === 1 ? (
        <LoadingState message="Loading operational queue applications..." />
      ) : errorMsg ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
          <Button title={i18n.t('op_queue.retry_queue','Retry Queue')} onPress={() => loadQueueData(1, true)} variant="outline" style={{ marginTop: spacing.sm }} />
        </View>
      ) : (
        <FlatList
          data={applications}
          keyExtractor={item => item.id}
          renderItem={({ item }) => (
            <OperationalQueueCard
              item={item}
              userDesignation={userDesignation}
              onPress={() => router.push({ pathname: '/(app)/application-details', params: { id: item.id } })}
              actions={adminActions}
              onAction={type => handleOpenAction(item, type)}
            />
          )}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
          }
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyTitle}>{i18n.t('op_queue.operational_queue_empty','Operational Queue Empty')} </Text>
              <Text style={styles.emptyText}>
                {(activeQueueTab === 'KYC' || opIdentity.includes('KYC'))
                  ? 'No HDFC applications with Final Card Approve In Process and Current Stage Pending for Bio KYC or VKYC/SVKYC match your active filters.'
                  : `${i18n.t('op_queue.no_applications_currently_match_your_assigned_wo','No applications currently match your assigned workspace filters.')} `}
              </Text>
            </View>
          }
        />
      )}

      {/* Filter Bottom Sheet */}
      <QueueFilterSheet
        visible={isFilterVisible}
        onClose={() => setIsFilterVisible(false)}
        initialFilters={activeFilters}
        onApply={filters => {
          setActiveFilters(filters);
          setPage(1);
        }}
        onReset={() => {
          setActiveFilters({});
          setPage(1);
        }}
      />

      {/* Action Modal */}
      <Modal visible={Boolean(actionType)} animationType="slide" transparent onRequestClose={() => setActionType(null)}>
        <View style={styles.modalOverlay}>
          <ScrollView style={[styles.modalContainer, { flexGrow: 0 }]} keyboardShouldPersistTaps="handled">
            <Text style={styles.modalTitle}>
              Action: {actionType?.replace(/_/g, ' ')}
            </Text>
            <Text style={styles.modalSub}>
              App #{selectedApp?.app_number || selectedApp?.bank_application_number}
            </Text>

            {actionType === 'UPDATE_KYC_STAGE' && (
              <View style={{ marginBottom: spacing.sm }}>
                <Text style={styles.inputLabel}>{i18n.t('op_queue.vkyc_bio_stage','VKYC / Bio Stage')} </Text>
                <TextInput
                  style={styles.textInput}
                  placeholder={i18n.t('op_queue.e_g_vkyc_completed_bio_pending','e.g. VKYC_COMPLETED, Bio Pending...')}
                  placeholderTextColor={colors.textLight}
                  value={vkycStageInput}
                  onChangeText={setVkycStageInput}
                />
              </View>
            )}

            {(actionType === 'UPDATE_KYC_STAGE' || actionType === 'UPDATE_QD') && (
              <View style={{ marginBottom: spacing.sm }}>
                <Text style={styles.inputLabel}>{i18n.t('op_queue.bank_ref_number','Bank Ref Number')} </Text>
                <TextInput
                  style={styles.textInput}
                  placeholder={i18n.t('op_queue.bank_application_number','Bank Application Number...')}
                  placeholderTextColor={colors.textLight}
                  value={bankRefInput}
                  onChangeText={setBankRefInput}
                />
              </View>
            )}

            <Text style={styles.inputLabel}>{i18n.t('op_queue.remarks_audit_note','Remarks / Audit Note')} </Text>
            <TextInput
              style={[styles.textInput, { height: 80 }]}
              placeholder={i18n.t('op_queue.enter_remarks_or_justification','Enter remarks or justification...')}
              placeholderTextColor={colors.textLight}
              value={actionRemarks}
              onChangeText={setActionRemarks}
              multiline
            />

            <View style={styles.modalActions}>
              <Button title={i18n.t('op_queue.cancel','Cancel')} onPress={() => setActionType(null)} variant="outline" style={{ flex: 1 }} />
              <Button
                title={submittingAction ? 'Saving...' : 'Submit Action'}
                onPress={submitOperatorAction}
                disabled={submittingAction}
                style={{ flex: 1.5 }}
              />
            </View>
          </ScrollView>
        </View>
      </Modal>

      {canUploadHdfcMis && (
        <HdfcMisUploadModal
          visible={hdfcUploadOpen}
          onClose={() => setHdfcUploadOpen(false)}
          onUploaded={() => loadQueueData(1, true)}
        />
      )}
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  adminBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.card,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  adminTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: spacing.radius.sm,
    backgroundColor: colors.inputBg,
  },
  adminTabActive: {
    backgroundColor: colors.primary,
  },
  adminTabText: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  adminTabTextActive: {
    color: '#FFF',
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: spacing.xxl,
  },
  errorBox: {
    margin: spacing.md,
    padding: spacing.md,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderColor: colors.error,
    borderWidth: 1,
    borderRadius: spacing.radius.md,
    alignItems: 'center',
  },
  errorText: {
    color: colors.error,
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    textAlign: 'center',
  },
  emptyContainer: {
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.extrabold,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  emptyText: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalContainer: {
    width: '100%',
    backgroundColor: colors.card,
    borderRadius: spacing.radius.lg,
    padding: spacing.md,
  },
  modalTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.extrabold,
    color: colors.text,
  },
  modalSub: {
    fontSize: typography.sizes.xs,
    color: colors.textLight,
    marginBottom: spacing.md,
  },
  inputLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textMid,
    marginBottom: 4,
  },
  textInput: {
    backgroundColor: colors.inputBg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: spacing.radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    fontSize: typography.sizes.xs,
    color: colors.text,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
});
