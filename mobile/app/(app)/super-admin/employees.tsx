import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal,
  Image,
  Linking,
  FlatList,
  Share,
} from 'react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '../../../contexts/ThemeContext';
import { useAuth } from '../../../contexts/AuthContext';
import { canExportData } from '../../../utils/subAdminUtils';
import { colors, darkColors, type ThemeColors } from '../../../theme/colors';
import { exportCsvFile } from '../../../utils/csvExport';
import { typography } from '../../../theme/typography';
import { spacing } from '../../../theme/spacing';
import { Card } from '../../../components/Card';
import { Icon } from '../../../components/Icon';
import { Button } from '../../../components/Button';
import { BiometricManagementModal } from '../../../components/BiometricManagementModal';
import BankIncentiveRulesModal from '../../../components/admin/BankIncentiveRulesModal';
import {
  fetchEmployeesList,
  fetchEmployeeStats,
  activateEmployee,
  fetchCandidatesList,
  convertCandidateToEmployee,
  rejectCandidate,
  assignEmployeeHierarchy,
  unassignEmployeeHierarchy,
  fetchEmployeeDetails,
  updateEmployeeInfo,
  approveDocument,
  rejectDocument,
  deleteEmployeeDocument,
  fetchAuditLogs,
  createEmployee,
  bulkAssignHierarchy,
  fetchEmployeeAttendance,
  verifyEmployeeKYC,
  updateEmployeeIdentityDetails,
  sendReminder,
  sendKYCReverificationLink,
  resetLoginCredentials,
  toggleEmployeeStatus,
  downloadProfileSummary,
  generateAppointmentLetter,
  fetchEmployeeDepartments,
  saveEmployeeDepartments,
  fetchBonusRules,
  createBonusRule,
  deleteBonusRule,
  deleteEmployee,
} from '../../../services/super-admin.service';
import {
  getEmployeeBiometricStatus,
  getBiometricReminderHistory,
  sendBiometricReminder,
  createBiometricReEnrollmentSession,
  commitBiometricReEnrollment,
  getBiometricPreviewUrl,
  type BiometricStatus,
  type BiometricReminder,
} from '../../../services/attendance-enrollment.service';
import i18n from '../../../i18n';
import { useTranslation } from 'react-i18next';


const TEAL = '#1D4ED8';
const TEAL_DARK = '#1D4ED8';
const TEAL_MID = '#1D4ED8';
const TEAL_LIGHT = '#1D4ED8';

const subordinateSearchMatches = (emp: any, rawQuery: string) => {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;
  const digitsQ = q.replace(/\D/g, '');
  const fields = [
    emp?.full_name,
    emp?.employee_id,
    emp?.employee_code,
    emp?.candidate_code,
    emp?.designation,
    emp?.email_id,
    emp?.email,
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());
  if (fields.some((f) => f.includes(q))) return true;
  if (digitsQ) {
    const mobileDigits = String(emp?.mobile_number || emp?.mobile || '').replace(/\D/g, '');
    if (mobileDigits.includes(digitsQ)) return true;
  }
  return false;
};

const HIERARCHY_LEVELS = [
  { key: 'BRANCH_HEAD', label: 'Branch Head', short: 'BH', color: '#1D4ED8', bg: '#E8F5F0' },
  { key: 'SENIOR_MANAGER', label: 'Senior Manager', short: 'SM', color: TEAL_DARK, bg: '#F5F3FF' },
  { key: 'MANAGER', label: 'Manager', short: 'MGR', color: '#0284C7', bg: '#E8F5F0' },
  { key: 'TEAM_LEADER', label: 'Team Leader', short: 'TL', color: '#D97706', bg: '#FFFBEB' },
  { key: 'TC', label: 'TC / Telecaller', short: 'TC', color: '#1D4ED8', bg: '#ECFDF5' },
];

const dashboardTabs = [
  { id: 'employees', label: 'Employees', icon: '👥' },
  { id: 'hierarchy', label: 'Hierarchy', icon: '🏗️' },
  { id: 'candidates', label: 'Candidates', icon: '📋' },
];

