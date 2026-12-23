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
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { useAuth } from '../../../contexts/AuthContext';
import { canExportData } from '../../../utils/subAdminUtils';
import HdfcMisUploadModal, { canUserUploadHdfcMis } from '../../../components/HdfcMisUploadModal';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import {
  fetchSuperAdminApplications,
  approveApplication,
  rejectApplication,
} from '../../../services/super-admin.service';
import apiClient from '../../../services/api';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';


export default function SuperAdminApplicationsScreen() {
  const { user } = useAuth();
  const canExport = canExportData(user);
  const canUploadHdfcMis = canUserUploadHdfcMis(user);
  const [hdfcUploadOpen, setHdfcUploadOpen] = useState(false);
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors, isDark);
  useTranslation(); // subscribe to language changes
  const router = useRouter();
  const [applications, setApplications] = useState<any[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number | 'ALL'>(15);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [activeTab, setActiveTab] = useState('applications'); // applications | partner_share | bulk_actions
  const [commFilter, setCommFilter] = useState('all');
  const [partnerFilter, setPartnerFilter] = useState('all');
  const [partnersList, setPartnersList] = useState<any[]>([]);
  const [claimLoading, setClaimLoading] = useState<string | null>(null);

  // 360° Drawer state — same tabs as website (overview | timeline | documents | notes)
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [drawerApp, setDrawerApp] = useState<any>(null);
  const [drawerTab, setDrawerTab] = useState<'overview' | 'timeline' | 'documents' | 'notes'>('overview');
  const [drawerDetail, setDrawerDetail] = useState<any>(null);
  const [drawerTimeline, setDrawerTimeline] = useState<any[]>([]);
  const [drawerDocs, setDrawerDocs] = useState<any[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  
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
      await FileSystem.writeAsStringAsync(uri, `\uFEFF${csv}`, { encoding: (FileSystem as any).EncodingType?.UTF8 ?? 'utf8' });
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
      if (commFilter !== 'all') params.commission_status = commFilter;
      if (processTypeFilter !== 'all') params.process_by = processTypeFilter;
      if (partnerFilter !== 'all') params.partner = partnerFilter;

      const res = await fetchSuperAdminApplications(params);
      const payload = res?.data ?? res;
      const inner = payload?.data ?? payload;
      const list = Array.isArray(inner) ? inner
        : (Array.isArray(payload?.applications) ? payload.applications
        : (Array.isArray(inner?.applications) ? inner.applications
        : (Array.isArray(inner?.data) ? inner.data : [])));
      setApplications(list);
      const counts = payload?.status_counts ?? inner?.status_counts;
      if (counts) setStatusCounts(counts);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load applications');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search, statusFilter, commFilter, processTypeFilter, partnerFilter]);

  useEffect(() => { setPage(1); }, [search, statusFilter, commFilter, processTypeFilter, partnerFilter, activeTab]);

  // Load partners once for the partner filter (website: /admin/partners)
  useEffect(() => {
    apiClient.get('/admin/partners', { params: { limit: 1000 } })
      .then((res) => setPartnersList(res.data?.data || res.data?.partners || []))
      .catch(() => {});
  }, []);

  // Stats buckets — same status groups as website globalStats
  const stats = React.useMemo(() => {
    const list = applications;
    const has = (...keys: string[]) => keys;
    const inGroup = (a: any, keys: string[]) => keys.includes((a.status || '').toLowerCase());
    return {
      pending: list.filter((a) => inGroup(a, has('submitted', 'pending', 'lead_created', 'created', 'initiated', 'new', 'draft'))).length,
      opVerified: list.filter((a) => inGroup(a, has('operational_verified', 'under_review', 'under review', 'verification', 'in_progress', 'bank_verification'))).length,
      approved: list.filter((a) => inGroup(a, has('approved', 'super_admin_approved', 'sanctioned', 'disbursed'))).length,
      rejected: list.filter((a) => inGroup(a, has('rejected', 'declined', 'cancelled'))).length,
    };
  }, [applications]);

  // Partner-share records — same detection as website (partner_code/partner_id/process_by)
  const isPartnerShare = (a: any) => {
    const proc = String(a.process_by || a.source || '').toLowerCase();
    return !!(a.partner_code || a.partner_id || proc.includes('partner') || proc.includes('share'));
  };

  const allVisible = activeTab === 'partner_share'
    ? applications.filter(isPartnerShare)
    : applications;
  const effPageSize = pageSize === 'ALL' ? Math.max(allVisible.length, 1) : pageSize;
  const totalPages = Math.max(1, Math.ceil(allVisible.length / effPageSize));
  const safePage = Math.min(page, totalPages);
  const visibleApplications = pageSize === 'ALL'
    ? allVisible
    : allVisible.slice((safePage - 1) * effPageSize, safePage * effPageSize);

  const open360Drawer = async (app: any, tab: 'overview' | 'timeline' | 'documents' | 'notes' = 'overview') => {
    const id = app.id || app._id || app.application_no || app.app_number;
    setDrawerApp(app);
    setDrawerTab(tab);
    setDrawerDetail(app);
    setDrawerTimeline([]);
    setDrawerDocs([]);
    setDrawerVisible(true);
    setDrawerLoading(true);
    try {
      const uuid = app.id || app._id;
      const appNo = app.application_no || app.app_number;
      const fetchWith = async (path: string) => {
        const tries = uuid ? [uuid, appNo].filter(Boolean) : [appNo].filter(Boolean);
        for (const t of tries) {
          try { return await apiClient.get(path.replace('{id}', encodeURIComponent(String(t)))); }
          catch (e: any) { if (e?.response?.status !== 404 && e?.response?.status !== 400) throw e; }
        }
        return null;
      };
      const [detailRes, timelineRes, docsRes] = await Promise.allSettled([
        fetchWith(`/applications/{id}`),
        fetchWith(`/applications/{id}/timeline`),
        fetchWith(`/applications/{id}/documents`),
      ]);
      const unwrap = (v: any) => {
        const body = v?.data ?? v;
        const inner = body?.data ?? body;
        return inner?.application || inner?.data || inner || app;
      };
      if (detailRes.status === 'fulfilled') setDrawerDetail(unwrap(detailRes.value));
      if (timelineRes.status === 'fulfilled') {
        const t = timelineRes.value?.data?.data ?? timelineRes.value?.data ?? [];
        setDrawerTimeline(Array.isArray(t) ? t : (t?.timeline || t?.data || []));
      }
      if (docsRes.status === 'fulfilled') {
        const d = docsRes.value?.data?.data ?? docsRes.value?.data ?? [];
        setDrawerDocs(Array.isArray(d) ? d : (d?.documents || d?.data || []));
      }
    } finally {
      setDrawerLoading(false);
    }
  };

  // Claim request — same fallback chain as website
  const handleClaimRequest = async (app: any) => {
    const targetId = app.id || app._id;
    setClaimLoading(String(targetId));
    try {
      const attempts = [
        () => apiClient.post(`/applications/${encodeURIComponent(targetId)}/claim-request`),
        () => apiClient.post(`/admin/applications/${encodeURIComponent(app.app_number || targetId)}/claim-request`),
        () => apiClient.post(`/applications/${encodeURIComponent(app.app_number)}/claim-request`),
      ];
      for (const attempt of attempts) {
        try {
          const res = await attempt();
          Alert.alert('Success', res.data?.message || 'Claim request submitted');
          loadApplications(true);
          return;
        } catch (e: any) {
          if (e?.response?.status !== 404) throw e;
        }
      }
      Alert.alert('Error', 'Claim request endpoint not available');
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Failed to submit claim request');
    } finally {
      setClaimLoading(null);
    }
  };

  const openWhatsApp = (app: any) => {
    const phone = String(app.mobile || app.phone || '').replace(/\D/g, '');
    if (!phone) return Alert.alert('No Mobile', 'This applicant has no mobile number');
    const text = encodeURIComponent(`Hello ${app.customer_name || app.fullName || ''}, this is regarding your ${app.product_name || 'application'}.`);
    Linking.openURL(`https://wa.me/${phone}?text=${text}`).catch(() =>
      Alert.alert('Error', 'WhatsApp is not installed on this device')
    );
  };

  const processBadge = (app: any) => {
    const proc = String(app?.process_by || app?.source || '').toLowerCase();
    if (proc.includes('share') || proc.includes('partner_share')) return { label: 'Share Link', bg: '#E0F2FE', color: '#0369A1' };
    if (proc.includes('punch') || proc.includes('manual')) return { label: 'Punch Only', bg: '#CCFBF1', color: '#0F766E' };
    return { label: 'Direct Link', bg: '#F3E8FF', color: '#7E22CE' };
  };

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const handleApprove = async () => {
    if (!selectedApp) return;
    setActionLoading(true);
    try {
      const appId = selectedApp.id || selectedApp._id;
      await apiClient.put(`/applications/${encodeURIComponent(String(appId))}/status`, {
        status: 'APPROVED',
        remarks: actionReason || 'Approved by Super Admin',
      });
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
      const appId = selectedApp.id || selectedApp._id;
      await apiClient.put(`/applications/${encodeURIComponent(String(appId))}/status`, {
        status: 'REJECTED',
        remarks: actionReason,
      });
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
        return { bg: colors.successSoft, text: colors.primary };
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
    const appId = item.application_no || item.app_number || item.application_id || null;
    const isSelected = selectedAppIds.includes(appId);

    return (
      <View style={[styles.tblRow, { backgroundColor: visibleApplications.indexOf(item) % 2 === 0 ? (isDark ? '#1E293B' : '#FFFFFF') : (isDark ? '#172033' : '#F8FAFC') }]}>
        <TouchableOpacity style={{ width: 28 }} onPress={() => {
          if (isSelected) setSelectedAppIds(selectedAppIds.filter(id => id !== appId));
          else setSelectedAppIds([...selectedAppIds, appId]);
        }}>
          <View style={[styles.checkbox, {
            backgroundColor: isSelected ? colors.primary : colors.bgSecondary,
            borderColor: isSelected ? colors.primary : colors.border
          }]}>
            {isSelected && <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '900' }}>✓</Text>}
          </View>
        </TouchableOpacity>
        <Text style={[styles.tblCell, { flex: 0.9, fontSize: 10 }]}>{String(appId || '--').toUpperCase().startsWith('APP') ? String(appId).toUpperCase() : `APP${String(appId).slice(-8)}`}</Text>
        <Text style={[styles.tblCell, { flex: 1.3, fontWeight: '700' }]}>{item.customer_name || item.fullName || 'Applicant'}</Text>
        <Text style={[styles.tblCell, { flex: 1.2 }]}>{item.bank_name || 'Bank'} • <Text style={{ color: colors.primary, fontWeight: '700' }}>{item.product_name || item.product_type || 'Card'}</Text></Text>
        <View style={{ flex: 1 }}>
          <Text style={[styles.tblCell, { fontSize: 10, color: colors.textLight }]} numberOfLines={1}>
            {[item.sales_claimed_by_code, item.employee_code, item.last_operator_code].filter(Boolean)[0] || item.partner_code || '—'}
          </Text>
          <Text style={[styles.tblCell, { fontWeight: '700' }]} numberOfLines={1}>
            {item.sales_claimed_by_name || item.employee_name || item.currently_working_by || item.partner_name || item.agent_name || 'Direct'}
          </Text>
        </View>
        <View style={{ flex: 1.1, alignItems: 'flex-start' }}>
          {(() => {
            const pb = processBadge(item);
            return (
              <>
                <View style={[styles.processBadge, { backgroundColor: pb.bg }]}>
                  <Text style={[styles.processBadgeText, { color: pb.color }]}>{pb.label}</Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: sBadge.bg, marginTop: 4 }]}>
                  <Text style={[styles.statusText, { color: sBadge.text }]}>
                    {item.status?.toUpperCase() || 'SUBMITTED'}
                  </Text>
                </View>
              </>
            );
          })()}
        </View>
        <View style={styles.tblActions}>
          <TouchableOpacity style={styles.iconActionBtn} hitSlop={10} onPress={() => open360Drawer(item)}>
            <Icon name="eye" size={15} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconActionBtn} hitSlop={10} onPress={() => openWhatsApp(item)}>
            <Icon name="logo-whatsapp" size={15} color="#128C7E" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconActionBtn} hitSlop={10}
            onPress={() => { setSelectedApp(item); setActionReason(''); setActionType('REJECT'); }}
          >
            <Icon name="x" size={16} color="#DC2626" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconActionBtn} hitSlop={10}
            onPress={() => { setSelectedApp(item); setActionReason(''); setActionType('APPROVE'); }}
          >
            <Icon name="check" size={16} color="#16A34A" />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderAppCardOld = () => null;
  const _unused = ({ item }: { item: any }) => {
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
                backgroundColor: isSelected ? colors.primary : colors.bgSecondary,
                borderColor: isSelected ? colors.primary : colors.border 
              }]}>
                {isSelected && <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '900' }}>✓</Text>}
              </View>
            </TouchableOpacity>
            <View>
              <Text style={styles.appNumber}>APP #{String(appId).slice(-8)}</Text>
              <Text style={styles.customerName}>{item.customer_name || item.fullName || 'Applicant'}</Text>
            </View>
          </View>
          <View>
            {(() => {
              const pb = processBadge(item);
              return (
                <>
                  <View style={[styles.processBadge, { backgroundColor: pb.bg }]}>
                    <Text style={[styles.processBadgeText, { color: pb.color }]}>{pb.label}</Text>
                  </View>
                  <Text style={styles.partnerCode} numberOfLines={1}>
                    {item.partner_code || item.partner_name || item.agent_name || 'Direct'}
                  </Text>
                </>
              );
            })()}
            <View style={[styles.statusBadge, { backgroundColor: sBadge.bg, marginTop: 4 }]}>
              <Text style={[styles.statusText, { color: sBadge.text }]}>
                {item.status?.toUpperCase() || 'SUBMITTED'}
              </Text>
            </View>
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
            onPress={() => open360Drawer(item)}
          >
            <Icon name="eye" size={14} color="#475569" />
            <Text style={styles.detailsBtnText}>{i18n.t('applications.details','Details')} </Text>
          </TouchableOpacity>

          <View style={styles.actionGroup}>
            <TouchableOpacity style={styles.iconActionBtn} onPress={() => openWhatsApp(item)}>
              <Icon name="message-circle" size={14} color="#128C7E" />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconActionBtn}
              onPress={() => handleClaimRequest(item)}
              disabled={claimLoading === String(item.id || item._id)}
            >
              {claimLoading === String(item.id || item._id)
                ? <ActivityIndicator size="small" color={colors.primary} />
                : <Icon name="shield" size={14} color={colors.primary} />}
            </TouchableOpacity>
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
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{i18n.t('applications.applications_control','Applications Tracking')} </Text>
        </View>
        <TouchableOpacity
          style={[styles.headerIconBtn, { borderColor: colors.border, backgroundColor: colors.bg }]}
          onPress={() => loadApplications(true)}
        >
          <Icon name="refresh-cw" size={16} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadApplications(true)} colors={[colors.primary]} />}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top Action Row (Website Parity: Apply Lead, Export CSV, Filter) */}
        <View style={styles.topActionRow}>
          <TouchableOpacity
            style={[styles.exportBtn, { backgroundColor: colors.primary, flex: 1, justifyContent: 'center', marginLeft: 0 }]}
            onPress={() => router.push('/(app)/super-admin/leads' as any)}
          >
            <Icon name="plus" size={14} color="#fff" />
            <Text style={styles.exportBtnText}>Apply Lead</Text>
          </TouchableOpacity>
          {canUploadHdfcMis && (
            <TouchableOpacity
              style={[styles.exportBtn, { backgroundColor: '#0D9488', flex: 1, justifyContent: 'center', marginLeft: 0 }]}
              onPress={() => setHdfcUploadOpen(true)}
            >
              <Icon name="upload-cloud" size={14} color="#fff" />
              <Text style={styles.exportBtnText}>HDFC MIS</Text>
            </TouchableOpacity>
          )}
          {canExport && (
            <TouchableOpacity
              style={[styles.exportBtn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, flex: 1, justifyContent: 'center', marginLeft: 0 }]}
              onPress={handleExportCsv}
              disabled={exporting}
            >
              {exporting ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="download" size={14} color={colors.primary} />}
              <Text style={[styles.exportBtnText, { color: colors.text }]}>Export CSV</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.exportBtn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, marginLeft: 0 }]}
            onPress={() => setShowFilter(true)}
          >
            <Icon name="filter" size={14} color={colors.primary} />
            <Text style={[styles.exportBtnText, { color: colors.text }]}>Filter</Text>
          </TouchableOpacity>
        </View>

        {canUploadHdfcMis && (
          <View style={[styles.topActionRow, { paddingTop: 0 }]}>
            <TouchableOpacity
              style={[styles.exportBtn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, flex: 1, justifyContent: 'center', marginLeft: 0 }]}
              onPress={() => router.push('/(app)/bulk-upload-audit' as any)}
            >
              <Icon name="clock" size={14} color={colors.primary} />
              <Text style={[styles.exportBtnText, { color: colors.text }]}>Upload Audit Log</Text>
            </TouchableOpacity>
          </View>
        )}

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
            style={[styles.tab, activeTab === 'partner_share' && styles.activeTab]}
            onPress={() => setActiveTab('partner_share')}
          >
            <Text style={[styles.tabText, activeTab === 'partner_share' && styles.activeTabText]}>
              Partner Share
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

        {/* 4 KPI Summary Cards (2x2 Grid, Super Admin Theme) */}
        <View style={styles.statsGrid}>
          {[
            ['Pending', stats.pending, colors.primary],
            ['Op. Verified', stats.opVerified, '#D97706'],
            ['Approved', stats.approved, colors.primary],
            ['Rejected', stats.rejected, '#DC2626'],
          ].map(([label, val, color]) => (
            <View key={label as string} style={styles.statChip}>
              <Text style={styles.statLabel}>{label}</Text>
              <Text style={[styles.statNum, { color: color as string }]}>{val}</Text>
            </View>
          ))}
        </View>

        {/* Inline Search & Quick Status Pills */}
        <View style={styles.inlineSearchWrap}>
          <View style={styles.searchInputWrap}>
            <Icon name="search" size={16} color={colors.textLight} />
            <TextInput
              style={styles.searchInput}
              placeholder={i18n.t('applications.search_by_customer_name_phone_pan_or_app','Search by customer name, phone, PAN, or app #...')}
              placeholderTextColor={colors.textLight}
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={() => loadApplications()}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')}>
                <Icon name="x" size={15} color={colors.textLight} />
              </TouchableOpacity>
            )}
          </View>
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
              </TouchableOpacity>
            )}
          />
        </View>

      {/* Filter Popup */}
      <Modal visible={showFilter} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: isDark ? '#0F172A' : '#FFFFFF', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '75%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>Filters</Text>
              <TouchableOpacity onPress={() => setShowFilter(false)}><Icon name="x" size={20} color={colors.text} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textLight, marginBottom: 8 }}>
                {allVisible.length} application{allVisible.length !== 1 ? 's' : ''} found
              </Text>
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


            {/* Commission + Process filters — same options as website */}
                  {activeTab === 'applications' && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterList}>
                      {[
                        ['all', 'All Commission'],
                        ['pending', 'Comm: Pending'],
                        ['released', 'Comm: Released'],
                        ['on_hold', 'Comm: On Hold'],
                      ].map(([key, label]) => (
                        <TouchableOpacity
                          key={key}
                          style={[styles.filterChip, commFilter === key && styles.activeFilterChip]}
                          onPress={() => setCommFilter(key)}
                        >
                          <Text style={[styles.filterChipText, commFilter === key && styles.activeFilterChipText]}>{label}</Text>
                        </TouchableOpacity>
                      ))}
                      {[
                        ['all', 'All Channels'],
                        ['direct_link', 'Direct Link'],
                        ['share_link', 'Share Link'],
                        ['punch_only', 'Punch Only'],
                      ].map(([key, label]) => (
                        <TouchableOpacity
                          key={key}
                          style={[styles.filterChip, processTypeFilter === key && styles.activeFilterChip]}
                          onPress={() => setProcessTypeFilter(key)}
                        >
                          <Text style={[styles.filterChipText, processTypeFilter === key && styles.activeFilterChipText]}>{label}</Text>
                        </TouchableOpacity>
                      ))}
                      <TouchableOpacity
                        style={[styles.filterChip, partnerFilter !== 'all' && styles.activeFilterChip]}
                        onPress={() => {
                          if (partnerFilter !== 'all') { setPartnerFilter('all'); return; }
                          const names = [...new Set(applications.map((a) => a.partner_name || a.partner_code).filter(Boolean))];
                          if (names.length === 0) return Alert.alert('No Partners', 'No partner data in current results');
                          Alert.alert('Filter by Partner', undefined, [
                            { text: 'All Partners', onPress: () => setPartnerFilter('all') },
                            ...names.slice(0, 8).map((n: any) => ({ text: String(n), onPress: () => setPartnerFilter(String(n)) })),
                            { text: 'Cancel', style: 'cancel' as const },
                          ]);
                        }}
                      >
                        <Text style={[styles.filterChipText, partnerFilter !== 'all' && styles.activeFilterChipText]}>
                          {partnerFilter === 'all' ? 'All Partners' : partnerFilter}
                        </Text>
                      </TouchableOpacity>
                    </ScrollView>
                  )}
            
            
                  
            </ScrollView>
            <TouchableOpacity style={{ backgroundColor: colors.primary, borderRadius: 8, paddingVertical: 10, alignItems: 'center', marginTop: 8 }} onPress={() => setShowFilter(false)}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>Apply</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Main List */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>{i18n.t('applications.fetching_live_applications','Fetching live applications...')} </Text>
        </View>
      ) : (
        visibleApplications.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Icon name="inbox" size={40} color="#94A3B8" />
            <Text style={styles.emptyTitle}>{i18n.t('applications.no_applications_found','No applications found')} </Text>
            <Text style={styles.emptySub}>{i18n.t('applications.no_records_match_current_filter_criteria','No records match current filter criteria.')} </Text>
          </View>
        ) : (
          <View style={{ paddingHorizontal: spacing.md }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ minWidth: 780 }}>
                <View style={styles.tblHeaderRow}>
                  <View style={{ width: 28 }} />
                  {['App ID','Customer','Product / Bank','Partner','Status','Actions'].map((h, i) => (
                    <Text key={h} style={[styles.tblHeaderText, { flex: [1.1,1.3,1.2,1,1.1,1.2][i] }]}>{h}</Text>
                  ))}
                </View>
                {visibleApplications.map((item: any) => (
                  <View key={item.id || item._id || item.application_no} style={{ width: 780 }}>
                    {renderAppCard({ item })}
                  </View>
                ))}
              </View>
            </ScrollView>

            {/* Pagination */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingVertical: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                {([10, 15, 25, 50, 'ALL'] as const).map((n) => (
                  <TouchableOpacity
                    key={String(n)}
                    onPress={() => { setPageSize(n); setPage(1); }}
                    style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: pageSize === n ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0') }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: pageSize === n ? '#fff' : colors.text }}>{n === 'ALL' ? 'All' : n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>Page {safePage} of {totalPages} • {allVisible.length} records</Text>
              {pageSize !== 'ALL' && totalPages > 1 && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    disabled={safePage <= 1}
                    onPress={() => setPage((p) => Math.max(1, p - 1))}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: safePage <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}
                  >
                    <Text style={{ color: safePage <= 1 ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Previous</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={safePage >= totalPages}
                    onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                    style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: safePage >= totalPages ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}
                  >
                    <Text style={{ color: safePage >= totalPages ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        )
      )}
      </ScrollView>

      {/* 360° Application Drawer — same tabs as website (overview | timeline | documents | notes) */}
      <Modal visible={drawerVisible} transparent animationType="slide" onRequestClose={() => setDrawerVisible(false)}>
        <View style={styles.drawerOverlay}>
          <View style={styles.drawerCard}>
            <View style={styles.drawerHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.drawerTitle}>{drawerDetail?.customer_name || drawerDetail?.fullName || 'Application'}</Text>
                <Text style={styles.drawerSub}>
                  {drawerDetail?.application_no || drawerDetail?.app_number || drawerDetail?.id} • {(drawerDetail?.status || '').toUpperCase()}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setDrawerVisible(false)}>
                <Icon name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View style={styles.drawerTabs}>
              {(['overview', 'timeline', 'documents', 'notes'] as const).map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[styles.drawerTab, drawerTab === t && styles.drawerTabActive]}
                  onPress={() => setDrawerTab(t)}
                >
                  <Text style={[styles.drawerTabText, drawerTab === t && styles.drawerTabTextActive]}>
                    {t === 'overview' ? 'Overview' : t === 'timeline' ? 'Timeline' : t === 'documents' ? 'Documents' : 'Notes'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
              {drawerLoading ? (
                <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 30 }} />
              ) : drawerTab === 'overview' ? (
                <View>
                  {[
                    ['App Number', drawerDetail?.application_no || drawerDetail?.app_number],
                    ['Customer', drawerDetail?.customer_name || drawerDetail?.fullName],
                    ['Mobile', drawerDetail?.mobile || drawerDetail?.phone],
                    ['Email', drawerDetail?.email],
                    ['PAN', drawerDetail?.pan_number || drawerDetail?.pan],
                    ['Product', drawerDetail?.product_name || drawerDetail?.product_type],
                    ['Bank', drawerDetail?.bank_name || drawerDetail?.bank],
                    ['Partner', drawerDetail?.partner_name || drawerDetail?.partner_code || drawerDetail?.agent_name],
                    ['Amount', drawerDetail?.amount ?? drawerDetail?.loan_amount],
                    ['Commission', drawerDetail?.commission_amount],
                    ['Status', (drawerDetail?.status || '').toUpperCase()],
                    ['Created', drawerDetail?.created_at ? new Date(drawerDetail.created_at).toLocaleString('en-IN') : null],
                  ].filter(([, v]) => v != null && v !== '').map(([label, value]) => (
                    <View key={label as string} style={styles.drawerInfoRow}>
                      <Text style={styles.drawerInfoLabel}>{label}</Text>
                      <Text style={styles.drawerInfoValue}>{String(value)}</Text>
                    </View>
                  ))}
                  {drawerDetail?.remarks ? (
                    <View style={styles.drawerInfoRow}>
                      <Text style={styles.drawerInfoLabel}>Remarks</Text>
                      <Text style={styles.drawerInfoValue}>{drawerDetail.remarks}</Text>
                    </View>
                  ) : null}
                </View>
              ) : drawerTab === 'timeline' ? (
                drawerTimeline.length === 0 ? (
                  <Text style={styles.drawerEmpty}>No timeline events found</Text>
                ) : drawerTimeline.map((ev: any, i: number) => (
                  <View key={ev.id || i} style={styles.timelineItem}>
                    <View style={styles.timelineDot} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.timelineTitle}>{ev.action || ev.event || ev.status || 'Event'}</Text>
                      <Text style={styles.timelineSub}>
                        {ev.description || ev.remarks || ''}{ev.created_at ? ` • ${new Date(ev.created_at).toLocaleString('en-IN')}` : ''}
                      </Text>
                    </View>
                  </View>
                ))
              ) : drawerTab === 'documents' ? (
                drawerDocs.length === 0 ? (
                  <Text style={styles.drawerEmpty}>No documents uploaded</Text>
                ) : drawerDocs.map((doc: any, i: number) => (
                  <View key={doc.id || i} style={styles.docItem}>
                    <Icon name="file-text" size={16} color={colors.primary} />
                    <View style={{ flex: 1, marginLeft: 8 }}>
                      <Text style={styles.docName}>{doc.document_name || doc.name || doc.document_type || `Document ${i + 1}`}</Text>
                      <Text style={styles.docSub}>{doc.status || doc.verification_status || ''}</Text>
                    </View>
                    {(doc.file_url || doc.document_url) ? (
                      <TouchableOpacity onPress={() => Linking.openURL(doc.file_url || doc.document_url).catch(() => {})}>
                        <Text style={styles.docView}>View</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ))
              ) : (
                <View>
                  {(drawerDetail?.notes || drawerDetail?.admin_notes || drawerDetail?.remarks) ? (
                    <Text style={styles.drawerInfoValue}>{drawerDetail.notes || drawerDetail.admin_notes || drawerDetail.remarks}</Text>
                  ) : (
                    <Text style={styles.drawerEmpty}>No notes available</Text>
                  )}
                </View>
              )}
            </ScrollView>

            <View style={styles.drawerFooter}>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: '#16A34A', flex: 1 }]}
                onPress={() => { setDrawerVisible(false); setSelectedApp(drawerApp); setActionReason(''); setActionType('APPROVE'); }}
              >
                <Text style={styles.modalSubmitText}>Approve</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: '#DC2626', flex: 1 }]}
                onPress={() => { setDrawerVisible(false); setSelectedApp(drawerApp); setActionReason(''); setActionType('REJECT'); }}
              >
                <Text style={styles.modalSubmitText}>Reject</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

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
      {canUploadHdfcMis && (
        <HdfcMisUploadModal
          visible={hdfcUploadOpen}
          onClose={() => setHdfcUploadOpen(false)}
          onUploaded={() => loadApplications(true)}
        />
      )}
    </View>
  );
}

