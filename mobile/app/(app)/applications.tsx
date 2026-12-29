import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Modal,
  ScrollView,
  ActivityIndicator,
  TextInput,
  Alert,
  Share,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import EmployeeApplicationsView from '../../components/EmployeeApplicationsView';
import { isOperatorDesignation } from '../../components/PanelChrome';
import { useAuth } from '../../contexts/AuthContext';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import apiClient from '../../services/api';
import {
  fetchApplications,
  ApplicationQueryParams,
  fetchApplicationDashboard,
  fetchBanks,
  fetchProducts,
} from '../../services/application.service';
import { maskMobile, maskPAN } from '../../services/operations.service';
import { buildApplicationsExportCsv, exportCsvFile, ExportPeriodId } from '../../utils/csvExport';
import { canExportData } from '../../utils/subAdminUtils';
import { ApplicationDetailModal, DetailModalTab } from '../../components/ApplicationDetailModal';
import { lightColors as colors, darkColors } from '../../theme/colors';

const inr = (n: any) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// Same option sets as the website PartnerApplications page (employee reuses it)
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
const PERIOD_OPTIONS = [
  { label: 'All Time', value: '' },
  { label: 'Today', value: 'today' },
  { label: 'Yesterday', value: 'yesterday' },
  { label: 'Last 7 Days', value: '7days' },
  { label: 'Last 30 Days', value: '30days' },
  { label: 'This Month', value: 'this_month' },
];
const PAGE_SIZES = [10, 15, 25, 50];

