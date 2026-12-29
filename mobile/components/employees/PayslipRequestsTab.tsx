import React, { useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient, { API_BASE_URL } from '../../services/api';
import { getSecureItem } from '../../services/storage.service';
import { canExportData } from '../../utils/subAdminUtils';
import { Icon } from '../Icon';
import { PagedFlatList, SearchBar, useDebounced, usePagedList } from '../PagedList';
import { apiError, Field, KitButton, Pills, Sheet } from '../ScreenKit';

const COMPANIES = ['Yohesa Marketing And Consultation Pvt Ltd', 'Yohesa Financial Services'].map((c) => ({ value: c, label: c }));
const STATUSES = [{ value: 'PENDING', label: 'Pending' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' }, { value: 'ALL', label: 'All' }];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym?: string) => (ym ? `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}` : 'Month not set');
const dayLabel = (v: string) => new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const rupees = (v: any) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
/** This month and the 11 before it */
const lastMonths = () => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return { value, label: monthLabel(value) };
  });
};

function ReviewSheet({ request, needsPdf, pdfSeen, pdfBusy, onPdf, onClose, onDone }: {
  request: any; needsPdf: boolean; pdfSeen: boolean; pdfBusy: boolean; onPdf: (company: string) => void; onClose: () => void; onDone: () => void;
}) {
  const { colors } = useTheme();
  const [action, setAction] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [company, setCompany] = useState(request.company_name || COMPANIES[0].value);
  const [verified, setVerified] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const approve = action === 'APPROVE';

  const save = async () => {
    if (approve && needsPdf && !pdfSeen) return setError('Open the payslip PDF and check it before approving.');
    if (approve && !verified) return setError('Please confirm that you checked the payroll record.');
    if (note.trim().length < (approve ? 5 : 3)) return setError(approve ? 'Please write a short payroll note.' : 'Please write the reason for rejecting.');
    setSaving(true);
    setError('');
    try {
      await apiClient.post(`/hr/payslip-requests/${request.id}/review`, { action, company_name: company, payroll_verified: verified, review_note: note.trim() });
      onDone();
    } catch (e) {
      setError(apiError(e, 'This request could not be updated.'));
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible
      title={`${request.full_name || 'Employee'}: ${monthLabel(request.salary_month)}`}
      onClose={onClose}
      footer={<KitButton title={approve ? 'Approve payslip' : 'Reject request'} color={approve ? undefined : colors.error} onPress={save} busy={saving} large flex />}
    >
      <Pills label="Decision" options={[{ value: 'APPROVE', label: 'Approve' }, { value: 'REJECT', label: 'Reject' }]} selected={action} onPress={(a) => { setAction(a); setError(''); }} />
      {approve && (
        <>
          <Pills label="Company on the payslip" options={COMPANIES} selected={company} onPress={setCompany} />
          {needsPdf && <View style={{ marginBottom: 12 }}><KitButton title={pdfSeen ? 'Open payslip PDF again' : 'Open payslip PDF'} icon="file-text" onPress={() => onPdf(company)} busy={pdfBusy} outline /></View>}
          <TouchableOpacity onPress={() => setVerified((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: verified }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, marginBottom: 12 }}>
            <View style={{ width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.primary, backgroundColor: verified ? colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {verified && <Icon name="check" size={15} color="#fff" />}
            </View>
            <Text style={{ flex: 1, fontSize: 14, color: colors.text }}>I checked this employee's payroll record and payslip</Text>
          </TouchableOpacity>
        </>
      )}
      <Field label={approve ? 'Payroll note' : 'Reason for rejecting'} value={note} onChange={setNote} multiline maxLength={2000} />
      {!!error && <Text accessibilityRole="alert" style={{ fontSize: 13, fontWeight: '600', color: colors.error }}>{error}</Text>}
    </Sheet>
  );
}

/** Payslips the employees asked for: check, then approve or reject. */
export function PayslipRequestsTab() {
  const { colors, isDark } = useTheme();
  const { user } = useAuth();
  const canExport = canExportData(user);
  const [status, setStatus] = useState('PENDING');
  const [month, setMonth] = useState('');
  const [search, setSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [reviewing, setReviewing] = useState<any>(null);
  const [pdfBusy, setPdfBusy] = useState('');
  const [pdfSeen, setPdfSeen] = useState('');
  const typed = useDebounced(search.trim());
  const list = usePagedList<any>('/hr/payslip-requests', { status, month: month || undefined, search: typed || undefined }, 'requests');

  const openPdf = async (request: any, company?: string) => {
    setPdfBusy(request.id);
    try {
      const token = await getSecureItem<string>('auth_token');
      const query = company ? `?company_name=${encodeURIComponent(company)}` : '';
      const file = await FileSystem.downloadAsync(`${API_BASE_URL}/hr/payslip-requests/${request.id}/pdf${query}`, `${FileSystem.cacheDirectory}payslip_${request.id}_${Date.now()}.pdf`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (file.status !== 200) throw new Error('The payslip PDF could not be made. Please try again.');
      if (!(await Sharing.isAvailableAsync())) throw new Error('This phone cannot open or share files.');
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'Payslip PDF' });
      setPdfSeen(request.id);
    } catch (e) {
      Alert.alert('Payslip PDF', apiError(e, 'The payslip PDF could not be opened.'));
    } finally {
      setPdfBusy('');
    }
  };

  const tint: Record<string, string> = { PENDING: isDark ? '#FBBF24' : '#B45309', APPROVED: isDark ? '#4ADE80' : '#15803D', REJECTED: isDark ? '#F87171' : '#DC2626' };
  const small = { fontSize: 12.5, color: colors.textMid, marginTop: 3 } as const;

  return (
    <View style={{ flex: 1 }}>
      <PagedFlatList
        list={list}
        keyOf={(r) => String(r.id)}
        emptyText="No payslip requests match these filters."
        header={(
          <View>
            <SearchBar value={search} onChange={setSearch} placeholder="Search name, ID or email" onFilter={() => setFilterOpen(true)} filterCount={Number(status !== 'PENDING') + Number(!!month)} />
            {list.state !== 'loading' && !list.error && (
              <Text style={{ fontSize: 13, color: colors.textMid, marginBottom: 10 }}>
                {list.total} {status === 'ALL' ? '' : `${status.toLowerCase()} `}{list.total === 1 ? 'request' : 'requests'}{month ? ` for ${monthLabel(month)}` : ''}
              </Text>
            )}
          </View>
        )}
        renderItem={(r) => {
          const state = String(r.status || '').toUpperCase();
          return (
            <View style={{ backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 14, marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{r.full_name || 'Employee'}</Text>
                  <Text style={small}>{[r.employee_code, r.designation].filter(Boolean).join(' • ')}</Text>
                </View>
                <Text style={{ fontSize: 12, fontWeight: '800', color: tint[state] || colors.textMid, textTransform: 'capitalize' }}>{state.toLowerCase()}</Text>
              </View>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text, marginTop: 10 }}>{monthLabel(r.salary_month)}{r.net_pay != null ? `: ${rupees(r.net_pay)} net` : ''}</Text>
              {r.net_pay != null && <Text style={small}>Gross {rupees(r.gross_earnings)}, deductions {rupees(r.total_deductions)}</Text>}
              {r.working_days != null && <Text style={small}>Attendance {r.present_days ?? 0} of {r.working_days} days, {r.lop_days ?? 0} unpaid</Text>}
              {!!r.requested_at && <Text style={small}>Asked on {dayLabel(r.requested_at)}{r.reviewed_at ? `, reviewed on ${dayLabel(r.reviewed_at)}` : ''}</Text>}
              {(Array.isArray(r.warnings) ? r.warnings : []).map((w: string) => <Text key={w} style={{ fontSize: 12.5, fontWeight: '600', color: tint.PENDING, marginTop: 6 }}>{w}</Text>)}
              {!!r.review_note && <Text style={small}>HR note: {r.review_note}</Text>}
              {(canExport || state === 'PENDING') && (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  {canExport && <KitButton title="Payslip PDF" icon="file-text" onPress={() => openPdf(r)} busy={pdfBusy === r.id} disabled={!!pdfBusy} outline flex />}
                  {state === 'PENDING' && <KitButton title="Review" onPress={() => setReviewing(r)} flex />}
                </View>
              )}
            </View>
          );
        }}
      />
      {filterOpen && (
        <Sheet visible title="Filter" onClose={() => setFilterOpen(false)} footer={<><KitButton title="Reset" onPress={() => { setStatus('PENDING'); setMonth(''); setFilterOpen(false); }} outline large /><KitButton title="Show requests" onPress={() => setFilterOpen(false)} large flex /></>}>
          <Pills label="Status" options={STATUSES} selected={status} onPress={setStatus} />
          <Pills label="Salary month" options={[{ value: '', label: 'Any month' }, ...lastMonths()]} selected={month} onPress={setMonth} />
        </Sheet>
      )}
      {reviewing && (
        <ReviewSheet
          request={reviewing}
          needsPdf={canExport}
          pdfSeen={pdfSeen === reviewing.id}
          pdfBusy={pdfBusy === reviewing.id}
          onPdf={(company) => openPdf(reviewing, company)}
          onClose={() => setReviewing(null)}
          onDone={() => { setReviewing(null); list.reload(); }}
        />
      )}
    </View>
  );
}
