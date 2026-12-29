import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  Alert,
  Linking,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import apiClient, { API_BASE_URL } from '../../services/api';
import { getSecureItem } from '../../services/storage.service';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { isSubAdminUser, canExportData } from '../../utils/subAdminUtils';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

// Mobile port of website HRPayroll.jsx — Payroll Management Console
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const inr = (n: any) => `₹${parseFloat(n || 0).toLocaleString('en-IN')}`;
const arr = (x: any): any[] => (Array.isArray(x) ? x : x?.data || x?.rows || []);

// Must match the backend whitelist in payroll.hr.routes.js (DOC_TYPES).
const DOC_TYPES = ['PAYSLIP', 'PF_STATEMENT', 'FORM16', 'SALARY_CERT', 'EMPLOYMENT_CERT', 'BANK_PROOF', 'OTHER'];
const ADJUSTMENT_TYPES = ['BONUS', 'INCENTIVE', 'ADVANCE', 'LOAN_EMI', 'DEDUCTION', 'OTHER'];

const STATUS_TAGS: Record<string, { bg: string; color: string; border: string; label: string }> = {
  PENDING_APPROVAL: { bg: '#FFFBEB', color: '#92400E', border: '#FDE68A', label: 'Pending Approval' },
  APPROVED: { bg: '#ECFDF5', color: '#EA580C', border: '#A7F3D0', label: 'Approved' },
  PAID: { bg: '#EFF6FF', color: '#1E40AF', border: '#BFDBFE', label: 'Disbursed / Paid' },
  REJECTED: { bg: '#FEF2F2', color: '#991B1B', border: '#FECACA', label: 'Declined' },
  PENDING: { bg: '#FFFBEB', color: '#92400E', border: '#FDE68A', label: 'Pending' },
  DRAFT: { bg: 'rgba(100,116,139,0.08)', color: '#475569', border: 'rgba(100,116,139,0.2)', label: 'Draft' },
};

const SALARY_FIELDS = [
  ['basic', 'Basic Salary (Monthly) *'],
  ['da', 'Dearness Allowance (DA)'],
  ['hra', 'House Rent Allowance (HRA)'],
  ['conveyance', 'Conveyance'],
  ['medical_allowance', 'Medical Allowance'],
  ['special_allowance', 'Special Allowance'],
  ['other_fixed_allowance', 'Other Fixed Allowance'],
] as const;

type TabId = 'records' | 'requests' | 'documents' | 'otadj' | 'structure';

type ReviewModalState = {
  kind: 'record' | 'request';
  action: 'approve' | 'reject';
  id: string;
  name: string;
};

