import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../../../contexts/ThemeContext';
import { 
  FaUser, FaBriefcase, FaUserTag, FaIdCard, FaGraduationCap, 
  FaCheckCircle, FaVideo, FaFileContract, FaUpload, FaLanguage, 
  FaCopy, FaPlay, FaStop, FaRedo, FaMicrophone, FaClock, 
  FaExclamationTriangle, FaExternalLinkAlt, FaFileAlt, FaChevronRight, FaChevronLeft,
  FaCamera, FaLock, FaShieldAlt
} from 'react-icons/fa';
import axios from 'axios';
import { getApiV1Url } from '../../../config/api';
import { getAccessToken } from '../../../services/api';
import { useAuthStore } from '../../../app/store/authStore';

// KYC documents collected in Step 4. `type` matches the canonical document
// types returned by GET /employee/verification-status (documents[].type).
const KYC_DOCS = [
  { type: 'pan', label: 'PAN Card', field: 'pan_document' },
  { type: 'aadhaar', label: 'Aadhaar Card', field: 'aadhaar_document' },
  { type: 'bank_proof', label: 'Bank Account Proof', field: 'bank_document' }
];

// Map a server document status to the badge shown to the employee.
const DOC_BADGE = {
  NOT_STARTED: { text: 'Not Uploaded', bg: '#F3F4F6', fg: '#6B7280' },
  UNDER_REVIEW: { text: 'Uploaded · Under Review', bg: '#FEF3C7', fg: '#92400E' },
  APPROVED: { text: 'Verified', bg: '#D1FAE5', fg: '#065F46' },
  REJECTED: { text: 'Rejected · Re-upload', bg: '#FEE2E2', fg: '#991B1B' }
};

const isDocSubmitted = (status) => status === 'UNDER_REVIEW' || status === 'APPROVED';

const SCRIPTS = {
  en: {
    label: 'English',
    text: (name) => `My name is ${name || '[Your Full Name]'}. I hereby accept the employment terms & conditions of GharKaPaisa and confirm that all details provided by me are true and accurate.`
  },
  hi: {
    label: 'Hindi (हिंदी)',
    text: (name) => `मेरा नाम ${name || '[आपका पूरा नाम]'} है। मैं घरकापैसा (GharKaPaisa) के रोजगार नियमों और शर्तों को स्वीकार करता/करती हूँ और पुष्टि करता/करती हूँ कि मेरे द्वारा दिए गए सभी विवरण सत्य हैं।`
  },
  mr: {
    label: 'Marathi (मराठी)',
    text: (name) => `माझे नाव ${name || '[तुमचे पूर्ण नाव]'} आहे. मी घरकापैसा (GharKaPaisa) च्या नोकरीच्या सर्व अटी आणि शर्ती मान्य करत आहे आणि जाहीर करतो/करते की माझी सर्व माहिती खरी आहे.`
  },
  gu: {
    label: 'Gujarati (ગુજરાતી)',
    text: (name) => `મારું નામ ${name || '[તમારું પૂરૂં નામ]'} છે. હું ઘરકાપૈસા (GharKaPaisa) ના નોકરીના નિયમો અને શરતોનો સ્વીકાર કરું છું અને ખાતરી આપું છું કે મારી વિગતો સાચી છે.`
  },
  ta: {
    label: 'Tamil (தமிழ்)',
    text: (name) => `என் பெயர் ${name || '[உங்கள் முழு பெயர்]'}. நான் கார்காபைசா (GharKaPaisa) வேலைவாய்ப்பு விதிகள் மற்றும் நிபந்தனைகளை ஏற்றுக் கொள்கிறேன்.`
  },
  te: {
    label: 'Telugu (తెలుగు)',
    text: (name) => `నా పేరు ${name || '[మీ పూర్తి పేరు]'}. నేను ఘర్‌కాపైసా (GharKaPaisa) ఉద్యోગ నిబంధనలు మరియు షరతులను అంగీకరిస్తున్నాను.`
  },
  kn: {
    label: 'Kannada (ಕನ್ನಡ)',
    text: (name) => `ನನ್ನ ಹೆಸರು ${name || '[ನಿಮ್ಮ ಪೂರ್ಣ ಹೆಸರು]'}. ನಾನು ಘರ್‌ಕಾಪೈಸಾ (GharKaPaisa) ಉದ್ಯೋಗ ನಿಯಮಗಳು ಮತ್ತು ಷರತ್ತುಗಳನ್ನು ಒಪ್ಪಿಕೊಳ್ಳುತ್ತೇನೆ.`
  },
  bn: {
    label: 'Bengali (বাংলা)',
    text: (name) => `আমার নাম ${name || '[আপনার পুরো নাম]'}। আমি ঘরকাপয়সা (GharKaPaisa)-এর চাকরির সমস্ত শর্তাবলী স্বীকার করছি।`
  }
};

