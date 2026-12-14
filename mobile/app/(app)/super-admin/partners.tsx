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
  Image,
  Linking,
} from 'react-native';
import apiClient from '../../../services/api';
import { router } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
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
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors);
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

  // Partner detail ("View & Manage") modal — full website parity
  const [detailPartner, setDetailPartner] = useState<any>(null);
  const [profileData, setProfileData] = useState<any>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [videoPlayUrl, setVideoPlayUrl] = useState('');
  const [activeRejectDoc, setActiveRejectDoc] = useState<string | null>(null);
  const [rejectDocText, setRejectDocText] = useState('');
  const [showWalletForm, setShowWalletForm] = useState(false);
  const [walletForm, setWalletForm] = useState({ amount: '', txn_type: 'credit' as 'credit' | 'debit', description: '' });
  const [showRejectKycForm, setShowRejectKycForm] = useState(false);
  const [kycRejectionReason, setKycRejectionReason] = useState('');
  const [docCorrections, setDocCorrections] = useState<Record<string, boolean>>({ pan: false, cancelled_cheque: false, video: false });
  const [detailActionLoading, setDetailActionLoading] = useState(false);
  const [deactivatingTeam, setDeactivatingTeam] = useState(false);
  const [docViewer, setDocViewer] = useState<{ uri: string; title: string } | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  const loadPartners = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetchPartnersList({
        search: searchQuery || undefined,
        status: selectedFilter !== 'ALL' ? selectedFilter.toLowerCase() : undefined,
        kyc_status: kycFilter !== 'ALL' ? kycFilter.toLowerCase() : undefined,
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
  }, [searchQuery, selectedFilter, kycFilter, kycTab]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, selectedFilter, kycFilter, kycTab]);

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

  // ── KYC document viewer — mirrors website /partner/kyc/documents/:id/view ──
  const openDocViewer = async (doc: any, partnerIdOverride?: string) => {
    const direct = doc.file_url || doc.url || doc.document_url || doc.fileUrl || doc.signed_url || doc.video_url;
    const title = (doc.doc_type || doc.type || doc.document_type || 'Document').replace(/_/g, ' ').toUpperCase();
    if (direct && (String(direct).includes('X-Amz-Signature=') || String(direct).includes('AWSAccessKeyId='))) {
      setDocViewer({ uri: direct, title });
      return;
    }
    const docId = doc.id || doc.document_id || doc._id;
    const pid = partnerIdOverride || profileData?.id || detailPartner?.id || reviewPartner?.id;
    if (docId) {
      try {
        const res = await apiClient.get(`/partner/kyc/documents/${docId}/view`, {
          params: pid ? { partnerId: pid } : undefined,
        });
        const d: any = res?.data?.data || res?.data || {};
        const uri = d.url || d.file_url || d.document_url || d.fileUrl;
        if (uri) {
          setDocViewer({ uri, title });
          return;
        }
      } catch (_) {}
    }
    if (direct) {
      setDocViewer({ uri: direct, title });
    } else {
      Alert.alert('Unavailable', 'No viewable file for this document.');
    }
  };

  // ── Open "View & Manage" modal — fetches /Partners/:id/profile like website ──
  const openViewManage = async (partner: any) => {
    const pid = partner.id || partner.user_id;
    setDetailPartner(partner);
    setProfileData(null);
    setLoadingProfile(true);
    setActiveRejectDoc(null);
    setRejectDocText('');
    setShowWalletForm(false);
    setShowRejectKycForm(false);
    setKycRejectionReason('');
    setDocCorrections({ pan: false, cancelled_cheque: false, video: false });
    setVideoPlayUrl('');
    try {
      const res = await apiClient.get(`/Partners/${pid}/profile`);
      const p = res?.data?.data || res?.data;
      if (p) {
        setProfileData(p);
        const videoDoc = p.partner_video;
        if (videoDoc) {
          const vUrl = videoDoc.signed_url || videoDoc.video_url;
          if (vUrl && (vUrl.includes('X-Amz-Signature=') || vUrl.includes('AWSAccessKeyId='))) {
            setVideoPlayUrl(vUrl);
          } else {
            const vidId = videoDoc.id && videoDoc.id !== 'undefined' ? videoDoc.id : 'video';
            try {
              const vRes = await apiClient.get(`/partner/kyc/documents/${vidId}/view`, { params: { partnerId: p.id || pid } });
              setVideoPlayUrl(vRes?.data?.data?.url || vUrl || '');
            } catch {
              if (vUrl) setVideoPlayUrl(vUrl);
            }
          }
        }
      }
    } catch {
      // Fallback to card partner data if profile endpoint fails
      setProfileData(partner);
    } finally {
      setLoadingProfile(false);
    }
  };

  const handleDetailDocVerify = async (docType: string, status: 'approved' | 'rejected', reason?: string) => {
    const pid = profileData?.id || detailPartner?.id || detailPartner?.user_id;
    if (!pid) return;
    try {
      setDetailActionLoading(true);
      await verifyKycDocument(pid, docType, status, reason);
      Alert.alert('Success', status === 'approved' ? 'Document marked as verified.' : 'Document marked as rejected.');
      setActiveRejectDoc(null);
      setRejectDocText('');
      openViewManage(detailPartner);
      loadPartners();
    } catch (err: any) {
      Alert.alert('Failed', err?.message || 'Could not update document status.');
    } finally {
      setDetailActionLoading(false);
    }
  };

  const handleDetailWalletAdjust = async () => {
    const pid = profileData?.id || detailPartner?.id || detailPartner?.user_id;
    const amt = parseFloat(walletForm.amount);
    if (!pid || isNaN(amt) || amt <= 0) {
      return Alert.alert('Invalid Amount', 'Please enter a valid positive amount.');
    }
    try {
      setDetailActionLoading(true);
      const res = await apiClient.post('/admin/wallet/adjust', {
        partner_id: pid,
        amount: amt,
        txn_type: walletForm.txn_type,
        description: walletForm.description.trim() || undefined,
      });
      Alert.alert('Success', res?.data?.message || 'Wallet adjusted successfully.');
      setShowWalletForm(false);
      setWalletForm({ amount: '', txn_type: 'credit', description: '' });
      openViewManage(detailPartner);
      loadPartners();
    } catch (err: any) {
      Alert.alert('Failed', err?.response?.data?.message || 'Wallet adjustment failed.');
    } finally {
      setDetailActionLoading(false);
    }
  };

  const handleDetailRejectOrRequestChanges = async () => {
    const pid = profileData?.id || detailPartner?.id || detailPartner?.user_id;
    if (!pid) return;
    if (!kycRejectionReason.trim()) {
      return Alert.alert('Reason Required', 'Please enter a rejection reason.');
    }
    const rejectedList = Object.keys(docCorrections).filter((k) => docCorrections[k]);
    try {
      setDetailActionLoading(true);
      if (rejectedList.length > 0) {
        await requestKycChanges(pid, kycRejectionReason.trim(), rejectedList);
        Alert.alert('Success', 'KYC correction requested.');
      } else {
        await rejectPartnerKYC(pid, kycRejectionReason.trim());
        Alert.alert('Success', 'Partner KYC rejected.');
      }
      setShowRejectKycForm(false);
      setKycRejectionReason('');
      setDocCorrections({ pan: false, cancelled_cheque: false, video: false });
      openViewManage(detailPartner);
      loadPartners();
    } catch (err: any) {
      Alert.alert('Failed', err?.message || 'KYC action failed.');
    } finally {
      setDetailActionLoading(false);
    }
  };

  // ── Deactivate team — website: PATCH /partner/:id/deactivate-team ──
  const handleDeactivateTeam = (partner: any) => {
    const name = partner.full_name || partner.name || 'this partner';
    Alert.alert(
      'Deactivate Team',
      `Detach and deactivate all team members under ${name}? They will lose partner-panel access.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Deactivate',
          style: 'destructive',
          onPress: async () => {
            try {
              setDeactivatingTeam(true);
              const pid = partner.id || partner.user_id;
              await apiClient.patch(`/Partners/${pid}/deactivate-team`, { team_status: 'INACTIVE' });
              Alert.alert('Done', 'Team members deactivated.');
              loadPartners();
            } catch (err: any) {
              Alert.alert('Failed', err?.response?.data?.message || 'Could not deactivate team.');
            } finally {
              setDeactivatingTeam(false);
            }
          },
        },
      ]
    );
  };

  // ── Client-side pagination (website paginates both tables) ──
  const totalPages = Math.max(1, Math.ceil(partners.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedPartners = partners.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const filterOptions = [
    { key: 'ALL', label: 'All', icon: 'users' },
    { key: 'ACTIVE', label: 'Active', icon: 'check-circle' },
    { key: 'PENDING', label: 'Pending', icon: 'clock' },
    { key: 'SUSPENDED', label: 'Suspended', icon: 'pause-circle' },
    { key: 'BLOCKED', label: 'Blocked', icon: 'x-circle' },
  ];

  const kycFilterOptions = [
    { key: 'ALL', label: 'All KYC' },
    { key: 'PENDING', label: 'Pending' },
    { key: 'UNDER_REVIEW', label: 'Under Review' },
    { key: 'APPROVED', label: 'Approved' },
    { key: 'REJECTED', label: 'Rejected' },
  ];

  const activeCount = partners.filter((p) => (p.status || p.partner_status || 'ACTIVE').toUpperCase() === 'ACTIVE').length;
  const pendingKycCount = partners.filter((p) => ['PENDING', 'SUBMITTED', 'UNDER_REVIEW'].includes((p.kyc_status || '').toUpperCase())).length;
  const restrictedCount = partners.filter((p) => ['SUSPENDED', 'BLOCKED'].includes((p.status || p.partner_status || '').toUpperCase())).length;

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{i18n.t('partners.partner_management','Partners Management')} </Text>
        </View>
      </View>

      <ScrollView
        style={styles.contentList}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
        contentContainerStyle={{ paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* KPI Summary Cards */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Total Partners</Text>
            <Text style={[styles.kpiValue, { color: colors.primary }]}>{partners.length}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Active</Text>
            <Text style={[styles.kpiValue, { color: colors.primary }]}>{activeCount}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Pending KYC</Text>
            <Text style={[styles.kpiValue, { color: '#D97706' }]}>{pendingKycCount}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Suspended / Blocked</Text>
            <Text style={[styles.kpiValue, { color: '#DC2626' }]}>{restrictedCount}</Text>
          </View>
        </View>

        {/* Search Input */}
        <View style={styles.searchBox}>
          <Icon name="search" size={18} color={colors.textLight} />
          <TextInput
            style={styles.searchInput}
            placeholder={i18n.t('partners.search_partner_name_code_phone_email','Search by name, email, mobile, partner code...')}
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
          {([
            ['new', 'New Onboarding Requests'],
            ['old', 'Processed Partners'],
          ] as const).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[styles.segmentBtn, kycTab === key && styles.segmentBtnActive]}
              onPress={() => setKycTab(key)}
            >
              <Text style={[styles.segmentText, kycTab === key && { color: '#fff' }]} numberOfLines={1}>
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Account Status Filter Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: spacing.xs }} contentContainerStyle={styles.filterContainer}>
          {filterOptions.map((opt) => {
            const active = selectedFilter === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[styles.filterPill, active && styles.activeFilterPill]}
                onPress={() => setSelectedFilter(opt.key)}
              >
                <Icon name={opt.icon as any} size={13} color={active ? '#FFFFFF' : colors.textMid} />
                <Text style={[styles.filterText, active && styles.activeFilterText]}>{opt.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* KYC Status Filter Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: spacing.sm }} contentContainerStyle={styles.filterContainer}>
          {kycFilterOptions.map((opt) => {
            const active = kycFilter === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[styles.filterPill, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                onPress={() => setKycFilter(opt.key)}
              >
                <Text style={[styles.filterText, active && styles.activeFilterText]}>{opt.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Partner List */}
        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>{i18n.t('partners.loading_partners','Loading partners...')} </Text>
          </View>
        ) : (
          <>
            {pagedPartners.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Icon name="users" size={48} color={colors.textLight} />
                <Text style={styles.emptyTitle}>{i18n.t('partners.no_partners_found','No Partners Found')} </Text>
                <Text style={styles.emptyDesc}>{i18n.t('partners.no_partners_match_the_selected_filter_criteria','No partners match the selected filter criteria.')} </Text>
              </View>
            ) : (
              pagedPartners.map((partner) => {
                const status = (partner.status || partner.partner_status || 'ACTIVE').toUpperCase();
                const kycStat = (partner.kyc_status || 'VERIFIED').toUpperCase();
                const isKycPending = ['PENDING', 'SUBMITTED', 'UNDER_REVIEW'].includes(kycStat);
                const fullName = partner.full_name || partner.name || [partner.first_name, partner.last_name].filter(Boolean).join(' ') || 'Partner';
                const pCode = partner.Partner_code || partner.partner_code || partner.referral_code || ('ID: ' + String(partner.id || '').substring(0, 8));

                let badgeColor = colors.primary;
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
                          {fullName.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1, marginLeft: spacing.sm }}>
                        <Text style={styles.partnerName}>{fullName}</Text>
                        {!!partner.company_name && (
                          <Text style={styles.partnerSub}>{partner.company_name}</Text>
                        )}
                        <Text style={styles.partnerSub}>
                          {pCode} • {partner.city || 'India'}{partner.created_at ? ` • ${String(partner.created_at).slice(0, 10)}` : ''}
                        </Text>
                        {!!partner.parent_code && (
                          <Text style={[styles.partnerSub, { color: colors.primary, fontWeight: '700' }]}>
                            Child of: {partner.parent_code}
                          </Text>
                        )}
                      </View>
                      <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
                        <Text style={[styles.statusBadgeText, { color: badgeColor }]}>{status}</Text>
                      </View>
                    </View>

                    {!!partner.email && (
                      <Text style={[styles.partnerSub, { marginTop: 6 }]}>✉ {partner.email}</Text>
                    )}

                    <View style={styles.infoRow}>
                      <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>{i18n.t('partners.mobile','Mobile')} </Text>
                        <Text style={styles.infoValue}>{partner.mobile || partner.mobile_number || 'N/A'}</Text>
                      </View>
                      <View style={styles.infoCol}>
                        <Text style={styles.infoLabel}>{i18n.t('partners.kyc_status','KYC Status')} </Text>
                        <Text style={[styles.infoValue, { color: isKycPending ? '#D97706' : kycStat === 'REJECTED' ? '#EF4444' : colors.primary }]}>
                          {kycStat}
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
                          style={[styles.kycBtn, { backgroundColor: colors.primary }]}
                          onPress={() => openKycReview(partner)}
                        >
                          <Icon name="eye" size={14} color="#fff" />
                          <Text style={styles.kycBtnText}>{i18n.t('partners.review_kyc','Review KYC')} </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.kycBtn, { backgroundColor: colors.primary }]}
                          onPress={() => handleKYCAction(partner.id, fullName, true)}
                        >
                          <Icon name="check" size={14} color="#fff" />
                          <Text style={styles.kycBtnText}>{i18n.t('partners.approve_kyc','Approve')} </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.kycBtn, { backgroundColor: '#EF4444' }]}
                          onPress={() => handleKYCAction(partner.id, fullName, false)}
                        >
                          <Icon name="x" size={14} color="#fff" />
                          <Text style={styles.kycBtnText}>{i18n.t('partners.reject_kyc','Reject')} </Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {/* Actions Row */}
                    <View style={styles.cardActions}>
                      <TouchableOpacity
                        style={[styles.actionBtn, { flex: 1, justifyContent: 'center', backgroundColor: colors.primary, borderColor: colors.primary }]}
                        onPress={() => openViewManage(partner)}
                      >
                        <Icon name="eye" size={14} color="#FFFFFF" />
                        <Text style={[styles.actionBtnLabel, { color: '#FFFFFF' }]}>View & Manage</Text>
                      </TouchableOpacity>
                      {(status === 'SUSPENDED' || status === 'DELETED') && (
                        <TouchableOpacity
                          style={[styles.actionBtn, styles.restoreBtn]}
                          onPress={() => handleRestorePartner(partner.id || partner.user_id, fullName)}
                        >
                          <Icon name="refresh-cw" size={14} color={colors.primary} />
                          <Text style={[styles.actionBtnLabel, { color: colors.primary }]}>Restore</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={[styles.actionBtn, styles.deleteBtn]}
                        onPress={() => handleDeletePartner(partner.id || partner.user_id, fullName)}
                      >
                        <Icon name="trash-2" size={14} color={colors.error} />
                        <Text style={[styles.actionBtnLabel, { color: colors.error }]}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </Card>
                );
              })
            )}

            {/* Pagination — website parity */}
            {partners.length > PAGE_SIZE && (
              <View style={styles.paginationRow}>
                <TouchableOpacity
                  style={[styles.pageBtn, safePage <= 1 && { opacity: 0.4 }]}
                  disabled={safePage <= 1}
                  onPress={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <Icon name="chevron-left" size={16} color={colors.text} />
                  <Text style={styles.pageBtnText}>Prev</Text>
                </TouchableOpacity>
                <Text style={styles.pageInfo}>Page {safePage} of {totalPages} • {partners.length} partners</Text>
                <TouchableOpacity
                  style={[styles.pageBtn, safePage >= totalPages && { opacity: 0.4 }]}
                  disabled={safePage >= totalPages}
                  onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <Text style={styles.pageBtnText}>Next</Text>
                  <Icon name="chevron-right" size={16} color={colors.text} />
                </TouchableOpacity>
              </View>
            )}
          </>
        )}
      </ScrollView>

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
                        <Text style={{ fontSize: 10, fontWeight: '800', color: status === 'approved' ? colors.primary : status === 'rejected' ? '#EF4444' : '#F59E0B', marginTop: 2 }}>
                          {status.toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 6 }}>
                        <TouchableOpacity
                          style={[styles.docActionBtn, { backgroundColor: colors.primary }]}
                          disabled={reviewLoading}
                          onPress={() => openDocViewer(doc)}
                        >
                          <Text style={styles.docActionText}>View</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.docActionBtn, { backgroundColor: colors.primary }]}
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

      {/* View & Manage Modal — full website ManagePartners.jsx parity */}
      <Modal visible={!!detailPartner} transparent animationType="slide" onRequestClose={() => setDetailPartner(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '90%' }]}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {(() => {
                const p = profileData || detailPartner || {};
                const pName = p.full_name || p.name || [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Partner';
                const pCode = p.Partner_code || p.partner_code || p.referral_code || '';
                const pKycStatus = String(p.kyc_status || 'pending').toLowerCase();
                const pAccStatus = String(p.status || p.partner_status || 'pending').toUpperCase();
                const kycDocs = Array.isArray(p.kyc_documents) ? p.kyc_documents : (Array.isArray(p.documents) ? p.documents : []);
                const videoDoc = p.partner_video;
                const videoStatus = String(videoDoc?.verification_status || 'pending').toLowerCase();

                return (
                  <>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.modalTitle}>Partner Details: {pName}</Text>
                        <Text style={[styles.modalSub, { marginBottom: 0 }]}>
                          Code: {pCode || 'N/A'} • {pAccStatus}
                        </Text>
                      </View>
                      <TouchableOpacity onPress={() => setDetailPartner(null)} style={{ padding: 4 }}>
                        <Icon name="x" size={20} color={colors.textMid} />
                      </TouchableOpacity>
                    </View>

                    {loadingProfile ? (
                      <View style={{ paddingVertical: 32, alignItems: 'center' }}>
                        <ActivityIndicator size="large" color={colors.primary} />
                        <Text style={[styles.modalSub, { marginTop: 8 }]}>Loading partner data...</Text>
                      </View>
                    ) : (
                      <View style={{ gap: 14 }}>
                        {/* Info block */}
                        <View style={{ backgroundColor: colors.bgTertiary, borderRadius: 8, padding: 12, borderWidth: 1, borderColor: colors.border }}>
                          {[
                            ['Email Address', p.email || '—'],
                            ['Mobile Phone', p.mobile || p.mobile_number || '—'],
                            ['GST Number', p.gst_number || 'Not provided'],
                            ['KYC Status', pKycStatus.toUpperCase()],
                            ['Wallet Balance', `₹${(p.wallet_balance || p.balance || 0).toLocaleString('en-IN')}`],
                            ['City / State', [p.city, p.state].filter(Boolean).join(', ') || '—'],
                          ].map(([k, v]) => (
                            <View key={k} style={styles.detailRow}>
                              <Text style={styles.detailLabel}>{k}</Text>
                              <Text style={styles.detailValue}>{v}</Text>
                            </View>
                          ))}
                        </View>

                        {/* Bank Account Details */}
                        <View>
                          <Text style={[styles.modalTitle, { fontSize: 14, marginBottom: 6 }]}>Bank Account Details</Text>
                          {p.account_number ? (
                            <View style={{ backgroundColor: colors.bgTertiary, borderRadius: 8, padding: 12, borderWidth: 1, borderColor: colors.border }}>
                              {[
                                ['Bank Name', p.bank_name || '—'],
                                ['Account Number', p.account_number],
                                ['IFSC Code', p.ifsc_code || '—'],
                                ['Account Holder', p.account_holder_name || '—'],
                              ].map(([k, v]) => (
                                <View key={k} style={styles.detailRow}>
                                  <Text style={styles.detailLabel}>{k}</Text>
                                  <Text style={styles.detailValue}>{v}</Text>
                                </View>
                              ))}
                            </View>
                          ) : (
                            <Text style={{ fontSize: 12, color: colors.textLight }}>Bank details not set up yet.</Text>
                          )}
                        </View>

                        {/* KYC Uploaded Documents */}
                        <View>
                          <Text style={[styles.modalTitle, { fontSize: 14, marginBottom: 6 }]}>KYC Uploaded Documents</Text>
                          {kycDocs.length === 0 ? (
                            <Text style={{ fontSize: 12, color: colors.textLight }}>No documents uploaded yet.</Text>
                          ) : (
                            <View style={{ gap: 8 }}>
                              {kycDocs.map((doc: any, idx: number) => {
                                const docType = doc.doc_type || doc.type || doc.document_type || `doc_${idx}`;
                                const dStatus = String(doc.verification_status || doc.status || 'pending').toLowerCase();
                                const isVer = dStatus === 'approved';
                                const isRej = dStatus === 'rejected';
                                return (
                                  <View key={docType + idx} style={{ backgroundColor: colors.bgTertiary, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10 }}>
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, textTransform: 'capitalize' }}>
                                      {docType.replace(/_/g, ' ')}
                                    </Text>
                                    <Text style={{ fontSize: 11, color: colors.textMid, marginTop: 2 }}>
                                      No: {doc.doc_number || 'N/A'} • Status:{' '}
                                      <Text style={{ fontWeight: '800', color: isVer ? colors.primary : isRej ? '#EF4444' : '#D97706' }}>
                                        {dStatus.toUpperCase()}
                                      </Text>
                                    </Text>
                                    {isRej && !!doc.rejection_reason && (
                                      <Text style={{ fontSize: 11, color: '#EF4444', marginTop: 4 }}>
                                        Rejection Reason: {doc.rejection_reason}
                                      </Text>
                                    )}
                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                                      <TouchableOpacity
                                        style={[styles.docActionBtn, { backgroundColor: colors.primary }]}
                                        onPress={() => openDocViewer(doc, p.id)}
                                      >
                                        <Text style={styles.docActionText}>View File</Text>
                                      </TouchableOpacity>
                                      <TouchableOpacity
                                        style={[styles.docActionBtn, { backgroundColor: isVer ? colors.primary : colors.primary }]}
                                        disabled={detailActionLoading}
                                        onPress={() => handleDetailDocVerify(docType, 'approved')}
                                      >
                                        <Text style={styles.docActionText}>{isVer ? '✓ Approved' : '✓ Approve'}</Text>
                                      </TouchableOpacity>
                                      <TouchableOpacity
                                        style={[styles.docActionBtn, { backgroundColor: '#EF4444' }]}
                                        disabled={detailActionLoading}
                                        onPress={() => {
                                          setActiveRejectDoc(docType);
                                          setRejectDocText(doc.rejection_reason || '');
                                        }}
                                      >
                                        <Text style={styles.docActionText}>Reject</Text>
                                      </TouchableOpacity>
                                    </View>
                                  </View>
                                );
                              })}
                            </View>
                          )}
                        </View>

                        {/* KYC Verification Video */}
                        {videoDoc && (
                          <View style={{ backgroundColor: colors.bgTertiary, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10 }}>
                            <Text style={[styles.modalTitle, { fontSize: 14 }]}>KYC Verification Video</Text>
                            <Text style={{ fontSize: 11, color: colors.textMid, marginTop: 2 }}>
                              Duration: {videoDoc.video_duration || 0}s • Status:{' '}
                              <Text style={{ fontWeight: '800', color: videoStatus === 'approved' ? colors.primary : videoStatus === 'rejected' ? '#EF4444' : '#D97706' }}>
                                {videoStatus.toUpperCase()}
                              </Text>
                            </Text>
                            {videoStatus === 'rejected' && !!videoDoc.rejection_reason && (
                              <Text style={{ fontSize: 11, color: '#EF4444', marginTop: 4 }}>
                                Rejection Reason: {videoDoc.rejection_reason}
                              </Text>
                            )}
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                              <TouchableOpacity
                                style={[styles.docActionBtn, { backgroundColor: colors.primary }]}
                                onPress={() => {
                                  const url = videoPlayUrl || videoDoc.signed_url || videoDoc.video_url;
                                  if (url) Linking.openURL(url).catch(() => Alert.alert('Failed', 'Could not open video link.'));
                                  else openDocViewer({ ...videoDoc, doc_type: 'video' }, p.id);
                                }}
                              >
                                <Text style={styles.docActionText}>View Video</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[styles.docActionBtn, { backgroundColor: colors.primary }]}
                                disabled={detailActionLoading}
                                onPress={() => handleDetailDocVerify('video', 'approved')}
                              >
                                <Text style={styles.docActionText}>{videoStatus === 'approved' ? '✓ Approved' : '✓ Approve Video'}</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[styles.docActionBtn, { backgroundColor: '#EF4444' }]}
                                disabled={detailActionLoading}
                                onPress={() => {
                                  setActiveRejectDoc('video');
                                  setRejectDocText(videoDoc.rejection_reason || '');
                                }}
                              >
                                <Text style={styles.docActionText}>Reject Video</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}

                        {/* Inline Rejection Reason Prompt for Doc / Video */}
                        {activeRejectDoc && (
                          <View style={{ padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#EF4444', backgroundColor: colors.errorSoft }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: '#EF4444', marginBottom: 6 }}>
                              Specify Rejection Reason for {activeRejectDoc.replace(/_/g, ' ').toUpperCase()}:
                            </Text>
                            <TextInput
                              style={[styles.docReasonInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.inputBg }]}
                              value={rejectDocText}
                              onChangeText={setRejectDocText}
                              placeholder="e.g. Details are blurry or signature mismatch"
                              placeholderTextColor={colors.textLight}
                            />
                            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                              <TouchableOpacity
                                style={[styles.docActionBtn, { backgroundColor: '#EF4444' }]}
                                disabled={detailActionLoading}
                                onPress={() => {
                                  if (!rejectDocText.trim()) return Alert.alert('Required', 'Rejection reason is required.');
                                  handleDetailDocVerify(activeRejectDoc, 'rejected', rejectDocText.trim());
                                }}
                              >
                                <Text style={styles.docActionText}>Save</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[styles.docActionBtn, { backgroundColor: colors.border }]}
                                onPress={() => setActiveRejectDoc(null)}
                              >
                                <Text style={[styles.docActionText, { color: colors.text }]}>Cancel</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}

                        {/* KYC Timeline */}
                        <View>
                          <Text style={[styles.modalTitle, { fontSize: 13, marginBottom: 4 }]}>KYC Timeline</Text>
                          <Text style={{ fontSize: 11.5, color: colors.textMid }}>
                            Submitted At: {p.kyc_submitted_at ? new Date(p.kyc_submitted_at).toLocaleString() : 'N/A'}
                          </Text>
                          {!!p.kyc_reviewed_at && (
                            <Text style={{ fontSize: 11.5, color: colors.textMid, marginTop: 2 }}>
                              Reviewed At: {new Date(p.kyc_reviewed_at).toLocaleString()}
                            </Text>
                          )}
                        </View>

                        {/* Manual Wallet Adjustment */}
                        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 }}>
                          <TouchableOpacity
                            style={[styles.actionBtn, { justifyContent: 'center', paddingVertical: 10 }]}
                            onPress={() => setShowWalletForm((v) => !v)}
                          >
                            <Icon name="wallet" size={15} color={colors.primary} />
                            <Text style={[styles.actionBtnLabel, { color: colors.primary }]}>
                              {showWalletForm ? 'Hide Wallet Adjustment' : 'Manual Wallet Adjustment'}
                            </Text>
                          </TouchableOpacity>

                          {showWalletForm && (
                            <View style={{ marginTop: 10, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgTertiary, gap: 8 }}>
                              <View style={{ flexDirection: 'row', gap: 8 }}>
                                {(['credit', 'debit'] as const).map((tp) => (
                                  <TouchableOpacity
                                    key={tp}
                                    style={[styles.segmentBtn, walletForm.txn_type === tp && { backgroundColor: tp === 'credit' ? colors.primary : '#EF4444' }]}
                                    onPress={() => setWalletForm((prev) => ({ ...prev, txn_type: tp }))}
                                  >
                                    <Text style={[styles.segmentText, walletForm.txn_type === tp && { color: '#fff' }]}>
                                      {tp === 'credit' ? 'Credit (+)' : 'Debit (-)'}
                                    </Text>
                                  </TouchableOpacity>
                                ))}
                              </View>
                              <TextInput
                                style={[styles.docReasonInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.inputBg }]}
                                placeholder="Amount (₹)"
                                placeholderTextColor={colors.textLight}
                                keyboardType="numeric"
                                value={walletForm.amount}
                                onChangeText={(t) => setWalletForm((prev) => ({ ...prev, amount: t }))}
                              />
                              <TextInput
                                style={[styles.docReasonInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.inputBg }]}
                                placeholder="Reason / description (optional)"
                                placeholderTextColor={colors.textLight}
                                value={walletForm.description}
                                onChangeText={(t) => setWalletForm((prev) => ({ ...prev, description: t }))}
                              />
                              <Button
                                title={detailActionLoading ? 'Updating...' : 'Apply Wallet Adjustment'}
                                onPress={handleDetailWalletAdjust}
                                loading={detailActionLoading}
                              />
                            </View>
                          )}
                        </View>

                        {/* Overall KYC Status Management */}
                        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 }}>
                          <Text style={[styles.modalTitle, { fontSize: 14, marginBottom: 8 }]}>KYC Status Management</Text>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity
                              style={[styles.kycBtn, { backgroundColor: colors.primary, opacity: pKycStatus === 'approved' ? 0.5 : 1 }]}
                              disabled={detailActionLoading || pKycStatus === 'approved'}
                              onPress={async () => {
                                try {
                                  setDetailActionLoading(true);
                                  await approvePartnerKYC(p.id || detailPartner.id);
                                  Alert.alert('Approved', 'Partner KYC approved successfully!');
                                  openViewManage(detailPartner);
                                  loadPartners();
                                } catch (e: any) {
                                  Alert.alert('Failed', e?.message || 'KYC approval failed.');
                                } finally {
                                  setDetailActionLoading(false);
                                }
                              }}
                            >
                              <Text style={styles.kycBtnText}>{pKycStatus === 'approved' ? '✓ Approved' : '✓ Approve KYC'}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.kycBtn, { backgroundColor: '#EF4444' }]}
                              disabled={detailActionLoading}
                              onPress={() => setShowRejectKycForm((v) => !v)}
                            >
                              <Text style={styles.kycBtnText}>✕ Reject / Request Fix</Text>
                            </TouchableOpacity>
                          </View>

                          {showRejectKycForm && (
                            <View style={{ marginTop: 10, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#EF4444', backgroundColor: colors.errorSoft, gap: 8 }}>
                              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#EF4444' }}>
                                Optional: Mark specific documents for correction (leave unchecked to reject full KYC):
                              </Text>
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                {[
                                  { k: 'pan', label: 'PAN Card' },
                                  { k: 'cancelled_cheque', label: 'Cancelled Cheque' },
                                  { k: 'video', label: 'KYC Video' },
                                ].map((d) => {
                                  const checked = !!docCorrections[d.k];
                                  return (
                                    <TouchableOpacity
                                      key={d.k}
                                      onPress={() => setDocCorrections((prev) => ({ ...prev, [d.k]: !prev[d.k] }))}
                                      style={{
                                        paddingHorizontal: 10,
                                        paddingVertical: 6,
                                        borderRadius: 8,
                                        borderWidth: 1,
                                        borderColor: checked ? '#EF4444' : colors.border,
                                        backgroundColor: checked ? '#EF4444' : colors.card,
                                      }}
                                    >
                                      <Text style={{ fontSize: 11, fontWeight: '700', color: checked ? '#fff' : colors.text }}>{d.label}</Text>
                                    </TouchableOpacity>
                                  );
                                })}
                              </View>
                              <TextInput
                                style={[styles.docReasonInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.inputBg }]}
                                placeholder="Rejection / correction reason..."
                                placeholderTextColor={colors.textLight}
                                value={kycRejectionReason}
                                onChangeText={setKycRejectionReason}
                                multiline
                              />
                              <Button
                                title={detailActionLoading ? 'Submitting...' : 'Submit KYC Decision'}
                                onPress={handleDetailRejectOrRequestChanges}
                                loading={detailActionLoading}
                              />
                            </View>
                          )}
                        </View>

                        {/* Team members list if provided */}
                        {Array.isArray(p.team_members) && p.team_members.length > 0 && (
                          <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 }}>
                            <Text style={[styles.modalTitle, { fontSize: 14 }]}>Team Members</Text>
                            {p.team_members.map((m: any, i: number) => (
                              <View key={m.id || i} style={styles.docRow}>
                                <View style={{ flex: 1 }}>
                                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{m.full_name || m.name || 'Member'}</Text>
                                  <Text style={{ fontSize: 11, color: colors.textMid }}>{m.mobile || m.email || ''}</Text>
                                </View>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMid }}>{(m.status || 'ACTIVE').toUpperCase()}</Text>
                              </View>
                            ))}
                          </View>
                        )}

                        {/* Account Status & Danger Zone */}
                        <View style={{ flexDirection: 'row', gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 }}>
                          <Button
                            title="Account Status"
                            onPress={() => {
                              setSelectedPartner(detailPartner);
                              setDetailPartner(null);
                              setStatusModalVisible(true);
                            }}
                            style={{ flex: 1 }}
                          />
                          <TouchableOpacity
                            style={[styles.deactivateTeamBtn, deactivatingTeam && { opacity: 0.5 }]}
                            disabled={deactivatingTeam}
                            onPress={() => handleDeactivateTeam(detailPartner)}
                          >
                            <Text style={styles.deactivateTeamText}>{deactivatingTeam ? 'Working...' : 'Deactivate Team'}</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}

                    <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setDetailPartner(null)}>
                      <Text style={styles.modalCloseText}>Close</Text>
                    </TouchableOpacity>
                  </>
                );
              })()}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* KYC Document Viewer */}
      <Modal visible={!!docViewer} transparent animationType="fade" onRequestClose={() => setDocViewer(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <Text style={styles.modalTitle}>{docViewer?.title}</Text>
            {docViewer && /\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)/i.test(docViewer.uri) ? (
              <Image source={{ uri: docViewer.uri }} style={styles.docImage} resizeMode="contain" />
            ) : (
              <Text style={[styles.modalSub, { marginVertical: 16 }]}>
                Preview isn't supported for this file type. You can open it in the browser.
              </Text>
            )}
            {docViewer && (
              <Button title="Open in Browser" onPress={() => Linking.openURL(docViewer.uri).catch(() => Alert.alert('Failed', 'Could not open link.'))} style={{ marginTop: 8 }} />
            )}
            <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setDocViewer(null)}>
              <Text style={styles.modalCloseText}>Close</Text>
            </TouchableOpacity>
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

const createThemedStyles = (C: ThemeColors) => {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  header: {
    backgroundColor: C.card,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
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
    color: C.textLight,
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: C.text,
  },
  headerDesc: {
    fontSize: 11.5,
    color: C.textMid,
    marginTop: 2,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.sm,
  },
  kpiCard: {
    flexBasis: '48%',
    flexGrow: 1,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    padding: 12,
  },
  kpiLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: C.textMid,
    textTransform: 'uppercase',
  },
  kpiValue: {
    fontSize: 20,
    fontWeight: '900',
    marginTop: 4,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: C.text,
    padding: 0,
  },
  filterScrollWrapper: {
    maxHeight: 46,
  },
  filterContainer: {
    paddingVertical: spacing.xs,
    gap: 6,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: C.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  activeFilterPill: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textMid,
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
    color: C.primary,
  },
  partnerName: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
  },
  partnerSub: {
    fontSize: 11,
    color: C.textMid,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  infoRow: {
    flexDirection: 'row',
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  infoCol: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 10,
    color: C.textLight,
    fontWeight: '600',
  },
  infoValue: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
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
    borderRadius: 8,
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
    borderTopColor: C.borderLight,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.border,
  },
  actionBtnLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: C.textMid,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textMid,
  },
  deleteBtn: {
    marginLeft: 'auto',
  },
  deleteBtnText: {
    color: C.error,
  },
  restoreBtn: {
    backgroundColor: C.successSoft,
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
    color: C.textMid,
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
    color: C.textMid,
  },
  segmentRow: {
    flexDirection: 'row',
    marginTop: spacing.xs,
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: C.border,
  },
  segmentBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: C.primary,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '800',
    color: C.textMid,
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
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
    gap: 12,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textMid,
    flexShrink: 0,
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    flex: 1,
    textAlign: 'right',
  },
  deactivateTeamBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  deactivateTeamText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EF4444',
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: spacing.sm,
  },
  pageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  pageBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
  },
  pageInfo: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textMid,
  },
  docImage: {
    width: '100%',
    height: 320,
    borderRadius: 8,
    marginTop: 10,
    backgroundColor: '#000',
  },
});
};;