export default function HRPayrollScreen() {
  useTranslation(); // subscribe to language changes
  const { user } = useAuth();
  const role = String((user as any)?.role || '').toUpperCase();
  const isSubAdmin = isSubAdminUser(user);
  const canExport = canExportData(user);
  const canReviewPayslips = (role === 'HR' || role === 'SUPER_ADMIN') && !isSubAdmin;
  const { colors: tc, isDark } = useTheme() as any;
  const styles = React.useMemo(() => createStyles(tc, isDark), [tc, isDark]);
  const cardBg = tc.card;
  const bgSecondary = tc.bgTertiary;
  const border = tc.border;
  const textPrimary = tc.text;
  const textMuted = tc.textMid;
  const accent = tc.teal || tc.primary;

  const now = new Date();
  const [tab, setTab] = useState<TabId>('records');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [records, setRecords] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [overtime, setOvertime] = useState<any[]>([]);
  const [adjustments, setAdjustments] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [genResult, setGenResult] = useState<any>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Payslip requests (shared review pipeline with the website)
  const [requests, setRequests] = useState<any[]>([]);
  const [reqLoading, setReqLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'>('PENDING');
  const [reqSearch, setReqSearch] = useState('');
  const [reqPage, setReqPage] = useState(1);
  const [reqPagination, setReqPagination] = useState<any>(null);

  // Documents form
  const [docForm, setDocForm] = useState({ employee_id: '', doc_type: 'PAYSLIP', name: '', period: '', issued_on: '' });
  const [docFile, setDocFile] = useState<any>(null);
  const [showDocForm, setShowDocForm] = useState(false);

  // Salary structure
  const [structEmp, setStructEmp] = useState('');
  const [structForm, setStructForm] = useState<Record<string, string>>({
    basic: '', da: '', hra: '', conveyance: '', medical_allowance: '', special_allowance: '', other_fixed_allowance: '',
  });
  const [structLoading, setStructLoading] = useState(false);
  const [structReady, setStructReady] = useState(''); // the employee whose salary is in the form; nobody else's can be saved
  const structRequest = useRef('');

  // Overtime / adjustment forms
  const [otForm, setOtForm] = useState({ employee_id: '', ot_date: '', approved_hours: '', hourly_rate: '', multiplier: '2', remarks: '' });
  const [adjForm, setAdjForm] = useState({ employee_id: '', adjustment_type: 'BONUS', label: '', amount: '', remarks: '' });

  // Generic review / reason modal (payroll record reject + payslip review)
  const [reviewModal, setReviewModal] = useState<ReviewModalState | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [verifyChecked, setVerifyChecked] = useState(false);

  const showMsg = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 4000); };

  const monthKey = `${year}-${String(month).padStart(2, '0')}`;

  const fetchAll = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true); else setLoading(true);
      const [recRes, docRes, empRes, otRes, adjRes] = await Promise.allSettled([
        apiClient.get('/hr/payroll/records', { params: { year, month } }),
        apiClient.get('/hr/payroll/documents'),
        apiClient.get('/hr/payroll/employees'),
        apiClient.get('/hr/payroll/overtime', { params: { year, month } }),
        apiClient.get('/hr/payroll/adjustments', { params: { year, month } }),
      ]);
      if (recRes.status === 'fulfilled') setRecords(arr(recRes.value.data?.data));
      if (docRes.status === 'fulfilled') setDocuments(arr(docRes.value.data?.data));
      if (empRes.status === 'fulfilled') setEmployees(arr(empRes.value.data?.data));
      if (otRes.status === 'fulfilled') setOvertime(arr(otRes.value.data?.data));
      if (adjRes.status === 'fulfilled') setAdjustments(arr(adjRes.value.data?.data));
    } catch (e) {
      console.error('HR payroll fetch error', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [year, month]);

  const fetchRequests = useCallback(async () => {
    if (!canReviewPayslips) {
      setRequests([]);
      setReqPagination(null);
      return;
    }
    try {
      setReqLoading(true);
      const params: Record<string, any> = { limit: 30, page: reqPage };
      if (statusFilter !== 'ALL') params.status = statusFilter;
      if (monthKey) params.month = monthKey;
      if (reqSearch.trim()) params.search = reqSearch.trim();
      const res = await apiClient.get('/hr/payroll/payslip-requests', { params });
      setRequests(arr(res.data?.data?.requests || res.data?.data));
      setReqPagination(res.data?.pagination || res.data?.data?.pagination || null);
    } catch (e: any) {
      console.error('HR payslip request fetch error', e);
      Alert.alert('Error', e.response?.data?.message || 'Failed to load payslip requests');
    } finally {
      setReqLoading(false);
    }
  }, [canReviewPayslips, statusFilter, reqSearch, reqPage, monthKey]);

  useEffect(() => { fetchAll(); }, [fetchAll]);
  useEffect(() => { fetchRequests(); }, [fetchRequests]);

  const handleGenerate = async () => {
    try {
      setActionLoading('generate');
      const res = await apiClient.post('/hr/payroll/generate', { year, month });
      setGenResult(res.data?.data || res.data);
      showMsg(res.data?.message || 'Payroll generated');
      fetchAll(true);
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to generate payroll');
    } finally { setActionLoading(null); }
  };

  const handleRecordAction = async (id: string, action: 'approve' | 'reject' | 'mark-paid', reason?: string) => {
    try {
      setActionLoading(id + action);
      const payload = action === 'reject' ? { reason: (reason || '').trim() } : {};
      await apiClient.post(`/hr/payroll/records/${id}/${action}`, payload);
      showMsg(`Record ${action === 'mark-paid' ? 'marked paid' : `${action}d`}`);
      fetchAll(true);
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.message || `Failed to ${action} record`);
    } finally { setActionLoading(null); }
  };

  const handleBulkApprove = async () => {
    try {
      setActionLoading('bulk');
      await apiClient.post('/hr/payroll/records/bulk-approve', { year, month });
      showMsg('Pending records approved');
      fetchAll(true);
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.message || 'Bulk approve failed');
    } finally { setActionLoading(null); }
  };

  // Unified payslip review on the canonical payroll endpoint.
  const handleRequestReview = async (id: string, action: 'approve' | 'reject', note: string) => {
    try {
      setActionLoading('req' + id + action);
      await apiClient.post(`/hr/payroll/payslip-requests/${id}/review`, {
        action: action === 'approve' ? 'APPROVE' : 'REJECT',
        payroll_verified: action === 'approve',
        review_note: note.trim(),
      });
      showMsg(`Payslip request ${action === 'approve' ? 'approved' : 'rejected'}`);
      fetchRequests();
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.message || `Failed to ${action} request`);
    } finally { setActionLoading(null); }
  };

  const handleDownloadPayslipPdf = async (id: string) => {
    try {
      setActionLoading('pdf' + id);
      const token = await getSecureItem<string>('auth_token');
      const fileUri = `${FileSystem.cacheDirectory}payslip_${id}_${Date.now()}.pdf`;
      const download = await FileSystem.downloadAsync(
        `${API_BASE_URL}/hr/payslip-requests/${id}/pdf`,
        fileUri,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (download.status !== 200) throw new Error(`Server responded with ${download.status}`);
      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) { Alert.alert('Payslip Ready', `Saved to:\n${download.uri}`); return; }
      await Sharing.shareAsync(download.uri, {
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
        dialogTitle: 'Payslip PDF',
      });
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not fetch payslip PDF');
    } finally { setActionLoading(null); }
  };

  const openReviewModal = (state: ReviewModalState) => {
    setReasonText('');
    setVerifyChecked(false);
    setReviewModal(state);
  };

  const submitReviewModal = async () => {
    if (!reviewModal) return;
    const { kind, action, id } = reviewModal;
    const note = reasonText.trim();
    if (!note) {
      Alert.alert('Validation', action === 'approve' ? 'A payroll verification note is required.' : 'A reason is required.');
      return;
    }
    if (kind === 'request' && action === 'approve' && note.length < 5) {
      Alert.alert('Validation', 'Payroll verification note must be at least 5 characters.');
      return;
    }
    if (kind === 'request' && action === 'reject' && note.length < 3) {
      Alert.alert('Validation', 'Rejection reason must be at least 3 characters.');
      return;
    }
    if (kind === 'request' && action === 'approve' && !verifyChecked) {
      Alert.alert('Validation', 'Confirm payroll verification before approving.');
      return;
    }
    setReviewModal(null);
    if (kind === 'record') {
      await handleRecordAction(id, 'reject', note);
    } else {
      await handleRequestReview(id, action, note);
    }
  };

  const handleOpenDoc = async (doc: any) => {
    const raw = String(doc?.file_url || '').trim();
    if (!raw) {
      Alert.alert('Unavailable', 'No file attachment is stored for this document.');
      return;
    }
    const origin = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
    const url = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `${origin}${raw.startsWith('/') ? '' : '/'}${raw}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Error', 'Unable to open document URL.');
    }
  };

  const pickDocFile = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
    if (!res.canceled && res.assets?.[0]) setDocFile(res.assets[0]);
  };

  const handleUploadDoc = async () => {
    if (!docForm.employee_id || !docForm.name || !docFile) {
      Alert.alert(i18n.t('app_app_hr_payroll.alert_validation','Validation'), i18n.t('app_app_hr_payroll.alertmsg_employee_title_and_file_are_r','Employee, title and file are required'));
      return;
    }
    try {
      setActionLoading('upload');
      const fd = new FormData();
      fd.append('employee_id', docForm.employee_id);
      fd.append('doc_type', docForm.doc_type);
      fd.append('name', docForm.name);
      if (docForm.period) fd.append('period', docForm.period);
      if (docForm.issued_on) fd.append('issued_on', docForm.issued_on);
      fd.append('file', { uri: docFile.uri, name: docFile.name, type: docFile.mimeType || 'application/pdf' } as any);
      await apiClient.post('/hr/payroll/documents', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      showMsg('Document uploaded');
      setShowDocForm(false);
      setDocFile(null);
      setDocForm({ employee_id: '', doc_type: 'PAYSLIP', name: '', period: '', issued_on: '' });
      fetchAll(true);
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.message || 'Upload failed');
    } finally { setActionLoading(null); }
  };

  const handleDeleteDoc = async (id: string) => {
    Alert.alert(i18n.t('app_app_hr_payroll.alert_delete_document','Delete Document'), i18n.t('app_app_hr_payroll.alertmsg_remove_this_document','Remove this document?'), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try { await apiClient.delete(`/hr/payroll/documents/${id}`); showMsg('Deleted'); fetchAll(true); }
        catch (e: any) { Alert.alert('Error', e.response?.data?.message || 'Delete failed'); }
      }},
    ]);
  };

  // Load every part of the salary the payroll uses, so a save never drops or carries over an amount.
  const loadStructure = async (employeeId: string) => {
    structRequest.current = employeeId;
    setStructEmp(employeeId);
    setStructReady('');
    setStructForm(Object.fromEntries(SALARY_FIELDS.map(([key]) => [key, ''])));
    try {
      setStructLoading(true);
      const res = await apiClient.get(`/hr/payroll/salary-structure/${employeeId}`);
      const r = res.data?.data?.resolved;
      if (!r) throw new Error('No salary data');
      if (structRequest.current !== employeeId) return; // another employee was selected meanwhile
      const pick = (v: any) => (Number(v) > 0 ? String(v) : '');
      setStructForm({
        basic: pick(r.basic),
        da: pick(r.da),
        hra: pick(r.hra),
        conveyance: pick(r.conveyance),
        medical_allowance: pick(r.medicalAllowance),
        special_allowance: pick(r.specialAllowance),
        other_fixed_allowance: pick(r.otherFixedAllowance),
      });
      setStructReady(employeeId);
    } catch (e: any) {
      if (structRequest.current === employeeId) Alert.alert('Error', e.response?.data?.message || 'Failed to load salary structure. Select the employee again.');
    } finally { if (structRequest.current === employeeId) setStructLoading(false); }
  };

  const handleSaveStructure = async () => {
    if (!structEmp || !structForm.basic) { Alert.alert(i18n.t('app_app_hr_payroll.alert_validation','Validation'), i18n.t('app_app_hr_payroll.alertmsg_select_employee_and_enter_basi','Select employee and enter Basic Salary')); return; }
    if (structReady !== structEmp) { Alert.alert('Validation', 'The salary is not loaded yet. Select the employee again.'); return; }
    try {
      setActionLoading('struct');
      const res = await apiClient.put(`/hr/payroll/salary-structure/${structEmp}`, structForm);
      showMsg(res.data?.message || 'Salary structure saved');
      if (structRequest.current === structEmp) loadStructure(structEmp);
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to save structure');
    } finally { setActionLoading(null); }
  };

  const handleAddOvertime = async () => {
    if (!otForm.employee_id || !otForm.ot_date || !otForm.approved_hours) {
      Alert.alert('Validation', 'Employee, OT date and approved hours are required.');
      return;
    }
    try {
      setActionLoading('ot');
      await apiClient.post('/hr/payroll/overtime', {
        employee_id: otForm.employee_id,
        ot_date: otForm.ot_date,
        approved_hours: parseFloat(otForm.approved_hours),
        hourly_rate: otForm.hourly_rate ? parseFloat(otForm.hourly_rate) : undefined,
        multiplier: parseFloat(otForm.multiplier) || 2,
        remarks: otForm.remarks.trim() || undefined,
      });
      showMsg('Overtime recorded');
      setOtForm({ employee_id: '', ot_date: '', approved_hours: '', hourly_rate: '', multiplier: '2', remarks: '' });
      fetchAll(true);
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to record overtime');
    } finally { setActionLoading(null); }
  };

  const handleAddAdjustment = async () => {
    if (!adjForm.employee_id || !adjForm.label || !adjForm.amount) {
      Alert.alert('Validation', 'Employee, label and amount are required.');
      return;
    }
    try {
      setActionLoading('adj');
      await apiClient.post('/hr/payroll/adjustments', {
        employee_id: adjForm.employee_id,
        adjustment_type: adjForm.adjustment_type,
        label: adjForm.label.trim(),
        amount: parseFloat(adjForm.amount),
        remarks: adjForm.remarks.trim() || undefined,
        month,
        year,
      });
      showMsg('Adjustment added');
      setAdjForm({ employee_id: '', adjustment_type: 'BONUS', label: '', amount: '', remarks: '' });
      fetchAll(true);
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.message || 'Failed to add adjustment');
    } finally { setActionLoading(null); }
  };

  const handleDeleteAdjustment = async (id: string) => {
    Alert.alert('Remove Adjustment', 'Delete this adjustment?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try { await apiClient.delete(`/hr/payroll/adjustments/${id}`); showMsg('Adjustment removed'); fetchAll(true); }
        catch (e: any) { Alert.alert('Error', e.response?.data?.message || 'Delete failed'); }
      }},
    ]);
  };

  const TABS: { id: TabId; label: string }[] = [
    { id: 'records', label: 'Payroll Records' },
    ...(canReviewPayslips ? [{ id: 'requests' as const, label: 'Payslip Requests' }] : []),
    { id: 'documents', label: 'Documents & Certificates' },
    { id: 'otadj', label: 'Overtime & Adjustments' },
    { id: 'structure', label: 'Salary Structure' },
  ];

  const empName = (id: string) => employees.find((e) => String(e.id) === String(id))?.full_name || '';
  const empLabel = (e: any) => `${e.full_name} (${e.emp_code})`;

  const renderEmployeeChips = (selected: string, onSelect: (id: string) => void) => (
    <View style={[styles.input, { borderColor: border, backgroundColor: bgSecondary }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {employees.map((e) => (
          <TouchableOpacity key={e.id} onPress={() => onSelect(String(e.id))} style={[styles.chip, String(selected) === String(e.id) && styles.chipActive]}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: String(selected) === String(e.id) ? '#fff' : textMuted }} numberOfLines={1}>
              {empLabel(e)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={accent} />
        <Text style={{ color: textMuted, marginTop: 10 }}>{i18n.t('hr_payroll.loading_payroll','Loading payroll…')} </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tc.bg }}
      contentContainerStyle={{ padding: spacing.md, paddingBottom: 120, gap: 14 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { fetchAll(true); fetchRequests(); }} colors={[accent]} />}
    >
      {/* Top panel — "Payroll Management Console" */}
      <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
        <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{i18n.t('hr_payroll.payroll_management_console','Payroll Management Console')} </Text>
        <Text style={{ fontSize: 18, fontWeight: '600', color: textPrimary, marginTop: 2 }}>{i18n.t('hr_payroll.monthly_payroll_compensation','Monthly Payroll & Compensation')} </Text>
        <Text style={{ fontSize: 12, color: textMuted, marginTop: 2 }}>{i18n.t('hr_payroll.compute_monthly_wages_disburse_payslips_and_mana','Compute monthly wages, disburse payslips, and manage statutory salary structures')} </Text>

        <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          <View style={[styles.picker, { borderColor: border, backgroundColor: bgSecondary }]}>
            <Text style={{ fontSize: 12, color: textMuted, marginRight: 6 }}>{i18n.t('hr_payroll.month','Month')} </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {MONTHS.map((m, i) => (
                <TouchableOpacity key={m} onPress={() => { setMonth(i + 1); setReqPage(1); }} style={[styles.chip, month === i + 1 && styles.chipActive]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: month === i + 1 ? '#fff' : textMuted }}>{m.slice(0, 3)}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            {[now.getFullYear(), now.getFullYear() - 1].map((y) => (
              <TouchableOpacity key={y} onPress={() => { setYear(y); setReqPage(1); }} style={[styles.yearChip, { borderColor: border, backgroundColor: bgSecondary }, year === y && { backgroundColor: accent, borderColor: accent }]}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: year === y ? '#fff' : textMuted }}>{y}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity style={styles.generateBtn} onPress={handleGenerate} disabled={actionLoading === 'generate'}>
            {actionLoading === 'generate' ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="refresh" size={13} color="#fff" />}
            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', marginLeft: 5 }}>{actionLoading === 'generate' ? 'Computing…' : 'Generate Payroll'}</Text>
          </TouchableOpacity>
          {tab === 'records' && records.some((r) => r.status === 'PENDING_APPROVAL') && (
            <TouchableOpacity style={styles.bulkBtn} onPress={handleBulkApprove} disabled={actionLoading === 'bulk'}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: tc.primary }}>{i18n.t('hr_payroll.approve_pending','Approve Pending')} </Text>
            </TouchableOpacity>
          )}
        </View>

        {!!msg && <Text style={{ marginTop: 10, fontSize: 12, color: accent }}>{msg}</Text>}
        {!!genResult && (
          <Text style={{ marginTop: 4, fontSize: 11, color: textMuted, fontFamily: 'monospace' }}>
            Processed: {genResult.generated}/{genResult.total} · Failed: {genResult.failed}
            {genResult.errors?.length > 0 ? ` · ${genResult.errors[0].error}` : ''}
          </Text>
        )}
      </View>

      {/* Tabs — underline style like website */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: border, gap: 18 }}>
        {TABS.map((t) => (
          <TouchableOpacity key={t.id} onPress={() => setTab(t.id)} style={{ paddingBottom: 10, borderBottomWidth: 2, borderBottomColor: tab === t.id ? accent : 'transparent', marginBottom: -1 }}>
            <Text style={{ fontSize: 13, fontWeight: tab === t.id ? '600' : '500', color: tab === t.id ? accent : textMuted }}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* ── RECORDS ── */}
      {tab === 'records' && (
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
          {records.length === 0 ? (
            <Text style={{ color: textMuted, textAlign: 'center', paddingVertical: 30, fontSize: 13 }}>
              No payroll records found for {MONTHS[month - 1]} {year}. Click "Generate Payroll" to compute records.
            </Text>
          ) : records.map((r) => {
            const sc = STATUS_TAGS[r.status] || STATUS_TAGS.DRAFT;
            return (
              <View key={r.id} style={[styles.recordRow, { borderColor: border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: textPrimary }}>{r.full_name}</Text>
                  <Text style={{ fontSize: 11, color: textMuted, fontFamily: 'monospace' }}>{r.emp_code} • {r.designation}</Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                    <Text style={{ fontSize: 11, color: textMuted }}>Gross {inr(r.gross_earnings)}</Text>
                    <Text style={{ fontSize: 11, color: '#991B1B' }}>Ded {inr(r.total_deductions)}</Text>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tc.primary }}>{inr(r.net_pay)}</Text>
                  </View>
                  <Text style={{ fontSize: 10, color: textMuted, marginTop: 2 }}>{r.lop_days || 0} LOP · {r.late_count || 0} late marks</Text>
                  {r.status === 'REJECTED' && !!r.rejection_reason && (
                    <Text style={{ fontSize: 10, color: '#991B1B', marginTop: 2 }}>Reason: {r.rejection_reason}</Text>
                  )}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <View style={{ backgroundColor: sc.bg, borderWidth: 1, borderColor: sc.border, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 }}>
                    <Text style={{ fontSize: 10, fontWeight: '600', color: sc.color }}>{sc.label}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {['PENDING_APPROVAL', 'DRAFT', 'REJECTED'].includes(r.status) && (
                      <TouchableOpacity style={styles.miniBtn} onPress={() => handleRecordAction(r.id, 'approve')} disabled={!!actionLoading}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: tc.primary }}>{i18n.t('hr_payroll.approve','Approve')} </Text>
                      </TouchableOpacity>
                    )}
                    {r.status === 'APPROVED' && (
                      <TouchableOpacity style={[styles.miniBtn, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]} onPress={() => handleRecordAction(r.id, 'mark-paid')} disabled={!!actionLoading}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#1E40AF' }}>{i18n.t('hr_payroll.mark_paid','Mark Paid')} </Text>
                      </TouchableOpacity>
                    )}
                    {!['PAID', 'REJECTED'].includes(r.status) && (
                      <TouchableOpacity style={[styles.miniBtn, { borderColor: '#FECACA' }]} onPress={() => openReviewModal({ kind: 'record', action: 'reject', id: r.id, name: r.full_name })} disabled={!!actionLoading}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#991B1B' }}>{i18n.t('hr_payroll.decline','Decline')} </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* ── REQUESTS (shared review pipeline) ── */}
      {tab === 'requests' && (
        <View style={{ gap: 12 }}>
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: border, paddingVertical: 12 }]}>
            <TextInput
              style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, marginBottom: 10 }]}
              placeholder="Search employee by name, ID or email"
              placeholderTextColor={textMuted}
              value={reqSearch}
              onChangeText={(v) => { setReqSearch(v); setReqPage(1); }}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((s) => (
                <TouchableOpacity key={s} onPress={() => { setStatusFilter(s); setReqPage(1); }} style={[styles.chip, { borderWidth: 1, borderColor: border }, statusFilter === s && styles.chipActive]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: statusFilter === s ? '#fff' : textMuted }}>{s}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
            {reqLoading ? (
              <ActivityIndicator color={tc.primary} style={{ paddingVertical: 30 }} />
            ) : requests.length === 0 ? (
              <Text style={{ color: textMuted, textAlign: 'center', paddingVertical: 30, fontSize: 13 }}>{i18n.t('hr_payroll.no_pending_payslip_requests_from_employees','No payslip requests match these filters.')} </Text>
            ) : requests.map((r) => (
              <View key={r.id} style={[styles.recordRow, { borderColor: border, flexDirection: 'column', alignItems: 'stretch' }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: textPrimary }}>{r.full_name}</Text>
                    <Text style={{ fontSize: 11, color: textMuted }}>{r.employee_code} • {r.salary_month}</Text>
                    <Text style={{ fontSize: 11, color: textMuted, marginTop: 2 }}>
                      Net: <Text style={{ color: tc.primary, fontWeight: '600' }}>{inr(r.net_pay)}</Text>
                      {r.requested_at ? ` • Requested ${new Date(r.requested_at).toLocaleDateString('en-IN')}` : ''}
                    </Text>
                  </View>
                  <View style={{ backgroundColor: (STATUS_TAGS[r.status] || STATUS_TAGS.DRAFT).bg, borderWidth: 1, borderColor: (STATUS_TAGS[r.status] || STATUS_TAGS.DRAFT).border, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 }}>
                    <Text style={{ fontSize: 10, fontWeight: '600', color: (STATUS_TAGS[r.status] || STATUS_TAGS.DRAFT).color }}>{(STATUS_TAGS[r.status] || STATUS_TAGS.DRAFT).label}</Text>
                  </View>
                </View>

                {Array.isArray(r.warnings) && r.warnings.length > 0 && (
                  <View style={{ marginTop: 6, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 6, padding: 8, gap: 2 }}>
                    {r.warnings.map((w: string, i: number) => (
                      <Text key={i} style={{ fontSize: 10, color: '#92400E' }}>⚠ {w}</Text>
                    ))}
                  </View>
                )}
                {!!r.review_note && (
                  <Text style={{ fontSize: 10, color: textMuted, marginTop: 4 }}>Note: {r.review_note}</Text>
                )}

                <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  {canExport && (
                    <TouchableOpacity style={[styles.miniBtn, { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' }]} onPress={() => handleDownloadPayslipPdf(r.id)} disabled={!!actionLoading}>
                      {actionLoading === 'pdf' + r.id ? <ActivityIndicator size="small" color="#1E40AF" /> : <Text style={{ fontSize: 10, fontWeight: '700', color: '#1E40AF' }}>Preview / Download PDF</Text>}
                    </TouchableOpacity>
                  )}
                  {r.status === 'PENDING' && (
                    <>
                      <TouchableOpacity style={[styles.miniBtn, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]} onPress={() => openReviewModal({ kind: 'request', action: 'approve', id: r.id, name: r.full_name })} disabled={!!actionLoading}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: tc.primary }}>{i18n.t('hr_payroll.approve','Approve')} </Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={[styles.miniBtn, { borderColor: '#FECACA' }]} onPress={() => openReviewModal({ kind: 'request', action: 'reject', id: r.id, name: r.full_name })} disabled={!!actionLoading}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#991B1B' }}>{i18n.t('hr_payroll.reject','Reject')} </Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </View>
            ))}

            {reqPagination && (reqPagination.totalPages || 1) > 1 && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                <TouchableOpacity disabled={reqPage <= 1} onPress={() => setReqPage((p) => Math.max(1, p - 1))} style={[styles.miniBtn, { opacity: reqPage <= 1 ? 0.4 : 1 }]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: textPrimary }}>Prev</Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 11, color: textMuted }}>Page {reqPagination.page} of {reqPagination.totalPages} · {reqPagination.total} total</Text>
                <TouchableOpacity disabled={reqPage >= reqPagination.totalPages} onPress={() => setReqPage((p) => p + 1)} style={[styles.miniBtn, { opacity: reqPage >= reqPagination.totalPages ? 0.4 : 1 }]}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: textPrimary }}>Next</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      )}

      {/* ── DOCUMENTS ── */}
      {tab === 'documents' && (
        <View style={{ gap: 12 }}>
          <TouchableOpacity style={[styles.card, { backgroundColor: cardBg, borderColor: border, borderStyle: 'dashed', alignItems: 'center', paddingVertical: 18 }]} onPress={() => setShowDocForm(true)}>
            <Icon name="cloud-upload" size={22} color={tc.primary} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: tc.primary, marginTop: 6 }}>{i18n.t('hr_payroll.upload_document','Upload Document')} </Text>
            <Text style={{ fontSize: 11, color: textMuted, marginTop: 2 }}>{i18n.t('hr_payroll.salary_letters_experience_letters_tax_proofs','Salary letters, experience letters, tax proofs')} </Text>
          </TouchableOpacity>

          {documents.length === 0 ? (
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
              <Text style={{ color: textMuted, textAlign: 'center', paddingVertical: 24, fontSize: 13 }}>{i18n.t('hr_payroll.no_documents_uploaded_yet','No documents uploaded yet.')} </Text>
            </View>
          ) : documents.map((d) => (
            <View key={d.id} style={[styles.card, { backgroundColor: cardBg, borderColor: border, flexDirection: 'row', alignItems: 'center' }]}>
              <View style={{ width: 38, height: 38, borderRadius: 8, backgroundColor: '#EEF2FF', justifyContent: 'center', alignItems: 'center', marginRight: 10 }}>
                <Icon name="document-text" size={18} color={tc.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: textPrimary }} numberOfLines={1}>{d.name || d.doc_type}</Text>
                <Text style={{ fontSize: 11, color: textMuted }} numberOfLines={1}>
                  {[d.full_name || empName(d.employee_id), d.doc_type, d.period, d.issued_on ? `Issued ${d.issued_on}` : ''].filter(Boolean).join(' • ')}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {!!d.file_url && canExport && (
                  <TouchableOpacity onPress={() => handleOpenDoc(d)} style={{ padding: 8 }}>
                    <Icon name="download" size={16} color={accent} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => handleDeleteDoc(d.id)} style={{ padding: 8 }}>
                  <Icon name="trash" size={16} color="#EF4444" />
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      )}

      {/* ── OVERTIME & ADJUSTMENTS ── */}
      {tab === 'otadj' && (
        <View style={{ gap: 12 }}>
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
            <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted, textTransform: 'uppercase', letterSpacing: 0.5 }}>Add Record</Text>
            <Text style={{ fontSize: 15, fontWeight: '600', color: textPrimary, marginBottom: 10 }}>Overtime (auto-approved at entry)</Text>
            <Text style={styles.fieldLabel}>Employee *</Text>
            {renderEmployeeChips(otForm.employee_id, (id) => setOtForm({ ...otForm, employee_id: id }))}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
              {([['ot_date', 'OT Date (YYYY-MM-DD) *'], ['approved_hours', 'Approved Hours *'], ['hourly_rate', 'Hourly Rate (auto if blank)'], ['multiplier', 'Multiplier']] as const).map(([key, label]) => (
                <View key={key} style={{ width: '48%' }}>
                  <Text style={styles.fieldLabel}>{label}</Text>
                  <TextInput
                    style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, paddingVertical: 9 }]}
                    keyboardType={key === 'ot_date' ? 'default' : 'numeric'}
                    value={(otForm as any)[key]}
                    onChangeText={(v) => setOtForm({ ...otForm, [key]: v })}
                    placeholder={key === 'ot_date' ? '2026-01-31' : key === 'multiplier' ? '2' : '0'}
                    placeholderTextColor={textMuted}
                  />
                </View>
              ))}
              <View style={{ width: '100%' }}>
                <Text style={styles.fieldLabel}>Remarks</Text>
                <TextInput style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, paddingVertical: 9 }]} value={otForm.remarks} onChangeText={(v) => setOtForm({ ...otForm, remarks: v })} placeholder="Optional" placeholderTextColor={textMuted} />
              </View>
            </View>
            <TouchableOpacity style={[styles.generateBtn, { alignSelf: 'flex-start', marginTop: 14 }]} onPress={handleAddOvertime} disabled={actionLoading === 'ot'}>
              {actionLoading === 'ot' ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>Add Overtime</Text>}
            </TouchableOpacity>
          </View>

          <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: textPrimary, marginBottom: 10 }}>Adjustments — {MONTHS[month - 1]} {year}</Text>
            <Text style={styles.fieldLabel}>Employee *</Text>
            {renderEmployeeChips(adjForm.employee_id, (id) => setAdjForm({ ...adjForm, employee_id: id }))}
            <Text style={styles.fieldLabel}>Type *</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {ADJUSTMENT_TYPES.map((t) => (
                <TouchableOpacity key={t} onPress={() => setAdjForm({ ...adjForm, adjustment_type: t })} style={[styles.chip, { borderWidth: 1, borderColor: border }, adjForm.adjustment_type === t && styles.chipActive]}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: adjForm.adjustment_type === t ? '#fff' : textMuted }}>{t.replace(/_/g, ' ')}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
              <View style={{ width: '48%' }}>
                <Text style={styles.fieldLabel}>Label *</Text>
                <TextInput style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, paddingVertical: 9 }]} value={adjForm.label} onChangeText={(v) => setAdjForm({ ...adjForm, label: v })} placeholder="e.g. Diwali Bonus" placeholderTextColor={textMuted} />
              </View>
              <View style={{ width: '48%' }}>
                <Text style={styles.fieldLabel}>Amount (₹) *</Text>
                <TextInput style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, paddingVertical: 9 }]} keyboardType="numeric" value={adjForm.amount} onChangeText={(v) => setAdjForm({ ...adjForm, amount: v })} placeholder="0" placeholderTextColor={textMuted} />
              </View>
              <View style={{ width: '100%' }}>
                <Text style={styles.fieldLabel}>Remarks</Text>
                <TextInput style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, paddingVertical: 9 }]} value={adjForm.remarks} onChangeText={(v) => setAdjForm({ ...adjForm, remarks: v })} placeholder="Optional" placeholderTextColor={textMuted} />
              </View>
            </View>
            <TouchableOpacity style={[styles.generateBtn, { alignSelf: 'flex-start', marginTop: 14 }]} onPress={handleAddAdjustment} disabled={actionLoading === 'adj'}>
              {actionLoading === 'adj' ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>Add Adjustment</Text>}
            </TouchableOpacity>
          </View>

          <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: textPrimary, marginBottom: 8 }}>Overtime this month</Text>
            {overtime.length === 0 ? (
              <Text style={{ color: textMuted, fontSize: 12, paddingVertical: 10 }}>No overtime records.</Text>
            ) : overtime.map((o) => (
              <View key={o.id} style={[styles.recordRow, { borderColor: border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: textPrimary }}>{o.full_name}</Text>
                  <Text style={{ fontSize: 11, color: textMuted }}>{String(o.ot_date || '').slice(0, 10)} • {o.approved_hours}h × {o.multiplier} @ ₹{o.hourly_rate}</Text>
                  {!!o.remarks && <Text style={{ fontSize: 10, color: textMuted }}>{o.remarks}</Text>}
                </View>
                <Text style={{ fontSize: 12, fontWeight: '700', color: tc.primary }}>{inr(o.ot_amount)}</Text>
              </View>
            ))}
          </View>

          <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: textPrimary, marginBottom: 8 }}>Adjustments this month</Text>
            {adjustments.length === 0 ? (
              <Text style={{ color: textMuted, fontSize: 12, paddingVertical: 10 }}>No adjustments recorded.</Text>
            ) : adjustments.map((a) => (
              <View key={a.id} style={[styles.recordRow, { borderColor: border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: textPrimary }}>{a.full_name}</Text>
                  <Text style={{ fontSize: 11, color: textMuted }}>{a.adjustment_type} • {a.label}</Text>
                  {!!a.remarks && <Text style={{ fontSize: 10, color: textMuted }}>{a.remarks}</Text>}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tc.primary }}>{inr(a.amount)}</Text>
                  <TouchableOpacity onPress={() => handleDeleteAdjustment(a.id)} style={{ padding: 4 }}>
                    <Icon name="trash" size={15} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* ── STRUCTURE ── */}
      {tab === 'structure' && (
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
          <Text style={{ fontSize: 11, fontWeight: '600', color: textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 }}>{i18n.t('hr_payroll.configuration','Configuration')} </Text>
          <Text style={{ fontSize: 15, fontWeight: '600', color: textPrimary, marginBottom: 4 }}>{i18n.t('hr_payroll.salary_structure_breakdown','Salary Structure & Breakdown')} </Text>
          <Text style={{ fontSize: 12, color: textMuted, lineHeight: 18, marginBottom: 14 }}>
            The total is the employee's offered salary. Payroll always splits it as Basic 50%, HRA 40% of Basic, Conveyance 10% and the rest as Other Allowance. EPF: 12% of (Basic + DA) up to ₹15,000 ceiling. ESI: 0.75% gross up to ₹21,000.
          </Text>
          <Text style={styles.fieldLabel}>{i18n.t('hr_payroll.employee','Employee *')} </Text>
          {renderEmployeeChips(structEmp, loadStructure)}
          {structLoading && <ActivityIndicator color={tc.primary} style={{ marginTop: 10 }} />}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
            {SALARY_FIELDS.map(([key, label]) => (
              <View key={key} style={{ width: '48%' }}>
                <Text style={styles.fieldLabel}>{label}</Text>
                <TextInput
                  style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, paddingVertical: 9 }]}
                  keyboardType="numeric"
                  value={structForm[key]}
                  onChangeText={(v) => setStructForm({ ...structForm, [key]: v })}
                  placeholder="0"
                  placeholderTextColor={textMuted}
                />
              </View>
            ))}
          </View>
          <TouchableOpacity style={[styles.generateBtn, { alignSelf: 'flex-start', marginTop: 14 }]} onPress={handleSaveStructure} disabled={actionLoading === 'struct' || structReady !== structEmp}>
            {actionLoading === 'struct' ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>{i18n.t('hr_payroll.update_salary_structure','Update Salary Structure')} </Text>}
          </TouchableOpacity>
        </View>
      )}

      {/* Review / reason modal */}
      <Modal visible={!!reviewModal} transparent animationType="slide" onRequestClose={() => setReviewModal(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: cardBg }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: textPrimary }}>
                {reviewModal?.kind === 'record' ? 'Decline Payroll Record' : reviewModal?.action === 'approve' ? 'Approve Payslip Request' : 'Reject Payslip Request'}
              </Text>
              <TouchableOpacity onPress={() => setReviewModal(null)}><Icon name="x" size={20} color={textMuted} /></TouchableOpacity>
            </View>
            <Text style={{ fontSize: 12, color: textMuted, marginBottom: 12 }}>{reviewModal?.name}</Text>

            {reviewModal?.kind === 'request' && reviewModal.action === 'approve' && (
              <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }} onPress={() => setVerifyChecked((v) => !v)}>
                <View style={{ width: 20, height: 20, borderRadius: 4, borderWidth: 1, borderColor: verifyChecked ? tc.primary : border, backgroundColor: verifyChecked ? tc.primary : 'transparent', justifyContent: 'center', alignItems: 'center' }}>
                  {verifyChecked && <Icon name="checkmark" size={14} color="#fff" />}
                </View>
                <Text style={{ fontSize: 12, color: textPrimary, flex: 1 }}>I verified this employee's payroll record</Text>
              </TouchableOpacity>
            )}

            <Text style={styles.fieldLabel}>{reviewModal?.action === 'approve' ? 'Verification Note *' : 'Reason *'}</Text>
            <TextInput
              style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, minHeight: 76, textAlignVertical: 'top' }]}
              multiline
              value={reasonText}
              onChangeText={setReasonText}
              placeholder={reviewModal?.action === 'approve' ? 'e.g. Payroll & attendance cross-checked' : 'Enter a reason'}
              placeholderTextColor={textMuted}
            />

            <TouchableOpacity
              style={[styles.generateBtn, { marginTop: 16, justifyContent: 'center', backgroundColor: reviewModal?.action === 'approve' ? tc.primary : '#991B1B' }]}
              onPress={submitReviewModal}
            >
              <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>
                {reviewModal?.kind === 'record' ? 'Decline Record' : reviewModal?.action === 'approve' ? 'Approve' : 'Reject'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Document upload modal */}
      <Modal visible={showDocForm} transparent animationType="slide" onRequestClose={() => setShowDocForm(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: cardBg }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: textPrimary }}>{i18n.t('hr_payroll.upload_document','Upload Document')} </Text>
              <TouchableOpacity onPress={() => setShowDocForm(false)}><Icon name="x" size={20} color={textMuted} /></TouchableOpacity>
            </View>
            <Text style={styles.fieldLabel}>{i18n.t('hr_payroll.employee','Employee *')} </Text>
            <View style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, maxHeight: 120 }]}>
              <ScrollView nestedScrollEnabled>
                {employees.map((e) => (
                  <TouchableOpacity key={e.id} onPress={() => setDocForm({ ...docForm, employee_id: String(e.id) })} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: border }}>
                    <Text style={{ fontSize: 13, fontWeight: docForm.employee_id === String(e.id) ? '700' : '500', color: docForm.employee_id === String(e.id) ? tc.primary : textPrimary }}>
                      {empLabel(e)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
            <Text style={styles.fieldLabel}>{i18n.t('hr_payroll.document_type','Document Type *')} </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {DOC_TYPES.map((t) => (
                <TouchableOpacity key={t} onPress={() => setDocForm({ ...docForm, doc_type: t })} style={[styles.chip, { borderWidth: 1, borderColor: border }, docForm.doc_type === t && styles.chipActive]}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: docForm.doc_type === t ? '#fff' : textMuted }}>{t.replace(/_/g, ' ')}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.fieldLabel}>{i18n.t('hr_payroll.document_title','Document Title *')} </Text>
            <TextInput style={[styles.input, { borderColor: border, backgroundColor: bgSecondary }]} value={docForm.name} onChangeText={(v) => setDocForm({ ...docForm, name: v })} placeholder={i18n.t('hr_payroll.e_g_salary_letter_jan_2026','e.g. Salary Letter Jan 2026')} placeholderTextColor={textMuted} />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{i18n.t('hr_payroll.period','Period')} </Text>
                <TextInput style={[styles.input, { borderColor: border, backgroundColor: bgSecondary }]} value={docForm.period} onChangeText={(v) => setDocForm({ ...docForm, period: v })} placeholder="2026-01" placeholderTextColor={textMuted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>{i18n.t('hr_payroll.date_of_issuance','Date of Issuance')} </Text>
                <TextInput style={[styles.input, { borderColor: border, backgroundColor: bgSecondary }]} value={docForm.issued_on} onChangeText={(v) => setDocForm({ ...docForm, issued_on: v })} placeholder={i18n.t('hr_payroll.yyyy_mm_dd','YYYY-MM-DD')} placeholderTextColor={textMuted} />
              </View>
            </View>
            <Text style={styles.fieldLabel}>{i18n.t('hr_payroll.file_attachment_pdf_images','File Attachment (PDF / Images)')} </Text>
            <TouchableOpacity style={[styles.input, { borderColor: border, backgroundColor: bgSecondary, flexDirection: 'row', alignItems: 'center' }]} onPress={pickDocFile}>
              <Icon name="attach" size={16} color={textMuted} />
              <Text style={{ fontSize: 12, color: textMuted, marginLeft: 8, flex: 1 }} numberOfLines={1}>{docFile?.name || 'Choose file'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.generateBtn, { marginTop: 16, justifyContent: 'center' }]} onPress={handleUploadDoc} disabled={actionLoading === 'upload'}>
              {actionLoading === 'upload' ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>{i18n.t('hr_payroll.upload_document','Upload Document')} </Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.bg },
  card: { borderRadius: 8, padding: 16, borderWidth: 1 },
  picker: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, flexDirection: 'row', alignItems: 'center' },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 6 },
  chipActive: { backgroundColor: colors.teal || colors.primary },
  yearChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  generateBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.teal || colors.primary, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
  bulkBtn: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: '#A7F3D0', backgroundColor: '#ECFDF5' },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#64748B', marginBottom: 6, marginTop: 4 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: colors.text },
  recordRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, gap: 10 },
  miniBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: 'transparent' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '88%' },
});
