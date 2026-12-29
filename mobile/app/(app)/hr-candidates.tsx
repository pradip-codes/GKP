import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { useTheme } from '../../contexts/ThemeContext';
import apiClient from '../../services/api';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { Icon } from '../../components/Icon';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';

interface Candidate {
  id: string;
  reference_code?: string;
  full_name: string;
  email_id: string;
  mobile_number: string;
  current_designation?: string;
  current_company?: string;
  experience_type?: string;
  total_experience_years?: number;
  resume_url?: string;
  interview_status: string;
  interview_date?: string;
  interview_feedback?: string;
  interview_rating?: number;
  rejection_reason?: string;
  assigned_hr_name?: string;
  target_role?: string;
  expected_salary?: number;
  offered_salary?: number | string;
  created_at: string;
}

const STATUS_OPTIONS = [
  'all',
  'REGISTERED',
  'INTERVIEW_PENDING',
  'INTERVIEWED',
  'SELECTED',
  'REJECTED',
  'EMPLOYEE_CREATED',
];

const PAGE_SIZE = 15;

const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship'];

type ModalState =
  | { kind: 'none' }
  | { kind: 'detail'; candidate: Candidate }
  | { kind: 'interview'; candidate: Candidate }
  | { kind: 'select'; candidate: Candidate }
  | { kind: 'reject'; candidate: Candidate };

