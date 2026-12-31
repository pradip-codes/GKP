import React, { useState, useEffect, useRef } from 'react';
import { kpiCardProps, kpiCardStyle } from '../../utils/kpiCard';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../../contexts/ThemeContext';
import { 
  FaCalendarCheck, FaFileAlt, FaTasks, FaArrowRight, FaCamera,
  FaLightbulb, FaCreditCard, FaShieldAlt, FaLandmark, FaCoins,
  FaChartLine, FaUserPlus, FaChartBar, FaChevronLeft, FaChevronRight,
  FaUsers, FaGift, FaComments, FaCheckCircle, FaClock, FaUserCircle,
  FaExclamationCircle, FaExternalLinkAlt, FaExclamationTriangle, FaSignOutAlt,
  FaBuilding, FaRupeeSign, FaFileInvoiceDollar, FaFolderOpen, FaChevronDown, FaChevronUp, FaArrowLeft,
  FaVolumeUp, FaVolumeMute, FaSearchPlus, FaTimes
} from 'react-icons/fa';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api from '../../services/api';
import RechargeTravelSection from '../partner/dashboard/RechargeTravelSection';
import { getApiV1Url, getImageUrl } from '../../config/api';
import { formatContestEnd } from '../../utils/contestTime';
import LoadingLogo from '../../components/Loader/LoadingLogo';
import { useLocalStorageCache } from '../../hooks/useLocalStorageCache';
import { useAttendanceGate } from './attendance/AttendanceGate';
import ApplicationDetailsModal from '../partner/leads/ApplicationDetailsModal';
import MyTargetsThisMonth from './incentives/MyTargetsThisMonth';
import TopPerformers from '../../components/TopPerformers/TopPerformers';
import BirthdayCelebration from './BirthdayCelebration';
import BirthdayMonthAlert from './BirthdayMonthAlert';
import { birthdayThisMonth, isClosed, markClosed, todayInIndia } from '../../utils/birthday';

// Static Banner Image Assets
import offerBanner from '../home/components/banner/offerbanner.webp';
import ltfBanner from '../home/components/banner/lifetimefree card.webp';
import loanBanner from '../home/components/banner/loan.webp';
import emiBanner from '../home/components/banner/smart emi.webp';
import emiNewBanner from '../home/components/banner/emi.webp';
import hdfcBanner from '../home/components/banner/hdfc pixel card.webp';
import insuranceBanner from '../home/components/banner/insurance.webp';

const localBannerMap = {
  'lifetimefree card.png': ltfBanner,
  'loan.png': loanBanner,
  'insurance.png': insuranceBanner,
  'smart emi.png': emiBanner,
  'emi.jpeg': emiNewBanner,
  'hdfc pixel card.png': hdfcBanner,
  'offerbanner.png': offerBanner
};

const resolveBannerImage = (url) => {
  if (!url) return offerBanner;
  const rawUrl = typeof url === 'string' ? url : (url.image_url || url.image || '');
  if (!rawUrl) return offerBanner;
  if (localBannerMap[rawUrl]) return localBannerMap[rawUrl];
  const cleanUrl = rawUrl.trim();
  const filename = cleanUrl.split('/').pop().split('\\').pop();
  if (localBannerMap[filename]) return localBannerMap[filename];
  try {
    const decoded = decodeURIComponent(filename);
    if (localBannerMap[decoded]) return localBannerMap[decoded];
  } catch (_) {}
  if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) return cleanUrl;
  if (cleanUrl.startsWith('/')) {
    const apiBase = getApiV1Url ? getApiV1Url() : '';
    const origin = apiBase.replace(/\/api\/v1\/?$/, '');
    return `${origin}${cleanUrl}`;
  }
  return offerBanner;
};

const PERFORMANCE_PRODUCTS = [
  { key: 'credit_cards', label: 'Credit Cards' },
  { key: 'loan_on_credit_card', label: 'Loan on Credit Cards' },
  { key: 'loans', label: 'Loans' },
  { key: 'smart_emi', label: 'Smart EMI on Credit Cards' },
  { key: 'insurance', label: 'Insurance' },
  { key: 'other', label: 'Other' }
];

const PERFORMANCE_PROCESSES = [
  { key: 'lead_punching', label: 'Lead Punching' },
  { key: 'linked_share', label: 'Linked Share' },
  { key: 'direct_bank', label: 'Direct Bank' },
  { key: 'physical', label: 'Physical' },
  { key: 'other', label: 'Other' }
];

// KYC / IPA rows; "No Status" keeps each table adding up to the total.
const PERFORMANCE_STAGE_ROWS = [
  { key: 'approved', label: 'Approved' },
  { key: 'pending', label: 'Pending' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'not_available', label: 'No Status' }
];

// Banks with their own breakdown sections. `field` holds the section rows in the response and
// `tag` holds, on each application, the row (or rows) it belongs to in every section.
const BANK_BREAKDOWNS = [
  {
    name: 'Axis Bank',
    field: 'axis_breakdown',
    tag: 'axis',
    matches: (bankName) => /axis/i.test(bankName),
    sections: [
      { key: 'ipa_status', title: 'IPA STATUS' },
      { key: 'blaze_output', title: 'BLAZ_OUTPUT' },
      { key: 'final_status', title: 'FINAL STATUS' },
      { key: 'vkyc_status', title: 'VKYC STATUS' },
      { key: 'etcc_number', title: 'ETCC NUMBER' },
      { key: 'card_type', title: 'CARD TYPE' }
    ]
  },
  {
    name: 'SBI Card',
    field: 'sbi_breakdown',
    tag: 'sbi',
    matches: (bankName) => /sbi|state bank/i.test(bankName) && !/life|general|insurance|mutual|securities|caps/i.test(bankName),
    sections: [
      { key: 'total_applications', title: 'TOTAL APPLICATIONS' },
      { key: 'soft_approval', title: 'SOFT APPROVAL' },
      { key: 'promo_code', title: 'PROMO CODE' },
      { key: 'vkyc_status', title: 'VKYC STATUS' },
      { key: 'dispatch_status', title: 'TOTAL DISPATCH' },
      { key: 'application_status', title: 'APPLICATION STATUS' }
    ]
  }
];

// Bank pill colours: `color` fills the active pill (white text), `darkText` is the text on dark theme
const ALL_BANKS_STYLE = { color: '#047857', darkText: '#6EE7B7' };
const OTHER_BANK_STYLE = { color: '#475569', darkText: '#CBD5E1', dot: '#10B981' };
const BANK_STYLES = [
  { match: /hdfc/i, color: '#1D4ED8', darkText: '#93C5FD' },
  { match: /\bsbi\b|state bank of india/i, color: '#0E7490', darkText: '#67E8F9' },
  { match: /\baxis\b/i, color: '#9D174D', darkText: '#F9A8D4' },
  { match: /\bicici\b/i, color: '#C2410C', darkText: '#FDBA74' },
  { match: /indus\s*ind/i, color: '#7F1D1D', darkText: '#FCD34D', dot: '#D4A017' }
];
const getBankStyle = (bank) => (bank.id
  ? BANK_STYLES.find((style) => style.match.test(bank.name)) || OTHER_BANK_STYLE
  : ALL_BANKS_STYLE);

// Counts come grouped from GET /applications/my-performance: bank dump decision first,
// internal status only when the dump has none, IST dates on created_at.
const EMPTY_PERFORMANCE = {
  total: 0,
  status: { approved: 0, pending: 0, rejected: 0 },
  final_status: { approved: 0, declined: 0, pending: 0 },
  kyc: { approved: 0, pending: 0, rejected: 0, not_available: 0 },
  ipa: { approved: 0, pending: 0, rejected: 0, not_available: 0 },
  products: {},
  processes: {},
  banks: [],
  bank_wise: [],
  incentive_eligible: 0,
  daily: [],
  hourly: [],
  axis_breakdown: null,
  sbi_breakdown: null,
  applications: [],
  applications_truncated: false
};

