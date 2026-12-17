import React, { useState, useEffect } from 'react';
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
  Image,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { router } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { useAuth } from '../../../contexts/AuthContext';
import { canExportData } from '../../../utils/subAdminUtils';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Button } from '../../../components/Button';
import { Icon } from '../../../components/Icon';
import { BiometricManagementModal } from '../../../components/BiometricManagementModal';
import apiClient from '../../../services/api';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';

interface AttendanceSummary {
  totalEmployees: number;
  totalPresent: number;
  totalLate: number;
  totalHalfDay: number;
  totalLeave: number;
  totalNotMarked: number;
}

interface AttendanceRecord {
  id: string;
  employee_id: string;
  full_name: string;
  department: string;
  check_in_time: string;
  check_out_time: string;
  status: string;
  working_hours: string;
  source: string;
}

export default function SuperAdminAttendanceScreen() {
  useTranslation(); // subscribe to language changes
  const { user } = useAuth();
  const canExport = canExportData(user);
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors, isDark);
  const [activeTab, setActiveTab] = useState<'today' | 'history' | 'reports' | 'buildings' | 'enrollment'>('today');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [showCalendar, setShowCalendar] = useState(false);
  const [recPage, setRecPage] = useState(1);
  const [recPageSize, setRecPageSize] = useState<number | 'ALL'>(15);
  const [recSearch, setRecSearch] = useState('');
  const [recStatusFilter, setRecStatusFilter] = useState('ALL');
  const [recDeptFilter, setRecDeptFilter] = useState('ALL');
  const [recSourceFilter, setRecSourceFilter] = useState('ALL');
  const [calCursor, setCalCursor] = useState(() => { const d = new Date(); d.setDate(1); return d; });
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [exporting, setExporting] = useState(false);
  const [summary, setSummary] = useState<AttendanceSummary | null>(null);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  const attendanceTabs = [
    { id: 'today', label: 'Today', icon: '📅' },
    { id: 'history', label: 'History', icon: '📜' },
    { id: 'enrollment', label: 'Biometric Enrollment', icon: '🔐' },
  ];

  // ── Biometric Enrolment ────────────────────────────────────────
  const [missingList, setMissingList] = useState<any[]>([]);
  const [enrollmentLoading, setEnrollmentLoading] = useState(false);
  const [biometricModalVisible, setBiometricModalVisible] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null);
  const [faceImage, setFaceImage] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [enrollReason, setEnrollReason] = useState('');
  const [enrollBusy, setEnrollBusy] = useState(false);

  // ── Reports Tab ────────────────────────────────────────────────
  const [reportRecords, setReportRecords] = useState<any[]>([]);
  const [reportSummary, setReportSummary] = useState<any>(null);
  const [reportDepartments, setReportDepartments] = useState<string[]>([]);
  const [reportPage, setReportPage] = useState(1);
  const [reportTotalPages, setReportTotalPages] = useState(1);
  const [reportTotal, setReportTotal] = useState(0);
  const [reportSearch, setReportSearch] = useState('');
  const [reportStatus, setReportStatus] = useState('ALL');
  const [reportDept, setReportDept] = useState('ALL');
  const [reportSource, setReportSource] = useState('ALL');

  // ── Buildings / Geofences ──────────────────────────────────────
  const [buildings, setBuildings] = useState<any[]>([]);
  const [buildingsLoading, setBuildingsLoading] = useState(false);
  const [buildingModal, setBuildingModal] = useState(false);
  const [editingBuilding, setEditingBuilding] = useState<any>(null);
  const [buildingForm, setBuildingForm] = useState({
    name: '', code: '', address: '', tolerance_meters: '35',
    polygon_coordinates: '', is_active: true,
  });
  const [savingBuilding, setSavingBuilding] = useState(false);

  // ── Manual Attendance / Exemption / Re-attendance ──────────────
  const [manualModal, setManualModal] = useState(false);
  const [manualTarget, setManualTarget] = useState<any>(null);
  const [manualInnerTab, setManualInnerTab] = useState<'manual' | 'exemption'>('manual');
  const [manualForm, setManualForm] = useState({
    date: '', status: 'PRESENT', attendanceType: 'FULL_DAY',
    checkInTime: '09:30', checkOutTime: '', remarks: 'Manual attendance marked by Super Admin',
  });
  const [exemptionForm, setExemptionForm] = useState({
    bypassLocation: true, bypassFace: false,
    startDate: '', duration: 'today', reason: 'Super Admin location exemption approved',
  });
  const [manualBusy, setManualBusy] = useState(false);
  const [manualMsg, setManualMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadTodayAttendance = async () => {
    try {
      setError(null);
      const res = await apiClient.get('/attendance/admin/today', {
        params: { date: selectedDate }
      });
      if (res.data?.success) {
        setSummary(res.data.data.summary);
        setRecords((res.data.data.records || []).filter(Boolean));
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load attendance data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Date range for the selected period ending on selectedDate
  const getDateRange = () => {
    const end = new Date(selectedDate + 'T00:00:00');
    const start = new Date(end);
    if (period === 'week') start.setDate(end.getDate() - 6);
    else if (period === 'month') start.setDate(end.getDate() - 29);
    const fmt = (d: Date) => d.toISOString().split('T')[0];
    return { startDate: fmt(start), endDate: fmt(end) };
  };

  const loadHistoryAttendance = async () => {
    try {
      setError(null);
      const { startDate, endDate } = getDateRange();
      const res = await apiClient.get('/attendance/admin/history', {
        params: { startDate, endDate }
      });
      if (res.data?.success) {
        setSummary(res.data.data.summary);
        setRecords((res.data.data.records || []).filter(Boolean));
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load attendance history');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadMissingEnrollments = async () => {
    try {
      setError(null);
      setEnrollmentLoading(true);
      const res = await apiClient.get('/attendance/enrollment/missing');
      const list = res.data?.data?.employees || res.data?.employees || [];
      setMissingList(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Failed to load missing enrollments');
    } finally {
      setEnrollmentLoading(false);
      setRefreshing(false);
    }
  };

  const loadReports = async (page = reportPage) => {
    try {
      setError(null);
      const { startDate, endDate } = getDateRange();
      const res = await apiClient.get('/attendance/admin/reports', {
        params: {
          start_date: startDate,
          end_date: endDate,
          search: reportSearch || undefined,
          status: reportStatus !== 'ALL' ? reportStatus : undefined,
          department: reportDept !== 'ALL' ? reportDept : undefined,
          source: reportSource !== 'ALL' ? reportSource : undefined,
          page,
          limit: 20,
        }
      });
      if (res.data?.success) {
        const d = res.data.data || {};
        setReportRecords(d.records || d.data || []);
        setReportSummary(d.summary || null);
        setReportDepartments(d.departments || []);
        setReportPage(d.pagination?.currentPage || page);
        setReportTotalPages(d.pagination?.totalPages || 1);
        setReportTotal(d.pagination?.totalRecords || 0);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load attendance reports');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadBuildings = async () => {
    try {
      setError(null);
      setBuildingsLoading(true);
      const res = await apiClient.get('/attendance/admin/buildings');
      setBuildings(res.data?.data || res.data?.buildings || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load buildings');
    } finally {
      setBuildingsLoading(false);
      setRefreshing(false);
    }
  };

  const reloadCurrent = () => {
    if (activeTab === 'today') loadTodayAttendance();
    else if (activeTab === 'history') loadHistoryAttendance();
    else if (activeTab === 'reports') loadReports(reportPage);
    else loadMissingEnrollments();
  };

  const openBuildingModal = (b?: any) => {
    setEditingBuilding(b || null);
    setBuildingForm(b ? {
      name: b.name || '',
      code: b.code || '',
      address: b.address || '',
      tolerance_meters: String(b.tolerance_meters ?? 35),
      polygon_coordinates: Array.isArray(b.polygon_coordinates)
        ? b.polygon_coordinates.map((c: number[]) => `${c[0]}, ${c[1]}`).join('\n')
        : '',
      is_active: b.is_active !== false,
    } : { name: '', code: '', address: '', tolerance_meters: '35', polygon_coordinates: '', is_active: true });
    setBuildingModal(true);
  };

  const handleSaveBuilding = async () => {
    const lines = buildingForm.polygon_coordinates.split('\n').map((l) => l.trim()).filter(Boolean);
    const coords = lines.map((l) => l.split(',').map((s) => parseFloat(s.trim())))
      .filter((p) => p.length >= 2 && !isNaN(p[0]) && !isNaN(p[1]))
      .map((p) => [p[0], p[1]]);
    if (!buildingForm.name.trim() || coords.length < 3) {
      Alert.alert('Validation', 'Name and at least 3 polygon coordinates (lat, lng per line) are required');
      return;
    }
    const codeVal = (buildingForm.code || buildingForm.name).trim().toUpperCase().replace(/[^A-Z0-9]/g, '_');
    try {
      setSavingBuilding(true);
      const payload = {
        name: buildingForm.name.trim(),
        code: codeVal,
        address: buildingForm.address.trim(),
        tolerance_meters: Number(buildingForm.tolerance_meters) || 35,
        polygon_coordinates: coords,
        is_active: buildingForm.is_active,
      };
      if (editingBuilding?.id) {
        await apiClient.put(`/attendance/admin/buildings/${editingBuilding.id}`, payload);
      } else {
        await apiClient.post('/attendance/admin/buildings', payload);
      }
      setBuildingModal(false);
      loadBuildings();
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || err.message || 'Failed to save building');
    } finally {
      setSavingBuilding(false);
    }
  };

  const handleDeleteBuilding = (b: any) => {
    Alert.alert('Delete Building', `Delete "${b.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          try {
            await apiClient.delete(`/attendance/admin/buildings/${b.id}`);
            loadBuildings();
          } catch (err: any) {
            Alert.alert('Error', err.response?.data?.message || 'Failed to delete building');
          }
        },
      },
    ]);
  };

  // ── Manual attendance / exemption / re-attendance ──────────────
  const openManualModal = (record: any) => {
    const rowDate = record?.date || record?.attendance_date || selectedDate;
    setManualTarget(record);
    setManualInnerTab('manual');
    setManualMsg(null);
    const fmtTime = (t?: string) => t ? new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
    setManualForm({
      date: rowDate,
      status: record?.status || 'PRESENT',
      attendanceType: 'FULL_DAY',
      checkInTime: fmtTime(record?.check_in_time) || '09:30',
      checkOutTime: fmtTime(record?.check_out_time),
      remarks: 'Manual attendance marked by Super Admin',
    });
    setExemptionForm({
      bypassLocation: true, bypassFace: false,
      startDate: rowDate, duration: 'today',
      reason: 'Super Admin location exemption approved',
    });
    setManualModal(true);
  };

  const handleSubmitManual = async () => {
    if (!manualTarget?.employee_id || manualBusy) return;
    setManualBusy(true);
    setManualMsg(null);
    try {
      const res = await apiClient.post('/attendance/admin/manual-mark', {
        employeeId: manualTarget.employee_id,
        date: manualForm.date,
        status: manualForm.status,
        attendanceType: manualForm.attendanceType,
        checkInTime: manualForm.checkInTime,
        checkOutTime: manualForm.checkOutTime || null,
        remarks: manualForm.remarks,
      });
      setManualMsg({ type: 'success', text: res.data?.message || 'Manual attendance marked successfully' });
      setTimeout(() => { setManualModal(false); reloadCurrent(); }, 1200);
    } catch (err: any) {
      setManualMsg({ type: 'error', text: err.response?.data?.message || err.message || 'Failed to mark attendance' });
    } finally {
      setManualBusy(false);
    }
  };

  const handleSubmitExemption = async () => {
    if (!manualTarget?.employee_id || manualBusy) return;
    setManualBusy(true);
    setManualMsg(null);
    const start = new Date(exemptionForm.startDate + 'T00:00:00');
    const end = new Date(start);
    if (exemptionForm.duration === '7days') end.setDate(end.getDate() + 7);
    else if (exemptionForm.duration === '30days') end.setDate(end.getDate() + 30);
    else if (exemptionForm.duration === 'permanent') end.setFullYear(end.getFullYear() + 2);
    try {
      const res = await apiClient.post(`/attendance/admin/employee/${manualTarget.employee_id}/exemption`, {
        bypassLocation: exemptionForm.bypassLocation,
        bypassFace: exemptionForm.bypassFace,
        startDate: exemptionForm.startDate,
        endDate: end.toISOString().split('T')[0],
        bypassReason: exemptionForm.reason,
      });
      setManualMsg({ type: 'success', text: res.data?.message || 'Exemption granted successfully' });
      setTimeout(() => { setManualModal(false); reloadCurrent(); }, 1200);
    } catch (err: any) {
      setManualMsg({ type: 'error', text: err.response?.data?.message || err.message || 'Failed to set exemption' });
    } finally {
      setManualBusy(false);
    }
  };

  const handleReAttendance = (record: any) => {
    Alert.alert('Grant Re-attendance', `Allow ${txt(record.full_name)} to check out again for ${selectedDate}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Allow',
        onPress: async () => {
          try {
            const res = await apiClient.post('/attendance/admin/re-attendance', {
              employeeId: record.employee_id,
              date: selectedDate,
              mode: 'RESET_CHECKOUT',
            });
            Alert.alert('Success', res.data?.message || 'Re-attendance granted');
            reloadCurrent();
          } catch (err: any) {
            Alert.alert('Error', err.response?.data?.message || 'Failed to grant re-attendance');
          }
        },
      },
    ]);
  };

  useEffect(() => {
    setLoading(true);
    if (activeTab === 'today') {
      loadTodayAttendance();
    } else if (activeTab === 'history') {
      loadHistoryAttendance();
    } else if (activeTab === 'reports') {
      loadReports(1);
    } else if (activeTab === 'buildings') {
      loadBuildings();
    } else {
      loadMissingEnrollments();
    }
  }, [activeTab, selectedDate, period, reportSearch, reportStatus, reportDept, reportSource]);

  const handleExport = async (format: 'csv' | 'xlsx') => {
    try {
      setExporting(true);
      const { startDate, endDate } = getDateRange();
      const res = await apiClient.get('/attendance/admin/reports/export', {
        params: { format, start_date: startDate, end_date: endDate },
        responseType: 'arraybuffer',
      });
      const buffer = res.data as ArrayBuffer;
      const bytes = new Uint8Array(buffer);
      // Pure-JS base64 encode — global.btoa is unreliable in Hermes
      const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      let base64 = '';
      for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : 0, b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
        base64 += B64[b0 >> 2] + B64[((b0 & 3) << 4) | (b1 >> 4)] + (i + 1 < bytes.length ? B64[((b1 & 15) << 2) | (b2 >> 6)] : '=') + (i + 2 < bytes.length ? B64[b2 & 63] : '=');
      }
      const ext = format === 'xlsx' ? 'xlsx' : 'csv';
      const mime = format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv';
      const uri = `${FileSystem.cacheDirectory}attendance-report-${startDate}-to-${endDate}.${ext}`;
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: mime, dialogTitle: 'Export Attendance Report' });
      } else {
        Alert.alert('Export Ready', `File saved: ${uri}`);
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err.response?.data?.message || err.message || 'Could not export attendance report');
    } finally {
      setExporting(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    if (activeTab === 'today') {
      loadTodayAttendance();
    } else if (activeTab === 'history') {
      loadHistoryAttendance();
    } else {
      loadMissingEnrollments();
    }
  };

  // ── Biometric enrolment actions ────────────────────────────────
  const openBiometricModal = (emp: any) => {
    setSelectedEmployee(emp);
    setFaceImage(null);
    setEnrollReason('');
    setBiometricModalVisible(true);
  };

  const captureFace = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(i18n.t('app_app_super_admin_attendance.alert_permission_required','Permission Required'), i18n.t('app_app_super_admin_attendance.alertmsg_camera_access_is_needed_to_cap','Camera access is needed to capture the employee face.'));
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      cameraType: ImagePicker.CameraType.front,
      quality: 0.7,
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (!result.canceled && result.assets?.[0]) {
      const asset = result.assets[0];
      setFaceImage({
        uri: asset.uri,
        name: asset.fileName || `face_${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      });
    }
  };

  const submitBiometricEnrollment = async () => {
    if (!faceImage) {
      Alert.alert(i18n.t('app_app_super_admin_attendance.alert_missing_data','Missing Data'), i18n.t('app_app_super_admin_attendance.alertmsg_capture_a_face_photograph_befo','Capture a face photograph before submitting.'));
      return;
    }
    try {
      setEnrollBusy(true);

      // Re-enrollment sessions require a reason of at least 5 characters.
      const reason = enrollReason.trim().length >= 5
        ? enrollReason.trim()
        : 'Super Admin biometric enrollment';

      const sessionRes = await apiClient.post('/attendance/enrollment/re-enrollment/session', {
        employee_id: selectedEmployee?.employee_id || selectedEmployee?.id,
        reason,
      });
      const token = sessionRes.data?.data?.sessionToken || sessionRes.data?.data?.session_token;
      if (!token) {
        Alert.alert(i18n.t('app_app_super_admin_attendance.alert_unavailable','Unavailable'), i18n.t('app_app_super_admin_attendance.alertmsg_could_not_start_an_enrollment','Could not start an enrollment session for this employee.'));
        return;
      }

      const formData = new FormData();
      formData.append('session_token', token);
      formData.append('reason', reason);
      formData.append('face_image', {
        uri: faceImage.uri,
        name: faceImage.name,
        type: faceImage.type,
      } as any);

      await apiClient.post('/attendance/enrollment/re-enrollment/commit', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setBiometricModalVisible(false);
      Alert.alert('Enrolled', `Biometric reference updated for ${selectedEmployee?.full_name || 'employee'}.`);
      loadMissingEnrollments();
    } catch (err: any) {
      Alert.alert('Failed', err.response?.data?.message || 'Could not commit biometric enrollment');
    } finally {
      setEnrollBusy(false);
    }
  };

  const sendReminder = async (emp: any) => {
    try {
      await apiClient.post('/attendance/enrollment/reminder', {
        employee_id: emp.employee_id || emp.id,
        message: 'Please complete your face verification enrollment.',
      });
      Alert.alert('Reminder Sent', `A face-verification reminder was sent to ${emp.full_name || 'the employee'}.`);
      loadMissingEnrollments();
    } catch (err: any) {
      Alert.alert('Failed', err.response?.data?.message || 'Could not send reminder');
    }
  };

  const txt = (v: any) => (v == null ? '--' : typeof v === 'object' ? JSON.stringify(v) : String(v));

  const formatTime = (timeStr: string) => {
    if (!timeStr) return '--';
    const date = new Date(timeStr);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const getStatusColor = (status: string) => {
    switch (String(status ?? 'UNKNOWN').toUpperCase()) {
      case 'PRESENT':
        return colors.success;
      case 'LATE':
        return '#F59E0B';
      case 'HALF_DAY':
        return colors.primary;
      case 'LEAVE':
        return colors.primary;
      case 'ABSENT':
        return '#EF4444';
      default:
        return '#6B7280';
    }
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>{i18n.t('attendance.loading_attendance_data','Loading attendance data...')} </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
    >
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { flex: 1, marginLeft: 4 }]}>{i18n.t('attendance.attendance_dashboard','Attendance Dashboard')} </Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => onRefresh()}
            style={styles.headerIconBtn}
            accessibilityLabel="Refresh Attendance"
          >
            <Icon name="refresh-cw" size={17} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/super-admin/working-hours' as any)}
            style={styles.headerIconBtn}
            accessibilityLabel="Working Hours Settings"
          >
            <Icon name="clock" size={17} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/super-admin/penalty-settings' as any)}
            style={styles.headerIconBtn}
            accessibilityLabel="Penalty Settings"
          >
            <Icon name="alert-triangle" size={17} color="#F59E0B" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Tabs (Super Admin Theme) */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsScroll} contentContainerStyle={styles.tabsContainer}>
        {([
          { key: 'today', label: 'Today', icon: 'calendar' },
          { key: 'history', label: 'History', icon: 'clock' },
          { key: 'reports', label: 'Reports', icon: 'bar-chart-2' },
          { key: 'buildings', label: 'Buildings', icon: 'map-pin' },
          { key: 'enrollment', label: 'Biometric', icon: 'shield' },
        ] as const).map((t) => {
          const active = activeTab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              style={[styles.tab, active && styles.activeTab]}
              onPress={() => setActiveTab(t.key)}
            >
              <Icon name={t.icon as any} size={14} color={active ? '#FFFFFF' : colors.textMid} />
              <Text style={[styles.tabText, active && styles.activeTabText]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Date Picker */}
      {activeTab !== 'enrollment' && activeTab !== 'buildings' && (
        <View style={styles.dateContainer}>
          <Text style={styles.dateLabel}>{i18n.t('attendance.date','Date:')} </Text>
          <View style={styles.dateButton}>
            <TextInput
              style={styles.dateInput}
              value={selectedDate}
              onChangeText={(t) => setSelectedDate(t)}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.textLight}
            />
            <TouchableOpacity onPress={() => setShowCalendar(true)}>
              <Icon name="calendar" size={16} color={colors.primary} />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {error && (
        <View style={styles.errorBanner}>
          <Icon name="alert-circle" size={18} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* Summary Cards (Neutral Super Admin Theme + 5th Half Day / Leave Card) */}
      {(activeTab === 'today' || activeTab === 'history') && summary && (
        <View style={styles.summaryGrid}>
          <View style={styles.summaryCard}>
            <Text style={[styles.summaryValue, { color: colors.primary }]}>{summary.totalEmployees}</Text>
            <Text style={styles.summaryLabel}>{i18n.t('attendance.total_employees','Total Employees')} </Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={[styles.summaryValue, { color: colors.success }]}>{summary.totalPresent}</Text>
            <Text style={styles.summaryLabel}>{i18n.t('attendance.present','Present')} </Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={[styles.summaryValue, { color: '#F59E0B' }]}>{summary.totalLate}</Text>
            <Text style={styles.summaryLabel}>{i18n.t('attendance.late','Late')} </Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={[styles.summaryValue, { color: '#8B5CF6' }]}>{(summary.totalHalfDay || 0) + (summary.totalLeave || 0)}</Text>
            <Text style={styles.summaryLabel}>Half Day / Leave</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={[styles.summaryValue, { color: '#EF4444' }]}>{summary.totalNotMarked}</Text>
            <Text style={styles.summaryLabel}>{i18n.t('attendance.not_marked','Not Marked')} </Text>
          </View>
        </View>
      )}

      {/* Biometric Enrolment Queue */}
      {activeTab === 'enrollment' ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{i18n.t('attendance.face_verification_pending','Face Verification Pending')} </Text>

          {enrollmentLoading && missingList.length === 0 ? (
            <View style={styles.centerContainer}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.loadingText}>{i18n.t('attendance.loading_employees','Loading employees...')} </Text>
            </View>
          ) : missingList.length === 0 ? (
            <Card style={styles.emptyCard}>
              <Icon name="shield-check" size={48} color={colors.textLight} />
              <Text style={styles.emptyText}>{i18n.t('attendance.all_employees_are_enrolled','All employees are enrolled')} </Text>
            </Card>
          ) : (
            missingList.map((emp) => (
              <Card key={emp.id || emp.employee_id} style={styles.recordCard}>
                <View style={styles.recordHeader}>
                  <View style={styles.recordInfo}>
                    <Text style={styles.recordName}>{emp.full_name || 'Employee'}</Text>
                    <Text style={styles.recordDetail}>{emp.designation || emp.department || '—'}</Text>
                    <Text style={styles.recordDetail}>{emp.employee_id}</Text>
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: colors.warningSoft }]}>
                    <Text style={[styles.statusText, { color: '#B45309' }]}>{i18n.t('attendance.pending','PENDING')} </Text>
                  </View>
                </View>

                <View style={styles.enrollActions}>
                  <TouchableOpacity
                    style={[styles.enrollBtn, { backgroundColor: colors.primary }]}
                    onPress={() => openBiometricModal(emp)}
                    disabled={enrollBusy}
                  >
                    <Icon name="camera" size={14} color="#fff" />
                    <Text style={styles.enrollBtnText}>{i18n.t('attendance.enroll_face','Enroll Face')} </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.enrollBtn, { backgroundColor: '#F59E0B' }]}
                    onPress={() => sendReminder(emp)}
                  >
                    <Icon name="bell" size={14} color="#fff" />
                    <Text style={styles.enrollBtnText}>{i18n.t('attendance.send_reminder','Send Reminder')} </Text>
                  </TouchableOpacity>
                </View>
              </Card>
            ))
          )}
        </View>
      ) : activeTab === 'reports' ? (
      /* Reports & Export */
      <View style={styles.section}>
        {reportSummary && (
          <View style={styles.summaryGrid}>
            <View style={styles.summaryCard}><Text style={styles.summaryValue}>{reportSummary.total_records ?? reportTotal}</Text><Text style={styles.summaryLabel}>Total Records</Text></View>
            <View style={[styles.summaryCard, { borderLeftColor: colors.success }]}><Text style={[styles.summaryValue, { color: colors.success }]}>{reportSummary.present_count ?? 0}</Text><Text style={styles.summaryLabel}>Present</Text></View>
            <View style={[styles.summaryCard, { borderLeftColor: '#F59E0B' }]}><Text style={[styles.summaryValue, { color: '#F59E0B' }]}>{reportSummary.late_count ?? 0}</Text><Text style={styles.summaryLabel}>Late</Text></View>
            <View style={[styles.summaryCard, { borderLeftColor: '#8B5CF6' }]}><Text style={[styles.summaryValue, { color: '#8B5CF6' }]}>{reportSummary.half_day_count ?? 0}</Text><Text style={styles.summaryLabel}>Half Day</Text></View>
            <View style={[styles.summaryCard, { borderLeftColor: '#EF4444' }]}><Text style={[styles.summaryValue, { color: '#EF4444' }]}>{reportSummary.leave_count ?? reportSummary.absent_count ?? 0}</Text><Text style={styles.summaryLabel}>Leave/Absent</Text></View>
            <View style={[styles.summaryCard, { borderLeftColor: colors.primary }]}><Text style={[styles.summaryValue, { color: colors.primary }]}>{reportSummary.total_working_duration || '0h'}</Text><Text style={styles.summaryLabel}>Work Duration</Text></View>
          </View>
        )}

        <View style={styles.searchBox}>
          <Icon name="search" size={16} color={colors.textLight} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search employee..."
            value={reportSearch}
            onChangeText={setReportSearch}
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChips}>
          {['ALL', 'PRESENT', 'LATE', 'HALF_DAY', 'LEAVE', 'ABSENT'].map((s) => (
            <TouchableOpacity key={s} style={[styles.periodChip, reportStatus === s && styles.periodChipActive]} onPress={() => { setReportStatus(s); setReportPage(1); }}>
              <Text style={[styles.periodChipText, reportStatus === s && styles.periodChipTextActive]}>{s.replace('_', ' ')}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChips}>
          <TouchableOpacity style={[styles.periodChip, reportDept === 'ALL' && styles.periodChipActive]} onPress={() => setReportDept('ALL')}>
            <Text style={[styles.periodChipText, reportDept === 'ALL' && styles.periodChipTextActive]}>All Depts</Text>
          </TouchableOpacity>
          {reportDepartments.map((d) => (
            <TouchableOpacity key={d} style={[styles.periodChip, reportDept === d && styles.periodChipActive]} onPress={() => setReportDept(d)}>
              <Text style={[styles.periodChipText, reportDept === d && styles.periodChipTextActive]}>{d}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChips}>
          {['ALL', 'BIOMETRIC', 'MANUAL', 'EXEMPTION'].map((s) => (
            <TouchableOpacity key={s} style={[styles.periodChip, reportSource === s && styles.periodChipActive]} onPress={() => setReportSource(s)}>
              <Text style={[styles.periodChipText, reportSource === s && styles.periodChipTextActive]}>{s === 'ALL' ? 'All Sources' : s}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {canExport && (
          <View style={styles.exportRow}>
            <TouchableOpacity style={[styles.exportBtn, { backgroundColor: colors.primary }]} onPress={() => handleExport('csv')} disabled={exporting}>
              {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={13} color="#fff" />}
              <Text style={styles.exportBtnText}>CSV</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.exportBtn, { backgroundColor: colors.primary }]} onPress={() => handleExport('xlsx')} disabled={exporting}>
              {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={13} color="#fff" />}
              <Text style={styles.exportBtnText}>Excel</Text>
            </TouchableOpacity>
          </View>
        )}

        {reportRecords.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Icon name="file-text" size={48} color={colors.textLight} />
            <Text style={styles.emptyText}>No records found</Text>
          </Card>
        ) : reportRecords.map((record: any) => (
          <Card key={record.id || record.employee_id} style={styles.recordCard}>
            <View style={styles.recordHeader}>
              <View style={styles.recordInfo}>
                <Text style={styles.recordName}>{txt(record.full_name)}</Text>
                <Text style={styles.recordDetail}>{txt(record.department)}</Text>
                <Text style={styles.recordDetail}>{txt(record.employee_id)}</Text>
              </View>
              <View style={[styles.statusBadge, { backgroundColor: `${getStatusColor(record.status)}20` }]}>
                <Text style={[styles.statusText, { color: getStatusColor(record.status) }]}>{txt(record.status)}</Text>
              </View>
            </View>
            <View style={styles.recordTimes}>
              <View style={styles.timeItem}><Text style={styles.timeLabel}>In: </Text><Text style={styles.timeValue}>{formatTime(record.check_in_time)}</Text></View>
              <View style={styles.timeItem}><Text style={styles.timeLabel}>Out: </Text><Text style={styles.timeValue}>{formatTime(record.check_out_time)}</Text></View>
              <View style={styles.timeItem}><Text style={styles.timeLabel}>Hrs: </Text><Text style={styles.timeValue}>{txt(record.working_hours)}</Text></View>
              <View style={styles.timeItem}><Text style={styles.timeLabel}>Src: </Text><Text style={[styles.timeValue, { textTransform: 'uppercase' }]}>{txt(record.source)}</Text></View>
            </View>
            <View style={styles.rowActions}>
              <TouchableOpacity style={styles.rowActionBtn} onPress={() => openManualModal(record)}>
                <Icon name="edit-2" size={13} color={colors.primary} />
                <Text style={[styles.rowActionText, { color: colors.primary }]}>Mark</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.rowActionBtn} onPress={() => handleReAttendance(record)}>
                <Icon name="rotate-cw" size={13} color="#F59E0B" />
                <Text style={[styles.rowActionText, { color: '#F59E0B' }]}>Re-allow</Text>
              </TouchableOpacity>
            </View>
          </Card>
        ))}

        {reportTotalPages > 1 && (
          <View style={styles.paginationRow}>
            <TouchableOpacity style={[styles.pageBtn, reportPage <= 1 && { opacity: 0.4 }]} disabled={reportPage <= 1} onPress={() => loadReports(reportPage - 1)}>
              <Text style={styles.pageBtnText}>Prev</Text>
            </TouchableOpacity>
            <Text style={styles.pageInfo}>Page {reportPage} of {reportTotalPages} • {reportTotal} records</Text>
            <TouchableOpacity style={[styles.pageBtn, reportPage >= reportTotalPages && { opacity: 0.4 }]} disabled={reportPage >= reportTotalPages} onPress={() => loadReports(reportPage + 1)}>
              <Text style={styles.pageBtnText}>Next</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
      ) : activeTab === 'buildings' ? (
      /* Office Buildings & Geofences */
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Office Buildings & Geofences</Text>
          <TouchableOpacity style={styles.addBuildingBtn} onPress={() => openBuildingModal()}>
            <Icon name="plus" size={14} color="#fff" />
            <Text style={styles.addBuildingText}>Add Building</Text>
          </TouchableOpacity>
        </View>
        {buildingsLoading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 20 }} />
        ) : buildings.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Icon name="map-pin" size={48} color={colors.textLight} />
            <Text style={styles.emptyText}>No office buildings configured</Text>
          </Card>
        ) : buildings.map((b: any) => (
          <Card key={b.id} style={styles.recordCard}>
            <View style={styles.recordHeader}>
              <View style={styles.recordInfo}>
                <Text style={styles.recordName}>{b.name}</Text>
                <Text style={styles.recordDetail}>{b.code} • {b.address || 'No address'}</Text>
                <Text style={styles.recordDetail}>Tolerance: {b.tolerance_meters ?? 35}m • {Array.isArray(b.polygon_coordinates) ? b.polygon_coordinates.length : 0} points</Text>
              </View>
              <View style={[styles.statusBadge, { backgroundColor: b.is_active === false ? '#FEE2E2' : '#DCFCE7' }]}>
                <Text style={[styles.statusText, { color: b.is_active === false ? '#B91C1C' : '#166534' }]}>{b.is_active === false ? 'INACTIVE' : 'ACTIVE'}</Text>
              </View>
            </View>
            <View style={styles.rowActions}>
              <TouchableOpacity style={styles.rowActionBtn} onPress={() => openBuildingModal(b)}>
                <Icon name="edit-2" size={13} color={colors.primary} />
                <Text style={[styles.rowActionText, { color: colors.primary }]}>Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.rowActionBtn} onPress={() => handleDeleteBuilding(b)}>
                <Icon name="trash-2" size={13} color="#EF4444" />
                <Text style={[styles.rowActionText, { color: '#EF4444' }]}>Delete</Text>
              </TouchableOpacity>
            </View>
          </Card>
        ))}
      </View>
      ) : (
      /* Attendance Records */
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
            {activeTab === 'today' ? 'Today\'s Attendance' : 'Attendance Records'}
          </Text>
          <View style={styles.exportRow}>
            {records.length > 0 && (
              <TouchableOpacity
                style={[styles.exportBtn, { backgroundColor: colors.primary }]}
                onPress={() => openManualModal(records[0])}
              >
                <Icon name="edit-2" size={12} color="#fff" />
                <Text style={styles.exportBtnText}>Manual Mark</Text>
              </TouchableOpacity>
            )}
            {activeTab === 'history' && canExport && (
              <>
                <TouchableOpacity
                  style={[styles.exportBtn, { backgroundColor: colors.primary }]}
                  onPress={() => handleExport('csv')}
                  disabled={exporting}
                >
                  {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={13} color="#fff" />}
                  <Text style={styles.exportBtnText}>CSV</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.exportBtn, { backgroundColor: colors.primary }]}
                  onPress={() => handleExport('xlsx')}
                  disabled={exporting}
                >
                  {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={13} color="#fff" />}
                  <Text style={styles.exportBtnText}>Excel</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>

        {activeTab === 'history' && (
          <View style={styles.periodRow}>
            {(['day', 'week', 'month'] as const).map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.periodChip, period === p && styles.periodChipActive]}
                onPress={() => { setPeriod(p); setRecPage(1); }}
              >
                <Text style={[styles.periodChipText, period === p && styles.periodChipTextActive]}>
                  {p === 'day' ? 'Day' : p === 'week' ? 'Week' : 'Month'}
                </Text>
              </TouchableOpacity>
            ))}
            <Text style={styles.periodRangeText}>
              {getDateRange().startDate} → {getDateRange().endDate}
            </Text>
          </View>
        )}

        {/* Search & Filters (Website Parity) */}
        <View style={[styles.searchBox, { marginBottom: 8 }]}>
          <Icon name="search" size={16} color={colors.textLight} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search by employee name, ID, or department..."
            placeholderTextColor={colors.textLight}
            value={recSearch}
            onChangeText={(t) => { setRecSearch(t); setRecPage(1); }}
          />
          {recSearch.length > 0 && (
            <TouchableOpacity onPress={() => { setRecSearch(''); setRecPage(1); }}>
              <Icon name="x" size={15} color={colors.textLight} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChips}>
          {['ALL', 'PRESENT', 'LATE', 'HALF_DAY', 'LEAVE', 'ABSENT', 'NOT_MARKED'].map((s) => (
            <TouchableOpacity
              key={s}
              style={[styles.periodChip, recStatusFilter === s && styles.periodChipActive]}
              onPress={() => { setRecStatusFilter(s); setRecPage(1); }}
            >
              <Text style={[styles.periodChipText, recStatusFilter === s && styles.periodChipTextActive]}>
                {s.replace('_', ' ')}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {(() => {
          const uniqueDepts = Array.from(new Set((records || []).filter(Boolean).map((r: any) => r.department).filter(Boolean))).sort();
          if (uniqueDepts.length === 0) return null;
          return (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChips}>
              <TouchableOpacity
                style={[styles.periodChip, recDeptFilter === 'ALL' && styles.periodChipActive]}
                onPress={() => { setRecDeptFilter('ALL'); setRecPage(1); }}
              >
                <Text style={[styles.periodChipText, recDeptFilter === 'ALL' && styles.periodChipTextActive]}>All Depts</Text>
              </TouchableOpacity>
              {uniqueDepts.map((d: any) => (
                <TouchableOpacity
                  key={d}
                  style={[styles.periodChip, recDeptFilter === d && styles.periodChipActive]}
                  onPress={() => { setRecDeptFilter(d); setRecPage(1); }}
                >
                  <Text style={[styles.periodChipText, recDeptFilter === d && styles.periodChipTextActive]}>{d}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          );
        })()}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.filterChips, { marginBottom: 10 }]}>
          {['ALL', 'BIOMETRIC', 'MANUAL', 'EXEMPTION'].map((s) => (
            <TouchableOpacity
              key={s}
              style={[styles.periodChip, recSourceFilter === s && styles.periodChipActive]}
              onPress={() => { setRecSourceFilter(s); setRecPage(1); }}
            >
              <Text style={[styles.periodChipText, recSourceFilter === s && styles.periodChipTextActive]}>
                {s === 'ALL' ? 'All Sources' : s}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {(() => {
          const q = recSearch.trim().toLowerCase();
          const filteredRecords = (records || []).filter(Boolean).filter((r: any) => {
            if (q) {
              const match =
                String(r.full_name || '').toLowerCase().includes(q) ||
                String(r.employee_code || r.employee_id || '').toLowerCase().includes(q) ||
                String(r.department || '').toLowerCase().includes(q);
              if (!match) return false;
            }
            if (recStatusFilter !== 'ALL' && String(r.status || '').toUpperCase() !== recStatusFilter) return false;
            if (recDeptFilter !== 'ALL' && String(r.department || '') !== recDeptFilter) return false;
            if (recSourceFilter !== 'ALL' && String(r.source || '').toUpperCase() !== recSourceFilter) return false;
            return true;
          });

          const total = filteredRecords.length;
          const effSize = recPageSize === 'ALL' ? Math.max(total, 1) : recPageSize;
          const tp = Math.max(1, Math.ceil(total / effSize));
          const sp = Math.min(recPage, tp);
          const paged = recPageSize === 'ALL'
            ? filteredRecords
            : filteredRecords.slice((sp - 1) * effSize, sp * effSize);

          if (total === 0) {
            return (
              <Card style={styles.emptyCard}>
                <Icon name="calendar" size={48} color={colors.textLight} />
                <Text style={styles.emptyText}>{i18n.t('attendance.no_attendance_records_found','No attendance records found')} </Text>
              </Card>
            );
          }

          return (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
                <View>
                  {/* Table header */}
                  <View style={[styles.recordCard, styles.tableHeaderRow, { width: 880, marginBottom: spacing.xs, backgroundColor: isDark ? 'rgba(27,116,187,0.18)' : '#EBF3FB' }]}>
                    {[['ID', 0.9], ['Name', 1.4], ['Department', 1.1], ['Check-In', 0.9], ['Check-Out', 0.9], ['Hours', 0.7], ['Source', 0.8], ['Status', 1], ['Action', 1.3]].map(([h, f]: any) => (
                      <Text key={h} style={[styles.tableHeaderText, { flex: f }]}>{h}</Text>
                    ))}
                  </View>
                  {paged.map((record: any, idx: number) => (
                    <View key={record.id || `${record.employee_id}-${idx}`} style={[styles.recordCard, styles.tableRow, { width: 880, backgroundColor: idx % 2 === 0 ? (isDark ? '#1E293B' : '#FFFFFF') : (isDark ? '#172033' : '#F8FAFC') }]}>
                      <Text style={[styles.tableCell, { flex: 0.9, color: colors.primary, fontWeight: '700' }]}>{txt(record.employee_code || record.employee_id || '--')}</Text>
                      <Text style={[styles.tableCell, { flex: 1.4, fontWeight: '700' }]}>{txt(record.full_name)}</Text>
                      <Text style={[styles.tableCell, { flex: 1.1 }]}>{txt(record.department)}</Text>
                      <Text style={[styles.tableCell, { flex: 0.9 }]}>{formatTime(record.check_in_time)}</Text>
                      <Text style={[styles.tableCell, { flex: 0.9 }]}>{formatTime(record.check_out_time)}</Text>
                      <Text style={[styles.tableCell, { flex: 0.7 }]}>{txt(record.working_hours)}</Text>
                      <Text style={[styles.tableCell, { flex: 0.8, textTransform: 'uppercase' }]}>{txt(record.source)}</Text>
                      <View style={{ flex: 1, alignItems: 'flex-start' }}>
                        <View style={[styles.statusBadge, { backgroundColor: `${getStatusColor(record.status)}20` }]}>
                          <Text style={[styles.statusText, { color: getStatusColor(record.status) }]}>{txt(record.status)}</Text>
                        </View>
                      </View>
                      <View style={[styles.tableActions, { flex: 1.3 }]}>
                        <TouchableOpacity style={styles.rowActionBtn} onPress={() => openManualModal(record)}>
                          <Icon name="edit-2" size={13} color={colors.primary} />
                          <Text style={[styles.rowActionText, { color: colors.primary }]}>Mark</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.rowActionBtn} onPress={() => handleReAttendance(record)}>
                          <Icon name="rotate-cw" size={13} color="#F59E0B" />
                          <Text style={[styles.rowActionText, { color: '#F59E0B' }]}>Re-allow</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              </ScrollView>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingVertical: 12, paddingBottom: 40, flexWrap: 'wrap', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                  {([10, 15, 25, 50, 'ALL'] as const).map(n => (
                    <TouchableOpacity key={String(n)} onPress={() => { setRecPageSize(n); setRecPage(1); }} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: recPageSize === n ? colors.primary : (isDark ? '#1E293B' : '#F1F5F9') }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: recPageSize === n ? '#fff' : colors.text }}>{n === 'ALL' ? 'All' : n}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>Page {sp} of {tp} • {total} records</Text>
                {recPageSize !== 'ALL' && tp > 1 && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity disabled={sp <= 1} onPress={() => setRecPage(p => Math.max(1, p - 1))} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: sp <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}>
                      <Text style={{ color: sp <= 1 ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Previous</Text>
                    </TouchableOpacity>
                    <TouchableOpacity disabled={sp >= tp} onPress={() => setRecPage(p => Math.min(tp, p + 1))} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: sp >= tp ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}>
                      <Text style={{ color: sp >= tp ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </>
          );
        })()}
      </View>
      )}

      {/* Calendar Picker Modal */}
      <Modal visible={showCalendar} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { padding: spacing.md }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <TouchableOpacity onPress={() => setCalCursor(new Date(calCursor.getFullYear(), calCursor.getMonth() - 1, 1))}>
                <Icon name="chevron-left" size={20} color={colors.text} />
              </TouchableOpacity>
              <Text style={{ fontWeight: '800', color: colors.text, fontSize: 15 }}>
                {calCursor.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
              </Text>
              <TouchableOpacity onPress={() => setCalCursor(new Date(calCursor.getFullYear(), calCursor.getMonth() + 1, 1))}>
                <Icon name="chevron-right" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', marginBottom: 4 }}>
              {['Su','Mo','Tu','We','Th','Fr','Sa'].map(d => (
                <Text key={d} style={{ flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '700', color: colors.textLight }}>{d}</Text>
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {(() => {
                const y = calCursor.getFullYear(), m = calCursor.getMonth();
                const first = new Date(y, m, 1).getDay();
                const days = new Date(y, m + 1, 0).getDate();
                const cells: any[] = [];
                for (let i = 0; i < first; i++) cells.push(<View key={'e'+i} style={{ width: '14.28%', aspectRatio: 1 }} />);
                for (let d = 1; d <= days; d++) {
                  const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                  const sel = iso === selectedDate;
                  cells.push(
                    <TouchableOpacity key={d} style={{ width: '14.28%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' }}
                      onPress={() => { setSelectedDate(iso); setShowCalendar(false); }}>
                      <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? colors.primary : 'transparent' }}>
                        <Text style={{ fontSize: 13, fontWeight: sel ? '800' : '600', color: sel ? '#fff' : colors.text }}>{d}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                }
                return cells;
              })()}
            </View>
            <TouchableOpacity onPress={() => setShowCalendar(false)} style={{ marginTop: 10, alignSelf: 'center' }}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Manual Attendance / Exemption Modal */}
      <Modal visible={manualModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View>
                <Text style={styles.modalTitle}>{manualTarget?.full_name || 'Employee'}</Text>
                <Text style={styles.modalSub}>{[manualTarget?.employee_code || manualTarget?.employee_id, manualTarget?.designation].filter(Boolean).join(' • ') || manualTarget?.full_name}</Text>
              </View>
              <TouchableOpacity onPress={() => setManualModal(false)}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalTitle, { fontSize: 15, marginBottom: 8 }]}>Mark Attendance</Text>
            <View style={styles.innerTabRow}>
              <TouchableOpacity style={[styles.innerTab, manualInnerTab === 'manual' && styles.innerTabActive]} onPress={() => setManualInnerTab('manual')}>
                <Text style={[styles.innerTabText, manualInnerTab === 'manual' && styles.innerTabTextActive]}>Manual Mark</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.innerTab, manualInnerTab === 'exemption' && styles.innerTabActive]} onPress={() => setManualInnerTab('exemption')}>
                <Text style={[styles.innerTabText, manualInnerTab === 'exemption' && styles.innerTabTextActive]}>Exemption</Text>
              </TouchableOpacity>
            </View>

            {manualInnerTab === 'manual' ? (
              <ScrollView showsVerticalScrollIndicator={false}>
                <Text style={styles.fieldLabel}>{"Date"}</Text>
                <TextInput style={styles.modalInput} value={manualForm.date} onChangeText={(t) => setManualForm({ ...manualForm, date: t })} placeholder="YYYY-MM-DD"  placeholderTextColor={colors.textLight} />
                <Text style={styles.fieldLabel}>{"Status"}</Text>
                <View style={styles.chipWrap}>
                  {['PRESENT', 'LATE', 'HALF_DAY', 'LEAVE', 'ABSENT'].map((s) => (
                    <TouchableOpacity key={s} style={[styles.chip, manualForm.status === s && styles.chipActive]} onPress={() => setManualForm({ ...manualForm, status: s })}>
                      <Text style={[styles.chipText, manualForm.status === s && styles.chipTextActive]}>{s.replace('_', ' ')}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.fieldLabel}>{"Attendance Type"}</Text>
                <View style={styles.chipWrap}>
                  {['FULL_DAY', 'HALF_DAY', 'Wfh'.toUpperCase()].map((s) => (
                    <TouchableOpacity key={s} style={[styles.chip, manualForm.attendanceType === s && styles.chipActive]} onPress={() => setManualForm({ ...manualForm, attendanceType: s })}>
                      <Text style={[styles.chipText, manualForm.attendanceType === s && styles.chipTextActive]}>{s.replace('_', ' ')}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.fieldLabel}>{"Check-In Time"}</Text>
                <TextInput style={styles.modalInput} value={manualForm.checkInTime} onChangeText={(t) => setManualForm({ ...manualForm, checkInTime: t })} placeholder='Check-in time (HH:MM)'  placeholderTextColor={colors.textLight} />
                <Text style={styles.fieldLabel}>{"Check-Out Time (optional)"}</Text>
                <TextInput style={styles.modalInput} value={manualForm.checkOutTime} onChangeText={(t) => setManualForm({ ...manualForm, checkOutTime: t })} placeholder='Check-out time (HH:MM, optional)'  placeholderTextColor={colors.textLight} />
                <Text style={styles.fieldLabel}>{"Remarks"}</Text>
                <TextInput style={[styles.modalInput, { minHeight: 60 }]} value={manualForm.remarks} onChangeText={(t) => setManualForm({ ...manualForm, remarks: t })} multiline placeholder='Remarks (optional)'  placeholderTextColor={colors.textLight} />
                <TouchableOpacity style={styles.modalSubmitBtn} onPress={handleSubmitManual} disabled={manualBusy}>
                  {manualBusy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSubmitText}>Mark Attendance</Text>}
                </TouchableOpacity>
              </ScrollView>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false}>
                <Text style={styles.fieldLabel}>{"Bypass Location Verification"}</Text>
                <View style={styles.chipWrap}>
                  <TouchableOpacity style={[styles.chip, exemptionForm.bypassLocation && styles.chipActive]} onPress={() => setExemptionForm({ ...exemptionForm, bypassLocation: !exemptionForm.bypassLocation })}>
                    <Text style={[styles.chipText, exemptionForm.bypassLocation && styles.chipTextActive]}>{exemptionForm.bypassLocation ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.fieldLabel}>{"Bypass Face Verification"}</Text>
                <View style={styles.chipWrap}>
                  <TouchableOpacity style={[styles.chip, exemptionForm.bypassFace && styles.chipActive]} onPress={() => setExemptionForm({ ...exemptionForm, bypassFace: !exemptionForm.bypassFace })}>
                    <Text style={[styles.chipText, exemptionForm.bypassFace && styles.chipTextActive]}>{exemptionForm.bypassFace ? 'ON' : 'OFF'}</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.fieldLabel}>{"Start Date"}</Text>
                <TextInput style={styles.modalInput} value={exemptionForm.startDate} onChangeText={(t) => setExemptionForm({ ...exemptionForm, startDate: t })} placeholder='Start date (YYYY-MM-DD)'  placeholderTextColor={colors.textLight} />
                <Text style={styles.fieldLabel}>{"Duration"}</Text>
                <View style={styles.chipWrap}>
                  {(['today', '7days', '30days', 'permanent'] as const).map((d) => (
                    <TouchableOpacity key={d} style={[styles.chip, exemptionForm.duration === d && styles.chipActive]} onPress={() => setExemptionForm({ ...exemptionForm, duration: d })}>
                      <Text style={[styles.chipText, exemptionForm.duration === d && styles.chipTextActive]}>{d === 'today' ? 'Today' : d === '7days' ? '7 Days' : d === '30days' ? '30 Days' : 'Permanent'}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.fieldLabel}>{"Reason"}</Text>
                <TextInput style={[styles.modalInput, { minHeight: 60 }]} value={exemptionForm.reason} onChangeText={(t) => setExemptionForm({ ...exemptionForm, reason: t })} multiline placeholder='Reason for exemption'  placeholderTextColor={colors.textLight} />
                <TouchableOpacity style={styles.modalSubmitBtn} onPress={handleSubmitExemption} disabled={manualBusy}>
                  {manualBusy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSubmitText}>Grant Exemption</Text>}
                </TouchableOpacity>
              </ScrollView>
            )}

            {manualMsg && (
              <View style={[styles.manualMsg, { backgroundColor: manualMsg.type === 'success' ? '#DCFCE7' : '#FEE2E2' }]}>
                <Text style={{ color: manualMsg.type === 'success' ? '#166534' : '#B91C1C', fontSize: 12, fontWeight: '600' }}>{manualMsg.text}</Text>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Building Modal */}
      <Modal visible={buildingModal} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>{editingBuilding ? 'Edit Building' : 'Add Building'}</Text>
              <TouchableOpacity onPress={() => setBuildingModal(false)}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.fieldLabel}>Building Name *</Text>
              <TextInput style={styles.modalInput} value={buildingForm.name} onChangeText={(t) => setBuildingForm({ ...buildingForm, name: t })} placeholder="e.g., Main Office Building (Pune)" />
              <Text style={styles.fieldLabel}>Code</Text>
              <TextInput style={styles.modalInput} value={buildingForm.code} onChangeText={(t) => setBuildingForm({ ...buildingForm, code: t })} placeholder="e.g., MAIN_OFFICE_HQ" autoCapitalize="characters" />
              <Text style={styles.fieldLabel}>Address</Text>
              <TextInput style={styles.modalInput} value={buildingForm.address} onChangeText={(t) => setBuildingForm({ ...buildingForm, address: t })} placeholder="e.g., Pune, Maharashtra" />
              <Text style={styles.fieldLabel}>Geofence Tolerance (meters)</Text>
              <TextInput style={styles.modalInput} value={buildingForm.tolerance_meters} onChangeText={(t) => setBuildingForm({ ...buildingForm, tolerance_meters: t })} keyboardType="numeric" />
              <Text style={styles.fieldLabel}>Polygon Coordinates (one "lat, lng" per line, min 3)</Text>
              <TextInput
                style={[styles.modalInput, { minHeight: 110, fontFamily: 'monospace' }]}
                value={buildingForm.polygon_coordinates}
                onChangeText={(t) => setBuildingForm({ ...buildingForm, polygon_coordinates: t })}
                multiline
                placeholder={'18.619827, 73.874738\n18.619801, 73.874805\n18.619737, 73.874833'}
              />
              <View style={styles.chipWrap}>
                <TouchableOpacity style={[styles.chip, buildingForm.is_active && styles.chipActive]} onPress={() => setBuildingForm({ ...buildingForm, is_active: true })}>
                  <Text style={[styles.chipText, buildingForm.is_active && styles.chipTextActive]}>Active</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.chip, !buildingForm.is_active && styles.chipActive]} onPress={() => setBuildingForm({ ...buildingForm, is_active: false })}>
                  <Text style={[styles.chipText, !buildingForm.is_active && styles.chipTextActive]}>Inactive</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity style={styles.modalSubmitBtn} onPress={handleSaveBuilding} disabled={savingBuilding}>
                {savingBuilding ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSubmitText}>{editingBuilding ? 'Save Changes' : 'Create Building'}</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Biometric Management Modal */}
      <BiometricManagementModal
        visible={biometricModalVisible}
        onClose={() => setBiometricModalVisible(false)}
        employee={selectedEmployee}
        onUpdated={loadMissingEnrollments}
      />
    </ScrollView>
  );
}

const createThemedStyles = (C: ThemeColors, dark: boolean) => {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  loadingText: {
    fontSize: 14,
    color: C.textMid,
    marginTop: spacing.sm,
  },
  header: {
    backgroundColor: C.card,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 6,
  },
  headerIconBtn: {
    padding: 7,
    borderRadius: 8,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
  },
  tabsScroll: {
    flexGrow: 0,
    backgroundColor: C.bg,
  },
  tabsContainer: {
    flexDirection: 'row',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 8,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
  },
  activeTab: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
  },
  activeTabText: {
    color: '#FFFFFF',
  },
  dateContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: C.card,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  dateLabel: {
    fontSize: 14,
    color: C.textMid,
    marginRight: spacing.sm,
  },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  dateInput: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
    minWidth: 95,
    padding: 0,
  },
  dateText: {
    fontSize: 14,
    color: C.text,
    marginRight: spacing.xs,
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
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: 8,
  },
  summaryCard: {
    width: '48.5%',
    backgroundColor: C.card,
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: C.border,
  },
  summaryValue: {
    fontSize: 24,
    fontWeight: '800',
    color: C.text,
  },
  summaryLabel: {
    fontSize: 11,
    color: C.textMid,
    marginTop: 2,
  },
  section: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
    marginBottom: spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  exportRow: {
    flexDirection: 'row',
    gap: 8,
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  exportBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  periodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: spacing.md,
    flexWrap: 'wrap',
  },
  periodChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
  },
  periodChipActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  periodChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
  },
  periodChipTextActive: {
    color: '#fff',
  },
  periodRangeText: {
    fontSize: 11,
    color: C.textLight,
    fontWeight: '600',
    marginLeft: 'auto',
  },
  emptyCard: {
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: C.textMid,
    marginTop: spacing.sm,
  },
  recordCard: {
    marginBottom: spacing.sm,
    padding: spacing.md,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
    gap: 6,
  },
  tableHeaderText: {
    fontSize: 12,
    lineHeight: 16,
    borderRightWidth: 1,
    borderRightColor: C.border,
    paddingRight: 6,
    fontWeight: '800',
    color: C.textMid,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    gap: 6,
  },
  tableCell: {
    fontSize: 12,
    lineHeight: 16,
    borderRightWidth: 1,
    borderRightColor: C.border,
    paddingRight: 6,
    color: C.text,
  },
  tableActions: {
    flexDirection: 'row',
    gap: 6,
  },
  recordHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  recordInfo: {
    flex: 1,
  },
  recordName: {
    fontSize: 15,
    fontWeight: '700',
    color: C.text,
  },
  recordDetail: {
    fontSize: 12,
    color: C.textMid,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  recordTimes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingTop: spacing.sm,
  },
  timeItem: {
    flex: 1,
    minWidth: '45%',
  },
  timeLabel: {
    fontSize: 11,
    color: C.textMid,
  },
  timeValue: {
    fontSize: 12,
    fontWeight: '600',
    color: C.text,
  },
  enrollActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  enrollBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
  },
  enrollBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#fff',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: dark?'#1E293B':'#FFFFFF',
    borderRadius: 8,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: dark?'#334155':dark?'#334155':'#E2E8F0',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
  },
  modalSub: {
    fontSize: 12,
    color: C.textLight,
    marginTop: 4,
    marginBottom: spacing.md,
  },
  captureBox: {
    height: 170,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: dark?'#334155':dark?'#334155':'#E2E8F0',
    borderStyle: 'dashed',
    backgroundColor: dark?'#0F172A':'#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: spacing.md,
  },
  capturePreview: {
    width: '100%',
    height: '100%',
  },
  captureText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textLight,
    marginTop: spacing.xs,
  },
  modalInputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: dark?'#0F172A':'#F8FAFC',
    borderWidth: 1,
    borderColor: dark?'#334155':dark?'#334155':'#E2E8F0',
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: C.text,
    marginBottom: 10,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: C.textLight,
  },
  modalConfirmBtn: {
    backgroundColor: C.primary,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
  },
  modalConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
  filterChips: {
    gap: 6,
    paddingVertical: 4,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 10,
    marginBottom: 8,
    gap: 6,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 8,
    fontSize: 13,
    color: C.text,
  },
  rowActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  rowActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: dark?'#334155':'#F1F5F9',
  },
  rowActionText: {
    fontSize: 11,
    fontWeight: '700',
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingHorizontal: 4,
  },
  pageBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 7,
    backgroundColor: C.primary,
  },
  pageBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
  },
  pageInfo: {
    fontSize: 11,
    color: C.textMid,
    fontWeight: '600',
  },
  addBuildingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.primary,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 4,
  },
  addBuildingText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  innerTabRow: {
    flexDirection: 'row',
    backgroundColor: dark?'#0F172A':'#FFFFFF',
    borderRadius: 8,
    padding: 3,
    marginBottom: 12,
  },
  innerTab: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
  innerTabActive: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  innerTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
  },
  innerTabTextActive: {
    color: '#fff',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
    marginBottom: 5,
    marginTop: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: dark?'#334155':dark?'#334155':'#E2E8F0',
  },
  chipActive: {
    backgroundColor: C.primary,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textMid,
  },
  chipTextActive: {
    color: '#fff',
  },
  modalSubmitBtn: {
    backgroundColor: C.primary,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 14,
  },
  modalSubmitText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#fff',
  },
  manualMsg: {
    borderRadius: 8,
    padding: 10,
    marginTop: 10,
  },
});
};;