const createThemedStyles = (C: ThemeColors, dark: boolean) => {
  return StyleSheet.create({
  tblHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: dark ? 'rgba(27,116,187,0.18)' : '#EBF3FB',
    borderBottomWidth: 1,
    borderBottomColor: dark ? '#334155' : '#E2E8F0',
    marginBottom: 4,
    borderRadius: 8,
  },
  tblHeaderText: {
    fontSize: 11,
    fontWeight: '800',
    color: dark ? '#94A3B8' : '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tblRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: dark ? '#1E293B' : '#E2E8F0',
    gap: 6,
  },
  tblCell: {
    fontSize: 12,
    color: dark ? '#E2E8F0' : '#1E293B',
  },
  tblActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1.2,
    justifyContent: 'flex-end',
    rowGap: 4,
  },
  container: {
    flex: 1,
    backgroundColor: C.bg,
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
  headerIconBtn: {
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  topActionRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  inlineSearchWrap: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: C.text,
  },
  headerSubtitle: {
    fontSize: 12,
    color: C.textLight,
    marginTop: 2,
  },
  searchBarWrap: {
    backgroundColor: C.card,
    padding: spacing.md,
    borderBottomWidth: 1,
    borderColor: C.border,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.sm,
  },
  searchInput: {
    flex: 1,
    height: 40,
    marginLeft: spacing.xs,
    fontSize: 13,
    color: C.text,
  },
  filterList: {
    gap: spacing.xs,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: C.borderLight,
    marginRight: 6,
  },
  activeFilterChip: {
    backgroundColor: C.primary,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.primary,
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
    color: C.textLight,
    marginLeft: 5,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textMid,
  },
  activeFilterChipText: {
    color: '#fff',
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: 110,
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
    color: C.textMid,
  },
  appCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: C.border,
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
    color: C.textMid,
    textTransform: 'uppercase',
  },
  customerName: {
    fontSize: 16,
    fontWeight: '700',
    color: C.text,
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
    backgroundColor: C.bgTertiary,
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
    color: C.textLight,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  val: {
    fontSize: 12,
    fontWeight: '600',
    color: C.text,
    marginTop: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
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
    color: C.textMid,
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
    backgroundColor: C.errorSoft,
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
  iconActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: C.borderLight,
  },
  iconActionText: {
    fontSize: 10,
    fontWeight: '700',
  },
  processBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginBottom: 2,
  },
  processBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  partnerCode: {
    fontSize: 10,
    fontWeight: '700',
    color: C.textMid,
  },
  statsRow: {
    paddingHorizontal: spacing.md,
    gap: 8,
    paddingTop: 6,
    paddingBottom: 8,
    marginBottom: 14,
  },
  statChip: {
    width: '48.5%',
    backgroundColor: C.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  statNum: { fontSize: 18, fontWeight: '800', marginTop: 2 },
  statLabel: { fontSize: 11, fontWeight: '600', color: C.textLight },
  drawerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  drawerCard: {
    backgroundColor: C.card,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: spacing.md,
    paddingBottom: 24,
    maxHeight: '88%',
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
  },
  drawerTitle: { fontSize: 17, fontWeight: '800', color: C.text },
  drawerSub: { fontSize: 12, color: C.textLight, marginTop: 2 },
  drawerTabs: {
    flexDirection: 'row',
    backgroundColor: C.borderLight,
    borderRadius: 8,
    padding: 3,
    marginBottom: spacing.sm,
  },
  drawerTab: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
  },
  drawerTabActive: { backgroundColor: C.primary },
  drawerTabText: { fontSize: 11, fontWeight: '700', color: C.textMid },
  drawerTabTextActive: { color: '#fff' },
  drawerInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
    gap: 10,
  },
  drawerInfoLabel: { fontSize: 12, fontWeight: '700', color: C.textLight },
  drawerInfoValue: { fontSize: 12, fontWeight: '600', color: C.text, flexShrink: 1, textAlign: 'right' },
  drawerEmpty: { fontSize: 13, color: C.textLight, textAlign: 'center', paddingVertical: 30 },
  timelineItem: {
    flexDirection: 'row',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
  },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.primary,
    marginTop: 4,
    marginRight: 10,
  },
  timelineTitle: { fontSize: 13, fontWeight: '700', color: C.text },
  timelineSub: { fontSize: 11, color: C.textLight, marginTop: 2 },
  docItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
  },
  docName: { fontSize: 13, fontWeight: '700', color: C.text },
  docSub: { fontSize: 11, color: C.textLight, marginTop: 2 },
  docView: { fontSize: 12, fontWeight: '800', color: C.primary },
  drawerFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: spacing.sm,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: C.text,
    marginTop: spacing.sm,
  },
  emptySub: {
    fontSize: 12,
    color: C.textLight,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: C.card,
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
    color: C.text,
  },
  detailsModalBody: {
    marginBottom: spacing.md,
  },
  detailRow: {
    fontSize: 14,
    color: C.textMid,
    marginBottom: 8,
  },
  bold: {
    fontWeight: '700',
    color: C.text,
  },
  modalLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: C.textMid,
    marginBottom: spacing.xs,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: C.inputBorder,
    borderRadius: 8,
    padding: spacing.sm,
    fontSize: 14,
    color: C.text,
    backgroundColor: C.bg,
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
    backgroundColor: C.borderLight,
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: C.textMid,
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
    backgroundColor: C.card,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  tab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  activeTab: {
    borderBottomWidth: 2,
    borderBottomColor: C.primary,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.textMid,
  },
  activeTabText: {
    color: C.primary,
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
    backgroundColor: C.card,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    maxHeight: '80%',
  },
  filterLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: dark?'#1E293B':'#FFFFFF',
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
    backgroundColor: C.borderLight,
    borderWidth: 1,
    borderColor: C.border,
  },
  filterOptionActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  filterOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textMid,
  },
  filterOptionTextActive: {
    color: '#fff',
  },
  applyFilterBtn: {
    backgroundColor: C.primary,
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
};;
