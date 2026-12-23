import React, { useState, useEffect, useCallback } from 'react';
import { kpiCardProps, kpiCardStyle } from '../../../utils/kpiCard';
import { useSearchParams } from 'react-router-dom';
import { useTheme } from '../../../contexts/ThemeContext';
import LoadingLogo from '../../../components/Loader/LoadingLogo';
import { 
  FaCalendarAlt, FaSearch, FaFilter, FaUsers, FaUserCheck, 
  FaClock, FaUserTimes, FaExclamationTriangle, FaInfoCircle, 
  FaSync, FaCheckCircle, FaTimesCircle, FaChevronLeft, FaChevronRight,
  FaShieldAlt, FaDesktop, FaMapMarkerAlt, FaEye, FaUserClock, FaBuilding,
  FaFileDownload, FaFileCsv, FaFileExcel, FaRedo, FaPlus, FaTrash, FaEdit, FaMapPin,
  FaFileAlt, FaTasks, FaCheck, FaTimes, FaSun, FaBolt, FaHistory, FaChevronDown, FaChevronUp
} from 'react-icons/fa';
import api from '../../../services/api';
import { useAuthStore } from '../../../app/store/authStore';
import { canExportData } from '../../../utils/subAdminUtils';

// Date in India (YYYY-MM-DD), offsetDays from today. toISOString() is UTC: yesterday's date before 5:30 AM IST.
const getIstDate = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(Date.now() + offsetDays * 86400000));

const formatIstTimeInput = (isoString) =>
  new Date(isoString).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });

// Statuses kept when opening the manual form; anything else (ABSENT, NOT_MARKED, WEEKEND, ...) starts as PRESENT
const MANUAL_FORM_KEPT_STATUSES = ['PRESENT', 'HALF_DAY', 'LATE', 'PART_TIME', 'LEAVE'];

// Statuses that exist only on the History tab
const HISTORY_ONLY_STATUSES = ['WEEKEND', 'HOLIDAY'];

// A failed export arrives as a file (blob) that holds the server's JSON message
const readExportError = async (err) => {
  const body = err.response?.data;
  if (body instanceof Blob) {
    try {
      const { message } = JSON.parse(await body.text());
      if (message) return message;
    } catch {
      // Not JSON (for example a proxy error page): use the general message
    }
  }
  return body?.message || (err.response ? 'The server could not create the file. Please try again.' : err.message) || 'Export failed. Please try again.';
};

const saveFile = (blob, filename) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Freeing the URL straight after the click can cancel the download
  setTimeout(() => window.URL.revokeObjectURL(url), 60000);
};

