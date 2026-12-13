import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert, Switch, RefreshControl, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '../../../contexts/ThemeContext';
import { Icon } from '../../../components/Icon';
import { colors, darkColors } from '../../../theme/colors';
import { spacing } from '../../../theme/spacing';
import {
  fetchWorkingHoursConfig,
  updateWorkingHours,
  extendWorkingHours,
  fetchExtensionHistory,
  revokeExtension,
  fetchPolicies,
  savePolicy,
  deletePolicy,
  fetchHolidays,
  saveHoliday,
  deleteHoliday,
  type WorkingHoursConfig,
  type ExtensionItem,
  type DepartmentPolicyItem,
  type HolidayItem,
  type WorkingDaySchedule,
} from '../../../services/working-hours.service';
import { fetchEmployeesList, toggleEmployeeStatus, deleteEmployee } from '../../../services/super-admin.service';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';

interface User {
  id: string;
  employee_code?: string;
  user_code?: string;
  name: string;
  email?: string;
  mobile?: string;
  role: string;
  starting_time?: string;
  ending_time?: string;
  weekly_working_days?: string;
  status: 'active' | 'inactive' | 'scheduled';
}


const DAYS_OF_WEEK = [
  { key: 'monday', label: 'Monday' },
  { key: 'tuesday', label: 'Tuesday' },
  { key: 'wednesday', label: 'Wednesday' },
  { key: 'thursday', label: 'Thursday' },
  { key: 'friday', label: 'Friday' },
  { key: 'saturday', label: 'Saturday' },
  { key: 'sunday', label: 'Sunday' },
];

const DEFAULT_SCHEDULE: Record<string, WorkingDaySchedule> = {
  monday: { is_working: true, start_time: '09:00 AM', end_time: '06:00 PM' },
  tuesday: { is_working: true, start_time: '09:00 AM', end_time: '06:00 PM' },
  wednesday: { is_working: true, start_time: '09:00 AM', end_time: '06:00 PM' },
  thursday: { is_working: true, start_time: '09:00 AM', end_time: '06:00 PM' },
  friday: { is_working: true, start_time: '09:00 AM', end_time: '06:00 PM' },
  saturday: { is_working: false, start_time: '09:00 AM', end_time: '06:00 PM' },
  sunday: { is_working: false, start_time: '09:00 AM', end_time: '06:00 PM' },
};

