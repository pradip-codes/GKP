import React, { useState, useEffect } from 'react';
import { kpiCardProps, kpiCardStyle } from '../../../utils/kpiCard';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../../contexts/ThemeContext';
import { 
  FaCoins, FaMoneyBillWave, FaClock, FaUsers, FaFileDownload, 
  FaFilter, FaSearch, FaChevronDown, FaChevronRight, FaEye, FaCheckCircle, 
  FaTimesCircle, FaHourglassHalf, FaPauseCircle, FaTrophy, FaBuilding, 
  FaSitemap, FaRedo, FaInfoCircle, FaEdit, FaCalendarAlt, 
  FaChartLine, FaUserTie, FaUserShield, FaPhoneAlt, FaClipboardList, FaCheck
} from 'react-icons/fa';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import api from '../../../services/api';
import { useAuthStore } from '../../../app/store/authStore';
import { canExportData } from '../../../utils/subAdminUtils';
import { isInsurance, maskInsuranceMobile } from '../../../utils/insuranceConfig';
import SuperAdminIncentiveHistory from '../../employee-management/SuperAdminIncentiveHistory';

function generateReleaseRef(id) {
  return `REL-${id || 'AUTO'}-${Date.now().toString(36).toUpperCase()}`;
}

const batchReference = () => `BATCH-${Date.now().toString(36).toUpperCase()}`;

