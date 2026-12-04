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
import { colors } from '../../../theme/colors';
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
  const { colors } = useTheme();
  const [activeTab, setActiveTab] = useState<'today' | 'history' | 'enrollment'>('today');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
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

  const loadTodayAttendance = async () => {
    try {
      setError(null);
      const res = await apiClient.get('/attendance/admin/today', {
        params: { date: selectedDate }
      });
      if (res.data?.success) {
        setSummary(res.data.data.summary);
        setRecords(res.data.data.records || []);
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
        setRecords(res.data.data.records || []);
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

  useEffect(() => {
    if (activeTab === 'today') {
      loadTodayAttendance();
    } else if (activeTab === 'history') {
      loadHistoryAttendance();
    } else {
      loadMissingEnrollments();
    }
  }, [activeTab, selectedDate, period]);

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

  const formatTime = (timeStr: string) => {
    if (!timeStr) return '--';
    const date = new Date(timeStr);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const getStatusColor = (status: string) => {
    switch (status.toUpperCase()) {
      case 'PRESENT':
        return colors.success;
      case 'LATE':
        return '#F59E0B';
      case 'HALF_DAY':
        return '#006B4F';
      case 'LEAVE':
        return '#006B4F';
      case 'ABSENT':
        return '#EF4444';
      default:
        return '#6B7280';
    }
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={'#008A60'} />
        <Text style={styles.loadingText}>{i18n.t('attendance.loading_attendance_data','Loading attendance data...')} </Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#008A60']} />}
    >
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Icon name="arrow-left" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{i18n.t('attendance.attendance_dashboard','Attendance Dashboard')} </Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => router.push('/super-admin/working-hours' as any)}
            style={{ padding: 4 }}
            accessibilityLabel="Working Hours Settings"
          >
            <Icon name="clock" size={20} color="#008A60" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/super-admin/penalty-settings' as any)}
            style={{ padding: 4 }}
            accessibilityLabel="Penalty Settings"
          >
            <Icon name="alert-triangle" size={20} color="#F59E0B" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabsContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'today' && styles.activeTab]}
          onPress={() => setActiveTab('today')}
        >
          <Text style={[styles.tabText, activeTab === 'today' && styles.activeTabText]}>{i18n.t('attendance.today','Today')} </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'history' && styles.activeTab]}
          onPress={() => setActiveTab('history')}
        >
          <Text style={[styles.tabText, activeTab === 'history' && styles.activeTabText]}>{i18n.t('attendance.history','History')} </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'enrollment' && styles.activeTab]}
          onPress={() => setActiveTab('enrollment')}
        >
          <Text style={[styles.tabText, activeTab === 'enrollment' && styles.activeTabText]}>{i18n.t('attendance.biometric','Biometric')} </Text>
        </TouchableOpacity>
      </View>

      {/* Date Picker */}
      {activeTab !== 'enrollment' && (
        <View style={styles.dateContainer}>
          <Text style={styles.dateLabel}>{i18n.t('attendance.date','Date:')} </Text>
          <TouchableOpacity style={styles.dateButton}>
            <Text style={styles.dateText}>{selectedDate}</Text>
            <Icon name="calendar" size={16} color={'#008A60'} />
          </TouchableOpacity>
        </View>
      )}

      {error && (
        <View style={styles.errorBanner}>
          <Icon name="alert-circle" size={18} color={colors.error} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* Summary Cards */}
      {activeTab !== 'enrollment' && summary && (
        <View style={styles.summaryGrid}>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryValue}>{summary.totalEmployees}</Text>
            <Text style={styles.summaryLabel}>{i18n.t('attendance.total_employees','Total Employees')} </Text>
          </View>
          <View style={[styles.summaryCard, { borderLeftColor: colors.success }]}>
            <Text style={[styles.summaryValue, { color: colors.success }]}>{summary.totalPresent}</Text>
            <Text style={styles.summaryLabel}>{i18n.t('attendance.present','Present')} </Text>
          </View>
          <View style={[styles.summaryCard, { borderLeftColor: '#F59E0B' }]}>
            <Text style={[styles.summaryValue, { color: '#F59E0B' }]}>{summary.totalLate}</Text>
            <Text style={styles.summaryLabel}>{i18n.t('attendance.late','Late')} </Text>
          </View>
          <View style={[styles.summaryCard, { borderLeftColor: '#EF4444' }]}>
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
              <ActivityIndicator size="large" color={'#008A60'} />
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
                    style={[styles.enrollBtn, { backgroundColor: '#008A60' }]}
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
      ) : (
      /* Attendance Records */
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>
            {activeTab === 'today' ? 'Today\'s Attendance' : 'Attendance Records'}
          </Text>
          {activeTab === 'history' && (
            <View style={styles.exportRow}>
              <TouchableOpacity
                style={[styles.exportBtn, { backgroundColor: '#008A60' }]}
                onPress={() => handleExport('csv')}
                disabled={exporting}
              >
                {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={13} color="#fff" />}
                <Text style={styles.exportBtnText}>CSV</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.exportBtn, { backgroundColor: '#1D4ED8' }]}
                onPress={() => handleExport('xlsx')}
                disabled={exporting}
              >
                {exporting ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="download" size={13} color="#fff" />}
                <Text style={styles.exportBtnText}>Excel</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {activeTab === 'history' && (
          <View style={styles.periodRow}>
            {(['day', 'week', 'month'] as const).map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.periodChip, period === p && styles.periodChipActive]}
                onPress={() => setPeriod(p)}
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

        {records.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Icon name="calendar" size={48} color={colors.textLight} />
            <Text style={styles.emptyText}>{i18n.t('attendance.no_attendance_records_found','No attendance records found')} </Text>
          </Card>
        ) : (
          records.map((record) => (
            <Card key={record.id} style={styles.recordCard}>
              <View style={styles.recordHeader}>
                <View style={styles.recordInfo}>
                  <Text style={styles.recordName}>{record.full_name}</Text>
                  <Text style={styles.recordDetail}>{record.department}</Text>
                  <Text style={styles.recordDetail}>{record.employee_id}</Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: `${getStatusColor(record.status)}20` }]}>
                  <Text style={[styles.statusText, { color: getStatusColor(record.status) }]}>
                    {record.status}
                  </Text>
                </View>
              </View>
              <View style={styles.recordTimes}>
                <View style={styles.timeItem}>
                  <Text style={styles.timeLabel}>{i18n.t('attendance.check_in','Check-In:')} </Text>
                  <Text style={styles.timeValue}>{formatTime(record.check_in_time)}</Text>
                </View>
                <View style={styles.timeItem}>
                  <Text style={styles.timeLabel}>{i18n.t('attendance.check_out','Check-Out:')} </Text>
                  <Text style={styles.timeValue}>{formatTime(record.check_out_time)}</Text>
                </View>
                <View style={styles.timeItem}>
                  <Text style={styles.timeLabel}>{i18n.t('attendance.hours','Hours:')} </Text>
                  <Text style={styles.timeValue}>{record.working_hours || '--'}</Text>
                </View>
                <View style={styles.timeItem}>
                  <Text style={styles.timeLabel}>{i18n.t('attendance.source','Source:')} </Text>
                  <Text style={[styles.timeValue, { textTransform: 'uppercase' }]}>{record.source}</Text>
                </View>
              </View>
            </Card>
          ))
        )}
      </View>
      )}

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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  loadingText: {
    fontSize: 14,
    color: colors.textMid,
    marginTop: spacing.sm,
  },
  header: {
    backgroundColor: '#0F172A',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  backButton: {
    padding: spacing.xs,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#fff',
  },
  headerActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tab: {
    flex: 1,
    paddingVertical: spacing.md,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  activeTab: {
    borderBottomColor: '#008A60',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMid,
  },
  activeTabText: {
    color: '#008A60',
  },
  dateContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  dateLabel: {
    fontSize: 14,
    color: colors.textMid,
    marginRight: spacing.sm,
  },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dateText: {
    fontSize: 14,
    color: colors.text,
    marginRight: spacing.xs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.errorSoft,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: 8,
  },
  errorText: {
    fontSize: 12,
    color: colors.error,
    marginLeft: spacing.xs,
    flex: 1,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: spacing.md,
    gap: spacing.sm,
  },
  summaryCard: {
    width: '48%',
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.md,
    borderLeftWidth: 4,
    borderLeftColor: '#008A60',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  summaryValue: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
  },
  summaryLabel: {
    fontSize: 11,
    color: colors.textMid,
    marginTop: 2,
  },
  section: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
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
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  periodChipActive: {
    backgroundColor: '#008A60',
    borderColor: '#008A60',
  },
  periodChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMid,
  },
  periodChipTextActive: {
    color: '#fff',
  },
  periodRangeText: {
    fontSize: 11,
    color: colors.textLight,
    fontWeight: '600',
    marginLeft: 'auto',
  },
  emptyCard: {
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: colors.textMid,
    marginTop: spacing.sm,
  },
  recordCard: {
    marginBottom: spacing.sm,
    padding: spacing.md,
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
    color: colors.text,
  },
  recordDetail: {
    fontSize: 12,
    color: colors.textMid,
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
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  timeItem: {
    flex: 1,
    minWidth: '45%',
  },
  timeLabel: {
    fontSize: 11,
    color: colors.textMid,
  },
  timeValue: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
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
    backgroundColor: '#1E293B',
    borderRadius: 8,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: '#334155',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#fff',
  },
  modalSub: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
    marginBottom: spacing.md,
  },
  captureBox: {
    height: 170,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    borderStyle: 'dashed',
    backgroundColor: '#0F172A',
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
    color: colors.textLight,
    marginTop: spacing.xs,
  },
  modalInputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: '#fff',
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
    color: colors.textLight,
  },
  modalConfirmBtn: {
    backgroundColor: '#008A60',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
  },
  modalConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
});
