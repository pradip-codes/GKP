import React, { useState, useEffect, useRef } from 'react';
import { useAuthStore } from '../../../app/store/authStore';
import { usePartnerStore } from '../../../app/store/partnerStore';
import { useTheme } from '../../../contexts/ThemeContext';
import api from '../../../services/api';
import AadhaarVerify from '../../../components/AadhaarVerify';
import { 
  MdUploadFile, MdCheckCircle, MdPendingActions, MdError, 
  MdHelpOutline, MdSecurity, MdVisibility, MdDescription, 
  MdAccountBalance, MdTimeline, MdAssignment, MdInfoOutline,
  MdArrowForward, MdClose, MdLock, MdVideocam, MdStop,
  MdRefresh, MdPlayArrow, MdDelete
} from 'react-icons/md'; 

// Responsive Hook
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );
  const [isTablet, setIsTablet] = useState(
    typeof window !== "undefined" ? window.innerWidth >= 768 && window.innerWidth < 1024 : false
  );
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
      setIsTablet(window.innerWidth >= 768 && window.innerWidth < 1024);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  return { isMobile, isTablet };
}

export default function PartnerKyc() {
  const { C, isDark } = useTheme();
  const { isMobile, isTablet } = useIsMobile();

  const user = useAuthStore((state) => state.user);
  const profile = usePartnerStore((state) => state.profile);
  const fetchProfile = usePartnerStore((state) => state.fetchProfile);

  const userName = profile?.first_name 
    ? `${profile.first_name} ${profile.last_name || ''}`.trim()
    : (user?.full_name || user?.name || 'Partner Member');

  const userCode = profile?.partner_code || user?.partner_code || 'GKP-PARTNER';

  const [selectedLanguage, setSelectedLanguage] = useState('hi');

  const scriptTranslations = {
    en: {
      label: 'English',
      flag: '🇬🇧',
      text: (name, code) => `"I, ${name} (Partner Code: ${code}), declare that all documents and information submitted by me on GharKaPaisa are true and correct. I accept all terms and conditions."`
    },
    hi: {
      label: 'हिंदी (Hindi)',
      flag: '🇮🇳',
      text: (name, code) => `"मैं, ${name} (पार्टनर कोड: ${code}), यह घोषणा करता/करती हूँ कि घर का पैसा पर मेरे द्वारा प्रस्तुत सभी दस्तावेज और जानकारी सत्य और सही हैं। मैं सभी नियमों और शर्तों को स्वीकार करता/करती हूँ।"`
    },
    mr: {
      label: 'मराठी (Marathi)',
      flag: '🚩',
      text: (name, code) => `"मी, ${name} (पार्टनर कोड: ${code}), जाहीर करतो/करते की घर का पैसा वर माझ्याद्वारे सादर केलेले सर्व दस्तऐवज आणि माहिती खरी आणि अचूक आहे. मी सर्व अटी आणि शर्ती मान्य करतो/करते."`
    },
    gu: {
      label: 'ગુજરાતી (Gujarati)',
      flag: '🌾',
      text: (name, code) => `"હું, ${name} (પાર્ટનર કોડ: ${code}), જાહેરાત કરું છું કે ઘર કા પૈસા પર મારા દ્વારા સબમિટ કરવામાં આવેલા તમામ દસ્તાવેજો અને માહિતી સાચી અને સાચી છે. હું તમામ નિયમો અને શરતો સ્વીકારું છું."`
    },
    ta: {
      label: 'தமிழ் (Tamil)',
      flag: '🏛️',
      text: (name, code) => `"நான், ${name} (பார்ட்னர் கோட்: ${code}), GharKaPaisa இல் என்னால் சமர்ப்பிக்கப்பட்ட அனைத்து ஆவணங்களும் தகவல்களும் உண்மையானவை மற்றும் சரியானவை என்று அறிவிக்கிறேன்."`
    },
    te: {
      label: 'తెలుగు (Telugu)',
      flag: '🛕',
      text: (name, code) => `"నేను, ${name} (పార్ట్నర్ కోడ్: ${code}), GharKaPaisa లో నేను సమర్పించిన అన్ని పత్రాలు మరియు సమాచారం నిజమైనవి మరియు సరైనవని ప్రకటిస్తున్నాను."`
    },
    kn: {
      label: 'ಕನ್ನಡ (Kannada)',
      flag: '🐘',
      text: (name, code) => `"ನಾನು, ${name} (ಪಾಲುದಾರ ಕೋಡ್: ${code}), GharKaPaisa ನಲ್ಲಿ ನಾನು ಸಲ್ಲಿಸಿದ ಎಲ್ಲಾ ದಾಖಲೆಗಳು ಮತ್ತು ಮಾಹಿತಿಯು ಸತ್ಯ ಮತ್ತು ಸರಿಯಾಗಿದೆ ಎಂದು ಘೋಷಿಸುತ್ತೇನೆ."`
    },
    bn: {
      label: 'বাংলা (Bengali)',
      flag: '🎨',
      text: (name, code) => `"আমি, ${name} (পার্টনার কোড: ${code}), ঘোষণা করছি যে ঘর কা পয়সায় আমার জমা দেওয়া সমস্ত নথি ও তথ্য সত্য এবং সঠিক।"`
    }
  };

  // KYC details fetched from our backend
  const [kycData, setKycData] = useState({
    kyc_status: 'draft',
    rejection_reason: null,
    documents: [],
    video: null
  });

  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [showGuidelines, setShowGuidelines] = useState(false);

  // File uploads
  const [panFile, setPanFile] = useState(null);
  const [chequeFile, setChequeFile] = useState(null);
  const [panNumber, setPanNumber] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [bank, setBank] = useState({ account_holder_name: '', account_number: '', ifsc_code: '', bank_name: '' });

  // Video recording states
  const [cameraActive, setCameraActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [videoBlob, setVideoBlob] = useState(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [videoPlayUrl, setVideoPlayUrl] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);

  const streamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const videoChunksRef = useRef([]);
  const liveVideoRef = useRef(null);
  const timerRef = useRef(null);
  const elapsedRef = useRef(0);

  const loadKycDetails = async () => {
    setLoading(true);
    try {
      const res = await api.get('/partner/kyc/details');
      if (res.data?.success) {
        const data = res.data.data;
        setKycData(data);
        const panDoc = data.documents?.find(d => d.doc_type === 'pan');
        if (panDoc?.doc_number) {
          setPanNumber(panDoc.doc_number);
        }
        // The saved account number comes masked, so it is only shown as a hint. Anything already typed is kept.
        const savedBank = data.bank_details;
        if (savedBank) {
          setBank(b => ({
            ...b,
            account_holder_name: b.account_holder_name || savedBank.account_holder_name || '',
            ifsc_code: b.ifsc_code || savedBank.ifsc_code || '',
            bank_name: b.bank_name || savedBank.bank_name || ''
          }));
        }

        if (data.video) {
          if (data.video.video_url) {
            setVideoPlayUrl(data.video.video_url);
          }
          if (data.video.storage_key) {
            try {
              const viewRes = await api.get('/partner/kyc/documents/video/view');
              if (viewRes.data?.success && viewRes.data?.data?.url) {
                setVideoPlayUrl(viewRes.data.data.url);
              }
            } catch (videoErr) {
              // Silently handle video view url error
            }
          }
        }
      }
    } catch (err) {
      console.error('Error fetching KYC details:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKycDetails();
    fetchProfile();
  }, []);

  // Compute progress percentage & doc state flags
  const hasPan = kycData.documents?.some(d => d.doc_type === 'pan' && d.verification_status !== 'rejected');
  const hasCheque = kycData.documents?.some(d => d.doc_type === 'cancelled_cheque' && d.verification_status !== 'rejected');
  const hasVideo = kycData.video && kycData.video.verification_status !== 'rejected';
  const isBothDocsUploaded = hasPan && hasCheque;
  const aadhaarStatus = kycData.aadhaar?.status || 'missing';
  const hasAadhaar = aadhaarStatus === 'approved' || aadhaarStatus === 'pending';
  const isAllUploaded = hasPan && hasCheque && hasAadhaar && hasVideo;

  const getProgress = () => {
    if (isApproved) return 100;
    let count = 0;
    if (hasPan) count++;
    if (hasCheque) count++;
    if (hasAadhaar) count++;
    if (hasVideo) count++;
    return count * 25;
  };

  // Document Helpers
  const getDoc = (type) => kycData.documents?.find(d => d.doc_type === type);
  const isDocApproved = (type) => getDoc(type)?.verification_status === 'approved';
  const isDocRejected = (type) => getDoc(type)?.verification_status === 'rejected';

  const isVideoApproved = () => kycData.video?.verification_status === 'approved';
  const isVideoRejected = () => kycData.video?.verification_status === 'rejected';

  // Camera & recording logic
  const startCamera = async () => {
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: true
      });
      streamRef.current = stream;
      setCameraActive(true);
      setVideoBlob(null);
      setVideoPreviewUrl('');
      
      setTimeout(() => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
        }
      }, 200);
    } catch (err) {
      console.error(err);
      setErrorMsg('Failed to access camera/microphone. Please ensure permissions are granted.');
    }
  };

  const stopMediaStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  };

  const stopCamera = () => {
    stopMediaStream();
    setCameraActive(false);
  };

  const startRecording = () => {
    if (!streamRef.current) return;
    videoChunksRef.current = [];
    elapsedRef.current = 0;
    const mimeType = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
    
    try {
      const recorder = new MediaRecorder(streamRef.current, { mimeType });
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          videoChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(videoChunksRef.current, { type: mimeType });
        setVideoBlob(blob);
        setVideoPreviewUrl(URL.createObjectURL(blob));
      };

      recorder.start(10);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordingTime(0);

      timerRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setRecordingTime(elapsedRef.current);
        if (elapsedRef.current >= 60) {
          stopRecording();
        }
      }, 1000);
    } catch (err) {
      console.error(err);
      setErrorMsg('Failed to start MediaRecorder.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    stopMediaStream();
  };

  const deleteRecording = () => {
    setVideoBlob(null);
    setVideoPreviewUrl('');
    setRecordingTime(0);
  };

  // The server answers with the verification result: verified, rejected, or left for our team to check
  const showCheckResult = (res, fallback) => {
    const message = res.data.message || fallback;
    if (res.data.data?.verification_status === 'rejected') setErrorMsg(message);
    else setSuccessMsg(message);
  };

  // Upload handlers
  const handleUploadPan = async (selectedFile) => {
    const fileToUpload = selectedFile instanceof File ? selectedFile : panFile;
    if (!fileToUpload && !getDoc('pan')) return setErrorMsg('Please choose a PAN Card file first.');
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(panNumber.trim().toUpperCase())) return setErrorMsg('Please enter a valid 10-character PAN, for example ABCDE1234F.');
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    
    try {
      const formData = new FormData();
      if (fileToUpload) formData.append('document', fileToUpload);
      formData.append('pan_number', panNumber.trim().toUpperCase());

      const res = await api.post('/partner/kyc/upload-pan', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.success) {
        showCheckResult(res, 'PAN Card saved.');
        setPanFile(null);
        loadKycDetails();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'PAN Card upload failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleUploadCheque = async (selectedFile) => {
    const fileToUpload = selectedFile instanceof File ? selectedFile : chequeFile;
    if (!fileToUpload && !getDoc('cancelled_cheque')) return setErrorMsg('Please choose a Cancelled Cheque / Bank Proof file first.');
    const accountNumber = bank.account_number.trim();
    const ifscCode = bank.ifsc_code.trim().toUpperCase();
    if (!bank.account_holder_name.trim()) return setErrorMsg('Please enter the account holder name.');
    if (accountNumber ? !/^[A-Z0-9]{6,20}$/i.test(accountNumber) : !kycData.bank_details?.account_number) return setErrorMsg('Please enter a valid bank account number.');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode)) return setErrorMsg('Please enter a valid 11-character IFSC code, for example HDFC0001234.');
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const formData = new FormData();
      if (fileToUpload) formData.append('document', fileToUpload);
      if (accountNumber) formData.append('account_number', accountNumber);
      formData.append('ifsc_code', ifscCode);
      formData.append('account_holder_name', bank.account_holder_name.trim());
      if (bank.bank_name.trim()) formData.append('bank_name', bank.bank_name.trim());

      const res = await api.post('/partner/kyc/upload-cheque', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.success) {
        showCheckResult(res, 'Bank details saved.');
        setChequeFile(null);
        setBank(b => ({ ...b, account_number: '' }));
        loadKycDetails();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Cancelled Cheque upload failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleViewFile = async (docId) => {
    if (!docId || docId === 'undefined') {
      alert('Secure document ID is missing. Please refresh the page or try re-logging.');
      return;
    }
    try {
      const res = await api.get(`/partner/kyc/documents/${docId}/view`);
      if (res.data?.success && res.data?.data?.url) {
        window.open(res.data.data.url, '_blank');
      } else {
        alert('Failed to get secure view link');
      }
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || 'Error generating secure view link');
    }
  };

  const handleUploadVideo = async () => {
    if (!videoBlob) return setErrorMsg('Please record a video verification first.');
    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    setUploadProgress(0);

    try {
      const formData = new FormData();
      const mimeType = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
      const fileExt = mimeType.includes('mp4') ? 'mp4' : 'webm';
      // Wrap blob in a File object to bypass iOS Safari FormData filename bug
      const videoFile = new File([videoBlob], `verification-video.${fileExt}`, { type: videoBlob.type || mimeType });
      formData.append('video', videoFile);
      formData.append('duration', recordingTime);

      const res = await api.post('/partner/kyc/upload-video', formData, {
        timeout: 180000,
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (progressEvent) => {
          const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          setUploadProgress(percentCompleted);
        }
      });

      if (res.data?.success) {
        setSuccessMsg('Verification Video uploaded successfully!');
        deleteRecording();
        loadKycDetails();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Verification Video upload failed.');
    } finally {
      setActionLoading(false);
      setUploadProgress(0);
    }
  };

  const handleSubmitKyc = async () => {
    // Validate that all 4 mandatory components are uploaded/recorded
    const hasPan = kycData.documents?.some(d => d.doc_type === 'pan' && d.verification_status !== 'rejected');
    const hasCheque = kycData.documents?.some(d => d.doc_type === 'cancelled_cheque' && d.verification_status !== 'rejected');
    const hasVideo = kycData.video && kycData.video.verification_status !== 'rejected';

    if (!hasPan || !hasCheque || !hasAadhaar || !hasVideo) {
      const missing = [];
      if (!hasPan) missing.push('PAN Card');
      if (!hasCheque) missing.push('Bank Account Proof (Cancelled Cheque)');
      if (!hasAadhaar) missing.push('Aadhaar OTP verification');
      if (!hasVideo) missing.push('Video Verification');
      return setErrorMsg(`Cannot submit KYC. Please upload/record all mandatory items first: ${missing.join(', ')}.`);
    }

    setActionLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await api.post('/partner/kyc/submit');
      if (res.data?.success) {
        setSuccessMsg('KYC Verification Submitted Successfully!');
        loadKycDetails();
        fetchProfile();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'KYC Submission failed. Please ensure all 4 items are complete.');
    } finally {
      setActionLoading(false);
    }
  };

  // Styling Helpers
  const cardBg = isDark ? '#1E293B' : '#FFFFFF';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(226, 232, 240, 0.8)';
  const textPrimary = isDark ? '#F1F5F9' : '#1E293B';
  const textSecondary = isDark ? '#94A3B8' : '#475569';

  const status = kycData.kyc_status || 'draft';
  const isApproved = status === 'approved';
  const isUnderReview = status === 'under_review';
  const isRejected = status === 'rejected';

  return (
    <div style={{
      background: isDark ? 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)' : 'linear-gradient(135deg, #F8FAFC 0%, #ecfdf5 100%)',
      minHeight: '100%',
      padding: isMobile ? '16px' : isTablet ? '20px 24px 40px 24px' : '24px 32px 48px 32px',
      color: textPrimary,
      fontFamily: 'Inter, sans-serif',
      overflowX: 'hidden'
    }}>

      {/* Header */}
      <div style={{
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        justifyContent: 'space-between',
        alignItems: isMobile ? 'flex-start' : 'center',
        marginBottom: isMobile ? '20px' : '24px',
        gap: isMobile ? '12px' : '16px'
      }}>
        <div>
          <h1 style={{ fontSize: isMobile ? '22px' : isTablet ? '26px' : '32px', fontWeight: 800, margin: 0, wordBreak: 'break-word' }}>KYC Center</h1>
          <p style={{ fontSize: isMobile ? '13px' : '14px', color: textSecondary, margin: '4px 0 0 0', wordBreak: 'break-word' }}>Complete verification to unlock full dashboard capabilities.</p>
        </div>
        <button 
          onClick={() => setShowGuidelines(true)}
          style={{
            background: isDark ? '#334155' : '#E2E8F0',
            color: textPrimary,
            border: 'none',
            borderRadius: '10px',
            padding: isMobile ? '10px 16px' : '8px 16px',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            width: isMobile ? '100%' : 'auto',
            justifyContent: isMobile ? 'center' : 'flex-start',
            flexShrink: 0
          }}
        >
          <MdHelpOutline size={16} /> Guidelines
        </button>
      </div>

      {/* Overview Status Banner */}
      <div style={{
        background: isApproved 
          ? 'linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 100%)' 
          : isUnderReview 
          ? 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)' 
          : isRejected 
          ? 'linear-gradient(135deg, #FEF2F2 0%, #FEE2E2 100%)' 
          : 'linear-gradient(135deg, #F8FAFC 0%, #F1F5F9 100%)',
        border: `1px solid ${isApproved ? '#10B981' : isUnderReview ? '#F59E0B' : isRejected ? '#EF4444' : '#E2E8F0'}`,
        color: isApproved ? '#065F46' : isUnderReview ? '#92400E' : isRejected ? '#991B1B' : '#475569',
        borderRadius: isMobile ? '12px' : '16px',
        padding: isMobile ? '16px' : '20px',
        marginBottom: isMobile ? '20px' : '24px',
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        alignItems: isMobile ? 'flex-start' : 'center',
        gap: isMobile ? '12px' : '16px'
      }}>
        <div style={{ fontSize: isMobile ? '24px' : '28px', flexShrink: 0, display: 'flex', alignItems: 'center' }}>
          {isApproved ? <MdCheckCircle color="#10B981" /> : isUnderReview ? <MdPendingActions color="#F59E0B" /> : isRejected ? <MdError color="#EF4444" /> : <MdAssignment color="#059669" />}
        </div>
        <div style={{ minWidth: 0, width: '100%' }}>
          <h3 style={{ margin: 0, fontSize: isMobile ? '14px' : '16px', fontWeight: 800, textTransform: 'uppercase', wordBreak: 'break-word' }}>
            {isApproved ? 'KYC Approved' : isUnderReview ? 'KYC Under Review' : isRejected ? 'KYC Rejected' : 'KYC Pending'}
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: isMobile ? '12.5px' : '13.5px', opacity: 0.9, wordBreak: 'break-word', lineHeight: 1.5 }}>
            {isApproved && 'Your identity is fully verified. You now have unrestricted access to Products, Wallet, and Leads.'}
            {isUnderReview && 'Your documentation has been submitted and is pending compliance team approval.'}
            {isRejected && `Reason: ${kycData.rejection_reason || 'Blurry document images'}. Please correct and re-upload the rejected items.`}
            {status === 'draft' && 'Please complete all four verification stages below and submit your documents.'}
          </p>
        </div>
      </div>

      {/* Progress Tracker */}
      <div style={{
        background: cardBg,
        border: `1px solid ${cardBorder}`,
        borderRadius: isMobile ? '12px' : '16px',
        padding: isMobile ? '16px' : '20px',
        marginBottom: isMobile ? '24px' : '32px',
        boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.04)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <span style={{ fontSize: isMobile ? '12.5px' : '13.5px', fontWeight: 700 }}>Verification Completion Progress</span>
          <span style={{ fontSize: isMobile ? '13px' : '14px', fontWeight: 800, color: '#059669' }}>{getProgress()}%</span>
        </div>
        <div style={{ background: isDark ? '#334155' : '#E2E8F0', height: isMobile ? '8px' : '10px', borderRadius: '5px', overflow: 'hidden' }}>
          <div style={{ background: 'linear-gradient(90deg, #059669, #10b981)', width: `${getProgress()}%`, height: '100%', transition: 'width 0.4s ease', borderRadius: '5px' }} />
        </div>
      </div>

      {/* Grid containing upload zones */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, 1fr)',
        gap: isMobile ? '16px' : isTablet ? '20px' : '24px',
        marginBottom: isMobile ? '24px' : '32px'
      }}>

        {/* Card 1: PAN Card */}
        <div style={{
          background: cardBg,
          border: `1px solid ${isDocRejected('pan') ? '#EF4444' : cardBorder}`,
          borderRadius: isMobile ? '12px' : '16px',
          padding: isMobile ? '16px' : '24px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          opacity: (isApproved || isUnderReview) ? 0.75 : 1,
          boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.06)',
          wordBreak: 'break-word'
        }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: isMobile ? '15px' : '16px', fontWeight: 800 }}>1. PAN Card</h3>
              {isApproved || isDocApproved('pan') ? (
                <span style={{ color: '#10B981', fontWeight: 700, fontSize: '12px', background: '#ECFDF5', padding: '4px 8px', borderRadius: '6px' }}>Verified</span>
              ) : getDoc('pan') ? (
                <span style={{ color: isDocRejected('pan') ? '#EF4444' : '#F59E0B', fontWeight: 700, fontSize: '12px', background: isDocRejected('pan') ? '#FEF2F2' : '#FFFBEB', padding: '4px 8px', borderRadius: '6px' }}>
                  {isDocRejected('pan') ? 'Rejected' : 'Uploaded'}
                </span>
              ) : (
                <span style={{ color: '#64748B', fontWeight: 700, fontSize: '12px', background: '#F1F5F9', padding: '4px 8px', borderRadius: '6px' }}>Pending</span>
              )}
            </div>

            <p style={{ fontSize: isMobile ? '12px' : '13px', color: textSecondary, margin: '0 0 16px 0', lineHeight: 1.5 }}>Upload clear digital photo or PDF of your PAN Card. Max 5MB.</p>

            {isDocRejected('pan') && getDoc('pan').rejection_reason && (
              <p role="alert" style={{ fontSize: '12px', fontWeight: 600, color: '#EF4444', margin: '0 0 16px 0', lineHeight: 1.5 }}>{getDoc('pan').rejection_reason}</p>
            )}

            <div style={{ marginBottom: '16px' }}>
              <label style={{ fontSize: '12px', fontWeight: 700, color: textSecondary, display: 'block', marginBottom: '6px' }}>PAN Card Number</label>
              <input 
                type="text"
                disabled={isDocApproved('pan') || isUnderReview}
                value={panNumber}
                onChange={(e) => setPanNumber(e.target.value)}
                placeholder="Enter 10-digit PAN"
                maxLength={10}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px',
                  background: isDark ? '#0F172A' : '#F8FAFC',
                  border: `1px solid ${cardBorder}`,
                  borderRadius: '8px',
                  color: textPrimary,
                  textTransform: 'uppercase',
                  fontWeight: 600
                }}
              />
            </div>

            {!isDocApproved('pan') && !isUnderReview && (
              <div style={{ marginBottom: '16px' }}>
                <input 
                  type="file"
                  id="pan-file"
                  accept="image/*,application/pdf"
                  onChange={(e) => {
                    const file = e.target.files[0];
                    if (file) {
                      setPanFile(file);
                      setErrorMsg('');
                    }
                  }}
                  style={{ display: 'none' }}
                />
                <label 
                  htmlFor="pan-file"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '20px',
                    border: `2px dashed ${cardBorder}`,
                    borderRadius: '12px',
                    cursor: 'pointer',
                    background: isDark ? '#1E293B' : '#F8FAFC'
                  }}
                >
                  <MdUploadFile size={24} color="#059669" />
                  <span style={{ fontSize: '12px', fontWeight: 600, marginTop: '8px', wordBreak: 'break-all', textAlign: 'center', maxWidth: '100%' }}>
                    {panFile ? panFile.name : 'Choose File'}
                  </span>
                </label>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '8px', marginTop: '16px' }}>
            {getDoc('pan') && (
              <button 
                onClick={() => handleViewFile(getDoc('pan').id)}
                style={{
                  flex: isMobile ? 'unset' : 1,
                  width: isMobile ? '100%' : 'auto',
                  background: 'transparent',
                  border: `1px solid ${cardBorder}`,
                  color: textPrimary,
                  borderRadius: '10px',
                  padding: isMobile ? '10px' : '8px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                View Upload
              </button>
            )}
            {!isDocApproved('pan') && !isUnderReview && (
              <button 
                onClick={handleUploadPan}
                disabled={actionLoading}
                style={{
                  flex: isMobile ? 'unset' : 2,
                  width: isMobile ? '100%' : 'auto',
                  background: '#059669',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '10px',
                  padding: isMobile ? '10px' : '8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {actionLoading ? 'Please wait...' : 'Verify PAN'}
              </button>
            )}
          </div>
        </div>

        {/* Card 2: Cancelled Cheque */}
        <div style={{
          background: cardBg,
          border: `1px solid ${isDocRejected('cancelled_cheque') ? '#EF4444' : cardBorder}`,
          borderRadius: isMobile ? '12px' : '16px',
          padding: isMobile ? '16px' : '24px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          opacity: (isApproved || isUnderReview) ? 0.75 : 1,
          boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.06)',
          wordBreak: 'break-word'
        }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: isMobile ? '15px' : '16px', fontWeight: 800 }}>2. Bank Account Proof</h3>
              {isApproved || isDocApproved('cancelled_cheque') ? (
                <span style={{ color: '#10B981', fontWeight: 700, fontSize: '12px', background: '#ECFDF5', padding: '4px 8px', borderRadius: '6px' }}>Verified</span>
              ) : getDoc('cancelled_cheque') ? (
                <span style={{ color: isDocRejected('cancelled_cheque') ? '#EF4444' : '#F59E0B', fontWeight: 700, fontSize: '12px', background: isDocRejected('cancelled_cheque') ? '#FEF2F2' : '#FFFBEB', padding: '4px 8px', borderRadius: '6px' }}>
                  {isDocRejected('cancelled_cheque') ? 'Rejected' : 'Uploaded'}
                </span>
              ) : (
                <span style={{ color: '#64748B', fontWeight: 700, fontSize: '12px', background: '#F1F5F9', padding: '4px 8px', borderRadius: '6px' }}>Pending</span>
              )}
            </div>

            <p style={{ fontSize: isMobile ? '12px' : '13px', color: textSecondary, margin: '0 0 16px 0', lineHeight: 1.5 }}>Enter your bank details and upload a cancelled cheque or latest bank statement. Max 5MB.</p>

            {isDocRejected('cancelled_cheque') && getDoc('cancelled_cheque').rejection_reason && (
              <p role="alert" style={{ fontSize: '12px', fontWeight: 600, color: '#EF4444', margin: '0 0 16px 0', lineHeight: 1.5 }}>{getDoc('cancelled_cheque').rejection_reason}</p>
            )}

            {!isDocApproved('cancelled_cheque') && !isUnderReview && [
              { field: 'account_holder_name', label: 'Account Holder Name', placeholder: 'As per bank records', maxLength: 100 },
              { field: 'account_number', label: 'Account Number', placeholder: kycData.bank_details?.account_number || 'Enter account number', maxLength: 20 },
              { field: 'ifsc_code', label: 'IFSC Code', placeholder: 'e.g. HDFC0001234', maxLength: 11 },
              { field: 'bank_name', label: 'Bank Name (optional)', placeholder: 'e.g. HDFC Bank', maxLength: 100 }
            ].map(({ field, label, placeholder, maxLength }) => (
              <div key={field} style={{ marginBottom: '12px' }}>
                <label htmlFor={`kyc-${field}`} style={{ fontSize: '12px', fontWeight: 700, color: textSecondary, display: 'block', marginBottom: '6px' }}>{label}</label>
                <input
                  id={`kyc-${field}`}
                  type="text"
                  autoComplete="off"
                  maxLength={maxLength}
                  placeholder={placeholder}
                  value={bank[field]}
                  onChange={(e) => {
                    const { value } = e.target;
                    setBank(b => ({ ...b, [field]: ['account_number', 'ifsc_code'].includes(field) ? value.replace(/[\s-]/g, '').toUpperCase() : value }));
                  }}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    padding: '10px',
                    background: isDark ? '#0F172A' : '#F8FAFC',
                    border: `1px solid ${cardBorder}`,
                    borderRadius: '8px',
                    color: textPrimary,
                    fontWeight: 600
                  }}
                />
              </div>
            ))}

            {!isDocApproved('cancelled_cheque') && !isUnderReview && (
              <div style={{ marginBottom: '16px' }}>
                <input 
                  type="file"
                  id="cheque-file"
                  accept="image/*,application/pdf"
                  onChange={(e) => {
                    const file = e.target.files[0];
                    if (file) {
                      setChequeFile(file);
                      setErrorMsg('');
                    }
                  }}
                  style={{ display: 'none' }}
                />
                <label 
                  htmlFor="cheque-file"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '20px',
                    border: `2px dashed ${cardBorder}`,
                    borderRadius: '12px',
                    cursor: 'pointer',
                    background: isDark ? '#1E293B' : '#F8FAFC'
                  }}
                >
                  <MdUploadFile size={24} color="#059669" />
                  <span style={{ fontSize: '12px', fontWeight: 600, marginTop: '8px', wordBreak: 'break-all', textAlign: 'center', maxWidth: '100%' }}>
                    {chequeFile ? chequeFile.name : 'Choose File'}
                  </span>
                </label>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '8px', marginTop: '16px' }}>
            {getDoc('cancelled_cheque') && (
              <button 
                onClick={() => handleViewFile(getDoc('cancelled_cheque').id)}
                style={{
                  flex: isMobile ? 'unset' : 1,
                  width: isMobile ? '100%' : 'auto',
                  background: 'transparent',
                  border: `1px solid ${cardBorder}`,
                  color: textPrimary,
                  borderRadius: '10px',
                  padding: isMobile ? '10px' : '8px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                View Upload
              </button>
            )}
            {!isDocApproved('cancelled_cheque') && !isUnderReview && (
              <button 
                onClick={handleUploadCheque}
                disabled={actionLoading}
                style={{
                  flex: isMobile ? 'unset' : 2,
                  width: isMobile ? '100%' : 'auto',
                  background: '#059669',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '10px',
                  padding: isMobile ? '10px' : '8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {actionLoading ? 'Please wait...' : 'Verify Bank Account'}
              </button>
            )}
          </div>
        </div>

        {/* Card 3: Aadhaar by OTP. Open while under review too, for a KYC submitted before Aadhaar was required */}
        <div style={{
          background: cardBg,
          border: `1px solid ${aadhaarStatus === 'rejected' ? '#EF4444' : cardBorder}`,
          borderRadius: isMobile ? '12px' : '16px',
          padding: isMobile ? '16px' : '24px',
          boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.06)',
          wordBreak: 'break-word'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', gap: '8px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: isMobile ? '15px' : '16px', fontWeight: 800 }}>3. Aadhaar Verification</h3>
            <span style={{ fontWeight: 700, fontSize: '12px', padding: '4px 8px', borderRadius: '6px', ...{
              approved: { color: '#10B981', background: '#ECFDF5' },
              pending: { color: '#F59E0B', background: '#FFFBEB' },
              rejected: { color: '#EF4444', background: '#FEF2F2' },
              missing: { color: '#64748B', background: '#F1F5F9' }
            }[aadhaarStatus] }}>
              {{ approved: 'Verified', pending: 'Under Review', rejected: 'Rejected', missing: 'Pending' }[aadhaarStatus]}
            </span>
          </div>
          <p style={{ fontSize: isMobile ? '12px' : '13px', color: textSecondary, margin: '0 0 16px 0', lineHeight: 1.5 }}>
            {kycData.aadhaar?.last4 && hasAadhaar ? `Aadhaar ending ${kycData.aadhaar.last4}. ` : ''}
            {kycData.aadhaar?.message || (hasAadhaar ? '' : 'Verify with an OTP sent to the mobile number linked with your Aadhaar.')}
          </p>
          {!hasAadhaar && (
            <div>
              <label htmlFor="kyc-aadhaar" style={{ fontSize: '12px', fontWeight: 700, color: textSecondary, display: 'block', marginBottom: '6px' }}>Aadhaar Number</label>
              <input
                id="kyc-aadhaar"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={12}
                value={aadhaarNumber}
                onChange={(e) => setAadhaarNumber(e.target.value.replace(/\D/g, ''))}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px',
                  background: isDark ? '#0F172A' : '#F8FAFC',
                  border: `1px solid ${cardBorder}`,
                  borderRadius: '8px',
                  color: textPrimary,
                  fontWeight: 600
                }}
              />
              <AadhaarVerify key={aadhaarNumber} aadhaar={aadhaarNumber} required verifyUrl="/partner/kyc/verify-aadhaar" onDone={() => { setAadhaarNumber(''); loadKycDetails(); }} />
            </div>
          )}
        </div>

        {/* Card 4: Video Verification */}
        <div style={{
          background: cardBg,
          border: `1px solid ${isVideoRejected() ? '#EF4444' : cardBorder}`,
          borderRadius: isMobile ? '12px' : '16px',
          padding: isMobile ? '16px' : '24px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          opacity: (isApproved || isUnderReview) ? 0.75 : 1,
          boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.06)',
          wordBreak: 'break-word'
        }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: isMobile ? '15px' : '16px', fontWeight: 800 }}>4. Video Verification</h3>
              {isApproved || isVideoApproved() ? (
                <span style={{ color: '#10B981', fontWeight: 700, fontSize: '12px', background: '#ECFDF5', padding: '4px 8px', borderRadius: '6px' }}>Verified</span>
              ) : kycData.video ? (
                <span style={{ color: isVideoRejected() ? '#EF4444' : '#F59E0B', fontWeight: 700, fontSize: '12px', background: isVideoRejected() ? '#FEF2F2' : '#FFFBEB', padding: '4px 8px', borderRadius: '6px' }}>
                  {isVideoRejected() ? 'Rejected' : 'Uploaded'}
                </span>
              ) : (
                <span style={{ color: '#64748B', fontWeight: 700, fontSize: '12px', background: '#F1F5F9', padding: '4px 8px', borderRadius: '6px' }}>Pending</span>
              )}
            </div>

            <p style={{ fontSize: isMobile ? '12px' : '13px', color: textSecondary, margin: '0 0 16px 0', lineHeight: 1.5 }}>Record a short browser video reading the official compliance declaration. Max 100MB.</p>

            {kycData.video && (
              <div style={{ borderRadius: '12px', overflow: 'hidden', border: `1px solid ${cardBorder}`, background: '#000000', height: isMobile ? '180px' : '140px', position: 'relative' }}>
                <video 
                  src={videoPlayUrl || videoPreviewUrl || kycData.video.video_url} 
                  controls 
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                />
              </div>
            )}
          </div>

          <div style={{ marginTop: '16px' }}>
            {!isBothDocsUploaded && !isVideoApproved() && !isUnderReview && (
              <div style={{
                background: isDark ? '#334155' : '#FFFBEB',
                border: '1px solid #F59E0B',
                borderRadius: '10px',
                padding: '10px 12px',
                marginBottom: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: isDark ? '#FCD34D' : '#92400E',
                fontSize: '12px',
                fontWeight: 600
              }}>
                <MdLock size={18} style={{ flexShrink: 0 }} />
                <span>Upload both 1. PAN Card and 2. Bank Proof first to unlock Video Verification.</span>
              </div>
            )}

            {!isVideoApproved() && !isUnderReview && (
              <button 
                onClick={startCamera}
                disabled={!isBothDocsUploaded}
                style={{
                  width: '100%',
                  background: !isBothDocsUploaded ? '#94A3B8' : '#059669',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '10px',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: !isBothDocsUploaded ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
              >
                {!isBothDocsUploaded ? <MdLock size={18} /> : <MdVideocam size={18} />}
                {!isBothDocsUploaded 
                  ? 'Video Locked (Upload PAN & Bank First)' 
                  : kycData.video ? 'Re-record Video' : 'Record Video'}
              </button>
            )}
          </div>
        </div>

      </div>

      {/* Video Recording Modal / Panel overlay if cameraActive */}
      {cameraActive && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(15, 23, 42, 0.95)',
          display: 'flex',
          alignItems: isMobile ? 'stretch' : 'center',
          justifyContent: isMobile ? 'stretch' : 'center',
          zIndex: 9999,
          padding: isMobile ? '0' : '20px',
          overflowY: 'auto'
        }}>
          <div style={{
            background: isDark ? '#1E293B' : '#FFFFFF',
            borderRadius: isMobile ? '0' : '24px',
            width: '100%',
            maxWidth: isMobile ? '100%' : '680px',
            minHeight: isMobile ? '100%' : 'auto',
            padding: isMobile ? '16px' : '24px',
            border: isMobile ? 'none' : '1px solid rgba(255,255,255,0.1)',
            boxShadow: isMobile ? 'none' : '0 20px 40px rgba(0,0,0,0.5)',
            display: 'flex',
            flexDirection: 'column',
            gap: isMobile ? '16px' : '20px',
            overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: isMobile ? '16px' : '18px', fontWeight: 800 }}>Record Verification Video</h3>
              <button 
                onClick={() => { stopCamera(); deleteRecording(); }}
                style={{ background: 'transparent', border: 'none', color: textSecondary, cursor: 'pointer' }}
              >
                <MdClose size={24} />
              </button>
            </div>

            {/* Declaration Script with Language Selector */}
            <div style={{
              background: isDark ? '#0F172A' : '#ecfdf5',
              borderLeft: '4px solid #059669',
              padding: isMobile ? '12px' : '16px',
              borderRadius: '8px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#059669', textTransform: 'uppercase' }}>
                  📜 Statement to read aloud:
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: textSecondary }}>Language:</span>
                  <select 
                    value={selectedLanguage}
                    onChange={(e) => setSelectedLanguage(e.target.value)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: `1px solid ${cardBorder}`,
                      background: isDark ? '#1E293B' : '#FFFFFF',
                      color: textPrimary,
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {Object.entries(scriptTranslations).map(([key, lang]) => (
                      <option key={key} value={key}>
                        {lang.flag} {lang.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: isMobile ? '13px' : '14.5px', fontWeight: 700, lineHeight: 1.6, color: textPrimary, wordBreak: 'break-word' }}>
                {scriptTranslations[selectedLanguage].text(userName, userCode)}
              </p>
            </div>

            {/* Live Camera Box / Preview Box */}
            <div style={{
              borderRadius: isMobile ? '12px' : '16px',
              overflow: 'hidden',
              background: '#000000',
              height: isMobile ? '220px' : isTablet ? '280px' : '320px',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              {!videoPreviewUrl ? (
                <video 
                  id="live-preview"
                  ref={liveVideoRef}
                  autoPlay 
                  muted 
                  playsInline
                  style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
                />
              ) : (
                <video 
                  src={videoPreviewUrl}
                  controls 
                  autoPlay
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                />
              )}

              {/* Timer/Status Badge */}
              <div style={{
                position: 'absolute',
                top: '16px',
                right: '16px',
                background: 'rgba(0,0,0,0.7)',
                color: '#FFFFFF',
                borderRadius: '8px',
                padding: '6px 12px',
                fontSize: '13px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: isRecording ? '#EF4444' : '#64748B', display: 'inline-block' }} />
                {isRecording ? `Recording: ${recordingTime}s / 60s` : 'Camera Ready'}
              </div>
            </div>

            {/* Controls */}
            <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'stretch' : 'center', gap: isMobile ? '12px' : '0' }}>
              <div>
                {!videoPreviewUrl ? (
                  !isRecording ? (
                    <button 
                      onClick={startRecording}
                      style={{
                        background: '#EF4444',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '12px',
                        padding: isMobile ? '12px 20px' : '10px 24px',
                        fontSize: isMobile ? '13px' : '14px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        width: isMobile ? '100%' : 'auto'
                      }}
                    >
                      <MdVideocam size={18} /> Start Recording
                    </button>
                  ) : (
                    <button 
                      onClick={stopRecording}
                      style={{
                        background: '#334155',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '12px',
                        padding: isMobile ? '12px 20px' : '10px 24px',
                        fontSize: isMobile ? '13px' : '14px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        width: isMobile ? '100%' : 'auto'
                      }}
                    >
                      <MdStop size={18} /> Stop Recording (Save)
                    </button>
                  )
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: isMobile ? '100%' : 'auto' }}>
                    <div style={{
                      background: isDark ? '#0F172A' : '#ECFDF5',
                      border: '1px solid #10B981',
                      borderRadius: '10px',
                      padding: '8px 12px',
                      fontSize: '12px',
                      fontWeight: 700,
                      color: isDark ? '#34D399' : '#047857'
                    }}>
                      📹 Video recorded! Confirm your preview above before uploading.
                    </div>
                    <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '8px', width: '100%' }}>
                      <button 
                        onClick={() => { deleteRecording(); startCamera(); }}
                        style={{
                          background: 'transparent',
                          border: `1px solid ${cardBorder}`,
                          color: textPrimary,
                          borderRadius: '12px',
                          padding: isMobile ? '12px 20px' : '10px 20px',
                          fontSize: isMobile ? '13px' : '14px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                          width: isMobile ? '100%' : 'auto'
                        }}
                      >
                        <MdRefresh size={18} /> Re-take Video
                      </button>
                      <button 
                        onClick={handleUploadVideo}
                        disabled={actionLoading}
                        style={{
                          background: '#10B981',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '12px',
                          padding: isMobile ? '12px 24px' : '10px 24px',
                          fontSize: isMobile ? '13px' : '14px',
                          fontWeight: 800,
                          cursor: actionLoading ? 'not-allowed' : 'pointer',
                          width: isMobile ? '100%' : 'auto',
                          textAlign: 'center',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px'
                        }}
                      >
                        <MdCheckCircle size={18} />
                        {actionLoading ? 'Uploading...' : 'Confirm & Upload Video'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {uploadProgress > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: isMobile ? '100%' : '120px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, textAlign: 'right' }}>Uploading: {uploadProgress}%</div>
                  <div style={{ height: '4px', background: '#E2E8F0', borderRadius: '2px', overflow: 'hidden' }}>
                    <div style={{ width: `${uploadProgress}%`, height: '100%', background: '#10B981' }} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Global Alerts */}
      {errorMsg && (
        <div style={{ background: '#FEF2F2', border: '1px solid #EF4444', color: '#991B1B', borderRadius: '12px', padding: isMobile ? '12px' : '16px', marginBottom: isMobile ? '16px' : '24px', fontSize: isMobile ? '12.5px' : '13.5px', fontWeight: 600, wordBreak: 'break-word' }}>
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div style={{ background: '#ECFDF5', border: '1px solid #10B981', color: '#065F46', borderRadius: '12px', padding: isMobile ? '12px' : '16px', marginBottom: isMobile ? '16px' : '24px', fontSize: isMobile ? '12.5px' : '13.5px', fontWeight: 600, wordBreak: 'break-word' }}>
          {successMsg}
        </div>
      )}

      {/* Submit Section */}
      {!isApproved && !isUnderReview && (
        <div style={{
          background: cardBg,
          border: `1px solid ${cardBorder}`,
          borderRadius: isMobile ? '12px' : '16px',
          padding: isMobile ? '16px' : '24px',
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          justifyContent: 'space-between',
          alignItems: isMobile ? 'stretch' : 'center',
          flexWrap: 'wrap',
          gap: '16px',
          boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.04)'
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: isMobile ? '15px' : '16px', fontWeight: 800 }}>Submit KYC Application for Review</h3>
            <p style={{ margin: '4px 0 0 0', fontSize: isMobile ? '12px' : '13px', color: isAllUploaded ? '#10B981' : textSecondary, fontWeight: isAllUploaded ? 700 : 400, wordBreak: 'break-word' }}>
              {isAllUploaded 
                ? 'All 4 mandatory items (PAN, Bank Proof, Aadhaar, Video) are complete! Click submit for Super Admin & Admin review.'
                : 'Complete PAN Card, Bank Account Proof, Aadhaar OTP, and Video Verification to enable submission.'}
            </p>
          </div>
          <button 
            onClick={handleSubmitKyc}
            disabled={!isAllUploaded || actionLoading}
            style={{
              background: !isAllUploaded ? '#94A3B8' : '#059669',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '12px',
              padding: isMobile ? '14px 20px' : '12px 28px',
              fontSize: isMobile ? '13px' : '14px',
              fontWeight: 800,
              cursor: (!isAllUploaded || actionLoading) ? 'not-allowed' : 'pointer',
              boxShadow: !isAllUploaded ? 'none' : '0 4px 14px rgba(5, 150, 105,0.3)',
              transition: 'all 0.2s',
              width: isMobile ? '100%' : 'auto',
              textAlign: 'center'
            }}
          >
            {actionLoading ? 'Submitting...' : 'Submit KYC Application'}
          </button>
        </div>
      )}

      {/* Guidelines Modal overlay */}
      {showGuidelines && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(15, 23, 42, 0.75)',
          display: 'flex',
          alignItems: isMobile ? 'stretch' : 'center',
          justifyContent: isMobile ? 'stretch' : 'center',
          zIndex: 9999,
          padding: isMobile ? '0' : '20px',
          overflowY: 'auto'
        }}>
          <div style={{
            background: isDark ? '#1E293B' : '#FFFFFF',
            borderRadius: isMobile ? '0' : '24px',
            width: '100%',
            maxWidth: isMobile ? '100%' : '520px',
            minHeight: isMobile ? '100%' : 'auto',
            padding: isMobile ? '20px' : '28px',
            border: isMobile ? 'none' : `1px solid ${cardBorder}`,
            boxShadow: isMobile ? 'none' : '0 20px 40px rgba(0,0,0,0.3)',
            overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h3 style={{ margin: 0, fontSize: isMobile ? '17px' : '20px', fontWeight: 800 }}>KYC Guidelines</h3>
              <button 
                onClick={() => setShowGuidelines(false)}
                style={{ background: 'transparent', border: 'none', color: textSecondary, cursor: 'pointer' }}
              >
                <MdClose size={24} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', fontSize: isMobile ? '12.5px' : '13.5px', color: textSecondary, lineHeight: 1.6, wordBreak: 'break-word' }}>
              <p style={{ margin: 0 }}>To ensure quick verification, please verify the following instructions:</p>
              <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <li><strong>PAN Card:</strong> Make sure the text, photo, and signature are completely visible. No corners of the card should be cropped out.</li>
                <li><strong>Cancelled Cheque:</strong> Your printed name, account number, and IFSC code must be completely readable. Draw two parallel diagonal lines across the cheque writing "CANCELLED" clearly.</li>
                <li><strong>Aadhaar:</strong> Keep the mobile number linked with your Aadhaar with you. The OTP is sent to it.</li>
                <li><strong>Video Declaration:</strong> Read the printed statement in a clear voice. Ensure your face is fully lit, looking straight at the camera. Do not wear sunglasses or hats.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