// Mirrors website getStatusBadge()
const statusBadge = (status: string) => {
  const s = (status || '').toLowerCase();
  if (s === 'commission_received') return { label: 'Commission Received', color: '#059669' };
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

const appKey = (a: any) => String(a.id || a._id || a.app_number || a.application_no || '');

export default function ApplicationsScreen() {
  const { userRole, userDesignation } = useAuth();
  // Operators work on a queue of other people's applications, so they keep the full page
  const isOwnList = String(userRole || '').toUpperCase() === 'EMPLOYEE' && !isOperatorDesignation(userDesignation || '', 'EMPLOYEE');
  return isOwnList ? <EmployeeApplicationsView /> : <StaffApplicationsScreen />;
}

function StaffApplicationsScreen() {
  const { isDark } = useTheme();
  const C = isDark ? darkColors : colors;
  const { user } = useAuth();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isCompact = width < 380;
  const isTablet = width >= 768;
  const isEmployeeRole = String(user?.role || '').toUpperCase() === 'EMPLOYEE';
  const themeColor = isEmployeeRole ? '#008A60' : '#008A60';
  const { scope: scopeParam } = useLocalSearchParams<{ scope?: string }>();
  const isPartnerRole = user?.role === 'PARTNER' || user?.role === 'TEAM_MEMBER' || user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  const [appScope, setAppScope] = useState<string>(scopeParam === 'team' && user?.role !== 'TEAM_MEMBER' ? 'team' : 'my');

  const [applications, setApplications] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [is429, setIs429] = useState(false);

  // Search & filters (same fields as website)
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [commFilter, setCommFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [bankFilter, setBankFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [memberFilter, setMemberFilter] = useState('');
  const [showFilter, setShowFilter] = useState(false);

  // Temp filter state inside the sheet
  const [tmpStatus, setTmpStatus] = useState('');
  const [tmpComm, setTmpComm] = useState('');
  const [tmpCategory, setTmpCategory] = useState('');
  const [tmpPeriod, setTmpPeriod] = useState('');
  const [tmpBank, setTmpBank] = useState('');
  const [tmpProduct, setTmpProduct] = useState('');
  const [tmpMember, setTmpMember] = useState('');

  // Filter option lists
  const [banks, setBanks] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [picker, setPicker] = useState<null | { kind: 'bank' | 'product' | 'member' | 'status' | 'comm'; title: string; options: { id: string; label: string }[]; value: string; onPick: (id: string) => void }>(null);
  const [pickerSearch, setPickerSearch] = useState('');

  // Server-side pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const isFetchingRef = useRef(false);

  // Bulk select + bulk status
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState('');

  // Share spinner
  const [sharingId, setSharingId] = useState<string | null>(null);

  // Detail drawer (shared ApplicationDetailModal)
  const [drawerApp, setDrawerApp] = useState<any>(null);
  const [drawerTab, setDrawerTab] = useState<DetailModalTab>('overview');
  const [drawerDetail, setDrawerDetail] = useState<any>(null);
  const [drawerTimeline, setDrawerTimeline] = useState<any[]>([]);
  const [drawerDocs, setDrawerDocs] = useState<any[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Share detail link modal (website parity)
  const [shareModalData, setShareModalData] = useState<null | {
    app: any;
    shareUrl: string;
    whatsappUrl: string;
  }>(null);
  const [sendingSms, setSendingSms] = useState(false);

  // Export CSV Modal (website parity — ExportApplicationsModal)
  const todayStr = new Date().toISOString().split('T')[0];
  const [showExportModal, setShowExportModal] = useState(false);
  const [expPeriod, setExpPeriod] = useState<ExportPeriodId>('all');
  const [expFromDate, setExpFromDate] = useState(todayStr);
  const [expToDate, setExpToDate] = useState(todayStr);
  const [expStatus, setExpStatus] = useState('all');
  const [expBank, setExpBank] = useState('all');

  // Assign-to-employee (website parity: Assign is the first action button)
  const [assignModalVisible, setAssignModalVisible] = useState(false);
  const [assignTargetApp, setAssignTargetApp] = useState<any>(null);
  const [assignableEmployees, setAssignableEmployees] = useState<any[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null);
  const [assignNotes, setAssignNotes] = useState('');
  const [assignSearch, setAssignSearch] = useState('');
  const [assignError, setAssignError] = useState('');
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignSubmitting, setAssignSubmitting] = useState(false);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput), 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Load banks, products & team members once for filter pickers
  useEffect(() => {
    (async () => {
      try {
        const [bRes, pRes] = await Promise.all([fetchBanks(), fetchProducts({ is_active: 'true', limit: 1000 })]);
        const bBody = (bRes as any)?.data ?? bRes;
        const bInner = bBody?.data ?? bBody;
        setBanks(Array.isArray(bInner) ? bInner : (bInner?.banks || []));
        const pBody = (pRes as any)?.data ?? pRes;
        const pInner = pBody?.data ?? pBody;
        setProducts(Array.isArray(pInner) ? pInner : (pInner?.products || pInner?.data || []));
      } catch { /* filter options are best-effort */ }
      try {
        const tRes = await apiClient.get('/employee/team');
        const tList = tRes.data?.team || tRes.data?.data || [];
        if (Array.isArray(tList) && tList.length > 0) setTeamMembers(tList);
      } catch {
        try {
          const tRes2 = await apiClient.get('/partners/team');
          const tList2 = tRes2.data?.data || tRes2.data?.members || [];
          if (Array.isArray(tList2) && tList2.length > 0) setTeamMembers(tList2);
        } catch { /* optional */ }
      }
    })();
  }, []);

  const buildParams = useCallback((p: number): ApplicationQueryParams => ({
    page: p,
    limit: pageSize,
    search: debouncedSearch.trim() || undefined,
    status: statusFilter || undefined,
    commission_status: commFilter || undefined,
    category: categoryFilter || undefined,
    period: periodFilter || undefined,
    bank_id: bankFilter || undefined,
    product_id: productFilter || undefined,
    ...(memberFilter ? { team_member_id: memberFilter, submitted_by: memberFilter } as any : {}),
    scope: isPartnerRole ? appScope : undefined,
  }), [debouncedSearch, statusFilter, commFilter, categoryFilter, periodFilter, bankFilter, productFilter, memberFilter, pageSize, isPartnerRole, appScope]);

  const load = useCallback(async (p = 1, isRefresh = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    if (p === 1 && !isRefresh) setLoading(true); else setRefreshing(true);
    setError(''); setIs429(false);
    try {
      const res: any = await fetchApplications(buildParams(p));
      if (res?.success === false) throw new Error(res?.message || 'Failed to load applications');
      const body = res?.data ?? res;
      const inner = body?.data ?? body;
      const list = Array.isArray(inner) ? inner
        : Array.isArray(inner?.applications) ? inner.applications
        : Array.isArray(inner?.data) ? inner.data : [];
      const pg = res?.pagination || body?.pagination || inner?.pagination || {};
      setApplications(list);
      setTotal(pg.total ?? list.length);
      setTotalPages(pg.totalPages || pg.total_pages || 1);
      setPage(p);
    } catch (e: any) {
      const msg = e?.message || e?.response?.data?.message || 'Failed to load applications';
      const rate = e?.status === 429 || String(msg).includes('429');
      setIs429(rate);
      setError(rate ? 'Too many requests. Please wait a moment and try again.' : msg);
    } finally {
      setLoading(false); setRefreshing(false); isFetchingRef.current = false;
    }
  }, [buildParams]);

  useEffect(() => { setPage(1); load(1); }, [debouncedSearch, statusFilter, commFilter, categoryFilter, periodFilter, bankFilter, productFilter, memberFilter, appScope, pageSize]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dashboard stats — same endpoint the website uses (/applications/dashboard)
  const fetchStats = useCallback(async () => {
    try {
      const res: any = await fetchApplicationDashboard(isPartnerRole ? appScope : undefined);
      const body = res?.data ?? res;
      setStats(body?.stats || body || null);
    } catch { /* stats are best-effort */ }
  }, [isPartnerRole, appScope]);

  useEffect(() => { fetchStats(); }, [fetchStats]);

  // Filter sheet helpers
  const openFilter = () => {
    setTmpStatus(statusFilter); setTmpComm(commFilter); setTmpCategory(categoryFilter);
    setTmpPeriod(periodFilter); setTmpBank(bankFilter); setTmpProduct(productFilter); setTmpMember(memberFilter);
    setShowFilter(true);
  };
  const applyFilters = () => {
    setStatusFilter(tmpStatus); setCommFilter(tmpComm); setCategoryFilter(tmpCategory);
    setPeriodFilter(tmpPeriod); setBankFilter(tmpBank); setProductFilter(tmpProduct); setMemberFilter(tmpMember);
    setShowFilter(false);
  };
  const clearFilters = () => {
    setSearchInput(''); setDebouncedSearch('');
    setStatusFilter(''); setCommFilter(''); setCategoryFilter('');
    setPeriodFilter(''); setBankFilter(''); setProductFilter(''); setMemberFilter('');
    setTmpStatus(''); setTmpComm(''); setTmpCategory(''); setTmpPeriod(''); setTmpBank(''); setTmpProduct(''); setTmpMember('');
    setShowFilter(false);
  };
  const activeFilterCount = [statusFilter, commFilter, categoryFilter, periodFilter, bankFilter, productFilter, memberFilter].filter(Boolean).length;

  // Export CSV — website ExportApplicationsModal parity (date presets, bank/status filters, PII masking)
  const [exporting, setExporting] = useState(false);
  const computePresetRange = (p: ExportPeriodId): { from: string; to: string } => {
    const now = new Date();
    const fmt = (d: Date) => d.toISOString().split('T')[0];
    if (p === 'today') return { from: fmt(now), to: fmt(now) };
    if (p === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { from: fmt(y), to: fmt(y) };
    }
    if (p === '7days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 7);
      return { from: fmt(d), to: fmt(now) };
    }
    if (p === '30days') {
      const d = new Date(now);
      d.setDate(d.getDate() - 30);
      return { from: fmt(d), to: fmt(now) };
    }
    if (p === 'this_month') {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: fmt(d), to: fmt(now) };
    }
    return { from: expFromDate, to: expToDate };
  };

  const handleExportCSV = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const { from, to } = computePresetRange(expPeriod);
      const queryParams: any = {
        page: 1,
        limit: 10000,
        export: 'true',
        ...(isPartnerRole ? { scope: appScope } : {}),
        ...(expStatus !== 'all' ? { status: expStatus } : {}),
        ...(expBank !== 'all' ? { bank: expBank } : {}),
        ...(expPeriod !== 'all' ? { period: expPeriod, from_date: from, to_date: to } : {}),
      };
      let records: any[] = [];
      try {
        const res: any = await fetchApplications(queryParams);
        const body = res?.data ?? res;
        const inner = body?.data ?? body;
        records = Array.isArray(inner) ? inner : Array.isArray(inner?.applications) ? inner.applications : applications;
      } catch {
        records = [...applications];
      }
      const { csv, filename, filteredCount, emptyMessage } = buildApplicationsExportCsv(records, {
        user,
        period: expPeriod,
        fromDate: from,
        toDate: to,
        statusFilter: expStatus,
        bankFilter: expBank,
      });
      if (filteredCount === 0 || !csv) {
        Alert.alert('No Applications', emptyMessage || 'No matching applications found for the selected period and filters.');
        return;
      }
      setShowExportModal(false);
      await exportCsvFile(filename, csv, 'Export Applications CSV');
    } catch (e: any) {
      Alert.alert('Export Failed', e?.message || 'Could not export applications');
    } finally {
      setExporting(false);
    }
  };

  // Website parity: Share generates a tracking/share link per process type + WhatsApp/SMS dialog
  const handleShare = async (app: any) => {
    const key = appKey(app);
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
      const custName = app.customer_name || app.full_name || 'Customer';
      const cleanMobile = String(app.customer_mobile || app.mobile || '').replace(/\D/g, '').slice(-10);
      const shareText = `Hello ${custName},\n\nPlease complete your application for ${app.product_name || 'Application'} using this link:\n${shareUrl}\n\nThank you,\nGharKaPaisa Team`;
      const whatsappUrl = `https://wa.me/91${cleanMobile}?text=${encodeURIComponent(shareText)}`;
      setShareModalData({ app, shareUrl, whatsappUrl });
    } catch (e: any) {
      Alert.alert('Share', e?.response?.data?.message || 'Could not generate share link.');
    } finally { setSharingId(null); }
  };

  const handleSendShareSms = async (appId: any) => {
    if (!appId || sendingSms) return;
    setSendingSms(true);
    try {
      const res = await apiClient.post(`/applications/${appId}/send-link`);
      Alert.alert('SMS Sent', res.data?.message || 'SMS tracking link sent successfully!');
    } catch (e: any) {
      Alert.alert('SMS Failed', e?.response?.data?.message || 'Could not dispatch SMS link.');
    } finally {
      setSendingSms(false);
    }
  };

  // Detail drawer — View / Track / Remark / Documents / Notes tabs (website parity)
  const openDrawer = async (app: any, tab: DetailModalTab = 'overview') => {
    const uuid = app.id || app._id;
    const appNo = app.application_no || app.app_number;
    setDrawerApp(app); setDrawerTab(tab); setDrawerDetail(app);
    setDrawerTimeline([]); setDrawerDocs([]);
    setDrawerLoading(true);
    try {
      const get = async (path: string) => {
        for (const t of [uuid, appNo].filter(Boolean)) {
          try { return await apiClient.get(path.replace('{id}', encodeURIComponent(String(t)))); }
          catch (e: any) { if (e?.response?.status !== 404 && e?.response?.status !== 400) throw e; }
        }
        return null;
      };
      const [d, t, doc] = await Promise.allSettled([
        get('/applications/{id}'),
        get('/applications/{id}/timeline'),
        get('/applications/{id}/documents'),
      ]);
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

  // ── Assign-to-employee (website parity with 404 endpoint fallbacks) ──
  const handleOpenAssignModal = (app: any) => {
    setAssignTargetApp(app);
    setSelectedEmployee(null);
    setAssignNotes('');
    setAssignSearch('');
    setAssignError('');
    setAssignModalVisible(true);
    fetchAssignableEmployees('');
  };

  const fetchAssignableEmployees = async (search = '') => {
    setAssignLoading(true);
    setAssignError('');
    const q = search.trim();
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
          if (st !== 404 && st !== 403 && st !== 401) {
            break;
          }
        }
      }
      if (resolved) {
        const filteredSelf = resolved.filter((e: any) => e.user_id !== user?.id && e.id !== user?.id);
        setAssignableEmployees(filteredSelf);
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
        load(1, true);
      } else {
        Alert.alert('Assign', res.data?.message || 'Assignment failed. Please try again.');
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
      Alert.alert('Success', 'Status updated'); setSelected([]); setBulkStatus(''); load(1);
    } catch (e: any) { Alert.alert('Error', e?.response?.data?.message || 'Bulk update failed'); }
  };

  const toggleSelect = (key: string) => {
    setSelected(prev => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key]);
  };

  // Website parity: KPI funnel cards (clickable filters)
  const kpis = [
    { label: 'Total Leads', val: stats?.total ?? stats?.total_applications ?? total, color: themeColor, commKey: '', statusKey: '' },
    { label: isEmployeeRole ? 'Incentive Pending' : 'Commission Pending', val: stats?.commission_pending ?? stats?.pending_commission ?? applications.filter(a => ['pending', 'unpaid', 'initiated', 'due'].includes(String(a.commission_status || '').toLowerCase())).length, color: '#F59E0B', commKey: 'pending', statusKey: '' },
    { label: isEmployeeRole ? 'Incentive Received' : 'Commission Received', val: stats?.commission_received ?? stats?.commission_approved ?? stats?.commission_released ?? applications.filter(a => ['released', 'paid', 'received', 'credited', 'commission_released', 'commission_received'].includes(String(a.commission_status || '').toLowerCase())).length, color: '#06B6D4', commKey: 'credited', statusKey: '' },
    { label: 'Rejected', val: stats?.rejected ?? applications.filter(a => String(a.status || '').toLowerCase() === 'rejected').length, color: '#EF4444', commKey: '', statusKey: 'rejected' },
  ];
  const kpiActive = (k: any) => k.commKey ? commFilter === k.commKey : (statusFilter === k.statusKey && !commFilter);
  const tapKpi = (k: any) => {
    if (k.commKey) { setCommFilter(commFilter === k.commKey ? '' : k.commKey); setStatusFilter(''); }
    else { setStatusFilter(statusFilter === k.statusKey && k.statusKey ? '' : k.statusKey); setCommFilter(''); }
  };

  // ---------- Render helpers ----------
  const chip = (label: string, active: boolean, onPress: () => void, activeColor = themeColor) => (
    <TouchableOpacity key={label + String(active)} onPress={onPress} style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: active ? activeColor : C.border, backgroundColor: active ? activeColor : C.card, marginRight: 6, marginBottom: 6 }}>
      <Text style={{ fontSize: 11, fontWeight: active ? '800' : '600', color: active ? '#fff' : C.text }}>{label}</Text>
    </TouchableOpacity>
  );

  const renderAppCard = ({ item }: { item: any; index: number }) => {
    const key = appKey(item);
    const badge = statusBadge(item.status);
    const proc = processBadge(item.process_by, item.process_type);
    const isSel = selected.includes(key);
    const bankName = item.bank_name || item.bank_code || '';
    const productName = item.product_name || item.product_type || 'Application';
    // Employee role: mask mobile & PAN (website parity — isEmployeeRole masking)
    const isEmployee = !isPartnerRole;
    const displayMobile = isEmployee ? maskMobile(item.mobile || item.customer_mobile) : (item.mobile || item.customer_mobile || '—');
    const displayPan = isEmployee ? maskPAN(item.pan_number || item.pan) : (item.pan_number || item.pan || '');
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => openDrawer(item)}
        style={{
          flex: isTablet ? 1 : undefined,
          backgroundColor: C.card,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: isSel ? themeColor : C.border,
          marginBottom: 10,
          marginHorizontal: isTablet ? 5 : 0,
          padding: isCompact ? 10 : 12,
        }}
      >
        {/* Row 1: checkbox + app# + status */}
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => toggleSelect(key)} style={{ marginRight: 8 }} hitSlop={8}>
            <View style={{ width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, borderColor: isSel ? themeColor : C.border, backgroundColor: isSel ? themeColor : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {isSel && <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>✓</Text>}
            </View>
          </TouchableOpacity>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: themeColor }} numberOfLines={1}>#{item.app_number || item.application_no || item.application_id || '—'}</Text>
            <Text style={{ fontSize: 10, color: C.textLight, marginTop: 1 }} numberOfLines={1}>{fmtDate(item.created_at)}{item.assigned_to_name ? ` • ${item.assigned_to_user_id ? '→' : 'by'} ${item.assigned_to_name}` : ''}</Text>
          </View>
          <View style={{ backgroundColor: badge.color + '18', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, borderWidth: 1, borderColor: badge.color + '40', marginLeft: 6 }}>
            <Text style={{ fontSize: 10, fontWeight: '800', color: badge.color }} numberOfLines={1}>{badge.label}</Text>
          </View>
        </View>

        {/* Row 2: customer + mobile */}
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
          <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: themeColor + '18', alignItems: 'center', justifyContent: 'center', marginRight: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: themeColor }}>{(item.customer_name || item.full_name || 'C').charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '700', color: C.text }} numberOfLines={1}>{item.customer_name || item.full_name || 'Customer'}</Text>
            <Text style={{ fontSize: 11, color: C.textLight }} numberOfLines={1}>{displayMobile}{displayPan && displayPan !== 'N/A' && displayPan !== 'NA' ? ` • PAN ${displayPan}` : ''}</Text>
          </View>
        </View>

        {/* Row 3: product • bank + process badge */}
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 6, flexWrap: 'wrap' }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: C.textMid, flex: 1, minWidth: 120 }} numberOfLines={1}>{productName}{bankName ? ` • ${bankName}` : ''}</Text>
          <View style={{ backgroundColor: proc.color + '18', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: proc.color + '40' }}>
            <Text style={{ fontSize: 9, fontWeight: '800', color: proc.color }} numberOfLines={1}>{proc.label}</Text>
          </View>
        </View>

        {/* Row 4: bank app no / final status / commission */}
        <View style={{ flexDirection: 'row', marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.border, gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 9, fontWeight: '800', color: C.textLight, textTransform: 'uppercase', letterSpacing: 0.4 }}>Bank App #</Text>
            <Text style={{ fontSize: 11, fontWeight: '700', color: C.text }} numberOfLines={1}>{item.bank_application_number || item.bank_ref_number || '—'}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 9, fontWeight: '800', color: C.textLight, textTransform: 'uppercase', letterSpacing: 0.4 }}>Final Status</Text>
            <Text style={{ fontSize: 11, fontWeight: '700', color: item.final_status ? '#D97706' : C.textLight }} numberOfLines={1}>{item.final_status || '—'}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 9, fontWeight: '800', color: C.textLight, textTransform: 'uppercase', letterSpacing: 0.4 }}>{isEmployeeRole ? 'Incentive' : 'Commission'}</Text>
            <Text style={{ fontSize: 11, fontWeight: '800', color: Number(item.commission_amount) > 0 ? '#059669' : C.textLight }} numberOfLines={1}>{inr(item.commission_amount)}</Text>
            {!!item.commission_status && <Text style={{ fontSize: 9, color: C.textLight }} numberOfLines={1}>{item.commission_status}</Text>}
          </View>
        </View>

        {/* Row 5: actions — website parity order & styling: Assign → Share → View → Track → Remark (wrapping cleanly on all screen sizes) */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.border, gap: 6 }}>
          {[
            { icon: 'user-plus', color: '#6366F1', bg: '#6366F115', label: 'Assign', fn: () => handleOpenAssignModal(item) },
            { icon: sharingId === key ? 'time' : 'share-2', color: '#10B981', bg: '#10B98115', label: 'Share', fn: () => handleShare(item), disabled: sharingId === key },
            { icon: 'eye', color: '#10B981', bg: '#10B98115', label: 'View', fn: () => openDrawer(item, 'overview') },
            { icon: 'time', color: '#8B5CF6', bg: '#8B5CF615', label: 'Track', fn: () => openDrawer(item, 'timeline') },
            { icon: 'create', color: '#EA580C', bg: '#EA580C12', label: 'Remark', fn: () => openDrawer(item, 'remark') },
          ].map(a => (
            <TouchableOpacity
              key={a.label}
              onPress={a.fn}
              disabled={a.disabled}
              style={{
                flexGrow: isTablet ? 0 : 1,
                minWidth: isCompact ? '30%' : undefined,
                minHeight: 34,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                backgroundColor: a.bg,
                borderWidth: 1,
                borderColor: a.color + '40',
                paddingHorizontal: isCompact ? 8 : 10,
                paddingVertical: 6,
                borderRadius: 8,
              }}
            >
              <Icon name={a.icon as any} size={12.5} color={a.color} />
              <Text style={{ fontSize: 11, fontWeight: '800', color: a.color }} numberOfLines={1}>{a.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </TouchableOpacity>
    );
  };

  const listHeader = (
    <View>
      {/* Category pills — same as website */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.md, gap: 8, paddingVertical: 10 }}>
        {CATEGORY_PILLS.map(cat => {
          const active = (categoryFilter || 'all') === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              onPress={() => { setCategoryFilter(cat.id === 'all' ? '' : cat.id); }}
              style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 99, borderWidth: 1.5, borderColor: active ? themeColor : C.border, backgroundColor: active ? themeColor : C.card }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: active ? '800' : '600', color: active ? '#fff' : C.textLight }}>{cat.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* KPI funnel cards — 2 cols on mobile, 4 cols on tablet */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.md, gap: 8, marginBottom: 8 }}>
        {kpis.map(k => {
          const active = kpiActive(k);
          return (
            <TouchableOpacity
              key={k.label}
              onPress={() => tapKpi(k)}
              style={{
                flexBasis: isTablet ? '23%' : '47%',
                flexGrow: 1,
                alignItems: isTablet ? 'flex-start' : 'center',
                backgroundColor: C.card,
                borderRadius: 12,
                borderWidth: 1.5,
                borderColor: active ? k.color : C.border,
                borderLeftWidth: 4,
                borderLeftColor: k.color,
                paddingVertical: 10,
                paddingHorizontal: 10,
              }}
            >
              <Text style={{ fontSize: 9.5, fontWeight: '800', color: C.textLight, textTransform: 'uppercase', letterSpacing: 0.4 }} numberOfLines={1}>{k.label}</Text>
              <Text style={{ fontSize: 18, fontWeight: '900', color: k.color, marginTop: 2 }}>{k.val ?? 0}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Website-parity Search & Inline Filter Card */}
      <View style={{
        marginHorizontal: spacing.md,
        marginBottom: 10,
        padding: 12,
        borderRadius: 16,
        backgroundColor: C.card,
        borderWidth: 1,
        borderColor: C.border,
        gap: 10,
      }}>
        <View style={{ flexDirection: isTablet ? 'row' : 'column', gap: 10, alignItems: isTablet ? 'center' : 'stretch' }}>
          <View style={{
            flex: isTablet ? 1.4 : undefined,
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
            borderWidth: 1.5,
            borderColor: C.border,
            borderRadius: 12,
            paddingHorizontal: 12,
            minHeight: 42,
          }}>
            <Icon name="search" size={15} color={C.textLight} />
            <TextInput
              value={searchInput}
              onChangeText={setSearchInput}
              placeholder="Search by customer name, mobile, app #, bank app #, or bank..."
              placeholderTextColor={C.textLight}
              style={{ flex: 1, paddingVertical: 9, paddingHorizontal: 8, fontSize: 13, color: C.text }}
              returnKeyType="search"
            />
            {searchInput.length > 0 && (
              <TouchableOpacity onPress={() => setSearchInput('')} hitSlop={8}>
                <Icon name="x" size={15} color={C.textLight} />
              </TouchableOpacity>
            )}
          </View>

          {/* Inline quick dropdowns — Team Member (when present), Status, Commission */}
          <View style={{ flex: isTablet ? 1 : undefined, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {teamMembers.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  const opts = [
                    { id: '', label: 'All Team Members' },
                    ...teamMembers.map((m: any) => ({
                      id: String(m.user_id || m.id),
                      label: `${m.full_name || `${m.first_name || ''} ${m.last_name || ''}`.trim() || m.email || 'Member'} (${m.employee_code || m.partner_code || 'Team'})`,
                    })),
                  ];
                  setPickerSearch('');
                  setPicker({ kind: 'member', title: 'Select Team Member', options: opts, value: memberFilter, onPick: (id) => { setMemberFilter(id); setPicker(null); } });
                }}
                style={{ flex: 1, minWidth: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 9, borderRadius: 10, borderWidth: 1.5, borderColor: memberFilter ? themeColor : C.border, backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: memberFilter ? themeColor : C.text, flex: 1 }} numberOfLines={1}>
                  {memberFilter ? (teamMembers.find((m: any) => String(m.user_id || m.id) === memberFilter)?.full_name || 'Member') : 'All Team Members'}
                </Text>
                <Icon name="chevron-down" size={14} color={C.textLight} />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => {
                const opts = STATUSES.map((s) => ({ id: s, label: s ? s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'All Statuses' }));
                setPickerSearch('');
                setPicker({ kind: 'status', title: 'Select Status', options: opts, value: statusFilter, onPick: (id) => { setStatusFilter(id); setPicker(null); } });
              }}
              style={{ flex: 1, minWidth: 110, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 9, borderRadius: 10, borderWidth: 1.5, borderColor: statusFilter ? themeColor : C.border, backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: statusFilter ? themeColor : C.text, flex: 1 }} numberOfLines={1}>
                {statusFilter ? statusBadge(statusFilter).label : 'All Statuses'}
              </Text>
              <Icon name="chevron-down" size={14} color={C.textLight} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                const opts = [
                  { id: '', label: isEmployeeRole ? 'All Incentives' : 'All Commissions' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'credited', label: 'Released' },
                ];
                setPickerSearch('');
                setPicker({ kind: 'comm', title: isEmployeeRole ? 'Select Incentive' : 'Select Commission', options: opts, value: commFilter, onPick: (id) => { setCommFilter(id); setPicker(null); } });
              }}
              style={{ flex: 1, minWidth: 110, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 9, borderRadius: 10, borderWidth: 1.5, borderColor: commFilter ? themeColor : C.border, backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: commFilter ? themeColor : C.text, flex: 1 }} numberOfLines={1}>
                {commFilter === 'credited' ? 'Released' : commFilter === 'pending' ? 'Pending' : isEmployeeRole ? 'All Incentives' : 'All Commissions'}
              </Text>
              <Icon name="chevron-down" size={14} color={C.textLight} />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* My / Team scope toggle — website partnerOnly; hidden for TEAM_MEMBER */}
      {isPartnerRole && user?.role !== 'TEAM_MEMBER' && (
        <View style={{ flexDirection: 'row', paddingHorizontal: spacing.md, gap: 8, marginBottom: 6 }}>
          {[
            { key: 'my', label: 'My Applications' },
            { key: 'team', label: 'Team Applications' },
          ].map(opt => (
            <TouchableOpacity
              key={opt.key}
              onPress={() => setAppScope(opt.key)}
              style={{ flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: appScope === opt.key ? themeColor : C.border, backgroundColor: appScope === opt.key ? themeColor : C.card, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: appScope === opt.key ? '#fff' : C.textLight }}>{opt.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Bulk bar */}
      {selected.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: spacing.md, marginBottom: 8, padding: 8, borderRadius: 10, backgroundColor: isDark ? '#172033' : '#EBF3FB' }}>
          <Text style={{ fontSize: 11.5, fontWeight: '700', color: C.text, flex: 1 }}>{selected.length} selected</Text>
          <TextInput
            value={bulkStatus}
            onChangeText={setBulkStatus}
            placeholder="new status"
            placeholderTextColor={C.textLight}
            style={{ backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 5, fontSize: 12, color: C.text, width: 104 }}
          />
          <TouchableOpacity onPress={bulkUpdate} style={{ backgroundColor: themeColor, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 }}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Update</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  const listFooter = (
    <View style={{ paddingHorizontal: spacing.md, paddingTop: 4, paddingBottom: 24 }}>
      {/* Pagination — same as website */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, backgroundColor: C.card, borderRadius: 10, borderWidth: 1, borderColor: C.border, padding: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Text style={{ fontSize: 10, fontWeight: '700', color: C.textLight }}>Show:</Text>
          {PAGE_SIZES.map(n => (
            <TouchableOpacity key={n} onPress={() => { setPageSize(n); }} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: pageSize === n ? themeColor : (isDark ? '#1E293B' : '#E2E8F0') }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: pageSize === n ? '#fff' : C.text }}>{n}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={{ fontSize: 11, fontWeight: '700', color: C.text }}>
          {total === 0 ? '0' : `${(page - 1) * pageSize + 1}-${Math.min(page * pageSize, total)}`} of {total}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TouchableOpacity disabled={page <= 1} onPress={() => load(page - 1)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: page <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : themeColor }}>
            <Text style={{ color: page <= 1 ? C.textLight : '#fff', fontWeight: '700', fontSize: 11 }}>Prev</Text>
          </TouchableOpacity>
          <Text style={{ fontSize: 11, fontWeight: '800', color: C.text }}>Page {page} of {totalPages}</Text>
          <TouchableOpacity disabled={page >= totalPages} onPress={() => load(page + 1)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: page >= totalPages ? (isDark ? '#1E293B' : '#E2E8F0') : themeColor }}>
            <Text style={{ color: page >= totalPages ? C.textLight : '#fff', fontWeight: '700', fontSize: 11 }}>Next</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  // ---------- Main render ----------
  if (loading && applications.length === 0) {
    return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator size="large" color={themeColor} /></View>;
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingBottom: spacing.sm, paddingTop: Math.max(insets.top, spacing.md) + 4, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.border, flexWrap: 'wrap', gap: 6 }}>
        <TouchableOpacity onPress={() => router.back()} style={{ padding: 6, marginRight: 2 }} hitSlop={8}>
          <Icon name="arrow-left" size={20} color={C.text} />
        </TouchableOpacity>
        <Text style={{ flex: 1, minWidth: 110, fontSize: isCompact ? 15.5 : 17, fontWeight: '800', color: C.text }} numberOfLines={1}>Applications{appScope === 'team' ? ' (Team)' : ''}</Text>
        <TouchableOpacity onPress={openFilter} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isDark ? '#1E293B' : '#F1F5F9', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: activeFilterCount > 0 ? 1 : 0, borderColor: themeColor }}>
          <Icon name="options" size={13} color={activeFilterCount > 0 ? themeColor : C.text} />
          <Text style={{ fontSize: 11, fontWeight: '700', color: activeFilterCount > 0 ? themeColor : C.text }}>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</Text>
        </TouchableOpacity>
        {user?.role !== 'TEAM_MEMBER' && canExportData(user) && (
          <TouchableOpacity onPress={() => setShowExportModal(true)} disabled={exporting} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: themeColor, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, opacity: exporting ? 0.6 : 1 }}>
            <Icon name="download" size={13} color="#fff" />
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#fff' }}>{exporting ? '...' : 'Export CSV'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {error ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
          <Icon name="inbox" size={40} color={C.textLight} />
          <Text style={{ marginTop: 10, color: C.text, fontWeight: '700', textAlign: 'center' }}>{error}</Text>
          <TouchableOpacity onPress={() => !is429 && load(1)} disabled={is429} style={{ marginTop: 14, backgroundColor: is429 ? C.border : themeColor, paddingHorizontal: 18, paddingVertical: 9, borderRadius: 8 }}>
            <Text style={{ color: is429 ? C.textLight : '#fff', fontWeight: '800', fontSize: 12 }}>{is429 ? 'Rate limited' : 'Retry'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          key={`apps-grid-${isTablet ? 2 : 1}`}
          numColumns={isTablet ? 2 : 1}
          columnWrapperStyle={isTablet ? { paddingHorizontal: spacing.md - 5 } : undefined}
          contentContainerStyle={{ paddingHorizontal: isTablet ? 0 : spacing.md, paddingBottom: 24 }}
          data={applications}
          renderItem={renderAppCard}
          keyExtractor={(item, idx) => appKey(item) || String(idx)}
          ListHeaderComponent={<View style={{ marginHorizontal: isTablet ? 0 : -spacing.md }}>{listHeader}</View>}
          ListFooterComponent={<View style={{ marginHorizontal: isTablet ? 0 : -spacing.md }}>{listFooter}</View>}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(1, true)} colors={[themeColor]} tintColor={themeColor} />}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', paddingVertical: 50 }}>
              <Icon name="inbox" size={38} color={C.textLight} />
              <Text style={{ marginTop: 10, color: C.text, fontWeight: '700' }}>No applications found</Text>
              <Text style={{ fontSize: 11, color: C.textLight, marginTop: 4, textAlign: 'center' }}>Try adjusting your search query or filters{activeFilterCount > 0 || searchInput ? '.' : ''}</Text>
              {(activeFilterCount > 0 || searchInput) && (
                <TouchableOpacity onPress={clearFilters} style={{ marginTop: 12, borderWidth: 1, borderColor: themeColor, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8 }}>
                  <Text style={{ color: themeColor, fontWeight: '800', fontSize: 12 }}>Clear Filters</Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      )}

      {/* Filter bottom sheet — same fields as website */}
      <Modal visible={showFilter} transparent animationType="slide" onRequestClose={() => setShowFilter(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '85%', padding: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>Filters</Text>
                <TouchableOpacity onPress={() => setShowFilter(false)}><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: C.textLight, marginBottom: 10 }}>{total} applications found</Text>
              <ScrollView showsVerticalScrollIndicator={false} style={{ flexGrow: 0 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>Status</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
                  {STATUSES.map(s => chip(s ? s.replace(/_/g, ' ') : 'All', tmpStatus === s, () => setTmpStatus(s)))}
                </View>

                <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>{isEmployeeRole ? 'Incentive' : 'Commission'}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
                  {COMM_STATUSES.map(s => chip(s === 'credited' ? 'Released' : (s ? s.replace(/_/g, ' ') : 'All'), tmpComm === s, () => setTmpComm(s), '#7C3AED'))}
                </View>

                <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>Category</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
                  {CATEGORY_PILLS.map(c => chip(c.label, (tmpCategory || 'all') === c.id, () => setTmpCategory(c.id === 'all' ? '' : c.id), '#059669'))}
                </View>

                <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>Date Period</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
                  {PERIOD_OPTIONS.map(o => chip(o.label, tmpPeriod === o.value, () => setTmpPeriod(o.value)))}
                </View>

                {/* Bank picker */}
                <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>Bank</Text>
                <TouchableOpacity
                  onPress={() => {
                    const opts = [{ id: '', label: 'All Banks' }, ...banks.map((b: any) => ({ id: String(b.id), label: b.name || b.short_code || b.code || 'Bank' }))];
                    setPickerSearch('');
                    setPicker({ kind: 'bank', title: 'Select Bank', options: opts, value: tmpBank, onPick: (id) => { setTmpBank(id); setPicker(null); } });
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, marginBottom: 12, backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }}
                >
                  <Text style={{ fontSize: 12.5, color: tmpBank ? C.text : C.textLight, fontWeight: tmpBank ? '700' : '500' }}>
                    {tmpBank ? (banks.find((b: any) => String(b.id) === tmpBank)?.name || 'Selected bank') : 'All Banks'}
                  </Text>
                  <Icon name="chevron-down" size={16} color={C.textLight} />
                </TouchableOpacity>

                {/* Product picker */}
                <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>Product</Text>
                <TouchableOpacity
                  onPress={() => {
                    const opts = [{ id: '', label: 'All Products' }, ...products.map((p: any) => ({ id: String(p.id), label: p.name || 'Product' }))];
                    setPickerSearch('');
                    setPicker({ kind: 'product', title: 'Select Product', options: opts, value: tmpProduct, onPick: (id) => { setTmpProduct(id); setPicker(null); } });
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9, marginBottom: 16, backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }}
                >
                  <Text style={{ fontSize: 12.5, color: tmpProduct ? C.text : C.textLight, fontWeight: tmpProduct ? '700' : '500', flex: 1 }} numberOfLines={1}>
                    {tmpProduct ? (products.find((p: any) => String(p.id) === tmpProduct)?.name || 'Selected product') : 'All Products'}
                  </Text>
                  <Icon name="chevron-down" size={16} color={C.textLight} />
                </TouchableOpacity>
              </ScrollView>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <TouchableOpacity onPress={clearFilters} style={{ flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingVertical: 11, alignItems: 'center' }}>
                  <Text style={{ fontWeight: '800', color: C.text, fontSize: 13 }}>Reset</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={applyFilters} style={{ flex: 2, backgroundColor: themeColor, borderRadius: 8, paddingVertical: 11, alignItems: 'center' }}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>Apply Filters</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Searchable option picker (bank / product) */}
      <Modal visible={!!picker} transparent animationType="slide" onRequestClose={() => setPicker(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, height: '70%', padding: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>{picker?.title}</Text>
              <TouchableOpacity onPress={() => setPicker(null)}><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? '#1E293B' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 10, marginBottom: 8 }}>
              <Icon name="search" size={14} color={C.textLight} />
              <TextInput value={pickerSearch} onChangeText={setPickerSearch} placeholder="Search..." placeholderTextColor={C.textLight} style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 8, fontSize: 12.5, color: C.text }} />
            </View>
            <FlatList
              data={(picker?.options || []).filter(o => !pickerSearch.trim() || o.label.toLowerCase().includes(pickerSearch.trim().toLowerCase())).slice(0, 200)}
              keyExtractor={(o, i) => o.id || String(i)}
              renderItem={({ item: o }) => (
                <TouchableOpacity
                  onPress={() => picker?.onPick(o.id)}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 11, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: C.border }}
                >
                  <Text style={{ fontSize: 13, fontWeight: picker?.value === o.id ? '800' : '500', color: C.text, flex: 1 }} numberOfLines={1}>{o.label}</Text>
                  {picker?.value === o.id && <Icon name="check" size={16} color={themeColor} />}
                </TouchableOpacity>
              )}
              ListEmptyComponent={<Text style={{ textAlign: 'center', color: C.textLight, paddingVertical: 30, fontSize: 12 }}>No matches</Text>}
            />
          </View>
        </View>
      </Modal>

      {/* Detail modal — Website 100% parity View / Track / Documents / Remark / Notes */}
      <ApplicationDetailModal
        visible={!!drawerApp}
        app={drawerApp}
        detail={drawerDetail}
        timeline={drawerTimeline}
        docs={drawerDocs}
        loading={drawerLoading}
        initialTab={drawerTab}
        themeColor={themeColor}
        isEmployeeRole={!isPartnerRole}
        isDark={isDark}
        onClose={() => setDrawerApp(null)}
        onShare={handleShare}
        onRefresh={() => load(page, true)}
      />

      {/* Export Applications Modal — Website ExportApplicationsModal parity */}
      <Modal visible={showExportModal} transparent animationType="slide" onRequestClose={() => setShowExportModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '85%', padding: spacing.md }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: C.text }}>Export Applications CSV</Text>
                <Text style={{ fontSize: 11, color: C.textLight }}>Masks mobile & PAN to last 4 digits automatically</Text>
              </View>
              <TouchableOpacity onPress={() => setShowExportModal(false)}><Icon name="x" size={20} color={C.text} /></TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>Date Range</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
                {([
                  { id: 'all', label: 'All Time' },
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: '7days', label: 'Last 7 Days' },
                  { id: '30days', label: 'Last 30 Days' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'custom', label: 'Custom Range' },
                ] as { id: ExportPeriodId; label: string }[]).map((p) => chip(p.label, expPeriod === p.id, () => setExpPeriod(p.id), themeColor))}
              </View>
              {expPeriod === 'custom' && (
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  <TextInput value={expFromDate} onChangeText={setExpFromDate} placeholder="YYYY-MM-DD" placeholderTextColor={C.textLight} style={{ flex: 1, backgroundColor: isDark ? '#0F172A' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 9, fontSize: 12.5, color: C.text }} />
                  <TextInput value={expToDate} onChangeText={setExpToDate} placeholder="YYYY-MM-DD" placeholderTextColor={C.textLight} style={{ flex: 1, backgroundColor: isDark ? '#0F172A' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 9, fontSize: 12.5, color: C.text }} />
                </View>
              )}
              <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>Application Status</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
                {[
                  { id: 'all', label: 'All Statuses' },
                  { id: 'approved', label: 'Approved / Disbursed' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'rejected', label: 'Rejected' },
                ].map((s) => chip(s.label, expStatus === s.id, () => setExpStatus(s.id), '#7C3AED'))}
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: C.text, marginBottom: 6 }}>Bank</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 14 }}>
                {[
                  { id: 'all', label: 'All Banks' },
                  { id: 'hdfc', label: 'HDFC Bank (33-Col)' },
                  { id: 'sbi', label: 'SBI' },
                  { id: 'axis', label: 'Axis' },
                  { id: 'icici', label: 'ICICI' },
                ].map((b) => chip(b.label, expBank === b.id, () => setExpBank(b.id), '#059669'))}
              </View>
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 10, paddingTop: 8 }}>
              <TouchableOpacity onPress={() => setShowExportModal(false)} style={{ flex: 1, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 12, alignItems: 'center' }}>
                <Text style={{ fontWeight: '700', color: C.text }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleExportCSV} disabled={exporting} style={{ flex: 2, backgroundColor: themeColor, borderRadius: 10, paddingVertical: 12, alignItems: 'center', opacity: exporting ? 0.6 : 1 }}>
                <Text style={{ fontWeight: '800', color: '#fff' }}>{exporting ? 'Generating CSV...' : 'Download & Share CSV'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Share Link Modal — Website parity */}
      <Modal visible={!!shareModalData} transparent animationType="fade" onRequestClose={() => setShareModalData(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: spacing.md }}>
          <View style={{ backgroundColor: C.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: C.border, maxWidth: 480, alignSelf: 'center', width: '100%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 15.5, fontWeight: '800', color: C.text }}>Application Detail Sheet Link</Text>
              <TouchableOpacity onPress={() => setShareModalData(null)}><Icon name="x" size={18} color={C.text} /></TouchableOpacity>
            </View>
            <Text style={{ fontSize: 12, color: C.textLight, marginBottom: 4 }}>
              Customer: <Text style={{ color: C.text, fontWeight: '700' }}>{shareModalData?.app?.customer_name || shareModalData?.app?.full_name || 'Customer'}</Text>
            </Text>
            <Text style={{ fontSize: 12, color: C.textLight, marginBottom: 10 }}>
              Product: <Text style={{ color: C.text, fontWeight: '700' }}>{shareModalData?.app?.product_name || 'Application'}</Text>
            </Text>
            <View style={{ backgroundColor: isDark ? '#0F172A' : '#F8FAFC', borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 10, marginBottom: 12 }}>
              <Text selectable style={{ fontSize: 11.5, color: themeColor, fontWeight: '600' }}>{shareModalData?.shareUrl}</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <TouchableOpacity
                onPress={() => shareModalData && Share.share({ message: shareModalData.shareUrl })}
                style={{ flex: 1, minWidth: 110, backgroundColor: themeColor, borderRadius: 10, paddingVertical: 10, alignItems: 'center' }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>Share Link</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => shareModalData && Linking.openURL(shareModalData.whatsappUrl).catch(() => Alert.alert('WhatsApp', 'WhatsApp could not be opened.'))}
                style={{ flex: 1, minWidth: 110, backgroundColor: '#16A34A', borderRadius: 10, paddingVertical: 10, alignItems: 'center' }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>WhatsApp Customer</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={sendingSms}
                onPress={() => shareModalData?.app?.id && handleSendShareSms(shareModalData.app.id)}
                style={{ flex: 1, minWidth: 110, backgroundColor: '#6366F1', borderRadius: 10, paddingVertical: 10, alignItems: 'center', opacity: sendingSms ? 0.6 : 1 }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{sendingSms ? 'Sending...' : 'Send SMS Link'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Assign-to-Employee Modal ── */}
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
