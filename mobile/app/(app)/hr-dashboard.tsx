import React, { useState, useEffect, useCallback } from 'react';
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
  Linking,
} from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/Button';
import {
  fetchCandidatesList,
  convertCandidateToEmployee,
  rejectCandidate,
} from '../../services/super-admin.service';
import apiClient from '../../services/api';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

export default function HRDashboardScreen() {
  useTranslation(); // subscribe to language changes
  const { isDark,  colors  } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { logout, user } = useAuth();
  const isSuperAdmin = String((user as any)?.role || '').toUpperCase() === 'SUPER_ADMIN';
  const brandColor = isSuperAdmin ? colors.primary : colors.teal;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [filterStage, setFilterStage] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [candPage, setCandPage] = useState(1);
  const [candPageSize, setCandPageSize] = useState<number | 'ALL'>(15);
  const [activeTab, setActiveTab] = useState<'RECRUITMENT' | 'HR_TEAM' | 'ACCOUNTS'>('RECRUITMENT');
  const [kycList, setKycList] = useState<any[]>([]);
  const [kycLoading, setKycLoading] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  // Super Admin: HR Personnel Directory, Provisioning & Transfer
  const [hrAccounts, setHrAccounts] = useState<any[]>([]);
  const [hrLoading, setHrLoading] = useState(false);
  const [hrSearchTerm, setHrSearchTerm] = useState('');
  const [createHRModalOpen, setCreateHRModalOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [hrForm, setHrForm] = useState({
    fullName: '',
    email: '',
    mobile: '',
    password: '',
    confirmPassword: '',
    designation: 'HR Manager',
    department: 'Human Resources',
  });
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [activeHrList, setActiveHrList] = useState<any[]>([]);
  const [transferForm, setTransferForm] = useState({ from_hr_id: '', to_hr_id: '', include_closed: false, orphaned_only: false });
  const [sourceHrCandidates, setSourceHrCandidates] = useState<any[]>([]);
  const [sourceCandLoading, setSourceCandLoading] = useState(false);
  const [sourceCandSearch, setSourceCandSearch] = useState('');
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const [transferPreview, setTransferPreview] = useState<any>(null);
  const [transferLoading, setTransferLoading] = useState(false);
  const [viewCandModal, setViewCandModal] = useState<any>(null);
  const [assignHrCand, setAssignHrCand] = useState<any>(null);

  // Interview Schedule / Feedback Modal
  const [interviewModalVisible, setInterviewModalVisible] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState<any>(null);
  const [interviewStatus, setInterviewStatus] = useState<'INTERVIEW_PENDING' | 'INTERVIEWED' | 'SELECTED'>('INTERVIEW_PENDING');
  const [interviewDate, setInterviewDate] = useState(new Date().toISOString().split('T')[0]);
  const [interviewRating, setInterviewRating] = useState(4);
  const [interviewNotes, setInterviewNotes] = useState('');
  const [scheduling, setScheduling] = useState(false);

  // Select / Onboard Modal
  const [selectModalCand, setSelectModalCand] = useState<any>(null);
  const [selectForm, setSelectForm] = useState({
    offered_designation: 'Sales Executive',
    offered_department: 'Sales & Distribution',
    offered_salary: '25000',
    expected_joining_date: new Date().toISOString().split('T')[0],
    employment_type: 'Full-time',
  });
  const [selecting, setSelecting] = useState(false);

  // Reject Modal
  const [rejectModalCand, setRejectModalCand] = useState<any>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const [candStats, setCandStats] = useState<any>(null);

  const loadCandidates = useCallback(async () => {
    try {
      setLoading(true);
      const [firstPageRes, statsRes] = await Promise.allSettled([
        fetchCandidatesList({ limit: 500, page: 1 }),
        apiClient.get('/hr/candidates/stats'),
      ]);
      if (statsRes.status === 'fulfilled') {
        setCandStats(statsRes.value?.data?.data || statsRes.value?.data || null);
      }
      if (firstPageRes.status === 'fulfilled') {
        const res: any = firstPageRes.value;
        const list = Array.isArray(res?.data) ? [...res.data] : Array.isArray(res) ? [...res] : [];
        const totalExpected = Number(res?.total || list.length);
        // Fetch remaining candidates in batches if DB has >500 records so client filters & counts stay complete
        let pageIdx = 2;
        while (list.length < totalExpected && pageIdx <= 10) {
          const nextRes: any = await fetchCandidatesList({ limit: 500, page: pageIdx }).catch(() => null);
          const batch = Array.isArray(nextRes?.data) ? nextRes.data : [];
          if (batch.length === 0) break;
          list.push(...batch);
          pageIdx += 1;
        }
        setCandidates(list);
      }
    } catch (err: any) {
      console.warn('Failed to load HR candidates:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  const loadHRAccounts = useCallback(async () => {
    if (!isSuperAdmin) return;
    try {
      setHrLoading(true);
      const res = await apiClient.get('/superadmin/admins?role=HR');
      if (res.data?.success) {
        setHrAccounts(Array.isArray(res.data.data) ? res.data.data : []);
      }
    } catch (err) {
      console.warn('Failed to load HR accounts:', err);
    } finally {
      setHrLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (isSuperAdmin) loadHRAccounts();
  }, [isSuperAdmin, loadHRAccounts]);

  const fetchSourceHrCandidates = useCallback(async (fromHrId: string, includeClosed: boolean) => {
    if (!fromHrId) {
      setSourceHrCandidates([]);
      setSelectedCandidateIds([]);
      return;
    }
    setSourceCandLoading(true);
    try {
      const res = await apiClient.get('/hr/candidates', {
        params: {
          hr_id: fromHrId,
          include_closed: includeClosed ? 'true' : 'false',
          limit: 500,
        },
      });
      if (res.data?.success) {
        const list = Array.isArray(res.data.data) ? res.data.data : [];
        setSourceHrCandidates(list);
        const validSet = new Set(list.map((c: any) => String(c.id)));
        setSelectedCandidateIds((prev) => prev.filter((id) => validSet.has(id)));
      } else {
        setSourceHrCandidates([]);
      }
    } catch {
      setSourceHrCandidates([]);
    } finally {
      setSourceCandLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!transferModalOpen || transferForm.orphaned_only) return;
    fetchSourceHrCandidates(transferForm.from_hr_id, transferForm.include_closed);
  }, [transferModalOpen, transferForm.orphaned_only, transferForm.from_hr_id, transferForm.include_closed, fetchSourceHrCandidates]);

  const openTransferModal = async () => {
    setTransferForm({ from_hr_id: '', to_hr_id: '', include_closed: false, orphaned_only: false });
    setSourceHrCandidates([]);
    setSelectedCandidateIds([]);
    setSourceCandSearch('');
    setTransferPreview(null);
    setTransferModalOpen(true);
    try {
      const res = await apiClient.get('/public/careers/hr-list');
      if (res.data?.success) setActiveHrList(res.data.data || []);
    } catch {
      setActiveHrList(hrAccounts);
    }
  };

  const runCandidateTransfer = async (dryRun = false) => {
    if (!transferForm.to_hr_id) {
      Alert.alert('Required', 'Please select a target active HR account.');
      return;
    }
    if (!transferForm.orphaned_only && !transferForm.from_hr_id) {
      Alert.alert('Required', 'Please select a source HR account or enable Orphaned Only.');
      return;
    }
    setTransferLoading(true);
    try {
      const payload = transferForm.orphaned_only
        ? { orphaned_only: true, to_hr_id: transferForm.to_hr_id, include_closed: transferForm.include_closed, dry_run: dryRun }
        : {
            from_hr_id: transferForm.from_hr_id,
            to_hr_id: transferForm.to_hr_id,
            ...(selectedCandidateIds.length > 0 ? { candidate_ids: selectedCandidateIds } : {}),
            include_closed: transferForm.include_closed,
            dry_run: dryRun,
          };
      const res = await apiClient.post('/hr/candidates/transfer', payload);
      if (res.data?.success) {
        if (dryRun) {
          setTransferPreview(res.data.data);
        } else {
          Alert.alert('Success', res.data.message || 'Candidates transferred successfully.');
          setTransferModalOpen(false);
          setTransferPreview(null);
          setSelectedCandidateIds([]);
          loadCandidates();
        }
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to transfer candidates');
    } finally {
      setTransferLoading(false);
    }
  };

  const handleCreateHRSubmit = async () => {
    if (!hrForm.fullName.trim() || !hrForm.email.trim() || !hrForm.mobile.trim() || !hrForm.password) {
      Alert.alert('Required', 'Please fill in Full Name, Email, Mobile, and Password.');
      return;
    }
    if (hrForm.password !== hrForm.confirmPassword) {
      Alert.alert('Mismatch', 'Passwords do not match.');
      return;
    }
    setCreateLoading(true);
    try {
      const res = await apiClient.post('/superadmin/create-admin', { ...hrForm, role: 'HR' });
      if (res.data?.success) {
        Alert.alert('Success', `HR Account Created!\nName: ${hrForm.fullName}\nEmail: ${hrForm.email}`);
        setCreateHRModalOpen(false);
        setHrForm({ fullName: '', email: '', mobile: '', password: '', confirmPassword: '', designation: 'HR Manager', department: 'Human Resources' });
        loadHRAccounts();
        setActiveTab('HR_TEAM');
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to create HR account');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleToggleHRBlock = (userId: string, currentStatus: string) => {
    const shouldBlock = currentStatus === 'active';
    const actionLabel = shouldBlock ? 'suspend' : 'activate';
    Alert.alert(
      `${shouldBlock ? 'Suspend' : 'Activate'} HR Account`,
      `Are you sure you want to ${actionLabel} this HR account?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: shouldBlock ? 'Suspend' : 'Activate',
          style: shouldBlock ? 'destructive' : 'default',
          onPress: async () => {
            try {
              const res = await apiClient.post('/superadmin/block-user', { userId, block: shouldBlock });
              if (res.data?.success) loadHRAccounts();
            } catch (err: any) {
              Alert.alert('Error', err.response?.data?.message || 'Action failed');
            }
          },
        },
      ]
    );
  };

  const handleDeleteHRAccount = (userId: string, name: string) => {
    Alert.alert(
      'Delete HR Account',
      `Are you sure you want to permanently delete ${name || 'this HR account'}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await apiClient.delete(`/superadmin/admins/${userId}`);
              if (res.data?.success) {
                Alert.alert('Deleted', 'HR account deleted successfully.');
                loadHRAccounts();
              }
            } catch (err: any) {
              Alert.alert('Error', err.response?.data?.message || 'Delete failed');
            }
          },
        },
      ]
    );
  };

  const handleAssignHR = async (candidateId: string, hr: any) => {
    const hrId = hr?.id || hr?._id;
    const hrName = hr?.fullName || hr?.full_name || hr?.email || '';
    try {
      const res = await apiClient.post(`/hr/candidates/${candidateId}/assign-hr`, {
        hr_id: hrId || null,
        hr_name: hrName || null,
      });
      if (res.data?.success) {
        setAssignHrCand(null);
        loadCandidates();
      }
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to assign candidate to HR');
    }
  };

  const loadKycQueue = useCallback(async () => {
    try {
      setKycLoading(true);
      const res = await apiClient.get('/hr/kyc/pending');
      const list = Array.isArray(res?.data?.data) ? res.data.data : Array.isArray(res?.data) ? res.data : [];
      setKycList(list);
    } catch (err: any) {
      console.warn('Failed to load employee KYC queue:', err);
    } finally {
      setKycLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'ACCOUNTS') loadKycQueue();
  }, [activeTab, loadKycQueue]);

  const handleVerifyKyc = (record: any, approve: boolean) => {
    const label = approve ? 'Verify' : 'Reject';
    Alert.alert(
      `${label} KYC`,
      `${label} KYC documents for ${record.full_name || 'this employee'}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: label,
          style: approve ? 'default' : 'destructive',
          onPress: async () => {
            try {
              setVerifyingId(record.id);
              await apiClient.post(`/hr/kyc/${record.id}/verify`, {
                kyc_status: approve ? 'VERIFIED' : 'REJECTED',
                pan_verified: approve,
                aadhaar_verified: approve,
                bank_verified: approve,
              });
              Alert.alert('Updated', `KYC ${approve ? 'verified' : 'rejected'} successfully.`);
              loadKycQueue();
            } catch (err: any) {
              Alert.alert('Failed', err.response?.data?.message || 'Could not update KYC status');
            } finally {
              setVerifyingId(null);
            }
          },
        },
      ]
    );
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadCandidates();
  };

  const openInterviewModal = (candidate: any) => {
    const cur = String(candidate.interview_status || '').toUpperCase();
    setSelectedCandidate(candidate);
    setInterviewStatus(cur === 'SELECTED' ? 'SELECTED' : cur === 'INTERVIEWED' ? 'INTERVIEWED' : 'INTERVIEW_PENDING');
    setInterviewDate(candidate.interview_date ? String(candidate.interview_date).split('T')[0] : new Date().toISOString().split('T')[0]);
    setInterviewRating(Number(candidate.interview_rating) || 4);
    setInterviewNotes(candidate.interview_feedback || '');
    setInterviewModalVisible(true);
  };

  const handleScheduleInterview = async () => {
    if (!selectedCandidate) return;
    setScheduling(true);
    try {
      await apiClient.post(`/hr/candidates/${selectedCandidate.id}/interview`, {
        interview_status: interviewStatus,
        interview_date: interviewDate || new Date().toISOString().split('T')[0],
        interview_rating: interviewRating,
        interview_feedback: interviewNotes.trim(),
      });
      setInterviewModalVisible(false);
      Alert.alert(
        'Updated',
        interviewStatus === 'SELECTED'
          ? `Selection recorded and notification email dispatched to ${selectedCandidate.full_name}.`
          : `Interview details saved for ${selectedCandidate.full_name}.`
      );
      loadCandidates();
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Could not save interview details');
    } finally {
      setScheduling(false);
    }
  };

  const openSelectModal = (candidate: any) => {
    setSelectModalCand(candidate);
    setSelectForm({
      offered_designation: candidate.offered_designation || candidate.target_role || candidate.current_designation || 'Sales Executive',
      offered_department: candidate.offered_department || 'Sales & Distribution',
      offered_salary: String(candidate.offered_salary || candidate.expected_salary || '25000'),
      expected_joining_date: candidate.expected_joining_date
        ? String(candidate.expected_joining_date).split('T')[0]
        : new Date().toISOString().split('T')[0],
      employment_type: candidate.employment_type || 'Full-time',
    });
  };

  const handleSelectCandidateSubmit = async () => {
    if (!selectModalCand) return;
    const salaryNum = parseFloat(selectForm.offered_salary);
    if (!selectForm.offered_salary || Number.isNaN(salaryNum) || salaryNum <= 0) {
      Alert.alert('Validation', 'Please enter a valid monthly offered salary.');
      return;
    }
    setSelecting(true);
    try {
      const res = await convertCandidateToEmployee(selectModalCand.id, {
        offered_designation: selectForm.offered_designation.trim() || 'Sales Executive',
        offered_department: selectForm.offered_department.trim() || 'Sales & Distribution',
        offered_salary: salaryNum,
        expected_joining_date: selectForm.expected_joining_date.trim() || undefined,
        employment_type: selectForm.employment_type,
      });
      const empId = res?.data?.employee_id || res?.employee_id;
      const tempPass = res?.data?.temp_password || res?.temp_password;
      setSelectModalCand(null);
      Alert.alert(
        'Candidate Onboarded',
        empId
          ? `Employee ID: ${empId}${tempPass ? `\nTemp Password: ${tempPass}` : ''}\n\nCredentials sent to ${selectModalCand.full_name}.\n\nThe account is now in ONBOARDING. It will become ACTIVE automatically once the employee submits all onboarding documents (PAN, Aadhaar, Bank proof, Video KYC) and they are approved.`
          : `${selectModalCand.full_name} is now onboarded for employee KYC.`
      );
      loadCandidates();
    } catch (err: any) {
      Alert.alert('Failed', err?.message || 'Could not select candidate');
    } finally {
      setSelecting(false);
    }
  };

  const openRejectModal = (candidate: any) => {
    setRejectModalCand(candidate);
    setRejectionReason('');
  };

  const handleRejectCandidateSubmit = async () => {
    if (!rejectModalCand) return;
    const reason = rejectionReason.trim() || 'Not meeting selection criteria';
    setRejecting(true);
    try {
      await rejectCandidate(rejectModalCand.id, reason);
      const name = rejectModalCand.full_name;
      setRejectModalCand(null);
      Alert.alert('Rejected', `${name}'s application has been rejected and archived.`);
      loadCandidates();
    } catch (err: any) {
      Alert.alert('Failed', err?.message || 'Could not reject candidate');
    } finally {
      setRejecting(false);
    }
  };

  // View candidate resume — GET /hr/candidates/:id/resume returns signed URL
  const handleViewResume = async (candidate: any) => {
    try {
      const res = await apiClient.get(`/hr/candidates/${candidate.id}/resume`);
      const url = res.data?.url || res.data?.data?.url;
      if (url) {
        await Linking.openURL(url);
      } else {
        Alert.alert('No Resume', 'No resume document found for this candidate.');
      }
    } catch (err: any) {
      Alert.alert('Failed', err.response?.data?.message || 'Could not load resume');
    }
  };

  const filteredCandidates = candidates.filter((c) => {
    const st = String(c.interview_status || c.status || '').toUpperCase();
    if (filterStage !== 'ALL' && st !== filterStage) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      const match =
        String(c.full_name || '').toLowerCase().includes(q) ||
        String(c.mobile_number || '').toLowerCase().includes(q) ||
        String(c.reference_code || '').toLowerCase().includes(q) ||
        String(c.email_id || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  const totalCands = filteredCandidates.length;
  const effCandSize = candPageSize === 'ALL' ? Math.max(totalCands, 1) : candPageSize;
  const candTotalPages = Math.max(1, Math.ceil(totalCands / effCandSize));
  const candSafePage = Math.min(candPage, candTotalPages);
  const pagedCandidates = candPageSize === 'ALL'
    ? filteredCandidates
    : filteredCandidates.slice((candSafePage - 1) * effCandSize, candSafePage * effCandSize);

  const filteredHRAccounts = hrAccounts.filter((hr) => {
    if (!hrSearchTerm.trim()) return true;
    const term = hrSearchTerm.trim().toLowerCase();
    return (
      String(hr.fullName || '').toLowerCase().includes(term) ||
      String(hr.email || '').toLowerCase().includes(term) ||
      String(hr.mobile || '').toLowerCase().includes(term) ||
      String(hr.employeeId || '').toLowerCase().includes(term)
    );
  });

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>HR & Candidate Pipeline</Text>
        </View>
        <TouchableOpacity
          style={styles.refreshBtn}
          onPress={() => {
            loadCandidates();
            if (isSuperAdmin) loadHRAccounts();
          }}
        >
          <Icon name="refresh-cw" size={17} color={colors.primary} />
        </TouchableOpacity>
        {!isSuperAdmin && (
          <TouchableOpacity
            style={[styles.logoutBtn, { marginLeft: 8 }]}
            onPress={async () => {
              await logout();
              router.replace('/(auth)/login');
            }}
            activeOpacity={0.7}
          >
            <Icon name="log-out" size={15} color={colors.text} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        style={styles.contentList}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { onRefresh(); if (isSuperAdmin) loadHRAccounts(); }} colors={[colors.primary]} />}
        contentContainerStyle={{ paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Super Admin Top Action Buttons */}
        {isSuperAdmin && (
          <View style={styles.topActionRow}>
            <TouchableOpacity style={styles.topActionSecondary} onPress={openTransferModal}>
              <Icon name="arrow-right" size={14} color={colors.primary} />
              <Text style={styles.topActionSecondaryText} numberOfLines={1}>Transfer Candidates</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.topActionPrimary} onPress={() => setCreateHRModalOpen(true)}>
              <Icon name="user-plus" size={14} color="#FFFFFF" />
              <Text style={styles.topActionPrimaryText} numberOfLines={1}>Provision HR Account</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Metric Summary Bar (Website Parity) */}
        <View style={styles.kpiGrid}>
          {[
            { label: 'Applications', value: candStats?.total_candidates ?? candidates.length, color: colors.primary },
            { label: 'New Registered', value: candStats?.registered ?? candidates.filter((c) => (c.interview_status || c.status || '').toUpperCase() === 'REGISTERED').length, color: colors.primary },
            { label: 'Interviewing', value: candStats?.interview_pending ?? candidates.filter((c) => (c.interview_status || c.status || '').toUpperCase().includes('INTERVIEW')).length, color: '#D97706' },
            { label: 'Selected', value: candStats?.selected ?? candidates.filter((c) => (c.interview_status || c.status || '').toUpperCase() === 'SELECTED').length, color: colors.primary },
            { label: 'Rejected', value: candStats?.rejected ?? candidates.filter((c) => (c.interview_status || c.status || '').toUpperCase() === 'REJECTED').length, color: '#EF4444' },
            { label: 'Onboarded', value: candStats?.converted ?? candidates.filter((c) => (c.interview_status || c.status || '').toUpperCase() === 'EMPLOYEE_CREATED').length, color: '#6366F1' },
            ...(isSuperAdmin ? [{ label: 'HR Managers', value: hrAccounts.length, color: colors.primary }] : []),
          ].map((st) => (
            <View key={st.label} style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>{st.label}</Text>
              <Text style={[styles.kpiValue, { color: st.color }]}>{st.value}</Text>
            </View>
          ))}
        </View>

        {/* Module Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: spacing.sm }} contentContainerStyle={styles.moduleTabRow}>
          {([
            { key: 'RECRUITMENT', label: `Candidate Pipeline (${candStats?.total_candidates ?? candidates.length})`, icon: 'user-plus' },
            ...(isSuperAdmin ? [{ key: 'HR_TEAM', label: `HR Directory (${hrAccounts.length})`, icon: 'users' }] : []),
            { key: 'ACCOUNTS', label: 'Employee KYC Queue', icon: 'shield' },
          ] as const).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.moduleTab, active && styles.moduleTabActive]}
                onPress={() => setActiveTab(tab.key as any)}
              >
                <Icon name={tab.icon as any} size={14} color={active ? '#FFFFFF' : colors.textMid} />
                <Text style={[styles.moduleTabText, active && styles.moduleTabTextActive]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {activeTab === 'RECRUITMENT' ? (
          <>
            {/* Search & Status Filters */}
            <View style={styles.searchBox}>
              <Icon name="search" size={16} color={colors.textLight} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search by candidate name, mobile, reference code..."
                placeholderTextColor={colors.textLight}
                value={searchTerm}
                onChangeText={(t) => { setSearchTerm(t); setCandPage(1); }}
              />
              {searchTerm.length > 0 && (
                <TouchableOpacity onPress={() => { setSearchTerm(''); setCandPage(1); }}>
                  <Icon name="x" size={15} color={colors.textLight} />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: spacing.sm }} contentContainerStyle={{ gap: 6 }}>
              {['ALL', 'REGISTERED', 'INTERVIEW_PENDING', 'INTERVIEWED', 'SELECTED', 'REJECTED', 'EMPLOYEE_CREATED'].map((st) => (
                <TouchableOpacity
                  key={st}
                  style={[styles.stageBtn, filterStage === st && [styles.activeStageBtn, { backgroundColor: brandColor, borderColor: brandColor }]]}
                  onPress={() => { setFilterStage(st); setCandPage(1); }}
                >
                  <Text style={[styles.stageBtnText, filterStage === st && styles.activeStageBtnText]}>
                    {st === 'ALL' ? 'All Applications' : st === 'EMPLOYEE_CREATED' ? 'Onboarded' : st.replace('_', ' ')}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Candidates List */}
            {loading ? (
              <View style={styles.centered}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={styles.loadingText}>{i18n.t('hr_dashboard.fetching_candidates','Fetching candidates...')} </Text>
              </View>
            ) : pagedCandidates.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Icon name="users" size={48} color={colors.textLight} />
                <Text style={styles.emptyTitle}>{i18n.t('hr_dashboard.no_candidates_found','No Candidates Found')} </Text>
                <Text style={styles.emptyDesc}>{i18n.t('hr_dashboard.new_career_applicants_will_appear_here','New career applicants will appear here.')} </Text>
              </View>
            ) : (
              <>
                {pagedCandidates.map((cand) => {
                  const candStatus = String(cand.interview_status || cand.status || 'REGISTERED').toUpperCase();
                  const UNASSIGNED_HR = ['Other', 'Other HR / Reference', ''];
                  const isUnassigned = !cand.assigned_hr_id && UNASSIGNED_HR.includes(cand.selected_hr || '');
                  return (
                    <Card key={cand.id} style={styles.candCard}>
                      <View style={styles.cardHeader}>
                        <View style={styles.avatar}>
                          <Text style={styles.avatarText}>
                            {(cand.full_name || 'C').charAt(0).toUpperCase()}
                          </Text>
                        </View>
                        <View style={{ flex: 1, marginLeft: spacing.sm }}>
                          <Text style={styles.candName}>{cand.full_name}</Text>
                          <Text style={[styles.candRole, { color: colors.primary, fontWeight: '700' }]}>
                            {cand.reference_code || cand.id?.substring(0, 8)} • {cand.target_role || 'Sales Associate'}
                          </Text>
                        </View>
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{candStatus === 'EMPLOYEE_CREATED' ? 'ONBOARDED' : candStatus.replace('_', ' ')}</Text>
                        </View>
                      </View>

                      <View style={styles.metaRow}>
                        <Text style={styles.metaText}>Mobile: {cand.mobile_number || '—'}</Text>
                        <Text style={styles.metaText}>Qual: {cand.highest_qualification || '—'}</Text>
                        <Text style={styles.metaText}>Exp: {cand.experience_type || 'Fresher'}</Text>
                      </View>

                      <View style={[styles.metaRow, { marginTop: 4 }]}>
                        <Text style={styles.metaText}>
                          Assigned HR: <Text style={{ fontWeight: '700', color: colors.text }}>{cand.assigned_hr_name || cand.hr_name || cand.selected_hr || 'Unassigned'}</Text>
                        </Text>
                      </View>

                      {/* Actions */}
                      <View style={[styles.actionBtnRow, { flexWrap: 'wrap' }]}>
                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                          onPress={() => setViewCandModal(cand)}
                        >
                          <Icon name="eye" size={13} color="#fff" />
                          <Text style={styles.actionBtnText}>Review</Text>
                        </TouchableOpacity>

                        {isSuperAdmin && isUnassigned && (
                          <TouchableOpacity
                            style={[styles.actionBtn, { backgroundColor: '#6366F1' }]}
                            onPress={() => setAssignHrCand(cand)}
                          >
                            <Icon name="user-plus" size={13} color="#fff" />
                            <Text style={styles.actionBtnText}>Assign HR</Text>
                          </TouchableOpacity>
                        )}

                        {!isSuperAdmin && !['EMPLOYEE_CREATED', 'REJECTED'].includes(candStatus) && (
                          <>
                            <TouchableOpacity
                              style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                              onPress={() => openInterviewModal(cand)}
                            >
                              <Icon name="calendar" size={13} color="#fff" />
                              <Text style={styles.actionBtnText}>Interview</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
                              onPress={() => openSelectModal(cand)}
                            >
                              <Icon name="check" size={13} color="#fff" />
                              <Text style={styles.actionBtnText}>Onboard</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.actionBtn, { backgroundColor: '#EF4444' }]}
                              onPress={() => openRejectModal(cand)}
                            >
                              <Icon name="x" size={13} color="#fff" />
                              <Text style={styles.actionBtnText}>Reject</Text>
                            </TouchableOpacity>
                          </>
                        )}

                        <TouchableOpacity
                          style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                          onPress={() => handleViewResume(cand)}
                        >
                          <Icon name="file-text" size={13} color="#fff" />
                          <Text style={styles.actionBtnText}>Resume</Text>
                        </TouchableOpacity>
                      </View>
                    </Card>
                  );
                })}

                {/* Pagination */}
                <View style={styles.paginationRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Show:</Text>
                    {([10, 15, 25, 50, 'ALL'] as const).map((n) => (
                      <TouchableOpacity
                        key={String(n)}
                        onPress={() => { setCandPageSize(n); setCandPage(1); }}
                        style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: candPageSize === n ? colors.primary : (isDark ? '#1E293B' : '#E2E8F0') }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: candPageSize === n ? '#fff' : colors.text }}>{n === 'ALL' ? 'All' : n}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>Page {candSafePage} of {candTotalPages} • {totalCands}</Text>
                  {candPageSize !== 'ALL' && candTotalPages > 1 && (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TouchableOpacity disabled={candSafePage <= 1} onPress={() => setCandPage((p) => Math.max(1, p - 1))} style={[styles.pageBtn, candSafePage <= 1 && styles.pageBtnDisabled]}>
                        <Text style={{ color: candSafePage <= 1 ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Prev</Text>
                      </TouchableOpacity>
                      <TouchableOpacity disabled={candSafePage >= candTotalPages} onPress={() => setCandPage((p) => Math.min(candTotalPages, p + 1))} style={[styles.pageBtn, candSafePage >= candTotalPages && styles.pageBtnDisabled]}>
                        <Text style={{ color: candSafePage >= candTotalPages ? colors.textLight : '#fff', fontWeight: '700', fontSize: 12 }}>Next</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </>
            )}
          </>
        ) : activeTab === 'HR_TEAM' ? (
          <>
            <View style={styles.searchBox}>
              <Icon name="search" size={16} color={colors.textLight} />
              <TextInput
                style={styles.searchInput}
                placeholder="Filter HR manager by name, email, employee ID..."
                placeholderTextColor={colors.textLight}
                value={hrSearchTerm}
                onChangeText={setHrSearchTerm}
              />
              {hrSearchTerm.length > 0 && (
                <TouchableOpacity onPress={() => setHrSearchTerm('')}>
                  <Icon name="x" size={15} color={colors.textLight} />
                </TouchableOpacity>
              )}
            </View>

            {hrLoading ? (
              <View style={styles.centered}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={styles.loadingText}>Loading HR directory...</Text>
              </View>
            ) : filteredHRAccounts.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Icon name="users" size={48} color={colors.textLight} />
                <Text style={styles.emptyTitle}>No HR Manager Accounts</Text>
                <Text style={styles.emptyDesc}>Tap "Provision HR Account" to create an HR account.</Text>
              </View>
            ) : (
              filteredHRAccounts.map((hr) => {
                const isHrActive = hr.status === 'active' || hr.isActive;
                return (
                  <Card key={hr.id || hr._id} style={styles.candCard}>
                    <View style={styles.cardHeader}>
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{(hr.fullName || 'H').charAt(0).toUpperCase()}</Text>
                      </View>
                      <View style={{ flex: 1, marginLeft: spacing.sm }}>
                        <Text style={styles.candName}>{hr.fullName || 'HR Manager'}</Text>
                        <Text style={[styles.candRole, { color: colors.primary, fontWeight: '700' }]}>
                          {hr.employeeId || '—'} • {hr.designation || 'HR Manager'}
                        </Text>
                      </View>
                      <View style={[styles.badge, { backgroundColor: isHrActive ? '#DCFCE7' : '#FEE2E2' }]}>
                        <Text style={[styles.badgeText, { color: isHrActive ? '#166534' : '#991B1B' }]}>
                          {isHrActive ? 'ACTIVE' : 'SUSPENDED'}
                        </Text>
                      </View>
                    </View>

                    <View style={[styles.metaRow, { flexDirection: 'column', gap: 4 }]}>
                      <Text style={styles.metaText}>Email: {hr.email || '—'}</Text>
                      <Text style={styles.metaText}>Mobile: {hr.mobile || '—'} • Dept: {hr.department || 'Human Resources'}</Text>
                    </View>

                    <View style={styles.actionBtnRow}>
                      <TouchableOpacity
                        style={[styles.actionBtn, { backgroundColor: isHrActive ? '#F59E0B' : '#10B981' }]}
                        onPress={() => handleToggleHRBlock(hr.id || hr._id, hr.status)}
                      >
                        <Icon name={isHrActive ? 'pause-circle' : 'check-circle'} size={13} color="#fff" />
                        <Text style={styles.actionBtnText}>{isHrActive ? 'Suspend' : 'Activate'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.actionBtn, { backgroundColor: '#EF4444' }]}
                        onPress={() => handleDeleteHRAccount(hr.id || hr._id, hr.fullName)}
                      >
                        <Icon name="trash-2" size={13} color="#fff" />
                        <Text style={styles.actionBtnText}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </Card>
                );
              })
            )}
          </>
        ) : (
          <>
            {kycLoading && kycList.length === 0 ? (
              <View style={styles.centered}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={styles.loadingText}>{i18n.t('hr_dashboard.fetching_kyc_queue','Fetching KYC queue...')} </Text>
              </View>
            ) : kycList.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Icon name="shield" size={48} color={colors.textLight} />
                <Text style={styles.emptyTitle}>{i18n.t('hr_dashboard.no_pending_kyc','No Pending KYC')} </Text>
                <Text style={styles.emptyDesc}>{i18n.t('hr_dashboard.employee_kyc_submissions_awaiting_review_will_ap','Employee KYC submissions awaiting review will appear here.')} </Text>
              </View>
            ) : (
              kycList.map((rec) => (
                <Card key={rec.id} style={styles.candCard}>
                  <View style={styles.cardHeader}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {(rec.full_name || 'E').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1, marginLeft: spacing.sm }}>
                      <Text style={styles.candName}>{rec.full_name || 'Employee'}</Text>
                      <Text style={styles.candRole}>
                        {rec.emp_code || rec.employee_id} • {rec.designation || 'Employee'}
                      </Text>
                    </View>
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{(rec.kyc_status || 'PENDING').toUpperCase()}</Text>
                    </View>
                  </View>

                  <View style={styles.actionBtnRow}>
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
                      onPress={() => handleVerifyKyc(rec, true)}
                      disabled={verifyingId === rec.id}
                    >
                      {verifyingId === rec.id ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <>
                          <Icon name="check" size={14} color="#fff" />
                          <Text style={styles.actionBtnText}>{i18n.t('hr_dashboard.verify_kyc','Verify KYC')} </Text>
                        </>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: '#EF4444' }]}
                      onPress={() => handleVerifyKyc(rec, false)}
                      disabled={verifyingId === rec.id}
                    >
                      <Icon name="x" size={14} color="#fff" />
                      <Text style={styles.actionBtnText}>{i18n.t('hr_dashboard.reject','Reject')} </Text>
                    </TouchableOpacity>
                  </View>
                </Card>
              ))
            )}
          </>
        )}
      </ScrollView>

      {/* Schedule / Evaluation Interview Modal */}
      <Modal visible={interviewModalVisible} transparent animationType="fade" onRequestClose={() => setInterviewModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <Text style={styles.modalTitle}>{i18n.t('hr_dashboard.schedule_interview','Interview Evaluation')} </Text>
            <Text style={styles.modalSub}>
              Update stage, rating, and notes for {selectedCandidate?.full_name}.
            </Text>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.inputLabel}>Interview Stage</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: spacing.md }}>
                {(['INTERVIEW_PENDING', 'INTERVIEWED', 'SELECTED'] as const).map((st) => {
                  const sel = interviewStatus === st;
                  return (
                    <TouchableOpacity
                      key={st}
                      style={[styles.stageBtn, { flex: 1 }, sel && { backgroundColor: brandColor, borderColor: brandColor }]}
                      onPress={() => setInterviewStatus(st)}
                    >
                      <Text style={[styles.stageBtnText, sel && styles.activeStageBtnText]}>
                        {st === 'INTERVIEW_PENDING' ? 'Pending' : st === 'INTERVIEWED' ? 'Interviewed' : 'Selected'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.inputLabel}>{i18n.t('hr_dashboard.interview_date_yyyy_mm_dd','Interview Date (YYYY-MM-DD)')} </Text>
              <TextInput
                style={styles.modalInput}
                value={interviewDate}
                onChangeText={setInterviewDate}
                placeholder={i18n.t('hr_dashboard.e_g_2026_10_06','e.g. 2026-10-06')}
                placeholderTextColor={colors.textLight}
              />

              <Text style={styles.inputLabel}>Rating ({interviewRating}/5)</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: spacing.md }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <TouchableOpacity key={n} onPress={() => setInterviewRating(n)}>
                    <Icon name={n <= interviewRating ? 'star' : 'star-outline'} size={24} color="#F59E0B" />
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.inputLabel}>{i18n.t('hr_dashboard.interviewer_notes_instructions','Interviewer Notes / Instructions')} </Text>
              <TextInput
                style={[styles.modalInput, { height: 70, textAlignVertical: 'top' }]}
                value={interviewNotes}
                onChangeText={setInterviewNotes}
                placeholder={i18n.t('hr_dashboard.e_g_telephonic_round_video_kyc_test','e.g. Telephonic round / Video KYC test')}
                placeholderTextColor={colors.textLight}
                multiline
                numberOfLines={3}
              />
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setInterviewModalVisible(false)}
                disabled={scheduling}
              >
                <Text style={styles.modalCancelText}>{i18n.t('hr_dashboard.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalConfirmBtn, { backgroundColor: brandColor }]}
                onPress={handleScheduleInterview}
                disabled={scheduling}
              >
                {scheduling ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalConfirmText}>{i18n.t('hr_dashboard.confirm_schedule','Save Evaluation')} </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Select & Onboard Candidate Modal */}
      <Modal visible={!!selectModalCand} transparent animationType="slide" onRequestClose={() => setSelectModalCand(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <Text style={styles.modalTitle}>Select & Onboard Candidate</Text>
            <Text style={styles.modalSub}>
              Generate Employee ID & login credentials for {selectModalCand?.full_name}.
            </Text>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.inputLabel}>Offered Designation *</Text>
              <TextInput
                style={styles.modalInput}
                value={selectForm.offered_designation}
                onChangeText={(v) => setSelectForm((p) => ({ ...p, offered_designation: v }))}
                placeholder="e.g. Sales Executive / TC"
                placeholderTextColor={colors.textLight}
              />
              <Text style={styles.inputLabel}>Department *</Text>
              <TextInput
                style={styles.modalInput}
                value={selectForm.offered_department}
                onChangeText={(v) => setSelectForm((p) => ({ ...p, offered_department: v }))}
                placeholder="Sales & Distribution"
                placeholderTextColor={colors.textLight}
              />
              <Text style={styles.inputLabel}>Offered Monthly Salary (₹) *</Text>
              <TextInput
                style={styles.modalInput}
                keyboardType="numeric"
                value={selectForm.offered_salary}
                onChangeText={(v) => setSelectForm((p) => ({ ...p, offered_salary: v }))}
                placeholder="25000"
                placeholderTextColor={colors.textLight}
              />
              <Text style={styles.inputLabel}>Expected Joining Date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.modalInput}
                value={selectForm.expected_joining_date}
                onChangeText={(v) => setSelectForm((p) => ({ ...p, expected_joining_date: v }))}
                placeholder="2026-12-15"
                placeholderTextColor={colors.textLight}
              />
              <Text style={styles.inputLabel}>Employment Type</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: spacing.md }}>
                {['Full-time', 'Part-time', 'Contract', 'Internship'].map((t) => {
                  const sel = selectForm.employment_type === t;
                  return (
                    <TouchableOpacity
                      key={t}
                      style={[styles.stageBtn, { flex: 0 }, sel && { backgroundColor: brandColor, borderColor: brandColor }]}
                      onPress={() => setSelectForm((p) => ({ ...p, employment_type: t }))}
                    >
                      <Text style={[styles.stageBtnText, sel && styles.activeStageBtnText]}>{t}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setSelectModalCand(null)} disabled={selecting}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: '#10B981' }]} onPress={handleSelectCandidateSubmit} disabled={selecting}>
                {selecting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmText}>Onboard Candidate</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Reject Candidate Modal */}
      <Modal visible={!!rejectModalCand} transparent animationType="fade" onRequestClose={() => setRejectModalCand(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Reject Candidate</Text>
            <Text style={styles.modalSub}>
              Reject {rejectModalCand?.full_name}'s application and send notification email.
            </Text>
            <Text style={styles.inputLabel}>Rejection Reason</Text>
            <TextInput
              style={[styles.modalInput, { height: 76, textAlignVertical: 'top' }]}
              value={rejectionReason}
              onChangeText={setRejectionReason}
              placeholder="Not meeting selection criteria"
              placeholderTextColor={colors.textLight}
              multiline
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setRejectModalCand(null)} disabled={rejecting}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalConfirmBtn, { backgroundColor: '#EF4444' }]} onPress={handleRejectCandidateSubmit} disabled={rejecting}>
                {rejecting ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmText}>Confirm Reject</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Candidate Review Modal */}
      <Modal visible={!!viewCandModal} transparent animationType="fade" onRequestClose={() => setViewCandModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <Text style={styles.modalTitle}>{viewCandModal?.full_name}</Text>
            <Text style={[styles.modalSub, { color: colors.primary, fontWeight: '700' }]}>
              {viewCandModal?.reference_code} • {(viewCandModal?.interview_status || viewCandModal?.status || 'REGISTERED').replace('_', ' ')}
            </Text>
            <ScrollView style={{ maxHeight: 340 }}>
              {[
                ['Mobile', viewCandModal?.mobile_number],
                ['Email', viewCandModal?.email_id],
                ['Target Role', viewCandModal?.target_role],
                ['Qualification', viewCandModal?.highest_qualification],
                ['Passing Year', viewCandModal?.passing_year],
                ['Experience', viewCandModal?.experience_type || 'Fresher'],
                ['Assigned HR', viewCandModal?.assigned_hr_name || viewCandModal?.hr_name || viewCandModal?.selected_hr || 'Unassigned'],
                ['Expected Salary', viewCandModal?.expected_salary ? `₹${Number(viewCandModal.expected_salary).toLocaleString('en-IN')}` : '—'],
                ['City', viewCandModal?.city || viewCandModal?.current_city],
              ].map(([k, v]) => (
                <View key={String(k)} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <Text style={{ fontSize: 12, color: colors.textLight, fontWeight: '600' }}>{k}</Text>
                  <Text style={{ fontSize: 12, color: colors.text, fontWeight: '700' }}>{v || '—'}</Text>
                </View>
              ))}
            </ScrollView>
            <View style={[styles.modalActions, { marginTop: 12 }]}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setViewCandModal(null)}>
                <Text style={styles.modalCancelText}>Close</Text>
              </TouchableOpacity>
              {viewCandModal && (
                <TouchableOpacity style={styles.modalConfirmBtn} onPress={() => handleViewResume(viewCandModal)}>
                  <Text style={styles.modalConfirmText}>View Resume</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* Assign HR Modal (Super Admin) */}
      <Modal visible={!!assignHrCand} transparent animationType="fade" onRequestClose={() => setAssignHrCand(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Assign Candidate to HR</Text>
            <Text style={styles.modalSub}>Select an HR manager for {assignHrCand?.full_name}.</Text>
            <ScrollView style={{ maxHeight: 260 }}>
              {hrAccounts.length === 0 ? (
                <Text style={{ color: colors.textMid, fontSize: 13 }}>No HR accounts available.</Text>
              ) : (
                hrAccounts.map((hr) => (
                  <TouchableOpacity
                    key={hr.id || hr._id}
                    style={[styles.hrSelectRow, { borderColor: colors.border, backgroundColor: colors.bg }]}
                    onPress={() => assignHrCand && handleAssignHR(assignHrCand.id, hr)}
                  >
                    <Icon name="user-check" size={16} color={colors.primary} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{hr.fullName || hr.email}</Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setAssignHrCand(null)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Provision HR Account Modal (Super Admin) */}
      <Modal visible={createHRModalOpen} transparent animationType="slide" onRequestClose={() => setCreateHRModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <Text style={styles.modalTitle}>Provision HR Account</Text>
            <Text style={styles.modalSub}>Create a new HR Manager account with portal access.</Text>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {([
                ['fullName', 'Full Name *', 'e.g. Priya Sharma', 'default'],
                ['email', 'Email Address *', 'e.g. hr@gharkapaisa.in', 'email-address'],
                ['mobile', 'Mobile Number *', '10-digit mobile', 'phone-pad'],
                ['designation', 'Designation', 'HR Manager', 'default'],
                ['department', 'Department', 'Human Resources', 'default'],
                ['password', 'Password *', 'Enter password', 'default'],
                ['confirmPassword', 'Confirm Password *', 'Re-enter password', 'default'],
              ] as const).map(([key, label, ph, kb]) => (
                <View key={key}>
                  <Text style={styles.inputLabel}>{label}</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder={ph}
                    placeholderTextColor={colors.textLight}
                    keyboardType={kb as any}
                    secureTextEntry={key === 'password' || key === 'confirmPassword'}
                    value={(hrForm as any)[key]}
                    onChangeText={(t) => setHrForm((prev) => ({ ...prev, [key]: t }))}
                  />
                </View>
              ))}
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setCreateHRModalOpen(false)} disabled={createLoading}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirmBtn} onPress={handleCreateHRSubmit} disabled={createLoading}>
                {createLoading ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.modalConfirmText}>Create HR</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Transfer Candidates Modal (Super Admin) */}
      <Modal visible={transferModalOpen} transparent animationType="slide" onRequestClose={() => setTransferModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '90%' }]}>
            <Text style={styles.modalTitle}>Transfer Candidates Between HRs</Text>
            <Text style={styles.modalSub}>Reassign all or selected candidate applications to an active HR.</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              <TouchableOpacity
                style={[styles.hrSelectRow, { borderColor: transferForm.orphaned_only ? colors.primary : colors.border, backgroundColor: transferForm.orphaned_only ? '#EA580C15' : colors.bg }]}
                onPress={() => {
                  setTransferForm((p) => ({ ...p, orphaned_only: !p.orphaned_only }));
                  setSelectedCandidateIds([]);
                  setTransferPreview(null);
                }}
              >
                <Icon name={transferForm.orphaned_only ? 'check-square' : 'square'} size={16} color={colors.primary} />
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Fix Orphaned Candidates Only</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.hrSelectRow, { borderColor: transferForm.include_closed ? colors.primary : colors.border, backgroundColor: transferForm.include_closed ? '#EA580C15' : colors.bg, marginTop: 6 }]}
                onPress={() => {
                  setTransferForm((p) => ({ ...p, include_closed: !p.include_closed }));
                  setTransferPreview(null);
                }}
              >
                <Icon name={transferForm.include_closed ? 'check-square' : 'square'} size={16} color={colors.primary} />
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>
                  Include closed candidates (Rejected / Suspended / Onboarded)
                </Text>
              </TouchableOpacity>

              {!transferForm.orphaned_only && (
                <>
                  <Text style={styles.inputLabel}>From Source HR:</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                    {hrAccounts.map((hr) => {
                      const id = String(hr.id || hr._id);
                      const sel = transferForm.from_hr_id === id;
                      return (
                        <TouchableOpacity
                          key={id}
                          style={[styles.stageBtn, { flex: 0 }, sel && styles.activeStageBtn]}
                          onPress={() => {
                            setTransferForm((p) => ({ ...p, from_hr_id: id }));
                            setSelectedCandidateIds([]);
                            setSourceCandSearch('');
                            setTransferPreview(null);
                          }}
                        >
                          <Text style={[styles.stageBtnText, sel && styles.activeStageBtnText]}>
                            {hr.fullName || hr.full_name || hr.email}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              <Text style={styles.inputLabel}>To Target Active HR:</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {(activeHrList.length ? activeHrList : hrAccounts).map((hr) => {
                  const id = String(hr.id || hr._id);
                  const sel = transferForm.to_hr_id === id;
                  return (
                    <TouchableOpacity
                      key={id}
                      style={[styles.stageBtn, { flex: 0 }, sel && styles.activeStageBtn]}
                      onPress={() => {
                        setTransferForm((p) => ({ ...p, to_hr_id: id }));
                        setTransferPreview(null);
                      }}
                    >
                      <Text style={[styles.stageBtnText, sel && styles.activeStageBtnText]}>
                        {hr.full_name || hr.fullName || hr.email}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Multi-select candidate applications for chosen Source HR */}
              {!transferForm.orphaned_only && !!transferForm.from_hr_id && (() => {
                const q = sourceCandSearch.trim().toLowerCase();
                const visibleCandidates = sourceHrCandidates.filter((c: any) => {
                  if (!q) return true;
                  return [c.full_name, c.reference_code, c.mobile_number, c.email_id, c.target_role, c.interview_status]
                    .filter(Boolean)
                    .some((v) => String(v).toLowerCase().includes(q));
                });
                const allVisibleSelected =
                  visibleCandidates.length > 0 &&
                  visibleCandidates.every((c: any) => selectedCandidateIds.includes(String(c.id)));

                return (
                  <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 10, backgroundColor: colors.bg, marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.text }}>
                          Select Applications ({selectedCandidateIds.length}/{sourceHrCandidates.length})
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textLight }}>
                          Only this HR's applications. Leave none selected to move all.
                        </Text>
                      </View>
                      {visibleCandidates.length > 0 && (
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <TouchableOpacity
                            onPress={() => {
                              if (allVisibleSelected) {
                                const visSet = new Set(visibleCandidates.map((c: any) => String(c.id)));
                                setSelectedCandidateIds((prev) => prev.filter((id) => !visSet.has(id)));
                              } else {
                                setSelectedCandidateIds((prev) =>
                                  Array.from(new Set([...prev, ...visibleCandidates.map((c: any) => String(c.id))]))
                                );
                              }
                              setTransferPreview(null);
                            }}
                            style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.text }}>
                              {allVisibleSelected ? 'Unselect All' : 'Select All'}
                            </Text>
                          </TouchableOpacity>
                          {selectedCandidateIds.length > 0 && (
                            <TouchableOpacity
                              onPress={() => { setSelectedCandidateIds([]); setTransferPreview(null); }}
                              style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textLight }}>Clear</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}
                    </View>

                    {sourceHrCandidates.length > 0 && (
                      <TextInput
                        value={sourceCandSearch}
                        onChangeText={setSourceCandSearch}
                        placeholder="Search candidate name, code, mobile..."
                        placeholderTextColor={colors.textLight}
                        style={{
                          borderWidth: 1,
                          borderColor: colors.border,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          fontSize: 12,
                          color: colors.text,
                          backgroundColor: colors.card,
                          marginBottom: 8,
                        }}
                      />
                    )}

                    {sourceCandLoading ? (
                      <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 14 }} />
                    ) : visibleCandidates.length === 0 ? (
                      <Text style={{ fontSize: 12, color: colors.textLight, textAlign: 'center', paddingVertical: 10 }}>
                        {sourceHrCandidates.length === 0
                          ? 'No matching candidate applications found for this HR.'
                          : 'No applications match your search.'}
                      </Text>
                    ) : (
                      <ScrollView nestedScrollEnabled style={{ maxHeight: 190 }}>
                        {visibleCandidates.map((cand: any) => {
                          const cid = String(cand.id);
                          const checked = selectedCandidateIds.includes(cid);
                          return (
                            <TouchableOpacity
                              key={cid}
                              onPress={() => {
                                setSelectedCandidateIds((prev) =>
                                  prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
                                );
                                setTransferPreview(null);
                              }}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 8,
                                paddingVertical: 7,
                                paddingHorizontal: 8,
                                borderRadius: 8,
                                marginBottom: 5,
                                borderWidth: 1,
                                borderColor: checked ? colors.primary : colors.border,
                                backgroundColor: checked ? `${colors.primary}15` : colors.card,
                              }}
                            >
                              <Icon name={checked ? 'check-square' : 'square'} size={16} color={checked ? colors.primary : colors.textLight} />
                              <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                                  {cand.full_name || 'Candidate'} {cand.reference_code ? `(${cand.reference_code})` : ''}
                                </Text>
                                <Text style={{ fontSize: 11, color: colors.textLight }} numberOfLines={1}>
                                  {[cand.mobile_number, cand.target_role].filter(Boolean).join(' • ') || 'Candidate Application'}
                                </Text>
                              </View>
                              <Text style={{ fontSize: 10, fontWeight: '800', color: colors.primary }}>
                                {cand.interview_status || 'PENDING'}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    )}
                  </View>
                );
              })()}

              {transferPreview && (
                <View style={{ padding: 10, borderRadius: 8, backgroundColor: '#EA580C15', marginBottom: 10 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                    Preview: {transferPreview.would_transfer ?? transferPreview.matched_count ?? transferPreview.count ?? 0} candidate(s) would move to {transferPreview.to_hr?.name || 'target HR'}.
                  </Text>
                </View>
              )}
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setTransferModalOpen(false)} disabled={transferLoading}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalCancelBtn, { borderWidth: 1, borderColor: colors.primary }]} onPress={() => runCandidateTransfer(true)} disabled={transferLoading}>
                <Text style={[styles.modalCancelText, { color: colors.primary }]}>
                  {selectedCandidateIds.length > 0 ? `Preview (${selectedCandidateIds.length})` : 'Preview'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirmBtn} onPress={() => runCandidateTransfer(false)} disabled={transferLoading}>
                {transferLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalConfirmText}>
                    {selectedCandidateIds.length > 0 ? `Transfer (${selectedCandidateIds.length})` : 'Transfer All'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    backgroundColor: colors.card,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    marginRight: spacing.sm,
    padding: 4,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.text,
  },
  refreshBtn: {
    padding: 7,
    borderRadius: 8,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgTertiary,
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
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  topActionSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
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
    backgroundColor: colors.primary,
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
  kpiCard: {
    width: '48.5%',
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kpiValue: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
    marginTop: 2,
  },
  kpiLabel: {
    fontSize: 11,
    color: colors.textLight,
    fontWeight: '600',
  },
  moduleTabRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  moduleTab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  moduleTabActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  moduleTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMid,
  },
  moduleTabTextActive: {
    color: '#FFFFFF',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: spacing.sm,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    padding: 0,
  },
  stageBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  activeStageBtn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  stageBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMid,
  },
  activeStageBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  loadingText: {
    marginTop: spacing.md,
    fontSize: 13,
    color: colors.textMid,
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
    color: colors.text,
    marginTop: spacing.md,
  },
  emptyDesc: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
    textAlign: 'center',
  },
  candCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#EA580C18',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.primary,
  },
  candName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  candRole: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 1,
  },
  badge: {
    backgroundColor: '#EA580C15',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primary,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: colors.bgTertiary,
    padding: spacing.xs + 2,
    borderRadius: 6,
  },
  metaText: {
    fontSize: 11,
    color: colors.textMid,
  },
  actionBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    minWidth: 85,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    flexWrap: 'wrap',
    gap: 8,
  },
  pageBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: colors.primary,
  },
  pageBtnDisabled: {
    backgroundColor: isDark ? '#1E293B' : '#E2E8F0',
  },
  hrSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: 8,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  modalSub: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
    marginBottom: spacing.md,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    marginBottom: spacing.md,
    color: colors.text,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: 6,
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
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
  },
  modalConfirmText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
