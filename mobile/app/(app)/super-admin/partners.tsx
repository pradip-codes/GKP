import React, { useState, useEffect, useCallback } from 'react';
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
  Modal,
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
  fetchPartnersList,
  updatePartnerStatus,
  approvePartnerKYC,
  rejectPartnerKYC,
  deletePartner,
  restoreAccount,
  verifyKycDocument,
  requestKycChanges,
} from '../../../services/super-admin.service';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';


export default function SuperAdminPartnersScreen() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('ALL');
  const [kycFilter, setKycFilter] = useState('ALL');
  const [kycTab, setKycTab] = useState<'new' | 'old'>('new');
  const [partners, setPartners] = useState<any[]>([]);
  const [selectedPartnerIds, setSelectedPartnerIds] = useState<string[]>([]);

  // KYC Document Review Modal (website parity)
  const [reviewPartner, setReviewPartner] = useState<any>(null);
  const [rejectedDocs, setRejectedDocs] = useState<Record<string, string>>({});
  const [reviewReason, setReviewReason] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);

  // Status Action Modal
  const [statusModalVisible, setStatusModalVisible] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState<any>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadPartners = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetchPartnersList({
        search: searchQuery || undefined,
        status: selectedFilter !== 'ALL' ? selectedFilter.toLowerCase() : undefined,
        kyc_filter: kycTab,
      });

      const partnerData = Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.partners)
        ? res.partners
        : Array.isArray(res)
        ? res
        : [];
      setPartners(partnerData);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load partners directory');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [searchQuery, selectedFilter, kycTab]);

  useEffect(() => {
    loadPartners();
  }, [loadPartners]);

  const onRefresh = () => {
    setRefreshing(true);
    loadPartners();
  };

  const handleBulkAction = async (action: string) => {
    if (selectedPartnerIds.length === 0) {
      return Alert.alert(i18n.t('app_app_super_admin_partners.alert_info','Info'), i18n.t('app_app_super_admin_partners.alertmsg_please_select_partners_first','Please select partners first'));
    }
    Alert.alert(
      'Confirm Action',
      `Apply ${action} to ${selectedPartnerIds.length} selected partners?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm',
          onPress: async () => {
            try {
              for (const partnerId of selectedPartnerIds) {
                if (action === 'approve_kyc') {
                  await approvePartnerKYC(partnerId);
                } else if (action === 'reject_kyc') {
                  await rejectPartnerKYC(partnerId, 'Bulk rejection by admin');
                } else if (action === 'activate') {
                  await updatePartnerStatus(partnerId, 'active');
                } else if (action === 'suspend') {
                  await updatePartnerStatus(partnerId, 'suspended');
                }
              }
              Alert.alert(i18n.t('app_app_super_admin_partners.alert_success','Success'), i18n.t('app_app_super_admin_partners.alertmsg_bulk_action_completed','Bulk action completed'));
              setSelectedPartnerIds([]);
              loadPartners();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Bulk action failed');
            }
          },
        },
      ]
    );
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!selectedPartner) return;
    try {
      setUpdatingStatus(true);
      await updatePartnerStatus(selectedPartner.id || selectedPartner.user_id, newStatus);
      setStatusModalVisible(false);
      setSelectedPartner(null);
      Alert.alert('Success', `Partner status updated to ${newStatus}`);
      loadPartners();
    } catch (err: any) {
      Alert.alert('Update Failed', err.message || 'Could not update partner status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleKYCAction = async (partnerId: string, partnerName: string, approve: boolean) => {
    Alert.alert(
      approve ? 'Approve KYC' : 'Reject KYC',
      `Are you sure you want to ${approve ? 'approve' : 'reject'} KYC for ${partnerName}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: approve ? 'Approve' : 'Reject',
          style: approve ? 'default' : 'destructive',
          onPress: async () => {
            try {
              if (approve) {
                await approvePartnerKYC(partnerId);
                Alert.alert('Approved', `KYC approved for ${partnerName}`);
              } else {
                await rejectPartnerKYC(partnerId, 'Documents could not be verified');
                Alert.alert('Rejected', `KYC rejected for ${partnerName}`);
              }
              loadPartners();
            } catch (err: any) {
              Alert.alert('Action Failed', err.message || 'Could not perform KYC action');
            }
          },
        },
      ]
    );
  };

  const handleDeletePartner = async (partnerId: string, partnerName: string) => {
    Alert.alert(
      'Delete Partner',
      'Choose deletion type:',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: '🔄 Temporary',
          onPress: async () => {
            try {
              const res = await deletePartner(partnerId, 'temporary');
              if (res?.success) {
                Alert.alert('✅', 'Partner deactivated');
                loadPartners();
              }
            } catch (err: any) {
              Alert.alert('❌', err.message || 'Failed to deactivate');
            }
          },
        },
        {
          text: '🗑️ Permanent',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await deletePartner(partnerId, 'permanent');
              if (res?.success) {
                Alert.alert(i18n.t('app_app_super_admin_partners.alert_','🗑️'), i18n.t('app_app_super_admin_partners.alertmsg_deleted_restore_24h','Deleted (restore 24h)'));
                loadPartners();
              }
            } catch (err: any) {
              Alert.alert('❌', err.message || 'Failed to delete');
            }
          },
        },
      ]
    );
  };

  const handleRestorePartner = async (partnerId: string, partnerName: string) => {
    try {
      const res = await restoreAccount(partnerId);
      if (res?.success) {
        Alert.alert('✅', 'Partner restored');
        loadPartners();
      }
    } catch (err: any) {
      Alert.alert('❌', err.message || 'Failed to restore');
    }
  };

  // ── KYC Document Review (website parity: per-doc approve/reject + request changes) ──
  const partnerDocs = (p: any): any[] => {
    const docs = p?.kyc_documents || p?.documents || [];
    return Array.isArray(docs) ? docs : [];
  };

  const openKycReview = (partner: any) => {
    setReviewPartner(partner);
    setRejectedDocs({});
    setReviewReason('');
  };

  const toggleDocReject = (docType: string) => {
    setRejectedDocs((prev) => {
      const next = { ...prev };
      if (next[docType]) delete next[docType];
      else next[docType] = '';
      return next;
    });
  };

  const handleVerifyDoc = async (docType: string, status: 'approved' | 'rejected') => {
    if (!reviewPartner) return;
    const reason = rejectedDocs[docType];
    if (status === 'rejected' && !reason?.trim()) {
      return Alert.alert('Reason required', 'Enter a rejection reason for this document.');
    }
    try {
      setReviewLoading(true);
      await verifyKycDocument(reviewPartner.id || reviewPartner.user_id, docType, status, reason || undefined);
      loadPartners();
    } catch (err: any) {
      Alert.alert('Failed', err.message || 'Could not verify document');
    } finally {
      setReviewLoading(false);
    }
  };

  const handleRequestChanges = async () => {
    if (!reviewPartner) return;
    const docs = Object.keys(rejectedDocs);
    if (docs.length === 0) return Alert.alert('Select documents', 'Mark at least one document for correction.');
    if (!reviewReason.trim()) return Alert.alert('Reason required', 'Enter the reason for requesting changes.');
    try {
      setReviewLoading(true);
      await requestKycChanges(reviewPartner.id || reviewPartner.user_id, reviewReason.trim(), docs);
      Alert.alert('Success', 'KYC correction requested. Partner will be notified.');
      setReviewPartner(null);
      loadPartners();
    } catch (err: any) {
      Alert.alert('Failed', err.message || 'Could not request changes');
    } finally {
      setReviewLoading(false);
    }
  };

  const filterOptions = [
    { key: 'ALL', label: 'All', icon: 'users' },
    { key: 'ACTIVE', label: 'Active', icon: 'check-circle' },
    { key: 'PENDING', label: 'Pending', icon: 'clock' },
    { key: 'SUSPENDED', label: 'Suspended', icon: 'pause-circle' },
    { key: 'BLOCKED', label: 'Blocked', icon: 'x-circle' },
  ];

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('partners.super_admin','SUPER ADMIN')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('partners.partner_management','Partner Management')} </Text>
        </View>
      </View>

      {/* Search Input */}
      <View style={styles.searchBox}>
        <Icon name="search" size={18} color={colors.textLight} />
        <TextInput
          style={styles.searchInput}
          placeholder={i18n.t('partners.search_partner_name_code_phone_email','Search partner name, code, phone, email...')}
          placeholderTextColor={colors.textLight}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <Icon name="x" size={16} color={colors.textLight} />
          </TouchableOpacity>
        )}
      </View>

      {/* New / Processed split — mirrors website two-table layout */}
      <View style={styles.segmentRow}>
        {([['new', 'New Onboarding'], ['old', 'Processed Partners']] as const).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[styles.segmentBtn, kycTab === key && styles.segmentBtnActive]}
            onPress={() => setKycTab(key)}
          >
            <Text style={[styles.segmentText, kycTab === key && { color: '#fff' }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterScrollWrapper}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContainer}>
          {filterOptions.map((opt) => (
            <TouchableOpacity
              key={opt.key}
              style={[styles.filterPill, selectedFilter === opt.key && styles.activeFilterPill]}
              onPress={() => setSelectedFilter(opt.key)}
            >
              <Icon name={opt.icon as any} size={14} color={selectedFilter === opt.key ? '#008A60' : colors.textMid} />
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Partner List */}
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={'#008A60'} />
          <Text style={styles.loadingText}>{i18n.t('partners.loading_partners','Loading partners...')} </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.contentList}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          {partners.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Icon name="users" size={48} color={colors.textLight} />
              <Text style={styles.emptyTitle}>{i18n.t('partners.no_partners_found','No Partners Found')} </Text>
              <Text style={styles.emptyDesc}>{i18n.t('partners.no_partners_match_the_selected_filter_criteria','No partners match the selected filter criteria.')} </Text>
            </View>
          ) : (
            partners.map((partner) => {
              const status = (partner.status || partner.partner_status || 'ACTIVE').toUpperCase();
              const isKycPending = (partner.kyc_status || '').toUpperCase() === 'PENDING' || (partner.kyc_status || '').toUpperCase() === 'SUBMITTED';

              let badgeColor = colors.success;
              let badgeBg = '#DCFCE7';
              if (status === 'SUSPENDED' || status === 'BLOCKED') {
                badgeColor = '#EF4444';
                badgeBg = colors.errorSoft;
              } else if (status === 'PENDING') {
                badgeColor = '#F59E0B';
                badgeBg = colors.warningSoft;
              }

              return (
                <Card key={partner.id || partner.user_id} style={styles.partnerCard}>
                  <View style={styles.cardHeader}>
                    <View style={styles.avatarCircle}>
                      <Text style={styles.avatarText}>
                        {(partner.full_name || partner.name || 'P').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={styles.partnerName}>{partner.full_name || partner.name}</Text>
                      <Text style={styles.partnerSub}>
                        {partner.partner_code || partner.referral_code || 'ID: ' + (partner.id || '').substring(0, 8)} • {partner.city || 'India'}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.statusBadgeText, { color: badgeColor }]}>{status}</Text>
                    </View>
                  </View>

                  <View style={styles.infoRow}>
                    <View style={styles.infoCol}>
                      <Text style={styles.infoLabel}>{i18n.t('partners.mobile','Mobile')} </Text>
                      <Text style={styles.infoValue}>{partner.mobile || partner.mobile_number || 'N/A'}</Text>
                    </View>
                    <View style={styles.infoCol}>
                      <Text style={styles.infoLabel}>{i18n.t('partners.kyc_status','KYC Status')} </Text>
                      <Text
                        style={[
                          styles.infoValue,
                          {
                            color: isKycPending ? '#D97706' : '#059669',
                          },
                        ]}
                      >
                        {partner.kyc_status ? partner.kyc_status.toUpperCase() : 'VERIFIED'}
                      </Text>
                    </View>
                    <View style={styles.infoCol}>
                      <Text style={styles.infoLabel}>{i18n.t('partners.wallet_balance','Wallet Balance')} </Text>
                      <Text style={styles.infoValue}>
                        ₹{(partner.wallet_balance || partner.balance || 0).toLocaleString('en-IN')}
                      </Text>
                    </View>
                  </View>

                  {/* KYC Review — opens document-level review like website */}
                  {isKycPending && (
                    <View style={styles.kycActionRow}>
                      <TouchableOpacity
                        style={[styles.kycBtn, { backgroundColor: '#008A60' }]}
                        onPress={() => openKycReview(partner)}
                      >
                        <Icon name="eye" size={14} color="#fff" />
                        <Text style={styles.kycBtnText}>{i18n.t('partners.review_kyc','Review KYC')} </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.kycBtn, { backgroundColor: colors.success }]}
                        onPress={() => handleKYCAction(partner.id, partner.full_name || partner.name, true)}
                      >
                        <Icon name="check" size={14} color="#fff" />
                        <Text style={styles.kycBtnText}>{i18n.t('partners.approve_kyc','Approve KYC')} </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.kycBtn, { backgroundColor: '#EF4444' }]}
                        onPress={() => handleKYCAction(partner.id, partner.full_name || partner.name, false)}
                      >
                        <Icon name="x" size={14} color="#fff" />
                        <Text style={styles.kycBtnText}>{i18n.t('partners.reject_kyc','Reject KYC')} </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Actions Row */}
                  <View style={styles.cardActions}>
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => {
                        setSelectedPartner(partner);
                        setStatusModalVisible(true);
                      }}
                    >
                      <Icon name="settings" size={14} color={colors.textMid} />
                    </TouchableOpacity>
                    {(status === 'SUSPENDED' || status === 'DELETED') && (
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.restoreBtn]}
                        onPress={() => handleRestorePartner(partner.id || partner.user_id, partner.full_name || partner.name)}
                      >
                        <Icon name="refresh-cw" size={14} color={colors.success} />
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.deleteBtn]}
                      onPress={() => handleDeletePartner(partner.id || partner.user_id, partner.full_name || partner.name)}
                    >
                      <Icon name="trash-2" size={14} color={colors.error} />
                    </TouchableOpacity>
                  </View>
                </Card>
              );
            })
          )}
        </ScrollView>
      )}

      {/* KYC Document Review Modal — website parity */}
      <Modal visible={!!reviewPartner} transparent animationType="slide" onRequestClose={() => setReviewPartner(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.modalTitle}>Review KYC — {reviewPartner?.full_name || reviewPartner?.name}</Text>
              <Text style={styles.modalSub}>
                {(reviewPartner?.partner_code || '')} • {reviewPartner?.mobile || reviewPartner?.mobile_number || ''}
              </Text>

              {partnerDocs(reviewPartner).length === 0 ? (
                <Text style={{ color: colors.textMid, fontSize: 13, marginVertical: 16 }}>
                  No document records returned for this partner. Use Approve/Reject for overall KYC.
                </Text>
              ) : (
                partnerDocs(reviewPartner).map((doc: any, i: number) => {
                  const docType = doc.doc_type || doc.type || doc.document_type || `doc_${i}`;
                  const isRejected = !!rejectedDocs[docType];
                  const status = (doc.verification_status || doc.status || 'pending').toLowerCase();
                  return (
                    <View key={docType + i} style={[styles.docRow, { borderColor: colors.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{docType.replace(/_/g, ' ').toUpperCase()}</Text>
                        <Text style={{ fontSize: 11, color: colors.textMid }}>
                          {(doc.file_name || doc.fileName || doc.document_name || 'Document')}
                          {doc.rejection_reason ? ` • ${doc.rejection_reason}` : ''}
                        </Text>
                        <Text style={{ fontSize: 10, fontWeight: '800', color: status === 'approved' ? '#059669' : status === 'rejected' ? '#EF4444' : '#F59E0B', marginTop: 2 }}>
                          {status.toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 6 }}>
                        <TouchableOpacity
                          style={[styles.docActionBtn, { backgroundColor: '#059669' }]}
                          disabled={reviewLoading}
                          onPress={() => handleVerifyDoc(docType, 'approved')}
                        >
                          <Text style={styles.docActionText}>Approve</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.docActionBtn, { backgroundColor: isRejected ? '#B45309' : '#EF4444' }]}
                          disabled={reviewLoading}
                          onPress={() => toggleDocReject(docType)}
                        >
                          <Text style={styles.docActionText}>{isRejected ? 'Unmark' : 'Reject'}</Text>
                        </TouchableOpacity>
                        {isRejected && (
                          <TextInput
                            style={[styles.docReasonInput, { borderColor: colors.border, color: colors.text }]}
                            placeholder="Rejection reason..."
                            placeholderTextColor={colors.textLight}
                            value={rejectedDocs[docType] || ''}
                            onChangeText={(t) => setRejectedDocs((p) => ({ ...p, [docType]: t }))}
                          />
                        )}
                      </View>
                    </View>
                  );
                })
              )}

              {Object.keys(rejectedDocs).length > 0 && (
                <>
                  <Text style={[styles.modalTitle, { fontSize: 14, marginTop: 14 }]}>Request Changes</Text>
                  <TextInput
                    style={[styles.docReasonInput, { borderColor: colors.border, color: colors.text, marginTop: 6 }]}
                    placeholder="Overall reason for corrections..."
                    placeholderTextColor={colors.textLight}
                    value={reviewReason}
                    onChangeText={setReviewReason}
                    multiline
                  />
                  <Button
                    title={reviewLoading ? 'Submitting...' : `Request Changes (${Object.keys(rejectedDocs).length} docs)`}
                    onPress={handleRequestChanges}
                    loading={reviewLoading}
                    style={{ marginTop: 10 }}
                  />
                </>
              )}

              <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setReviewPartner(null)}>
                <Text style={styles.modalCloseText}>{i18n.t('partners.close','Close')} </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Status Modal */}
      <Modal visible={statusModalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{i18n.t('partners.manage_partner_access','Manage Partner Access')} </Text>
            <Text style={styles.modalSub}>
              Update account status for {selectedPartner?.full_name || selectedPartner?.name}.
            </Text>

            <TouchableOpacity
              style={[styles.statusOption, { borderColor: colors.success, backgroundColor: '#F0FDF4' }]}
              onPress={() => handleStatusChange('ACTIVE')}
              disabled={updatingStatus}
            >
              <Icon name="check-circle" size={20} color="#10B981" />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={[styles.statusOptionTitle, { color: '#15803D' }]}>{i18n.t('partners.active','Active')} </Text>
                <Text style={styles.statusOptionDesc}>{i18n.t('partners.full_access_to_dashboard_payouts_and_links','Full access to dashboard, payouts and links')} </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.statusOption, { borderColor: '#F59E0B', backgroundColor: '#FFFBEB' }]}
              onPress={() => handleStatusChange('SUSPENDED')}
              disabled={updatingStatus}
            >
              <Icon name="alert-triangle" size={20} color="#F59E0B" />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={[styles.statusOptionTitle, { color: '#B45309' }]}>{i18n.t('partners.suspend_account','Suspend Account')} </Text>
                <Text style={styles.statusOptionDesc}>{i18n.t('partners.temporarily_hold_payouts_and_lead_submissions','Temporarily hold payouts and lead submissions')} </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.statusOption, { borderColor: '#EF4444', backgroundColor: '#FEF2F2' }]}
              onPress={() => handleStatusChange('BLOCKED')}
              disabled={updatingStatus}
            >
              <Icon name="x-circle" size={20} color="#EF4444" />
              <View style={{ flex: 1, marginLeft: spacing.sm }}>
                <Text style={[styles.statusOptionTitle, { color: '#B91C1C' }]}>{i18n.t('partners.block_partner','Block Partner')} </Text>
                <Text style={styles.statusOptionDesc}>{i18n.t('partners.permanently_block_login_and_commission_access','Permanently block login and commission access')} </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => setStatusModalVisible(false)}
              disabled={updatingStatus}
            >
              <Text style={styles.modalCloseText}>{i18n.t('partners.cancel','Cancel')} </Text>
            </TouchableOpacity>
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
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    margin: spacing.md,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    padding: 0,
  },
  filterScrollWrapper: {
    maxHeight: 46,
  },
  filterContainer: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    gap: 6,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: colors.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activeFilterPill: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMid,
  },
  activeFilterText: {
    color: '#fff',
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
  partnerCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#008A60',
  },
  partnerName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  partnerSub: {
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
  infoRow: {
    flexDirection: 'row',
    backgroundColor: colors.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  infoCol: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 10,
    color: colors.textLight,
    fontWeight: '600',
  },
  infoValue: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginTop: 2,
  },
  kycActionRow: {
    flexDirection: 'row',
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  kycBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 6,
    gap: 4,
  },
  kycBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#fff',
  },
  cardActions: {
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMid,
  },
  deleteBtn: {
    marginLeft: 'auto',
  },
  deleteBtnText: {
    color: colors.error,
  },
  restoreBtn: {
    backgroundColor: colors.successSoft,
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
  statusOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: spacing.sm,
  },
  statusOptionTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  statusOptionDesc: {
    fontSize: 11,
    color: colors.textMid,
    marginTop: 2,
  },
  modalCloseBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: spacing.xs,
  },
  modalCloseText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textMid,
  },
  segmentRow: {
    flexDirection: 'row',
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: colors.bgTertiary,
    borderRadius: 8,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: '#008A60',
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textMid,
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  docActionBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  docActionText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  docReasonInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 11,
    marginTop: 4,
    minWidth: 160,
  },
});
