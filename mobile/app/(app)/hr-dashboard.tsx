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
import { colors } from '../../theme/colors';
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
  const { colors } = useTheme();
  const { logout } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [filterStage, setFilterStage] = useState('ALL');
  const [activeTab, setActiveTab] = useState<'RECRUITMENT' | 'ACCOUNTS'>('RECRUITMENT');
  const [kycList, setKycList] = useState<any[]>([]);
  const [kycLoading, setKycLoading] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  // Interview Schedule Modal
  const [interviewModalVisible, setInterviewModalVisible] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState<any>(null);
  const [interviewDate, setInterviewDate] = useState(new Date().toISOString().split('T')[0]);
  const [interviewNotes, setInterviewNotes] = useState('');
  const [scheduling, setScheduling] = useState(false);

  const [candStats, setCandStats] = useState<any>(null);

  const loadCandidates = useCallback(async () => {
    try {
      setLoading(true);
      const [listRes, statsRes] = await Promise.allSettled([
        fetchCandidatesList(),
        apiClient.get('/hr/candidates/stats'),
      ]);
      if (statsRes.status === 'fulfilled') {
        setCandStats(statsRes.value?.data?.data || statsRes.value?.data || null);
      }
      if (listRes.status === 'fulfilled') {
        const res: any = listRes.value;
        const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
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

  const handleScheduleInterview = async () => {
    if (!selectedCandidate) return;
    setScheduling(true);
    try {
      await apiClient.post(`/hr/candidates/${selectedCandidate.id}/interview`, {
        interview_date: interviewDate,
        notes: interviewNotes.trim(),
      });
      setInterviewModalVisible(false);
      Alert.alert('Scheduled', `Interview scheduled for ${selectedCandidate.full_name}`);
      loadCandidates();
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Could not schedule interview');
    } finally {
      setScheduling(false);
    }
  };

  const handleSelectCandidate = async (candidate: any) => {
    Alert.alert(
      'Select & Convert Candidate',
      `Approve ${candidate.full_name} for joining?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Select Candidate',
          onPress: async () => {
            try {
              await convertCandidateToEmployee(candidate.id, {
                designation: candidate.target_role || 'TC',
                offeredSalary: candidate.expected_salary || 18000,
              });
              Alert.alert('Selected', `${candidate.full_name} is now approved for employee onboarding.`);
              loadCandidates();
            } catch (err: any) {
              Alert.alert('Failed', err.message || 'Could not select candidate');
            }
          },
        },
      ]
    );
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
    if (filterStage === 'ALL') return true;
    return (c.status || '').toUpperCase() === filterStage;
  });

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Icon name="chevron-left" size={24} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{i18n.t('hr_dashboard.talent_acquisition','TALENT ACQUISITION')} </Text>
          <Text style={styles.headerTitle}>{i18n.t('hr_dashboard.hr_recruitment_desk','HR Recruitment Desk')} </Text>
        </View>
        <TouchableOpacity
          style={styles.logoutBtn}
          onPress={async () => {
            await logout();
            router.replace('/(auth)/login');
          }}
          activeOpacity={0.7}
        >
          <Icon name="log-out" size={15} color="#fff" />
          <Text style={styles.logoutBtnText}>{i18n.t('hr_dashboard.logout','Logout')} </Text>
        </TouchableOpacity>
      </View>

      {/* Module Tabs */}
      <View style={styles.moduleTabRow}>
        {(['RECRUITMENT', 'ACCOUNTS'] as const).map((tab) => (
          <TouchableOpacity
            key={tab}
            style={[styles.moduleTab, activeTab === tab && styles.moduleTabActive]}
            onPress={() => setActiveTab(tab)}
          >
            <Icon
              name={tab === 'RECRUITMENT' ? 'user-plus' : 'shield'}
              size={14}
              color={activeTab === tab ? '#fff' : colors.textLight}
            />
            <Text style={[styles.moduleTabText, activeTab === tab && styles.moduleTabTextActive]}>
              {tab === 'RECRUITMENT' ? 'Recruitment' : 'Employee Accounts'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {activeTab === 'RECRUITMENT' ? (
        <>
      {/* KPI Counters */}
      <View style={styles.kpiRow}>
        <View style={styles.kpiCard}>
          <Text style={styles.kpiValue}>{candStats?.total_candidates ?? candidates.length}</Text>
          <Text style={styles.kpiLabel}>{i18n.t('hr_dashboard.total_pipeline','Total Pipeline')} </Text>
        </View>
        <View style={[styles.kpiCard, { borderColor: '#3B82F6' }]}>
          <Text style={[styles.kpiValue, { color: '#3B82F6' }]}>
            {candidates.filter((c) => (c.status || '').toUpperCase().includes('INTERVIEW')).length}
          </Text>
          <Text style={styles.kpiLabel}>{i18n.t('hr_dashboard.interviews','Interviews')} </Text>
        </View>
        <View style={[styles.kpiCard, { borderColor: '#10B981' }]}>
          <Text style={[styles.kpiValue, { color: '#10B981' }]}>
            {candidates.filter((c) => (c.status || '').toUpperCase().includes('SELECT') || (c.status || '').toUpperCase().includes('APPROVED')).length}
          </Text>
          <Text style={styles.kpiLabel}>{i18n.t('hr_dashboard.selected','Selected')} </Text>
        </View>
      </View>

      {/* Stage Filter */}
      <View style={styles.stageFilterRow}>
        {['ALL', 'APPLIED', 'INTERVIEW', 'SELECTED'].map((st) => (
          <TouchableOpacity
            key={st}
            style={[styles.stageBtn, filterStage === st && styles.activeStageBtn]}
            onPress={() => setFilterStage(st)}
          >
            <Text style={[styles.stageBtnText, filterStage === st && styles.activeStageBtnText]}>
              {st}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Candidates List */}
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={'#008A60'} />
          <Text style={styles.loadingText}>{i18n.t('hr_dashboard.fetching_candidates','Fetching candidates...')} </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.contentList}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          {filteredCandidates.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Icon name="users" size={48} color={colors.textLight} />
              <Text style={styles.emptyTitle}>{i18n.t('hr_dashboard.no_candidates_found','No Candidates Found')} </Text>
              <Text style={styles.emptyDesc}>{i18n.t('hr_dashboard.new_career_applicants_will_appear_here','New career applicants will appear here.')} </Text>
            </View>
          ) : (
            filteredCandidates.map((cand) => (
              <Card key={cand.id} style={styles.candCard}>
                <View style={styles.cardHeader}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {(cand.full_name || 'C').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1, marginLeft: spacing.sm }}>
                    <Text style={styles.candName}>{cand.full_name}</Text>
                    <Text style={styles.candRole}>
                      {cand.reference_code || cand.id?.substring(0, 8)} • {cand.target_role || 'Sales Associate'}
                    </Text>
                  </View>
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{(cand.status || 'APPLIED').toUpperCase()}</Text>
                  </View>
                </View>

                <View style={styles.metaRow}>
                  <Text style={styles.metaText}>📱 {cand.mobile_number}</Text>
                  <Text style={styles.metaText}>📍 {cand.city || 'India'}</Text>
                  <Text style={styles.metaText}>💰 ₹{(cand.expected_salary || 18000).toLocaleString('en-IN')}</Text>
                </View>

                {/* Actions */}
                <View style={styles.actionBtnRow}>
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: '#3B82F6' }]}
                    onPress={() => {
                      setSelectedCandidate(cand);
                      setInterviewModalVisible(true);
                    }}
                  >
                    <Icon name="calendar" size={14} color="#fff" />
                    <Text style={styles.actionBtnText}>{i18n.t('hr_dashboard.schedule_interview','Schedule Interview')} </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
                    onPress={() => handleSelectCandidate(cand)}
                  >
                    <Icon name="check" size={14} color="#fff" />
                    <Text style={styles.actionBtnText}>{i18n.t('hr_dashboard.select','Select')} </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: '#008A60' }]}
                    onPress={() => handleViewResume(cand)}
                  >
                    <Icon name="eye" size={14} color="#fff" />
                    <Text style={styles.actionBtnText}>Resume</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            ))
          )}
        </ScrollView>
      )}
        </>
      ) : (
        <ScrollView
          style={styles.contentList}
          refreshControl={<RefreshControl refreshing={kycLoading} onRefresh={loadKycQueue} />}
          contentContainerStyle={{ paddingBottom: 40 }}
        >
          {kycLoading && kycList.length === 0 ? (
            <View style={styles.centered}>
              <ActivityIndicator size="large" color={'#008A60'} />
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
        </ScrollView>
      )}

      {/* Schedule Interview Modal */}
      <Modal visible={interviewModalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{i18n.t('hr_dashboard.schedule_interview','Schedule Interview')} </Text>
            <Text style={styles.modalSub}>
              Set interview date and notes for {selectedCandidate?.full_name}.
            </Text>

            <Text style={styles.inputLabel}>{i18n.t('hr_dashboard.interview_date_yyyy_mm_dd','Interview Date (YYYY-MM-DD)')} </Text>
            <TextInput
              style={styles.modalInput}
              value={interviewDate}
              onChangeText={setInterviewDate}
              placeholder={i18n.t('hr_dashboard.e_g_2026_10_06','e.g. 2026-10-06')}
              placeholderTextColor={colors.textLight}
            />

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

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setInterviewModalVisible(false)}
                disabled={scheduling}
              >
                <Text style={styles.modalCancelText}>{i18n.t('hr_dashboard.cancel','Cancel')} </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirmBtn}
                onPress={handleScheduleInterview}
                disabled={scheduling}
              >
                {scheduling ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.modalConfirmText}>{i18n.t('hr_dashboard.confirm_schedule','Confirm Schedule')} </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B1120',
  },
  header: {
    backgroundColor: '#0F172A',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl + 8,
    paddingBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    marginRight: spacing.md,
    padding: 4,
  },
  headerSubtitle: {
    fontSize: 10,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 1.5,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#fff',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  logoutBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  moduleTabRow: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: spacing.xs,
  },
  moduleTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  moduleTabActive: {
    backgroundColor: '#008A60',
    borderColor: '#008A60',
  },
  moduleTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textLight,
  },
  moduleTabTextActive: {
    color: '#fff',
  },
  kpiRow: {
    flexDirection: 'row',
    padding: spacing.sm,
    gap: spacing.xs,
    backgroundColor: '#1E293B',
  },
  kpiCard: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    backgroundColor: '#0F172A',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  kpiValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#fff',
  },
  kpiLabel: {
    fontSize: 10,
    color: colors.textLight,
    marginTop: 2,
    fontWeight: '600',
  },
  stageFilterRow: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    padding: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
    gap: 4,
  },
  stageBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
  },
  activeStageBtn: {
    backgroundColor: '#008A60',
  },
  stageBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textLight,
  },
  activeStageBtnText: {
    color: '#fff',
    fontWeight: '700',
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
    color: '#fff',
    marginTop: spacing.md,
  },
  emptyDesc: {
    fontSize: 12,
    color: colors.textLight,
    marginTop: 4,
  },
  candCard: {
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: 8,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#fff',
  },
  candName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#fff',
  },
  candRole: {
    fontSize: 11,
    color: colors.textLight,
    marginTop: 1,
  },
  badge: {
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#006B4F',
  },
  metaRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: '#0F172A',
    padding: spacing.xs,
    borderRadius: 6,
  },
  metaText: {
    fontSize: 11,
    color: colors.textLight,
  },
  actionBtnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnText: {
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
  inputLabel: {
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
    marginBottom: spacing.md,
    color: '#fff',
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
