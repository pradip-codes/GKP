import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal,
  TextInput,
} from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { type ThemeColors } from '../../../theme/colors';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import {
  fetchWithdrawalRequests,
  approveWithdrawalRequest,
  rejectWithdrawalRequest,
  manualWalletAdjust,
  fetchRazorpayBalance,
} from '../../../services/super-admin.service';
import apiClient from '../../../services/api';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';
import WalletReconciliation from '../../../components/WalletReconciliation';
import { buildCsvString, exportCsvFile, isInsuranceRow, maskMobileLast4 } from '../../../utils/csvExport';
import { SearchPickerModal, searchPartners, type PickerItem } from '../../../components/admin/SearchPickerModal';
import { PaymentDetailModal, commissionDetail, incentiveDetail, money, type PaymentDetail } from '../../../components/admin/PaymentDetailModal';

type TabId = 'overview' | 'commissions' | 'withdrawals' | 'incentives' | 'team' | 'partners' | 'add_funds' | 'ledger' | 'reconciliation';
type WithdrawalFilter = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';

/** One text-entry dialog shared by every action that needs a reason, note or reference. */
interface PromptState {
  title: string;
  sub: string;
  label: string;
  placeholder: string;
  required: boolean;
  confirmLabel: string;
  danger?: boolean;
  onSubmit: (text: string) => Promise<void>;
}

const WALLET_TABS: { id: TabId; label: string; icon: string }[] = [
  { id: 'overview', label: 'Overview', icon: '📊' },
  { id: 'commissions', label: 'Commissions', icon: '💰' },
  { id: 'withdrawals', label: 'Withdrawals', icon: '💳' },
  { id: 'incentives', label: 'Incentives', icon: '🎁' },
  { id: 'team', label: 'Team', icon: '👥' },
  { id: 'partners', label: 'Partners', icon: '🤝' },
  { id: 'add_funds', label: 'Add Funds', icon: '➕' },
  { id: 'ledger', label: 'Ledger', icon: '📜' },
  { id: 'reconciliation', label: 'Reconciliation', icon: '⚖️' },
];

const WITHDRAWAL_GROUPS: Record<Exclude<WithdrawalFilter, 'ALL'>, string[]> = {
  PENDING: ['PENDING', 'PROCESSING', 'FAILED'],
  APPROVED: ['APPROVED', 'PROCESSED', 'TRANSFERRED', 'COMPLETED', 'PAID'],
  REJECTED: ['REJECTED', 'CANCELLED'],
};
const INCENTIVE_PAID = ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'];
const INCENTIVE_ON_HOLD = ['HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING'];

const up = (s: any) => String(s || '').toUpperCase();
const shortDate = (d: any) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const shortId = (id: any) => (id ? String(id).slice(0, 8) : 'N/A');
const personName = (r: any) => `${r.first_name || ''} ${r.last_name || ''}`.trim() || r.user_name || r.partner_code || 'Partner';
const rowsOf = (res: any): any[] => (Array.isArray(res?.data?.data) ? res.data.data : []);
const errorText = (e: any, fallback: string) => e?.response?.data?.message || e?.message || fallback;

