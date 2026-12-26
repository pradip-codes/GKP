import React, { useCallback, useState, useEffect } from 'react';
import { kpiCardProps, kpiCardStyle } from '../../utils/kpiCard';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuthStore } from '../../app/store/authStore';
import { 
  FaUsers, FaUserCheck, FaClock, FaTimesCircle, FaSearch, 
  FaFilter, FaStar, FaUserPlus, FaFileAlt, FaCheckCircle, FaPhone, FaEnvelope,
  FaUserShield, FaTrash, FaBan, FaCheck, FaSync, FaEye, FaIdCard, FaTimes,
  FaArrowRight
} from 'react-icons/fa';
import api from '../../services/api';
import { canExportData } from '../../utils/subAdminUtils';
import { ACTIVE_BRANCHES } from '../../constants/branches';

const MONO_FONT = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

export default function HRDashboard() {
  const { C } = useTheme();
  const user = useAuthStore((state) => state.user);
  const isSuperAdmin = ['SUPER_ADMIN', 'SUB_ADMIN'].includes(user?.role);
  const canReassignTest = ['SUPER_ADMIN', 'SUB_ADMIN', 'SENIOR_HR'].includes(String(user?.role || '').toUpperCase());
  const canExport = canExportData(user);
  
  // Tab state: 'candidates' or 'hr_team'
  const [activeTab, setActiveTab] = useState('candidates');

  // Candidate state
  const [candidates, setCandidates] = useState([]);
  const [stats, setStats] = useState({
    total_candidates: 0,
    registered: 0,
    interview_pending: 0,
    selected: 0,
    rejected: 0,
    converted: 0
  });
  const [candLoading, setCandLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // HR Accounts state
  const [hrAccounts, setHrAccounts] = useState([]);
  const [hrLoading, setHrLoading] = useState(true);
  const [hrSearchTerm, setHrSearchTerm] = useState('');

  // Selected candidate modal state
  const [viewCandModal, setViewCandModal] = useState(null);
  const [resumePreview, setResumePreview] = useState(null);
  const [assessmentReview, setAssessmentReview] = useState(null);
  const [assessmentReviewLoading, setAssessmentReviewLoading] = useState(false);
  const [selectedReviewAttemptKey, setSelectedReviewAttemptKey] = useState(null);
  const [reAssigningId, setReAssigningId] = useState(null);
  const [reAssignModal, setReAssignModal] = useState(null);
  const [reAssignType, setReAssignType] = useState('TECHNICAL');
  const [selectedCandModal, setSelectedCandModal] = useState(null);
  const [interviewModal, setInterviewModal] = useState(null);
  
  const [selectionForm, setSelectionForm] = useState({
    offered_salary: '',
    annual_ctc: '',
    offered_designation: 'Sales Executive',
    offered_department: 'Sales & Distribution',
    expected_joining_date: ''
  });

  const [feedbackForm, setFeedbackForm] = useState({
    interview_status: 'SELECTED',
    interview_rating: 4,
    interview_feedback: ''
  });

  // Create HR Account modal state
  const [createHRModalOpen, setCreateHRModalOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);

  // Transfer Candidates modal state (Super Admin)
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [activeHrList, setActiveHrList] = useState([]);
  const [transferForm, setTransferForm] = useState({ from_hr_id: '', to_hr_id: '', include_closed: false });
  const [sourceHrCandidates, setSourceHrCandidates] = useState([]);
  const [sourceCandLoading, setSourceCandLoading] = useState(false);
  const [sourceCandSearch, setSourceCandSearch] = useState('');
  const [selectedCandidateIds, setSelectedCandidateIds] = useState([]);
  const [transferPreview, setTransferPreview] = useState(null);
  const [transferLoading, setTransferLoading] = useState(false);
  const [hrForm, setHrForm] = useState({
    fullName: '',
    email: '',
    mobile: '',
    password: '',
    confirmPassword: '',
    designation: 'HR Manager',
    department: 'Human Resources',
    branch_office: ''
  });

  // Fetch HR Accounts list from SuperAdmin API
  const fetchHRAccounts = useCallback(async () => {
    setHrLoading(true);
    try {
      const res = await api.get('/superadmin/admins?role=HR');
      if (res.data && res.data.success) {
        setHrAccounts(res.data.data || []);
      }
    } catch (err) {
      console.error('Fetch HR accounts error:', err);
    } finally {
      setHrLoading(false);
    }
  }, []);

  // Fetch Candidates and Candidate Stats
  const fetchHRData = useCallback(async () => {
    setCandLoading(true);
    try {
      const statsRes = await api.get('/hr/candidates/stats');
      if (statsRes.data.success) {
        setStats(statsRes.data.data);
      }

      const candRes = await api.get('/hr/candidates', {
        params: { status: statusFilter, search: searchTerm, limit: 5000 }
      });
      if (candRes.data.success) {
        setCandidates(candRes.data.data);
      }
    } catch (err) {
      console.error('HR Dashboard fetch error:', err);
    } finally {
      setCandLoading(false);
    }
  }, [statusFilter, searchTerm]);

  useEffect(() => {
    fetchHRData();
  }, [fetchHRData]);

  useEffect(() => {
    if (isSuperAdmin) {
      fetchHRAccounts();
    }
  }, [isSuperAdmin, fetchHRAccounts]);

  // Fetch Active HR List for candidate transfer target dropdown
  const fetchActiveHrList = useCallback(async () => {
    try {
      const res = await api.get('/public/careers/hr-list');
      if (res.data && res.data.success) {
        setActiveHrList(res.data.data || []);
      }
    } catch (err) {
      console.error('Fetch active HR list error:', err);
    }
  }, []);

  // Fetch candidates assigned strictly to selected source HR for multi-select transfer
  const fetchSourceHrCandidates = useCallback(async (fromHrId, includeClosed) => {
    if (!fromHrId) {
      setSourceHrCandidates([]);
      setSelectedCandidateIds([]);
      return;
    }
    setSourceCandLoading(true);
    try {
      const res = await api.get('/hr/candidates', {
        params: {
          hr_id: fromHrId,
          include_closed: includeClosed ? 'true' : 'false',
          limit: 500
        }
      });
      if (res.data && res.data.success) {
        const list = Array.isArray(res.data.data) ? res.data.data : [];
        setSourceHrCandidates(list);
        const validIds = new Set(list.map((c) => c.id));
        setSelectedCandidateIds((prev) => prev.filter((id) => validIds.has(id)));
      } else {
        setSourceHrCandidates([]);
      }
    } catch (err) {
      console.error('Fetch source HR candidates error:', err);
      setSourceHrCandidates([]);
    } finally {
      setSourceCandLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!transferModalOpen) return;
    fetchSourceHrCandidates(transferForm.from_hr_id, transferForm.include_closed);
  }, [transferModalOpen, transferForm.from_hr_id, transferForm.include_closed, fetchSourceHrCandidates]);

  // Open Candidate Transfer modal
  const openTransferModal = () => {
    setTransferForm({ from_hr_id: '', to_hr_id: '', include_closed: false });
    setSourceHrCandidates([]);
    setSelectedCandidateIds([]);
    setSourceCandSearch('');
    setTransferPreview(null);
    setTransferModalOpen(true);
    fetchActiveHrList();
  };

  // Preview or execute candidate transfer (by candidate_ids, from_hr_id, or orphaned_only)
  const runCandidateTransfer = async ({ dryRun = false, orphanedOnly = false } = {}) => {
    if (!transferForm.to_hr_id) {
      alert('Please select a target active HR account.');
      return;
    }
    if (!orphanedOnly && !transferForm.from_hr_id) {
      alert('Please select a source HR account or use "Fix orphaned candidates".');
      return;
    }
    setTransferLoading(true);
    try {
      const payload = orphanedOnly
        ? { orphaned_only: true, to_hr_id: transferForm.to_hr_id, include_closed: transferForm.include_closed, dry_run: dryRun }
        : {
            from_hr_id: transferForm.from_hr_id,
            to_hr_id: transferForm.to_hr_id,
            ...(selectedCandidateIds.length > 0 ? { candidate_ids: selectedCandidateIds } : {}),
            include_closed: transferForm.include_closed,
            dry_run: dryRun
          };
      const res = await api.post('/hr/candidates/transfer', payload);
      if (res.data && res.data.success) {
        if (dryRun) {
          setTransferPreview(res.data.data);
        } else {
          alert(res.data.message || 'Candidates transferred successfully.');
          setTransferModalOpen(false);
          setTransferPreview(null);
          setSelectedCandidateIds([]);
          fetchHRData();
        }
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to transfer candidates');
    } finally {
      setTransferLoading(false);
    }
  };

  // Handle HR Account creation
  const handleCreateHRSubmit = async (e) => {
    e.preventDefault();
    if (hrForm.password !== hrForm.confirmPassword) {
      alert('Passwords do not match');
      return;
    }
    setCreateLoading(true);
    try {
      const res = await api.post('/superadmin/create-admin', {
        ...hrForm,
        role: 'HR'
      });
      if (res.data && res.data.success) {
        alert(`HR Account Created Successfully!\nName: ${hrForm.fullName}\nEmail: ${hrForm.email}`);
        setCreateHRModalOpen(false);
        setHrForm({
          fullName: '',
          email: '',
          mobile: '',
          password: '',
          confirmPassword: '',
          designation: 'HR Manager',
          department: 'Human Resources',
          branch_office: ''
        });
        fetchHRAccounts();
        setActiveTab('hr_team');
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to create HR account');
    } finally {
      setCreateLoading(false);
    }
  };

  // Toggle HR block/suspend status
  const handleToggleHRBlock = async (userId, currentStatus) => {
    const shouldBlock = currentStatus === 'active';
    const actionLabel = shouldBlock ? 'suspend' : 'activate';
    
    if (!window.confirm(`Are you sure you want to ${actionLabel} this HR Account?`)) {
      return;
    }

    try {
      const res = await api.post('/superadmin/block-user', {
        userId,
        block: shouldBlock
      });
      if (res.data && res.data.success) {
        fetchHRAccounts();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Action failed');
    }
  };

  // Delete HR Account
  const handleDeleteHRAccount = async (userId) => {
    if (!window.confirm('Are you sure you want to PERMANENTLY delete this HR Manager account?')) {
      return;
    }

    try {
      const res = await api.delete(`/superadmin/admins/${userId}`);
      if (res.data && res.data.success) {
        alert('HR Account deleted successfully.');
        fetchHRAccounts();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Delete failed');
    }
  };

  const handleOpenSelectModal = (cand) => {
    setSelectedCandModal(cand);
    const prefillSalary = cand.offered_salary || cand.expected_salary || '';
    setSelectionForm({
      offered_salary: prefillSalary,
      annual_ctc: cand.annual_ctc || (prefillSalary ? String(Math.round(Number(prefillSalary) * 12)) : ''),
      offered_designation: cand.offered_designation || cand.target_role || 'Sales Executive',
      offered_department: cand.offered_department || 'Sales & Distribution',
      expected_joining_date: cand.expected_joining_date ? String(cand.expected_joining_date).split('T')[0] : ''
    });
  };

  const handleAssignHR = async (candidateId, hrId) => {
    const hrObj = hrAccounts.find(h => String(h.id || h._id) === String(hrId));
    const hrName = hrObj ? (hrObj.fullName || hrObj.full_name || hrObj.email) : '';
    try {
      const res = await api.post(`/hr/candidates/${candidateId}/assign-hr`, {
        hr_id: hrId || null,
        hr_name: hrName || null
      });
      if (res.data && res.data.success) {
        fetchHRData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to assign candidate to HR');
    }
  };

  const openAssessmentReview = async (cand) => {
    setAssessmentReviewLoading(true);
    setAssessmentReview({ loading: true, candidate: cand });
    try {
      const res = await api.get(`/hr/candidates/${cand.id}/assessment-review`);
      if (res.data?.success) {
        setSelectedReviewAttemptKey(null);
        setAssessmentReview({ ...res.data.data, candidate: cand });
      } else {
        setAssessmentReview({ error: res.data?.message || 'Unable to load assessment.', candidate: cand });
      }
    } catch (err) {
      setAssessmentReview({ error: err.response?.data?.message || 'Unable to load assessment.', candidate: cand });
    } finally {
      setAssessmentReviewLoading(false);
    }
  };

  const handleReAssignAssessment = (cand) => {
    setReAssignType('TECHNICAL');
    setReAssignModal(cand);
  };

  const confirmReAssignAssessment = async () => {
    if (!reAssignModal || !reAssignType) return;
    const cand = reAssignModal;
    const roundName = reAssignType === 'TECHNICAL' ? 'Technical Round' : 'HR Round';
    setReAssigningId(cand.id);
    try {
      const res = await api.post(`/hr/candidates/${cand.id}/re-assign-assessment`, {
        assessment_type: reAssignType
      });
      if (res.data?.success) {
        alert(res.data.message || `${roundName} reassigned successfully.`);
        setReAssignModal(null);
        fetchHRData();
      } else {
        alert(res.data?.message || `Failed to reassign ${roundName}.`);
      }
    } catch (err) {
      alert(err.response?.data?.message || `Failed to reassign ${roundName}.`);
    } finally {
      setReAssigningId(null);
    }
  };

  const handleSelectCandidateSubmit = async (e) => {
    e.preventDefault();
    if (!selectedCandModal) return;
    try {
      const res = await api.post(`/hr/candidates/${selectedCandModal.id}/select`, selectionForm);
      if (res.data.success) {
        const empId = res.data.data?.employee_id;
        const tempPass = res.data.data?.temp_password;
        alert(`Candidate Selection Confirmed!\n\nEmployee ID: ${empId}\nTemporary Password: ${tempPass}\n\nCredentials dispatched to ${selectedCandModal.full_name}.\n\nThe account is now in ONBOARDING. It will become ACTIVE automatically once the employee submits all onboarding documents (PAN, Aadhaar, Bank proof, Video KYC) and they are approved.`);
        setSelectedCandModal(null);
        fetchHRData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Selection failed');
    }
  };

  const handleFeedbackSubmit = async (e) => {
    e.preventDefault();
    if (!interviewModal) return;
    try {
      const res = await api.post(`/hr/candidates/${interviewModal.id}/interview`, feedbackForm);
      if (res.data.success) {
        alert(res.data.message || 'Interview feedback recorded successfully.');
        setInterviewModal(null);
        fetchHRData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Save failed');
    }
  };

  const filteredHRAccounts = (Array.isArray(hrAccounts) ? hrAccounts : []).filter(hr => {
    if (!hrSearchTerm) return true;
    const term = hrSearchTerm.toLowerCase();
    return (
      (hr.fullName && hr.fullName.toLowerCase().includes(term)) ||
      (hr.email && hr.email.toLowerCase().includes(term)) ||
      (hr.mobile && hr.mobile.includes(term)) ||
      (hr.employeeId && hr.employeeId.toLowerCase().includes(term))
    );
  });

  // Helper: format registration date & check if registered today
  const getRegistrationDateInfo = (dateVal) => {
    if (!dateVal) return null;
    const d = new Date(dateVal);
    if (Number.isNaN(d.getTime())) return null;
    const now = new Date();
    const isToday =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const formatted = d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    return { formatted, isToday };
  };

  // Calm semantic status pill mapper
  const renderStatusBadge = (status) => {
    let bg = 'rgba(100, 116, 139, 0.08)';
    let color = '#475569';
    let border = 'rgba(100, 116, 139, 0.2)';
    let label = status || 'REGISTERED';

    if (status === 'SELECTED' || status === 'EMPLOYEE_CREATED') {
      bg = '#ECFDF5';
      color = '#065F46';
      border = '#A7F3D0';
      label = status === 'EMPLOYEE_CREATED' ? 'Onboarded' : 'Selected';
    } else if (status === 'INTERVIEW_PENDING') {
      bg = '#FFFBEB';
      color = '#92400E';
      border = '#FDE68A';
      label = 'Interview Pending';
    } else if (status === 'REJECTED') {
      bg = '#FEF2F2';
      color = '#991B1B';
      border = '#FECACA';
      label = 'Rejected';
    } else if (status === 'REGISTERED') {
      bg = '#EFF6FF';
      color = '#1E40AF';
      border = '#BFDBFE';
      label = 'Registered';
    }

    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          padding: '2px 8px',
          borderRadius: '4px',
          fontSize: '11px',
          fontWeight: 600,
          background: bg,
          color: color,
          border: `1px solid ${border}`,
          whiteSpace: 'nowrap'
        }}
      >
        {label}
      </span>
    );
  };

  return (
    <div style={{ background: C.bg, minHeight: '100vh', padding: '24px 20px 48px', fontFamily: "'Inter', -apple-system, sans-serif", color: C.text }}>
      <div style={{ maxWidth: '1280px', margin: '0 auto' }}>
        
        {/* ── Screen Header ── */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '20px', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: C.textMid, marginBottom: '4px' }}>
              HR Operations &amp; Candidate Acquisition
            </div>
            <h1 style={{ fontSize: '20px', fontWeight: 600, color: C.text, margin: 0, letterSpacing: '-0.01em' }}>
              Candidate Pipeline
            </h1>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button 
              onClick={() => {
                fetchHRData();
                if (isSuperAdmin) fetchHRAccounts();
              }}
              style={{ 
                background: C.card, 
                color: C.text, 
                border: `1px solid ${C.border}`, 
                padding: '7px 12px', 
                borderRadius: '6px', 
                fontSize: '13px', 
                fontWeight: 500, 
                cursor: 'pointer', 
                display: 'inline-flex', 
                alignItems: 'center', 
                gap: '6px'
              }}
            >
              <FaSync style={{ fontSize: '11px', color: C.textMid }} /> Refresh
            </button>
            {isSuperAdmin && (
              <>
                <button
                  onClick={openTransferModal}
                  style={{
                    background: C.bgSecondary,
                    color: C.text,
                    border: `1px solid ${C.border}`,
                    padding: '7px 12px',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <FaArrowRight style={{ fontSize: '11px', color: C.teal || '#0F766E' }} /> Transfer Candidates
                </button>
                <button 
                  onClick={() => setCreateHRModalOpen(true)}
                  style={{ 
                    background: C.teal || '#0F766E', 
                    color: '#ffffff', 
                    border: 'none', 
                    padding: '7px 14px', 
                    borderRadius: '6px', 
                    fontSize: '13px', 
                    fontWeight: 600, 
                    cursor: 'pointer', 
                    display: 'inline-flex', 
                    alignItems: 'center', 
                    gap: '6px'
                  }}
                >
                  <FaUserPlus style={{ fontSize: '12px' }} /> Provision HR Account
                </button>
              </>
            )}
          </div>
        </div>

        {/* ── Metric Summary Bar (Quiet Chrome, Tabular Figures) ── */}
        <div 
          style={{ 
            display: 'grid', 
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', 
            gap: '8px', 
            marginBottom: '20px' 
          }}
        >
          {[
            { key: '', label: 'Applications', count: stats.total_candidates, hint: 'Total registered' },
            { key: 'REGISTERED', label: 'New Registered', count: stats.registered, hint: 'Initial review' },
            { key: 'INTERVIEW_PENDING', label: 'Interviewing', count: stats.interview_pending, hint: 'Awaiting review' },
            { key: 'SELECTED', label: 'Selected', count: stats.selected, hint: 'Approved offer' },
            { key: 'REJECTED', label: 'Rejected', count: stats.rejected, hint: 'Declined' },
            { key: 'EMPLOYEE_CREATED', label: 'Onboarded', count: stats.converted, hint: 'Assigned EMP ID' },
            ...(isSuperAdmin ? [{ tab: 'hr_team', label: 'HR Managers', count: hrAccounts.length, hint: 'Active accounts' }] : [])
          ].map((st, i) => {
            const isSelected = st.tab ? activeTab === st.tab : (activeTab === 'candidates' && statusFilter === st.key);
            const selectKpi = () => {
              setActiveTab(st.tab || 'candidates');
              if (!st.tab) {
                setStatusFilter(st.key);
                setSearchTerm('');
              }
            };
            return (
            <div
              key={i}
              {...kpiCardProps(isSelected, selectKpi)}
              style={{
                ...kpiCardStyle(isSelected, C.teal || '#0F766E'),
                background: C.card, 
                border: `1px solid ${C.border}`, 
                borderRadius: '8px', 
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between'
              }}
            >
              <span style={{ fontSize: '11px', fontWeight: 500, color: C.textMid }}>
                {st.label}
              </span>
              <div 
                style={{ 
                  fontSize: '20px', 
                  fontWeight: 600, 
                  color: C.text, 
                  fontFamily: MONO_FONT, 
                  fontVariantNumeric: 'tabular-nums',
                  margin: '4px 0 2px' 
                }}
              >
                {st.count}
              </div>
              <span style={{ fontSize: '10px', color: C.textMid, opacity: 0.85 }}>
                {st.hint}
              </span>
            </div>
            );
          })}
        </div>

        {/* ── Navigation Tabs (Quiet Unterlined Bar) ── */}
        {isSuperAdmin && (
          <div style={{ display: 'flex', gap: '20px', marginBottom: '16px', borderBottom: `1px solid ${C.border}` }}>
            <button 
              onClick={() => setActiveTab('candidates')}
              style={{
                padding: '8px 0 10px',
                fontSize: '13px',
                fontWeight: activeTab === 'candidates' ? 600 : 500,
                color: activeTab === 'candidates' ? (C.teal || '#0F766E') : C.textMid,
                borderBottom: activeTab === 'candidates' ? `2px solid ${C.teal || '#0F766E'}` : '2px solid transparent',
                background: 'transparent',
                borderTop: 'none',
                borderLeft: 'none',
                borderRight: 'none',
                cursor: 'pointer',
                marginBottom: '-1px'
              }}
            >
              Candidate Pipeline ({stats.total_candidates})
            </button>
            
            <button 
              onClick={() => setActiveTab('hr_team')}
              style={{
                padding: '8px 0 10px',
                fontSize: '13px',
                fontWeight: activeTab === 'hr_team' ? 600 : 500,
                color: activeTab === 'hr_team' ? (C.teal || '#0F766E') : C.textMid,
                borderBottom: activeTab === 'hr_team' ? `2px solid ${C.teal || '#0F766E'}` : '2px solid transparent',
                background: 'transparent',
                borderTop: 'none',
                borderLeft: 'none',
                borderRight: 'none',
                cursor: 'pointer',
                marginBottom: '-1px'
              }}
            >
              HR Personnel Directory ({hrAccounts.length})
            </button>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 1: Candidate Applications Pipeline
           ══════════════════════════════════════════════════════════════════ */}
        {activeTab === 'candidates' && (
          <>
            {/* Filter & Search Bar */}
            <div 
              style={{ 
                background: C.card, 
                border: `1px solid ${C.border}`, 
                borderRadius: '8px', 
                padding: '12px 14px', 
                marginBottom: '16px', 
                display: 'flex', 
                gap: '12px', 
                flexWrap: 'wrap', 
                alignItems: 'center', 
                justifyContent: 'space-between' 
              }}
            >
              <div style={{ position: 'relative', flex: 1, minWidth: '260px' }}>
                <FaSearch style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: C.textMid, fontSize: '12px' }} />
                <input 
                  type="text" 
                  placeholder="Search by candidate name, mobile, reference code..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{ 
                    width: '100%', 
                    padding: '8px 12px 8px 34px', 
                    background: C.bgSecondary, 
                    border: `1px solid ${C.border}`, 
                    borderRadius: '6px', 
                    fontSize: '13px', 
                    color: C.text, 
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', color: C.textMid, fontWeight: 500 }}>Status:</span>
                <select 
                  value={statusFilter} 
                  onChange={(e) => setStatusFilter(e.target.value)}
                  style={{ 
                    padding: '7px 10px', 
                    background: C.bgSecondary, 
                    border: `1px solid ${C.border}`, 
                    borderRadius: '6px', 
                    fontSize: '13px', 
                    color: C.text, 
                    outline: 'none',
                    cursor: 'pointer'
                  }}
                >
                  <option value="">All Applications</option>
                  <option value="REGISTERED">Registered</option>
                  <option value="INTERVIEW_PENDING">Interview Pending</option>
                  <option value="SELECTED">Selected</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="EMPLOYEE_CREATED">Onboarded</option>
                </select>
              </div>
            </div>

            {/* Candidate Table */}
            <div 
              style={{ 
                background: C.card, 
                border: `1px solid ${C.border}`, 
                borderRadius: '8px', 
                overflow: 'hidden' 
              }}
            >
              {candLoading ? (
                <div style={{ padding: '36px', textAlign: 'center', color: C.textMid, fontSize: '13px' }}>
                  Loading candidate directory...
                </div>
              ) : candidates.length === 0 ? (
                <div style={{ padding: '36px', textAlign: 'center', color: C.textMid, fontSize: '13px' }}>
                  No candidate records match the current filter.
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: C.bgSecondary, borderBottom: `1px solid ${C.border}`, color: C.textMid, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Reference</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Candidate</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Contact Details</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Qualification</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Experience</th>
                        {isSuperAdmin && <th style={{ padding: '10px 16px', fontWeight: 600 }}>Assigned HR</th>}
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Test Scores</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Status</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600, textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {candidates.map((cand) => (
                        <tr 
                          key={cand.id} 
                          style={{ borderBottom: `1px solid ${C.border}` }}
                        >
                          <td style={{ padding: '12px 16px', fontFamily: MONO_FONT, fontWeight: 600, color: C.teal || '#0F766E' }}>
                            <div>{cand.reference_code}</div>
                            {(() => {
                              const regInfo = getRegistrationDateInfo(cand.created_at);
                              if (!regInfo) return null;
                              return (
                                <div
                                  style={{
                                    marginTop: '4px',
                                    fontFamily: 'inherit',
                                    fontSize: '11px',
                                    fontWeight: regInfo.isToday ? 600 : 400,
                                    color: regInfo.isToday ? '#15803D' : C.textMid,
                                    display: 'inline-block',
                                    ...(regInfo.isToday
                                      ? {
                                          background: '#DCFCE7',
                                          border: '1px solid #86EFAC',
                                          padding: '1px 6px',
                                          borderRadius: '4px'
                                        }
                                      : {})
                                  }}
                                >
                                  {regInfo.formatted}
                                </div>
                              );
                            })()}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ fontWeight: 600, color: C.text }}>{cand.full_name}</div>
                            {cand.target_role && (
                              <div style={{ fontSize: '11px', color: C.textMid }}>{cand.target_role}</div>
                            )}
                          </td>
                          <td style={{ padding: '12px 16px', color: C.textMid }}>
                            <div style={{ color: C.text, fontFamily: MONO_FONT, fontSize: '12px' }}>{cand.mobile_number}</div>
                            <div style={{ fontSize: '11px' }}>{cand.email_id}</div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div>{cand.highest_qualification || '—'}</div>
                            {cand.passing_year && (
                              <div style={{ fontSize: '11px', color: C.textMid }}>Passout: {cand.passing_year}</div>
                            )}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div>{cand.experience_type || 'Fresher'}</div>
                            {cand.total_experience_years ? (
                              <div style={{ fontSize: '11px', color: C.textMid }}>{cand.total_experience_years} yrs</div>
                            ) : null}
                          </td>
                          {isSuperAdmin && (() => {
                            const UNASSIGNED_HR = ['Other', 'Other HR / Reference', ''];
                            const isOtherCandidate = !cand.assigned_hr_id && UNASSIGNED_HR.includes(cand.selected_hr || '');
                            if (!isOtherCandidate) {
                              return (
                                <td style={{ padding: '12px 16px', color: C.textMid, fontSize: '12px' }}>
                                  {cand.assigned_hr_name || cand.hr_name || cand.selected_hr || '—'}
                                </td>
                              );
                            }
                            return (
                              <td style={{ padding: '12px 16px' }}>
                                <select
                                  value={cand.assigned_hr_id || ''}
                                  onChange={(e) => handleAssignHR(cand.id, e.target.value)}
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    fontSize: '12px',
                                    background: C.bgSecondary,
                                    border: `1px solid ${C.border}`,
                                    color: C.text,
                                    cursor: 'pointer'
                                  }}
                                >
                                  <option value="">-- Assign HR --</option>
                                  {hrAccounts.map((hr) => (
                                    <option key={hr.id || hr._id} value={hr.id || hr._id}>
                                      {hr.fullName || hr.full_name || hr.email}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            );
                          })()}
                          <td style={{ padding: '12px 16px' }}>
                            {(() => {
                              const rounds = [
                                { label: 'Tech', score: cand.tech_score_percentage, correct: cand.tech_correct_answers, total: cand.tech_total_questions, status: cand.tech_assessment_status },
                                { label: 'HR', score: cand.hr_score_percentage, correct: cand.hr_correct_answers, total: cand.hr_total_questions, status: cand.hr_assessment_status }
                              ];
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                  {rounds.map((r) => {
                                    const hasScore = r.score !== null && r.score !== undefined;
                                    const st = String(r.status || '').toUpperCase();
                                    const passed = st === 'PASSED' || (hasScore && Number(r.score) >= 50);
                                    const failed = hasScore && !passed;
                                    const locked = st === 'LOCKED';
                                    return (
                                      <div key={r.label} style={{ display: 'inline-flex', flexDirection: 'column', gap: '2px' }}>
                                        <span style={{ fontSize: '10px', fontWeight: 700, color: C.textMid, textTransform: 'uppercase', letterSpacing: '0.03em' }}>{r.label}</span>
                                        {hasScore ? (
                                          <>
                                            <span style={{ fontSize: '12px', fontWeight: 700, color: C.text, fontFamily: MONO_FONT }}>
                                              {r.correct ?? '—'}/{r.total ?? '—'} ({Number(r.score).toFixed(0)}%)
                                            </span>
                                            <span style={{
                                              fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '4px', alignSelf: 'flex-start',
                                              background: passed ? '#DCFCE7' : failed ? '#FEE2E2' : '#F1F5F9',
                                              color: passed ? '#15803D' : failed ? '#B91C1C' : C.textMid,
                                              border: `1px solid ${passed ? '#86EFAC' : failed ? '#FCA5A5' : C.border}`
                                            }}>
                                              {passed ? 'PASSED' : failed ? 'FAILED' : '—'}
                                            </span>
                                          </>
                                        ) : (
                                          <span style={{ fontSize: '12px', color: C.textMid }}>{locked ? 'Locked' : '—'}</span>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            {renderStatusBadge(cand.interview_status)}
                          </td>
                          <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                              <button 
                                onClick={() => setViewCandModal(cand)}
                                title="Review candidate file"
                                style={{ 
                                  background: C.bgSecondary, 
                                  color: C.text, 
                                  border: `1px solid ${C.border}`, 
                                  padding: '5px 9px', 
                                  borderRadius: '4px', 
                                  fontSize: '12px', 
                                  fontWeight: 500, 
                                  cursor: 'pointer', 
                                  display: 'inline-flex', 
                                  alignItems: 'center', 
                                  gap: '4px' 
                                }}
                              >
                                <FaEye style={{ fontSize: '11px', color: C.textMid }} /> Review
                              </button>
                              <button
                                onClick={() => openAssessmentReview(cand)}
                                title="View technical test score & Q&A"
                                style={{
                                  background: C.card,
                                  color: C.text,
                                  border: `1px solid ${C.border}`,
                                  padding: '5px 9px',
                                  borderRadius: '4px',
                                  fontSize: '12px',
                                  fontWeight: 500,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px'
                                }}
                              >
                                <FaFileAlt style={{ fontSize: '11px', color: C.textMid }} /> Test
                              </button>
                              {canReassignTest && (
                                <button
                                  onClick={() => handleReAssignAssessment(cand)}
                                  disabled={reAssigningId === cand.id}
                                  title="Re-assign a fresh shuffled technical test"
                                  style={{
                                    background: C.card,
                                    color: '#1D4ED8',
                                    border: '1px solid #BFDBFE',
                                    padding: '5px 9px',
                                    borderRadius: '4px',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    cursor: reAssigningId === cand.id ? 'wait' : 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    opacity: reAssigningId === cand.id ? 0.6 : 1
                                  }}
                                >
                                  <FaSync style={{ fontSize: '11px' }} /> {reAssigningId === cand.id ? '...' : 'Re-Assign'}
                                </button>
                              )}
                              {cand.resume_url && (
                                <button
                                  onClick={() => setResumePreview({ name: `${cand.full_name} — Resume`, url: cand.resume_url })}
                                  title="View candidate resume"
                                  style={{
                                    background: C.bgSecondary,
                                    color: C.teal || '#047857',
                                    border: `1px solid ${C.border}`,
                                    padding: '5px 9px',
                                    borderRadius: '4px',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px'
                                  }}
                                >
                                  <FaFileAlt style={{ fontSize: '11px' }} /> Resume
                                </button>
                              )}
                              {!isSuperAdmin && (
                                <button 
                                  onClick={() => setInterviewModal(cand)}
                                  title="Enter interview evaluation"
                                  style={{ 
                                    background: C.card, 
                                    color: C.text, 
                                    border: `1px solid ${C.border}`, 
                                    padding: '5px 9px', 
                                    borderRadius: '4px', 
                                    fontSize: '12px', 
                                    fontWeight: 500, 
                                    cursor: 'pointer', 
                                    display: 'inline-flex', 
                                    alignItems: 'center', 
                                    gap: '4px' 
                                  }}
                                >
                                  <FaStar style={{ fontSize: '11px', color: '#D97706' }} /> Feedback
                                </button>
                              )}
                              {!isSuperAdmin && cand.interview_status !== 'EMPLOYEE_CREATED' && (() => {
                                const canOnboard = (cand.interview_status || '').toUpperCase() === 'SELECTED';
                                return (
                                  <button 
                                    disabled={!canOnboard}
                                    onClick={() => canOnboard && handleOpenSelectModal(cand)}
                                    title={canOnboard ? 'Allocate Employee ID and complete onboarding' : 'Candidate must be Selected before onboarding'}
                                    style={{ 
                                      background: canOnboard ? '#16A34A' : '#E2E8F0', 
                                      color: canOnboard ? '#ffffff' : '#64748B', 
                                      border: canOnboard ? 'none' : '1px solid #CBD5E1', 
                                      padding: '5px 10px', 
                                      borderRadius: '4px', 
                                      fontSize: '12px', 
                                      fontWeight: 600, 
                                      cursor: canOnboard ? 'pointer' : 'not-allowed', 
                                      opacity: canOnboard ? 1 : 0.75,
                                      display: 'inline-flex', 
                                      alignItems: 'center', 
                                      gap: '4px' 
                                    }}
                                  >
                                    <FaUserCheck style={{ fontSize: '11px' }} /> Onboard
                                  </button>
                                );
                              })()}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            TAB 2: HR Team Personnel Directory (Super Admin)
           ══════════════════════════════════════════════════════════════════ */}
        {activeTab === 'hr_team' && (
          <>
            <div 
              style={{ 
                background: C.card, 
                border: `1px solid ${C.border}`, 
                borderRadius: '8px', 
                padding: '12px 14px', 
                marginBottom: '16px', 
                display: 'flex', 
                gap: '16px', 
                alignItems: 'center', 
                justifyContent: 'space-between' 
              }}
            >
              <div style={{ position: 'relative', flex: 1, maxWidth: '360px' }}>
                <FaSearch style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: C.textMid, fontSize: '12px' }} />
                <input 
                  type="text" 
                  placeholder="Filter HR manager by name, email, employee ID..."
                  value={hrSearchTerm}
                  onChange={(e) => setHrSearchTerm(e.target.value)}
                  style={{ 
                    width: '100%', 
                    padding: '8px 12px 8px 34px', 
                    background: C.bgSecondary, 
                    border: `1px solid ${C.border}`, 
                    borderRadius: '6px', 
                    fontSize: '13px', 
                    color: C.text, 
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ fontSize: '12px', color: C.textMid, fontWeight: 500 }}>
                {filteredHRAccounts.length} Active Accounts
              </div>
            </div>

            {/* HR Accounts Table */}
            <div 
              style={{ 
                background: C.card, 
                border: `1px solid ${C.border}`, 
                borderRadius: '8px', 
                overflow: 'hidden' 
              }}
            >
              {hrLoading ? (
                <div style={{ padding: '36px', textAlign: 'center', color: C.textMid, fontSize: '13px' }}>
                  Loading HR directory...
                </div>
              ) : filteredHRAccounts.length === 0 ? (
                <div style={{ padding: '36px', textAlign: 'center', color: C.textMid, fontSize: '13px' }}>
                  <p style={{ margin: '0 0 12px 0' }}>No HR manager accounts found.</p>
                  <button 
                    onClick={() => setCreateHRModalOpen(true)}
                    style={{ background: C.teal, color: '#fff', border: 'none', padding: '6px 14px', borderRadius: '4px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    + Provision First HR Account
                  </button>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: C.bgSecondary, borderBottom: `1px solid ${C.border}`, color: C.textMid, fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>HR Manager</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Employee ID</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Contact Info</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Designation / Department</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Branch Office</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600 }}>Status</th>
                        <th style={{ padding: '10px 16px', fontWeight: 600, textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHRAccounts.map((hr) => (
                        <tr key={hr.id || hr._id} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ fontWeight: 600, color: C.text }}>{hr.fullName || 'HR Manager'}</div>
                            <span style={{ fontSize: '10px', color: C.textMid, textTransform: 'uppercase', letterSpacing: '0.02em' }}>
                              {hr.role}
                            </span>
                          </td>
                          <td style={{ padding: '12px 16px', fontFamily: MONO_FONT, fontWeight: 500, color: C.teal }}>
                            {hr.employeeId || '—'}
                          </td>
                          <td style={{ padding: '12px 16px', color: C.textMid }}>
                            <div style={{ color: C.text, fontSize: '12px' }}>{hr.email}</div>
                            <div style={{ fontSize: '11px', fontFamily: MONO_FONT }}>{hr.mobile}</div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div>{hr.designation || 'HR Manager'}</div>
                            <div style={{ fontSize: '11px', color: C.textMid }}>{hr.department || 'Human Resources'}</div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <select
                              value={hr.branch_office || ''}
                              onChange={async (e) => {
                                const nextBranch = e.target.value;
                                try {
                                  const res = await api.put(`/superadmin/admins/${hr.id || hr._id}`, { branch_office: nextBranch });
                                  if (res.data?.success) fetchHRAccounts();
                                } catch (err) {
                                  alert(err.response?.data?.message || 'Failed to update HR branch');
                                }
                              }}
                              style={{ padding: '4px 8px', borderRadius: '4px', fontSize: '12px', background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, cursor: 'pointer' }}
                            >
                              <option value="">-- Select Branch --</option>
                              {ACTIVE_BRANCHES.map((b) => (
                                <option key={b.name} value={b.name}>{b.name}</option>
                              ))}
                            </select>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            {hr.status === 'active' || hr.isActive ? (
                              <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, background: '#ECFDF5', color: '#065F46', border: '1px solid #A7F3D0' }}>
                                Active
                              </span>
                            ) : (
                              <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, background: '#FEF2F2', color: '#991B1B', border: '1px solid #FECACA' }}>
                                Suspended
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end' }}>
                              <button 
                                onClick={() => handleToggleHRBlock(hr.id || hr._id, hr.status)}
                                style={{ 
                                  background: C.bgSecondary, 
                                  color: hr.status === 'active' ? '#991B1B' : '#065F46', 
                                  border: `1px solid ${C.border}`, 
                                  padding: '5px 9px', 
                                  borderRadius: '4px', 
                                  fontSize: '12px', 
                                  fontWeight: 500, 
                                  cursor: 'pointer', 
                                  display: 'inline-flex', 
                                  alignItems: 'center', 
                                  gap: '4px' 
                                }}
                              >
                                {hr.status === 'active' ? <><FaBan style={{ fontSize: '10px' }} /> Suspend</> : <><FaCheck style={{ fontSize: '10px' }} /> Activate</>}
                              </button>
                              <button 
                                onClick={() => handleDeleteHRAccount(hr.id || hr._id)}
                                style={{ 
                                  background: 'transparent', 
                                  color: '#991B1B', 
                                  border: '1px solid rgba(239, 68, 68, 0.3)', 
                                  padding: '5px 9px', 
                                  borderRadius: '4px', 
                                  fontSize: '12px', 
                                  fontWeight: 500, 
                                  cursor: 'pointer', 
                                  display: 'inline-flex', 
                                  alignItems: 'center', 
                                  gap: '4px' 
                                }}
                              >
                                <FaTrash style={{ fontSize: '10px' }} /> Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* HR Help & FAQ lives on its own page now: /hr/help */}

        {/* ══════════════════════════════════════════════════════════════════
            MODAL 1: Candidate Review Drawer
           ══════════════════════════════════════════════════════════════════ */}
        {viewCandModal && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
            <div style={{ background: C.card, borderRadius: '12px', padding: '24px', width: '100%', maxWidth: '640px', maxHeight: '88vh', overflowY: 'auto', border: `1px solid ${C.border}`, boxShadow: '0 8px 30px rgba(0,0,0,0.12)' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', borderBottom: `1px solid ${C.border}`, paddingBottom: '14px' }}>
                <div>
                  <div style={{ fontSize: '11px', fontFamily: MONO_FONT, fontWeight: 600, color: C.teal || '#0F766E', letterSpacing: '0.02em' }}>
                    {viewCandModal.reference_code}
                  </div>
                  <h2 style={{ fontSize: '18px', fontWeight: 600, color: C.text, margin: '2px 0 0' }}>{viewCandModal.full_name}</h2>
                </div>
                <button 
                  onClick={() => setViewCandModal(null)} 
                  style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.textMid, width: '30px', height: '30px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <FaTimes style={{ fontSize: '12px' }} />
                </button>
              </div>

              {/* Status Row */}
              <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', alignItems: 'center' }}>
                {renderStatusBadge(viewCandModal.interview_status)}
                {viewCandModal.employee_id && (
                  <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600, background: C.bgSecondary, color: C.text, border: `1px solid ${C.border}`, fontFamily: MONO_FONT }}>
                    ID: {viewCandModal.employee_id}
                  </span>
                )}
              </div>

              {/* Candidate Info Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '20px' }}>
                <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '6px', border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 500 }}>Contact</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: C.text, marginTop: '2px', fontFamily: MONO_FONT }}>{viewCandModal.mobile_number}</div>
                  <div style={{ fontSize: '12px', color: C.textMid }}>{viewCandModal.email_id}</div>
                </div>

                <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '6px', border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 500 }}>Qualification</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: C.text, marginTop: '2px' }}>{viewCandModal.highest_qualification || '—'}</div>
                  <div style={{ fontSize: '12px', color: C.textMid }}>Passout: {viewCandModal.passing_year || 'N/A'}</div>
                </div>

                <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '6px', border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 500 }}>Experience</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: C.text, marginTop: '2px' }}>{viewCandModal.experience_type || 'Fresher'} ({viewCandModal.total_experience_years || 0} yrs)</div>
                  <div style={{ fontSize: '12px', color: C.textMid }}>Company: {viewCandModal.current_company || 'N/A'}</div>
                </div>

                <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '6px', border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 500 }}>Salary Expectations</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: C.text, marginTop: '2px', fontFamily: MONO_FONT }}>
                    {viewCandModal.expected_salary ? `₹${Number(viewCandModal.expected_salary).toLocaleString('en-IN')}` : 'Not specified'}
                  </div>
                </div>

                <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '6px', border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 500 }}>Joining Availability</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: C.text, marginTop: '2px' }}>
                    {viewCandModal.immediate_joining ? 'Immediate' : `${viewCandModal.notice_period_days || 0} days notice`}
                  </div>
                </div>

                <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '6px', border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 500 }}>Address</div>
                  <div style={{ fontSize: '12px', color: C.text, marginTop: '2px' }}>{viewCandModal.current_address || '—'}</div>
                </div>

                <div style={{ background: C.bgSecondary, padding: '10px 12px', borderRadius: '6px', border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 500 }}>Fluent Languages</div>
                  <div style={{ fontSize: '12px', color: C.text, marginTop: '2px', lineHeight: 1.5 }}>
                    {viewCandModal.fluent_languages || '—'}
                  </div>
                </div>
              </div>

              {/* Offer Terms */}
              <div style={{ background: C.bgSecondary, padding: '12px 14px', borderRadius: '6px', border: `1px solid ${C.border}`, marginBottom: '16px' }}>
                <div style={{ fontSize: '11px', fontWeight: 600, color: C.textMid, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '8px' }}>
                  Terms &amp; Allocation
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px' }}>
                  <div>
                    <span style={{ fontSize: '11px', color: C.textMid }}>Offered Compensation:</span>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: C.text, fontFamily: MONO_FONT }}>
                      {viewCandModal.offered_salary ? `₹${Number(viewCandModal.offered_salary).toLocaleString('en-IN')}` : 'Pending assignment'}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '11px', color: C.textMid }}>Designation:</span>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>
                      {viewCandModal.offered_designation || viewCandModal.target_role || 'Sales Executive'}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '11px', color: C.textMid }}>Assigned HR:</span>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>
                      {viewCandModal.assigned_hr_name || viewCandModal.hr_name || 'Unassigned'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Technical Assessment Summary */}
              <div style={{ background: C.bgSecondary, padding: '12px 14px', borderRadius: '6px', border: `1px solid ${C.border}`, marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 600, color: C.textMid, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Practical / Technical Test
                    </div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: C.text, marginTop: '3px', fontFamily: MONO_FONT }}>
                      {viewCandModal.tech_score_percentage !== null && viewCandModal.tech_score_percentage !== undefined
                        ? `${viewCandModal.tech_correct_answers ?? '—'}/${viewCandModal.tech_total_questions ?? '—'} (${Number(viewCandModal.tech_score_percentage).toFixed(0)}%)`
                        : 'Not attempted'}
                    </div>
                  </div>
                  <div style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                    {viewCandModal.tech_assessment_status && (
                      <span style={{
                        fontSize: '11px', fontWeight: 700, padding: '3px 10px', borderRadius: '4px',
                        background: String(viewCandModal.tech_assessment_status).toUpperCase() === 'PASSED' ? '#DCFCE7' : '#FEE2E2',
                        color: String(viewCandModal.tech_assessment_status).toUpperCase() === 'PASSED' ? '#15803D' : '#B91C1C',
                        border: `1px solid ${String(viewCandModal.tech_assessment_status).toUpperCase() === 'PASSED' ? '#86EFAC' : '#FCA5A5'}`
                      }}>
                        {String(viewCandModal.tech_assessment_status).toUpperCase()}
                      </span>
                    )}
                    <button
                      onClick={() => openAssessmentReview(viewCandModal)}
                      style={{ background: C.card, color: C.text, border: `1px solid ${C.border}`, padding: '6px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      View Test Paper / Q&amp;A
                    </button>
                    {canReassignTest && (
                      <button
                        onClick={() => { setViewCandModal(null); handleReAssignAssessment(viewCandModal); }}
                        disabled={reAssigningId === viewCandModal.id}
                        style={{ background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', padding: '6px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 700, cursor: reAssigningId === viewCandModal.id ? 'wait' : 'pointer' }}
                      >
                        {reAssigningId === viewCandModal.id ? 'Re-assigning...' : 'Re-Assign Test'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* HR Round Assessment Summary */}
              <div style={{ background: C.bgSecondary, padding: '12px 14px', borderRadius: '6px', border: `1px solid ${C.border}`, marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 600, color: C.textMid, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      HR Round Test
                    </div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: C.text, marginTop: '3px', fontFamily: MONO_FONT }}>
                      {viewCandModal.hr_score_percentage !== null && viewCandModal.hr_score_percentage !== undefined
                        ? `${viewCandModal.hr_correct_answers ?? '—'}/${viewCandModal.hr_total_questions ?? '—'} (${Number(viewCandModal.hr_score_percentage).toFixed(0)}%)`
                        : String(viewCandModal.hr_assessment_status || '').toUpperCase() === 'LOCKED' ? 'Locked — pass Technical first' : 'Not attempted'}
                    </div>
                  </div>
                  <div style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                    {viewCandModal.hr_assessment_status && (
                      <span style={{
                        fontSize: '11px', fontWeight: 700, padding: '3px 10px', borderRadius: '4px',
                        background: String(viewCandModal.hr_assessment_status).toUpperCase() === 'PASSED' ? '#DCFCE7' : String(viewCandModal.hr_assessment_status).toUpperCase() === 'LOCKED' ? '#F1F5F9' : '#FEE2E2',
                        color: String(viewCandModal.hr_assessment_status).toUpperCase() === 'PASSED' ? '#15803D' : String(viewCandModal.hr_assessment_status).toUpperCase() === 'LOCKED' ? C.textMid : '#B91C1C',
                        border: `1px solid ${String(viewCandModal.hr_assessment_status).toUpperCase() === 'PASSED' ? '#86EFAC' : String(viewCandModal.hr_assessment_status).toUpperCase() === 'LOCKED' ? C.border : '#FCA5A5'}`
                      }}>
                        {String(viewCandModal.hr_assessment_status).toUpperCase()}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Feedback History */}
              {viewCandModal.interview_feedback && (
                <div style={{ background: C.bgSecondary, padding: '12px 14px', borderRadius: '6px', border: `1px solid ${C.border}`, marginBottom: '16px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 600, color: C.textMid, marginBottom: '4px' }}>Interview Evaluation</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: C.text }}>Rating: {viewCandModal.interview_rating || 0} / 5</div>
                  <div style={{ fontSize: '12px', color: C.textMid, marginTop: '2px', fontStyle: 'italic' }}>
                    "{viewCandModal.interview_feedback}"
                  </div>
                </div>
              )}

              {/* Resume Document — inline preview */}
              {viewCandModal.resume_url && (
                <div style={{ marginBottom: '20px' }}>
                  <button
                    onClick={() => setResumePreview({ name: `${viewCandModal.full_name} — Resume`, url: viewCandModal.resume_url })}
                    style={{
                      background: C.bgSecondary,
                      color: C.teal || '#047857',
                      border: `1px solid ${C.border}`,
                      padding: '10px 16px',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      fontSize: '13px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}
                  >
                    <FaFileAlt style={{ fontSize: '14px' }} /> View Candidate Resume
                  </button>
                  {viewCandModal.resume_file_name && (
                    <span style={{ fontSize: '11.5px', color: C.textMid, marginLeft: '10px' }}>{viewCandModal.resume_file_name}</span>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', borderTop: `1px solid ${C.border}`, paddingTop: '14px' }}>
                <button 
                  onClick={() => setViewCandModal(null)} 
                  style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, padding: '7px 14px', borderRadius: '6px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
                >
                  Dismiss
                </button>
                {viewCandModal.interview_status !== 'EMPLOYEE_CREATED' && !isSuperAdmin && (() => {
                  const canOnboard = (viewCandModal.interview_status || '').toUpperCase() === 'SELECTED';
                  return (
                    <button 
                      disabled={!canOnboard}
                      onClick={() => { 
                        if (!canOnboard) return;
                        const cand = viewCandModal; 
                        setViewCandModal(null); 
                        handleOpenSelectModal(cand); 
                      }} 
                      title={canOnboard ? 'Allocate Employee ID and complete onboarding' : 'Candidate must be Selected before onboarding'}
                      style={{ 
                        background: canOnboard ? '#16A34A' : '#E2E8F0', 
                        color: canOnboard ? '#fff' : '#64748B', 
                        border: canOnboard ? 'none' : '1px solid #CBD5E1', 
                        padding: '7px 16px', 
                        borderRadius: '6px', 
                        fontSize: '13px', 
                        fontWeight: 600, 
                        cursor: canOnboard ? 'pointer' : 'not-allowed',
                        opacity: canOnboard ? 1 : 0.75
                      }}
                    >
                      Onboard Candidate
                    </button>
                  );
                })()}
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            MODAL: Resume Preview (inline PDF / file viewer)
           ══════════════════════════════════════════════════════════════════ */}
        {resumePreview && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: '16px' }}>
            <div style={{ background: C.card, borderRadius: '12px', width: '100%', maxWidth: '860px', height: '88vh', display: 'flex', flexDirection: 'column', border: `1px solid ${C.border}`, boxShadow: '0 8px 30px rgba(0,0,0,0.18)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', borderBottom: `1px solid ${C.border}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  <FaFileAlt style={{ color: C.teal || '#047857', fontSize: '15px', flexShrink: 0 }} />
                  <span style={{ fontSize: '14px', fontWeight: 700, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{resumePreview.name}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <a href={resumePreview.url} target="_blank" rel="noreferrer" style={{ fontSize: '12px', fontWeight: 600, color: C.teal || '#047857', textDecoration: 'none', padding: '6px 12px', border: `1px solid ${C.border}`, borderRadius: '6px', background: C.bgSecondary }}>
                    Open in New Tab
                  </a>
                  <button onClick={() => setResumePreview(null)} style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.textMid, width: '30px', height: '30px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <FaTimes style={{ fontSize: '12px' }} />
                  </button>
                </div>
              </div>
              <div style={{ flex: 1, background: C.bgSecondary }}>
                {/\.pdf($|\?)/i.test(resumePreview.url) ? (
                  <iframe src={resumePreview.url} title="Candidate Resume" style={{ width: '100%', height: '100%', border: 'none', borderRadius: '0 0 12px 12px' }} />
                ) : /\.(png|jpe?g|gif|webp)($|\?)/i.test(resumePreview.url) ? (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', padding: '16px' }}>
                    <img src={resumePreview.url} alt="Candidate Resume" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: '8px' }} />
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: '12px' }}>
                    <FaFileAlt style={{ fontSize: '40px', color: C.textMid }} />
                    <div style={{ fontSize: '13px', color: C.textMid }}>Preview not available for this file type.</div>
                    {canExport && (
                    <a href={resumePreview.url} target="_blank" rel="noreferrer" style={{ fontSize: '13px', fontWeight: 700, color: '#fff', background: C.teal || '#047857', padding: '9px 20px', borderRadius: '8px', textDecoration: 'none' }}>
                      Download / Open Resume
                    </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            MODAL 2: Approve & Allocate Employee ID
           ══════════════════════════════════════════════════════════════════ */}
        {selectedCandModal && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
            <div style={{ background: C.card, borderRadius: '12px', padding: '24px', width: '100%', maxWidth: '480px', border: `1px solid ${C.border}`, boxShadow: '0 8px 30px rgba(0,0,0,0.12)' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', borderBottom: `1px solid ${C.border}`, paddingBottom: '12px' }}>
                <div>
                  <h2 style={{ fontSize: '16px', fontWeight: 600, color: C.text, margin: 0 }}>Candidate Selection &amp; Onboarding</h2>
                  <div style={{ fontSize: '12px', color: C.textMid, marginTop: '2px' }}>
                    {selectedCandModal.full_name} ({selectedCandModal.reference_code})
                  </div>
                </div>
                <button 
                  onClick={() => setSelectedCandModal(null)} 
                  style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.textMid, width: '28px', height: '28px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <FaTimes style={{ fontSize: '11px' }} />
                </button>
              </div>

              <form onSubmit={handleSelectCandidateSubmit}>
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Offered Monthly Compensation (₹) *</label>
                  <input
                    type="number"
                    required
                    value={selectionForm.offered_salary}
                    onChange={(e) => {
                      const v = e.target.value;
                      const m = parseFloat(v);
                      setSelectionForm({
                        ...selectionForm,
                        offered_salary: v,
                        annual_ctc: v === '' || !Number.isFinite(m) ? '' : String(Math.round(m * 12))
                      });
                    }}
                    placeholder="e.g. 25000"
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }}
                  />
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Annual CTC (₹)</label>
                  <input
                    type="number"
                    value={selectionForm.annual_ctc}
                    onChange={(e) => {
                      const v = e.target.value;
                      const c = parseFloat(v);
                      setSelectionForm({
                        ...selectionForm,
                        annual_ctc: v,
                        offered_salary: v === '' || !Number.isFinite(c) ? '' : String(Math.round(c / 12))
                      });
                    }}
                    placeholder="e.g. 310000"
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }}
                  />
                  {(parseFloat(selectionForm.offered_salary) > 0 || parseFloat(selectionForm.annual_ctc) > 0) && (
                    <div style={{ fontSize: '11px', color: C.textMid, marginTop: '4px' }}>
                      Monthly: ₹{Number(parseFloat(selectionForm.offered_salary) || 0).toLocaleString('en-IN')} | CTC: ₹{Number(parseFloat(selectionForm.annual_ctc) || 0).toLocaleString('en-IN')}
                    </div>
                  )}
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Allocated Designation *</label>
                  <select 
                    value={selectionForm.offered_designation} 
                    onChange={(e) => setSelectionForm({ ...selectionForm, offered_designation: e.target.value })} 
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }}
                  >
                    <option value="TC">Telecaller (TC)</option>
                    <option value="Team Leader">Team Leader</option>
                    <option value="Manager">Manager</option>
                    <option value="Sales Executive">Sales Executive</option>
                  </select>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Department *</label>
                  <input 
                    type="text" 
                    required 
                    value={selectionForm.offered_department} 
                    onChange={(e) => setSelectionForm({ ...selectionForm, offered_department: e.target.value })} 
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} 
                  />
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Expected Date of Joining</label>
                  <input 
                    type="date" 
                    value={selectionForm.expected_joining_date} 
                    onChange={(e) => setSelectionForm({ ...selectionForm, expected_joining_date: e.target.value })} 
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} 
                  />
                </div>

                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', borderTop: `1px solid ${C.border}`, paddingTop: '14px' }}>
                  <button 
                    type="button" 
                    onClick={() => setSelectedCandModal(null)} 
                    style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, padding: '7px 14px', borderRadius: '6px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    style={{ background: C.teal || '#0F766E', color: '#fff', border: 'none', padding: '7px 16px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Allocate EMP ID &amp; Provision
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            MODAL 3: Interview Feedback
           ══════════════════════════════════════════════════════════════════ */}
        {interviewModal && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
            <div style={{ background: C.card, borderRadius: '12px', padding: '24px', width: '100%', maxWidth: '480px', border: `1px solid ${C.border}`, boxShadow: '0 8px 30px rgba(0,0,0,0.12)' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', borderBottom: `1px solid ${C.border}`, paddingBottom: '12px' }}>
                <div>
                  <h2 style={{ fontSize: '16px', fontWeight: 600, color: C.text, margin: 0 }}>Interview Evaluation</h2>
                  <div style={{ fontSize: '12px', color: C.textMid, marginTop: '2px' }}>
                    {interviewModal.full_name} ({interviewModal.reference_code})
                  </div>
                </div>
                <button 
                  onClick={() => setInterviewModal(null)} 
                  style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.textMid, width: '28px', height: '28px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <FaTimes style={{ fontSize: '11px' }} />
                </button>
              </div>

              <form onSubmit={handleFeedbackSubmit}>
                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Evaluation Stage *</label>
                  <select 
                    value={feedbackForm.interview_status} 
                    onChange={(e) => setFeedbackForm({ ...feedbackForm, interview_status: e.target.value })} 
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }}
                  >
                    <option value="REGISTERED">Registered</option>
                    <option value="INTERVIEW_PENDING">Interview Pending</option>
                    <option value="SELECTED">Selected for Offer</option>
                    <option value="REJECTED">Declined / Rejected</option>
                  </select>
                </div>

                <div style={{ marginBottom: '14px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Score (1 - 5)</label>
                  <input 
                    type="number" 
                    min="1" 
                    max="5" 
                    value={feedbackForm.interview_rating} 
                    onChange={(e) => setFeedbackForm({ ...feedbackForm, interview_rating: e.target.value })} 
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} 
                  />
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Evaluation Notes</label>
                  <textarea 
                    rows="3" 
                    value={feedbackForm.interview_feedback} 
                    onChange={(e) => setFeedbackForm({ ...feedbackForm, interview_feedback: e.target.value })} 
                    placeholder="Enter interview evaluation notes and candidate observations..." 
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} 
                  />
                </div>

                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', borderTop: `1px solid ${C.border}`, paddingTop: '14px' }}>
                  <button 
                    type="button" 
                    onClick={() => setInterviewModal(null)} 
                    style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, padding: '7px 14px', borderRadius: '6px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    style={{ background: C.teal || '#0F766E', color: '#fff', border: 'none', padding: '7px 16px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Save Notes
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            MODAL 4: Provision HR Manager Account
           ══════════════════════════════════════════════════════════════════ */}
        {createHRModalOpen && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
            <div style={{ background: C.card, borderRadius: '12px', padding: '24px', width: '100%', maxWidth: '520px', border: `1px solid ${C.border}`, boxShadow: '0 8px 30px rgba(0,0,0,0.12)' }}>
              
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', borderBottom: `1px solid ${C.border}`, paddingBottom: '12px' }}>
                <div>
                  <h2 style={{ fontSize: '16px', fontWeight: 600, margin: 0, color: C.text }}>Provision HR Account</h2>
                  <div style={{ fontSize: '12px', color: C.textMid, marginTop: '2px' }}>Administrative account for talent operations</div>
                </div>
                <button 
                  onClick={() => setCreateHRModalOpen(false)} 
                  style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.textMid, width: '28px', height: '28px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <FaTimes style={{ fontSize: '11px' }} />
                </button>
              </div>

              <form onSubmit={handleCreateHRSubmit}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Full Name *</label>
                    <input type="text" required value={hrForm.fullName} onChange={(e) => setHrForm({ ...hrForm, fullName: e.target.value })} placeholder="Full name" style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Corporate Email *</label>
                    <input type="email" required value={hrForm.email} onChange={(e) => setHrForm({ ...hrForm, email: e.target.value })} placeholder="hr@gharkapaisa.in" style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Mobile Number *</label>
                    <input type="tel" required value={hrForm.mobile} onChange={(e) => setHrForm({ ...hrForm, mobile: e.target.value })} placeholder="10-digit mobile" style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Designation *</label>
                    <input type="text" required value={hrForm.designation} onChange={(e) => setHrForm({ ...hrForm, designation: e.target.value })} placeholder="HR Manager" style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Branch Office *</label>
                    <select required value={hrForm.branch_office} onChange={(e) => setHrForm({ ...hrForm, branch_office: e.target.value })} style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }}>
                      <option value="">Select Branch Office</option>
                      {ACTIVE_BRANCHES.map((b) => (
                        <option key={b.name} value={b.name}>{b.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Initial Password *</label>
                    <input type="password" required value={hrForm.password} onChange={(e) => setHrForm({ ...hrForm, password: e.target.value })} placeholder="••••••••" style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>Confirm Password *</label>
                    <input type="password" required value={hrForm.confirmPassword} onChange={(e) => setHrForm({ ...hrForm, confirmPassword: e.target.value })} placeholder="••••••••" style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }} />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', borderTop: `1px solid ${C.border}`, paddingTop: '14px' }}>
                  <button 
                    type="button" 
                    onClick={() => setCreateHRModalOpen(false)} 
                    style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, padding: '7px 14px', borderRadius: '6px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    disabled={createLoading} 
                    style={{ background: C.teal || '#0F766E', color: '#fff', border: 'none', padding: '7px 16px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    {createLoading ? 'Provisioning...' : 'Provision Account'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            MODAL: Technical Assessment Q&A Review
           ══════════════════════════════════════════════════════════════════ */}
        {assessmentReview && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: '16px' }}>
            <div style={{ background: C.card, borderRadius: '12px', width: '100%', maxWidth: '780px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', border: `1px solid ${C.border}`, boxShadow: '0 8px 30px rgba(0,0,0,0.2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: `1px solid ${C.border}` }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: C.text }}>
                    Assessment Review — {assessmentReview.candidate?.full_name || assessmentReview.candidate?.reference_code || ''}
                  </h3>
                  {assessmentReview.combinedResult && (
                    <div style={{ fontSize: '12px', color: C.textMid, marginTop: '3px', fontFamily: MONO_FONT }}>
                      Combined: Tech {assessmentReview.combinedResult.technicalCorrect}/{assessmentReview.combinedResult.technicalTotal} · HR {assessmentReview.combinedResult.hrCorrect}/{assessmentReview.combinedResult.hrTotal} · Overall {assessmentReview.combinedResult.percentage}%
                    </div>
                  )}
                </div>
                <button onClick={() => setAssessmentReview(null)} style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.textMid, width: '30px', height: '30px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FaTimes style={{ fontSize: '12px' }} />
                </button>
              </div>
              <div style={{ overflowY: 'auto', padding: '16px 20px' }}>
                {assessmentReview.loading || assessmentReviewLoading ? (
                  <div style={{ padding: '30px', textAlign: 'center', color: C.textMid, fontSize: '13px' }}>Loading test paper...</div>
                ) : assessmentReview.error ? (
                  <div style={{ padding: '20px', color: '#B91C1C', fontSize: '13px' }}>{assessmentReview.error}</div>
                ) : (() => {
                  const reviewAttempts = (assessmentReview.rounds || []).flatMap((round) =>
                    (round.attempts || []).map((entry) => ({
                      key: `${round.assessment_type}-${entry.attempt?.attempt_id}`,
                      type: round.assessment_type,
                      ...entry
                    }))
                  );
                  const active = reviewAttempts.find((a) => a.key === selectedReviewAttemptKey) || reviewAttempts[0] || null;
                  if (!active) {
                    return (
                      <div style={{ padding: '30px', textAlign: 'center', color: C.textMid, fontSize: '13px' }}>No assessment attempts found for this candidate.</div>
                    );
                  }
                  return (
                    <div>
                      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '14px' }}>
                        <select
                          value={active.key}
                          onChange={(e) => setSelectedReviewAttemptKey(e.target.value)}
                          style={{ padding: '7px 10px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '12px', color: C.text, fontWeight: 600 }}
                        >
                          {reviewAttempts.map((a) => (
                            <option key={a.key} value={a.key}>
                              {a.type === 'HR_ROUND' ? 'HR Round' : 'Technical'} - Attempt {a.attempt?.attempt_number ?? '?'}{a.attempt?.round_number ? ` (Round ${a.attempt.round_number})` : ''}
                            </option>
                          ))}
                        </select>
                        {active.attempt && (
                          <span style={{ fontSize: '11px', color: C.textMid, fontFamily: MONO_FONT }}>
                            {active.attempt.correct_answers}/{active.attempt.total_questions} ({Number(active.attempt.score_percentage || 0).toFixed(0)}%) · {active.attempt.assignment_status}
                          </span>
                        )}
                      </div>
                      {(active.questions || []).length === 0 ? (
                        <div style={{ padding: '14px', textAlign: 'center', color: C.textMid, fontSize: '12px', background: C.bgSecondary, borderRadius: '8px', border: `1px solid ${C.border}` }}>No answers recorded for this attempt.</div>
                      ) : (
                        <div style={{ display: 'grid', gap: '14px' }}>
                          {active.questions.map((q) => (
                            <div key={q.id || q.index} style={{ border: `1px solid ${C.border}`, borderRadius: '8px', padding: '12px 14px', background: C.bgSecondary }}>
                              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: C.textMid, fontFamily: MONO_FONT, marginTop: '2px' }}>Q{q.index}</span>
                                <div style={{ flex: 1 }}>
                                  {q.topic && <div style={{ fontSize: '11px', color: C.textMid, marginBottom: '3px' }}>{q.topic}</div>}
                                  <div style={{ fontSize: '13px', fontWeight: 600, color: C.text, marginBottom: '8px' }}>{q.question}</div>
                                  <div style={{ display: 'grid', gap: '5px' }}>
                                    {(q.options || []).map((opt) => {
                                      const isSel = opt.isSelected;
                                      const isCorr = opt.isCorrect;
                                      let bg = C.card;
                                      let border = C.border;
                                      let color = C.text;
                                      if (isCorr) { bg = '#F0FDF4'; border = '#86EFAC'; color = '#14532D'; }
                                      if (isSel && !isCorr) { bg = '#FEF2F2'; border = '#FCA5A5'; color = '#7F1D1D'; }
                                      if (isSel && isCorr) { bg = '#DCFCE7'; border = '#22C55E'; color = '#14532D'; }
                                      return (
                                        <div key={opt.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 10px', borderRadius: '6px', background: bg, border: `1px solid ${border}`, fontSize: '12.5px', color }}>
                                          <span style={{ fontWeight: 700, fontFamily: MONO_FONT, minWidth: '18px' }}>{opt.key}.</span>
                                          <span style={{ flex: 1 }}>{opt.text}</span>
                                          {isCorr && <span style={{ fontSize: '10px', fontWeight: 800, color: '#15803D' }}>CORRECT</span>}
                                          {isSel && !isCorr && <span style={{ fontSize: '10px', fontWeight: 800, color: '#B91C1C' }}>SELECTED (WRONG)</span>}
                                          {isSel && isCorr && <span style={{ fontSize: '10px', fontWeight: 800, color: '#15803D' }}>SELECTED ✓</span>}
                                        </div>
                                      );
                                    })}
                                  </div>
                                  {q.selected_option === null && (
                                    <div style={{ fontSize: '11px', color: '#B45309', marginTop: '6px', fontWeight: 600 }}>Not answered</div>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        )}

        {/* Modal: Re-assign Assessment Round (Technical or HR) */}
        {canReassignTest && reAssignModal && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: '16px' }}>
            <div style={{ background: C.card, borderRadius: '12px', width: '100%', maxWidth: '440px', border: `1px solid ${C.border}`, boxShadow: '0 8px 30px rgba(0,0,0,0.2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '16px 20px', borderBottom: `1px solid ${C.border}` }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: C.text }}>Re-assign Assessment Round</h3>
                  <p style={{ margin: '3px 0 0', fontSize: '12px', color: C.textMid }}>
                    {reAssignModal.full_name} ({reAssignModal.reference_code})
                  </p>
                </div>
                <button onClick={() => setReAssignModal(null)} style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.textMid, width: '30px', height: '30px', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FaTimes style={{ fontSize: '12px' }} />
                </button>
              </div>
              <div style={{ padding: '18px 20px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '6px' }}>
                  Select Assessment Round
                </label>
                <select
                  value={reAssignType}
                  onChange={(e) => setReAssignType(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }}
                >
                  <option value="TECHNICAL">Technical Round</option>
                  <option value="HR_ROUND">HR Round</option>
                </select>
                <p style={{ margin: '10px 0 0', fontSize: '12px', color: C.textMid }}>
                  {reAssignType === 'TECHNICAL'
                    ? 'The candidate will get a fresh shuffled Technical Test and the HR Round stays locked until they pass.'
                    : 'HR Round can only be reassigned after the Technical Round is passed.'}
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
                  <button
                    type="button"
                    onClick={() => setReAssignModal(null)}
                    style={{ background: C.bgSecondary, color: C.text, border: `1px solid ${C.border}`, padding: '8px 16px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmReAssignAssessment}
                    disabled={reAssigningId === reAssignModal.id}
                    style={{ background: '#0F766E', color: '#FFFFFF', border: 'none', padding: '8px 18px', borderRadius: '6px', fontSize: '13px', fontWeight: 700, cursor: reAssigningId === reAssignModal.id ? 'wait' : 'pointer', opacity: reAssigningId === reAssignModal.id ? 0.65 : 1 }}
                  >
                    {reAssigningId === reAssignModal.id ? 'Re-assigning...' : 'Re-assign'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Transfer Candidates Between HR Accounts (Super Admin) */}
        {transferModalOpen && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '10px', width: '100%', maxWidth: '560px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)' }}>
              <div style={{ padding: '16px 20px', borderBottom: `1px solid ${C.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: C.text }}>Transfer Candidates Between HRs</h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: C.textMid }}>Reassign candidates when an HR leaves, is suspended, or is replaced</p>
                </div>
                <button type="button" onClick={() => setTransferModalOpen(false)} style={{ background: 'transparent', border: 'none', color: C.textMid, fontSize: '16px', cursor: 'pointer' }}>
                  <FaTimes />
                </button>
              </div>
              <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>From HR (any HR, including inactive)</label>
                  <select
                    value={transferForm.from_hr_id}
                    onChange={(e) => {
                      setTransferForm({ ...transferForm, from_hr_id: e.target.value });
                      setSelectedCandidateIds([]);
                      setSourceCandSearch('');
                      setTransferPreview(null);
                    }}
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }}
                  >
                    <option value="">-- Select Source HR --</option>
                    {hrAccounts.map((hr) => {
                      const hrId = hr.id || hr._id;
                      const hrName = hr.fullName || hr.full_name || hr.email;
                      const hrStatus = hr.status ? ` (${hr.status})` : '';
                      return <option key={hrId} value={hrId}>{hrName}{hrStatus}</option>;
                    })}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>To HR (active HR) *</label>
                  <select
                    value={transferForm.to_hr_id}
                    onChange={(e) => { setTransferForm({ ...transferForm, to_hr_id: e.target.value }); setTransferPreview(null); }}
                    style={{ width: '100%', padding: '8px 12px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '13px', color: C.text, boxSizing: 'border-box' }}
                  >
                    <option value="">-- Select Target Active HR --</option>
                    {activeHrList.map((hr) => (
                      <option key={hr.id} value={hr.id}>{hr.full_name}</option>
                    ))}
                  </select>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: C.textMid, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={transferForm.include_closed}
                    onChange={(e) => { setTransferForm({ ...transferForm, include_closed: e.target.checked }); setTransferPreview(null); }}
                  />
                  Include closed candidates (Rejected / Suspended / Onboarded)
                </label>

                {/* Select Specific Candidate Applications (Multi-select for selected From HR) */}
                {transferForm.from_hr_id && (() => {
                  const q = sourceCandSearch.trim().toLowerCase();
                  const visibleCandidates = sourceHrCandidates.filter((c) => {
                    if (!q) return true;
                    return [c.full_name, c.reference_code, c.mobile_number, c.email_id, c.target_role, c.interview_status]
                      .filter(Boolean)
                      .some((v) => String(v).toLowerCase().includes(q));
                  });
                  const allVisibleSelected = visibleCandidates.length > 0 && visibleCandidates.every((c) => selectedCandidateIds.includes(c.id));
                  return (
                    <div style={{ border: `1px solid ${C.border}`, borderRadius: '8px', background: C.bgSecondary, padding: '10px 12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: C.text }}>
                            Select Candidate Applications ({selectedCandidateIds.length} selected of {sourceHrCandidates.length})
                          </div>
                          <div style={{ fontSize: '11px', color: C.textMid }}>
                            Only showing this HR's applications. Leave none selected to transfer all.
                          </div>
                        </div>
                        {visibleCandidates.length > 0 && (
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                              type="button"
                              onClick={() => {
                                if (allVisibleSelected) {
                                  const visibleSet = new Set(visibleCandidates.map((c) => c.id));
                                  setSelectedCandidateIds((prev) => prev.filter((id) => !visibleSet.has(id)));
                                } else {
                                  setSelectedCandidateIds((prev) => Array.from(new Set([...prev, ...visibleCandidates.map((c) => c.id)])));
                                }
                                setTransferPreview(null);
                              }}
                              style={{ background: C.card, border: `1px solid ${C.border}`, color: C.text, padding: '4px 8px', borderRadius: '5px', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}
                            >
                              {allVisibleSelected ? 'Unselect All' : 'Select All'}
                            </button>
                            {selectedCandidateIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => { setSelectedCandidateIds([]); setTransferPreview(null); }}
                                style={{ background: C.card, border: `1px solid ${C.border}`, color: C.textMid, padding: '4px 8px', borderRadius: '5px', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {sourceHrCandidates.length > 0 && (
                        <input
                          type="text"
                          value={sourceCandSearch}
                          onChange={(e) => setSourceCandSearch(e.target.value)}
                          placeholder="Search application by name, mobile, code, role..."
                          style={{ width: '100%', padding: '6px 10px', marginBottom: '8px', background: C.card, border: `1px solid ${C.border}`, borderRadius: '6px', fontSize: '12px', color: C.text, boxSizing: 'border-box' }}
                        />
                      )}

                      {sourceCandLoading ? (
                        <div style={{ padding: '14px', textAlign: 'center', fontSize: '12px', color: C.textMid }}>
                          Loading applications for selected HR...
                        </div>
                      ) : visibleCandidates.length === 0 ? (
                        <div style={{ padding: '12px', textAlign: 'center', fontSize: '12px', color: C.textMid }}>
                          {sourceHrCandidates.length === 0
                            ? 'No matching candidate applications found for this HR.'
                            : 'No applications match your search.'}
                        </div>
                      ) : (
                        <div style={{ maxHeight: '190px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {visibleCandidates.map((cand) => {
                            const checked = selectedCandidateIds.includes(cand.id);
                            return (
                              <label
                                key={cand.id}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '10px',
                                  padding: '7px 10px',
                                  borderRadius: '6px',
                                  border: `1px solid ${checked ? (C.teal || '#0F766E') : C.border}`,
                                  background: checked ? `${C.teal || '#0F766E'}14` : C.card,
                                  cursor: 'pointer'
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setSelectedCandidateIds((prev) =>
                                      prev.includes(cand.id) ? prev.filter((id) => id !== cand.id) : [...prev, cand.id]
                                    );
                                    setTransferPreview(null);
                                  }}
                                />
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {cand.full_name || 'Candidate'} {cand.reference_code ? `(${cand.reference_code})` : ''}
                                  </div>
                                  <div style={{ fontSize: '11px', color: C.textMid }}>
                                    {[cand.mobile_number, cand.target_role].filter(Boolean).join(' • ') || 'Candidate Application'}
                                  </div>
                                </div>
                                <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 7px', borderRadius: '10px', background: C.bgSecondary, color: C.textMid, border: `1px solid ${C.border}`, whiteSpace: 'nowrap' }}>
                                  {cand.interview_status || 'PENDING'}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {transferPreview && (
                  <div style={{ padding: '10px 12px', borderRadius: '6px', background: C.bgSecondary, border: `1px solid ${C.border}`, fontSize: '13px', color: C.text }}>
                    <strong>{transferPreview.would_transfer}</strong> candidate(s) would move to <strong>{transferPreview.to_hr?.name}</strong>.
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: '14px' }}>
                  <button
                    type="button"
                    disabled={transferLoading || !transferForm.to_hr_id}
                    onClick={() => runCandidateTransfer({ dryRun: false, orphanedOnly: true })}
                    style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, padding: '7px 12px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Fix orphaned candidates
                  </button>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      disabled={transferLoading || !transferForm.from_hr_id || !transferForm.to_hr_id}
                      onClick={() => runCandidateTransfer({ dryRun: true })}
                      style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, padding: '7px 12px', borderRadius: '6px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}
                    >
                      {selectedCandidateIds.length > 0 ? `Preview (${selectedCandidateIds.length})` : 'Preview'}
                    </button>
                    <button
                      type="button"
                      disabled={transferLoading || !transferForm.from_hr_id || !transferForm.to_hr_id}
                      onClick={() => runCandidateTransfer({ dryRun: false })}
                      style={{ background: C.teal || '#0F766E', color: '#fff', border: 'none', padding: '7px 14px', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      {transferLoading
                        ? 'Transferring...'
                        : selectedCandidateIds.length > 0
                          ? `Transfer (${selectedCandidateIds.length})`
                          : 'Transfer All'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