export default function SuperAdminEmployeesScreen() {
  useTranslation(); // subscribe to language changes
  const { user } = useAuth();
  const canExport = canExportData(user);
  const [letterBusy, setLetterBusy] = useState(false);
  const { colors, isDark } = useTheme();
  const styles = createThemedStyles(colors, isDark);
  const [activeTab, setActiveTab] = useState<'employees' | 'hierarchy' | 'bonus' | 'candidates'>('employees');
  const [empPage, setEmpPage] = useState(1);
  const [empPageSize, setEmpPageSize] = useState<number | 'ALL'>(15);
  const [officeBiometricOpen, setOfficeBiometricOpen] = useState(false);
  const [selectedBonusMonth, setSelectedBonusMonth] = useState('ALL');
  const [bonusSearchTerm, setBonusSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDesignation, setSelectedDesignation] = useState('ALL');
  const [actionRequiredFilter, setActionRequiredFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);

  const [stats, setStats] = useState<any>(null);
  const [employees, setEmployees] = useState<any[]>([]);
  const [allEmployeesLite, setAllEmployeesLite] = useState<any[]>([]);
  const [hierarchySearch, setHierarchySearch] = useState('');
  const [candidates, setCandidates] = useState<any[]>([]);

  // Employee 360 Drawer State
  const [employeeDrawerVisible, setEmployeeDrawerVisible] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null);
  const [drawerTab, setDrawerTab] = useState<'overview' | 'kyc' | 'biometric' | 'team' | 'attendance' | 'activity' | 'actions'>('overview');
  const [activityLogs, setActivityLogs] = useState<any[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [recordsView, setRecordsView] = useState<'recent' | 'processed'>('recent');
  const [employee360Data, setEmployee360Data] = useState<any>(null);
  const [loading360, setLoading360] = useState(false);

  // Biometric Management State
  const [biometricStatus, setBiometricStatus] = useState<BiometricStatus | null>(null);
  const [loadingBiometric, setLoadingBiometric] = useState(false);
  const [biometricPreviewUrl, setBiometricPreviewUrl] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [reminderHistory, setReminderHistory] = useState<BiometricReminder[]>([]);
  const [loadingReminders, setLoadingReminders] = useState(false);

  // Send Reminder Modal State
  const [reminderModalVisible, setReminderModalVisible] = useState(false);
  const [reminderMessage, setReminderMessage] = useState(
    'Please complete your Face Verification photograph in the Yohesa KYC module to activate daily biometric attendance.'
  );
  const [sendingReminder, setSendingReminder] = useState(false);

  // Re-Enrollment Modal State
  const [reEnrollModalVisible, setReEnrollModalVisible] = useState(false);
  const [reEnrollReason, setReEnrollReason] = useState('');
  const [reEnrollSessionToken, setReEnrollSessionToken] = useState('');
  const [reEnrollFaceImage, setReEnrollFaceImage] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [submittingReEnroll, setSubmittingReEnroll] = useState(false);

  // Document Verification State
  const [docStatuses, setDocStatuses] = useState<any>({});
  const [rejectingDoc, setRejectingDoc] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Identity Fields State
  const [identityFields, setIdentityFields] = useState({
    aadhaar_number: '',
    pan_number: '',
    bank_account: '',
    ifsc_code: '',
    admin_remarks: '',
  });
  const [savingIdentity, setSavingIdentity] = useState(false);

  // Attendance State
  const [attendanceData, setAttendanceData] = useState<any>(null);
  const [attendanceMonth, setAttendanceMonth] = useState(new Date().getMonth() + 1);
  const [attendanceYear, setAttendanceYear] = useState(new Date().getFullYear());

  // Employee Edit State
  const [editingEmployee, setEditingEmployee] = useState(false);
  const [editForm, setEditForm] = useState({
    full_name: '',
    mobile_number: '',
    email_id: '',
    designation: '',
    department: '',
    offered_salary: '',
    work_location: '',
    employment_type: '',
    gender: '',
    date_of_birth: '',
    whatsapp_number: '',
    emergency_contact_name: '',
    emergency_contact_number: '',
    manager_name: '',
    current_address: '',
    permanent_address: '',
  });

  const fillEditForm = (emp: any) => {
    setEditForm({
      full_name: emp?.full_name || '',
      mobile_number: emp?.mobile_number || '',
      email_id: emp?.email_id || '',
      designation: emp?.designation || '',
      department: emp?.department || '',
      offered_salary: emp?.offered_salary != null ? String(emp.offered_salary) : '',
      work_location: emp?.work_location || '',
      employment_type: emp?.employment_type || '',
      gender: emp?.gender || '',
      date_of_birth: emp?.date_of_birth || '',
      whatsapp_number: emp?.whatsapp_number || '',
      emergency_contact_name: emp?.emergency_contact_name || '',
      emergency_contact_number: emp?.emergency_contact_number || '',
      manager_name: emp?.manager_name || '',
      current_address: emp?.current_address || '',
      permanent_address: emp?.permanent_address || '',
    });
  };

  // Convert Candidate Modal State
  const [convertModalVisible, setConvertModalVisible] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState<any>(null);
  const [offeredDesignation, setOfferedDesignation] = useState('TC');
  const [offeredSalary, setOfferedSalary] = useState('18000');
  const [converting, setConverting] = useState(false);

  // Hierarchy Assignment Modal State
  const [hierarchyModalVisible, setHierarchyModalVisible] = useState(false);
  const [selectedHierarchyEmp, setSelectedHierarchyEmp] = useState<any>(null);

  // Create Employee Modal State
  const [createEmpModalVisible, setCreateEmpModalVisible] = useState(false);
  const [creatingEmp, setCreatingEmp] = useState(false);
  const [createForm, setCreateForm] = useState({
    full_name: '',
    mobile_number: '',
    email_id: '',
    designation: 'TC',
    hierarchy_level: 'TC',
    offered_salary: '25000',
    work_location: 'Head Office',
    department: 'Sales & Distribution',
    branch_head_id: '',
    senior_manager_id: '',
    manager_id: '',
    team_leader_id: '',
  });

  // Bulk Hierarchy Assign State
  const [bulkModalVisible, setBulkModalVisible] = useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
  const [bulkManagerId, setBulkManagerId] = useState('');
  const [savingBulk, setSavingBulk] = useState(false);
  const [hierarchyLevel, setHierarchyLevel] = useState('TC');
  const [selectedBranchHeadId, setSelectedBranchHeadId] = useState<string>('');
  const [selectedSeniorManagerId, setSelectedSeniorManagerId] = useState<string>('');
  const [selectedManagerId, setSelectedManagerId] = useState<string>('');
  const [selectedTeamLeaderId, setSelectedTeamLeaderId] = useState<string>('');
  const [savingHierarchy, setSavingHierarchy] = useState(false);

  // Expanded Tree Levels State
  const [expandedTreeRole, setExpandedTreeRole] = useState<string | null>('BRANCH_HEAD');
  const [selectedTreeRole, setSelectedTreeRole] = useState<'BRANCH_HEAD' | 'SENIOR_MANAGER' | 'MANAGER' | 'TEAM_LEADER'>('BRANCH_HEAD');
  const [selectedTreePersonId, setSelectedTreePersonId] = useState<string>('');

  // Document Inspection Preview Modal State
  const [viewingDocModal, setViewingDocModal] = useState<{ key: string; label: string; url: string | null } | null>(null);

  // Attendance Day Inspection Modal State
  const [selectedDayAttendance, setSelectedDayAttendance] = useState<any>(null);

  // Department & Bank Assignment Modal State
  const [deptModalVisible, setDeptModalVisible] = useState(false);
  const [deptModalEmp, setDeptModalEmp] = useState<any>(null);
  const [deptBanksList, setDeptBanksList] = useState<any[]>([]);
  const [selectedBankIds, setSelectedBankIds] = useState<string[]>([]);
  const [loadingDepts, setLoadingDepts] = useState(false);
  const [savingDepts, setSavingDepts] = useState(false);

  // Bonus & Targets Modal State
  const [bonusModalVisible, setBonusModalVisible] = useState(false);
  const [bankRuleModalVisible, setBankRuleModalVisible] = useState(false);
  const [bonusModalEmp, setBonusModalEmp] = useState<any>(null);
  const [bonusRulesList, setBonusRulesList] = useState<any[]>([]);
  const [loadingRules, setLoadingRules] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [bonusEmployeeBanks, setBonusEmployeeBanks] = useState<any[]>([]);
  const [bonusForm, setBonusForm] = useState({
    employee_id: '',
    bank_id: '',
    start_date: new Date().toISOString().split('T')[0],
    end_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    target_count: '10',
    bonus_per_card: '500',
  });

  // Login Credentials Modal State
  const [credentialsModalEmp, setCredentialsModalEmp] = useState<any>(null);
  const [credentialsTempPassword, setCredentialsTempPassword] = useState('Pass#1234');
  const [credentialsCopied, setCredentialsCopied] = useState(false);

  const fetchAllEmployeesLite = useCallback(async () => {
    try {
      const res = await fetchEmployeesList({ limit: 10000 });
      const list = Array.isArray(res?.data) ? res.data : [];
      if (list.length > 0) setAllEmployeesLite(list);
      return list;
    } catch (_) {
      return [];
    }
  }, []);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [statsRes, empRes, candRes] = await Promise.all([
        fetchEmployeeStats().catch(() => null),
        fetchEmployeesList({
          search: searchQuery || undefined,
          designation: selectedDesignation !== 'ALL' ? selectedDesignation : undefined,
          action_required: actionRequiredFilter || undefined,
          department: departmentFilter || undefined,
          limit: 1000,
        }).catch(() => ({ data: [] })),
        fetchCandidatesList({
          search: searchQuery || undefined,
        }).catch(() => ({ data: [] })),
      ]);

      if (statsRes?.data) setStats(statsRes.data);
      if (empRes?.data) setEmployees(Array.isArray(empRes.data) ? empRes.data : []);
      if (candRes?.data) setCandidates(Array.isArray(candRes.data) ? candRes.data : []);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load employees data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [searchQuery, selectedDesignation, actionRequiredFilter, departmentFilter]);

  useEffect(() => {
    loadData();
    loadBonusRules();
  }, [loadData]);

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const fetchEmployee360 = async (empId: string) => {
    try {
      setLoading360(true);
      const res = await fetchEmployeeDetails(empId);
      if (res?.success && res?.data) {
        setEmployee360Data(res.data);
        
        // Set document statuses
        const data = res.data;
        const kyc = data.kyc || {};
        const emp = data.employee || {};
        const docs = data.documents || [];

        const findDoc = (types: string[]) => 
          docs.find((d: any) => types.includes(String(d.document_type || '').toLowerCase().trim()));

        const parseStatus = (statusStr: string, isVerified: boolean, url: string) => {
          if (isVerified || statusStr === 'VERIFIED' || statusStr === 'APPROVED') return 'verified';
          if (statusStr === 'REJECTED') return 'rejected';
          if (url || statusStr === 'SUBMITTED' || statusStr === 'UNDER_REVIEW' || statusStr === 'PENDING') return 'submitted';
          return 'not_uploaded';
        };

        const aadhaarDoc = findDoc(['aadhaar', 'aadhaar_card', 'aadhaar_front', 'aadhaar_back']);
        const panDoc = findDoc(['pan', 'pan_card']);
        const bankDoc = findDoc(['bank', 'bank_proof', 'bank_passbook', 'cheque', 'passbook']);
        const photoDoc = findDoc(['photo', 'photograph', 'profile_photo']);
        const offerDoc = findDoc(['offer_letter', 'joining_form', 'terms_video', 'resume']);

        const aadhaarUrl = kyc.aadhaar_document_url || aadhaarDoc?.document_url || null;
        const panUrl = kyc.pan_document_url || panDoc?.document_url || null;
        const bankUrl = kyc.bank_document_url || bankDoc?.document_url || null;
        const photoUrl = emp.profile_photo_url || photoDoc?.document_url || null;
        const offerUrl = offerDoc?.document_url || emp.resume_url || null;

        setDocStatuses({
          aadhaar: {
            status: parseStatus(kyc.aadhaar_status || aadhaarDoc?.verification_status, kyc.aadhaar_verified, aadhaarUrl),
            reason: kyc.aadhaar_rejection_reason || aadhaarDoc?.rejection_reason || '',
            url: aadhaarUrl
          },
          pan: {
            status: parseStatus(kyc.pan_status || panDoc?.verification_status, kyc.pan_verified, panUrl),
            reason: kyc.pan_rejection_reason || panDoc?.rejection_reason || '',
            url: panUrl
          },
          bank: {
            status: parseStatus(kyc.bank_status || bankDoc?.verification_status, kyc.bank_verified, bankUrl),
            reason: kyc.bank_rejection_reason || bankDoc?.rejection_reason || '',
            url: bankUrl
          },
          photo: {
            status: parseStatus(photoDoc?.verification_status || (photoUrl ? 'SUBMITTED' : 'NOT_UPLOADED'), false, photoUrl),
            reason: photoDoc?.rejection_reason || '',
            url: photoUrl
          },
          offer_letter: {
            status: parseStatus(offerDoc?.verification_status || (offerUrl ? 'SUBMITTED' : 'NOT_UPLOADED'), false, offerUrl),
            reason: offerDoc?.rejection_reason || '',
            url: offerUrl
          }
        });

        setIdentityFields({
          aadhaar_number: kyc.aadhaar_number || emp.aadhaar_number || '',
          pan_number: kyc.pan_number || emp.pan_number || '',
          bank_account: kyc.bank_account_number || emp.bank_account_number || '',
          ifsc_code: kyc.ifsc_code || emp.ifsc_code || '',
          admin_remarks: kyc.review_notes || '',
        });
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load employee details');
    } finally {
      setLoading360(false);
    }
  };

  const fetchAttendance = async (empId: string) => {
    try {
      const res = await fetchEmployeeAttendance(empId, attendanceMonth, attendanceYear);
      if (res?.success) {
        setAttendanceData(res.data);
      }
    } catch (err: any) {
      console.error('Failed to fetch attendance:', err);
    }
  };

  const openEmployeeDrawer = (emp: any) => {
    setSelectedEmployee(emp);
    setDrawerTab('overview');
    setEmployeeDrawerVisible(true);
    fetchEmployee360(emp.id);
  };

  const handleActivate = async (id: string, name: string) => {
    Alert.alert(
      'Activate Employee',
      `Are you sure you want to approve and activate ${name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Activate',
          style: 'default',
          onPress: async () => {
            try {
              await activateEmployee(id);
              Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_employee_has_been_activated_su','Employee has been activated successfully'));
              loadData();
            } catch (err: any) {
              Alert.alert('Failed', err.message || 'Failed to activate employee');
            }
          },
        },
      ]
    );
  };

  const handleConvertCandidate = async () => {
    if (!selectedCandidate) return;
    try {
      setConverting(true);
      await convertCandidateToEmployee(selectedCandidate.id, {
        offered_designation: offeredDesignation,
        offered_salary: Number(offeredSalary) || 20000,
        offered_department: 'Sales & Distribution',
        designation: offeredDesignation,
        offeredSalary: Number(offeredSalary) || 20000,
      });
      setConvertModalVisible(false);
      Alert.alert('Candidate Converted', `${selectedCandidate.full_name} is now converted to an Employee.`);
      loadData();
    } catch (err: any) {
      Alert.alert('Conversion Failed', err.message || 'Could not convert candidate');
    } finally {
      setConverting(false);
    }
  };

  const handleRejectCandidate = (id: string, name: string) => {
    Alert.alert(
      'Reject Candidate',
      `Reject ${name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: async () => {
            try {
              await rejectCandidate(id, 'Qualifications did not match profile');
              Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_candidate_rejected','Candidate rejected'));
              loadData();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to reject candidate');
            }
          },
        },
      ]
    );
  };

  const openHierarchyModal = async (emp: any) => {
    setSelectedHierarchyEmp(emp);
    setHierarchySearch('');
    const desg = (emp.hierarchy_level || emp.designation || '').toUpperCase();
    let currentRole = 'TC';
    if (desg.includes('BRANCH') || desg === 'BRANCH_HEAD') currentRole = 'BRANCH_HEAD';
    else if (desg.includes('SENIOR') || desg === 'SENIOR_MANAGER') currentRole = 'SENIOR_MANAGER';
    else if (desg.includes('MANAGER') || desg === 'MANAGER') currentRole = 'MANAGER';
    else if (desg.includes('TEAM') || desg === 'TEAM_LEADER' || desg === 'TL') currentRole = 'TEAM_LEADER';
    else currentRole = 'TC';

    setHierarchyLevel(currentRole);
    setSelectedBranchHeadId(emp.branch_head_id || '');
    setSelectedSeniorManagerId(emp.senior_manager_id || '');
    setSelectedManagerId(emp.manager_id || '');
    setSelectedTeamLeaderId(emp.team_leader_id || '');
    setHierarchyModalVisible(true);
    if (allEmployeesLite.length === 0) {
      await fetchAllEmployeesLite();
    }
  };

  const handleSaveHierarchy = async () => {
    if (!selectedHierarchyEmp) return;
    try {
      setSavingHierarchy(true);
      await assignEmployeeHierarchy(selectedHierarchyEmp.id, {
        hierarchy_level: hierarchyLevel,
        branch_head_id: hierarchyLevel !== 'BRANCH_HEAD' ? (selectedBranchHeadId || null) : null,
        senior_manager_id: (hierarchyLevel === 'MANAGER' || hierarchyLevel === 'TEAM_LEADER' || hierarchyLevel === 'TC') ? (selectedSeniorManagerId || null) : null,
        manager_id: (hierarchyLevel === 'TEAM_LEADER' || hierarchyLevel === 'TC') ? (selectedManagerId || null) : null,
        team_leader_id: hierarchyLevel === 'TC' ? (selectedTeamLeaderId || null) : null,
      });
      setHierarchyModalVisible(false);
      Alert.alert('Hierarchy Updated', `Reporting hierarchy for ${selectedHierarchyEmp.full_name} saved successfully.`);
      loadData();
    } catch (err: any) {
      Alert.alert('Update Failed', err.message || 'Could not update employee hierarchy');
    } finally {
      setSavingHierarchy(false);
    }
  };

  const handleUnassignHierarchy = async () => {
    if (!selectedHierarchyEmp) return;
    Alert.alert(
      'Unassign Hierarchy',
      `Are you sure you want to remove all hierarchy links for ${selectedHierarchyEmp.full_name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unassign',
          style: 'destructive',
          onPress: async () => {
            try {
              setSavingHierarchy(true);
              await unassignEmployeeHierarchy(selectedHierarchyEmp.id);
              setHierarchyModalVisible(false);
              Alert.alert('Hierarchy Unassigned', `${selectedHierarchyEmp.full_name} is now unassigned.`);
              loadData();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to unassign hierarchy');
            } finally {
              setSavingHierarchy(false);
            }
          },
        },
      ]
    );
  };

  const handleApproveDoc = async (docType: string) => {
    if (!selectedEmployee) return;
    try {
      await approveDocument(selectedEmployee.id, docType);
      Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_document_approved_successfully','Document approved successfully'));
      fetchEmployee360(selectedEmployee.id);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to approve document');
    }
  };

  const handleRejectDoc = async (docType: string) => {
    if (!selectedEmployee || !rejectReason.trim()) {
      Alert.alert(i18n.t('app_app_super_admin_employees.alert_required','Required'), i18n.t('app_app_super_admin_employees.alertmsg_please_provide_a_rejection_rea','Please provide a rejection reason'));
      return;
    }
    try {
      await rejectDocument(selectedEmployee.id, docType, rejectReason);
      Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_document_rejected','Document rejected'));
      setRejectingDoc(null);
      setRejectReason('');
      fetchEmployee360(selectedEmployee.id);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to reject document');
    }
  };

  const handleDeleteDoc = (docType: string, docLabel: string) => {
    if (!selectedEmployee) return;
    Alert.alert(
      'Delete Document',
      `Delete ${docLabel}? The employee will need to re-upload it.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteEmployeeDocument(selectedEmployee.id, docType);
              Alert.alert('Success', 'Document deleted');
              fetchEmployee360(selectedEmployee.id);
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to delete document');
            }
          },
        },
      ]
    );
  };

  const fetchActivity = async (emp: any) => {
    if (!emp) return;
    setLoadingActivity(true);
    try {
      const res = await fetchAuditLogs({
        search: emp.email_id || emp.full_name || '',
        limit: 30,
      });
      const logs = res?.logs || res?.data || res?.audit_logs || (Array.isArray(res) ? res : []);
      setActivityLogs(Array.isArray(logs) ? logs : []);
    } catch (err) {
      console.error('Failed to fetch activity:', err);
      setActivityLogs([]);
    } finally {
      setLoadingActivity(false);
    }
  };

  const resetCreateForm = () => {
    setCreateForm({
      full_name: '',
      mobile_number: '',
      email_id: '',
      designation: 'TC',
      hierarchy_level: 'TC',
      offered_salary: '25000',
      work_location: 'Head Office',
      department: 'Sales & Distribution',
      branch_head_id: '',
      senior_manager_id: '',
      manager_id: '',
      team_leader_id: '',
    });
  };

  const handleCreateEmployee = async () => {
    if (!createForm.full_name.trim() || !createForm.mobile_number.trim()) {
      Alert.alert('Required', 'Full name and mobile number are required');
      return;
    }
    try {
      setCreatingEmp(true);
      const res = await createEmployee({
        ...createForm,
        offered_salary: Number(createForm.offered_salary) || 0,
        branch_head_id: createForm.branch_head_id || null,
        senior_manager_id: createForm.senior_manager_id || null,
        manager_id: createForm.manager_id || null,
        team_leader_id: createForm.team_leader_id || null,
      });
      Alert.alert('Success', res?.message || 'Employee created successfully');
      setCreateEmpModalVisible(false);
      resetCreateForm();
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to create employee');
    } finally {
      setCreatingEmp(false);
    }
  };

  const openBulkModal = async () => {
    setBulkSelectedIds([]);
    setBulkManagerId('');
    setHierarchySearch('');
    setBulkModalVisible(true);
    if (allEmployeesLite.length === 0) {
      await fetchAllEmployeesLite();
    }
  };

  const toggleBulkEmp = (id: string) => {
    setBulkSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkAssign = async () => {
    const mgr = employees.find((e) => e.id === bulkManagerId);
    if (!mgr) {
      Alert.alert('Required', 'Please select a reporting manager');
      return;
    }
    if (bulkSelectedIds.length === 0) {
      Alert.alert('Required', 'Please select at least one employee');
      return;
    }
    const mgrLevel = String(mgr.hierarchy_level || mgr.designation || '').toUpperCase();
    const isTL = mgrLevel.includes('TEAM') || mgrLevel === 'TL';
    const isMgr = mgrLevel.includes('MANAGER') && !isTL;
    const isSM = mgrLevel.includes('SENIOR');
    const isBH = mgrLevel.includes('BRANCH');

    const assignments = bulkSelectedIds.map((id) => ({
      employee_id: id,
      hierarchy_level: 'TC',
      branch_head_id: isBH ? mgr.id : (mgr.branch_head_id || null),
      senior_manager_id: isSM ? mgr.id : isMgr || isTL ? (mgr.senior_manager_id || null) : (mgr.senior_manager_id || null),
      manager_id: isMgr ? mgr.id : isTL ? (mgr.manager_id || null) : null,
      team_leader_id: isTL ? mgr.id : null,
    }));

    try {
      setSavingBulk(true);
      await bulkAssignHierarchy(assignments);
      setBulkModalVisible(false);
      Alert.alert('Success', `Hierarchy assigned to ${assignments.length} employee(s)`);
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to assign hierarchy');
    } finally {
      setSavingBulk(false);
    }
  };

  const handleExportTree = async () => {
    try {
      const levelOf = (e: any) => String(e.hierarchy_level || e.designation || '').toUpperCase();
      const nameOf = (id: any) => employees.find((x) => x.id === id)?.full_name || '';
      const rows: string[] = ['Level,Role,Employee Name,Employee ID,Mobile Number,Reporting To'];
      const sorted = [...employees].sort((a, b) => {
        const order = ['BRANCH_HEAD', 'SENIOR_MANAGER', 'MANAGER', 'TEAM_LEADER', 'TC'];
        const la = order.findIndex((o) => levelOf(a).includes(o)) ;
        const lb = order.findIndex((o) => levelOf(b).includes(o));
        return (la === -1 ? 9 : la) - (lb === -1 ? 9 : lb);
      });
      sorted.forEach((e) => {
        const lvl = levelOf(e);
        const role = lvl.includes('BRANCH') ? 'Branch Head'
          : lvl.includes('SENIOR') ? 'Senior Manager'
          : lvl.includes('MANAGER') && !lvl.includes('SENIOR') ? 'Manager'
          : lvl.includes('TEAM') ? 'Team Leader' : 'TC';
        const levelNum = lvl.includes('BRANCH') ? 1 : lvl.includes('SENIOR') ? 2 : lvl.includes('MANAGER') ? 3 : lvl.includes('TEAM') ? 4 : 5;
        const reportTo = nameOf(e.branch_head_id) || nameOf(e.senior_manager_id) || nameOf(e.manager_id) || nameOf(e.team_leader_id) || 'Top Level';
        rows.push(`Level ${levelNum},${role},"${e.full_name || ''}","${e.employee_id || e.employee_code || ''}","${e.mobile_number || ''}","${reportTo}"`);
      });
      const csv = rows.join('\n');
      await exportCsvFile(
        `employee_hierarchy_tree_${new Date().toISOString().slice(0, 10)}.csv`,
        csv,
        'Export Employee Hierarchy Tree'
      );
    } catch (err: any) {
      Alert.alert('Error', 'Failed to export hierarchy tree');
    }
  };

  const handleSaveEmployeeEdit = async () => {
    if (!selectedEmployee) return;
    try {
      await updateEmployeeInfo(selectedEmployee.id, {
        ...editForm,
        offered_salary: Number(editForm.offered_salary) || 0,
      } as any);
      Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_employee_information_updated','Employee information updated'));
      setEditingEmployee(false);
      fetchEmployee360(selectedEmployee.id);
      loadData();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to update employee');
    }
  };

  // ── Manage Departments Handlers ──
  const openDeptModal = async (emp: any) => {
    setDeptModalEmp(emp);
    setDeptModalVisible(true);
    setLoadingDepts(true);
    try {
      const res = await fetchEmployeeDepartments(emp.id);
      if (res?.success) {
        setDeptBanksList(res.all_banks || []);
        setSelectedBankIds((res.assigned_banks || []).map((b: any) => b.bank_id));
      }
    } catch (err: any) {
      console.error('Failed to load employee department assignments:', err);
      Alert.alert('Error', err.message || 'Failed to load bank assignments');
    } finally {
      setLoadingDepts(false);
    }
  };

  const handleSaveDeptAssignments = async () => {
    if (!deptModalEmp) return;
    setSavingDepts(true);
    try {
      const res = await saveEmployeeDepartments(deptModalEmp.id, selectedBankIds);
      if (res?.success) {
        Alert.alert('Success', res.message || 'Department/Bank assignments updated successfully');
        setDeptModalVisible(false);
        fetchEmployee360(deptModalEmp.id);
        loadData();
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to update department assignments');
    } finally {
      setSavingDepts(false);
    }
  };

  // ── Manage Bonus Rules Handlers ──
  const openBonusModal = async (emp: any = null) => {
    setBonusModalEmp(emp);
    const targetEmpId = emp ? emp.id : (employees[0]?.id || '');
    setBonusForm({
      employee_id: targetEmpId,
      bank_id: '',
      start_date: new Date().toISOString().split('T')[0],
      end_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      target_count: '10',
      bonus_per_card: '500',
    });
    setBonusModalVisible(true);
    loadBonusRules();
    if (targetEmpId) {
      loadEmployeeAssignedBanks(targetEmpId);
    }
  };

  const loadEmployeeAssignedBanks = async (empId: string) => {
    if (!empId) return;
    try {
      const res = await fetchEmployeeDepartments(empId);
      if (res?.success) {
        const assigned = res.assigned_banks || [];
        setBonusEmployeeBanks(assigned);
        if (assigned.length > 0) {
          setBonusForm((prev) => ({ ...prev, bank_id: assigned[0].bank_id }));
        } else {
          setBonusForm((prev) => ({ ...prev, bank_id: '' }));
        }
      }
    } catch (err) {
      console.error('Failed to fetch assigned banks for bonus form:', err);
    }
  };

  const loadBonusRules = async () => {
    setLoadingRules(true);
    try {
      const res = await fetchBonusRules();
      if (res?.success) {
        setBonusRulesList(res.data || []);
      }
    } catch (err: any) {
      console.error('Failed to fetch bonus rules:', err);
    } finally {
      setLoadingRules(false);
    }
  };

  const handleSaveBonusRule = async () => {
    if (!bonusForm.employee_id || !bonusForm.bank_id || !bonusForm.start_date || !bonusForm.end_date) {
      Alert.alert(i18n.t('app_app_super_admin_employees.alert_required_fields','Required Fields'), i18n.t('app_app_super_admin_employees.alertmsg_please_fill_out_all_required_f','Please fill out all required fields'));
      return;
    }
    setSavingRule(true);
    try {
      const res = await createBonusRule(bonusForm);
      if (res?.success) {
        Alert.alert('Success', res.message || 'Bonus target rule assigned successfully!');
        loadBonusRules();
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to save bonus rule');
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteBonusRule = async (ruleId: string) => {
    Alert.alert(
      'Delete Bonus Rule',
      'Are you sure you want to delete this bonus target rule?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await deleteBonusRule(ruleId);
              if (res?.success) {
                loadBonusRules();
              }
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to delete bonus rule');
            }
          },
        },
      ]
    );
  };

  const handleDeleteEmployee = async (employeeId: string, employeeName: string) => {
    Alert.alert(
      'Delete Employee',
      `Are you sure you want to permanently delete ${employeeName}? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await deleteEmployee(employeeId);
              if (res?.success) {
                Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_employee_deleted_successfully','Employee deleted successfully'));
                loadData();
              }
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to delete employee');
            }
          },
        },
      ]
    );
  };

  // ── Send Credentials Handlers ──
  const getCredentialMessageTemplate = (emp: any, pass: string) => {
    return `Dear ${emp?.full_name || 'Employee'},\nYour login credentials for the GharKaPaisa Portal are:\nPortal: https://gharkapaisa.com/login\nUser/ID: ${emp?.employee_code || emp?.employee_id || emp?.id || 'EMP10001'}\nPassword: ${pass}\nPlease login and reset your password.`;
  };

  const handleSendWhatsAppCredentials = (emp: any, pass: string) => {
    const text = encodeURIComponent(getCredentialMessageTemplate(emp, pass));
    const phone = (emp?.mobile_number || '').replace(/[^0-9]/g, '');
    const url = `whatsapp://send?phone=${phone.startsWith('91') ? phone : '91' + phone}&text=${text}`;
    Linking.openURL(url).catch(() => {
      Linking.openURL(`https://api.whatsapp.com/send?phone=${phone}&text=${text}`).catch(() => {
        Alert.alert(i18n.t('app_app_super_admin_employees.alert_error','Error'), i18n.t('app_app_super_admin_employees.alertmsg_whatsapp_is_not_installed_on_t','WhatsApp is not installed on this device.'));
      });
    });
  };

  const handleSendSmsCredentials = (emp: any, pass: string) => {
    const text = encodeURIComponent(getCredentialMessageTemplate(emp, pass));
    const phone = emp?.mobile_number || '';
    Linking.openURL(`sms:${phone}?body=${text}`).catch(() => {
      Alert.alert(i18n.t('app_app_super_admin_employees.alert_error','Error'), i18n.t('app_app_super_admin_employees.alertmsg_unable_to_open_sms_application','Unable to open SMS application.'));
    });
  };

  // Filtered supervisor candidates by role
  const displayedEmployees = useMemo(() => {
    let list = employees;
    if (recordsView === 'recent') {
      list = [...list].sort((a, b) => {
        const dateA = new Date(a.updated_at || a.created_at || 0).getTime();
        const dateB = new Date(b.updated_at || b.created_at || 0).getTime();
        if (dateA !== dateB) return dateB - dateA;
        return (b.id || 0) - (a.id || 0);
      });
    } else {
      list = list.filter((e) => {
        const act = String(e.activation_status || '').toUpperCase();
        const ver = String(e.overall_verification_status || e.kyc_status || '').toUpperCase();
        return act === 'APPROVED' || ver === 'VERIFIED' || ver === 'APPROVED';
      });
    }
    return list;
  }, [employees, recordsView]);

  const totalEmployees = displayedEmployees.length;
  const effectiveEmpPageSize = empPageSize === 'ALL' ? Math.max(totalEmployees, 1) : empPageSize;
  const empTotalPages = Math.max(1, Math.ceil(totalEmployees / effectiveEmpPageSize));
  const empSafePage = Math.min(empPage, empTotalPages);
  const pagedEmployees = empPageSize === 'ALL'
    ? displayedEmployees
    : displayedEmployees.slice((empSafePage - 1) * effectiveEmpPageSize, empSafePage * effectiveEmpPageSize);

  const uniqueDepartments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department && String(e.department).trim()) {
        set.add(String(e.department).trim());
      }
    });
    return Array.from(set).sort();
  }, [employees]);

  const kycPendingCount = useMemo(() => employees.filter((e) => {
    const act = String(e.activation_status || '').toUpperCase();
    const ver = String(e.overall_verification_status || e.kyc_status || '').toUpperCase();
    return act !== 'APPROVED' && ver !== 'VERIFIED' && ver !== 'APPROVED';
  }).length, [employees]);

  const faceMissingCount = useMemo(() => employees.filter((e) =>
    !e.biometric_enrolled && !e.face_enrolled && e.face_verification_status !== 'VERIFIED'
  ).length, [employees]);

  const attendanceActiveCount = useMemo(() => employees.filter((e) => e.attendance_enabled !== false).length, [employees]);

  const activeEmployeesCount = useMemo(() => employees.filter((e) =>
    (e.employee_status || '').toLowerCase() === 'active' || (e.activation_status || '').toUpperCase() === 'APPROVED'
  ).length, [employees]);

  const hierarchyPool = useMemo(
    () => (allEmployeesLite.length > 0 ? allEmployeesLite : employees),
    [allEmployeesLite, employees]
  );

  const branchHeads = useMemo(() => hierarchyPool.filter((e) => {
    const role = (e.hierarchy_level || e.designation || '').toUpperCase();
    return role.includes('BRANCH') || role === 'BRANCH_HEAD';
  }), [hierarchyPool]);

  const seniorManagers = useMemo(() => hierarchyPool.filter((e) => {
    const role = (e.hierarchy_level || e.designation || '').toUpperCase();
    return role.includes('SENIOR') || role === 'SENIOR_MANAGER';
  }), [hierarchyPool]);

  const managers = useMemo(() => hierarchyPool.filter((e) => {
    const role = (e.hierarchy_level || e.designation || '').toUpperCase();
    return (role.includes('MANAGER') && !role.includes('SENIOR')) || role === 'MANAGER';
  }), [hierarchyPool]);

  const teamLeaders = useMemo(() => hierarchyPool.filter((e) => {
    const role = (e.hierarchy_level || e.designation || '').toUpperCase();
    return role.includes('TEAM') || role === 'TEAM_LEADER' || role === 'TL';
  }), [hierarchyPool]);

  const telecallers = useMemo(() => hierarchyPool.filter((e) => {
    const role = (e.hierarchy_level || e.designation || '').toUpperCase();
    return role === 'TC' || role.includes('TELECALLER') || role.includes('STAFF');
  }), [hierarchyPool]);

  const designations = ['ALL', 'Branch Head', 'Senior Manager', 'Manager', 'Team Leader', 'TC'];

  const getHierarchyBadge = (emp: any) => {
    const levelKey = (emp.hierarchy_level || '').toUpperCase();
    const desgUpper = (emp.designation || '').toUpperCase();
    let config = HIERARCHY_LEVELS.find((h) => h.key === levelKey);
    if (!config) {
      if (desgUpper.includes('BRANCH')) config = HIERARCHY_LEVELS[0];
      else if (desgUpper.includes('SENIOR')) config = HIERARCHY_LEVELS[1];
      else if (desgUpper.includes('MANAGER')) config = HIERARCHY_LEVELS[2];
      else if (desgUpper.includes('TEAM') || desgUpper === 'TL') config = HIERARCHY_LEVELS[3];
      else config = HIERARCHY_LEVELS[4];
    }
    return config;
  };

  const getSupervisorLabel = (emp: any) => {
    if (emp.team_leader_name) return `Reports to TL: ${emp.team_leader_name}`;
    if (emp.manager_name) return `Reports to Manager: ${emp.manager_name}`;
    if (emp.senior_manager_name) return `Reports to Sr Mgr: ${emp.senior_manager_name}`;
    if (emp.branch_head_name) return `Reports to Branch Head: ${emp.branch_head_name}`;
    const badge = getHierarchyBadge(emp);
    if (badge.key === 'BRANCH_HEAD') return 'Direct Executive Lead';
    return 'No Supervisor Assigned';
  };

  const renderDrawerContent = () => {
    if (loading360) {
      return (
        <View style={styles.drawerCentered}>
          <ActivityIndicator size="large" color={TEAL} />
          <Text style={styles.drawerLoadingText}>{i18n.t('employees.loading_employee_details','Loading employee details...')} </Text>
        </View>
      );
    }

    const emp = employee360Data?.employee || selectedEmployee;
    const kyc = employee360Data?.kyc || {};

    switch (drawerTab) {
      case 'overview':
        return (
          <ScrollView style={styles.drawerScroll}>
            <View style={styles.drawerSection}>
              <View style={styles.drawerSectionHeader}>
                <Text style={styles.drawerSectionTitle}>{i18n.t('employees.employee_information','Employee Information')} </Text>
                <View style={styles.drawerHeaderActions}>
                  <TouchableOpacity style={styles.actionsBtn}>
                    <Icon name="ellipsis-h" size={16} color={colors.text} />
                    <Text style={styles.actionsBtnText}>{i18n.t('employees.actions','Actions')} </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => {
                    fillEditForm(emp);
                    setEditingEmployee(true);
                  }}>
                    <Icon name="edit-2" size={16} color={TEAL} />
                  </TouchableOpacity>
                </View>
              </View>

              {!editingEmployee ? (
                <>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.full_name','Full Name')} </Text>
                    <Text style={styles.drawerValue}>{emp?.full_name || 'N/A'}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.date_of_joining','Date of Joining')} </Text>
                    <Text style={styles.drawerValue}>{emp?.joining_date || emp?.date_of_joining || (emp?.created_at ? new Date(emp.created_at).toLocaleDateString() : 'N/A')}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.employee_code','Employee Code')} </Text>
                    <Text style={styles.drawerValue}>{emp?.employee_code || emp?.employee_id || emp?.emp_code || emp?.code || (emp?.id ? String(emp.id).slice(0, 8) : 'N/A')}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.account_status','Account Status')} </Text>
                    <View style={[styles.statusBadge, { backgroundColor: emp?.activation_status === 'APPROVED' ? colors.successSoft : colors.warningSoft }]}>
                      <Text style={[styles.statusBadgeText, { color: emp?.activation_status === 'APPROVED' ? colors.primary : '#92400E' }]}>
                        {emp?.activation_status === 'APPROVED' ? '✓ Active' : '● Pending'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.mobile_number','Mobile Number')} </Text>
                    <Text style={styles.drawerValue}>{emp?.mobile_number || 'N/A'}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.reporting_manager','Reporting Manager')} </Text>
                    <Text style={styles.drawerValue}>{emp?.manager_name || emp?.reporting_manager || emp?.team_leader_name || 'N/A'}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.email_address','Email Address')} </Text>
                    <Text style={styles.drawerValue}>{emp?.email_id || emp?.email || 'N/A'}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.team','Team')} </Text>
                    <Text style={styles.drawerValue}>{emp?.team_name || emp?.team || (emp?.team_leader_name ? `${emp.team_leader_name}'s Team` : 'N/A')}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.designation','Designation')} </Text>
                    <Text style={styles.drawerValue}>{emp?.designation || emp?.role || 'N/A'}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.attendance_access','Attendance Access')} </Text>
                    <View style={[styles.statusBadge, { backgroundColor: (emp?.attendance_access === false || emp?.attendance_enabled === false) ? colors.errorSoft : colors.successSoft }]}>
                      <Text style={[styles.statusBadgeText, { color: (emp?.attendance_access === false || emp?.attendance_enabled === false) ? '#991B1B' : colors.primary }]}>
                        {(emp?.attendance_access === false || emp?.attendance_enabled === false) ? '✕ Disabled' : '✓ Enabled'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.department','Department')} </Text>
                    <Text style={styles.drawerValue}>{emp?.department || 'N/A'}</Text>
                  </View>
                  <View style={styles.drawerInfoRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.bank_access','Bank Access')} </Text>
                    <Text style={styles.drawerValue}>{emp?.active_links_count !== undefined ? `${emp.active_links_count} Products Assigned` : (emp?.bank_count !== undefined ? `${emp.bank_count} Banks Assigned` : 'N/A')}</Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.full_name','Full Name *')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.full_name}
                      onChangeText={(t) => setEditForm({ ...editForm, full_name: t })}
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.mobile_number','Mobile Number *')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.mobile_number}
                      onChangeText={(t) => setEditForm({ ...editForm, mobile_number: t })}
                      keyboardType="phone-pad"
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.email_address','Email Address *')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.email_id}
                      onChangeText={(t) => setEditForm({ ...editForm, email_id: t })}
                      keyboardType="email-address"
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.designation','Designation *')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.designation}
                      onChangeText={(t) => setEditForm({ ...editForm, designation: t })}
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.department','Department')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.department}
                      onChangeText={(t) => setEditForm({ ...editForm, department: t })}
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.offered_salary_month','Offered Salary (₹/month)')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.offered_salary}
                      onChangeText={(t) => setEditForm({ ...editForm, offered_salary: t })}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.work_location','Work Location')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.work_location}
                      onChangeText={(t) => setEditForm({ ...editForm, work_location: t })}
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.employment_type','Employment Type')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.employment_type}
                      onChangeText={(t) => setEditForm({ ...editForm, employment_type: t })}
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.gender','Gender')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.gender}
                      onChangeText={(t) => setEditForm({ ...editForm, gender: t })}
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.date_of_birth','Date of Birth')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.date_of_birth}
                      onChangeText={(t) => setEditForm({ ...editForm, date_of_birth: t })}
                      placeholder="YYYY-MM-DD"
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.whatsapp_number','WhatsApp Number')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.whatsapp_number}
                      onChangeText={(t) => setEditForm({ ...editForm, whatsapp_number: t })}
                      keyboardType="phone-pad"
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.emergency_contact_name','Emergency Contact Name')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.emergency_contact_name}
                      onChangeText={(t) => setEditForm({ ...editForm, emergency_contact_name: t })}
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.emergency_contact_number','Emergency Contact Number')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.emergency_contact_number}
                      onChangeText={(t) => setEditForm({ ...editForm, emergency_contact_number: t })}
                      keyboardType="phone-pad"
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.manager_name','Manager Name')} </Text>
                    <TextInput
                      style={styles.editInput}
                      value={editForm.manager_name}
                      onChangeText={(t) => setEditForm({ ...editForm, manager_name: t })}
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.current_address','Current Address')} </Text>
                    <TextInput
                      style={[styles.editInput, { minHeight: 60 }]}
                      value={editForm.current_address}
                      onChangeText={(t) => setEditForm({ ...editForm, current_address: t })}
                      multiline
                    />
                  </View>
                  <View style={styles.editRow}>
                    <Text style={styles.drawerLabel}>{i18n.t('employees.permanent_address','Permanent Address')} </Text>
                    <TextInput
                      style={[styles.editInput, { minHeight: 60 }]}
                      value={editForm.permanent_address}
                      onChangeText={(t) => setEditForm({ ...editForm, permanent_address: t })}
                      multiline
                    />
                  </View>
                  <View style={styles.editActions}>
                    <TouchableOpacity style={styles.editCancelBtn} onPress={() => setEditingEmployee(false)}>
                      <Text style={styles.editCancelText}>{i18n.t('employees.cancel','Cancel')} </Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.editSaveBtn} onPress={handleSaveEmployeeEdit}>
                      <Text style={styles.editSaveText}>{i18n.t('employees.save_changes','Save Changes')} </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>

            {/* Status Summary Cards */}
            <View style={styles.statusCardsGrid}>
              <View style={styles.statusCard}>
                <Text style={styles.statusCardLabel}>{i18n.t('employees.kyc_status','KYC Status')} </Text>
                <View style={styles.statusCardValueRow}>
                  <View style={[styles.statusCardIcon, { backgroundColor: colors.success }]}>
                    <Icon name="check" size={12} color="#FFFFFF" />
                  </View>
                  <Text style={[styles.statusCardValue, { color: colors.primary }]}>{i18n.t('employees.completed','Completed')} </Text>
                </View>
                <Text style={styles.statusCardSub}>{i18n.t('employees.all_documents_verified','All documents verified')} </Text>
              </View>

              <View style={styles.statusCard}>
                <Text style={styles.statusCardLabel}>{i18n.t('employees.face_verification','Face Verification')} </Text>
                <View style={styles.statusCardValueRow}>
                  <View style={[styles.statusCardIcon, { backgroundColor: '#F59E0B' }]}>
                    <Icon name="exclamation-circle" size={12} color="#FFFFFF" />
                  </View>
                  <Text style={[styles.statusCardValue, { color: '#D97706' }]}>{i18n.t('employees.pending','Pending')} </Text>
                </View>
                <Text style={styles.statusCardSub}>{i18n.t('employees.biometric_reference_not_captured','Biometric reference not captured')} </Text>
              </View>

              <View style={styles.statusCard}>
                <Text style={styles.statusCardLabel}>{i18n.t('employees.attendance','Attendance')} </Text>
                <View style={styles.statusCardValueRow}>
                  <View style={[styles.statusCardIcon, { backgroundColor: colors.success }]}>
                    <Icon name="check" size={12} color="#FFFFFF" />
                  </View>
                  <Text style={[styles.statusCardValue, { color: colors.primary }]}>{i18n.t('employees.enabled','Enabled')} </Text>
                </View>
                <Text style={styles.statusCardSub}>{i18n.t('employees.can_mark_attendance','Can mark attendance')} </Text>
              </View>

              <View style={styles.statusCard}>
                <Text style={styles.statusCardLabel}>{i18n.t('employees.team_assignment','Team Assignment')} </Text>
                <View style={styles.statusCardValueRow}>
                  <View style={[styles.statusCardIcon, { backgroundColor: colors.primary }]}>
                    <Icon name="users" size={12} color="#FFFFFF" />
                  </View>
                  <Text style={[styles.statusCardValue, { color: colors.primary }]}>{i18n.t('employees.assigned','Assigned')} </Text>
                </View>
                <Text style={styles.statusCardSub}>{emp?.team_name || 'Team Alpha'}</Text>
              </View>
            </View>

            {/* Additional Fields (Mobile additions) */}
            <View style={styles.drawerSection}>
              <Text style={styles.drawerSectionTitle}>{i18n.t('employees.additional_information','Additional Information')} </Text>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.salary','Salary')} </Text>
                <Text style={styles.drawerValue}>₹{(emp?.offered_salary || 0).toLocaleString('en-IN')}</Text>
              </View>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.work_anniversary','Work Anniversary')} </Text>
                <Text style={styles.drawerValue}>{emp?.joining_date ? `${Math.floor((new Date().getTime() - new Date(emp.joining_date).getTime()) / (1000 * 60 * 60 * 24 * 365))} years` : 'N/A'}</Text>
              </View>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.performance_target','Performance Target')} </Text>
                <Text style={styles.drawerValue}>{emp?.performance_target || '₹0'}</Text>
              </View>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.incentive_earned','Incentive Earned')} </Text>
                <Text style={[styles.drawerValue, { color: colors.success }]}>{emp?.incentive_earned ? `₹${emp.incentive_earned.toLocaleString('en-IN')}` : '₹0'}</Text>
              </View>
            </View>

            {/* Hierarchy Information */}
            <View style={styles.drawerSection}>
              <Text style={styles.drawerSectionTitle}>{i18n.t('employees.hierarchy_information','Hierarchy Information')} </Text>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.level','Level')} </Text>
                <Text style={styles.drawerValue}>{emp?.hierarchy_level || 'Not Assigned'}</Text>
              </View>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.branch_head','Branch Head')} </Text>
                <Text style={styles.drawerValue}>{emp?.branch_head_name || 'N/A'}</Text>
              </View>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.senior_manager','Senior Manager')} </Text>
                <Text style={styles.drawerValue}>{emp?.senior_manager_name || 'N/A'}</Text>
              </View>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.manager','Manager')} </Text>
                <Text style={styles.drawerValue}>{emp?.manager_name || 'N/A'}</Text>
              </View>
              <View style={styles.drawerInfoRow}>
                <Text style={styles.drawerLabel}>{i18n.t('employees.team_leader','Team Leader')} </Text>
                <Text style={styles.drawerValue}>{emp?.team_leader_name || 'N/A'}</Text>
              </View>
            </View>

            {/* Recent Activity */}
            <View style={styles.drawerSection}>
              <View style={styles.drawerSectionHeader}>
                <Text style={styles.drawerSectionTitle}>{i18n.t('employees.recent_activity','Recent Activity')} </Text>
                <TouchableOpacity style={styles.viewAllBtn}>
                  <Text style={styles.viewAllText}>{i18n.t('employees.view_all','View All')} </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.activityTimeline}>
                <View style={styles.activityItem}>
                  <View style={[styles.activityIcon, { backgroundColor: colors.successSoft }]}>
                    <Icon name="check" size={12} color={colors.primary} />
                  </View>
                  <View style={styles.activityContent}>
                    <Text style={styles.activityTitle}>{i18n.t('employees.employee_account_activated','Employee account activated')} </Text>
                    <Text style={styles.activitySubtitle}>{i18n.t('employees.by_super_admin','by Super Admin')} </Text>
                  </View>
                  <View style={styles.activityTime}>
                    <Text style={styles.activityDate}>{i18n.t('employees.oct_2_2026','Oct 2, 2026')} </Text>
                    <Text style={styles.activityTimeText}>{i18n.t('employees.10_30_am','10:30 AM')} </Text>
                  </View>
                </View>
                <View style={styles.activityItem}>
                  <View style={[styles.activityIcon, { backgroundColor: '#E8F5F0' }]}>
                    <Icon name="file-text" size={12} color={colors.primary} />
                  </View>
                  <View style={styles.activityContent}>
                    <Text style={styles.activityTitle}>{i18n.t('employees.kyc_documents_submitted','KYC documents submitted')} </Text>
                    <Text style={styles.activitySubtitle}>{i18n.t('employees.by_employee','by Employee')} </Text>
                  </View>
                  <View style={styles.activityTime}>
                    <Text style={styles.activityDate}>{i18n.t('employees.oct_1_2026','Oct 1, 2026')} </Text>
                    <Text style={styles.activityTimeText}>{i18n.t('employees.04_15_pm','04:15 PM')} </Text>
                  </View>
                </View>
                <View style={styles.activityItem}>
                  <View style={[styles.activityIcon, { backgroundColor: '#E8F5F0' }]}>
                    <Icon name="user" size={12} color={colors.primary} />
                  </View>
                  <View style={styles.activityContent}>
                    <Text style={styles.activityTitle}>{i18n.t('employees.employee_created','Employee created')} </Text>
                    <Text style={styles.activitySubtitle}>{i18n.t('employees.by_super_admin','by Super Admin')} </Text>
                  </View>
                  <View style={styles.activityTime}>
                    <Text style={styles.activityDate}>{i18n.t('employees.sep_28_2026','Sep 28, 2026')} </Text>
                    <Text style={styles.activityTimeText}>{i18n.t('employees.11_20_am','11:20 AM')} </Text>
                  </View>
                </View>
              </View>
            </View>
          </ScrollView>
        );

      case 'kyc':
        return (
          <ScrollView style={styles.drawerScroll}>
            {/* KYC Approval Status Banner */}
            <View style={[styles.kycBanner, { 
              backgroundColor: emp?.activation_status === 'APPROVED' ? colors.successSoft : colors.warningSoft,
              borderColor: emp?.activation_status === 'APPROVED' ? '#A7F3D0' : '#FDE68A'
            }]}>
              <Text style={[styles.kycBannerText, { 
                color: emp?.activation_status === 'APPROVED' ? colors.primary : '#92400E'
              }]}>
                KYC Approval Status: {emp?.activation_status === 'APPROVED' ? '✓ VERIFIED & APPROVED' : '⏳ PENDING SUPER ADMIN APPROVAL'}
              </Text>
              {emp?.activation_status !== 'APPROVED' && (
                <TouchableOpacity 
                  style={styles.approveKycBtn}
                  onPress={async () => {
                    try {
                      await verifyEmployeeKYC(emp.id, 'VERIFIED');
                      Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_kyc_approved_and_account_activ','KYC approved and account activated'));
                      fetchEmployee360(emp.id);
                    } catch (err: any) {
                      Alert.alert('Error', err.message || 'Failed to approve KYC');
                    }
                  }}
                >
                  <Text style={styles.approveKycText}>{i18n.t('employees.approve_kyc_activate_account_now','✓ Approve KYC & Activate Account Now')} </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* 360° Identity Form Fields */}
            <View style={styles.identitySection}>
              <Text style={styles.identitySectionTitle}>{i18n.t('employees.360_profile_identity_details','360° Profile & Identity Details')} </Text>
              
              <View style={styles.identityForm}>
                <View style={styles.identityRow}>
                  <Text style={styles.identityLabel}>{i18n.t('employees.aadhaar_number','Aadhaar Number')} </Text>
                  <TextInput
                    style={styles.identityInput}
                    value={identityFields.aadhaar_number}
                    onChangeText={(t) => setIdentityFields({ ...identityFields, aadhaar_number: t })}
                    placeholder={i18n.t('employees.enter_aadhaar_number','Enter Aadhaar number')}
                  />
                </View>

                <View style={styles.identityRow}>
                  <Text style={styles.identityLabel}>{i18n.t('employees.pan_number','PAN Number')} </Text>
                  <TextInput
                    style={styles.identityInput}
                    value={identityFields.pan_number}
                    onChangeText={(t) => setIdentityFields({ ...identityFields, pan_number: t })}
                    placeholder={i18n.t('employees.enter_pan_number','Enter PAN number')}
                  />
                </View>

                <View style={styles.identityRow}>
                  <Text style={styles.identityLabel}>{i18n.t('employees.bank_account_no','Bank Account No.')} </Text>
                  <TextInput
                    style={styles.identityInput}
                    value={identityFields.bank_account}
                    onChangeText={(t) => setIdentityFields({ ...identityFields, bank_account: t })}
                    placeholder={i18n.t('employees.enter_bank_account_number','Enter bank account number')}
                  />
                </View>

                <View style={styles.identityRow}>
                  <Text style={styles.identityLabel}>{i18n.t('employees.ifsc_code','IFSC Code')} </Text>
                  <TextInput
                    style={styles.identityInput}
                    value={identityFields.ifsc_code}
                    onChangeText={(t) => setIdentityFields({ ...identityFields, ifsc_code: t })}
                    placeholder={i18n.t('employees.enter_ifsc_code','Enter IFSC code')}
                  />
                </View>

                <View style={styles.identityRowFull}>
                  <Text style={styles.identityLabel}>{i18n.t('employees.verification_notes_inspection_remarks','Verification Notes / Inspection Remarks')} </Text>
                  <TextInput
                    style={[styles.identityInput, styles.identityTextarea]}
                    value={identityFields.admin_remarks}
                    onChangeText={(t) => setIdentityFields({ ...identityFields, admin_remarks: t })}
                    placeholder={i18n.t('employees.add_kyc_notes_or_verification_remarks','Add KYC notes or verification remarks...')}
                    multiline
                    numberOfLines={3}
                  />
                </View>

                <TouchableOpacity 
                  style={styles.saveIdentityBtn}
                  onPress={async () => {
                    try {
                      setSavingIdentity(true);
                      await updateEmployeeIdentityDetails(emp.id, identityFields);
                      Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_identity_details_updated_succe','Identity details updated successfully!'));
                      fetchEmployee360(emp.id);
                    } catch (err: any) {
                      Alert.alert('Error', err.message || 'Failed to update identity details');
                    } finally {
                      setSavingIdentity(false);
                    }
                  }}
                  disabled={savingIdentity}
                >
                  {savingIdentity ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.saveIdentityText}>{i18n.t('employees.save_identity_details','💾 Save Identity Details')} </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {/* 360° Document Inspection */}
            <View style={styles.docInspectionSection}>
              <View style={styles.docInspectionHeader}>
                <Text style={styles.docInspectionTitle}>{i18n.t('employees.required_documents_inspection','Required Documents Inspection')} </Text>
                <View style={styles.docCountBadge}>
                  <Text style={styles.docCountText}>{i18n.t('employees.5_required_files','5 Required Files')} </Text>
                </View>
              </View>
              
              {[
                { key: 'aadhaar', label: 'Aadhaar Card (Front & Back)', icon: 'id-card' },
                { key: 'pan', label: 'PAN Card', icon: 'file-text' },
                { key: 'bank', label: 'Bank Passbook / Cheque', icon: 'university' },
                { key: 'photo', label: 'Profile Photograph', icon: 'user' },
                { key: 'offer_letter', label: 'Signed Offer Letter', icon: 'briefcase' },
              ].map((doc) => {
                const status = docStatuses[doc.key] || { status: 'not_uploaded', reason: '', url: null };
                const statusColor = status.status === 'verified' ? colors.success : 
                                   status.status === 'rejected' ? '#EF4444' : 
                                   status.status === 'submitted' ? '#F59E0B' : '#9CA3AF';
                const isRejectingThis = rejectingDoc === doc.key;
                
                return (
                  <View key={doc.key} style={styles.docCard}>
                    <View style={styles.docHeader}>
                      <View style={styles.docTitleRow}>
                        <Icon name={doc.icon as any} size={18} color={TEAL} />
                        <Text style={styles.docLabel}>{doc.label}</Text>
                      </View>
                      <View style={[styles.docStatusBadge, { 
                        backgroundColor: status.status === 'verified' ? colors.successSoft : 
                                       status.status === 'rejected' ? colors.errorSoft : 
                                       status.status === 'submitted' ? colors.warningSoft : '#F3F4F6',
                        borderColor: status.status === 'verified' ? '#A7F3D0' : 
                                     status.status === 'rejected' ? '#FCA5A5' : 
                                     status.status === 'submitted' ? '#FDE68A' : '#E5E7EB'
                      }]}>
                        <Text style={[styles.docStatusText, { 
                          color: status.status === 'verified' ? colors.primary : 
                               status.status === 'rejected' ? '#991B1B' : 
                               status.status === 'submitted' ? '#92400E' : '#6B7280'
                        }]}>
                          {status.status === 'verified' ? 'Verified ✓' : 
                           status.status === 'rejected' ? 'Rejected ❌' : 
                           status.status === 'submitted' ? 'Submitted ⏳' : 'Not Uploaded ⚠️'}
                        </Text>
                      </View>
                    </View>
                    
                    {status.reason && (
                      <Text style={styles.docReason}>⚠️ Rejection Reason: {status.reason}</Text>
                    )}
                    
                    <View style={styles.docActions}>
                      {status.url && (
                        <TouchableOpacity 
                          style={styles.viewDocBtn}
                          onPress={() => setViewingDocModal({ key: doc.key, label: doc.label, url: status.url })}
                        >
                          <Icon name="eye" size={14} color={colors.primary} />
                          <Text style={styles.viewDocText}>{i18n.t('employees.view','View')} </Text>
                        </TouchableOpacity>
                      )}
                      
                      {status.status === 'submitted' && (
                        <>
                          <TouchableOpacity 
                            style={styles.approveDocBtn}
                            onPress={() => handleApproveDoc(doc.key)}
                          >
                            <Text style={styles.approveDocText}>{i18n.t('employees.approve','✓ Approve')} </Text>
                          </TouchableOpacity>
                          <TouchableOpacity 
                            style={styles.rejectDocBtn}
                            onPress={() => {
                              if (isRejectingThis) {
                                setRejectingDoc(null);
                              } else {
                                setRejectingDoc(doc.key);
                                setRejectReason('');
                              }
                            }}
                          >
                            <Text style={styles.rejectDocText}>{i18n.t('employees.reject','✕ Reject')} </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.deleteDocBtn}
                            onPress={() => handleDeleteDoc(doc.key, doc.label)}
                          >
                            <Text style={styles.deleteDocText}>{i18n.t('employees.delete','Delete')} </Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                    
                    {isRejectingThis && (
                      <View style={styles.rejectSection}>
                        <Text style={styles.rejectSectionTitle}>Specify Rejection Reason for {doc.label}:</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.presetReasonsScroll}>
                          {['Blurry Image', 'Document Expired', 'Name Mismatch', 'Signature Missing', 'File Unreadable'].map((preset) => (
                            <TouchableOpacity
                              key={preset}
                              style={styles.presetReasonBtn}
                              onPress={() => setRejectReason(preset)}
                            >
                              <Text style={styles.presetReasonText}>{preset}</Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                        <View style={styles.rejectInputRow}>
                          <TextInput
                            style={styles.rejectInput}
                            placeholder={i18n.t('employees.enter_custom_rejection_reason','Enter custom rejection reason...')}
                            value={rejectReason}
                            onChangeText={setRejectReason}
                          />
                          <TouchableOpacity 
                            style={styles.rejectConfirmBtn}
                            onPress={() => {
                              if (!rejectReason.trim()) {
                                Alert.alert(i18n.t('app_app_super_admin_employees.alert_required','Required'), i18n.t('app_app_super_admin_employees.alertmsg_please_select_or_enter_a_rejec','Please select or enter a rejection reason'));
                                return;
                              }
                              handleRejectDoc(doc.key);
                            }}
                          >
                            <Text style={styles.rejectConfirmText}>{i18n.t('employees.confirm','Confirm')} </Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          </ScrollView>
        );

      case 'biometric':
        return (
          <ScrollView style={styles.drawerScroll}>
            <Text style={styles.drawerSectionTitle}>{i18n.t('employees.face_biometric_verification','Face Biometric Verification')} </Text>

            {emp?.face_enrolled || emp?.face_verification_status === 'VERIFIED' ? (
              /* Enrolled & Verified Callout Box */
              <View style={[styles.biometricCallout, { backgroundColor: '#F0FDF4', borderColor: '#86EFAC' }]}>
                <View style={styles.biometricCalloutHeader}>
                  <View style={[styles.biometricCalloutIcon, { backgroundColor: colors.success }]}>
                    <Icon name="check" size={18} color="#FFFFFF" />
                  </View>
                  <View style={styles.biometricCalloutContent}>
                    <Text style={[styles.biometricCalloutTitle, { color: colors.primary }]}>
                      Attendance Biometric Reference Enrolled & Locked
                    </Text>
                    <Text style={[styles.biometricCalloutSub, { color: colors.primary }]}>
                      Biometric Version: V1 | Enrolled Date: {emp?.activated_at ? new Date(emp.activated_at).toLocaleDateString() : 'Active'} | Status: <Text style={{ color: colors.primary }}>{i18n.t('employees.active','ACTIVE ✓')} </Text>
                    </Text>
                    <Text style={[styles.biometricCalloutNote, { color: colors.primary }]}>
                      Your biometric reference is locked. Employees cannot replace it. Re-enrollment requires Super Admin authorization.
                    </Text>
                  </View>
                </View>
                <TouchableOpacity 
                  style={styles.reenrollBtn}
                  onPress={() => setReEnrollModalVisible(true)}
                >
                  <Icon name="lock" size={16} color="#FFFFFF" />
                  <Text style={styles.reenrollText}>{i18n.t('employees.re_enroll_manage_biometric_reference','🔒 Re-Enroll / Manage Biometric Reference')} </Text>
                </TouchableOpacity>
              </View>
            ) : (
              /* Face Pending Callout Box */
              <View style={[styles.biometricCallout, { backgroundColor: '#FFF8F0', borderColor: '#FED7AA' }]}>
                <View style={styles.biometricCalloutHeader}>
                  <View style={[styles.biometricCalloutIcon, { backgroundColor: '#F59E0B' }]}>
                    <Icon name="exclamation-circle" size={18} color="#FFFFFF" />
                  </View>
                  <View style={styles.biometricCalloutContent}>
                    <Text style={[styles.biometricCalloutTitle, { color: '#C2410C' }]}>{i18n.t('employees.face_verification_pending','Face Verification Pending')} </Text>
                    <Text style={[styles.biometricCalloutSub, { color: '#9A3412' }]}>
                      No authoritative face biometric reference captured yet.
                    </Text>
                  </View>
                </View>
                <View style={styles.biometricPendingActions}>
                  <TouchableOpacity 
                    style={styles.sendReminderBtn}
                    onPress={async () => {
                      try {
                        await sendReminder(emp.id);
                        Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_reminder_sent_successfully','Reminder sent successfully'));
                      } catch (err: any) {
                        Alert.alert('Error', err.message || 'Failed to send reminder');
                      }
                    }}
                  >
                    <Icon name="bell" size={16} color="#FFFFFF" />
                    <Text style={styles.sendReminderText}>{i18n.t('employees.send_reminder','🔔 Send Reminder')} </Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[styles.sendReminderBtn, { backgroundColor: TEAL }]}
                    onPress={() => setReEnrollModalVisible(true)}
                  >
                    <Icon name="camera" size={16} color="#FFFFFF" />
                    <Text style={styles.sendReminderText}>{i18n.t('employees.capture_upload_face','Capture / Upload Face')} </Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={styles.completeVerificationBtn}
                    onPress={() => {
                      Alert.alert(
                        'Complete Face Verification',
                        `Mark face verification as completed for ${emp?.full_name}?`,
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Approve & Verify',
                            onPress: async () => {
                              try {
                                await verifyEmployeeKYC(emp.id, 'VERIFIED');
                                Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_face_verification_completed_su','Face verification completed successfully'));
                                fetchEmployee360(emp.id);
                              } catch (err: any) {
                                Alert.alert('Error', err.message || 'Failed to complete verification');
                              }
                            }
                          }
                        ]
                      );
                    }}
                  >
                    <Text style={styles.completeVerificationText}>{i18n.t('employees.complete_verification','Complete Verification')} </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Side by Side Reference Grid */}
            <View style={styles.faceRefGrid}>
              {/* Captured Face Photo */}
              <View style={styles.faceRefCard}>
                <Text style={styles.faceRefCardTitle}>{i18n.t('employees.captured_profile_image','Captured Profile Image')} </Text>
                <View style={styles.faceImageContainer}>
                  {emp?.profile_photo_url ? (
                    <Image source={{ uri: emp.profile_photo_url }} style={styles.faceImgPreview} resizeMode="cover" />
                  ) : (
                    <View style={styles.faceImagePlaceholder}>
                      <Icon name="user" size={36} color="#64748B" />
                      <Text style={styles.faceImageText}>{i18n.t('employees.captured_face_image','Captured Face Image')} </Text>
                    </View>
                  )}
                </View>
              </View>

              {/* Employee Face Reference Box */}
              <View style={styles.faceRefCard}>
                <Text style={styles.faceRefCardTitle}>{i18n.t('employees.biometric_reference_template','Biometric Reference Template')} </Text>
                <View style={[styles.faceImageContainer, { 
                  borderColor: emp?.face_enrolled ? '#86EFAC' : colors.inputBorder,
                  backgroundColor: emp?.face_enrolled ? '#F0FDF4' : colors.bgTertiary
                }]}>
                  {emp?.face_enrolled ? (
                    emp?.face_reference_url ? (
                      <Image source={{ uri: emp.face_reference_url }} style={styles.faceImgPreview} resizeMode="cover" />
                    ) : (
                      <View style={styles.faceEnrolledBox}>
                        <Icon name="check-circle" size={28} color={colors.primary} />
                        <Text style={styles.faceEnrolledTitle}>{i18n.t('employees.face_reference_enrolled','Face Reference Enrolled')} </Text>
                        <Text style={styles.faceEnrolledSub}>{i18n.t('employees.biometric_active_and_locked_for_attendance','Biometric active and locked for attendance.')} </Text>
                      </View>
                    )
                  ) : (
                    <View style={styles.faceImagePlaceholder}>
                      <View style={[styles.faceRefIcon, { borderColor: colors.textLight }]}>
                        <Text style={{ fontSize: 24, color: colors.textMid }}>🔲</Text>
                      </View>
                      <Text style={[styles.faceImageText, { color: colors.textMid }]}>
                        No face biometric reference available yet.
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </View>

            {/* Bottom Info Banner Callout */}
            <View style={styles.infoBanner}>
              <Icon name="info" size={16} color={colors.primary} />
              <Text style={styles.infoBannerText}>
                This photo will be used to create the biometric reference for attendance face matching. It is separate from the profile photo.
              </Text>
            </View>
          </ScrollView>
        );

      case 'team':
        return (
          <ScrollView style={styles.drawerScroll}>
            {/* Department & Bank Access Card */}
            <View style={styles.accessCard}>
              <View>
                <Text style={styles.accessCardLabel}>{i18n.t('employees.department_bank_access','Department & Bank Access')} </Text>
                <Text style={styles.accessCardValue}>{emp?.department || 'Sales & Support'}</Text>
              </View>
              <TouchableOpacity style={styles.manageBtn} onPress={() => openDeptModal(emp)}>
                <Text style={styles.manageBtnText}>{i18n.t('employees.manage_depts','Manage Depts')} </Text>
              </TouchableOpacity>
            </View>

            {/* Reporting Hierarchy Card */}
            <View style={styles.accessCard}>
              <View>
                <Text style={styles.accessCardLabel}>{i18n.t('employees.reporting_hierarchy','Reporting Hierarchy')} </Text>
                <Text style={styles.accessCardValue}>Manager: <Text style={{ fontWeight: '800' }}>{emp?.manager_name || 'Direct Super Admin'}</Text></Text>
                <Text style={styles.accessCardValue}>Designation: <Text style={{ fontWeight: '800' }}>{emp?.designation || 'Telecaller'}</Text></Text>
              </View>
              <TouchableOpacity 
                style={styles.manageBtn}
                onPress={() => openHierarchyModal(emp)}
              >
                <Text style={styles.manageBtnText}>{i18n.t('employees.assign_team','Assign Team')} </Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        );

      case 'attendance':
        return (
          <ScrollView style={styles.drawerScroll}>
            {/* Attendance Access & Biometric Status Card */}
            <View style={styles.attendanceAccessCard}>
              <View>
                <Text style={styles.attendanceAccessLabel}>{i18n.t('employees.attendance_access_biometric_status','Attendance Access & Biometric Status')} </Text>
                <Text style={[styles.attendanceAccessValue, { 
                  color: (emp?.face_verification_status === 'VERIFIED' || emp?.biometric_enrolled) ? colors.primary : '#DC2626'
                }]}>
                  {(emp?.face_verification_status === 'VERIFIED' || emp?.biometric_enrolled) ? '✓ ENABLED (Face Registered)' : '🔒 RESTRICTED (Face Reference Missing)'}
                </Text>
              </View>
              <TouchableOpacity style={styles.biometricSettingsBtn} onPress={() => setDrawerTab('biometric')}>
                <Text style={styles.biometricSettingsText}>{i18n.t('employees.biometric_settings','⚙ Biometric Settings')} </Text>
              </TouchableOpacity>
            </View>

            {/* Month & Year Filter Bar */}
            <View style={styles.monthFilterBar}>
              <View style={styles.monthFilterLabel}>
                <Icon name="calendar" size={16} color={colors.text} />
                <Text style={styles.monthFilterText}>{i18n.t('employees.monthly_attendance_overview','Monthly Attendance Overview')} </Text>
              </View>
              <View style={styles.monthFilterSelectors}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.monthDropdownScroll}>
                  {['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, idx) => (
                    <TouchableOpacity
                      key={idx + 1}
                      style={[styles.monthDropdownItem, attendanceMonth === idx + 1 && styles.monthDropdownItemActive]}
                      onPress={() => {
                        setAttendanceMonth(idx + 1);
                        fetchAttendance(emp.id);
                      }}
                    >
                      <Text style={[styles.monthDropdownText, attendanceMonth === idx + 1 && styles.monthDropdownTextActive]}>{m}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.yearDropdownScroll}>
                  {[2026, 2025, 2024].map((y) => (
                    <TouchableOpacity
                      key={y}
                      style={[styles.yearDropdownItem, attendanceYear === y && styles.yearDropdownItemActive]}
                      onPress={() => {
                        setAttendanceYear(y);
                        fetchAttendance(emp.id);
                      }}
                    >
                      <Text style={[styles.yearDropdownText, attendanceYear === y && styles.yearDropdownTextActive]}>{y}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            </View>

            {/* Summary Metrics Cards */}
            {attendanceData?.summary && (
              <View style={styles.attendanceSummaryCards}>
                <View style={[styles.attSummaryCard, { backgroundColor: colors.successSoft, borderColor: '#A7F3D0' }]}>
                  <Text style={[styles.attSummaryLabel, { color: colors.primary }]}>{i18n.t('employees.present','PRESENT')} </Text>
                  <Text style={[styles.attSummaryValue, { color: colors.primary }]}>{attendanceData.summary.totalPresent || 0}</Text>
                </View>
                <View style={[styles.attSummaryCard, { backgroundColor: colors.warningSoft, borderColor: '#FDE68A' }]}>
                  <Text style={[styles.attSummaryLabel, { color: '#92400E' }]}>{i18n.t('employees.late','LATE')} </Text>
                  <Text style={[styles.attSummaryValue, { color: '#D97706' }]}>{attendanceData.summary.totalLate || 0}</Text>
                </View>
                <View style={[styles.attSummaryCard, { backgroundColor: '#FFEDD5', borderColor: '#FED7AA' }]}>
                  <Text style={[styles.attSummaryLabel, { color: '#9A3412' }]}>{i18n.t('employees.half_day','HALF DAY')} </Text>
                  <Text style={[styles.attSummaryValue, { color: '#C2410C' }]}>{attendanceData.summary.totalHalfDay || 0}</Text>
                </View>
                <View style={[styles.attSummaryCard, { backgroundColor: colors.errorSoft, borderColor: '#FCA5A5' }]}>
                  <Text style={[styles.attSummaryLabel, { color: '#991B1B' }]}>{i18n.t('employees.absent_leave','ABSENT / LEAVE')} </Text>
                  <Text style={[styles.attSummaryValue, { color: '#DC2626' }]}>
                    {(attendanceData.summary.totalAbsent || 0) + (attendanceData.summary.totalLeave || 0)}
                  </Text>
                </View>
              </View>
            )}

            {/* Total Working Hours Bar */}
            {attendanceData?.summary && (
              <View style={styles.workingHoursBar}>
                <Text style={styles.workingHoursLabel}>{i18n.t('employees.total_hours_logged_this_month','⏱ Total Hours Logged this Month:')} </Text>
                <Text style={styles.workingHoursValue}>{attendanceData.summary.totalWorkingHoursFormatted || '0h 0m'}</Text>
              </View>
            )}

            {/* Detailed Daily Attendance Breakdown */}
            <Text style={styles.dailyBreakdownTitle}>{i18n.t('employees.detailed_daily_attendance_breakdown','Detailed Daily Attendance Breakdown')} </Text>

            {!attendanceData?.records || attendanceData.records.length === 0 ? (
              <View style={styles.noDailyRecords}>
                <Icon name="calendar" size={32} color={colors.textLight} />
                <Text style={styles.noDailyRecordsText}>{i18n.t('employees.no_attendance_records_found_for_this_month','📅 No attendance records found for this month.')} </Text>
              </View>
            ) : (
              <View style={styles.dailyRecordsList}>
                {attendanceData.records.map((rec: any) => {
                  const dateObj = new Date(rec.attendance_date);
                  const dateFormatted = isNaN(dateObj.getTime()) ? rec.attendance_date : dateObj.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
                  
                  const checkInFmt = rec.check_in_time ? new Date(rec.check_in_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : 'N/A';
                  const checkOutFmt = rec.check_out_time ? new Date(rec.check_out_time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : (rec.check_in_time ? '⏳ In Progress' : 'N/A');

                  let duration = 'N/A';
                  if (rec.check_in_time) {
                    const startMs = new Date(rec.check_in_time).getTime();
                    const endMs = rec.check_out_time ? new Date(rec.check_out_time).getTime() : Date.now();
                    if (!isNaN(startMs) && !isNaN(endMs) && endMs >= startMs) {
                      const totalMins = Math.floor((endMs - startMs) / 60000);
                      duration = `${Math.floor(totalMins / 60)}h ${totalMins % 60}m${!rec.check_out_time ? ' (Active)' : ''}`;
                    }
                  }

                  const statusColors: any = {
                    PRESENT: { bg: colors.successSoft, color: colors.primary, label: '✓ PRESENT' },
                    LATE: { bg: colors.warningSoft, color: '#92400E', label: '⚠️ LATE' },
                    HALF_DAY: { bg: '#FFEDD5', color: '#C2410C', label: '🌗 HALF DAY' },
                    LEAVE: { bg: '#E8F5F0', color: '#6B21A8', label: '🏖 LEAVE' },
                    ABSENT: { bg: colors.errorSoft, color: '#991B1B', label: '✕ ABSENT' },
                  };
                  const st = statusColors[rec.attendance_status] || { bg: '#F3F4F6', color: '#374151', label: rec.attendance_status || 'NOT MARKED' };

                  return (
                    <View key={rec.attendance_id || rec.attendance_date} style={styles.dailyRecordCard}>
                      {/* Top Bar: Date & Status */}
                      <View style={styles.dailyRecordHeader}>
                        <Text style={styles.dailyRecordDate}>📅 {dateFormatted}</Text>
                        <View style={[styles.dailyRecordStatus, { backgroundColor: st.bg }]}>
                          <Text style={[styles.dailyRecordStatusText, { color: st.color }]}>{st.label}</Text>
                        </View>
                      </View>

                      {/* Time & Duration Grid */}
                      <View style={styles.dailyRecordTimeGrid}>
                        <View style={styles.timeGridItem}>
                          <Text style={styles.timeGridLabel}>{i18n.t('employees.check_in','Check-In')} </Text>
                          <Text style={styles.timeGridValue}>{checkInFmt}</Text>
                        </View>
                        <View style={styles.timeGridItem}>
                          <Text style={styles.timeGridLabel}>{i18n.t('employees.check_out','Check-Out')} </Text>
                          <Text style={styles.timeGridValue}>{checkOutFmt}</Text>
                        </View>
                        <View style={styles.timeGridItem}>
                          <Text style={styles.timeGridLabel}>{i18n.t('employees.work_duration','Work Duration')} </Text>
                          <Text style={[styles.timeGridValue, { color: TEAL }]}>{duration}</Text>
                        </View>
                      </View>

                      {/* Audit & Verification Badges */}
                      <View style={styles.dailyRecordAudit}>
                        <View style={styles.auditBadges}>
                          <Text style={styles.auditBadge}>🔒 Ref: <Text style={{ fontWeight: '800' }}>{rec.verification_reference || 'N/A'}</Text></Text>
                          <Text style={styles.auditBadge}>📍 Location: <Text style={{ fontWeight: '800' }}>{rec.matched_environment_code || 'OFFICE'}</Text></Text>
                          <Text style={styles.auditBadge}>📱 Channel: <Text style={{ fontWeight: '800' }}>{rec.source || 'WEB'}</Text></Text>
                        </View>
                        <TouchableOpacity 
                          style={styles.inspectDetailsBtn}
                          onPress={() => setSelectedDayAttendance(rec)}
                        >
                          <Text style={styles.inspectDetailsText}>{i18n.t('employees.inspect_full_day_details','Inspect Full Day Details →')} </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>
        );

      case 'activity':
        return (
          <ScrollView style={styles.drawerScroll}>
            <Text style={styles.drawerSectionTitle}>{i18n.t('employees.recent_activity','Recent Activity')} </Text>
            {loadingActivity ? (
              <ActivityIndicator size="large" color={TEAL} style={{ marginTop: 20 }} />
            ) : activityLogs.length === 0 ? (
              <Text style={styles.emptyDesc}>{i18n.t('employees.no_activity_found','No activity found for this employee.')} </Text>
            ) : (
              <View style={styles.activityTimeline}>
                {activityLogs.map((log: any, idx: number) => (
                  <View key={log.id || idx} style={styles.activityItem}>
                    <View style={[styles.activityIcon, { backgroundColor: '#E8F0FE' }]}>
                      <Icon name="clock" size={14} color={TEAL} />
                    </View>
                    <View style={styles.activityContent}>
                      <Text style={styles.activityTitle}>{log.action || log.action_type || 'Activity'}</Text>
                      <Text style={styles.activitySubtitle}>
                        {log.description || log.details || log.module || ''}
                        {log.performed_by ? ` • by ${log.performed_by}` : ''}
                      </Text>
                    </View>
                    <View style={styles.activityTime}>
                      <Text style={styles.activityDate}>
                        {log.created_at ? new Date(log.created_at).toLocaleDateString() : ''}
                      </Text>
                      <Text style={styles.activityTimeText}>
                        {log.created_at ? new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        );

      case 'actions':
        return (
          <ScrollView style={styles.drawerScroll}>
            <Text style={styles.drawerSectionTitle}>{i18n.t('employees.administrative_operational_actions','Administrative & Operational Actions')} </Text>

            {/* Action Cards Grid */}
            <View style={styles.actionsGrid}>
              {/* Manage Depts */}
              <TouchableOpacity 
                style={styles.actionCard}
                onPress={() => openDeptModal(emp)}
              >
                <View style={[styles.actionCardIcon, { backgroundColor: `${TEAL}20` }]}>
                  <Icon name="building" size={20} color={TEAL} />
                </View>
                <View style={styles.actionCardContent}>
                  <Text style={styles.actionCardTitle}>{i18n.t('employees.manage_depts','Manage Depts')} </Text>
                  <Text style={styles.actionCardSub}>{i18n.t('employees.assign_bank_department_access','Assign bank & department access')} </Text>
                </View>
              </TouchableOpacity>

              {/* Manage Bonus */}
              <TouchableOpacity 
                style={[styles.actionCard, { backgroundColor: '#F59E0B08', borderColor: '#F59E0B30' }]}
                onPress={() => openBonusModal(emp)}
              >
                <View style={[styles.actionCardIcon, { backgroundColor: '#F59E0B20' }]}>
                  <Icon name="dollar-sign" size={20} color="#B45309" />
                </View>
                <View style={styles.actionCardContent}>
                  <Text style={styles.actionCardTitle}>{i18n.t('employees.manage_bonus','Manage Bonus')} </Text>
                  <Text style={styles.actionCardSub}>{i18n.t('employees.set_card_targets_bonus_rates','Set card targets & bonus rates')} </Text>
                </View>
              </TouchableOpacity>

              {/* 360 View */}
              <TouchableOpacity 
                style={[styles.actionCard, { backgroundColor: '#1D4ED808', borderColor: '#1D4ED830' }]}
                onPress={() => setDrawerTab('overview')}
              >
                <View style={[styles.actionCardIcon, { backgroundColor: '#1D4ED820' }]}>
                  <Icon name="eye" size={20} color={colors.primary} />
                </View>
                <View style={styles.actionCardContent}>
                  <Text style={styles.actionCardTitle}>{i18n.t('employees.360_view','360 View')} </Text>
                  <Text style={styles.actionCardSub}>{i18n.t('employees.inspect_kyc_links_profile_360','Inspect KYC, links & profile 360')} </Text>
                </View>
              </TouchableOpacity>

              {/* Assign Team */}
              <TouchableOpacity 
                style={[styles.actionCard, { backgroundColor: '#0A4E8C08', borderColor: '#0A4E8C30' }]}
                onPress={() => openHierarchyModal(emp)}
              >
                <View style={[styles.actionCardIcon, { backgroundColor: '#0A4E8C20' }]}>
                  <Icon name="git-branch" size={20} color={colors.primary} />
                </View>
                <View style={styles.actionCardContent}>
                  <Text style={styles.actionCardTitle}>{i18n.t('employees.assign_team','Assign Team')} </Text>
                  <Text style={styles.actionCardSub}>{i18n.t('employees.set_reporting_hierarchy_team','Set reporting hierarchy & team')} </Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* Additional Action Buttons */}
            <View style={styles.additionalActions}>
              <TouchableOpacity 
                style={styles.actionRowBtn}
                onPress={() => {
                  setDrawerTab('overview');
                  fillEditForm(emp);
                  setEditingEmployee(true);
                }}
              >
                <Icon name="edit-2" size={20} color={colors.primary} />
                <View style={styles.actionRowContent}>
                  <Text style={styles.actionRowTitle}>{i18n.t('employees.edit_employee_details','Edit Employee Details')} </Text>
                  <Text style={styles.actionRowSub}>{i18n.t('employees.update_designation_department_contact_manager','Update designation, department, contact & manager')} </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity 
                style={styles.actionRowBtn}
                onPress={async () => {
                  try {
                    await sendKYCReverificationLink(emp.id);
                    Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_kyc_re_verification_link_sent','KYC re-verification link sent'));
                  } catch (err: any) {
                    Alert.alert('Error', err.message || 'Failed to send KYC link');
                  }
                }}
              >
                <Icon name="envelope" size={20} color={TEAL} />
                <View style={styles.actionRowContent}>
                  <Text style={styles.actionRowTitle}>{i18n.t('employees.send_kyc_re_verification_link','Send KYC Re-verification Link')} </Text>
                  <Text style={styles.actionRowSub}>{i18n.t('employees.notify_employee_via_in_app_alert_sms_whatsapp','Notify employee via in-app alert, SMS & WhatsApp')} </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity 
                style={styles.actionRowBtn}
                onPress={() => setCredentialsModalEmp(emp)}
              >
                <Icon name="key" size={20} color="#F59E0B" />
                <View style={styles.actionRowContent}>
                  <Text style={styles.actionRowTitle}>{i18n.t('employees.send_reset_login_credentials','Send / Reset Login Credentials')} </Text>
                  <Text style={styles.actionRowSub}>{i18n.t('employees.generate_temporary_password_and_send_via_whatsap','Generate temporary password and send via WhatsApp/SMS')} </Text>
                </View>
              </TouchableOpacity>

              {canExport && (
                <TouchableOpacity 
                  style={styles.actionRowBtn}
                  onPress={async () => {
                    try {
                      await downloadProfileSummary(emp.id);
                      Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_profile_summary_downloaded','Profile summary downloaded'));
                    } catch (err: any) {
                      Alert.alert('Error', err.message || 'Failed to download profile summary');
                    }
                  }}
                >
                  <Icon name="file-text" size={20} color="#10B981" />
                  <View style={styles.actionRowContent}>
                    <Text style={styles.actionRowTitle}>{i18n.t('employees.download_official_profile_summary','Download Official Profile Summary')} </Text>
                    <Text style={styles.actionRowSub}>{i18n.t('employees.export_comprehensive_employee_record_text_file','Export comprehensive employee record text file')} </Text>
                  </View>
                </TouchableOpacity>
              )}

              {canExport && (
                <TouchableOpacity
                  style={[styles.actionRowBtn, letterBusy && { opacity: 0.6 }]}
                  disabled={letterBusy}
                  onPress={async () => {
                    setLetterBusy(true);
                    try {
                      await generateAppointmentLetter(emp.id);
                    } catch (err: any) {
                      Alert.alert('Appointment letter', err?.response?.data?.message || err?.message || 'Could not generate the letter');
                    } finally {
                      setLetterBusy(false);
                    }
                  }}
                >
                  {letterBusy ? <ActivityIndicator size="small" color={TEAL} /> : <Icon name="document" size={20} color={TEAL} />}
                  <View style={styles.actionRowContent}>
                    <Text style={styles.actionRowTitle}>Generate Appointment Letter</Text>
                    <Text style={styles.actionRowSub}>Create the PDF letter and share or save it</Text>
                  </View>
                </TouchableOpacity>
              )}

              <TouchableOpacity 
                style={[styles.actionRowBtn, { 
                  backgroundColor: emp?.activation_status === 'APPROVED' ? '#FEF2F2' : '#F0FDF4',
                  borderColor: emp?.activation_status === 'APPROVED' ? '#FCA5A5' : '#86EFAC'
                }]}
                onPress={async () => {
                  try {
                    await toggleEmployeeStatus(emp.id);
                    Alert.alert(i18n.t('app_app_super_admin_employees.alert_success','Success'), i18n.t('app_app_super_admin_employees.alertmsg_employee_status_toggled','Employee status toggled'));
                    fetchEmployee360(emp.id);
                  } catch (err: any) {
                    Alert.alert('Error', err.message || 'Failed to toggle status');
                  }
                }}
              >
                <Icon name={emp?.activation_status === 'APPROVED' ? 'lock' : 'check'} size={20} color={emp?.activation_status === 'APPROVED' ? '#EF4444' : colors.success} />
                <View style={styles.actionRowContent}>
                  <Text style={[styles.actionRowTitle, { 
                    color: emp?.activation_status === 'APPROVED' ? '#DC2626' : '#166534'
                  }]}>
                    {emp?.activation_status === 'APPROVED' ? 'Suspend Employee Account' : 'Activate Employee Account'}
                  </Text>
                  <Text style={styles.actionRowSub}>
                    {emp?.activation_status === 'APPROVED' ? 'Revoke login access and mark account suspended' : 'Grant active portal login access'}
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
          </ScrollView>
        );

      default:
        return null;
    }
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Employee Management Center</Text>
        </View>
      </View>

      {/* Main Scrollable Content */}
      <ScrollView
        style={styles.contentList}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
        contentContainerStyle={{ paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top Action Buttons (Biometric & Office Desk + Add New Employee) */}
        <View style={styles.topActionRow}>
          <TouchableOpacity
            style={styles.topActionSecondary}
            onPress={() => setOfficeBiometricOpen(true)}
          >
            <Icon name="shield" size={15} color={colors.primary} />
            <Text style={styles.topActionSecondaryText} numberOfLines={1}>Biometric & Office Desk</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.topActionPrimary}
            onPress={() => setCreateEmpModalVisible(true)}
          >
            <Icon name="plus" size={15} color="#FFFFFF" />
            <Text style={styles.topActionPrimaryText} numberOfLines={1}>Add New Employee</Text>
          </TouchableOpacity>
        </View>

        {/* 5 Operational Summary KPI Cards (Website Parity, Super Admin Theme) */}
        <View style={styles.kpiGrid}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Total Employees</Text>
            <Text style={[styles.kpiNumber, { color: colors.primary }]}>{stats?.total_employees || employees.length}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>KYC Pending</Text>
            <Text style={[styles.kpiNumber, { color: '#D97706' }]}>{kycPendingCount}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Face Missing</Text>
            <Text style={[styles.kpiNumber, { color: '#DC2626' }]}>{faceMissingCount}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Attendance Active</Text>
            <Text style={[styles.kpiNumber, { color: colors.primary }]}>{attendanceActiveCount}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>Active Employees</Text>
            <Text style={[styles.kpiNumber, { color: '#6366F1' }]}>{activeEmployeesCount}</Text>
          </View>
        </View>

        {/* Single Unified Workspace Navigation Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabScroll}
        >
          {([
            { id: 'employees', label: 'Employees', icon: 'users', badge: employees.length },
            { id: 'hierarchy', label: 'Hierarchy Tree', icon: 'git-branch', badge: null },
            { id: 'bonus', label: 'Bonus & Targets', icon: 'award', badge: bonusRulesList.length || null },
            { id: 'candidates', label: 'Candidates', icon: 'file-text', badge: candidates.length },
          ] as const).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[
                  styles.tabButton,
                  {
                    backgroundColor: active ? TEAL : colors.card,
                    borderColor: active ? TEAL : colors.border,
                  },
                ]}
                onPress={() => setActiveTab(tab.id)}
                activeOpacity={0.75}
              >
                <Icon name={tab.icon as any} size={14} color={active ? '#FFFFFF' : colors.textMid} />
                <Text
                  style={[
                    styles.tabButtonText,
                    { color: active ? '#FFFFFF' : colors.text },
                  ]}
                >
                  {tab.label}
                </Text>
                {tab.badge !== null && (
                  <View style={[styles.tabBadge, { backgroundColor: active ? 'rgba(255,255,255,0.22)' : colors.bgTertiary }]}>
                    <Text style={[styles.tabBadgeText, { color: active ? '#FFFFFF' : colors.text }]}>{tab.badge}</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Search Input (For Employees & Candidates) */}
        {(activeTab === 'employees' || activeTab === 'candidates') && (
          <View style={styles.searchBox}>
            <Icon name="search" size={18} color={colors.textLight} />
            <TextInput
              style={styles.searchInput}
              placeholder={i18n.t('employees.search_by_name_id_mobile_or_designation','Search by Employee ID, Name, Mobile, or Designation...')}
              placeholderTextColor={colors.textLight}
              value={searchQuery}
              onChangeText={(t) => {
                setSearchQuery(t);
                setEmpPage(1);
              }}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => { setSearchQuery(''); setEmpPage(1); }}>
                <Icon name="x" size={16} color={colors.textLight} />
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Designation Filter Pills */}
        {activeTab === 'employees' && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillsScrollWrapper} contentContainerStyle={styles.pillsContainer}>
            {designations.map((desg) => (
              <TouchableOpacity
                key={desg}
                style={[styles.pill, selectedDesignation === desg && styles.activePill]}
                onPress={() => { setSelectedDesignation(desg); setEmpPage(1); }}
              >
                <Text style={[styles.pillText, selectedDesignation === desg && styles.activePillText]}>
                  {desg}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Action Required Filter Pills */}
        {activeTab === 'employees' && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillsScrollWrapper} contentContainerStyle={styles.pillsContainer}>
            <TouchableOpacity
              style={[styles.pill, actionRequiredFilter === '' && styles.activePill]}
              onPress={() => { setActionRequiredFilter(''); setEmpPage(1); }}
            >
              <Text style={[styles.pillText, actionRequiredFilter === '' && styles.activePillText]}>{i18n.t('employees.all_status','All Status')} </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.pill, actionRequiredFilter === 'face_missing' && styles.activePill]}
              onPress={() => { setActionRequiredFilter('face_missing'); setEmpPage(1); }}
            >
              <Text style={[styles.pillText, actionRequiredFilter === 'face_missing' && styles.activePillText]}>{i18n.t('employees.face_missing','Face Missing')} </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.pill, actionRequiredFilter === 'kyc_pending' && styles.activePill]}
              onPress={() => { setActionRequiredFilter('kyc_pending'); setEmpPage(1); }}
            >
              <Text style={[styles.pillText, actionRequiredFilter === 'kyc_pending' && styles.activePillText]}>{i18n.t('employees.kyc_pending','KYC Pending')} </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.pill, actionRequiredFilter === 'docs_missing' && styles.activePill]}
              onPress={() => { setActionRequiredFilter('docs_missing'); setEmpPage(1); }}
            >
              <Text style={[styles.pillText, actionRequiredFilter === 'docs_missing' && styles.activePillText]}>{i18n.t('employees.docs_missing','Docs Missing')} </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.pill, actionRequiredFilter === 'activation_pending' && styles.activePill]}
              onPress={() => { setActionRequiredFilter('activation_pending'); setEmpPage(1); }}
            >
              <Text style={[styles.pillText, actionRequiredFilter === 'activation_pending' && styles.activePillText]}>{i18n.t('employees.activation_pending','Activation Pending')} </Text>
            </TouchableOpacity>
          </ScrollView>
        )}

        {/* Department Filter Pills */}
        {activeTab === 'employees' && uniqueDepartments.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillsScrollWrapper} contentContainerStyle={styles.pillsContainer}>
            <TouchableOpacity
              style={[styles.pill, departmentFilter === '' && styles.activePill]}
              onPress={() => { setDepartmentFilter(''); setEmpPage(1); }}
            >
              <Text style={[styles.pillText, departmentFilter === '' && styles.activePillText]}>All Departments</Text>
            </TouchableOpacity>
            {uniqueDepartments.map((dept) => (
              <TouchableOpacity
                key={dept}
                style={[styles.pill, departmentFilter === dept && styles.activePill]}
                onPress={() => { setDepartmentFilter(dept); setEmpPage(1); }}
              >
                <Text style={[styles.pillText, departmentFilter === dept && styles.activePillText]}>{dept}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Main Content */}
        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={TEAL} />
            <Text style={styles.loadingText}>{i18n.t('employees.fetching_staff_records_hierarchy','Fetching staff records & hierarchy...')} </Text>
          </View>
        ) : (
          <View>
          {activeTab === 'employees' && (
            <View style={styles.recordsToggle}>
              <TouchableOpacity
                style={[styles.recordsToggleBtn, recordsView === 'recent' && styles.recordsToggleBtnActive]}
                onPress={() => setRecordsView('recent')}
              >
                <Text style={[styles.recordsToggleText, recordsView === 'recent' && styles.recordsToggleTextActive]}>{i18n.t('employees.recent','Recent')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.recordsToggleBtn, recordsView === 'processed' && styles.recordsToggleBtnActive]}
                onPress={() => setRecordsView('processed')}
              >
                <Text style={[styles.recordsToggleText, recordsView === 'processed' && styles.recordsToggleTextActive]}>{i18n.t('employees.processed','Processed')} </Text>
              </TouchableOpacity>
            </View>
          )}

          {activeTab === 'employees' && (
            displayedEmployees.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Icon name="users" size={48} color={colors.textLight} />
                <Text style={styles.emptyTitle}>{i18n.t('employees.no_employees_found','No Employees Found')} </Text>
                <Text style={styles.emptyDesc}>{i18n.t('employees.try_adjusting_your_search_query_or_filter','Try adjusting your search query or filter.')} </Text>
              </View>
            ) : (
              pagedEmployees.map((emp) => {
                const isActive = (emp.employee_status || '').toLowerCase() === 'active' || (emp.activation_status || '').toLowerCase() === 'approved';
                const hBadge = getHierarchyBadge(emp);
                const supervisorLabel = getSupervisorLabel(emp);

                return (
                  <Card key={emp.id} style={styles.recordCard}>
                    <TouchableOpacity onPress={() => openEmployeeDrawer(emp)}>
                      <View style={styles.cardHeader}>
                        <View style={[styles.avatarCircle, { backgroundColor: hBadge.bg }]}>
                          <Text style={[styles.avatarText, { color: hBadge.color }]}>
                            {(emp.full_name || 'U').charAt(0).toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1, marginLeft: spacing.sm }}>
                          <Text style={styles.recordName}>{emp.full_name}</Text>
                          <Text style={styles.recordSub}>
                            {emp.employee_id || emp.id.slice(0, 8)} • {emp.designation || 'Staff'}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusBadge,
                            {
                              backgroundColor: isActive ? '#DCFCE7' : colors.warningSoft,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusBadgeText,
                              {
                                color: isActive ? '#15803D' : '#B45309',
                              },
                            ]}
                          >
                            {isActive ? 'ACTIVE' : (emp.activation_status || emp.employee_status || 'PENDING').toUpperCase()}
                          </Text>
                        </View>
                      </View>

                      {/* Hierarchy Level Banner */}
                      <View style={styles.hierarchyBadgeRow}>
                        <View style={[styles.hierarchyTag, { backgroundColor: hBadge.bg, borderColor: hBadge.color }]}>
                          <Icon name="shield" size={12} color={hBadge.color} />
                          <Text style={[styles.hierarchyTagText, { color: hBadge.color }]}>{hBadge.label}</Text>
                        </View>
                        <Text style={styles.supervisorText} numberOfLines={1}>
                          {supervisorLabel}
                        </Text>
                      </View>

                      {/* Verification & Attendance Status Chips (Website Parity) */}
                      <View style={styles.empStatusChipsRow}>
                        {(() => {
                          const kycVer = String(emp.overall_verification_status || emp.kyc_status || 'PENDING').toUpperCase();
                          const kycOk = kycVer === 'VERIFIED' || kycVer === 'APPROVED';
                          const faceOk = Boolean(emp.biometric_enrolled || emp.face_enrolled || emp.face_verification_status === 'VERIFIED');
                          const attOk = emp.attendance_enabled !== false;
                          return (
                            <>
                              <View style={[styles.miniChip, { backgroundColor: kycOk ? '#10B98115' : '#F59E0B15' }]}>
                                <Text style={[styles.miniChipText, { color: kycOk ? colors.primary : '#D97706' }]}>
                                  KYC: {kycOk ? 'Verified' : 'Pending'}
                                </Text>
                              </View>
                              <View style={[styles.miniChip, { backgroundColor: faceOk ? '#10B98115' : '#EF444415' }]}>
                                <Text style={[styles.miniChipText, { color: faceOk ? colors.primary : '#DC2626' }]}>
                                  Face: {faceOk ? 'Enrolled' : 'Missing'}
                                </Text>
                              </View>
                              <View style={[styles.miniChip, { backgroundColor: attOk ? '#1D4ED815' : '#64748B15' }]}>
                                <Text style={[styles.miniChipText, { color: attOk ? colors.primary : colors.textLight }]}>
                                  Attendance: {attOk ? 'Active' : 'Off'}
                                </Text>
                              </View>
                            </>
                          );
                        })()}
                      </View>

                      <View style={styles.infoRow}>
                        <View style={styles.infoCol}>
                          <Text style={styles.infoLabel}>{i18n.t('employees.phone','Phone')} </Text>
                          <Text style={styles.infoValue}>{emp.mobile_number || 'N/A'}</Text>
                        </View>
                        <View style={styles.infoCol}>
                          <Text style={styles.infoLabel}>{i18n.t('employees.department','Department')} </Text>
                          <Text style={styles.infoValue}>{emp.department || 'Sales & Support'}</Text>
                        </View>
                        <View style={styles.infoCol}>
                          <Text style={styles.infoLabel}>{i18n.t('employees.salary','Salary')} </Text>
                          <Text style={styles.infoValue}>₹{(emp.offered_salary || 0).toLocaleString('en-IN')}</Text>
                        </View>
                      </View>
                    </TouchableOpacity>

                    {/* Action Buttons */}
                    <View style={[styles.actionButtonsRow, { flexWrap: 'wrap' }]}>
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: '#1D4ED815', borderColor: colors.primary }]}
                        onPress={() => openEmployeeDrawer(emp)}
                      >
                        <Icon name="eye" size={13} color={colors.primary} />
                        <Text style={[styles.smallBtnText, { color: colors.primary, fontWeight: '700' }]}>
                          View 360°
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: '#1D4ED815', borderColor: colors.primary }]}
                        onPress={() => openHierarchyModal(emp)}
                      >
                        <Icon name="git-branch" size={13} color={colors.primary} />
                        <Text style={[styles.smallBtnText, { color: colors.primary, fontWeight: '700' }]}>
                          Hierarchy
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: '#1D4ED815', borderColor: colors.primary }]}
                        onPress={() => openDeptModal(emp)}
                      >
                        <Icon name="briefcase" size={13} color={colors.primary} />
                        <Text style={[styles.smallBtnText, { color: colors.primary, fontWeight: '700' }]}>
                          Dept & Banks
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: '#D9770615', borderColor: '#D97706' }]}
                        onPress={() => openBonusModal(emp)}
                      >
                        <Icon name="award" size={13} color="#D97706" />
                        <Text style={[styles.smallBtnText, { color: '#D97706', fontWeight: '700' }]}>
                          Bonus
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: '#FEF2F2', borderColor: '#EF4444' }]}
                        onPress={() => handleDeleteEmployee(emp.id, emp.full_name)}
                      >
                        <Icon name="trash-2" size={13} color="#EF4444" />
                        <Text style={[styles.smallBtnText, { color: '#EF4444', fontWeight: '700' }]}>
                          Delete
                        </Text>
                      </TouchableOpacity>

                      {!isActive && (
                        <TouchableOpacity
                          style={[styles.smallBtn, { backgroundColor: colors.success, borderColor: colors.success }]}
                          onPress={() => handleActivate(emp.id, emp.full_name)}
                        >
                          <Icon name="check" size={13} color="#fff" />
                          <Text style={[styles.smallBtnText, { color: '#fff', fontWeight: '700' }]}>
                            Activate
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </Card>
                );
              })
            )
          )}

          {/* HIERARCHY TREE VIEW */}
          {activeTab === 'employees' && totalEmployees > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, paddingVertical: 12, flexWrap: 'wrap', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                {([10, 15, 25, 50, 'ALL'] as const).map(n => (
                  <TouchableOpacity key={String(n)} onPress={() => { setEmpPageSize(n); setEmpPage(1); }} style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: empPageSize === n ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0') }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: empPageSize === n ? '#fff' : colors.text }}>{n === 'ALL' ? 'All' : n}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>Page {empSafePage} of {empTotalPages} • {totalEmployees} employees</Text>
              {empPageSize !== 'ALL' && empTotalPages > 1 && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity disabled={empSafePage <= 1} onPress={() => setEmpPage(p => Math.max(1, p - 1))} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: empSafePage <= 1 ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}>
                    <Text style={{ color: empSafePage <= 1 ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Previous</Text>
                  </TouchableOpacity>
                  <TouchableOpacity disabled={empSafePage >= empTotalPages} onPress={() => setEmpPage(p => Math.min(empTotalPages, p + 1))} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8, backgroundColor: empSafePage >= empTotalPages ? (isDark ? '#1E293B' : '#E2E8F0') : colors.primary }}>
                    <Text style={{ color: empSafePage >= empTotalPages ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {activeTab === 'hierarchy' && (() => {
            const activeRoleList =
              selectedTreeRole === 'BRANCH_HEAD' ? branchHeads :
              selectedTreeRole === 'SENIOR_MANAGER' ? seniorManagers :
              selectedTreeRole === 'TEAM_LEADER' ? teamLeaders :
              managers;
            const currentPerson = activeRoleList.find((p) => p.id === selectedTreePersonId) || activeRoleList[0];
            const activePersonId = currentPerson?.id;

            const subSrMgrs = selectedTreeRole === 'BRANCH_HEAD' && activePersonId
              ? seniorManagers.filter((sm) => sm.branch_head_id === activePersonId || sm.branch_head_name === currentPerson?.full_name)
              : [];
            const subManagers = selectedTreeRole === 'BRANCH_HEAD' && activePersonId
              ? managers.filter((m) => m.branch_head_id === activePersonId || m.branch_head_name === currentPerson?.full_name || subSrMgrs.some((sm) => sm.id === m.senior_manager_id))
              : selectedTreeRole === 'SENIOR_MANAGER' && activePersonId
              ? managers.filter((m) => m.senior_manager_id === activePersonId || m.senior_manager_name === currentPerson?.full_name)
              : [];
            const subTLs = selectedTreeRole === 'TEAM_LEADER'
              ? []
              : activePersonId
              ? teamLeaders.filter((tl) => tl.manager_id === activePersonId || tl.manager_name === currentPerson?.full_name || subManagers.some((m) => m.id === tl.manager_id))
              : [];
            const subTCs = activePersonId
              ? (selectedTreeRole === 'TEAM_LEADER'
                  ? telecallers.filter((tc) => tc.team_leader_id === activePersonId || tc.team_leader_name === currentPerson?.full_name)
                  : telecallers.filter((tc) => tc.manager_id === activePersonId || tc.manager_name === currentPerson?.full_name || subTLs.some((tl) => tl.id === tc.team_leader_id)))
              : [];

            return (
            <View style={styles.treeWrapper}>
              <View style={styles.treeOverviewCard}>
                <Text style={styles.treeOverviewTitle}>{i18n.t('employees.5_level_organizational_structure','Team Hierarchy Tree')} </Text>
                <Text style={styles.treeOverviewSub}>
                  Branch Head ➔ Senior Manager ➔ Manager ➔ Team Leader ➔ TC
                </Text>
                <View style={styles.treeActionRow}>
                  <TouchableOpacity style={styles.treeActionBtn} onPress={openBulkModal}>
                    <Icon name="users" size={14} color={TEAL} />
                    <Text style={styles.treeActionText}>Bulk Assign</Text>
                  </TouchableOpacity>
                  {canExport && (
                    <TouchableOpacity style={styles.treeActionBtn} onPress={handleExportTree}>
                      <Icon name="download" size={14} color={TEAL} />
                      <Text style={styles.treeActionText}>Export CSV</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* Step 1: Select Role Level (Website Parity) */}
              <View style={styles.treeOverviewCard}>
                <Text style={[styles.infoLabel, { marginBottom: 8, textTransform: 'uppercase' }]}>
                  Step 1: Select Hierarchy Role Level
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                  {([
                    { id: 'BRANCH_HEAD', label: `Branch Heads (${branchHeads.length})` },
                    { id: 'SENIOR_MANAGER', label: `Sr. Managers (${seniorManagers.length})` },
                    { id: 'MANAGER', label: `Managers (${managers.length})` },
                    { id: 'TEAM_LEADER', label: `Team Leaders (${teamLeaders.length})` },
                  ] as const).map((r) => {
                    const active = selectedTreeRole === r.id;
                    return (
                      <TouchableOpacity
                        key={r.id}
                        style={[styles.pill, active && styles.activePill]}
                        onPress={() => { setSelectedTreeRole(r.id); setSelectedTreePersonId(''); }}
                      >
                        <Text style={[styles.pillText, active && styles.activePillText]}>{r.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.infoLabel, { marginBottom: 8, textTransform: 'uppercase' }]}>
                  Step 2: Select Person
                </Text>
                {activeRoleList.length === 0 ? (
                  <Text style={styles.treeEmptyMember}>No employees found at this level.</Text>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {activeRoleList.map((p) => {
                      const sel = currentPerson?.id === p.id;
                      return (
                        <TouchableOpacity
                          key={p.id}
                          style={[styles.pill, sel && styles.activePill]}
                          onPress={() => setSelectedTreePersonId(p.id)}
                        >
                          <Text style={[styles.pillText, sel && styles.activePillText]}>
                            {p.full_name} ({p.employee_id || p.id.slice(0, 6)})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                {/* Visual Reporting Tree for Selected Person */}
                {currentPerson && (
                  <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                    <View style={[styles.treeMemberItem, { backgroundColor: '#1D4ED812', borderRadius: 8, paddingHorizontal: 10, borderBottomWidth: 0 }]}>
                      <View style={styles.treeMemberInfo}>
                        <Text style={[styles.treeMemberName, { color: colors.primary, fontSize: 13 }]}>{currentPerson.full_name}</Text>
                        <Text style={styles.treeMemberSub}>
                          {currentPerson.employee_id || currentPerson.mobile_number} • {getHierarchyBadge(currentPerson).label}
                        </Text>
                      </View>
                      <TouchableOpacity style={styles.treeEditBtn} onPress={() => openHierarchyModal(currentPerson)}>
                        <Icon name="edit-2" size={13} color={TEAL} />
                      </TouchableOpacity>
                    </View>

                    {subSrMgrs.length > 0 && (
                      <View style={{ marginLeft: 14, marginTop: 8, borderLeftWidth: 2, borderLeftColor: '#1D4ED840', paddingLeft: 10 }}>
                        <Text style={[styles.infoLabel, { marginBottom: 4 }]}>Senior Managers ({subSrMgrs.length})</Text>
                        {subSrMgrs.map((m) => (
                          <View key={m.id} style={styles.treeMemberItem}>
                            <View style={styles.treeMemberInfo}>
                              <Text style={styles.treeMemberName}>{m.full_name}</Text>
                              <Text style={styles.treeMemberSub}>{m.employee_id || m.mobile_number}</Text>
                            </View>
                            <TouchableOpacity style={styles.treeEditBtn} onPress={() => openHierarchyModal(m)}>
                              <Icon name="edit-2" size={13} color={TEAL} />
                            </TouchableOpacity>
                          </View>
                        ))}
                      </View>
                    )}

                    {subManagers.length > 0 && (
                      <View style={{ marginLeft: 14, marginTop: 8, borderLeftWidth: 2, borderLeftColor: '#0284C740', paddingLeft: 10 }}>
                        <Text style={[styles.infoLabel, { marginBottom: 4 }]}>Managers ({subManagers.length})</Text>
                        {subManagers.map((m) => (
                          <View key={m.id} style={styles.treeMemberItem}>
                            <View style={styles.treeMemberInfo}>
                              <Text style={styles.treeMemberName}>{m.full_name}</Text>
                              <Text style={styles.treeMemberSub}>{m.employee_id || m.mobile_number}</Text>
                            </View>
                            <TouchableOpacity style={styles.treeEditBtn} onPress={() => openHierarchyModal(m)}>
                              <Icon name="edit-2" size={13} color={TEAL} />
                            </TouchableOpacity>
                          </View>
                        ))}
                      </View>
                    )}

                    {subTLs.length > 0 && (
                      <View style={{ marginLeft: 14, marginTop: 8, borderLeftWidth: 2, borderLeftColor: '#D9770640', paddingLeft: 10 }}>
                        <Text style={[styles.infoLabel, { marginBottom: 4 }]}>Team Leaders ({subTLs.length})</Text>
                        {subTLs.map((m) => (
                          <View key={m.id} style={styles.treeMemberItem}>
                            <View style={styles.treeMemberInfo}>
                              <Text style={styles.treeMemberName}>{m.full_name}</Text>
                              <Text style={styles.treeMemberSub}>{m.employee_id || m.mobile_number}</Text>
                            </View>
                            <TouchableOpacity style={styles.treeEditBtn} onPress={() => openHierarchyModal(m)}>
                              <Icon name="edit-2" size={13} color={TEAL} />
                            </TouchableOpacity>
                          </View>
                        ))}
                      </View>
                    )}

                    {subTCs.length > 0 && (
                      <View style={{ marginLeft: 14, marginTop: 8, borderLeftWidth: 2, borderLeftColor: '#1D4ED840', paddingLeft: 10 }}>
                        <Text style={[styles.infoLabel, { marginBottom: 4 }]}>Telecallers / TCs ({subTCs.length})</Text>
                        {subTCs.map((m) => (
                          <View key={m.id} style={styles.treeMemberItem}>
                            <View style={styles.treeMemberInfo}>
                              <Text style={styles.treeMemberName}>{m.full_name}</Text>
                              <Text style={styles.treeMemberSub}>{m.employee_id || m.mobile_number}</Text>
                            </View>
                            <TouchableOpacity style={styles.treeEditBtn} onPress={() => openHierarchyModal(m)}>
                              <Icon name="edit-2" size={13} color={TEAL} />
                            </TouchableOpacity>
                          </View>
                        ))}
                      </View>
                    )}

                    {subSrMgrs.length === 0 && subManagers.length === 0 && subTLs.length === 0 && subTCs.length === 0 && (
                      <Text style={[styles.treeEmptyMember, { marginTop: 8 }]}>
                        No subordinates assigned under {currentPerson.full_name} yet.
                      </Text>
                    )}
                  </View>
                )}
              </View>

              {/* All 5 Levels Directory */}
              {HIERARCHY_LEVELS.map((lvl) => {
                let members: any[] = [];
                if (lvl.key === 'BRANCH_HEAD') members = branchHeads;
                else if (lvl.key === 'SENIOR_MANAGER') members = seniorManagers;
                else if (lvl.key === 'MANAGER') members = managers;
                else if (lvl.key === 'TEAM_LEADER') members = teamLeaders;
                else members = telecallers;

                const isExpanded = expandedTreeRole === lvl.key;

                return (
                  <Card key={lvl.key} style={styles.treeLevelCard}>
                    <TouchableOpacity
                      style={styles.treeLevelHeader}
                      onPress={() => setExpandedTreeRole(isExpanded ? null : lvl.key)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.treeLevelBadge, { backgroundColor: lvl.bg }]}>
                        <Text style={[styles.treeLevelBadgeText, { color: lvl.color }]}>{lvl.short}</Text>
                      </View>
                      <View style={{ flex: 1, marginLeft: spacing.sm }}>
                        <Text style={styles.treeLevelTitle}>{lvl.label}</Text>
                        <Text style={styles.treeLevelCount}>{members.length} {members.length === 1 ? 'member' : 'members'}</Text>
                      </View>
                      <Icon
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={colors.textLight}
                      />
                    </TouchableOpacity>

                    {isExpanded && (
                      <View style={styles.treeMemberList}>
                        {members.length === 0 ? (
                          <Text style={styles.treeEmptyMember}>No employees assigned to {lvl.label} yet.</Text>
                        ) : (
                          members.map((m) => (
                            <View key={m.id} style={styles.treeMemberItem}>
                              <View style={styles.treeMemberInfo}>
                                <Text style={styles.treeMemberName}>{m.full_name}</Text>
                                <Text style={styles.treeMemberSub}>
                                  {m.employee_id || m.mobile_number} • {getSupervisorLabel(m)}
                                </Text>
                              </View>
                              <TouchableOpacity
                                style={styles.treeEditBtn}
                                onPress={() => openHierarchyModal(m)}
                              >
                                <Icon name="edit-2" size={13} color={TEAL} />
                              </TouchableOpacity>
                            </View>
                          ))
                        )}
                      </View>
                    )}
                  </Card>
                );
              })}
            </View>
            );
          })()}

          {/* CANDIDATES TAB */}
          {activeTab === 'candidates' && (
            candidates.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Icon name="file-text" size={48} color={colors.textLight} />
                <Text style={styles.emptyTitle}>{i18n.t('employees.no_candidates_found','No Candidates Found')} </Text>
                <Text style={styles.emptyDesc}>{i18n.t('employees.candidates_who_applied_via_the_career_portal_wil','Candidates who applied via the career portal will appear here.')} </Text>
              </View>
            ) : (
              candidates.map((cand) => (
                <Card key={cand.id} style={styles.recordCard}>
                  <View style={styles.cardHeader}>
                    <View style={[styles.avatarCircle, { backgroundColor: '#E8F5F0' }]}>
                      <Text style={[styles.avatarText, { color: colors.primary }]}>
                        {(cand.full_name || 'C').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={styles.recordName}>{cand.full_name}</Text>
                      <Text style={styles.recordSub}>
                        {cand.reference_code || cand.mobile_number} • {cand.target_role || 'Applicant'}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: '#E8F5F0' }]}>
                      <Text style={[styles.statusBadgeText, { color: colors.primary }]}>
                        {(cand.status || 'APPLIED').toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.infoRow}>
                    <View style={styles.infoCol}>
                      <Text style={styles.infoLabel}>{i18n.t('employees.mobile','Mobile')} </Text>
                      <Text style={styles.infoValue}>{cand.mobile_number || 'N/A'}</Text>
                    </View>
                    <View style={styles.infoCol}>
                      <Text style={styles.infoLabel}>{i18n.t('employees.exp_salary','Exp. Salary')} </Text>
                      <Text style={styles.infoValue}>₹{(cand.expected_salary || 0).toLocaleString('en-IN')}</Text>
                    </View>
                    <View style={styles.infoCol}>
                      <Text style={styles.infoLabel}>{i18n.t('employees.city','City')} </Text>
                      <Text style={styles.infoValue}>{cand.city || cand.current_city || 'N/A'}</Text>
                    </View>
                  </View>

                  <View style={styles.actionButtonsRow}>
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: '#EF444415', borderColor: '#EF4444' }]}
                      onPress={() => handleRejectCandidate(cand.id, cand.full_name)}
                    >
                      <Icon name="x" size={14} color="#EF4444" />
                      <Text style={[styles.smallBtnText, { color: '#EF4444' }]}>{i18n.t('employees.reject','Reject')} </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: colors.success, borderColor: colors.success, flex: 1 }]}
                      onPress={() => {
                        setSelectedCandidate(cand);
                        setOfferedDesignation(cand.target_role || 'TC');
                        setOfferedSalary(String(Number(cand.offered_salary) || cand.expected_salary || 18000));
                        setConvertModalVisible(true);
                      }}
                    >
                      <Icon name="check" size={14} color="#fff" />
                      <Text style={[styles.smallBtnText, { color: '#fff', fontWeight: '700' }]}>
                        Convert to Employee
                      </Text>
                    </TouchableOpacity>
                  </View>
                </Card>
              ))
            )
          )}

          {/* BONUS & TARGETS TAB (Website Parity) */}
          {activeTab === 'bonus' && (() => {
            const safeBonusRules = Array.isArray(bonusRulesList) ? bonusRulesList : [];
            const availableMonthsSet = new Set(
              safeBonusRules.flatMap((r: any) => [
                r?.start_date ? r.start_date.substring(0, 7) : null,
                r?.end_date ? r.end_date.substring(0, 7) : null,
              ]).filter(Boolean)
            );
            availableMonthsSet.add(new Date().toISOString().substring(0, 7));
            const availableMonthsList = Array.from(availableMonthsSet).sort().reverse() as string[];

            const displayRules = safeBonusRules.filter((rule: any) => {
              if (!rule) return false;
              if (selectedBonusMonth !== 'ALL') {
                const sM = rule.start_date ? rule.start_date.substring(0, 7) : '';
                const eM = rule.end_date ? rule.end_date.substring(0, 7) : '';
                if (sM !== selectedBonusMonth && eM !== selectedBonusMonth) return false;
              }
              if (bonusSearchTerm.trim()) {
                const q = bonusSearchTerm.toLowerCase().trim();
                const nameMatch = (rule.employee_name || '').toLowerCase().includes(q);
                const codeMatch = (rule.emp_code || '').toLowerCase().includes(q);
                const bankMatch = (rule.bank_name || '').toLowerCase().includes(q);
                const desigMatch = (rule.employee_designation || '').toLowerCase().includes(q);
                if (!nameMatch && !codeMatch && !bankMatch && !desigMatch) return false;
              }
              return true;
            });

            const totalTargetsConfigured = displayRules.length;
            const totalTargetCardsSum = displayRules.reduce((acc: number, r: any) => acc + parseInt(r?.target_count || 0, 10), 0);
            const totalApprovedCardsSum = displayRules.reduce((acc: number, r: any) => acc + parseInt(r?.approved_count || 0, 10), 0);
            const totalUnlockedBonusSum = displayRules.reduce((acc: number, r: any) => acc + (r?.target_achieved ? parseFloat(r?.earned_bonus || 0) : 0), 0);

            return (
              <View style={styles.bonusSection}>
                <View style={styles.bonusHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bonusTitle}>Employee Bonus & Department Target Manager</Text>
                    <Text style={styles.bonusSub}>Assign monthly targets & card bonus rates across employees and departments</Text>
                  </View>
                  <View style={{ gap: 6 }}>
                    <TouchableOpacity style={styles.bonusCreateBtn} onPress={() => openBonusModal()}>
                      <Icon name="plus" size={14} color="#FFFFFF" />
                      <Text style={styles.bonusCreateBtnText}>Create Target</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.bonusCreateBtn, { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border }]}
                      onPress={() => setBankRuleModalVisible(true)}
                    >
                      <Icon name="business" size={14} color={colors.primary} />
                      <Text style={[styles.bonusCreateBtnText, { color: colors.text }]}>Bank-wise Rules</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Bonus Search Input */}
                <View style={[styles.searchBox, { marginHorizontal: 0, marginTop: 10 }]}>
                  <Icon name="search" size={16} color={colors.textLight} />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search Employee, Code, Bank or Role..."
                    placeholderTextColor={colors.textLight}
                    value={bonusSearchTerm}
                    onChangeText={setBonusSearchTerm}
                  />
                  {bonusSearchTerm.length > 0 && (
                    <TouchableOpacity onPress={() => setBonusSearchTerm('')}>
                      <Icon name="x" size={15} color={colors.textLight} />
                    </TouchableOpacity>
                  )}
                </View>

                {/* Month Filter Pills */}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bonusMonthsScroll}>
                  <TouchableOpacity
                    style={[styles.pill, selectedBonusMonth === 'ALL' && styles.activePill]}
                    onPress={() => setSelectedBonusMonth('ALL')}
                  >
                    <Text style={[styles.pillText, selectedBonusMonth === 'ALL' && styles.activePillText]}>All Target Months</Text>
                  </TouchableOpacity>
                  {availableMonthsList.map((mIso) => (
                    <TouchableOpacity
                      key={mIso}
                      style={[styles.pill, selectedBonusMonth === mIso && styles.activePill]}
                      onPress={() => setSelectedBonusMonth(mIso)}
                    >
                      <Text style={[styles.pillText, selectedBonusMonth === mIso && styles.activePillText]}>{mIso}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                {/* Summary Badges */}
                <View style={styles.bonusSummaryRow}>
                  <View style={styles.bonusSummaryBadge}>
                    <Text style={styles.bonusSummaryLabel}>Configured Targets</Text>
                    <Text style={[styles.bonusSummaryValue, { color: colors.primary }]}>{totalTargetsConfigured}</Text>
                  </View>
                  <View style={styles.bonusSummaryBadge}>
                    <Text style={styles.bonusSummaryLabel}>Cards Approved</Text>
                    <Text style={[styles.bonusSummaryValue, { color: colors.primary }]}>{totalApprovedCardsSum} / {totalTargetCardsSum}</Text>
                  </View>
                  <View style={styles.bonusSummaryBadge}>
                    <Text style={styles.bonusSummaryLabel}>Unlocked Bonus</Text>
                    <Text style={[styles.bonusSummaryValue, { color: colors.primary }]}>₹{totalUnlockedBonusSum.toLocaleString('en-IN')}</Text>
                  </View>
                </View>

                {/* Rules Cards */}
                {loadingRules ? (
                  <View style={styles.centered}>
                    <ActivityIndicator size="large" color={colors.primary} />
                    <Text style={styles.loadingText}>Loading bonus rules...</Text>
                  </View>
                ) : displayRules.length === 0 ? (
                  <View style={styles.emptyContainer}>
                    <Icon name="award" size={44} color={colors.textLight} />
                    <Text style={styles.emptyTitle}>No Bonus Targets Found</Text>
                    <Text style={styles.emptyDesc}>Tap "Create Target" to set up a new target and period bonus.</Text>
                  </View>
                ) : (
                  displayRules.map((rule: any) => {
                    const progressPct = Math.min(Number(rule.progress_percentage || 0), 100);
                    return (
                      <Card key={rule.id} style={styles.recordCard}>
                        <View style={styles.cardHeader}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.recordName}>{rule.employee_name || 'Employee'}</Text>
                            <Text style={[styles.recordSub, { color: colors.primary, fontWeight: '700' }]}>
                              ID: {rule.emp_code || 'N/A'} • {rule.employee_designation || 'TC'}
                            </Text>
                          </View>
                          <View style={[styles.statusBadge, { backgroundColor: '#1D4ED815', marginRight: 8 }]}>
                            <Text style={[styles.statusBadgeText, { color: colors.primary }]}>{rule.bank_name || 'Bank'}</Text>
                          </View>
                          <TouchableOpacity
                            style={{ padding: 6, borderRadius: 8, backgroundColor: '#EF444415' }}
                            onPress={() => handleDeleteBonusRule(rule.id)}
                          >
                            <Icon name="trash-2" size={14} color="#EF4444" />
                          </TouchableOpacity>
                        </View>

                        <View style={styles.bonusProgressBox}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                              Progress: <Text style={{ color: colors.primary }}>{rule.approved_count || 0} / {rule.target_count || 0} Cards</Text>
                            </Text>
                            <View style={[styles.statusBadge, { backgroundColor: rule.target_achieved ? '#10B98118' : '#F59E0B18' }]}>
                              <Text style={[styles.statusBadgeText, { color: rule.target_achieved ? colors.primary : '#D97706' }]}>
                                {rule.target_achieved ? `Unlocked: ₹${Number(rule.earned_bonus || 0).toLocaleString('en-IN')}` : 'Bonus Locked'}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.progressTrack}>
                            <View
                              style={[
                                styles.progressFill,
                                {
                                  width: `${progressPct}%` as any,
                                  backgroundColor: rule.target_achieved ? colors.primary : '#F59E0B',
                                },
                              ]}
                            />
                          </View>

                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: rule.target_achieved ? colors.primary : '#D97706' }}>
                              {rule.target_achieved
                                ? 'Target Achieved'
                                : `Needs ${rule.remaining_count ?? Math.max(0, (rule.target_count || 0) - (rule.approved_count || 0))} more cards`}
                            </Text>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMid }}>
                              Rate: ₹{rule.bonus_per_card || 0} / Card
                            </Text>
                          </View>
                        </View>

                        <Text style={{ fontSize: 11, color: colors.textLight, marginTop: 8 }}>
                          Period: {rule.start_date ? rule.start_date.substring(0, 10) : 'N/A'} to {rule.end_date ? rule.end_date.substring(0, 10) : 'N/A'}
                        </Text>
                      </Card>
                    );
                  })
                )}
              </View>
            );
          })()}
          </View>
        )}
      </ScrollView>

      {/* Employee 360 Drawer Modal */}
      <Modal visible={employeeDrawerVisible} animationType="slide" transparent onRequestClose={() => setEmployeeDrawerVisible(false)}>
        <View style={styles.drawerBackdrop}>
          <View style={styles.drawerContent}>
            <View style={styles.drawerHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.drawerTitle}>{i18n.t('employees.employee_360','Employee 360°')} </Text>
                <Text style={styles.drawerSubtitle}>{selectedEmployee?.full_name}</Text>
              </View>
              <TouchableOpacity onPress={() => setEmployeeDrawerVisible(false)}>
                <Icon name="x" size={24} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Drawer Tabs */}
            <View style={styles.drawerTabs}>
              {[
                { key: 'overview', label: 'Overview', icon: 'activity' },
                { key: 'kyc', label: 'KYC Details', icon: 'file-text' },
                { key: 'biometric', label: 'Face Verification', icon: 'user-shield' },
                { key: 'team', label: 'Access & Team', icon: 'users' },
                { key: 'attendance', label: 'Attendance', icon: 'calendar' },
                { key: 'activity', label: 'Activity', icon: 'clock' },
                { key: 'actions', label: 'Actions', icon: 'bolt' },
              ].map((tab) => (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.drawerTab, drawerTab === tab.key && styles.drawerTabActive]}
                  onPress={() => {
                    setDrawerTab(tab.key as any);
                    if (tab.key === 'activity') {
                      const e = employee360Data?.employee || selectedEmployee;
                      if (e && activityLogs.length === 0) fetchActivity(e);
                    }
                  }}
                >
                  <Icon name={tab.icon as any} size={16} color={drawerTab === tab.key ? TEAL : colors.textLight} />
                  <Text style={[styles.drawerTabText, drawerTab === tab.key && styles.drawerTabTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Drawer Content */}
            <View style={styles.drawerBody}>
              {renderDrawerContent()}
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Employee Modal */}
      <Modal visible={createEmpModalVisible} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '90%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Create Employee</Text>
              <TouchableOpacity onPress={() => { setCreateEmpModalVisible(false); resetCreateForm(); }}>
                <Icon name="x" size={22} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {([
                ['full_name', 'Full Name *'],
                ['mobile_number', 'Mobile Number *'],
                ['email_id', 'Email Address'],
                ['designation', 'Designation'],
                ['work_location', 'Work Location'],
                ['department', 'Department'],
              ] as const).map(([key, label]) => (
                <View key={key} style={styles.editRow}>
                  <Text style={styles.drawerLabel}>{label}</Text>
                  <TextInput
                    style={styles.editInput}
                    value={(createForm as any)[key]}
                    onChangeText={(t) => setCreateForm({ ...createForm, [key]: t })}
                    keyboardType={key === 'mobile_number' ? 'phone-pad' : key === 'email_id' ? 'email-address' : 'default'}
                  />
                </View>
              ))}

              <View style={styles.editRow}>
                <Text style={styles.drawerLabel}>Hierarchy Level</Text>
                <View style={styles.hierarchyLevelRow}>
                  {HIERARCHY_LEVELS.map((l) => (
                    <TouchableOpacity
                      key={l.key}
                      style={[styles.hierarchyLevelChip, createForm.hierarchy_level === l.key && { backgroundColor: l.color }]}
                      onPress={() => setCreateForm({ ...createForm, hierarchy_level: l.key })}
                    >
                      <Text style={[styles.hierarchyLevelChipText, createForm.hierarchy_level === l.key && { color: '#fff' }]}>{l.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View style={styles.editRow}>
                <Text style={styles.drawerLabel}>Offered Salary (₹/month)</Text>
                <TextInput
                  style={styles.editInput}
                  value={createForm.offered_salary}
                  onChangeText={(t) => setCreateForm({ ...createForm, offered_salary: t })}
                  keyboardType="numeric"
                />
              </View>

              {createForm.hierarchy_level !== 'BRANCH_HEAD' && (
                <View style={styles.editRow}>
                  <Text style={styles.drawerLabel}>Branch Head</Text>
                  <EmployeePicker
                    employees={branchHeads.filter((b) => b)}
                    value={createForm.branch_head_id}
                    onChange={(id) => setCreateForm({ ...createForm, branch_head_id: id })}
                  />
                </View>
              )}
              {(createForm.hierarchy_level === 'MANAGER' || createForm.hierarchy_level === 'TEAM_LEADER' || createForm.hierarchy_level === 'TC') && (
                <View style={styles.editRow}>
                  <Text style={styles.drawerLabel}>Senior Manager</Text>
                  <EmployeePicker
                    employees={seniorManagers}
                    value={createForm.senior_manager_id}
                    onChange={(id) => setCreateForm({ ...createForm, senior_manager_id: id })}
                  />
                </View>
              )}
              {(createForm.hierarchy_level === 'TEAM_LEADER' || createForm.hierarchy_level === 'TC') && (
                <View style={styles.editRow}>
                  <Text style={styles.drawerLabel}>Manager</Text>
                  <EmployeePicker
                    employees={managers}
                    value={createForm.manager_id}
                    onChange={(id) => setCreateForm({ ...createForm, manager_id: id })}
                  />
                </View>
              )}
              {createForm.hierarchy_level === 'TC' && (
                <View style={styles.editRow}>
                  <Text style={styles.drawerLabel}>Team Leader</Text>
                  <EmployeePicker
                    employees={teamLeaders}
                    value={createForm.team_leader_id}
                    onChange={(id) => setCreateForm({ ...createForm, team_leader_id: id })}
                  />
                </View>
              )}

              <TouchableOpacity
                style={[styles.editSaveBtn, { marginTop: 8, opacity: creatingEmp ? 0.6 : 1 }]}
                onPress={handleCreateEmployee}
                disabled={creatingEmp}
              >
                {creatingEmp ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.editSaveText}>Create Employee</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Bulk Hierarchy Assign Modal */}
      <Modal visible={bulkModalVisible} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '90%' }]}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Bulk Assign Hierarchy</Text>
              <TouchableOpacity onPress={() => setBulkModalVisible(false)}>
                <Icon name="x" size={22} color={colors.textLight} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.drawerSectionTitle}>1. Select Employees ({bulkSelectedIds.length})</Text>
              <TextInput
                style={[styles.editInput, { marginBottom: 8 }]}
                placeholder="Search by name, employee ID, mobile, email..."
                placeholderTextColor={colors.textLight}
                value={hierarchySearch}
                onChangeText={setHierarchySearch}
              />
              {hierarchyPool.filter((emp) => subordinateSearchMatches(emp, hierarchySearch)).map((emp) => {
                const selected = bulkSelectedIds.includes(emp.id);
                return (
                  <TouchableOpacity
                    key={emp.id}
                    style={[styles.bulkEmpRow, selected && styles.bulkEmpRowActive]}
                    onPress={() => toggleBulkEmp(emp.id)}
                  >
                    <View style={[styles.bulkEmpCheckbox, selected && styles.bulkEmpCheckboxActive]}>
                      {selected && <Icon name="check" size={12} color="#fff" />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.bulkEmpName}>{emp.full_name}</Text>
                      <Text style={styles.bulkEmpSub}>{emp.employee_id || emp.employee_code || ''} • {emp.designation || ''}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}

              <Text style={[styles.drawerSectionTitle, { marginTop: 12 }]}>2. Reporting Manager</Text>
              <EmployeePicker
                employees={hierarchyPool.filter((e) => !bulkSelectedIds.includes(e.id))}
                value={bulkManagerId}
                onChange={setBulkManagerId}
              />
              <Text style={styles.bulkEmpSub}>
                Selected employees will be assigned as TC under this manager; the manager's own upline chain is inherited automatically.
              </Text>

              <TouchableOpacity
                style={[styles.editSaveBtn, { marginTop: 12, opacity: savingBulk ? 0.6 : 1 }]}
                onPress={handleBulkAssign}
                disabled={savingBulk}
              >
                {savingBulk ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.editSaveText}>Assign Hierarchy</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Hierarchy Assignment Modal */}
      <Modal visible={hierarchyModalVisible} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.modalHeaderRow}>
                <View>
                  <Text style={styles.modalTitle}>{i18n.t('employees.assign_hierarchy','Assign Hierarchy')} </Text>
                  <Text style={styles.modalSub}>
                    {selectedHierarchyEmp?.full_name} ({selectedHierarchyEmp?.employee_id || 'Staff'})
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setHierarchyModalVisible(false)}>
                  <Icon name="x" size={20} color={colors.textLight} />
                </TouchableOpacity>
              </View>

              {/* Hierarchy Level Picker */}
              <Text style={styles.inputLabel}>{i18n.t('employees.1_select_hierarchy_level','1. Select Hierarchy Level')} </Text>
              <View style={styles.levelSelectorContainer}>
                {HIERARCHY_LEVELS.map((lvl) => {
                  const isSelected = hierarchyLevel === lvl.key;
                  return (
                    <TouchableOpacity
                      key={lvl.key}
                      style={[
                        styles.levelSelectorPill,
                        isSelected && { backgroundColor: lvl.color, borderColor: lvl.color },
                      ]}
                      onPress={() => setHierarchyLevel(lvl.key)}
                    >
                      <Text
                        style={[
                          styles.levelSelectorText,
                          isSelected && { color: '#fff', fontWeight: '800' },
                        ]}
                      >
                        {lvl.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Dependent Reporting Supervisor Selectors */}
              <Text style={[styles.inputLabel, { marginTop: spacing.md }]}>{i18n.t('employees.2_reporting_supervisor','2. Reporting Supervisor')} </Text>

              {hierarchyLevel === 'BRANCH_HEAD' && (
                <View style={styles.supervisoNoticeBox}>
                  <Icon name="info" size={16} color={colors.primary} />
                  <Text style={styles.supervisoNoticeText}>
                    Branch Head is the top level in this operational hierarchy and reports directly to executive management.
                  </Text>
                </View>
              )}

              {hierarchyLevel === 'SENIOR_MANAGER' && (
                <View style={styles.supervisorGroup}>
                  <Text style={styles.subInputLabel}>{i18n.t('employees.reporting_branch_head','Reporting Branch Head:')} </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.supervisorPills}>
                    <TouchableOpacity
                      style={[styles.supervisorPill, !selectedBranchHeadId && styles.supervisorPillActive]}
                      onPress={() => setSelectedBranchHeadId('')}
                    >
                      <Text style={[styles.supervisorPillText, !selectedBranchHeadId && styles.supervisorPillTextActive]}>{i18n.t('employees.none','None')} </Text>
                    </TouchableOpacity>
                    {branchHeads.filter(b => b.id !== selectedHierarchyEmp?.id).map((b) => (
                      <TouchableOpacity
                        key={b.id}
                        style={[styles.supervisorPill, selectedBranchHeadId === b.id && styles.supervisorPillActive]}
                        onPress={() => setSelectedBranchHeadId(b.id)}
                      >
                        <Text style={[styles.supervisorPillText, selectedBranchHeadId === b.id && styles.supervisorPillTextActive]}>
                          {b.full_name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              {hierarchyLevel === 'MANAGER' && (
                <>
                  <View style={styles.supervisorGroup}>
                    <Text style={styles.subInputLabel}>{i18n.t('employees.reporting_senior_manager','Reporting Senior Manager:')} </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.supervisorPills}>
                      <TouchableOpacity
                        style={[styles.supervisorPill, !selectedSeniorManagerId && styles.supervisorPillActive]}
                        onPress={() => setSelectedSeniorManagerId('')}
                      >
                        <Text style={[styles.supervisorPillText, !selectedSeniorManagerId && styles.supervisorPillTextActive]}>{i18n.t('employees.none','None')} </Text>
                      </TouchableOpacity>
                      {seniorManagers.filter(s => s.id !== selectedHierarchyEmp?.id).map((s) => (
                        <TouchableOpacity
                          key={s.id}
                          style={[styles.supervisorPill, selectedSeniorManagerId === s.id && styles.supervisorPillActive]}
                          onPress={() => setSelectedSeniorManagerId(s.id)}
                        >
                          <Text style={[styles.supervisorPillText, selectedSeniorManagerId === s.id && styles.supervisorPillTextActive]}>
                            {s.full_name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>

                  <View style={styles.supervisorGroup}>
                    <Text style={styles.subInputLabel}>{i18n.t('employees.branch_head_optional','Branch Head (Optional):')} </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.supervisorPills}>
                      <TouchableOpacity
                        style={[styles.supervisorPill, !selectedBranchHeadId && styles.supervisorPillActive]}
                        onPress={() => setSelectedBranchHeadId('')}
                      >
                        <Text style={[styles.supervisorPillText, !selectedBranchHeadId && styles.supervisorPillTextActive]}>{i18n.t('employees.none','None')} </Text>
                      </TouchableOpacity>
                      {branchHeads.filter(b => b.id !== selectedHierarchyEmp?.id).map((b) => (
                        <TouchableOpacity
                          key={b.id}
                          style={[styles.supervisorPill, selectedBranchHeadId === b.id && styles.supervisorPillActive]}
                          onPress={() => setSelectedBranchHeadId(b.id)}
                        >
                          <Text style={[styles.supervisorPillText, selectedBranchHeadId === b.id && styles.supervisorPillTextActive]}>
                            {b.full_name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                </>
              )}

              {hierarchyLevel === 'TEAM_LEADER' && (
                <>
                  <View style={styles.supervisorGroup}>
                    <Text style={styles.subInputLabel}>{i18n.t('employees.reporting_manager','Reporting Manager:')} </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.supervisorPills}>
                      <TouchableOpacity
                        style={[styles.supervisorPill, !selectedManagerId && styles.supervisorPillActive]}
                        onPress={() => setSelectedManagerId('')}
                      >
                        <Text style={[styles.supervisorPillText, !selectedManagerId && styles.supervisorPillTextActive]}>{i18n.t('employees.none','None')} </Text>
                      </TouchableOpacity>
                      {managers.filter(m => m.id !== selectedHierarchyEmp?.id).map((m) => (
                        <TouchableOpacity
                          key={m.id}
                          style={[styles.supervisorPill, selectedManagerId === m.id && styles.supervisorPillActive]}
                          onPress={() => setSelectedManagerId(m.id)}
                        >
                          <Text style={[styles.supervisorPillText, selectedManagerId === m.id && styles.supervisorPillTextActive]}>
                            {m.full_name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                </>
              )}

              {hierarchyLevel === 'TC' && (
                <>
                  <View style={styles.supervisorGroup}>
                    <Text style={styles.subInputLabel}>{i18n.t('employees.reporting_team_leader','Reporting Team Leader:')} </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.supervisorPills}>
                      <TouchableOpacity
                        style={[styles.supervisorPill, !selectedTeamLeaderId && styles.supervisorPillActive]}
                        onPress={() => setSelectedTeamLeaderId('')}
                      >
                        <Text style={[styles.supervisorPillText, !selectedTeamLeaderId && styles.supervisorPillTextActive]}>{i18n.t('employees.none','None')} </Text>
                      </TouchableOpacity>
                      {teamLeaders.filter(t => t.id !== selectedHierarchyEmp?.id).map((t) => (
                        <TouchableOpacity
                          key={t.id}
                          style={[styles.supervisorPill, selectedTeamLeaderId === t.id && styles.supervisorPillActive]}
                          onPress={() => setSelectedTeamLeaderId(t.id)}
                        >
                          <Text style={[styles.supervisorPillText, selectedTeamLeaderId === t.id && styles.supervisorPillTextActive]}>
                            {t.full_name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>

                  <View style={styles.supervisorGroup}>
                    <Text style={styles.subInputLabel}>{i18n.t('employees.manager_optional','Manager (Optional):')} </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.supervisorPills}>
                      <TouchableOpacity
                        style={[styles.supervisorPill, !selectedManagerId && styles.supervisorPillActive]}
                        onPress={() => setSelectedManagerId('')}
                      >
                        <Text style={[styles.supervisorPillText, !selectedManagerId && styles.supervisorPillTextActive]}>{i18n.t('employees.none','None')} </Text>
                      </TouchableOpacity>
                      {managers.filter(m => m.id !== selectedHierarchyEmp?.id).map((m) => (
                        <TouchableOpacity
                          key={m.id}
                          style={[styles.supervisorPill, selectedManagerId === m.id && styles.supervisorPillActive]}
                          onPress={() => setSelectedManagerId(m.id)}
                        >
                          <Text style={[styles.supervisorPillText, selectedManagerId === m.id && styles.supervisorPillTextActive]}>
                            {m.full_name}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                </>
              )}

              {/* Actions */}
              <View style={[styles.modalActions, { marginTop: spacing.lg }]}>
                <TouchableOpacity
                  style={styles.modalUnassignBtn}
                  onPress={handleUnassignHierarchy}
                  disabled={savingHierarchy}
                >
                  <Text style={styles.modalUnassignText}>{i18n.t('employees.unassign','Unassign')} </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setHierarchyModalVisible(false)}
                  disabled={savingHierarchy}
                >
                  <Text style={styles.modalCancelText}>{i18n.t('employees.cancel','Cancel')} </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.modalConfirmBtn}
                  onPress={handleSaveHierarchy}
                  disabled={savingHierarchy}
                >
                  {savingHierarchy ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.modalConfirmText}>{i18n.t('employees.save_hierarchy','Save Hierarchy')} </Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Convert to Employee Modal */}
      <Modal visible={convertModalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{i18n.t('employees.convert_candidate','Convert Candidate')} </Text>
            <Text style={styles.modalSub}>
              Convert {selectedCandidate?.full_name} to an active employee account.
            </Text>

            <Text style={styles.inputLabel}>{i18n.t('employees.offered_designation','Offered Designation')} </Text>
            <TextInput
              style={styles.modalInput}
              value={offeredDesignation}
              onChangeText={setOfferedDesignation}
              placeholder={i18n.t('employees.e_g_tc_team_leader_manager','e.g. TC, Team Leader, Manager')}
            />

            <Text style={styles.inputLabel}>{i18n.t('employees.offered_salary_month','Offered Salary (₹/month)')} </Text>
            <TextInput
              style={styles.modalInput}
              value={offeredSalary}
              onChangeText={setOfferedSalary}
              keyboardType="numeric"
              placeholder="18000"
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setConvertModalVisible(false)}
                disabled={converting}
              >
                <Text style={styles.modalCancelText}>{i18n.t('employees.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirmBtn}
                onPress={handleConvertCandidate}
                disabled={converting}
              >
                {converting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalConfirmText}>{i18n.t('employees.confirm_convert','Confirm & Convert')} </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 1. Document Inspection Modal */}
      <Modal visible={!!viewingDocModal} transparent animationType="fade" onRequestClose={() => setViewingDocModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '90%', padding: spacing.md }]}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{i18n.t('employees.document_inspection','📄 Document Inspection')} </Text>
                <Text style={styles.modalSub}>{viewingDocModal?.label}</Text>
              </View>
              <TouchableOpacity onPress={() => setViewingDocModal(null)} style={styles.modalCloseBtn}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <View style={styles.docPreviewContainer}>
              {viewingDocModal?.url ? (
                <Image
                  source={{ uri: viewingDocModal.url }}
                  style={styles.docPreviewImage}
                  resizeMode="contain"
                />
              ) : (
                <View style={styles.docPreviewEmpty}>
                  <Icon name="file-text" size={48} color={colors.textLight} />
                  <Text style={styles.docPreviewEmptyText}>{i18n.t('employees.document_file_not_uploaded_or_unavailable','Document file not uploaded or unavailable.')} </Text>
                </View>
              )}
            </View>

            <View style={styles.docModalFooter}>
              {viewingDocModal?.url && (
                <TouchableOpacity
                  style={styles.docOpenExternalBtn}
                  onPress={() => {
                    if (viewingDocModal?.url) {
                      Linking.openURL(viewingDocModal.url).catch(() => {
                        Alert.alert(i18n.t('app_app_super_admin_employees.alert_error','Error'), i18n.t('app_app_super_admin_employees.alertmsg_unable_to_open_document_in_bro','Unable to open document in browser'));
                      });
                    }
                  }}
                >
                  <Icon name="eye" size={14} color="#fff" />
                  <Text style={styles.docOpenExternalText}>{i18n.t('employees.open_full_size','Open Full Size')} </Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.docCloseBtn}
                onPress={() => setViewingDocModal(null)}
              >
                <Text style={styles.docCloseText}>{i18n.t('employees.close','Close')} </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 2. Full Day Attendance Details Modal */}
      <Modal visible={!!selectedDayAttendance} transparent animationType="fade" onRequestClose={() => setSelectedDayAttendance(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '90%', padding: spacing.md }]}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{i18n.t('employees.attendance_audit_log','📅 Attendance Audit Log')} </Text>
                <Text style={styles.modalSub}>
                  {selectedDayAttendance?.attendance_date ? new Date(selectedDayAttendance.attendance_date).toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : 'Day Details'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedDayAttendance(null)} style={styles.modalCloseBtn}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Day Metrics Row */}
              <View style={styles.auditTimeGrid}>
                <View style={styles.auditTimeCard}>
                  <Text style={styles.auditTimeLabel}>{i18n.t('employees.check_in_timestamp','Check-In Timestamp')} </Text>
                  <Text style={styles.auditTimeValue}>
                    {selectedDayAttendance?.check_in_time ? new Date(selectedDayAttendance.check_in_time).toLocaleString('en-IN') : 'N/A'}
                  </Text>
                </View>
                <View style={styles.auditTimeCard}>
                  <Text style={styles.auditTimeLabel}>{i18n.t('employees.check_out_timestamp','Check-Out Timestamp')} </Text>
                  <Text style={styles.auditTimeValue}>
                    {selectedDayAttendance?.check_out_time ? new Date(selectedDayAttendance.check_out_time).toLocaleString('en-IN') : (selectedDayAttendance?.check_in_time ? '⏳ In Progress' : 'N/A')}
                  </Text>
                </View>
              </View>

              {/* Technical Audit Log */}
              <View style={styles.auditTechnicalBox}>
                <View style={styles.auditTechnicalHeader}>
                  <Icon name="shield" size={14} color={colors.teal} />
                  <Text style={styles.auditTechnicalTitle}>{i18n.t('employees.security_verification_audit','Security & Verification Audit')} </Text>
                </View>

                <View style={styles.auditTechnicalGrid}>
                  <View style={styles.auditTechnicalRow}>
                    <Text style={styles.auditTechLabel}>{i18n.t('employees.verification_ref','Verification Ref:')} </Text>
                    <Text style={styles.auditTechValue}>{selectedDayAttendance?.verification_reference || 'N/A'}</Text>
                  </View>
                  <View style={styles.auditTechnicalRow}>
                    <Text style={styles.auditTechLabel}>{i18n.t('employees.verification_status','Verification Status:')} </Text>
                    <Text style={[styles.auditTechValue, { color: colors.primary }]}>{selectedDayAttendance?.verification_status || 'VERIFIED'}</Text>
                  </View>
                  <View style={styles.auditTechnicalRow}>
                    <Text style={styles.auditTechLabel}>{i18n.t('employees.face_match_status','Face Match Status:')} </Text>
                    <Text style={[styles.auditTechValue, { color: colors.primary }]}>{selectedDayAttendance?.face_status || 'PASSED'}</Text>
                  </View>
                  <View style={styles.auditTechnicalRow}>
                    <Text style={styles.auditTechLabel}>{i18n.t('employees.liveness_check','Liveness Check:')} </Text>
                    <Text style={[styles.auditTechValue, { color: colors.primary }]}>{selectedDayAttendance?.liveness_status || 'PASSED'}</Text>
                  </View>
                  <View style={styles.auditTechnicalRow}>
                    <Text style={styles.auditTechLabel}>{i18n.t('employees.environment_status','Environment Status:')} </Text>
                    <Text style={styles.auditTechValue}>{selectedDayAttendance?.environment_status || 'MATCHED'}</Text>
                  </View>
                  <View style={styles.auditTechnicalRow}>
                    <Text style={styles.auditTechLabel}>{i18n.t('employees.location_code','Location Code:')} </Text>
                    <Text style={styles.auditTechValue}>{selectedDayAttendance?.matched_environment_code || 'OFFICE_HQ'}</Text>
                  </View>
                  <View style={styles.auditTechnicalRow}>
                    <Text style={styles.auditTechLabel}>{i18n.t('employees.channel_source','Channel / Source:')} </Text>
                    <Text style={styles.auditTechValue}>{selectedDayAttendance?.source || 'WEB'}</Text>
                  </View>
                  <View style={styles.auditTechnicalRow}>
                    <Text style={styles.auditTechLabel}>{i18n.t('employees.attendance_result','Attendance Result:')} </Text>
                    <Text style={[styles.auditTechValue, { fontWeight: '900', color: TEAL }]}>{selectedDayAttendance?.attendance_status || 'PRESENT'}</Text>
                  </View>
                </View>
              </View>
            </ScrollView>

            <TouchableOpacity
              style={styles.auditCloseBtn}
              onPress={() => setSelectedDayAttendance(null)}
            >
              <Text style={styles.auditCloseText}>{i18n.t('employees.close_audit_details','Close Audit Details')} </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* 3. Manage Departments / Banks Assignment Modal */}
      <Modal visible={deptModalVisible} transparent animationType="slide" onRequestClose={() => setDeptModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{i18n.t('employees.manage_depts_banks','Manage Depts & Banks')} </Text>
                <Text style={styles.modalSub}>
                  Employee: <Text style={{ color: TEAL, fontWeight: '800' }}>{deptModalEmp?.full_name}</Text>
                </Text>
              </View>
              <TouchableOpacity onPress={() => setDeptModalVisible(false)} style={styles.modalCloseBtn}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.inputLabel, { marginTop: spacing.sm }]}>{i18n.t('employees.assigned_departments_banks','Assigned Departments / Banks')} </Text>

            {loadingDepts ? (
              <View style={styles.deptLoadingContainer}>
                <ActivityIndicator size="small" color={TEAL} />
                <Text style={styles.deptLoadingText}>{i18n.t('employees.loading_bank_departments','Loading bank departments...')} </Text>
              </View>
            ) : (
              <ScrollView style={styles.deptBanksList} showsVerticalScrollIndicator={false}>
                {deptBanksList.map((bank: any) => {
                  const isChecked = selectedBankIds.includes(bank.bank_id);
                  return (
                    <TouchableOpacity
                      key={bank.bank_id}
                      style={[
                        styles.deptBankRow,
                        isChecked && styles.deptBankRowChecked
                      ]}
                      onPress={() => {
                        if (isChecked) {
                          setSelectedBankIds((prev) => prev.filter((id) => id !== bank.bank_id));
                        } else {
                          setSelectedBankIds((prev) => [...prev, bank.bank_id]);
                        }
                      }}
                    >
                      <View style={[styles.checkboxSquare, isChecked && styles.checkboxSquareChecked]}>
                        {isChecked && <Icon name="check" size={12} color="#fff" />}
                      </View>
                      <Text style={[styles.deptBankName, isChecked && styles.deptBankNameChecked]}>
                        {bank.bank_name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setDeptModalVisible(false)}
                disabled={savingDepts}
              >
                <Text style={styles.modalCancelText}>{i18n.t('employees.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirmBtn}
                onPress={handleSaveDeptAssignments}
                disabled={savingDepts}
              >
                {savingDepts ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalConfirmText}>{i18n.t('employees.save_assignments','Save Assignments')} </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 4. Manage Bonus & Targets Modal */}
      {/* Bank-wise Incentive Management (website parity) */}
      <BankIncentiveRulesModal visible={bankRuleModalVisible} onClose={() => setBankRuleModalVisible(false)} />

      <Modal visible={bonusModalVisible} transparent animationType="slide" onRequestClose={() => setBonusModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '92%' }]}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{i18n.t('employees.manage_bonus_targets','Manage Bonus & Targets')} </Text>
                <Text style={styles.modalSub}>{i18n.t('employees.configure_targets_date_period_bonus_per_card','Configure targets, date period & bonus per card')} </Text>
              </View>
              <TouchableOpacity onPress={() => setBonusModalVisible(false)} style={styles.modalCloseBtn}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Form Card */}
              <View style={styles.bonusFormCard}>
                <Text style={styles.bonusFormHeader}>{i18n.t('employees.create_target_bonus_rule','🎯 Create Target & Bonus Rule')} </Text>

                {/* Employee Selector */}
                <Text style={styles.inputLabel}>{i18n.t('employees.employee','Employee')} </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bonusPickerScroll}>
                  {employees.slice(0, 10).map((e: any) => (
                    <TouchableOpacity
                      key={e.id}
                      style={[
                        styles.bonusPickerPill,
                        bonusForm.employee_id === e.id && styles.bonusPickerPillActive,
                      ]}
                      onPress={() => {
                        setBonusForm({ ...bonusForm, employee_id: e.id });
                        loadEmployeeAssignedBanks(e.id);
                      }}
                    >
                      <Text style={[styles.bonusPickerText, bonusForm.employee_id === e.id && styles.bonusPickerTextActive]}>
                        {e.full_name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                {/* Bank Department Selector */}
                <Text style={styles.inputLabel}>{i18n.t('employees.department_bank','Department / Bank')} </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bonusPickerScroll}>
                  {bonusEmployeeBanks.length > 0 ? (
                    bonusEmployeeBanks.map((b: any) => (
                      <TouchableOpacity
                        key={b.bank_id}
                        style={[
                          styles.bonusPickerPill,
                          bonusForm.bank_id === b.bank_id && styles.bonusPickerPillActive,
                        ]}
                        onPress={() => setBonusForm({ ...bonusForm, bank_id: b.bank_id })}
                      >
                        <Text style={[styles.bonusPickerText, bonusForm.bank_id === b.bank_id && styles.bonusPickerTextActive]}>
                          {b.bank_name}
                        </Text>
                      </TouchableOpacity>
                    ))
                  ) : (
                    <Text style={styles.bonusNoBanksText}>{i18n.t('employees.no_banks_assigned_bank_will_auto_assign','No banks assigned. Bank will auto-assign.')} </Text>
                  )}
                </ScrollView>

                <View style={styles.bonusRow2}>
                  <View style={{ flex: 1, marginRight: spacing.xs }}>
                    <Text style={styles.inputLabel}>{i18n.t('employees.target_cards','Target Cards *')} </Text>
                    <TextInput
                      style={styles.modalInput}
                      value={bonusForm.target_count}
                      onChangeText={(t) => setBonusForm({ ...bonusForm, target_count: t })}
                      keyboardType="numeric"
                      placeholder="10"
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: spacing.xs }}>
                    <Text style={styles.inputLabel}>{i18n.t('employees.bonus_card','Bonus/Card (₹) *')} </Text>
                    <TextInput
                      style={styles.modalInput}
                      value={bonusForm.bonus_per_card}
                      onChangeText={(t) => setBonusForm({ ...bonusForm, bonus_per_card: t })}
                      keyboardType="numeric"
                      placeholder="500"
                    />
                  </View>
                </View>

                <View style={styles.bonusRow2}>
                  <View style={{ flex: 1, marginRight: spacing.xs }}>
                    <Text style={styles.inputLabel}>{i18n.t('employees.from_date_yyyy_mm_dd','From Date (YYYY-MM-DD)')} </Text>
                    <TextInput
                      style={styles.modalInput}
                      value={bonusForm.start_date}
                      onChangeText={(t) => setBonusForm({ ...bonusForm, start_date: t })}
                      placeholder={i18n.t('employees.yyyy_mm_dd','YYYY-MM-DD')}
                    />
                  </View>
                  <View style={{ flex: 1, marginLeft: spacing.xs }}>
                    <Text style={styles.inputLabel}>{i18n.t('employees.to_date_yyyy_mm_dd','To Date (YYYY-MM-DD)')} </Text>
                    <TextInput
                      style={styles.modalInput}
                      value={bonusForm.end_date}
                      onChangeText={(t) => setBonusForm({ ...bonusForm, end_date: t })}
                      placeholder={i18n.t('employees.yyyy_mm_dd','YYYY-MM-DD')}
                    />
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.bonusSaveBtn}
                  onPress={handleSaveBonusRule}
                  disabled={savingRule}
                >
                  {savingRule ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.bonusSaveBtnText}>{i18n.t('employees.assign_target_bonus','Assign Target & Bonus')} </Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* Existing Rules List */}
              <Text style={styles.bonusRulesTitle}>{i18n.t('employees.existing_active_rules','Existing Active Rules')} </Text>
              {loadingRules ? (
                <ActivityIndicator size="small" color={TEAL} style={{ marginVertical: spacing.md }} />
              ) : bonusRulesList.length === 0 ? (
                <Text style={styles.bonusNoRulesText}>{i18n.t('employees.no_bonus_rules_created_yet','No bonus rules created yet.')} </Text>
              ) : (
                bonusRulesList.map((rule: any) => (
                  <View key={rule.id} style={styles.bonusRuleItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.bonusRuleEmployee}>{rule.employee_name || 'Staff'}</Text>
                      <Text style={styles.bonusRuleSub}>
                        Bank: {rule.bank_name || 'All'} | Target: {rule.target_count} cards | Bonus: ₹{rule.bonus_per_card}/card
                      </Text>
                      <Text style={styles.bonusRuleDates}>
                        Period: {rule.start_date} to {rule.end_date}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handleDeleteBonusRule(rule.id)}
                      style={styles.bonusDeleteBtn}
                    >
                      <Icon name="trash" size={16} color={colors.error} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 5. Send / Reset Login Credentials Modal */}
      <Modal visible={!!credentialsModalEmp} transparent animationType="fade" onRequestClose={() => setCredentialsModalEmp(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '90%', padding: spacing.md }]}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{i18n.t('employees.send_login_credentials','🔑 Send Login Credentials')} </Text>
                <Text style={styles.modalSub}>
                  Recipient: <Text style={{ color: TEAL, fontWeight: '800' }}>{credentialsModalEmp?.full_name}</Text>
                </Text>
              </View>
              <TouchableOpacity onPress={() => setCredentialsModalEmp(null)} style={styles.modalCloseBtn}>
                <Icon name="x" size={20} color={colors.textLight} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.inputLabel}>{i18n.t('employees.employee_code_username','Employee Code / Username')} </Text>
              <TextInput
                style={[styles.modalInput, { backgroundColor: colors.borderLight }]}
                editable={false}
                value={credentialsModalEmp?.employee_code || credentialsModalEmp?.employee_id || credentialsModalEmp?.id || 'EMP10001'}
              />

              <Text style={styles.inputLabel}>{i18n.t('employees.temporary_password','Temporary Password')} </Text>
              <View style={{ flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm }}>
                <TextInput
                  style={[styles.modalInput, { flex: 1 }]}
                  value={credentialsTempPassword}
                  onChangeText={setCredentialsTempPassword}
                />
                <TouchableOpacity
                  style={styles.autoGenBtn}
                  onPress={() => setCredentialsTempPassword(`Pass#${Math.floor(1000 + Math.random() * 9000)}`)}
                >
                  <Text style={styles.autoGenText}>{i18n.t('employees.auto','🎲 Auto')} </Text>
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <Text style={styles.inputLabel}>{i18n.t('employees.message_template_preview','Message Template Preview:')} </Text>
                {credentialsCopied && <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '800' }}>{i18n.t('employees.copied','✓ Copied!')} </Text>}
              </View>

              <TextInput
                style={styles.templatePreviewInput}
                multiline
                numberOfLines={6}
                editable={false}
                value={getCredentialMessageTemplate(credentialsModalEmp, credentialsTempPassword)}
              />

              {/* Action Buttons */}
              <View style={styles.credentialsActionsGrid}>
                <TouchableOpacity
                  style={styles.credSmsBtn}
                  onPress={() => {
                    handleSendSmsCredentials(credentialsModalEmp, credentialsTempPassword);
                  }}
                >
                  <Icon name="message-square" size={16} color="#fff" />
                  <Text style={styles.credBtnText}>{i18n.t('employees.send_via_sms','Send via SMS')} </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.credWhatsAppBtn}
                  onPress={() => {
                    handleSendWhatsAppCredentials(credentialsModalEmp, credentialsTempPassword);
                  }}
                >
                  <Icon name="phone" size={16} color="#fff" />
                  <Text style={styles.credBtnText}>{i18n.t('employees.send_whatsapp','Send WhatsApp')} </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={styles.credCancelBtn}
                onPress={() => setCredentialsModalEmp(null)}
              >
                <Text style={styles.credCancelText}>{i18n.t('employees.cancel','Cancel')} </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 6. Biometric Management Modal */}
      <BiometricManagementModal
        visible={reEnrollModalVisible}
        onClose={() => setReEnrollModalVisible(false)}
        employee={selectedEmployee}
        onUpdated={() => {
          if (selectedEmployee?.id) {
            fetchEmployee360(selectedEmployee.id);
          }
          loadData();
        }}
      />

      {/* 7. Office Biometric & Missing Enrollments Desk Modal */}
      <BiometricManagementModal
        visible={officeBiometricOpen}
        onClose={() => setOfficeBiometricOpen(false)}
        employee={null}
        onUpdated={loadData}
      />
    </View>
  );
}

const createThemedStyles = (C: ThemeColors, dark: boolean) => {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  tabScroll: {
    paddingVertical: spacing.xs,
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  tabButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tabBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tabBadgeText: {
    fontSize: 11,
    fontWeight: '800',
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
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    color: C.textLight,
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: C.text,
  },
  topActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.sm,
  },
  topActionSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
  },
  topActionSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
  },
  topActionPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: C.primary,
  },
  topActionPrimaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: spacing.sm,
  },
  kpiContainer: {
    flexDirection: 'row',
    padding: spacing.sm,
    gap: spacing.xs,
    backgroundColor: C.card,
    borderBottomWidth: 1,
    borderBottomColor: C.borderLight,
  },
  kpiCard: {
    width: '48.5%',
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: C.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  kpiNumber: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
    marginTop: 2,
  },
  kpiLabel: {
    fontSize: 11,
    color: C.textLight,
    fontWeight: '600',
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: C.card,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    gap: spacing.xs,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    gap: 4,
  },
  activeTabBtn: {
    backgroundColor: `${TEAL}12`,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.textLight,
  },
  activeTabText: {
    color: TEAL,
    fontWeight: '700',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: C.text,
    padding: 0,
  },
  pillsScrollWrapper: {
    maxHeight: 42,
    marginBottom: 4,
  },
  pillsContainer: {
    paddingVertical: 4,
    gap: 6,
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: C.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  activePill: {
    backgroundColor: TEAL,
    borderColor: TEAL,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textMid,
  },
  activePillText: {
    color: '#FFFFFF',
  },
  empStatusChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  miniChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  miniChipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  bonusSection: {
    gap: 10,
  },
  bonusHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.card,
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  bonusTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: C.text,
  },
  bonusSub: {
    fontSize: 11,
    color: C.textMid,
    marginTop: 2,
  },
  bonusCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: C.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  bonusCreateBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  bonusMonthsScroll: {
    gap: 6,
    paddingVertical: 4,
  },
  bonusSummaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  bonusSummaryBadge: {
    flex: 1,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    padding: 10,
  },
  bonusSummaryLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: C.textLight,
  },
  bonusSummaryValue: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 2,
  },
  bonusProgressBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.border,
  },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: 6,
    backgroundColor: C.border,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 6,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.md,
    fontSize: 13,
    color: C.textMid,
  },
  contentList: {
    flex: 1,
    padding: spacing.md,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: C.text,
    marginTop: spacing.md,
  },
  emptyDesc: {
    fontSize: 12,
    color: C.textMid,
    marginTop: 4,
    textAlign: 'center',
  },
  recordCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '800',
  },
  recordName: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
  },
  recordSub: {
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
  hierarchyBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs + 2,
    gap: 8,
  },
  hierarchyTag: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    gap: 4,
  },
  hierarchyTagText: {
    fontSize: 10,
    fontWeight: '700',
  },
  supervisorText: {
    flex: 1,
    fontSize: 11,
    color: C.textMid,
    fontWeight: '500',
  },
  infoRow: {
    flexDirection: 'row',
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  infoCol: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 10,
    color: C.textLight,
    fontWeight: '600',
  },
  infoValue: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    marginTop: 2,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    gap: 4,
  },
  smallBtnText: {
    fontSize: 12,
  },
  treeWrapper: {
    gap: spacing.sm,
  },
  treeOverviewCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.xs,
    borderWidth: 1,
    borderColor: C.border,
  },
  treeOverviewTitle: {
    color: C.text,
    fontSize: 14,
    fontWeight: '800',
  },
  treeOverviewSub: {
    color: C.textLight,
    fontSize: 11,
    marginTop: 4,
  },
  treeLevelCard: {
    padding: spacing.sm,
    borderRadius: 8,
    marginBottom: spacing.xs,
  },
  treeLevelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.xs,
  },
  treeLevelBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  treeLevelBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  treeLevelTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
  },
  treeLevelCount: {
    fontSize: 11,
    color: C.textMid,
  },
  treeMemberList: {
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: C.borderLight,
  },
  treeEmptyMember: {
    fontSize: 11,
    color: C.textLight,
    fontStyle: 'italic',
    padding: spacing.xs,
  },
  treeMemberItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: C.bgTertiary,
  },
  treeMemberInfo: {
    flex: 1,
  },
  treeMemberName: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
  },
  treeMemberSub: {
    fontSize: 10,
    color: C.textMid,
    marginTop: 1,
  },
  treeEditBtn: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: C.borderLight,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.md,
  },
  modalCard: {
    backgroundColor: C.card,
    borderRadius: 8,
    padding: spacing.lg,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: C.text,
  },
  modalSub: {
    fontSize: 12,
    color: C.textMid,
    marginTop: 2,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: C.text,
    marginBottom: 6,
  },
  subInputLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textMid,
    marginBottom: 4,
  },
  levelSelectorContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: spacing.sm,
  },
  levelSelectorPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.inputBorder,
    backgroundColor: C.bgTertiary,
  },
  levelSelectorText: {
    fontSize: 11,
    fontWeight: '600',
    color: C.text,
  },
  supervisoNoticeBox: {
    flexDirection: 'row',
    backgroundColor: '#E8F5F0',
    borderRadius: 8,
    padding: spacing.sm,
    gap: 8,
    alignItems: 'center',
  },
  supervisoNoticeText: {
    fontSize: 11,
    color: C.primary,
    flex: 1,
  },
  supervisorGroup: {
    marginTop: 8,
  },
  supervisorPills: {
    gap: 6,
    paddingVertical: 4,
  },
  supervisorPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
  },
  supervisorPillActive: {
    backgroundColor: TEAL,
    borderColor: TEAL,
  },
  supervisorPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: C.text,
  },
  supervisorPillTextActive: {
    color: '#fff',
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
    alignItems: 'center',
    gap: spacing.xs,
  },
  modalUnassignBtn: {
    marginRight: 'auto',
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  modalUnassignText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EF4444',
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  modalCancelText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
  },
  modalConfirmBtn: {
    backgroundColor: TEAL,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  modalConfirmText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
  },
  // Employee 360 Drawer Styles
  drawerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  drawerContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '90%',
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  drawerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: C.text,
  },
  drawerSubtitle: {
    fontSize: 13,
    color: C.textMid,
    marginTop: 2,
  },
  drawerTabs: {
    flexDirection: 'row',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    gap: spacing.sm,
  },
  drawerTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    gap: 4,
  },
  drawerTabActive: {
    borderBottomWidth: 2,
    borderBottomColor: TEAL,
  },
  drawerTabText: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textLight,
  },
  drawerTabTextActive: {
    color: TEAL,
    fontWeight: '700',
  },
  drawerBody: {
    flex: 1,
    padding: spacing.lg,
  },
  drawerScroll: {
    flex: 1,
  },
  drawerCentered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  drawerLoadingText: {
    marginTop: spacing.sm,
    fontSize: 13,
    color: C.textMid,
  },
  drawerSection: {
    marginBottom: spacing.lg,
  },
  drawerSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  drawerHeaderActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  actionsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: C.bgTertiary,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: C.border,
  },
  actionsBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: C.text,
  },
  statusCardsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  statusCard: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: C.border,
  },
  statusCardLabel: {
    fontSize: 11,
    color: C.textLight,
    fontWeight: '800',
    marginBottom: 4,
  },
  statusCardValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  statusCardIcon: {
    width: 22,
    height: 22,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusCardValue: {
    fontSize: 13,
    fontWeight: '900',
  },
  statusCardSub: {
    fontSize: 11,
    color: C.textLight,
    marginTop: 2,
  },
  viewAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: '#E8F5F0',
    borderRadius: 6,
  },
  viewAllText: {
    fontSize: 11,
    fontWeight: '800',
    color: C.primary,
  },
  activityTimeline: {
    gap: 14,
  },
  activityItem: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  activityIcon: {
    width: 28,
    height: 28,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityContent: {
    flex: 1,
  },
  activityTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: C.text,
  },
  activitySubtitle: {
    fontSize: 11,
    color: C.textLight,
  },
  activityTime: {
    alignItems: 'flex-end',
  },
  activityDate: {
    fontSize: 11,
    color: C.textLight,
  },
  activityTimeText: {
    fontSize: 11,
    color: C.textLight,
  },
  drawerSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
    marginBottom: spacing.md,
  },
  drawerInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  drawerLabel: {
    fontSize: 12,
    color: C.textLight,
    fontWeight: '600',
  },
  drawerValue: {
    fontSize: 13,
    color: C.text,
    fontWeight: '600',
  },
  activeText: {
    color: C.success,
  },
  editRow: {
    marginBottom: spacing.sm,
  },
  editInput: {
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.inputBorder,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: C.text,
  },
  editActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  editCancelBtn: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: C.borderLight,
    borderRadius: 8,
    alignItems: 'center',
  },
  editCancelText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.textMid,
  },
  editSaveBtn: {
    flex: 1,
    paddingVertical: 10,
    backgroundColor: TEAL,
    borderRadius: 8,
    alignItems: 'center',
  },
  editSaveText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  // Document Verification Styles
  docCard: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: C.border,
  },
  docHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  docLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
    flex: 1,
  },
  docStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  docStatusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  docReason: {
    fontSize: 11,
    color: '#EF4444',
    marginTop: spacing.xs,
    fontStyle: 'italic',
  },
  viewDocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: spacing.sm,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: '#E8F5F0',
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  viewDocText: {
    fontSize: 11,
    fontWeight: '600',
    color: C.primary,
  },
  docActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  approveDocBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    backgroundColor: C.success,
    borderRadius: 6,
    gap: 4,
  },
  approveDocText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  rejectDocBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    backgroundColor: '#EF4444',
    borderRadius: 6,
    gap: 4,
  },
  rejectDocText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  deleteDocBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    backgroundColor: '#FEE2E2',
    borderRadius: 6,
    gap: 4,
  },
  deleteDocText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B91C1C',
  },
  recordsToggle: {
    flexDirection: 'row',
    backgroundColor: dark?'#334155':'#F1F5F9',
    borderRadius: 10,
    padding: 3,
    marginBottom: 12,
  },
  recordsToggleBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  recordsToggleBtnActive: {
    backgroundColor: TEAL,
  },
  recordsToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: dark?dark?'#64748B':'#94A3B8':'#64748B',
  },
  recordsToggleTextActive: {
    color: '#FFFFFF',
  },
  rejectSection: {
    marginTop: spacing.sm,
  },
  rejectInput: {
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.inputBorder,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: C.text,
    marginBottom: spacing.sm,
  },
  rejectActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  rejectCancelBtn: {
    flex: 1,
    paddingVertical: 8,
    backgroundColor: C.borderLight,
    borderRadius: 6,
    alignItems: 'center',
  },
  rejectCancelText: {
    fontSize: 11,
    fontWeight: '600',
    color: C.textMid,
  },
  rejectConfirmBtn: {
    flex: 1,
    paddingVertical: 8,
    backgroundColor: '#EF4444',
    borderRadius: 6,
    alignItems: 'center',
  },
  rejectConfirmText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  // Biometric Styles
  biometricCard: {
    alignItems: 'center',
    padding: spacing.xl,
    backgroundColor: '#E8F5F0',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: TEAL_DARK,
  },
  biometricTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
    marginTop: spacing.md,
  },
  biometricStatus: {
    fontSize: 16,
    fontWeight: '800',
    color: TEAL,
    marginTop: spacing.xs,
  },
  biometricActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.md,
    backgroundColor: TEAL,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  biometricActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  biometricNote: {
    fontSize: 11,
    color: C.textMid,
    textAlign: 'center',
    marginTop: spacing.md,
    fontStyle: 'italic',
  },
  // Access Styles
  accessNote: {
    fontSize: 12,
    color: C.textMid,
    textAlign: 'center',
    fontStyle: 'italic',
    marginBottom: spacing.md,
  },
  accessInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.bgTertiary,
    padding: spacing.md,
    borderRadius: 8,
    gap: spacing.sm,
  },
  accessText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.text,
  },
  // Attendance Styles
  monthSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: C.bgTertiary,
    padding: spacing.sm,
    borderRadius: 8,
    marginBottom: spacing.md,
  },
  monthBtn: {
    padding: 8,
  },
  monthText: {
    fontSize: 14,
    fontWeight: '700',
    color: C.text,
  },
  attendanceStats: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  attStatBox: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: C.bgTertiary,
    padding: spacing.md,
    borderRadius: 8,
  },
  attStatValue: {
    fontSize: 20,
    fontWeight: '800',
    color: C.text,
  },
  attStatLabel: {
    fontSize: 11,
    color: C.textLight,
    marginTop: 2,
  },
  noAttendanceText: {
    fontSize: 13,
    color: C.textMid,
    textAlign: 'center',
    fontStyle: 'italic',
    padding: spacing.lg,
  },
  // Activity Styles
  activityNote: {
    fontSize: 12,
    color: C.textMid,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  // KYC Tab Styles
  kycBanner: {
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: spacing.lg,
  },
  kycBannerText: {
    fontSize: 13,
    fontWeight: 900,
  },
  approveKycBtn: {
    marginTop: 10,
    padding: 10,
    backgroundColor: C.success,
    borderRadius: 8,
    alignItems: 'center',
  },
  approveKycText: {
    fontSize: 13,
    fontWeight: 900,
    color: '#FFFFFF',
  },
  identitySection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 16,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: spacing.lg,
  },
  identitySectionTitle: {
    fontSize: 14,
    fontWeight: 900,
    color: C.text,
    marginBottom: 12,
  },
  identityForm: {
    gap: 12,
  },
  identityRow: {
    gap: 8,
  },
  identityRowFull: {
    gap: 8,
  },
  identityLabel: {
    fontSize: 11,
    color: C.textLight,
    fontWeight: 800,
    marginBottom: 3,
  },
  identityInput: {
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    fontWeight: 700,
    color: C.text,
  },
  identityTextarea: {
    height: 60,
    textAlignVertical: 'top',
  },
  saveIdentityBtn: {
    marginTop: 12,
    padding: 8,
    backgroundColor: TEAL,
    borderRadius: 6,
    alignItems: 'center',
  },
  saveIdentityText: {
    fontSize: 12,
    fontWeight: 800,
    color: '#FFFFFF',
  },
  docInspectionSection: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: 18,
    borderWidth: 1,
    borderColor: C.border,
  },
  docInspectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  docInspectionTitle: {
    fontSize: 14,
    fontWeight: 900,
    color: C.text,
  },
  docCountBadge: {
    backgroundColor: `${TEAL}15`,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
  },
  docCountText: {
    fontSize: 11,
    fontWeight: 900,
    color: TEAL,
  },
  docTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rejectSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#991B1B',
    marginBottom: 6,
  },
  presetReasonsScroll: {
    gap: 6,
    marginBottom: 10,
  },
  presetReasonBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  presetReasonText: {
    fontSize: 11,
    fontWeight: 700,
    color: '#991B1B',
  },
  rejectInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  // Biometric Tab Styles
  biometricCallout: {
    borderRadius: 8,
    padding: 16,
    borderWidth: 1,
    marginBottom: spacing.lg,
  },
  biometricCalloutHeader: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  biometricCalloutIcon: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  biometricCalloutContent: {
    flex: 1,
  },
  biometricCalloutTitle: {
    fontSize: 15,
    fontWeight: 900,
  },
  biometricCalloutSub: {
    fontSize: 12,
    marginTop: 2,
  },
  biometricCalloutNote: {
    fontSize: 12,
    marginTop: 6,
    lineHeight: 18,
  },
  reenrollBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 10,
    backgroundColor: C.primary,
    borderRadius: 8,
    justifyContent: 'center',
  },
  reenrollText: {
    fontSize: 12,
    fontWeight: 800,
    color: '#FFFFFF',
  },
  biometricPendingActions: {
    flexDirection: 'row',
    gap: 12,
  },
  sendReminderBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 10,
    backgroundColor: C.primary,
    borderRadius: 8,
    justifyContent: 'center',
  },
  sendReminderText: {
    fontSize: 12,
    fontWeight: 800,
    color: '#FFFFFF',
  },
  completeVerificationBtn: {
    flex: 1,
    padding: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: C.primary,
    borderRadius: 8,
    alignItems: 'center',
  },
  completeVerificationText: {
    fontSize: 12,
    fontWeight: 800,
    color: C.primary,
  },
  faceRefGrid: {
    flexDirection: 'row',
    gap: 14,
  },
  faceRefCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  faceRefCardTitle: {
    fontSize: 13,
    fontWeight: 800,
    color: C.text,
    marginBottom: 10,
  },
  faceImageContainer: {
    width: '100%',
    height: 180,
    borderRadius: 8,
    backgroundColor: C.borderLight,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  faceImagePlaceholder: {
    alignItems: 'center',
    padding: 20,
  },
  faceImageText: {
    fontSize: 12,
    color: C.textLight,
    marginTop: 4,
  },
  faceRefIcon: {
    width: 48,
    height: 48,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBanner: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#E8F5F0',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#A7E8D0',
    alignItems: 'flex-start',
  },
  infoBannerText: {
    fontSize: 12,
    color: C.primary,
    lineHeight: 18,
    flex: 1,
  },
  // Access & Team Tab Styles
  accessCard: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  accessCardLabel: {
    fontSize: 12,
    fontWeight: 800,
    color: TEAL,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  accessCardValue: {
    fontSize: 13,
    color: C.text,
    fontWeight: 800,
  },
  manageBtn: {
    padding: 8,
    backgroundColor: TEAL,
    borderRadius: 8,
  },
  manageBtnText: {
    fontSize: 12,
    fontWeight: 800,
    color: '#FFFFFF',
  },
  // Attendance Tab Styles
  attendanceAccessCard: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  attendanceAccessLabel: {
    fontSize: 12,
    color: C.textLight,
    fontWeight: 700,
  },
  attendanceAccessValue: {
    fontSize: 14,
    fontWeight: 900,
    marginTop: 2,
  },
  biometricSettingsBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: `${TEAL}15`,
    borderWidth: 1,
    borderColor: `${TEAL}40`,
    borderRadius: 6,
  },
  biometricSettingsText: {
    fontSize: 11,
    fontWeight: 800,
    color: TEAL,
  },
  monthFilterBar: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  monthFilterLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  monthFilterText: {
    fontSize: 13,
    fontWeight: 900,
    color: C.text,
  },
  monthFilterSelectors: {
    flexDirection: 'row',
    gap: 8,
  },
  monthDropdownScroll: {
    maxWidth: 200,
  },
  monthDropdownItem: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.border,
  },
  monthDropdownItemActive: {
    backgroundColor: TEAL,
    borderColor: TEAL,
  },
  monthDropdownText: {
    fontSize: 12,
    fontWeight: 700,
    color: C.text,
  },
  monthDropdownTextActive: {
    color: '#FFFFFF',
  },
  yearDropdownScroll: {
    maxWidth: 120,
  },
  yearDropdownItem: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.border,
  },
  yearDropdownItemActive: {
    backgroundColor: TEAL,
    borderColor: TEAL,
  },
  yearDropdownText: {
    fontSize: 12,
    fontWeight: 700,
    color: C.text,
  },
  yearDropdownTextActive: {
    color: '#FFFFFF',
  },
  attendanceSummaryCards: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.sm,
  },
  attSummaryCard: {
    flex: 1,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  attSummaryLabel: {
    fontSize: 10,
    fontWeight: 800,
  },
  attSummaryValue: {
    fontSize: 16,
    fontWeight: 900,
  },
  workingHoursBar: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: C.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  workingHoursLabel: {
    fontSize: 12,
    color: C.textLight,
    fontWeight: 700,
  },
  workingHoursValue: {
    fontSize: 13,
    fontWeight: 900,
    color: TEAL,
  },
  dailyBreakdownTitle: {
    fontSize: 13,
    fontWeight: 900,
    color: C.text,
    marginTop: 4,
    marginBottom: spacing.sm,
  },
  noDailyRecords: {
    padding: 24,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.border,
    alignItems: 'center',
  },
  noDailyRecordsText: {
    fontSize: 12,
    color: C.textLight,
    marginTop: 8,
  },
  dailyRecordsList: {
    gap: 10,
  },
  dailyRecordCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: C.border,
    gap: 8,
  },
  dailyRecordHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dailyRecordDate: {
    fontSize: 13,
    fontWeight: 900,
    color: C.text,
  },
  dailyRecordStatus: {
    paddingHorizontal: 3,
    paddingVertical: 3,
    borderRadius: 4,
  },
  dailyRecordStatusText: {
    fontSize: 11,
    fontWeight: 800,
  },
  dailyRecordTimeGrid: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: C.bgTertiary,
    padding: 8,
    borderRadius: 6,
  },
  timeGridItem: {
    flex: 1,
  },
  timeGridLabel: {
    fontSize: 10,
    color: C.textLight,
    marginBottom: 2,
  },
  timeGridValue: {
    fontSize: 11,
    fontWeight: 800,
    color: C.text,
  },
  dailyRecordAudit: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    fontSize: 11,
    color: C.textLight,
    paddingTop: 2,
  },
  auditBadges: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  auditBadge: {
    fontSize: 11,
  },
  inspectDetailsBtn: {
    backgroundColor: 'transparent',
  },
  inspectDetailsText: {
    color: TEAL,
    fontWeight: 800,
    fontSize: 11,
    textDecorationLine: 'underline',
  },
  // Actions Tab Styles
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: spacing.sm,
  },
  actionCard: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: `${TEAL}08`,
    borderWidth: 1,
    borderColor: `${TEAL}30`,
    borderRadius: 8,
    padding: 14,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
  actionCardIcon: {
    width: 38,
    height: 38,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCardContent: {
    flex: 1,
  },
  actionCardTitle: {
    fontSize: 13,
    fontWeight: 800,
    color: C.text,
  },
  actionCardSub: {
    fontSize: 11,
    color: C.textLight,
    marginTop: 2,
  },
  additionalActions: {
    gap: 10,
    marginTop: 8,
  },
  actionRowBtn: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    alignItems: 'center',
  },
  actionRowContent: {
    flex: 1,
  },
  actionRowTitle: {
    fontSize: 13,
    fontWeight: 800,
    color: C.text,
  },
  actionRowSub: {
    fontSize: 11,
    color: C.textLight,
    fontWeight: 600,
    marginTop: 2,
  },
  faceImgPreview: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  faceEnrolledBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
  },
  faceEnrolledTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: C.primary,
    marginTop: spacing.xs,
  },
  faceEnrolledSub: {
    fontSize: 11,
    color: C.primary,
    textAlign: 'center',
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 4,
  },
  docPreviewContainer: {
    width: '100%',
    height: 320,
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    marginVertical: spacing.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
  docPreviewImage: {
    width: '100%',
    height: '100%',
  },
  docPreviewEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  docPreviewEmptyText: {
    fontSize: 12,
    color: C.textLight,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  docModalFooter: {
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'flex-end',
    marginTop: spacing.xs,
  },
  docOpenExternalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: TEAL,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
  },
  docOpenExternalText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  docCloseBtn: {
    backgroundColor: C.borderLight,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  docCloseText: {
    color: C.text,
    fontSize: 12,
    fontWeight: '800',
  },
  auditTimeGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginVertical: spacing.sm,
  },
  auditTimeCard: {
    flex: 1,
    backgroundColor: C.bgTertiary,
    padding: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
  },
  auditTimeLabel: {
    fontSize: 11,
    color: C.textLight,
    fontWeight: '700',
  },
  auditTimeValue: {
    fontSize: 12,
    fontWeight: '800',
    color: C.text,
    marginTop: 4,
  },
  auditTechnicalBox: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    padding: spacing.sm,
    marginVertical: spacing.xs,
  },
  auditTechnicalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    paddingBottom: spacing.xs,
    marginBottom: spacing.xs,
  },
  auditTechnicalTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: C.teal,
  },
  auditTechnicalGrid: {
    gap: 6,
  },
  auditTechnicalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  auditTechLabel: {
    fontSize: 11.5,
    color: C.textLight,
  },
  auditTechValue: {
    fontSize: 11.5,
    fontWeight: '800',
    color: C.text,
  },
  auditCloseBtn: {
    backgroundColor: C.teal,
    borderRadius: 8,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  auditCloseText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '900',
  },
  deptLoadingContainer: {
    padding: spacing.xl,
    alignItems: 'center',
  },
  deptLoadingText: {
    fontSize: 12,
    color: C.textLight,
    marginTop: spacing.sm,
  },
  deptBanksList: {
    maxHeight: 260,
    marginVertical: spacing.sm,
  },
  deptBankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: spacing.xs,
    backgroundColor: C.bgTertiary,
  },
  deptBankRowChecked: {
    borderColor: TEAL,
    backgroundColor: `${TEAL}10`,
  },
  checkboxSquare: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: C.inputBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  checkboxSquareChecked: {
    backgroundColor: TEAL,
    borderColor: TEAL,
  },
  deptBankName: {
    fontSize: 13,
    fontWeight: '700',
    color: C.text,
  },
  deptBankNameChecked: {
    color: TEAL,
    fontWeight: '800',
  },
  bonusFormCard: {
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    padding: spacing.sm,
    marginBottom: spacing.md,
  },
  bonusFormHeader: {
    fontSize: 13,
    fontWeight: '900',
    color: C.text,
    marginBottom: spacing.xs,
  },
  bonusPickerScroll: {
    marginVertical: spacing.xs,
  },
  bonusPickerPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    marginRight: spacing.xs,
  },
  bonusPickerPillActive: {
    backgroundColor: TEAL,
    borderColor: TEAL,
  },
  bonusPickerText: {
    fontSize: 11,
    fontWeight: '700',
    color: C.text,
  },
  bonusPickerTextActive: {
    color: '#fff',
    fontWeight: '800',
  },
  bonusNoBanksText: {
    fontSize: 11,
    color: '#D97706',
    marginVertical: 4,
  },
  bonusRow2: {
    flexDirection: 'row',
    marginVertical: spacing.xs,
  },
  bonusSaveBtn: {
    backgroundColor: TEAL,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  bonusSaveBtnText: {
    color: '#fff',
    fontSize: 12.5,
    fontWeight: '800',
  },
  bonusRulesTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: C.text,
    marginBottom: spacing.xs,
  },
  bonusNoRulesText: {
    fontSize: 12,
    color: C.textLight,
    paddingVertical: spacing.sm,
  },
  bonusRuleItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    backgroundColor: C.bgTertiary,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: spacing.xs,
  },
  bonusRuleEmployee: {
    fontSize: 12.5,
    fontWeight: '800',
    color: C.text,
  },
  bonusRuleSub: {
    fontSize: 11,
    color: C.textLight,
    marginTop: 2,
  },
  bonusRuleDates: {
    fontSize: 10.5,
    color: C.textLight,
    marginTop: 1,
  },
  bonusDeleteBtn: {
    padding: spacing.xs,
  },
  autoGenBtn: {
    backgroundColor: TEAL,
    borderRadius: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoGenText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  templatePreviewInput: {
    backgroundColor: C.bgTertiary,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 8,
    padding: spacing.sm,
    fontSize: 11.5,
    fontFamily: 'monospace',
    color: C.text,
    marginBottom: spacing.md,
  },
  credentialsActionsGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  credSmsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: TEAL_DARK,
    borderRadius: 8,
    paddingVertical: 10,
  },
  credWhatsAppBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#25D366',
    borderRadius: 8,
    paddingVertical: 10,
  },
  credBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  credCancelBtn: {
    backgroundColor: C.borderLight,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
  credCancelText: {
    color: C.text,
    fontSize: 12,
    fontWeight: '700',
  },
  createEmpTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: TEAL,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 4,
    marginLeft: 'auto',
  },
  createEmpTabText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  treeActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  treeActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F0FE',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 5,
  },
  treeActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: TEAL_DARK,
  },
  hierarchyLevelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  hierarchyLevelChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: dark?'#334155':'#F1F5F9',
  },
  hierarchyLevelChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: dark?dark?'#64748B':'#94A3B8':'#475569',
  },
  bulkEmpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginBottom: 4,
    backgroundColor: dark?'#1E293B':'#F8FAFC',
  },
  bulkEmpRowActive: {
    backgroundColor: '#E8F0FE',
  },
  bulkEmpCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  bulkEmpCheckboxActive: {
    backgroundColor: TEAL,
    borderColor: TEAL,
  },
  bulkEmpName: {
    fontSize: 13,
    fontWeight: '700',
    color: dark?'#0F172A':'#FFFFFF',
  },
  bulkEmpSub: {
    fontSize: 11,
    color: dark?dark?'#64748B':'#94A3B8':'#64748B',
    marginTop: 1,
  },
});
};

// Light-theme fallback for module-level/sub components; main screen overrides with themed styles
const styles = createThemedStyles(colors, false);;

const EmployeePicker = ({ employees, value, onChange }: { employees: any[]; value: string; onChange: (id: string) => void }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.supervisorPills}>
    <TouchableOpacity
      style={[styles.supervisorPill, !value && styles.supervisorPillActive]}
      onPress={() => onChange('')}
    >
      <Text style={[styles.supervisorPillText, !value && styles.supervisorPillTextActive]}>None</Text>
    </TouchableOpacity>
    {(employees || []).map((e) => (
      <TouchableOpacity
        key={e.id}
        style={[styles.supervisorPill, value === e.id && styles.supervisorPillActive]}
        onPress={() => onChange(e.id)}
      >
        <Text style={[styles.supervisorPillText, value === e.id && styles.supervisorPillTextActive]}>
          {e.full_name}
        </Text>
      </TouchableOpacity>
    ))}
  </ScrollView>
);