export default function SuperAdminWalletScreen() {
  useTranslation(); // subscribe to language changes
  const { colors } = useTheme();
  const styles = useMemo(() => createThemedStyles(colors), [colors]);

  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [reconciliation, setReconciliation] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [summary, setSummary] = useState<any>(null);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<WithdrawalFilter>('PENDING');
  const [wPage, setWPage] = useState(1);
  const [wPageSize, setWPageSize] = useState<number | 'ALL'>(15);
  const [commSubTab, setCommSubTab] = useState<'pending' | 'approved'>('pending');
  const [incSubTab, setIncSubTab] = useState<'pending' | 'paid' | 'all'>('pending');
  const [incKpi, setIncKpi] = useState<any>({});
  const [teamSummary, setTeamSummary] = useState<any>({});
  const [rows, setRows] = useState<any[]>([]);
  // `search` follows the keyboard, `query` is what the lists are loaded with once typing pauses
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');

  const [detail, setDetail] = useState<PaymentDetail | null>(null);
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [promptText, setPromptText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Manual adjustment
  const [manualVisible, setManualVisible] = useState(false);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [manualPartner, setManualPartner] = useState<PickerItem | null>(null);
  const [manualAmount, setManualAmount] = useState('');
  const [manualType, setManualType] = useState<'credit' | 'debit'>('credit');
  const [manualDesc, setManualDesc] = useState('');

  // New fund request
  const [fundVisible, setFundVisible] = useState(false);
  const [fundAmount, setFundAmount] = useState('');
  const [fundRef, setFundRef] = useState('');
  const [fundNotes, setFundNotes] = useState('');

  // Ignores a slow answer for a tab the user has already left
  const requestNo = useRef(0);

  const load = useCallback(async (isRefresh = false) => {
    const current = ++requestNo.current;
    const isStale = () => current !== requestNo.current;
    if (isRefresh) setRefreshing(true);
    else { setLoading(true); setRows([]); }
    setLoadError('');
    const searchParam = query || undefined;
    try {
      if (activeTab === 'overview' || activeTab === 'withdrawals') {
        const [balance, list] = await Promise.all([
          fetchRazorpayBalance(),
          fetchWithdrawalRequests({ status: 'all', limit: 500, search: activeTab === 'withdrawals' ? searchParam : undefined }),
        ]);
        if (isStale()) return;
        setSummary(balance);
        setWithdrawals(Array.isArray(list?.data) ? list.data : []);
      } else if (activeTab === 'commissions') {
        const res = await apiClient.get(`/wallet/admin/commissions/${commSubTab}`, { params: { limit: 200, search: searchParam } });
        if (!isStale()) setRows(rowsOf(res));
      } else if (activeTab === 'incentives') {
        const res = await apiClient.get('/employees/incentives/overview', { params: { limit: 500, sections: 'table', search: searchParam } });
        if (isStale()) return;
        setIncKpi(res.data?.kpi || {});
        const all: any[] = Array.isArray(res.data?.table?.data) ? res.data.table.data : [];
        setRows(incSubTab === 'all' ? all : all.filter((r) => INCENTIVE_PAID.includes(up(r.status)) === (incSubTab === 'paid')));
      } else if (activeTab === 'reconciliation') {
        const res = await apiClient.get('/wallet/reconciliation');
        if (!isStale()) setReconciliation(res.data?.data || null);
      } else if (activeTab === 'team') {
        const res = await apiClient.get('/wallet/admin/team-commissions', { params: { search: searchParam } });
        if (isStale()) return;
        setTeamSummary(res.data?.data?.summary || {});
        setRows(Array.isArray(res.data?.data?.transactions) ? res.data.data.transactions : []);
      } else {
        const url = { partners: '/wallet/admin/partners-overview', add_funds: '/wallet/admin/fund-requests', ledger: '/wallet/ledger' }[activeTab];
        const res = await apiClient.get(url, { params: { limit: 200, search: searchParam } });
        if (isStale()) return;
        const list = rowsOf(res);
        // The server searches the ledger; partner wallets and fund requests are matched here
        const q = query.toLowerCase();
        setRows(activeTab === 'ledger' || !q ? list : list.filter((r) => [r.name, r.partner_code, r.partner_id, r.id, r.requested_by_name, r.reference_number, r.notes].some((v) => String(v || '').toLowerCase().includes(q))));
      }
    } catch (e: any) {
      if (!isStale()) setLoadError(errorText(e, 'Could not load this section'));
    } finally {
      if (!isStale()) { setLoading(false); setRefreshing(false); }
    }
  }, [activeTab, commSubTab, incSubTab, query]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setWPage(1); }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  const openPrompt = (p: PromptState) => { setPromptText(''); setPrompt(p); };

  const submitPrompt = async () => {
    if (!prompt) return;
    if (prompt.required && !promptText.trim()) return Alert.alert('Required', `${prompt.label} is required.`);
    try {
      setSubmitting(true);
      await prompt.onSubmit(promptText.trim());
      setPrompt(null);
      load(true);
    } catch (e: any) {
      Alert.alert('Failed', errorText(e, 'Could not complete this action'));
    } finally {
      setSubmitting(false);
    }
  };

  /** Ask first, then run the request, show what the server said and refresh the list. */
  const confirmAndRun = (title: string, message: string, confirmLabel: string, id: string, request: () => Promise<any>, danger = false) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: confirmLabel,
        style: danger ? 'destructive' : 'default',
        onPress: async () => {
          try {
            setBusyId(id);
            const res = await request();
            Alert.alert('Done', res?.data?.message || 'Completed');
          } catch (e: any) {
            Alert.alert('Failed', errorText(e, 'Could not complete this action'));
          } finally {
            setBusyId(null);
            load(true);
          }
        },
      },
    ]);
  };

  // ── Withdrawals ──
  const approveWithdrawal = (w: any) => openPrompt({
    title: 'Approve Withdrawal',
    sub: `Approve ${money(w.amount)} for ${personName(w)}. No money is sent yet; use Pay on the Approved list to transfer.`,
    label: 'Note', placeholder: 'Optional note', required: false, confirmLabel: 'Approve',
    onSubmit: async (text) => { await approveWithdrawalRequest(w.id, text || 'Approved by Super Admin'); },
  });
  const rejectWithdrawal = (w: any) => openPrompt({
    title: 'Reject Withdrawal',
    sub: `Reject ${money(w.amount)} for ${personName(w)}. The amount goes back to the wallet.`,
    label: 'Reason', placeholder: 'e.g. Bank account mismatch', required: true, confirmLabel: 'Reject', danger: true,
    onSubmit: async (text) => { await rejectWithdrawalRequest(w.id, text); },
  });
  const payWithdrawal = (w: any) => confirmAndRun(
    'Pay via RazorpayX',
    `This sends real money: ${money(w.net_amount || w.amount)} to ${personName(w)}, A/C ${w.account_number || 'N/A'}. Continue?`,
    'Pay now', w.id,
    () => apiClient.post(`/wallet/admin/withdrawals/${w.id}/process`, { action: 'transfer', approved: true }),
  );

  // ── Commissions ──
  const releaseCommission = (c: any) => confirmAndRun(
    'Release Commission', `Credit ${money(c.amount)} to ${c.user_name || 'the partner'}'s wallet?`, 'Release', c.id,
    () => apiClient.post(`/wallet/admin/commissions/${c.id}/release`, {}),
  );
  const rejectCommission = (c: any) => openPrompt({
    title: 'Reject Commission',
    sub: `Permanently reject ${money(c.amount)} for ${c.user_name || 'this partner'}. This cannot be undone.`,
    label: 'Reason', placeholder: 'e.g. Duplicate application', required: true, confirmLabel: 'Reject', danger: true,
    onSubmit: async (text) => { await apiClient.post(`/wallet/admin/commissions/${c.id}/reject`, { remarks: text }); },
  });

  // ── Incentives ──
  const releaseIncentive = (r: any) => confirmAndRun(
    'Release Incentive', `Add ${money(r.incentive_earned)} to ${r.employee_name || 'this employee'}'s wallet? This cannot be taken back here.`, 'Release', r.incentive_id,
    () => apiClient.post(`/employees/incentives/${r.incentive_id}/update-status`, { status: 'RELEASE' }),
  );
  const holdIncentive = (r: any) => openPrompt({
    title: 'Hold Incentive',
    sub: `Hold ${money(r.incentive_earned)} for ${r.employee_name || 'this employee'}.`,
    label: 'Hold reason', placeholder: 'e.g. App file pending', required: true, confirmLabel: 'Hold', danger: true,
    onSubmit: async (text) => { await apiClient.post(`/employees/incentives/${r.incentive_id}/update-status`, { status: 'HOLD', hold_reason: text }); },
  });

  // ── Fund requests ──
  const submitUtr = (f: any) => openPrompt({
    title: 'Submit UTR',
    sub: `Bank reference for the ${money(f.amount)} transfer.`,
    label: 'UTR / Reference number', placeholder: 'e.g. UTR98218391823', required: true, confirmLabel: 'Submit',
    onSubmit: async (text) => { await apiClient.patch(`/wallet/admin/fund-requests/${f.id}/submit`, { reference_number: text }); },
  });
  const reconcileFund = (f: any, action: 'confirm' | 'reject') => confirmAndRun(
    action === 'confirm' ? 'Confirm Receipt' : 'Reject Request',
    action === 'confirm' ? `Confirm that ${money(f.amount)} was received in the bank?` : `Reject the ${money(f.amount)} request?`,
    action === 'confirm' ? 'Confirm' : 'Reject', f.id,
    () => apiClient.patch(`/wallet/admin/fund-requests/${f.id}/reconcile`, { action }),
    action === 'reject',
  );
  const createFundRequest = async () => {
    const amount = parseFloat(fundAmount);
    if (!(amount > 0)) return Alert.alert('Invalid amount', 'Enter an amount greater than 0.');
    try {
      setSubmitting(true);
      const res = await apiClient.post('/wallet/admin/fund-requests', {
        amount,
        payment_method: 'bank_transfer',
        reference_number: fundRef.trim() || undefined,
        notes: fundNotes.trim() || undefined,
      });
      setFundVisible(false);
      setFundAmount(''); setFundRef(''); setFundNotes('');
      const bank = res.data?.data?.business_bank_details;
      Alert.alert('Request created', bank ? `Transfer ${money(amount)} to:\n${bank.account_name}\n${bank.bank_name}\nA/C ${bank.account_number}\nIFSC ${bank.ifsc_code}` : 'Fund request created.');
      load(true);
    } catch (e: any) {
      Alert.alert('Failed', errorText(e, 'Could not create the request'));
    } finally {
      setSubmitting(false);
    }
  };

  // ── Manual adjustment ──
  const handleManualAdjust = async () => {
    const amount = parseFloat(manualAmount);
    if (!manualPartner) return Alert.alert('Partner required', 'Choose a partner.');
    if (!(amount > 0)) return Alert.alert('Invalid amount', 'Enter an amount greater than 0.');
    try {
      setSubmitting(true);
      await manualWalletAdjust(manualPartner.id, amount, manualType, manualDesc.trim() || undefined);
      setManualVisible(false);
      setManualPartner(null); setManualAmount(''); setManualDesc('');
      Alert.alert('Success', `Wallet ${manualType === 'credit' ? 'credited' : 'debited'} by ${money(amount)}`);
      load(true);
    } catch (e: any) {
      Alert.alert('Failed', errorText(e, 'Could not adjust the wallet'));
    } finally {
      setSubmitting(false);
    }
  };

  const filteredWithdrawals = statusFilter === 'ALL'
    ? withdrawals
    : withdrawals.filter((w) => WITHDRAWAL_GROUPS[statusFilter].includes(up(w.status)));

  // ── Export of whatever the open tab shows ──
  const handleExport = async () => {
    let headers: string[];
    let data: any[][];
    if (activeTab === 'overview' || activeTab === 'withdrawals') {
      headers = ['Partner', 'Code', 'Amount', 'TDS', 'Net Amount', 'Status', 'Requested At', 'UTR', 'Note'];
      data = filteredWithdrawals.map((w) => [personName(w), w.partner_code, w.amount, w.tds_amount, w.net_amount, w.status, shortDate(w.requested_at || w.created_at), w.utr, w.rejection_reason || w.admin_note]);
    } else if (activeTab === 'commissions' || activeTab === 'team') {
      headers = ['Beneficiary', 'Code', 'Product ID', 'Product', 'Bank', 'Application', 'Customer', 'Mobile', 'Type', 'Amount', 'Status', 'Date'];
      data = rows.map((c) => [c.user_name || c.child_partner_name, c.partner_code || c.child_partner_code, c.product_id, c.product_name, c.bank_name, c.app_number, c.customer_name, isInsuranceRow(c) ? maskMobileLast4(c.customer_mobile) : c.customer_mobile, c.transaction_type, c.amount, c.status, shortDate(c.created_at)]);
    } else if (activeTab === 'incentives') {
      headers = ['Employee', 'Code', 'Product ID', 'Product', 'Bank', 'Application', 'Customer', 'Mobile', 'Amount', 'Status', 'Payment Reference', 'Date'];
      data = rows.map((r) => [r.employee_name, r.emp_code, r.product_id, r.product_name, r.bank_name, r.app_number, r.customer_name, isInsuranceRow(r) ? maskMobileLast4(r.customer_mobile) : r.customer_mobile, r.incentive_earned, r.status, r.payment_reference, shortDate(r.created_at)]);
    } else if (activeTab === 'partners') {
      headers = ['Partner', 'Code', 'Status', 'Balance'];
      data = rows.map((p) => [p.name, p.partner_code, p.status, p.balance]);
    } else if (activeTab === 'add_funds') {
      headers = ['Requested By', 'Amount', 'Status', 'Reference', 'Notes', 'Date'];
      data = rows.map((f) => [f.requested_by_name, f.amount, f.status, f.reference_number, f.notes, shortDate(f.created_at)]);
    } else {
      headers = ['User', 'Code', 'Type', 'Credit', 'Debit', 'Balance After', 'Status', 'Description', 'Date'];
      data = rows.map((l) => [personName(l), l.partner_code, l.transaction_type, l.credit, l.debit, l.balance_after, l.status, l.description, shortDate(l.created_at)]);
    }
    if (!data.length) return Alert.alert('Export', 'There are no records to export.');
    try {
      setExporting(true);
      await exportCsvFile(`wallet_${activeTab}_${new Date().toISOString().slice(0, 10)}.csv`, buildCsvString(headers, data.map((r) => r.map((v) => v ?? ''))), 'Export');
    } catch (e: any) {
      Alert.alert('Export failed', errorText(e, 'Could not export'));
    } finally {
      setExporting(false);
    }
  };

  // ── Small render helpers ──
  const renderBadge = (status: any) => {
    const s = up(status) || 'PENDING';
    const good = [...WITHDRAWAL_GROUPS.APPROVED, ...INCENTIVE_PAID, 'CONFIRMED', 'CREDITED', 'ACTIVE'].includes(s);
    const bad = [...WITHDRAWAL_GROUPS.REJECTED, 'FAILED'].includes(s);
    const color = good ? colors.success : bad ? colors.danger : '#D97706';
    return (
      <View style={[styles.statusBadge, { backgroundColor: `${color}20` }]}>
        <Text style={[styles.statusBadgeText, { color }]}>{s.replace(/_/g, ' ')}</Text>
      </View>
    );
  };

  const renderButton = (label: string, onPress: () => void, color: string, id?: string) => {
    const busy = id !== undefined && busyId === id;
    return (
      <TouchableOpacity key={label} style={[styles.actionBtn, { backgroundColor: color }, busy && { opacity: 0.6 }]} onPress={onPress} disabled={busy}>
        <Text style={styles.actionBtnText}>{label}</Text>
      </TouchableOpacity>
    );
  };

  const renderPills = (options: string[][], value: string, onChange: (v: any) => void) => (
    <View style={styles.filterRow}>
      {options.map(([key, label]) => (
        <TouchableOpacity key={key} style={[styles.filterBtn, value === key && styles.activeFilterBtn]} onPress={() => onChange(key)}>
          <Text style={[styles.filterBtnText, value === key && styles.activeFilterBtnText]}>{label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  const renderKpis = (items: string[][]) => (
    <View style={styles.kpiRow}>
      {items.map(([label, value]) => (
        <View key={label} style={styles.miniKpi}>
          <Text style={styles.miniKpiLabel}>{label}</Text>
          <Text style={styles.miniKpiValue}>{value}</Text>
        </View>
      ))}
    </View>
  );

  /** Product, application and customer lines shared by commission, team and incentive cards. */
  const renderProduct = (r: any) => (
    <View style={styles.bankBox}>
      <Text style={styles.bankValue}>{r.product_name || 'N/A'}{r.bank_name ? ` • ${r.bank_name}` : ''}</Text>
      <Text style={styles.bankSub}>Product ID: {shortId(r.product_id)} • App: {r.app_number || 'N/A'}</Text>
      <Text style={styles.bankSub}>Customer: {r.customer_name || 'N/A'}{r.customer_mobile ? ` (${r.customer_mobile})` : ''}</Text>
    </View>
  );

  const renderHead = (title: string, sub: string, amount: string, status: any, amountColor = colors.primary) => (
    <View style={styles.cardHeader}>
      <View style={{ flex: 1, marginRight: 8 }}>
        <Text style={styles.partnerName}>{title}</Text>
        <Text style={styles.reqSub}>{sub}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: amountColor }}>{amount}</Text>
        {renderBadge(status)}
      </View>
    </View>
  );

  const renderWithdrawals = () => {
    const total = filteredWithdrawals.length;
    const size = wPageSize === 'ALL' ? Math.max(total, 1) : wPageSize;
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(wPage, pages);
    return (
      <>
        {renderPills([['PENDING', 'Pending'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected'], ['ALL', 'All']], statusFilter, (v) => { setStatusFilter(v); setWPage(1); })}
        {total === 0 && <Text style={styles.emptyDesc}>{i18n.t('wallet.no_withdrawal_requests', 'No Withdrawal Requests')}</Text>}
        {filteredWithdrawals.slice((page - 1) * size, page * size).map((w) => (
          <Card key={w.id} style={styles.reqCard}>
            {renderHead(personName(w), `${w.partner_code || ''} • ${shortDate(w.requested_at || w.created_at)}`, money(w.amount), w.status)}
            <View style={styles.bankBox}>
              <Text style={styles.bankValue}>{w.bank_name || 'Bank N/A'} • A/C: {w.account_number || 'N/A'}</Text>
              <Text style={styles.bankSub}>IFSC: {w.ifsc_code || 'N/A'}{w.upi_id ? ` • UPI: ${w.upi_id}` : ''}</Text>
              {w.net_amount != null && <Text style={styles.bankSub}>TDS: {money(w.tds_amount)} • Net: {money(w.net_amount)}</Text>}
              {!!w.utr && <Text style={styles.bankSub}>UTR: {w.utr}</Text>}
              {!!w.rejection_reason && <Text style={[styles.bankSub, { color: colors.danger }]}>Reason: {w.rejection_reason}</Text>}
            </View>
            {up(w.status) === 'PENDING' && (
              <View style={styles.actionRow}>
                {renderButton('Reject', () => rejectWithdrawal(w), colors.danger, w.id)}
                {renderButton('Approve', () => approveWithdrawal(w), colors.success, w.id)}
              </View>
            )}
            {up(w.status) === 'APPROVED' && (
              <View style={styles.actionRow}>{renderButton('Pay via RazorpayX', () => payWithdrawal(w), colors.primary, w.id)}</View>
            )}
          </Card>
        ))}
        {total > 0 && (
          <View style={styles.pager}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {([15, 50, 'ALL'] as const).map((n) => (
                <TouchableOpacity key={String(n)} onPress={() => { setWPageSize(n); setWPage(1); }} style={[styles.pageBtn, wPageSize === n && { backgroundColor: colors.primary }]}>
                  <Text style={[styles.pageBtnText, wPageSize === n && { color: '#fff' }]}>{n === 'ALL' ? 'All' : n}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.reqSub}>Page {page} of {pages} • {total} requests</Text>
            {pages > 1 && (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity disabled={page <= 1} onPress={() => setWPage(page - 1)} style={[styles.pageBtn, page <= 1 && { opacity: 0.4 }]}><Text style={styles.pageBtnText}>Previous</Text></TouchableOpacity>
                <TouchableOpacity disabled={page >= pages} onPress={() => setWPage(page + 1)} style={[styles.pageBtn, page >= pages && { opacity: 0.4 }]}><Text style={styles.pageBtnText}>Next</Text></TouchableOpacity>
              </View>
            )}
          </View>
        )}
      </>
    );
  };

  const renderOverview = () => {
    const val = (key: string) => (summary ? money(summary[key]) : '—');
    const pendingCount = withdrawals.filter((w) => up(w.status) === 'PENDING').length;
    return (
      <View style={{ marginBottom: spacing.md }}>
        <View style={[styles.overviewCard, { marginBottom: spacing.sm }]}>
          <Text style={styles.overviewLabel}>{i18n.t('wallet.pending_settlements', 'Pending Settlements')}</Text>
          <Text style={[styles.overviewAmount, { color: '#F59E0B' }]}>{val('pending_payouts')}</Text>
          <Text style={styles.overviewSub}>{pendingCount} requests awaiting action</Text>
        </View>
        {renderKpis([[i18n.t('wallet.total_disbursed', 'Total Disbursed'), val('total_payouts')], ['Paid Today', val('todays_payouts')]])}
        {renderKpis([['Owed to Partners', val('partner_liability')], ['Failed Payouts', val('failed_payouts')]])}
        {renderKpis([[summary?.is_simulated ? 'RazorpayX Balance (simulated)' : 'RazorpayX Live Balance', val('available_balance')]])}
      </View>
    );
  };

  const renderTab = () => {
    if (activeTab === 'overview') return <>{renderOverview()}{renderWithdrawals()}</>;
    if (activeTab === 'withdrawals') return renderWithdrawals();
    if (activeTab === 'reconciliation') return <WalletReconciliation data={reconciliation} />;

    if (activeTab === 'commissions') return (
      <>
        {renderPills([['pending', 'Pending'], ['approved', 'Released']], commSubTab, setCommSubTab)}
        {rows.length === 0 && <Text style={styles.emptyDesc}>No {commSubTab === 'pending' ? 'pending' : 'released'} commissions</Text>}
        {rows.map((c) => (
          <Card key={c.id} style={styles.reqCard}>
            {renderHead(c.user_name || 'Partner', `${c.partner_code || ''} • ${shortDate(c.released_at || c.created_at)}`, money(c.amount), c.status)}
            {renderProduct(c)}
            <View style={styles.actionRow}>
              {renderButton('View', () => setDetail(commissionDetail(c)), '#64748B')}
              {commSubTab === 'pending' && renderButton('Reject', () => rejectCommission(c), colors.danger, c.id)}
              {commSubTab === 'pending' && renderButton('Release', () => releaseCommission(c), colors.primary, c.id)}
            </View>
          </Card>
        ))}
      </>
    );

    if (activeTab === 'incentives') return (
      <>
        {renderKpis([['Earned', money(incKpi.total_earned)], ['Released', money(incKpi.total_paid)]])}
        {renderKpis([['Pending', money(incKpi.pending_payouts)], ['On Hold', money(incKpi.on_hold)]])}
        {renderPills([['pending', 'Pending'], ['paid', 'Released'], ['all', 'All']], incSubTab, setIncSubTab)}
        {rows.length === 0 && <Text style={styles.emptyDesc}>No incentives</Text>}
        {rows.map((r) => {
          const s = up(r.status) || 'PENDING';
          return (
            <Card key={r.incentive_id} style={styles.reqCard}>
              {renderHead(r.employee_name || 'Employee', `${r.emp_code || ''} • ${shortDate(r.created_at)}`, money(r.incentive_earned), s)}
              {renderProduct(r)}
              <View style={styles.actionRow}>
                {renderButton('View', () => setDetail(incentiveDetail(r)), '#64748B')}
                {s === 'PENDING' && renderButton('Hold', () => holdIncentive(r), '#D97706', r.incentive_id)}
                {(s === 'PENDING' || INCENTIVE_ON_HOLD.includes(s)) && renderButton('Release', () => releaseIncentive(r), colors.primary, r.incentive_id)}
              </View>
            </Card>
          );
        })}
      </>
    );

    if (activeTab === 'team') return (
      <>
        {renderKpis([['Team Members', String(teamSummary.total_team_members || 0)], ['Parent Partners', String(teamSummary.active_parent_partners || 0)]])}
        {renderKpis([['Team Commission', money(teamSummary.total_team_commission)], ['Override Commission', money(teamSummary.total_override_commission)]])}
        {rows.length === 0 && <Text style={styles.emptyDesc}>No team commissions</Text>}
        {rows.map((t) => (
          <Card key={t.id} style={styles.reqCard}>
            {renderHead(t.child_partner_name || t.child_partner_code || 'Partner', `${t.child_partner_code || ''} • ${shortDate(t.created_at)}`, money(t.amount), t.status)}
            <Text style={styles.reqSub}>Parent: {t.parent_partner_name || 'None'} • {up(t.transaction_type).replace(/_/g, ' ')}</Text>
            {renderProduct(t)}
            <View style={styles.actionRow}>{renderButton('View', () => setDetail(commissionDetail(t)), '#64748B')}</View>
          </Card>
        ))}
      </>
    );

    if (activeTab === 'partners') return (
      <>
        {rows.length === 0 && <Text style={styles.emptyDesc}>No partner wallets</Text>}
        {rows.map((p, i) => (
          <Card key={p.partner_id || i} style={styles.reqCard}>{renderHead(p.name || 'Partner', p.partner_code || '', money(p.balance), p.status)}</Card>
        ))}
      </>
    );

    if (activeTab === 'add_funds') return (
      <>
        <View style={[styles.actionRow, { marginTop: 0, marginBottom: spacing.sm }]}>{renderButton('New Fund Request', () => setFundVisible(true), colors.primary)}</View>
        {rows.length === 0 && <Text style={styles.emptyDesc}>No fund requests</Text>}
        {rows.map((f) => {
          const s = up(f.status);
          return (
            <Card key={f.id} style={styles.reqCard}>
              {renderHead(f.requested_by_name || 'Admin', shortDate(f.created_at), money(f.amount), s)}
              <Text style={styles.reqSub}>UTR: {f.reference_number || 'Not submitted'}</Text>
              {!!f.notes && <Text style={styles.reqSub}>{f.notes}</Text>}
              {!['CONFIRMED', 'REJECTED'].includes(s) && (
                <View style={styles.actionRow}>
                  {renderButton('Reject', () => reconcileFund(f, 'reject'), colors.danger, f.id)}
                  {s !== 'SUBMITTED' && renderButton('Submit UTR', () => submitUtr(f), '#64748B', f.id)}
                  {renderButton('Confirm', () => reconcileFund(f, 'confirm'), colors.success, f.id)}
                </View>
              )}
            </Card>
          );
        })}
      </>
    );

    return (
      <>
        {rows.length === 0 && <Text style={styles.emptyDesc}>No ledger entries</Text>}
        {rows.map((l) => {
          const isCredit = Number(l.credit) > 0;
          return (
            <Card key={l.id} style={styles.reqCard}>
              {renderHead(personName(l), `${l.partner_code || ''} • ${shortDate(l.created_at)}`, `${isCredit ? '+' : '−'}${money(isCredit ? l.credit : l.debit)}`, l.status, isCredit ? colors.success : colors.danger)}
              <Text style={[styles.reqSub, { marginTop: 6 }]}>{l.description || up(l.transaction_type).replace(/_/g, ' ') || 'Ledger entry'}</Text>
              {l.balance_after != null && <Text style={styles.reqSub}>Balance after: {money(l.balance_after)}</Text>}
            </Card>
          );
        })}
      </>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>{i18n.t('wallet.wallet_settlements', 'Wallet & Settlements')}</Text>
        </View>
        <TouchableOpacity
          style={{ padding: 7, borderRadius: 8, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border }}
          onPress={() => load(true)}
          accessibilityLabel="Refresh"
        >
          <Icon name="refresh-cw" size={16} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} colors={[colors.primary]} />}
        keyboardShouldPersistTaps="handled"
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.tabScroll}>
          {WALLET_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.tabButton, { backgroundColor: active ? colors.primary : colors.card, borderColor: active ? colors.primary : colors.border }]}
                onPress={() => setActiveTab(tab.id)}
                activeOpacity={0.7}
              >
                <Text style={{ fontSize: 15 }}>{tab.icon}</Text>
                <Text style={[styles.tabButtonText, { color: active ? '#FFF' : colors.text }]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: spacing.md }}>
          <TouchableOpacity style={styles.actionRowBtn} onPress={() => setManualVisible(true)}>
            <Icon name="plus-circle" size={15} color={colors.primary} />
            <Text style={styles.actionRowBtnText}>Manual Adjust</Text>
          </TouchableOpacity>
          {activeTab !== 'reconciliation' && (
            <TouchableOpacity style={[styles.actionRowBtn, { backgroundColor: colors.primary }]} onPress={handleExport} disabled={exporting}>
              {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={15} color="#fff" />}
              <Text style={[styles.actionRowBtnText, { color: '#fff' }]}>Export CSV</Text>
            </TouchableOpacity>
          )}
        </View>

        {activeTab !== 'overview' && activeTab !== 'reconciliation' && (
          <View style={styles.searchBox}>
            <Icon name="search" size={16} color={colors.textLight} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Product ID, name or transaction ID"
              placeholderTextColor={colors.textLight}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search transactions"
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={10} accessibilityLabel="Clear search"><Icon name="x" size={16} color={colors.textLight} /></TouchableOpacity>
            )}
          </View>
        )}

        <View style={styles.contentList}>
          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
          ) : loadError ? (
            <View style={{ alignItems: 'center', paddingVertical: 40, gap: 12 }}>
              <Text style={styles.emptyDesc}>{loadError}</Text>
              <TouchableOpacity style={styles.actionRowBtn} onPress={() => load()}><Text style={styles.actionRowBtnText}>Try again</Text></TouchableOpacity>
            </View>
          ) : renderTab()}
        </View>
      </ScrollView>

      <PaymentDetailModal detail={detail} onClose={() => setDetail(null)} />

      {/* Reason / note / reference */}
      <Modal visible={!!prompt} transparent animationType="fade" onRequestClose={() => setPrompt(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{prompt?.title}</Text>
            <Text style={styles.modalSub}>{prompt?.sub}</Text>
            <Text style={styles.modalLabel}>{prompt?.label}{prompt?.required ? ' *' : ''}</Text>
            <TextInput style={styles.modalInput} value={promptText} onChangeText={setPromptText} placeholder={prompt?.placeholder} placeholderTextColor={colors.textLight} />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setPrompt(null)} disabled={submitting}>
                <Text style={styles.modalCancelText}>{i18n.t('wallet.cancel', 'Cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: prompt?.danger ? colors.danger : colors.primary }]} onPress={submitPrompt} disabled={submitting}>
                {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmText}>{prompt?.confirmLabel}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manual wallet adjustment */}
      <Modal visible={manualVisible} transparent animationType="fade" onRequestClose={() => setManualVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Manual Wallet Adjustment</Text>
            <Text style={styles.modalSub}>Credit or debit a partner wallet directly (creates a ledger entry).</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['credit', 'debit'] as const).map((t) => {
                const tone = t === 'credit' ? colors.primary : colors.danger;
                return (
                  <TouchableOpacity key={t} style={[styles.typeBtn, manualType === t && { backgroundColor: tone, borderColor: tone }]} onPress={() => setManualType(t)}>
                    <Text style={[styles.typeBtnText, manualType === t && { color: '#fff' }]}>{t === 'credit' ? 'Credit +' : 'Debit −'}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={styles.modalLabel}>Partner *</Text>
            <TouchableOpacity style={styles.modalInput} onPress={() => setPickerVisible(true)}>
              <Text style={{ fontSize: 13, color: manualPartner ? colors.text : colors.textLight }}>
                {manualPartner ? `${manualPartner.label}${manualPartner.sub ? ` (${manualPartner.sub})` : ''}` : 'Choose a partner'}
              </Text>
            </TouchableOpacity>
            <Text style={styles.modalLabel}>Amount (₹) *</Text>
            <TextInput style={styles.modalInput} placeholder="0.00" placeholderTextColor={colors.textLight} value={manualAmount} onChangeText={setManualAmount} keyboardType="decimal-pad" />
            <Text style={styles.modalLabel}>Description</Text>
            <TextInput style={styles.modalInput} placeholder="Reason for adjustment" placeholderTextColor={colors.textLight} value={manualDesc} onChangeText={setManualDesc} />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setManualVisible(false)} disabled={submitting}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: manualType === 'credit' ? colors.primary : colors.danger }]} onPress={handleManualAdjust} disabled={submitting}>
                {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmText}>{manualType === 'credit' ? 'Credit' : 'Debit'}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
        {/* Nested so iOS can show it above the adjustment dialog */}
        <SearchPickerModal
          visible={pickerVisible}
          title="Choose Partner"
          search={searchPartners}
          onClose={() => setPickerVisible(false)}
          onSelect={(p) => { setManualPartner(p); setPickerVisible(false); }}
        />
      </Modal>

      {/* New fund request */}
      <Modal visible={fundVisible} transparent animationType="fade" onRequestClose={() => setFundVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>New Fund Request</Text>
            <Text style={styles.modalSub}>Records a bank transfer into the RazorpayX business account.</Text>
            <Text style={styles.modalLabel}>Amount (₹) *</Text>
            <TextInput style={styles.modalInput} placeholder="0.00" placeholderTextColor={colors.textLight} value={fundAmount} onChangeText={setFundAmount} keyboardType="decimal-pad" />
            <Text style={styles.modalLabel}>UTR / Reference (if already transferred)</Text>
            <TextInput style={styles.modalInput} placeholder="Optional" placeholderTextColor={colors.textLight} value={fundRef} onChangeText={setFundRef} />
            <Text style={styles.modalLabel}>Notes</Text>
            <TextInput style={styles.modalInput} placeholder="Optional" placeholderTextColor={colors.textLight} value={fundNotes} onChangeText={setFundNotes} />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setFundVisible(false)} disabled={submitting}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: colors.primary }]} onPress={createFundRequest} disabled={submitting}>
                {submitting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmText}>Create</Text>}
              </TouchableOpacity>
            </View>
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
  tabScroll: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
  },
  tabButtonText: {
    fontSize: 12,
    fontWeight: '700',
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
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: C.text,
  },
  overviewCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: C.border,
  },
  overviewLabel: {
    fontSize: 11,
    color: C.textLight,
    fontWeight: '600',
  },
  overviewAmount: {
    fontSize: 24,
    fontWeight: '800',
    marginVertical: 4,
  },
  overviewSub: {
    fontSize: 11,
    color: C.textMid,
  },
  kpiRow: {
    flexDirection: 'row',
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: spacing.md, marginTop: spacing.sm, paddingHorizontal: 12, height: 44, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  searchInput: { flex: 1, fontSize: 14, color: C.text, padding: 0 },
  miniKpi: {
    flex: 1,
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: C.border,
  },
  miniKpiLabel: {
    fontSize: 10,
    color: C.textLight,
    fontWeight: '600',
  },
  miniKpiValue: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
    marginTop: 2,
  },
  filterRow: {
    flexDirection: 'row',
    marginBottom: spacing.sm,
    borderRadius: 8,
    backgroundColor: C.card,
    padding: spacing.xs,
    borderWidth: 1,
    borderColor: C.border,
    gap: 4,
  },
  filterBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
  },
  activeFilterBtn: {
    backgroundColor: `${C.primary}15`,
  },
  filterBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textLight,
  },
  activeFilterBtnText: {
    color: C.primary,
    fontWeight: '700',
  },
  contentList: {
    flex: 1,
    padding: spacing.md,
  },
  emptyDesc: {
    fontSize: 12,
    color: C.textMid,
    marginTop: 4,
    textAlign: 'center',
  },
  reqCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  partnerName: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
  },
  reqSub: {
    fontSize: 11,
    color: C.textMid,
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
  bankBox: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  bankValue: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    marginTop: 2,
  },
  bankSub: {
    fontSize: 11,
    color: C.textMid,
    marginTop: 1,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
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
  modalInput: {
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.inputBorder,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    marginBottom: spacing.md,
    color: C.text,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: C.textMid,
  },
  modalConfirmBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
  },
  modalConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  actionRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.primary,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  actionRowBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: C.primary,
  },
  typeBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  typeBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: C.textMid,
  },
  pager: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 10,
  },
  pageBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: C.bgTertiary,
  },
  pageBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
    marginBottom: 4,
    marginTop: 8,
  },
});
};
