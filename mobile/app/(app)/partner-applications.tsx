import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput,
  ActivityIndicator, Modal, RefreshControl, Alert, Share, useWindowDimensions,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import apiClient from '../../services/api';
import { lightColors as colors, darkColors } from '../../theme/colors';
import { useAuth } from '../../contexts/AuthContext';
import { buildApplicationsExportCsv, exportCsvFile } from '../../utils/csvExport';
import ImportApplicationsModal from '../../components/ImportApplicationsModal';
import { ApplicationDetailModal, DetailModalTab } from '../../components/ApplicationDetailModal';

const inr = (n: any) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// Same status/commission option sets as the website PartnerApplications page
const STATUSES = ['', 'pending', 'details_submitted', 'operational_verified', 'approved', 'commission_received', 'rejected', 'cancelled'];
const COMM_STATUSES = ['', 'pending', 'credited'];
const CATEGORY_PILLS = [
  { id: 'all', label: 'All Applications' },
  { id: 'credit_card', label: 'Credit Cards' },
  { id: 'personal_loan', label: 'Personal Loans' },
  { id: 'business_loan', label: 'Business Loans' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'utility', label: 'Utilities & Recharge' },
];

// Mirrors website getStatusBadge()
const statusBadge = (status: string) => {
  const s = (status || '').toLowerCase();
  if (s === 'commission_received') return { label: 'Commission Received', color: '#0D5CAB' };
  if (s === 'commission_released') return { label: 'Commission Released', color: '#06B6D4' };
  if (s === 'approved' || s === 'disbursed') return { label: 'Approved', color: '#10B981' };
  if (s === 'operational_verified') return { label: 'Operational Verified', color: '#8B5CF6' };
  if (s === 'details_submitted' || s === 'submitted' || s === 'under_review') return { label: 'Details Submitted', color: '#10B981' };
  if (s === 'rejected' || s === 'cancelled') return { label: 'Rejected', color: '#EF4444' };
  return { label: 'Pending', color: '#6366F1' };
};

// Mirrors website getProcessByBadge()
const processBadge = (processBy: any, processType: any) => {
  const p = String(processBy || processType || '').toLowerCase();
  if (p.includes('physical')) return { label: 'Physical Process', color: '#D97706' };
  if (p.includes('cobrowsing') || p.includes('co_browsing') || p.includes('co-browsing') || p.includes('assist')) return { label: 'Card Assist (Co-Browsing)', color: '#EC4899' };
  if (p.includes('share') || p.includes('linked_share') || p.includes('customer_self')) return { label: 'Linked share', color: '#14B8A6' };
  if (p.includes('direct') || p.includes('bank') || p.includes('partner_self')) return { label: 'Direct Bank Process', color: '#10B981' };
  return { label: 'Lead punching', color: '#8B5CF6' };
};

