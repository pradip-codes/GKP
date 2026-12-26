import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, TextInput,
  ActivityIndicator, Modal, RefreshControl, Alert, Share, useWindowDimensions,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import apiClient from '../../services/api';
import { fetchPartnerApplications, clearPartnerLeadsCache, describeLoadError, PartnerApplicationPage } from '../../services/partnerApplications.service';
import { lightColors as colors, darkColors } from '../../theme/colors';
import { useAuth } from '../../contexts/AuthContext';
import { buildApplicationsExportCsv, exportCsvFile } from '../../utils/csvExport';
import { ApplicationDetailModal, DetailModalTab } from '../../components/ApplicationDetailModal';

const inr = (n: any) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// Same status/commission option sets as the website PartnerApplications page
const STATUSES = ['', 'pending', 'details_submitted', 'operational_verified', 'approved', 'commission_received', 'rejected', 'cancelled'];
// 'released' also matches credited, paid and approved on the server
const COMM_STATUSES = ['', 'pending', 'released'];
const EXPORT_PAGE_SIZE = 200; // server maximum per request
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
  const isTablet = width >= 768;
  const isCompact = width < 380;
  const isEmployeeRole = String(user?.role || '').toUpperCase() === 'EMPLOYEE';
  const themeColor = isEmployeeRole ? '#0D5CAB' : '#0D5CAB';
  const C = isDark ? darkColors : colors;

  const [applications, setApplications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<{ total?: number; pending?: number; released?: number; rejected?: number }>({});
  const [exporting, setExporting] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [commFilter, setCommFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [showFilter, setShowFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [drawerApp, setDrawerApp] = useState<any>(null);
  const [drawerTab, setDrawerTab] = useState<DetailModalTab>('overview');
  const [drawerDetail, setDrawerDetail] = useState<any>(null);
  const [drawerTimeline, setDrawerTimeline] = useState<any[]>([]);
  const [drawerDocs, setDrawerDocs] = useState<any[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Assign-to-employee modal (Website order: Assign is the first button)
  // Partners and their team members cannot assign applications to staff
  const canAssign = !['PARTNER', 'TEAM_MEMBER'].includes(String(user?.role || '').toUpperCase());
  const [assignModalVisible, setAssignModalVisible] = useState(false);
  const [assignTargetApp, setAssignTargetApp] = useState<any>(null);
  const [assignableEmployees, setAssignableEmployees] = useState<any[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null);
  const [assignNotes, setAssignNotes] = useState('');
  const [assignSearch, setAssignSearch] = useState('');
  const [assignError, setAssignError] = useState('');
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignSubmitting, setAssignSubmitting] = useState(false);

  const fetchPage = useCallback((params: Record<string, any>, onFirst?: (page: PartnerApplicationPage) => void) =>
    fetchPartnerApplications({ ...params, scope: scope || undefined }, onFirst), [scope]);

  const filters = React.useMemo(() => ({
    search: search || undefined,
    status: statusFilter || undefined,
    commission_status: commFilter || undefined,
    category: categoryFilter || undefined,
    member_id: memberFilter || undefined,
  }), [search, statusFilter, commFilter, categoryFilter, memberFilter]);

  // Only the newest request may update the list, so a slow old search cannot overwrite it
  const requestId = useRef(0);
  const load = useCallback(async (isRefresh = false) => {
    const id = ++requestId.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const show = (result: PartnerApplicationPage) => {
        if (id !== requestId.current) return;
        setApplications(result.list);
        setTotal(result.total);
        setLoadError('');
        setLoading(false);
      };
      show(await fetchPage({ ...filters, page, limit: pageSize }, show));
    } catch (e: any) {
      if (id === requestId.current) {
        console.warn('Applications list failed:', e?.code, e?.response?.status, e?.message);
        setLoadError(describeLoadError(e));
      }
    } finally {
      if (id === requestId.current) { setLoading(false); setRefreshing(false); }
    }
  }, [fetchPage, filters, page, pageSize]);

  // Card totals come from the server and do not depend on the filters in use
  // They wait for the list and go one at a time, so they never slow it down
  const listRequest = useRef<Promise<void>>(Promise.resolve());
  const countsId = useRef(0);
  const loadCounts = useCallback(async () => {
    const id = ++countsId.current;
    await listRequest.current;
    const cards: [string, Record<string, any>][] = [
      ['total', {}], ['pending', { commission_status: 'pending' }], ['released', { commission_status: 'released' }], ['rejected', { status: 'rejected' }],
    ];
    for (const [key, params] of cards) {
      if (id !== countsId.current) return;
      const value = await fetchPage({ ...params, limit: 1 }).then((r) => r.total).catch(() => undefined);
      if (id === countsId.current) setCounts((prev) => ({ ...prev, [key]: value }));
    }
  }, [fetchPage]);

  const reload = () => { clearPartnerLeadsCache(); listRequest.current = load(true); loadCounts(); };

  // On focus, so a lead added on another screen shows up when the partner comes back
  useFocusEffect(useCallback(() => clearPartnerLeadsCache, []));
  useFocusEffect(useCallback(() => { listRequest.current = load(); }, [load]));
  useFocusEffect(useCallback(() => { loadCounts(); return () => { countsId.current += 1; }; }, [loadCounts]));

  // Any filter change starts again from page 1
  const withPageReset = <T,>(setter: (value: T) => void) => (value: T) => { setter(value); setPage(1); };
  const changeStatus = withPageReset(setStatusFilter);
  const changeComm = withPageReset(setCommFilter);
  const changeCategory = withPageReset(setCategoryFilter);
  const changeMember = withPageReset(setMemberFilter);

  // Search once typing pauses
  useEffect(() => {
    const next = searchText.trim();
    if (next === search) return;
    const timer = setTimeout(() => { setSearch(next); setPage(1); }, 400);
    return () => clearTimeout(timer);
  }, [searchText, search]);

  useEffect(() => {
    apiClient.get('/partner/team-members').then(r => {
      const b = r.data?.data ?? r.data; const i = b?.data ?? b;
      setTeamMembers(Array.isArray(i) ? i : (i?.members || i?.team || []));
    }).catch(() => {});
  }, []);

  // A lead has no application record yet, so it opens on the lead page (where it can be converted)
  const openLead = (lead: any) => router.push({ pathname: '/(app)/lead-details', params: { id: lead.id } });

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
        reload();
      } else {
        Alert.alert('Assign', res.data?.message || 'Assignment failed.');
      }
    } catch (err: any) {
      Alert.alert('Assign', err?.response?.data?.message || err?.message || 'Failed to assign application.');
    } finally {
      setAssignSubmitting(false);
    }
  };

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      // Every application matching the filters, not only the page on screen
      const rows: any[] = [];
      for (let p = 1; ; p += 1) {
        const result = await fetchPage({ ...filters, page: p, limit: EXPORT_PAGE_SIZE });
        rows.push(...result.list);
        if (!result.list.length || rows.length >= result.total) break;
      }
      if (!rows.length) {
        Alert.alert('Export', 'No applications to export.');
        return;
      }
      const { csv, filename } = buildApplicationsExportCsv(rows, { user });
      await exportCsvFile(filename, csv, 'Export Applications CSV');
    } catch (e: any) {
      Alert.alert('Export Failed', e?.response?.data?.message || e?.message || 'Could not export applications');
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // Totals in the blue box (tap to filter)
  const money = isEmployeeRole ? 'Incentive' : 'Commission';
  const totalKpi = { label: 'Total Leads', val: counts.total, commKey: '', statusKey: '' };
  const kpis = [
    { label: `${money} Pending`, val: counts.pending, color: '#FCD34D', commKey: 'pending', statusKey: '' },
    { label: `${money} Received`, val: counts.released, color: '#6EE7B7', commKey: 'released', statusKey: '' },
    { label: 'Rejected', val: counts.rejected, color: '#FCA5A5', commKey: '', statusKey: 'rejected' },
  ];
  const kpiActive = (k: any) => k.commKey ? commFilter === k.commKey : (statusFilter === k.statusKey && !commFilter);
  const tapKpi = (k: any) => {
    const off = kpiActive(k);
    changeComm(off ? '' : k.commKey);
    changeStatus(off ? '' : k.statusKey);
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.border }}>
        <TouchableOpacity onPress={() => router.back()} style={{ padding: 6, marginRight: 8 }}>
          <Icon name="arrow-left" size={20} color={C.text} />
        </TouchableOpacity>
        <Text style={{ flex: 1, fontSize: isCompact ? 16 : 18, fontWeight: '800', color: C.text }} numberOfLines={1}>Applications{scope ? ` (${scope})` : ''}</Text>
        <TouchableOpacity onPress={() => setShowFilter(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 8 }}>
          <Icon name="options" size={13} color={C.text} />
          <Text style={{ fontSize: 11, fontWeight: '700', color: C.text }}>Filter</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={exportCsv} disabled={exporting} accessibilityRole="button" accessibilityLabel="Export applications as CSV" style={{ opacity: exporting ? 0.6 : 1, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: themeColor, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
          <Icon name="download" size={13} color="#fff" />
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>{exporting ? 'Exporting...' : 'Export'}</Text>
        </TouchableOpacity>
      </View>

      {/* The whole page scrolls together, so small screens keep room for the list */}
      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} colors={[themeColor]} />}
        contentContainerStyle={{ paddingBottom: 24 }}
      >

      {/* Totals, in the same style as the wallet's balance box */}
      <View style={{ margin: spacing.md, marginBottom: 4, backgroundColor: '#0D5CAB', borderRadius: 24, padding: 18, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', width: 220, height: 220, borderRadius: 110, right: -70, top: -100, backgroundColor: 'rgba(255,255,255,0.09)' }} />
        <View style={{ position: 'absolute', width: 120, height: 120, borderRadius: 60, right: 70, top: 40, backgroundColor: 'rgba(255,255,255,0.06)' }} />
        <TouchableOpacity onPress={() => tapKpi(totalKpi)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`Total leads: ${counts.total ?? 'loading'}. Show all`} accessibilityState={{ selected: kpiActive(totalKpi) }} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontSize: 13.5, fontWeight: '600', color: '#E3EEF9' }}>{totalKpi.label}</Text>
            <Text style={{ fontSize: 38, lineHeight: 46, fontWeight: '800', color: '#FFFFFF' }}>{totalKpi.val?.toLocaleString('en-IN') ?? '–'}</Text>
          </View>
          <View style={{ width: 52, height: 52, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' }}>
            <Icon name="document-text" size={25} color="#FFFFFF" />
          </View>
        </TouchableOpacity>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
          {kpis.map((k) => {
            const active = kpiActive(k);
            return (
              <TouchableOpacity
                key={k.label}
                onPress={() => tapKpi(k)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={{ flex: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5, borderWidth: 1, borderColor: active ? '#FFFFFF' : 'transparent', backgroundColor: active ? '#083E7A' : 'rgba(8,62,122,0.55)' }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: k.color }} />
                  <Text style={{ flexShrink: 1, fontSize: 15, fontWeight: '800', color: '#FFFFFF' }} numberOfLines={1} adjustsFontSizeToFit>{k.val?.toLocaleString('en-IN') ?? '–'}</Text>
                </View>
                <Text style={{ fontSize: 11, lineHeight: 13, color: '#E3EEF9', marginTop: 1 }}>{k.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Category pills — same as website */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: spacing.md, gap: 8, paddingVertical: 10 }}>
        {CATEGORY_PILLS.map(cat => {
          const active = (categoryFilter || 'all') === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              onPress={() => changeCategory(cat.id === 'all' ? '' : cat.id)}
              style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 99, borderWidth: 1.5, borderColor: active ? '#0D5CAB' : C.border, backgroundColor: active ? '#0D5CAB' : C.card }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: active ? '800' : '600', color: active ? '#fff' : C.textLight }}>{cat.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Persistent search — same as website search bar */}
      <View style={{ paddingHorizontal: spacing.md, paddingVertical: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 10 }}>
          <Icon name="search" size={15} color={C.textLight} />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Search name, mobile or app #"
            placeholderTextColor={C.textLight}
            style={{ flex: 1, paddingVertical: 9, paddingHorizontal: 8, fontSize: 12.5, color: C.text }}
            returnKeyType="search"
          />
          {searchText.length > 0 && (
            <TouchableOpacity onPress={() => setSearchText('')}><Icon name="x" size={14} color={C.textLight} /></TouchableOpacity>
          )}
        </View>
      </View>

      {/* Applications list (responsive mobile cards on portrait, table on tablet) */}
      {loading && !refreshing ? (
        <ActivityIndicator size="large" color={themeColor} style={{ marginVertical: 60 }} />
      ) : loadError ? (
        <View style={{ alignItems: 'center', paddingVertical: 60, paddingHorizontal: spacing.md, gap: 12 }}>
          <Text style={{ color: '#EF4444', fontWeight: '600', textAlign: 'center' }}>{loadError}</Text>
          <TouchableOpacity onPress={reload} style={{ backgroundColor: themeColor, paddingHorizontal: 18, paddingVertical: 9, borderRadius: 8 }}>
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : applications.length === 0 ? (
        <View style={{ alignItems: 'center', paddingVertical: 60 }}>
          <Icon name="inbox" size={40} color={C.textLight} />
          <Text style={{ marginTop: 10, color: C.textLight, fontWeight: '600' }}>No applications found</Text>
          <Text style={{ fontSize: 11, color: C.textLight, marginTop: 4, textAlign: 'center' }}>
            {Object.values(filters).some(Boolean)
              ? 'Try adjusting your search query or status filters'
              : `Signed in as ${user?.full_name || user?.name || 'Partner'}${user?.mobile ? ` (${user.mobile})` : ''}. This account has no applications or leads yet.`}
          </Text>
        </View>
      ) : (
        <View>
          {!isTablet ? (
            <View style={{ paddingHorizontal: spacing.md, gap: 10 }}>
              {applications.map((a: any, idx: number) => {
                const appId = a.id || a._id;
                const appNo = a.app_number || a.application_no || a.application_id;
                const badge = statusBadge(a.status);
                const proc = processBadge(a.process_by, a.process_type);
                return (
                  <View key={appId || appNo || idx} style={{ borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, padding: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: themeColor }}>#{appNo || '—'}{a.is_lead ? '  • Lead' : ''}</Text>
                        {(a.bank_application_number || a.bank_ref_number) ? (
                          <Text style={{ fontSize: 10, fontWeight: '700', color: C.textLight }} numberOfLines={1}>Bank No: {a.bank_application_number || a.bank_ref_number}</Text>
                        ) : null}
                        <Text style={{ fontSize: 10, color: C.textLight }}>{fmtDate(a.created_at)}</Text>
                      </View>
                      <View style={{ backgroundColor: badge.color + '18', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, borderWidth: 1, borderColor: badge.color + '40' }}>
                        <Text style={{ fontSize: 10, fontWeight: '800', color: badge.color }}>{badge.label}</Text>
                      </View>
                    </View>
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.text }}>{a.customer_name || a.full_name || '—'}</Text>
                    <Text style={{ fontSize: 11.5, color: C.textLight, marginBottom: 6 }}>{[a.mobile || a.customer_mobile, a.product_name, a.bank_name].filter(Boolean).join(' • ') || '—'}</Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <View style={{ backgroundColor: proc.color + '18', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: proc.color + '40' }}>
                        <Text style={{ fontSize: 9.5, fontWeight: '800', color: proc.color }}>{proc.label}</Text>
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: Number(a.commission_amount) > 0 ? '#0D5CAB' : C.textLight }}>{inr(a.commission_amount)}</Text>
                    </View>
                    {/* Website order & labels: Assign -> Share -> View -> Track -> Remark */}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
                      {(a.is_lead ? [
                        { icon: 'eye', color: '#10B981', bg: '#10B98115', label: 'View Lead', fn: () => openLead(a), disabled: false },
                      ] : [
                        ...(canAssign ? [{ icon: 'user-plus', color: '#6366F1', bg: '#6366F115', label: 'Assign', fn: () => handleOpenAssignModal(a) }] : []),
                        { icon: sharingId === String(appId) ? 'time' : 'share-2', color: '#10B981', bg: '#10B98115', label: 'Share', fn: () => handleShare(a), disabled: sharingId === String(appId) },
                        { icon: 'eye', color: '#10B981', bg: '#10B98115', label: 'View', fn: () => openDrawer(a, 'overview') },
                        { icon: 'time', color: '#8B5CF6', bg: '#8B5CF615', label: 'Track', fn: () => openDrawer(a, 'timeline') },
                        { icon: 'create', color: '#EA580C', bg: '#EA580C12', label: 'Remark', fn: () => openDrawer(a, 'remark') },
                      ]).map(btn => (
                        <TouchableOpacity
                          key={btn.label}
                          onPress={btn.fn}
                          disabled={btn.disabled}
                          style={{ flexGrow: 1, flexBasis: '30%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: btn.bg, borderWidth: 1, borderColor: btn.color + '40', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8 }}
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
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.md }}>
            <View style={{ width: Math.max(940, width - spacing.md * 2) }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, backgroundColor: isDark ? 'rgba(27,116,187,0.18)' : '#EBF3FB', borderRadius: 8, marginBottom: 4 }}>
                {[['App #', 1.1], ['Process', 1], ['Customer', 1.2], ['Product', 1.3], ['Status', 1], [isEmployeeRole ? 'Incentive' : 'Commission', 0.9], ['Actions', 2.4]].map(([h, f]: any) => (
                  <Text key={h} style={{ flex: f, fontSize: 11, fontWeight: '800', color: isDark ? '#94A3B8' : '#475569', textTransform: 'uppercase' }}>{h}</Text>
                ))}
              </View>
              {applications.map((a: any, idx: number) => {
                const appId = a.id || a._id;
                const appNo = a.app_number || a.application_no || a.application_id;
                const badge = statusBadge(a.status);
                const proc = processBadge(a.process_by, a.process_type);
                return (
                  <View key={appId || appNo || idx} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, marginBottom: 4, borderWidth: 1, borderColor: C.border, backgroundColor: idx % 2 === 0 ? C.card : (isDark ? '#172033' : '#F8FAFC'), gap: 6 }}>
                    {/* App # + bank app no + date + assignment */}
                    <View style={{ flex: 1.1 }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: C.text }}>#{appNo || '—'}{a.is_lead ? '  • Lead' : ''}</Text>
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
                      {(a.is_lead ? [
                        { icon: 'eye', color: '#10B981', bg: '#10B98115', label: 'View Lead', fn: () => openLead(a), disabled: false },
                      ] : [
                        ...(canAssign ? [{ icon: 'user-plus', color: '#6366F1', bg: '#6366F115', label: 'Assign', fn: () => handleOpenAssignModal(a) }] : []),
                        { icon: sharingId === String(appId) ? 'time' : 'share-2', color: '#10B981', bg: '#10B98115', label: 'Share', fn: () => handleShare(a), disabled: sharingId === String(appId) },
                        { icon: 'eye', color: '#10B981', bg: '#10B98115', label: 'View', fn: () => openDrawer(a, 'overview') },
                        { icon: 'time', color: '#8B5CF6', bg: '#8B5CF615', label: 'Track', fn: () => openDrawer(a, 'timeline') },
                        { icon: 'create', color: '#EA580C', bg: '#EA580C12', label: 'Remark', fn: () => openDrawer(a, 'remark') },
                      ]).map(btn => (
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
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10, marginTop: 10, flexWrap: 'wrap', gap: 8, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: C.textLight }}>Show:</Text>
              {[10, 15, 25, 50].map(n => (
                <TouchableOpacity key={n} onPress={() => { setPageSize(n); setPage(1); }} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: pageSize === n ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: pageSize === n ? '#fff' : C.text }}>{n}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={{ fontSize: 12, fontWeight: '700', color: C.text }}>
              {((page - 1) * pageSize) + 1}-{(page - 1) * pageSize + applications.length} of {total}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity disabled={page <= 1} onPress={() => setPage(p => Math.max(1, p - 1))} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: page <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : '#0D5CAB' }}>
                <Text style={{ color: page <= 1 ? C.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Prev</Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 12, fontWeight: '800', color: C.text, alignSelf: 'center' }}>Page {page} of {totalPages}</Text>
              <TouchableOpacity disabled={page >= totalPages} onPress={() => setPage(p => Math.min(totalPages, p + 1))} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: page >= totalPages ? (isDark ? '#1E293B' : '#E2E8F0') : '#0D5CAB' }}>
                <Text style={{ color: page >= totalPages ? C.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
      </ScrollView>

      {/* Filter popup — same fields as website */}
      <Modal visible={showFilter} transparent animationType="slide" onRequestClose={() => setShowFilter(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, maxHeight: '75%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>Filters</Text>
              <TouchableOpacity onPress={() => setShowFilter(false)}><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: C.textLight, marginBottom: 6 }}>{total} applications found</Text>
              {[
                ['Status', <View key="st" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>{STATUSES.map(s => <TouchableOpacity key={s} onPress={() => changeStatus(s)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: statusFilter === s ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: statusFilter === s ? '#fff' : C.text }}>{s ? s.replace(/_/g, ' ') : 'All'}</Text></TouchableOpacity>)}</View>],
                [isEmployeeRole ? 'Incentive' : 'Commission', <View key="c" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>{COMM_STATUSES.map(s => <TouchableOpacity key={s} onPress={() => changeComm(s)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: commFilter === s ? '#7C3AED' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: commFilter === s ? '#fff' : C.text }}>{s ? s.charAt(0).toUpperCase() + s.slice(1) : 'All'}</Text></TouchableOpacity>)}</View>],
                ['Category', <View key="cat" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>{CATEGORY_PILLS.map(c => <TouchableOpacity key={c.id} onPress={() => changeCategory(c.id === 'all' ? '' : c.id)} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: (categoryFilter || 'all') === c.id ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: (categoryFilter || 'all') === c.id ? '#fff' : C.text }}>{c.label}</Text></TouchableOpacity>)}</View>],
                ['Team Member', <View key="m" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                  <TouchableOpacity onPress={() => changeMember('')} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: !memberFilter ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: !memberFilter ? '#fff' : C.text }}>All Team Members</Text></TouchableOpacity>
                  {teamMembers.slice(0, 10).map((m: any) => <TouchableOpacity key={m.id || m.employee_id || m.user_id} onPress={() => changeMember(String(m.user_id || m.id || m.employee_id))} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: memberFilter === String(m.user_id || m.id || m.employee_id) ? '#0D5CAB' : (isDark ? '#1E293B' : '#E2E8F0') }}><Text style={{ fontSize: 11, fontWeight: '600', color: memberFilter === String(m.user_id || m.id || m.employee_id) ? '#fff' : C.text }}>{m.full_name || m.name || m.email}</Text></TouchableOpacity>)}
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
        onRefresh={reload}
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

