import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
  Share,
} from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { spacing } from '../../../theme/spacing';
import { Icon } from '../../../components/Icon';
import apiClient from '../../../services/api';
import { exportCsvFile } from '../../../utils/csvExport';

// ─────────────────────────────────────────────────────────────────────────────
// Super Admin Announcement Manager — mirrors the website page
// (frontend/src/modules/super-admin/notifications/ManageAnnouncements.jsx).
// The website uses the shared Super Admin theme (`useTheme()`), i.e. the brand
// green accent (#008A60 light / #00D4AA dark) on a slate/green surface. All KPI
// colors, priority/status badges and layout mirror the web page.
// ─────────────────────────────────────────────────────────────────────────────

const ADMIN_DESIGNATIONS = [
  'KYC Operator',
  'PAN Checker',
  'Remark Operator',
  'QD Operator',
  'Final Status Operator',
  'Card Activation Operator',
  'Operational Head',
  'Administrative Operator',
  'Administrative Sales Executive',
  'Verification Officer',
  'Super Admin',
  'Backend',
];

const EMPLOYEE_DESIGNATIONS = [
  'Branch Head',
  'Senior Manager',
  'Manager',
  'Team Leader',
  'Telecaller',
];

/** PRESET_ADMIN_* → admin designation value (mirrors the website <select>) */
const ADMIN_PRESET_MAP: Record<string, string> = {
  PRESET_ADMIN_KYC: 'KYC Operator',
  PRESET_ADMIN_PAN: 'PAN Checker',
  PRESET_ADMIN_REMARK: 'Remark Operator',
  PRESET_ADMIN_QD: 'QD Operator',
  PRESET_ADMIN_FINAL: 'Final Status Operator',
  PRESET_ADMIN_CARD_ACTIVATION: 'Card Activation Operator',
  PRESET_ADMIN_OPS_HEAD: 'Operational Head',
  PRESET_ADMIN_ADMIN_OP: 'Administrative Operator',
  PRESET_ADMIN_SALES_EXEC: 'Administrative Sales Executive',
  PRESET_ADMIN_VERIFICATION: 'Verification Officer',
  PRESET_ADMIN_SUPER: 'Super Admin',
  PRESET_ADMIN_BACKEND: 'Backend',
};

/** Grouped Target Audience options (mirrors the website optgroup <select>) */
const AUDIENCE_GROUPS: { label: string | null; options: { value: string; label: string }[] }[] = [
  {
    label: null,
    options: [{ value: 'ALL_USERS', label: 'All System Users (Employees, Partners, Admins)' }],
  },
  {
    label: 'Admin Roles & Designations',
    options: [
      { value: 'ADMINS', label: 'All Admin Staff' },
      { value: 'ADMIN_DESIGNATION', label: 'Custom Admin Designations (Multi-Select)' },
      { value: 'PRESET_ADMIN_KYC', label: 'KYC Operator' },
      { value: 'PRESET_ADMIN_PAN', label: 'PAN Checker' },
      { value: 'PRESET_ADMIN_REMARK', label: 'Remark Operator' },
      { value: 'PRESET_ADMIN_QD', label: 'QD Operator' },
      { value: 'PRESET_ADMIN_FINAL', label: 'Final Status Operator' },
      { value: 'PRESET_ADMIN_CARD_ACTIVATION', label: 'Card Activation Operator' },
      { value: 'PRESET_ADMIN_OPS_HEAD', label: 'Operational Head' },
      { value: 'PRESET_ADMIN_ADMIN_OP', label: 'Administrative Operator' },
      { value: 'PRESET_ADMIN_SALES_EXEC', label: 'Administrative Sales Executive' },
      { value: 'PRESET_ADMIN_VERIFICATION', label: 'Verification Officer' },
      { value: 'PRESET_ADMIN_SUPER', label: 'Super Admin' },
      { value: 'PRESET_ADMIN_BACKEND', label: 'Backend Operator' },
    ],
  },
  {
    label: 'Employee Roles & Designations',
    options: [
      { value: 'EMPLOYEES', label: 'All Employees' },
      { value: 'EMPLOYEE_DESIGNATION', label: 'Custom Employee Designations (Multi-Select)' },
      { value: 'MANAGERS', label: 'Managers' },
      { value: 'TEAM_LEADERS', label: 'Team Leaders (TL)' },
      { value: 'TELECALLERS', label: 'Telecallers (TC)' },
    ],
  },
  {
    label: 'Partner Roles',
    options: [{ value: 'PARTNERS', label: 'DSA Partners' }],
  },
];

/** Website priority badge colors (getPriorityBadge) */
const PRIORITY_BADGE: Record<string, { bg: string; color: string; label: string }> = {
  URGENT: { bg: '#fee2e2', color: '#dc2626', label: 'Urgent' },
  HIGH: { bg: '#ffedd5', color: '#ea580c', label: 'High' },
  MEDIUM: { bg: '#e0f2fe', color: '#0284c7', label: 'Medium' },
  LOW: { bg: '#f3f4f6', color: '#4b5563', label: 'Low' },
};

/** Website status badge colors (getStatusBadge) */
const STATUS_BADGE: Record<string, { bg: string; color: string; label: string }> = {
  PUBLISHED: { bg: '#dcfce7', color: '#16a34a', label: 'Published' },
  SCHEDULED: { bg: '#fef3c7', color: '#d97706', label: 'Scheduled' },
  DRAFT: { bg: '#f1f5f9', color: '#64748b', label: 'Draft' },
  EXPIRED: { bg: '#fee2e2', color: '#991b1b', label: 'Expired' },
  CANCELLED: { bg: '#f1f5f9', color: '#94a3b8', label: 'Cancelled' },
};

/** Super Admin website palette — mirrors ThemeContext LIGHT/DARK + page tokens */
const getSAColors = (isDark: boolean) => ({
  bg: isDark ? '#0A0F0D' : '#F5F8F7',
  bgSecondary: isDark ? '#0D1411' : '#E8F7EF',
  card: isDark ? '#0F1A17' : '#FFFFFF',
  text: isDark ? '#F1F5F9' : '#101828',
  textMid: isDark ? '#CBD5E1' : '#475569',
  textLight: isDark ? '#94A3B8' : '#64748B',
  primary: isDark ? '#00D4AA' : '#008A60',
  primaryDark: isDark ? '#00B898' : '#007F5B',
  primarySoft: isDark ? 'rgba(0,212,170,0.15)' : '#DDF8EA',
  primaryBorder: isDark ? 'rgba(0,212,170,0.45)' : '#A5E6CE',
  border: isDark ? '#1E293B' : '#E3EBE8',
  borderLight: isDark ? '#334155' : '#F1F5F9',
  inputBg: isDark ? '#0F1A17' : '#FFFFFF',
  inputBorder: isDark ? '#334155' : '#CBD5E1',
  error: isDark ? '#F87171' : '#F04444',
  errorSoft: isDark ? 'rgba(248,113,113,0.15)' : '#FEF2F2',
  errorBorder: isDark ? 'rgba(248,113,113,0.45)' : '#FCA5A5',
  overlay: 'rgba(0,0,0,0.6)',
  // KPI icon tiles
  kpiBlue: isDark ? 'rgba(2,132,199,0.18)' : '#e0f2fe',
  kpiGreen: isDark ? 'rgba(22,163,74,0.18)' : '#dcfce7',
  kpiAmber: isDark ? 'rgba(217,119,6,0.18)' : '#fef3c7',
  kpiSlate: isDark ? '#334155' : '#f1f5f9',
  kpiPurple: isDark ? 'rgba(139,92,246,0.18)' : '#f3e8ff',
  // stat / accent icon colors
  icBlue: '#0284c7',
  icGreen: '#16a34a',
  icAmber: '#d97706',
  icSlate: '#64748b',
  icPurple: '#8b5cf6',
});