const fmtDate = (d: any) => {
  if (!d) return '';
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? String(d).slice(0, 10) : dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export default function PartnerApplicationsScreen() {
  const router = useRouter();
  const { scope } = useLocalSearchParams<{ scope?: string }>();
  const { isDark } = useTheme();
  const { user } = useAuth();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isTablet = width >= 768;
  const isCompact = width < 380;
  const isEmployeeRole = String(user?.role || '').toUpperCase() === 'EMPLOYEE';
  const themeColor = isEmployeeRole ? '#0D5CAB' : '#0D5CAB';
  const C = isDark ? darkColors : colors;

  const [applications, setApplications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [commFilter, setCommFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [showFilter, setShowFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selected, setSelected] = useState<any[]>([]);
  const [bulkStatus, setBulkStatus] = useState('');
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [drawerApp, setDrawerApp] = useState<any>(null);
  const [drawerTab, setDrawerTab] = useState<DetailModalTab>('overview');
  const [drawerDetail, setDrawerDetail] = useState<any>(null);
  const [drawerTimeline, setDrawerTimeline] = useState<any[]>([]);
  const [drawerDocs, setDrawerDocs] = useState<any[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Assign-to-employee modal (Website order: Assign is the first button)
  const [assignModalVisible, setAssignModalVisible] = useState(false);
  const [assignTargetApp, setAssignTargetApp] = useState<any>(null);
  const [assignableEmployees, setAssignableEmployees] = useState<any[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null);
  const [assignNotes, setAssignNotes] = useState('');
  const [assignSearch, setAssignSearch] = useState('');
  const [assignError, setAssignError] = useState('');
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignSubmitting, setAssignSubmitting] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const load = useCallback(async (isRefresh = false) => {
    try {
      isRefresh ? setRefreshing(true) : setLoading(true);
      const params: any = {};
      if (search.trim()) params.search = search.trim();
      if (statusFilter) params.status = statusFilter;
      if (commFilter) params.commission_status = commFilter;
      if (categoryFilter) params.category = categoryFilter;
      if (memberFilter) params.member_id = memberFilter;
      if (scope) params.scope = scope;
      const res = await apiClient.get('/applications', { params });
      const body = res.data?.data ?? res.data;
      const inner = body?.data ?? body;
      const list = Array.isArray(inner) ? inner
        : Array.isArray(inner?.applications) ? inner.applications
        : Array.isArray(inner?.data) ? inner.data : [];
      setApplications(list);
    } catch (e: any) {
      Alert.alert('Error', e?.response?.data?.message || 'Failed to load applications');
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, [search, statusFilter, commFilter, categoryFilter, memberFilter, scope]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, statusFilter, commFilter, categoryFilter, memberFilter]);
  useEffect(() => {
    apiClient.get('/partner/team-members').then(r => {
      const b = r.data?.data ?? r.data; const i = b?.data ?? b;
      setTeamMembers(Array.isArray(i) ? i : (i?.members || i?.team || []));
    }).catch(() => {});
  }, []);

  // Website parity: newest first
  const sorted = [...applications].sort((a, b) => {
    const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
    const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
    return tb - ta;
  });

  const openDrawer = async (app: any, tab: DetailModalTab = 'overview') => {
    const uuid = app.id || app._id;
    const appNo = app.application_no || app.app_number;
    setDrawerApp(app); setDrawerTab(tab); setDrawerDetail(app);
    setDrawerTimeline([]); setDrawerDocs([]);
    setDrawerLoading(true);
    try {
      const get = async (path: string) => {
        for (const t of [uuid, appNo].filter(Boolean)) {
          try { return await apiClient.get(path.replace('{id}', encodeURIComponent(String(t)))); } catch (e: any) { if (e?.response?.status !== 404 && e?.response?.status !== 400) throw e; }
        }
        return null;
      };
      const [d, t, doc] = await Promise.allSettled([get('/applications/{id}'), get('/applications/{id}/timeline'), get('/applications/{id}/documents')]);
      if (d.status === 'fulfilled' && d.value) {
        const b = d.value.data?.data ?? d.value.data; const i = b?.data ?? b;
        setDrawerDetail(i?.application || i || app);
      }
      if (t.status === 'fulfilled' && t.value) {
        const b = t.value.data?.data ?? t.value.data; const i = b?.data ?? b;
        setDrawerTimeline(Array.isArray(i) ? i : (i?.timeline || i?.data || []));
      }
      if (doc.status === 'fulfilled' && doc.value) {
        const b = doc.value.data?.data ?? doc.value.data; const i = b?.data ?? b;
        setDrawerDocs(Array.isArray(i) ? i : (i?.documents || i?.data || []));
      }
    } finally { setDrawerLoading(false); }
  };

  // Website parity: Share generates a tracking/share link per process type
  const handleShare = async (app: any) => {
    const key = String(app.id || app._id || '');
    setSharingId(key);
    try {
      const procType = String(app.process_type || app.process_by || '').toLowerCase();
      const isPunching = procType.includes('punch') || procType === 'lead_punching';
      let shareUrl = '';
      if (isPunching) {
        shareUrl = `https://gharkapaisa.in/apply/${app.tracking_token || app.id}/post-apply`;
      } else {
        const isPhysicalOrDigital = procType.includes('physical') || procType.includes('linked') || procType.includes('direct') || procType.includes('bank');
        const endpoint = isPhysicalOrDigital ? '/applications/generate-physical-link' : '/applications/generate-share-link';
        const res = await apiClient.post(endpoint, {
          application_id: app.id,
          lead_id: app.lead_id,
          product_id: app.product_id || app.productId,
        });
        shareUrl = res.data?.data?.share_url || res.data?.data?.url || `https://gharkapaisa.in/apply/${app.tracking_token || app.id}`;
      }
      const custName = app.customer_name || 'Customer';
      await Share.share({
        message: `Hello ${custName},\n\nPlease complete your application for ${app.product_name || 'Application'} using this link:\n${shareUrl}\n\nThank you,\nGharKaPaisa Team`,
      });
    } catch (e: any) {
      Alert.alert('Share', e?.response?.data?.message || 'Could not generate share link.');
    } finally { setSharingId(null); }
  };

  const fetchAssignableEmployees = async (qStr = '') => {
    setAssignLoading(true);
    setAssignError('');
    const q = qStr.trim();
    const filterLocal = (arr: any[]) => {
      if (!q) return arr;
      const ql = q.toLowerCase();
      return arr.filter((e: any) =>
        `${e.full_name || e.name || ''} ${e.employee_id || e.employee_code || ''} ${e.mobile_number || e.mobile || ''} ${e.designation || ''}`.toLowerCase().includes(ql)
      );
    };
    try {
      const endpoints: Array<{ url: string; params?: any; clientFilter?: boolean }> = [
        { url: '/applications/assignable-employees', params: { search: q, limit: 100 } },
        { url: '/admin/assignable-employees', params: { search: q, limit: 100 } },
        { url: '/employee/team', clientFilter: true },
        { url: '/employees', params: { search: q, limit: 100 }, clientFilter: true },
      ];
      let resolved: any[] | null = null;
      let lastErr: any = null;
      for (const ep of endpoints) {
        try {
          const res = await apiClient.get(ep.url, ep.params ? { params: ep.params } : undefined);
          const raw = res.data?.data ?? res.data?.team ?? res.data?.employees ?? res.data;
          const list = Array.isArray(raw) ? raw : Array.isArray(raw?.rows) ? raw.rows : Array.isArray(raw?.data) ? raw.data : null;
          if (list) {
            resolved = ep.clientFilter ? filterLocal(list) : list;
            break;
          }
        } catch (err: any) {
          lastErr = err;
          const st = err?.response?.status;
          if (st !== 404 && st !== 403 && st !== 401) break;
        }
      }
      if (resolved) {
        setAssignableEmployees(resolved.filter((e: any) => e.user_id !== user?.id && e.id !== user?.id));
      } else if (teamMembers.length > 0) {
        setAssignableEmployees(filterLocal(teamMembers));
      } else {
        setAssignableEmployees([]);
        setAssignError(lastErr?.response?.data?.message || 'Unable to load assignable employees.');
      }
    } catch (err: any) {
      console.warn('Failed to load assignable employees:', err?.message || err);
      setAssignableEmployees([]);
      setAssignError(err?.response?.data?.message || 'Unable to load assignable employees.');
    } finally {
      setAssignLoading(false);
    }
  };

  const handleOpenAssignModal = (app: any) => {
    setAssignTargetApp(app);
    setSelectedEmployee(null);
    setAssignNotes('');
    setAssignSearch('');
    setAssignError('');
    setAssignModalVisible(true);
    fetchAssignableEmployees('');
  };

  const handleConfirmAssign = async () => {
    if (!assignTargetApp || !selectedEmployee) {
      Alert.alert('Assign', 'Please select an employee to assign this application to.');
      return;
    }
    try {
      setAssignSubmitting(true);
      const targetEmpId = selectedEmployee.id || selectedEmployee.employee_id || selectedEmployee.user_id;
      const appId = encodeURIComponent(String(assignTargetApp.id || assignTargetApp._id));
      const payload = {
        target_employee_id: targetEmpId,
        target_user_id: selectedEmployee.user_id || undefined,
        assigned_to: selectedEmployee.user_id || targetEmpId,
        notes: assignNotes,
      };
      const postEndpoints = [
        `/applications/${appId}/assign-employee`,
        `/applications/${appId}/assign-sales-executive`,
        `/admin/applications/${appId}/assign-sales-executive`,
        `/applications/${appId}/assign`,
      ];
      let res: any = null;
      let lastErr: any = null;
      for (const ep of postEndpoints) {
        try {
          res = await apiClient.post(ep, payload);
          break;
        } catch (err: any) {
          lastErr = err;
          if (err?.response?.status !== 404) throw err;
        }
      }
      if (!res) throw lastErr;
      if (res.data?.success) {
        Alert.alert('Success', res.data.message || `Assigned to ${selectedEmployee.full_name || selectedEmployee.name} successfully!`);
        setAssignModalVisible(false);
        load(true);
      } else {
        Alert.alert('Assign', res.data?.message || 'Assignment failed.');
      }
    } catch (err: any) {
      Alert.alert('Assign', err?.response?.data?.message || err?.message || 'Failed to assign application.');
    } finally {
      setAssignSubmitting(false);
    }
  };

  const bulkUpdate = async () => {
    if (!bulkStatus || selected.length === 0) return;
    try {
      await apiClient.patch('/applications/bulk-status', { application_ids: selected, status: bulkStatus });
      Alert.alert('Success', 'Status updated'); setSelected([]); setBulkStatus(''); load(true);
    } catch (e: any) { Alert.alert('Error', e?.response?.data?.message || 'Bulk update failed'); }
  };

  const exportCsv = async () => {
    if (!sorted.length) {
      Alert.alert('Export', 'No applications to export.');
      return;
    }
    try {
      const { csv, filename } = buildApplicationsExportCsv(sorted, { user });
      await exportCsvFile(filename, csv, 'Export Applications CSV');
    } catch (e: any) {
      Alert.alert('Export Failed', e?.message || 'Could not export applications');
    }
  };

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  // Website parity: KPI funnel cards (clickable filters)
  const kpis = [
    { label: 'Total Leads', val: sorted.length, color: '#0D5CAB', commKey: '', statusKey: '' },
    { label: isEmployeeRole ? 'Incentive Pending' : 'Commission Pending', val: sorted.filter(a => ['pending', 'unpaid', 'initiated', 'due'].includes(String(a.commission_status || '').toLowerCase())).length, color: '#F59E0B', commKey: 'pending', statusKey: '' },
    { label: isEmployeeRole ? 'Incentive Received' : 'Commission Received', val: sorted.filter(a => ['released', 'paid', 'received', 'credited', 'commission_released', 'commission_received'].includes(String(a.commission_status || '').toLowerCase())).length, color: '#06B6D4', commKey: 'credited', statusKey: '' },
    { label: 'Rejected', val: sorted.filter(a => String(a.status || '').toLowerCase() === 'rejected').length, color: '#EF4444', commKey: '', statusKey: 'rejected' },
  ];
  const kpiActive = (k: any) => k.commKey ? commFilter === k.commKey : (statusFilter === k.statusKey && !commFilter);
  const tapKpi = (k: any) => {
    if (k.commKey) { setCommFilter(commFilter === k.commKey ? '' : k.commKey); setStatusFilter(''); }
    else { setStatusFilter(statusFilter === k.statusKey && k.statusKey ? '' : k.statusKey); setCommFilter(''); }
  };

  if (loading) {
    return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="large" color="#0D5CAB" /></View>;
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingBottom: spacing.sm, paddingTop: Math.max(insets.top, spacing.md) + 4, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.border }}>
        <TouchableOpacity onPress={() => router.back()} style={{ padding: 6, marginRight: 8 }}>
          <Icon name="arrow-left" size={20} color={C.text} />
        </TouchableOpacity>
        <Text style={{ flex: 1, fontSize: isCompact ? 16 : 18, fontWeight: '800', color: C.text }} numberOfLines={1}>Applications{scope ? ` (${scope})` : ''}</Text>
        <TouchableOpacity onPress={() => setShowFilter(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 8 }}>
          <Icon name="options" size={13} color={C.text} />
          <Text style={{ fontSize: 11, fontWeight: '700', color: C.text }}>Filter</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setImportOpen(true)} accessibilityRole="button" accessibilityLabel="Import applications from CSV" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 8 }}>
          <Icon name="upload-cloud" size={13} color={C.text} />
          <Text style={{ fontSize: 11, fontWeight: '700', color: C.text }}>Import</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={exportCsv} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: themeColor, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
          <Icon name="download" size={13} color="#fff" />
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>CSV</Text>
        </TouchableOpacity>
      </View>

      <ImportApplicationsModal visible={importOpen} onClose={() => setImportOpen(false)} onImported={() => load(true)} />

      {/* Category pills — same as website */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.md, gap: 8, paddingVertical: 10 }}>
        {CATEGORY_PILLS.map(cat => {
          const active = (categoryFilter || 'all') === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              onPress={() => { setCategoryFilter(cat.id === 'all' ? '' : cat.id); setPage(1); }}
              style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 99, borderWidth: 1.5, borderColor: active ? '#0D5CAB' : C.border, backgroundColor: active ? '#0D5CAB' : C.card }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: active ? '800' : '600', color: active ? '#fff' : C.textLight }}>{cat.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* KPI funnel cards — clickable, same as website */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.md, gap: 8, marginBottom: 4 }}>
        {kpis.map(k => {
          const active = kpiActive(k);
          return (
            <TouchableOpacity
              key={k.label}
              onPress={() => tapKpi(k)}
              style={{ flexBasis: '47%', flexGrow: 1, alignItems: 'center', backgroundColor: C.card, borderRadius: 12, borderWidth: 1.5, borderColor: active ? k.color : C.border, borderLeftWidth: 4, borderLeftColor: k.color, paddingVertical: 10, paddingHorizontal: 6 }}
            >
              <Text style={{ fontSize: 9, fontWeight: '800', color: C.textLight, textTransform: 'uppercase', letterSpacing: 0.4 }} numberOfLines={1}>{k.label}</Text>
              <Text style={{ fontSize: 17, fontWeight: '900', color: k.color, marginTop: 2 }}>{k.val}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Persistent search — same as website search bar */}
      <View style={{ paddingHorizontal: spacing.md, paddingVertical: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 10 }}>
          <Icon name="search" size={15} color={C.textLight} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by customer name, mobile, app #, bank application number, or bank..."
            placeholderTextColor={C.textLight}
            style={{ flex: 1, paddingVertical: 9, paddingHorizontal: 8, fontSize: 12.5, color: C.text }}
            returnKeyType="search"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')}><Icon name="x" size={14} color={C.textLight} /></TouchableOpacity>
          )}
        </View>
      </View>

      {/* Bulk bar */}
      {selected.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.md, paddingVertical: 8, backgroundColor: isDark ? '#172033' : '#EBF3FB' }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, flex: 1 }}>{selected.length} selected</Text>
          <TextInput value={bulkStatus} onChangeText={setBulkStatus} placeholder="new status" placeholderTextColor={C.textLight} style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5, fontSize: 12, color: C.text, width: 110 }} />
          <TouchableOpacity onPress={bulkUpdate} style={{ backgroundColor: '#0D5CAB', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 }}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Update</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Applications list (responsive mobile cards on portrait, table on tablet) */}
      {paged.length === 0 ? (
        <View style={{ alignItems: 'center', paddingVertical: 60 }}>
          <Icon name="inbox" size={40} color={C.textLight} />
          <Text style={{ marginTop: 10, color: C.textLight, fontWeight: '600' }}>No applications found</Text>
          <Text style={{ fontSize: 11, color: C.textLight, marginTop: 4 }}>Try adjusting your search query or status filters</Text>
        </View>
      ) : (
        <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} colors={[themeColor]} />} contentContainerStyle={{ paddingBottom: 110 }}>
          {!isTablet ? (
            <View style={{ paddingHorizontal: spacing.md, gap: 10 }}>
              {paged.map((a: any, idx: number) => {
                const appId = a.id || a._id;
                const appNo = a.app_number || a.application_no || a.application_id;
                const badge = statusBadge(a.status);
                const proc = processBadge(a.process_by, a.process_type);
                const isSel = selected.includes(appId);
                return (
                  <View key={appId || appNo || idx} style={{ borderRadius: 14, borderWidth: 1, borderColor: isSel ? themeColor : C.border, backgroundColor: C.card, padding: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                      <TouchableOpacity onPress={() => setSelected(prev => isSel ? prev.filter(x => x !== appId) : [...prev, appId])} style={{ marginRight: 8 }} hitSlop={8}>
                        <View style={{ width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, borderColor: isSel ? themeColor : C.border, backgroundColor: isSel ? themeColor : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                          {isSel && <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>✓</Text>}
                        </View>
                      </TouchableOpacity>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: themeColor }}>#{appNo || '—'}</Text>
                        <Text style={{ fontSize: 10, color: C.textLight }}>{fmtDate(a.created_at)}</Text>
                      </View>
                      <View style={{ backgroundColor: badge.color + '18', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, borderWidth: 1, borderColor: badge.color + '40' }}>
                        <Text style={{ fontSize: 10, fontWeight: '800', color: badge.color }}>{badge.label}</Text>
                      </View>
                    </View>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.text }}>{a.customer_name || a.full_name || '—'}</Text>
                    <Text style={{ fontSize: 11.5, color: C.textLight, marginBottom: 6 }}>{a.mobile || a.customer_mobile || '—'} • {a.product_name || 'Application'}</Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <View style={{ backgroundColor: proc.color + '18', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: proc.color + '40' }}>
                        <Text style={{ fontSize: 9.5, fontWeight: '800', color: proc.color }}>{proc.label}</Text>
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: Number(a.commission_amount) > 0 ? '#0D5CAB' : C.textLight }}>{inr(a.commission_amount)}</Text>
                    </View>
                    {/* Website order & labels: Assign -> Share -> View -> Track -> Remark */}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
                      {[
                        { icon: 'user-plus', color: '#6366F1', bg: '#6366F115', label: 'Assign', fn: () => handleOpenAssignModal(a) },
                        { icon: sharingId === String(appId) ? 'time' : 'share-2', color: '#10B981', bg: '#10B98115', label: 'Share', fn: () => handleShare(a), disabled: sharingId === String(appId) },
                        { icon: 'eye', color: '#10B981', bg: '#10B98115', label: 'View', fn: () => openDrawer(a, 'overview') },
                        { icon: 'time', color: '#8B5CF6', bg: '#8B5CF615', label: 'Track', fn: () => openDrawer(a, 'timeline') },
                        { icon: 'create', color: '#EA580C', bg: '#EA580C12', label: 'Remark', fn: () => openDrawer(a, 'remark') },
                      ].map(btn => (
                        <TouchableOpacity
                          key={btn.label}
                          onPress={btn.fn}
                          disabled={btn.disabled}
                          style={{ flexGrow: 1, minWidth: isCompact ? '30%' : undefined, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: btn.bg, borderWidth: 1, borderColor: btn.color + '40', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8 }}
                        >
                          <Icon name={btn.icon as any} size={12.5} color={btn.color} />
                          <Text style={{ fontSize: 11, fontWeight: '800', color: btn.color }}>{btn.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ minWidth: 940 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: isDark ? 'rgba(27,116,187,0.18)' : '#EBF3FB', borderRadius: 8, marginBottom: 4 }}>
                <View style={{ width: 28 }} />
                {[['App #', 1.1], ['Process', 1], ['Customer', 1.2], ['Product', 1.3], ['Status', 1], [isEmployeeRole ? 'Incentive' : 'Commission', 0.9], ['Actions', 2.4]].map(([h, f]: any) => (
                  <Text key={h} style={{ flex: f, fontSize: 11, fontWeight: '800', color: isDark ? '#94A3B8' : '#475569', textTransform: 'uppercase' }}>{h}</Text>
                ))}
              </View>
              {paged.map((a: any, idx: number) => {
                const appId = a.id || a._id;
                const appNo = a.app_number || a.application_no || a.application_id;
                const badge = statusBadge(a.status);
                const proc = processBadge(a.process_by, a.process_type);
                const isSel = selected.includes(appId);
                return (
                  <View key={appId || appNo || idx} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, marginBottom: 4, borderWidth: 1, borderColor: isSel ? themeColor : C.border, backgroundColor: idx % 2 === 0 ? C.card : (isDark ? '#172033' : '#F8FAFC'), gap: 6 }}>
                    <TouchableOpacity style={{ width: 28 }} onPress={() => setSelected(prev => isSel ? prev.filter(x => x !== appId) : [...prev, appId])}>
                      <View style={{ width: 16, height: 16, borderRadius: 4, borderWidth: 1.5, borderColor: isSel ? themeColor : C.border, backgroundColor: isSel ? themeColor : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                        {isSel && <Text style={{ color: '#fff', fontSize: 10, fontWeight: '900' }}>✓</Text>}
                      </View>
                    </TouchableOpacity>
                    {/* App # + bank app no + date + assignment */}
                    <View style={{ flex: 1.1 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: C.text }}>#{appNo || '—'}</Text>
                      {(a.bank_application_number || a.bank_ref_number) ? (
                        <Text style={{ fontSize: 9, fontWeight: '700', color: themeColor, marginTop: 1 }}>Bank No: {a.bank_application_number || a.bank_ref_number}</Text>
                      ) : null}
                      <Text style={{ fontSize: 9, color: C.textLight, marginTop: 1 }}>{fmtDate(a.created_at)}</Text>
                      {a.assigned_to_name ? (
                        <Text style={{ fontSize: 9, fontWeight: '700', color: a.assigned_to_user_id ? '#92400E' : '#166534', marginTop: 2 }} numberOfLines={1}>
                          {a.assigned_to_user_id ? `→ ${a.assigned_to_name}` : `Assigned by: ${a.assigned_by_name || 'Staff'}`}
                        </Text>
                      ) : null}
                    </View>
                    {/* Process */}
                    <View style={{ flex: 1, alignItems: 'flex-start' }}>
                      <View style={{ backgroundColor: proc.color + '18', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: proc.color + '40' }}>
                        <Text style={{ fontSize: 9, fontWeight: '800', color: proc.color }} numberOfLines={1}>{proc.label}</Text>
                      </View>
                    </View>
                    {/* Customer */}
                    <View style={{ flex: 1.2 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: C.text }} numberOfLines={1}>{a.customer_name || a.full_name || '—'}</Text>
                      <Text style={{ fontSize: 10, color: C.textLight }}>{a.mobile || a.customer_mobile || '—'}</Text>
                    </View>
                    {/* Product */}
                    <View style={{ flex: 1.3 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: C.text }} numberOfLines={1}>{a.product_name || '—'}</Text>
                      <Text style={{ fontSize: 10, color: C.textLight }} numberOfLines={1}>{a.bank_name || a.bank_code || ''}</Text>
                    </View>
                    {/* Status */}
                    <View style={{ flex: 1, alignItems: 'flex-start' }}>
                      <View style={{ backgroundColor: badge.color + '18', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 99 }}>
                        <Text style={{ fontSize: 9, fontWeight: '800', color: badge.color }} numberOfLines={1}>{badge.label}</Text>
                      </View>
                    </View>
                    {/* Commission */}
                    <View style={{ flex: 0.9 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: Number(a.commission_amount) > 0 ? '#0D5CAB' : C.textLight }}>{inr(a.commission_amount)}</Text>
                      <Text style={{ fontSize: 9, fontWeight: '700', color: C.textLight }} numberOfLines={1}>{a.commission_status || '—'}</Text>
                    </View>
                    {/* Actions — Website order & labels: Assign -> Share -> View -> Track -> Remark */}
                    <View style={{ flex: 2.4, flexDirection: 'row', gap: 5, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      {[
                        { icon: 'user-plus', color: '#6366F1', bg: '#6366F115', label: 'Assign', fn: () => handleOpenAssignModal(a) },
                        { icon: sharingId === String(appId) ? 'time' : 'share-2', color: '#10B981', bg: '#10B98115', label: 'Share', fn: () => handleShare(a), disabled: sharingId === String(appId) },
                        { icon: 'eye', color: '#10B981', bg: '#10B98115', label: 'View', fn: () => openDrawer(a, 'overview') },
                        { icon: 'time', color: '#8B5CF6', bg: '#8B5CF615', label: 'Track', fn: () => openDrawer(a, 'timeline') },
                        { icon: 'create', color: '#EA580C', bg: '#EA580C12', label: 'Remark', fn: () => openDrawer(a, 'remark') },
                      ].map(btn => (
                        <TouchableOpacity
                          key={btn.label}
                          onPress={btn.fn}
                          disabled={btn.disabled}
                          style={{ paddingHorizontal: 7, paddingVertical: 5, borderRadius: 7, backgroundColor: btn.bg, borderWidth: 1, borderColor: btn.color + '40', flexDirection: 'row', alignItems: 'center', gap: 3 }}
                        >
                          <Icon name={btn.icon as any} size={12} color={btn.color} />
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: btn.color }}>{btn.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          </ScrollView>
          )}
          {/* Pagination — same as website */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, paddingBottom: 100, flexWrap: 'wrap', gap: 8, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: C.textLight }}>Show:</Text>
              {[10, 15, 25, 50].map(n => (
                <TouchableOpacity key={n} onPress={() => { setPageSize(n); setPage(1); }} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: pageSize === n ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: pageSize === n ? '#fff' : C.text }}>{n}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={{ fontSize: 12, fontWeight: '700', color: C.text }}>
              {((safePage - 1) * pageSize) + 1}-{Math.min(safePage * pageSize, sorted.length)} of {sorted.length}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity disabled={safePage <= 1} onPress={() => setPage(p => Math.max(1, p - 1))} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: safePage <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : '#0D5CAB' }}>
                <Text style={{ color: safePage <= 1 ? C.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Prev</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 12, fontWeight: '800', color: C.text, alignSelf: 'center' }}>Page {safePage} of {totalPages}</Text>
              <TouchableOpacity disabled={safePage >= totalPages} onPress={() => setPage(p => Math.min(totalPages, p + 1))} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: safePage >= totalPages ? (isDark ? '#1E293B' : '#E2E8F0') : '#0D5CAB' }}>
                <Text style={{ color: safePage >= totalPages ? C.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      )}

      {/* Filter popup — same fields as website */}
      <Modal visible={showFilter} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '75%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>Filters</Text>
              <TouchableOpacity onPress={() => setShowFilter(false)}><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: C.textLight, marginBottom: 6 }}>{sorted.length} applications found</Text>
              {[
                ['Status', <View key="st" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>{STATUSES.map(s => <TouchableOpacity key={s} onPress={() => setStatusFilter(s)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: statusFilter === s ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: statusFilter === s ? '#fff' : C.text }}>{s ? s.replace(/_/g, ' ') : 'All'}</Text></TouchableOpacity>)}</View>],
                [isEmployeeRole ? 'Incentive' : 'Commission', <View key="c" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>{COMM_STATUSES.map(s => <TouchableOpacity key={s} onPress={() => setCommFilter(s)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: commFilter === s ? '#7C3AED' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: commFilter === s ? '#fff' : C.text }}>{s === 'credited' ? 'Released' : (s || 'All')}</Text></TouchableOpacity>)}</View>],
                ['Category', <View key="cat" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>{CATEGORY_PILLS.map(c => <TouchableOpacity key={c.id} onPress={() => setCategoryFilter(c.id === 'all' ? '' : c.id)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: (categoryFilter || 'all') === c.id ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: (categoryFilter || 'all') === c.id ? '#fff' : C.text }}>{c.label}</Text></TouchableOpacity>)}</View>],
                ['Team Member', <View key="m" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                  <TouchableOpacity onPress={() => setMemberFilter('')} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: !memberFilter ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: !memberFilter ? '#fff' : C.text }}>All Team Members</Text></TouchableOpacity>
                  {teamMembers.slice(0, 10).map((m: any) => <TouchableOpacity key={m.id || m.employee_id || m.user_id} onPress={() => setMemberFilter(String(m.user_id || m.id || m.employee_id))} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: memberFilter === String(m.user_id || m.id || m.employee_id) ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: memberFilter === String(m.user_id || m.id || m.employee_id) ? '#fff' : C.text }}>{m.full_name || m.name || m.email}</Text></TouchableOpacity>)}
                </View>],
              ].map(([label, el]: any) => (
                <View key={label} style={{ marginBottom: 4 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>{label}</Text>
                  {el}
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity onPress={() => setShowFilter(false)} style={{ backgroundColor: '#0D5CAB', borderRadius: 8, paddingVertical: 10, alignItems: 'center', marginTop: 8 }}>
              <Text style={{ color: '#fff', fontWeight: '800' }}>Apply</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Details modal — Website 100% parity */}
      <ApplicationDetailModal
        visible={!!drawerApp}
        app={drawerApp}
        detail={drawerDetail}
        timeline={drawerTimeline}
        docs={drawerDocs}
        loading={drawerLoading}
        initialTab={drawerTab}
        themeColor={themeColor}
        isEmployeeRole={isEmployeeRole}
        isDark={isDark}
        onClose={() => setDrawerApp(null)}
        onShare={handleShare}
        onRefresh={() => load(true)}
      />

      {/* Assign-to-Employee Modal */}
      <Modal visible={assignModalVisible} transparent animationType="slide" onRequestClose={() => setAssignModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '85%', padding: spacing.md, maxWidth: isTablet ? 560 : undefined, alignSelf: isTablet ? 'center' : undefined, width: isTablet ? '92%' : undefined }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>Assign Application</Text>
              <TouchableOpacity onPress={() => setAssignModalVisible(false)}><Text style={{ fontSize: 18, color: C.textLight, padding: 4 }}>✕</Text></TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#0F172A' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 10, marginBottom: 10 }}>
              <Icon name="search" size={14} color={C.textLight} />
              <TextInput
                value={assignSearch}
                onChangeText={(txt) => {
                  setAssignSearch(txt);
                  fetchAssignableEmployees(txt);
                }}
                placeholder="Search employee by name, code, or mobile..."
                placeholderTextColor={C.textLight}
                style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 8, fontSize: 12.5, color: C.text }}
              />
              {assignSearch.length > 0 && (
                <TouchableOpacity onPress={() => { setAssignSearch(''); fetchAssignableEmployees(''); }}>
                  <Icon name="x" size={14} color={C.textLight} />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView style={{ maxHeight: Math.min(height * 0.36, 300) }} showsVerticalScrollIndicator={false}>
              {assignLoading ? (
                <ActivityIndicator size="large" color={themeColor} style={{ marginVertical: 20 }} />
              ) : assignError && assignableEmployees.length === 0 ? (
                <View style={{ alignItems: 'center', paddingVertical: 24, gap: 8 }}>
                  <Text style={{ color: '#EF4444', textAlign: 'center', fontSize: 12 }}>{assignError}</Text>
                  <TouchableOpacity onPress={() => fetchAssignableEmployees(assignSearch)} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: themeColor }}>
                    <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : assignableEmployees.length === 0 ? (
                <Text style={{ color: C.textLight, textAlign: 'center', paddingVertical: 30, fontSize: 12 }}>No assignable employees found</Text>
              ) : (
                assignableEmployees.map((emp: any) => {
                  const isSel = selectedEmployee?.id === emp.id || selectedEmployee?.user_id === emp.user_id;
                  return (
                    <TouchableOpacity
                      key={emp.id || emp.user_id || emp.employee_id}
                      onPress={() => setSelectedEmployee(emp)}
                      style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, backgroundColor: isSel ? themeColor : (isDark ? '#1E293B' : '#F1F5F9'), marginBottom: 6 }}
                      activeOpacity={0.7}
                    >
                      <View>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: isSel ? '#fff' : C.text }}>{emp.full_name || emp.name || emp.email}</Text>
                        {emp.designation && <Text style={{ fontSize: 10, color: isSel ? '#fff' : C.textLight }}>{emp.designation}</Text>}
                      </View>
                      {emp.employee_id && <Text style={{ fontSize: 11, fontWeight: '700', color: isSel ? '#fff' : themeColor }}>{emp.employee_id}</Text>}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            <TextInput
              value={assignNotes}
              onChangeText={setAssignNotes}
              placeholder="Notes (optional)"
              placeholderTextColor={C.textLight}
              style={{ backgroundColor: isDark ? '#0F172A' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 10, fontSize: 13, color: C.text, marginTop: 10, marginBottom: 10 }}
            />

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity onPress={() => setAssignModalVisible(false)} style={{ flex: 1, paddingVertical: 11, borderRadius: 8, borderWidth: 1, borderColor: C.border, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: C.text }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleConfirmAssign} disabled={assignSubmitting} style={{ flex: 2, paddingVertical: 11, borderRadius: 8, backgroundColor: themeColor, alignItems: 'center', opacity: assignSubmitting ? 0.6 : 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#fff' }}>{assignSubmitting ? 'Assigning...' : 'Assign'}</Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </View>
  );
}

const styles = {};
