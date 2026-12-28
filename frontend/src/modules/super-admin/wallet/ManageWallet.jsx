import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../../services/api';
import { useTheme, makeS } from '../../../contexts/ThemeContext';
import { useAuthStore } from '../../../app/store/authStore';
import { canExportData } from '../../../utils/subAdminUtils';
import { isInsurance, maskInsuranceMobile } from '../../../utils/insuranceConfig';
import { 
  MdSearch, MdAccountBalance, MdCheckCircle, MdBlock, 
  MdCompareArrows, MdHistory, MdFileDownload, MdClose, MdRefresh,
  MdArrowForward, MdTrendingUp, MdAccountBalanceWallet, MdLock,
  MdFilterList, MdTrendingDown, MdPeople, MdAttachMoney, MdPictureAsPdf,
  MdFileUpload, MdReceipt, MdAssignmentReturn, MdLayers, MdCheck,
  MdCalendarToday, MdAddCard, MdCheckCircleOutline, MdPieChart,
  MdScale, MdFlashOn, MdBuild, MdCloudUpload, MdDescription,
  MdBarChart, MdAssignment
} from 'react-icons/md';

// ── Clean Empty Default Arrays for 100% Dynamic Backend Data ────────
const DEFAULT_WITHDRAWALS = [];
const DEFAULT_ADD_FUNDS = [];
const DEFAULT_COMMISSIONS = [];
const DEFAULT_PARTNERS = [];
const DEFAULT_LEDGER = [];

// Only the newest request may fill the screen, so a slow answer cannot undo a later search
const latestRequest = { no: 0 };