export default function EmployeeDashboardRedesigned() {
  const { C, isDark } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { openCheckOutReview } = useAttendanceGate() || {};

  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);
  const isMobile = windowWidth < 768;
  const isTablet = windowWidth >= 768 && windowWidth < 1024;
  const [currentDate, setCurrentDate] = useState('');

  // Real data state
  const [attendanceToday, setAttendanceToday] = useState(null);
  const [recentApplications, setRecentApplications] = useState([]);
  const [totalApplicationsCount, setTotalApplicationsCount] = useState(null);
  const [applicationsLoading, setApplicationsLoading] = useState(true);
  const [applicationsError, setApplicationsError] = useState(false);
  const [performanceMonth, setPerformanceMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [performanceRange, setPerformanceRange] = useState('month'); // 'month' | 'today' (IST)
  const [performanceData, setPerformanceData] = useState(EMPTY_PERFORMANCE);
  const [monthlyPerformanceLoading, setMonthlyPerformanceLoading] = useState(true);
  const [monthlyPerformanceError, setMonthlyPerformanceError] = useState(false);
  const [performanceKpi, setPerformanceKpi] = useState(null); // null | 'all' | 'approved' | 'pending' | 'rejected'
  const [breakdownFilter, setBreakdownFilter] = useState(null); // null | { section, key, label }: open Axis / SBI row
  const [performanceRetry, setPerformanceRetry] = useState(0);
  const [viewApplication, setViewApplication] = useState(null); // application open in the details modal
  // Bank filter for Monthly Performance: null = All Banks, else { id, name }.
  const [performanceBank, setPerformanceBank] = useState(null);
  const performanceBankId = performanceBank?.id || null;
  const bankPillsRef = useRef(null);
  const [verState, setVerState] = useState(null);
  const [apiBanners, setApiBanners] = useState([]);

  // Banner carousel state
  const [bannerIndex, setBannerIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [bannerLoading, setBannerLoading] = useState({});
  const [bannerErrors, setBannerErrors] = useState({});

  // Mandatory contest announcement state
  const [pendingContestAnnouncements, setPendingContestAnnouncements] = useState([]);
  const [contestsChecked, setContestsChecked] = useState(false);
  const [contestAckChecks, setContestAckChecks] = useState({});
  const [contestAckSubmitting, setContestAckSubmitting] = useState({});
  const [contestChimeMuted, setContestChimeMuted] = useState(false);
  const [contestDescExpanded, setContestDescExpanded] = useState(false);
  const [contestZoomImage, setContestZoomImage] = useState(null);

  // 30-second Web Audio API launch alert chime while mandatory contest modal is open
  useEffect(() => {
    const hasPending = pendingContestAnnouncements.length > 0;
    if (!hasPending || contestChimeMuted) return;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    let audioCtx = null;
    let intervalId = null;
    let stopTimeoutId = null;
    let started = false;
    let disposed = false;

    const playChime = () => {
      if (!audioCtx || audioCtx.state !== 'running' || disposed) return;
      const now = audioCtx.currentTime;
      const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.13);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.13);
        gain.gain.exponentialRampToValueAtTime(0.075, now + idx * 0.13 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.13 + 0.42);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.13);
        osc.stop(now + idx * 0.13 + 0.45);
      });
    };

    const cleanupAudio = () => {
      disposed = true;
      if (intervalId) clearInterval(intervalId);
      if (stopTimeoutId) clearTimeout(stopTimeoutId);
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
    };

    const startSchedule = () => {
      if (started || disposed) return;
      started = true;
      playChime();
      intervalId = setInterval(playChime, 2500);
      stopTimeoutId = setTimeout(() => {
        cleanupAudio();
        setContestChimeMuted(true);
      }, 30000);
    };

    const handleFirstGesture = () => {
      if (!audioCtx || disposed) return;
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().then(startSchedule).catch(() => {});
      } else {
        startSchedule();
      }
    };

    try {
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'running') {
        startSchedule();
      } else {
        window.addEventListener('pointerdown', handleFirstGesture, { once: true });
        window.addEventListener('keydown', handleFirstGesture, { once: true });
      }
    } catch {
      return undefined;
    }

    return cleanupAudio;
  }, [pendingContestAnnouncements.length, contestChimeMuted]);

  // Fetch real, unacknowledged contest announcements
  useEffect(() => {
    let isMounted = true;

    const fetchPendingContestAnnouncements = async () => {
      try {
        const response = await api.get('/contests/announcements/pending', {
          skipLoader: true
        });

        if (isMounted && response.data?.success) {
          const announcements = response.data.data;
          setPendingContestAnnouncements(
            Array.isArray(announcements) ? announcements : []
          );
        }
      } catch (err) {
        console.error('Failed to fetch contest announcements:', err);
      } finally {
        if (isMounted) setContestsChecked(true);
      }
    };

    fetchPendingContestAnnouncements();

    return () => {
      isMounted = false;
    };
  }, []);

  // Birthday popup: on the birthday in India, once a day, and only when no mandatory contest is open
  const [birthdayClosed, setBirthdayClosed] = useState(false);
  const birthdayPopup = `popup:${employee?.id}`;
  const showBirthdayCelebration = contestsChecked && pendingContestAnnouncements.length === 0 && !birthdayClosed
    && birthdayThisMonth(employee?.date_of_birth) === 0 && !isClosed(birthdayPopup, todayInIndia());
  const closeBirthdayCelebration = () => {
    markClosed(birthdayPopup, todayInIndia());
    setBirthdayClosed(true);
  };

  // Submit both mandatory confirmations
  const submitContestAcknowledgement = async (contestId) => {
    const checks = contestAckChecks[contestId];

    if (!checks?.viewed || !checks?.terms) return;

    setContestAckSubmitting(prev => ({
      ...prev,
      [contestId]: true
    }));

    try {
      const response = await api.post(
        `/contests/${contestId}/acknowledgement`,
        {
          viewed_confirmed: true,
          terms_accepted: true
        },
        { skipLoader: true }
      );

      if (response.data?.success) {
        setPendingContestAnnouncements(prev =>
          prev.filter(contest => contest.id !== contestId)
        );

        setContestAckChecks(prev => {
          const updated = { ...prev };
          delete updated[contestId];
          return updated;
        });
      } else {
        alert(response.data?.message || 'Unable to save acknowledgement.');
      }
    } catch (err) {
      // The contest ended or was removed while the announcement was open: there is nothing left
      // to confirm, so do not keep the employee locked behind it.
      if ([400, 404].includes(err.response?.status)) {
        setPendingContestAnnouncements(prev => prev.filter(contest => contest.id !== contestId));
      }
      alert(
        err.response?.data?.message ||
        'Unable to save acknowledgement. Please try again.'
      );
    } finally {
      setContestAckSubmitting(prev => ({
        ...prev,
        [contestId]: false
      }));
    }
  };

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const now = new Date();
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    setCurrentDate(now.toLocaleDateString('en-IN', options));
  }, []);

  // Client-side cache helpers
  const CACHE_PREFIX = 'employee_dashboard_cache_';
  const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  const getCache = (key) => {
    try {
      const cached = localStorage.getItem(`${CACHE_PREFIX}${key}`);
      if (!cached) return null;
      const { data, timestamp } = JSON.parse(cached);
      if (Date.now() - timestamp > CACHE_TTL) {
        localStorage.removeItem(`${CACHE_PREFIX}${key}`);
        return null;
      }
      return data;
    } catch (err) {
      return null;
    }
  };

  const setCache = (key, data) => {
    try {
      localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify({
        data,
        timestamp: Date.now()
      }));
    } catch (err) {
      console.warn('Failed to set cache:', err);
    }
  };

  const clearCache = () => {
    try {
      Object.keys(localStorage).forEach(key => {
        if (key.startsWith(CACHE_PREFIX)) {
          localStorage.removeItem(key);
        }
      });
    } catch (err) {
      console.warn('Failed to clear cache:', err);
    }
  };

  const fetchApplications = async () => {
    setApplicationsLoading(true);
    setApplicationsError(false);
    try {
      const appsRes = await api.get('/applications', {
        params: { limit: 5 },
        skipLoader: true
      });
      if (!appsRes.data?.success) {
        console.error('Employee dashboard applications response was unsuccessful');
        setApplicationsError(true);
        return;
      }

      const rawApps = appsRes.data;
      const appsData = Array.isArray(rawApps.data)
        ? rawApps.data
        : (Array.isArray(rawApps) ? rawApps : []);
      const totalCount = rawApps.pagination?.total !== undefined
        ? rawApps.pagination.total
        : (rawApps.total !== undefined ? rawApps.total : appsData.length);

      setRecentApplications(appsData.slice(0, 5));
      setTotalApplicationsCount(totalCount);
      setCache('applications', { items: appsData, total: totalCount });
    } catch (err) {
      const statusCode = err?.response?.status;
      console.error(`Employee dashboard applications fetch error: ${statusCode ? `HTTP ${statusCode}` : 'network error'}`);
      setApplicationsError(true);
    } finally {
      setApplicationsLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    let isCurrentRequest = true;

    const fetchMonthlyPerformance = async () => {
      setMonthlyPerformanceLoading(true);
      setMonthlyPerformanceError(false);
      // Keep the bank list so the bank pills and dropdown stay in place while loading
      setPerformanceData((previous) => ({ ...EMPTY_PERFORMANCE, banks: previous.banks }));

      if (performanceRange === 'month' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(performanceMonth)) {
        setMonthlyPerformanceError(true);
        setMonthlyPerformanceLoading(false);
        return;
      }

      try {
        // One server-side summary: bank dump decision first, IST day bounds. Approved applications count on their approval day, others on their creation day.
        const params = performanceRange === 'today' ? { range: 'today' } : { range: 'month', month: performanceMonth };
        if (performanceBankId) params.bank_id = performanceBankId;
        const response = await api.get('/applications/my-performance', {
          params,
          signal: controller.signal,
          skipLoader: true
        });
        const payload = response.data;
        if (!payload?.success || !payload.data || !Number.isFinite(Number(payload.data.total))) {
          throw new Error('Performance response is missing its totals.');
        }

        if (isCurrentRequest) {
          setPerformanceData({ ...EMPTY_PERFORMANCE, ...payload.data });
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error('Employee monthly performance fetch error:', error?.response?.status ? `HTTP ${error.response.status}` : error.message);
          if (isCurrentRequest) setMonthlyPerformanceError(true);
        }
      } finally {
        if (isCurrentRequest) setMonthlyPerformanceLoading(false);
      }
    };

    void fetchMonthlyPerformance();
    return () => {
      isCurrentRequest = false;
      controller.abort();
    };
  }, [performanceMonth, performanceRange, performanceRetry, performanceBankId]);

  // Bring the selected bank pill into view (sideways only), e.g. after choosing it in the dropdown
  useEffect(() => {
    const strip = bankPillsRef.current;
    const pill = strip?.querySelector('[aria-pressed="true"]');
    if (!pill) return;
    const stripBox = strip.getBoundingClientRect();
    const pillBox = pill.getBoundingClientRect();
    if (pillBox.left < stripBox.left || pillBox.right > stripBox.right) {
      strip.scrollBy({ left: pillBox.left - stripBox.left - (stripBox.width - pillBox.width) / 2, behavior: 'smooth' });
    }
  }, [performanceBankId]);

  const fetchDashboardData = async (forceRefresh = false) => {
    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        navigate('/employee/login');
        return;
      }

      // Try client-side cache first (unless force refresh)
      if (!forceRefresh) {
        const cachedProfile = getCache('profile');
        const cachedAttendance = getCache('attendance');
        const cachedApps = getCache('applications');
        const cachedVer = getCache('verification');
        const cachedBanners = getCache('banners');

        if (cachedProfile && cachedAttendance && cachedApps && cachedVer && cachedBanners) {
          console.log('[Client Cache] Using cached dashboard data');
          const emp = cachedProfile.employee || cachedProfile.data?.employee || cachedProfile;
          setEmployee(emp);
          setAttendanceToday(cachedAttendance);
          const appsList = Array.isArray(cachedApps)
            ? cachedApps
            : (Array.isArray(cachedApps?.items)
                ? cachedApps.items
                : Object.keys(cachedApps || {}).filter(k => !isNaN(k)).map(k => cachedApps[k]));
          setRecentApplications(appsList.slice(0, 5));
          setTotalApplicationsCount(cachedApps?.total ?? (cachedApps?.length !== undefined ? cachedApps.length : appsList.length));
          setApplicationsLoading(false);
          setApplicationsError(false);
          setVerState(cachedVer);
          setApiBanners(cachedBanners);
          setLoading(false);
          return;
        }
      }

      void fetchApplications();
      const [profileRes, attendanceRes, verRes, bannersRes] = await Promise.allSettled([
        api.get('/employee/profile'),
        api.get('/attendance/today'),
        api.get('/employee/verification-status'),
        api.get('/banners', { params: { page: 'offer' } })
      ]);

      if (profileRes.status === 'fulfilled' && profileRes.value?.data?.success) {
        const profileData = profileRes.value.data;
        const emp = profileData.employee || profileData.data?.employee || profileData;
        setEmployee(emp);
        setCache('profile', profileData);
      }

      if (attendanceRes.status === 'fulfilled' && attendanceRes.value?.data?.data) {
        const attendanceData = attendanceRes.value.data.data;
        setAttendanceToday(attendanceData);
        setCache('attendance', attendanceData);
      }

      if (verRes.status === 'fulfilled' && verRes.value?.data?.success) {
        const verData = verRes.value.data.data;
        setVerState(verData);
        setCache('verification', verData);
      }

      if (bannersRes.status === 'fulfilled' && bannersRes.value?.data?.data) {
        const banners = bannersRes.value.data.data;
        if (Array.isArray(banners) && banners.length > 0) {
          setApiBanners(banners);
          setCache('banners', banners);
        }
      }
    } catch (err) {
      console.error('Employee Dashboard fetch error:', err);
      if (err.response?.status === 401) {
        navigate('/employee/login');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  // Clear cache when user logs out or switches (optional)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        // Refresh data when tab becomes visible (optional - comment out if not needed)
        // fetchDashboardData(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Force refresh function
  const forceRefresh = () => {
    clearCache();
    fetchDashboardData(true);
  };

  // Built-in Default Offer Banners
  const defaultOfferBanners = [
    { 
      title: 'GharKaPaisa Mega Offers & Rewards', 
      subtitle: 'Earn top incentives on pre-approved credit cards & instant loans', 
      image_url: 'offerbanner.png', 
      click_url: '/employee/credit-cards' 
    },
    { 
      title: 'Lifetime Free Credit Cards', 
      subtitle: 'Zero annual charges with instant pre-approvals across 15+ top banks', 
      image_url: 'lifetimefree card.png', 
      click_url: '/employee/credit-cards' 
    },
    { 
      title: 'Instant Personal & Business Loans', 
      subtitle: 'Fast disbursement with competitive interest rates & minimal paperwork', 
      image_url: 'loan.png', 
      click_url: '/employee/loans/personal-loan' 
    },
    { 
      title: 'Smart EMI on Credit Card', 
      subtitle: 'Convert high-ticket client purchases into easy, flexible monthly EMIs', 
      image_url: 'smart emi.png', 
      click_url: '/employee/smart-emi' 
    },
    { 
      title: 'HDFC Bank Pixel Credit Card', 
      subtitle: '100% digital issuance with customizable cashback rewards', 
      image_url: 'hdfc pixel card.png', 
      click_url: '/employee/credit-cards' 
    },
    { 
      title: 'Comprehensive Insurance Plans', 
      subtitle: 'Protect family health & life with India’s leading insurance providers', 
      image_url: 'insurance.png', 
      click_url: '/employee/insurance' 
    }
  ];

  const activeBanners = apiBanners.length > 0 ? apiBanners : defaultOfferBanners;

  const bannerSlides = activeBanners.map(b => ({
    title: b.title,
    subtitle: b.subtitle,
    bgImage: resolveBannerImage(b.image_url || b.image),
    click_url: b.click_url || '/employee/credit-cards'
  }));

  // Initialize loading state for banners
  useEffect(() => {
    const initialLoading = {};
    bannerSlides.forEach((_, idx) => {
      initialLoading[idx] = true;
    });
    setBannerLoading(initialLoading);
  }, [bannerSlides.length]);

  // Auto-rotate offer banners
  useEffect(() => {
    if (isPaused || bannerSlides.length <= 1) return;
    const interval = setInterval(() => {
      setBannerIndex((prev) => (prev + 1) % bannerSlides.length);
    }, 4500);
    return () => clearInterval(interval);
  }, [isPaused, bannerSlides.length]);

  const handleNextBanner = (e) => {
    e.stopPropagation();
    setBannerIndex((prev) => (prev + 1) % bannerSlides.length);
  };

  const handlePrevBanner = (e) => {
    e.stopPropagation();
    setBannerIndex((prev) => (prev - 1 + bannerSlides.length) % bannerSlides.length);
  };

  const handleBannerClick = (slide) => {
    const target = slide.click_url || '/employee/credit-cards';
    if (target.startsWith('http://') || target.startsWith('https://')) {
      window.open(target, '_blank');
    } else {
      navigate(target);
    }
  };

  const handleBannerImageLoad = (idx) => {
    setBannerLoading(prev => ({ ...prev, [idx]: false }));
    setBannerErrors(prev => ({ ...prev, [idx]: false }));
  };

  const handleBannerImageError = (idx) => {
    setBannerLoading(prev => ({ ...prev, [idx]: false }));
    setBannerErrors(prev => ({ ...prev, [idx]: true }));
  };

  if (loading) {
    return (
      <div style={{ 
        display: 'flex', 
        justifyContent: 'center', 
        alignItems: 'center', 
        minHeight: '80vh', 
        background: C.bg 
      }}>
        <LoadingLogo size={110} />
      </div>
    );
  }

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  // Determine attendance status
  const isPunchedIn = Boolean(attendanceToday?.check_in_time);
  const isPunchedOut = Boolean(attendanceToday?.check_out_time);
  const checkInTime = attendanceToday?.check_in_time ? attendanceToday.check_in_time.slice(0, 5) : null;
  const shouldRemindCheckout = Boolean(attendanceToday?.reminder?.should_remind);

  // Determine tasks status
  const missingItems = verState?.missing_items || [];
  const pendingTasksCount = Array.isArray(missingItems) ? missingItems.filter(i => i.status !== 'APPROVED' && i.status !== 'VERIFIED').length : 0;
  const isFullyVerified = verState?.overall_status === 'VERIFIED';

  // All groups are computed per application on the server, so Approved + Pending + Rejected = Total
  // and the Final Status table always matches the top cards.
  const isTodayPerformance = performanceRange === 'today';
  const monthlyPerformanceTotal = Number(performanceData.total) || 0;
  const monthlyStatusCounts = { ...EMPTY_PERFORMANCE.status, ...performanceData.status };
  const monthlyFinalCounts = { ...EMPTY_PERFORMANCE.final_status, ...performanceData.final_status };
  const monthlyKycCounts = { ...EMPTY_PERFORMANCE.kyc, ...performanceData.kyc };
  const monthlyIpaCounts = { ...EMPTY_PERFORMANCE.ipa, ...performanceData.ipa };
  const monthlyProductCounts = performanceData.products || {};
  const monthlyProcessCounts = performanceData.processes || {};
  const performancePeriodText = isTodayPerformance ? 'today' : 'this month';
  const performanceBanks = Array.isArray(performanceData.banks) ? performanceData.banks : [];
  const performanceBankWise = Array.isArray(performanceData.bank_wise) ? performanceData.bank_wise : [];
  // Keep the selected bank in the pills and dropdown even while loading or when this period has none of it.
  const performanceBankOptions = performanceBank && !performanceBanks.some((b) => b.id === performanceBank.id)
    ? [performanceBank, ...performanceBanks]
    : performanceBanks;
  // Shared by the pills, dropdown and Bank-wise table; an open card list stays open for the new bank
  const selectPerformanceBank = (bank) => {
    if ((bank?.id || null) !== performanceBankId) setBreakdownFilter(null);
    setPerformanceBank(bank && bank.id ? { id: bank.id, name: bank.name } : null);
  };

  // Breakdown of the selected bank; while loading it is chosen by bank name so the cards stay in place
  const breakdownBank = monthlyPerformanceError ? null : BANK_BREAKDOWNS.find((bank) => (monthlyPerformanceLoading
    ? bank.matches(performanceBank?.name || '')
    : performanceData[bank.field]));
  const breakdownRows = breakdownBank ? performanceData[breakdownBank.field] : null;
  const breakdownAccent = breakdownBank ? getBankStyle({ id: breakdownBank.tag, name: breakdownBank.name }).color : C.border;

  // Only one list is open at a time: from a KPI card or from a breakdown row
  const togglePerformanceKpi = (key) => {
    setBreakdownFilter(null);
    setPerformanceKpi(performanceKpi === key ? null : key);
  };
  const isBreakdownRowOpen = (section, key) => breakdownFilter?.section === section && breakdownFilter.key === key;
  const toggleBreakdownRow = (section, row) => {
    setPerformanceKpi(null);
    setBreakdownFilter(isBreakdownRowOpen(section.key, row.key) ? null : { section: section.key, key: row.key, label: `${section.title}: ${row.label}` });
  };

  // Month: one point per IST day. Today: one point per IST hour.
  const performanceChartData = isTodayPerformance
    ? (performanceData.hourly || []).map((point) => {
      const hour = String(point.hour).padStart(2, '0');
      return { count: point.count, tick: hour, tooltip: `${hour}:00 – ${hour}:59 IST` };
    })
    : (performanceData.daily || []).map((point) => {
      const [year, month, day] = String(point.date).split('-').map(Number);
      return {
        count: point.count,
        tick: String(day),
        tooltip: new Date(year, month - 1, day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
      };
    });

  const performancePercentage = (count) =>
    monthlyPerformanceTotal > 0 ? `${((count / monthlyPerformanceTotal) * 100).toFixed(1)}%` : '0.0%';

  const renderPerformanceApplications = (matches) => {
    if (monthlyPerformanceLoading || monthlyPerformanceError) return null;
    const rows = (performanceData.applications || []).filter(matches);
    return (
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px', marginBottom: '16px', maxHeight: '360px', overflow: 'auto' }}>
        {rows.length === 0 ? (
          <div style={{ padding: '18px', textAlign: 'center', color: C.textMid, fontSize: '13px' }}>
            No applications in this group for {performancePeriodText}{performanceBank ? ` at ${performanceBank.name}` : ''}.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
            <thead>
              <tr style={{ color: C.textMid, borderBottom: `1px solid ${C.border}` }}>
                {['App No', 'Customer', 'Bank', 'Product', 'Bank Live Status', 'Final Status', 'Date', 'View'].map((h) => <th key={h} scope="col" style={{ padding: '10px 12px' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} style={{ borderBottom: `1px solid ${C.border}`, color: C.text }}>
                  <td style={{ padding: '9px 12px', fontWeight: 700 }}>{a.app_number || '—'}</td>
                  <td style={{ padding: '9px 12px' }}>{a.customer_name || '—'}</td>
                  <td style={{ padding: '9px 12px' }}>{a.bank_name || '—'}</td>
                  <td style={{ padding: '9px 12px' }}>{a.product_name || '—'}</td>
                  <td style={{ padding: '9px 12px' }}>{a.bank_live_status || '—'}</td>
                  <td style={{ padding: '9px 12px', fontWeight: 700, color: { approved: '#059669', rejected: '#DC2626' }[a.final_bucket] || '#D97706' }}>{a.final_status || '—'}</td>
                  <td style={{ padding: '9px 12px' }}>
                    {a.created_at ? new Date(a.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—'}
                    {a.counted_on && a.created_at && a.counted_on !== new Date(a.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) && (
                      <span style={{ display: 'block', fontSize: '11px', color: '#059669' }}>Approved {a.counted_on.split('-').map(Number).reverse().join('/')}</span>
                    )}
                  </td>
                  <td style={{ padding: '6px 12px' }}>
                    <button
                      type="button"
                      onClick={() => setViewApplication(a)}
                      aria-label={`View application ${a.app_number || ''}`}
                      style={{ border: `1px solid ${C.primary}`, background: 'transparent', color: C.primary, borderRadius: '8px', padding: '4px 12px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {performanceData.applications_truncated && (
          <div style={{ padding: '8px 12px', color: C.textMid, fontSize: '11px' }}>Showing the latest 2,000 applications. The counts above include all of them.</div>
        )}
      </div>
    );
  };

  const renderBreakdownSection = (section) => (
    <div key={section.key} style={{
      background: C.card, border: `1px solid ${C.border}`, borderTop: `3px solid ${breakdownAccent}`,
      borderRadius: '14px', padding: '14px', minWidth: 0, boxShadow: '0 4px 14px rgba(16,24,40,0.04)'
    }}>
      <h3 style={{ color: C.text, fontSize: '13px', fontWeight: 800, letterSpacing: '0.02em', margin: '0 0 8px' }}>{section.title}</h3>
      <div style={{ maxHeight: '260px', overflowY: 'auto' }}>
        {!breakdownRows && <div style={{ color: C.textMid, fontSize: '12px', padding: '8px' }}>...</div>}
        {breakdownRows?.[section.key]?.length === 0 && (
          <div style={{ color: C.textMid, fontSize: '12px', padding: '8px' }}>No applications for {performancePeriodText}.</div>
        )}
        {(breakdownRows?.[section.key] || []).map((row) => {
          const open = isBreakdownRowOpen(section.key, row.key);
          return (
            <button
              key={row.key}
              type="button"
              aria-pressed={open}
              title={open ? 'Hide applications' : 'Show applications'}
              onClick={() => toggleBreakdownRow(section, row)}
              style={{
                display: 'flex', alignItems: 'center', gap: '8px', width: '100%', textAlign: 'left',
                border: 'none', borderRadius: '8px', padding: '8px', cursor: 'pointer', font: 'inherit', fontSize: '12px',
                background: open ? `${breakdownAccent}${isDark ? '55' : '14'}` : row.highlight ? (isDark ? 'rgba(217,119,6,0.22)' : '#FFFBEB') : 'transparent',
                color: row.highlight ? (isDark ? '#FCD34D' : '#B45309') : C.text
              }}
            >
              <span style={{ flex: 1, minWidth: 0, fontWeight: open ? 800 : 600, overflowWrap: 'anywhere' }}>{row.label}</span>
              <strong>{row.count}</strong>
              <span style={{ color: C.textMid, minWidth: '46px', textAlign: 'right' }}>{performancePercentage(row.count)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderPerformanceTable = (title, rows) => (
    <div style={{
      background: C.card,
      border: `1px solid ${C.border}`,
      borderRadius: '14px',
      padding: isMobile ? '14px' : '18px',
      minWidth: 0,
      boxShadow: '0 4px 14px rgba(16,24,40,0.04)'
    }}>
      <h3 style={{ color: C.text, fontSize: '15px', fontWeight: 800, margin: '0 0 10px' }}>{title}</h3>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
        <thead>
          <tr style={{ color: C.textMid, borderBottom: `1px solid ${C.border}` }}>
            <th scope="col" style={{ textAlign: 'left', fontWeight: 600, padding: '7px 4px' }}>Category</th>
            <th scope="col" style={{ textAlign: 'right', fontWeight: 600, padding: '7px 4px' }}>Count</th>
            <th scope="col" style={{ textAlign: 'right', fontWeight: 600, padding: '7px 4px' }}>%</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} style={{ borderBottom: `1px solid ${C.border}` }}>
              <th scope="row" style={{ color: C.text, textAlign: 'left', fontWeight: 600, padding: '9px 4px' }}>{row.label}</th>
              <td style={{ color: C.text, textAlign: 'right', padding: '9px 4px' }}>
                {monthlyPerformanceLoading ? '...' : monthlyPerformanceError ? '—' : row.count}
              </td>
              <td style={{ color: C.textMid, textAlign: 'right', padding: '9px 4px' }}>
                {monthlyPerformanceLoading || monthlyPerformanceError ? '—' : performancePercentage(row.count)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div style={{ 
      background: C.bg, 
      minHeight: '100%', 
      padding: isMobile ? '4px 0 24px' : '8px 0 32px',
      fontFamily: "'Inter', sans-serif", 
      color: C.text 
    }}>
      {showBirthdayCelebration && (
        <BirthdayCelebration name={employee?.full_name} onComplete={closeBirthdayCelebration} />
      )}
      <div style={{ maxWidth: '1400px', margin: '0 auto' }}>
        
        {/* Welcome Section */}
        <div style={{ 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: isMobile ? 'flex-start' : 'center',
          flexDirection: isMobile ? 'column' : 'row',
          gap: '16px',
          marginBottom: '24px' 
        }}>
          <div>
            <h1 style={{ 
              fontSize: isMobile ? '22px' : '28px', 
              fontWeight: 700, 
              margin: '0 0 6px 0',
              color: C.text 
            }}>
              {getGreeting()}, {employee?.full_name?.split(' ')[0] || 'Employee'}
            </h1>
            {/* Account Applications Count */}
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '10px',
              marginTop: '4px',
              flexWrap: 'wrap'
            }}>
              <div 
                onClick={() => navigate('/employee/applications')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: C.purpleLight || '#ECFDF5',
                  color: C.purple || '#047857',
                  border: `1px solid ${C.purple || '#047857'}30`,
                  padding: '4px 12px',
                  borderRadius: '16px',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  boxShadow: '0 2px 6px rgba(4, 120, 87, 0.08)'
                }}
                onMouseEnter={(e) => e.currentTarget.style.transform = 'translateY(-1px)'}
                onMouseLeave={(e) => e.currentTarget.style.transform = 'translateY(0)'}
              >
                <FaFileAlt size={13} />
                <span>Applications:</span>
                <span style={{
                  background: '#FFFFFF',
                  color: C.purple || '#047857',
                  padding: '1px 8px',
                  borderRadius: '10px',
                  fontWeight: 800,
                  fontSize: '12px',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.06)'
                }}>
                  {totalApplicationsCount !== null ? totalApplicationsCount : (applicationsLoading ? '...' : 0)}
                </span>
              </div>
              <span style={{ fontSize: '13px', color: C.textMid, fontWeight: 500 }}>
                Total submitted from your account
              </span>
            </div>
          </div>
          
          <div style={{ 
            display: 'flex', 
            alignItems: 'center', 
            gap: '12px',
            flexWrap: 'wrap'
          }}>
            {openCheckOutReview && (
              <button
                type="button"
                onClick={openCheckOutReview}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'linear-gradient(135deg, #008A60 0%, #065F46 100%)',
                  border: 'none',
                  padding: '8px 16px',
                  borderRadius: '10px',
                  fontSize: '13px',
                  fontWeight: 800,
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0, 138, 96, 0.25)',
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-1px)';
                  e.currentTarget.style.boxShadow = '0 4px 12px rgba(0, 138, 96, 0.35)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'none';
                  e.currentTarget.style.boxShadow = '0 2px 8px rgba(0, 138, 96, 0.25)';
                }}
              >
                <FaCalendarCheck />
                <span>Check-Out</span>
              </button>
            )}

            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '8px',
              color: C.textMid,
              fontSize: '13px',
              background: C.card,
              padding: '8px 14px',
              borderRadius: '10px',
              border: `1px solid ${C.border}`
            }}>
              <FaCalendarCheck color={C.primary} />
              <span>{currentDate}</span>
            </div>

            <button
              onClick={() => navigate('/employee/profile')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                background: C.card,
                border: `1px solid ${C.border}`,
                padding: '8px 14px',
                borderRadius: '10px',
                fontSize: '13px',
                fontWeight: 600,
                color: C.text,
                cursor: 'pointer',
                transition: 'all 0.2s ease'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = C.primary;
                e.currentTarget.style.color = C.primary;
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = C.border;
                e.currentTarget.style.color = C.text;
              }}
            >
              <FaUserCircle /> My Profile
            </button>
          </div>
        </div>

        <BirthdayMonthAlert employee={employee} />

        {/* Mandatory Contest Announcements */}
        {pendingContestAnnouncements.slice(0, 1).map(contest => {
          const checks = contestAckChecks[contest.id] || {};
          const submitting = contestAckSubmitting[contest.id];

          return (
            <div
              key={contest.id}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 99999,
                background: 'rgba(8, 18, 13, 0.01)',
                backdropFilter: 'blur(2px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '18px',
                overflowY: 'auto'
              }}
            >
              <div style={{
                width: '100%',
                maxWidth: '760px',
                maxHeight: '90vh',
                overflowY: 'auto',
                overflowX: 'hidden',
                background: isDark ? '#111C17' : '#FFFFFF',
                borderRadius: '22px',
                boxShadow: '0 30px 100px rgba(0,0,0,0.45)',
                border: `1px solid ${isDark ? '#28543A' : '#D1FAE5'}`
              }}>

              {/* TOP DARK HEADER (ABOVE POSTER) */}
              <div style={{
                background: 'linear-gradient(90deg, #0F172A, #022C22)',
                color: '#FFFFFF',
                padding: '16px 24px',
                borderRadius: '21px 21px 0 0'
              }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap',
                  marginBottom: '10px'
                }}>
                  <div style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '5px 12px',
                    borderRadius: '30px',
                    background: 'rgba(255,255,255,0.16)',
                    width: 'fit-content',
                    fontSize: '10px',
                    fontWeight: 900,
                    letterSpacing: '1.4px'
                  }}>
                    <FaExclamationCircle />
                    MANDATORY CONTEST ANNOUNCEMENT
                  </div>

                  <button
                    type="button"
                    onClick={() => setContestChimeMuted(prev => !prev)}
                    title={contestChimeMuted ? 'Sound Muted' : 'Mute / Stop Alert Sound'}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '5px 11px',
                      borderRadius: '20px',
                      border: '1px solid rgba(255,255,255,0.22)',
                      background: contestChimeMuted ? 'rgba(255,255,255,0.1)' : 'rgba(16,185,129,0.25)',
                      color: '#FFFFFF',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    {contestChimeMuted ? <FaVolumeMute /> : <FaVolumeUp />}
                    {contestChimeMuted ? 'Sound Muted' : 'Mute Sound'}
                  </button>
                </div>

                <div style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  letterSpacing: '2.5px',
                  color: '#BBF7D0',
                  marginBottom: '4px'
                }}>
                  THE MONTHLY CHALLENGE
                </div>

                <h1 style={{
                  margin: 0,
                  fontSize: 'clamp(22px, 4vw, 30px)',
                  lineHeight: 1.18,
                  fontWeight: 900,
                  letterSpacing: '-0.5px',
                  textTransform: 'uppercase'
                }}>
                  {contest.title}
                </h1>

                {contest.short_description && (
                  <p style={{
                    fontSize: '14px',
                    lineHeight: 1.5,
                    fontWeight: 500,
                    color: '#D1FAE5',
                    margin: '6px 0 0',
                    maxWidth: '640px'
                  }}>
                    {contest.short_description}
                  </p>
                )}
              </div>

              {/* PREMIUM LAYERED POSTER SHOWCASE BELOW HEADER */}
              {contest.image_url && (
                <div style={{
                  position: 'relative',
                  width: '100%',
                  background: '#0B1220',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '20px 18px',
                  boxSizing: 'border-box',
                  borderBottom: `1px solid ${isDark ? '#1E293B' : '#CBD5E1'}`
                }}>
                  <img
                    src={getImageUrl(contest.image_url)}
                    alt=""
                    aria-hidden="true"
                    onError={e => { e.currentTarget.style.display = 'none'; }}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      filter: 'blur(26px)',
                      transform: 'scale(1.15)',
                      opacity: 0.35,
                      pointerEvents: 'none'
                    }}
                  />
                  <div style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'rgba(8, 15, 28, 0.58)',
                    pointerEvents: 'none'
                  }} />

                  <div
                    onClick={() => setContestZoomImage({ url: getImageUrl(contest.image_url), title: contest.title })}
                    title="Click to view full size"
                    style={{
                      position: 'relative',
                      zIndex: 1,
                      cursor: 'zoom-in',
                      borderRadius: '14px',
                      overflow: 'hidden',
                      border: '1px solid rgba(251, 191, 36, 0.35)',
                      boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)',
                      background: 'rgba(15, 23, 42, 0.65)',
                      maxWidth: '100%'
                    }}
                  >
                    <img
                      src={getImageUrl(contest.image_url)}
                      alt={contest.title}
                      onError={e => {
                        e.currentTarget.style.display = 'none';
                      }}
                      style={{
                        width: '100%',
                        maxHeight: '380px',
                        objectFit: 'contain',
                        display: 'block'
                      }}
                    />
                    <div style={{
                      position: 'absolute',
                      bottom: '10px',
                      right: '10px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '5px 10px',
                      borderRadius: '20px',
                      background: 'rgba(15, 23, 42, 0.78)',
                      border: '1px solid rgba(255,255,255,0.2)',
                      color: '#F8FAFC',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      backdropFilter: 'blur(6px)'
                    }}>
                      <FaSearchPlus size={11} />
                      Click to view full size
                    </div>
                  </div>
                </div>
              )}


                {/* CONTEST CONTENT */}
                <div style={{ padding: '26px 30px 30px' }}>

                  <div style={{
                    fontSize: '11px',
                    fontWeight: 900,
                    color: '#16A34A',
                    letterSpacing: '1.5px',
                    marginBottom: '9px'
                  }}>
                    CONTEST OVERVIEW
                  </div>

                  {contest.description && (() => {
                    const descText = String(contest.description);
                    const isLongDesc = descText.length > 220 || descText.split('\n').length > 4;
                    const collapsed = isLongDesc && !contestDescExpanded;
                    return (
                      <div style={{ marginBottom: '22px' }}>
                        <div style={{ position: 'relative' }}>
                          <div style={{
                            fontSize: '14px',
                            lineHeight: 1.75,
                            color: isDark ? '#D1D5DB' : '#475569',
                            whiteSpace: 'pre-wrap',
                            ...(collapsed ? {
                              maxHeight: '110px',
                              overflow: 'hidden',
                              display: '-webkit-box',
                              WebkitLineClamp: 5,
                              WebkitBoxOrient: 'vertical'
                            } : {})
                          }}>
                            {descText}
                          </div>
                          {collapsed && (
                            <div style={{
                              position: 'absolute',
                              bottom: 0,
                              left: 0,
                              right: 0,
                              height: '32px',
                              background: `linear-gradient(to bottom, transparent, ${isDark ? '#111C17' : '#FFFFFF'})`,
                              pointerEvents: 'none'
                            }} />
                          )}
                        </div>
                        {isLongDesc && (
                          <button
                            type="button"
                            onClick={() => setContestDescExpanded(prev => !prev)}
                            style={{
                              marginTop: '8px',
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              color: '#16A34A',
                              fontSize: '12.5px',
                              fontWeight: 800,
                              cursor: 'pointer'
                            }}
                          >
                            {contestDescExpanded ? 'View Less ▲' : 'View More ▼'}
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* CONTEST PERIOD */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    padding: '17px',
                    borderRadius: '13px',
                    background: isDark ? '#192B21' : '#F0FDF4',
                    border: `1px solid ${isDark ? '#28543A' : '#BBF7D0'}`,
                    marginBottom: '23px'
                  }}>
                    <div style={{
                      width: '43px',
                      height: '43px',
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: '11px',
                      background: '#DCFCE7',
                      color: '#15803D',
                      fontSize: '21px'
                    }}>
                      📅
                    </div>

                    <div>
                      <div style={{
                        fontSize: '10px',
                        color: isDark ? '#86EFAC' : '#15803D',
                        fontWeight: 900,
                        letterSpacing: '1px',
                        marginBottom: '5px'
                      }}>
                        CONTEST PERIOD
                      </div>

                      <div style={{
                        fontSize: '14px',
                        fontWeight: 800,
                        color: isDark ? '#F1F5F9' : '#14532D'
                      }}>
                        {contest.start_date
                          ? new Date(contest.start_date).toLocaleDateString('en-IN')
                          : '—'}
                        {' – '}
                        {contest.end_date
                          ? formatContestEnd(contest.end_date)
                          : '—'}
                      </div>
                    </div>
                  </div>

                  {/* PARTICIPATION CONFIRMATION */}
                  <div style={{
                    borderTop: `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                    paddingTop: '21px'
                  }}>
                    <h3 style={{
                      margin: '0 0 6px',
                      fontSize: '16px',
                      fontWeight: 900,
                      color: isDark ? '#F8FAFC' : '#0F172A'
                    }}>
                      Your Participation Confirmation
                    </h3>

                    <p style={{
                      margin: '0 0 17px',
                      fontSize: '12px',
                      color: isDark ? '#94A3B8' : '#64748B'
                    }}>
                      Please review the announcement and confirm both statements to continue.
                    </p>

                    {[
                      {
                        key: 'viewed',
                        text: 'I confirm that I have read and reviewed the contest details and rules.'
                      },
                      {
                        key: 'terms',
                        text: 'I agree to the contest terms and confirm my willingness to participate.'
                      }
                    ].map(option => (
                      <label
                        key={option.key}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '12px',
                          padding: '14px',
                          marginBottom: '10px',
                          borderRadius: '11px',
                          border: `1px solid ${
                            checks[option.key]
                              ? '#16A34A'
                              : isDark ? '#334155' : '#E2E8F0'
                          }`,
                          background: checks[option.key]
                            ? isDark ? '#173322' : '#F0FDF4'
                            : isDark ? '#17221C' : '#FFFFFF',
                          cursor: 'pointer'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={!!checks[option.key]}
                          onChange={e => setContestAckChecks(prev => ({
                            ...prev,
                            [contest.id]: {
                              ...prev[contest.id],
                              [option.key]: e.target.checked
                            }
                          }))}
                          style={{
                            width: '18px',
                            height: '18px',
                            margin: '1px 0 0',
                            accentColor: '#16A34A',
                            flexShrink: 0
                          }}
                        />

                        <span style={{
                          fontSize: '13px',
                          lineHeight: 1.6,
                          fontWeight: 600,
                          color: isDark ? '#E2E8F0' : '#334155'
                        }}>
                          {option.text}
                        </span>
                      </label>
                    ))}

                    {/* PARTICIPATE BUTTON */}
                    <button
                      type="button"
                      disabled={!checks.viewed || !checks.terms || submitting}
                      onClick={() => submitContestAcknowledgement(contest.id)}
                      style={{
                        width: '100%',
                        padding: '16px',
                        marginTop: '10px',
                        border: 'none',
                        borderRadius: '11px',
                        background: (!checks.viewed || !checks.terms || submitting)
                          ? '#94A3B8'
                          : 'linear-gradient(100deg, #15803D, #16A34A)',
                        color: '#FFFFFF',
                        fontSize: '14px',
                        fontWeight: 900,
                        letterSpacing: '0.5px',
                        cursor: (!checks.viewed || !checks.terms || submitting)
                          ? 'not-allowed'
                          : 'pointer',
                        boxShadow: (!checks.viewed || !checks.terms || submitting)
                          ? 'none'
                          : '0 7px 18px rgba(22,163,74,0.25)'
                      }}
                    >
                      {submitting
                        ? 'Submitting Confirmation...'
                        : '✓  CONFIRM & PARTICIPATE'}
                    </button>

                    <div style={{
                      textAlign: 'center',
                      fontSize: '10px',
                      color: isDark ? '#94A3B8' : '#94A3B8',
                      marginTop: '13px'
                    }}>
                      Both confirmations are mandatory to access your dashboard.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}

        {/* Contest Poster Full-Size Lightbox */}
        {contestZoomImage && (
          <div
            onClick={() => setContestZoomImage(null)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 100001,
              background: 'rgba(2, 6, 23, 0.92)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px',
              cursor: 'zoom-out'
            }}
          >
            <button
              type="button"
              onClick={() => setContestZoomImage(null)}
              aria-label="Close full size poster"
              style={{
                position: 'absolute',
                top: '18px',
                right: '18px',
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.25)',
                background: 'rgba(15, 23, 42, 0.85)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer'
              }}
            >
              <FaTimes size={16} />
            </button>
            <img
              src={contestZoomImage.url}
              alt={contestZoomImage.title || 'Contest Poster'}
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '94vw',
                maxHeight: '90vh',
                objectFit: 'contain',
                borderRadius: '14px',
                border: '1px solid rgba(251, 191, 36, 0.35)',
                boxShadow: '0 25px 70px rgba(0, 0, 0, 0.75)',
                cursor: 'default'
              }}
            />
          </div>
        )}

        {/* Working Hours End Attendance Reminder Alert */}
        {shouldRemindCheckout && (
          <div style={{
            background: '#FFFBEB',
            border: '1px solid #FDE68A',
            borderRadius: '16px',
            padding: '16px 20px',
            marginBottom: '24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '14px',
            boxShadow: '0 4px 14px rgba(217, 119, 6, 0.08)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flex: '1 1 300px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: '#FEF3C7',
                color: '#D97706',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0
              }}>
                <FaExclamationTriangle />
              </div>
              <div>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#92400E', marginBottom: '2px' }}>
                  Working Hours Ended
                </div>
                <div style={{ fontSize: '13px', color: '#78350F' }}>
                  Your assigned working hours have ended. Please complete your attendance checkout.
                </div>
              </div>
            </div>

            <button
              onClick={() => navigate('/employee/attendance')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                background: '#D97706',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: '10px 18px',
                fontSize: '13.5px',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(217, 119, 6, 0.25)',
                transition: 'all 0.2s ease',
                flexShrink: 0
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = '#B45309'}
              onMouseLeave={(e) => e.currentTarget.style.background = '#D97706'}
            >
              <FaSignOutAlt /> End Attendance
            </button>
          </div>
        )}

        {/* Top 3 Summary Cards - Connected & Interactive */}
        <div style={{ 
          display: 'grid', 
          gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)',
          gap: '16px',
          marginBottom: '24px' 
        }}>
          {/* Attendance Card */}
          <div 
            onClick={() => navigate('/employee/attendance')}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: '16px',
              padding: '18px 20px',
              boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              transition: 'all 0.25s ease',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-3px)';
              e.currentTarget.style.borderColor = C.green;
              e.currentTarget.style.boxShadow = '0 8px 22px rgba(0, 138, 96, 0.12)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.borderColor = C.border;
              e.currentTarget.style.boxShadow = '0 4px 14px rgba(16, 24, 40, 0.04)';
            }}
          >
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: '14px',
              background: C.greenLight,
              color: C.green,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
              flexShrink: 0
            }}>
              <FaCalendarCheck />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <span style={{ fontSize: '15px', fontWeight: 700, color: C.text }}>
                  Attendance
                </span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: isPunchedOut ? '#D1FAE5' : isPunchedIn ? (shouldRemindCheckout ? '#FEE2E2' : '#d1fae5') : '#FEF3C7',
                  color: isPunchedOut ? '#065F46' : isPunchedIn ? (shouldRemindCheckout ? '#DC2626' : '#047857') : '#92400E'
                }}>
                  {isPunchedOut ? 'Completed' : isPunchedIn ? (shouldRemindCheckout ? 'Checkout Needed' : 'Working') : 'Not Marked'}
                </span>
              </div>
              <div style={{ fontSize: '13px', color: C.textMid, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {isPunchedOut 
                  ? 'Attendance completed for today' 
                  : isPunchedIn 
                    ? (shouldRemindCheckout ? 'Shift ended — Please complete checkout' : `Checked in at ${checkInTime || 'Today'}`)
                    : 'Mark your daily attendance'}
              </div>
            </div>
            <FaArrowRight style={{ color: C.green, fontSize: '16px', flexShrink: 0 }} />
          </div>

          {/* Applications Card */}
          <div 
            onClick={() => navigate('/employee/applications')}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: '16px',
              padding: '18px 20px',
              boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              transition: 'all 0.25s ease',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-3px)';
              e.currentTarget.style.borderColor = C.purple;
              e.currentTarget.style.boxShadow = '0 8px 22px rgba(5, 150, 105, 0.12)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.borderColor = C.border;
              e.currentTarget.style.boxShadow = '0 4px 14px rgba(16, 24, 40, 0.04)';
            }}
          >
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: '14px',
              background: C.purpleLight,
              color: C.purple,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
              flexShrink: 0
            }}>
              <FaFileAlt />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <span style={{ fontSize: '15px', fontWeight: 700, color: C.text }}>
                  Applications
                </span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: C.purpleLight,
                  color: C.purple
                }}>
                  {totalApplicationsCount !== null ? `${totalApplicationsCount} Applications` : (applicationsLoading ? 'Loading...' : '0 Applications')}
                </span>
              </div>
              <div style={{ fontSize: '13px', color: C.textMid, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {totalApplicationsCount !== null 
                  ? `${totalApplicationsCount} total application${totalApplicationsCount === 1 ? '' : 's'} on this account`
                  : 'Track and submit client applications'}
              </div>
            </div>
            <FaArrowRight style={{ color: C.purple, fontSize: '16px', flexShrink: 0 }} />
          </div>

          {/* Tasks & Verification Card */}
          <div 
            onClick={() => navigate('/employee/verification')}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: '16px',
              padding: '18px 20px',
              boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              transition: 'all 0.25s ease',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-3px)';
              e.currentTarget.style.borderColor = C.gold;
              e.currentTarget.style.boxShadow = '0 8px 22px rgba(245, 158, 11, 0.12)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.borderColor = C.border;
              e.currentTarget.style.boxShadow = '0 4px 14px rgba(16, 24, 40, 0.04)';
            }}
          >
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: '14px',
              background: C.goldLight,
              color: C.gold,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
              flexShrink: 0
            }}>
              <FaTasks />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <span style={{ fontSize: '15px', fontWeight: 700, color: C.text }}>
                  Tasks
                </span>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: pendingTasksCount > 0 ? '#FEF3C7' : '#D1FAE5',
                  color: pendingTasksCount > 0 ? '#92400E' : '#065F46'
                }}>
                  {pendingTasksCount > 0 ? `${pendingTasksCount} Action Reqd` : 'Completed'}
                </span>
              </div>
              <div style={{ fontSize: '13px', color: C.textMid, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {pendingTasksCount > 0 ? 'KYC / Video verification pending' : 'All compliance tasks completed'}
              </div>
            </div>
            <FaArrowRight style={{ color: C.gold, fontSize: '16px', flexShrink: 0 }} />
          </div>

          {/* Leave Management Card */}
          <div
            onClick={() => navigate('/employee/leave-applications')}
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: '16px',
              padding: '18px 20px',
              boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              transition: 'all 0.25s ease',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-3px)';
              e.currentTarget.style.borderColor = C.green;
              e.currentTarget.style.boxShadow =
                '0 8px 22px rgba(0, 138, 96, 0.12)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)';
              e.currentTarget.style.borderColor = C.border;
              e.currentTarget.style.boxShadow =
                '0 4px 14px rgba(16, 24, 40, 0.04)';
            }}
          >
            <div style={{
              width: '54px',
              height: '54px',
              borderRadius: '14px',
              background: C.greenLight,
              color: C.green,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
              flexShrink: 0
            }}>
              <FaCalendarCheck />
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '4px'
              }}>
                <span style={{
                  fontSize: '15px',
                  fontWeight: 700,
                  color: C.text
                }}>
                  Leave Management
                </span>

                <span style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: C.greenLight,
                  color: C.green
                }}>
                  Apply
                </span>
              </div>

              <div style={{
                fontSize: '13px',
                color: C.textMid,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}>
                Submit and track leave applications
              </div>
            </div>

            <FaArrowRight style={{
              color: C.green,
              fontSize: '16px',
              flexShrink: 0
            }} />
          </div>
        </div>

        <MyTargetsThisMonth />

        <TopPerformers endpoint="/employee/top-performers" />

        {/* Monthly Performance & Recharts Trend */}
        <div style={{ marginBottom: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, color: C.text, margin: '0 0 4px' }}>Monthly Performance</h2>
              <p style={{ fontSize: '13px', color: C.textMid, margin: 0 }}>
                {isTodayPerformance ? 'Applications created today (IST)' : 'Applications created during the selected month (IST)'}
                {performanceBank ? ` · ${performanceBank.name}` : ''}
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div role="group" aria-label="Performance period" style={{ display: 'inline-flex', border: `1px solid ${C.border}`, borderRadius: '9px', overflow: 'hidden' }}>
                {[{ key: 'today', label: 'Today' }, { key: 'month', label: 'Month' }].map((option) => {
                  const active = performanceRange === option.key;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        if (active) return;
                        setPerformanceKpi(null);
                        setBreakdownFilter(null);
                        setPerformanceRange(option.key);
                      }}
                      style={{
                        border: 'none',
                        background: active ? C.primary : C.card,
                        color: active ? '#fff' : C.textMid,
                        padding: '8px 14px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: active ? 'default' : 'pointer'
                      }}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {!isTodayPerformance && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: C.textMid, fontSize: '12px', fontWeight: 600 }}>
                  Month
                  <input
                    type="month"
                    value={performanceMonth}
                    aria-label="Select month for performance"
                    onChange={(event) => { setPerformanceKpi(null); setBreakdownFilter(null); setPerformanceMonth(event.target.value); }}
                    style={{
                      border: `1px solid ${C.border}`,
                      background: C.card,
                      color: C.text,
                      borderRadius: '9px',
                      padding: '8px 10px',
                      font: 'inherit',
                      colorScheme: isDark ? 'dark' : 'light'
                    }}
                  />
                </label>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: C.textMid, fontSize: '12px', fontWeight: 600 }}>
                Bank
                <select
                  value={performanceBankId || ''}
                  aria-label="Filter performance by bank"
                  onChange={(event) => {
                    const id = event.target.value;
                    selectPerformanceBank(id ? performanceBankOptions.find((b) => b.id === id) : null);
                  }}
                  style={{
                    border: `1px solid ${C.border}`,
                    background: C.card,
                    color: C.text,
                    borderRadius: '9px',
                    padding: '8px 10px',
                    font: 'inherit',
                    maxWidth: '200px',
                    colorScheme: isDark ? 'dark' : 'light'
                  }}
                >
                  <option value="">All Banks</option>
                  {performanceBankOptions.map((bank) => (
                    <option key={bank.id} value={bank.id}>{bank.name}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div
            ref={bankPillsRef}
            role="group"
            aria-label="Filter performance by bank"
            style={{ display: 'flex', gap: '8px', overflowX: 'auto', padding: '4px 4px 8px', marginBottom: '12px', scrollbarWidth: 'thin' }}
          >
            {[{ id: null, name: 'All Banks' }, ...performanceBankOptions].map((bank) => {
              const active = bank.id === performanceBankId;
              const { color, darkText, dot = color } = getBankStyle(bank);
              return (
                <button
                  key={bank.id || 'all'}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectPerformanceBank(bank)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    flexShrink: 0,
                    whiteSpace: 'nowrap',
                    border: `1px solid ${active ? color : `${isDark ? darkText : color}55`}`,
                    background: active ? color : `${isDark ? darkText : color}14`,
                    color: active ? '#fff' : isDark ? darkText : color,
                    boxShadow: active ? `0 3px 10px ${color}55` : 'none',
                    borderRadius: '999px',
                    padding: '7px 14px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: active ? '#fff' : isDark ? darkText : dot }} />
                  {bank.name}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(150px, 1fr))', gap: '10px', overflowX: 'auto', paddingBottom: '4px', marginBottom: '16px' }}>
            {[
              { key: 'all', title: 'Total Applications', value: monthlyPerformanceTotal, description: isTodayPerformance ? 'Created or approved today' : 'For selected month', color: '#059669', background: '#ECFDF5', icon: FaFileAlt },
              { key: 'approved', title: 'Approved', value: monthlyStatusCounts.approved, description: 'Applications approved', color: '#059669', background: '#ECFDF5', icon: FaCheckCircle },
              { key: 'pending', title: 'Pending', value: monthlyStatusCounts.pending, description: 'Applications in progress', color: '#D97706', background: '#FFFBEB', icon: FaClock },
              { key: 'rejected', title: 'Rejected', value: monthlyStatusCounts.rejected, description: 'Applications rejected', color: '#DC2626', background: '#FEF2F2', icon: FaExclamationCircle }
            ].map((item) => {
              const Icon = item.icon;
              const value = monthlyPerformanceLoading ? '...' : monthlyPerformanceError ? '?' : item.value;
              return (
                <div key={item.title} {...kpiCardProps(performanceKpi === item.key, () => togglePerformanceKpi(item.key))} style={{
                  ...kpiCardStyle(performanceKpi === item.key, item.color), outlineOffset: '-2px',
                  display: 'flex', alignItems: 'center', gap: '10px',
                  background: C.card, border: `1px solid ${C.border}`,
                  borderRadius: '14px', padding: isMobile ? '12px' : '15px',
                  minWidth: 0, boxShadow: '0 4px 14px rgba(16,24,40,0.04)'
                }}>
                  <span style={{
                    width: '34px', height: '34px', borderRadius: '10px', flexShrink: 0,
                    background: item.background, color: item.color,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <Icon />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ color: C.textMid, fontSize: '11px', fontWeight: 600, lineHeight: 1.3 }}>{item.title}</div>
                    <div style={{ color: C.text, fontSize: '22px', fontWeight: 900, lineHeight: 1.2, margin: '3px 0' }}>{value}</div>
                    <div style={{ color: C.textMid, fontSize: '10px', lineHeight: 1.3 }}>{item.description}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {breakdownBank && (
            <section aria-label={`${breakdownBank.name} breakdown`}>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : isTablet ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))', gap: '14px', marginBottom: '14px' }}>
                {breakdownBank.sections.map(renderBreakdownSection)}
              </div>
              {breakdownFilter && !monthlyPerformanceLoading && (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '8px' }}>
                    <strong style={{ color: C.text, fontSize: '13px' }}>{breakdownFilter.label}</strong>
                    <button
                      type="button"
                      onClick={() => setBreakdownFilter(null)}
                      style={{
                        border: `1px solid ${C.border}`, background: C.card, color: C.primary,
                        borderRadius: '8px', padding: '4px 10px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer'
                      }}
                    >
                      Close
                    </button>
                  </div>
                  {renderPerformanceApplications((a) => [a[breakdownBank.tag]?.[breakdownFilter.section]].flat().includes(breakdownFilter.key))}
                </>
              )}
            </section>
          )}

          {/* Bank-wise: whole period (not bank-filtered) so banks can be compared; click a row to filter. */}
          <div style={{
            background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
            padding: isMobile ? '14px' : '18px', marginBottom: '14px', minWidth: 0,
            boxShadow: '0 4px 14px rgba(16,24,40,0.04)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '10px', flexWrap: 'wrap' }}>
              <h3 style={{ color: C.text, fontSize: '15px', fontWeight: 800, margin: 0 }}>Bank-wise</h3>
              {performanceBank && (
                <button
                  type="button"
                  onClick={() => selectPerformanceBank(null)}
                  style={{
                    border: `1px solid ${C.border}`, background: C.card, color: C.primary,
                    borderRadius: '8px', padding: '4px 10px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer'
                  }}
                >
                  Show all banks
                </button>
              )}
            </div>
            {monthlyPerformanceLoading ? (
              <div style={{ color: C.textMid, fontSize: '12px', padding: '8px 4px' }}>...</div>
            ) : monthlyPerformanceError ? (
              <div style={{ color: C.textMid, fontSize: '12px', padding: '8px 4px' }}>—</div>
            ) : performanceBankWise.length === 0 ? (
              <div style={{ color: C.textMid, fontSize: '12px', padding: '8px 4px' }}>No applications for {performancePeriodText}.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ color: C.textMid, borderBottom: `1px solid ${C.border}` }}>
                      {['Bank', 'Total', 'Approved', 'Pending', 'Rejected'].map((h, index) => (
                        <th key={h} scope="col" style={{ textAlign: index === 0 ? 'left' : 'right', fontWeight: 600, padding: '7px 4px' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {performanceBankWise.map((row) => {
                      const selectable = Boolean(row.bank_id);
                      const selected = selectable && row.bank_id === performanceBankId;
                      const choose = () => {
                        if (!selectable) return;
                        selectPerformanceBank(selected ? null : { id: row.bank_id, name: row.bank_name });
                      };
                      return (
                        <tr
                          key={row.bank_id || 'none'}
                          onClick={choose}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); }
                          }}
                          tabIndex={selectable ? 0 : undefined}
                          aria-selected={selectable ? selected : undefined}
                          title={selectable ? (selected ? 'Show all banks' : `Filter dashboard to ${row.bank_name}`) : 'Applications without a bank cannot be filtered'}
                          style={{
                            borderBottom: `1px solid ${C.border}`,
                            cursor: selectable ? 'pointer' : 'default',
                            background: selected ? (isDark ? 'rgba(99,102,241,0.18)' : '#EEF2FF') : 'transparent'
                          }}
                        >
                          <th scope="row" style={{ color: C.text, textAlign: 'left', fontWeight: selected ? 800 : 600, padding: '9px 4px' }}>{row.bank_name}</th>
                          <td style={{ color: C.text, textAlign: 'right', padding: '9px 4px', fontWeight: 700 }}>{row.total}</td>
                          <td style={{ color: '#059669', textAlign: 'right', padding: '9px 4px' }}>{row.approved}</td>
                          <td style={{ color: '#D97706', textAlign: 'right', padding: '9px 4px' }}>{row.pending}</td>
                          <td style={{ color: '#DC2626', textAlign: 'right', padding: '9px 4px' }}>{row.rejected}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {!monthlyPerformanceError && (
            <div style={{ display: 'flex', marginBottom: '16px' }}>
              <span
                title="Applications in this period with status Approved and App File Generated = Yes. The payout also depends on your assigned banks and monthly target."
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  border: `1px solid ${C.border}`, background: C.card, color: C.textMid,
                  borderRadius: '999px', padding: '5px 12px', fontSize: '11.5px', fontWeight: 600
                }}
              >
                <FaCoins style={{ color: C.gold }} aria-hidden="true" />
                Incentive-eligible (Approved + App File: Yes):
                <strong style={{ color: C.text }}>{monthlyPerformanceLoading ? '...' : performanceData.incentive_eligible}</strong>
              </span>
            </div>
          )}

          {performanceKpi && renderPerformanceApplications((a) => performanceKpi === 'all' || a.final_bucket === performanceKpi)}

          {monthlyPerformanceError && (
            <div role="alert" style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px',
              background: C.card, border: `1px solid ${C.border}`, borderRadius: '10px',
              color: C.textMid, padding: '10px 12px', marginBottom: '16px', fontSize: '12px'
            }}>
              <span>Monthly performance data is unavailable.</span>
              <button
                type="button"
                onClick={() => setPerformanceRetry((retry) => retry + 1)}
                style={{
                  border: `1px solid ${C.border}`, background: C.card, color: C.primary,
                  borderRadius: '8px', padding: '6px 10px', fontWeight: 700, cursor: 'pointer'
                }}
              >
                Retry
              </button>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, minmax(0, 1fr))', gap: '14px', marginBottom: '14px' }}>
            {renderPerformanceTable('Product-wise', PERFORMANCE_PRODUCTS.map((item) => ({ label: item.label, count: monthlyProductCounts[item.key] || 0 })))}
            {renderPerformanceTable('Process-wise', PERFORMANCE_PROCESSES.map((item) => ({ label: item.label, count: monthlyProcessCounts[item.key] || 0 })))}
          </div>

          {/* Axis Bank and SBI show their own status sections above instead */}
          {!breakdownBank && <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))', gap: '14px' }}>
            {renderPerformanceTable('KYC', PERFORMANCE_STAGE_ROWS.map((item) => ({ label: item.label, count: monthlyKycCounts[item.key] || 0 })))}
            {renderPerformanceTable('IPA', PERFORMANCE_STAGE_ROWS.map((item) => ({ label: item.label, count: monthlyIpaCounts[item.key] || 0 })))}
            {renderPerformanceTable('Final Status', [
              { label: 'Approved', count: monthlyFinalCounts.approved },
              { label: 'Declined', count: monthlyFinalCounts.declined },
              { label: 'Pending', count: monthlyFinalCounts.pending }
            ])}
          </div>}

          <div style={{
            background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px',
            padding: isMobile ? '14px' : '18px', marginTop: '14px', boxShadow: '0 4px 14px rgba(16,24,40,0.04)'
          }}>
            <h3 style={{ color: C.text, fontSize: '15px', fontWeight: 800, margin: '0 0 4px' }}>
              {isTodayPerformance ? "Today's Application Trend" : 'Monthly Application Trend'}
            </h3>
            <p style={{ color: C.textMid, fontSize: '12px', margin: '0 0 12px' }}>
              {isTodayPerformance ? 'Hourly applications for today (IST)' : 'Daily applications for the selected month (IST)'}
            </p>

            {!monthlyPerformanceLoading && !monthlyPerformanceError && monthlyPerformanceTotal === 0 && (
              <div role="status" style={{ color: C.textMid, fontSize: '12px', marginBottom: '8px' }}>
                No applications recorded for {performancePeriodText}. {isTodayPerformance ? 'Hourly' : 'Daily'} counts are zero.
              </div>
            )}

            <div style={{ width: '100%', height: isMobile ? '230px' : '270px' }}>
              {monthlyPerformanceLoading || monthlyPerformanceError ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: C.textMid, fontSize: '12px' }}>
                  {monthlyPerformanceLoading ? 'Loading trend...' : 'Trend is unavailable.'}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={performanceChartData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false} />
                    <XAxis
                      dataKey="tick"
                      interval={isTodayPerformance ? 2 : performanceChartData.length > 20 ? 4 : performanceChartData.length > 15 ? 2 : 0}
                      stroke={C.textMid}
                      fontSize={10}
                      tickLine={false}
                      minTickGap={8}
                    />
                    <YAxis allowDecimals={false} domain={[0, (max) => Math.max(max, 1)]} stroke={C.textMid} fontSize={10} tickLine={false} />
                    <Tooltip
                      cursor={{ stroke: C.border, strokeDasharray: '3 3' }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const point = payload[0].payload;
                        return (
                          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '9px', padding: '9px 12px', boxShadow: '0 4px 14px rgba(16,24,40,0.12)' }}>
                            <div style={{ color: C.textMid, fontSize: '11px', marginBottom: '4px' }}>{point.tooltip}</div>
                            <div style={{ color: C.text, fontSize: '12px', fontWeight: 700 }}>Applications: {point.count}</div>
                          </div>
                        );
                      }}
                    />
                    <Line type="monotone" dataKey="count" name="Applications" stroke={C.primary} strokeWidth={2.5} dot={false} activeDot={{ r: 5, fill: C.primary }} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>


        <div style={{ marginBottom: '28px' }}><RechargeTravelSection C={C} isMobile={isMobile} base="/employee" /></div>

        {/* Explore Services Section - Connected to Functional Routes */}
        <div style={{ marginBottom: '28px' }}>
          <div style={{ 
            display: 'flex', 
            justifyContent: 'space-between', 
            alignItems: 'center',
            marginBottom: '16px' 
          }}>
            <h3 style={{ fontSize: '20px', fontWeight: 700, margin: 0, color: C.text }}>
              Explore services
            </h3>
            <button 
              onClick={() => navigate('/employee/credit-cards')}
              style={{ 
                background: 'transparent', 
                border: 'none', 
                color: C.primary, 
                fontSize: '14px', 
                fontWeight: 600, 
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              View all services →
            </button>
          </div>
          
          <div style={{ 
            display: 'grid', 
            gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)',
            gap: isMobile ? '10px' : '16px' 
          }}>
            {[
              { 
                icon: FaCreditCard, 
                color: '#059669', 
                bg: '#ECFDF5', 
                title: 'Credit Cards', 
                desc: 'Premium pre-approved credit cards', 
                route: '/employee/credit-cards' 
              },
              { 
                icon: FaCoins, 
                color: '#059669', 
                bg: '#E8F7EF', 
                title: 'Personal Loan', 
                desc: 'Instant disbursement with lowest rate', 
                route: '/employee/loans/personal-loan' 
              },
              { 
                icon: FaCreditCard, 
                color: '#10b981', 
                bg: '#EAF2FF', 
                title: 'Loan on Credit Card', 
                desc: 'Instant limit-backed cash loans', 
                route: '/employee/loan-on-credit-card' 
              },
              { 
                icon: FaChartLine, 
                color: '#F59E0B', 
                bg: '#FFF1DF', 
                title: 'Smart EMI', 
                desc: 'Convert transactions to monthly EMI', 
                route: '/employee/smart-emi' 
              },
              { 
                icon: FaShieldAlt, 
                color: '#F97316', 
                bg: '#FFF1DF', 
                title: 'Insurance', 
                desc: 'Life, health & vehicle insurance', 
                route: '/employee/insurance' 
              },
              { 
                icon: FaLandmark, 
                color: '#059669', 
                bg: '#D1FAE5', 
                title: 'All Loans', 
                desc: 'Business, home & collateral loans', 
                route: '/employee/loans' 
              }
            ].map((service, idx) => (
              <div
                key={idx}
                onClick={() => navigate(service.route)}
                style={{
                  background: C.card,
                  border: `1px solid ${C.border}`,
                  borderRadius: '16px',
                  padding: isMobile ? '14px 12px' : '18px',
                  boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)',
                  transition: 'all 0.25s ease',
                  cursor: 'pointer'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-4px)';
                  e.currentTarget.style.borderColor = service.color;
                  e.currentTarget.style.boxShadow = `0 10px 24px rgba(16, 24, 40, 0.08)`;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.borderColor = C.border;
                  e.currentTarget.style.boxShadow = '0 4px 14px rgba(16, 24, 40, 0.04)';
                }}
              >
                <div style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '12px',
                  background: service.bg,
                  color: service.color,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '20px',
                  marginBottom: '14px'
                }}>
                  <service.icon />
                </div>
                <div style={{ fontSize: '15px', fontWeight: 700, color: C.text, marginBottom: '4px' }}>
                  {service.title}
                </div>
                <div style={{ fontSize: '13px', color: C.textMid, marginBottom: '12px', lineHeight: 1.4 }}>
                  {service.desc}
                </div>
                <div style={{ 
                  fontSize: '13px', 
                  color: C.primary, 
                  fontWeight: 600, 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: '4px' 
                }}>
                  Explore <FaArrowRight style={{ fontSize: '11px' }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Quick Actions - Connected to Real Navigation Routes */}
        <div style={{ marginBottom: '28px' }}>
          <h3 style={{ fontSize: '20px', fontWeight: 700, margin: '0 0 16px 0', color: C.text }}>
            Quick actions
          </h3>
          
          <div style={{ 
            display: 'grid', 
            gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)',
            gap: isMobile ? '10px' : '16px' 
          }}>
            {[
              { 
                icon: FaFileAlt, 
                color: '#059669', 
                bg: '#ECFDF5', 
                title: 'My Applications', 
                desc: 'Track and submit client applications',
                route: '/employee/applications'
              },
              { 
                icon: FaCalendarCheck, 
                color: '#059669', 
                bg: '#E8F7EF', 
                title: 'Mark Attendance', 
                desc: 'Daily check-in',
                route: '/employee/attendance'
              },
              { 
                icon: FaBuilding, 
                color: '#008A60', 
                bg: '#E6F4EA', 
                title: 'HR Department', 
                desc: 'Promotion request, incentives, salary, payslips, documents & reports',
                route: '/employee/hr-department'
              },
              { 
                icon: FaUsers, 
                color: '#10b981', 
                bg: '#EAF2FF', 
                title: 'My Team', 
                desc: 'Team members & partner network',
                route: '/employee/team'
              },
              { 
                icon: FaGift, 
                color: '#10B981', 
                bg: '#D1FAE5', 
                title: 'Contests', 
                desc: 'Competitions, targets & awards',
                route: '/employee/contests'
              },
              { 
                icon: FaComments, 
                color: '#059669', 
                bg: '#ECFDF5', 
                title: 'Team Messenger', 
                desc: 'Direct staff messaging & queries',
                route: '/employee/messenger'
              }
            ].map((action, idx) => (
              <div
                key={idx}
                onClick={() => {
                  if (action.onClick) {
                    action.onClick();
                  } else if (action.route) {
                    navigate(action.route);
                  }
                }}
                style={{
                  background: C.card,
                  border: `1px solid ${C.border}`,
                  borderRadius: '14px',
                  padding: '16px',
                  boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  transition: 'all 0.25s ease',
                  cursor: 'pointer'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'translateY(-3px)';
                  e.currentTarget.style.borderColor = action.color;
                  e.currentTarget.style.boxShadow = '0 6px 18px rgba(16, 24, 40, 0.07)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.borderColor = C.border;
                  e.currentTarget.style.boxShadow = '0 4px 14px rgba(16, 24, 40, 0.04)';
                }}
              >
                <div style={{
                  width: '46px',
                  height: '46px',
                  borderRadius: '12px',
                  background: action.bg,
                  color: action.color,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '18px',
                  flexShrink: 0
                }}>
                  <action.icon />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14.5px', fontWeight: 700, color: C.text, marginBottom: '2px' }}>
                    {action.title}
                  </div>
                  <div style={{ fontSize: '12px', color: C.textMid, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {action.desc}
                  </div>
                </div>
                <FaArrowRight style={{ color: C.textLight, fontSize: '13px', flexShrink: 0 }} />
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Content Area: Recent Activity & Tips */}
        <div style={{ 
          display: 'grid', 
          gridTemplateColumns: (isMobile || isTablet) ? '1fr' : '0.62fr 0.38fr',
          gap: '24px' 
        }}>
          {/* Recent Activity */}
          <div style={{
            background: C.card,
            border: `1px solid ${C.border}`,
            borderRadius: '16px',
            padding: '20px',
            boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)'
          }}>
            <div style={{ 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center',
              marginBottom: '16px' 
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: C.text }}>
                  Account Applications
                </h3>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: C.purpleLight,
                  color: C.purple
                }}>
                  {totalApplicationsCount !== null ? `${totalApplicationsCount} Total` : '...'}
                </span>
              </div>
              <button 
                onClick={() => navigate('/employee/applications')}
                style={{ 
                  background: 'transparent', 
                  border: 'none', 
                  color: C.primary, 
                  fontSize: '13px', 
                  fontWeight: 600, 
                  cursor: 'pointer' 
                }}
              >
                View all →
              </button>
            </div>

            {applicationsLoading ? (
              <div
                role="status"
                style={{
                  padding: '24px 16px',
                  textAlign: 'center',
                  background: C.bgSecondary || '#F8FAFC',
                  borderRadius: '12px',
                  color: C.textMid
                }}
              >
                Loading recent activity…
              </div>
            ) : applicationsError ? (
              <div
                role="alert"
                style={{
                  padding: '24px 16px',
                  textAlign: 'center',
                  background: C.bgSecondary || '#F8FAFC',
                  borderRadius: '12px',
                  color: C.textMid
                }}
              >
                <div style={{ fontSize: '14px', fontWeight: 600, color: C.text, marginBottom: '10px' }}>
                  Recent activity unavailable.
                </div>
                <button
                  onClick={fetchApplications}
                  style={{
                    background: C.primaryButton,
                    color: '#ffffff',
                    border: 'none',
                    padding: '8px 16px',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Retry
                </button>
              </div>
            ) : recentApplications.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {recentApplications.map((app, idx) => {
                  const statusRaw = String(app.status || 'Pending').toLowerCase();
                  let statusLabel = 'Under Review';
                  let statusBg = '#ecfdf5';
                  let statusColor = '#059669';

                  if (statusRaw === 'approved' || statusRaw === 'disbursed' || statusRaw === 'commission_released') {
                    statusLabel = 'Approved';
                    statusBg = '#ECFDF5';
                    statusColor = '#059669';
                  } else if (statusRaw === 'rejected' || statusRaw === 'cancelled') {
                    statusLabel = 'Rejected';
                    statusBg = '#FEE2E2';
                    statusColor = '#DC2626';
                  }

                  const customerName = app.customer_name || 'Customer Lead';
                  const initials = customerName.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();

                  return (
                    <div
                      key={app.id || idx}
                      onClick={() => navigate('/employee/applications')}
                      style={{
                        padding: '12px 14px',
                        background: C.bgSecondary || '#F8FAFC',
                        borderRadius: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        cursor: 'pointer',
                        transition: 'background 0.2s ease'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#E8F7EF'}
                      onMouseLeave={(e) => e.currentTarget.style.background = C.bgSecondary || '#F8FAFC'}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        <div style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '50%',
                          background: C.primary,
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '13px',
                          flexShrink: 0
                        }}>
                          {initials}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '13.5px', fontWeight: 600, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {customerName}
                          </div>
                          <div style={{ fontSize: '12px', color: C.textMid, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {app.product_name || 'Financial Service'} • {app.app_number || 'Lead'}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: '8px',
                          background: statusBg,
                          color: statusColor
                        }}>
                          {statusLabel}
                        </span>
                        <FaArrowRight style={{ fontSize: '11px', color: C.textLight }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ 
                padding: '24px 16px', 
                textAlign: 'center', 
                background: C.bgSecondary || '#F8FAFC', 
                borderRadius: '12px',
                color: C.textMid
              }}>
                <div style={{ fontSize: '28px', marginBottom: '8px' }}>📂</div>
                <div style={{ fontSize: '14px', fontWeight: 600, color: C.text, marginBottom: '4px' }}>
                  No recent activity
                </div>
                <p style={{ fontSize: '12.5px', color: C.textMid, margin: '0 0 14px 0' }}>
                  Submit leads for credit cards and loans to start earning incentives.
                </p>
                <button
                  onClick={() => navigate('/employee/credit-cards')}
                  style={{
                    background: C.primaryButton,
                    color: '#ffffff',
                    border: 'none',
                    padding: '8px 16px',
                    borderRadius: '8px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Submit First Application
                </button>
              </div>
            )}
          </div>

          {/* Tips to Get Started / Verification Status */}
          <div style={{
            background: isDark ? C.card : '#F0FDF4',
            border: `1px solid ${isDark ? C.border : '#BBF7D0'}`,
            borderRadius: '16px',
            padding: '20px',
            boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '16px'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                <div style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '12px',
                  background: C.primary,
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '18px',
                  flexShrink: 0
                }}>
                  <FaLightbulb />
                </div>
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: C.text }}>
                    {pendingTasksCount > 0 ? 'Action Required' : !isPunchedIn ? 'Daily Reminder' : 'Performance Tip'}
                  </h3>
                  <span style={{ fontSize: '11px', color: C.textMid, fontWeight: 600 }}>
                    GharKaPaisa Employee Portal
                  </span>
                </div>
              </div>

              <p style={{ fontSize: '13.5px', color: C.textMid, margin: 0, lineHeight: 1.5 }}>
                {pendingTasksCount > 0 
                  ? 'Complete your KYC documents and teleprompter video verification to unlock full privileges and instant commission payouts.'
                  : !isPunchedIn
                  ? 'You haven\'t punched today\'s attendance. Press Start Work on the Attendance page to begin your day.'
                  : 'Pre-approved lifetime free credit cards and instant personal loans are currently offering high payout rates. Recommend them to your clients today.'
                }
              </p>
            </div>

            <button 
              onClick={() => {
                if (pendingTasksCount > 0) {
                  navigate('/employee/verification');
                } else if (!isPunchedIn) {
                  navigate('/employee/attendance');
                } else {
                  navigate('/employee/credit-cards');
                }
              }}
              style={{
                background: C.primaryButton,
                color: '#FFFFFF',
                border: 'none',
                padding: '12px 20px',
                borderRadius: '12px',
                fontWeight: 600,
                fontSize: '13.5px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                transition: 'background 0.2s ease',
                width: '100%'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = C.primaryDark}
              onMouseLeave={(e) => e.currentTarget.style.background = C.primaryButton}
            >
              {pendingTasksCount > 0 
                ? 'Complete Verification' 
                : !isPunchedIn 
                ? 'Punch Attendance' 
                : 'Explore Products'
              } <FaArrowRight />
            </button>
          </div>
        </div>

        {viewApplication && (
          <ApplicationDetailsModal key={viewApplication.id} app={viewApplication} onClose={() => setViewApplication(null)} />
        )}
      </div>
    </div>
  );
}