export default function SuperAdminAttendanceDashboard() {
  const { C, isDark } = useTheme();
  const user = useAuthStore((s) => s.user);
  const canExport = canExportData(user);
  const [searchParams] = useSearchParams();
  const urlTab = searchParams.get('tab');
  const urlStart = searchParams.get('startDate') || searchParams.get('start_date');
  const urlEnd = searchParams.get('endDate') || searchParams.get('end_date');

  // Responsive state
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Main Tabs: 'today' | 'history' | 'reports' | 'buildings'
  const [activeTab, setActiveTab] = useState(urlTab || 'today');

  // Filter States
  const [selectedDate, setSelectedDate] = useState(getIstDate());
  const [startDate, setStartDate] = useState(() => {
    if (urlStart) return urlStart;
    return getIstDate(-30);
  });
  const [endDate, setEndDate] = useState(() => {
    if (urlEnd) return urlEnd;
    return getIstDate();
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');

  // Pagination States
  const [page, setPage] = useState(1);
  const [limit] = useState(25);

  // Data States
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState(null);

  // Building Geofences State
  const [buildingsList, setBuildingsList] = useState([]);
  const [loadingBuildings, setLoadingBuildings] = useState(false);
  const [buildingModalOpen, setBuildingModalOpen] = useState(false);
  const [editingBuilding, setEditingBuilding] = useState(null);
  const [buildingForm, setBuildingForm] = useState({
    name: '',
    code: '',
    address: '',
    tolerance_meters: 35,
    polygon_coordinates: '',
    is_active: true
  });
  const [savingBuilding, setSavingBuilding] = useState(false);
  const [buildingActionMsg, setBuildingActionMsg] = useState(null);

  // Super Admin Re-Attendance State
  const [reAttendanceModalOpen, setReAttendanceModalOpen] = useState(false);
  const [reAttendanceTarget, setReAttendanceTarget] = useState(null);
  const [reAttendanceMode, setReAttendanceMode] = useState('RESET_CHECKOUT');
  const [reAttendanceLoading, setReAttendanceLoading] = useState(false);
  const [reAttendanceMsg, setReAttendanceMsg] = useState(null);

  // Super Admin Manual Attendance & Verification Exemption State
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualTarget, setManualTarget] = useState(null);
  const [allAccounts, setAllAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountSearch, setAccountSearch] = useState('');
  const [accountDropdownOpen, setAccountDropdownOpen] = useState(false);
  const [manualTab, setManualTab] = useState('manual'); // 'manual' | 'exemption'
  const [manualForm, setManualForm] = useState({
    date: getIstDate(),
    status: 'PRESENT',
    attendanceType: 'FULL_TIME',
    checkInTime: '09:30',
    checkOutTime: '',
    remarks: 'Manual attendance marked by Super Admin',
  });
  const [exemptionForm, setExemptionForm] = useState({
    bypassLocation: true,
    bypassFace: false,
    duration: 'today',
    startDate: getIstDate(),
    endDate: getIstDate(),
    reason: 'Super Admin location exemption approved'
  });
  const [manualSubmitting, setManualSubmitting] = useState(false);
  const [manualMsg, setManualMsg] = useState(null);

  const loadAllAccounts = async () => {
    if (allAccounts.length > 0 || loadingAccounts) return;
    setLoadingAccounts(true);
    try {
      const res = await api.get('/employees', { params: { limit: 1000, lite: true } });
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      setAllAccounts(list.map(emp => ({
        employee_id: emp.id,
        employee_code: emp.employee_id || '',
        employee_name: emp.full_name || '',
        full_name: emp.full_name || '',
        email_id: emp.email_id || emp.email || '',
        mobile_number: emp.mobile_number || emp.mobile || '',
        designation: emp.designation || 'Employee',
        department: emp.department || 'General',
        status: emp.employee_status || 'Active'
      })));
    } catch {
      // Fallback to currently loaded attendance records if /employees fails
      if (Array.isArray(records) && records.length > 0) {
        setAllAccounts(records);
      }
    } finally {
      setLoadingAccounts(false);
    }
  };

  const handleOpenManualModal = async (row, options = {}) => {
    // A clicked row is used exactly as clicked: History has several dates per employee. Only an account picked from
    // the dropdown is looked up, and only in Today's Overview, where each employee has a single row for the date.
    const isAccountPick = Boolean(options.fromAccountSelect);
    const matchedRecord = isAccountPick && activeTab === 'today' && manualForm.date === selectedDate && Array.isArray(records)
      ? records.find(r => r.employee_id === row?.employee_id)
      : null;
    const targetRow = matchedRecord ? { ...row, ...matchedRecord } : (row || null);
    setManualTarget(targetRow);
    if (!options.keepTab) setManualTab('manual');
    setManualMsg(null);
    if (!options.fromAccountSelect) {
      setAccountSearch('');
      setAccountDropdownOpen(!targetRow);
    }
    const rowDate = isAccountPick
      ? (manualForm.date || getIstDate())
      : (targetRow?.date || targetRow?.attendance_date || (activeTab === 'today' && selectedDate) || getIstDate());
    const rowStatus = String(targetRow?.status || targetRow?.attendance_status || '').toUpperCase();
    setManualForm({
      date: rowDate,
      status: MANUAL_FORM_KEPT_STATUSES.includes(rowStatus) ? rowStatus : 'PRESENT',
      attendanceType: targetRow?.attendance_type || 'FULL_TIME',
      checkInTime: targetRow?.check_in_time ? formatIstTimeInput(targetRow.check_in_time) : '09:30',
      checkOutTime: targetRow?.check_out_time ? formatIstTimeInput(targetRow.check_out_time) : '',
      remarks: 'Manual attendance marked by Super Admin',
    });
    setExemptionForm({
      bypassLocation: true,
      bypassFace: false,
      duration: 'today',
      startDate: rowDate,
      endDate: rowDate,
      reason: 'Super Admin location exemption approved'
    });
    setManualModalOpen(true);
    loadAllAccounts();

    if (targetRow?.employee_id) {
      try {
        const res = await api.get(`/attendance/admin/employee/${targetRow.employee_id}/exemption`);
        if (res.data?.success && res.data?.data?.hasBypass) {
          const ex = res.data.data;
          setExemptionForm(prev => ({
            ...prev,
            bypassLocation: ex.bypassLocation,
            bypassFace: ex.bypassFace,
            startDate: ex.startDate ? ex.startDate.split('T')[0] : prev.startDate,
            endDate: ex.endDate ? ex.endDate.split('T')[0] : prev.endDate,
            reason: ex.reason || prev.reason
          }));
        }
      } catch {
        // Exemption record might not exist yet, which is expected
      }
    }
  };

  const handleSubmitManualAttendance = async () => {
    if (!manualTarget?.employee_id || manualSubmitting) return;
    setManualSubmitting(true);
    setManualMsg(null);
    try {
      const res = await api.post('/attendance/admin/manual-mark', {
        employeeId: manualTarget.employee_id,
        date: manualForm.date,
        status: manualForm.status,
        attendanceType: manualForm.attendanceType,
        checkInTime: manualForm.checkInTime,
        checkOutTime: manualForm.checkOutTime || null,
        remarks: manualForm.remarks
      });
      setManualMsg({ type: 'success', text: res.data?.message || 'Manual attendance marked successfully!' });
      setTimeout(() => {
        setManualModalOpen(false);
        if (activeTab === 'today') fetchTodayAttendance();
        else if (activeTab === 'history') fetchHistoryAttendance();
        else if (activeTab === 'reports') fetchReportsAttendance();
      }, 1200);
    } catch (err) {
      setManualMsg({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Failed to mark manual attendance'
      });
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleSubmitExemption = async () => {
    if (!manualTarget?.employee_id || manualSubmitting) return;
    setManualSubmitting(true);
    setManualMsg(null);

    let calculatedEnd = exemptionForm.endDate;
    const startObj = new Date(exemptionForm.startDate);
    if (exemptionForm.duration === 'today') {
      calculatedEnd = exemptionForm.startDate;
    } else if (exemptionForm.duration === '7days') {
      const endD = new Date(startObj);
      endD.setDate(endD.getDate() + 7);
      calculatedEnd = endD.toISOString().split('T')[0];
    } else if (exemptionForm.duration === '30days') {
      const endD = new Date(startObj);
      endD.setDate(endD.getDate() + 30);
      calculatedEnd = endD.toISOString().split('T')[0];
    } else if (exemptionForm.duration === 'permanent') {
      const endD = new Date(startObj);
      endD.setFullYear(endD.getFullYear() + 2);
      calculatedEnd = endD.toISOString().split('T')[0];
    }

    try {
      const res = await api.post(`/attendance/admin/employee/${manualTarget.employee_id}/exemption`, {
        bypassLocation: exemptionForm.bypassLocation,
        bypassFace: exemptionForm.bypassFace,
        startDate: exemptionForm.startDate,
        endDate: calculatedEnd,
        bypassReason: exemptionForm.reason
      });
      setManualMsg({
        type: 'success',
        text: res.data?.message || 'Verification exemption access granted successfully!'
      });
      setTimeout(() => {
        setManualModalOpen(false);
        if (activeTab === 'today') fetchTodayAttendance();
        else if (activeTab === 'history') fetchHistoryAttendance();
      }, 1200);
    } catch (err) {
      setManualMsg({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Failed to set verification exemption'
      });
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleOpenReAttendanceModal = (row) => {
    setReAttendanceTarget({ ...row, target_date: row.date || row.attendance_date || selectedDate });
    setReAttendanceMode('RESET_CHECKOUT');
    setReAttendanceMsg(null);
    setReAttendanceModalOpen(true);
  };

  const handleConfirmReAttendance = async () => {
    if (!reAttendanceTarget || reAttendanceLoading) return;
    setReAttendanceLoading(true);
    setReAttendanceMsg(null);
    try {
      const res = await api.post('/attendance/admin/re-attendance', {
        employeeId: reAttendanceTarget.employee_id,
        date: reAttendanceTarget.target_date,
        mode: reAttendanceMode
      });
      setReAttendanceMsg({ type: 'success', text: res.data?.message || 'Re-attendance granted successfully!' });
      setTimeout(() => {
        setReAttendanceModalOpen(false);
        if (activeTab === 'history') fetchHistoryAttendance();
        else if (activeTab === 'reports') fetchReportsAttendance();
        else fetchTodayAttendance();
      }, 1200);
    } catch (err) {
      setReAttendanceMsg({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Failed to grant re-attendance'
      });
    } finally {
      setReAttendanceLoading(false);
    }
  };

  const [todayData, setTodayData] = useState({
    date: '',
    summary: {
      totalEmployees: 0,
      totalPresent: 0,
      totalLate: 0,
      totalHalfDay: 0,
      totalLeave: 0,
      totalNotMarked: 0,
    },
    departments: [],
    pagination: { totalRecords: 0, currentPage: 1, totalPages: 1, limit: 20 },
    records: [],
  });

  const [historyData, setHistoryData] = useState({
    startDate: '',
    endDate: '',
    summary: {
      totalRecords: 0,
      totalPresent: 0,
      totalLate: 0,
      totalHalfDay: 0,
      totalLeave: 0,
      totalAbsent: 0,
      totalWorkingHoursFormatted: '0h 0m',
    },
    pagination: { totalRecords: 0, currentPage: 1, totalPages: 1, limit: 20 },
    records: [],
  });

  const [reportsData, setReportsData] = useState({
    startDate: '',
    endDate: '',
    summary: {
      total_records: 0,
      present_count: 0,
      late_count: 0,
      half_day_count: 0,
      leave_count: 0,
      absent_count: 0,
      total_working_duration: '0h 0m',
    },
    departments: [],
    pagination: { page: 1, limit: 25, total: 0, total_pages: 1 },
    data: [],
  });

  // Modal State for Detailed Employee Attendance & Daily Work Report
  const [selectedEmpDetail, setSelectedEmpDetail] = useState(null);
  const [empModalData, setEmpModalData] = useState(null);
  const [loadingModal, setLoadingModal] = useState(false);
  const [modalSelectedDate, setModalSelectedDate] = useState('');
  const [showMonthlyLog, setShowMonthlyLog] = useState(false);

  // Debounce search term
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 400);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  // Fetch Today's Attendance
  const fetchTodayAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/attendance/admin/today', {
        params: {
          date: selectedDate,
          search: debouncedSearch,
          status: statusFilter,
          department: departmentFilter,
          page,
          limit,
        },
      });

      if (res.data?.success) {
        setTodayData(res.data.data || {});
      }
    } catch (err) {
      console.error('Failed to fetch today attendance:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedDate, debouncedSearch, statusFilter, departmentFilter, page, limit]);

  // Fetch History Attendance
  const fetchHistoryAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/attendance/admin/history', {
        params: {
          include_missing: 1,
          startDate,
          endDate,
          search: debouncedSearch,
          status: statusFilter,
          department: departmentFilter,
          page,
          limit,
        },
      });

      if (res.data?.success) {
        setHistoryData(res.data.data || {});
      }
    } catch (err) {
      console.error('Failed to fetch attendance history:', err);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, debouncedSearch, statusFilter, departmentFilter, page, limit]);

  // Fetch Reports Attendance
  const fetchReportsAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/attendance/admin/reports', {
        params: {
          start_date: startDate,
          end_date: endDate,
          search: debouncedSearch,
          status: statusFilter,
          department: departmentFilter,
          source: sourceFilter,
          page,
          limit,
        },
      });

      if (res.data?.success) {
        // Backend returns camelCase (same shape as /history) — normalize to the
        // snake_case shape this tab's UI expects
        const d = res.data.data || {};
        setReportsData({
          ...d,
          data: d.records || [],
          departments: d.departments || [],
          summary: {
            total_records: d.summary?.totalRecords ?? 0,
            present_count: d.summary?.totalPresent ?? 0,
            late_count: d.summary?.totalLate ?? 0,
            half_day_count: d.summary?.totalHalfDay ?? 0,
            leave_count: d.summary?.totalLeave ?? 0,
            absent_count: d.summary?.totalAbsent ?? 0,
            total_working_duration: d.summary?.totalWorkingHoursFormatted || '0h 0m',
          },
          pagination: {
            page: d.pagination?.currentPage,
            total_pages: d.pagination?.totalPages,
            total: d.pagination?.totalRecords,
          },
        });
      }
    } catch (err) {
      console.error('Failed to fetch attendance reports:', err);
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, debouncedSearch, statusFilter, departmentFilter, sourceFilter, page, limit]);

  // Fetch Building Geofences
  const fetchBuildings = useCallback(async () => {
    setLoadingBuildings(true);
    try {
      const res = await api.get('/attendance/admin/buildings');
      if (res.data?.success) {
        setBuildingsList(res.data.data || []);
      }
    } catch (err) {
      console.error('Failed to fetch buildings:', err);
    } finally {
      setLoadingBuildings(false);
    }
  }, []);

  // Trigger API calls on tab/filter change
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    if (activeTab === 'today') {
      fetchTodayAttendance();
    } else if (activeTab === 'history') {
      fetchHistoryAttendance();
    } else if (activeTab === 'reports') {
      fetchReportsAttendance();
    } else if (activeTab === 'buildings') {
      fetchBuildings();
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [activeTab, fetchTodayAttendance, fetchHistoryAttendance, fetchReportsAttendance, fetchBuildings]);

  // Building Geofence CRUD Handlers
  const handleOpenAddBuilding = () => {
    setEditingBuilding(null);
    setBuildingForm({
      name: '',
      code: '',
      address: '',
      tolerance_meters: 10,
      polygon_coordinates: '18.619827, 73.874738\n18.619801, 73.874805\n18.619737, 73.874833\n18.619673, 73.874805\n18.619647, 73.874738\n18.619673, 73.874671\n18.619737, 73.874643\n18.619801, 73.874671',
      is_active: true
    });
    setBuildingActionMsg(null);
    setBuildingModalOpen(true);
  };

  const handleOpenEditBuilding = (b) => {
    setEditingBuilding(b);
    let coordStr = '';
    if (Array.isArray(b.polygon_coordinates)) {
      coordStr = b.polygon_coordinates.map(pt => `${pt[0]}, ${pt[1]}`).join('\n');
    }
    setBuildingForm({
      name: b.name || '',
      code: b.code || '',
      address: b.address || '',
      tolerance_meters: b.tolerance_meters || 35,
      polygon_coordinates: coordStr,
      is_active: b.is_active !== false
    });
    setBuildingActionMsg(null);
    setBuildingModalOpen(true);
  };

  const handleSaveBuilding = async (e) => {
    e.preventDefault();
    setSavingBuilding(true);
    setBuildingActionMsg(null);

    try {
      // Parse coordinates lines into [[lat, lng], ...]
      const lines = buildingForm.polygon_coordinates
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);

      const parsedCoords = [];
      for (const line of lines) {
        const parts = line.split(',').map(s => parseFloat(s.trim()));
        if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
          parsedCoords.push([parts[0], parts[1]]);
        }
      }

      if (parsedCoords.length < 3) {
        setBuildingActionMsg({ type: 'error', text: 'At least 3 valid polygon coordinates (latitude, longitude) are required.' });
        setSavingBuilding(false);
        return;
      }

      let codeVal = (buildingForm.code || '').trim().toUpperCase().replace(/\s+/g, '_');
      if (!codeVal && buildingForm.name.trim()) {
        codeVal = buildingForm.name.trim().toUpperCase().replace(/[^A-Z0-9]/g, '_');
      }

      const payload = {
        name: buildingForm.name.trim(),
        code: codeVal,
        address: buildingForm.address.trim(),
        tolerance_meters: Number(buildingForm.tolerance_meters) || 35,
        polygon_coordinates: parsedCoords,
        is_active: buildingForm.is_active
      };

      let res;
      if (editingBuilding?.id) {
        res = await api.put(`/attendance/admin/buildings/${editingBuilding.id}`, payload);
      } else {
        res = await api.post('/attendance/admin/buildings', payload);
      }

      if (res.data?.success) {
        setBuildingModalOpen(false);
        fetchBuildings();
      } else {
        setBuildingActionMsg({ type: 'error', text: res.data?.message || 'Failed to save building' });
      }
    } catch (err) {
      setBuildingActionMsg({ type: 'error', text: err.response?.data?.message || err.message || 'Error saving building' });
    } finally {
      setSavingBuilding(false);
    }
  };

  const handleDeleteBuilding = async (b) => {
    if (!window.confirm(`Are you sure you want to delete building "${b.name}"?`)) return;
    try {
      await api.delete(`/attendance/admin/buildings/${b.id}`);
      fetchBuildings();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete building');
    }
  };

  // Handle Export CSV/Excel
  const handleExport = async (format) => {
    if (exporting) return;
    if (!startDate || !endDate) {
      setExportMsg({ type: 'error', text: 'Please select both a start date and an end date.' });
      return;
    }
    if (startDate > endDate) {
      setExportMsg({ type: 'error', text: 'Start date must be on or before the end date.' });
      return;
    }
    setExporting(true);
    setExportMsg(null);
    try {
      const { data } = await api.get('/attendance/admin/reports/export', {
        params: {
          format,
          start_date: startDate,
          end_date: endDate,
          search: searchTerm.trim(),
          status: statusFilter,
          department: departmentFilter,
          source: sourceFilter,
        },
        responseType: 'blob',
        skipCache: true,
      });
      const filename = `attendance-report-${startDate}-to-${endDate}.${format}`;
      saveFile(data, filename);
      setExportMsg({ type: 'success', text: `${filename} is ready. Check your browser downloads.` });
    } catch (err) {
      console.error('Failed to export attendance report:', err);
      setExportMsg({ type: 'error', text: `Export failed: ${await readExportError(err)}` });
    } finally {
      setExporting(false);
    }
  };

  // Clicking a KPI card shows exactly the records it counts
  const selectKpi = (key) => {
    setStatusFilter(key);
    setPage(1);
  };

  // Reset Filters
  const handleResetFilters = () => {
    setSearchTerm('');
    setDebouncedSearch('');
    setStatusFilter('ALL');
    setDepartmentFilter('ALL');
    setSourceFilter('ALL');
    setEndDate(getIstDate());
    setStartDate(getIstDate(-30));
    setSelectedDate(getIstDate());
    setPage(1);
  };

  // Handle Employee Detail View / Daily Work Report
  const handleOpenEmpDetail = async (record, dateOverride) => {
    setSelectedEmpDetail(record);
    const targetDate = dateOverride || record.date || record.attendance_date || selectedDate;
    setModalSelectedDate(targetDate);
    setLoadingModal(true);
    try {
      const empId = record.employee_code || record.employee_id || record.employee_uuid;
      const res = await api.get(`/attendance/admin/employee/${empId}`, {
        params: { date: targetDate }
      });
      if (res.data?.success) {
        setEmpModalData(res.data.data);
      }
    } catch (err) {
      console.error('Failed to fetch employee attendance details:', err);
    } finally {
      setLoadingModal(false);
    }
  };

  const handleModalDateChange = (newDate) => {
    if (!newDate || !selectedEmpDetail) return;
    setModalSelectedDate(newDate);
    handleOpenEmpDetail(selectedEmpDetail, newDate);
  };

  // Helper formatting time strings
  const formatTime = (isoString) => {
    if (!isoString) return '-';
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return '-';
    }
  };

  const formatDateReadable = (dateStr) => {
    if (!dateStr) return '-';
    try {
      if (dateStr instanceof Date) {
        if (isNaN(dateStr.getTime())) return '-';
        return dateStr.toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
      }
      const str = String(dateStr).trim();
      const plainDateMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (plainDateMatch) {
        const [, year, month, day] = plainDateMatch;
        const d = new Date(Number(year), Number(month) - 1, Number(day));
        if (!isNaN(d.getTime())) {
          return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        }
      }
      const parsed = new Date(str);
      if (!isNaN(parsed.getTime())) {
        return parsed.toLocaleDateString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
      }
      return str;
    } catch {
      return '-';
    }
  };

  // Status Badge Rendering
  const renderStatusBadge = (status) => {
    const s = String(status || 'NOT_MARKED').toUpperCase();
    let bg;
    let color;
    let icon;
    let label = s.replace('_', ' ');

    switch (s) {
      case 'PART_TIME':
        bg = 'rgba(124, 58, 237, 0.15)';
        color = '#7C3AED';
        icon = <FaClock size={11} />;
        label = 'Part-Time';
        break;
      case 'FULL_TIME':
        bg = 'rgba(16, 185, 129, 0.15)';
        color = '#10B981';
        icon = <FaCheckCircle size={11} />;
        label = 'Full-Time';
        break;
      case 'PRESENT':
        bg = 'rgba(16, 185, 129, 0.15)';
        color = '#10B981';
        icon = <FaCheckCircle size={11} />;
        break;
      case 'LATE':
        bg = 'rgba(245, 158, 11, 0.15)';
        color = '#F59E0B';
        icon = <FaClock size={11} />;
        break;
      case 'HALF_DAY':
        bg = 'rgba(239, 68, 68, 0.15)';
        color = '#F97316';
        icon = <FaUserClock size={11} />;
        break;
      case 'LEAVE':
        bg = 'rgba(139, 92, 246, 0.15)';
        color = '#8B5CF6';
        icon = <FaUserTimes size={11} />;
        break;
      case 'ABSENT':
        bg = 'rgba(239, 68, 68, 0.15)';
        color = '#EF4444';
        icon = <FaTimesCircle size={11} />;
        break;
      case 'WEEKEND':
        bg = 'rgba(100, 116, 139, 0.15)';
        color = '#64748B';
        icon = <FaCalendarAlt size={11} />;
        break;
      case 'HOLIDAY':
        bg = 'rgba(14, 165, 233, 0.15)';
        color = '#0EA5E9';
        icon = <FaCalendarAlt size={11} />;
        break;
      case 'NOT_MARKED':
      default:
        bg = isDark ? 'rgba(255,255,255,0.08)' : '#F3F4F6';
        color = C.textLight;
        icon = <FaInfoCircle size={11} />;
        label = 'NOT MARKED';
        break;
    }

    return (
      <span style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        padding: '4px 10px',
        borderRadius: '20px',
        fontSize: '11px',
        fontWeight: 800,
        background: bg,
        color: color,
        textTransform: 'uppercase',
        letterSpacing: '0.4px',
        whiteSpace: 'nowrap'
      }}>
        {icon}
        {label}
      </span>
    );
  };

  // Active dataset getters based on tab
  const getActiveRecords = () => {
    if (activeTab === 'today') return todayData.records || [];
    if (activeTab === 'history') return historyData.records || [];
    return reportsData.data || [];
  };

  const getActivePagination = () => {
    if (activeTab === 'today') {
      return {
        currentPage: todayData.pagination?.currentPage || 1,
        totalPages: todayData.pagination?.totalPages || 1,
        totalRecords: todayData.pagination?.totalRecords || 0,
      };
    }
    if (activeTab === 'history') {
      return {
        currentPage: historyData.pagination?.currentPage || 1,
        totalPages: historyData.pagination?.totalPages || 1,
        totalRecords: historyData.pagination?.totalRecords || 0,
      };
    }
    return {
      currentPage: reportsData.pagination?.page || 1,
      totalPages: reportsData.pagination?.total_pages || 1,
      totalRecords: reportsData.pagination?.total || 0,
    };
  };

  const getDepartmentsList = () => {
    const list = todayData.departments || reportsData.departments || [];
    return Array.from(new Set(list)).sort();
  };

  const records = getActiveRecords();
  const activePagination = getActivePagination();
  const departments = getDepartmentsList();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', paddingBottom: '40px' }}>
      
      {/* ── HEADER ── */}
      <div style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'flex-start' : 'center',
        justifyContent: 'space-between',
        gap: '16px',
        background: C.card,
        padding: '20px 24px',
        borderRadius: '16px',
        border: `1px solid ${C.border}`,
        boxShadow: '0 4px 20px rgba(0,0,0,0.04)'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '42px', height: '42px', borderRadius: '12px',
              background: `linear-gradient(135deg, ${C.teal} 0%, #059669 100%)`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: '#fff', fontSize: '20px', boxShadow: `0 4px 12px ${C.teal}35`
            }}>
              <FaCalendarAlt />
            </div>
            <div>
              <h1 style={{ fontSize: '22px', fontWeight: 900, color: C.text, margin: 0 }}>
                Super Admin Attendance Dashboard
              </h1>
              <p style={{ fontSize: '13px', color: C.textLight, margin: '2px 0 0 0' }}>
                Authoritative employee attendance monitoring, verification history & report exports (Asia/Kolkata)
              </p>
            </div>
          </div>
        </div>

        {/* Action Controls & Tab Switcher */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
          <button
            onClick={() => { setActiveTab('today'); if (HISTORY_ONLY_STATUSES.includes(statusFilter)) setStatusFilter('ALL'); setPage(1); }}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: activeTab === 'today' ? C.teal : C.inputBg,
              color: activeTab === 'today' ? '#fff' : C.text,
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: activeTab === 'today' ? `0 4px 12px ${C.teal}30` : 'none',
              transition: 'all 0.2s'
            }}
          >
            <FaClock /> Today's Overview
          </button>

          <button
            onClick={() => { setActiveTab('history'); if (statusFilter === 'NOT_MARKED') setStatusFilter('ALL'); setPage(1); }}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: activeTab === 'history' ? C.teal : C.inputBg,
              color: activeTab === 'history' ? '#fff' : C.text,
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: activeTab === 'history' ? `0 4px 12px ${C.teal}30` : 'none',
              transition: 'all 0.2s'
            }}
          >
            <FaCalendarAlt /> History
          </button>

          <button
            onClick={() => { setActiveTab('reports'); if (statusFilter === 'NOT_MARKED' || HISTORY_ONLY_STATUSES.includes(statusFilter)) setStatusFilter('ALL'); setPage(1); }}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: activeTab === 'reports' ? C.teal : C.inputBg,
              color: activeTab === 'reports' ? '#fff' : C.text,
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: activeTab === 'reports' ? `0 4px 12px ${C.teal}30` : 'none',
              transition: 'all 0.2s'
            }}
          >
            <FaFileDownload /> Reports & Export
          </button>

          <button
            onClick={() => { setActiveTab('buildings'); setPage(1); }}
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: activeTab === 'buildings' ? C.teal : C.inputBg,
              color: activeTab === 'buildings' ? '#fff' : C.text,
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: activeTab === 'buildings' ? `0 4px 12px ${C.teal}30` : 'none',
              transition: 'all 0.2s'
            }}
          >
            <FaBuilding /> Office Buildings & Geofences
          </button>

          <button
            onClick={() => handleOpenManualModal(null)}
            title="Mark Attendance Manually & Configure Verification Exemption"
            style={{
              padding: '9px 16px',
              borderRadius: '10px',
              border: 'none',
              background: '#10B981',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 8px rgba(16, 185, 129, 0.25)',
              transition: 'all 0.2s'
            }}
          >
            <FaUserCheck size={13} /> Mark Attendance Manually
          </button>

          <button
            onClick={() => {
              if (activeTab === 'today') fetchTodayAttendance();
              else if (activeTab === 'history') fetchHistoryAttendance();
              else if (activeTab === 'reports') fetchReportsAttendance();
              else if (activeTab === 'buildings') fetchBuildings();
            }}
            title="Refresh Data"
            style={{
              padding: '9px',
              borderRadius: '10px',
              border: `1px solid ${C.border}`,
              background: C.card,
              color: C.text,
              fontSize: '14px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <FaSync className={(loading || loadingBuildings) ? 'fa-spin' : ''} />
          </button>
        </div>
      </div>

      {/* ── CONDITIONAL RENDERING: BUILDINGS TAB OR ATTENDANCE METRICS ── */}
      {activeTab === 'buildings' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Header Card */}
          <div style={{
            background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px',
            padding: '20px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            flexWrap: 'wrap', gap: '16px'
          }}>
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: '0 0 4px' }}>
                Configured Office Buildings & Geofence Boundaries
              </h2>
              <p style={{ fontSize: '13px', color: C.textLight, margin: 0 }}>
                Attendance verification is strictly validated against these physical building 4-corner GPS polygon boundaries.
              </p>
            </div>
            <button
              onClick={handleOpenAddBuilding}
              style={{
                padding: '10px 18px',
                borderRadius: '10px',
                border: 'none',
                background: C.teal,
                color: '#fff',
                fontSize: '13.5px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: `0 4px 12px ${C.teal}35`
              }}
            >
              <FaPlus /> Add Office Building
            </button>
          </div>

          {/* Buildings List / Grid */}
          {loadingBuildings ? (
            <div style={{ padding: '60px', textAlign: 'center', background: C.card, borderRadius: '16px', border: `1px solid ${C.border}` }}>
              <LoadingLogo message="Loading building geofences..." />
            </div>
          ) : buildingsList.length === 0 ? (
            <div style={{ padding: '48px', textAlign: 'center', background: C.card, borderRadius: '16px', border: `1px solid ${C.border}` }}>
              <FaBuilding size={36} color={C.textLight} style={{ marginBottom: '12px' }} />
              <h3 style={{ fontSize: '16px', fontWeight: 800, color: C.text, margin: '0 0 6px' }}>No Office Buildings Configured</h3>
              <p style={{ fontSize: '13px', color: C.textLight, margin: '0 0 16px' }}>Add your first office building with 4-corner GPS polygon coordinates.</p>
              <button
                onClick={handleOpenAddBuilding}
                style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: C.teal, color: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                <FaPlus /> Add Building
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(380px, 1fr))', gap: '16px' }}>
              {buildingsList.map((b) => {
                const coords = Array.isArray(b.polygon_coordinates)
                  ? b.polygon_coordinates
                  : typeof b.polygon_coordinates === 'string'
                  ? JSON.parse(b.polygon_coordinates || '[]')
                  : [];

                return (
                  <div key={b.id || b.code} style={{
                    background: C.card,
                    border: `1px solid ${C.border}`,
                    borderRadius: '16px',
                    padding: '20px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '16px',
                    boxShadow: '0 2px 10px rgba(0,0,0,0.02)'
                  }}>
                    <div>
                      {/* Top Row: Name & Status */}
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                        <div>
                          <h3 style={{ fontSize: '16px', fontWeight: 900, color: C.text, margin: 0 }}>
                            {b.name}
                          </h3>
                          <span style={{ fontSize: '11.5px', fontFamily: 'monospace', fontWeight: 700, color: C.teal }}>
                            {b.code}
                          </span>
                        </div>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 800,
                          padding: '3px 10px',
                          borderRadius: '20px',
                          background: b.is_active !== false ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                          color: b.is_active !== false ? '#10B981' : '#EF4444'
                        }}>
                          {b.is_active !== false ? '● ACTIVE' : '○ INACTIVE'}
                        </span>
                      </div>

                      {/* Address & Tolerance */}
                      {b.address && (
                        <p style={{ fontSize: '12.5px', color: C.textMid, margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <FaMapMarkerAlt size={12} color={C.teal} /> {b.address}
                        </p>
                      )}

                      <div style={{
                        background: C.inputBg,
                        borderRadius: '8px',
                        padding: '8px 12px',
                        fontSize: '12px',
                        color: C.textMid,
                        marginBottom: '12px',
                        display: 'flex',
                        justifyContent: 'space-between'
                      }}>
                        <span style={{ fontWeight: 600 }}>Boundary Tolerance:</span>
                        <span style={{ fontWeight: 800, color: C.text }}>{b.tolerance_meters || 35} meters</span>
                      </div>

                      {/* 4-Corner Polygon Coordinates */}
                      <div>
                        <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px', display: 'block', marginBottom: '6px' }}>
                          POLYGON BOUNDARY CORNERS ({coords.length} POINTS)
                        </span>
                        <div style={{
                          background: C.inputBg,
                          borderRadius: '8px',
                          padding: '10px 12px',
                          fontFamily: 'monospace',
                          fontSize: '11.5px',
                          color: C.text,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '4px'
                        }}>
                          {coords.map((pt, idx) => (
                            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: idx < coords.length - 1 ? `1px solid ${C.border}` : 'none', paddingBottom: idx < coords.length - 1 ? '3px' : '0' }}>
                              <span style={{ color: C.textLight, fontWeight: 700 }}>Point {idx + 1}:</span>
                              <span style={{ fontWeight: 700, color: C.teal }}>{Number(pt[0]).toFixed(6)}, {Number(pt[1]).toFixed(6)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div style={{ display: 'flex', gap: '8px', paddingTop: '12px', borderTop: `1px solid ${C.border}` }}>
                      <button
                        onClick={() => handleOpenEditBuilding(b)}
                        style={{
                          flex: 1,
                          padding: '8px 12px',
                          borderRadius: '8px',
                          border: `1px solid ${C.border}`,
                          background: C.inputBg,
                          color: C.text,
                          fontSize: '12.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <FaEdit size={12} /> Edit
                      </button>
                      <button
                        onClick={() => handleDeleteBuilding(b)}
                        style={{
                          padding: '8px 14px',
                          borderRadius: '8px',
                          border: 'none',
                          background: 'rgba(239, 68, 68, 0.1)',
                          color: '#EF4444',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px'
                        }}
                      >
                        <FaTrash size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
      {/* ── METRIC CARDS OVERVIEW ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : activeTab === 'history' || activeTab === 'reports' ? 'repeat(7, 1fr)' : 'repeat(6, 1fr)',
        gap: '14px'
      }}>
        {/* Total Employees / Total Records */}
        <div {...kpiCardProps(statusFilter === 'ALL', () => selectKpi('ALL'))} style={{
          background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
          padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', ...kpiCardStyle(statusFilter === 'ALL', C.teal) }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>
              {activeTab === 'today' ? 'TOTAL EMPLOYEES' : 'TOTAL RECORDS'}
            </span>
            <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: `${C.teal}15`, color: C.teal, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FaUsers size={14} />
            </div>
          </div>
          <div style={{ fontSize: '24px', fontWeight: 900, color: C.text }}>
            {activeTab === 'today' 
              ? (todayData.summary?.totalEmployees ?? 0)
              : activeTab === 'history'
              ? (historyData.summary?.totalRecords ?? 0)
              : (reportsData.summary?.total_records ?? 0)}
          </div>
          <span style={{ fontSize: '11px', color: C.textLight }}>
            {activeTab === 'today' ? 'Active System Population' : activeTab === 'history' ? 'Excludes Weekends & Holidays' : 'Filtered Attendance Logs'}
          </span>
        </div>

        {/* Present */}
        <div {...kpiCardProps(statusFilter === 'PRESENT', () => selectKpi('PRESENT'))} style={{
          background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
          padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', ...kpiCardStyle(statusFilter === 'PRESENT', '#10B981') }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#10B981', letterSpacing: '0.5px' }}>
              PRESENT
            </span>
            <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FaUserCheck size={14} />
            </div>
          </div>
          <div style={{ fontSize: '24px', fontWeight: 900, color: '#10B981' }}>
            {activeTab === 'today'
              ? (todayData.summary?.totalPresent ?? 0)
              : activeTab === 'history'
              ? (historyData.summary?.totalPresent ?? 0)
              : (reportsData.summary?.present_count ?? 0)}
          </div>
          <span style={{ fontSize: '11px', color: C.textLight }}>Verified Check-Ins</span>
        </div>

        {/* Late */}
        <div {...kpiCardProps(statusFilter === 'LATE', () => selectKpi('LATE'))} style={{
          background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
          padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', ...kpiCardStyle(statusFilter === 'LATE', '#F59E0B') }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#F59E0B', letterSpacing: '0.5px' }}>
              LATE
            </span>
            <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FaClock size={14} />
            </div>
          </div>
          <div style={{ fontSize: '24px', fontWeight: 900, color: '#F59E0B' }}>
            {activeTab === 'today'
              ? (todayData.summary?.totalLate ?? 0)
              : activeTab === 'history'
              ? (historyData.summary?.totalLate ?? 0)
              : (reportsData.summary?.late_count ?? 0)}
          </div>
          <span style={{ fontSize: '11px', color: C.textLight }}>Late Arrivals</span>
        </div>

        {/* Half Day */}
        <div {...kpiCardProps(statusFilter === 'HALF_DAY', () => selectKpi('HALF_DAY'))} style={{
          background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
          padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', ...kpiCardStyle(statusFilter === 'HALF_DAY', '#F97316') }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#F97316', letterSpacing: '0.5px' }}>
              HALF DAY
            </span>
            <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: 'rgba(249, 115, 22, 0.15)', color: '#F97316', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FaUserClock size={14} />
            </div>
          </div>
          <div style={{ fontSize: '24px', fontWeight: 900, color: '#F97316' }}>
            {activeTab === 'today'
              ? (todayData.summary?.totalHalfDay ?? 0)
              : activeTab === 'history'
              ? (historyData.summary?.totalHalfDay ?? 0)
              : (reportsData.summary?.half_day_count ?? 0)}
          </div>
          <span style={{ fontSize: '11px', color: C.textLight }}>Partial Shifts</span>
        </div>

        {/* Leave */}
        <div {...kpiCardProps(statusFilter === 'LEAVE', () => selectKpi('LEAVE'))} style={{
          background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
          padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', ...kpiCardStyle(statusFilter === 'LEAVE', '#8B5CF6') }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#8B5CF6', letterSpacing: '0.5px' }}>
              LEAVE
            </span>
            <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: 'rgba(139, 92, 246, 0.15)', color: '#8B5CF6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FaUserTimes size={14} />
            </div>
          </div>
          <div style={{ fontSize: '24px', fontWeight: 900, color: '#8B5CF6' }}>
            {activeTab === 'today'
              ? (todayData.summary?.totalLeave ?? 0)
              : activeTab === 'history'
              ? (historyData.summary?.totalLeave ?? 0)
              : (reportsData.summary?.leave_count ?? 0)}
          </div>
          <span style={{ fontSize: '11px', color: C.textLight }}>Approved Absence</span>
        </div>

        {/* Absent (History & Reports) */}
        {(activeTab === 'history' || activeTab === 'reports') && (
          <div {...kpiCardProps(statusFilter === 'ABSENT', () => selectKpi('ABSENT'))} style={{
            background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
            padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px', ...kpiCardStyle(statusFilter === 'ABSENT', '#EF4444') }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#EF4444', letterSpacing: '0.5px' }}>
                ABSENT
              </span>
              <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.15)', color: '#EF4444', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <FaTimesCircle size={14} />
              </div>
            </div>
            <div style={{ fontSize: '24px', fontWeight: 900, color: '#EF4444' }}>
              {activeTab === 'history' ? (historyData.summary?.totalAbsent ?? 0) : (reportsData.summary?.absent_count ?? 0)}
            </div>
            <span style={{ fontSize: '11px', color: C.textLight }}>Unmarked Working Days</span>
          </div>
        )}

        {/* Not Marked / Working Hours */}
        <div {...(activeTab === 'today' ? kpiCardProps(statusFilter === 'NOT_MARKED', () => selectKpi('NOT_MARKED')) : {})} style={{
          background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
          padding: '16px', display: 'flex', flexDirection: 'column', gap: '6px',
          ...(activeTab === 'today' ? kpiCardStyle(statusFilter === 'NOT_MARKED', C.textMid) : {})
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>
              {activeTab === 'today' ? 'NOT MARKED' : 'WORKING DURATION'}
            </span>
            <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: `${C.border}`, color: C.textMid, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FaInfoCircle size={14} />
            </div>
          </div>
          <div style={{ fontSize: activeTab === 'today' ? '24px' : '20px', fontWeight: 900, color: C.text }}>
            {activeTab === 'today'
              ? (todayData.summary?.totalNotMarked ?? 0)
              : activeTab === 'history'
              ? (historyData.summary?.totalWorkingHoursFormatted || '0h 0m')
              : (reportsData.summary?.total_working_duration || '0h 0m')}
          </div>
          <span style={{ fontSize: '11px', color: C.textLight }}>
            {activeTab === 'today' ? 'Pending Check-In' : 'Aggregated Duration'}
          </span>
        </div>
      </div>

      {/* ── CONTROLS & FILTER BAR ── */}
      <div style={{
        background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
        padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px'
      }}>
        {/* Quick Date Presets Bar (History & Reports Tabs) */}
        {activeTab !== 'today' && activeTab !== 'buildings' && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            paddingBottom: '12px',
            borderBottom: `1px solid ${C.border}`
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: C.textLight, display: 'flex', alignItems: 'center', gap: '5px' }}>
                <FaCalendarAlt size={12} color={C.teal} /> Quick Presets:
              </span>

              {/* Dynamic Period Presets: Day / Week / Month */}
              {[
                { label: 'Today', days: 0 },
                { label: 'This Week', days: 6 },
                { label: 'This Month', days: 29 },
              ].map((preset) => {
                const s = getIstDate(-preset.days);
                const e = getIstDate();
                const isActive = startDate === s && endDate === e;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setStartDate(s);
                      setEndDate(e);
                      setPage(1);
                    }}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '20px',
                      border: isActive ? `1.5px solid ${C.teal}` : `1px solid ${C.border}`,
                      background: isActive ? `${C.teal}20` : C.inputBg,
                      color: isActive ? C.teal : C.text,
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      boxShadow: isActive ? `0 2px 8px ${C.teal}25` : 'none',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span>{preset.label}</span>
                  </button>
                );
              })}

              {/* Last 30 Days */}
              <button
                type="button"
                onClick={() => {
                  setEndDate(getIstDate());
                  setStartDate(getIstDate(-30));
                  setPage(1);
                }}
                style={{
                  padding: '6px 14px',
                  borderRadius: '20px',
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: C.text,
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                Last 30 Days
              </button>
            </div>

            {/* Active Range Indicator Pill */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
              fontWeight: 800,
              color: C.teal,
              background: `${C.teal}15`,
              padding: '5px 12px',
              borderRadius: '8px',
              border: `1px solid ${C.teal}30`
            }}>
              <span>Period:</span>
              <span style={{ color: C.text }}>{startDate} to {endDate}</span>
            </div>
          </div>
        )}

        <div style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? '1fr' : activeTab === 'reports' ? 'repeat(5, 1fr)' : 'repeat(4, 1fr)',
          gap: '14px'
        }}>
          {/* Search Input */}
          <div style={{ position: 'relative' }}>
            <FaSearch style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: C.textLight, fontSize: '13px' }} />
            <input
              type="text"
              placeholder="Search name, code, email, mobile..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px 9px 34px',
                borderRadius: '8px',
                border: `1px solid ${C.border}`,
                background: C.inputBg,
                color: C.text,
                fontSize: '13px',
                fontWeight: 600,
                outline: 'none'
              }}
            />
          </div>

          {/* Date Picker (Today Tab) or Start-End Date (History / Reports Tab) */}
          {activeTab === 'today' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label style={{ fontSize: '12px', fontWeight: 800, color: C.textLight, whiteSpace: 'nowrap' }}>Date:</label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => { setSelectedDate(e.target.value); setPage(1); }}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: C.text,
                  fontSize: '13px',
                  fontWeight: 700,
                  outline: 'none'
                }}
              />
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="date"
                value={startDate}
                onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
                style={{
                  width: '100%',
                  padding: '9px 10px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: C.text,
                  fontSize: '12px',
                  fontWeight: 700,
                  outline: 'none'
                }}
              />
              <span style={{ fontSize: '12px', color: C.textLight }}>to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
                style={{
                  width: '100%',
                  padding: '9px 10px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: C.text,
                  fontSize: '12px',
                  fontWeight: 700,
                  outline: 'none'
                }}
              />
            </div>
          )}

          {/* Status Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ fontSize: '12px', fontWeight: 800, color: C.textLight, whiteSpace: 'nowrap' }}>Status:</label>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: `1px solid ${C.border}`,
                background: C.inputBg,
                color: C.text,
                fontSize: '13px',
                fontWeight: 700,
                outline: 'none'
              }}
            >
              <option value="ALL">All Statuses</option>
              <option value="PRESENT">Present</option>
              <option value="FULL_TIME">Full-Time (Before 7 PM)</option>
              <option value="PART_TIME">Part-Time (7 PM & After)</option>
              <option value="LATE">Late</option>
              <option value="HALF_DAY">Half Day</option>
              <option value="LEAVE">Leave</option>
              <option value="ABSENT">Absent</option>
              {activeTab !== 'reports' && <option value="NOT_MARKED">Not Marked</option>}
              {activeTab === 'history' && <option value="WEEKEND">Weekend</option>}
              {activeTab === 'history' && <option value="HOLIDAY">Holiday</option>}
            </select>
          </div>

          {/* Department Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ fontSize: '12px', fontWeight: 800, color: C.textLight, whiteSpace: 'nowrap' }}>Dept:</label>
            <select
              value={departmentFilter}
              onChange={(e) => { setDepartmentFilter(e.target.value); setPage(1); }}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: `1px solid ${C.border}`,
                background: C.inputBg,
                color: C.text,
                fontSize: '13px',
                fontWeight: 700,
                outline: 'none'
              }}
            >
              <option value="ALL">All Departments</option>
              {departments.map(dept => (
                <option key={dept} value={dept}>{dept}</option>
              ))}
            </select>
          </div>

          {/* Source Filter (Only on Reports Tab) */}
          {activeTab === 'reports' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label style={{ fontSize: '12px', fontWeight: 800, color: C.textLight, whiteSpace: 'nowrap' }}>Source:</label>
              <select
                value={sourceFilter}
                onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: C.text,
                  fontSize: '13px',
                  fontWeight: 700,
                  outline: 'none'
                }}
              >
                <option value="ALL">All Sources</option>
                <option value="WEB">Web Platform</option>
                <option value="MOBILE">Mobile App</option>
                <option value="SUPER_ADMIN_MANUAL">Marked by Admin</option>
                <option value="SYSTEM">No Record (Absent)</option>
              </select>
            </div>
          )}
        </div>

        {/* Export & Reset Action Toolbar (Reports Tab) */}
        {activeTab === 'reports' && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: `1px solid ${C.border}`,
            paddingTop: '12px',
            flexWrap: 'wrap',
            gap: '10px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                onClick={() => fetchReportsAttendance()}
                disabled={loading}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: `1px solid ${C.teal}`,
                  background: C.teal,
                  color: '#fff',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FaFilter size={11} /> Apply Filters
              </button>

              <button
                onClick={handleResetFilters}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: C.text,
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <FaRedo size={11} /> Reset
              </button>
            </div>

            {canExport && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                onClick={() => handleExport('csv')}
                disabled={exporting}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#059669',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: exporting ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 8px rgba(5, 150, 105, 0.25)'
                }}
              >
                <FaFileCsv size={13} /> {exporting ? 'Exporting...' : 'Export CSV'}
              </button>

              <button
                onClick={() => handleExport('xlsx')}
                disabled={exporting}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#1D4ED8',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: exporting ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 8px rgba(29, 78, 216, 0.25)'
                }}
              >
                <FaFileExcel size={13} /> {exporting ? 'Exporting...' : 'Export Excel'}
              </button>
            </div>
            )}
          </div>
        )}
        {activeTab === 'reports' && exportMsg && (
          <div role={exportMsg.type === 'error' ? 'alert' : 'status'} style={{
            padding: '10px 14px',
            borderRadius: '8px',
            fontSize: '12.5px',
            fontWeight: 700,
            color: C.text,
            border: `1px solid ${exportMsg.type === 'error' ? '#EF4444' : '#059669'}`,
            background: exportMsg.type === 'error' ? 'rgba(239, 68, 68, 0.1)' : 'rgba(5, 150, 105, 0.1)'
          }}>
            {exportMsg.text}
          </div>
        )}
      </div>

      {/* ── SPECIAL BANNER FOR 18 SEP - 30 SEP REPORT ── */}
      {activeTab === 'reports' && startDate === '2026-09-18' && endDate === '2026-09-30' && (
        <div style={{
          background: isDark
            ? 'linear-gradient(135deg, rgba(13, 148, 136, 0.2), rgba(37, 99, 235, 0.15))'
            : 'linear-gradient(135deg, #ECFDF5, #EFF6FF)',
          border: '1.5px solid rgba(13, 148, 136, 0.35)',
          borderRadius: '14px',
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
          boxShadow: '0 4px 14px rgba(13, 148, 136, 0.08)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{
              width: '42px',
              height: '42px',
              borderRadius: '12px',
              background: '#0D9488',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow: '0 4px 10px rgba(13, 148, 136, 0.3)'
            }}>
              <FaCalendarAlt size={20} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '15px', fontWeight: 900, color: C.text }}>
                  Employee Attendance Report: 18 Sep 2026 – 30 Sep 2026
                </span>
                <span style={{
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: '#0D9488',
                  color: '#FFFFFF',
                  fontSize: '11px',
                  fontWeight: 800
                }}>
                  ACTIVE REPORT
                </span>
              </div>
              <div style={{ fontSize: '12.5px', color: C.textLight, marginTop: '2px' }}>
                Total Records: <strong style={{ color: C.text }}>{reportsData.summary?.total_records || 0}</strong> | Present: <strong style={{ color: '#10B981' }}>{reportsData.summary?.present_count || 0}</strong> | Working Duration: <strong style={{ color: C.text }}>{reportsData.summary?.total_working_duration || '0h 0m'}</strong>
              </div>
            </div>
          </div>

          {canExport && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              onClick={() => handleExport('xlsx')}
              disabled={exporting}
              style={{
                padding: '9px 18px',
                borderRadius: '8px',
                border: 'none',
                background: '#1D4ED8',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 800,
                cursor: exporting ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 2px 8px rgba(29, 78, 216, 0.3)'
              }}
            >
              <FaFileExcel size={14} /> {exporting ? 'Generating...' : 'Download Excel (.xlsx)'}
            </button>
            <button
              onClick={() => handleExport('csv')}
              disabled={exporting}
              style={{
                padding: '9px 18px',
                borderRadius: '8px',
                border: 'none',
                background: '#059669',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 800,
                cursor: exporting ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 2px 8px rgba(5, 150, 105, 0.3)'
              }}
            >
              <FaFileCsv size={14} /> {exporting ? 'Generating...' : 'Download CSV (.csv)'}
            </button>
          </div>
          )}
        </div>
      )}

      {/* ── HISTORY: WHY MISSING DATES ARE NOT SHOWN ── */}
      {activeTab === 'history' && !loading && (historyData.missingDates?.applied === false || (HISTORY_ONLY_STATUSES.includes(statusFilter) && historyData.missingDates?.includesNonWorkingDays === false)) && (
        <div style={{
          background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.4)', borderRadius: '12px',
          padding: '12px 16px', fontSize: '13px', fontWeight: 600, color: C.text, display: 'flex', alignItems: 'center', gap: '8px'
        }}>
          <FaInfoCircle size={14} color="#F59E0B" style={{ flexShrink: 0 }} />
          {historyData.missingDates?.applied === false
            ? `Showing saved attendance only. Absent dates are filled in for up to ${historyData.missingDates.maxDays} days${historyData.missingDates.maxDays < 92 ? ' (92 days with a search or department)' : ''}: shorten the date range to see them.`
            : 'Search for an employee to see weekend and holiday dates.'}
        </div>
      )}

      {/* ── MAIN ATTENDANCE TABLE ── */}
      <div style={{
        background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px',
        overflow: 'hidden', boxShadow: '0 4px 20px rgba(0,0,0,0.03)'
      }}>
        {loading ? (
          <div style={{ padding: '60px 20px', textAlign: 'center' }}>
            <LoadingLogo message="Fetching attendance records..." />
          </div>
        ) : records.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign: 'center', color: C.textLight }}>
            <FaUserTimes size={44} style={{ marginBottom: '12px', opacity: 0.5 }} />
            <h3 style={{ fontSize: '16px', fontWeight: 800, color: C.text, margin: '0 0 4px 0' }}>
              No Attendance Records Found
            </h3>
            <p style={{ fontSize: '13px', margin: 0 }}>
              No employee records match the selected date, status or search parameters.
            </p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: isDark ? 'rgba(255,255,255,0.03)' : '#F9FAFB', borderBottom: `1px solid ${C.border}` }}>
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>EMPLOYEE</th>
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>DEPT & DESIGNATION</th>
                  {activeTab !== 'today' && (
                    <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>DATE</th>
                  )}
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>START WORK</th>
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>END WORK</th>
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>WORK DURATION</th>
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>VERIFICATION</th>
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>ENVIRONMENT</th>
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px' }}>STATUS</th>
                  <th style={{ padding: '12px 16px', fontSize: '11px', fontWeight: 800, color: C.textLight, letterSpacing: '0.5px', textAlign: 'right' }}>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {records.map((row, idx) => (
                  <tr 
                    key={`${row.employee_id || row.employee_code || idx}_${row.date || row.attendance_date || selectedDate}_${row.attendance_id || 'unmarked'}`}
                    style={{ borderBottom: `1px solid ${C.border}`, transition: 'background 0.15s ease' }}
                  >
                    {/* Employee Profile */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{
                          width: '36px', height: '36px', borderRadius: '50%',
                          background: `${C.teal}20`, color: C.teal,
                          fontWeight: 900, fontSize: '14px',
                          display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                          {(row.employee_name || row.full_name) ? (row.employee_name || row.full_name)[0].toUpperCase() : 'E'}
                        </div>
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 800, color: C.text }}>
                            {row.employee_name || row.full_name}
                          </div>
                          <div style={{ fontSize: '11.5px', color: C.teal, fontWeight: 700 }}>
                            {row.employee_code || row.employee_id}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Department & Designation */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: C.text }}>
                        {row.department || 'General'}
                      </div>
                      <div style={{ fontSize: '11.5px', color: C.textLight }}>
                        {row.designation || 'Employee'}
                      </div>
                    </td>

                    {/* History / Report Date */}
                    {activeTab !== 'today' && (
                      <td style={{ padding: '14px 16px', fontSize: '13px', fontWeight: 700, color: C.text }}>
                        {formatDateReadable(row.date || row.attendance_date)}
                      </td>
                    )}

                    {/* Check In */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: row.check_in_time ? C.text : C.textLight }}>
                        {formatTime(row.check_in_time)}
                      </div>
                      {row.source && !row.is_missing && (
                        <span style={{ fontSize: '10.5px', color: C.textLight, textTransform: 'uppercase' }}>
                          via {row.source}
                        </span>
                      )}
                    </td>

                    {/* Check Out */}
                    <td style={{ padding: '14px 16px', fontSize: '13px', fontWeight: 700, color: row.check_out_time ? C.text : C.textLight }}>
                      {formatTime(row.check_out_time)}
                    </td>

                    {/* Duration */}
                    <td style={{ padding: '14px 16px', fontSize: '13px', fontWeight: 700, color: C.text }}>
                      {row.duration_display || row.duration || '-'}
                    </td>

                    {/* Verification Status */}
                    <td style={{ padding: '14px 16px' }}>
                      {row.verification_status === 'VERIFIED' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                            fontSize: '11px', fontWeight: 800, color: '#10B981',
                            background: 'rgba(16, 185, 129, 0.1)', padding: '2px 8px', borderRadius: '12px',
                            width: 'fit-content'
                          }}>
                            <FaShieldAlt size={10} /> VERIFIED
                          </span>
                          {row.verification_reference && (
                            <span style={{ fontSize: '10px', color: C.textLight, fontFamily: 'monospace' }}>
                              {row.verification_reference}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span style={{ fontSize: '12px', color: C.textLight }}>-</span>
                      )}
                    </td>

                    {/* Office Environment */}
                    <td style={{ padding: '14px 16px' }}>
                      {(row.environment_code || row.matched_environment_code) ? (
                        <span style={{
                          display: 'inline-flex', alignItems: 'center', gap: '4px',
                          fontSize: '11.5px', fontWeight: 700, color: C.textMid
                        }}>
                          <FaBuilding size={11} color={C.teal} />
                          {row.environment_code || row.matched_environment_code}
                        </span>
                      ) : (
                        <span style={{ fontSize: '12px', color: C.textLight }}>-</span>
                      )}
                    </td>

                    {/* Status Badge */}
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                        {renderStatusBadge(row.status || row.attendance_status)}
                        {row.attendance_type === 'PART_TIME' && (row.status !== 'PART_TIME' && row.attendance_status !== 'PART_TIME') && (
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', gap: '3px',
                            padding: '2px 6px', borderRadius: '4px',
                            background: 'rgba(124, 58, 237, 0.12)', color: '#7C3AED',
                            fontSize: '10.5px', fontWeight: 800
                          }}>
                            <FaClock size={9} /> Part-Time
                          </span>
                        )}
                        {row.is_re_attendance && (
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', gap: '3px',
                            padding: '2px 6px', borderRadius: '4px',
                            background: 'rgba(13, 148, 136, 0.12)', color: C.teal,
                            fontSize: '10.5px', fontWeight: 800
                          }}>
                            <FaRedo size={9} /> Re-Attended
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Actions */}
                    <td style={{ padding: '14px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        onClick={() => handleOpenEmpDetail(row)}
                        title="View Daily Work Report"
                        style={{
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: `1px solid ${C.teal}40`,
                          background: `${C.teal}12`,
                          color: C.teal,
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          transition: 'all 0.2s'
                        }}
                      >
                        <FaFileAlt size={12} color={C.teal} /> Report
                      </button>
                      <button
                        onClick={() => handleOpenReAttendanceModal(row)}
                        disabled={Boolean(row.is_missing)}
                        title={row.is_missing ? 'No attendance saved for this date: use Manual / Exemption' : 'Grant Re-Attendance (Reopen Day or Fresh Reset)'}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: `1px solid rgba(13, 148, 136, 0.4)`,
                          background: 'rgba(13, 148, 136, 0.1)',
                          color: C.teal,
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: row.is_missing ? 'not-allowed' : 'pointer',
                          opacity: row.is_missing ? 0.45 : 1,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          transition: 'all 0.2s',
                          marginLeft: '6px'
                        }}
                      >
                        <FaRedo size={11} /> Re-Attendance
                      </button>
                      <button
                        onClick={() => handleOpenManualModal(row)}
                        title="Mark Attendance Manually & Configure Verification Exemption (Location / Face)"
                        style={{
                          padding: '6px 12px',
                          borderRadius: '8px',
                          border: '1.5px solid rgba(16, 185, 129, 0.4)',
                          background: 'rgba(16, 185, 129, 0.12)',
                          color: '#10B981',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          transition: 'all 0.2s',
                          marginLeft: '6px'
                        }}
                      >
                        <FaUserCheck size={11} color="#10B981" /> Manual / Exemption
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ── SERVER-SIDE PAGINATION FOOTER ── */}
        {activePagination.totalPages > 1 && (
          <div style={{
            padding: '14px 20px',
            borderTop: `1px solid ${C.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: C.card
          }}>
            <span style={{ fontSize: '13px', color: C.textLight, fontWeight: 600 }}>
              Page {activePagination.currentPage} of {activePagination.totalPages} ({activePagination.totalRecords} {activeTab === 'history' ? 'rows' : 'total records'})
            </span>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                disabled={activePagination.currentPage <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: activePagination.currentPage <= 1 ? C.textLight : C.text,
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: activePagination.currentPage <= 1 ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <FaChevronLeft size={10} /> Previous
              </button>

              <button
                disabled={activePagination.currentPage >= activePagination.totalPages}
                onClick={() => setPage(p => Math.min(activePagination.totalPages, p + 1))}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: `1px solid ${C.border}`,
                  background: C.inputBg,
                  color: activePagination.currentPage >= activePagination.totalPages ? C.textLight : C.text,
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: activePagination.currentPage >= activePagination.totalPages ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                Next <FaChevronRight size={10} />
              </button>
            </div>
          </div>
        )}
      </div>
      </>
      )}

      {/* ── EMPLOYEE DAILY WORK REPORT MODAL ── */}
      {selectedEmpDetail && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            background: C.card, border: `1px solid ${C.border}`,
            borderRadius: '20px', width: '100%', maxWidth: '860px',
            maxHeight: '92vh', overflowY: 'auto', padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
            display: 'flex', flexDirection: 'column', gap: '18px'
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: `1px solid ${C.border}`, paddingBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FaFileAlt color={C.teal} size={18} />
                  <h2 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: 0 }}>
                    Employee Daily Work Report
                  </h2>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '13.5px', fontWeight: 800, color: C.text }}>
                    {empModalData?.employee?.full_name || selectedEmpDetail.employee_name || selectedEmpDetail.full_name}
                  </span>
                  <span style={{ fontSize: '12px', color: C.teal, fontWeight: 800, background: `${C.teal}15`, padding: '2px 8px', borderRadius: '6px' }}>
                    {empModalData?.employee?.employee_id || selectedEmpDetail.employee_code || selectedEmpDetail.employee_id}
                  </span>
                  <span style={{ fontSize: '12px', color: C.textLight }}>
                    • {empModalData?.employee?.department || selectedEmpDetail.department || 'General'}
                  </span>
                  <span style={{ fontSize: '12px', color: C.textLight }}>
                    • {empModalData?.employee?.designation || selectedEmpDetail.designation || 'Employee'}
                  </span>
                </div>
              </div>

              {/* Historical Date Selector & Close Button */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  background: C.inputBg, border: `1px solid ${C.border}`,
                  borderRadius: '10px', padding: '6px 12px'
                }}>
                  <FaCalendarAlt size={12} color={C.teal} />
                  <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight, textTransform: 'uppercase' }}>Date:</span>
                  <input
                    type="date"
                    value={modalSelectedDate}
                    onChange={(e) => handleModalDateChange(e.target.value)}
                    title="Select date to view historical daily work report"
                    style={{
                      border: 'none', background: 'transparent',
                      color: C.text, fontSize: '12.5px', fontWeight: 700,
                      outline: 'none', cursor: 'pointer'
                    }}
                  />
                </div>
                <button
                  onClick={() => { setSelectedEmpDetail(null); setEmpModalData(null); }}
                  style={{
                    background: 'none', border: 'none', color: C.textLight,
                    fontSize: '20px', cursor: 'pointer', fontWeight: 900,
                    padding: '4px 8px'
                  }}
                  title="Close"
                >
                  ✕
                </button>
              </div>
            </div>

            {loadingModal ? (
              <div style={{ padding: '60px 20px', textAlign: 'center' }}>
                <LoadingLogo message="Loading employee daily work report..." />
              </div>
            ) : empModalData ? (
              (() => {
                const daily = empModalData.daily_report || {};
                const morningTasks = daily.tasks?.morning_commitments || [];
                const extraTasks = daily.tasks?.extra_tasks || [];
                const carryForwardTasks = daily.tasks?.carry_forward_tasks || [];

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>

                    {/* ── ATTENDANCE & VERIFICATION OVERVIEW ── */}
                    <div style={{
                      background: C.inputBg, border: `1px solid ${C.border}`,
                      borderRadius: '14px', padding: '16px',
                      display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)', gap: '14px'
                    }}>
                      {/* Column 1: Time & Hours */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div>
                          <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>ATTENDANCE DATE</span>
                          <span style={{ fontSize: '13.5px', fontWeight: 800, color: C.text }}>
                            {formatDateReadable(daily.attendance_date || modalSelectedDate)}
                          </span>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <div>
                            <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>CHECK-IN</span>
                            <span style={{ fontSize: '13px', fontWeight: 700, color: daily.check_in_time ? C.text : C.textLight }}>
                              {formatTime(daily.check_in_time)}
                            </span>
                            {daily.source && (
                              <span style={{ fontSize: '10px', color: C.teal, display: 'block' }}>via {daily.source}</span>
                            )}
                          </div>
                          <div>
                            <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>CHECK-OUT</span>
                            <span style={{ fontSize: '13px', fontWeight: 700, color: daily.check_out_time ? C.text : C.textLight }}>
                              {formatTime(daily.check_out_time)}
                            </span>
                          </div>
                        </div>
                        <div>
                          <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>WORKING DURATION</span>
                          <span style={{ fontSize: '13.5px', fontWeight: 800, color: C.teal }}>
                            {daily.total_working_duration || '-'}
                          </span>
                        </div>
                      </div>

                      {/* Column 2: Attendance & EOD Submission Status */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div>
                          <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>ATTENDANCE STATUS</span>
                          <div style={{ marginTop: '3px' }}>
                            {renderStatusBadge(daily.attendance_status)}
                          </div>
                        </div>
                        <div>
                          <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>ATTENDANCE TYPE</span>
                          <span style={{ fontSize: '12.5px', fontWeight: 800, color: daily.attendance_type === 'PART_TIME' ? '#7C3AED' : '#10B981' }}>
                            {daily.attendance_type === 'PART_TIME' ? 'Part-Time' : 'Full-Time'}
                          </span>
                        </div>
                        <div>
                          <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>END-OF-DAY SUBMISSION</span>
                          <div style={{ marginTop: '3px' }}>
                            {daily.end_of_day_submission_status === 'COMPLETED' ? (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                padding: '3px 10px', borderRadius: '12px',
                                background: 'rgba(16, 185, 129, 0.15)', color: '#10B981',
                                fontSize: '11.5px', fontWeight: 800
                              }}>
                                <FaCheckCircle size={10} /> Completed
                              </span>
                            ) : daily.end_of_day_submission_status === 'PENDING' ? (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                padding: '3px 10px', borderRadius: '12px',
                                background: 'rgba(245, 158, 11, 0.15)', color: '#F59E0B',
                                fontSize: '11.5px', fontWeight: 800
                              }}>
                                <FaClock size={10} /> Pending / Incomplete
                              </span>
                            ) : (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '4px',
                                padding: '3px 10px', borderRadius: '12px',
                                background: 'rgba(148, 163, 184, 0.15)', color: C.textLight,
                                fontSize: '11.5px', fontWeight: 800
                              }}>
                                <FaTimesCircle size={10} /> Not Marked
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Column 3: Biometric & Location Verification */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div>
                          <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>FACE VERIFICATION</span>
                          <div style={{ marginTop: '3px' }}>
                            {(daily.face_verification_status === 'PASSED' || daily.face_verification_status === 'VERIFIED') ? (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '3px 10px', borderRadius: '12px',
                                background: 'rgba(16, 185, 129, 0.15)', color: '#10B981',
                                fontSize: '11.5px', fontWeight: 800
                              }}>
                                <FaShieldAlt size={10} /> PASSED
                              </span>
                            ) : (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '3px 10px', borderRadius: '12px',
                                background: 'rgba(148, 163, 184, 0.15)', color: C.textLight,
                                fontSize: '11.5px', fontWeight: 800
                              }}>
                                {daily.face_verification_status || 'NOT VERIFIED'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div>
                          <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>LOCATION VERIFICATION</span>
                          <div style={{ marginTop: '3px' }}>
                            {(daily.location_verification_status && (daily.location_verification_status.includes('MATCHED') || daily.location_verification_status === 'PASSED')) ? (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '3px 10px', borderRadius: '12px',
                                background: 'rgba(13, 148, 136, 0.15)', color: C.teal,
                                fontSize: '11.5px', fontWeight: 800
                              }}>
                                <FaMapMarkerAlt size={10} /> {daily.location_verification_status}
                              </span>
                            ) : (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: '5px',
                                padding: '3px 10px', borderRadius: '12px',
                                background: 'rgba(148, 163, 184, 0.15)', color: C.textLight,
                                fontSize: '11.5px', fontWeight: 800
                              }}>
                                {daily.location_verification_status || 'NOT VERIFIED'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div>
                          <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>OFFICE ENVIRONMENT</span>
                          <span style={{ fontSize: '12.5px', fontWeight: 700, color: C.textMid, display: 'inline-flex', alignItems: 'center', gap: '5px', marginTop: '2px' }}>
                            <FaBuilding size={11} color={C.teal} /> {daily.office_environment || 'Main Office'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* ── KPI METRICS SUMMARY GRID ── */}
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(6, 1fr)',
                      gap: '10px'
                    }}>
                      <div style={{ background: C.inputBg, border: `1px solid ${C.border}`, borderRadius: '12px', padding: '12px 14px' }}>
                        <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 800, display: 'block' }}>TOTAL TASKS</span>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: C.text, marginTop: '2px' }}>
                          {daily.total_tasks || 0}
                        </div>
                      </div>

                      <div style={{ background: 'rgba(16, 185, 129, 0.08)', border: `1px solid rgba(16, 185, 129, 0.25)`, borderRadius: '12px', padding: '12px 14px' }}>
                        <span style={{ fontSize: '11px', color: '#10B981', fontWeight: 800, display: 'block' }}>COMPLETED</span>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#10B981', marginTop: '2px' }}>
                          {daily.completed_tasks || 0}
                        </div>
                      </div>

                      <div style={{ background: 'rgba(245, 158, 11, 0.08)', border: `1px solid rgba(245, 158, 11, 0.25)`, borderRadius: '12px', padding: '12px 14px' }}>
                        <span style={{ fontSize: '11px', color: '#F59E0B', fontWeight: 800, display: 'block' }}>PENDING</span>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#F59E0B', marginTop: '2px' }}>
                          {daily.pending_tasks || 0}
                        </div>
                      </div>

                      <div style={{ background: 'rgba(139, 92, 246, 0.08)', border: `1px solid rgba(139, 92, 246, 0.25)`, borderRadius: '12px', padding: '12px 14px' }}>
                        <span style={{ fontSize: '11px', color: '#8B5CF6', fontWeight: 800, display: 'block' }}>EXTRA TASKS</span>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#8B5CF6', marginTop: '2px' }}>
                          {daily.extra_tasks || 0}
                        </div>
                      </div>

                      <div style={{ background: 'rgba(236, 72, 153, 0.08)', border: `1px solid rgba(236, 72, 153, 0.25)`, borderRadius: '12px', padding: '12px 14px' }}>
                        <span style={{ fontSize: '11px', color: '#EC4899', fontWeight: 800, display: 'block' }}>CARRY-FORWARD</span>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: '#EC4899', marginTop: '2px' }}>
                          {daily.carry_forward_tasks || 0}
                        </div>
                      </div>

                      <div style={{ background: `${C.teal}12`, border: `1px solid ${C.teal}35`, borderRadius: '12px', padding: '12px 14px' }}>
                        <span style={{ fontSize: '11px', color: C.teal, fontWeight: 800, display: 'block' }}>COMPLETION %</span>
                        <div style={{ fontSize: '20px', fontWeight: 900, color: C.teal, marginTop: '2px' }}>
                          {daily.task_completion_percentage || 0}%
                        </div>
                        <div style={{ width: '100%', height: '4px', background: `${C.teal}25`, borderRadius: '2px', marginTop: '6px', overflow: 'hidden' }}>
                          <div style={{ width: `${Math.min(100, Math.max(0, daily.task_completion_percentage || 0))}%`, height: '100%', background: C.teal, borderRadius: '2px' }} />
                        </div>
                      </div>
                    </div>

                    {/* ── INDIVIDUAL TASK DETAILS (3 DISTINCT SECTIONS) ── */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <h3 style={{ fontSize: '15px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FaTasks color={C.teal} size={14} /> Individual Task Breakdown
                        </h3>
                        <span style={{ fontSize: '12px', color: C.textLight }}>
                          {daily.total_tasks || 0} total tasks recorded on {formatDateReadable(modalSelectedDate)}
                        </span>
                      </div>

                      {/* Section 1: Morning Commitments */}
                      <div style={{
                        background: C.card, border: `1px solid ${C.border}`,
                        borderRadius: '12px', overflow: 'hidden'
                      }}>
                        <div style={{
                          padding: '10px 16px', background: isDark ? 'rgba(255,255,255,0.03)' : '#F9FAFB',
                          borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <FaSun size={13} color="#F59E0B" />
                            <span style={{ fontSize: '13px', fontWeight: 800, color: C.text }}>
                              Morning Commitments
                            </span>
                            <span style={{ fontSize: '11px', color: C.textLight }}>
                              (Tasks committed at morning check-in)
                            </span>
                          </div>
                          <span style={{
                            padding: '2px 8px', borderRadius: '10px',
                            background: 'rgba(59, 130, 246, 0.1)', color: '#3B82F6',
                            fontSize: '11px', fontWeight: 800
                          }}>
                            {morningTasks.length} {morningTasks.length === 1 ? 'task' : 'tasks'}
                          </span>
                        </div>

                        {morningTasks.length === 0 ? (
                          <div style={{ padding: '16px', textAlign: 'center', color: C.textLight, fontSize: '12.5px' }}>
                            No morning commitments recorded for this day.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            {morningTasks.map((t, idx) => (
                              <div
                                key={t.id || idx}
                                style={{
                                  padding: '12px 16px',
                                  borderBottom: idx === morningTasks.length - 1 ? 'none' : `1px solid ${C.border}`,
                                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px'
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
                                  <div style={{
                                    width: '8px', height: '8px', borderRadius: '50%',
                                    background: t.status === 'COMPLETED' ? '#10B981' : '#F59E0B',
                                    flexShrink: 0
                                  }} />
                                  <span style={{ fontSize: '13px', fontWeight: 600, color: C.text, lineHeight: '1.4' }}>
                                    {t.title}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                  <span style={{
                                    padding: '2px 8px', borderRadius: '4px',
                                    background: 'rgba(59, 130, 246, 0.1)', color: '#3B82F6',
                                    fontSize: '10.5px', fontWeight: 800
                                  }}>
                                    STANDARD
                                  </span>
                                  {t.status === 'COMPLETED' ? (
                                    <span style={{
                                      padding: '3px 10px', borderRadius: '12px',
                                      background: 'rgba(16, 185, 129, 0.12)', color: '#10B981',
                                      fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px'
                                    }}>
                                      <FaCheckCircle size={10} /> COMPLETED
                                    </span>
                                  ) : (
                                    <span style={{
                                      padding: '3px 10px', borderRadius: '12px',
                                      background: 'rgba(245, 158, 11, 0.12)', color: '#F59E0B',
                                      fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px'
                                    }}>
                                      <FaClock size={10} /> PENDING
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Section 2: Extra Tasks */}
                      <div style={{
                        background: C.card, border: `1px solid ${C.border}`,
                        borderRadius: '12px', overflow: 'hidden'
                      }}>
                        <div style={{
                          padding: '10px 16px', background: isDark ? 'rgba(255,255,255,0.03)' : '#F9FAFB',
                          borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <FaBolt size={13} color="#8B5CF6" />
                            <span style={{ fontSize: '13px', fontWeight: 800, color: C.text }}>
                              Extra Tasks
                            </span>
                            <span style={{ fontSize: '11px', color: C.textLight }}>
                              (Added during End-of-Day Review)
                            </span>
                          </div>
                          <span style={{
                            padding: '2px 8px', borderRadius: '10px',
                            background: 'rgba(139, 92, 246, 0.15)', color: '#8B5CF6',
                            fontSize: '11px', fontWeight: 800
                          }}>
                            {extraTasks.length} {extraTasks.length === 1 ? 'task' : 'tasks'}
                          </span>
                        </div>

                        {extraTasks.length === 0 ? (
                          <div style={{ padding: '16px', textAlign: 'center', color: C.textLight, fontSize: '12.5px' }}>
                            No extra tasks added for this day.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            {extraTasks.map((t, idx) => (
                              <div
                                key={t.id || idx}
                                style={{
                                  padding: '12px 16px',
                                  borderBottom: idx === extraTasks.length - 1 ? 'none' : `1px solid ${C.border}`,
                                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px'
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
                                  <div style={{
                                    width: '8px', height: '8px', borderRadius: '50%',
                                    background: t.status === 'COMPLETED' ? '#10B981' : '#F59E0B',
                                    flexShrink: 0
                                  }} />
                                  <span style={{ fontSize: '13px', fontWeight: 600, color: C.text, lineHeight: '1.4' }}>
                                    {t.title}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                  <span style={{
                                    padding: '2px 8px', borderRadius: '4px',
                                    background: 'rgba(139, 92, 246, 0.15)', color: '#8B5CF6',
                                    fontSize: '10.5px', fontWeight: 800
                                  }}>
                                    EXTRA
                                  </span>
                                  {t.status === 'COMPLETED' ? (
                                    <span style={{
                                      padding: '3px 10px', borderRadius: '12px',
                                      background: 'rgba(16, 185, 129, 0.12)', color: '#10B981',
                                      fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px'
                                    }}>
                                      <FaCheckCircle size={10} /> COMPLETED
                                    </span>
                                  ) : (
                                    <span style={{
                                      padding: '3px 10px', borderRadius: '12px',
                                      background: 'rgba(245, 158, 11, 0.12)', color: '#F59E0B',
                                      fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px'
                                    }}>
                                      <FaClock size={10} /> PENDING
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Section 3: Carry-Forward Tasks */}
                      <div style={{
                        background: C.card, border: `1px solid ${C.border}`,
                        borderRadius: '12px', overflow: 'hidden'
                      }}>
                        <div style={{
                          padding: '10px 16px', background: isDark ? 'rgba(255,255,255,0.03)' : '#F9FAFB',
                          borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <FaHistory size={13} color="#EC4899" />
                            <span style={{ fontSize: '13px', fontWeight: 800, color: C.text }}>
                              Carry-Forward Tasks
                            </span>
                            <span style={{ fontSize: '11px', color: C.textLight }}>
                              (Tasks carried forward from previous days)
                            </span>
                          </div>
                          <span style={{
                            padding: '2px 8px', borderRadius: '10px',
                            background: 'rgba(236, 72, 153, 0.15)', color: '#EC4899',
                            fontSize: '11px', fontWeight: 800
                          }}>
                            {carryForwardTasks.length} {carryForwardTasks.length === 1 ? 'task' : 'tasks'}
                          </span>
                        </div>

                        {carryForwardTasks.length === 0 ? (
                          <div style={{ padding: '16px', textAlign: 'center', color: C.textLight, fontSize: '12.5px' }}>
                            No carry-forward tasks for this day.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            {carryForwardTasks.map((t, idx) => (
                              <div
                                key={t.id || idx}
                                style={{
                                  padding: '12px 16px',
                                  borderBottom: idx === carryForwardTasks.length - 1 ? 'none' : `1px solid ${C.border}`,
                                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px'
                                }}
                              >
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <div style={{
                                      width: '8px', height: '8px', borderRadius: '50%',
                                      background: t.status === 'COMPLETED' ? '#10B981' : '#F59E0B',
                                      flexShrink: 0
                                    }} />
                                    <span style={{ fontSize: '13px', fontWeight: 600, color: C.text, lineHeight: '1.4' }}>
                                      {t.title}
                                    </span>
                                  </div>
                                  {t.carried_from_date && (
                                    <span style={{ fontSize: '11px', color: C.textLight, marginLeft: '18px' }}>
                                      Carried from {formatDateReadable(t.carried_from_date)}
                                      {t.carry_count > 1 ? ` (${t.carry_count}x)` : ''}
                                    </span>
                                  )}
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                  <span style={{
                                    padding: '2px 8px', borderRadius: '4px',
                                    background: 'rgba(236, 72, 153, 0.15)', color: '#EC4899',
                                    fontSize: '10.5px', fontWeight: 800
                                  }}>
                                    CARRY_OVER
                                  </span>
                                  {t.status === 'COMPLETED' ? (
                                    <span style={{
                                      padding: '3px 10px', borderRadius: '12px',
                                      background: 'rgba(16, 185, 129, 0.12)', color: '#10B981',
                                      fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px'
                                    }}>
                                      <FaCheckCircle size={10} /> COMPLETED
                                    </span>
                                  ) : (
                                    <span style={{
                                      padding: '3px 10px', borderRadius: '12px',
                                      background: 'rgba(245, 158, 11, 0.12)', color: '#F59E0B',
                                      fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px'
                                    }}>
                                      <FaClock size={10} /> PENDING
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* ── COLLAPSIBLE MONTHLY ATTENDANCE LOG ── */}
                    <div style={{
                      borderTop: `1px solid ${C.border}`, paddingTop: '14px', marginTop: '4px'
                    }}>
                      <button
                        onClick={() => setShowMonthlyLog(!showMonthlyLog)}
                        style={{
                          width: '100%', padding: '10px 14px', borderRadius: '10px',
                          border: `1px solid ${C.border}`, background: C.inputBg,
                          color: C.text, fontSize: '13px', fontWeight: 800,
                          cursor: 'pointer', display: 'flex', alignItems: 'center',
                          justifyContent: 'space-between', transition: 'all 0.2s'
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FaCalendarAlt size={13} color={C.teal} />
                          Monthly Attendance History ({empModalData.summary?.totalMarkedDays || 0} days recorded)
                        </span>
                        {showMonthlyLog ? <FaChevronUp size={12} /> : <FaChevronDown size={12} />}
                      </button>

                      {showMonthlyLog && (
                        <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                          {/* Monthly Summary Box */}
                          <div style={{
                            background: `${C.teal}10`, border: `1px solid ${C.teal}30`, borderRadius: '12px', padding: '14px',
                            display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '12px'
                          }}>
                            <div>
                              <span style={{ fontSize: '11px', color: C.teal, fontWeight: 800, display: 'block' }}>DAYS PRESENT</span>
                              <span style={{ fontSize: '18px', fontWeight: 900, color: C.text }}>{empModalData.summary.totalPresent}</span>
                            </div>
                            <div>
                              <span style={{ fontSize: '11px', color: '#F59E0B', fontWeight: 800, display: 'block' }}>LATE DAYS</span>
                              <span style={{ fontSize: '18px', fontWeight: 900, color: C.text }}>{empModalData.summary.totalLate}</span>
                            </div>
                            <div>
                              <span style={{ fontSize: '11px', color: '#8B5CF6', fontWeight: 800, display: 'block' }}>LEAVES</span>
                              <span style={{ fontSize: '18px', fontWeight: 900, color: C.text }}>{empModalData.summary.totalLeave}</span>
                            </div>
                            <div>
                              <span style={{ fontSize: '11px', color: C.textMid, fontWeight: 800, display: 'block' }}>TOTAL WORKING TIME</span>
                              <span style={{ fontSize: '16px', fontWeight: 900, color: C.teal }}>{empModalData.summary.totalWorkingHoursFormatted}</span>
                            </div>
                          </div>

                          {/* Monthly Logs Table */}
                          {empModalData.records.length === 0 ? (
                            <p style={{ fontSize: '13px', color: C.textLight, textAlign: 'center', padding: '12px' }}>
                              No attendance records found for this month.
                            </p>
                          ) : (
                            <div style={{ overflowX: 'auto', maxHeight: '240px', border: `1px solid ${C.border}`, borderRadius: '10px' }}>
                              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12px' }}>
                                <thead>
                                  <tr style={{ background: C.inputBg, borderBottom: `1px solid ${C.border}` }}>
                                    <th style={{ padding: '8px 10px', color: C.textLight }}>Date</th>
                                    <th style={{ padding: '8px 10px', color: C.textLight }}>Check-In</th>
                                    <th style={{ padding: '8px 10px', color: C.textLight }}>Check-Out</th>
                                    <th style={{ padding: '8px 10px', color: C.textLight }}>Verification Reference</th>
                                    <th style={{ padding: '8px 10px', color: C.textLight }}>Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {empModalData.records.map((r) => (
                                    <tr key={r.attendance_id} style={{ borderBottom: `1px solid ${C.border}` }}>
                                      <td style={{ padding: '8px 10px', fontWeight: 700, color: C.text }}>{formatDateReadable(r.attendance_date)}</td>
                                      <td style={{ padding: '8px 10px', color: C.text }}>{formatTime(r.check_in_time)}</td>
                                      <td style={{ padding: '8px 10px', color: C.text }}>{formatTime(r.check_out_time)}</td>
                                      <td style={{ padding: '8px 10px', fontFamily: 'monospace', color: C.textLight }}>{r.verification_reference || '-'}</td>
                                      <td style={{ padding: '8px 10px' }}>{renderStatusBadge(r.attendance_status)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                  </div>
                );
              })()
            ) : null}

            {/* Modal Footer */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '12px', borderTop: `1px solid ${C.border}` }}>
              <button
                onClick={() => { setSelectedEmpDetail(null); setEmpModalData(null); }}
                style={{
                  padding: '8px 20px', borderRadius: '8px', border: `1px solid ${C.border}`,
                  background: C.inputBg, color: C.text, fontSize: '13px', fontWeight: 800, cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── ADD / EDIT OFFICE BUILDING GEOFENCE MODAL ── */}
      {buildingModalOpen && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            background: C.card, border: `1px solid ${C.border}`,
            borderRadius: '20px', width: '100%', maxWidth: '600px',
            maxHeight: '90vh', overflowY: 'auto', padding: '24px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
            display: 'flex', flexDirection: 'column', gap: '18px'
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: `1px solid ${C.border}`, paddingBottom: '14px' }}>
              <div>
                <h2 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: 0 }}>
                  {editingBuilding ? 'Edit Office Building Geofence' : 'Add New Office Building Geofence'}
                </h2>
                <span style={{ fontSize: '12.5px', color: C.textLight }}>
                  Define building polygon corners to restrict attendance within physical premises
                </span>
              </div>
              <button
                onClick={() => setBuildingModalOpen(false)}
                style={{ background: 'none', border: 'none', color: C.textLight, fontSize: '20px', cursor: 'pointer', fontWeight: 900 }}
              >
                ✕
              </button>
            </div>

            {buildingActionMsg && (
              <div style={{
                padding: '10px 14px', borderRadius: '8px',
                background: buildingActionMsg.type === 'error' ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                border: `1px solid ${buildingActionMsg.type === 'error' ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
                color: buildingActionMsg.type === 'error' ? '#EF4444' : '#10B981',
                fontSize: '13px', fontWeight: 700
              }}>
                {buildingActionMsg.text}
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSaveBuilding} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '6px' }}>
                  Building Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Main Office Building (Pune)"
                  value={buildingForm.name}
                  onChange={(e) => setBuildingForm({ ...buildingForm, name: e.target.value })}
                  style={{
                    width: '100%', padding: '10px 14px', borderRadius: '8px',
                    border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                    fontSize: '13px', outline: 'none'
                  }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '12.5px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '6px' }}>
                    Building Code <span style={{ fontSize: '11px', color: C.textLight, fontWeight: 500 }}>(Optional - Auto-generated if blank)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., MAIN_OFFICE_HQ"
                    value={buildingForm.code}
                    onChange={(e) => setBuildingForm({ ...buildingForm, code: e.target.value })}
                    style={{
                      width: '100%', padding: '10px 14px', borderRadius: '8px',
                      border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                      fontSize: '13px', outline: 'none'
                    }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '12.5px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '6px' }}>
                    Tolerance Buffer (meters)
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="200"
                    placeholder="e.g., 35"
                    value={buildingForm.tolerance_meters}
                    onChange={(e) => setBuildingForm({ ...buildingForm, tolerance_meters: e.target.value })}
                    style={{
                      width: '100%', padding: '10px 14px', borderRadius: '8px',
                      border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                      fontSize: '13px', outline: 'none'
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '6px' }}>
                  Address / City
                </label>
                <input
                  type="text"
                  placeholder="e.g., Pune, Maharashtra"
                  value={buildingForm.address}
                  onChange={(e) => setBuildingForm({ ...buildingForm, address: e.target.value })}
                  style={{
                    width: '100%', padding: '10px 14px', borderRadius: '8px',
                    border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                    fontSize: '13px', outline: 'none'
                  }}
                />
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label style={{ fontSize: '12.5px', fontWeight: 800, color: C.text }}>
                    4-Corner Polygon Coordinates (Latitude, Longitude) *
                  </label>
                  <span style={{ fontSize: '11px', color: C.teal, fontWeight: 700 }}>One pair per line</span>
                </div>
                <textarea
                  rows={5}
                  required
                  placeholder={`18.619827, 73.874738\n18.619801, 73.874805\n18.619737, 73.874833\n18.619673, 73.874805\n18.619647, 73.874738\n18.619673, 73.874671\n18.619737, 73.874643\n18.619801, 73.874671`}
                  value={buildingForm.polygon_coordinates}
                  onChange={(e) => setBuildingForm({ ...buildingForm, polygon_coordinates: e.target.value })}
                  style={{
                    width: '100%', padding: '10px 14px', borderRadius: '8px',
                    border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                    fontSize: '12.5px', fontFamily: 'monospace', outline: 'none', lineHeight: '1.6'
                  }}
                />
                <span style={{ fontSize: '11.5px', color: C.textLight, display: 'block', marginTop: '4px' }}>
                  Example format: <code>18.619737, 73.874738</code> (Center), 10m radius perimeter points, etc.
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                <input
                  type="checkbox"
                  id="building_active_cb"
                  checked={buildingForm.is_active}
                  onChange={(e) => setBuildingForm({ ...buildingForm, is_active: e.target.checked })}
                  style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: C.teal }}
                />
                <label htmlFor="building_active_cb" style={{ fontSize: '13px', fontWeight: 700, color: C.text, cursor: 'pointer' }}>
                  Active Geofence (Enforce attendance restriction for this building)
                </label>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '14px', paddingTop: '14px', borderTop: `1px solid ${C.border}` }}>
                <button
                  type="button"
                  onClick={() => setBuildingModalOpen(false)}
                  style={{
                    padding: '9px 18px', borderRadius: '8px', border: `1px solid ${C.border}`,
                    background: C.inputBg, color: C.text, fontSize: '13px', fontWeight: 700, cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBuilding}
                  style={{
                    padding: '9px 22px', borderRadius: '8px', border: 'none',
                    background: C.teal, color: '#fff', fontSize: '13px', fontWeight: 800,
                    cursor: savingBuilding ? 'not-allowed' : 'pointer',
                    boxShadow: `0 4px 12px ${C.teal}35`
                  }}
                >
                  {savingBuilding ? 'Saving...' : editingBuilding ? 'Update Building' : 'Create Building'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── SUPER ADMIN RE-ATTENDANCE MODAL ── */}
      {reAttendanceModalOpen && reAttendanceTarget && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: '20px'
        }}>
          <div style={{
            background: C.card, border: `1px solid ${C.border}`,
            borderRadius: '20px', width: '100%', maxWidth: '520px',
            padding: '24px', boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
            display: 'flex', flexDirection: 'column', gap: '18px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: `1px solid ${C.border}`, paddingBottom: '14px' }}>
              <div>
                <h2 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FaRedo color={C.teal} size={16} /> Grant Re-Attendance
                </h2>
                <span style={{ fontSize: '12.5px', color: C.textLight }}>
                  Unlock employee day or allow fresh biometric attendance check-in
                </span>
              </div>
              <button
                onClick={() => setReAttendanceModalOpen(false)}
                style={{ background: 'none', border: 'none', color: C.textLight, fontSize: '20px', cursor: 'pointer', fontWeight: 900 }}
              >
                ✕
              </button>
            </div>

            {/* Target Employee Info */}
            <div style={{
              background: C.inputBg, border: `1px solid ${C.border}`,
              borderRadius: '12px', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '6px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13.5px', fontWeight: 800, color: C.text }}>
                <span>{reAttendanceTarget.full_name}</span>
                <span style={{ color: C.teal }}>{reAttendanceTarget.employee_code}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', color: C.textLight }}>
                <span>Designation: {reAttendanceTarget.designation || 'Employee'}</span>
                <span>Date: {formatDateReadable(reAttendanceTarget.target_date)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', color: C.textLight }}>
                <span>Status: {reAttendanceTarget.status || reAttendanceTarget.attendance_status || 'NOT_MARKED'}</span>
                <span>{reAttendanceTarget.attendance_type === 'PART_TIME' ? 'Part-Time' : 'Full-Time'}</span>
              </div>
            </div>

            {/* Mode Selection */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <label style={{ fontSize: '13px', fontWeight: 800, color: C.text }}>Select Re-Attendance Action:</label>
              
              <label style={{
                display: 'flex', alignItems: 'flex-start', gap: '10px',
                padding: '12px 14px', borderRadius: '10px',
                border: `1.5px solid ${reAttendanceMode === 'RESET_CHECKOUT' ? C.teal : C.border}`,
                background: reAttendanceMode === 'RESET_CHECKOUT' ? 'rgba(13, 148, 136, 0.08)' : C.inputBg,
                cursor: 'pointer'
              }}>
                <input
                  type="radio"
                  name="reAttendanceMode"
                  value="RESET_CHECKOUT"
                  checked={reAttendanceMode === 'RESET_CHECKOUT'}
                  onChange={() => setReAttendanceMode('RESET_CHECKOUT')}
                  style={{ marginTop: '3px' }}
                />
                <div>
                  <div style={{ fontSize: '13.5px', fontWeight: 800, color: C.text }}>Reopen Work Day (Clear Check-Out)</div>
                  <div style={{ fontSize: '12px', color: C.textLight, marginTop: '2px' }}>
                    Clears accidental check-out so the employee’s panel unlocks back to active working state.
                  </div>
                </div>
              </label>

              <label style={{
                display: 'flex', alignItems: 'flex-start', gap: '10px',
                padding: '12px 14px', borderRadius: '10px',
                border: `1.5px solid ${reAttendanceMode === 'FULL_RESET' ? C.teal : C.border}`,
                background: reAttendanceMode === 'FULL_RESET' ? 'rgba(13, 148, 136, 0.08)' : C.inputBg,
                cursor: 'pointer'
              }}>
                <input
                  type="radio"
                  name="reAttendanceMode"
                  value="FULL_RESET"
                  checked={reAttendanceMode === 'FULL_RESET'}
                  onChange={() => setReAttendanceMode('FULL_RESET')}
                  style={{ marginTop: '3px' }}
                />
                <div>
                  <div style={{ fontSize: '13.5px', fontWeight: 800, color: C.text }}>Full Reset (Allow Fresh Check-In)</div>
                  <div style={{ fontSize: '12px', color: C.textLight, marginTop: '2px' }}>
                    {reAttendanceTarget.target_date === getIstDate()
                      ? 'Resets attendance so the employee can perform biometric face/location check-in again.'
                      : 'Clears this past date, which then counts as Absent. Employees can only check in for today.'}
                  </div>
                </div>
              </label>
            </div>

            {reAttendanceMsg && (
              <div style={{
                padding: '10px 14px', borderRadius: '8px',
                background: reAttendanceMsg.type === 'error' ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                border: `1px solid ${reAttendanceMsg.type === 'error' ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
                color: reAttendanceMsg.type === 'error' ? '#EF4444' : '#10B981',
                fontSize: '13px', fontWeight: 700
              }}>
                {reAttendanceMsg.text}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setReAttendanceModalOpen(false)}
                style={{
                  padding: '9px 16px', borderRadius: '8px',
                  border: `1px solid ${C.border}`, background: C.inputBg, color: C.textLight,
                  fontSize: '13px', fontWeight: 700, cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReAttendance}
                disabled={reAttendanceLoading}
                style={{
                  padding: '9px 20px', borderRadius: '8px',
                  border: 'none', background: C.teal, color: '#FFFFFF',
                  fontSize: '13px', fontWeight: 800, cursor: reAttendanceLoading ? 'not-allowed' : 'pointer',
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  opacity: reAttendanceLoading ? 0.7 : 1
                }}
              >
                <FaRedo size={12} /> {reAttendanceLoading ? 'Granting...' : 'Confirm Re-Attendance'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MANUAL ATTENDANCE & VERIFICATION EXEMPTION MODAL ── */}
      {manualModalOpen && (
        <div style={{
          position: 'fixed', inset: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 9999, padding: '16px'
        }}>
          <div style={{
            background: C.card,
            borderRadius: '16px',
            border: `1px solid ${C.border}`,
            boxShadow: '0 20px 45px rgba(0,0,0,0.3)',
            width: '100%', maxWidth: '580px',
            maxHeight: '90vh', overflowY: 'auto',
            padding: '24px',
            display: 'flex', flexDirection: 'column', gap: '18px'
          }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '10px',
                  background: 'rgba(16, 185, 129, 0.15)', color: '#10B981',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 900
                }}>
                  <FaUserCheck size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 900, color: C.text }}>
                    Attendance Control & Verification Exemption
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: C.textLight }}>
                    Mark attendance manually or configure per-account location & face exemptions
                  </p>
                </div>
              </div>
              <button
                onClick={() => setManualModalOpen(false)}
                style={{
                  background: 'none', border: 'none', color: C.textLight,
                  fontSize: '18px', cursor: 'pointer', padding: '4px'
                }}
              >
                ✕
              </button>
            </div>

            {/* Employee Target Banner / Searchable Account Selector */}
            <div style={{
              padding: '12px 14px', borderRadius: '12px',
              background: C.inputBg, border: `1px solid ${C.border}`,
              display: 'flex', flexDirection: 'column', gap: '10px',
              position: 'relative'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: C.teal, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  Select Account
                </span>
                <span style={{ fontSize: '12px', color: C.textLight, fontWeight: 600 }}>
                  Date: {manualForm.date}
                </span>
              </div>

              {/* Searchable Account Input */}
              <div style={{ position: 'relative' }}>
                <FaSearch size={13} style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)', color: C.textLight, pointerEvents: 'none' }} />
                <input
                  type="text"
                  value={accountSearch}
                  onFocus={() => setAccountDropdownOpen(true)}
                  onChange={(e) => {
                    setAccountSearch(e.target.value);
                    setAccountDropdownOpen(true);
                  }}
                  placeholder="Search account by name, ID, email, or mobile number..."
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '9px 32px 9px 34px',
                    borderRadius: '8px',
                    border: `1px solid ${accountDropdownOpen ? C.teal : C.border}`,
                    background: C.card,
                    color: C.text,
                    fontSize: '13px',
                    fontWeight: 600,
                    outline: 'none'
                  }}
                />
                {accountSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setAccountSearch('');
                      setAccountDropdownOpen(true);
                    }}
                    title="Clear search"
                    style={{
                      position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
                      background: 'none', border: 'none', color: C.textLight, cursor: 'pointer',
                      fontSize: '14px', padding: '2px 4px'
                    }}
                  >
                    ✕
                  </button>
                )}

                {accountDropdownOpen && (() => {
                  const pool = allAccounts.length > 0 ? allAccounts : (Array.isArray(records) ? records : []);
                  const term = accountSearch.trim().toLowerCase();
                  const filteredAccounts = pool.filter(acc => {
                    if (!term) return true;
                    const name = String(acc.employee_name || acc.full_name || '').toLowerCase();
                    const code = String(acc.employee_code || acc.employee_id || '').toLowerCase();
                    const email = String(acc.email_id || acc.email || '').toLowerCase();
                    const mobile = String(acc.mobile_number || acc.mobile || '').toLowerCase();
                    return name.includes(term) || code.includes(term) || email.includes(term) || mobile.includes(term);
                  }).slice(0, 50);

                  return (
                    <div style={{
                      position: 'absolute',
                      top: 'calc(100% + 4px)',
                      left: 0,
                      right: 0,
                      zIndex: 30,
                      maxHeight: '220px',
                      overflowY: 'auto',
                      background: C.card,
                      border: `1px solid ${C.border}`,
                      borderRadius: '10px',
                      boxShadow: '0 12px 28px rgba(0,0,0,0.22)'
                    }}>
                      {loadingAccounts && pool.length === 0 ? (
                        <div style={{ padding: '12px', textAlign: 'center', fontSize: '12.5px', color: C.textLight }}>
                          Loading employee accounts...
                        </div>
                      ) : filteredAccounts.length === 0 ? (
                        <div style={{ padding: '12px', textAlign: 'center', fontSize: '12.5px', color: C.textLight }}>
                          No matching accounts found
                        </div>
                      ) : (
                        filteredAccounts.map(acc => {
                          const isSelected = manualTarget?.employee_id === acc.employee_id;
                          return (
                            <button
                              key={acc.employee_id}
                              type="button"
                              onClick={() => {
                                setAccountSearch(`${acc.employee_name || acc.full_name} (${acc.employee_code || acc.employee_id})`);
                                setAccountDropdownOpen(false);
                                handleOpenManualModal(acc, { keepTab: true, fromAccountSelect: true });
                              }}
                              style={{
                                width: '100%',
                                textAlign: 'left',
                                padding: '9px 12px',
                                border: 'none',
                                borderBottom: `1px solid ${C.border}`,
                                background: isSelected ? `${C.teal}15` : 'transparent',
                                cursor: 'pointer',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '8px'
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: '13px', fontWeight: 800, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {acc.employee_name || acc.full_name}
                                  <span style={{ marginLeft: '6px', fontSize: '11.5px', fontWeight: 700, color: C.teal }}>
                                    ({acc.employee_code || acc.employee_id})
                                  </span>
                                </div>
                                <div style={{ fontSize: '11px', color: C.textLight, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {[acc.email_id || acc.email, acc.mobile_number || acc.mobile, acc.designation].filter(Boolean).join(' • ')}
                                </div>
                              </div>
                              {isSelected && (
                                <span style={{ fontSize: '11px', fontWeight: 800, color: C.teal, flexShrink: 0 }}>Selected</span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Selected Account Summary */}
              {manualTarget?.employee_id ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '2px' }}>
                  <div>
                    <div style={{ fontSize: '14.5px', fontWeight: 900, color: C.text }}>
                      {manualTarget.employee_name || manualTarget.full_name}
                    </div>
                    <div style={{ fontSize: '12px', color: C.textLight }}>
                      {[
                        manualTarget.employee_code || manualTarget.employee_id,
                        `${manualTarget.designation || 'Employee'} (${manualTarget.department || 'General'})`,
                        manualTarget.mobile_number || manualTarget.mobile,
                        manualTarget.email_id || manualTarget.email
                      ].filter(Boolean).join(' • ')}
                    </div>
                  </div>
                  <div style={{
                    padding: '3px 8px', borderRadius: '6px',
                    background: `${C.teal}15`, color: C.teal,
                    fontSize: '11px', fontWeight: 800, flexShrink: 0
                  }}>
                    {manualTarget.attendance_status || manualTarget.status || 'Active'}
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: '12px', color: C.textLight, fontWeight: 600 }}>
                  Search and select an employee account above to mark attendance or configure exemptions.
                </div>
              )}
            </div>

            {/* Sub-Tabs: Manual Attendance vs Verification Access */}
            <div style={{
              display: 'flex', gap: '6px',
              padding: '4px', borderRadius: '10px',
              background: C.inputBg, border: `1px solid ${C.border}`
            }}>
              <button
                type="button"
                onClick={() => setManualTab('manual')}
                style={{
                  flex: 1, padding: '8px 12px', borderRadius: '8px', border: 'none',
                  background: manualTab === 'manual' ? C.card : 'transparent',
                  color: manualTab === 'manual' ? C.teal : C.textLight,
                  fontWeight: 800, fontSize: '12.5px', cursor: 'pointer',
                  boxShadow: manualTab === 'manual' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  transition: 'all 0.2s'
                }}
              >
                <FaUserCheck size={13} /> Mark Attendance Manually
              </button>
              <button
                type="button"
                onClick={() => setManualTab('exemption')}
                style={{
                  flex: 1, padding: '8px 12px', borderRadius: '8px', border: 'none',
                  background: manualTab === 'exemption' ? C.card : 'transparent',
                  color: manualTab === 'exemption' ? '#10B981' : C.textLight,
                  fontWeight: 800, fontSize: '12.5px', cursor: 'pointer',
                  boxShadow: manualTab === 'exemption' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  transition: 'all 0.2s'
                }}
              >
                <FaShieldAlt size={13} /> Verification Access (Exemptions)
              </button>
            </div>

            {/* TAB 1: MARK ATTENDANCE MANUALLY */}
            {manualTab === 'manual' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '4px' }}>
                      Attendance Status:
                    </label>
                    <select
                      value={manualForm.status}
                      onChange={(e) => setManualForm({ ...manualForm, status: e.target.value })}
                      style={{
                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                        border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                        fontSize: '13px', fontWeight: 700
                      }}
                    >
                      <option value="PRESENT">PRESENT (Full Day)</option>
                      <option value="HALF_DAY">HALF_DAY (Half Day)</option>
                      <option value="LATE">LATE (Late Mark)</option>
                      <option value="PART_TIME">PART_TIME (Evening Shift)</option>
                      <option value="LEAVE">LEAVE (Approved Leave)</option>
                      <option value="ABSENT">ABSENT (Absent)</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '4px' }}>
                      Shift Type:
                    </label>
                    <select
                      value={manualForm.attendanceType}
                      onChange={(e) => setManualForm({ ...manualForm, attendanceType: e.target.value })}
                      style={{
                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                        border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                        fontSize: '13px', fontWeight: 700
                      }}
                    >
                      <option value="FULL_TIME">Full-Time (Standard Shift)</option>
                      <option value="PART_TIME">Part-Time (Evening Shift)</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '4px' }}>
                      Check-In Time:
                    </label>
                    <input
                      type="time"
                      value={manualForm.checkInTime}
                      onChange={(e) => setManualForm({ ...manualForm, checkInTime: e.target.value })}
                      style={{
                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                        border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                        fontSize: '13px', fontWeight: 700
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '4px' }}>
                      Check-Out Time (Optional):
                    </label>
                    <input
                      type="time"
                      value={manualForm.checkOutTime}
                      onChange={(e) => setManualForm({ ...manualForm, checkOutTime: e.target.value })}
                      placeholder="e.g. 18:30"
                      style={{
                        width: '100%', padding: '9px 12px', borderRadius: '8px',
                        border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                        fontSize: '13px', fontWeight: 700
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '4px' }}>
                    Admin Remarks / Justification:
                  </label>
                  <input
                    type="text"
                    value={manualForm.remarks}
                    onChange={(e) => setManualForm({ ...manualForm, remarks: e.target.value })}
                    placeholder="Reason for manual marking"
                    style={{
                      width: '100%', padding: '9px 12px', borderRadius: '8px',
                      border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                      fontSize: '13px', fontWeight: 600
                    }}
                  />
                </div>

                <div style={{
                  padding: '10px 14px', borderRadius: '8px',
                  background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)',
                  fontSize: '12px', color: '#10B981', fontWeight: 600
                }}>
                  ✓ Marking attendance will record this employee as verified with <code style={{ fontWeight: 800 }}>SUPER_ADMIN_MANUAL</code> authority.
                </div>
              </div>
            )}

            {/* TAB 2: VERIFICATION EXEMPTIONS (PER-ACCOUNT) */}
            {manualTab === 'exemption' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{
                  padding: '12px 14px', borderRadius: '10px',
                  background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.25)',
                  fontSize: '12.5px', color: '#3B82F6', fontWeight: 600, lineHeight: 1.5
                }}>
                  ℹ️ <strong>Per-Account Exemption:</strong> Select which verification is <u>NOT required</u> for this specific account. <strong>All other employees will remain strictly verified</strong> as usual.
                </div>

                {/* Exemption Checkboxes */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <label style={{
                    display: 'flex', alignItems: 'flex-start', gap: '12px',
                    padding: '14px', borderRadius: '10px',
                    border: `1.5px solid ${exemptionForm.bypassLocation ? '#10B981' : C.border}`,
                    background: exemptionForm.bypassLocation ? 'rgba(16, 185, 129, 0.08)' : C.inputBg,
                    cursor: 'pointer'
                  }}>
                    <input
                      type="checkbox"
                      checked={exemptionForm.bypassLocation}
                      onChange={(e) => setExemptionForm({ ...exemptionForm, bypassLocation: e.target.checked })}
                      style={{ marginTop: '3px', width: '16px', height: '16px', accentColor: '#10B981' }}
                    />
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        📍 Location / Office Geofence NOT Required
                      </div>
                      <div style={{ fontSize: '12px', color: C.textLight, marginTop: '3px', lineHeight: 1.4 }}>
                        When enabled, <strong>only this account</strong> is exempt from office building geofence checks. The employee can mark attendance from field/home/remote locations.
                      </div>
                    </div>
                  </label>

                  <label style={{
                    display: 'flex', alignItems: 'flex-start', gap: '12px',
                    padding: '14px', borderRadius: '10px',
                    border: `1.5px solid ${exemptionForm.bypassFace ? '#10B981' : C.border}`,
                    background: exemptionForm.bypassFace ? 'rgba(16, 185, 129, 0.08)' : C.inputBg,
                    cursor: 'pointer'
                  }}>
                    <input
                      type="checkbox"
                      checked={exemptionForm.bypassFace}
                      onChange={(e) => setExemptionForm({ ...exemptionForm, bypassFace: e.target.checked })}
                      style={{ marginTop: '3px', width: '16px', height: '16px', accentColor: '#10B981' }}
                    />
                    <div>
                      <div style={{ fontSize: '13.5px', fontWeight: 800, color: C.text, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        👤 Face / Biometric Matching NOT Required
                      </div>
                      <div style={{ fontSize: '12px', color: C.textLight, marginTop: '3px', lineHeight: 1.4 }}>
                        When enabled, <strong>only this account</strong> is exempt from camera facial recognition and KYC template matching.
                      </div>
                    </div>
                  </label>
                </div>

                {/* Duration */}
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '6px' }}>
                    Exemption Duration:
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                    {[
                      { key: 'today', label: 'Today Only' },
                      { key: '7days', label: '7 Days' },
                      { key: '30days', label: '30 Days' },
                      { key: 'permanent', label: 'Permanent' }
                    ].map(p => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setExemptionForm({ ...exemptionForm, duration: p.key })}
                        style={{
                          padding: '8px 10px', borderRadius: '8px',
                          border: `1px solid ${exemptionForm.duration === p.key ? '#10B981' : C.border}`,
                          background: exemptionForm.duration === p.key ? 'rgba(16, 185, 129, 0.15)' : C.inputBg,
                          color: exemptionForm.duration === p.key ? '#10B981' : C.text,
                          fontSize: '12px', fontWeight: 800, cursor: 'pointer',
                          transition: 'all 0.2s'
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 800, color: C.text, display: 'block', marginBottom: '4px' }}>
                    Reason / Approval Note:
                  </label>
                  <input
                    type="text"
                    value={exemptionForm.reason}
                    onChange={(e) => setExemptionForm({ ...exemptionForm, reason: e.target.value })}
                    placeholder="e.g. Field executive / remote client site approval"
                    style={{
                      width: '100%', padding: '9px 12px', borderRadius: '8px',
                      border: `1px solid ${C.border}`, background: C.inputBg, color: C.text,
                      fontSize: '13px', fontWeight: 600
                    }}
                  />
                </div>
              </div>
            )}

            {manualMsg && (
              <div style={{
                padding: '10px 14px', borderRadius: '8px',
                background: manualMsg.type === 'error' ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                border: `1px solid ${manualMsg.type === 'error' ? 'rgba(239, 68, 68, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`,
                color: manualMsg.type === 'error' ? '#EF4444' : '#10B981',
                fontSize: '13px', fontWeight: 700
              }}>
                {manualMsg.text}
              </div>
            )}

            {/* Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                style={{
                  padding: '9px 16px', borderRadius: '8px',
                  border: `1px solid ${C.border}`, background: C.inputBg, color: C.textLight,
                  fontSize: '13px', fontWeight: 700, cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              {manualTab === 'manual' ? (
                <button
                  type="button"
                  onClick={handleSubmitManualAttendance}
                  disabled={manualSubmitting || !manualTarget?.employee_id}
                  style={{
                    padding: '9px 20px', borderRadius: '8px',
                    border: 'none', background: '#10B981', color: '#FFFFFF',
                    fontSize: '13px', fontWeight: 800, cursor: (manualSubmitting || !manualTarget?.employee_id) ? 'not-allowed' : 'pointer',
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                    opacity: (manualSubmitting || !manualTarget?.employee_id) ? 0.55 : 1,
                    boxShadow: '0 2px 8px rgba(16, 185, 129, 0.3)'
                  }}
                >
                  <FaUserCheck size={12} /> {manualSubmitting ? 'Saving...' : 'Mark Attendance Now'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmitExemption}
                  disabled={manualSubmitting || !manualTarget?.employee_id}
                  style={{
                    padding: '9px 20px', borderRadius: '8px',
                    border: 'none', background: '#10B981', color: '#FFFFFF',
                    fontSize: '13px', fontWeight: 800, cursor: (manualSubmitting || !manualTarget?.employee_id) ? 'not-allowed' : 'pointer',
                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                    opacity: (manualSubmitting || !manualTarget?.employee_id) ? 0.55 : 1,
                    boxShadow: '0 2px 8px rgba(16, 185, 129, 0.3)'
                  }}
                >
                  <FaShieldAlt size={12} /> {manualSubmitting ? 'Granting...' : 'Grant Verification Exemption'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
