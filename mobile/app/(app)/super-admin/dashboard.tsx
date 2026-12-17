import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  TextInput,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../../../contexts/AuthContext';
import { useTheme } from '../../../contexts/ThemeContext';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Button } from '../../../components/Button';
import { Icon } from '../../../components/Icon';
import { LoadingState } from '../../../components/LoadingState';
import apiClient from '../../../services/api';
import {
  fetchSuperAdminDashboard,
  fetchBusinessStats,
  fetchAdminUsers,
  createAdminUser,
  updateAdminUser,
  deleteAdminUser,
} from '../../../services/super-admin.service';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';


interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: string;
  designation: string;
  status: string;
  bank_ids: string[];
  created_at: string;
}

export default function SuperAdminDashboardScreen() {
  useTranslation(); // subscribe to language changes
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [metrics, setMetrics] = useState<any>(null);
  const [businessStats, setBusinessStats] = useState<any>(null);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<AdminUser | null>(null);

  // Form states
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    mobile: '',
    role: 'ADMIN',
    designation: '',
    password: '',
    confirmPassword: '',
  });
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState('');

  // ── Website-parity: detail drawer, bank assignment, scheduled status, pagination ──
  const [detailAdmin, setDetailAdmin] = useState<AdminUser | null>(null);
  const [banks, setBanks] = useState<any[]>([]);
  const [showBankModal, setShowBankModal] = useState(false);
  const [bankSelection, setBankSelection] = useState<Record<string, boolean>>({});
  const [bankLoading, setBankLoading] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [scheduleAction, setScheduleAction] = useState<'ACTIVATE' | 'DEACTIVATE'>('DEACTIVATE');
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleReason, setScheduleReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [showPageSizePicker, setShowPageSizePicker] = useState(false);
  const [tempPageSize, setTempPageSize] = useState(10);

  const loadDashboardData = async () => {
    try {
      setError(null);
      const [metricsRes, statsRes, adminsRes] = await Promise.allSettled([
        fetchSuperAdminDashboard(),
        fetchBusinessStats(),
        fetchAdminUsers(),
      ]);

      if (metricsRes.status === 'fulfilled') {
        setMetrics(metricsRes.value);
      }
      if (statsRes.status === 'fulfilled') {
        setBusinessStats(statsRes.value);
      }
      if (adminsRes.status === 'fulfilled') {
        setAdmins(adminsRes.value.admins || []);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load dashboard data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadDashboardData();
  };

  const handleCreateAdmin = async () => {
    setFormError('');
    
    // Validation
    if (!form.fullName || !form.email || !form.mobile || !form.designation || !form.password) {
      return setFormError('All fields are required');
    }
    if (form.password !== form.confirmPassword) {
      return setFormError('Passwords do not match');
    }
    if (form.password.length < 8) {
      return setFormError('Password must be at least 8 characters');
    }

    setFormLoading(true);
    try {
      await createAdminUser({
        fullName: form.fullName,
        email: form.email,
        mobile: form.mobile,
        role: form.role,
        designation: form.designation,
        password: form.password,
        bank_ids: [],
      });
      Alert.alert(i18n.t('app_app_super_admin_dashboard.alert_success','Success'), i18n.t('app_app_super_admin_dashboard.alertmsg_admin_created_successfully','Admin created successfully'));
      setShowCreateModal(false);
      setForm({
        fullName: '',
        email: '',
        mobile: '',
        role: 'ADMIN',
        designation: '',
        password: '',
        confirmPassword: '',
      });
      loadDashboardData();
    } catch (err: any) {
      setFormError(err.message || 'Failed to create admin');
    } finally {
      setFormLoading(false);
    }
  };

  const handleEditAdmin = async () => {
    if (!editingAdmin) return;
    if (form.password && form.password !== (form as any).confirmPassword) {
      setFormError('Passwords do not match'); return;
    }
    setFormLoading(true);
    try {
      await updateAdminUser(editingAdmin.id, {
        fullName: form.fullName,
        email: form.email,
        mobile: form.mobile,
        designation: form.designation,
        status: editingAdmin.status,
        bank_ids: editingAdmin.bank_ids || [],
      });
      Alert.alert(i18n.t('app_app_super_admin_dashboard.alert_success','Success'), i18n.t('app_app_super_admin_dashboard.alertmsg_admin_updated_successfully','Admin updated successfully'));
      setShowEditModal(false);
      setEditingAdmin(null);
      loadDashboardData();
    } catch (err: any) {
      setFormError(err.message || 'Failed to update admin');
    } finally {
      setFormLoading(false);
    }
  };

  const handleDeleteAdmin = async (adminId: string) => {
    Alert.alert(
      'Delete Admin',
      'Are you sure you want to permanently delete this administrator?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteAdminUser(adminId);
              Alert.alert(i18n.t('app_app_super_admin_dashboard.alert_success','Success'), i18n.t('app_app_super_admin_dashboard.alertmsg_admin_deleted_successfully','Admin deleted successfully'));
              loadDashboardData();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to delete admin');
            }
          },
        },
      ]
    );
  };

  const openEditModal = (admin: AdminUser) => {
    setEditingAdmin(admin);
    setForm({
      fullName: admin.fullName,
      email: admin.email,
      mobile: admin.mobile,
      role: admin.role,
      designation: admin.designation,
      password: '',
      confirmPassword: '',
    });
    setShowEditModal(true);
  };

  // ── Account lifecycle actions (website accountStatus.api parity) ──
  const accountAction = async (path: string, body?: any) => {
    setActionLoading(true);
    try {
      await apiClient.post(path, body || {});
      return true;
    } catch (err: any) {
      Alert.alert('Failed', err?.response?.data?.message || 'Action failed');
      return false;
    } finally {
      setActionLoading(false);
    }
  };

  const handleActivate = (admin: AdminUser) =>
    Alert.alert('Activate', `Activate ${admin.fullName}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Activate', onPress: async () => {
        if (await accountAction(`/superadmin/accounts/${admin.id}/activate`)) { Alert.alert('Done', 'Admin activated'); loadDashboardData(); }
      }},
    ]);

  const handleDeactivate = (admin: AdminUser) =>
    Alert.alert('Deactivate', `Deactivate ${admin.fullName}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Deactivate', style: 'destructive', onPress: async () => {
        if (await accountAction(`/superadmin/accounts/${admin.id}/deactivate`)) { Alert.alert('Done', 'Admin deactivated'); loadDashboardData(); }
      }},
    ]);

  const handleSchedule = async () => {
    if (!detailAdmin) return;
    const ok = await accountAction(`/superadmin/accounts/${detailAdmin.id}/schedule`, {
      action: scheduleAction,
      scheduled_at: scheduleDate || undefined,
      reason: scheduleReason || undefined,
    });
    if (ok) {
      Alert.alert('Scheduled', `Account ${scheduleAction === 'ACTIVATE' ? 'activation' : 'deactivation'} scheduled.`);
      setShowScheduleModal(false);
      setScheduleDate(''); setScheduleReason('');
      loadDashboardData();
    }
  };

  const handleCancelSchedule = (admin: AdminUser) =>
    Alert.alert('Cancel Schedule', 'Cancel the pending scheduled status change?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes', onPress: async () => {
        if (await accountAction(`/superadmin/accounts/${admin.id}/cancel-schedule`)) { Alert.alert('Done', 'Schedule cancelled'); loadDashboardData(); }
      }},
    ]);

  // ── Assign banks (website: GET/PUT /superadmin/admins/:id/banks) ──
  const openBankModal = async (admin: AdminUser) => {
    setBankLoading(true);
    setShowBankModal(true);
    setBankSelection({});
    try {
      const [banksRes, assignedRes] = await Promise.allSettled([
        apiClient.get('/banks', { params: { limit: 1000 } }),
        apiClient.get(`/superadmin/admins/${admin.id}/banks`),
      ]);
      const bankList = banksRes.status === 'fulfilled'
        ? (banksRes.value.data?.data || banksRes.value.data?.banks || banksRes.value.data || [])
        : [];
      setBanks(Array.isArray(bankList) ? bankList : []);
      const assigned = assignedRes.status === 'fulfilled'
        ? (assignedRes.value.data?.data || assignedRes.value.data?.banks || assignedRes.value.data || [])
        : [];
      const sel: Record<string, boolean> = {};
      (Array.isArray(assigned) ? assigned : []).forEach((b: any) => {
        const id = b.bank_id || b.id;
        if (id) sel[id] = true;
      });
      setBankSelection(sel);
    } catch (_) {}
    setBankLoading(false);
  };

  const saveBankAssignment = async () => {
    if (!detailAdmin) return;
    setBankLoading(true);
    try {
      const ids = Object.keys(bankSelection).filter(k => bankSelection[k]);
      await apiClient.put(`/superadmin/admins/${detailAdmin.id}/banks`, { bank_ids: ids });
      Alert.alert('Saved', 'Bank assignment updated.');
      setShowBankModal(false);
    } catch (err: any) {
      Alert.alert('Failed', err?.response?.data?.message || 'Could not save banks.');
    } finally {
      setBankLoading(false);
    }
  };

  // ── Website-parity state: status filter tabs + search ──
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE' | 'SCHEDULED'>('ALL');
  const [adminSearch, setAdminSearch] = useState('');

  const adminStatus = (a: AdminUser): 'ACTIVE' | 'INACTIVE' | 'SCHEDULED' => {
    const s = String(a?.status || '').toLowerCase();
    if (s === 'scheduled' || (a as any)?.scheduled_deletion) return 'SCHEDULED';
    return s === 'active' ? 'ACTIVE' : 'INACTIVE';
  };

  const statusCounts = {
    total: admins.length,
    active: admins.filter(a => adminStatus(a) === 'ACTIVE').length,
    inactive: admins.filter(a => adminStatus(a) === 'INACTIVE').length,
    scheduled: admins.filter(a => adminStatus(a) === 'SCHEDULED').length,
  };

  const filteredAdmins = admins.filter(a => {
    if (statusFilter !== 'ALL' && adminStatus(a) !== statusFilter) return false;
    if (!adminSearch.trim()) return true;
    const q = adminSearch.toLowerCase();
    return [a.fullName, a.email, a.mobile, a.designation, a.role]
      .filter(Boolean).some(v => String(v).toLowerCase().includes(q));
  });

  const getInitials = (name?: string) =>
    (name || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

  const statusMeta: Record<string, { label: string; color: string; bg: string }> = {
    ACTIVE: { label: 'Active', color: colors.primary, bg: '#D1FAE5' },
    INACTIVE: { label: 'Inactive', color: '#64748B', bg: '#F1F5F9' },
    SCHEDULED: { label: 'Scheduled', color: '#8B5CF6', bg: '#EDE9FE' },
  };

  const totalPages = Math.max(1, Math.ceil(filteredAdmins.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedAdmins = filteredAdmins.slice((safePage - 1) * pageSize, safePage * pageSize);

  const filterTabs = [
    { id: 'ALL' as const, label: 'All Accounts', count: statusCounts.total, color: '#6D3DF6' },
    { id: 'ACTIVE' as const, label: 'Active', count: statusCounts.active, color: colors.primary },
    { id: 'INACTIVE' as const, label: 'Inactive', count: statusCounts.inactive, color: '#64748B' },
    { id: 'SCHEDULED' as const, label: 'Scheduled', count: statusCounts.scheduled, color: '#8B5CF6' },
  ];

  const TEAL = colors.primary;

  if (loading) {
    return <LoadingState message="Loading Administrator Directory..." />;
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.bg }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
    >
      {error && (
        <View style={styles.errorBanner}>
          <Icon name="alert-circle" size={18} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* ── Administrator Directory — mirrors website SuperAdminDashboard card ── */}
      <View style={[styles.directoryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {/* Card header */}
        <View style={[styles.dirHeader, { borderBottomColor: colors.border }]}>
          <View style={styles.dirHeaderLeft}>
            <View style={[styles.dirIconBox, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#EFF6FF' }]}>
              <Icon name="people" size={20} color={TEAL} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.dirTitle, { color: colors.text }]} numberOfLines={1}>Admins</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, flexShrink: 0 }}>
            <TouchableOpacity style={[styles.dirBtn, styles.dirBtnSmall, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F9FAFB', borderColor: colors.border }]} onPress={onRefresh}>
              <Text style={[styles.dirBtnText, styles.dirBtnTextSmall, { color: colors.text }]}>Refresh</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.dirBtn, styles.dirBtnSmall, { backgroundColor: TEAL, borderColor: TEAL }]} onPress={() => setShowCreateModal(true)}>
              <Icon name="person-add" size={13} color="#fff" />
              <Text style={[styles.dirBtnText, styles.dirBtnTextSmall, { color: '#fff' }]}>Create Admin</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Status filter tabs — website pill tabs with counts */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabScroll} contentContainerStyle={styles.tabRow}>
          {filterTabs.map(tab => {
            const selected = statusFilter === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[
                  styles.tabBtn,
                  selected && { borderBottomColor: tab.color, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF' },
                ]}
                onPress={() => setStatusFilter(tab.id)}
              >
                <Text style={[styles.tabBtnText, { color: selected ? colors.text : colors.textLight, fontWeight: selected ? '700' : '500' }]}>{tab.label}</Text>
                <View style={[styles.tabCount, { backgroundColor: selected ? `${tab.color}15` : (isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0') }]}>
                  <Text style={[styles.tabCountText, { color: selected ? tab.color : colors.textLight }]}>{tab.count}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Search bar */}
        <View style={[styles.searchWrap, { backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : '#F9FAFB', borderBottomColor: colors.border }]}>
          <Icon name="search" size={15} color={colors.textLight} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder="Search administrators by name, email, mobile, ID, designation..."
            placeholderTextColor={colors.textLight}
            value={adminSearch}
            onChangeText={setAdminSearch}
          />
          {adminSearch.length > 0 && (
            <TouchableOpacity onPress={() => setAdminSearch('')}>
              <Icon name="close" size={15} color={colors.textLight} />
            </TouchableOpacity>
          )}
        </View>
        {adminSearch.length > 0 && (
          <Text style={[styles.resultCount, { color: TEAL }]}>
            Found {filteredAdmins.length} result{filteredAdmins.length !== 1 ? 's' : ''}
          </Text>
        )}

        {/* Admin rows */}
        {filteredAdmins.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {adminSearch ? 'No administrators match your search query.' : 'No administrators provisioned yet.'}
            </Text>
            {!adminSearch && (
              <TouchableOpacity style={[styles.dirBtn, { backgroundColor: TEAL, borderColor: TEAL, marginTop: 12 }]} onPress={() => setShowCreateModal(true)}>
                <Text style={[styles.dirBtnText, { color: '#fff' }]}>Create First Admin</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ minWidth: 720 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: isDark ? 'rgba(27,116,187,0.18)' : '#EBF3FB', borderRadius: 8, marginBottom: 6 }}>
            <View style={{ width: 40 }} />
            {[['Admin',1.4],['Contact',1.2],['Designation',1],['Status',0.9],['Banks',0.6],['Actions',1]].map(([h,f]:any)=>(
              <Text key={h} style={{ flex:f, fontSize:11, fontWeight:'800', color: isDark ? '#94A3B8' : '#475569', textTransform:'uppercase' }}>{h}</Text>
            ))}
          </View>
          {pagedAdmins.map((admin, idx) => {
            const st = adminStatus(admin);
            const meta = statusMeta[st];
            const bankCount = Array.isArray(admin.bank_ids) ? admin.bank_ids.length : 0;
            return (
              <View key={admin.id} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, marginBottom: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: idx % 2 === 0 ? colors.card : (isDark ? '#172033' : '#F8FAFC'), gap: 6, width: 720 }}>
                <View style={{ width: 40, alignItems: 'center' }}>
                  <View style={[styles.avatar, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#EFF6FF' }]}>
                    <Text style={[styles.avatarText, { color: TEAL }]}>{getInitials(admin.fullName)}</Text>
                  </View>
                </View>
                <View style={{ flex: 1.4 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }} numberOfLines={1}>{admin.fullName || 'No Name'}</Text>
                  <Text style={{ fontSize: 10, color: colors.textLight }} numberOfLines={1}>{[admin.role].filter(Boolean).join(' ') || '—'}</Text>
                </View>
                <View style={{ flex: 1.2 }}>
                  <Text style={{ fontSize: 11, color: colors.textMid }} numberOfLines={1}>{admin.email || '—'}</Text>
                  <Text style={{ fontSize: 10, color: colors.textLight }} numberOfLines={1}>{admin.mobile || ''}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: '600', color: colors.text }} numberOfLines={1}>{admin.designation || '—'}</Text>
                </View>
                <View style={{ flex: 0.9, alignItems: 'flex-start' }}>
                  <View style={[styles.statusPill, { backgroundColor: meta.bg }]}>
                    <Text style={[styles.statusPillText, { color: meta.color }]}>{meta.label}</Text>
                  </View>
                </View>
                <View style={{ flex: 0.6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: TEAL }}>{bankCount}</Text>
                </View>
                <View style={{ flex: 1, flexDirection: 'row', gap: 6, justifyContent: 'flex-end' }}>
                  <TouchableOpacity style={[styles.actionBtn, { borderColor: colors.border }]} onPress={() => setDetailAdmin(admin)}>
                    <Icon name="eye" size={15} color={colors.textMid} />
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.actionBtn, { borderColor: colors.border }]} onPress={() => openEditModal(admin)}>
                    <Icon name="create" size={16} color={TEAL} />
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.actionBtn, { borderColor: colors.border }]} onPress={() => handleDeleteAdmin(admin.id)}>
                    <Icon name="trash" size={15} color={colors.error} />
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
          </View>
          </ScrollView>
        )}

        {/* Pagination — website parity */}
        {filteredAdmins.length > pageSize && (
          <View style={styles.paginationRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginRight: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Rows:</Text>
              <TouchableOpacity onPress={() => { setTempPageSize(pageSize); setShowPageSizePicker(true); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: isDark ? '#1E293B' : '#F8FAFC' }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{pageSize}</Text>
                <Icon name="chevron-down" size={12} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={[styles.pageBtn, safePage <= 1 && { opacity: 0.4 }]} disabled={safePage <= 1} onPress={() => setPage(p => Math.max(1, p - 1))}>
              <Icon name="chevron-left" size={18} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.pageInfo}>Page {safePage} of {totalPages} • {filteredAdmins.length} admins</Text>
            <TouchableOpacity style={[styles.pageBtn, safePage >= totalPages && { opacity: 0.4 }]} disabled={safePage >= totalPages} onPress={() => setPage(p => Math.min(totalPages, p + 1))}>
              <Icon name="chevron-right" size={18} color={colors.text} />
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Admin Details Drawer — website AdminDetailsDrawer parity */}
      <Modal visible={!!detailAdmin} transparent animationType="slide" onRequestClose={() => setDetailAdmin(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, maxHeight: '85%' }]}>
            <ScrollView>
              <View style={styles.modalHeader}>
                <View style={{ flex: 1, minWidth: '45%' }}>
                  <Text style={styles.modalTitle}>{detailAdmin?.fullName}</Text>
                  <Text style={[styles.dirSubtitle, { color: colors.textLight }]}>
                    {detailAdmin?.email} • {detailAdmin?.mobile}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setDetailAdmin(null)}>
                  <Icon name="x" size={22} color={colors.text} />
                </TouchableOpacity>
              </View>
              {[
                ['Role', detailAdmin?.role],
                ['Designation', detailAdmin?.designation],
                ['Status', adminStatus(detailAdmin as AdminUser)],
                ['Banks Assigned', (detailAdmin?.bank_ids || []).length],
              ].map(([k, v]) => (
                <View key={k} style={styles.detailRow}>
                  <Text style={styles.detailLabel}>{k}</Text>
                  <Text style={styles.detailValue}>{String(v ?? '—')}</Text>
                </View>
              ))}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                {adminStatus(detailAdmin as AdminUser) !== 'ACTIVE' && (
                  <Button title="Activate" size="sm" onPress={() => { const a = detailAdmin; setDetailAdmin(null); handleActivate(a as AdminUser); }} style={{ flex: 1, minWidth: '45%', paddingHorizontal: 8 }} textStyle={{ fontSize: 12 }} />
                )}
                {adminStatus(detailAdmin as AdminUser) === 'ACTIVE' && (
                  <Button title="Deactivate" size="sm" variant="outline" onPress={() => { const a = detailAdmin; setDetailAdmin(null); handleDeactivate(a as AdminUser); }} style={{ flex: 1, minWidth: '45%', paddingHorizontal: 8 }} textStyle={{ fontSize: 12 }} />
                )}
                <Button title="Assign Banks" size="sm" variant="outline" onPress={() => openBankModal(detailAdmin as AdminUser)} style={{ flex: 1, minWidth: '45%', paddingHorizontal: 8 }} textStyle={{ fontSize: 12 }} />
                <Button title="Schedule Deactivate" size="sm" variant="outline" onPress={() => { setScheduleAction('DEACTIVATE'); setShowScheduleModal(true); }} style={{ flex: 1, minWidth: '45%', paddingHorizontal: 8 }} textStyle={{ fontSize: 12 }} />
                {adminStatus(detailAdmin as AdminUser) === 'SCHEDULED' && (
                  <Button title="Cancel Schedule" size="sm" variant="outline" onPress={() => { const a = detailAdmin; setDetailAdmin(null); handleCancelSchedule(a as AdminUser); }} style={{ flex: 1, minWidth: '45%', paddingHorizontal: 8 }} textStyle={{ fontSize: 12 }} />
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Assign Banks Modal — website parity */}
      <Modal visible={showBankModal} transparent animationType="fade" onRequestClose={() => setShowBankModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Assign Banks</Text>
              <TouchableOpacity onPress={() => setShowBankModal(false)}>
                <Icon name="x" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            {bankLoading && banks.length === 0 ? (
              <Text style={{ color: colors.textLight, textAlign: 'center', paddingVertical: 24 }}>Loading banks...</Text>
            ) : (
              <ScrollView style={{ maxHeight: 320 }}>
                {banks.map((b: any) => {
                  const bid = b.id || b.bank_id;
                  const checked = !!bankSelection[bid];
                  return (
                    <TouchableOpacity key={bid} style={[styles.bankRow, { borderColor: colors.border }]} onPress={() => setBankSelection(p => ({ ...p, [bid]: !p[bid] }))}>
                      <Icon name={checked ? 'checkbox' : 'square-outline'} size={18} color={checked ? TEAL : colors.textLight} />
                      <View style={{ flex: 1, marginLeft: 8 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{b.name || b.bank_name || bid}</Text>
                        <Text style={{ fontSize: 11, color: colors.textLight }}>{b.category || b.type || ''}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {banks.length === 0 && <Text style={{ color: colors.textLight, textAlign: 'center', paddingVertical: 24 }}>No banks found</Text>}
              </ScrollView>
            )}
            <Button title={bankLoading ? 'Saving...' : 'Save Assignment'} onPress={saveBankAssignment} loading={bankLoading} style={{ marginTop: 10 }} />
          </View>
        </View>
      </Modal>

      {/* Schedule Status Modal — website parity */}
      <Modal visible={showScheduleModal} transparent animationType="fade" onRequestClose={() => setShowScheduleModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Schedule Status Change</Text>
              <TouchableOpacity onPress={() => setShowScheduleModal(false)}>
                <Icon name="x" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.dirSubtitle, { color: colors.textLight, marginBottom: 10 }]}>
              {detailAdmin?.fullName} — {scheduleAction === 'ACTIVATE' ? 'Schedule Activation' : 'Schedule Deactivation'}
            </Text>
            <Text style={styles.label}>Scheduled Date (YYYY-MM-DD, optional)</Text>
            <TextInput style={styles.input} placeholder="2026-12-10" value={scheduleDate} onChangeText={setScheduleDate} />
            <Text style={styles.label}>Reason (optional)</Text>
            <TextInput style={styles.input} placeholder="Reason for schedule" value={scheduleReason} onChangeText={setScheduleReason} />
            <Button title={actionLoading ? 'Scheduling...' : 'Schedule'} onPress={handleSchedule} loading={actionLoading} style={{ marginTop: 8 }} />
          </View>
        </View>
      </Modal>

      {/* Page Size Picker */}
      <Modal visible={showPageSizePicker} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card, maxWidth: 280 }]}>
            <Text style={styles.modalTitle}>Rows per page</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 12 }}>
              {[10, 25, 50, 100].map(n => (
                <TouchableOpacity key={n} onPress={() => setTempPageSize(n)} style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, backgroundColor: tempPageSize === n ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0'), borderWidth: 1, borderColor: tempPageSize === n ? colors.primary : colors.border }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: tempPageSize === n ? '#fff' : colors.text }}>{n}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Cancel" variant="outline" size="sm" onPress={() => setShowPageSizePicker(false)} style={{ flex: 1 }} />
              <Button title="Apply" size="sm" onPress={() => { setPageSize(tempPageSize); setPage(1); setShowPageSizePicker(false); }} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Admin Modal */}
      <Modal visible={showCreateModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('dashboard.create_new_admin','Create New Admin')} </Text>
              <TouchableOpacity onPress={() => setShowCreateModal(false)}>
                <Icon name="x" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView>
              <Text style={styles.label}>{i18n.t('dashboard.full_name','Full Name *')} </Text>
              <TextInput
                style={styles.input}
                placeholder={i18n.t('dashboard.enter_full_name','Enter full name')}
                value={form.fullName}
                onChangeText={(text) => setForm({ ...form, fullName: text })}
              />

              <Text style={styles.label}>{i18n.t('dashboard.email','Email *')} </Text>
              <TextInput
                style={styles.input}
                placeholder={i18n.t('dashboard.enter_email','Enter email')}
                keyboardType="email-address"
                autoCapitalize="none"
                value={form.email}
                onChangeText={(text) => setForm({ ...form, email: text })}
              />

              <Text style={styles.label}>{i18n.t('dashboard.mobile','Mobile *')} </Text>
              <TextInput
                style={styles.input}
                placeholder={i18n.t('dashboard.enter_mobile_number','Enter mobile number')}
                keyboardType="phone-pad"
                value={form.mobile}
                onChangeText={(text) => setForm({ ...form, mobile: text })}
              />

              <Text style={styles.label}>{i18n.t('dashboard.designation','Designation *')} </Text>
              <TextInput
                style={styles.input}
                placeholder={i18n.t('dashboard.e_g_operational_head','e.g., Operational Head')}
                value={form.designation}
                onChangeText={(text) => setForm({ ...form, designation: text })}
              />

              <Text style={styles.label}>Role *</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 6 }}>
                {[
                  { value: 'ADMIN', label: 'Admin' },
                  { value: 'SUPER_ADMIN', label: 'Super Admin' },
                  { value: 'SUB_ADMIN', label: 'Sub Admin' },
                  { value: 'HR', label: 'HR' },
                ].map((rOpt) => (
                  <TouchableOpacity
                    key={rOpt.value}
                    onPress={() => setForm({ ...form, role: rOpt.value })}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 14,
                      backgroundColor: form.role === rOpt.value ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0'),
                      borderWidth: 1,
                      borderColor: form.role === rOpt.value ? colors.primary : colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: form.role === rOpt.value ? '#fff' : colors.text }}>
                      {rOpt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.label}>{i18n.t('dashboard.password','Password *')} </Text>
              <TextInput
                style={styles.input}
                placeholder={i18n.t('dashboard.min_8_characters','Min 8 characters')}
                secureTextEntry
                value={form.password}
                onChangeText={(text) => setForm({ ...form, password: text })}
              />

              <Text style={styles.label}>{i18n.t('dashboard.confirm_password','Confirm Password *')} </Text>
              <TextInput
                style={styles.input}
                placeholder={i18n.t('dashboard.re_enter_password','Re-enter password')}
                secureTextEntry
                value={form.confirmPassword}
                onChangeText={(text) => setForm({ ...form, confirmPassword: text })}
              />

              {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

              <Button
                title={formLoading ? 'Creating...' : 'Create Admin'}
                onPress={handleCreateAdmin}
                loading={formLoading}
                style={styles.modalButton}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Edit Admin Modal */}
      <Modal visible={showEditModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('dashboard.edit_admin','Edit Admin')} </Text>
              <TouchableOpacity onPress={() => setShowEditModal(false)}>
                <Icon name="x" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView>
              <Text style={styles.label}>{i18n.t('dashboard.full_name','Full Name')} </Text>
              <TextInput
                style={styles.input}
                value={form.fullName}
                onChangeText={(text) => setForm({ ...form, fullName: text })}
              />

              <Text style={styles.label}>{i18n.t('dashboard.email','Email')} </Text>
              <TextInput
                style={styles.input}
                keyboardType="email-address"
                autoCapitalize="none"
                value={form.email}
                onChangeText={(text) => setForm({ ...form, email: text })}
              />

              <Text style={styles.label}>{i18n.t('dashboard.mobile','Mobile')} </Text>
              <TextInput
                style={styles.input}
                keyboardType="phone-pad"
                value={form.mobile}
                onChangeText={(text) => setForm({ ...form, mobile: text })}
              />

              <Text style={styles.label}>{i18n.t('dashboard.designation','Designation')} </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 4 }}>
                {ADMIN_DESIGNATIONS.map((d) => (
                  <TouchableOpacity key={d} onPress={() => setForm({ ...form, designation: d })} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: form.designation === d ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0'), borderWidth: 1, borderColor: form.designation === d ? colors.primary : colors.border }}>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: form.designation === d ? '#fff' : colors.text }}>{d}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.label}>Role</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 6 }}>
                {[
                  { value: 'ADMIN', label: 'Admin' },
                  { value: 'SUPER_ADMIN', label: 'Super Admin' },
                  { value: 'SUB_ADMIN', label: 'Sub Admin' },
                  { value: 'HR', label: 'HR' },
                ].map((rOpt) => (
                  <TouchableOpacity
                    key={rOpt.value}
                    onPress={() => setForm({ ...form, role: rOpt.value })}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 14,
                      backgroundColor: form.role === rOpt.value ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0'),
                      borderWidth: 1,
                      borderColor: form.role === rOpt.value ? colors.primary : colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: form.role === rOpt.value ? '#fff' : colors.text }}>
                      {rOpt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.label}>{i18n.t('dashboard.new_password_optional','New Password (optional)')} </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <TextInput
                  style={[styles.input, { flex: 1, marginRight: 8 }]}
                  placeholder={i18n.t('dashboard.leave_blank_to_keep_current','Leave blank to keep current')}
                  secureTextEntry={!showPwd}
                  value={form.password}
                  onChangeText={(text) => setForm({ ...form, password: text })}
                />
                <TouchableOpacity onPress={() => setShowPwd(!showPwd)} style={{ padding: 8 }}>
                  <Icon name={showPwd ? 'eye-off' : 'eye'} size={20} color={colors.textLight} />
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Confirm Password</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <TextInput
                  style={[styles.input, { flex: 1, marginRight: 8 }]}
                  placeholder="Confirm new password"
                  secureTextEntry={!showConfirmPwd}
                  value={form.confirmPassword || ''}
                  onChangeText={(text) => setForm({ ...form, confirmPassword: text })}
                />
                <TouchableOpacity onPress={() => setShowConfirmPwd(!showConfirmPwd)} style={{ padding: 8 }}>
                  <Icon name={showConfirmPwd ? 'eye-off' : 'eye'} size={20} color={colors.textLight} />
                </TouchableOpacity>
              </View>

              {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

              <Button
                title={formLoading ? 'Updating...' : 'Update Admin'}
                onPress={handleEditAdmin}
                loading={formLoading}
                style={styles.modalButton}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const ADMIN_DESIGNATIONS = ['Operational Head','Backend','Administrative Operator','Administrative Sales Executive','PAN Checker','Remark Operator','QD Operator','KYC Operator','Final Status Operator','Card Activation Operator','Querable Operator','Physical Curable Operator','Digital Curable Operator','Email Curable Operator','Super Admin','Senior Manager','Manager','Team Leader','Telecaller'];

const createThemedStyles = (C: ThemeColors) => {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  content: {
    paddingBottom: 110,
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  headerLeft: {
    flex: 1,
  },
  roleBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: C.textLight,
    letterSpacing: 1,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#fff',
    marginTop: 4,
  },
  headerSubtitle: {
    fontSize: 13,
    color: C.inputBorder,
    marginTop: 2,
  },
  logoutBtn: {
    padding: spacing.sm,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.errorSoft,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: 8,
  },
  errorText: {
    fontSize: 12,
    color: C.error,
    marginLeft: spacing.xs,
    flex: 1,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: spacing.md,
    gap: spacing.sm,
  },
  statCard: {
    width: '48%',
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
  },
  statIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  statValue: {
    fontSize: 24,
    fontWeight: '800',
    marginVertical: 2,
  },
  statLabel: {
    fontSize: 11,
    color: C.textMid,
  },
  section: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
  },
  addBtn: {
    paddingHorizontal: spacing.md,
  },
  emptyCard: {
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: C.textMid,
  },
  adminCard: {
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  adminHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  adminInfo: {
    flex: 1,
  },
  adminEmail: {
    fontSize: 12,
    color: C.textMid,
    marginTop: 2,
  },
  adminMobile: {
    fontSize: 12,
    color: C.textMid,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  adminDetails: {
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  adminDetail: {
    fontSize: 11,
    color: C.textMid,
  },
  deleteBtn: {
    marginLeft: 'auto',
  },
  deleteText: {
    color: C.error,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalContent: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.lg,
    width: '100%',
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: C.text,
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  input: {
    backgroundColor: C.bg,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
    fontSize: 14,
    color: C.text,
    borderWidth: 1,
    borderColor: C.border,
  },
  modalButton: {
    marginTop: spacing.md,
  },
  // ── Website-parity Administrator Directory styles ──
  directoryCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dirHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'nowrap',
    gap: 8,
    padding: spacing.md,
    borderBottomWidth: 1,
  },
  dirHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  dirIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dirTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  dirSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  dirBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  dirBtnSmall: {
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  dirBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  dirBtnTextSmall: {
    fontSize: 11,
  },
  tabScroll: {
    flexGrow: 0,
  },
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingTop: 12,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginRight: 6,
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 2.5,
    borderBottomColor: 'transparent',
  },
  tabBtnText: {
    fontSize: 13,
  },
  tabCount: {
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  tabCountText: {
    fontSize: 11,
    fontWeight: '700',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: spacing.md,
    marginTop: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 10,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 0,
  },
  resultCount: {
    fontSize: 12,
    fontWeight: '700',
    marginHorizontal: spacing.md,
    marginTop: 8,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: spacing.md,
  },
  emptyTitle: {
    fontSize: 14,
    textAlign: 'center',
  },
  adminRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  adminRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '700',
  },
  adminName: {
    fontSize: 14,
    fontWeight: '700',
  },
  adminMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  adminContact: {
    fontSize: 12,
    marginTop: 6,
    marginLeft: 52,
  },
  statusPill: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  adminActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    marginLeft: 52,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  paginationRow: {
    paddingBottom: 110,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: spacing.sm,
    marginTop: 8,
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
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    flex: 1,
    textAlign: 'right',
  },
  bankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderRadius: 6,
  },
});
};;