type SAColors = ReturnType<typeof getSAColors>;

const initialForm = () => ({
  title: '',
  short_description: '',
  message: '',
  audience_type: 'ALL_USERS',
  target_designations: [] as string[],
  priority: 'MEDIUM',
  delivery_channels: ['in-app'] as string[],
  schedule_option: 'now' as 'now' | 'schedule',
  scheduled_at: '',
  expiry_option: 'never' as 'never' | 'date',
  expires_at: '',
  banner_image: '',
  redirect_url: '',
  status: 'PUBLISHED',
});

export default function SuperAdminAnnouncementsScreen() {
  const { isDark } = useTheme();
  const C = useMemo(() => getSAColors(isDark), [isDark]);
  const styles = useMemo(() => createStyles(C), [C]);

  const [activeTab, setActiveTab] = useState<'announcements' | 'history' | 'broadcast'>('announcements');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);

  // Filters & search (website parity)
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterAudience, setFilterAudience] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [showFilterDrawer, setShowFilterDrawer] = useState(false);

  // Create / Edit form (website parity)
  const [formOpen, setFormOpen] = useState(false);
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState(initialForm());
  const [audiencePickerVisible, setAudiencePickerVisible] = useState(false);

  // 360° detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<any>(null);
  const [analyticsData, setAnalyticsData] = useState<any>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // Broadcast form
  const [broadcastForm, setBroadcastForm] = useState({
    target_role: 'all',
    title: '',
    message: '',
    priority: 'MEDIUM',
  });
  const [broadcasting, setBroadcasting] = useState(false);

  // History & audit logs
  const [historyData, setHistoryData] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [historyActionFilter, setHistoryActionFilter] = useState('all');
  const [selectedAuditLog, setSelectedAuditLog] = useState<any>(null);
  const [auditModalOpen, setAuditModalOpen] = useState(false);

  const loadAnnouncementsData = useCallback(async () => {
    setLoading(true);
    try {
      const [annRes, statsRes] = await Promise.all([
        apiClient.get('/superadmin/announcements', { params: { admin: 'true' } }),
        apiClient.get('/superadmin/announcements/stats'),
      ]);
      const ann = annRes.data?.data;
      setAnnouncements(Array.isArray(ann) ? ann : []);
      const st = statsRes.data?.data;
      if (st) setStats(st);
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || e?.message || 'Failed to load announcements');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadHistoryData = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await apiClient.get('/superadmin/announcements/history');
      const data = res.data?.data;
      setHistoryData(Array.isArray(data) ? data : []);
    } catch (e) {
      // keep existing list on error
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    loadAnnouncementsData();
  }, [loadAnnouncementsData]);

  useEffect(() => {
    if (activeTab === 'history') loadHistoryData();
  }, [activeTab, loadHistoryData]);

  const onRefresh = () => {
    setRefreshing(true);
    loadAnnouncementsData();
    if (activeTab === 'history') loadHistoryData();
  };

  const openCreateModal = () => {
    setFormMode('create');
    setEditingId(null);
    setFormData(initialForm());
    setFormOpen(true);
  };

  const openEditModal = (ann: any) => {
    setFormMode('edit');
    setEditingId(ann.id);
    let desigArr: string[] = [];
    if (Array.isArray(ann.target_designations)) {
      desigArr = ann.target_designations;
    } else if (typeof ann.target_designations === 'string') {
      try {
        desigArr = JSON.parse(ann.target_designations);
      } catch {
        desigArr = [];
      }
    }
    setFormData({
      title: ann.title || '',
      short_description: ann.short_description || '',
      message: ann.message || ann.description || '',
      audience_type: (ann.audience_type || ann.target_role || 'ALL_USERS').toUpperCase(),
      target_designations: desigArr,
      priority: (ann.priority || 'MEDIUM').toUpperCase(),
      delivery_channels: Array.isArray(ann.delivery_channels) ? ann.delivery_channels : ['in-app'],
      schedule_option: ann.status === 'SCHEDULED' ? 'schedule' : 'now',
      scheduled_at: ann.scheduled_at ? String(ann.scheduled_at).substring(0, 16) : '',
      expiry_option: ann.expires_at ? 'date' : 'never',
      expires_at: ann.expires_at ? String(ann.expires_at).substring(0, 16) : '',
      banner_image: ann.banner_image || '',
      redirect_url: ann.redirect_url || '',
      status: (ann.status || 'PUBLISHED').toUpperCase(),
    });
    setFormOpen(true);
  };

  const handleSaveAnnouncement = async (actionType: 'save' | 'draft' = 'save') => {
    if (!formData.title || !formData.message) {
      Alert.alert('Required', 'Please fill in the announcement title and message content.');
      return;
    }
    if (
      (formData.audience_type === 'ADMIN_DESIGNATION' || formData.audience_type === 'EMPLOYEE_DESIGNATION') &&
      (!formData.target_designations || formData.target_designations.length === 0)
    ) {
      Alert.alert('Required', 'Please select at least one target designation.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...formData,
        status: actionType === 'draft' ? 'DRAFT' : formData.schedule_option === 'schedule' ? 'SCHEDULED' : 'PUBLISHED',
        scheduled_at: formData.schedule_option === 'schedule' ? formData.scheduled_at : null,
        expires_at: formData.expiry_option === 'date' ? formData.expires_at : null,
      };
      if (formMode === 'create') {
        await apiClient.post('/superadmin/announcement', payload);
      } else {
        await apiClient.put(`/superadmin/announcement/${editingId}`, payload);
      }
      Alert.alert('Success', `Announcement ${formMode === 'create' ? 'created' : 'updated'} successfully!`);
      setFormOpen(false);
      loadAnnouncementsData();
    } catch (err: any) {
      Alert.alert('Failed', err?.response?.data?.message || err?.message || 'Failed to save announcement');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAnnouncement = (id: string, title: string) => {
    Alert.alert(
      'Delete Announcement',
      `Are you sure you want to delete "${title}" permanently?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiClient.delete(`/superadmin/announcement/${id}`);
              Alert.alert('Deleted', 'Announcement deleted successfully!');
              loadAnnouncementsData();
            } catch (err: any) {
              Alert.alert('Failed', err?.response?.data?.message || 'Failed to delete announcement');
            }
          },
        },
      ]
    );
  };

  const open360DetailView = async (ann: any) => {
    setSelectedAnnouncement(ann);
    setDetailOpen(true);
    setAnalyticsData(null);
    setLoadingAnalytics(true);
    try {
      const res = await apiClient.get(`/superadmin/announcement/${ann.id}/analytics`);
      setAnalyticsData(res.data?.data || null);
    } catch {
      setAnalyticsData(null);
    } finally {
      setLoadingAnalytics(false);
    }
  };

  const handleBroadcastSubmit = async () => {
    if (!broadcastForm.title || !broadcastForm.message) {
      Alert.alert('Required', 'Alert title and broadcast message are required.');
      return;
    }
    setBroadcasting(true);
    try {
      const res = await apiClient.post('/superadmin/notification/broadcast', broadcastForm);
      Alert.alert('Broadcast Sent', res.data?.message || 'Notification broadcasted successfully!');
      setBroadcastForm({ target_role: 'all', title: '', message: '', priority: 'MEDIUM' });
      loadAnnouncementsData();
    } catch (err: any) {
      Alert.alert('Failed', err?.response?.data?.message || 'Broadcast failed');
    } finally {
      setBroadcasting(false);
    }
  };

  // ── Derived / filtering (website parity) ──────────────────────────────────
  const filteredAnnouncements = useMemo(() => {
    return (Array.isArray(announcements) ? announcements : []).filter((ann) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        ann.title?.toLowerCase().includes(q) ||
        ann.announcement_id?.toLowerCase().includes(q) ||
        ann.short_description?.toLowerCase().includes(q) ||
        ann.audience_type?.toLowerCase().includes(q) ||
        ann.target_role?.toLowerCase().includes(q);
      const matchesStatus = filterStatus === 'all' || (ann.status || '').toLowerCase() === filterStatus.toLowerCase();
      const matchesAudience =
        filterAudience === 'all' ||
        (ann.audience_type || ann.target_role || '').toLowerCase().includes(filterAudience.toLowerCase());
      const matchesPriority = filterPriority === 'all' || (ann.priority || '').toLowerCase() === filterPriority.toLowerCase();
      return matchesSearch && matchesStatus && matchesAudience && matchesPriority;
    });
  }, [announcements, searchQuery, filterStatus, filterAudience, filterPriority]);

  const safeAnnouncements = Array.isArray(announcements) ? announcements : [];
  const totalCount = stats?.kpis?.total ?? safeAnnouncements.length;
  const publishedCount =
    stats?.kpis?.published ?? safeAnnouncements.filter((a) => (a?.status || '').toUpperCase() === 'PUBLISHED').length;
  const scheduledCount =
    stats?.kpis?.scheduled ?? safeAnnouncements.filter((a) => (a?.status || '').toUpperCase() === 'SCHEDULED').length;
  const draftCount =
    stats?.kpis?.drafts ?? safeAnnouncements.filter((a) => (a?.status || '').toUpperCase() === 'DRAFT').length;
  const totalReachSum =
    stats?.kpis?.total_reach ?? safeAnnouncements.reduce((sum, a) => sum + (parseInt(a?.reach) || 0), 0);

  const topPerformingAnn =
    stats?.top_performing && stats.top_performing.length > 0
      ? stats.top_performing[0]
      : [...safeAnnouncements].sort((a, b) => (b?.engagement_rate || 0) - (a?.engagement_rate || 0))[0];

  const exportReport = async () => {
    const header = 'Announcement ID,Title,Audience,Priority,Status,Reach,Views,Acknowledgements,Engagement Rate %,Published Date';
    const rows = filteredAnnouncements.map(
      (a) =>
        `"${a.announcement_id || a.id}","${String(a.title || '').replace(/"/g, '""')}","${a.audience_type || a.target_role || ''}","${a.priority || ''}","${a.status}",${a.reach || 0},${a.views || 0},${a.acknowledgements || 0},${a.engagement_rate || 0}%,"${a.published_at || a.created_at || ''}"`
    );
    try {
      await exportCsvFile(
        `GKP_Announcements_Report_${new Date().toISOString().slice(0, 10)}.csv`,
        [header, ...rows].join('\n'),
        'Export Announcements Report'
      );
    } catch (e: any) {
      Alert.alert('Export Failed', e?.message || 'Could not export report');
    }
  };

  const audienceLabel = (ann: any) => {
    const aud = (ann.audience_type || ann.target_role || 'ALL_USERS').toUpperCase();
    if (aud === 'ADMIN_DESIGNATION' || aud === 'EMPLOYEE_DESIGNATION') {
      let desigArr: string[] = [];
      if (Array.isArray(ann.target_designations)) desigArr = ann.target_designations;
      else if (typeof ann.target_designations === 'string') {
        try {
          desigArr = JSON.parse(ann.target_designations);
        } catch {
          desigArr = [];
        }
      }
      const prefix = aud === 'ADMIN_DESIGNATION' ? 'Admin' : 'Emp';
      return desigArr.length > 0 ? `${prefix}: ${desigArr.join(', ')}` : aud.replace('_', ' ');
    }
    return aud.replace('_', ' ');
  };

  /** Current audience select value (mirrors the website computed value) */
  const currentAudienceValue = () => {
    if (
      formData.audience_type === 'ADMIN_DESIGNATION' &&
      formData.target_designations?.length === 1
    ) {
      const entry = Object.entries(ADMIN_PRESET_MAP).find(([, v]) => v === formData.target_designations[0]);
      return entry ? entry[0] : 'ADMIN_DESIGNATION';
    }
    return formData.audience_type;
  };

  const audienceDisplayLabel = () => {
    const val = currentAudienceValue();
    for (const g of AUDIENCE_GROUPS) {
      const found = g.options.find((o) => o.value === val);
      if (found) return found.label;
    }
    return 'All System Users (Employees, Partners, Admins)';
  };

  const selectAudience = (value: string) => {
    setAudiencePickerVisible(false);
    if (value.startsWith('PRESET_ADMIN_')) {
      setFormData((f) => ({
        ...f,
        audience_type: 'ADMIN_DESIGNATION',
        target_designations: [ADMIN_PRESET_MAP[value]],
      }));
    } else {
      setFormData((f) => ({ ...f, audience_type: value, target_designations: [] }));
    }
  };

  const toggleDesignation = (desig: string) => {
    setFormData((f) => {
      const current = f.target_designations || [];
      const has = current.includes(desig);
      return { ...f, target_designations: has ? current.filter((d) => d !== desig) : [...current, desig] };
    });
  };

  const toggleChannel = (ch: string) => {
    setFormData((f) => {
      const current = f.delivery_channels || [];
      const has = current.includes(ch);
      return { ...f, delivery_channels: has ? current.filter((c) => c !== ch) : [...current, ch] };
    });
  };

  const priorityBadge = (pri?: string) => PRIORITY_BADGE[(pri || 'MEDIUM').toUpperCase()] || PRIORITY_BADGE.MEDIUM;
  const statusBadge = (st?: string) => STATUS_BADGE[(st || 'DRAFT').toUpperCase()] || STATUS_BADGE.DRAFT;

  const kpis = [
    { label: 'Total Announcements', val: totalCount, icon: 'megaphone', icColor: C.icBlue, bg: C.kpiBlue, filterKey: 'all' },
    { label: 'Published Live', val: publishedCount, icon: 'check-circle', icColor: C.icGreen, bg: C.kpiGreen, filterKey: 'published' },
    { label: 'Scheduled', val: scheduledCount, icon: 'clock', icColor: C.icAmber, bg: C.kpiAmber, filterKey: 'scheduled' },
    { label: 'Drafts', val: draftCount, icon: 'create', icColor: C.icSlate, bg: C.kpiSlate, filterKey: 'draft' },
    { label: 'Total Reach', val: (totalReachSum || 0).toLocaleString(), icon: 'people', icColor: C.icPurple, bg: C.kpiPurple, filterKey: 'all' },
  ];

  const filteredHistory = useMemo(() => {
    return (Array.isArray(historyData) ? historyData : []).filter((log) => {
      const q = historySearchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        log.action?.toLowerCase().includes(q) ||
        log.announcement_title?.toLowerCase().includes(q) ||
        log.announcement_code?.toLowerCase().includes(q) ||
        log.performed_by_name?.toLowerCase().includes(q);
      const matchesAction =
        historyActionFilter === 'all' || (log.action || '').toLowerCase().includes(historyActionFilter.toLowerCase());
      return matchesSearch && matchesAction;
    });
  }, [historyData, historySearchQuery, historyActionFilter]);

  const historyBadge = (action?: string) => {
    const act = (action || '').toLowerCase();
    if (act.includes('created') || act.includes('published')) return { bg: '#dcfce7', color: '#16a34a' };
    if (act.includes('deleted')) return { bg: '#fee2e2', color: '#dc2626' };
    if (act.includes('broadcast')) return { bg: '#f3e8ff', color: '#8b5cf6' };
    return { bg: '#e0f2fe', color: '#0284c7' };
  };

  return (
    <View style={styles.container}>
      {/* HEADER */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={C.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Announcements</Text>
      </View>

      <View style={styles.headerActions}>
        <TouchableOpacity style={styles.outlineBtn} onPress={loadAnnouncementsData}>
          <Icon name="refresh" size={15} color={C.primary} />
          <Text style={styles.outlineBtnText}>Refresh</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.outlineBtn, showFilterDrawer && { backgroundColor: C.primarySoft, borderColor: C.primaryBorder }]}
          onPress={() => setShowFilterDrawer((v) => !v)}
        >
          <Icon name="options" size={15} color={C.primary} />
          <Text style={styles.outlineBtnText}>{showFilterDrawer ? 'Filters (Active)' : 'Filters'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.primaryBtn} onPress={openCreateModal}>
          <Icon name="plus" size={15} color="#fff" />
          <Text style={styles.primaryBtnText}>New Announcement</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.primary} />}
      >
        {/* FILTER DRAWER */}
        {showFilterDrawer && (
          <View style={styles.filterDrawer}>
            <Text style={styles.filterLabel}>Status</Text>
            <View style={styles.chipWrap}>
              {['all', 'published', 'scheduled', 'draft', 'expired'].map((s) => (
                <TouchableOpacity
                  key={s}
                  style={[styles.chip, filterStatus === s && styles.chipActive]}
                  onPress={() => setFilterStatus(s)}
                >
                  <Text style={[styles.chipText, filterStatus === s && styles.chipTextActive]}>
                    {s === 'all' ? 'All Statuses' : s.charAt(0).toUpperCase() + s.slice(1)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.filterLabel}>Target Audience</Text>
            <View style={styles.chipWrap}>
              {['all', 'all_users', 'employees', 'partners', 'telecallers', 'managers'].map((a) => (
                <TouchableOpacity
                  key={a}
                  style={[styles.chip, filterAudience === a && styles.chipActive]}
                  onPress={() => setFilterAudience(a)}
                >
                  <Text style={[styles.chipText, filterAudience === a && styles.chipTextActive]}>
                    {a === 'all' ? 'All Audiences' : a.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.filterLabel}>Priority</Text>
            <View style={styles.chipWrap}>
              {['all', 'urgent', 'high', 'medium', 'low'].map((p) => (
                <TouchableOpacity
                  key={p}
                  style={[styles.chip, filterPriority === p && styles.chipActive]}
                  onPress={() => setFilterPriority(p)}
                >
                  <Text style={[styles.chipText, filterPriority === p && styles.chipTextActive]}>
                    {p === 'all' ? 'All Priorities' : p.charAt(0).toUpperCase() + p.slice(1)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={[styles.outlineBtn, { width: '100%', justifyContent: 'center', marginTop: 6 }]}
              onPress={() => {
                setFilterStatus('all');
                setFilterAudience('all');
                setFilterPriority('all');
                setSearchQuery('');
              }}
            >
              <Text style={styles.outlineBtnText}>Reset Filters</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* KPI CARDS */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.kpiRow}>
          {kpis.map((kpi, idx) => (
            <TouchableOpacity
              key={idx}
              style={[styles.kpiCard, filterStatus === kpi.filterKey && { borderColor: C.primary, borderWidth: 2 }]}
              onPress={() => {
                setFilterStatus(kpi.filterKey);
                setActiveTab('announcements');
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.kpiLabel}>{kpi.label}</Text>
                <Text style={styles.kpiValue}>{loading ? '...' : kpi.val}</Text>
              </View>
              <View style={[styles.kpiIconTile, { backgroundColor: kpi.bg }]}>
                <Icon name={kpi.icon as any} size={22} color={kpi.icColor} />
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* NAVIGATION TABS */}
        <View style={styles.tabsRow}>
          {(
            [
              { id: 'announcements', label: 'Announcements', icon: 'megaphone' },
              { id: 'history', label: 'History & Audit Logs', icon: 'clock' },
              { id: 'broadcast', label: 'Direct Broadcast Alert', icon: 'send' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                onPress={() => setActiveTab(tab.id as any)}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
              >
                <Icon name={tab.icon as any} size={15} color={active ? C.primary : C.textLight} />
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* TAB 1: ANNOUNCEMENTS */}
        {activeTab === 'announcements' && (
          <View style={{ paddingHorizontal: spacing.md }}>
            {/* Search + Export */}
            <View style={styles.searchRow}>
              <View style={styles.searchBox}>
                <Icon name="search" size={17} color={C.textLight} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search title, ID, target audience..."
                  placeholderTextColor={C.textLight}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                />
              </View>
              <TouchableOpacity style={styles.outlineBtn} onPress={exportReport}>
                <Icon name="download" size={15} color={C.primary} />
                <Text style={styles.outlineBtnText}>Export CSV</Text>
              </TouchableOpacity>
            </View>

            {loading ? (
              <View style={styles.centered}>
                <ActivityIndicator size="large" color={C.primary} />
                <Text style={styles.loadingText}>Loading dynamic announcements from database...</Text>
              </View>
            ) : filteredAnnouncements.length === 0 ? (
              <View style={styles.centered}>
                <Icon name="megaphone" size={44} color={C.textLight} />
                <Text style={styles.emptyText}>No announcements found matching the current search & filters.</Text>
              </View>
            ) : (
              filteredAnnouncements.map((ann) => {
                const pb = priorityBadge(ann.priority);
                const sb = statusBadge(ann.status);
                return (
                  <View key={ann.id} style={styles.annCard}>
                    <View style={styles.annCardTop}>
                      <Text style={styles.annCode}>{ann.announcement_id || 'ANN-SPEC'}</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <View style={[styles.badge, { backgroundColor: pb.bg }]}>
                          <Text style={[styles.badgeText, { color: pb.color }]}>{pb.label}</Text>
                        </View>
                        <View style={[styles.badge, { backgroundColor: sb.bg }]}>
                          <Text style={[styles.badgeText, { color: sb.color }]}>{sb.label}</Text>
                        </View>
                      </View>
                    </View>

                    <Text style={styles.annTitle}>{ann.title}</Text>
                    <Text style={styles.annMsg} numberOfLines={2}>
                      {ann.short_description || ann.message || ann.description}
                    </Text>

                    <View style={styles.annMetaRow}>
                      <View style={styles.audienceTag}>
                        <Text style={styles.audienceTagText} numberOfLines={1}>
                          {audienceLabel(ann)}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.reachText}>{(parseInt(ann.reach) || 0).toLocaleString()} users</Text>
                        {parseFloat(ann.engagement_rate) > 0 && (
                          <Text style={styles.engageText}>{ann.engagement_rate}% engagement</Text>
                        )}
                      </View>
                    </View>

                    <View style={styles.annActions}>
                      <TouchableOpacity style={styles.viewBtn} onPress={() => open360DetailView(ann)}>
                        <Icon name="eye" size={14} color={C.primary} />
                        <Text style={styles.viewBtnText}>View</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.iconBtn} onPress={() => openEditModal(ann)}>
                        <Icon name="edit-2" size={15} color={C.text} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.iconBtn, { backgroundColor: C.errorSoft, borderColor: C.errorBorder }]}
                        onPress={() => handleDeleteAnnouncement(ann.id, ann.title)}
                      >
                        <Icon name="trash" size={15} color={C.error} />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}

            {/* QUICK ACTIONS */}
            <View style={styles.panelCard}>
              <Text style={styles.panelTitle}>Quick Actions</Text>
              <TouchableOpacity style={styles.primaryBtnFull} onPress={openCreateModal}>
                <Icon name="megaphone" size={15} color="#fff" />
                <Text style={styles.primaryBtnText}>Create New Announcement</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.outlineBtnFull} onPress={() => setFilterStatus('scheduled')}>
                <Icon name="clock" size={15} color={C.primary} />
                <Text style={styles.outlineBtnText}>View Scheduled ({scheduledCount})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.outlineBtnFull} onPress={() => setFilterStatus('draft')}>
                <Icon name="create" size={15} color={C.primary} />
                <Text style={styles.outlineBtnText}>View Drafts ({draftCount})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.outlineBtnFull} onPress={() => setActiveTab('history')}>
                <Icon name="clock" size={15} color={C.primary} />
                <Text style={styles.outlineBtnText}>View History & Audit Logs</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.outlineBtnFull} onPress={() => setActiveTab('broadcast')}>
                <Icon name="send" size={15} color={C.primary} />
                <Text style={styles.outlineBtnText}>Direct Broadcast Alert</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.outlineBtnFull} onPress={exportReport}>
                <Icon name="download" size={15} color={C.primary} />
                <Text style={styles.outlineBtnText}>Export Full Report</Text>
              </TouchableOpacity>
            </View>

            {/* TOP PERFORMING HIGHLIGHT */}
            {topPerformingAnn && (
              <View style={[styles.panelCard, { backgroundColor: C.primarySoft, borderColor: C.primaryBorder }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Icon name="check-circle" size={13} color={C.primary} />
                  <Text style={styles.topLabel}>Top Performing Broadcast</Text>
                </View>
                <Text style={styles.topTitle}>{topPerformingAnn.title}</Text>
                <Text style={styles.topDesc}>
                  Reached <Text style={styles.topStrong}>{(parseInt(topPerformingAnn.reach) || 0).toLocaleString()}</Text> users with{' '}
                  <Text style={styles.topStrong}>{topPerformingAnn.engagement_rate || 0}%</Text> engagement.
                </Text>
                <TouchableOpacity style={styles.outlineBtnFull} onPress={() => open360DetailView(topPerformingAnn)}>
                  <Text style={styles.outlineBtnText}>View 360° Report</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* TAB 2: HISTORY & AUDIT LOGS */}
        {activeTab === 'history' && (
          <View style={{ paddingHorizontal: spacing.md }}>
            <View style={styles.panelCard}>
              <Text style={styles.panelTitle}>Announcement Audit History</Text>
              <Text style={styles.panelSub}>
                Real-time audit trail of announcement creations, updates, broadcasts & deletions
              </Text>

              <View style={styles.searchBox}>
                <Icon name="search" size={17} color={C.textLight} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search action, title, ID, operator..."
                  placeholderTextColor={C.textLight}
                  value={historySearchQuery}
                  onChangeText={setHistorySearchQuery}
                />
              </View>

              <View style={styles.chipWrap}>
                {['all', 'created', 'published', 'updated', 'deleted', 'broadcast'].map((a) => (
                  <TouchableOpacity
                    key={a}
                    style={[styles.chip, historyActionFilter === a && styles.chipActive]}
                    onPress={() => setHistoryActionFilter(a)}
                  >
                    <Text style={[styles.chipText, historyActionFilter === a && styles.chipTextActive]}>
                      {a === 'all' ? 'All Action Types' : a.charAt(0).toUpperCase() + a.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity style={[styles.outlineBtn, { alignSelf: 'flex-start', marginTop: 4 }]} onPress={loadHistoryData}>
                <Icon name="refresh" size={14} color={C.primary} />
                <Text style={styles.outlineBtnText}>Refresh History</Text>
              </TouchableOpacity>
            </View>

            {loadingHistory ? (
              <View style={styles.centered}>
                <ActivityIndicator size="large" color={C.primary} />
                <Text style={styles.loadingText}>Loading announcement audit history...</Text>
              </View>
            ) : filteredHistory.length === 0 ? (
              <View style={styles.centered}>
                <Text style={styles.emptyText}>No announcement history records found.</Text>
              </View>
            ) : (
              filteredHistory.map((log) => {
                const hb = historyBadge(log.action);
                return (
                  <View key={log.id} style={styles.annCard}>
                    <Text style={styles.dateText}>
                      {log.created_at ? new Date(log.created_at).toLocaleString() : ''}
                    </Text>
                    <Text style={styles.annCode}>{log.announcement_code || 'ANN-EVENT'}</Text>
                    <Text style={styles.annTitle}>{log.announcement_title}</Text>
                    <View style={styles.annMetaRow}>
                      <View style={[styles.badge, { backgroundColor: hb.bg }]}>
                        <Text style={[styles.badgeText, { color: hb.color }]}>{log.action}</Text>
                      </View>
                      <Text style={styles.performedText}>{log.performed_by_name || 'Super Admin'}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.viewBtn}
                      onPress={() => {
                        setSelectedAuditLog(log);
                        setAuditModalOpen(true);
                      }}
                    >
                      <Icon name="eye" size={14} color={C.primary} />
                      <Text style={styles.viewBtnText}>View Log</Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* TAB 3: DIRECT BROADCAST ALERT */}
        {activeTab === 'broadcast' && (
          <View style={{ paddingHorizontal: spacing.md }}>
            <View style={styles.panelCard}>
              <Text style={styles.panelTitle}>Send Direct Broadcast Alert</Text>
              <Text style={styles.panelSub}>
                Instantly dispatch an emergency system notification to specific user roles or targeted partner codes.
              </Text>

              <Text style={styles.filterLabel}>Target Role</Text>
              <View style={styles.chipWrap}>
                {[
                  ['all', 'All System Users'],
                  ['partner', 'Partners only'],
                  ['employee', 'Employees only'],
                  ['admin', 'Admins only'],
                ].map(([val, label]) => (
                  <TouchableOpacity
                    key={val}
                    style={[styles.chip, broadcastForm.target_role === val && styles.chipActive]}
                    onPress={() => setBroadcastForm({ ...broadcastForm, target_role: val })}
                  >
                    <Text style={[styles.chipText, broadcastForm.target_role === val && styles.chipTextActive]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.filterLabel}>Priority Level</Text>
              <View style={styles.chipWrap}>
                {[
                  ['MEDIUM', 'Medium Priority'],
                  ['HIGH', 'High Alert'],
                  ['URGENT', 'Urgent Emergency'],
                ].map(([val, label]) => (
                  <TouchableOpacity
                    key={val}
                    style={[styles.chip, broadcastForm.priority === val && styles.chipActive]}
                    onPress={() => setBroadcastForm({ ...broadcastForm, priority: val })}
                  >
                    <Text style={[styles.chipText, broadcastForm.priority === val && styles.chipTextActive]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.filterLabel}>Alert Title / Subject *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Core Banking Maintenance tonight at 11 PM"
                placeholderTextColor={C.textLight}
                value={broadcastForm.title}
                onChangeText={(t) => setBroadcastForm({ ...broadcastForm, title: t })}
              />

              <Text style={styles.filterLabel}>Broadcast Message Content *</Text>
              <TextInput
                style={[styles.input, { height: 100, textAlignVertical: 'top' }]}
                placeholder="Specify precise action items or alert instructions..."
                placeholderTextColor={C.textLight}
                value={broadcastForm.message}
                onChangeText={(t) => setBroadcastForm({ ...broadcastForm, message: t })}
                multiline
              />

              <TouchableOpacity
                style={[styles.primaryBtnFull, { marginTop: 16 }]}
                onPress={handleBroadcastSubmit}
                disabled={broadcasting}
              >
                {broadcasting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>Send Broadcast Now</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      {/* MODAL 1: CREATE / EDIT ANNOUNCEMENT */}
      <Modal visible={formOpen} transparent animationType="fade" onRequestClose={() => setFormOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {formMode === 'create' ? 'Create New Announcement' : 'Edit Announcement'}
              </Text>
              <TouchableOpacity style={styles.closeCircle} onPress={() => setFormOpen(false)}>
                <Icon name="x" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
              <Text style={styles.inputLabel}>Announcement Title *</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. New Incentive Structure September 2026"
                placeholderTextColor={C.textLight}
                value={formData.title}
                onChangeText={(t) => setFormData({ ...formData, title: t })}
              />

              <Text style={styles.inputLabel}>Short Description (Summary preview for notification cards)</Text>
              <TextInput
                style={styles.input}
                placeholder="Brief 1-line summary..."
                placeholderTextColor={C.textLight}
                value={formData.short_description}
                onChangeText={(t) => setFormData({ ...formData, short_description: t })}
              />

              <Text style={styles.inputLabel}>Full Message Content *</Text>
              <TextInput
                style={[styles.input, { height: 90, textAlignVertical: 'top' }]}
                placeholder="Detailed announcement content, guidelines, links..."
                placeholderTextColor={C.textLight}
                value={formData.message}
                onChangeText={(t) => setFormData({ ...formData, message: t })}
                multiline
              />

              <Text style={styles.inputLabel}>Target Audience *</Text>
              <TouchableOpacity style={styles.selectBtn} onPress={() => setAudiencePickerVisible(true)}>
                <Text style={styles.selectBtnText} numberOfLines={1}>
                  {audienceDisplayLabel()}
                </Text>
                <Icon name="chevron-down" size={16} color={C.textLight} />
              </TouchableOpacity>

              <Text style={styles.inputLabel}>Priority Level *</Text>
              <View style={styles.chipWrap}>
                {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[styles.chip, formData.priority === p && styles.chipActive]}
                    onPress={() => setFormData({ ...formData, priority: p })}
                  >
                    <Text style={[styles.chipText, formData.priority === p && styles.chipTextActive]}>{p}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* ADMIN DESIGNATIONS MULTI-SELECT */}
              {formData.audience_type === 'ADMIN_DESIGNATION' && (
                <View style={styles.desigBox}>
                  <View style={styles.desigHeader}>
                    <Text style={styles.desigTitle}>
                      Target Admin Designations ({formData.target_designations?.length || 0} selected) *
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                      <TouchableOpacity
                        onPress={() => setFormData({ ...formData, target_designations: [...ADMIN_DESIGNATIONS] })}
                      >
                        <Text style={styles.desigAction}>Select All</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setFormData({ ...formData, target_designations: [] })}>
                        <Text style={[styles.desigAction, { color: C.textLight }]}>Clear All</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  {ADMIN_DESIGNATIONS.map((desig) => {
                    const checked = (formData.target_designations || []).includes(desig);
                    return (
                      <TouchableOpacity key={desig} style={[styles.checkRow, checked && styles.checkRowActive]} onPress={() => toggleDesignation(desig)}>
                        <View style={[styles.checkbox, checked && styles.checkboxActive]}>
                          {checked && <Icon name="check" size={12} color="#fff" />}
                        </View>
                        <Text style={styles.checkLabel}>{desig}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* EMPLOYEE DESIGNATIONS MULTI-SELECT */}
              {formData.audience_type === 'EMPLOYEE_DESIGNATION' && (
                <View style={styles.desigBox}>
                  <Text style={styles.desigTitle}>Select Target Employee Designations *</Text>
                  {EMPLOYEE_DESIGNATIONS.map((desig) => {
                    const checked = (formData.target_designations || []).includes(desig);
                    return (
                      <TouchableOpacity key={desig} style={[styles.checkRow, checked && styles.checkRowActive]} onPress={() => toggleDesignation(desig)}>
                        <View style={[styles.checkbox, checked && styles.checkboxActive]}>
                          {checked && <Icon name="check" size={12} color="#fff" />}
                        </View>
                        <Text style={styles.checkLabel}>{desig}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* DELIVERY CHANNELS */}
              <Text style={styles.inputLabel}>Delivery Channels</Text>
              <View style={styles.chipWrap}>
                {['in-app', 'email', 'sms'].map((ch) => {
                  const checked = formData.delivery_channels.includes(ch);
                  return (
                    <TouchableOpacity key={ch} style={[styles.chip, checked && styles.chipActive]} onPress={() => toggleChannel(ch)}>
                      <Text style={[styles.chipText, checked && styles.chipTextActive]}>
                        {ch === 'in-app' ? 'In-App Notification' : ch.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* SCHEDULE */}
              <Text style={styles.inputLabel}>Publish Timing</Text>
              <View style={styles.chipWrap}>
                <TouchableOpacity
                  style={[styles.chip, formData.schedule_option === 'now' && styles.chipActive]}
                  onPress={() => setFormData({ ...formData, schedule_option: 'now' })}
                >
                  <Text style={[styles.chipText, formData.schedule_option === 'now' && styles.chipTextActive]}>
                    Publish Immediately Live
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.chip, formData.schedule_option === 'schedule' && styles.chipActive]}
                  onPress={() => setFormData({ ...formData, schedule_option: 'schedule' })}
                >
                  <Text style={[styles.chipText, formData.schedule_option === 'schedule' && styles.chipTextActive]}>
                    Schedule for Later
                  </Text>
                </TouchableOpacity>
              </View>
              {formData.schedule_option === 'schedule' && (
                <TextInput
                  style={styles.input}
                  placeholder="YYYY-MM-DD HH:mm"
                  placeholderTextColor={C.textLight}
                  value={formData.scheduled_at}
                  onChangeText={(t) => setFormData({ ...formData, scheduled_at: t })}
                />
              )}

              {/* EXPIRY */}
              <Text style={styles.inputLabel}>Announcement Expiry</Text>
              <View style={styles.chipWrap}>
                <TouchableOpacity
                  style={[styles.chip, formData.expiry_option === 'never' && styles.chipActive]}
                  onPress={() => setFormData({ ...formData, expiry_option: 'never' })}
                >
                  <Text style={[styles.chipText, formData.expiry_option === 'never' && styles.chipTextActive]}>
                    Never Expires
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.chip, formData.expiry_option === 'date' && styles.chipActive]}
                  onPress={() => setFormData({ ...formData, expiry_option: 'date' })}
                >
                  <Text style={[styles.chipText, formData.expiry_option === 'date' && styles.chipTextActive]}>
                    Set Expiry Date & Time
                  </Text>
                </TouchableOpacity>
              </View>
              {formData.expiry_option === 'date' && (
                <TextInput
                  style={styles.input}
                  placeholder="YYYY-MM-DD HH:mm"
                  placeholderTextColor={C.textLight}
                  value={formData.expires_at}
                  onChangeText={(t) => setFormData({ ...formData, expires_at: t })}
                />
              )}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setFormOpen(false)} disabled={saving}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalOutlineBtn]}
                onPress={() => handleSaveAnnouncement('draft')}
                disabled={saving}
              >
                <Text style={styles.outlineBtnText}>Save Draft</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirmBtn}
                onPress={() => handleSaveAnnouncement('save')}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {formData.schedule_option === 'schedule' ? 'Schedule Broadcast' : 'Publish Live Now'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* AUDIENCE PICKER */}
      <Modal visible={audiencePickerVisible} transparent animationType="fade" onRequestClose={() => setAudiencePickerVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '80%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Target Audience</Text>
              <TouchableOpacity style={styles.closeCircle} onPress={() => setAudiencePickerVisible(false)}>
                <Icon name="x" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {AUDIENCE_GROUPS.map((group, gi) => (
                <View key={gi}>
                  {group.label && <Text style={styles.groupLabel}>{group.label}</Text>}
                  {group.options.map((o) => {
                    const selected = currentAudienceValue() === o.value;
                    return (
                      <TouchableOpacity key={o.value} style={[styles.optionRow, selected && styles.optionRowActive]} onPress={() => selectAudience(o.value)}>
                        <Text style={[styles.optionText, selected && { color: C.primary, fontWeight: '800' }]}>{o.label}</Text>
                        {selected && <Icon name="check" size={16} color={C.primary} />}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: 360° DETAILS & ENGAGEMENT REPORT */}
      <Modal visible={detailOpen} transparent animationType="fade" onRequestClose={() => setDetailOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Announcement 360° Report</Text>
              <TouchableOpacity style={styles.closeCircle} onPress={() => setDetailOpen(false)}>
                <Icon name="x" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                <Text style={styles.annCode}>{selectedAnnouncement?.announcement_id || 'ANN-SPEC'}</Text>
                {selectedAnnouncement && (
                  <>
                    <View style={[styles.badge, { backgroundColor: statusBadge(selectedAnnouncement.status).bg }]}>
                      <Text style={[styles.badgeText, { color: statusBadge(selectedAnnouncement.status).color }]}>
                        {statusBadge(selectedAnnouncement.status).label}
                      </Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: priorityBadge(selectedAnnouncement.priority).bg }]}>
                      <Text style={[styles.badgeText, { color: priorityBadge(selectedAnnouncement.priority).color }]}>
                        {priorityBadge(selectedAnnouncement.priority).label}
                      </Text>
                    </View>
                  </>
                )}
              </View>

              <Text style={styles.detailTitle}>{selectedAnnouncement?.title}</Text>
              <View style={styles.detailMessageBox}>
                <Text style={styles.detailMessageText}>
                  {selectedAnnouncement?.message || selectedAnnouncement?.description}
                </Text>
              </View>

              <Text style={styles.detailSection}>Performance & Reach</Text>
              <View style={styles.metricsGrid}>
                {[
                  ['Targeted', analyticsData?.performance?.total_targeted ?? selectedAnnouncement?.reach ?? 0, C.text],
                  ['Viewed', analyticsData?.performance?.viewed ?? selectedAnnouncement?.views ?? 0, C.icBlue],
                  ['Acknowledged', analyticsData?.performance?.acknowledged ?? selectedAnnouncement?.acknowledgements ?? 0, C.icGreen],
                  ['Engagement', `${analyticsData?.performance?.engagement_rate ?? selectedAnnouncement?.engagement_rate ?? 0}%`, C.icPurple],
                ].map(([label, val, color], i) => (
                  <View key={i} style={styles.metricTile}>
                    <Text style={styles.metricLabel}>{label as string}</Text>
                    <Text style={[styles.metricValue, { color: color as string }]}>
                      {typeof val === 'number' ? val.toLocaleString() : (val as string)}
                    </Text>
                  </View>
                ))}
              </View>

              <Text style={styles.detailSection}>Broadcast Audit Timeline</Text>
              {loadingAnalytics ? (
                <ActivityIndicator size="small" color={C.primary} style={{ marginVertical: 12 }} />
              ) : (analyticsData?.audit_timeline || []).length === 0 ? (
                <Text style={styles.emptyTimeline}>No timeline records available.</Text>
              ) : (
                <View style={styles.timeline}>
                  {(analyticsData?.audit_timeline || []).map((step: any, idx: number) => (
                    <View key={idx} style={styles.timelineItem}>
                      <View style={styles.timelineDot} />
                      <Text style={styles.timelineAction}>{step.action}</Text>
                      <Text style={styles.timelineMeta}>
                        Performed by {step.performed_by_name || 'Super Admin'} at{' '}
                        {new Date(step.created_at || Date.now()).toLocaleString()}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
            <TouchableOpacity style={[styles.primaryBtnFull, { marginTop: 16 }]} onPress={() => setDetailOpen(false)}>
              <Text style={styles.primaryBtnText}>Close 360° Report</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: AUDIT LOG DETAILS */}
      <Modal visible={auditModalOpen} transparent animationType="fade" onRequestClose={() => setAuditModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Audit Log Record Details</Text>
              <TouchableOpacity style={styles.closeCircle} onPress={() => setAuditModalOpen(false)}>
                <Icon name="x" size={20} color={C.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
              <View style={styles.auditGrid}>
                <Text style={styles.auditItem}>
                  <Text style={styles.auditKey}>Action: </Text>
                  {selectedAuditLog?.action}
                </Text>
                <Text style={styles.auditItem}>
                  <Text style={styles.auditKey}>Performed By: </Text>
                  {selectedAuditLog?.performed_by_name}
                </Text>
                <Text style={styles.auditItem}>
                  <Text style={styles.auditKey}>Code: </Text>
                  {selectedAuditLog?.announcement_code}
                </Text>
                <Text style={styles.auditItem}>
                  <Text style={styles.auditKey}>Timestamp: </Text>
                  {selectedAuditLog?.created_at ? new Date(selectedAuditLog.created_at).toLocaleString() : ''}
                </Text>
              </View>

              <Text style={styles.detailSection}>Announcement Title</Text>
              <Text style={styles.auditTitle}>{selectedAuditLog?.announcement_title}</Text>

              {selectedAuditLog?.new_value && Object.keys(selectedAuditLog.new_value).length > 0 && (
                <>
                  <Text style={styles.detailSection}>Event Payload & Logged Data</Text>
                  <View style={styles.codeBlock}>
                    <Text style={styles.codeText}>{JSON.stringify(selectedAuditLog.new_value, null, 2)}</Text>
                  </View>
                </>
              )}
            </ScrollView>
            <TouchableOpacity style={[styles.primaryBtnFull, { marginTop: 16 }]} onPress={() => setAuditModalOpen(false)}>
              <Text style={styles.primaryBtnText}>Close Log</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (C: SAColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xl,
      paddingBottom: 4,
    },
    backBtn: { marginRight: spacing.sm, padding: 4 },
    headerTitle: { fontSize: 22, fontWeight: '800', color: C.text, flex: 1 },
    headerActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      paddingHorizontal: spacing.md,
      paddingTop: 8,
      paddingBottom: 4,
    },
    scroll: { flex: 1 },

    outlineBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    outlineBtnText: { fontSize: 12.5, fontWeight: '700', color: C.primary },
    outlineBtnFull: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: C.primary,
    },
    primaryBtnFull: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 10,
      backgroundColor: C.primary,
    },
    primaryBtnText: { fontSize: 13, fontWeight: '800', color: '#fff' },

    filterDrawer: {
      marginHorizontal: spacing.md,
      marginTop: 8,
      marginBottom: 4,
      padding: 16,
      borderRadius: 14,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.primaryBorder,
      gap: 6,
    },
    filterLabel: { fontSize: 12, fontWeight: '700', color: C.textMid, marginTop: 8, marginBottom: 2 },

    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    chipActive: { backgroundColor: C.primary, borderColor: C.primary },
    chipText: { fontSize: 11.5, fontWeight: '700', color: C.textMid },
    chipTextActive: { color: '#fff' },

    kpiRow: { paddingHorizontal: spacing.md, paddingVertical: 12, gap: 12 },
    kpiCard: {
      width: 176,
      flexDirection: 'row',
      alignItems: 'center',
      padding: 14,
      borderRadius: 12,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
    },
    kpiLabel: { fontSize: 11.5, fontWeight: '600', color: C.textLight },
    kpiValue: { fontSize: 22, fontWeight: '800', color: C.text, marginTop: 4 },
    kpiIconTile: {
      width: 42,
      height: 42,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: 8,
    },

    tabsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 14,
      paddingHorizontal: spacing.md,
      paddingBottom: 10,
      borderBottomWidth: 1,
      borderBottomColor: C.border,
      marginBottom: 14,
    },
    tabBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, borderBottomWidth: 3, borderBottomColor: 'transparent' },
    tabBtnActive: { borderBottomColor: C.primary },
    tabText: { fontSize: 13, fontWeight: '600', color: C.textLight },
    tabTextActive: { color: C.primary, fontWeight: '800' },

    searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 },
    searchBox: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      height: 42,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.inputBorder,
      backgroundColor: C.inputBg,
      marginBottom: 8,
    },
    searchInput: { flex: 1, fontSize: 13, color: C.text, paddingVertical: 0 },

    centered: { alignItems: 'center', justifyContent: 'center', paddingVertical: 48, gap: 10 },
    loadingText: { fontSize: 13, color: C.textLight, textAlign: 'center' },
    emptyText: { fontSize: 13, color: C.textLight, textAlign: 'center', paddingHorizontal: 20 },

    annCard: {
      padding: 16,
      borderRadius: 12,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      marginBottom: 12,
    },
    annCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    annCode: { fontSize: 10, fontWeight: '800', color: C.primary, textTransform: 'uppercase', letterSpacing: 0.5 },
    annTitle: { fontSize: 14.5, fontWeight: '700', color: C.text, marginTop: 4 },
    annMsg: { fontSize: 12.5, color: C.textLight, marginTop: 4, lineHeight: 18 },
    annMetaRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 12,
      gap: 8,
    },
    audienceTag: {
      flex: 1,
      backgroundColor: C.bgSecondary,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
    },
    audienceTagText: { fontSize: 11, fontWeight: '700', color: C.text },
    reachText: { fontSize: 12.5, fontWeight: '700', color: C.text },
    engageText: { fontSize: 11, fontWeight: '700', color: C.icGreen, marginTop: 2 },
    annActions: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 12,
      justifyContent: 'flex-end',
      borderTopWidth: 1,
      borderTopColor: C.borderLight,
      paddingTop: 12,
    },
    viewBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bgSecondary,
    },
    viewBtnText: { fontSize: 12, fontWeight: '700', color: C.primary },
    iconBtn: {
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.bgSecondary,
    },

    badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 12 },
    badgeText: { fontSize: 10.5, fontWeight: '800' },

    panelCard: {
      padding: 18,
      borderRadius: 14,
      backgroundColor: C.card,
      borderWidth: 1,
      borderColor: C.border,
      marginTop: 6,
      marginBottom: 12,
      gap: 10,
    },
    panelTitle: { fontSize: 15, fontWeight: '800', color: C.text, marginBottom: 4 },
    panelSub: { fontSize: 12, color: C.textLight, marginTop: -4, marginBottom: 4, lineHeight: 17 },
    topLabel: { fontSize: 11, fontWeight: '800', color: C.primary, textTransform: 'uppercase' },
    topTitle: { fontSize: 14.5, fontWeight: '800', color: C.text },
    topDesc: { fontSize: 12, color: C.textLight, lineHeight: 17 },
    topStrong: { fontWeight: '800', color: C.text },

    dateText: { fontSize: 11, color: C.textLight },
    performedText: { fontSize: 12, fontWeight: '600', color: C.text },

    input: {
      borderWidth: 1,
      borderColor: C.inputBorder,
      backgroundColor: C.inputBg,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13,
      color: C.text,
      marginBottom: 8,
    },

    // Modals
    modalBackdrop: { flex: 1, backgroundColor: C.overlay, justifyContent: 'center', padding: spacing.md },
    modalCard: {
      backgroundColor: C.card,
      borderRadius: 16,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: C.border,
    },
    modalHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
    modalTitle: { fontSize: 18, fontWeight: '800', color: C.text, flex: 1 },
    closeCircle: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: C.bgSecondary,
    },
    inputLabel: { fontSize: 12.5, fontWeight: '700', color: C.textMid, marginBottom: 5, marginTop: 6 },
    selectBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderWidth: 1,
      borderColor: C.inputBorder,
      backgroundColor: C.inputBg,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 12,
      marginBottom: 8,
    },
    selectBtnText: { fontSize: 13, color: C.text, flex: 1, marginRight: 8 },

    desigBox: {
      backgroundColor: C.bgSecondary,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: C.primaryBorder,
      padding: 14,
      marginTop: 10,
      gap: 8,
    },
    desigHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
    desigTitle: { fontSize: 12.5, fontWeight: '700', color: C.primary, flex: 1 },
    desigAction: { fontSize: 11.5, fontWeight: '700', color: C.primary, textDecorationLine: 'underline' },
    checkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    checkRowActive: { borderColor: C.primary, borderWidth: 1.5, backgroundColor: C.primarySoft },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 5,
      borderWidth: 1.5,
      borderColor: C.inputBorder,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: C.card,
    },
    checkboxActive: { backgroundColor: C.primary, borderColor: C.primary },
    checkLabel: { fontSize: 12.5, fontWeight: '600', color: C.text, flex: 1 },

    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginTop: 16,
      borderTopWidth: 1,
      borderTopColor: C.border,
      paddingTop: 14,
    },
    modalCancelBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
    modalCancelText: { fontSize: 13, fontWeight: '700', color: C.textMid },
    modalOutlineBtn: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
    },
    modalConfirmBtn: {
      paddingHorizontal: 18,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: C.primary,
    },

    groupLabel: {
      fontSize: 11,
      fontWeight: '800',
      color: C.textLight,
      textTransform: 'uppercase',
      marginTop: 14,
      marginBottom: 6,
      letterSpacing: 0.5,
    },
    optionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
      paddingVertical: 12,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: C.border,
      backgroundColor: C.card,
      marginBottom: 6,
    },
    optionRowActive: { borderColor: C.primary, borderWidth: 1.5, backgroundColor: C.primarySoft },
    optionText: { fontSize: 13, color: C.text, flex: 1, marginRight: 8 },

    detailTitle: { fontSize: 18, fontWeight: '800', color: C.text, marginBottom: 10 },
    detailMessageBox: { backgroundColor: C.bgSecondary, padding: 14, borderRadius: 12, marginBottom: 16 },
    detailMessageText: { fontSize: 13, color: C.text, lineHeight: 19 },
    detailSection: { fontSize: 14, fontWeight: '800', color: C.text, marginBottom: 10, marginTop: 4 },
    metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
    metricTile: {
      width: '47%',
      flexGrow: 1,
      backgroundColor: C.bgSecondary,
      padding: 12,
      borderRadius: 10,
      alignItems: 'center',
    },
    metricLabel: { fontSize: 11, color: C.textLight },
    metricValue: { fontSize: 18, fontWeight: '800', marginTop: 4 },
    timeline: { borderLeftWidth: 2, borderLeftColor: C.primaryBorder, paddingLeft: 16, marginLeft: 6, gap: 12 },
    timelineItem: { position: 'relative' },
    timelineDot: {
      position: 'absolute',
      left: -22,
      top: 3,
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: C.primary,
    },
    timelineAction: { fontSize: 13, fontWeight: '700', color: C.text },
    timelineMeta: { fontSize: 11, color: C.textLight, marginTop: 2 },
    emptyTimeline: { fontSize: 12.5, color: C.textLight, paddingVertical: 8 },

    auditGrid: { backgroundColor: C.bgSecondary, padding: 14, borderRadius: 12, marginBottom: 12, gap: 6 },
    auditItem: { fontSize: 12.5, color: C.text },
    auditKey: { fontWeight: '800', color: C.textMid },
    auditTitle: { fontSize: 13, fontWeight: '700', color: C.primary, marginBottom: 12 },
    codeBlock: { backgroundColor: '#1e293b', padding: 12, borderRadius: 10, marginBottom: 8 },
    codeText: { color: '#f8fafc', fontSize: 11.5, fontFamily: 'monospace' },
  });