export default function UnifiedEmployeeOnboarding({ initialStep = 1 }) {
  const { C } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

// Active Tab Step: 1, 2, 3, 4 or 5
const [activeTab, setActiveTab] = useState(() => {
  const params = new URLSearchParams(location.search);
  const stepParam = params.get('step');

  if (stepParam) {
    const parsed = parseInt(stepParam, 10);
    if ([1, 2, 3, 4, 5].includes(parsed)) return parsed;
  }

  if (
    location.pathname.includes('face-verification') ||
    location.pathname.includes('enrollment')
  ) return 5;

  if (location.pathname.includes('terms')) return 3;
  if (location.pathname.includes('kyc')) return 4;
  if (location.pathname.includes('joining')) return 2;

  return initialStep;
});

  const [loading, setLoading] = useState(false);
  const [fetchingProfile, setFetchingProfile] = useState(true);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);

  // Status flags
  const [joiningCompleted, setJoiningCompleted] = useState(false);
  const [joiningTermsAccepted, setJoiningTermsAccepted] = useState(false);
  const [termsCompleted, setTermsCompleted] = useState(false);
  const [kycCompleted, setKycCompleted] = useState(false);
  const [faceEnrollCompleted, setFaceEnrollCompleted] = useState(false);

  // --- Step 5: Biometric Face Enrollment State ---
  const [faceEnrollStatus, setFaceEnrollStatus] = useState(null);
  const [faceCamActive, setFaceCamActive] = useState(false);
  const [faceCamError, setFaceCamError] = useState('');
  const [faceSessionToken, setFaceSessionToken] = useState('');
  const [faceCapturedBlob, setFaceCapturedBlob] = useState(null);
  const [faceCapturedPreview, setFaceCapturedPreview] = useState('');
  const [submittingFace, setSubmittingFace] = useState(false);
  const faceVideoRef = useRef(null);
  const faceStreamRef = useRef(null);

  // --- Step 1: Joining Form State ---
  const [joiningForm, setJoiningForm] = useState({
    full_name: '', mobile_number: '', whatsapp_number: '', email_id: '', current_address: '', permanent_address: '',
    designation: '', department: '', joining_date: new Date().toISOString().split('T')[0], work_location: 'Office',
    reporting_manager: '', employment_type: 'Full-time', offered_salary: '', incentive_structure: 'Standard Performance Incentive',
    notice_period_days: '30', referred_by: '', recruitment_source: 'Direct / Portal', interviewer_name: 'HR Executive',
    pan_number: '', aadhaar_number: '', bank_account_holder_name: '', bank_account_number: '', ifsc_code: '',
    highest_qualification: 'Graduate', passing_year: '2022', experience_type: 'Fresher', previous_company: '',
    previous_designation: '', total_experience_years: '0', declaration_accepted: true, digital_signature: ''
  });

  // --- Step 2: Terms & Video State ---
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [selectedLang, setSelectedLang] = useState('en');
  const [copied, setCopied] = useState(false);
  const [videoMode, setVideoMode] = useState('record');
  const [videoFile, setVideoFile] = useState(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [existingVideoUrl, setExistingVideoUrl] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [camError, setCamError] = useState('');

  const videoRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  // --- Step 3: KYC Documents State ---
  const [panNum, setPanNum] = useState('');
  const [aadhaarNum, setAadhaarNum] = useState('');
  const [bankAccNum, setBankAccNum] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [existingPanUrl, setExistingPanUrl] = useState('');
  const [existingAadhaarUrl, setExistingAadhaarUrl] = useState('');
  const [existingBankUrl, setExistingBankUrl] = useState('');
  const [kycStatus, setKycStatus] = useState('NOT_SUBMITTED');
  const [panStatus, setPanStatus] = useState('');
  const [aadhaarStatus, setAadhaarStatus] = useState('');
  const [bankStatus, setBankStatus] = useState('');
  const [panReason, setPanReason] = useState('');
  const [aadhaarReason, setAadhaarReason] = useState('');
  const [bankReason, setBankReason] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [profileLoaded, setProfileLoaded] = useState(false);

  // Per-document state from the server (source of truth for upload status)
  // and the file the employee has picked for each document.
  const [docStates, setDocStates] = useState({});
  const [docFiles, setDocFiles] = useState({});
  const [uploadingDoc, setUploadingDoc] = useState('');
  const [videoStatus, setVideoStatus] = useState('NOT_COMPLETED');
  const [videoNotes, setVideoNotes] = useState('');
  const [faceStatus, setFaceStatus] = useState('NOT_COMPLETED');
  const [accountStatus, setAccountStatus] = useState('');
  const updateAuthUser = useAuthStore((state) => state.updateUser);

  const docStatusOf = (type) => docStates[type]?.status || 'NOT_STARTED';
  const docsSubmittedCount = KYC_DOCS.filter((d) => isDocSubmitted(docStatusOf(d.type))).length;
  const allDocsSubmitted = docsSubmittedCount === KYC_DOCS.length;

  // First step the employee still has to complete — used when the page is
  // opened/reloaded without an explicit ?step=, so submitted steps are never
  // asked for again.
  const firstIncompleteStep = !joiningCompleted ? 2
    : (!termsCompleted || videoStatus === 'REJECTED') ? 3
    : !allDocsSubmitted ? 4
    : !faceEnrollCompleted ? 5
    : 4;

  // The next step after `step` that is still incomplete (skips steps that
  // were already submitted earlier).
  const nextStepAfter = (step) => {
    const done = {
      3: termsCompleted && videoStatus !== 'REJECTED',
      4: allDocsSubmitted,
      5: faceEnrollCompleted
    };
    for (let s = step + 1; s <= 5; s += 1) {
      if (!done[s]) return s;
    }
    return 5;
  };

  // Move to a step and keep it in the URL so a reload stays on that step.
  const goToStep = (step) => {
    setActiveTab(step);
    navigate(`/employee/kyc?step=${step}`, { replace: true });
  };

  // Step gating effect — MUST stay below all useState declarations above,
  // otherwise the dependency array hits the temporal dead zone and crashes.
  useEffect(() => {
    if (!profileLoaded) return;

    const params = new URLSearchParams(location.search);
    const stepParam = params.get('step');

    // Default: resume at the first step that is not completed yet, so a reload
    // never asks again for a step that was already submitted.
    let requestedStep = firstIncompleteStep;

    if (stepParam) {
      const parsed = parseInt(stepParam, 10);
      if ([1, 2, 3, 4, 5].includes(parsed)) {
        requestedStep = parsed;
      }
    } else if (
      location.pathname.includes('face-verification') ||
      location.pathname.includes('enrollment')
    ) {
      requestedStep = 5;
    } else if (location.pathname.includes('terms')) {
      requestedStep = 3;
    } else if (location.pathname.includes('joining')) {
      requestedStep = 2;
    }

    if (!joiningTermsAccepted) {
      navigate('/employee/verification', { replace: true });
      return;
    }

    // Step 1 (Joining Terms) lives on /employee/verification.
    if (requestedStep < 2) requestedStep = 2;

    if (requestedStep >= 3 && !joiningCompleted) {
      setActiveTab(2);
      return;
    }

    if (requestedStep >= 4 && !termsCompleted) {
      setActiveTab(3);
      return;
    }

    if (requestedStep >= 5 && !allDocsSubmitted) {
      setActiveTab(4);
      return;
    }

    setActiveTab(requestedStep);
  }, [
    profileLoaded,
    location.search,
    location.pathname,
    initialStep,
    joiningTermsAccepted,
    joiningCompleted,
    termsCompleted,
    allDocsSubmitted,
    firstIncompleteStep,
    navigate
  ]);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Fetch Master Profile
  // `silent` refreshes statuses after a submission without the full-page loader.
  const loadMasterProfile = async ({ silent = false } = {}) => {
    if (!silent) setFetchingProfile(true);
    try {
      const token = localStorage.getItem('token');
      if (token) axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;

      // fresh=1 bypasses the server cache so statuses are always live.
      const res = await axios.get(`${getApiV1Url()}/employee/profile`, { params: { fresh: 1 } });
      if (res.data?.success && res.data?.data) {
        const emp = res.data.data.employee || {};
        const jDetails = res.data.data.joining_details || {};
        const terms = res.data.data.terms || {};
        const kyc = res.data.data.kyc || {};

        // Keep the logged-in user's account status in sync: once every KYC
        // item is approved the backend activates the account, and the portal
        // unlocks without needing a fresh login.
        const liveEmpStatus = String(emp.employee_status || '').toUpperCase();
        setAccountStatus(liveEmpStatus);
        if (liveEmpStatus) {
          const current = useAuthStore.getState().user;
          if (current && String(current.employee_status || '').toUpperCase() !== liveEmpStatus) {
            updateAuthUser({
              employee_status: emp.employee_status,
              activation_status: emp.activation_status
            });
          }
        }

        // Check Joining Terms acceptance from the verification API
        try {
          const verifyRes = await axios.get(
            `${getApiV1Url()}/employee/verification-status`,
            { params: { fresh: 1 } }
          );

          const verification = verifyRes.data?.data || {};

          // Per-document upload status (source of truth for Step 4)
          const nextDocStates = {};
          (verification.documents || []).forEach((d) => {
            nextDocStates[d.type] = {
              status: d.status || 'NOT_STARTED',
              file_url: d.file_url || null,
              file_name: d.file_name || null,
              rejection_reason: d.rejection_reason || null
            };
          });
          setDocStates(nextDocStates);
          setVideoStatus(verification.video_status || 'NOT_COMPLETED');
          setVideoNotes(verification.video_notes || '');
          setFaceStatus(verification.face_status || 'NOT_COMPLETED');
          if (verification.video_url) setExistingVideoUrl(verification.video_url);

          // Derive the employee's branch (PATNA vs PUNE) from whichever
          // branch/work-location fields the profile exposes.
          const branchText = [
            verification.branch_code,
            verification.branch_office,
            verification.branch_name,
            verification.work_location,
            emp.branch_code,
            emp.branch,
            emp.branch_office,
            emp.branch_name,
            emp.work_location,
            jDetails.branch_code,
            jDetails.branch,
            jDetails.work_location
          ].filter(Boolean).join(' ').toUpperCase();
          const userBranchCode = branchText.includes('PATNA') ? 'PATNA' : 'PUNE';

          const accepted =
            verification.joining_terms_accepted === true &&
            String(verification.joining_terms_branch || '').toUpperCase() === userBranchCode;

          setJoiningTermsAccepted(accepted);
        } catch (verifyErr) {
          console.warn('Joining terms status fetch error:', verifyErr.message);
          setJoiningTermsAccepted(false);
          // Fall back to the KYC record so uploaded documents are not asked again.
          const fromKyc = (url, st, verified) => ({
            status: !url ? 'NOT_STARTED'
              : (verified || st === 'VERIFIED' || st === 'APPROVED') ? 'APPROVED'
              : st === 'REJECTED' ? 'REJECTED' : 'UNDER_REVIEW',
            file_url: url || null
          });
          setDocStates({
            pan: fromKyc(kyc.pan_document_url, kyc.pan_status, kyc.pan_verified),
            aadhaar: fromKyc(kyc.aadhaar_document_url, kyc.aadhaar_status, kyc.aadhaar_verified),
            bank_proof: fromKyc(kyc.bank_document_url, kyc.bank_status, kyc.bank_verified)
          });
        }

        // 1. Fill Joining Form
        setJoiningForm(prev => ({
          ...prev,
          full_name: jDetails.full_name || emp.full_name || '',
          mobile_number: jDetails.mobile_number || emp.mobile_number || '',
          whatsapp_number: jDetails.whatsapp_number || emp.whatsapp_number || '',
          email_id: jDetails.email_id || emp.email_id || emp.email || '',
          current_address: jDetails.current_address || emp.current_address || '',
          permanent_address: jDetails.permanent_address || '',
          designation: jDetails.designation || emp.designation || 'None',
          department: jDetails.department || emp.department || 'None',
          joining_date: jDetails.joining_date ? new Date(jDetails.joining_date).toISOString().split('T')[0] : (emp.joining_date ? new Date(emp.joining_date).toISOString().split('T')[0] : prev.joining_date),
          work_location: jDetails.work_location || emp.work_location || 'None',
          reporting_manager: jDetails.reporting_manager || '',
          employment_type: jDetails.employment_type || emp.employment_type || 'None',
          offered_salary: jDetails.offered_salary || emp.offered_salary || '',
          incentive_structure: jDetails.incentive_structure || 'None',
          notice_period_days: jDetails.notice_period_days || emp.notice_period_days || 'None',
          referred_by: jDetails.referred_by || emp.referred_by || '',
          recruitment_source: jDetails.recruitment_source || emp.recruitment_source || 'None',
          pan_number: jDetails.pan_number || kyc.pan_number || '',
          aadhaar_number: jDetails.aadhaar_number || kyc.aadhaar_number || '',
          bank_account_holder_name: jDetails.bank_account_holder_name || emp.full_name || '',
          bank_account_number: jDetails.bank_account_number || kyc.bank_account_number || '',
          ifsc_code: jDetails.ifsc_code || kyc.ifsc_code || '',
          highest_qualification: jDetails.highest_qualification || 'None',
          passing_year: jDetails.passing_year || 'None',
          experience_type: jDetails.experience_type || 'None',
          previous_company: jDetails.previous_company || '',
          previous_designation: jDetails.previous_designation || '',
          total_experience_years: jDetails.total_experience_years || '0',
          digital_signature: jDetails.full_name || emp.full_name || ''
        }));

        if (jDetails.form_status === 'SUBMITTED' || jDetails.form_status === 'APPROVED') {
          setJoiningCompleted(true);
        }

        // 2. Fill Terms & Video
        // employee_terms_acceptance stores the flag in `accepted`. Step 3 is
        // complete once the terms are accepted AND the video is uploaded.
        if (terms.accepted || terms.terms_accepted) {
          setAcceptedTerms(true);
          setTermsCompleted(Boolean(terms.video_url));
        }
        if (terms.video_url) {
          setExistingVideoUrl((prev) => prev || terms.video_url);
        }

        // 3. Fill KYC
        setPanNum(kyc.pan_number || jDetails.pan_number || '');
        setAadhaarNum(kyc.aadhaar_number || jDetails.aadhaar_number || '');
        setBankAccNum(kyc.bank_account_number || jDetails.bank_account_number || '');
        setIfsc(kyc.ifsc_code || jDetails.ifsc_code || '');

        setExistingPanUrl(kyc.pan_document_url || '');
        setExistingAadhaarUrl(kyc.aadhaar_document_url || '');
        setExistingBankUrl(kyc.bank_document_url || '');
        setPanStatus(kyc.pan_status || (kyc.pan_verified ? 'VERIFIED' : 'PENDING'));
        setAadhaarStatus(kyc.aadhaar_status || (kyc.aadhaar_verified ? 'VERIFIED' : 'PENDING'));
        setBankStatus(kyc.bank_status || (kyc.bank_verified ? 'VERIFIED' : 'PENDING'));
        setPanReason(kyc.pan_rejection_reason || '');
        setAadhaarReason(kyc.aadhaar_rejection_reason || '');
        setBankReason(kyc.bank_rejection_reason || '');
        setReviewNotes(kyc.review_notes || '');

        const hasKycData = !!(kyc.pan_number || jDetails.pan_number || kyc.aadhaar_number || jDetails.aadhaar_number || kyc.bank_account_number || jDetails.bank_account_number || kyc.pan_document_url || kyc.aadhaar_document_url || kyc.bank_document_url);
        const resolvedKycStatus = (kyc.kyc_status && kyc.kyc_status !== 'NOT_SUBMITTED') ? kyc.kyc_status : (hasKycData ? 'SUBMITTED' : 'NOT_SUBMITTED');
        setKycStatus(resolvedKycStatus);
        if (resolvedKycStatus === 'VERIFIED') {
          setKycCompleted(true);
        }

        // 5. Check Biometric Face Enrollment Status
        try {
          let bioRes = null;
          if (emp.id) {
            try {
              bioRes = await axios.get(`${getApiV1Url()}/attendance/enrollment/employee/${emp.id}`);
            } catch (e1) {
              // Non-admin or employee route fallback
            }
          }
          if (!bioRes || !bioRes.data?.success) {
            bioRes = await axios.get(`${getApiV1Url()}/attendance/enrollment/status`);
          }
          if (bioRes && (bioRes.data?.success || bioRes.data?.status === 'success')) {
            const bioData = bioRes.data?.data || bioRes.data;
            setFaceEnrollStatus(bioData);
            if (bioData?.is_enrolled) {
              setFaceEnrollCompleted(true);
            }
          }
        } catch (bioErr) {
          console.warn('Biometric status fetch note:', bioErr.message);
        }
      }
    } catch (err) {
      console.warn('Master profile fetch error:', err.message);
    } finally {
        if (!silent) setFetchingProfile(false);
        setProfileLoaded(true);
      }
  };

  useEffect(() => {
    loadMasterProfile();
  }, []);

  useEffect(() => {
    return () => {
      stopCameraStream();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const stopCameraStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
  };

  // --- Employee Joining Terms & Conditions ---

  const [joiningTermsChecked, setJoiningTermsChecked] = useState([]);

  const joiningTermsBranch = String(
    joiningForm?.branch_code ||
    joiningForm?.branch ||
    joiningForm?.work_location ||
    joiningForm?.workLocation ||
    ''
  ).trim().toUpperCase();

  const isPatnaJoining = joiningTermsBranch.includes('PATNA');

  const joiningTerms = isPatnaJoining
    ? [
        'Working Hours: Office working hours are from 10:00 AM to 7:00 PM. All employees are required to follow the designated login and logout timings.',
        'Training Period: The initial 7 days of training will be unpaid. If an employee generates a card during the training period, a bonus of ₹400 per card will be provided, subject to company verification and approval.',
        'Late Login Policy: Login after 10:00 AM will attract a late mark penalty: Telecaller (TC) ₹50 per late login; Team Leader (TL) / Manager ₹100 per late login.',
        'Salary Cycle: Salary cycle runs from the 1st to the 30th/31st of every month. Salary will be credited on the 15th of the following month.',
        'Notice Period: A mandatory 30-day notice period is required before resignation, as per company policy and applicable terms of employment.',
        'Leave Policy: Sandwich leave policy will apply when leave is taken on both Saturday and Sunday, subject to applicable company policy and law. Unplanned leave without prior approval may attract a penalty of ₹500, subject to applicable law and company policy.',
        'Fraud & Misconduct Policy: Any employee found involved in fraud detected and verified by the Internal Back Office, where the fraudulent activity is attributable to the employee, may face disciplinary action, recovery of losses where legally justified, and a penalty of ₹5,000, subject to applicable law. The company may also initiate an FIR or other appropriate legal proceedings where warranted.',
        'Performance & Termination: Employees are required to meet assigned targets and maintain satisfactory work performance. Consistent underperformance or failure to meet performance standards may lead to a performance review, corrective action, or termination in accordance with applicable law and company policy.',
        "Policy Acceptance: All employees are required to read, understand, and comply with the company's rules, regulations, and HR policies. Acceptance of these terms and conditions is mandatory at the time of joining."
      ]
    : [
        'Login Time: Login time is 9:30 AM sharp. Login after 9:30 AM will be marked late. ₹50 deduction per late mark, subject to applicable law.',
        'Notice Period: A 30-day notice period is mandatory before resignation.',
        'Sandwich Leave: Leave taken before and after a weekly off may result in deduction for both days, as per company policy and applicable law.',
        'Salary Date: Monthly salary for the 1st to 30th/31st will be credited on the 15th of the following month.',
        'Unplanned Leave: Unplanned leave without prior approval may attract a ₹500 penalty, subject to applicable law.',
        'Policy Acceptance: All employees must follow company rules and HR policies. Acceptance of these terms is mandatory at the time of joining.'
      ];

  const handleJoiningTermChange = (index, checked) => {
    setJoiningTermsChecked(prev =>
      checked
        ? [...prev, index]
        : prev.filter(item => item !== index)
    );
  };

  const handleJoiningTermsSubmit = async () => {
    if (joiningTermsChecked.length !== joiningTerms.length) {
      alert('Please check all terms and conditions before proceeding.');
      return;
    }

    setActiveTab(1);
  };

  // --- Step 1 Handlers ---
  const handleJoiningChange = (e) => {
    const { name, value, type, checked } = e.target;
    setJoiningForm(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const handleJoiningSubmit = async (e) => {
    e.preventDefault();
    if (!joiningTermsAccepted) {
      alert('Please accept Joining Terms & Conditions before submitting Joining Registration.');
      navigate('/employee/verification');
      return;
    }
    setLoading(true);
    try {
      const res = await axios.post(`${getApiV1Url()}/employee/joining-form`, joiningForm);
      if (res.data.success) {
        setJoiningCompleted(true);
        // Carry the numbers entered here into Step 4 if it is still empty.
        setPanNum((v) => v || joiningForm.pan_number || '');
        setAadhaarNum((v) => v || joiningForm.aadhaar_number || '');
        setBankAccNum((v) => v || joiningForm.bank_account_number || '');
        setIfsc((v) => v || joiningForm.ifsc_code || '');
        alert('✓ Step 2 completed: Joining registration saved.');
        goToStep(nextStepAfter(2));
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to submit Joining Form');
    } finally {
      setLoading(false);
    }
  };

  // --- Step 2 Handlers ---
  const handleCopyScript = () => {
    const scriptText = SCRIPTS[selectedLang].text(joiningForm.full_name);
    navigator.clipboard.writeText(scriptText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const startRecording = async () => {
    setCamError('');
    chunksRef.current = [];
    setRecordingTime(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: true
      });

      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }

      let mimeType = 'video/webm;codecs=vp8,opus';
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = 'video/mp4';
        if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = '';
      }

      const options = mimeType ? { mimeType } : undefined;
      const mediaRecorder = new MediaRecorder(stream, options);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType || 'video/webm' });
        const file = new File([blob], `vkyc_${Date.now()}.${mimeType.includes('mp4') ? 'mp4' : 'webm'}`, { type: blob.type });
        setVideoFile(file);
        setVideoPreviewUrl(URL.createObjectURL(blob));
        stopCameraStream();
      };

      mediaRecorder.start(500);
      setIsRecording(true);
      timerRef.current = setInterval(() => setRecordingTime(prev => prev + 1), 1000);

    } catch (err) {
      setCamError('Unable to access camera. Please check browser permissions or use Upload Video mode.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) clearInterval(timerRef.current);
    }
  };

  const retakeVideo = () => {
    setVideoFile(null);
    setVideoPreviewUrl('');
    setRecordingTime(0);
    setIsRecording(false);
    if (timerRef.current) clearInterval(timerRef.current);
    stopCameraStream();
  };

  const handleTermsSubmit = async (e) => {
    e.preventDefault();
    if (!acceptedTerms) {
      alert('Please check and accept the Workplace Terms & Conditions.');
      return;
    }
    if (!videoFile && (!existingVideoUrl || videoStatus === 'REJECTED')) {
      alert('Please record or upload a video verification file.');
      return;
    }

    setLoading(true);
    try {
      const payload = new FormData();
      payload.append('accepted', 'true');
      payload.append('terms_version', '1.0');
      payload.append('language_selected', selectedLang);
      if (videoFile) payload.append('video', videoFile);

      const res = await axios.post(`${getApiV1Url()}/employee/terms-acceptance`, payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (res.data?.success) {
        setTermsCompleted(true);
        if (videoFile) setVideoStatus('UNDER_REVIEW');
        setVideoFile(null);
        setVideoPreviewUrl('');
        alert('✓ Step 3 completed: Terms accepted and video uploaded.');
        goToStep(allDocsSubmitted ? nextStepAfter(4) : 4);
        loadMasterProfile({ silent: true });
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to submit terms acceptance');
    } finally {
      setLoading(false);
    }
  };

  // --- Step 4 Handler: upload ONE KYC document at a time ---
  // The backend keeps every other document's file and status untouched, so
  // each document is uploaded (and stays uploaded) independently.
  const handleUploadKycDoc = async (docType) => {
    const def = KYC_DOCS.find((d) => d.type === docType);
    const file = docFiles[docType];
    if (!def) return;

    const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
    const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
    const payload = new FormData();

    if (docType === 'pan') {
      const pan = panNum.trim().toUpperCase();
      if (!PAN_RE.test(pan)) { alert('Please enter a valid PAN number (e.g. ABCDE1234F).'); return; }
      payload.append('pan_number', pan);
    } else if (docType === 'aadhaar') {
      if (!/^\d{12}$/.test(aadhaarNum.trim())) { alert('Please enter a valid 12-digit Aadhaar number.'); return; }
      payload.append('aadhaar_number', aadhaarNum.trim());
    } else if (docType === 'bank_proof') {
      const acc = bankAccNum.trim();
      const code = ifsc.trim().toUpperCase();
      if (!/^[0-9A-Za-z]{6,20}$/.test(acc)) { alert('Please enter a valid bank account number.'); return; }
      if (!IFSC_RE.test(code)) { alert('Please enter a valid IFSC code (e.g. SBIN0001234).'); return; }
      payload.append('bank_account_number', acc);
      payload.append('ifsc_code', code);
    }

    if (!file) {
      alert(`Please choose the ${def.label} file to upload.`);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      alert('File is too large. Maximum size is 10 MB.');
      return;
    }
    payload.append(def.field, file);

    setUploadingDoc(docType);
    try {
      const res = await axios.post(`${getApiV1Url()}/employee/kyc`, payload, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (res.data?.success) {
        // Mark it uploaded right away; the silent reload confirms from the server.
        const nextStates = {
          ...docStates,
          [docType]: { ...(docStates[docType] || {}), status: 'UNDER_REVIEW', rejection_reason: null }
        };
        setDocStates(nextStates);
        setDocFiles((prev) => ({ ...prev, [docType]: null }));
        setKycStatus((s) => (s === 'NOT_SUBMITTED' ? 'UNDER_REVIEW' : s));

        const allNowSubmitted = KYC_DOCS.every((d) => isDocSubmitted(nextStates[d.type]?.status));
        if (allNowSubmitted) {
          alert(`✓ ${def.label} uploaded.\n✓ Step 4 completed: All documents uploaded.`);
          if (!faceEnrollCompleted) goToStep(5);
        } else {
          alert(`✓ ${def.label} uploaded successfully.`);
        }
        loadMasterProfile({ silent: true });
      }
    } catch (err) {
      alert(err.response?.data?.message || `Failed to upload ${def.label}`);
    } finally {
      setUploadingDoc('');
    }
  };

  // --- Step 5 Handlers: Biometric Face Verification Enrollment ---
  const stopFaceCam = () => {
    if (faceStreamRef.current) {
      faceStreamRef.current.getTracks().forEach(track => track.stop());
      faceStreamRef.current = null;
    }
    setFaceCamActive(false);
  };

  const startFaceCam = async () => {
    setFaceCamError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false
      });
      faceStreamRef.current = stream;
      setFaceCamActive(true);
      setTimeout(() => {
        if (faceVideoRef.current) {
          faceVideoRef.current.srcObject = stream;
          faceVideoRef.current.play();
        }
      }, 200);
    } catch (err) {
      setFaceCamError('Unable to access webcam for face enrollment. Please check browser permissions.');
    }
  };

  const captureFaceFrame = () => {
    if (!faceVideoRef.current) return;
    const video = faceVideoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob((blob) => {
      if (blob) {
        setFaceCapturedBlob(blob);
        setFaceCapturedPreview(canvas.toDataURL('image/jpeg'));
        stopFaceCam();
      }
    }, 'image/jpeg', 0.95);
  };

  const retakeFaceFrame = () => {
    setFaceCapturedBlob(null);
    setFaceCapturedPreview('');
    startFaceCam();
  };

  const handleFaceEnrollSubmit = async (e) => {
    e.preventDefault();
    if (!faceCapturedBlob) {
      alert('Please capture your face photo first.');
      return;
    }

    setSubmittingFace(true);
    try {
      const token = getAccessToken() || localStorage.getItem('token') || sessionStorage.getItem('token');
      const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

      // 1. Initiate Enrollment Session with multi-route fallback
      const sessionUrls = [
        `${getApiV1Url()}/attendance/enrollment/session`,
        `${getApiV1Url()}/attendance-enrollment/session`,
        `${getApiV1Url()}/enrollment/session`
      ];

      let sessionRes = null;
      let sessionErr = null;
      for (const url of sessionUrls) {
        try {
          sessionRes = await axios.post(url, { reason: 'KYC_INITIAL_ENROLLMENT' }, { headers: authHeaders });
          if (sessionRes?.data?.success) break;
        } catch (err404) {
          sessionErr = err404;
          if (err404.response?.status === 404) continue;
          throw err404;
        }
      }

      if (!sessionRes?.data?.success || !sessionRes?.data?.data?.sessionToken) {
        throw sessionErr || new Error('Failed to obtain enrollment session token');
      }

      const sessionToken = sessionRes.data.data.sessionToken;

      // 2. Commit Face Biometric Image with multi-route fallback
      const formData = new FormData();
      formData.append('session_token', sessionToken);
      formData.append('face_image', faceCapturedBlob, 'face_enrollment.jpg');

      const commitUrls = [
        `${getApiV1Url()}/attendance/enrollment/commit`,
        `${getApiV1Url()}/attendance-enrollment/commit`,
        `${getApiV1Url()}/enrollment/commit`
      ];

      let commitRes = null;
      let commitErr = null;
      for (const url of commitUrls) {
        try {
          commitRes = await axios.post(url, formData, {
            headers: {
              'Content-Type': 'multipart/form-data',
              ...authHeaders
            }
          });
          if (commitRes?.data?.success) break;
        } catch (err404) {
          commitErr = err404;
          if (err404.response?.status === 404) continue;
          throw err404;
        }
      }

      if (commitRes?.data?.success) {
        setFaceEnrollCompleted(true);
        setFaceCapturedBlob(null);
        setFaceCapturedPreview('');
        alert('✓ Step 5 completed: Face enrolled. Your onboarding is submitted for HR verification.');
        loadMasterProfile({ silent: true });
      } else {
        throw commitErr || new Error('Failed to commit biometric face reference');
      }
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Biometric face enrollment failed');
    } finally {
      setSubmittingFace(false);
    }
  };

  if (fetchingProfile) {
    return (
      <div style={{ background: C.bg, minHeight: '100vh', padding: '60px 24px', textAlign: 'center', color: C.textMid, fontFamily: "'Inter', sans-serif" }}>
        Loading Employee Onboarding Portal...
      </div>
    );
  }

  return (
    <div style={{ background: C.bg, minHeight: '100vh', padding: isMobile ? '16px 8px 60px' : '32px 24px 80px', fontFamily: "'Inter', sans-serif", color: C.text }}>
      <div style={{ maxWidth: '960px', margin: '0 auto' }}>
        
        {/* Page Header */}
        <div style={{ marginBottom: '24px', textAlign: isMobile ? 'center' : 'left' }}>
          <span style={{ fontSize: '11px', fontWeight: 900, color: C.teal || '#0F766E', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
            Unified Onboarding & Verification Portal
          </span>
          <h1 style={{ fontSize: isMobile ? '22px' : '28px', fontWeight: 900, color: C.text, margin: '4px 0 6px 0' }}>
            EMPLOYEE KYC & ONBOARDING WIZARD
          </h1>
          <p style={{ fontSize: '13px', color: C.textMid, margin: 0 }}>
            Complete all five steps below. Your account is activated automatically once HR verifies your documents.
          </p>
        </div>

        {/* Live Onboarding Status (all values come from the server) */}
        {(() => {
          const isActive = accountStatus === 'ACTIVE';
          const pill = (text, tone) => {
            const tones = {
              done: { bg: '#D1FAE5', fg: '#065F46' },
              review: { bg: '#FEF3C7', fg: '#92400E' },
              bad: { bg: '#FEE2E2', fg: '#991B1B' },
              todo: { bg: '#F3F4F6', fg: '#6B7280' }
            };
            const t = tones[tone] || tones.todo;
            return (
              <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px', background: t.bg, color: t.fg, whiteSpace: 'nowrap' }}>
                {text}
              </span>
            );
          };
          const videoPill = videoStatus === 'VERIFIED' ? pill('Verified', 'done')
            : videoStatus === 'REJECTED' ? pill('Rejected · Re-record', 'bad')
            : (termsCompleted || videoStatus === 'UNDER_REVIEW') ? pill('Under Review', 'review')
            : pill('Pending', 'todo');
          const anyDocRejected = KYC_DOCS.some((d) => docStatusOf(d.type) === 'REJECTED');
          const docsApproved = KYC_DOCS.filter((d) => docStatusOf(d.type) === 'APPROVED').length;
          const docsPill = docsApproved === KYC_DOCS.length ? pill('All Verified', 'done')
            : anyDocRejected ? pill('Re-upload Needed', 'bad')
            : allDocsSubmitted ? pill(`${docsSubmittedCount}/${KYC_DOCS.length} Uploaded · Under Review`, 'review')
            : pill(`${docsSubmittedCount}/${KYC_DOCS.length} Uploaded`, 'todo');
          const facePill = faceStatus === 'VERIFIED' ? pill('Verified', 'done')
            : faceStatus === 'REJECTED' ? pill('Re-capture Needed', 'bad')
            : faceEnrollCompleted ? pill('Enrolled', 'review')
            : pill('Pending', 'todo');
          const rows = [
            { label: '1. Joining Terms', node: joiningTermsAccepted ? pill('Accepted', 'done') : pill('Pending', 'todo') },
            { label: '2. Joining Registration', node: joiningCompleted ? pill('Submitted', 'done') : pill('Pending', 'todo') },
            { label: '3. Terms & Video', node: videoPill },
            { label: '4. KYC Documents', node: docsPill },
            { label: '5. Face Enrollment', node: facePill }
          ];
          return (
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', padding: '16px 20px', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                <strong style={{ fontSize: '14px', color: C.text }}>Onboarding Status</strong>
                <span style={{ fontSize: '12px', fontWeight: 800, color: C.textMid }}>
                  Account: {isActive ? pill('ACTIVE', 'done') : pill(accountStatus || 'ONBOARDING', 'review')}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                {rows.map((r) => (
                  <div key={r.label} style={{ display: 'flex', flexDirection: isMobile ? 'row' : 'column', justifyContent: 'space-between', alignItems: isMobile ? 'center' : 'flex-start', gap: '6px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '12px', padding: '10px 12px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: C.text }}>{r.label}</span>
                    {r.node}
                  </div>
                ))}
              </div>
              {!isActive && faceEnrollCompleted && allDocsSubmitted && termsCompleted && (
                <div style={{ marginTop: '12px', fontSize: '12.5px', fontWeight: 700, color: '#92400E' }}>
                  ⏳ All steps submitted. HR is verifying your documents — your account will be activated once they are approved.
                </div>
              )}
              {isActive && (
                <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', fontSize: '12.5px', fontWeight: 700, color: '#065F46' }}>
                  <span>✓ Your account is active.</span>
                  <button type="button" onClick={() => navigate('/employee/dashboard')} style={{ background: C.teal || '#0F766E', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: '10px', fontWeight: 800, cursor: 'pointer' }}>
                    Go to Dashboard →
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* 5-Step Navigation Wizard Tabs */}
        <div style={{ 
          display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(5, 1fr)', gap: '10px', 
          background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', 
          padding: '8px', marginBottom: '24px', boxShadow: '0 4px 16px rgba(0,0,0,0.02)' 
        }}>
          
        {/* Step 1: Joining Terms & Conditions */}
        <button
          type="button"
          onClick={() => navigate('/employee/verification')}  
          style={{
            padding: isMobile ? '10px 4px' : '14px 16px',
            borderRadius: '14px',
            border: 'none',
            cursor: 'pointer',
            background: activeTab === 1
              ? (C.teal || '#0F766E')
              : (joiningTermsAccepted ? `${C.teal}15` : C.bgSecondary),
            color: activeTab === 1
              ? '#ffffff'
              : (joiningTermsAccepted ? (C.teal || '#0F766E') : C.textMid),
            textAlign: 'center',
            transition: 'all 0.2s',
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px'
          }}
        >
          <span style={{ fontSize: '16px' }}>
            {joiningTermsAccepted
              ? <FaCheckCircle color={activeTab === 1 ? '#fff' : '#10B981'} />
              : <FaFileAlt />}
          </span>
          <div style={{ textAlign: isMobile ? 'center' : 'left' }}>
            <span style={{
              fontSize: '10px',
              fontWeight: 800,
              textTransform: 'uppercase',
              display: 'block',
              opacity: 0.8
            }}>Step 1</span>
            <strong style={{
              fontSize: isMobile ? '11px' : '13px',
              display: 'block'
            }}>Joining Terms</strong>
          </div>
        </button>

          {/* Step 2 Tab */}
          <button
            type="button"
            onClick={() => {
              if (!joiningTermsAccepted) {
                alert('Please accept Joining Terms & Conditions first.');
                navigate('/employee/verification');
                return;
              }
              goToStep(2);
            }}
            style={{
              padding: isMobile ? '10px 4px' : '14px 16px', borderRadius: '14px', border: 'none', cursor: 'pointer',
              background: activeTab === 2 ? (C.teal || '#0F766E') : (joiningCompleted ? `${C.teal}15` : C.bgSecondary),
              color: activeTab === 2 ? '#ffffff' : (joiningCompleted ? (C.teal || '#0F766E') : C.textMid),
              textAlign: 'center', transition: 'all 0.2s', display: 'flex', flexDirection: isMobile ? 'column' : 'row',
              alignItems: 'center', justifyContent: 'center', gap: '8px'
            }}
          >
            <span style={{ fontSize: '16px' }}>{joiningCompleted ? <FaCheckCircle color={activeTab === 2 ? '#fff' : '#10B981'} /> : <FaFileAlt />}</span>
            <div style={{ textAlign: isMobile ? 'center' : 'left' }}>
              <span style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', display: 'block', opacity: 0.8 }}>Step 2</span>
              <strong style={{ fontSize: isMobile ? '11px' : '13px', display: 'block' }}>Joining Registration</strong>
            </div>
          </button>

          {/* Step 3 Tab */}
          <button
            type="button"
            onClick={() => {
              if (!joiningCompleted) {
                alert('Please complete Joining Registration first.');
                goToStep(2);
                return;
              }
              goToStep(3);
            }}
            style={{
              padding: isMobile ? '10px 4px' : '14px 16px', borderRadius: '14px', border: 'none', cursor: 'pointer',
              background: activeTab === 3 ? (C.teal || '#0F766E') : (termsCompleted ? `${C.teal}15` : C.bgSecondary),
              color: activeTab === 3 ? '#ffffff' : (termsCompleted ? (C.teal || '#0F766E') : C.textMid),
              textAlign: 'center', transition: 'all 0.2s', display: 'flex', flexDirection: isMobile ? 'column' : 'row',
              alignItems: 'center', justifyContent: 'center', gap: '8px'
            }}
          >
            <span style={{ fontSize: '16px' }}>{termsCompleted ? <FaCheckCircle color={activeTab === 3 ? '#fff' : '#10B981'} /> : <FaVideo />}</span>
            <div style={{ textAlign: isMobile ? 'center' : 'left' }}>
              <span style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', display: 'block', opacity: 0.8 }}>Step 3</span>
              <strong style={{ fontSize: isMobile ? '11px' : '13px', display: 'block' }}>Terms & Video</strong>
            </div>
          </button>

          {/* Step 4 Tab */}
          <button
            type="button"
            onClick={() => {
              if (!termsCompleted) {
                alert('Please complete Workplace Terms & Video first.');
                goToStep(3);
                return;
              }
              goToStep(4);
            }}
            style={{
              padding: isMobile ? '10px 4px' : '14px 16px', borderRadius: '14px', border: 'none', cursor: 'pointer',
              background: activeTab === 4 ? (C.teal || '#0F766E') : (allDocsSubmitted ? `${C.teal}15` : C.bgSecondary),
              color: activeTab === 4 ? '#ffffff' : (allDocsSubmitted ? (C.teal || '#0F766E') : C.textMid),
              textAlign: 'center', transition: 'all 0.2s', display: 'flex', flexDirection: isMobile ? 'column' : 'row',
              alignItems: 'center', justifyContent: 'center', gap: '8px'
            }}
          >
            <span style={{ fontSize: '16px' }}>{allDocsSubmitted ? <FaCheckCircle color={activeTab === 4 ? '#fff' : '#10B981'} /> : <FaIdCard />}</span>
            <div style={{ textAlign: isMobile ? 'center' : 'left' }}>
              <span style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', display: 'block', opacity: 0.8 }}>Step 4</span>
              <strong style={{ fontSize: isMobile ? '11px' : '13px', display: 'block' }}>KYC & Documents</strong>
            </div>
          </button>

          {/* Step 5 Tab */}
          <button
            type="button"
            onClick={() => {
              if (!termsCompleted) {
                alert('Please complete Workplace Terms & Video first.');
                goToStep(3);
                return;
              }
              if (!allDocsSubmitted) {
                alert('Please upload all KYC documents first.');
                goToStep(4);
                return;
              }
              goToStep(5);
            }}
            style={{
              padding: isMobile ? '10px 4px' : '14px 16px', borderRadius: '14px', border: 'none', cursor: 'pointer',
              background: activeTab === 5 ? (C.teal || '#0F766E') : (faceEnrollCompleted ? `${C.teal}15` : C.bgSecondary),
              color: activeTab === 5 ? '#ffffff' : (faceEnrollCompleted ? (C.teal || '#0F766E') : C.textMid),
              textAlign: 'center', transition: 'all 0.2s', display: 'flex', flexDirection: isMobile ? 'column' : 'row',
              alignItems: 'center', justifyContent: 'center', gap: '8px'
            }}
          >
            <span style={{ fontSize: '16px' }}>{faceEnrollCompleted ? <FaCheckCircle color={activeTab === 5 ? '#fff' : '#10B981'} /> : <FaCamera />}</span>
            <div style={{ textAlign: isMobile ? 'center' : 'left' }}>
              <span style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', display: 'block', opacity: 0.8 }}>Step 5</span>
              <strong style={{ fontSize: isMobile ? '11px' : '13px', display: 'block' }}>Face Enrollment</strong>
            </div>
          </button>

        </div>

        {/* STEP 2 FORM: JOINING REGISTRATION */}
        {activeTab === 2 && (
          <form onSubmit={handleJoiningSubmit} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '24px', padding: isMobile ? '20px 16px' : '36px', boxShadow: '0 4px 24px rgba(0,0,0,0.03)' }}>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '20px', borderBottom: `2px solid ${C.teal || '#0F766E'}20`, paddingBottom: '12px' }}>
              <FaUser style={{ color: C.teal || '#0F766E', fontSize: '20px' }} />
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.teal || '#0F766E', margin: 0 }}>Step 2: Candidate & Employment Joining Registration</h3>
                <p style={{ fontSize: '12px', color: C.textMid, margin: 0 }}>Provide your personal, employment, and bank details for internal record generation.</p>
              </div>
            </div>

            {joiningCompleted && (
              <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534', padding: '12px 16px', borderRadius: '12px', marginBottom: '20px', fontSize: '13px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FaCheckCircle style={{ color: '#16A34A' }} /> ✓ Joining registration already saved. You can update fields below, or
                <button type="button" onClick={() => goToStep(nextStepAfter(2))} style={{ background: 'none', border: 'none', padding: 0, color: '#166534', textDecoration: 'underline', fontWeight: 800, cursor: 'pointer', fontSize: '13px' }}>
                  continue to the next step →
                </button>
              </div>
            )}

            {/* Candidate Info Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '28px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>1. Full Legal Name *</label>
                <input type="text" name="full_name" required value={joiningForm.full_name} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, fontWeight: 700 }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>2. Mobile Contact Number *</label>
                <input type="tel" name="mobile_number" required value={joiningForm.mobile_number} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, fontWeight: 700 }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>WhatsApp Number</label>
                <input type="tel" name="whatsapp_number" value={joiningForm.whatsapp_number} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>3. Email Address *</label>
                <input type="email" name="email_id" required value={joiningForm.email_id} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, fontWeight: 700 }} />
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>4. Current Address *</label>
                <textarea rows={2} name="current_address" required value={joiningForm.current_address} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text }} />
              </div>
            </div>

            {/* Employment Grid (Read-Only / Locked) */}
            <h4 style={{ fontSize: '15px', fontWeight: 800, color: C.text, marginBottom: '14px', borderTop: `1px dashed ${C.border}`, paddingTop: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              Employment & Role Details
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', fontWeight: 700, color: C.textMid, background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '999px', padding: '2px 8px' }}>
                <FaLock size={10} /> Read-only
              </span>
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '28px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>Designation *</label>
                <select
                  name="designation"
                  required
                  disabled
                  value={joiningForm.designation}
                  onChange={handleJoiningChange}
                  style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.textMid, fontWeight: 700, cursor: 'not-allowed', opacity: 0.75 }}
                >
                  {joiningForm.designation && !['Manager', 'Team Leader', 'Telecaller'].includes(joiningForm.designation) && (
                    <option value={joiningForm.designation}>{joiningForm.designation}</option>
                  )}
                  <option value="Manager">Manager</option>
                  <option value="Team Leader">Team Leader</option>
                  <option value="Telecaller">Telecaller</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>Department *</label>
                <input type="text" name="department" required readOnly disabled value={joiningForm.department} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.textMid, cursor: 'not-allowed', opacity: 0.75 }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>Date of Joining *</label>
                <input type="date" name="joining_date" required readOnly disabled value={joiningForm.joining_date} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.textMid, cursor: 'not-allowed', opacity: 0.75 }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>Offered Monthly Salary (₹) *</label>
                <input type="number" name="offered_salary" required readOnly disabled value={joiningForm.offered_salary} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.textMid, fontWeight: 700, cursor: 'not-allowed', opacity: 0.75 }} />
              </div>
            </div>

            {/* Compliance Numbers */}
            <h4 style={{ fontSize: '15px', fontWeight: 800, color: C.text, marginBottom: '14px', borderTop: `1px dashed ${C.border}`, paddingTop: '20px' }}>Identification & Bank Details</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '28px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>PAN Number *</label>
                <input type="text" name="pan_number" required maxLength={20} value={joiningForm.pan_number} onChange={(e) => setJoiningForm(p => ({ ...p, pan_number: e.target.value.toUpperCase() }))} placeholder="ABCDE1234F" style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, fontWeight: 700, textTransform: 'uppercase' }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>Aadhaar Number *</label>
                <input type="text" name="aadhaar_number" required maxLength={20} value={joiningForm.aadhaar_number} onChange={(e) => setJoiningForm(p => ({ ...p, aadhaar_number: e.target.value.replace(/\D/g, '') }))} placeholder="12 Digit Aadhaar" style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, fontWeight: 700 }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>Bank Account Number *</label>
                <input type="text" name="bank_account_number" required value={joiningForm.bank_account_number} onChange={handleJoiningChange} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, fontWeight: 700 }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>Bank IFSC Code *</label>
                <input type="text" name="ifsc_code" required maxLength={20} value={joiningForm.ifsc_code} onChange={(e) => setJoiningForm(p => ({ ...p, ifsc_code: e.target.value.toUpperCase() }))} style={{ width: '100%', padding: '10px 14px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', color: C.text, textTransform: 'uppercase', fontWeight: 700 }} />
              </div>
            </div>

            <button 
              type="submit" 
              disabled={loading} 
              style={{ 
                width: '100%', background: C.teal || '#0F766E', color: '#fff', border: 'none', 
                padding: '16px', borderRadius: '14px', fontSize: '15px', fontWeight: 900, 
                cursor: 'pointer', boxShadow: '0 4px 14px rgba(15, 118, 110, 0.3)'
              }}
            >
              {loading ? 'Saving Step 2...' : 'Save Step 2 & Continue to Terms & Video Verification →'}
            </button>

          </form>
        )}

        {/* STEP 3 FORM: TERMS & VIDEO VERIFICATION */}
        {activeTab === 3 && (
          <form onSubmit={handleTermsSubmit} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '24px', padding: isMobile ? '20px 16px' : '36px', boxShadow: '0 4px 24px rgba(0,0,0,0.03)' }}>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '20px', borderBottom: `2px solid ${C.teal || '#0F766E'}20`, paddingBottom: '12px' }}>
              <FaVideo style={{ color: C.teal || '#0F766E', fontSize: '20px' }} />
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.teal || '#0F766E', margin: 0 }}>Step 3: Workplace Agreement & Video Verification</h3>
                <p style={{ fontSize: '12px', color: C.textMid, margin: 0 }}>Accept company terms and record/upload a brief video verification statement.</p>
              </div>
            </div>

            {videoStatus === 'REJECTED' ? (
              <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', padding: '12px 16px', borderRadius: '12px', marginBottom: '20px', fontSize: '13px', fontWeight: 700 }}>
                ❌ Your video was rejected. Please record or upload a new video.
                {videoNotes && <div style={{ fontWeight: 600, marginTop: '4px' }}>Reason: {videoNotes}</div>}
              </div>
            ) : termsCompleted && (
              <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534', padding: '12px 16px', borderRadius: '12px', marginBottom: '20px', fontSize: '13px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FaCheckCircle style={{ color: '#16A34A' }} /> Terms accepted & video uploaded{videoStatus === 'VERIFIED' ? ' — verified by HR.' : ' — under HR review.'} No need to upload again.
                </span>
                {existingVideoUrl && (
                  <a href={existingVideoUrl} target="_blank" rel="noopener noreferrer" style={{ color: C.teal || '#0F766E', fontWeight: 800, fontSize: '12px' }}>View uploaded video ↗</a>
                )}
              </div>
            )}
            {termsCompleted && videoStatus !== 'REJECTED' && (
              <button type="button" onClick={() => goToStep(nextStepAfter(3))} style={{ width: '100%', marginBottom: '20px', background: C.teal || '#0F766E', color: '#fff', border: 'none', padding: '12px', borderRadius: '12px', fontSize: '14px', fontWeight: 800, cursor: 'pointer' }}>
                Continue to Next Step →
              </button>
            )}

            {/* Agreement Box */}
            <div style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '16px 20px', maxHeight: '160px', overflowY: 'auto', fontSize: '12.5px', lineHeight: 1.6, color: C.textMid, marginBottom: '20px' }}>
              <p style={{ margin: '0 0 6px 0' }}>1. <strong>Incentives:</strong> Employees earn official lead performance incentives per approved application.</p>
              <p style={{ margin: '0 0 6px 0' }}>2. <strong>Confidentiality:</strong> Strict non-disclosure of customer PII and internal financial guidelines.</p>
              <p style={{ margin: 0 }}>3. <strong>Attribution:</strong> All punched leads must carry your assigned employee ID code.</p>
            </div>

            <div style={{ marginBottom: '24px', display: 'flex', alignItems: 'flex-start', gap: '12px', background: `${C.teal || '#0F766E'}10`, border: `1px solid ${C.teal || '#0F766E'}30`, padding: '14px 16px', borderRadius: '12px' }}>
              <input type="checkbox" id="accept_unified" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} style={{ marginTop: '3px', width: '18px', height: '18px', cursor: 'pointer' }} />
              <label htmlFor="accept_unified" style={{ fontSize: '13px', fontWeight: 700, color: C.text, cursor: 'pointer', lineHeight: 1.4 }}>
                I have read and accept the GharKaPaisa Employee Workplace Terms & Code of Conduct.
              </label>
            </div>

            {/* Script & Teleprompter */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
              <h4 style={{ fontSize: '15px', fontWeight: 800, color: C.text, margin: 0 }}>Multilingual Teleprompter Script</h4>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '10px', padding: '4px 10px' }}>
                <FaLanguage style={{ color: C.teal, fontSize: '16px' }} />
                <select value={selectedLang} onChange={(e) => setSelectedLang(e.target.value)} style={{ background: 'transparent', border: 'none', color: C.text, fontWeight: 800, fontSize: '12px', cursor: 'pointer', outline: 'none' }}>
                  {Object.keys(SCRIPTS).map(k => <option key={k} value={k}>{SCRIPTS[k].label}</option>)}
                </select>
              </div>
            </div>

            <div style={{ background: '#0F2B48', borderRadius: '16px', padding: '20px', color: '#fff', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#2DD4BF', textTransform: 'uppercase' }}>Script ({SCRIPTS[selectedLang].label})</span>
                <button type="button" onClick={handleCopyScript} style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', padding: '4px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                  {copied ? 'Copied!' : 'Copy Script'}
                </button>
              </div>
              <p style={{ fontSize: '15px', fontWeight: 700, lineHeight: 1.5, margin: 0, color: '#F3F4F6' }}>
                "{SCRIPTS[selectedLang].text(joiningForm.full_name)}"
              </p>
            </div>

            {/* Video Input Controls */}
            <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
              <button type="button" onClick={() => setVideoMode('record')} style={{ flex: 1, padding: '10px', borderRadius: '10px', fontWeight: 800, fontSize: '12.5px', cursor: 'pointer', background: videoMode === 'record' ? C.teal : C.bgSecondary, color: videoMode === 'record' ? '#fff' : C.text, border: `1px solid ${C.border}` }}>
                <FaVideo /> Record Live Webcam
              </button>
              <button type="button" onClick={() => { setVideoMode('upload'); stopCameraStream(); }} style={{ flex: 1, padding: '10px', borderRadius: '10px', fontWeight: 800, fontSize: '12.5px', cursor: 'pointer', background: videoMode === 'upload' ? C.teal : C.bgSecondary, color: videoMode === 'upload' ? '#fff' : C.text, border: `1px solid ${C.border}` }}>
                <FaUpload /> Upload Video File
              </button>
            </div>

            {camError && <div style={{ background: '#FEF2F2', color: '#991B1B', padding: '10px', borderRadius: '10px', fontSize: '12px', marginBottom: '16px' }}>⚠️ {camError}</div>}

            {videoMode === 'record' && (
              <div style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '20px', textAlign: 'center', marginBottom: '24px' }}>
                {!videoPreviewUrl ? (
                  <div>
                    <div style={{ width: '100%', maxWidth: '440px', height: '240px', margin: '0 auto 12px', background: '#000', borderRadius: '12px', overflow: 'hidden', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <video ref={videoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      {isRecording && <div style={{ position: 'absolute', top: '10px', right: '10px', background: '#DC2626', color: '#fff', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 800 }}>REC {recordingTime}s</div>}
                    </div>
                    {!isRecording ? (
                      <button type="button" onClick={startRecording} style={{ background: '#059669', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '10px', fontWeight: 800, cursor: 'pointer' }}><FaPlay /> Start Recording</button>
                    ) : (
                      <button type="button" onClick={stopRecording} style={{ background: '#DC2626', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '10px', fontWeight: 800, cursor: 'pointer' }}><FaStop /> Stop Recording</button>
                    )}
                  </div>
                ) : (
                  <div>
                    <video src={videoPreviewUrl} controls style={{ maxWidth: '440px', maxHeight: '240px', borderRadius: '12px', marginBottom: '10px' }} />
                    <div><button type="button" onClick={retakeVideo} style={{ background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, padding: '8px 16px', borderRadius: '8px', fontWeight: 800, cursor: 'pointer' }}><FaRedo /> Retake Video</button></div>
                  </div>
                )}
              </div>
            )}

            {videoMode === 'upload' && (
              <div style={{ background: C.bgSecondary, border: `2px dashed ${C.border}`, borderRadius: '16px', padding: '24px', textAlign: 'center', marginBottom: '24px' }}>
                <input type="file" accept="video/*" onChange={(e) => { if (e.target.files[0]) { setVideoFile(e.target.files[0]); setVideoPreviewUrl(URL.createObjectURL(e.target.files[0])); } }} style={{ fontSize: '13px' }} />
              </div>
            )}

            <button type="submit" disabled={loading || !acceptedTerms || (!videoFile && !existingVideoUrl)} style={{ width: '100%', background: (acceptedTerms && (videoFile || existingVideoUrl)) ? (C.teal || '#0F766E') : C.border, color: '#fff', border: 'none', padding: '16px', borderRadius: '14px', fontSize: '15px', fontWeight: 900, cursor: 'pointer' }}>
              {loading ? 'Saving Step 3...' : (termsCompleted && videoFile ? 'Replace Video & Save Step 3 →' : 'Save Step 3 & Proceed to Document Upload →')}
            </button>

          </form>
        )}

        {/* STEP 4: KYC DOCUMENTS — each document uploaded on its own */}
        {activeTab === 4 && (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '24px', padding: isMobile ? '20px 16px' : '36px', boxShadow: '0 4px 24px rgba(0,0,0,0.03)' }}>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '20px', borderBottom: `2px solid ${C.teal || '#0F766E'}20`, paddingBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <FaIdCard style={{ color: C.teal || '#0F766E', fontSize: '20px' }} />
                <div>
                  <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.teal || '#0F766E', margin: 0 }}>Step 4: KYC Documents</h3>
                  <p style={{ fontSize: '12px', color: C.textMid, margin: 0 }}>Upload each document separately. Uploaded documents are saved — you won't be asked for them again.</p>
                </div>
              </div>
              <span style={{ fontSize: '12px', fontWeight: 900, color: allDocsSubmitted ? '#065F46' : '#92400E', background: allDocsSubmitted ? '#D1FAE5' : '#FEF3C7', padding: '4px 12px', borderRadius: '999px' }}>
                {docsSubmittedCount}/{KYC_DOCS.length} Uploaded
              </span>
            </div>

            {reviewNotes && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', borderRadius: '12px', padding: '10px 14px', marginBottom: '16px', fontSize: '12.5px', fontWeight: 700 }}>
                Admin Note: "{reviewNotes}"
              </div>
            )}

            {KYC_DOCS.map((def, idx) => {
              const st = docStatusOf(def.type);
              const info = docStates[def.type] || {};
              const badge = DOC_BADGE[st] || DOC_BADGE.NOT_STARTED;
              const submitted = isDocSubmitted(st);
              const isUploading = uploadingDoc === def.type;
              const inputStyle = { padding: '9px 12px', borderRadius: '8px', border: `1px solid ${C.border}`, background: submitted ? C.bgSecondary : C.card, color: C.text, fontWeight: 700 };
              const numberValue = def.type === 'pan' ? panNum : def.type === 'aadhaar' ? aadhaarNum : bankAccNum;

              return (
                <div key={def.type} style={{ background: C.bgSecondary, border: `1px solid ${st === 'REJECTED' ? '#FCA5A5' : C.border}`, borderRadius: '16px', padding: '16px 20px', marginBottom: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                    <strong style={{ fontSize: '14px', color: C.text }}>{idx + 1}. {def.label}</strong>
                    <span style={{ fontSize: '11px', fontWeight: 800, padding: '3px 10px', borderRadius: '999px', background: badge.bg, color: badge.fg }}>
                      {st === 'APPROVED' || st === 'UNDER_REVIEW' ? '✓ ' : ''}{badge.text}
                    </span>
                  </div>

                  {st === 'REJECTED' && (
                    <div style={{ fontSize: '12px', color: '#B91C1C', fontWeight: 700, marginBottom: '10px' }}>
                      ⚠️ Rejected{info.rejection_reason ? `: ${info.rejection_reason}` : ''}. Please upload a correct file.
                    </div>
                  )}

                  {submitted ? (
                    // Already uploaded: show details only, never ask for the file again.
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', fontSize: '12.5px', color: C.textMid }}>
                      <span>
                        {numberValue ? <><strong style={{ color: C.text }}>{def.type === 'bank_proof' ? `A/C ${numberValue}${ifsc ? ` · ${ifsc}` : ''}` : numberValue}</strong> · </> : null}
                        {st === 'APPROVED' ? 'Verified by HR.' : 'Uploaded — waiting for HR verification.'}
                      </span>
                      {info.file_url && (
                        <a href={info.file_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '12px', color: C.teal, fontWeight: 800 }}>View uploaded file ↗</a>
                      )}
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '12px' }}>
                        {def.type === 'pan' && (
                          <input type="text" value={panNum} maxLength={10} onChange={(e) => setPanNum(e.target.value.toUpperCase())} placeholder="PAN Number (ABCDE1234F)" style={{ ...inputStyle, textTransform: 'uppercase' }} />
                        )}
                        {def.type === 'aadhaar' && (
                          <input type="text" inputMode="numeric" value={aadhaarNum} maxLength={12} onChange={(e) => setAadhaarNum(e.target.value.replace(/\D/g, ''))} placeholder="12 Digit Aadhaar Number" style={inputStyle} />
                        )}
                        {def.type === 'bank_proof' && (
                          <>
                            <input type="text" value={bankAccNum} maxLength={20} onChange={(e) => setBankAccNum(e.target.value.replace(/\s/g, ''))} placeholder="Bank Account Number" style={inputStyle} />
                            <input type="text" value={ifsc} maxLength={11} onChange={(e) => setIfsc(e.target.value.toUpperCase())} placeholder="IFSC Code" style={{ ...inputStyle, textTransform: 'uppercase' }} />
                          </>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                        <input
                          type="file"
                          accept="image/*,.pdf"
                          disabled={isUploading}
                          onChange={(e) => setDocFiles((prev) => ({ ...prev, [def.type]: e.target.files?.[0] || null }))}
                          style={{ fontSize: '12px', flex: '1 1 200px' }}
                        />
                        <button
                          type="button"
                          onClick={() => handleUploadKycDoc(def.type)}
                          disabled={!!uploadingDoc || !docFiles[def.type]}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: '8px',
                            background: docFiles[def.type] ? (C.teal || '#0F766E') : C.border,
                            color: '#fff', border: 'none', padding: '10px 18px', borderRadius: '10px',
                            fontSize: '13px', fontWeight: 800,
                            cursor: (!uploadingDoc && docFiles[def.type]) ? 'pointer' : 'not-allowed'
                          }}
                        >
                          <FaUpload /> {isUploading ? 'Uploading...' : `Upload ${def.label}`}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => {
                if (!allDocsSubmitted) {
                  alert('Please upload all KYC documents first.');
                  return;
                }
                goToStep(5);
              }}
              disabled={!allDocsSubmitted}
              style={{
                width: '100%',
                background: allDocsSubmitted ? (C.teal || '#0F766E') : C.border,
                color: '#fff',
                border: 'none',
                padding: '16px',
                borderRadius: '14px',
                fontSize: '15px',
                fontWeight: 900,
                cursor: allDocsSubmitted ? 'pointer' : 'not-allowed',
                boxShadow: allDocsSubmitted ? '0 4px 16px rgba(15,118,110,0.3)' : 'none'
              }}
            >
              {allDocsSubmitted ? 'Continue to Step 5: Face Enrollment →' : `Upload all documents to continue (${docsSubmittedCount}/${KYC_DOCS.length})`}
            </button>

          </div>
        )}

        {/* STEP 5 FORM: BIOMETRIC FACE VERIFICATION ENROLLMENT */}
        {activeTab === 5 && (
          <form onSubmit={handleFaceEnrollSubmit} style={{ background: C.card || '#FFFFFF', border: `1px solid ${C.border || '#E2E8F0'}`, borderRadius: '24px', padding: isMobile ? '20px 16px' : '36px', boxShadow: '0 4px 24px rgba(0,0,0,0.03)' }}>
            
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '20px', borderBottom: `2px solid ${C.border || '#E2E8F0'}`, paddingBottom: '12px' }}>
              <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#EFF6FF', color: '#2563EB', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <FaCamera style={{ fontSize: '20px' }} />
              </div>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#0F172A', margin: 0 }}>Step 5: Face Enrollment</h3>
                <p style={{ fontSize: '12px', color: '#64748B', margin: 0 }}>Capture your face once to enroll your attendance biometric reference.</p>
              </div>
            </div>

            {/* Enrolled & Locked State Banner */}
            {(faceEnrollCompleted || faceEnrollStatus?.is_enrolled) ? (
              <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '18px', padding: '24px', textAlign: 'center', marginBottom: '24px' }}>
                <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#16A34A', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px', fontSize: '24px' }}>
                  <FaCheckCircle />
                </div>
                <h4 style={{ fontSize: '18px', fontWeight: 700, color: '#16A34A', margin: '0 0 6px 0' }}>
                  ✓ Attendance Biometric Reference Enrolled & Locked
                </h4>
                <p style={{ fontSize: '13px', color: '#64748B', margin: '0 0 16px 0' }}>
                  Biometric Version: <strong>V{faceEnrollStatus?.active_template?.version || 1}</strong> | Enrolled Date: <strong>{faceEnrollStatus?.active_template?.enrolled_at ? new Date(faceEnrollStatus.active_template.enrolled_at).toLocaleDateString('en-IN') : 'Active'}</strong> | Status: <strong style={{ color: '#16A34A' }}>ACTIVE</strong>
                </p>
                <div style={{ background: '#DCFCE7', border: '1px solid #86EFAC', borderRadius: '12px', padding: '12px 16px', fontSize: '12px', color: '#166534', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <FaLock /> Your biometric reference is locked. Employees cannot replace it. Re-enrollment requires Super Admin authorization.
                </div>
              </div>
            ) : (
              <div>
                {/* Clear Instructions Checklist Box */}
                <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '18px', padding: '20px', marginBottom: '24px', fontSize: '12.5px', lineHeight: 1.6, color: '#0F172A' }}>
                  <div style={{ fontWeight: 700, color: '#2563EB', fontSize: '14px', marginBottom: '10px' }}>
                    Please follow these instructions before starting verification:
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, 1fr)', gap: '8px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Remove spectacles/glasses if possible.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Do not wear goggles/sunglasses.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Do not wear a cap/hat.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Do not wear a mask.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Keep your entire face clearly visible.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Keep your face inside the camera frame.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Make sure your face is well illuminated.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Avoid strong backlight or a dark face.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Keep the camera at approximately eye level.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Look directly toward the camera.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Keep only one person in the camera frame.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Keep a reasonably plain/clear background.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Do not use an old photograph or screenshot.</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>• Follow the live verification instructions shown on screen.</div>
                  </div>
                </div>

                {faceCamError && (
                  <div style={{ background: '#FEE2E2', border: '1px solid #FCA5A5', color: '#DC2626', padding: '12px 16px', borderRadius: '12px', fontSize: '12.5px', marginBottom: '20px' }}>
                    ⚠️ {faceCamError}
                  </div>
                )}

                {/* Camera / Capture Viewport */}
                <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '20px', padding: '24px', textAlign: 'center', marginBottom: '24px' }}>
                  {!faceCapturedPreview ? (
                    <div>
                      <div style={{ width: '100%', maxWidth: '380px', height: '280px', margin: '0 auto 16px', background: '#0F172A', borderRadius: '16px', overflow: 'hidden', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        {faceCamActive ? (
                          <>
                            <video ref={faceVideoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }} />
                            {/* Oval Face Guide Overlay */}
                            <div style={{
                              position: 'absolute', width: '180px', height: '230px',
                              border: '3px solid #16A34A', borderRadius: '50%',
                              boxShadow: '0 0 16px rgba(22, 163, 74, 0.4)', pointerEvents: 'none'
                            }} />
                            <span style={{ position: 'absolute', bottom: '12px', background: 'rgba(15, 23, 42, 0.85)', color: '#FFFFFF', padding: '4px 14px', borderRadius: '20px', fontSize: '12px', fontWeight: 600 }}>
                              Align Face Within Frame
                            </span>
                          </>
                        ) : (
                          <div style={{ color: '#64748B', fontSize: '13px', padding: '20px' }}>
                            <FaCamera style={{ fontSize: '36px', marginBottom: '8px', color: '#94A3B8' }} />
                            <div>Camera Closed</div>
                          </div>
                        )}
                      </div>

                      {!faceCamActive ? (
                        <button type="button" onClick={startFaceCam} style={{ background: '#2563EB', color: '#fff', border: 'none', padding: '14px 28px', borderRadius: '12px', fontWeight: 600, fontSize: '14px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)' }}>
                          <FaCamera /> Start Face Verification
                        </button>
                      ) : (
                        <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
                          <button type="button" onClick={captureFaceFrame} style={{ background: '#16A34A', color: '#fff', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                            <FaCamera /> Capture Biometric Reference
                          </button>
                          <button type="button" onClick={stopFaceCam} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#0F172A', padding: '12px 16px', borderRadius: '12px', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}>
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <div style={{ position: 'relative', width: '100%', maxWidth: '320px', margin: '0 auto 16px' }}>
                        <img src={faceCapturedPreview} alt="Captured Face Preview" style={{ width: '100%', height: '260px', objectFit: 'cover', borderRadius: '16px', border: '2px solid #2563EB' }} />
                        <span style={{ position: 'absolute', top: '10px', right: '10px', background: '#16A34A', color: '#fff', padding: '4px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 700 }}>
                          Biometric Capture Ready
                        </span>
                      </div>
                      <button type="button" onClick={retakeFaceFrame} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', color: '#0F172A', padding: '10px 18px', borderRadius: '10px', fontWeight: 600, fontSize: '12.5px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <FaRedo /> Retake Photograph
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submittingFace || !faceCapturedBlob}
                  style={{
                    width: '100%', background: faceCapturedBlob ? '#2563EB' : '#E2E8F0', color: faceCapturedBlob ? '#fff' : '#94A3B8',
                    border: 'none', padding: '16px', borderRadius: '14px', fontSize: '15px', fontWeight: 700,
                    cursor: faceCapturedBlob ? 'pointer' : 'not-allowed', boxShadow: faceCapturedBlob ? '0 4px 16px rgba(37,99,235,0.3)' : 'none'
                  }}
                >
                  {submittingFace ? 'Validating & Committing Biometric Reference...' : 'Commit & Lock Attendance Biometric Reference →'}
                </button>
              </div>
            )}

          </form>
        )}

      </div>
    </div>
  );
}