export default function ManageWallet() {
  const { C, isDark } = useTheme();
  const S = makeS(C);
  const user = useAuthStore((s) => s.user);
  const canExport = canExportData(user);
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => searchParams.get('tab') || 'commissions');
  const [commissionSubTab, setCommissionSubTab] = useState('pending'); // 'pending' | 'approved'
  const [withdrawalSubTab, setWithdrawalSubTab] = useState('pending'); // 'pending' | 'approved'
  const [nowTime, setNowTime] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // 1-Hour Window Calculation Helper for Undo/Reject after approval
  const getRemainingUndoTime = (approvedAtStr) => {
    if (!approvedAtStr) return { canUndo: false, label: 'Reject Expired', remainingMins: 0, remainingSecs: 0 };
    const approvedTime = new Date(approvedAtStr).getTime();
    if (isNaN(approvedTime)) return { canUndo: false, label: 'Reject Expired', remainingMins: 0, remainingSecs: 0 };
    const elapsedMs = nowTime - approvedTime;
    const ONE_HOUR_MS = 60 * 60 * 1000;
    if (elapsedMs < 0 || elapsedMs >= ONE_HOUR_MS) {
      return { canUndo: false, label: 'Reject Expired (>1h)', remainingMins: 0, remainingSecs: 0 };
    }
    const remainingMs = ONE_HOUR_MS - elapsedMs;
    const remainingMins = Math.floor(remainingMs / 60000);
    const remainingSecs = Math.floor((remainingMs % 60000) / 1000);
    const timeLabel = remainingMins > 0 
      ? `Reject (${remainingMins}m ${remainingSecs}s left)`
      : `Reject (${remainingSecs}s left)`;
    return { canUndo: true, label: timeLabel, remainingMins, remainingSecs };
  };

  useEffect(() => {
    const tabFromUrl = searchParams.get('tab');
    if (tabFromUrl && tabFromUrl !== activeTab) {
      const timer = setTimeout(() => setActiveTab(tabFromUrl), 0);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Filters State
  const [filters, setFilters] = useState({
    fromDate: '2026-08-01',
    toDate: new Date().toISOString().split('T')[0],
    role: 'all',
    userSearch: '',
    status: 'all',
    txnType: 'all',
    product: 'all',
    bank: 'all'
  });
  const [showFilterBar, setShowFilterBar] = useState(false);

  // Data States
  const [withdrawals, setWithdrawals] = useState([]);
  const [addFundsReqs, setAddFundsReqs] = useState([]);
  const [pendingCommissions, setPendingCommissions] = useState([]);
  const [partnersOverview, setPartnersOverview] = useState([]);
  const [ledgerEntries, setLedgerEntries] = useState([]);
  const [teamCommissions, setTeamCommissions] = useState({ summary: {}, transactions: [] });
  const [employeeIncentives, setEmployeeIncentives] = useState({ kpi: {}, pending: [], paid: [], all: [] });
  const [incentiveSubTab, setIncentiveSubTab] = useState('pending'); // 'pending' | 'paid' | 'all'
  const [incentiveSearch, setIncentiveSearch] = useState('');
  const [selectedIncentives, setSelectedIncentives] = useState([]);
  const [reconciliation, setReconciliation] = useState(null);
  const [razorpayBalance, setRazorpayBalance] = useState(null);
  const [_loading, setLoading] = useState(true);
  const [toastNotification, setToastNotification] = useState(null);

  const showToast = (message, type = 'success') => {
    setToastNotification({ message, type });
    setTimeout(() => setToastNotification(null), 5000);
  };

  // Modal States
  const [manualAdjModal, setManualAdjModal] = useState(false);
  const [addFundsModal, setAddFundsModal] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [releasedCommissions, setReleasedCommissions] = useState([]);
  const [viewDetailModalItem, setViewDetailModalItem] = useState(null);
  const [rejectModalItem, setRejectModalItem] = useState(null); // { item, type, reason }
  const [activeFullViewModal, setActiveFullViewModal] = useState(null);
  const [modalSearchTerm, setModalSearchTerm] = useState('');
  const [modalStatusFilter, setModalStatusFilter] = useState('all');
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' && window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Form States
  const [adjForm, setAdjForm] = useState({ partner_id: '', amount: '', txn_type: 'credit', description: '' });
  const [fundForm, setFundForm] = useState({ amount: '', payment_method: 'bank_transfer', notes: '', reference_number: '' });
  const [actionLoading, setActionLoading] = useState(false);

  // ── Client-side global filters (Status / Txn Type / Product / Search) ──
  const STATUS_GROUPS = {
    pending: ['pending', 'hold', 'on_hold', 'held', 'review'],
    approved: ['approved', 'accept'],
    processing: ['processing', 'submitted', 'transfer', 'verification'],
    completed: ['completed', 'processed', 'transferred', 'success', 'released', 'paid', 'confirmed'],
    rejected: ['reject', 'failed', 'cancel']
  };

  const matchesStatusFilter = (rawStatus, kind) => {
    if (filters.status === 'all' || kind === 'partner') return true;
    const s = (rawStatus || '').toLowerCase();
    const groups = STATUS_GROUPS[filters.status] || [filters.status];
    return groups.some(k => s.includes(k));
  };

  const matchesTxnTypeFilter = (item, kind) => {
    const t = filters.txnType;
    if (t === 'all') return true;
    if (kind === 'withdrawal') return t === 'debit' || t === 'settlement';
    if (kind === 'fund') return t === 'add_funds';
    if (kind === 'partner') return true;
    if (kind === 'team' || kind === 'incentive') return t === 'credit';
    const tt = `${item.transaction_type || ''} ${item.type || ''} ${item.txn_type || ''}`.toLowerCase();
    const credit = parseFloat(item.credit || 0) > 0;
    const debit = parseFloat(item.debit || 0) > 0;
    if (t === 'credit') return credit || /commission|credit|incentive|adjust|refund|bonus|earning/.test(tt);
    if (t === 'debit') return debit || /debit|withdraw|payout|fee|charge|penalty/.test(tt);
    if (t === 'settlement') return /settle|withdraw|payout|transfer|disburse/.test(tt) || debit;
    if (t === 'add_funds') return /fund|topup|top-up|add.?fund|deposit/.test(tt);
    return true;
  };

  const PRODUCT_KEYS = { credit_card: 'card', loans: 'loan', insurance: 'insur' };
  const matchesProductFilter = (item, kind) => {
    if (filters.product === 'all') return true;
    if (!['commission', 'ledger', 'incentive', 'team'].includes(kind)) return true;
    const key = PRODUCT_KEYS[filters.product] || filters.product;
    const hay = `${item.product_name || ''} ${item.product || ''} ${item.category || ''} ${item.product_type || ''} ${item.bank_name || ''}`.toLowerCase();
    return hay.includes(key);
  };

  // These lists are searched by the server, which also looks at columns the rows do not carry
  const SERVER_SEARCHED = ['withdrawal', 'commission', 'ledger', 'incentive', 'team'];

  const matchesUserFilter = (item, kind) => {
    const q = (filters.userSearch || '').trim().toLowerCase();
    if (!q || SERVER_SEARCHED.includes(kind)) return true;
    const hay = [
      item.user_name, item.first_name, item.last_name, item.partner_code,
      item.emp_code, item.employee_name, item.employee_code, item.name,
      item.mobile, item.email, item.id, item.app_number,
      item.customer_name, item.application_number, item.requested_by_name, item.requested_by_email,
      item.reference_number, item.partner_id, item.notes
    ].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  };

  const applyClientFilters = (arr, dateField, kind) => {
    if (!Array.isArray(arr)) return [];
    let out = arr;
    if (dateField && (filters.fromDate || filters.toDate)) {
      const start = filters.fromDate ? new Date(filters.fromDate).getTime() : 0;
      const end = filters.toDate ? new Date(filters.toDate).setHours(23, 59, 59, 999) : Infinity;
      out = out.filter(item => {
        const d = new Date(item[dateField] || item.requested_at || item.created_at || Date.now()).getTime();
        return d >= start && d <= end;
      });
    }
    return out.filter(item =>
      matchesStatusFilter(item.status ?? item.state, kind) &&
      matchesTxnTypeFilter(item, kind) &&
      matchesProductFilter(item, kind) &&
      matchesUserFilter(item, kind)
    );
  };

  const fetchAllDashboardData = useCallback(async () => {
    const requestNo = ++latestRequest.no;
    setLoading(true);
    try {
      const queryParams = { 
        limit: 500, 
        from_date: filters.fromDate, 
        to_date: filters.toDate,
        search: filters.userSearch.trim() || undefined
      };

      const [wRes, fRes, cRes, pRes, lRes, rRes, tRes, rzRes, incRes, relRes] = await Promise.allSettled([
        api.get('/wallet/admin/withdrawals', { params: { ...queryParams, status: 'all' } }),
        api.get('/wallet/admin/fund-requests', { params: queryParams }),
        api.get('/wallet/admin/commissions/pending', { params: queryParams }),
        api.get('/wallet/admin/partners-overview'),
        api.get('/wallet/ledger', { params: queryParams }),
        api.get('/wallet/reconciliation'),
        api.get('/wallet/admin/team-commissions', { params: queryParams }),
        api.get('/wallet/admin/razorpay/balance'),
        api.get('/employees/incentives/overview', {
          params: {
            page: 1,
            limit: 500,
            startDate: filters.fromDate || undefined,
            endDate: filters.toDate || undefined,
            role: filters.role !== 'all' ? filters.role : undefined,
            search: filters.userSearch.trim() || undefined
          }
        }),
        api.get('/wallet/admin/commissions/approved', { params: queryParams })
      ]);
      if (requestNo !== latestRequest.no) return;

      const wData = wRes.status === 'fulfilled' ? (wRes.value?.data?.data || wRes.value?.data || []) : [];
      const fData = fRes.status === 'fulfilled' ? (fRes.value?.data?.data || fRes.value?.data || []) : [];
      const cData = cRes.status === 'fulfilled' ? (cRes.value?.data?.data || cRes.value?.data || []) : [];
      const relData = relRes.status === 'fulfilled' ? (relRes.value?.data?.data || []) : [];
      const pData = pRes.status === 'fulfilled' ? (pRes.value?.data?.data || pRes.value?.data || []) : [];
      const lData = lRes.status === 'fulfilled' ? (lRes.value?.data?.data || lRes.value?.data || []) : [];
      const rData = rRes.status === 'fulfilled' ? (rRes.value?.data?.data || rRes.value?.data || null) : null;
      const tData = tRes.status === 'fulfilled' ? (tRes.value?.data?.data || tRes.value?.data || { summary: {}, transactions: [] }) : { summary: {}, transactions: [] };
      const rzData = rzRes.status === 'fulfilled' ? (rzRes.value?.data?.data || rzRes.value?.data || null) : null;
      const incPayload = incRes.status === 'fulfilled' ? (incRes.value?.data || null) : null;

      if (rzData) setRazorpayBalance(rzData);
      if (incPayload) {
        const tableData = incPayload.table?.data || [];
        const incFiltered = applyClientFilters(Array.isArray(tableData) ? tableData : [], 'created_at', 'incentive');
        const pending = incFiltered.filter(r => ['PENDING', 'HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING', 'IN_REVIEW'].includes((r.status || '').toUpperCase()));
        const paid = incFiltered.filter(r => ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes((r.status || '').toUpperCase()));
        setEmployeeIncentives({ kpi: incPayload.kpi || {}, pending, paid, all: incFiltered });
      }

      setWithdrawals(applyClientFilters(wData, 'requested_at', 'withdrawal'));
      setAddFundsReqs(applyClientFilters(fData, 'created_at', 'fund'));
      setPendingCommissions(applyClientFilters(cData, 'created_at', 'commission'));
      setReleasedCommissions(applyClientFilters(relData, 'released_at', 'commission'));
      setPartnersOverview(applyClientFilters(pData, null, 'partner'));
      setLedgerEntries(applyClientFilters(lData, 'created_at', 'ledger'));
      setTeamCommissions(tData && typeof tData === 'object'
        ? { ...tData, transactions: applyClientFilters(tData.transactions, 'created_at', 'team') }
        : { summary: {}, transactions: [] });
      setReconciliation(rData || {
        opening_balance: 0,
        total_credits: 0,
        total_debits: 0,
        expected_closing: 0,
        system_closing: 0,
        difference: 0,
        status: 'MATCHED',
        last_reconciled: new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
      });
    } catch (e) {
      console.error('Error loading wallet settlement data', e);
    } finally {
      if (requestNo === latestRequest.no) setLoading(false);
    }
  }, [filters.fromDate, filters.toDate, filters.role, filters.userSearch, filters.status, filters.txnType, filters.product]);

  const handleReleaseIncentivePayout = async (incentiveId) => {
    if (!window.confirm("Release this incentive? The money goes to the employee's wallet, or to the salary for salary-paid months, and cannot be taken back here.")) return;
    setActionLoading(true);
    try {
      const refNo = `REL-${Date.now().toString(36).toUpperCase()}`;
      const res = await api.post(`/employees/incentives/${incentiveId}/update-status`, {
        status: 'RELEASE',
        payment_reference: refNo,
        payment_method: 'WALLET'
      });
      if (res.data?.success) {
        showToast(res.data.message || `Incentive released. Ref: ${refNo}`, 'success');
        fetchAllDashboardData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to release incentive payout', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleHoldIncentive = async (incentiveId, defaultReason) => {
    const holdReason = defaultReason || window.prompt('Enter hold reason for this incentive:', 'Target audit / App file pending');
    if (!holdReason) return;
    setActionLoading(true);
    try {
      const res = await api.post(`/employees/incentives/${incentiveId}/update-status`, {
        status: 'HOLD',
        hold_reason: holdReason
      });
      if (res.data?.success) {
        showToast('Incentive placed on HOLD successfully', 'success');
        fetchAllDashboardData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to place incentive on hold', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleBulkReleaseIncentives = async () => {
    if (selectedIncentives.length === 0) {
      showToast('Please select at least one incentive transaction to release.', 'error');
      return;
    }
    if (!window.confirm(`Release ${selectedIncentives.length} incentive(s)? The money goes to each employee's wallet, or to the salary for salary-paid months, and cannot be taken back here.`)) return;
    setActionLoading(true);
    try {
      const refNo = `BATCH-${Date.now().toString(36).toUpperCase()}`;
      const res = await api.post('/employees/incentives/bulk-update-status', {
        incentive_ids: selectedIncentives,
        status: 'RELEASE',
        payment_reference: refNo,
        payment_method: 'WALLET'
      });
      if (res.data?.success) {
        showToast(`Bulk Release Success: ${res.data.message || `${selectedIncentives.length} payouts released`}`, 'success');
        setSelectedIncentives([]);
        fetchAllDashboardData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to bulk release payouts', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  useEffect(() => {
    // Wait until typing in the search box pauses
    const timer = setTimeout(() => {
      fetchAllDashboardData();
    }, filters.userSearch ? 400 : 0);
    // Real-time polling every 30 seconds for live updates
    const interval = setInterval(() => {
      fetchAllDashboardData();
    }, 30000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [fetchAllDashboardData, filters.userSearch]);

  const exportCSVReport = (tab) => {
    let dataToExport;
    const activeTabName = tab || activeTab || 'wallet';
    const filename = `wallet_${activeTabName}_report_${new Date().toISOString().split('T')[0]}.csv`;

    if (activeTabName === 'withdrawals') {
      dataToExport = withdrawals.map(w => ({
        'Request ID': w.id,
        'Partner Code': w.partner_code || '',
        'Partner Name': `${w.first_name || ''} ${w.last_name || ''}`.trim() || w.user_name || 'Partner',
        'Mobile': w.mobile || '',
        'Amount': w.amount || 0,
        'TDS Amount': w.tds_amount || 0,
        'Net Amount': w.net_amount || w.amount || 0,
        'Status': w.status || 'Pending',
        'Requested At': w.requested_at || w.created_at || ''
      }));
    } else if (activeTabName === 'add_funds') {
      dataToExport = addFundsReqs.map(f => ({
        'Request ID': f.id,
        'Amount': f.amount || 0,
        'Payment Method': f.payment_method || '',
        'Reference Number': f.reference_number || '',
        'Notes': f.notes || '',
        'Status': f.status || 'Pending',
        'Requested At': f.created_at || ''
      }));
    } else if (activeTabName === 'partners') {
      dataToExport = partnersOverview.map(p => ({
        'Partner Name': p.name || '',
        'Partner Code': p.partner_code || '',
        'Status': p.status || 'Active',
        'Available Balance': p.balance || 0
      }));
    } else if (activeTabName === 'ledger') {
      dataToExport = ledgerEntries.map(l => ({
        'Transaction ID': l.id,
        'User': l.user_name || `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.partner_code || 'User',
        'Type': (parseFloat(l.credit || 0) > 0 ? 'CREDITED' : 'DEBITED'),
        'Credit': l.credit || 0,
        'Debit': l.debit || 0,
        'Description': l.description || '',
        'Date': l.created_at || l.requested_at || ''
      }));
    } else if (activeTabName === 'team' || activeTabName === 'team_commission') {
      dataToExport = (teamCommissions.transactions || []).map(t => ({
        'Transaction ID': t.id,
        'App Number': t.app_number || '',
        'Product ID': t.product_id || '',
        'Product': t.product_name || '',
        'Customer Name': t.customer_name || '',
        'Child Partner': `${t.child_partner_name || ''} (${t.child_partner_code || ''})`,
        'Parent Partner': `${t.parent_partner_name || ''} (${t.parent_partner_code || ''})`,
        'Amount': t.amount || 0,
        'Type': t.transaction_type || '',
        'Status': t.status || ''
      }));
    } else if (activeTabName === 'incentives') {
      dataToExport = (employeeIncentives.all || []).map(inc => ({
        'Incentive ID': inc.incentive_id || inc.id || '',
        'Employee Name': inc.employee_name || '',
        'Employee Code': inc.emp_code || '',
        'Role': inc.role || '',
        'Application Number': inc.app_number || '',
        'Product ID': inc.product_id || '',
        'Product': inc.product_name || '',
        'Bank': inc.bank_name || '',
        'Customer Name': inc.customer_name || '',
        'Customer Mobile': isInsurance(inc) ? maskInsuranceMobile(inc.customer_mobile) : (inc.customer_mobile || ''),
        'Earned Amount': inc.incentive_earned || 0,
        'Paid Amount': inc.incentive_paid || 0,
        'Status': inc.status || '',
        'Payment Reference': inc.payment_reference || '',
        'Date': inc.created_at || ''
      }));
    } else {
      dataToExport = (activeTabName === 'commissions' && commissionSubTab === 'approved' ? releasedCommissions : pendingCommissions).map(c => ({
        'Transaction ID': c.id,
        'Partner': c.user_name || `${c.first_name || ''} ${c.last_name || ''}`.trim() || c.partner_code || 'Partner',
        'Partner Code': c.partner_code || '',
        'Application Number': c.app_number || '',
        'Product ID': c.product_id || '',
        'Product': c.product_name || '',
        'Bank': c.bank_name || '',
        'Customer Name': c.customer_name || '',
        'Customer Mobile': isInsurance(c) ? maskInsuranceMobile(c.customer_mobile) : (c.customer_mobile || ''),
        'Type': c.transaction_type || '',
        'Amount': c.credit || c.amount || 0,
        'Status': c.status || '',
        'Description': c.description || '',
        'Date': c.created_at || ''
      }));
    }

    if (dataToExport.length === 0) {
      return showToast('No data available to export for the selected section.', 'error');
    }

    const headers = Object.keys(dataToExport[0]);
    const csvRows = [
      headers.join(','),
      ...dataToExport.map(row => headers.map(header => JSON.stringify(row[header] ?? '')).join(','))
    ];
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Exported ${dataToExport.length} records to ${filename}`, 'success');
  };

  const handleManualAdjustSubmit = async (e) => {
    e.preventDefault();
    if (!adjForm.partner_id || !adjForm.amount) return showToast('Please enter Partner Code and Amount', 'error');
    setActionLoading(true);
    try {
      await api.post('/wallet/admin/adjust', adjForm);
      showToast('Wallet adjustment applied successfully!', 'success');
      setManualAdjModal(false);
      setAdjForm({ partner_id: '', amount: '', txn_type: 'credit', description: '' });
      fetchAllDashboardData();
    } catch (err) {
      const serverMsg = err.response?.data?.message || err.message || '';
      let displayMsg = serverMsg;
      if (serverMsg.toLowerCase().includes('insufficient') || serverMsg.toLowerCase().includes('debit adjustment')) {
        displayMsg = serverMsg.startsWith('Account has low balance') ? serverMsg : `Account has low balance. ${serverMsg}`;
      }
      showToast(displayMsg || 'Failed to apply adjustment', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAddFundsSubmit = async (e) => {
    e.preventDefault();
    if (!fundForm.amount) return showToast('Please enter amount', 'error');
    setActionLoading(true);
    try {
      await api.post('/wallet/admin/fund-requests', fundForm);
      showToast('Add Funds request submitted successfully!', 'success');
      setAddFundsModal(false);
      setFundForm({ amount: '', payment_method: 'bank_transfer', notes: '', reference_number: '' });
      fetchAllDashboardData();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to submit fund request', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleApproveCommission = async (id) => {
    setActionLoading(true);
    setPendingCommissions(prev => (Array.isArray(prev) ? prev : []).filter(item => item.id !== id));
    try {
      await api.post(`/wallet/admin/commissions/${id}/release`);
      showToast(`Commission ${id} approved & released successfully!`, 'success');
      fetchAllDashboardData();
    } catch (err) {
      showToast(err.response?.data?.message || `Failed to release commission ${id}`, 'error');
      fetchAllDashboardData();
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectCommission = async (id, reason = 'Admin Rejected') => {
    setActionLoading(true);
    setPendingCommissions(prev => (Array.isArray(prev) ? prev : []).filter(item => item.id !== id));
    try {
      await api.post(`/wallet/admin/commissions/${id}/reject`, { remarks: reason, rejection_reason: reason });
      showToast(`Commission ${id} rejected.`, 'success');
      setRejectModalItem(null);
      fetchAllDashboardData();
    } catch (err) {
      showToast(err.response?.data?.message || `Failed to reject commission ${id}`, 'error');
      fetchAllDashboardData();
    } finally {
      setActionLoading(false);
    }
  };

  const handleApproveWithdrawal = async (id) => {
    setActionLoading(true);
    try {
      await api.post(`/wallet/admin/withdrawals/${id}/approve`);
      showToast(`Withdrawal ${id} approved successfully!`, 'success');
      setSelectedItem(null);
      fetchAllDashboardData();
    } catch (err) {
      showToast(err.response?.data?.message || `Failed to approve withdrawal ${id}`, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleProcessPayout = async (id) => {
    setActionLoading(true);
    try {
      const res = await api.post(`/wallet/admin/withdrawals/${id}/process`, { action: 'transfer', approved: true });
      showToast(res.data?.message || `Payment sent through RazorpayX for withdrawal ${id}`, 'success');
      setSelectedItem(null);
      fetchAllDashboardData();
    } catch (err) {
      showToast(err.response?.data?.message || `Payout processing failed for ${id}`, 'error');
      fetchAllDashboardData();
    } finally {
      setActionLoading(false);
    }
  };

  const handleRejectWithdrawal = async (id, reason = 'Admin Rejected') => {
    setActionLoading(true);
    try {
      await api.post(`/wallet/admin/withdrawals/${id}/reject`, { rejection_reason: reason, reason, remarks: reason });
      showToast(`Withdrawal ${id} rejected.`, 'success');
      setSelectedItem(null);
      setRejectModalItem(null);
      fetchAllDashboardData();
    } catch (err) {
      showToast(err.response?.data?.message || `Failed to reject withdrawal ${id}`, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReconcileFundRequest = async (id, action = 'confirm') => {
    setActionLoading(true);
    try {
      await api.patch(`/wallet/admin/fund-requests/${id}/reconcile`, { action });
      showToast(`Fund request ${id} updated to ${action.toUpperCase()}`, 'success');
      fetchAllDashboardData();
    } catch (err) {
      showToast(err.response?.data?.message || `Failed to update fund request ${id}`, 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSubmitFundUTR = async (id) => {
    const utr = window.prompt('Enter Bank UTR / Transaction Reference Number:');
    if (!utr || !utr.trim()) return;
    setActionLoading(true);
    try {
      await api.patch(`/wallet/admin/fund-requests/${id}/submit`, { reference_number: utr.trim() });
      showToast(`UTR submitted for fund request ${id}`, 'success');
      fetchAllDashboardData();
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to submit UTR', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReconcileNow = async () => {
    setActionLoading(true);
    try {
      const res = await api.get('/wallet/reconciliation');
      const data = res.data?.data || res.data || null;
      if (data) {
        setReconciliation(data);
      }
      showToast(`Instant Wallet Reconciliation Complete! Status: ${data?.status || 'MATCHED'}`, 'success');
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to execute instant reconciliation audit.', 'error');
    } finally {
      setActionLoading(false);
    }
  };


  const getStatusBadge = (status) => {
    const s = (status || '').toLowerCase();
    if (s.includes('approved') || s.includes('completed') || s.includes('credited') || s.includes('matched') || s.includes('confirmed') || s.includes('released') || s.includes('paid')) {
      return { bg: '#dbeafe', color: '#1d4ed8', label: status || 'Approved' };
    }
    if (s.includes('pending') || s.includes('review') || s.includes('submitted') || s.includes('hold')) {
      return { bg: '#FEF3C7', color: '#B45309', label: status || 'Pending' };
    }
    if (s.includes('reject') || s.includes('failed')) {
      return { bg: '#FEE2E2', color: '#B91C1C', label: status || 'Rejected' };
    }
    return { bg: '#E0F2FE', color: '#0369A1', label: status || 'Processing' };
  };

  return (
    <div style={{ width: '100%', maxWidth: '100%', overflowX: 'hidden', minHeight: '100vh', display: 'flex', flexDirection: 'column', gap: isMobile ? '16px' : '20px', padding: isMobile ? '8px' : '0 0 50px 0', boxSizing: 'border-box' }}>
      
      {/* ── TOAST NOTIFICATION BANNER (TOP RIGHT CORNER) ── */}
      {toastNotification && (
        <div style={{
          position: 'fixed',
          top: '24px',
          right: '24px',
          zIndex: 9999,
          maxWidth: '420px',
          padding: '14px 20px',
          borderRadius: '12px',
          background: toastNotification.type === 'error' ? '#FEE2E2' : '#dbeafe',
          color: toastNotification.type === 'error' ? '#991B1B' : '#1e40af',
          border: `1.5px solid ${toastNotification.type === 'error' ? '#FCA5A5' : '#93c5fd'}`,
          fontWeight: 700,
          fontSize: '13px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.2), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
          animation: 'fadeIn 0.3s ease-in-out'
        }}>
          <span>{toastNotification.message}</span>
          <button onClick={() => setToastNotification(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 900, color: 'inherit', fontSize: '15px' }}>✕</button>
        </div>
      )}

      {/* ── HEADER BANNER ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontSize: isMobile ? '20px' : '26px', fontWeight: 900, color: C.text, margin: 0, letterSpacing: '-0.5px' }}>
            Wallet & Settlement
          </h1>
          <p style={{ fontSize: isMobile ? '12px' : '13.5px', color: C.textLight, margin: '4px 0 0 0', fontWeight: 500 }}>
            Manage platform wallets, fund requests, commissions and settlement operations
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {/* Quick Action: Add Funds */}
          <button
            onClick={() => setAddFundsModal(true)}
            style={{ ...S.btn('primary'), background: '#EA580C', padding: '8px 14px', borderRadius: '10px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <MdAddCard size={18} /> Add Funds
          </button>

          {/* Quick Action: Manual Adjust */}
          <button
            onClick={() => setManualAdjModal(true)}
            style={{ ...S.btn('outline'), padding: '8px 14px', borderRadius: '10px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <MdBuild size={18} /> Manual Adjust
          </button>

          {/* Date Selector */}
          <button
            onClick={() => setShowFilterBar(!showFilterBar)}
            style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '10px', padding: '8px 14px', fontSize: '13px', fontWeight: 700, color: C.text, display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 2px 6px rgba(0,0,0,0.04)', cursor: 'pointer' }}
          >
            <MdCalendarToday size={15} style={{ color: C.teal }} />
            <span>{filters.fromDate && filters.toDate ? `${filters.fromDate} to ${filters.toDate}` : (filters.dateRange || 'Select Date')}</span>
          </button>

          {/* Filter Toggle Button */}
          <button
            onClick={() => setShowFilterBar(!showFilterBar)}
            style={{ ...S.btn('outline'), padding: '8px 14px', borderRadius: '10px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <MdFilterList size={18} /> Filters
          </button>

          {/* Export Report */}
          {canExport && (
          <button
            onClick={() => exportCSVReport(activeTab)}
            style={{ ...S.btn('primary'), background: C.teal, padding: '8px 16px', borderRadius: '10px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <MdFileDownload size={18} /> Export Report
          </button>
          )}
        </div>
      </div>

      {/* ── TRANSACTION SEARCH ── */}
      <div style={{ position: 'relative' }}>
        <MdSearch size={20} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: C.textLight }} />
        <input
          type="text"
          aria-label="Search transactions"
          placeholder="Search by product ID, employee or partner name, or transaction ID"
          value={filters.userSearch}
          onChange={e => setFilters({ ...filters, userSearch: e.target.value })}
          style={{ ...S.input, width: '100%', boxSizing: 'border-box', padding: '12px 84px 12px 42px', borderRadius: '12px', fontSize: '13.5px' }}
        />
        {filters.userSearch && (
          <button
            onClick={() => setFilters({ ...filters, userSearch: '' })}
            style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: C.textLight, fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
          >
            Clear
          </button>
        )}
      </div>

      {/* ── GLOBAL FILTERS BAR ── */}
      {showFilterBar && (
        <div style={{ ...S.card, padding: '16px', borderRadius: '14px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', alignItems: 'center' }}>
          
          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, display: 'block', marginBottom: '4px' }}>FROM DATE</label>
            <input type="date" style={{ ...S.input, padding: '6px 10px', fontSize: '12px' }} value={filters.fromDate} onChange={e => setFilters({ ...filters, fromDate: e.target.value })} />
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, display: 'block', marginBottom: '4px' }}>TO DATE</label>
            <input type="date" style={{ ...S.input, padding: '6px 10px', fontSize: '12px' }} value={filters.toDate} onChange={e => setFilters({ ...filters, toDate: e.target.value })} />
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, display: 'block', marginBottom: '4px' }}>ROLE</label>
            <select style={{ ...S.input, padding: '6px 10px', fontSize: '12px' }} value={filters.role} onChange={e => setFilters({ ...filters, role: e.target.value })}>
              <option value="all">All Roles</option>
              <option value="partner">Partner</option>
              <option value="employee">Employee</option>
              <option value="tl">Team Leader</option>
              <option value="telecaller">Telecaller</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, display: 'block', marginBottom: '4px' }}>STATUS</label>
            <select style={{ ...S.input, padding: '6px 10px', fontSize: '12px' }} value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })}>
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="processing">Processing</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, display: 'block', marginBottom: '4px' }}>TRANSACTION TYPE</label>
            <select style={{ ...S.input, padding: '6px 10px', fontSize: '12px' }} value={filters.txnType} onChange={e => setFilters({ ...filters, txnType: e.target.value })}>
              <option value="all">All Types</option>
              <option value="credit">Commission Credit</option>
              <option value="debit">Withdrawal Debit</option>
              <option value="settlement">Settlement</option>
              <option value="add_funds">Add Funds</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, display: 'block', marginBottom: '4px' }}>PRODUCT</label>
            <select style={{ ...S.input, padding: '6px 10px', fontSize: '12px' }} value={filters.product} onChange={e => setFilters({ ...filters, product: e.target.value })}>
              <option value="all">All Products</option>
              <option value="credit_card">Credit Cards</option>
              <option value="loans">Loans</option>
              <option value="insurance">Insurance</option>
            </select>
          </div>

          <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
            <button onClick={() => setFilters({ fromDate: '2026-08-01', toDate: new Date().toISOString().split('T')[0], role: 'all', userSearch: '', status: 'all', txnType: 'all', product: 'all', bank: 'all' })} style={{ ...S.btn('outline'), padding: '6px 12px', fontSize: '12px' }}>Reset</button>
            <button onClick={fetchAllDashboardData} style={{ ...S.btn('primary'), background: C.teal, padding: '6px 14px', fontSize: '12px' }}>Apply Filter</button>
          </div>
        </div>
      )}

      {/* ── TOP 5 MAIN KPI CARDS ── */}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(5, 1fr)', gap: '14px' }}>
        
        {/* Card 1: Razorpay Account Balance */}
        <div style={{ ...S.card, padding: '18px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, textTransform: 'uppercase', letterSpacing: '0.3px' }}>Razorpay Balance</span>
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EEF2FF', color: '#4F46E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><MdAccountBalanceWallet size={22} /></div>
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: 0, letterSpacing: '-0.5px' }}>
              ₹{(
                razorpayBalance?.available_balance !== undefined && razorpayBalance?.available_balance !== null
                  ? parseFloat(razorpayBalance.available_balance)
                  : razorpayBalance?.balance !== undefined && razorpayBalance?.balance !== null
                    ? parseFloat(razorpayBalance.balance)
                    : 0
              ).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </h3>
            <span style={{ fontSize: '10.5px', color: '#3b82f6', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#3b82f6', display: 'inline-block' }} /> 
              {razorpayBalance?.is_simulated ? 'RazorpayX Simulated' : 'RazorpayX Live'}
            </span>
          </div>
        </div>

        {/* Card 2: Total Approved Commission */}
        <div onClick={() => { setActiveTab('commissions'); setCommissionSubTab('approved'); }} style={{ ...S.card, padding: '18px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '10px', cursor: 'pointer', transition: 'transform 0.15s ease' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, textTransform: 'uppercase', letterSpacing: '0.3px' }}>Approved Commission</span>
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><MdCheckCircle size={22} /></div>
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.green, margin: 0, letterSpacing: '-0.5px' }}>
              ₹{(() => {
                const sum = releasedCommissions.reduce((acc, c) => acc + parseFloat(c.credit || c.amount || 0), 0);
                return sum.toLocaleString('en-IN', { minimumFractionDigits: 2 });
              })()}
            </h3>
            <span style={{ fontSize: '10.5px', color: C.textLight, fontWeight: 700, marginTop: '4px', display: 'block' }}>
              Partner Wallets
            </span>
          </div>
        </div>

        {/* Card 3: Total Withdrawal Amount */}
        <div onClick={() => { setActiveTab('withdrawals'); setWithdrawalSubTab('approved'); }} style={{ ...S.card, padding: '18px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '10px', cursor: 'pointer', transition: 'transform 0.15s ease' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, textTransform: 'uppercase', letterSpacing: '0.3px' }}>Total Withdrawal</span>
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#F0F9FF', color: '#0284C7', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><MdTrendingUp size={22} /></div>
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: 0, letterSpacing: '-0.5px' }}>
              ₹{(() => {
                const approvedWd = (Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
                  const s = (w.status || '').toLowerCase();
                  return s.includes('approved') || s.includes('processed') || s.includes('completed') || s.includes('transferred') || s.includes('success');
                });
                const sum = approvedWd.reduce((acc, w) => acc + parseFloat(w.amount || 0), 0);
                return sum.toLocaleString('en-IN', { minimumFractionDigits: 2 });
              })()}
            </h3>
            <span style={{ fontSize: '10.5px', color: '#0284C7', fontWeight: 700, marginTop: '4px', display: 'block' }}>
              Settled Payouts
            </span>
          </div>
        </div>

        {/* Card 4: Employee Incentives */}
        <div onClick={() => { setActiveTab('incentives'); setIncentiveSubTab('pending'); }} style={{ ...S.card, padding: '18px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '10px', cursor: 'pointer', transition: 'transform 0.15s ease' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, textTransform: 'uppercase', letterSpacing: '0.3px' }}>Employee Incentives</span>
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#FDF2F8', color: '#DB2777', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><MdAttachMoney size={22} /></div>
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 900, color: '#DB2777', margin: 0, letterSpacing: '-0.5px' }}>
              ₹{(() => {
                const totalEarned = parseFloat(employeeIncentives.kpi?.total_earned || 0);
                if (totalEarned > 0) return totalEarned.toLocaleString('en-IN', { minimumFractionDigits: 2 });
                const sum = (employeeIncentives.all || []).reduce((acc, r) => acc + parseFloat(r.incentive_earned || 0), 0);
                return sum.toLocaleString('en-IN', { minimumFractionDigits: 2 });
              })()}
            </h3>
            <span style={{ fontSize: '10.5px', color: '#DB2777', fontWeight: 700, marginTop: '4px', display: 'block' }}>
              {(employeeIncentives.pending || []).length} Pending Release
            </span>
          </div>
        </div>

        {/* Card 5: Withdrawal Pending */}
        <div onClick={() => { setActiveTab('withdrawals'); setWithdrawalSubTab('pending'); }} style={{ ...S.card, padding: '18px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '10px', cursor: 'pointer', transition: 'transform 0.15s ease' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, textTransform: 'uppercase', letterSpacing: '0.3px' }}>Withdrawal Pending</span>
            <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#FFF7ED', color: '#EA580C', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><MdReceipt size={22} /></div>
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 900, color: '#EA580C', margin: 0, letterSpacing: '-0.5px' }}>
              ₹{(() => {
                const pendingWd = (Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
                  const s = (w.status || '').toLowerCase();
                  return s.includes('pending') || s.includes('review');
                });
                const sum = pendingWd.reduce((acc, w) => acc + parseFloat(w.amount || 0), 0);
                return sum.toLocaleString('en-IN', { minimumFractionDigits: 2 });
              })()}
            </h3>
            <span style={{ fontSize: '10.5px', color: '#EA580C', fontWeight: 700, marginTop: '4px', display: 'block' }}>
              {(Array.isArray(withdrawals) ? withdrawals : []).filter(w => (w.status || '').toLowerCase().includes('pending')).length} Pending Requests
            </span>
          </div>
        </div>
      </div>

      {/* ── MAIN TAB NAVIGATION BUTTONS ── */}
      <div style={{
        display: 'flex',
        flexDirection: 'row',
        flexWrap: 'nowrap',
        overflowX: 'auto',
        gap: '12px',
        width: '100%',
        boxSizing: 'border-box',
        paddingBottom: '8px',
        scrollbarWidth: 'thin'
      }}>
        {[
          { id: 'commissions', label: 'Commission', icon: <MdLayers size={18} /> },
          { id: 'withdrawals', label: 'Withdrawal', icon: <MdAccountBalanceWallet size={18} /> },
          { id: 'incentives', label: 'Employee Incentives', icon: <MdAttachMoney size={18} /> },
          { id: 'add_funds', label: 'Add Funds Requests', icon: <MdAddCard size={18} /> },
          { id: 'team_commission', label: 'Team Commission Hierarchy', icon: <MdPeople size={18} /> },
          { id: 'partners', label: 'Partner Balances Overview', icon: <MdPieChart size={18} /> },
          { id: 'ledger', label: 'Ledger Audit Trail', icon: <MdReceipt size={18} /> }
        ].map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '12px 16px',
                borderRadius: '12px',
                border: isActive ? `2px solid ${C.teal}` : `1px solid ${C.border}`,
                background: isActive ? (isDark ? '#1E293B' : '#EFF6FF') : (isDark ? '#18181B' : '#FFF'),
                color: isActive ? C.teal : C.text,
                fontWeight: isActive ? 900 : 700,
                fontSize: '12.5px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                boxShadow: isActive ? '0 4px 14px rgba(0, 82, 255, 0.16)' : '0 1px 3px rgba(0,0,0,0.03)',
                transition: 'all 0.2s ease-in-out'
              }}
            >
              <span style={{ color: isActive ? C.teal : C.textLight, display: 'flex', alignItems: 'center' }}>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ── ACTIVE TAB CONTENT (OPENED DIRECTLY BELOW THE BUTTON ROW) ── */}
      <div>

        {/* TAB 1: Withdrawal Settlements */}
        {activeTab === 'withdrawals' && (
          <div style={{ ...S.card, padding: '20px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MdAccountBalanceWallet style={{ color: C.teal }} size={20} /> Withdrawal Management & Settlements
                </h3>
                <span style={{ fontSize: '12px', color: C.textLight }}>Manage pending withdrawal payouts and audit approved transactions with 1-hour undo safety window</span>
              </div>
            </div>

            {/* Sub-Tabs: Pending Requests vs Approved & Paid vs Rejected */}
            <div style={{ display: 'flex', gap: '10px', borderBottom: `1px solid ${C.border}`, paddingBottom: '10px' }}>
              <button
                onClick={() => setWithdrawalSubTab('pending')}
                style={{
                  padding: '8px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: withdrawalSubTab === 'pending' ? C.teal : (isDark ? '#27272A' : '#F1F5F9'),
                  color: withdrawalSubTab === 'pending' ? '#FFF' : C.text,
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <span>Pending Requests</span>
                <span style={{ background: withdrawalSubTab === 'pending' ? 'rgba(255,255,255,0.25)' : (isDark ? '#3F3F46' : '#E2E8F0'), padding: '2px 8px', borderRadius: '12px', fontSize: '11px' }}>
                  {(Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
                    const s = (w.status || '').toLowerCase();
                    return s.includes('pending') && !s.includes('reject') && !s.includes('fail') && !s.includes('cancel');
                  }).length}
                </span>
              </button>

              <button
                onClick={() => setWithdrawalSubTab('approved')}
                style={{
                  padding: '8px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: withdrawalSubTab === 'approved' ? C.teal : (isDark ? '#27272A' : '#F1F5F9'),
                  color: withdrawalSubTab === 'approved' ? '#FFF' : C.text,
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <span>Approved & Paid</span>
                <span style={{ background: withdrawalSubTab === 'approved' ? 'rgba(255,255,255,0.25)' : (isDark ? '#3F3F46' : '#E2E8F0'), padding: '2px 8px', borderRadius: '12px', fontSize: '11px' }}>
                  {(Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
                    const s = (w.status || '').toLowerCase();
                    return (s.includes('approved') || s.includes('processed') || s.includes('transferred') || s.includes('completed') || s.includes('paid')) &&
                           !s.includes('reject') && !s.includes('fail') && !s.includes('cancel');
                  }).length}
                </span>
              </button>

              <button
                onClick={() => setWithdrawalSubTab('rejected')}
                style={{
                  padding: '8px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: withdrawalSubTab === 'rejected' ? C.teal : (isDark ? '#27272A' : '#F1F5F9'),
                  color: withdrawalSubTab === 'rejected' ? '#FFF' : C.text,
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <span>Rejected & Cancelled</span>
                <span style={{ background: withdrawalSubTab === 'rejected' ? 'rgba(255,255,255,0.25)' : (isDark ? '#3F3F46' : '#E2E8F0'), padding: '2px 8px', borderRadius: '12px', fontSize: '11px' }}>
                  {(Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
                    const s = (w.status || '').toLowerCase();
                    return s.includes('reject') || s.includes('fail') || s.includes('cancel');
                  }).length}
                </span>
              </button>
            </div>

            {/* Sub-Tab 1: Pending Withdrawal Requests */}
            {withdrawalSubTab === 'pending' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                      <th style={{ padding: '10px 8px' }}>Request ID</th>
                      <th style={{ padding: '10px 8px' }}>User / Partner</th>
                      <th style={{ padding: '10px 8px' }}>Role</th>
                      <th style={{ padding: '10px 8px' }}>Bank & IFSC Details</th>
                      <th style={{ padding: '10px 8px', textAlign: 'right' }}>Amount</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Status</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const pendingList = (Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
                        const s = (w.status || '').toLowerCase();
                        return s.includes('pending') && !s.includes('reject') && !s.includes('fail') && !s.includes('cancel');
                      });
                      const displayList = pendingList;

                      if (displayList.length === 0) {
                        return (
                          <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: C.textLight, fontWeight: 600 }}>No pending withdrawal requests found</td></tr>
                        );
                      }

                      return displayList.map(w => {
                        const badge = getStatusBadge(w.status);
                        const userName = w.user_name || (w.first_name ? `${w.first_name} ${w.last_name || ''}` : w.partner_code || 'Partner');
                        const roleName = w.role || 'Partner';
                        const amt = parseFloat(w.amount || 0);

                        return (
                          <tr key={w.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '12px 8px', fontWeight: 800, color: C.text, fontFamily: 'monospace' }}>{w.id}</td>
                            <td style={{ padding: '12px 8px', fontWeight: 700 }}>
                              <div>{userName}</div>
                              <span style={{ fontSize: '10.5px', color: C.textLight }}>{w.partner_code || 'N/A'}</span>
                            </td>
                            <td style={{ padding: '12px 8px', color: C.textLight }}>{roleName}</td>
                            <td style={{ padding: '12px 8px', fontSize: '11.5px' }}>
                              <div style={{ fontWeight: 600 }}>{w.bank_name || 'N/A'}</div>
                              <div style={{ color: C.textLight, fontSize: '10.5px' }}>A/c: {w.account_number || 'N/A'} | IFSC: {w.ifsc_code || 'N/A'}</div>
                            </td>
                            <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: C.text, fontSize: '13.5px' }}>₹{amt.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <span style={{ background: badge.bg, color: badge.color, padding: '4px 10px', borderRadius: '10px', fontWeight: 800, fontSize: '10.5px' }}>{badge.label}</span>
                            </td>
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                                <button
                                  onClick={() => setViewDetailModalItem({ ...w, type: 'withdrawal' })}
                                  style={{ background: isDark ? '#27272A' : '#E2E8F0', color: C.text, border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  View Detailed
                                </button>
                                <button
                                  onClick={() => handleProcessPayout(w.id)}
                                  style={{ background: '#0052FF', color: '#FFF', border: 'none', borderRadius: '6px', padding: '5px 12px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  Pay
                                </button>
                                <button
                                  onClick={() => setRejectModalItem({ item: w, type: 'withdrawal', reason: '' })}
                                  style={{ background: '#EF4444', color: '#FFF', border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  Reject
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            )}

            {/* Sub-Tab 2: Approved & Completed Withdrawals */}
            {withdrawalSubTab === 'approved' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                      <th style={{ padding: '10px 8px' }}>Transaction / Payout ID</th>
                      <th style={{ padding: '10px 8px' }}>User / Partner</th>
                      <th style={{ padding: '10px 8px' }}>Bank Account</th>
                      <th style={{ padding: '10px 8px' }}>Approved At</th>
                      <th style={{ padding: '10px 8px', textAlign: 'right' }}>Amount</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Status</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const approvedList = (Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
                        const s = (w.status || '').toLowerCase();
                        return (s.includes('approved') || s.includes('processed') || s.includes('transferred') || s.includes('completed') || s.includes('paid')) &&
                               !s.includes('reject') && !s.includes('fail') && !s.includes('cancel');
                      });
                      
                      if (approvedList.length === 0) {
                        return (
                          <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: C.textLight, fontWeight: 600 }}>No approved withdrawal records found</td></tr>
                        );
                      }

                      return approvedList.map(w => {
                        const badge = getStatusBadge(w.status || 'Approved');
                        const userName = w.user_name || (w.first_name ? `${w.first_name} ${w.last_name || ''}` : w.partner_code || 'Partner');
                        const amt = parseFloat(w.amount || 0);
                        const approvedTimeStr = w.approved_at || w.updated_at || w.created_at || new Date().toISOString();
                        const undoInfo = getRemainingUndoTime(approvedTimeStr);

                        return (
                          <tr key={w.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '12px 8px', fontWeight: 800, color: C.text, fontFamily: 'monospace' }}>
                              <div>{w.id}</div>
                              <span style={{ fontSize: '10.5px', color: C.textLight }}>UTR: {w.utr || 'N/A'}</span>
                            </td>
                            <td style={{ padding: '12px 8px', fontWeight: 700 }}>
                              <div>{userName}</div>
                              <span style={{ fontSize: '10.5px', color: C.textLight }}>{w.partner_code || 'N/A'}</span>
                            </td>
                            <td style={{ padding: '12px 8px', fontSize: '11.5px' }}>
                              <div>{w.bank_name || 'Bank'}</div>
                              <div style={{ color: C.textLight, fontSize: '10.5px' }}>{w.account_number || ''}</div>
                            </td>
                            <td style={{ padding: '12px 8px', color: C.textLight, fontSize: '11px' }}>
                              {new Date(approvedTimeStr).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                            </td>
                            <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: C.green, fontSize: '13.5px' }}>₹{amt.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <span style={{ background: badge.bg, color: badge.color, padding: '4px 10px', borderRadius: '10px', fontWeight: 800, fontSize: '10.5px' }}>{badge.label}</span>
                            </td>
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                                <button
                                  onClick={() => setViewDetailModalItem({ ...w, type: 'withdrawal' })}
                                  style={{ background: isDark ? '#27272A' : '#E2E8F0', color: C.text, border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  View Detailed
                                </button>
                                
                                {/* 1-HOUR REJECT BUTTON TIME LOCK */}
                                <button
                                  disabled={!undoInfo.canUndo}
                                  onClick={() => undoInfo.canUndo && setRejectModalItem({ item: w, type: 'undo_withdrawal', reason: '' })}
                                  title={undoInfo.canUndo ? `Reject/Undo available for next ${undoInfo.remainingMins} minutes` : 'Reject option disabled (1 hour post-approval limit reached)'}
                                  style={{
                                    background: undoInfo.canUndo ? '#EF4444' : (isDark ? '#3F3F46' : '#E2E8F0'),
                                    color: undoInfo.canUndo ? '#FFF' : (isDark ? '#71717A' : '#94A3B8'),
                                    border: 'none',
                                    borderRadius: '6px',
                                    padding: '5px 10px',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    cursor: undoInfo.canUndo ? 'pointer' : 'not-allowed',
                                    opacity: undoInfo.canUndo ? 1 : 0.6
                                  }}
                                >
                                  {undoInfo.canUndo ? `Reject (${undoInfo.remainingMins}m left)` : 'Reject Window Expired'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            )}

            {/* Sub-Tab 3: Rejected & Cancelled Withdrawals */}
            {withdrawalSubTab === 'rejected' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                      <th style={{ padding: '10px 8px' }}>Transaction / Request ID</th>
                      <th style={{ padding: '10px 8px' }}>User / Partner</th>
                      <th style={{ padding: '10px 8px' }}>Bank Account</th>
                      <th style={{ padding: '10px 8px' }}>Rejected On</th>
                      <th style={{ padding: '10px 8px', textAlign: 'right' }}>Amount</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Status</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const rejectedList = (Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
                        const s = (w.status || '').toLowerCase();
                        return s.includes('reject') || s.includes('fail') || s.includes('cancel');
                      });
                      
                      if (rejectedList.length === 0) {
                        return (
                          <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: C.textLight, fontWeight: 600 }}>No rejected or cancelled withdrawal records found</td></tr>
                        );
                      }

                      return rejectedList.map(w => {
                        const badge = getStatusBadge(w.status || 'Rejected');
                        const userName = w.user_name || (w.first_name ? `${w.first_name} ${w.last_name || ''}` : w.partner_code || 'Partner');
                        const amt = parseFloat(w.amount || 0);
                        const rejectedTimeStr = w.updated_at || w.created_at || new Date().toISOString();

                        return (
                          <tr key={w.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '12px 8px', fontWeight: 800, color: C.text, fontFamily: 'monospace' }}>
                              <div>{w.id}</div>
                              {w.rejection_reason && <span style={{ fontSize: '10.5px', color: '#EF4444' }}>Reason: {w.rejection_reason}</span>}
                            </td>
                            <td style={{ padding: '12px 8px', fontWeight: 700 }}>
                              <div>{userName}</div>
                              <span style={{ fontSize: '10.5px', color: C.textLight }}>{w.partner_code || 'N/A'}</span>
                            </td>
                            <td style={{ padding: '12px 8px', fontSize: '11.5px' }}>
                              <div>{w.bank_name || 'Bank'}</div>
                              <div style={{ color: C.textLight, fontSize: '10.5px' }}>{w.account_number || ''}</div>
                            </td>
                            <td style={{ padding: '12px 8px', color: C.textLight, fontSize: '11px' }}>
                              {new Date(rejectedTimeStr).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                            </td>
                            <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: '#EF4444', fontSize: '13.5px' }}>₹{amt.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <span style={{ background: badge.bg, color: badge.color, padding: '4px 10px', borderRadius: '10px', fontWeight: 800, fontSize: '10.5px' }}>{badge.label}</span>
                            </td>
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <button
                                onClick={() => setViewDetailModalItem({ ...w, type: 'withdrawal' })}
                                style={{ background: isDark ? '#27272A' : '#E2E8F0', color: C.text, border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                View Detailed
                              </button>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB: Employee Incentives Management & Settlement */}
        {activeTab === 'incentives' && (
          <div style={{ ...S.card, padding: '20px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MdAttachMoney style={{ color: '#DB2777' }} size={22} /> Employee Incentive Management & Payouts
                </h3>
                <span style={{ fontSize: '12px', color: C.textLight }}>
                  Review calculated performance incentives, place on hold, or disburse directly to internal staff
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {selectedIncentives.length > 0 && (
                  <button
                    onClick={handleBulkReleaseIncentives}
                    disabled={actionLoading}
                    style={{
                      background: '#3b82f6',
                      color: '#FFF',
                      border: 'none',
                      borderRadius: '10px',
                      padding: '8px 16px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      boxShadow: '0 2px 8px rgba(59, 130, 246, 0.3)'
                    }}
                  >
                    <MdCheckCircle size={16} /> Release Selected ({selectedIncentives.length})
                  </button>
                )}
                {canExport && (
                <button
                  onClick={() => exportCSVReport('incentives')}
                  style={{
                    background: isDark ? '#27272A' : '#F1F5F9',
                    color: C.text,
                    border: `1px solid ${C.border}`,
                    borderRadius: '10px',
                    padding: '8px 14px',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <MdFileDownload size={16} /> Export CSV
                </button>
                )}
                <a
                  href="/super-admin/incentives"
                  style={{
                    background: C.teal,
                    color: '#FFF',
                    borderRadius: '10px',
                    padding: '8px 14px',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    textDecoration: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  Full Incentive Rules & Reports →
                </a>
              </div>
            </div>

            {/* Quick KPI Summary Badges */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '12px' }}>
              <div style={{ background: isDark ? '#27272A' : '#FDF2F8', border: `1px solid ${isDark ? '#3F3F46' : '#FBCFE8'}`, padding: '12px 14px', borderRadius: '12px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#DB2777', textTransform: 'uppercase' }}>Total Earned</span>
                <div style={{ fontSize: '18px', fontWeight: 900, color: C.text, marginTop: '2px' }}>
                  ₹{(parseFloat(employeeIncentives.kpi?.total_earned || 0) || (employeeIncentives.all || []).reduce((a, b) => a + parseFloat(b.incentive_earned || 0), 0)).toLocaleString('en-IN')}
                </div>
              </div>
              <div style={{ background: isDark ? '#27272A' : '#FFFBEB', border: `1px solid ${isDark ? '#3F3F46' : '#FDE68A'}`, padding: '12px 14px', borderRadius: '12px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#D97706', textTransform: 'uppercase' }}>Pending Payouts</span>
                <div style={{ fontSize: '18px', fontWeight: 900, color: '#D97706', marginTop: '2px' }}>
                  ₹{(parseFloat(employeeIncentives.kpi?.pending_payouts || 0) || (employeeIncentives.pending || []).reduce((a, b) => a + parseFloat(b.incentive_earned || 0), 0)).toLocaleString('en-IN')}
                </div>
              </div>
              <div style={{ background: isDark ? '#27272A' : '#eff6ff', border: `1px solid ${isDark ? '#3F3F46' : '#bfdbfe'}`, padding: '12px 14px', borderRadius: '12px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#2563eb', textTransform: 'uppercase' }}>Released</span>
                <div style={{ fontSize: '18px', fontWeight: 900, color: '#2563eb', marginTop: '2px' }}>
                  ₹{(parseFloat(employeeIncentives.kpi?.total_paid || 0) || (employeeIncentives.paid || []).reduce((a, b) => a + parseFloat(b.incentive_paid || b.incentive_earned || 0), 0)).toLocaleString('en-IN')}
                </div>
              </div>
              <div style={{ background: isDark ? '#27272A' : '#F5F3FF', border: `1px solid ${isDark ? '#3F3F46' : '#DDD6FE'}`, padding: '12px 14px', borderRadius: '12px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#7C3AED', textTransform: 'uppercase' }}>Earning Employees</span>
                <div style={{ fontSize: '18px', fontWeight: 900, color: '#7C3AED', marginTop: '2px' }}>
                  {employeeIncentives.kpi?.employees_earned || new Set((employeeIncentives.all || []).map(r => r.emp_code)).size} Staff
                </div>
              </div>
            </div>

            {/* Sub-Tabs: Pending vs Released vs All */}
            <div style={{ display: 'flex', gap: '10px', borderBottom: `1px solid ${C.border}`, paddingBottom: '10px', flexWrap: 'wrap' }}>
              {[
                { id: 'pending', label: 'Pending Release', count: (employeeIncentives.pending || []).length },
                { id: 'paid', label: 'Released', count: (employeeIncentives.paid || []).length },
                { id: 'all', label: 'All Transactions', count: (employeeIncentives.all || []).length }
              ].map(st => (
                <button
                  key={st.id}
                  onClick={() => { setIncentiveSubTab(st.id); setSelectedIncentives([]); }}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '10px',
                    border: 'none',
                    background: incentiveSubTab === st.id ? C.teal : (isDark ? '#27272A' : '#F1F5F9'),
                    color: incentiveSubTab === st.id ? '#FFF' : C.text,
                    fontWeight: 800,
                    fontSize: '13px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <span>{st.label}</span>
                  <span style={{ background: incentiveSubTab === st.id ? 'rgba(255,255,255,0.25)' : (isDark ? '#3F3F46' : '#E2E8F0'), padding: '2px 8px', borderRadius: '12px', fontSize: '11px' }}>
                    {st.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Sub-Search input */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ position: 'relative', flex: 1, maxWidth: '400px' }}>
                <MdSearch size={18} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: C.textLight }} />
                <input
                  type="text"
                  placeholder="Filter by product ID, employee, transaction ID, app ID..."
                  value={incentiveSearch}
                  onChange={e => setIncentiveSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px 8px 34px',
                    borderRadius: '8px',
                    border: `1px solid ${C.border}`,
                    background: isDark ? '#27272A' : '#FFF',
                    color: C.text,
                    fontSize: '12.5px',
                    outline: 'none'
                  }}
                />
              </div>
              {incentiveSearch && (
                <button
                  onClick={() => setIncentiveSearch('')}
                  style={{ background: 'transparent', border: `1px solid ${C.border}`, borderRadius: '8px', padding: '6px 12px', color: C.textLight, fontSize: '12px', cursor: 'pointer' }}
                >
                  Clear
                </button>
              )}
            </div>

            {/* Table */}
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                <thead>
                  <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 8px', width: '36px', textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={
                          selectedIncentives.length > 0 &&
                          selectedIncentives.length === (
                            incentiveSubTab === 'pending' ? (employeeIncentives.pending || []).length :
                            incentiveSubTab === 'paid' ? (employeeIncentives.paid || []).length :
                            (employeeIncentives.all || []).length
                          )
                        }
                        onChange={e => {
                          const currentList = (
                            incentiveSubTab === 'pending' ? (employeeIncentives.pending || []) :
                            incentiveSubTab === 'paid' ? (employeeIncentives.paid || []) :
                            (employeeIncentives.all || [])
                          );
                          if (e.target.checked) {
                            setSelectedIncentives(currentList.map(r => r.incentive_id || r.id));
                          } else {
                            setSelectedIncentives([]);
                          }
                        }}
                      />
                    </th>
                    <th style={{ padding: '10px 8px' }}>Incentive ID</th>
                    <th style={{ padding: '10px 8px' }}>Employee</th>
                    <th style={{ padding: '10px 8px' }}>Role</th>
                    <th style={{ padding: '10px 8px' }}>Application & Lead</th>
                    <th style={{ padding: '10px 8px' }}>Product</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right' }}>Earned Amount</th>
                    <th style={{ padding: '10px 8px', textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '10px 8px', textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    let list = (
                      incentiveSubTab === 'pending' ? (employeeIncentives.pending || []) :
                      incentiveSubTab === 'paid' ? (employeeIncentives.paid || []) :
                      (employeeIncentives.all || [])
                    );

                    if (incentiveSearch.trim()) {
                      const q = incentiveSearch.toLowerCase().trim();
                      list = list.filter(r => [
                        r.employee_name, r.emp_code, r.app_number, r.customer_name, r.product_name,
                        r.product_id, r.incentive_id, r.wallet_transaction_id, r.payment_reference
                      ].some(v => String(v || '').toLowerCase().includes(q)));
                    }

                    if (list.length === 0) {
                      return (
                        <tr>
                          <td colSpan={9} style={{ textAlign: 'center', padding: '30px', color: C.textLight, fontWeight: 600 }}>
                            No employee incentives found for this filter.
                          </td>
                        </tr>
                      );
                    }

                    return list.map(row => {
                      const id = row.incentive_id || row.id;
                      const isSelected = selectedIncentives.includes(id);
                      const statusUpper = (row.status || 'PENDING').toUpperCase();
                      const isReleased = ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes(statusUpper);
                      const isHold = ['HOLD', 'ON_HOLD', 'HELD'].some(h => statusUpper.includes(h));

                      return (
                        <tr key={id} style={{ borderBottom: `1px solid ${C.border}`, background: isSelected ? `${C.teal}08` : 'transparent' }}>
                          <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {
                                setSelectedIncentives(prev =>
                                  prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
                                );
                              }}
                            />
                          </td>
                          <td style={{ padding: '12px 8px', fontWeight: 800, color: C.text, fontFamily: 'monospace' }}>
                            <div>{id ? String(id).slice(0, 8) : 'N/A'}</div>
                            <span style={{ fontSize: '10.5px', color: C.textLight }}>
                              {row.created_at ? new Date(row.created_at).toLocaleDateString('en-IN') : ''}
                            </span>
                          </td>
                          <td style={{ padding: '12px 8px', fontWeight: 700 }}>
                            <div style={{ color: C.text }}>{row.employee_name || 'Staff Member'}</div>
                            <span style={{ fontSize: '10.5px', color: C.textLight }}>{row.emp_code || 'N/A'}</span>
                          </td>
                          <td style={{ padding: '12px 8px' }}>
                            <span style={{ padding: '2px 8px', borderRadius: '6px', background: isDark ? '#27272A' : '#F1F5F9', color: C.text, fontSize: '11px', fontWeight: 700 }}>
                              {row.role || 'Telecaller'}
                            </span>
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '11.5px' }}>
                            <div style={{ fontWeight: 700, color: C.text }}>App: {row.app_number || 'N/A'}</div>
                            <div style={{ color: C.textLight, fontSize: '10.5px' }}>
                              {row.customer_name || 'Customer'} {row.customer_mobile ? `(${row.customer_mobile})` : ''}
                            </div>
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '11.5px', color: C.text }}>
                            <div style={{ fontWeight: 600 }}>{row.product_name || 'Credit Card'}</div>
                            <span style={{ color: C.textLight, fontSize: '10px', display: 'block' }}>{row.bank_name || ''}</span>
                            <span style={{ color: C.textLight, fontSize: '10px' }}>Product ID: <span title={row.product_id || ''} style={{ fontFamily: 'monospace' }}>{row.product_id ? row.product_id.slice(0, 8) : 'N/A'}</span></span>
                          </td>
                          <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: '#3b82f6', fontSize: '13.5px' }}>
                            ₹{parseFloat(row.incentive_earned || row.amount || 0).toLocaleString('en-IN')}
                          </td>
                          <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                            {isReleased ? (
                              <span style={{ padding: '4px 10px', borderRadius: '10px', background: '#dbeafe', color: '#1d4ed8', fontWeight: 800, fontSize: '10.5px' }}>
                                RELEASED
                              </span>
                            ) : isHold ? (
                              <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center' }}>
                                <span style={{ padding: '4px 10px', borderRadius: '10px', background: '#EDE9FE', color: '#6D28D9', fontWeight: 800, fontSize: '10.5px' }}>
                                  ON HOLD
                                </span>
                                {row.hold_reason && (
                                  <span style={{ fontSize: '9.5px', color: '#6D28D9', maxWidth: '100px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.hold_reason}>
                                    {row.hold_reason}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span style={{ padding: '4px 10px', borderRadius: '10px', background: '#FEF3C7', color: '#B45309', fontWeight: 800, fontSize: '10.5px' }}>
                                PENDING
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                              <button
                                onClick={() => setViewDetailModalItem({ ...row, type: 'incentive', id })}
                                style={{ background: isDark ? '#27272A' : '#E2E8F0', color: C.text, border: 'none', borderRadius: '6px', padding: '5px 8px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                View
                              </button>
                              {!isReleased && (
                                <>
                                  <button
                                    onClick={() => handleReleaseIncentivePayout(id)}
                                    disabled={actionLoading}
                                    style={{ background: '#3b82f6', color: '#FFF', border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                  >
                                    Release
                                  </button>
                                  {!isHold && (
                                    <button
                                      onClick={() => handleHoldIncentive(id)}
                                      disabled={actionLoading}
                                      style={{ background: '#8B5CF6', color: '#FFF', border: 'none', borderRadius: '6px', padding: '5px 8px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                    >
                                      Hold
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: Add Funds Requests */}
        {activeTab === 'add_funds' && (
          <div style={{ ...S.card, padding: '20px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MdAddCard style={{ color: '#EA580C' }} size={20} /> 2. Add Funds Requests
                </h3>
                <span style={{ fontSize: '12px', color: C.textLight }}>Manage employee and partner wallet top-up requests</span>
              </div>
              <button onClick={() => { setModalSearchTerm(''); setModalStatusFilter('all'); setActiveFullViewModal('add_funds'); }} style={{ background: C.teal, color: '#FFF', border: 'none', borderRadius: '8px', padding: '6px 14px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>View All Details</button>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                <thead>
                  <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 8px' }}>Request ID</th>
                    <th style={{ padding: '10px 8px' }}>User</th>
                    <th style={{ padding: '10px 8px' }}>Role</th>
                    <th style={{ padding: '10px 8px' }}>Purpose / Notes</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right' }}>Amount</th>
                    <th style={{ padding: '10px 8px', textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '10px 8px', textAlign: 'center' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {addFundsReqs.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: C.textLight, fontWeight: 600 }}>No add funds requests found</td></tr>
                  ) : addFundsReqs.map(f => {
                    const badge = getStatusBadge(f.status);
                    const userName = f.user_name || f.requested_by_name || f.requested_by_email || 'Super Admin';
                    const roleName = f.role || 'Admin';
                    const amt = parseFloat(f.amount || 0);
                    return (
                      <tr key={f.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: '12px 8px', fontWeight: 800, color: C.text, fontFamily: 'monospace' }}>{f.id}</td>
                        <td style={{ padding: '12px 8px', fontWeight: 700 }}>{userName}</td>
                        <td style={{ padding: '12px 8px', color: C.textLight }}>{roleName}</td>
                        <td style={{ padding: '12px 8px', color: C.text }}>
                          {f.purpose || f.notes || 'Wallet Funding'}
                          {f.reference_number && (
                            <div style={{ fontSize: '10.5px', color: C.textLight, fontWeight: 600, marginTop: '2px' }}>UTR: {f.reference_number}</div>
                          )}
                        </td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: C.green, fontSize: '13.5px' }}>+₹{amt.toLocaleString('en-IN')}</td>
                        <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                          <span style={{ background: badge.bg, color: badge.color, padding: '4px 10px', borderRadius: '10px', fontWeight: 800, fontSize: '10.5px' }}>{badge.label}</span>
                        </td>
                        <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                          {['confirmed', 'rejected'].includes((f.status || '').toLowerCase()) ? (
                            <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 700 }}>Processed</span>
                          ) : (
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }}>
                              {!f.reference_number && (
                                <button
                                  onClick={() => handleSubmitFundUTR(f.id)}
                                  disabled={actionLoading}
                                  style={{ background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  Submit UTR
                                </button>
                              )}
                              <button 
                                onClick={() => handleReconcileFundRequest(f.id, 'confirm')} 
                                style={{ background: C.green, color: '#FFF', border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                Confirm Receipt
                              </button>
                              <button 
                                onClick={() => handleReconcileFundRequest(f.id, 'reject')} 
                                style={{ background: '#EF4444', color: '#FFF', border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                Reject / Refund
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: Commission Management */}
        {activeTab === 'commissions' && (
          <div style={{ ...S.card, padding: '20px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MdLayers style={{ color: '#9333EA' }} size={20} /> Commission Requests & Approval Management
                </h3>
                <span style={{ fontSize: '12px', color: C.textLight }}>Review, approve, and audit partner and employee commission payouts with 1-hour rejection window</span>
              </div>
            </div>

            {/* Sub-Tabs: Pending Requests vs Approved */}
            <div style={{ display: 'flex', gap: '10px', borderBottom: `1px solid ${C.border}`, paddingBottom: '10px' }}>
              <button
                onClick={() => setCommissionSubTab('pending')}
                style={{
                  padding: '8px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: commissionSubTab === 'pending' ? '#9333EA' : (isDark ? '#27272A' : '#F1F5F9'),
                  color: commissionSubTab === 'pending' ? '#FFF' : C.text,
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <span>Pending Requests</span>
                <span style={{ background: commissionSubTab === 'pending' ? 'rgba(255,255,255,0.25)' : (isDark ? '#3F3F46' : '#E2E8F0'), padding: '2px 8px', borderRadius: '12px', fontSize: '11px' }}>
                  {pendingCommissions.length}
                </span>
              </button>

              <button
                onClick={() => setCommissionSubTab('approved')}
                style={{
                  padding: '8px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: commissionSubTab === 'approved' ? '#9333EA' : (isDark ? '#27272A' : '#F1F5F9'),
                  color: commissionSubTab === 'approved' ? '#FFF' : C.text,
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <span>Approved & Released</span>
                <span style={{ background: commissionSubTab === 'approved' ? 'rgba(255,255,255,0.25)' : (isDark ? '#3F3F46' : '#E2E8F0'), padding: '2px 8px', borderRadius: '12px', fontSize: '11px' }}>
                  {releasedCommissions.length}
                </span>
              </button>
            </div>

            {/* Sub-Tab 1: Pending Commission Requests */}
            {commissionSubTab === 'pending' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                      <th style={{ padding: '10px 8px' }}>Application</th>
                      <th style={{ padding: '10px 8px' }}>Customer</th>
                      <th style={{ padding: '10px 8px' }}>Partner</th>
                      <th style={{ padding: '10px 8px' }}>Process Type</th>
                      <th style={{ padding: '10px 8px', textAlign: 'right' }}>Commission</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Status</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      if (pendingCommissions.length === 0) {
                        return (
                          <tr>
                            <td colSpan={7} style={{ textAlign: 'center', padding: '30px', color: C.textLight }}>
                              No pending commission requests found.
                            </td>
                          </tr>
                        );
                      }
                      return pendingCommissions.map(c => {
                        const rawName = c.user_name || (c.first_name ? `${c.first_name} ${c.last_name || ''}`.trim() : '');
                        const isCodeName = !rawName || rawName === c.partner_code || rawName.toLowerCase() === 'partner' || rawName.toLowerCase() === 'user';
                        const roleName = c.role || (c.partner_code && c.partner_code.startsWith('AG') ? 'Partner' : 'Employee');
                        const userName = !isCodeName ? rawName : (roleName === 'Employee' ? 'Employee Member' : 'Partner Member');
                        const amt = parseFloat(c.credit || c.amount || 0);

                        return (
                          <tr key={c.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            {/* 1. Application & Product */}
                            <td style={{ padding: '12px 8px' }}>
                              <div style={{ fontWeight: 900, color: C.teal, fontFamily: 'monospace', fontSize: '12.5px' }}>
                                {c.app_number ? `#${c.app_number.replace(/^#/, '')}` : `#APP-${c.id?.slice(0, 8)}`}
                              </div>
                              <div style={{ color: C.text, fontSize: '11.5px', fontWeight: 600 }}>
                                {c.product_name || 'N/A'}
                              </div>
                              <div style={{ fontSize: '10.5px', color: C.textLight }}>
                                {c.bank_name ? `${c.bank_name} • ` : ''}Product ID: <span title={c.product_id || ''} style={{ fontFamily: 'monospace' }}>{c.product_id ? c.product_id.slice(0, 8) : 'N/A'}</span>
                              </div>
                            </td>

                            {/* 2. Customer */}
                            <td style={{ padding: '12px 8px', color: C.text }}>
                              <div style={{ fontWeight: 700 }}>{c.customer_name || c.customer || 'N/A'}</div>
                              <div style={{ fontSize: '10.5px', color: C.textLight }}>{c.customer_mobile || c.mobile || 'N/A'}</div>
                            </td>

                            {/* 3. Partner */}
                            <td style={{ padding: '12px 8px', color: C.text }}>
                              <div style={{ fontWeight: 700 }}>{userName}</div>
                              <span style={{ fontSize: '10.5px', color: C.teal, fontWeight: 800 }}>{c.partner_code || 'N/A'}</span>
                            </td>

                            {/* 4. Process Type */}
                            <td style={{ padding: '12px 8px', color: C.textLight, fontWeight: 700 }}>
                              <span style={{ background: isDark ? '#27272A' : '#F3F4F6', color: C.text, padding: '3px 8px', borderRadius: '6px', fontSize: '11px' }}>
                                {c.process_type || 'lead punching'}
                              </span>
                            </td>

                            {/* 5. Commission */}
                            <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: C.green, fontSize: '13.5px' }}>
                              ₹{amt.toFixed(2)}
                            </td>

                            {/* 6. Status */}
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <span style={{ background: '#FEF3C7', color: '#D97706', padding: '4px 10px', borderRadius: '10px', fontWeight: 800, fontSize: '10.5px' }}>
                                {(c.status || 'pending').toLowerCase()}
                              </span>
                            </td>

                            {/* 7. Action */}
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                                <button
                                  onClick={() => handleApproveCommission(c.id)}
                                  style={{ background: C.green, border: 'none', color: '#FFF', borderRadius: '6px', padding: '5px 12px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  RELEASE
                                </button>
                                <button
                                  onClick={() => setRejectModalItem({ item: c, type: 'commission', reason: '' })}
                                  style={{ background: 'none', color: '#EF4444', border: '1px solid #EF4444', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  REJECT
                                </button>
                                <button
                                  onClick={() => setViewDetailModalItem({ ...c, type: 'commission' })}
                                  style={{ background: isDark ? '#27272A' : '#E2E8F0', color: C.text, border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  VIEW
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            )}

            {/* Sub-Tab 2: Approved & Released Commissions */}
            {commissionSubTab === 'approved' && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                      <th style={{ padding: '10px 8px' }}>Application</th>
                      <th style={{ padding: '10px 8px' }}>Customer</th>
                      <th style={{ padding: '10px 8px' }}>Partner</th>
                      <th style={{ padding: '10px 8px' }}>Process Type</th>
                      <th style={{ padding: '10px 8px', textAlign: 'right' }}>Commission</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Status</th>
                      <th style={{ padding: '10px 8px', textAlign: 'center' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const approvedList = releasedCommissions;

                      if (approvedList.length === 0) {
                        return (
                          <tr>
                            <td colSpan={7} style={{ textAlign: 'center', padding: '30px', color: C.textLight }}>
                              No approved & released commission records found.
                            </td>
                          </tr>
                        );
                      }

                      return approvedList.map(c => {
                        const userName = c.user_name || (c.first_name ? `${c.first_name} ${c.last_name || ''}` : c.partner_code || 'Partner');
                        const amt = parseFloat(c.credit || c.amount || 0);

                        return (
                          <tr key={c.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            {/* 1. Application & Product */}
                            <td style={{ padding: '12px 8px' }}>
                              <div style={{ fontWeight: 900, color: C.teal, fontFamily: 'monospace', fontSize: '12.5px' }}>
                                {c.app_number ? `#${c.app_number.replace(/^#/, '')}` : `#APP-${c.id?.slice(0, 8)}`}
                              </div>
                              <div style={{ color: C.text, fontSize: '11.5px', fontWeight: 600 }}>
                                {c.product_name || 'N/A'}
                              </div>
                              <div style={{ fontSize: '10.5px', color: C.textLight }}>
                                {c.bank_name ? `${c.bank_name} • ` : ''}Product ID: <span title={c.product_id || ''} style={{ fontFamily: 'monospace' }}>{c.product_id ? c.product_id.slice(0, 8) : 'N/A'}</span>
                              </div>
                            </td>

                            {/* 2. Customer */}
                            <td style={{ padding: '12px 8px', color: C.text }}>
                              <div style={{ fontWeight: 700 }}>{c.customer_name || 'N/A'}</div>
                              <div style={{ fontSize: '10.5px', color: C.textLight }}>{c.customer_mobile || 'N/A'}</div>
                            </td>

                            {/* 3. Partner */}
                            <td style={{ padding: '12px 8px', color: C.text }}>
                              <div style={{ fontWeight: 700 }}>{userName}</div>
                              <span style={{ fontSize: '10.5px', color: C.teal, fontWeight: 800 }}>{c.partner_code || 'N/A'}</span>
                            </td>

                            {/* 4. Process Type */}
                            <td style={{ padding: '12px 8px', color: C.textLight, fontWeight: 700 }}>
                              <span style={{ background: isDark ? '#27272A' : '#F3F4F6', color: C.text, padding: '3px 8px', borderRadius: '6px', fontSize: '11px' }}>
                                {c.process_type || 'lead punching'}
                              </span>
                            </td>

                            {/* 5. Commission */}
                            <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: C.green, fontSize: '13.5px' }}>
                              ₹{amt.toFixed(2)}
                            </td>

                            {/* 6. Status */}
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                              <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '4px 10px', borderRadius: '10px', fontWeight: 800, fontSize: '10.5px' }}>
                                {(c.status || 'released').toLowerCase()}
                              </span>
                            </td>

                            {/* 7. Action */}
                            <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                                <button
                                  onClick={() => setViewDetailModalItem({ ...c, type: 'commission' })}
                                  style={{ background: isDark ? '#27272A' : '#E2E8F0', color: C.text, border: 'none', borderRadius: '6px', padding: '5px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  VIEW
                                </button>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Team Commission Breakdown & Hierarchy */}
        {activeTab === 'team_commission' && (
          <div style={{ ...S.card, padding: '20px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MdPeople style={{ color: C.teal }} size={20} /> 4. Team Commission Hierarchy & Breakdown
                </h3>
                <span style={{ fontSize: '12px', color: C.textLight }}>Visualize parent-child partner earnings, direct shares, and team override commissions</span>
              </div>
              <button onClick={fetchAllDashboardData} style={{ background: C.teal, color: '#FFF', border: 'none', borderRadius: '8px', padding: '6px 14px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>Refresh Hierarchy</button>
            </div>

            {/* KPI Summary Cards for Team Hierarchy */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '12px' }}>
              <div style={{ padding: '14px', borderRadius: '12px', background: isDark ? '#27272A' : '#F8FAFC', border: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 700 }}>Total Team Members</span>
                <h4 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: '4px 0 0 0' }}>{teamCommissions?.summary?.total_team_members || 0}</h4>
              </div>
              <div style={{ padding: '14px', borderRadius: '12px', background: isDark ? '#27272A' : '#F8FAFC', border: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 700 }}>Active Parent Partners</span>
                <h4 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: '4px 0 0 0' }}>{teamCommissions?.summary?.active_parent_partners || 0}</h4>
              </div>
              <div style={{ padding: '14px', borderRadius: '12px', background: isDark ? '#27272A' : '#F8FAFC', border: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 700 }}>Direct Partner Split Rate</span>
                <h4 style={{ fontSize: '18px', fontWeight: 900, color: C.green, margin: '4px 0 0 0' }}>90% Direct Share</h4>
              </div>
              <div style={{ padding: '14px', borderRadius: '12px', background: isDark ? '#27272A' : '#F8FAFC', border: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 700 }}>Parent Override Split Rate</span>
                <h4 style={{ fontSize: '18px', fontWeight: 900, color: '#EA580C', margin: '4px 0 0 0' }}>10% Parent Override</h4>
              </div>
            </div>

            {/* Hierarchy Distribution Table */}
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                <thead>
                  <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 8px' }}>Txn ID</th>
                    <th style={{ padding: '10px 8px' }}>App / Reference</th>
                    <th style={{ padding: '10px 8px' }}>Sub-Partner (Child)</th>
                    <th style={{ padding: '10px 8px' }}>Parent Partner (Override)</th>
                    <th style={{ padding: '10px 8px' }}>Type</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right' }}>Commission</th>
                    <th style={{ padding: '10px 8px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(!teamCommissions?.transactions || teamCommissions.transactions.length === 0) ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: C.textLight, fontWeight: 600 }}>No team commission entries recorded yet. Earning splits automatically trigger when child partners generate applications.</td></tr>
                  ) : teamCommissions.transactions.map((tx, idx) => {
                    const isOverride = tx.transaction_type === 'OVERRIDE_COMMISSION';
                    return (
                      <tr key={tx.id || idx} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: '12px 8px', fontWeight: 800, color: C.text, fontFamily: 'monospace' }}>{tx.id}</td>
                        <td style={{ padding: '12px 8px', fontWeight: 700, color: C.teal }}>{tx.app_number}</td>
                        <td style={{ padding: '12px 8px', fontWeight: 700 }}>{tx.child_partner_name} ({tx.child_partner_code || 'Child'})</td>
                        <td style={{ padding: '12px 8px', color: C.textLight }}>{tx.parent_partner_name ? `${tx.parent_partner_name} (${tx.parent_partner_code})` : 'Direct Account'}</td>
                        <td style={{ padding: '12px 8px' }}>
                          <span style={{ background: isOverride ? '#FEF3C7' : '#dbeafe', color: isOverride ? '#B45309' : '#1d4ed8', padding: '3px 8px', borderRadius: '6px', fontWeight: 800, fontSize: '10.5px' }}>
                            {isOverride ? '10% OVERRIDE' : '90% DIRECT'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: isOverride ? '#EA580C' : C.green, fontSize: '13.5px' }}>
                          +₹{parseFloat(tx.amount || 0).toLocaleString('en-IN')}
                        </td>
                        <td style={{ padding: '12px 8px' }}>
                          <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '3px 8px', borderRadius: '6px', fontWeight: 800, fontSize: '10.5px' }}>
                            {tx.status || 'Completed'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: Partner Balances Overview */}
        {activeTab === 'partners' && (
          <div style={{ ...S.card, padding: '20px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MdPieChart style={{ color: '#3B82F6' }} size={20} /> 4. Partner Balances Overview
                </h3>
                <span style={{ fontSize: '12px', color: C.textLight }}>Comprehensive overview of active partner wallet balances</span>
              </div>
              <button onClick={() => { setModalSearchTerm(''); setModalStatusFilter('all'); setActiveFullViewModal('partners'); }} style={{ background: C.teal, color: '#FFF', border: 'none', borderRadius: '8px', padding: '6px 14px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>View All Details</button>
            </div>

            <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: 'center', gap: '24px' }}>
              <div style={{ position: 'relative', width: '160px', height: '160px', flexShrink: 0 }}>
                <svg width="160" height="160" viewBox="0 0 42 42">
                  <circle cx="21" cy="21" r="15.91549430918954" fill="transparent" stroke={isDark ? '#27272A' : '#E5E7EB'} strokeWidth="6" />
                  {(() => {
                    const safePartners = Array.isArray(partnersOverview) ? partnersOverview : [];
                    const totalBal = safePartners.reduce((sum, p) => sum + parseFloat(p?.balance || 0), 0) || 1;
                    const fallbackColors = ['#3B82F6', '#3b82f6', '#F59E0B', '#8B5CF6', '#EC4899', '#6366F1', '#0ea5e9'];
                    let currentAccumulated = 0;

                    return safePartners.map((p, idx) => {
                      const val = parseFloat(p?.balance || 0);
                      const pct = (val / totalBal) * 100;
                      if (pct <= 0) return null;
                      const strokeDasharray = `${pct.toFixed(2)} ${(100 - pct).toFixed(2)}`;
                      const strokeDashoffset = (25 - currentAccumulated).toFixed(2);
                      currentAccumulated += pct;
                      const strokeColor = p?.color || fallbackColors[idx % fallbackColors.length];

                      return (
                        <circle
                          key={idx}
                          cx="21"
                          cy="21"
                          r="15.91549430918954"
                          fill="transparent"
                          stroke={strokeColor}
                          strokeWidth="6"
                          strokeDasharray={strokeDasharray}
                          strokeDashoffset={strokeDashoffset}
                        />
                      );
                    });
                  })()}
                </svg>
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                  <span style={{ fontSize: '10px', color: C.textLight, fontWeight: 700 }}>Total Balance</span>
                  <strong style={{ fontSize: '13px', fontWeight: 900, color: C.text }}>
                    ₹{(Array.isArray(partnersOverview) ? partnersOverview : []).reduce((sum, p) => sum + parseFloat(p?.balance || 0), 0).toLocaleString('en-IN')}
                  </strong>
                </div>
              </div>

              <div style={{ flex: 1, overflowX: 'auto', width: '100%' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                      <th style={{ padding: '8px 10px' }}>Partner Name</th>
                      <th style={{ padding: '8px 10px' }}>Status</th>
                      <th style={{ padding: '8px 10px', textAlign: 'right' }}>Wallet Balance</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partnersOverview.length === 0 ? (
                      <tr><td colSpan={4} style={{ textAlign: 'center', padding: '20px', color: C.textLight, fontWeight: 600 }}>No partner records found</td></tr>
                    ) : partnersOverview.map((p, i) => {
                      const fallbackColors = ['#3B82F6', '#3b82f6', '#F59E0B', '#8B5CF6', '#EC4899', '#6366F1', '#0ea5e9'];
                      const itemColor = p.color || fallbackColors[i % fallbackColors.length];
                      return (
                        <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={{ padding: '10px', fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: itemColor }} />
                            {p.name}
                          </td>
                          <td style={{ padding: '10px' }}>
                            <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '3px 8px', borderRadius: '8px', fontWeight: 800, fontSize: '10.5px' }}>{p.status || 'Active'}</span>
                          </td>
                          <td style={{ padding: '10px', textAlign: 'right', fontWeight: 900, color: C.text, fontSize: '13.5px' }}>₹{parseFloat(p.balance || 0).toLocaleString('en-IN')}</td>
                          <td style={{ padding: '10px', textAlign: 'center' }}>
                            <button onClick={() => { setAdjForm({ partner_id: p.partner_code || p.partner_id || p.id || p.name, amount: '', txn_type: 'credit', description: '' }); setManualAdjModal(true); }} style={{ background: C.teal, color: '#FFF', border: 'none', borderRadius: '6px', padding: '4px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>Adjust</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: Ledger Audit Trail */}
        {activeTab === 'ledger' && (
          <div style={{ ...S.card, padding: '20px', borderRadius: '16px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <MdReceipt style={{ color: C.teal }} size={20} /> 5. Ledger Audit Trail
                </h3>
                <span style={{ fontSize: '12px', color: C.textLight }}>Real-time immutable ledger transaction logs and financial history</span>
              </div>
              <button onClick={() => { setModalSearchTerm(''); setModalStatusFilter('all'); setActiveFullViewModal('ledger'); }} style={{ background: C.teal, color: '#FFF', border: 'none', borderRadius: '8px', padding: '6px 14px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>View All Details</button>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                <thead>
                  <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 8px' }}>Txn ID</th>
                    <th style={{ padding: '10px 8px' }}>User</th>
                    <th style={{ padding: '10px 8px' }}>Type</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right' }}>Amount</th>
                    <th style={{ padding: '10px 8px' }}>Description</th>
                    <th style={{ padding: '10px 8px' }}>Date & Time</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerEntries.length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: C.textLight, fontWeight: 600 }}>No ledger entries found</td></tr>
                  ) : ledgerEntries.map(l => {
                    const creditNum = parseFloat(l.credit || 0);
                    const debitNum = parseFloat(l.debit || 0);
                    const amountNum = parseFloat(l.amount || 0);
                    const typeStr = (l.transaction_type || l.type || '').toLowerCase();
                    const isCredit = creditNum > 0 || typeStr.includes('credit') || typeStr.includes('release') || typeStr.includes('bonus');
                    const userName = l.user_name || (l.first_name ? `${l.first_name} ${l.last_name || ''}` : l.partner_code || 'User');
                    const amt = isCredit ? creditNum : (debitNum > 0 ? debitNum : (amountNum > 0 ? amountNum : creditNum));
                    const dateVal = l.created_at || l.requested_at || l.datetime || l.date_time || l.updated_at;
                    const formattedDate = dateVal ? new Date(dateVal).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : 'N/A';
                    return (
                      <tr key={l.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: '12px 8px', fontWeight: 800, color: C.text, fontFamily: 'monospace' }}>{l.id}</td>
                        <td style={{ padding: '12px 8px', fontWeight: 700 }}>{userName}</td>
                        <td style={{ padding: '12px 8px' }}>
                          <span style={{ background: isCredit ? '#dbeafe' : '#FEE2E2', color: isCredit ? '#1d4ed8' : '#B91C1C', padding: '3px 8px', borderRadius: '6px', fontWeight: 800, fontSize: '10.5px' }}>
                            {isCredit ? 'CREDITED' : 'DEBITED'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 8px', textAlign: 'right', fontWeight: 900, color: isCredit ? C.green : C.red, fontSize: '13.5px' }}>
                          {isCredit ? '+' : '-'}₹{amt.toLocaleString('en-IN')}
                        </td>
                        <td style={{ padding: '12px 8px', color: C.textLight }}>{l.description || 'Ledger Entry'}</td>
                        <td style={{ padding: '12px 8px', color: C.textLight, fontSize: '11.5px' }}>{formattedDate}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}



      </div>



      {/* ── MODAL: VIEW DETAILED RECORD ── */}
      {viewDetailModalItem && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999, padding: '16px' }}>
          <div style={{ ...S.card, background: isDark ? '#18181B' : C.card, maxWidth: '540px', width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '24px', borderRadius: '16px', border: `1px solid ${C.border}`, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: `1px solid ${C.border}`, paddingBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 900, color: C.text }}>
                  Transaction Details & Comprehensive Oversight
                </h3>
                <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 700 }}>
                  ID: <span style={{ fontFamily: 'monospace' }}>{viewDetailModalItem.incentive_id || viewDetailModalItem.id}</span>
                </span>
              </div>
              <button onClick={() => setViewDetailModalItem(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textLight, fontSize: '18px', fontWeight: 900 }}>✕</button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px', color: C.text }}>
              <div style={{ padding: '12px', borderRadius: '10px', background: isDark ? '#27272A' : '#F8FAFC', border: `1px solid ${C.border}`, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <span style={{ fontSize: '11px', color: C.textLight, display: 'block', fontWeight: 700 }}>
                    {viewDetailModalItem.type === 'incentive' ? 'Staff Member' : 'Beneficiary User'}
                  </span>
                  <strong style={{ fontSize: '14px' }}>
                    {viewDetailModalItem.employee_name || viewDetailModalItem.user_name || (viewDetailModalItem.first_name ? `${viewDetailModalItem.first_name} ${viewDetailModalItem.last_name || ''}` : 'User')}
                  </strong>
                  <span style={{ fontSize: '11px', color: C.textLight, display: 'block' }}>
                    Code: {viewDetailModalItem.emp_code || viewDetailModalItem.partner_code || 'N/A'}
                  </span>
                </div>
                <div>
                  <span style={{ fontSize: '11px', color: C.textLight, display: 'block', fontWeight: 700 }}>Role / Hierarchy</span>
                  <strong style={{ fontSize: '14px' }}>{viewDetailModalItem.role || 'Staff / Partner'}</strong>
                  <span style={{ fontSize: '11px', color: C.textLight, display: 'block' }}>
                    {viewDetailModalItem.type === 'incentive' ? 'Internal Operations' : 'Dept: Sales & Financial Operations'}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: isDark ? '#27272A' : '#F1F5F9' }}>
                  <span style={{ fontSize: '11px', color: C.textLight, display: 'block' }}>Financial Amount</span>
                  <strong style={{ fontSize: '16px', color: C.green }}>
                    ₹{parseFloat(viewDetailModalItem.incentive_earned || viewDetailModalItem.amount || viewDetailModalItem.credit || 0).toLocaleString('en-IN')}
                  </strong>
                </div>
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: isDark ? '#27272A' : '#F1F5F9' }}>
                  <span style={{ fontSize: '11px', color: C.textLight, display: 'block' }}>Current Status</span>
                  <strong style={{ fontSize: '14px', color: C.teal }}>{viewDetailModalItem.status || 'Pending'}</strong>
                </div>
              </div>

              {['incentive', 'commission'].includes(viewDetailModalItem.type) && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: isDark ? '#27272A' : '#F8FAFC', border: `1px solid ${C.border}`, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  {[
                    ['Product', viewDetailModalItem.product_name],
                    ['Bank', viewDetailModalItem.bank_name],
                    ['Product ID', viewDetailModalItem.product_id, true],
                    ['Application No.', viewDetailModalItem.app_number],
                    ['Application Status', viewDetailModalItem.application_status],
                    ['Customer', viewDetailModalItem.customer_name],
                    ['Customer Mobile', viewDetailModalItem.customer_mobile],
                    ['Process Type', viewDetailModalItem.process_type],
                    ['Transaction Type', viewDetailModalItem.transaction_type],
                    ...(viewDetailModalItem.type === 'incentive' ? [
                      ['Released Amount', `₹${parseFloat(viewDetailModalItem.incentive_paid || 0).toLocaleString('en-IN')}`],
                      ['Incentive ID', viewDetailModalItem.incentive_id, true],
                      ['Wallet Transaction ID', viewDetailModalItem.wallet_transaction_id, true],
                      ['Payment Method', viewDetailModalItem.payment_method],
                      ['Payment Reference', viewDetailModalItem.payment_reference, true],
                      ['Released At', (viewDetailModalItem.released_at || viewDetailModalItem.paid_at) ? new Date(viewDetailModalItem.released_at || viewDetailModalItem.paid_at).toLocaleString('en-IN') : null],
                      ['Manager', viewDetailModalItem.manager_name],
                      ['Team Leader', viewDetailModalItem.team_leader_name],
                    ] : [
                      ['Released At', viewDetailModalItem.released_at ? new Date(viewDetailModalItem.released_at).toLocaleString('en-IN') : null],
                      ['Reference', viewDetailModalItem.reference_number, true],
                      ['Description', viewDetailModalItem.description, true],
                    ])
                  ].map(([label, value, wide]) => (
                    <div key={label} style={{ gridColumn: wide ? 'span 2' : 'auto', overflowWrap: 'anywhere' }}>
                      <strong>{label}:</strong> {value || 'N/A'}
                    </div>
                  ))}
                  {viewDetailModalItem.hold_reason && (
                    <div style={{ gridColumn: 'span 2', color: '#8B5CF6' }}><strong>Hold Reason:</strong> {viewDetailModalItem.hold_reason}</div>
                  )}
                </div>
              )}

              {viewDetailModalItem.bank_name && !['incentive', 'commission'].includes(viewDetailModalItem.type) && (
                <div style={{ padding: '10px 14px', borderRadius: '8px', background: isDark ? '#27272A' : '#F8FAFC', border: `1px solid ${C.border}` }}>
                  <span style={{ fontSize: '11px', color: C.textLight, display: 'block', fontWeight: 700 }}>Bank Settlement Account</span>
                  <div><strong>Bank:</strong> {viewDetailModalItem.bank_name}</div>
                  <div><strong>Account Number:</strong> {viewDetailModalItem.account_number || 'N/A'}</div>
                  <div><strong>IFSC Code:</strong> {viewDetailModalItem.ifsc_code || 'N/A'}</div>
                  {viewDetailModalItem.upi_id && <div><strong>UPI ID:</strong> {viewDetailModalItem.upi_id}</div>}
                </div>
              )}

              <div style={{ fontSize: '11.5px', color: C.textLight, display: 'flex', flexDirection: 'column', gap: '4px', paddingTop: '6px' }}>
                <div><strong>Created / Requested At:</strong> {viewDetailModalItem.created_at || viewDetailModalItem.requested_at ? new Date(viewDetailModalItem.created_at || viewDetailModalItem.requested_at).toLocaleString('en-IN') : 'N/A'}</div>
                {viewDetailModalItem.approved_at && (
                  <div>
                    <strong>Approved At:</strong> {new Date(viewDetailModalItem.approved_at).toLocaleString('en-IN')}
                    <div style={{ color: '#EA580C', fontWeight: 700, marginTop: '2px' }}>
                      Rejection Window: {getRemainingUndoTime(viewDetailModalItem.approved_at).canUndo ? `${getRemainingUndoTime(viewDetailModalItem.approved_at).remainingMins} minutes remaining` : 'Expired (>1 hour)'}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px', borderTop: `1px solid ${C.border}`, paddingTop: '14px' }}>
              <button onClick={() => setViewDetailModalItem(null)} style={{ ...S.btn('outline'), padding: '8px 16px', borderRadius: '8px' }}>
                Close
              </button>

              {viewDetailModalItem.type === 'incentive' && !['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes((viewDetailModalItem.status || '').toUpperCase()) && (
                <>
                  <button
                    onClick={() => {
                      const incId = viewDetailModalItem.incentive_id || viewDetailModalItem.id;
                      setViewDetailModalItem(null);
                      handleReleaseIncentivePayout(incId);
                    }}
                    style={{ ...S.btn('primary'), background: '#3b82f6', color: '#FFF', padding: '8px 18px', borderRadius: '8px', fontWeight: 900 }}
                  >
                    ✅ Release to Wallet
                  </button>
                  {!['HOLD', 'ON_HOLD', 'HELD'].some(h => (viewDetailModalItem.status || '').toUpperCase().includes(h)) && (
                    <button
                      onClick={() => {
                        const incId = viewDetailModalItem.incentive_id || viewDetailModalItem.id;
                        setViewDetailModalItem(null);
                        handleHoldIncentive(incId);
                      }}
                      style={{ ...S.btn('outline'), color: '#8B5CF6', borderColor: '#8B5CF6', padding: '8px 16px', borderRadius: '8px', fontWeight: 800 }}
                    >
                      Hold Incentive
                    </button>
                  )}
                </>
              )}

              {viewDetailModalItem.type !== 'incentive' && (viewDetailModalItem.status || '').toLowerCase().includes('pending') && (
                <>
                  {viewDetailModalItem.type !== 'commission' && (
                    <button
                      onClick={() => {
                        const targetId = viewDetailModalItem.id;
                        setViewDetailModalItem(null);
                        handleProcessPayout(targetId);
                      }}
                      style={{ ...S.btn('primary'), background: '#0052FF', color: '#FFFFFF', padding: '8px 18px', borderRadius: '8px', fontWeight: 900 }}
                    >
                      💳 Pay Now
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (viewDetailModalItem.type === 'commission') handleApproveCommission(viewDetailModalItem.id);
                      else handleApproveWithdrawal(viewDetailModalItem.id);
                      setViewDetailModalItem(null);
                    }}
                    style={{ ...S.btn('primary'), background: C.green, padding: '8px 16px', borderRadius: '8px' }}
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => {
                      const itemToReject = viewDetailModalItem;
                      setViewDetailModalItem(null);
                      setRejectModalItem({ item: itemToReject, type: itemToReject.type || 'withdrawal', reason: '' });
                    }}
                    style={{ ...S.btn('outline'), color: '#EF4444', borderColor: '#EF4444', padding: '8px 16px', borderRadius: '8px' }}
                  >
                    Reject
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: REJECT REQUEST WITH REASON & 1-HOUR UNDO SUPPORT ── */}
      {rejectModalItem && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '16px' }}>
          <div style={{ ...S.card, background: isDark ? '#18181B' : C.card, maxWidth: '460px', width: '100%', padding: '24px', borderRadius: '16px', border: `1px solid ${C.border}`, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 900, color: '#EF4444' }}>
                {rejectModalItem.type?.startsWith('undo') ? 'Undo Approved Transaction (1-Hour Window)' : 'Reject Financial Request'}
              </h3>
              <button onClick={() => setRejectModalItem(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textLight, fontSize: '18px' }}>✕</button>
            </div>

            <div style={{ fontSize: '12.5px', color: C.text, marginBottom: '14px', lineHeight: '1.5' }}>
              You are about to reject request <strong style={{ fontFamily: 'monospace' }}>#{rejectModalItem.item.id}</strong> for <strong>{rejectModalItem.item.user_name || 'Partner'}</strong> (₹{parseFloat(rejectModalItem.item.amount || rejectModalItem.item.credit || 0).toLocaleString('en-IN')}).
              {rejectModalItem.type?.startsWith('undo') && (
                <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '8px 12px', borderRadius: '8px', marginTop: '8px', fontSize: '11.5px', fontWeight: 700 }}>
                  ⚠️ This transaction was approved within the last hour. Rejecting now will reverse the transaction and restore accurate balance accounting.
                </div>
              )}
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '6px' }}>Specify Rejection Reason *</label>
              <textarea
                rows={3}
                value={rejectModalItem.reason}
                onChange={e => setRejectModalItem({ ...rejectModalItem, reason: e.target.value })}
                placeholder="e.g. Invalid bank details / Duplicate payout request / Audit discrepancy..."
                style={{
                  width: '100%',
                  padding: '10px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: isDark ? '#27272A' : '#FFF',
                  color: C.text,
                  fontSize: '12.5px',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button onClick={() => setRejectModalItem(null)} style={{ ...S.btn('outline'), padding: '8px 16px', borderRadius: '8px' }}>
                Cancel
              </button>
              <button
                disabled={actionLoading}
                onClick={async () => {
                  const reason = rejectModalItem.reason || 'Admin Rejected';
                  const type = rejectModalItem.type;
                  const id = rejectModalItem.item.id;
                  if (type === 'commission' || type === 'undo_commission') {
                    await handleRejectCommission(id, reason);
                  } else {
                    await handleRejectWithdrawal(id, reason);
                  }
                }}
                style={{ ...S.btn('primary'), background: '#EF4444', padding: '8px 18px', borderRadius: '8px', color: '#FFF' }}
              >
                {actionLoading ? 'Processing...' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 1: MANUAL WALLET ADJUSTMENT ── */}
      {manualAdjModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
          <div style={{ ...S.card, background: isDark ? '#18181B' : C.card, maxWidth: '440px', width: '100%', padding: '24px', borderRadius: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Manual Wallet Adjustment</h3>
              <button onClick={() => setManualAdjModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textLight }}>✕</button>
            </div>
            <form onSubmit={handleManualAdjustSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={S.label}>Partner / Employee ID *</label>
                <input type="text" required value={adjForm.partner_id} onChange={e => setAdjForm({ ...adjForm, partner_id: e.target.value })} placeholder="e.g. CAND10073" style={S.input} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={S.label}>Adjustment Type</label>
                  <select style={S.input} value={adjForm.txn_type} onChange={e => setAdjForm({ ...adjForm, txn_type: e.target.value })}>
                    <option value="credit">Credit (Add)</option>
                    <option value="debit">Debit (Subtract)</option>
                  </select>
                </div>
                <div>
                  <label style={S.label}>Amount (₹) *</label>
                  <input type="number" step="0.01" required value={adjForm.amount} onChange={e => setAdjForm({ ...adjForm, amount: e.target.value })} placeholder="0.00" style={S.input} />
                </div>
              </div>
              <div>
                <label style={S.label}>Audit Remark / Reason *</label>
                <input type="text" required value={adjForm.description} onChange={e => setAdjForm({ ...adjForm, description: e.target.value })} placeholder="e.g. Commission correction for lead #98421" style={S.input} />
              </div>
              <button type="submit" disabled={actionLoading} style={{ ...S.btn('primary'), borderRadius: '10px', marginTop: '8px', background: C.teal }}>
                {actionLoading ? 'Applying...' : 'Apply Wallet Adjustment'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL 2: ADD FUNDS TO WALLET ── */}
      {addFundsModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
          <div style={{ ...S.card, background: isDark ? '#18181B' : C.card, maxWidth: '440px', width: '100%', padding: '24px', borderRadius: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Add Funds to Wallet</h3>
              <button onClick={() => setAddFundsModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textLight }}>✕</button>
            </div>
            <form onSubmit={handleAddFundsSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={S.label}>Amount (₹) *</label>
                <input type="number" required value={fundForm.amount} onChange={e => setFundForm({ ...fundForm, amount: e.target.value })} placeholder="e.g. 50000" style={S.input} />
              </div>
              <div>
                <label style={S.label}>Funding Method</label>
                <select style={S.input} value={fundForm.payment_method} onChange={e => setFundForm({ ...fundForm, payment_method: e.target.value })}>
                  <option value="bank_transfer">Bank Transfer (NEFT/RTGS)</option>
                  <option value="upi">UPI / Virtual Account</option>
                </select>
              </div>
              <div>
                <label style={S.label}>Notes / Purpose</label>
                <input type="text" value={fundForm.notes} onChange={e => setFundForm({ ...fundForm, notes: e.target.value })} placeholder="e.g. Monthly Partner Commission Top-Up" style={S.input} />
              </div>
              <button type="submit" disabled={actionLoading} style={{ ...S.btn('primary'), borderRadius: '10px', marginTop: '8px', background: C.teal }}>
                {actionLoading ? 'Initiating...' : 'Submit Add Funds Request'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL 3: ITEM DETAILS ── */}
      {selectedItem && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px' }}>
          <div style={{ ...S.card, background: isDark ? '#18181B' : C.card, maxWidth: '520px', width: '100%', padding: '24px', borderRadius: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Withdrawal Request Details</h3>
              <button onClick={() => setSelectedItem(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textLight }}>✕</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
              <div><strong>Request ID:</strong> <span style={{ fontFamily: 'monospace', fontWeight: 800 }}>{selectedItem.id}</span></div>
              <div><strong>User:</strong> {selectedItem.user_name || (selectedItem.first_name ? `${selectedItem.first_name} ${selectedItem.last_name || ''}` : selectedItem.partner_code || 'Partner')} ({selectedItem.role || 'Partner'})</div>
              <div><strong>Amount:</strong> ₹{parseFloat(selectedItem.amount || 0).toLocaleString('en-IN')}</div>
              <div><strong>Bank Account:</strong> {selectedItem.bank_name || 'Bank'} — {selectedItem.account_number || 'N/A'} (IFSC: {selectedItem.ifsc_code || 'N/A'})</div>
              {selectedItem.upi_id && <div><strong>UPI ID:</strong> {selectedItem.upi_id}</div>}
              <div><strong>Requested At:</strong> {selectedItem.requested_at ? new Date(selectedItem.requested_at).toLocaleString('en-IN') : 'N/A'}</div>
              <div><strong>Status:</strong> <span style={{ fontWeight: 800, color: C.teal }}>{selectedItem.status}</span></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '20px' }}>
              <button onClick={() => setSelectedItem(null)} style={{ ...S.btn('outline'), padding: '8px 14px' }}>Close</button>
              {(selectedItem.status || '').toLowerCase().includes('pending') && (
                <>
                  <button onClick={() => handleRejectWithdrawal(selectedItem.id)} style={{ ...S.btn('outline'), color: '#EF4444', borderColor: '#EF4444', padding: '8px 14px' }}>Reject</button>
                  <button onClick={() => handleProcessPayout(selectedItem.id)} style={{ ...S.btn('primary'), background: C.green, padding: '8px 16px' }}>Process Payout</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 4: FULL PAGE OVERLAY VIEW FOR ALL 6 MODULES ── */}
      {activeFullViewModal && (
        <div style={{
          position: 'fixed', inset: 0, background: isDark ? '#09090B' : '#F8FAFC',
          zIndex: 99999, display: 'flex', flexDirection: 'column', padding: isMobile ? '16px 12px' : '24px 32px', overflowY: 'auto',
          fontFamily: "'Inter', sans-serif", color: C.text
        }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: `1px solid ${C.border}`, paddingBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <button 
                onClick={() => setActiveFullViewModal(null)} 
                style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '10px', padding: '8px 14px', fontSize: '13px', fontWeight: 800, color: C.text, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 2px 6px rgba(0,0,0,0.04)' }}
              >
                ← Back to Wallet Overview
              </button>
              <div>
                <h2 style={{ fontSize: '22px', fontWeight: 900, margin: 0, color: C.text, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {activeFullViewModal === 'withdrawals' && <><MdAccountBalanceWallet style={{ color: C.teal }} /> Full View: Withdrawal Settlements</>}
                  {activeFullViewModal === 'add_funds' && <><MdAddCard style={{ color: '#EA580C' }} /> Full View: Add Funds Requests</>}
                  {activeFullViewModal === 'commissions' && <><MdLayers style={{ color: '#9333EA' }} /> Full View: Pending Commission Approvals</>}
                  {activeFullViewModal === 'partners' && <><MdPieChart style={{ color: '#3B82F6' }} /> Full View: Partner Balances Overview</>}
                  {activeFullViewModal === 'ledger' && <><MdReceipt style={{ color: C.teal }} /> Full View: Ledger Audit Trail</>}
                  {activeFullViewModal === 'reconciliation' && <><MdScale style={{ color: C.teal }} /> Full View: Wallet Reconciliation Audit</>}
                </h2>
                <span style={{ fontSize: '12px', color: C.textLight, fontWeight: 500 }}>
                  Detailed record list, full history, instant search and bulk operations
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <button
                onClick={fetchAllDashboardData}
                style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '10px', padding: '8px 14px', fontSize: '13px', fontWeight: 800, color: C.text, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <MdRefresh size={18} /> Refresh Data
              </button>
              {canExport && activeFullViewModal !== 'reconciliation' && (
                <button
                  onClick={() => exportCSVReport(activeFullViewModal)}
                  style={{ background: C.teal, color: '#FFF', border: 'none', borderRadius: '10px', padding: '8px 16px', fontSize: '13px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <MdFileDownload size={18} /> Export Full Report
                </button>
              )}
              <button 
                onClick={() => setActiveFullViewModal(null)} 
                style={{ background: isDark ? '#27272A' : '#E2E8F0', border: 'none', borderRadius: '50%', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: C.text }}
              >
                <MdClose size={20} />
              </button>
            </div>
          </div>

          {/* Search & Filter Toolbar inside Modal */}
          <div style={{ display: 'flex', gap: '12px', marginBottom: '20px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: '12px', flex: 1, minWidth: '280px' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <MdSearch style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: C.textLight, fontSize: '18px' }} />
                <input 
                  type="text" 
                  placeholder={`Search ${activeFullViewModal} by ID, User, Partner Code, Details...`} 
                  value={modalSearchTerm}
                  onChange={(e) => setModalSearchTerm(e.target.value)}
                  style={{ width: '100%', padding: '9px 14px 9px 38px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, outline: 'none', fontSize: '13.5px' }}
                />
              </div>
            </div>

            {activeFullViewModal !== 'reconciliation' && (
              <select 
                value={modalStatusFilter} 
                onChange={(e) => setModalStatusFilter(e.target.value)}
                style={{ padding: '9px 14px', background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, fontSize: '13.5px', fontWeight: 700 }}
              >
                <option value="all">All Statuses / Types</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved / Completed</option>
                <option value="credited">Credited</option>
                <option value="debited">Debited</option>
                <option value="rejected">Rejected</option>
              </select>
            )}
          </div>

          {/* 1. MODULE 1: WITHDRAWALS FULL VIEW */}
          {activeFullViewModal === 'withdrawals' && (() => {
            const filtered = (Array.isArray(withdrawals) ? withdrawals : []).filter(w => {
              const matchesSearch = !modalSearchTerm || JSON.stringify(w).toLowerCase().includes(modalSearchTerm.toLowerCase());
              const matchesStatus = modalStatusFilter === 'all' || (w.status || '').toLowerCase().includes(modalStatusFilter.toLowerCase());
              return matchesSearch && matchesStatus;
            });
            return (
              <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '20px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                        <th style={{ padding: '12px 10px' }}>Request ID</th>
                        <th style={{ padding: '12px 10px' }}>User & Partner Code</th>
                        <th style={{ padding: '12px 10px' }}>Role</th>
                        <th style={{ padding: '12px 10px' }}>Bank Account & IFSC</th>
                        <th style={{ padding: '12px 10px' }}>Requested At</th>
                        <th style={{ padding: '12px 10px', textAlign: 'right' }}>Amount</th>
                        <th style={{ padding: '12px 10px', textAlign: 'center' }}>Status</th>
                        <th style={{ padding: '12px 10px', textAlign: 'center' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr><td colSpan={8} style={{ textAlign: 'center', padding: '40px', color: C.textLight, fontWeight: 700 }}>No matching withdrawal records found</td></tr>
                      ) : filtered.map(w => {
                        const badge = getStatusBadge(w.status);
                        const userName = w.user_name || (w.first_name ? `${w.first_name} ${w.last_name || ''}` : w.partner_code || 'Partner');
                        const amt = parseFloat(w.amount || 0);
                        return (
                          <tr key={w.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '14px 10px', fontWeight: 900, color: C.teal, fontFamily: 'monospace' }}>{w.id}</td>
                            <td style={{ padding: '14px 10px', fontWeight: 800 }}>
                              {userName}
                              {w.partner_code && <div style={{ fontSize: '11px', color: C.textLight, fontWeight: 600 }}>Code: {w.partner_code}</div>}
                            </td>
                            <td style={{ padding: '14px 10px', color: C.textLight, fontWeight: 700 }}>{w.role || 'Partner'}</td>
                            <td style={{ padding: '14px 10px', fontSize: '12px' }}>
                              <div><strong>{w.bank_name || 'Bank'}</strong> — {w.account_number || 'N/A'}</div>
                              <div style={{ color: C.textLight }}>IFSC: {w.ifsc_code || 'N/A'}</div>
                            </td>
                            <td style={{ padding: '14px 10px', color: C.textLight, fontSize: '12px' }}>
                              {w.requested_at ? new Date(w.requested_at).toLocaleString('en-IN') : 'N/A'}
                            </td>
                            <td style={{ padding: '14px 10px', textAlign: 'right', fontWeight: 900, color: C.text, fontSize: '15px' }}>₹{amt.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '14px 10px', textAlign: 'center' }}>
                              <span style={{ background: badge.bg, color: badge.color, padding: '4px 12px', borderRadius: '12px', fontWeight: 800, fontSize: '11.5px' }}>{badge.label}</span>
                            </td>
                            <td style={{ padding: '14px 10px', textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                                <button onClick={() => { setSelectedItem(w); setActiveFullViewModal(null); }} style={{ background: C.teal, color: '#FFF', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>Process Payout</button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* 2. MODULE 2: ADD FUNDS FULL VIEW */}
          {activeFullViewModal === 'add_funds' && (() => {
            const filtered = (Array.isArray(addFundsReqs) ? addFundsReqs : []).filter(f => {
              const matchesSearch = !modalSearchTerm || JSON.stringify(f).toLowerCase().includes(modalSearchTerm.toLowerCase());
              const matchesStatus = modalStatusFilter === 'all' || (f.status || '').toLowerCase().includes(modalStatusFilter.toLowerCase());
              return matchesSearch && matchesStatus;
            });
            return (
              <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '20px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                        <th style={{ padding: '12px 10px' }}>Request ID</th>
                        <th style={{ padding: '12px 10px' }}>Requested By</th>
                        <th style={{ padding: '12px 10px' }}>Role</th>
                        <th style={{ padding: '12px 10px' }}>Purpose / Notes</th>
                        <th style={{ padding: '12px 10px' }}>Date</th>
                        <th style={{ padding: '12px 10px', textAlign: 'right' }}>Amount</th>
                        <th style={{ padding: '12px 10px', textAlign: 'center' }}>Status</th>
                        <th style={{ padding: '12px 10px', textAlign: 'center' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr><td colSpan={8} style={{ textAlign: 'center', padding: '40px', color: C.textLight, fontWeight: 700 }}>No matching add funds requests found</td></tr>
                      ) : filtered.map(f => {
                        const badge = getStatusBadge(f.status);
                        const userName = f.user_name || f.requested_by_name || 'Super Admin';
                        const amt = parseFloat(f.amount || 0);
                        return (
                          <tr key={f.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '14px 10px', fontWeight: 900, color: C.teal, fontFamily: 'monospace' }}>{f.id}</td>
                            <td style={{ padding: '14px 10px', fontWeight: 800 }}>{userName}</td>
                            <td style={{ padding: '14px 10px', color: C.textLight, fontWeight: 700 }}>{f.role || 'Admin'}</td>
                            <td style={{ padding: '14px 10px', color: C.text }}>
                              {f.purpose || f.notes || 'Wallet Funding'}
                              {f.reference_number && (
                                <div style={{ fontSize: '11px', color: C.textLight, fontWeight: 600, marginTop: '2px' }}>UTR: {f.reference_number}</div>
                              )}
                            </td>
                            <td style={{ padding: '14px 10px', color: C.textLight, fontSize: '12px' }}>
                              {f.requested_at ? new Date(f.requested_at).toLocaleString('en-IN') : 'N/A'}
                            </td>
                            <td style={{ padding: '14px 10px', textAlign: 'right', fontWeight: 900, color: C.green, fontSize: '15px' }}>+₹{amt.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '14px 10px', textAlign: 'center' }}>
                              <span style={{ background: badge.bg, color: badge.color, padding: '4px 12px', borderRadius: '12px', fontWeight: 800, fontSize: '11.5px' }}>{badge.label}</span>
                            </td>
                            <td style={{ padding: '14px 10px', textAlign: 'center' }}>
                              {['confirmed', 'rejected'].includes((f.status || '').toLowerCase()) ? (
                                <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 700 }}>Processed</span>
                              ) : (
                                <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }}>
                                  {!f.reference_number && (
                                    <button onClick={() => handleSubmitFundUTR(f.id)} disabled={actionLoading} style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '8px', padding: '6px 10px', fontSize: '11.5px', fontWeight: 800, color: '#1D4ED8', cursor: 'pointer' }}>Submit UTR</button>
                                  )}
                                  <button onClick={() => handleReconcileFundRequest(f.id, 'confirm')} style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '8px', padding: '6px 12px', fontSize: '12px', fontWeight: 800, color: C.teal, cursor: 'pointer' }}>Confirm Receipt</button>
                                  <button onClick={() => handleReconcileFundRequest(f.id, 'reject')} style={{ background: '#FEE2E2', border: '1px solid #FCA5A5', borderRadius: '8px', padding: '6px 10px', fontSize: '11.5px', fontWeight: 800, color: '#B91C1C', cursor: 'pointer' }}>Reject</button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* 3. MODULE 3: COMMISSIONS FULL VIEW */}
          {activeFullViewModal === 'commissions' && (() => {
            const filtered = (Array.isArray(pendingCommissions) ? pendingCommissions : []).filter(c => {
              const matchesSearch = !modalSearchTerm || JSON.stringify(c).toLowerCase().includes(modalSearchTerm.toLowerCase());
              const matchesStatus = modalStatusFilter === 'all' || (c.status || '').toLowerCase().includes(modalStatusFilter.toLowerCase());
              return matchesSearch && matchesStatus;
            });
            return (
              <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '20px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                        <th style={{ padding: '12px 10px' }}>Commission ID</th>
                        <th style={{ padding: '12px 10px' }}>Beneficiary User</th>
                        <th style={{ padding: '12px 10px' }}>Role</th>
                        <th style={{ padding: '12px 10px' }}>Product / Lead Source</th>
                        <th style={{ padding: '12px 10px' }}>Date</th>
                        <th style={{ padding: '12px 10px', textAlign: 'right' }}>Commission (₹)</th>
                        <th style={{ padding: '12px 10px', textAlign: 'center' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr><td colSpan={7} style={{ textAlign: 'center', padding: '40px', color: C.textLight, fontWeight: 700 }}>No matching pending commissions found</td></tr>
                      ) : filtered.map(c => {
                        const userName = c.user_name || (c.first_name ? `${c.first_name} ${c.last_name || ''}` : c.partner_code || 'Partner');
                        const amt = parseFloat(c.credit || c.amount || 0);
                        return (
                          <tr key={c.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '14px 10px', fontWeight: 900, color: C.teal, fontFamily: 'monospace' }}>{c.id}</td>
                            <td style={{ padding: '14px 10px', fontWeight: 800 }}>{userName}</td>
                            <td style={{ padding: '14px 10px', color: C.textLight, fontWeight: 700 }}>{c.role || 'Partner'}</td>
                            <td style={{ padding: '14px 10px', color: C.text, fontWeight: 600 }}>{c.product_name || 'N/A'}{c.app_number ? ` (#${String(c.app_number).replace(/^#/, '')})` : ''}</td>
                            <td style={{ padding: '14px 10px', color: C.textLight, fontSize: '12px' }}>
                              {c.created_at ? new Date(c.created_at).toLocaleString('en-IN') : 'N/A'}
                            </td>
                            <td style={{ padding: '14px 10px', textAlign: 'right', fontWeight: 900, color: C.green, fontSize: '15px' }}>+₹{amt.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '14px 10px', textAlign: 'center' }}>
                              <button onClick={() => handleApproveCommission(c.id)} style={{ background: C.green, border: 'none', color: '#FFF', borderRadius: '8px', padding: '6px 14px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>Approve Commission</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* 4. MODULE 4: PARTNERS OVERVIEW FULL VIEW */}
          {activeFullViewModal === 'partners' && (() => {
            const filtered = (Array.isArray(partnersOverview) ? partnersOverview : []).filter(p => !modalSearchTerm || JSON.stringify(p).toLowerCase().includes(modalSearchTerm.toLowerCase()));
            return (
              <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '20px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                        <th style={{ padding: '12px 10px' }}>Partner Name</th>
                        <th style={{ padding: '12px 10px' }}>Account Status</th>
                        <th style={{ padding: '12px 10px', textAlign: 'right' }}>Wallet Balance</th>
                        <th style={{ padding: '12px 10px', textAlign: 'center' }}>Quick Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr><td colSpan={4} style={{ textAlign: 'center', padding: '40px', color: C.textLight, fontWeight: 700 }}>No partner balance records found</td></tr>
                      ) : filtered.map((p, idx) => {
                        const amt = parseFloat(p.balance || 0);
                        return (
                          <tr key={idx} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '14px 10px', fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: p.color || C.teal }} />
                              {p.name}
                            </td>
                            <td style={{ padding: '14px 10px' }}>
                              <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '3px 10px', borderRadius: '10px', fontWeight: 800, fontSize: '11px' }}>{p.status || 'Active'}</span>
                            </td>
                            <td style={{ padding: '14px 10px', textAlign: 'right', fontWeight: 900, color: C.text, fontSize: '16px' }}>₹{amt.toLocaleString('en-IN')}</td>
                            <td style={{ padding: '14px 10px', textAlign: 'center' }}>
                              <button onClick={() => { setAdjForm({ partner_id: p.partner_code || p.partner_id || p.id || p.name, amount: '', txn_type: 'credit', description: '' }); setManualAdjModal(true); setActiveFullViewModal(null); }} style={{ background: C.teal, color: '#FFF', border: 'none', borderRadius: '8px', padding: '6px 12px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>Adjust Balance</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* 5. MODULE 5: LEDGER AUDIT TRAIL FULL VIEW */}
          {activeFullViewModal === 'ledger' && (() => {
            const filtered = (Array.isArray(ledgerEntries) ? ledgerEntries : []).filter(l => {
              const matchesSearch = !modalSearchTerm || JSON.stringify(l).toLowerCase().includes(modalSearchTerm.toLowerCase());
              const isCredit = l.type === 'Credited' || parseFloat(l.credit || 0) > 0;
              const matchesStatus = modalStatusFilter === 'all' || (isCredit ? 'credited' : 'debited').includes(modalStatusFilter.toLowerCase());
              return matchesSearch && matchesStatus;
            });
            return (
              <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '20px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.textLight, textAlign: 'left', fontWeight: 800, textTransform: 'uppercase' }}>
                        <th style={{ padding: '12px 10px' }}>Txn ID</th>
                        <th style={{ padding: '12px 10px' }}>User / Account</th>
                        <th style={{ padding: '12px 10px' }}>Transaction Type</th>
                        <th style={{ padding: '12px 10px', textAlign: 'right' }}>Amount</th>
                        <th style={{ padding: '12px 10px' }}>Description / Remark</th>
                        <th style={{ padding: '12px 10px' }}>Date & Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.length === 0 ? (
                        <tr><td colSpan={6} style={{ textAlign: 'center', padding: '40px', color: C.textLight, fontWeight: 700 }}>No matching ledger entries found</td></tr>
                      ) : filtered.map(l => {
                        const creditNum = parseFloat(l.credit || 0);
                        const debitNum = parseFloat(l.debit || 0);
                        const amountNum = parseFloat(l.amount || 0);
                        const typeStr = (l.transaction_type || l.type || '').toLowerCase();
                        const isCredit = creditNum > 0 || typeStr.includes('credit') || typeStr.includes('release') || typeStr.includes('bonus');
                        const userName = l.user_name || (l.first_name ? `${l.first_name} ${l.last_name || ''}` : l.partner_code || 'User');
                        const amt = isCredit ? creditNum : (debitNum > 0 ? debitNum : (amountNum > 0 ? amountNum : creditNum));
                        const dateVal = l.created_at || l.requested_at || l.datetime || l.date_time || l.updated_at;
                        const formattedDate = dateVal ? new Date(dateVal).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : 'N/A';
                        return (
                          <tr key={l.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '14px 10px', fontWeight: 900, color: C.teal, fontFamily: 'monospace' }}>{l.id}</td>
                            <td style={{ padding: '14px 10px', fontWeight: 800 }}>{userName}</td>
                            <td style={{ padding: '14px 10px' }}>
                              <span style={{ background: isCredit ? '#dbeafe' : '#FEE2E2', color: isCredit ? '#1d4ed8' : '#B91C1C', padding: '4px 10px', borderRadius: '8px', fontWeight: 800, fontSize: '11.5px' }}>
                                {isCredit ? 'CREDITED' : 'DEBITED'}
                              </span>
                            </td>
                            <td style={{ padding: '14px 10px', textAlign: 'right', fontWeight: 900, color: isCredit ? C.green : C.red, fontSize: '15px' }}>
                              {isCredit ? '+' : '-'}₹{amt.toLocaleString('en-IN')}
                            </td>
                            <td style={{ padding: '14px 10px', color: C.text, fontSize: '12.5px' }}>{l.description || 'System Ledger Entry'}</td>
                            <td style={{ padding: '14px 10px', color: C.textLight, fontSize: '12px' }}>{formattedDate}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* 6. MODULE 6: RECONCILIATION FULL VIEW */}
          {activeFullViewModal === 'reconciliation' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}>
                <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '14px', padding: '16px' }}>
                  <span style={{ fontSize: '12px', color: C.textLight, fontWeight: 700 }}>Opening Balance</span>
                  <h3 style={{ fontSize: '20px', fontWeight: 900, margin: '4px 0 0 0', color: C.text }}>₹{(reconciliation?.opening_balance || 0).toLocaleString('en-IN')}</h3>
                </div>
                <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '14px', padding: '16px' }}>
                  <span style={{ fontSize: '12px', color: C.textLight, fontWeight: 700 }}>Total Credits</span>
                  <h3 style={{ fontSize: '20px', fontWeight: 900, margin: '4px 0 0 0', color: C.green }}>+₹{(reconciliation?.total_credits || 0).toLocaleString('en-IN')}</h3>
                </div>
                <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '14px', padding: '16px' }}>
                  <span style={{ fontSize: '12px', color: C.textLight, fontWeight: 700 }}>Total Debits</span>
                  <h3 style={{ fontSize: '20px', fontWeight: 900, margin: '4px 0 0 0', color: C.red }}>-₹{(reconciliation?.total_debits || 0).toLocaleString('en-IN')}</h3>
                </div>
                <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '14px', padding: '16px' }}>
                  <span style={{ fontSize: '12px', color: C.textLight, fontWeight: 700 }}>System Closing Balance</span>
                  <h3 style={{ fontSize: '20px', fontWeight: 900, margin: '4px 0 0 0', color: C.teal }}>₹{(reconciliation?.system_closing || 0).toLocaleString('en-IN')}</h3>
                </div>
              </div>

              <div style={{ background: isDark ? '#18181B' : '#FFF', border: `1px solid ${C.border}`, borderRadius: '16px', padding: '24px' }}>
                <h3 style={{ fontSize: '17px', fontWeight: 900, margin: '0 0 16px 0', color: C.text }}>Reconciliation Audit Check Log</h3>
                <div style={{ padding: '16px', background: isDark ? '#27272A' : '#F8FAFC', borderRadius: '12px', border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '15px', color: (reconciliation?.difference || 0) === 0 ? C.green : C.red, fontWeight: 900 }}>
                      {(reconciliation?.difference || 0) === 0 ? '✓ Live Reconciliation 100% Matched' : '⚠ Discrepancy Found in System Closing'}
                    </h4>
                    <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: C.textLight }}>
                      System Balance: ₹{(reconciliation?.system_closing || 0).toLocaleString('en-IN')} | Difference: ₹{(reconciliation?.difference || 0).toLocaleString('en-IN')} | Last Checked: {reconciliation?.last_reconciled || 'Just now'}
                    </p>
                  </div>
                  <button onClick={handleReconcileNow} style={{ background: C.teal, color: '#FFF', border: 'none', padding: '10px 18px', borderRadius: '10px', fontWeight: 800, fontSize: '13px', cursor: 'pointer' }}>Run Full Reconciliation Audit</button>
                </div>
              </div>
            </div>
          )}

        </div>
      )}

    </div>
  );
}