export default function ManageEmployeeIncentives() {
  const { C } = useTheme();
  const user = useAuthStore((s) => s.user);
  const canExport = canExportData(user);

  // Responsive state
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Main Navigation Tabs
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('OVERVIEW'); // OVERVIEW, EMPLOYEES, PAYOUTS, RULES, PRODUCTS, REPORTS, AUDIT, HISTORICAL

  // State Management
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    kpi: {},
    trend: [],
    by_role: [],
    by_status: [],
    top_employees: [],
    by_product: [],
    recent_payouts: [],
    hierarchy: [],
    table: { data: [], pagination: { total: 0, page: 1, limit: 20, totalPages: 1 } }
  });

  // Collapsible Filters Modal & States
  const [showFiltersModal, setShowFiltersModal] = useState(false);
  const [datePreset, setDatePreset] = useState('THIS_MONTH');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [bankFilter, setBankFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [managerFilter] = useState('');
  const [tlFilter] = useState('');
  const [page, setPage] = useState(1);
  const [trendFreq, setTrendFreq] = useState('Daily');
  const [selectedTrendPoint, setSelectedTrendPoint] = useState(null);

  // Breakdown toggle state (By Role vs By Status)
  const [breakdownView, setBreakdownView] = useState('ROLE');

  // Modal State
  const [selectedIncentive, setSelectedIncentive] = useState(null);
  const [updateStatus, setUpdateStatus] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [holdReason, setHoldReason] = useState('');
  const [updating, setUpdating] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [selectedTransaction, setSelectedTransaction] = useState(null);

  // Incentive Calculation Breakdown ("WHY") Modal State
  const [showWhyModal, setShowWhyModal] = useState(false);
  const [whyData, setWhyData] = useState(null);

  // Per-employee incentive transaction breakdown (loaded from the backend)
  const [employeeBreakdown, setEmployeeBreakdown] = useState([]);
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [breakdownError, setBreakdownError] = useState('');

  const loadEmployeeBreakdown = async (emp) => {
    setWhyData({
      employee_uuid: emp.employee_uuid,
      employee_name: emp.full_name,
      emp_code: emp.emp_code
    });
    setEmployeeBreakdown([]);
    setBreakdownError('');
    setBreakdownLoading(true);
    setShowWhyModal(true);

    try {
      const res = await api.get(`/employees/incentives/employee/${emp.employee_uuid}/breakdown`);
      if (res.data?.success) {
        setEmployeeBreakdown(res.data.data || []);
      } else {
        setBreakdownError('Unable to load incentive transactions.');
      }
    } catch (err) {
      console.error('Failed to load employee incentive breakdown:', err);
      setBreakdownError(err.response?.data?.message || 'Failed to load incentive transactions.');
    } finally {
      setBreakdownLoading(false);
    }
  };

  // Real bonus rules with live target progress (created on the Employees page)
  const [bonusRules, setBonusRules] = useState([]);
  const [bonusRulesState, setBonusRulesState] = useState('loading'); // loading | ready | error

  useEffect(() => {
    api.get('/employees/bonus-rules/all')
      .then(res => { setBonusRules(Array.isArray(res.data?.data) ? res.data.data : []); setBonusRulesState('ready'); })
      .catch(() => setBonusRulesState('error'));
  }, []);

  // Payout Batch Selection State
  const [selectedIncentiveIds, setSelectedIncentiveIds] = useState([]);

  // Fetch Overview Data
  const fetchData = async () => {
    setLoading(true);
    try {
      let effectiveStatus = statusFilter || undefined;
      if (!statusFilter) {
        if (activeTab === 'RELEASED') {
          effectiveStatus = 'RELEASE';
        }
      }

      const params = {
        page,
        limit: 20,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        role: roleFilter || undefined,
        product_id: productFilter || undefined,
        bank_id: bankFilter || undefined,
        status: effectiveStatus,
        manager_id: managerFilter || undefined,
        team_leader_id: tlFilter || undefined,
        search: search || undefined,
        trend_freq: trendFreq.toLowerCase()
      };
      const res = await api.get('/employees/incentives/overview', { params });
      if (res.data?.success) {
        setData(res.data);
      }
    } catch (err) {
      console.error('Failed to load employee incentives data:', err);
    } finally {
      setLoading(false);
    }
  };

  // Counted apart: it takes long, and must not hold back the page
  const targetMonth = String(endDate || startDate || new Date().toLocaleDateString('en-CA')).slice(0, 7);
  const [atTarget, setAtTarget] = useState({}); // { month, count } or { month, failed }
  useEffect(() => {
    let current = true;
    api.get('/employees/incentives/at-target', { params: { month: targetMonth } })
      .then(res => { if (current) setAtTarget({ month: targetMonth, count: res.data.data.employees_at_target }); })
      .catch(() => { if (current) setAtTarget({ month: targetMonth, failed: true }); });
    return () => { current = false; };
  }, [targetMonth]);

  // Dynamic Options for Filters
  const [productsList, setProductsList] = useState([]);
  const [banksList, setBanksList] = useState([]);

  useEffect(() => {
    const fetchOptions = async () => {
      try {
        const [prodRes, bankRes] = await Promise.allSettled([
          api.get('/products'),
          api.get('/banks/active')
        ]);
        if (prodRes.status === 'fulfilled' && prodRes.value.data?.data) {
          setProductsList(prodRes.value.data.data);
        }
        if (bankRes.status === 'fulfilled' && bankRes.value.data?.data) {
          setBanksList(bankRes.value.data.data);
        }
      } catch (e) {
        console.error(e);
      }
    };
    fetchOptions();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
    }, 0);
    return () => clearTimeout(timer);
  }, [activeTab]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchData();
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, datePreset, startDate, endDate, roleFilter, productFilter, bankFilter, statusFilter, managerFilter, tlFilter, page, search, trendFreq]);

  const handleDatePresetChange = (preset) => {
    setDatePreset(preset);
    const today = new Date();
    if (preset === 'TODAY') {
      const dateStr = today.toISOString().split('T')[0];
      setStartDate(dateStr);
      setEndDate(dateStr);
    } else if (preset === 'LAST_7') {
      const past = new Date(today);
      past.setDate(past.getDate() - 7);
      setStartDate(past.toISOString().split('T')[0]);
      setEndDate(today.toISOString().split('T')[0]);
    } else if (preset === 'LAST_30') {
      const past = new Date(today);
      past.setDate(past.getDate() - 30);
      setStartDate(past.toISOString().split('T')[0]);
      setEndDate(today.toISOString().split('T')[0]);
    } else if (preset === 'THIS_MONTH') {
      const firstDay = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split('T')[0];
      setStartDate(firstDay);
      setEndDate(today.toISOString().split('T')[0]);
    } else {
      setStartDate('');
      setEndDate('');
    }
  };

  // Status Change Handler
  const handleStatusUpdate = async (e) => {
    e.preventDefault();
    if (!selectedIncentive || !updateStatus) return;
    setUpdating(true);
    try {
      const res = await api.post(`/employees/incentives/${selectedIncentive.incentive_id}/update-status`, {
        status: updateStatus,
        payment_reference: paymentRef,
        hold_reason: holdReason
      });
      if (res.data?.success) {
        alert(res.data.message || `Incentive status updated to ${updateStatus}`);
        setSelectedIncentive(null);
        fetchData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update status');
    } finally {
      setUpdating(false);
    }
  };

  const handleQuickRelease = async (row) => {
    const isAlreadyPaid = ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes((row.status || '').toUpperCase());
    if (isAlreadyPaid) {
      alert('This incentive has already been released to the employee.');
      return;
    }
    if (!window.confirm(`Release ${formatINR(row.incentive_earned)} to ${row.employee_name} (${row.emp_code})? The money goes to the employee's wallet, or to the salary for salary-paid months, and cannot be taken back here.`)) return;
    try {
      const refNo = generateReleaseRef(row.incentive_id);
      const res = await api.post(`/employees/incentives/${row.incentive_id}/update-status`, {
        status: 'RELEASE',
        payment_reference: refNo,
        payment_method: 'WALLET'
      });
      if (res.data?.success) {
        alert(`${row.employee_name}: ${res.data.message} (${formatINR(row.incentive_earned)}). Reference: ${refNo}`);
        fetchData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to release incentive');
    }
  };

  const handleQuickHold = async (row) => {
    const reason = window.prompt(`Enter Hold Reason for ${row.employee_name} (${row.emp_code}):`, row.hold_reason || 'App file generated pending / Target audit');
    if (reason === null) return;
    try {
      const res = await api.post(`/employees/incentives/${row.incentive_id}/update-status`, {
        status: 'HOLD',
        hold_reason: reason
      });
      if (res.data?.success) {
        alert(`Incentive placed on HOLD for ${row.employee_name}.`);
        fetchData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to hold incentive');
    }
  };



  const handleBulkRelease = async (ids) => {
    if (ids.length === 0) {
      alert('Please select at least one incentive transaction to release.');
      return;
    }
    if (!window.confirm(`Release ${ids.length} incentive(s)? The money goes to each employee's wallet, or to the salary for salary-paid months, and cannot be taken back here.`)) return;
    try {
      const refNo = batchReference();
      const res = await api.post('/employees/incentives/bulk-update-status', {
        incentive_ids: ids,
        status: 'RELEASE',
        payment_reference: refNo,
        payment_method: 'WALLET'
      });
      if (res.data?.success) {
        alert(`SUCCESS: ${res.data.message}`);
        setSelectedIncentiveIds([]);
        fetchData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to bulk release payouts');
    }
  };

  // Helper formatting
  const formatINR = (amt) => {
    const val = parseFloat(amt || 0);
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);
  };

  // An application-linked incentive is eligible only when the application is APPROVED
  // and its app file has been generated. Standalone incentives are always eligible.
  const isApprovedApplication = (row) =>
    String(row?.application_status || '').trim().toUpperCase() === 'APPROVED' &&
    String(row?.app_file_generated || '').trim().toLowerCase() === 'yes';

  const isIncentiveEligible = (row) =>
    !row.application_id || isApprovedApplication(row);

  // Only Pending rows on this page can be released together. On Hold needs its own Release.
  const selectableIncentiveIds = (Array.isArray(data?.table?.data) ? data.table.data : [])
    .filter(r => String(r.status || '').toUpperCase() === 'PENDING' && isIncentiveEligible(r)).map(r => r.incentive_id);
  const chosenIncentiveIds = selectableIncentiveIds.filter(id => selectedIncentiveIds.includes(id));

  const renderStatusBadge = (statusStr) => {
    const s = (statusStr || '').toUpperCase().trim();
    if (s === 'RELEASE' || s === 'RELEASED' || s === 'PAID' || s === 'COMPLETED') return <span style={{ padding: '4px 10px', borderRadius: '12px', background: '#3b82f615', color: '#3b82f6', border: '1px solid #3b82f630', fontWeight: 800, fontSize: '11px' }}>RELEASE</span>;
    if (s === 'PENDING') return <span style={{ padding: '4px 10px', borderRadius: '12px', background: '#F59E0B15', color: '#F59E0B', border: '1px solid #F59E0B30', fontWeight: 800, fontSize: '11px' }}>PENDING</span>;
    if (s === 'HOLD' || s === 'ON_HOLD' || s === 'HELD' || s.includes('HELD')) return <span style={{ padding: '4px 10px', borderRadius: '12px', background: '#8B5CF615', color: '#8B5CF6', border: '1px solid #8B5CF630', fontWeight: 800, fontSize: '11px' }}>HOLD</span>;
    if (s === 'REJECTED' || s === 'CANCELLED') return <span style={{ padding: '4px 10px', borderRadius: '12px', background: '#EF444415', color: '#EF4444', border: '1px solid #EF444430', fontWeight: 800, fontSize: '11px' }}>REJECTED</span>;
    return <span style={{ padding: '4px 10px', borderRadius: '12px', background: C.bgSecondary, color: C.textMid, fontWeight: 800, fontSize: '11px' }}>{s}</span>;
  };

  const kpi = data.kpi || {};
  const totalEarned = parseFloat(kpi.total_earned || 0);
  const totalPaid = parseFloat(kpi.total_paid || 0);
  const pendingPayouts = parseFloat(kpi.pending_payouts || 0);
  const activeEarners = parseInt(kpi.employees_earned || 0);
  const _avgPerEmp = parseFloat(kpi.avg_incentive_per_employee || 0);

  const handleExportAuditCSV = () => {
    const tableRows = data?.table?.data;
    const auditList = (Array.isArray(tableRows) ? tableRows : []).filter(isIncentiveEligible);
    if (!auditList.length) {
      alert('No records available to export.');
      return;
    }
    const headers = ['Incentive ID', 'Employee Name', 'Employee Code', 'Role', 'Product', 'App ID', 'Customer Name', 'Customer Mobile', 'Earned', 'Paid', 'Status', 'Payment Ref'];
    const rows = auditList.map(r => [
      r.incentive_id,
      `"${r.employee_name || ''}"`,
      `"${r.emp_code || ''}"`,
      `"${r.role || ''}"`,
      `"${r.product_name || ''}"`,
      `"${r.app_number || ''}"`,
      `"${r.customer_name || ''}"`,
      `"${isInsurance(r) ? maskInsuranceMobile(r.customer_mobile) : (r.customer_mobile || '')}"`,
      r.incentive_earned || 0,
      r.incentive_paid || 0,
      r.status || '',
      `"${r.payment_reference || ''}"`
    ]);
    const csvContent = [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Employee_Incentive_Audit_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Open a tab with the matching status, so a KPI card shows the records behind it
  const openKpi = (tab, status) => {
    setStatusFilter(status);
    setPage(1);
    setActiveTab(tab);
  };

  const navTabs = [
    { id: 'OVERVIEW', label: 'Financial Overview', icon: FaChartLine },
    { id: 'TARGETS', label: 'Targets & Progress', icon: FaTrophy },
    { id: 'RULES', label: 'Incentive Rules & Overrides', icon: FaClipboardList },
    { id: 'EMPLOYEES', label: 'Employee Earnings & "WHY"', icon: FaUsers },
    { id: 'PAYOUTS', label: 'Payout Management & Releases', icon: FaMoneyBillWave },
    { id: 'RELEASED', label: 'Released Incentives', icon: FaCheckCircle },
    { id: 'AUDIT', label: 'Historical Audit', icon: FaUserShield },
    { id: 'HISTORICAL', label: 'Monthly Audit Archive', icon: FaCalendarAlt }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', fontFamily: "'Inter', sans-serif" }}>

      {/* ── SEPARATION OF CONCERNS BANNER ── */}
      <div style={{
        background: 'linear-gradient(135deg, #1E1B4B 0%, #312E81 100%)',
        borderRadius: '16px',
        padding: '14px 20px',
        color: '#FFFFFF',
        display: 'flex',
        justify: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px',
        boxShadow: '0 4px 15px rgba(49, 46, 129, 0.25)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ background: 'rgba(255,255,255,0.15)', padding: '10px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <FaUserTie size={22} color="#A5B4FC" />
          </div>
          <div>
            <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 900, letterSpacing: '-0.2px' }}>
              Employee Incentives
            </h4>
          </div>
        </div>
      </div>
      {/* ── TOP HEADER ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: '22px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <FaCoins color={C.teal} size={24} /> Employee Incentive Management
          </h1>
        </div>

        {/* Dynamic Action Buttons */}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => navigate('/super-admin/employees')}
            style={{ padding: '8px 14px', borderRadius: '10px', border: 'none', background: C.teal, color: '#fff', fontSize: '12.5px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            + New Incentive Rule
          </button>
          <button
            onClick={fetchData}
            style={{ padding: '8px 14px', borderRadius: '10px', border: `1px solid ${C.border}`, background: C.card, color: C.text, fontSize: '12.5px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <FaRedo size={12} color={C.teal} /> Refresh
          </button>
        </div>
      </div>

      {/* ── 2. NEW MAIN NAVIGATION BAR ── */}
      <div style={{
        display: 'flex', gap: '6px', overflowX: 'auto', padding: '6px',
        background: C.card, borderRadius: '14px', border: `1px solid ${C.border}`,
        boxShadow: '0 2px 10px rgba(0,0,0,0.02)'
      }}>
        {navTabs.map(t => {
          const IconComp = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => openKpi(t.id, '')}
              style={{
                padding: '9px 16px', borderRadius: '10px', border: 'none',
                background: isActive ? C.teal : 'transparent',
                color: isActive ? '#ffffff' : C.textMid,
                fontWeight: isActive ? 900 : 700,
                fontSize: '14.5px', cursor: 'pointer', transition: 'all 0.2s ease', whiteSpace: 'nowrap',
                display: 'flex', alignItems: 'center', gap: '8px'
              }}
            >
              <IconComp size={14} color={isActive ? '#ffffff' : C.teal} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ── 4. COLLAPSED SEARCH & FILTER HEADER ── */}
      {activeTab !== 'HISTORICAL' && (
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px',
          background: C.card, padding: '14px 18px', borderRadius: '14px', border: `1px solid ${C.border}`
        }}>
          {/* Search Box */}
          <div style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
            <FaSearch style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: C.textMid }} size={13} />
            <input
              type="text"
              placeholder="Search by product ID, employee name, transaction ID, application or customer..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              style={{
                width: '100%', padding: '9px 12px 9px 34px', borderRadius: '10px',
                border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text,
                fontSize: '12.5px', fontWeight: 600, outline: 'none'
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {/* Quick Date Presets */}
            <select
              value={datePreset}
              onChange={(e) => handleDatePresetChange(e.target.value)}
              style={{ padding: '9px 14px', borderRadius: '10px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12.5px', fontWeight: 800, cursor: 'pointer' }}
            >
              <option value="THIS_MONTH">This Month</option>
              <option value="TODAY">Today</option>
              <option value="LAST_7">Last 7 Days</option>
              <option value="LAST_30">Last 30 Days</option>
              <option value="ALL">All Time</option>
            </select>
            <span title="An incentive paid through salary has a month, not a day. It is included when its salary month is inside, or partly inside, the chosen dates." style={{ fontSize: '11px', color: C.textMid }}>
              Salary-paid incentives: by salary month
            </span>

            {/* Filter Toggle Button */}
            <button
              onClick={() => setShowFiltersModal(!showFiltersModal)}
              style={{
                padding: '9px 16px', borderRadius: '10px', border: `1px solid ${showFiltersModal ? C.teal : C.border}`,
                background: showFiltersModal ? `${C.teal}15` : C.bgSecondary,
                color: showFiltersModal ? C.teal : C.text, fontSize: '12.5px', fontWeight: 800,
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
              }}
            >
              <FaFilter size={12} color={C.teal} /> Filters <FaChevronDown size={10} />
            </button>
          </div>
        </div>
      )}

      {/* Filter Dropdown Popover */}
      {showFiltersModal && (
        <div style={{
          background: C.card, padding: '20px', borderRadius: '16px', border: `1px solid ${C.teal}`,
          boxShadow: '0 8px 30px rgba(0,0,0,0.1)', display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(4, 1fr)', gap: '14px'
        }}>
          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, display: 'block', marginBottom: '4px' }}>ROLE</label>
            <select
              value={roleFilter}
              onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
              style={{ width: '100%', padding: '8px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12px', fontWeight: 700 }}
            >
              <option value="">All Roles</option>
              <option value="TC">Telecaller (TC)</option>
              <option value="TL">Team Leader (TL)</option>
              <option value="Manager">Manager</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, display: 'block', marginBottom: '4px' }}>PRODUCT</label>
            <select
              value={productFilter}
              onChange={(e) => { setProductFilter(e.target.value); setPage(1); }}
              style={{ width: '100%', padding: '8px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12px', fontWeight: 700 }}
            >
              <option value="">All Products</option>
              {productsList.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, display: 'block', marginBottom: '4px' }}>BANK</label>
            <select
              value={bankFilter}
              onChange={(e) => { setBankFilter(e.target.value); setPage(1); }}
              style={{ width: '100%', padding: '8px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12px', fontWeight: 700 }}
            >
              <option value="">All Banks</option>
              {banksList.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, display: 'block', marginBottom: '4px' }}>STATUS</label>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              style={{ width: '100%', padding: '8px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12px', fontWeight: 700 }}
            >
              <option value="">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="HOLD">Hold</option>
              <option value="RELEASE">Released</option>
            </select>
          </div>

          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
            <button
              onClick={() => { setRoleFilter(''); setProductFilter(''); setBankFilter(''); setStatusFilter(''); setSearch(''); setShowFiltersModal(false); }}
              style={{ padding: '6px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
            >
              Reset Filters
            </button>
            <button
              onClick={() => setShowFiltersModal(false)}
              style={{ padding: '6px 18px', borderRadius: '8px', border: 'none', background: C.teal, color: '#fff', fontSize: '12px', fontWeight: 900, cursor: 'pointer' }}
            >
              Apply
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ padding: '60px', textAlign: 'center', color: C.textMid, background: C.card, borderRadius: '20px', border: `1px solid ${C.border}` }}>
          Loading employee incentive overview...
        </div>
      ) : (
        <>
          {/* ── TAB 1: OVERVIEW ── */}
          {activeTab === 'OVERVIEW' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>

              {/* 8 Financial Control KPI Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '14px' }}>
                {/* 1. Total Incentive Earned */}
                <div {...kpiCardProps(false, () => openKpi('EMPLOYEES', ''))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', ...kpiCardStyle(false, C.teal) }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase' }}>Total Incentive Earned</span>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: C.text }}>{formatINR(totalEarned)}</div>
                  <span style={{ fontSize: '11px', color: '#3b82f6', fontWeight: 800 }}>Selected period</span>
                </div>

                {/* 2. Pending Incentive */}
                <div {...kpiCardProps(false, () => openKpi('PAYOUTS', 'PENDING'))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', ...kpiCardStyle(false, C.teal) }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase' }}>Pending Incentive</span>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#F59E0B' }}>{formatINR(pendingPayouts)}</div>
                  <span style={{ fontSize: '11px', color: '#F59E0B', fontWeight: 700 }}>Awaiting release</span>
                </div>

                {/* 3. Approved / Payable */}
                <div {...kpiCardProps(false, () => openKpi('PAYOUTS', 'HOLD'))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', ...kpiCardStyle(false, C.teal) }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase' }}>On Hold</span>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: C.teal }}>{formatINR(kpi.on_hold)}</div>
                  <span style={{ fontSize: '11px', color: C.teal, fontWeight: 700 }}>Held until cleared</span>
                </div>

                {/* 4. Paid This Month */}
                <div {...kpiCardProps(false, () => openKpi('RELEASED', ''))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', ...kpiCardStyle(false, C.teal) }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase' }}>Released</span>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#3b82f6' }}>{formatINR(totalPaid)}</div>
                  <span style={{ fontSize: '11px', color: '#3b82f6', fontWeight: 800 }}>✓ Released payouts</span>
                </div>

                {/* 5. Employees Earning */}
                <div {...kpiCardProps(false, () => openKpi('EMPLOYEES', ''))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', ...kpiCardStyle(false, C.teal) }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase' }}>Employees Earning</span>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: C.text }}>{activeEarners} Staff</div>
                  <span style={{ fontSize: '11px', color: C.textMid, fontWeight: 700 }}>Qualified team members</span>
                </div>

                {/* 6. Employees At Target */}
                <div {...kpiCardProps(false, () => openKpi('TARGETS', ''))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', ...kpiCardStyle(false, C.teal) }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase' }}>Employees At Target</span>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#8B5CF6' }}>{atTarget.month !== targetMonth ? 'Counting…' : atTarget.failed ? 'Not available' : `${atTarget.count} Staff`}</div>
                  <span style={{ fontSize: '11px', color: '#8B5CF6', fontWeight: 800 }}>🎯 Target achieved (100%)</span>
                </div>

                {/* 7. Pending Payouts */}
                <div {...kpiCardProps(false, () => openKpi('PAYOUTS', 'PENDING'))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', ...kpiCardStyle(false, C.teal) }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase' }}>Pending Payout Requests</span>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: '#EF4444' }}>{(data.by_status || []).filter(s => s.status === 'PENDING').reduce((n, s) => n + parseInt(s.count || 0), 0)} Requests</div>
                  <span style={{ fontSize: '11px', color: '#EF4444', fontWeight: 700 }}>Action required</span>
                </div>

                {/* 8. Active Rules */}
                <div {...kpiCardProps(false, () => openKpi('RULES', ''))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '4px', ...kpiCardStyle(false, C.teal) }}>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textMid, textTransform: 'uppercase' }}>Active Rules & Overrides</span>
                  <div style={{ fontSize: '20px', fontWeight: 900, color: C.teal }}>{bonusRules.filter(r => String(r.status).toUpperCase() === 'ACTIVE').length} Active</div>
                  <span style={{ fontSize: '11px', color: C.teal, fontWeight: 700 }}>Employee bonus rules</span>
                </div>
              </div>

              {/* Recent Employee Incentive Applications */}
              <div style={{
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: '18px',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px'
              }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px'
                }}>
                  <div>
                    <h3 style={{ fontSize: '15px', fontWeight: 900, color: C.text, margin: 0 }}>
                      Employee Incentive Applications
                    </h3>
                  </div>

                  <button
                    onClick={() => setActiveTab('AUDIT')}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: C.teal,
                      fontSize: '13px',
                      fontWeight: 900,
                      cursor: 'pointer'
                    }}
                  >
                    View All Applications →
                  </button>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table style={{
                    width: '100%',
                    minWidth: '950px',
                    borderCollapse: 'collapse',
                    fontSize: '12px',
                    textAlign: 'left'
                  }}>
                    <thead>
                      <tr style={{
                        color: C.textMid,
                        borderBottom: `1px solid ${C.border}`
                      }}>
                        {[
                          'Incentive ID',
                          'Employee',
                          'Role',
                          'Application & Lead',
                          'Product',
                          'Earned Amount',
                          'Status',
                          'Actions'
                        ].map(header => (
                          <th key={header} style={{ padding: '10px 8px', fontWeight: 800 }}>
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>

                    <tbody>
                      {(data.table?.data || []).slice(0, 5).map((row, index) => {
                        const status = (row.status || 'PENDING').toUpperCase();
                        const released = ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes(status);
                        const held = ['HOLD', 'ON_HOLD', 'HELD'].some(value => status.includes(value));
                        const incentiveId = row.app_number || row.application_number || '—';

                        return (
                          <tr key={incentiveId || index} style={{
                            borderBottom: `1px solid ${C.border}`
                          }}>
                            <td style={{ padding: '11px 8px', color: C.text, fontWeight: 800 }}>
                              {incentiveId || '—'}
                            </td>

                            <td style={{ padding: '11px 8px', color: C.text }}>
                              <div style={{ fontWeight: 800 }}>{row.employee_name || '—'}</div>
                              <div style={{ fontSize: '10px', color: C.textMid }}>
                                {row.emp_code || ''}
                              </div>
                            </td>

                            <td style={{ padding: '11px 8px', color: C.textMid }}>
                              {row.role || '—'}
                            </td>

                            <td style={{ padding: '11px 8px', color: C.text }}>
                              <div>{row.app_number || '—'}</div>
                              <div style={{ fontSize: '10px', color: C.textMid }}>
                                {row.customer_name || '—'}
                              </div>
                            </td>

                            <td style={{ padding: '11px 8px', color: C.text }}>
                              {row.product_name || '—'}
                            </td>

                            <td style={{ padding: '11px 8px', color: C.teal, fontWeight: 900 }}>
                              {formatINR(row.incentive_earned || row.amount || 0)}
                            </td>

                            <td style={{ padding: '11px 8px' }}>
                              {renderStatusBadge(row.status)}
                              {held && row.hold_reason && (
                                <div style={{
                                  color: '#F59E0B',
                                  fontSize: '10px',
                                  marginTop: '4px',
                                  maxWidth: '150px'
                                }}>
                                  {row.hold_reason}
                                </div>
                              )}
                            </td>

                            <td style={{ padding: '11px 8px' }}>
                              <div style={{ display: 'flex', gap: '5px' }}>
                                <button
                                  onClick={() => {
                                    setSelectedIncentive(row);
                                    setUpdateStatus(row.status || 'PENDING');
                                    setPaymentRef(row.payment_reference || '');
                                    setHoldReason(row.hold_reason || '');
                                  }}
                                  title="View details"
                                  style={{
                                    padding: '5px 8px',
                                    borderRadius: '6px',
                                    border: `1px solid ${C.border}`,
                                    background: C.bgSecondary,
                                    color: C.text,
                                    cursor: 'pointer'
                                  }}
                                >
                                  <FaEye size={11} />
                                </button>

                                {!released && (
                                  <>
                                    {!held && (
                                      <button
                                        onClick={() => handleQuickHold(row)}
                                        style={{
                                          padding: '5px 8px',
                                          borderRadius: '6px',
                                          border: '1px solid #8B5CF6',
                                          background: '#8B5CF615',
                                          color: '#8B5CF6',
                                          fontSize: '10px',
                                          fontWeight: 800,
                                          cursor: 'pointer'
                                        }}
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
                      })}

                      {(!data.table?.data || data.table.data.length === 0) && (
                        <tr>
                          <td colSpan={8} style={{
                            padding: '25px',
                            textAlign: 'center',
                            color: C.textMid
                          }}>
                            No incentive applications found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  borderTop: `1px solid ${C.border}`,
                  paddingTop: '12px'
                }}>
                  <button
                    onClick={() => setActiveTab('AUDIT')}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: C.teal,
                      fontSize: '12px',
                      fontWeight: 900,
                      cursor: 'pointer'
                    }}
                  >
                    View All Applications →
                  </button>
                </div>
              </div>

              {/* Grid Section: Trend Chart & Performance Breakdown */}
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1.5fr 1fr', gap: '16px' }}>
                {/* 5. Incentive Trend Line Chart */}
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '18px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <h3 style={{ fontSize: '15px', fontWeight: 900, color: C.text, margin: 0 }}>Incentive Trend</h3>
                    </div>
                    <div style={{ display: 'flex', gap: '4px', background: C.bgSecondary, padding: '3px', borderRadius: '8px' }}>
                      {['Daily', 'Weekly', 'Monthly'].map(f => (
                        <button key={f} onClick={() => { setTrendFreq(f); setSelectedTrendPoint(null); }} style={{ padding: '4px 10px', borderRadius: '6px', border: 'none', background: trendFreq === f ? C.teal : 'transparent', color: trendFreq === f ? '#fff' : C.textMid, fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>{f}</button>
                      ))}
                    </div>
                  </div>

                  {/* Clicked / Active Date Info Box */}
                  {selectedTrendPoint && (
                    <div style={{
                      background: `${C.teal}10`, border: `1px solid ${C.teal}40`, borderRadius: '12px',
                      padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      fontSize: '12px', flexWrap: 'wrap', gap: '8px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontWeight: 900, color: C.teal, background: C.card, padding: '4px 10px', borderRadius: '8px', border: `1px solid ${C.border}` }}>
                          📅 {trendFreq} Period: {selectedTrendPoint.display_date} ({selectedTrendPoint.date || 'Active'})
                        </span>
                        <span style={{ fontWeight: 800, color: C.text }}>
                          📊 Payouts: <strong style={{ color: C.teal }}>{selectedTrendPoint.count || 0}</strong>
                        </span>
                        {selectedTrendPoint.released_count > 0 && (
                          <span style={{ fontWeight: 800, color: '#3b82f6' }}>
                            ✅ Released: <strong>{selectedTrendPoint.released_count}</strong>
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontWeight: 800 }}>
                        <span style={{ color: C.teal }}>Earned: {formatINR(selectedTrendPoint.earned)}</span>
                        <span style={{ color: '#3b82f6' }}>Released: {formatINR(selectedTrendPoint.paid)}</span>
                        <button
                          onClick={() => setSelectedTrendPoint(null)}
                          style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.textMid, padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                        >
                          ✕ Clear
                        </button>
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '16px', fontSize: '12px', fontWeight: 800 }}>
                    <span style={{ color: C.teal }}>━━ Total Earned</span>
                    <span style={{ color: '#3b82f6' }}>━━ Released</span>
                  </div>

                  {/* Line Chart Component */}
                  <div style={{ width: '100%', height: '180px', marginTop: '6px' }}>
                    {data.trend && data.trend.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={data.trend.map(t => {
                            let displayDate = t.display_date;
                            if (!displayDate && t.date) {
                              const parts = t.date.split('-');
                              if (parts.length === 3) {
                                displayDate = `${parts[2]}-${parts[1]}`;
                              } else {
                                displayDate = t.date;
                              }
                            }
                            return {
                              ...t,
                              display_date: displayDate || 'N/A',
                              count: parseInt(t.count || t.released_count || 0),
                              released_count: parseInt(t.released_count || 0),
                              earned: parseFloat(t.earned || 0),
                              paid: parseFloat(t.paid || 0)
                            };
                          })}
                          onClick={(chartState) => {
                            if (chartState && chartState.activePayload && chartState.activePayload[0]) {
                              setSelectedTrendPoint(chartState.activePayload[0].payload);
                            }
                          }}
                          margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={C.border} opacity={0.5} />
                          <XAxis 
                            dataKey="display_date" 
                            stroke={C.textMid} 
                            fontSize={11} 
                            fontWeight={700}
                            tickLine={false}
                          />
                          <YAxis 
                            stroke={C.textMid} 
                            fontSize={11} 
                            fontWeight={700}
                            tickLine={false}
                            tickFormatter={(v) => v >= 1000 ? `₹${(v/1000).toFixed(0)}k` : `₹${v}`}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                const pt = payload[0].payload;
                                return (
                                  <div style={{ background: C.card, border: `1px solid ${C.teal}`, padding: '10px 14px', borderRadius: '10px', boxShadow: '0 4px 20px rgba(0,0,0,0.15)', fontSize: '12px' }}>
                                    <div style={{ fontWeight: 900, color: C.teal, marginBottom: '4px' }}>📅 Date: {pt.display_date}</div>
                                    <div style={{ fontWeight: 800, color: C.text }}>📊 Count: {pt.count || 0} Payouts</div>
                                    {pt.released_count > 0 && <div style={{ fontWeight: 800, color: '#3b82f6' }}>✅ Released Count: {pt.released_count}</div>}
                                    <div style={{ fontWeight: 800, color: C.teal }}>Earned: {formatINR(pt.earned)}</div>
                                    <div style={{ fontWeight: 800, color: '#3b82f6' }}>Released: {formatINR(pt.paid)}</div>
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="earned"
                            stroke={C.teal}
                            strokeWidth={3}
                            dot={{ r: 5, fill: C.teal, strokeWidth: 2, stroke: '#fff', cursor: 'pointer' }}
                            activeDot={{ r: 8, fill: C.teal, cursor: 'pointer' }}
                          />
                          <Line
                            type="monotone"
                            dataKey="paid"
                            stroke="#3b82f6"
                            strokeWidth={3}
                            dot={{ r: 5, fill: '#3b82f6', strokeWidth: 2, stroke: '#fff', cursor: 'pointer' }}
                            activeDot={{ r: 8, fill: '#3b82f6', cursor: 'pointer' }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: C.textMid, fontSize: '12px' }}>
                        No trend data available
                      </div>
                    )}
                  </div>
                </div>

                {/* 6. Combined Performance Breakdown (By Role / By Status) */}
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '18px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ fontSize: '15px', fontWeight: 900, color: C.text, margin: 0 }}>Performance Breakdown</h3>
                    <div style={{ display: 'flex', gap: '4px', background: C.bgSecondary, padding: '3px', borderRadius: '8px' }}>
                      <button onClick={() => setBreakdownView('ROLE')} style={{ padding: '3px 8px', borderRadius: '6px', border: 'none', background: breakdownView === 'ROLE' ? C.teal : 'transparent', color: breakdownView === 'ROLE' ? '#fff' : C.textMid, fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>By Role</button>
                      <button onClick={() => setBreakdownView('STATUS')} style={{ padding: '3px 8px', borderRadius: '6px', border: 'none', background: breakdownView === 'STATUS' ? C.teal : 'transparent', color: breakdownView === 'STATUS' ? '#fff' : C.textMid, fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>By Status</button>
                    </div>
                  </div>

                  {breakdownView === 'ROLE' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {(data.by_role || []).map((r, idx) => (
                        <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 800 }}>
                            <span style={{ color: C.text }}>{r.role}</span>
                            <span style={{ color: C.teal }}>{formatINR(r.earned)}</span>
                          </div>
                          <div style={{ height: '6px', background: C.bgSecondary, borderRadius: '4px', overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${Math.min(100, (parseFloat(r.earned || 0) / (totalEarned || 1)) * 100)}%`, background: C.teal, borderRadius: '4px' }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {(data.by_status || []).map((s, idx) => (
                        <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', padding: '6px 10px', background: C.bgSecondary, borderRadius: '8px' }}>
                          <span style={{ fontWeight: 800, color: C.text }}>{s.status}</span>
                          <span style={{ fontWeight: 900, color: C.teal }}>{formatINR(s.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Row: Top Performing Employees (Released Only) & Recent Activity */}
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1.2fr 1fr', gap: '16px' }}>
                {/* 7. Top Performing Employees */}
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '18px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <h3 style={{ fontSize: '15px', fontWeight: 900, color: C.text, margin: 0 }}>Top Performing Employees</h3>
                      <span style={{ fontSize: '11px', color: '#3b82f6', fontWeight: 800 }}>Released Accounts & Count</span>
                    </div>
                    <button onClick={() => setActiveTab('EMPLOYEES')} style={{ background: 'none', border: 'none', color: C.teal, fontWeight: 900, fontSize: '12px', cursor: 'pointer' }}>View All →</button>
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ color: C.textMid, fontWeight: 800, borderBottom: `1px solid ${C.border}` }}>
                        <th style={{ padding: '6px' }}>#</th>
                        <th style={{ padding: '6px' }}>Employee Name</th>
                        <th style={{ padding: '6px' }}>Role</th>
                        <th style={{ padding: '6px', textAlign: 'center' }}>Released Count</th>
                        <th style={{ padding: '6px', textAlign: 'right' }}>Released Payout</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const releasedOnly = (Array.isArray(data.top_employees) ? data.top_employees : []).filter(emp => 
                          parseInt(emp.released_count || 0) > 0 || parseFloat(emp.paid || 0) > 0
                        );
                        const displayList = releasedOnly.length > 0 ? releasedOnly : (data.top_employees || []);
                        if (!displayList || displayList.length === 0) {
                          return (
                            <tr>
                              <td colSpan={5} style={{ padding: '16px', textAlign: 'center', color: C.textMid }}>
                                No released employee accounts found.
                              </td>
                            </tr>
                          );
                        }
                        return displayList.slice(0, 5).map((emp, idx) => (
                          <tr key={idx} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '8px 6px', fontWeight: 900, color: C.teal }}>#{idx + 1}</td>
                            <td style={{ padding: '8px 6px' }}>
                              <span style={{ fontWeight: 800, color: C.text, display: 'block' }}>{emp.full_name}</span>
                              <span style={{ fontSize: '10.5px', color: C.textMid }}>{emp.emp_code}</span>
                            </td>
                            <td style={{ padding: '8px 6px', color: C.textMid, fontWeight: 600 }}>{emp.role}</td>
                            <td style={{ padding: '8px 6px', textAlign: 'center' }}>
                              <span style={{ background: '#3b82f615', color: '#3b82f6', border: '1px solid #3b82f630', padding: '3px 8px', borderRadius: '10px', fontWeight: 900, fontSize: '11.5px' }}>
                                {emp.released_count || emp.approved || 0}
                              </span>
                            </td>
                            <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 900, color: '#3b82f6' }}>
                              {formatINR(emp.paid || emp.earned)}
                            </td>
                          </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>

                {/* Recent Incentive Activity */}
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '18px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <h3 style={{ fontSize: '15px', fontWeight: 900, color: C.text, margin: 0 }}>Recent Incentive Activity</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {(data.recent_payouts || []).slice(0, 4).map((p, idx) => (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', background: C.bgSecondary, borderRadius: '10px' }}>
                        <div>
                          <span style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block' }}>{p.employee_name} ({p.emp_code})</span>
                          <span style={{ fontSize: '11px', color: C.textMid }}>{p.product_name} • {formatINR(p.amount)}</span>
                        </div>
                        {renderStatusBadge(p.status)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

            </div>
          )}

          {/* ── TAB: TARGETS & PROGRESS ── */}
          {activeTab === 'TARGETS' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ background: C.card, borderRadius: '18px', border: `1px solid ${C.border}`, padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <FaTrophy style={{ color: '#F59E0B' }} size={20} /> Target Progress & Performance Breakdown
                    </h3>
                  </div>
                </div>

                {/* Target Progress Cards Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, 1fr)', gap: '16px' }}>
                  {bonusRules.length === 0 && (
                    <div style={{ padding: '24px', color: C.textMid, fontWeight: 700 }}>
                      {bonusRulesState === 'loading' ? 'Loading bonus rules...' : bonusRulesState === 'error' ? 'Could not load bonus rules. Please refresh.' : 'No bonus rules have been created yet.'}
                    </div>
                  )}
                  {bonusRules.map((r, idx) => {
                    const pct = r.progress_percentage || 0;
                    const remaining = r.remaining_count || 0;
                    const totalEst = r.earned_bonus;
                    const tp = { name: r.employee_name, emp_code: r.emp_code, role: `${r.employee_designation || 'Staff'} • ${r.bank_name}`, target: r.target_count, approved: r.approved_count, status: r.target_achieved ? 'Target Achieved' : 'In Progress' };

                    return (
                      <div key={idx} style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <span style={{ fontSize: '14px', fontWeight: 900, color: C.text, display: 'block' }}>{tp.name}</span>
                            <span style={{ fontSize: '11px', color: C.teal, fontWeight: 800 }}>{tp.emp_code} • {tp.role}</span>
                          </div>
                          <span style={{
                            padding: '4px 10px', borderRadius: '10px', fontSize: '11px', fontWeight: 900,
                            background: pct >= 100 ? '#dbeafe' : pct >= 75 ? '#FEF3C7' : '#FEE2E2',
                            color: pct >= 100 ? '#1d4ed8' : pct >= 75 ? '#B45309' : '#B91C1C'
                          }}>
                            {tp.status}
                          </span>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', background: C.card, padding: '10px', borderRadius: '10px', textAlign: 'center', fontSize: '12px' }}>
                          <div>
                            <span style={{ fontSize: '10px', color: C.textMid, fontWeight: 700 }}>Target</span>
                            <div style={{ fontWeight: 900, color: C.text }}>{tp.target} Cards</div>
                          </div>
                          <div>
                            <span style={{ fontSize: '10px', color: C.textMid, fontWeight: 700 }}>Approved</span>
                            <div style={{ fontWeight: 900, color: '#3b82f6' }}>{tp.approved} Cards</div>
                          </div>
                          <div>
                            <span style={{ fontSize: '10px', color: C.textMid, fontWeight: 700 }}>Remaining</span>
                            <div style={{ fontWeight: 900, color: remaining === 0 ? '#3b82f6' : '#EF4444' }}>{remaining} Cards</div>
                          </div>
                          <div>
                            <span style={{ fontSize: '10px', color: C.textMid, fontWeight: 700 }}>Bonus Earned</span>
                            <div style={{ fontWeight: 900, color: C.teal }}>{formatINR(totalEst)}</div>
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 800, marginBottom: '4px' }}>
                            <span style={{ color: C.textMid }}>Achievement Progress</span>
                            <span style={{ color: pct >= 100 ? '#3b82f6' : C.teal }}>{pct}% ({tp.approved}/{tp.target})</span>
                          </div>
                          <div style={{ height: '10px', background: C.border, borderRadius: '6px', overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${pct}%`, background: pct >= 100 ? '#3b82f6' : C.teal, borderRadius: '6px', transition: 'width 0.4s ease' }} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ── TAB: INCENTIVE RULES & OVERRIDES ── */}
          {activeTab === 'RULES' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ background: C.card, borderRadius: '18px', border: `1px solid ${C.border}`, padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <FaClipboardList style={{ color: C.teal }} size={20} /> Incentive Rules & Employee Overrides
                    </h3>
                    <span style={{ fontSize: '12px', color: C.textMid }}>Bonus per card is paid for every approved card beyond the target</span>
                  </div>
                  <button
                    onClick={() => navigate('/super-admin/employees')}
                    style={{ padding: '8px 16px', borderRadius: '10px', border: 'none', background: C.teal, color: '#fff', fontSize: '12.5px', fontWeight: 900, cursor: 'pointer' }}
                  >
                    Create / Manage in Employees
                  </button>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: C.bgSecondary, color: C.textMid, fontWeight: 800, borderBottom: `2px solid ${C.border}` }}>
                        <th style={{ padding: '10px 14px' }}>Employee</th>
                        <th style={{ padding: '10px 14px' }}>Bank</th>
                        <th style={{ padding: '10px 14px' }}>Target</th>
                        <th style={{ padding: '10px 14px' }}>Period</th>
                        <th style={{ padding: '10px 14px', textAlign: 'right' }}>Bonus / Card</th>
                        <th style={{ padding: '10px 14px', textAlign: 'center' }}>Approved</th>
                        <th style={{ padding: '10px 14px', textAlign: 'center' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bonusRules.length === 0 && (
                        <tr><td colSpan={7} style={{ padding: '24px', textAlign: 'center', color: C.textMid, fontWeight: 700 }}>
                          {bonusRulesState === 'loading' ? 'Loading bonus rules...' : bonusRulesState === 'error' ? 'Could not load bonus rules. Please refresh.' : 'No bonus rules have been created yet.'}
                        </td></tr>
                      )}
                      {bonusRules.map((r) => (
                        <tr key={r.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={{ padding: '12px 14px' }}>
                            <div style={{ fontWeight: 900, color: C.text }}>{r.employee_name}</div>
                            <span style={{ fontSize: '10.5px', color: C.textMid, fontFamily: 'monospace' }}>{r.emp_code}</span>
                          </td>
                          <td style={{ padding: '12px 14px', fontWeight: 700, color: C.text }}>{r.bank_name}</td>
                          <td style={{ padding: '12px 14px', fontWeight: 700, color: C.text }}>{r.target_count} cards</td>
                          <td style={{ padding: '12px 14px', fontWeight: 700, color: C.textMid }}>{new Date(r.start_date).toLocaleDateString('en-IN')} – {new Date(r.end_date).toLocaleDateString('en-IN')}</td>
                          <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 900, color: '#3b82f6' }}>{formatINR(r.bonus_per_card)}</td>
                          <td style={{ padding: '12px 14px', textAlign: 'center', fontWeight: 800, color: C.text }}>{r.approved_count}</td>
                          <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                            <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '3px 8px', borderRadius: '8px', fontWeight: 800, fontSize: '11px' }}>{r.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 2: EMPLOYEES ── */}
          {activeTab === 'EMPLOYEES' && (
            <div style={{ background: C.card, borderRadius: '18px', border: `1px solid ${C.border}`, padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0 }}>Employee-Wise Incentive Performance</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: C.bgSecondary, color: C.textMid, fontWeight: 800, borderBottom: `2px solid ${C.border}` }}>
                    <th style={{ padding: '10px 14px' }}>Employee</th>
                    <th style={{ padding: '10px 14px' }}>Role</th>
                    <th style={{ padding: '10px 14px', textAlign: 'center' }}>Applications</th>
                    <th style={{ padding: '10px 14px', textAlign: 'right' }}>Total Earned</th>
                    <th style={{ padding: '10px 14px', textAlign: 'right' }}>Total Released</th>
                    <th style={{ padding: '10px 14px', textAlign: 'right' }}>Pending</th>
                    <th style={{ padding: '10px 14px', textAlign: 'center' }}>Calculation Breakdown</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.employee_summary || data.top_employees || []).map((emp, idx) => (
                    <tr key={idx} style={{ borderBottom: `1px solid ${C.border}` }}>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ fontWeight: 800, color: C.text, display: 'block' }}>{emp.full_name}</span>
                        <span style={{ fontSize: '11px', color: C.teal }}>{emp.emp_code}</span>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 700, color: C.textMid }}>{emp.role}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 800 }}>{emp.applications || 0}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 900, color: C.text }}>{formatINR(emp.earned)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800, color: '#3b82f6' }}>{formatINR(emp.paid)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800, color: '#F59E0B' }}>{formatINR(emp.pending)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <button
                          onClick={() => loadEmployeeBreakdown(emp)}
                          style={{
                            background: C.bgSecondary,
                            color: C.teal,
                            border: `1px solid ${C.teal}`,
                            padding: '4px 10px',
                            borderRadius: '8px',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                        >
                          View Breakdown ("WHY")
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Pagination Bar for EMPLOYEES */}
              {data.table?.pagination?.totalPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '12px', borderTop: `1px solid ${C.border}` }}>
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage(prev => Math.max(1, prev - 1))}
                    style={{ padding: '6px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, background: page > 1 ? C.bgSecondary : C.card, color: page > 1 ? C.text : C.textMid, fontSize: '12px', fontWeight: 800, cursor: page > 1 ? 'pointer' : 'not-allowed' }}
                  >
                    ← Previous
                  </button>
                  <span style={{ fontSize: '12.5px', fontWeight: 800, color: C.textMid }}>
                    Page <strong style={{ color: C.teal }}>{page}</strong> of <strong style={{ color: C.text }}>{data.table.pagination.totalPages}</strong> ({data.table.pagination.total} total)
                  </span>
                  <button
                    disabled={page >= data.table.pagination.totalPages}
                    onClick={() => setPage(prev => Math.min(data.table.pagination.totalPages, prev + 1))}
                    style={{ padding: '6px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, background: page < data.table.pagination.totalPages ? C.bgSecondary : C.card, color: page < data.table.pagination.totalPages ? C.text : C.textMid, fontSize: '12px', fontWeight: 800, cursor: page < data.table.pagination.totalPages ? 'pointer' : 'not-allowed' }}
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ── TAB 3: PAYOUTS (Pending & Held Incentives) ── */}
          {activeTab === 'PAYOUTS' && (() => {
            const tableRows = data?.table?.data;
            const tableList = Array.isArray(tableRows) ? tableRows : [];
            const pendingHeldList = tableList.filter(r => 
              ['PENDING', 'HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING'].includes((r.status || '').toUpperCase()) &&
              isIncentiveEligible(r)
            );
            return (
            <div style={{ background: C.card, borderRadius: '18px', border: `1px solid ${C.border}`, padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0 }}>Payout Management & Releases</h3>
                  <span style={{ fontSize: '12px', fontWeight: 800, color: C.teal }}>
                    {formatINR(pendingHeldList.reduce((s, r) => s + parseFloat(r.incentive_earned || 0), 0))} Pending / Held Release
                  </span>
                </div>
                {chosenIncentiveIds.length > 0 && (
                  <button
                    onClick={() => handleBulkRelease(chosenIncentiveIds)}
                    style={{ padding: '8px 16px', borderRadius: '10px', border: 'none', background: '#3b82f6', color: '#fff', fontSize: '12.5px', fontWeight: 900, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    <FaCheckCircle size={13} /> Release Selected ({chosenIncentiveIds.length})
                  </button>
                )}
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ background: C.bgSecondary, color: C.textMid, fontWeight: 800, borderBottom: `2px solid ${C.border}`, textTransform: 'uppercase' }}>
                      <th style={{ padding: '10px 12px', width: '40px' }}>
                        <input
                          type="checkbox"
                          aria-label="Select all pending incentives shown"
                          title="Selects the pending incentives shown here. On Hold ones are not included."
                          disabled={selectableIncentiveIds.length === 0}
                          onChange={(e) => setSelectedIncentiveIds(e.target.checked ? selectableIncentiveIds : [])}
                          checked={chosenIncentiveIds.length > 0 && chosenIncentiveIds.length === selectableIncentiveIds.length}
                        />
                      </th>
                      <th style={{ padding: '10px 12px' }}>Application</th>
                      <th style={{ padding: '10px 12px' }}>Customer</th>
                      <th style={{ padding: '10px 12px' }}>Employee</th>
                      <th style={{ padding: '10px 12px' }}>Process Type</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>Incentive</th>
                      <th style={{ padding: '10px 12px', textAlign: 'center' }}>Status</th>
                      <th style={{ padding: '10px 12px', textAlign: 'center' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const tableRows = data?.table?.data;
                      const list = (Array.isArray(tableRows) ? tableRows : []).filter(r => 
                        ['PENDING', 'HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING', 'IN_REVIEW'].includes((r.status || '').toUpperCase()) &&
                        isIncentiveEligible(r)
                      );
                      if (list.length === 0) {
                        return (
                          <tr>
                            <td colSpan={8} style={{ padding: '24px', textAlign: 'center', color: C.textMid, fontWeight: 700 }}>
                              No pending or held incentive payouts awaiting release.
                            </td>
                          </tr>
                        );
                      }
                      return list.map((row, idx) => (
                        <tr key={idx} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={{ padding: '10px 12px' }}>
                            <input
                              type="checkbox"
                              checked={chosenIncentiveIds.includes(row.incentive_id)}
                              disabled={!selectableIncentiveIds.includes(row.incentive_id)}
                              onChange={() => {
                                setSelectedIncentiveIds(prev => 
                                  prev.includes(row.incentive_id) ? (Array.isArray(prev) ? prev : []).filter(id => id !== row.incentive_id) : [...prev, row.incentive_id]
                                );
                              }}
                            />
                          </td>
                          {/* 1. Application & Product */}
                          <td style={{ padding: '10px 12px' }}>
                            <div style={{ fontWeight: 900, color: C.teal, fontFamily: 'monospace', fontSize: '12.5px' }}>
                              {row.app_number || row.application_number || '—'}
                            </div>
                            <div style={{ color: C.text, fontSize: '11.5px', fontWeight: 600 }}>
                              {row.product_name || 'N/A'}
                            </div>
                            <div style={{ fontSize: '10.5px', color: C.textMid }}>
                              {row.bank_name ? `${row.bank_name} • ` : ''}Product ID: <span title={row.product_id || ''} style={{ fontFamily: 'monospace' }}>{row.product_id ? row.product_id.slice(0, 8) : 'N/A'}</span>
                            </div>
                          </td>

                          {/* 2. Customer */}
                          <td style={{ padding: '10px 12px', color: C.text }}>
                            <div style={{ fontWeight: 700 }}>{row.customer_name || 'N/A'}</div>
                            <div style={{ fontSize: '10.5px', color: C.textMid }}>{row.customer_mobile || 'N/A'}</div>
                          </td>

                          {/* 3. Employee */}
                          <td style={{ padding: '10px 12px', color: C.text }}>
                            <div style={{ fontWeight: 700 }}>{row.employee_name || 'Employee Member'}</div>
                            <span style={{ fontSize: '10.5px', color: C.teal, fontWeight: 800 }}>{row.emp_code || 'N/A'}</span>
                          </td>

                          {/* 4. Process Type */}
                          <td style={{ padding: '10px 12px', color: C.textMid, fontWeight: 700 }}>
                            <span style={{ background: C.bgSecondary, color: C.text, padding: '3px 8px', borderRadius: '6px', fontSize: '11px' }}>
                              {row.process_type || 'lead punching'}
                            </span>
                          </td>

                          {/* 5. Incentive */}
                          <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 900, color: '#3b82f6', fontSize: '13.5px' }}>
                            {formatINR(row.incentive_earned)}
                            {row.salary_month && <div style={{ fontSize: '10.5px', fontWeight: 600, color: C.textMid }}>Salary {row.salary_month}</div>}
                          </td>

                          {/* 6. Status */}
                          <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                            {renderStatusBadge(row.status)}
                          </td>

                          {/* 7. Action */}
                          <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', alignItems: 'center' }}>
                              <button
                                onClick={() => { setSelectedTransaction(row); setShowDetailsModal(true); }}
                                style={{ background: C.bgSecondary, color: C.teal, border: `1px solid ${C.teal}`, borderRadius: '6px', padding: '4px 8px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                View Details
                              </button>
                              <button
                                onClick={() => handleQuickHold(row)}
                                style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, borderRadius: '6px', padding: '4px 8px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                [ HOLD ]
                              </button>
                              <button
                                onClick={() => handleQuickRelease(row)}
                                style={{ background: '#3b82f6', border: 'none', color: '#FFF', borderRadius: '6px', padding: '4px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                [ RELEASE ]
                              </button>
                            </div>
                          </td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>

              {/* Pagination Bar for PAYOUTS */}
              {data.table?.pagination?.totalPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '12px', borderTop: `1px solid ${C.border}` }}>
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage(prev => Math.max(1, prev - 1))}
                    style={{ padding: '6px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, background: page > 1 ? C.bgSecondary : C.card, color: page > 1 ? C.text : C.textMid, fontSize: '12px', fontWeight: 800, cursor: page > 1 ? 'pointer' : 'not-allowed' }}
                  >
                    ← Previous
                  </button>
                  <span style={{ fontSize: '12.5px', fontWeight: 800, color: C.textMid }}>
                    Page <strong style={{ color: C.teal }}>{page}</strong> of <strong style={{ color: C.text }}>{data.table.pagination.totalPages}</strong> ({data.table.pagination.total} total)
                  </span>
                  <button
                    disabled={page >= data.table.pagination.totalPages}
                    onClick={() => setPage(prev => Math.min(data.table.pagination.totalPages, prev + 1))}
                    style={{ padding: '6px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, background: page < data.table.pagination.totalPages ? C.bgSecondary : C.card, color: page < data.table.pagination.totalPages ? C.text : C.textMid, fontSize: '12px', fontWeight: 800, cursor: page < data.table.pagination.totalPages ? 'pointer' : 'not-allowed' }}
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>
            );
          })()}

          {/* ── TAB: RELEASED INCENTIVES ── */}
          {activeTab === 'RELEASED' && (
            <div style={{ background: C.card, borderRadius: '18px', border: `1px solid ${C.border}`, padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <FaCheckCircle color="#3b82f6" size={18} /> Released Employee Incentives
                  </h3>
                  <span style={{ fontSize: '12px', fontWeight: 800, color: '#3b82f6' }}>
                    {(() => {
                      const tableRows = data?.table?.data;
                      const releasedList = (Array.isArray(tableRows) ? tableRows : []).filter(r => 
                        ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes((r.status || '').toUpperCase().trim())
                      );
                      const sumReleased = releasedList.reduce((s, r) => s + parseFloat(r.incentive_earned || r.incentive_paid || 0), 0);
                      return formatINR(sumReleased > 0 ? sumReleased : totalPaid);
                    })()} Released & Credited
                  </span>
                </div>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ background: C.bgSecondary }}>
                      {['Employee', 'Employee Code', 'Applications', 'Total Released', 'Action'].map((heading) => (
                        <th key={heading} style={{
                          padding: '12px',
                          color: C.textMid,
                          fontSize: '14px',
                          borderBottom: `1px solid ${C.border}`,
                          whiteSpace: 'nowrap'
                        }}>
                          {heading}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(data.employee_summary || [])
                      .filter(emp => Number(emp.paid || 0) > 0)
                      .map(emp => (
                        <tr key={emp.employee_uuid} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={{ padding: '13px 12px', color: C.text, fontWeight: 800 }}>
                            {emp.full_name}
                          </td>
                          <td style={{ padding: '13px 12px', color: C.textMid }}>
                            {emp.emp_code || '—'}
                          </td>
                          <td style={{ padding: '13px 12px', color: C.text }}>
                            {emp.released_count || 0}
                          </td>
                          <td style={{ padding: '13px 12px', color: '#3b82f6', fontWeight: 900 }}>
                            {formatINR(emp.paid || 0)}
                          </td>
                          <td style={{ padding: '13px 12px' }}>
                            <button
                              onClick={() => loadEmployeeBreakdown(emp)}
                              style={{
                                background: C.bgSecondary,
                                color: C.teal,
                                border: `1px solid ${C.teal}`,
                                padding: '5px 11px',
                                borderRadius: '8px',
                                fontSize: '11.5px',
                                fontWeight: 800,
                                cursor: 'pointer'
                              }}
                            >
                              View Breakdown
                            </button>
                          </td>
                        </tr>
                      ))}
                    {!(data.employee_summary || []).some(emp => Number(emp.paid || 0) > 0) && (
                      <tr>
                        <td colSpan={5} style={{ padding: '25px', textAlign: 'center', color: C.textMid, fontWeight: 700 }}>
                          No released employee incentives found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination Bar for RELEASED */}
              {data.table?.pagination?.totalPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '12px', borderTop: `1px solid ${C.border}` }}>
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage(prev => Math.max(1, prev - 1))}
                    style={{ padding: '6px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, background: page > 1 ? C.bgSecondary : C.card, color: page > 1 ? C.text : C.textMid, fontSize: '12px', fontWeight: 800, cursor: page > 1 ? 'pointer' : 'not-allowed' }}
                  >
                    ← Previous
                  </button>
                  <span style={{ fontSize: '12.5px', fontWeight: 800, color: C.textMid }}>
                    Page <strong style={{ color: C.teal }}>{page}</strong> of <strong style={{ color: C.text }}>{data.table.pagination.totalPages}</strong> ({data.table.pagination.total} total)
                  </span>
                  <button
                    disabled={page >= data.table.pagination.totalPages}
                    onClick={() => setPage(prev => Math.min(data.table.pagination.totalPages, prev + 1))}
                    style={{ padding: '6px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, background: page < data.table.pagination.totalPages ? C.bgSecondary : C.card, color: page < data.table.pagination.totalPages ? C.text : C.textMid, fontSize: '12px', fontWeight: 800, cursor: page < data.table.pagination.totalPages ? 'pointer' : 'not-allowed' }}
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ── AUDIT (Historical Transaction Audit Table) ── */}
          {activeTab === 'AUDIT' && (
            <div style={{ background: C.card, borderRadius: '18px', border: `1px solid ${C.border}`, padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 900, color: C.text, margin: 0 }}>Employee Incentive Audit — Transaction Records</h3>
                  <p style={{ fontSize: '12px', color: C.textMid, margin: '2px 0 0' }}>Approved applications transaction audit</p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  {canExport && (
                  <button
                    onClick={handleExportAuditCSV}
                    style={{ padding: '8px 16px', borderRadius: '10px', border: 'none', background: C.teal, color: '#fff', fontSize: '12.5px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    <FaFileDownload size={13} /> Export CSV
                  </button>
                  )}
                  <span style={{ fontSize: '12px', color: C.textMid, fontWeight: 700 }}>
                    {data.table?.pagination?.total || 0} Total Records
                  </span>
                </div>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: C.bgSecondary, borderBottom: `2px solid ${C.border}`, textAlign: 'left', color: C.textMid }}>
                      <th style={{ padding: '10px 12px' }}>Incentive ID</th>
                      <th style={{ padding: '10px 12px' }}>Employee</th>
                      <th style={{ padding: '10px 12px' }}>Role</th>
                      <th style={{ padding: '10px 12px' }}>Product</th>
                      <th style={{ padding: '10px 12px' }}>App ID</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>Earned</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>Released</th>
                      <th style={{ padding: '10px 12px', textAlign: 'center' }}>Status</th>
                      <th style={{ padding: '10px 12px', textAlign: 'center' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const tableRows = data?.table?.data;
                      const auditList = (Array.isArray(tableRows) ? tableRows : []).filter(isIncentiveEligible);
                      if (auditList.length === 0) {
                        return (
                          <tr>
                            <td colSpan={9} style={{ padding: '24px', textAlign: 'center', color: C.textMid, fontWeight: 700 }}>
                              No incentive audit records found for approved applications.
                            </td>
                          </tr>
                        );
                      }
                      return auditList.map((row, idx) => (
                        <tr key={idx} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={{ padding: '10px 12px', fontWeight: 800, color: C.teal }}>{row.app_number || row.application_number || '—'}</td>
                          <td style={{ padding: '10px 12px' }}>
                            <span style={{ fontWeight: 800, color: C.text, display: 'block' }}>{row.employee_name}</span>
                            <span style={{ fontSize: '10.5px', color: C.textMid }}>{row.emp_code}</span>
                          </td>
                          <td style={{ padding: '10px 12px', color: C.textMid }}>{row.role}</td>
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: C.text }}>{row.product_name}</td>
                          <td style={{ padding: '10px 12px', fontWeight: 700, color: C.text }}>{row.app_number || 'N/A'}</td>
                          <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 900, color: C.text }}>{formatINR(row.incentive_earned)}</td>
                          <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800, color: '#3b82f6' }}>{formatINR(row.incentive_paid)}</td>
                          <td style={{ padding: '10px 12px', textAlign: 'center' }}>{renderStatusBadge(row.status)}</td>
                          <td style={{ padding: '10px 12px', textAlign: 'center' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                              <button onClick={() => { setSelectedTransaction(row); setShowDetailsModal(true); }} style={{ padding: '4px 8px', borderRadius: '6px', border: `1px solid ${C.teal}`, background: C.bgSecondary, color: C.teal, fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>View</button>
                              {!['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes((row.status || '').toUpperCase()) && (<>
                              <button onClick={() => handleQuickRelease(row)} style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #3b82f6', background: '#3b82f615', color: '#3b82f6', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>Release</button>
                              <button onClick={() => handleQuickHold(row)} style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #8B5CF6', background: '#8B5CF615', color: '#8B5CF6', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}>Hold</button>
                              <button onClick={() => { setSelectedIncentive(row); setUpdateStatus(row.status || 'PENDING'); setPaymentRef(row.payment_reference || ''); setHoldReason(row.hold_reason || ''); }} style={{ padding: '4px 8px', borderRadius: '6px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}><FaEye size={10} /></button>
                              </>)}
                            </div>
                          </td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {data.table?.pagination?.totalPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '10px' }}>
                  <button disabled={page <= 1} onClick={() => setPage(page - 1)} style={{ padding: '6px 12px', borderRadius: '6px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12px', fontWeight: 700, cursor: page > 1 ? 'pointer' : 'not-allowed' }}>Previous</button>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: C.textMid }}>Page {page} of {data.table.pagination.totalPages}</span>
                  <button disabled={page >= data.table.pagination.totalPages} onClick={() => setPage(page + 1)} style={{ padding: '6px 12px', borderRadius: '6px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12px', fontWeight: 700, cursor: page < data.table.pagination.totalPages ? 'pointer' : 'not-allowed' }}>Next</button>
                </div>
              )}
            </div>
          )}

          {/* ── TAB 8: HISTORICAL MONTHLY AUDIT ARCHIVE ── */}
          {activeTab === 'HISTORICAL' && (
            <SuperAdminIncentiveHistory />
          )}
        </>
      )}

      {/* ── UPDATE PAYOUT MODAL ── */}
      {selectedIncentive && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div style={{ background: C.card, borderRadius: '20px', border: `1px solid ${C.border}`, maxWidth: '560px', width: '100%', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', boxShadow: '0 20px 40px rgba(0,0,0,0.3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: `1px solid ${C.border}`, paddingBottom: '10px' }}>
              <h3 style={{ fontSize: '17px', fontWeight: 900, color: C.text, margin: 0 }}>Incentive Payout Update</h3>
              <button onClick={() => setSelectedIncentive(null)} style={{ background: 'none', border: 'none', fontSize: '18px', color: C.textMid, cursor: 'pointer' }}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', background: C.bgSecondary, padding: '12px', borderRadius: '10px', fontSize: '12px' }}>
              <div><span style={{ color: C.textMid }}>Employee:</span> <strong style={{ color: C.text, display: 'block' }}>{selectedIncentive.employee_name} ({selectedIncentive.emp_code})</strong></div>
              <div><span style={{ color: C.textMid }}>Incentive Amount:</span> <strong style={{ color: C.teal, display: 'block' }}>{formatINR(selectedIncentive.incentive_earned)}</strong></div>
            </div>
            <form onSubmit={handleStatusUpdate} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: C.textMid, display: 'block', marginBottom: '4px' }}>Payout Status</label>
                <select value={updateStatus} onChange={(e) => setUpdateStatus(e.target.value)} style={{ width: '100%', padding: '8px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, fontSize: '12.5px', fontWeight: 700 }}>
                  <option value="PENDING">PENDING</option>
                  <option value="HOLD">HOLD</option>
                  <option value="RELEASE">RELEASE</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '11px', fontWeight: 700, color: C.textMid, display: 'block', marginBottom: '4px' }}>Payment UTR / Reference</label>
                <input type="text" placeholder="e.g. UTR98218391823" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} style={{ width: '100%', padding: '8px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, fontSize: '12.5px', fontWeight: 600 }} />
              </div>
              {updateStatus === 'HOLD' && (
                <div>
                  <label style={{ fontSize: '11px', fontWeight: 700, color: C.textMid, display: 'block', marginBottom: '4px' }}>Hold Reason</label>
                  <input type="text" placeholder="Reason for holding payout..." value={holdReason} onChange={(e) => setHoldReason(e.target.value)} style={{ width: '100%', padding: '8px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.inputBg, color: C.text, fontSize: '12.5px', fontWeight: 600 }} />
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <button type="button" onClick={() => setSelectedIncentive(null)} style={{ padding: '8px 14px', borderRadius: '8px', border: `1px solid ${C.border}`, background: C.bgSecondary, color: C.text, fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
                <button type="submit" disabled={updating} style={{ padding: '8px 18px', borderRadius: '8px', border: 'none', background: C.teal, color: '#fff', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}>{updating ? 'Updating...' : 'Save Changes'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Transaction Details Modal ── */}
      {showDetailsModal && selectedTransaction && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 1000
        }}>
          <div style={{ background: C.card, borderRadius: '20px', padding: '24px', maxWidth: '520px', width: '90%', maxHeight: '90vh', overflowY: 'auto', border: `1px solid ${C.border}`, boxShadow: '0 20px 40px rgba(0,0,0,0.3)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: `1px solid ${C.border}`, paddingBottom: '12px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FaEye color={C.teal} /> Transaction Details
              </h3>
              <button onClick={() => setShowDetailsModal(false)} style={{ background: 'none', border: 'none', fontSize: '18px', color: C.textMid, cursor: 'pointer', fontWeight: 900 }}>✕</button>
            </div>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', fontSize: '13px', background: C.bgSecondary, padding: '16px', borderRadius: '12px' }}>
              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Application ID</span>
                <div style={{ color: C.teal, fontWeight: 900, fontFamily: 'monospace', marginTop: '2px' }}>
                  {selectedTransaction.app_number || selectedTransaction.application_number || '—'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Employee Code</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px' }}>
                  {selectedTransaction.employee_name || 'N/A'} ({selectedTransaction.emp_code || 'N/A'})
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Process Type</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px' }}>
                  {selectedTransaction.process_type || 'lead punching'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Incentive Amount</span>
                <div style={{ color: '#3b82f6', fontWeight: 900, fontSize: '15px', marginTop: '2px' }}>
                  {formatINR(selectedTransaction.incentive_earned)}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Incentive Status</span>
                <div style={{ marginTop: '2px' }}>
                  {renderStatusBadge(selectedTransaction.status)}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Payment Reference</span>
                <div style={{ color: C.text, fontWeight: 800, fontFamily: 'monospace', marginTop: '2px' }}>
                  {selectedTransaction.payment_reference || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Customer Name</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px' }}>
                  {selectedTransaction.customer_name || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Customer Phone</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px' }}>
                  {selectedTransaction.customer_mobile || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Product Name</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px' }}>
                  {selectedTransaction.product_name || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Application Status</span>
                <div style={{ color: C.teal, fontWeight: 800, marginTop: '2px', textTransform: 'capitalize' }}>
                  {selectedTransaction.application_status || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Bank</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {selectedTransaction.bank_name || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Transaction Type</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {selectedTransaction.transaction_type || 'N/A'}
                </div>
              </div>

              <div style={{ gridColumn: 'span 2' }}>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Product ID</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {selectedTransaction.product_id || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Released Amount</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {formatINR(selectedTransaction.incentive_paid)}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Payment Method</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {selectedTransaction.payment_method || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Created At</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {selectedTransaction.created_at ? new Date(selectedTransaction.created_at).toLocaleString('en-IN') : 'N/A'}
                </div>
              </div>

              {selectedTransaction.incentive_month && (
                <div>
                  <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Earned in / Paid with salary</span>
                  <div style={{ color: C.text, fontWeight: 800, marginTop: '2px' }}>{selectedTransaction.incentive_month} / {selectedTransaction.salary_month}</div>
                </div>
              )}

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Released At</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {(selectedTransaction.released_at || selectedTransaction.paid_at) ? new Date(selectedTransaction.released_at || selectedTransaction.paid_at).toLocaleString('en-IN') : 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Manager</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {selectedTransaction.manager_name || 'N/A'}
                </div>
              </div>

              <div>
                <span style={{ color: C.textMid, fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Team Leader</span>
                <div style={{ color: C.text, fontWeight: 800, marginTop: '2px', overflowWrap: 'anywhere' }}>
                  {selectedTransaction.team_leader_name || 'N/A'}
                </div>
              </div>

              {selectedTransaction.hold_reason && (
                <div style={{ gridColumn: 'span 2' }}>
                  <span style={{ color: '#EF4444', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Hold Reason</span>
                  <div style={{ color: C.text, fontWeight: 700, marginTop: '2px', background: '#FEF2F2', padding: '6px 10px', borderRadius: '6px', border: '1px solid #FCA5A5' }}>
                    {selectedTransaction.hold_reason}
                  </div>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
              <button onClick={() => setShowDetailsModal(false)} style={{ padding: '8px 20px', background: C.teal, color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 800 }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── EMPLOYEE INCENTIVE TRANSACTION BREAKDOWN MODAL ── */}
      {showWhyModal && whyData && (() => {
        const totalApplications = employeeBreakdown.length;

        const totalIncentive = employeeBreakdown.reduce(
          (sum, item) => sum + Number(item.amount || 0), 0
        );

        const releasedAmount = employeeBreakdown.reduce((sum, item) => {
          const status = String(item.status || '').toUpperCase();
          return ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes(status)
            ? sum + Number(item.amount || 0)
            : sum;
        }, 0);

        const holdAmount = employeeBreakdown.reduce((sum, item) => {
          const status = String(item.status || '').toUpperCase();
          return ['HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING'].includes(status)
            ? sum + Number(item.amount || 0)
            : sum;
        }, 0);

        const statusStyle = (status) => {
          const value = String(status || '').toUpperCase();

          if (['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes(value)) {
            return { background: '#DCFCE7', color: '#15803D' };
          }

          if (['HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING'].includes(value)) {
            return { background: '#FEF3C7', color: '#B45309' };
          }

          return { background: '#F1F5F9', color: '#475569' };
        };

        const summaryCard = (label, value, color, icon) => (
          <div style={{
            flex: '1 1 180px',
            minWidth: 0,
            background: C.card || C.bg,
            border: `1px solid ${C.border}`,
            borderRadius: '12px',
            padding: '15px 17px'
          }}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '10px'
            }}>
              <span style={{ fontSize: '12px', color: C.textMid, fontWeight: 600 }}>
                {label}
              </span>
              <span style={{ fontSize: '17px', color }}>{icon}</span>
            </div>
            <div style={{
              fontSize: '21px',
              fontWeight: 900,
              color: C.text,
              overflowWrap: 'anywhere'
            }}>
              {value}
            </div>
          </div>
        );

        return (
          <div style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15,23,42,0.72)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: '16px'
          }}>
            <div style={{
              background: C.bg,
              border: `1px solid ${C.border}`,
              borderRadius: '18px',
              width: '100%',
              maxWidth: '1150px',
              maxHeight: '90vh',
              overflow: 'auto',
              padding: '24px',
              boxShadow: '0 25px 70px rgba(0,0,0,0.25)'
            }}>

              {/* HEADER */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '15px',
                marginBottom: '22px'
              }}>
                <div>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '9px',
                    marginBottom: '7px'
                  }}>
                    <div style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '10px',
                      background: '#DCFCE7',
                      color: '#15803D',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '19px'
                    }}>
                      ₹
                    </div>
                    <h3 style={{
                      fontSize: '19px',
                      fontWeight: 900,
                      color: C.text,
                      margin: 0
                    }}>
                      Employee Incentive Breakdown
                    </h3>
                  </div>

                  <div style={{
                    fontSize: '12px',
                    color: C.textMid
                  }}>
                    {whyData.employee_name} · {whyData.emp_code}
                  </div>
                </div>

                <button
                  onClick={() => setShowWhyModal(false)}
                  aria-label="Close modal"
                  style={{
                    width: '36px',
                    height: '36px',
                    flexShrink: 0,
                    background: C.card || C.bg,
                    border: `1px solid ${C.border}`,
                    borderRadius: '10px',
                    fontSize: '18px',
                    color: C.textMid,
                    cursor: 'pointer'
                  }}
                >
                  ✕
                </button>
              </div>

              {/* SUMMARY CARDS */}
              {!breakdownLoading && !breakdownError && employeeBreakdown.length > 0 && (
                <div style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '12px',
                  marginBottom: '22px'
                }}>
                  {summaryCard('Total Applications', totalApplications, '#2563EB', '▤')}
                  {summaryCard('Total Incentive', formatINR(totalIncentive), '#16A34A', '₹')}
                  {summaryCard('Released Amount', formatINR(releasedAmount), '#15803D', '✓')}
                  {summaryCard('On Hold Amount', formatINR(holdAmount), '#D97706', '◷')}
                </div>
              )}

              {/* CONTENT */}
              {breakdownLoading ? (
                <div style={{
                  padding: '55px 20px',
                  textAlign: 'center',
                  color: C.textMid
                }}>
                  <div style={{ fontSize: '28px', marginBottom: '10px' }}>⏳</div>
                  Loading incentive transactions...
                </div>
              ) : breakdownError ? (
                <div style={{
                  padding: '25px',
                  textAlign: 'center',
                  color: '#EF4444',
                  background: 'rgba(239,68,68,0.06)',
                  borderRadius: '12px'
                }}>
                  {breakdownError}
                </div>
              ) : employeeBreakdown.length === 0 ? (
                <div style={{
                  padding: '45px 20px',
                  textAlign: 'center',
                  color: C.textMid,
                  background: C.card || C.bg,
                  border: `1px dashed ${C.border}`,
                  borderRadius: '12px'
                }}>
                  <div style={{ fontSize: '30px', marginBottom: '10px' }}>📋</div>
                  No incentive transactions found for this employee.
                </div>
              ) : (
                <>
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                    marginBottom: '12px'
                  }}>
                    <div style={{
                      fontSize: '15px',
                      fontWeight: 800,
                      color: C.text
                    }}>
                      Application Transactions
                    </div>
                    <div style={{
                      fontSize: '12px',
                      color: C.textMid
                    }}>
                      {totalApplications} Records
                    </div>
                  </div>

                  <div style={{
                    overflowX: 'auto',
                    border: `1px solid ${C.border}`,
                    borderRadius: '12px'
                  }}>
                    <table style={{
                      width: '100%',
                      minWidth: '850px',
                      borderCollapse: 'collapse',
                      fontSize: '13px',
                      textAlign: 'left'
                    }}>
                      <thead>
                        <tr style={{
                          background: C.card || 'rgba(148,163,184,0.10)'
                        }}>
                          {[
                            'Application ID',
                            'Application Status',
                            'File Generated',
                            'Incentive Amount',
                            'Transaction Status',
                            'Date'
                          ].map((heading) => (
                            <th key={heading} style={{
                              padding: '14px 13px',
                              color: C.textMid,
                              fontSize: '12px',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              letterSpacing: '0.35px',
                              borderBottom: `1px solid ${C.border}`,
                              whiteSpace: 'nowrap'
                            }}>
                              {heading}
                            </th>
                          ))}
                        </tr>
                      </thead>

                      <tbody>
                        {employeeBreakdown.map((item, index) => (
                          <tr
                            key={item.incentive_id}
                            style={{
                              background: index % 2 === 0
                                ? 'transparent'
                                : 'rgba(148,163,184,0.045)'
                            }}
                          >
                            <td style={{
                              padding: '14px 13px',
                              color: C.text,
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                              borderBottom: `1px solid ${C.border}`
                            }}>
                              {item.application_number || '—'}
                            </td>

                            <td style={{
                              padding: '14px 13px',
                              borderBottom: `1px solid ${C.border}`
                            }}>
                              <span style={{
                                display: 'inline-block',
                                padding: '5px 9px',
                                borderRadius: '20px',
                                background: '#DBEAFE',
                                color: '#1D4ED8',
                                fontSize: '12px',
                                fontWeight: 800,
                                textTransform: 'uppercase'
                              }}>
                                {item.application_status || '—'}
                              </span>
                            </td>

                            <td style={{
                              padding: '14px 13px',
                              color: C.text,
                              borderBottom: `1px solid ${C.border}`
                            }}>
                              <span style={{
                                display: 'inline-block',
                                padding: '5px 10px',
                                borderRadius: '20px',
                                fontSize: '12px',
                                fontWeight: 800,
                                background: String(item.app_file_generated).toLowerCase() === 'yes'
                                  ? '#DCFCE7'
                                  : String(item.app_file_generated).toLowerCase() === 'no'
                                    ? '#FEE2E2'
                                    : '#F1F5F9',
                                color: String(item.app_file_generated).toLowerCase() === 'yes'
                                  ? '#15803D'
                                  : String(item.app_file_generated).toLowerCase() === 'no'
                                    ? '#EF4444'
                                    : '#475569'
                              }}>
                                {item.app_file_generated || '—'}
                              </span>
                            </td>

                            <td style={{
                              padding: '14px 13px',
                              color: Number(item.amount || 0) === 0 ? '#EF4444' : '#0b9164',
                              fontWeight: 900,
                              whiteSpace: 'nowrap',
                              borderBottom: `1px solid ${C.border}`
                            }}>
                              {formatINR(item.amount || 0)}
                            </td>

                            <td style={{
                              padding: '14px 13px',
                              borderBottom: `1px solid ${C.border}`
                            }}>
                              <span style={{
                                display: 'inline-block',
                                padding: '6px 11px',
                                borderRadius: '20px',
                                fontSize: '12px',
                                fontWeight: 900,
                                letterSpacing: '0.3px',
                                whiteSpace: 'nowrap',
                                ...statusStyle(item.status)
                              }}>
                                {item.status || 'UNKNOWN'}
                              </span>
                            </td>

                            <td style={{
                              padding: '14px 13px',
                              color: C.textMid,
                              whiteSpace: 'nowrap',
                              borderBottom: `1px solid ${C.border}`
                            }}>
                              {item.created_at
                                ? new Date(item.created_at).toLocaleDateString('en-IN')
                                : '—'}
                              {item.salary_month && <div style={{ fontSize: '11px' }}>Salary {item.salary_month}</div>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* FOOTER */}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                    marginTop: '16px',
                    padding: '14px 16px',
                    background: C.card || 'rgba(148,163,184,0.08)',
                    border: `1px solid ${C.border}`,
                    borderRadius: '10px'
                  }}>
                    <span style={{
                      fontSize: '12px',
                      color: C.textMid,
                      fontWeight: 600
                    }}>
                      Showing {totalApplications} application transactions
                    </span>

                    <div style={{
                      fontSize: '16px',
                      color: C.text,
                      fontWeight: 800
                    }}>
                      Total Incentive: <span style={{ color: '#16A34A' }}>
                        {formatINR(totalIncentive)}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

    </div>
  );
}