export default function HrCandidatesScreen() {
  const { colors, isDark } = useTheme();
  const accent = isDark ? colors.primaryDark : colors.primary; // solid enough for white text in dark mode
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  useTranslation(); // subscribe to language changes
  const cardBg = isDark ? colors.card : '#FFFFFF';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [total, setTotal] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>({ kind: 'none' });

  // Interview form
  const [interviewDate, setInterviewDate] = useState(new Date().toISOString().split('T')[0]);
  const [interviewFeedback, setInterviewFeedback] = useState('');
  const [interviewRating, setInterviewRating] = useState(0);

  // Select form
  const [offeredDesignation, setOfferedDesignation] = useState('');
  const [offeredDepartment, setOfferedDepartment] = useState('');
  const [offeredSalary, setOfferedSalary] = useState('');
  const [joiningDate, setJoiningDate] = useState(new Date().toISOString().split('T')[0]);
  const [employmentType, setEmploymentType] = useState('Full-time');

  // Reject form
  const [rejectionReason, setRejectionReason] = useState('');

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchText.trim()), 400);
    return () => clearTimeout(t);
  }, [searchText]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter]);

  const fetchCandidates = useCallback(
    async (isRefresh = false) => {
      try {
        if (isRefresh) setRefreshing(true);
        else setLoading(true);
        const params: Record<string, any> = {
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        };
        if (statusFilter !== 'all') params.status = statusFilter;
        if (debouncedSearch) params.search = debouncedSearch;
        const response = await apiClient.get('/hr/candidates', { params });
        setCandidates(Array.isArray(response.data?.data) ? response.data.data : []);
        setTotal(Number(response.data?.total || 0));
      } catch (error) {
        console.error('Failed to fetch candidates:', error);
        Alert.alert(
          i18n.t('app_app_hr_candidates.alert_error', 'Error'),
          i18n.t('app_app_hr_candidates.alertmsg_failed_to_load_candidates', 'Failed to load candidates')
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, statusFilter, debouncedSearch]
  );

  useEffect(() => {
    fetchCandidates();
  }, [fetchCandidates]);

  const runCandidateAction = async (
    candidateId: string,
    path: string,
    body: Record<string, any>,
    successMessage: string
  ) => {
    try {
      setActionLoadingId(candidateId);
      await apiClient.post(`/hr/candidates/${candidateId}/${path}`, body);
      setModal({ kind: 'none' });
      await fetchCandidates();
      Alert.alert('Success', successMessage);
    } catch (error: any) {
      console.error(`Failed to ${path} candidate:`, error);
      Alert.alert(
        i18n.t('app_app_hr_candidates.alert_error', 'Error'),
        error?.response?.data?.message ||
          i18n.t('app_app_hr_candidates.alertmsg_action_failed_please_try_agai', 'Action failed. Please try again.')
      );
    } finally {
      setActionLoadingId(null);
    }
  };

  const openInterviewModal = (candidate: Candidate) => {
    setInterviewDate(new Date().toISOString().split('T')[0]);
    setInterviewFeedback(candidate.interview_feedback || '');
    setInterviewRating(Number(candidate.interview_rating) || 0);
    setModal({ kind: 'interview', candidate });
  };

  const openSelectModal = (candidate: Candidate) => {
    setOfferedDesignation(candidate.target_role || candidate.current_designation || '');
    setOfferedDepartment('Sales & Distribution');
    setOfferedSalary(String(Number(candidate.offered_salary) || candidate.expected_salary || ''));
    setJoiningDate(new Date().toISOString().split('T')[0]);
    setEmploymentType('Full-time');
    setModal({ kind: 'select', candidate });
  };

  const openRejectModal = (candidate: Candidate) => {
    setRejectionReason('');
    setModal({ kind: 'reject', candidate });
  };

  const submitInterview = () => {
    if (modal.kind !== 'interview') return;
    runCandidateAction(
      modal.candidate.id,
      'interview',
      {
        interview_status: 'INTERVIEWED',
        interview_date: interviewDate || new Date().toISOString(),
        interview_feedback: interviewFeedback.trim() || null,
        interview_rating: interviewRating || null,
      },
      'Candidate marked as interviewed'
    );
  };

  const submitSelect = () => {
    if (modal.kind !== 'select') return;
    const salary = parseFloat(offeredSalary);
    if (offeredSalary && (isNaN(salary) || salary <= 0)) {
      Alert.alert('Invalid salary', 'Please enter a valid offered salary.');
      return;
    }
    runCandidateAction(
      modal.candidate.id,
      'select',
      {
        offered_salary: offeredSalary ? salary : undefined,
        offered_designation: offeredDesignation.trim() || undefined,
        offered_department: offeredDepartment.trim() || undefined,
        expected_joining_date: joiningDate || undefined,
        employment_type: employmentType,
      },
      'Candidate selected as employee'
    );
  };

  const submitReject = () => {
    if (modal.kind !== 'reject') return;
    if (!rejectionReason.trim()) {
      Alert.alert('Reason required', 'Please provide a rejection reason.');
      return;
    }
    runCandidateAction(modal.candidate.id, 'reject', { rejection_reason: rejectionReason.trim() }, 'Candidate rejected');
  };

  const formatStatus = (status?: string) =>
    (status || '').replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());

  const renderStars = (rating?: number) => {
    const r = Math.round(Number(rating) || 0);
    if (!r) return null;
    return (
      <Text style={{ color: '#F59E0B', fontSize: 12 }}>{'★'.repeat(r)}{'☆'.repeat(Math.max(0, 5 - r))}</Text>
    );
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.overline}>{i18n.t('hr.recruitment', 'Recruitment')}</Text>
        <Text style={styles.title}>{i18n.t('hr_candidates.candidate_management', 'Candidate Management')}</Text>
        <Text style={styles.subtitle}>
          {total} {i18n.t('hr.candidatesCount', 'candidates')}
        </Text>
      </View>

      {/* Search */}
      <View style={[styles.searchContainer, { backgroundColor: cardBg }]}>
        <View style={[styles.searchBox, { borderColor: colors.border, backgroundColor: colors.bg }]}>
          <Icon name="search" size={15} color={colors.textLight} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            placeholder={i18n.t('hr_candidates.search_candidates', 'Search name, email, phone or ref code...')}
            value={searchText}
            onChangeText={setSearchText}
            placeholderTextColor={colors.textLight}
            autoCapitalize="none"
          />
          {searchText.length > 0 && (
            <TouchableOpacity onPress={() => setSearchText('')}>
              <Icon name="close-circle" size={16} color={colors.textLight} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 10 }}>
          {STATUS_OPTIONS.map((status) => (
            <TouchableOpacity
              key={status}
              style={[styles.filterChip, statusFilter === status && styles.filterChipActive]}
              onPress={() => setStatusFilter(status)}
            >
              <Text style={[styles.filterChipText, statusFilter === status && styles.filterChipTextActive]}>
                {status === 'all' ? 'All' : formatStatus(status)}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {loading && page === 1 ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.teal} />
          <Text style={styles.loadingText}>{i18n.t('hr_candidates.loading_candidates', 'Loading candidates...')}</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.candidatesContainer}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchCandidates(true)} tintColor={colors.teal} />}
        >
          {candidates.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Icon name="users" size={38} color={colors.textLight} />
              <Text style={styles.emptyText}>{i18n.t('hr_candidates.no_candidates_found', 'No candidates found')}</Text>
            </View>
          ) : (
            candidates.map((candidate) => {
              const busy = actionLoadingId === candidate.id;
              const status = candidate.interview_status;
              return (
                <View key={candidate.id} style={[styles.candidateCard, { backgroundColor: cardBg, borderColor: colors.border }]}>
                  <View style={styles.candidateHeader}>
                    <View style={styles.candidateInfo}>
                      <Text style={[styles.candidateName, { color: colors.text }]}>{candidate.full_name}</Text>
                      <Text style={[styles.candidatePosition, { color: colors.textMid }]}>
                        {candidate.current_designation || candidate.reference_code || 'Candidate'}
                      </Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: getStatusColor(status) }]}>
                      <Text style={styles.statusText}>{formatStatus(status)}</Text>
                    </View>
                  </View>

                  <View style={styles.candidateDetails}>
                    <View style={styles.detailItem}>
                      <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.email', 'Email')}</Text>
                      <Text style={[styles.detailValue, { color: colors.text }]} numberOfLines={1}>{candidate.email_id || '—'}</Text>
                    </View>
                    <View style={styles.detailItem}>
                      <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.phone', 'Phone')}</Text>
                      <Text style={[styles.detailValue, { color: colors.text }]}>{candidate.mobile_number || '—'}</Text>
                    </View>
                    <View style={styles.detailItem}>
                      <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.experience', 'Experience')}</Text>
                      <Text style={[styles.detailValue, { color: colors.text }]}>
                        {Number(candidate.total_experience_years || 0)} yrs
                        {candidate.experience_type ? ` (${candidate.experience_type})` : ''}
                      </Text>
                    </View>
                    <View style={styles.detailItem}>
                      <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.applied', 'Applied')}</Text>
                      <Text style={[styles.detailValue, { color: colors.text }]}>
                        {candidate.created_at ? new Date(candidate.created_at).toLocaleDateString() : '—'}
                      </Text>
                    </View>
                    {candidate.assigned_hr_name && (
                      <View style={styles.detailItem}>
                        <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.assigned_hr', 'Assigned HR')}</Text>
                        <Text style={[styles.detailValue, { color: colors.text }]}>{candidate.assigned_hr_name}</Text>
                      </View>
                    )}
                    {candidate.current_company && (
                      <View style={styles.detailItem}>
                        <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.current_company', 'Current Company')}</Text>
                        <Text style={[styles.detailValue, { color: colors.text }]} numberOfLines={1}>{candidate.current_company}</Text>
                      </View>
                    )}
                  </View>

                  {candidate.interview_date && (
                    <View style={[styles.noteBox, { backgroundColor: colors.bg }]}>
                      <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.interview_date', 'Interview Date')}</Text>
                      <Text style={{ color: colors.teal, fontWeight: '700', fontSize: typography.sizes.sm }}>
                        {new Date(candidate.interview_date).toLocaleDateString()}
                      </Text>
                      {renderStars(candidate.interview_rating)}
                    </View>
                  )}

                  {candidate.interview_feedback && (
                    <View style={[styles.noteBox, { backgroundColor: colors.bg }]}>
                      <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.feedback', 'Feedback')}</Text>
                      <Text style={{ color: colors.text, fontSize: typography.sizes.sm }} numberOfLines={2}>
                        {candidate.interview_feedback}
                      </Text>
                    </View>
                  )}

                  {candidate.rejection_reason && (
                    <View style={[styles.noteBox, { backgroundColor: colors.bg }]}>
                      <Text style={[styles.detailLabel, { color: colors.textLight }]}>{i18n.t('hr_candidates.rejection_reason', 'Rejection Reason')}</Text>
                      <Text style={{ color: colors.danger, fontSize: typography.sizes.sm }} numberOfLines={2}>
                        {candidate.rejection_reason}
                      </Text>
                    </View>
                  )}

                  <View style={styles.quickRow}>
                    <TouchableOpacity style={styles.quickBtn} onPress={() => setModal({ kind: 'detail', candidate })}>
                      <Icon name="eye" size={14} color={accent} />
                      <Text style={[styles.quickBtnText, { color: accent }]}>{i18n.t('common.view', 'View')}</Text>
                    </TouchableOpacity>
                    {candidate.resume_url ? (
                      <TouchableOpacity style={styles.quickBtn} onPress={() => Linking.openURL(candidate.resume_url as string)}>
                        <Icon name="file-text" size={14} color={accent} />
                        <Text style={[styles.quickBtnText, { color: accent }]}>{i18n.t('hr_candidates.view_resume', 'Resume')}</Text>
                      </TouchableOpacity>
                    ) : null}
                    {candidate.mobile_number ? (
                      <TouchableOpacity style={styles.quickBtn} onPress={() => Linking.openURL(`tel:${candidate.mobile_number}`)}>
                        <Icon name="call" size={14} color={accent} />
                        <Text style={[styles.quickBtnText, { color: accent }]}>{i18n.t('common.call', 'Call')}</Text>
                      </TouchableOpacity>
                    ) : null}
                    {candidate.email_id ? (
                      <TouchableOpacity style={styles.quickBtn} onPress={() => Linking.openURL(`mailto:${candidate.email_id}`)}>
                        <Icon name="mail" size={14} color={accent} />
                        <Text style={[styles.quickBtnText, { color: accent }]}>{i18n.t('common.email', 'Email')}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  <View style={[styles.actionsContainer, { borderTopColor: colors.border }]}>
                    {busy ? (
                      <ActivityIndicator size="small" color={colors.teal} />
                    ) : (
                      <>
                        {(status === 'REGISTERED' || status === 'INTERVIEW_PENDING') && (
                          <TouchableOpacity style={[styles.actionButton, { backgroundColor: colors.teal }]} onPress={() => openInterviewModal(candidate)}>
                            <Text style={styles.actionButtonText}>{i18n.t('hr_candidates.mark_interviewed', 'Mark Interviewed')}</Text>
                          </TouchableOpacity>
                        )}
                        {status === 'INTERVIEWED' && (
                          <>
                            <TouchableOpacity style={[styles.actionButton, styles.offerButton]} onPress={() => openSelectModal(candidate)}>
                              <Text style={styles.actionButtonText}>{i18n.t('hr_candidates.select', 'Select')}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={[styles.actionButton, styles.rejectButton]} onPress={() => openRejectModal(candidate)}>
                              <Text style={styles.actionButtonText}>{i18n.t('hr_candidates.reject', 'Reject')}</Text>
                            </TouchableOpacity>
                          </>
                        )}
                        {(status === 'SELECTED' || status === 'EMPLOYEE_CREATED' || status === 'REJECTED') && (
                          <Text style={[styles.closedText, { color: colors.textMid }]}>
                            {formatStatus(status)} — {i18n.t('hr_candidates.noActions', 'no further actions available')}
                          </Text>
                        )}
                      </>
                    )}
                  </View>
                </View>
              );
            })
          )}

          {/* Pagination */}
          {!loading && totalPages > 1 && (
            <View style={styles.paginationRow}>
              <Text style={{ color: colors.textMid, fontSize: 12 }}>
                {i18n.t('hr.pageOf', 'Page')} {page} {i18n.t('hr.of', 'of')} {totalPages}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  disabled={page <= 1}
                  onPress={() => setPage((p) => Math.max(1, p - 1))}
                  style={[styles.pageBtn, { borderColor: colors.border, opacity: page <= 1 ? 0.4 : 1 }]}
                >
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{i18n.t('common.previous', 'Previous')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={page >= totalPages}
                  onPress={() => setPage((p) => p + 1)}
                  style={[styles.pageBtn, { borderColor: colors.border, opacity: page >= totalPages ? 0.4 : 1 }]}
                >
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12 }}>{i18n.t('common.next', 'Next')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {/* ── Detail Modal ── */}
      <Modal visible={modal.kind === 'detail'} transparent animationType="slide" onRequestClose={() => setModal({ kind: 'none' })}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: cardBg }]}>
            <ModalHeader title={i18n.t('hr_candidates.candidateDetail', 'Candidate Detail')} colors={colors} onClose={() => setModal({ kind: 'none' })} />
            {modal.kind === 'detail' && (
              <ScrollView style={{ maxHeight: 480 }}>
                {detailRows(modal.candidate).map((row, i) => (
                  <View key={i} style={[styles.detailRow, { borderBottomColor: colors.border }]}>
                    <Text style={[styles.detailRowLabel, { color: colors.textLight }]}>{row.label}</Text>
                    <Text style={[styles.detailRowValue, { color: colors.text }]}>{row.value}</Text>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ── Interview Modal ── */}
      <Modal visible={modal.kind === 'interview'} transparent animationType="slide" onRequestClose={() => setModal({ kind: 'none' })}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: cardBg }]}>
            <ModalHeader title={i18n.t('hr_candidates.markInterviewedTitle', 'Mark as Interviewed')} colors={colors} onClose={() => setModal({ kind: 'none' })} />
            <ScrollView style={{ maxHeight: 460 }}>
              <Field label={i18n.t('hr_candidates.interviewDate', 'Interview Date (YYYY-MM-DD)')} colors={colors}>
                <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]} value={interviewDate} onChangeText={setInterviewDate} placeholder="2026-01-15" placeholderTextColor={colors.textLight} />
              </Field>
              <Field label={i18n.t('hr_candidates.feedback', 'Feedback')} colors={colors}>
                <TextInput
                  style={[styles.input, styles.textArea, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]}
                  value={interviewFeedback}
                  onChangeText={setInterviewFeedback}
                  placeholder={i18n.t('hr_candidates.feedbackPlaceholder', 'Interview feedback / notes')}
                  placeholderTextColor={colors.textLight}
                  multiline
                />
              </Field>
              <Field label={i18n.t('hr_candidates.rating', 'Rating')} colors={colors}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <TouchableOpacity key={n} onPress={() => setInterviewRating(n)}>
                      <Icon name={n <= interviewRating ? 'star' : 'star-outline'} size={26} color="#F59E0B" />
                    </TouchableOpacity>
                  ))}
                </View>
              </Field>
            </ScrollView>
            <ModalActions
              colors={colors}
              loading={actionLoadingId === (modal.kind === 'interview' ? modal.candidate.id : '')}
              confirmLabel={i18n.t('common.save', 'Save')}
              onCancel={() => setModal({ kind: 'none' })}
              onConfirm={submitInterview}
            />
          </View>
        </View>
      </Modal>

      {/* ── Select Modal ── */}
      <Modal visible={modal.kind === 'select'} transparent animationType="slide" onRequestClose={() => setModal({ kind: 'none' })}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: cardBg }]}>
            <ModalHeader title={i18n.t('hr_candidates.selectTitle', 'Select Candidate')} colors={colors} onClose={() => setModal({ kind: 'none' })} />
            <Text style={{ color: colors.textMid, fontSize: 12, marginBottom: 10 }}>
              {i18n.t('hr_candidates.selectHint', 'This will create an employee record and generate an Employee ID.')}
            </Text>
            <ScrollView style={{ maxHeight: 420 }}>
              <Field label={i18n.t('hr_candidates.designation', 'Offered Designation')} colors={colors}>
                <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]} value={offeredDesignation} onChangeText={setOfferedDesignation} placeholder="e.g. TC" placeholderTextColor={colors.textLight} />
              </Field>
              <Field label={i18n.t('hr_candidates.department', 'Department')} colors={colors}>
                <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]} value={offeredDepartment} onChangeText={setOfferedDepartment} placeholder="Sales & Distribution" placeholderTextColor={colors.textLight} />
              </Field>
              <Field label={i18n.t('hr_candidates.offeredSalary', 'Offered Salary (monthly)')} colors={colors}>
                <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]} value={offeredSalary} onChangeText={setOfferedSalary} keyboardType="numeric" placeholder="25000" placeholderTextColor={colors.textLight} />
              </Field>
              <Field label={i18n.t('hr_candidates.joiningDate', 'Expected Joining Date (YYYY-MM-DD)')} colors={colors}>
                <TextInput style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]} value={joiningDate} onChangeText={setJoiningDate} placeholder="2026-01-15" placeholderTextColor={colors.textLight} />
              </Field>
              <Field label={i18n.t('hr_candidates.employmentType', 'Employment Type')} colors={colors}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {EMPLOYMENT_TYPES.map((type) => (
                    <TouchableOpacity
                      key={type}
                      onPress={() => setEmploymentType(type)}
                      style={[styles.chip, { borderColor: colors.border }, employmentType === type && { backgroundColor: colors.teal, borderColor: colors.teal }]}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: employmentType === type ? '#FFF' : colors.textMid }}>{type}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </Field>
            </ScrollView>
            <ModalActions
              colors={colors}
              loading={actionLoadingId === (modal.kind === 'select' ? modal.candidate.id : '')}
              confirmLabel={i18n.t('hr_candidates.selectConfirm', 'Select & Create')}
              confirmColor={colors.teal}
              onCancel={() => setModal({ kind: 'none' })}
              onConfirm={submitSelect}
            />
          </View>
        </View>
      </Modal>

      {/* ── Reject Modal ── */}
      <Modal visible={modal.kind === 'reject'} transparent animationType="slide" onRequestClose={() => setModal({ kind: 'none' })}>
        <View style={styles.modalOverlay}>
          <ScrollView style={[[styles.modalCard, { backgroundColor: cardBg }], { flexGrow: 0 }]} keyboardShouldPersistTaps="handled">
            <ModalHeader title={i18n.t('hr_candidates.rejectTitle', 'Reject Candidate')} colors={colors} onClose={() => setModal({ kind: 'none' })} />
            <Field label={i18n.t('hr_candidates.rejectionReason', 'Rejection Reason')} colors={colors}>
              <TextInput
                style={[styles.input, styles.textArea, { color: colors.text, borderColor: colors.border, backgroundColor: colors.bg }]}
                value={rejectionReason}
                onChangeText={setRejectionReason}
                placeholder={i18n.t('hr_candidates.rejectionPlaceholder', 'Explain why this candidate is rejected')}
                placeholderTextColor={colors.textLight}
                multiline
              />
            </Field>
            <ModalActions
              colors={colors}
              loading={actionLoadingId === (modal.kind === 'reject' ? modal.candidate.id : '')}
              confirmLabel={i18n.t('hr_candidates.reject', 'Reject')}
              confirmColor={colors.danger}
              onCancel={() => setModal({ kind: 'none' })}
              onConfirm={submitReject}
            />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const detailRows = (c: Candidate) => [
  { label: 'Reference Code', value: c.reference_code || '—' },
  { label: 'Full Name', value: c.full_name || '—' },
  { label: 'Email', value: c.email_id || '—' },
  { label: 'Mobile', value: c.mobile_number || '—' },
  { label: 'Current Designation', value: c.current_designation || '—' },
  { label: 'Current Company', value: c.current_company || '—' },
  { label: 'Target Role', value: c.target_role || '—' },
  { label: 'Experience', value: `${Number(c.total_experience_years || 0)} yrs${c.experience_type ? ` (${c.experience_type})` : ''}` },
  { label: 'Expected Salary', value: c.expected_salary ? `₹${Number(c.expected_salary).toLocaleString()}` : '—' },
  { label: 'Status', value: (c.interview_status || '').replace(/_/g, ' ') },
  { label: 'Interview Date', value: c.interview_date ? new Date(c.interview_date).toLocaleString() : '—' },
  { label: 'Rating', value: c.interview_rating ? `${'★'.repeat(Math.round(Number(c.interview_rating)))} (${c.interview_rating}/5)` : '—' },
  { label: 'Feedback', value: c.interview_feedback || '—' },
  { label: 'Rejection Reason', value: c.rejection_reason || '—' },
  { label: 'Assigned HR', value: c.assigned_hr_name || '—' },
  { label: 'Applied On', value: c.created_at ? new Date(c.created_at).toLocaleString() : '—' },
];

const ModalHeader = ({ title, colors, onClose }: { title: string; colors: any; onClose: () => void }) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
    <Text style={{ fontSize: typography.sizes.lg, fontWeight: '800', color: colors.text }}>{title}</Text>
    <TouchableOpacity onPress={onClose}>
      <Icon name="close" size={20} color={colors.textMid} />
    </TouchableOpacity>
  </View>
);

