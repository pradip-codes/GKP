import React, { useState, useEffect, useRef } from 'react';
import { Outlet, Link, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../app/store/authStore';
import { useTheme, ThemeScope, EMPLOYEE_GREEN_LIGHT, EMPLOYEE_GREEN_DARK } from '../contexts/ThemeContext';
import { 
  FaChartPie, FaCreditCard, FaCoins, FaShieldAlt, FaFileAlt, FaUsers, 
  FaGift, FaUserCircle, FaCheckCircle, FaFileContract, FaCog,
  FaSignOutAlt, FaMoon, FaSun, FaBars, FaTimes, FaChevronDown,
  FaUserPlus, FaHandshake, FaCopy, FaShareAlt, FaTrophy, FaBell, FaComments,
  FaCalendarCheck, FaRupeeSign, FaFileInvoiceDollar, FaFolderOpen, FaBuilding, FaTasks
} from 'react-icons/fa';
import logo from '../assets/logos/logo.webp';
import Chatbot from '../components/Chatbot/Chatbot';
import api from '../services/api';
import useNotificationPolling from '../hooks/useNotificationPolling';

import EmployeeForcePasswordModal from '../modules/employee/components/EmployeeForcePasswordModal';
import EmployeeMobileBottomNav from '../components/EmployeeMobileBottomNav';
import AnnouncementBanner from '../components/AnnouncementBanner';
import LanguageSwitcher from '../components/LanguageSwitcher/LanguageSwitcher';
import SEO from '../components/SEO';
import { useAttendanceGate } from '../modules/employee/attendance/AttendanceGate';

const ONBOARDING_ALLOWED_PATHS = [
  '/employee/kyc',
  '/employee/joining-form',
  '/employee/terms',
  '/employee/face-verification',
  '/employee/verification',
  '/employee/verification-status',
  '/my-assessment'
];

export default function EmployeeLayout() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const { dayState, openCheckOutReview, checkpointLock } = useAttendanceGate() || {};
  // Checkpoint screen lock (12:10 / 16:10 / 18:10 IST grace expiry): only the
  // Update Tasks route stays reachable; every other panel section is locked.
  const isCheckpointLocked = !!checkpointLock?.locked;
  const CHECKPOINT_LOCK_ALLOWED_PATH = '/employee/update-tasks';

  const { C, isDark, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 1024 : false);
  const [imgError, setImgError] = useState(false);
  const dropdownRef = useRef(null);
  const notifDropdownRef = useRef(null);

  // Notification & Messenger State
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);

  const {
    messengerUnread,
    setMessengerUnread,
    notificationsList,
    setNotificationsList,
    systemUnreadCount,
    setSystemUnreadCount,
    handleMarkAllRead,
  } = useNotificationPolling(user);

  // Invite Modal State
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteType, setInviteType] = useState('EMPLOYEE'); // 'EMPLOYEE' or 'PARTNER'
  const [copiedMsg, setCopiedMsg] = useState('');

  const [fetchedPhoto, setFetchedPhoto] = useState(null);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 1024);
      if (window.innerWidth >= 1024) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
      }
      if (notifDropdownRef.current && !notifDropdownRef.current.contains(e.target)) {
        setNotifMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);


  useEffect(() => {
    let isMounted = true;
    const loadProfilePhoto = async () => {
      try {
        const res = await api.get('/employee/profile');
        if (res.data?.success && res.data?.data) {
          const empData = res.data.data;
          const photoUrl = empData.employee?.profile_photo_url || 
                           empData.joining_details?.profile_photo_url || 
                           empData.kyc?.profile_photo_url || 
                           empData.employee?.photo_url || 
                           empData.employee?.avatar_url;
          if (photoUrl && isMounted) {
            setFetchedPhoto(photoUrl);
            localStorage.setItem('employee_profile_photo', photoUrl);
            localStorage.setItem('emp_photo_url', photoUrl);
          }
        }
      } catch (err) {
        // Fallback silently if unauthenticated or error
      }
    };
    loadProfilePhoto();
    return () => { isMounted = false; };
  }, []);

  const desgUpper = String(user?.designation || '').toUpperCase();
  const hLevelUpper = String(user?.hierarchy_level || '').toUpperCase();
  const isManagerOrTL =
    desgUpper.includes('BRANCH HEAD') || desgUpper.includes('BRANCH_HEAD') || hLevelUpper === 'BRANCH_HEAD' ||
    desgUpper.includes('SENIOR MANAGER') || desgUpper.includes('SENIOR_MANAGER') || hLevelUpper === 'SENIOR_MANAGER' ||
    desgUpper.includes('MANAGER') || hLevelUpper === 'MANAGER' ||
    desgUpper.includes('TEAM LEADER') || desgUpper === 'TL' || hLevelUpper === 'TEAM_LEADER' || hLevelUpper === 'TL' ||
    user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'SUB_ADMIN';
  const isTC =
    desgUpper.includes('TELECALLER') ||
    desgUpper === 'TC' ||
    hLevelUpper === 'TC' ||
    hLevelUpper === 'TELECALLER';
  const status = (user?.employee_status || user?.status || user?.activation_status || '').toUpperCase();
  const isApproved = status === 'APPROVED' || status === 'ACTIVE';

  // A newly selected employee stays in ONBOARDING until every KYC item is
  // approved. While onboarding, the portal shows ONLY the KYC process: every
  // other employee route redirects to /employee/kyc. (Candidates still on
  // their recruitment assessment are routed to /my-assessment instead.)
  const isOnboarding =
    ['EMPLOYEE', 'CANDIDATE'].includes(String(user?.role || '').toUpperCase()) &&
    String(user?.employee_status || '').toUpperCase() === 'ONBOARDING' &&
    !user?.is_candidate_pending_onboarding;
  const isOnboardingAllowedPath = ONBOARDING_ALLOWED_PATHS.some(
    (p) => location.pathname === p || location.pathname.startsWith(`${p}/`)
  );

  const empCode = user?.employee_id || user?.emp_code || user?.id || '';
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://gharkapaisa.in';
  const careerInviteLink = `${baseUrl}/careers/register?ref=${encodeURIComponent(empCode)}`;
  const partnerInviteLink = `${baseUrl}/partner/register?ref=${encodeURIComponent(empCode)}`;

  const currentInviteLink = inviteType === 'EMPLOYEE' ? careerInviteLink : partnerInviteLink;

  const handleCopyLink = (link) => {
    navigator.clipboard.writeText(link);
    setCopiedMsg('Copied to Clipboard!');
    setTimeout(() => setCopiedMsg(''), 3000);
  };

  const handleShareWhatsApp = (link, roleTitle) => {
    const text = encodeURIComponent(`Join GharKaPaisa as a ${roleTitle}! Register using my official referral code (${empCode}): ${link}`);
    window.open(`https://api.whatsapp.com/send?text=${text}`, '_blank');
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const productSubItems = [
    { path: '/employee/credit-cards', label: 'Credit Cards', icon: <FaCreditCard /> },
    { path: '/employee/credit-cards?tab=cobrand', label: 'Co-Brand Cards', icon: <FaGift /> },
    { path: '/employee/loan-on-credit-card', label: 'Loan on Credit Card', icon: <FaCoins /> },
    { path: '/employee/smart-emi', label: 'Smart EMI on Credit Card', icon: <FaCreditCard /> },
    { path: '/employee/loans', label: 'Loans', icon: <FaCoins /> }
  ];
  const isProductRouteActive = productSubItems.some((item) => location.pathname === item.path);
  const [productsMenuOpen, setProductsMenuOpen] = useState(() => isProductRouteActive);

  useEffect(() => {
    if (isProductRouteActive) {
      setProductsMenuOpen(true);
    }
  }, [isProductRouteActive]);

  const navItems = isOnboarding ? [
    { path: '/employee/kyc', label: 'Employee Onboarding & KYC', icon: <FaCheckCircle /> }
  ] : isApproved ? [
    { path: '/employee/dashboard', label: 'Dashboard', icon: <FaChartPie /> },
    { path: '/employee/attendance', label: 'My Attendance', icon: <FaCalendarCheck /> },
    { path: '/employee/update-tasks', label: 'Update Tasks', icon: <FaTasks /> },
    { path: '/employee/referrals', label: 'My Referrals', icon: <FaUserPlus /> },
    { type: 'products_dropdown', label: 'Products', icon: <FaCreditCard /> },
    { path: '/employee/insurance', label: 'Insurance', icon: <FaShieldAlt /> },
    { path: '/employee/applications', label: 'My Applications', icon: <FaFileAlt /> },
    { path: '/employee/hr-department', label: 'HR Department', icon: <FaBuilding /> },
    { path: '/employee/messenger', label: 'Messenger', icon: <FaFileAlt /> },
    { path: '/employee/contests', label: 'Contests', icon: <FaTrophy /> },
    ...((isManagerOrTL || isTC) ? [{ path: '/employee/team', label: isTC ? 'My Team' : 'My Team Architecture', icon: <FaUsers /> }] : []),
    { path: '/employee/settings', label: 'Settings & Preferences', icon: <FaCog /> }
  ] : [
    { path: '/employee/dashboard', label: 'Dashboard', icon: <FaChartPie /> },
    { path: '/employee/referrals', label: 'My Referrals', icon: <FaUserPlus /> },
    { path: '/employee/kyc', label: 'Employee Onboarding & KYC', icon: <FaCheckCircle /> },
    { path: '/employee/profile', label: 'Employee Profile', icon: <FaUserCircle /> },
    { path: '/employee/settings', label: 'Settings & Preferences', icon: <FaCog /> }
  ];

  return (
    <ThemeScope theme={isDark ? EMPLOYEE_GREEN_DARK : EMPLOYEE_GREEN_LIGHT}>
      <SEO noIndex />
      <div style={{ display: 'flex', height: '100vh', width: '100vw', overflow: 'hidden', background: C.bg, fontFamily: "'Inter', sans-serif", color: C.text }}>
      
      {/* Mobile Overlay Backdrop */}
      {isMobile && mobileMenuOpen && (
        <div 
          onClick={() => setMobileMenuOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            zIndex: 998,
            backdropFilter: 'blur(3px)'
          }}
        />
      )}

      {/* Sidebar Navigation */}
      <aside style={{
        width: isMobile ? '260px' : '260px',
        position: isMobile ? 'fixed' : 'sticky',
        top: 0,
        left: 0,
        height: '100vh',
        background: `linear-gradient(180deg, ${C.sidebar} 0%, ${C.sidebarGradient} 100%)`,
        borderRight: `1px solid ${C.border}`,
        display: 'flex',
        flexDirection: 'column',
        zIndex: 999,
        transform: isMobile ? (mobileMenuOpen ? 'translateX(0)' : 'translateX(-100%)') : 'none',
        transition: 'transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
      }}>
        
        {/* Brand Header */}
        <div style={{ padding: '24px', borderBottom: `1px solid rgba(255,255,255,0.1)`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Link to={isOnboarding ? '/employee/kyc' : '/employee/dashboard'} style={{ display: 'flex', alignItems: 'center', gap: '12px', textDecoration: 'none' }}>
            <img src={logo} alt="GharKaPaisa" style={{ height: '36px' }} />
            <div>
              <span style={{ fontSize: '16px', fontWeight: 900, color: '#FFFFFF', display: 'block', lineHeight: 1.1 }}>GharKaPaisa</span>
              <span style={{ fontSize: '11px', fontWeight: 700, color: 'rgba(255,255,255,0.8)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Employee Portal</span>
            </div>
          </Link>
          {isMobile && (
            <button onClick={() => setMobileMenuOpen(false)} style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer', fontSize: '18px' }}>
              <FaTimes />
            </button>
          )}
        </div>

        {/* Navigation Menu */}
        <nav style={{ flex: 1, padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto' }}>
          {navItems.map((item) => {
            const itemLocked = isCheckpointLocked && item.path !== CHECKPOINT_LOCK_ALLOWED_PATH;
            if (item.type === 'products_dropdown') {
              const dropdownLocked = isCheckpointLocked;
              return (
                <div key="products-dropdown" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <button
                    type="button"
                    onClick={() => !dropdownLocked && setProductsMenuOpen((open) => !open)}
                    aria-expanded={productsMenuOpen}
                    disabled={dropdownLocked}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '11px 14px',
                      border: isProductRouteActive ? '1px solid rgba(255,255,255,0.15)' : '1px solid transparent',
                      borderRadius: '12px',
                      background: isProductRouteActive ? C.navyMid : 'transparent',
                      color: isProductRouteActive ? '#FFFFFF' : C.sidebarInactive,
                      fontSize: '14px',
                      fontWeight: isProductRouteActive ? 600 : 500,
                      cursor: dropdownLocked ? 'not-allowed' : 'pointer',
                      opacity: dropdownLocked ? 0.55 : 1,
                      textAlign: 'left',
                      transition: 'background-color 0.18s ease'
                    }}
                    onMouseEnter={(e) => {
                      if (!isProductRouteActive) {
                        e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isProductRouteActive) {
                        e.currentTarget.style.background = 'transparent';
                      }
                    }}
                  >
                    <span style={{ fontSize: '18px', color: isProductRouteActive ? '#FFFFFF' : C.sidebarIconInactive }}>{item.icon}</span>
                    <span style={{ flex: 1 }}>{item.label}</span>
                    <FaChevronDown style={{ fontSize: '12px', transform: productsMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                  </button>
                  {productsMenuOpen && !dropdownLocked && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', paddingLeft: '14px', marginTop: '2px' }}>
                      {productSubItems.map((sub) => {
                        const subActive = location.pathname === sub.path;
                        return (
                          <Link
                            key={sub.path}
                            to={sub.path}
                            onClick={() => isMobile && setMobileMenuOpen(false)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              padding: '9px 12px',
                              borderRadius: '10px',
                              fontSize: '13px',
                              fontWeight: subActive ? 600 : 500,
                              color: subActive ? '#FFFFFF' : C.sidebarInactive,
                              background: subActive ? C.navyMid : 'transparent',
                              textDecoration: 'none',
                              border: subActive ? '1px solid rgba(255,255,255,0.15)' : '1px solid transparent',
                              transition: 'background-color 0.18s ease'
                            }}
                          >
                            <span style={{ fontSize: '14px', color: subActive ? '#FFFFFF' : C.sidebarIconInactive }}>{sub.icon}</span>
                            <span>{sub.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }
            const active = location.pathname === item.path;
            const isMessenger = item.path === '/employee/messenger';
            const linkStyle = {
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              padding: '11px 14px',
              borderRadius: '12px',
              fontSize: '14px',
              fontWeight: active ? 600 : 500,
              color: active ? '#FFFFFF' : C.sidebarInactive,
              background: active ? C.navyMid : 'transparent',
              textDecoration: 'none',
              transition: 'background-color 0.18s ease',
              border: active ? '1px solid rgba(255,255,255,0.15)' : '1px solid transparent',
              cursor: itemLocked ? 'not-allowed' : 'pointer',
              opacity: itemLocked ? 0.55 : 1
            };
            const linkContent = (
              <>
                <span style={{ fontSize: '18px', color: active ? '#FFFFFF' : C.sidebarIconInactive }}>{item.icon}</span>
                <span style={{ flex: 1 }}>{item.label}</span>
                {isMessenger && messengerUnread > 0 && (
                  <span style={{
                    background: '#EF4444',
                    color: '#ffffff',
                    fontSize: '11px',
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: '10px',
                    lineHeight: 1
                  }}>
                    {messengerUnread}
                  </span>
                )}
              </>
            );
            if (itemLocked) {
              return (
                <div
                  key={item.path}
                  role="link"
                  aria-disabled="true"
                  title="Locked — submit your checkpoint task update first"
                  style={linkStyle}
                >
                  {linkContent}
                </div>
              );
            }
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={() => isMobile && setMobileMenuOpen(false)}
                style={linkStyle}
                onMouseEnter={(e) => {
                  if (!active) {
                    e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!active) {
                    e.currentTarget.style.background = 'transparent';
                  }
                }}
              >
                {linkContent}
              </Link>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div style={{ padding: '16px 18px', borderTop: `1px solid rgba(255,255,255,0.1)`, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '13px', color: 'rgba(255,255,255,0.7)', fontWeight: 500 }}>Theme</span>
            <button
              onClick={toggle}
              style={{
                background: 'rgba(255,255,255,0.1)',
                border: '1px solid rgba(255,255,255,0.2)',
                borderRadius: '20px',
                padding: '6px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'background 0.18s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.15)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.1)'}
            >
              {isDark ? <FaSun style={{ color: '#F59E0B' }} /> : <FaMoon style={{ color: '#FFFFFF' }} />}
              {isDark ? 'Light' : 'Dark'}
            </button>
          </div>

          <button
            id="employee-sidebar-logout"
            onClick={() => {
              if (isMobile) setMobileMenuOpen(false);
              handleLogout();
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '10px',
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.15)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.18s ease'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.12)';
              e.currentTarget.style.borderColor = 'rgba(255,255,255,0.25)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
              e.currentTarget.style.borderColor = 'rgba(255,255,255,0.15)';
            }}
          >
            <FaSignOutAlt style={{ fontSize: '14px' }} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden', minWidth: 0 }}>
        
        {/* Top Navbar */}
        <header style={{ 
          height: '64px', background: C.card, borderBottom: `1px solid ${C.border}`, 
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: isMobile ? '0 12px' : '0 32px',
          position: 'sticky', top: 0, zIndex: 99
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '8px' : '16px', minWidth: 0, flex: 1 }}>
            {isMobile && (
              <button 
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                style={{ background: 'none', border: 'none', color: C.text, fontSize: '20px', cursor: 'pointer', display: 'flex', alignItems: 'center', flexShrink: 0 }}
              >
                <FaBars />
              </button>
            )}
            <h2 style={{ fontSize: isMobile ? '15px' : '18px', fontWeight: 700, color: C.text, margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: isMobile ? '140px' : 'none' }}>
              {navItems.find(n => n.path === location.pathname)?.label || 
                productSubItems.find(n => n.path === location.pathname)?.label ||
                (location.pathname === '/employee/incentives' ? 'My Incentive' :
                 location.pathname === '/employee/wallet' ? 'My Wallet' :
                 (location.pathname === '/employee/salary' || location.pathname === '/employee/hr/salary') ? 'My Salary' :
                 (location.pathname === '/employee/payslip' || location.pathname === '/employee/hr/payslips') ? 'Payslip' :
                 (location.pathname === '/employee/documents' || location.pathname === '/employee/hr/documents') ? 'Document' :
                 location.pathname === '/employee/sales-reports' ? 'Report' :
                 location.pathname === '/employee/hr-department' ? 'HR Department' :
                 'Employee Workspace')}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '6px' : '14px', position: 'relative', flexShrink: 0 }}>
            {dayState === 'UNLOCKED' && openCheckOutReview && (
              <button
                type="button"
                onClick={openCheckOutReview}
                title="End of Day Check-Out & Task Review"
                aria-label="Check-Out and Review Tasks"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'linear-gradient(135deg, #008A60 0%, #065F46 100%)',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '10px',
                  padding: isMobile ? '6px 10px' : '7px 14px',
                  fontSize: isMobile ? '12px' : '13px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0, 138, 96, 0.25)',
                  transition: 'all 0.2s ease',
                  flexShrink: 0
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
                <FaCalendarCheck size={13} />
                <span>Check-Out</span>
              </button>
            )}

            <LanguageSwitcher />

            {/* Messenger Button */}
            {!isOnboarding && (
            <button
              onClick={() => navigate('/employee/messenger')}
              title="Messenger"
              style={{
                background: C.bgSecondary,
                border: `1px solid ${C.border}`,
                borderRadius: '50%',
                width: '38px',
                height: '38px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                position: 'relative',
                color: C.text,
                transition: 'all 0.2s',
                outline: 'none'
              }}
            >
              <FaComments size={16} color={C.employeePrimary || '#047857'} />
              {messengerUnread > 0 && (
                <span style={{
                  position: 'absolute',
                  top: '-2px',
                  right: '-2px',
                  background: '#EF4444',
                  color: '#FFFFFF',
                  fontSize: '10px',
                  fontWeight: 900,
                  minWidth: '18px',
                  height: '18px',
                  borderRadius: '9px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 4px',
                  boxShadow: '0 2px 6px rgba(239, 68, 68, 0.4)',
                  border: `2px solid ${C.card}`
                }}>
                  {messengerUnread > 99 ? '99+' : messengerUnread}
                </span>
              )}
            </button>
            )}

            {/* Notification Bell Button & Popover Dropdown */}
            <div style={{ position: 'relative' }} ref={notifDropdownRef}>
              <button
                onClick={() => { setNotifMenuOpen(!notifMenuOpen); setProfileMenuOpen(false); }}
                title="Notifications"
                style={{
                  background: C.bgSecondary,
                  border: `1px solid ${notifMenuOpen ? (C.employeePrimary || '#047857') : C.border}`,
                  borderRadius: '50%',
                  width: '38px',
                  height: '38px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  position: 'relative',
                  color: C.text,
                  transition: 'all 0.2s',
                  outline: 'none'
                }}
              >
                <FaBell size={16} color={systemUnreadCount > 0 ? (C.employeePrimary || '#047857') : C.textMid} />
                {systemUnreadCount > 0 && (
                  <span style={{
                    position: 'absolute',
                    top: '-2px',
                    right: '-2px',
                    background: '#EF4444',
                    color: '#FFFFFF',
                    fontSize: '10px',
                    fontWeight: 900,
                    minWidth: '18px',
                    height: '18px',
                    borderRadius: '9px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0 4px',
                    boxShadow: '0 2px 6px rgba(239, 68, 68, 0.4)',
                    border: `2px solid ${C.card}`
                  }}>
                    {systemUnreadCount > 99 ? '99+' : systemUnreadCount}
                  </span>
                )}
              </button>

              {/* Notification Popover Dropdown */}
              {notifMenuOpen && (
                <div style={{
                  position: 'absolute',
                  top: '48px',
                  right: isMobile ? '-40px' : '0',
                  width: isMobile ? 'min(300px, calc(100vw - 20px))' : '360px',
                  maxWidth: 'calc(100vw - 20px)',
                  background: C.card,
                  border: `1px solid ${C.border}`,
                  borderRadius: '16px',
                  boxShadow: '0 12px 36px rgba(0,0,0,0.18)',
                  padding: isMobile ? '12px' : '16px',
                  zIndex: 1000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px'
                }}>
                  {/* Header */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: `1px solid ${C.border}`, paddingBottom: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: C.text }}>Notifications</h4>
                      {systemUnreadCount > 0 && (
                        <span style={{ background: `${C.employeePrimary || '#047857'}20`, color: C.employeePrimary || '#047857', fontSize: '11px', fontWeight: 800, padding: '2px 8px', borderRadius: '12px' }}>
                          {systemUnreadCount} Unread
                        </span>
                      )}
                    </div>
                    {systemUnreadCount > 0 && (
                      <button
                        onClick={handleMarkAllRead}
                        style={{ background: 'transparent', border: 'none', color: C.employeePrimary || '#047857', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div style={{ maxHeight: '340px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {/* System Notifications List */}
                    {notificationsList.length > 0 ? (
                      notificationsList.map((notif) => (
                        <div
                          key={notif.id}
                          onClick={async () => {
                            if (!notif.is_read) {
                              try {
                                await api.post('/notifications/read', { id: notif.id, ids: [notif.id] });
                                setSystemUnreadCount(prev => Math.max(0, prev - 1));
                                setNotificationsList(prev => prev.map(n => n.id === notif.id ? { ...n, is_read: true } : n));
                              } catch (e) {
                                /* silent */
                              }
                            }
                            if (notif.link || notif.redirect_url) {
                              setNotifMenuOpen(false);
                              navigate(notif.link || notif.redirect_url);
                            }
                          }}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: notif.is_read ? 'transparent' : C.bgSecondary,
                            border: `1px solid ${C.border}`,
                            cursor: notif.link || notif.redirect_url ? 'pointer' : 'default',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '4px'
                          }}
                        >
                          <div style={{ fontSize: '13px', fontWeight: 800, color: C.text, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>{notif.title || 'Notification'}</span>
                            {!notif.is_read && (
                              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: C.employeePrimary || '#047857' }} />
                            )}
                          </div>
                          <p style={{ margin: 0, fontSize: '12px', color: C.textMid, lineHeight: 1.4 }}>
                            {notif.message}
                          </p>
                        </div>
                      ))
                    ) : (
                      <div style={{ textAlign: 'center', padding: '24px 12px', color: C.textMid, fontSize: '13px' }}>
                        <FaBell style={{ fontSize: '24px', opacity: 0.4, marginBottom: '6px' }} />
                        <p style={{ margin: 0, fontWeight: 600 }}>No new notifications</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }} ref={dropdownRef}>

            {/* Top Right Profile Photo Button (Click opens features dropdown) */}
            {(() => {
              const savedPhoto = fetchedPhoto || 
                                 localStorage.getItem('employee_profile_photo') || 
                                 localStorage.getItem('emp_photo_url') || 
                                 user?.profile_photo_url || 
                                 user?.avatar_url || 
                                 user?.profile_photo || 
                                 user?.photo_url;
              const renderAvatar = (size = 36) => {
                if (savedPhoto && !imgError) {
                  return (
                    <img 
                      src={savedPhoto} 
                      alt="Profile" 
                      style={{ width: `${size}px`, height: `${size}px`, borderRadius: '50%', objectFit: 'cover' }}
                      onError={() => setImgError(true)}
                    />
                  );
                }
                return (
                  <div style={{ 
                    width: `${size}px`, height: `${size}px`, borderRadius: '50%', 
                    background: 'linear-gradient(135deg, #047857 0%, #059669 100%)', 
                    color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', 
                    fontSize: `${Math.round(size * 0.42)}px`, fontWeight: 900, textTransform: 'uppercase',
                    boxShadow: '0 2px 8px rgba(15, 118, 110, 0.3)', flexShrink: 0
                  }}>
                    {(user?.full_name || user?.name || 'E').charAt(0).toUpperCase()}
                  </div>
                );
              };

              return (
                <button 
                  onClick={() => setProfileMenuOpen(!profileMenuOpen)}
                  title="Profile Menu & Account Options"
                  style={{
                    background: C.bgSecondary,
                    border: `2px solid ${profileMenuOpen ? (C.employeePrimary || '#047857') : C.border}`,
                    borderRadius: '50%',
                    padding: '2px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    outline: 'none',
                    transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                    boxShadow: profileMenuOpen ? '0 0 0 3px rgba(15, 118, 110, 0.25)' : 'none'
                  }}
                >
                  {renderAvatar(36)}
                </button>
              );
            })()}

            {/* Profile Dropdown Menu */}
            {profileMenuOpen && (
              <div style={{
                position: 'absolute',
                top: '50px',
                right: 0,
                width: isMobile ? 'min(270px, calc(100vw - 20px))' : '270px',
                maxWidth: 'calc(100vw - 20px)',
                background: C.card,
                border: `1px solid ${C.border}`,
                borderRadius: '14px',
                boxShadow: '0 10px 30px rgba(0,0,0,0.15)',
                padding: '8px',
                zIndex: 1000,
                display: 'flex',
                flexDirection: 'column',
                gap: '2px'
              }}>
                {/* Dropdown Header Card with Employee Profile Photo */}
                <div style={{ padding: '12px', borderBottom: `1px solid ${C.border}`, marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                  {(() => {
                    const savedPhoto = fetchedPhoto || 
                                       localStorage.getItem('employee_profile_photo') || 
                                       localStorage.getItem('emp_photo_url') || 
                                       user?.profile_photo_url || 
                                       user?.avatar_url || 
                                       user?.profile_photo || 
                                       user?.photo_url;
                    if (savedPhoto && !imgError) {
                      return (
                        <img 
                          src={savedPhoto} 
                          alt="Profile" 
                          style={{ width: '42px', height: '42px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: `2px solid ${C.employeePrimary || '#047857'}` }}
                          onError={() => setImgError(true)}
                        />
                      );
                    }
                    return (
                      <div style={{ 
                        width: '42px', height: '42px', borderRadius: '50%', 
                        background: 'linear-gradient(135deg, #047857 0%, #059669 100%)', 
                        color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', 
                        fontSize: '18px', fontWeight: 900, textTransform: 'uppercase',
                        boxShadow: '0 2px 8px rgba(15, 118, 110, 0.3)', flexShrink: 0
                      }}>
                        {(user?.full_name || user?.name || 'E').charAt(0).toUpperCase()}
                      </div>
                    );
                  })()}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: '13.5px', fontWeight: 800, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.full_name || user?.name}</div>
                    <div style={{ fontSize: '11px', color: C.textMid, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.email_id || user?.email}</div>
                    {empCode && (
                      <div style={{ fontSize: '11px', fontWeight: 800, color: C.employeePrimary || '#047857', marginTop: '2px' }}>
                        Ref Code: {empCode}
                      </div>
                    )}
                  </div>
                </div>

                {!isOnboarding && (<>
                <Link
                  to="/employee/profile"
                  onClick={() => setProfileMenuOpen(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: C.text,
                    textDecoration: 'none',
                    background: location.pathname === '/employee/profile' ? C.bgSecondary : 'transparent'
                  }}
                >
                  <FaUserCircle style={{ color: C.teal, fontSize: '15px' }} /> Employee Profile
                </Link>

                <Link
                  to="/employee/settings"
                  onClick={() => setProfileMenuOpen(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: C.text,
                    textDecoration: 'none',
                    background: location.pathname === '/employee/settings' ? C.bgSecondary : 'transparent'
                  }}
                >
                  <FaCog style={{ color: C.teal, fontSize: '15px' }} /> Settings & Preferences
                </Link>

                {/* Invite Employee Option */}
                <button
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setInviteType('EMPLOYEE');
                    setInviteModalOpen(true);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: C.text,
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left'
                  }}
                >
                  <FaUserPlus style={{ color: C.employeePrimary || '#047857', fontSize: '15px' }} /> Invite Employee / Candidate
                </button>

                {/* Invite Partner Option */}
                <button
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setInviteType('PARTNER');
                    setInviteModalOpen(true);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: C.text,
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left'
                  }}
                >
                  <FaHandshake style={{ color: '#F59E0B', fontSize: '15px' }} /> Invite Partner / DSA
                </button>
                </>)}

                <Link
                  to="/employee/kyc"
                  onClick={() => setProfileMenuOpen(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 700,
                    color: C.text,
                    textDecoration: 'none',
                    background: location.pathname === '/employee/kyc' ? C.bgSecondary : 'transparent'
                  }}
                >
                  <FaCheckCircle style={{ color: '#10B981', fontSize: '15px' }} /> KYC & Verification
                </Link>

                <div style={{ height: '1px', background: C.border, margin: '4px 0' }} />

                <button
                  onClick={() => { setProfileMenuOpen(false); handleLogout(); }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 800,
                    color: '#EF4444',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left'
                  }}
                >
                  <FaSignOutAlt style={{ fontSize: '14px' }} /> Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

        {/* Page Content Rendered Here */}
        {(() => {
          const isMessenger = location.pathname.includes('/messenger');
          return (
            <main style={{ 
              flex: 1, 
              overflowY: isMessenger ? 'hidden' : 'auto', 
              padding: isMessenger 
                ? (isMobile ? '0 0 calc(74px + env(safe-area-inset-bottom, 0px)) 0' : 0)
                : (isMobile ? '16px 12px calc(80px + env(safe-area-inset-bottom, 0px))' : '24px'), 
              boxSizing: 'border-box',
              display: isMessenger ? 'flex' : 'block',
              flexDirection: 'column'
            }}>
              {isCheckpointLocked && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '12px 16px',
                  marginBottom: '16px',
                  borderRadius: '12px',
                  background: '#FFF7ED',
                  border: '1.5px solid #FDBA74',
                  color: '#9A3412',
                  fontSize: '14px',
                  fontWeight: 700,
                  lineHeight: 1.4
                }}>
                  <FaTasks style={{ flexShrink: 0, fontSize: '18px' }} />
                  <span>
                    Please update your task — the {checkpointLock.checkpointLabel} checkpoint
                    {checkpointLock.lockTimeLabel ? ` (locked since ${checkpointLock.lockTimeLabel} IST)` : ''} is
                    pending. All sections are locked until you submit your progress on Update Tasks.
                  </span>
                </div>
              )}
              {!isMessenger && !isOnboarding && <AnnouncementBanner />}
              {isOnboarding && !isOnboardingAllowedPath
                ? <Navigate to="/employee/kyc" replace />
                : <Outlet />}
            </main>
          );
        })()}
      </div>

      {/* Invite Modal */}
      {inviteModalOpen && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
          zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
        }}>
          <div style={{
            background: C.card, border: `1px solid ${C.border}`, borderRadius: '24px',
            width: '100%', maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto', padding: isMobile ? '20px 16px' : '28px', boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            position: 'relative'
          }}>
            <button 
              onClick={() => setInviteModalOpen(false)}
              style={{
                position: 'absolute', top: '20px', right: '20px', background: C.bgSecondary,
                border: `1px solid ${C.border}`, borderRadius: '50%', width: '32px', height: '32px',
                display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: C.textMid
              }}
            >
              <FaTimes />
            </button>

            {/* Type Switcher Tabs */}
            <div style={{ display: 'flex', gap: '10px', marginBottom: '20px', background: C.bgSecondary, padding: '4px', borderRadius: '12px', border: `1px solid ${C.border}` }}>
              <button
                onClick={() => setInviteType('EMPLOYEE')}
                style={{
                  flex: 1, padding: '10px', borderRadius: '8px', fontSize: '13px', fontWeight: 800,
                  border: 'none', cursor: 'pointer',
                  background: inviteType === 'EMPLOYEE' ? (C.employeePrimary || '#047857') : 'transparent',
                  color: inviteType === 'EMPLOYEE' ? '#ffffff' : C.textMid
                }}
              >
                <FaUserPlus style={{ marginRight: '6px' }} /> Invite Employee
              </button>

              <button
                onClick={() => setInviteType('PARTNER')}
                style={{
                  flex: 1, padding: '10px', borderRadius: '8px', fontSize: '13px', fontWeight: 800,
                  border: 'none', cursor: 'pointer',
                  background: inviteType === 'PARTNER' ? '#F59E0B' : 'transparent',
                  color: inviteType === 'PARTNER' ? '#ffffff' : C.textMid
                }}
              >
                <FaHandshake style={{ marginRight: '6px' }} /> Invite Partner
              </button>
            </div>

            <h3 style={{ fontSize: '20px', fontWeight: 900, color: C.text, margin: '0 0 6px 0' }}>
              {inviteType === 'EMPLOYEE' ? 'Invite Candidate / Employee' : 'Invite Partner / DSA'}
            </h3>
            <p style={{ fontSize: '13px', color: C.textMid, margin: '0 0 20px 0', lineHeight: 1.5 }}>
              {inviteType === 'EMPLOYEE' 
                ? 'Share this link to register new candidate employees. Your referral ID will be tracked automatically upon registration.' 
                : 'Share this link to onboard new financial partners/DSAs under your referral network.'}
            </p>

            {/* Referral Code Badge */}
            <div style={{ background: `${C.teal}15`, border: `1px solid ${C.teal}30`, padding: '12px 16px', borderRadius: '12px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 700, color: C.textMid }}>Your Official Referral ID:</span>
              <strong style={{ fontSize: '15px', fontWeight: 900, color: C.teal }}>{empCode || 'GKP-EMP'}</strong>
            </div>

            {/* Referral Link Field */}
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px', color: C.text }}>
                {inviteType === 'EMPLOYEE' ? 'Careers Register Form Link:' : 'Partner Register Form Link:'}
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input 
                  type="text" 
                  readOnly 
                  value={currentInviteLink}
                  style={{
                    flex: 1, padding: '12px 14px', borderRadius: '12px', border: `1px solid ${C.border}`,
                    background: C.bgSecondary, color: C.text, fontSize: '13px', fontWeight: 600
                  }}
                />
                <button
                  onClick={() => handleCopyLink(currentInviteLink)}
                  style={{
                    background: C.employeePrimary || '#047857', color: '#ffffff', border: 'none',
                    padding: '0 18px', borderRadius: '12px', fontSize: '13px', fontWeight: 800,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                  }}
                >
                  <FaCopy /> Copy
                </button>
              </div>
              {copiedMsg && (
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#10B981', marginTop: '6px' }}>
                  ✓ {copiedMsg}
                </div>
              )}
            </div>

            {/* Share Actions */}
            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={() => handleShareWhatsApp(currentInviteLink, inviteType === 'EMPLOYEE' ? 'Candidate Employee' : 'Partner')}
                style={{
                  flex: 1, background: '#25D366', color: '#ffffff', border: 'none',
                  padding: '12px', borderRadius: '12px', fontSize: '14px', fontWeight: 800,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
                }}
              >
                <FaShareAlt /> Share on WhatsApp
              </button>
              <button
                onClick={() => setInviteModalOpen(false)}
                style={{
                  background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text,
                  padding: '12px 20px', borderRadius: '12px', fontSize: '14px', fontWeight: 700, cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <EmployeeForcePasswordModal isOpen={!!user?.must_change_password} onClose={() => {}} />
      {!isOnboarding && <EmployeeMobileBottomNav />}
      <Chatbot />
      </div>
    </ThemeScope>
  );
}