export default function AdminWorkingHoursScreen() {
  useTranslation(); // subscribe to language changes
  const { colors, isDark } = useTheme();
  const C = isDark ? darkColors : colors;
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'users' | 'extensions' | 'policies' | 'holidays'>('users');
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState<number | 'ALL'>(10);

  // Loading & refresh
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Users state
  const [users, setUsers] = useState<User[]>([]);
  const [extensionsToday, setExtensionsToday] = useState<ExtensionItem[]>([]);

  // Schedule state
  const [schedule, setSchedule] = useState<Record<string, WorkingDaySchedule>>(DEFAULT_SCHEDULE);
  const [gracePeriod, setGracePeriod] = useState<number>(15);
  const [enforceStrict, setEnforceStrict] = useState<boolean>(true);

  // Extensions state
  const [extensions, setExtensions] = useState<ExtensionItem[]>([]);
  const [showExtendModal, setShowExtendModal] = useState(false);
  const [extendReason, setExtendReason] = useState('');
  const [extendUntil, setExtendUntil] = useState('08:00 PM');
  const [extendTarget, setExtendTarget] = useState<'ALL' | 'DEPARTMENT' | 'USER'>('ALL');
  const [submittingExtension, setSubmittingExtension] = useState(false);

  // Policies state
  const [policies, setPolicies] = useState<any[]>([]);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policyDepartment, setPolicyDepartment] = useState('');
  const [policyStartTime, setPolicyStartTime] = useState('09:30 AM');
  const [policyEndTime, setPolicyEndTime] = useState('06:30 PM');
  const [policyGrace, setPolicyGrace] = useState('15');
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Global Working Days modal state
  const [showGlobalDaysModal, setShowGlobalDaysModal] = useState(false);
  const [globalStartTime, setGlobalStartTime] = useState('09:00 AM');
  const [globalEndTime, setGlobalEndTime] = useState('06:00 PM');
  const [globalDays, setGlobalDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  const [savingGlobalDays, setSavingGlobalDays] = useState(false);

  // Holidays state
  const [holidays, setHolidays] = useState<any[]>([]);
  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [holidayTitle, setHolidayTitle] = useState('');
  const [holidayDate, setHolidayDate] = useState(new Date().toISOString().split('T')[0]);
  const [holidayOptional, setHolidayOptional] = useState(false);
  const [savingHoliday, setSavingHoliday] = useState(false);

  const loadAllData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      const [cfgRes, extRes, polRes, holRes, empRes] = await Promise.allSettled([
        fetchWorkingHoursConfig(),
        fetchExtensionHistory(),
        fetchPolicies(),
        fetchHolidays(),
        fetchEmployeesList({ limit: 100 }),
      ]);

      let hasCfgUsers = false;
      if (cfgRes.status === 'fulfilled' && cfgRes.value) {
        if (cfgRes.value.schedule) {
          setSchedule({ ...DEFAULT_SCHEDULE, ...cfgRes.value.schedule });
        }
        if (typeof cfgRes.value.allow_grace_period_mins === 'number') {
          setGracePeriod(cfgRes.value.allow_grace_period_mins);
        }
        if (typeof cfgRes.value.enforce_strict_hours === 'boolean') {
          setEnforceStrict(cfgRes.value.enforce_strict_hours);
        }
        // Extract users and extensionsToday from working-hours config if available
        if (Array.isArray(cfgRes.value.users) && cfgRes.value.users.length > 0) {
          setUsers(cfgRes.value.users);
          hasCfgUsers = true;
        }
        if (cfgRes.value.extensionsToday) {
          setExtensionsToday(cfgRes.value.extensionsToday);
        }
        if (Array.isArray(cfgRes.value.policies) && cfgRes.value.policies.length > 0) {
          setPolicies(cfgRes.value.policies);
        }
        if (Array.isArray(cfgRes.value.holidays) && cfgRes.value.holidays.length > 0) {
          setHolidays(cfgRes.value.holidays);
        }
      }

      if (extRes.status === 'fulfilled') {
        setExtensions(extRes.value);
      }
      if (polRes.status === 'fulfilled' && Array.isArray(polRes.value) && polRes.value.length > 0) {
        setPolicies((prev) => (prev.length > 0 ? prev : polRes.value));
      }
      if (holRes.status === 'fulfilled' && Array.isArray(holRes.value) && holRes.value.length > 0) {
        setHolidays((prev) => (prev.length > 0 ? prev : holRes.value));
      }
      if (!hasCfgUsers && empRes.status === 'fulfilled' && empRes.value) {
        // Fallback: use employees list only if working-hours didn't return users
        const empData = empRes.value?.data || empRes.value?.employees || empRes.value;
        if (Array.isArray(empData) && empData.length > 0) {
          setUsers(empData.map((e: any, idx: number) => {
            const formattedCode = e.displayUserId || e.employeeId || e.candidate_code || e.employee_code || e.user_code || `CAND${String(idx + 1).padStart(5, '0')}`;
            return {
              id: e.id,
              displayUserId: formattedCode,
              employee_code: formattedCode,
              user_code: formattedCode,
              name: e.name || e.full_name || e.user,
              email: e.email,
              mobile: e.mobile,
              role: e.role || e.designation,
              starting_time: e.starting_time || e.startTime || e.start_time,
              ending_time: e.ending_time || e.endTime || e.end_time,
              weekly_working_days: e.weekly_working_days || e.weeklyWorkingDays,
              status: e.status || (e.is_active ? 'active' : 'inactive'),
            };
          }));
        }
      }
    } catch (e) {
      console.warn('Error loading working hours data:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [users.length]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Toggle Day Working
  const handleToggleDay = (dayKey: string) => {
    setSchedule((prev) => ({
      ...prev,
      [dayKey]: {
        ...prev[dayKey],
        is_working: !prev[dayKey]?.is_working,
      },
    }));
  };

  // Update Day Time
  const handleUpdateTime = (dayKey: string, field: 'start_time' | 'end_time', value: string) => {
    setSchedule((prev) => ({
      ...prev,
      [dayKey]: {
        ...prev[dayKey],
        [field]: value,
      },
    }));
  };

  // Save Schedule
  const handleSaveSchedule = async () => {
    setSavingSchedule(true);
    try {
      await updateWorkingHours({
        schedule,
        allow_grace_period_mins: gracePeriod,
        enforce_strict_hours: enforceStrict,
      });
      Alert.alert(i18n.t('app_app_super_admin_working_ho.alert_saved','Saved ✓'), i18n.t('app_app_super_admin_working_ho.alertmsg_weekly_working_hours_configura','Weekly working hours configuration updated successfully.'));
    } catch (err: any) {
      Alert.alert('Update Failed', err?.message || 'Could not update working hours.');
    } finally {
      setSavingSchedule(false);
    }
  };

  // Grant Extension
  const handleCreateExtension = async () => {
    if (!extendReason || extendReason.trim().length < 4) {
      Alert.alert(i18n.t('app_app_super_admin_working_ho.alert_validation_error','Validation Error'), i18n.t('app_app_super_admin_working_ho.alertmsg_please_enter_a_valid_reason_fo','Please enter a valid reason for granting the extension.'));
      return;
    }
    setSubmittingExtension(true);
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      await extendWorkingHours({
        target_type: extendTarget,
        extension_date: todayStr,
        extended_until: extendUntil,
        reason: extendReason.trim(),
      });
      Alert.alert('Extension Granted ⏰', `Working hours extended until ${extendUntil} for today.`);
      setShowExtendModal(false);
      setExtendReason('');
      loadAllData();
    } catch (err: any) {
      Alert.alert('Failed', err?.message || 'Could not grant working hours extension.');
    } finally {
      setSubmittingExtension(false);
    }
  };

  // Revoke Extension
  const handleRevokeExtension = (id: string) => {
    Alert.alert(i18n.t('app_app_super_admin_working_ho.alert_revoke_extension','Revoke Extension'), i18n.t('app_app_super_admin_working_ho.alertmsg_are_you_sure_you_want_to_cance','Are you sure you want to cancel this temporary working hours extension?'), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: async () => {
          try {
            await revokeExtension(id);
            Alert.alert(i18n.t('app_app_super_admin_working_ho.alert_revoked','Revoked'), i18n.t('app_app_super_admin_working_ho.alertmsg_extension_cancelled_successful','Extension cancelled successfully.'));
            loadAllData();
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not revoke extension.');
          }
        },
      },
    ]);
  };

  // Add Policy
  const handleSavePolicy = async () => {
    if (!policyDepartment.trim()) {
      Alert.alert(i18n.t('app_app_super_admin_working_ho.alert_validation_error','Validation Error'), i18n.t('app_app_super_admin_working_ho.alertmsg_please_enter_department_name','Please enter department name.'));
      return;
    }
    setSavingPolicy(true);
    try {
      await savePolicy({
        department: policyDepartment.trim(),
        start_time: policyStartTime,
        end_time: policyEndTime,
        grace_period_mins: parseInt(policyGrace, 10) || 15,
        is_active: true,
      });
      Alert.alert('Policy Saved ✓', `Shift schedule created for ${policyDepartment}.`);
      setShowPolicyModal(false);
      setPolicyDepartment('');
      loadAllData();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save policy.');
    } finally {
      setSavingPolicy(false);
    }
  };

  // Delete Policy
  const handleDeletePolicy = (id: string, name: string) => {
    Alert.alert('Delete Policy', `Remove shift policy for ${name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePolicy(id);
            loadAllData();
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not delete policy.');
          }
        },
      },
    ]);
  };

  // Add Holiday
  const handleSaveHoliday = async () => {
    if (!holidayTitle.trim() || !holidayDate.trim()) {
      Alert.alert(i18n.t('app_app_super_admin_working_ho.alert_validation_error','Validation Error'), i18n.t('app_app_super_admin_working_ho.alertmsg_please_enter_holiday_name_and','Please enter holiday name and date.'));
      return;
    }
    setSavingHoliday(true);
    try {
      await saveHoliday({
        title: holidayTitle.trim(),
        holiday_date: holidayDate.trim(),
        is_optional: holidayOptional,
      });
      Alert.alert('Holiday Added ✓', `${holidayTitle} scheduled for ${holidayDate}.`);
      setShowHolidayModal(false);
      setHolidayTitle('');
      loadAllData();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not add holiday.');
    } finally {
      setSavingHoliday(false);
    }
  };

  // Delete Holiday
  const handleDeleteHoliday = (id: string, title: string) => {
    Alert.alert('Delete Holiday', `Remove ${title} from holiday calendar?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteHoliday(id);
            loadAllData();
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not delete holiday.');
          }
        },
      },
    ]);
  };

  // Toggle User Status
  const handleToggleUserStatus = async (userId: string, currentStatus: string) => {
    try {
      await toggleEmployeeStatus(userId);
      Alert.alert('Success', 'User status updated successfully.');
      loadAllData();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update user status.');
    }
  };

  // Delete User
  const handleDeleteUser = (userId: string, userName: string) => {
    Alert.alert('Delete User', `Are you sure you want to delete ${userName}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteEmployee(userId);
            Alert.alert('Deleted', 'User deleted successfully.');
            loadAllData();
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not delete user.');
          }
        },
      },
    ]);
  };

  const styles = useMemo(() => StyleSheet.create({
    safeArea: {
    flex: 1,
    backgroundColor: C.bg,
    },
    header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: C.card,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    },
    backBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: C.border,
    marginRight: spacing.sm,
    },
    headerTextCol: {
    flex: 1,
    },
    headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: C.text,
    },
    headerSub: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 2,
    },
    actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
    },
    actionBtn: {
    flexBasis: '48%',
    flexGrow: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: 'center',
    },
    actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.text,
    },
    kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    gap: 8,
    paddingTop: 2,
    paddingBottom: 8,
    backgroundColor: C.card,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    },
    kpiCard: {
    flexBasis: '48%',
    flexGrow: 1,
    padding: 10,
    borderRadius: 8,
    backgroundColor: C.bgSecondary,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    },
    kpiValue: {
    fontSize: 17,
    fontWeight: '800',
    color: C.text,
    },
    kpiLabel: {
    fontSize: 9,
    fontWeight: '600',
    color: C.text,
    marginTop: 2,
    },
    tabBar: {
    flexDirection: 'row',
    backgroundColor: C.card,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    height: 50,
    },
    tabItem: {
    minWidth: 110,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    },
    tabItemActive: {
    borderBottomColor: colors.primary,
    },
    tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textLight,
    },
    tabLabelActive: {
    color: C.text,
    fontWeight: '700',
    },
    container: {
    flex: 1,
    },
    contentContainer: {
    padding: spacing.md,
    paddingBottom: 120,
    },
    centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    },
    tableContainer: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    backgroundColor: C.card,
    overflow: 'hidden',
    },
    tableWrapper: {
    minWidth: 1080,
    },
    tableRow: {
    flexDirection: 'row',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    alignItems: 'center',
    },
    tableHeader: {
    backgroundColor: C.bg,
    },
    tableHeaderText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: C.text,
    textAlign: 'center',
    },
    tableRowEven: {
    backgroundColor: C.card,
    },
    tableRowOdd: {
    backgroundColor: isDark ? '#162032' : '#F1F5F9',
    },
    tableCell: {
    flex: 1,
    alignItems: 'center',
    },
    tableCellText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: C.text,
    textAlign: 'center',
    },
    tableCellSubText: {
    fontSize: 9,
    color: colors.textLight,
    textAlign: 'center',
    },
    statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    },
    statusText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'capitalize',
    },
    tableActions: {
    flex: 2.2,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    },
    tableActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
    },
    tableActionLabel: {
    fontSize: 10,
    fontWeight: '600',
    },
    recordsBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
    },
    recordsSummaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textLight,
    },
    pageSizeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    },
    pageSizeChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
    },
    pageSizeChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    },
    pageSizeText: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textLight,
    },
    pageSizeTextActive: {
    color: '#FFFFFF',
    },
    paginationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 4,
    },
    pageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
    },
    pageBtnDisabled: {
    opacity: 0.45,
    },
    pageBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.text,
    },
    pageInfoText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textLight,
    },
    subtleText: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
    lineHeight: 18,
    },
    card: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: spacing.md,
    },
    cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
    },
    toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: C.border,
    },
    toggleLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
    },
    toggleSub: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
    },
    inputGroup: {
    marginTop: spacing.md,
    },
    inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.border,
    marginBottom: 6,
    },
    textInput: {
    backgroundColor: C.bg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    padding: 10,
    color: C.text,
    fontSize: 13,
    },
    sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
    marginBottom: spacing.xs,
    },
    dayCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 10,
    },
    dayCardOff: {
    backgroundColor: '#1E293B80',
    borderColor: '#33415560',
    },
    dayTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    },
    dayIndicator: {
    width: 10,
    height: 10,
    borderRadius: 5,
    },
    dayLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
    },
    timeInputsRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.border,
    },
    timeLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textLight,
    marginBottom: 4,
    },
    timeInput: {
    backgroundColor: C.bg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    padding: 8,
    color: C.text,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    },
    offDayNotice: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 8,
    fontStyle: 'italic',
    },
    saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingVertical: 14,
    marginTop: spacing.md,
    marginBottom: spacing.xl,
    },
    saveBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: C.text,
    },
    actionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
    },
    addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    },
    addBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    },
    itemCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 10,
    },
    itemTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    },
    itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
    },
    itemDate: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 2,
    },
    itemReason: {
    fontSize: 12,
    color: colors.border,
    fontStyle: 'italic',
    marginTop: 8,
    },
    itemMeta: {
    fontSize: 11,
    color: '#38BDF8',
    marginTop: 6,
    },
    deleteSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: '#EF444415',
    },
    deleteSmallText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EF4444',
    },
    optionalBadge: {
    fontSize: 11,
    color: '#F59E0B',
    fontWeight: '700',
    marginTop: 6,
    },
    emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: C.text,
    marginTop: 10,
    },
    emptySubText: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
    textAlign: 'center',
    },
    modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    padding: spacing.lg,
    },
    modalCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: C.border,
    },
    modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
    },
    modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: C.text,
    },
    scopeRow: {
    flexDirection: 'row',
    gap: 8,
    },
    scopeBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    },
    scopeBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
    },
    scopeBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textLight,
    },
    scopeBtnTextActive: {
    color: C.text,
    },
    modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: spacing.lg,
    },
    modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: C.border,
    },
    modalCancelText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    },
    modalSubmitBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: colors.primary,
    },
    modalSubmitText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    },
  }), [isDark, colors]);



  return (
    <SafeAreaView style={styles.safeArea} edges={[]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Icon name="arrow-left" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={styles.headerTextCol}>
          <Text style={styles.headerTitle}>{i18n.t('working_hours.working_hours_shifts','Working Hours & Shifts')} </Text>
          <Text style={styles.headerSub}>{i18n.t('working_hours.admin_schedule_operating_policy_controls','Admin schedule & operating policy controls')} </Text>
        </View>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadAllData(true)} colors={[colors.primary]} />}
      >
        {/* Action Buttons */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setShowGlobalDaysModal(true)}
          >
            <Icon name="calendar" size={18} color={colors.primary} />
            <Text style={styles.actionBtnText}>Global Working Days</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => {
              setActiveTab('holidays');
              setShowHolidayModal(true);
            }}
          >
            <Icon name="plus-circle" size={18} color={colors.primary} />
            <Text style={styles.actionBtnText}>Add Holiday</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => router.push('/super-admin/employees')}
          >
            <Icon name="people" size={18} color={colors.primary} />
            <Text style={styles.actionBtnText}>Manage Users</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setShowExtendModal(true)}
          >
            <Icon name="time" size={18} color={colors.primary} />
            <Text style={styles.actionBtnText}>Extend Time</Text>
          </TouchableOpacity>
        </View>

        {/* KPI Cards */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{users.length}</Text>
            <Text style={styles.kpiLabel}>Total Staff Records</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{users.filter((u: any) => String(u.accountStatus || u.status || '').toLowerCase() === 'active').length}</Text>
            <Text style={styles.kpiLabel}>Active Accounts</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{users.filter((u: any) => String(u.accountStatus || u.status || '').toLowerCase() !== 'active').length}</Text>
            <Text style={styles.kpiLabel}>Inactive Accounts</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiValue}>{extensionsToday.length}</Text>
            <Text style={styles.kpiLabel}>Extensions Today</Text>
          </View>
        </View>

        {/* Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: spacing.sm }} contentContainerStyle={styles.tabBar}>
          <TouchableOpacity
            style={[styles.tabItem, activeTab === 'users' && styles.tabItemActive]}
            onPress={() => setActiveTab('users')}
          >
            <Icon name="people" size={15} color={activeTab === 'users' ? colors.primary : colors.textLight} />
            <Text style={[styles.tabLabel, activeTab === 'users' && styles.tabLabelActive]}>
              Users ({users.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabItem, activeTab === 'policies' && styles.tabItemActive]}
            onPress={() => setActiveTab('policies')}
          >
            <Icon name="briefcase" size={15} color={activeTab === 'policies' ? colors.primary : colors.textLight} />
            <Text style={[styles.tabLabel, activeTab === 'policies' && styles.tabLabelActive]}>
              Weekly Policies ({policies.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabItem, activeTab === 'holidays' && styles.tabItemActive]}
            onPress={() => setActiveTab('holidays')}
          >
            <Icon name="calendar" size={15} color={activeTab === 'holidays' ? colors.primary : colors.textLight} />
            <Text style={[styles.tabLabel, activeTab === 'holidays' && styles.tabLabelActive]}>
              Holidays Calendar ({holidays.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabItem, activeTab === 'extensions' && styles.tabItemActive]}
            onPress={() => setActiveTab('extensions')}
          >
            <Icon name="time" size={15} color={activeTab === 'extensions' ? colors.primary : colors.textLight} />
            <Text style={[styles.tabLabel, activeTab === 'extensions' && styles.tabLabelActive]}>
              Extension Logs ({extensions.length})
            </Text>
          </TouchableOpacity>
        </ScrollView>
        {loading && !refreshing ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.subtleText}>{i18n.t('working_hours.loading_working_hours_settings','Loading working hours settings...')} </Text>
          </View>
        ) : (
          <>
            {/* TAB 1: USERS */}
            {activeTab === 'users' && (() => {
              const totalUsers = users.length;
              const effectiveSize = userPageSize === 'ALL' ? Math.max(totalUsers, 1) : userPageSize;
              const totalPages = Math.max(1, Math.ceil(totalUsers / effectiveSize));
              const safePage = Math.min(userPage, totalPages);
              const startIdx = userPageSize === 'ALL' ? 0 : (safePage - 1) * effectiveSize;
              const endIdx = userPageSize === 'ALL' ? totalUsers : Math.min(startIdx + effectiveSize, totalUsers);
              const pagedUsers = users.slice(startIdx, endIdx);

              return (
              <View>
                {/* Records count & Page Size Selector */}
                <View style={styles.recordsBar}>
                  <Text style={styles.recordsSummaryText}>
                    {totalUsers === 0
                      ? 'Showing 0 records'
                      : `Showing ${startIdx + 1}-${endIdx} of ${totalUsers} records`}
                  </Text>
                  <View style={styles.pageSizeGroup}>
                    <Text style={styles.recordsSummaryText}>Show:</Text>
                    {([10, 25, 50, 'ALL'] as const).map((opt) => {
                      const active = userPageSize === opt;
                      return (
                        <TouchableOpacity
                          key={String(opt)}
                          style={[styles.pageSizeChip, active && styles.pageSizeChipActive]}
                          onPress={() => {
                            setUserPageSize(opt);
                            setUserPage(1);
                          }}
                        >
                          <Text style={[styles.pageSizeText, active && styles.pageSizeTextActive]}>
                            {opt === 'ALL' ? 'All' : String(opt)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.tableContainer}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.tableWrapper}>
                      {/* Table Header */}
                      <View style={[styles.tableRow, styles.tableHeader]}>
                        <Text style={styles.tableHeaderText}>User ID</Text>
                        <Text style={[styles.tableHeaderText, { flex: 1.8 }]}>User Name</Text>
                        <Text style={styles.tableHeaderText}>Role</Text>
                        <Text style={styles.tableHeaderText}>Starting Time</Text>
                        <Text style={styles.tableHeaderText}>Ending Time</Text>
                        <Text style={styles.tableHeaderText}>Weekly Working Days</Text>
                        <Text style={styles.tableHeaderText}>Status</Text>
                        <Text style={[styles.tableHeaderText, { flex: 2.2 }]}>Actions</Text>
                      </View>
                      {/* Table Body */}
                      {totalUsers === 0 ? (
                        <View style={styles.centerContainer}>
                          <Icon name="people" size={42} color="#64748B" />
                          <Text style={styles.emptyTitle}>No Users Found</Text>
                          <Text style={styles.emptySubText}>
                            No staff records available.
                          </Text>
                        </View>
                      ) : (
                        pagedUsers.map((user: any, index: number) => {
                          const displayId = user.employee_id || user.candidate_code || user.partner_code || user.employee_code || user.user_code || user.displayUserId || user.employeeId || `CAND${String(startIdx + index + 1).padStart(5, '0')}`;
                          const displayName = user.user || user.full_name || user.name || '—';
                          const displayEmail = user.email || user.mobile || '';
                          const startT = user.startTime || user.start_time || user.starting_time || '-';
                          const endT = user.endTime || user.end_time || user.ending_time || '-';
                          const rawDays = user.weeklyWorkingDays ?? user.weekly_working_days;
                          const daysStr = Array.isArray(rawDays) ? rawDays.join(', ') : (rawDays || '-');
                          const st = String(user.accountStatus || user.status || 'active').toLowerCase();
                          return (
                          <View key={user.id || `${displayId}-${startIdx + index}`} style={[styles.tableRow, index % 2 === 0 ? styles.tableRowEven : styles.tableRowOdd]}>
                            <Text style={[styles.tableCellText, { color: colors.primary, fontWeight: '700' }]} numberOfLines={1}>
                              {displayId}
                            </Text>
                            <View style={[styles.tableCell, { flex: 1.8, paddingHorizontal: 4 }]}>
                              <Text style={[styles.tableCellText, { flex: 0 }]} numberOfLines={1}>
                                {displayName}
                              </Text>
                              {displayEmail ? (
                                <Text style={styles.tableCellSubText} numberOfLines={1}>
                                  {displayEmail}
                                </Text>
                              ) : null}
                            </View>
                            <Text style={styles.tableCellText} numberOfLines={1}>{user.role || '-'}</Text>
                            <Text style={styles.tableCellText} numberOfLines={1}>{startT}</Text>
                            <Text style={styles.tableCellText} numberOfLines={1}>{endT}</Text>
                            <Text style={styles.tableCellText} numberOfLines={2}>{daysStr}</Text>
                            <View style={[styles.statusBadge, { backgroundColor: st === 'active' ? '#10B98120' : '#EF444420' }]}>
                              <Text style={[styles.statusText, { color: st === 'active' ? '#10B981' : '#EF4444' }]}>
                                {st}
                              </Text>
                            </View>
                            <View style={styles.tableActions}>
                              <TouchableOpacity
                                style={styles.tableActionBtn}
                                onPress={() => router.push(`/super-admin/employees`)}
                              >
                                <Icon name="create" size={13} color="#38BDF8" />
                                <Text style={[styles.tableActionLabel, { color: '#38BDF8' }]}>Edit</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.tableActionBtn}
                                onPress={() => handleToggleUserStatus(user.id, st)}
                              >
                                <Icon name={st === 'active' ? 'close-circle' : 'checkmark-circle'} size={13} color={st === 'active' ? '#F59E0B' : '#10B981'} />
                                <Text style={[styles.tableActionLabel, { color: st === 'active' ? '#F59E0B' : '#10B981' }]}>
                                  {st === 'active' ? 'Deactivate' : 'Activate'}
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.tableActionBtn}
                                onPress={() => handleDeleteUser(user.id, displayName)}
                              >
                                <Icon name="trash" size={13} color="#EF4444" />
                                <Text style={[styles.tableActionLabel, { color: '#EF4444' }]}>Delete</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                          );
                        })
                      )}
                    </View>
                  </ScrollView>
                </View>

                {/* Prev / Next Pagination Controls */}
                {userPageSize !== 'ALL' && totalUsers > 0 && (
                  <View style={styles.paginationRow}>
                    <TouchableOpacity
                      style={[styles.pageBtn, safePage <= 1 && styles.pageBtnDisabled]}
                      disabled={safePage <= 1}
                      onPress={() => setUserPage((p) => Math.max(1, p - 1))}
                    >
                      <Icon name="chevron-back" size={14} color={colors.text} />
                      <Text style={styles.pageBtnText}>Prev</Text>
                    </TouchableOpacity>
                    <Text style={styles.pageInfoText}>
                      Page {safePage} of {totalPages}
                    </Text>
                    <TouchableOpacity
                      style={[styles.pageBtn, safePage >= totalPages && styles.pageBtnDisabled]}
                      disabled={safePage >= totalPages}
                      onPress={() => setUserPage((p) => Math.min(totalPages, p + 1))}
                    >
                      <Text style={styles.pageBtnText}>Next</Text>
                      <Icon name="chevron-forward" size={14} color={colors.text} />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
              );
            })()}

            {/* TAB 2: WEEKLY POLICIES */}
            {activeTab === 'policies' && (
              <View>
                <View style={styles.actionHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionHeading}>Organization Shift Policies</Text>
                    <Text style={styles.subtleText}>Precedence: Specific User &gt; Designation &gt; Role &gt; Global Default</Text>
                  </View>
                  <TouchableOpacity style={styles.addBtn} onPress={() => setShowPolicyModal(true)}>
                    <Icon name="plus" size={14} color="#fff" />
                    <Text style={styles.addBtnText}>Create Policy</Text>
                  </TouchableOpacity>
                </View>

                {policies.length === 0 ? (
                  <View style={styles.centerContainer}>
                    <Icon name="briefcase" size={42} color="#64748B" />
                    <Text style={styles.emptyTitle}>{i18n.t('working_hours.no_department_shifts','No Shift Policies')} </Text>
                    <Text style={styles.emptySubText}>
                      All staff currently follow the default global company schedule.
                    </Text>
                  </View>
                ) : (
                  policies.map((p: any) => {
                    const scopeType = String(p.scope_type || 'DEPARTMENT').toUpperCase();
                    const policyName = p.name || p.department || 'Shift Policy';
                    const sched = p.schedule_config;
                    return (
                    <View key={p.id} style={styles.itemCard}>
                      <View style={styles.itemTopRow}>
                        <View style={{ flex: 1 }}>
                          <View style={{ alignSelf: 'flex-start', backgroundColor: scopeType === 'GLOBAL' ? '#EEF2FF' : scopeType === 'USER' ? '#FEF3C7' : '#F0FDF4', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, marginBottom: 4 }}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: scopeType === 'GLOBAL' ? '#4F46E5' : scopeType === 'USER' ? '#D97706' : '#166534' }}>SCOPE: {scopeType}</Text>
                          </View>
                          <Text style={styles.itemTitle}>{policyName}</Text>
                          {scopeType === 'ROLE' && Array.isArray(p.roles) && (
                            <Text style={styles.itemDate}>Roles: {p.roles.join(', ')}</Text>
                          )}
                          {scopeType === 'DESIGNATION' && Array.isArray(p.designations) && (
                            <Text style={styles.itemDate}>Designations: {p.designations.join(', ')}</Text>
                          )}
                          {scopeType === 'USER' && (
                            <Text style={styles.itemDate}>User: {p.user_name || p.user_email || 'Specific User'}</Text>
                          )}
                          {scopeType === 'GLOBAL' && (
                            <Text style={styles.itemDate}>Default organizational schedule applied to all staff</Text>
                          )}
                        </View>
                        {scopeType !== 'GLOBAL' && (
                          <TouchableOpacity
                            style={styles.deleteSmallBtn}
                            onPress={() => handleDeletePolicy(p.id, policyName)}
                          >
                            <Icon name="trash" size={14} color="#EF4444" />
                          </TouchableOpacity>
                        )}
                      </View>
                      {sched && typeof sched === 'object' ? (
                        <View style={{ marginTop: 10, backgroundColor: C.bgSecondary, padding: 10, borderRadius: 8, gap: 4 }}>
                          {DAYS_OF_WEEK.map((d) => {
                            const item = sched[d.key] || { is_working: true, start_time: '09:00 AM', end_time: '06:00 PM' };
                            return (
                              <View key={d.key} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                                <Text style={{ fontSize: 11.5, fontWeight: '600', color: item.is_working ? C.text : C.textLight }}>{d.label}</Text>
                                {item.is_working ? (
                                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#4F46E5' }}>{item.start_time} - {item.end_time}</Text>
                                ) : (
                                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#EF4444' }}>Off</Text>
                                )}
                              </View>
                            );
                          })}
                        </View>
                      ) : (
                        <Text style={styles.itemMeta}>Shift Hours: {p.start_time || '09:00 AM'} - {p.end_time || '06:00 PM'} • Grace: {p.grace_period_mins ?? 15} mins</Text>
                      )}
                    </View>
                    );
                  })
                )}
              </View>
            )}

            {/* TAB 3: HOLIDAYS CALENDAR */}
            {activeTab === 'holidays' && (
              <View>
                <View style={styles.actionHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionHeading}>Holiday Calendar & Scheduled Days Off</Text>
                    <Text style={styles.subtleText}>{i18n.t('working_hours.automatic_attendance_exemptions_and_holiday_cale','Automatic attendance exemptions and holiday calendar.')} </Text>
                  </View>
                  <TouchableOpacity style={styles.addBtn} onPress={() => setShowHolidayModal(true)}>
                    <Icon name="plus" size={14} color="#fff" />
                    <Text style={styles.addBtnText}>{i18n.t('working_hours.add_holiday','Add Holiday')} </Text>
                  </TouchableOpacity>
                </View>

                {holidays.length === 0 ? (
                  <View style={styles.centerContainer}>
                    <Icon name="calendar" size={42} color="#64748B" />
                    <Text style={styles.emptyTitle}>{i18n.t('working_hours.no_holidays_configured','No Holiday Records Configured')} </Text>
                    <Text style={styles.emptySubText}>{i18n.t('working_hours.add_official_holidays_to_exempt_staff_from_check','Add official holidays to exempt staff from check-ins.')} </Text>
                  </View>
                ) : (
                  holidays.map((h: any) => {
                    const hName = h.holiday_name || h.title || 'Holiday';
                    const hDate = h.holiday_date ? String(h.holiday_date).split('T')[0] : '';
                    const hScope = h.scope_type || 'GLOBAL';
                    const hActive = h.is_active !== false;
                    return (
                    <View key={h.id} style={styles.itemCard}>
                      <View style={styles.itemTopRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemTitle}>{hName}</Text>
                          <Text style={styles.itemDate}>📅 {hDate}</Text>
                          <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                            <View style={{ backgroundColor: hScope === 'GLOBAL' ? '#EEF2FF' : '#F0FDF4', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                              <Text style={{ fontSize: 10, fontWeight: '800', color: hScope === 'GLOBAL' ? '#4F46E5' : '#166534' }}>{hScope}</Text>
                            </View>
                            <View style={{ backgroundColor: hActive ? '#DCFCE7' : '#FEE2E2', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                              <Text style={{ fontSize: 10, fontWeight: '800', color: hActive ? '#15803D' : '#B91C1C' }}>{hActive ? 'Active' : 'Inactive'}</Text>
                            </View>
                          </View>
                        </View>
                        <TouchableOpacity
                          style={styles.deleteSmallBtn}
                          onPress={() => handleDeleteHoliday(h.id, hName)}
                        >
                          <Icon name="trash" size={14} color="#EF4444" />
                        </TouchableOpacity>
                      </View>
                      {h.is_optional && <Text style={styles.optionalBadge}>{i18n.t('working_hours.optional_restricted_holiday','Optional / Restricted Holiday')} </Text>}
                    </View>
                    );
                  })
                )}
              </View>
            )}

            {/* TAB 4: EXTENSION LOGS */}
            {activeTab === 'extensions' && (
              <View>
                <View style={styles.actionHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionHeading}>Working Hour Extensions History</Text>
                    <Text style={styles.subtleText}>{i18n.t('working_hours.extend_system_check_out_cutoffs_for_operations_o','Extend system check-out cutoffs for operations or sales pushes.')} </Text>
                  </View>
                  <TouchableOpacity style={styles.addBtn} onPress={() => setShowExtendModal(true)}>
                    <Icon name="plus" size={14} color="#fff" />
                    <Text style={styles.addBtnText}>{i18n.t('working_hours.grant_extension','Grant Extension')} </Text>
                  </TouchableOpacity>
                </View>

                {extensions.length === 0 ? (
                  <View style={styles.centerContainer}>
                    <Icon name="clock" size={42} color="#64748B" />
                    <Text style={styles.emptyTitle}>{i18n.t('working_hours.no_active_extensions','No Extensions Recorded')} </Text>
                    <Text style={styles.emptySubText}>
                      No temporary daily overtime hours currently active for staff.
                    </Text>
                  </View>
                ) : (
                  extensions.map((ext: any) => {
                    const extDate = ext.start_date && ext.end_date
                      ? `${String(ext.start_date).split('T')[0]} to ${String(ext.end_date).split('T')[0]}`
                      : (ext.extension_date ? String(ext.extension_date).split('T')[0] : 'Today');
                    const appliedTo = (ext.apply_to === 'ALL' || ext.target_type === 'ALL')
                      ? 'All Staff'
                      : (ext.target_user_name || ext.target_user_email || ext.target_name || ext.apply_to || ext.target_type);
                    const extHours = ext.extended_start_time && ext.extended_end_time
                      ? `${ext.extended_start_time} - ${ext.extended_end_time}`
                      : `Until ${ext.extended_until || ext.extended_end_time || '—'}`;
                    return (
                    <View key={ext.id} style={styles.itemCard}>
                      <View style={styles.itemTopRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemTitle}>{appliedTo}</Text>
                          <Text style={styles.itemDate}>Date: {extDate}</Text>
                          <Text style={[styles.itemMeta, { color: colors.primary, fontWeight: '700' }]}>Extended Hours: {extHours}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 6 }}>
                          <View style={{ backgroundColor: ext.is_revoked ? '#F1F5F9' : '#DCFCE7', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: ext.is_revoked ? '#64748B' : '#15803D' }}>{ext.is_revoked ? 'Revoked' : 'Active'}</Text>
                          </View>
                          {!ext.is_revoked && (
                            <TouchableOpacity
                              style={styles.deleteSmallBtn}
                              onPress={() => handleRevokeExtension(ext.id)}
                            >
                              <Icon name="trash" size={14} color="#EF4444" />
                              <Text style={styles.deleteSmallText}>{i18n.t('working_hours.revoke','Revoke')} </Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                      {!!ext.reason && <Text style={styles.itemReason}>"{ext.reason}"</Text>}
                      {ext.granted_by_name && (
                        <Text style={styles.itemMeta}>Authorized by: {ext.granted_by_name}</Text>
                      )}
                    </View>
                    );
                  })
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* MODAL 1: GRANT EXTENSION */}
      <Modal visible={showExtendModal} transparent animationType="fade" onRequestClose={() => setShowExtendModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('working_hours.grant_daily_extension','Grant Daily Extension')} </Text>
              <TouchableOpacity onPress={() => setShowExtendModal(false)}>
                <Icon name="x" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>{i18n.t('working_hours.extended_until_time','Extended Until Time *')} </Text>
            <TextInput
              style={styles.textInput}
              value={extendUntil}
              onChangeText={setExtendUntil}
              placeholder={i18n.t('working_hours.e_g_08_30_pm','e.g. 08:30 PM')}
              placeholderTextColor="#64748B"
            />

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>{i18n.t('working_hours.target_scope','Target Scope')} </Text>
            <View style={styles.scopeRow}>
              {(['ALL', 'DEPARTMENT', 'USER'] as const).map((sc) => (
                <TouchableOpacity
                  key={sc}
                  style={[styles.scopeBtn, extendTarget === sc && styles.scopeBtnActive]}
                  onPress={() => setExtendTarget(sc)}
                >
                  <Text style={[styles.scopeBtnText, extendTarget === sc && styles.scopeBtnTextActive]}>{sc}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>{i18n.t('working_hours.reason_justification','Reason / Justification *')} </Text>
            <TextInput
              style={[styles.textInput, { height: 70, textAlignVertical: 'top' }]}
              value={extendReason}
              onChangeText={setExtendReason}
              placeholder={i18n.t('working_hours.e_g_month_end_disbursement_drive','e.g. Month-end disbursement drive')}
              placeholderTextColor="#64748B"
              multiline
            />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowExtendModal(false)}>
                <Text style={styles.modalCancelText}>{i18n.t('working_hours.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, submittingExtension && { opacity: 0.7 }]}
                onPress={handleCreateExtension}
                disabled={submittingExtension}
              >
                {submittingExtension ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalSubmitText}>{i18n.t('working_hours.authorize_extension','Authorize Extension')} </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: ADD SHIFT POLICY */}
      <Modal visible={showPolicyModal} transparent animationType="fade" onRequestClose={() => setShowPolicyModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('working_hours.add_department_shift','Add Department Shift')} </Text>
              <TouchableOpacity onPress={() => setShowPolicyModal(false)}>
                <Icon name="x" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>{i18n.t('working_hours.department_name','Department Name *')} </Text>
            <TextInput
              style={styles.textInput}
              value={policyDepartment}
              onChangeText={setPolicyDepartment}
              placeholder={i18n.t('working_hours.e_g_customer_support','e.g. Customer Support')}
              placeholderTextColor="#64748B"
            />

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>{i18n.t('working_hours.start_time','Start Time')} </Text>
                <TextInput
                  style={styles.textInput}
                  value={policyStartTime}
                  onChangeText={setPolicyStartTime}
                  placeholder={i18n.t('working_hours.09_30_am','09:30 AM')}
                  placeholderTextColor="#64748B"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>{i18n.t('working_hours.end_time','End Time')} </Text>
                <TextInput
                  style={styles.textInput}
                  value={policyEndTime}
                  onChangeText={setPolicyEndTime}
                  placeholder={i18n.t('working_hours.06_30_pm','06:30 PM')}
                  placeholderTextColor="#64748B"
                />
              </View>
            </View>

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>{i18n.t('working_hours.grace_period_minutes','Grace Period (minutes)')} </Text>
            <TextInput
              style={styles.textInput}
              value={policyGrace}
              onChangeText={setPolicyGrace}
              keyboardType="numeric"
              placeholder="15"
              placeholderTextColor="#64748B"
            />

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowPolicyModal(false)}>
                <Text style={styles.modalCancelText}>{i18n.t('working_hours.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, savingPolicy && { opacity: 0.7 }]}
                onPress={handleSavePolicy}
                disabled={savingPolicy}
              >
                {savingPolicy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSubmitText}>{i18n.t('working_hours.save_shift','Save Shift')} </Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: ADD HOLIDAY */}
      <Modal visible={showHolidayModal} transparent animationType="fade" onRequestClose={() => setShowHolidayModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{i18n.t('working_hours.add_holiday','Add Holiday')} </Text>
              <TouchableOpacity onPress={() => setShowHolidayModal(false)}>
                <Icon name="x" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>{i18n.t('working_hours.holiday_name','Holiday Name *')} </Text>
            <TextInput
              style={styles.textInput}
              value={holidayTitle}
              onChangeText={setHolidayTitle}
              placeholder={i18n.t('working_hours.e_g_diwali_republic_day','e.g. Diwali / Republic Day')}
              placeholderTextColor="#64748B"
            />

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>{i18n.t('working_hours.date_yyyy_mm_dd','Date (YYYY-MM-DD) *')} </Text>
            <TextInput
              style={styles.textInput}
              value={holidayDate}
              onChangeText={setHolidayDate}
              placeholder="2026-11-12"
              placeholderTextColor="#64748B"
            />

            <View style={[styles.toggleRow, { marginTop: 12 }]}>
              <Text style={styles.toggleLabel}>{i18n.t('working_hours.optional_restricted_holiday','Optional / Restricted Holiday')} </Text>
              <Switch
                value={holidayOptional}
                onValueChange={setHolidayOptional}
                trackColor={{ false: C.border, true: colors.primary }}
              />
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowHolidayModal(false)}>
                <Text style={styles.modalCancelText}>{i18n.t('working_hours.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, savingHoliday && { opacity: 0.7 }]}
                onPress={handleSaveHoliday}
                disabled={savingHoliday}
              >
                {savingHoliday ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSubmitText}>{i18n.t('working_hours.add_holiday','Add Holiday')} </Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      {/* MODAL 4: GLOBAL WORKING DAYS */}
      <Modal visible={showGlobalDaysModal} transparent animationType="fade" onRequestClose={() => setShowGlobalDaysModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Global Working Days & Shift</Text>
              <TouchableOpacity onPress={() => setShowGlobalDaysModal(false)}>
                <Icon name="x" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Start Time</Text>
                <TextInput
                  style={styles.textInput}
                  value={globalStartTime}
                  onChangeText={setGlobalStartTime}
                  placeholder="09:00 AM"
                  placeholderTextColor="#64748B"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>End Time</Text>
                <TextInput
                  style={styles.textInput}
                  value={globalEndTime}
                  onChangeText={setGlobalEndTime}
                  placeholder="06:00 PM"
                  placeholderTextColor="#64748B"
                />
              </View>
            </View>

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>Weekly Working Days ({globalDays.length} selected)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => {
                const selected = globalDays.includes(day);
                return (
                  <TouchableOpacity
                    key={day}
                    onPress={() => setGlobalDays((prev) => selected ? prev.filter((d) => d !== day) : [...prev, day])}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : C.border,
                      backgroundColor: selected ? colors.primary : C.bgSecondary,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: selected ? '#FFFFFF' : C.text }}>{day}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowGlobalDaysModal(false)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, savingGlobalDays && { opacity: 0.7 }]}
                disabled={savingGlobalDays}
                onPress={async () => {
                  setSavingGlobalDays(true);
                  try {
                    await updateWorkingHours({
                      startTime: globalStartTime,
                      endTime: globalEndTime,
                      weeklyWorkingDays: globalDays,
                    });
                    setShowGlobalDaysModal(false);
                    Alert.alert('Saved', 'Global working days updated.');
                    loadAllData();
                  } catch (err: any) {
                    Alert.alert('Error', err?.message || 'Could not update global working days.');
                  } finally {
                    setSavingGlobalDays(false);
                  }
                }}
              >
                {savingGlobalDays ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalSubmitText}>Save Global Shift</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}