const Field = ({ label, colors, children }: { label: string; colors: any; children: React.ReactNode }) => (
  <View style={{ marginBottom: 14 }}>
    <Text style={{ fontSize: 11, fontWeight: '800', color: colors.textLight, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 }}>{label}</Text>
    {children}
  </View>
);

const ModalActions = ({
  colors,
  loading,
  confirmLabel,
  confirmColor,
  onCancel,
  onConfirm,
}: {
  colors: any;
  loading: boolean;
  confirmLabel: string;
  confirmColor?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) => (
  <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
    <TouchableOpacity style={[modalActionStyles.btn, { backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border }]} onPress={onCancel}>
      <Text style={[modalActionStyles.btnText, { color: colors.text }]}>{i18n.t('common.cancel', 'Cancel')}</Text>
    </TouchableOpacity>
    <TouchableOpacity style={[modalActionStyles.btn, { backgroundColor: confirmColor || colors.primaryDark }]} onPress={onConfirm} disabled={loading}>
      {loading ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={modalActionStyles.btnText}>{confirmLabel}</Text>}
    </TouchableOpacity>
  </View>
);

const modalActionStyles = StyleSheet.create({
  btn: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#FFFFFF', fontSize: typography.sizes.sm, fontWeight: '800' },
});

const getStatusColor = (status?: string) => {
  switch ((status || '').toUpperCase()) {
    case 'EMPLOYEE_CREATED': return '#10B981';
    case 'SELECTED': return '#EA580C';
    case 'INTERVIEWED': return '#8B5CF6';
    case 'INTERVIEW_PENDING': return '#F59E0B';
    case 'REGISTERED': return '#6B7280';
    case 'REJECTED': return '#EF4444';
    default: return '#6B7280';
  }
};

const createStyles = (colors: any, isDark: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.bg },
    loadingText: { marginTop: 12, color: colors.textMid, fontSize: typography.sizes.sm },
    header: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.sm, backgroundColor: isDark ? colors.card : '#FFFFFF' },
    overline: { fontSize: 11, fontWeight: '800', color: colors.teal, letterSpacing: 1, textTransform: 'uppercase' },
    title: { fontSize: typography.sizes.xl, fontWeight: '900', color: colors.text, marginTop: 2 },
    subtitle: { fontSize: 11.5, color: colors.textMid, marginTop: 2 },
    searchContainer: { paddingHorizontal: spacing.md, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
    searchBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, gap: 8 },
    searchInput: { flex: 1, paddingVertical: 9, fontSize: 13 },
    filterChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
    filterChipActive: { backgroundColor: colors.teal, borderColor: colors.teal },
    filterChipText: { fontSize: typography.sizes.xs, color: colors.text, fontWeight: '600' },
    filterChipTextActive: { color: '#FFFFFF', fontWeight: '800' },
    candidatesContainer: { padding: spacing.md, paddingBottom: 80, gap: 12 },
    emptyContainer: { padding: 40, alignItems: 'center', gap: 10 },
    emptyText: { fontSize: typography.sizes.md, color: colors.textMid },
    candidateCard: { borderRadius: 12, padding: 14, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 6, elevation: 2 },
    candidateHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
    candidateInfo: { flex: 1, paddingRight: 8 },
    candidateName: { fontSize: typography.sizes.lg, fontWeight: '800', marginBottom: 4 },
    candidatePosition: { fontSize: typography.sizes.sm },
    statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
    statusText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' },
    candidateDetails: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
    detailItem: { width: '50%', marginBottom: 8, paddingRight: 8 },
    detailLabel: { fontSize: 9.5, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2 },
    detailValue: { fontSize: typography.sizes.sm, fontWeight: '600' },
    noteBox: { padding: 10, borderRadius: 8, marginBottom: 8 },
    quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    quickBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
    quickBtnText: { fontSize: 12, fontWeight: '700' },
    actionsContainer: { flexDirection: 'row', gap: 8, borderTopWidth: 1, paddingTop: 12, minHeight: 30, alignItems: 'center' },
    actionButton: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    offerButton: { backgroundColor: '#10B981' },
    rejectButton: { backgroundColor: '#EF4444' },
    actionButtonText: { color: '#FFFFFF', fontSize: typography.sizes.sm, fontWeight: '800' },
    closedText: { fontSize: 12, fontStyle: 'italic' },
    paginationRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
    pageBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    modalCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 26 },
    input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13.5 },
    textArea: { minHeight: 80, textAlignVertical: 'top' },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
    detailRow: { flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, gap: 10 },
    detailRowLabel: { width: 140, fontSize: 12, fontWeight: '700' },
    detailRowValue: { flex: 1, fontSize: 12.5 },
  });
