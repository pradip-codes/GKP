import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../../../contexts/ThemeContext';
import {
  FaBuilding, FaArrowRight, FaArrowLeft, FaExternalLinkAlt,
  FaGift, FaRupeeSign, FaFileInvoiceDollar, FaFolderOpen, FaChartBar, FaAward
} from 'react-icons/fa';
import LoadingLogo from '../../../components/Loader/LoadingLogo';

// Lazy load the HR modules
const PromotionRequestPage = React.lazy(() => import('../../promotions/PromotionRequestPage'));
const MyIncentives = React.lazy(() => import('../incentives/MyIncentives'));
const EmployeeMySalary = React.lazy(() => import('../payroll/EmployeeMySalary'));
const EmployeePayslip = React.lazy(() => import('../payroll/EmployeePayslip'));
const EmployeeDocumentsReports = React.lazy(() => import('../payroll/EmployeeDocumentsReports'));
const EmployeeSalesReports = React.lazy(() => import('../reports/EmployeeSalesReports'));

// HR Department Modules
const hrDepartmentModules = [
  {
    id: 'promotion',
    title: 'Promotion Request',
    desc: 'Promotion rule, your eligibility, new requests & their status',
    icon: FaAward,
    color: '#0D9488',
    bg: '#CCFBF1',
    route: '/employee/hr/promotions'
  },
  {
    id: 'incentive',
    title: 'My Incentive',
    desc: 'Earnings, contests, bonus ledger & commission payouts',
    icon: FaGift,
    color: '#10B981',
    bg: '#D1FAE5',
    route: '/employee/incentives'
  },
  {
    id: 'salary',
    title: 'My Salary',
    desc: 'Monthly salary structure, base pay, earnings & deductions',
    icon: FaRupeeSign,
    color: '#059669',
    bg: '#E8F7EF',
    route: '/employee/salary'
  },
  {
    id: 'payslip',
    title: 'Payslip',
    desc: 'Download, print & view official monthly salary payslips',
    icon: FaFileInvoiceDollar,
    color: '#10b981',
    bg: '#EAF2FF',
    route: '/employee/payslip'
  },
  {
    id: 'document',
    title: 'Document',
    desc: 'Payroll documents, PF statements, tax Form-16 & HR certificates',
    icon: FaFolderOpen,
    color: '#059669',
    bg: '#ECFDF5',
    route: '/employee/documents'
  },
  {
    id: 'report',
    title: 'Report',
    desc: 'Sales performance reports, card sales & operational insights',
    icon: FaChartBar,
    color: '#F59E0B',
    bg: '#FFF1DF',
    route: '/employee/sales-reports'
  }
];

export default function EmployeeHrDepartment() {
  const { C, isDark } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);
  const isMobile = windowWidth < 768;
  const isTablet = windowWidth >= 768 && windowWidth < 1024;

  const [activeHrModule, setActiveHrModule] = useState(() => {
    try {
      const params = new URLSearchParams(location.search);
      return params.get('module') || null;
    } catch (_) {
      return null;
    }
  });

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Keep module selection in sync with ?module= query param
  useEffect(() => {
    try {
      const params = new URLSearchParams(location.search);
      const mod = params.get('module');
      if (mod) setActiveHrModule(mod);
    } catch (_) {}
  }, [location.search]);

  return (
    <div style={{ padding: isMobile ? '16px 12px' : '28px 30px', maxWidth: 1200, margin: '0 auto', width: '100%' }}>
      {/* Page Header */}
      <header style={{ marginBottom: 22, display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
        <div style={{
          width: isMobile ? '46px' : '54px',
          height: isMobile ? '46px' : '54px',
          borderRadius: '16px',
          background: 'linear-gradient(135deg, #008A60 0%, #047857 100%)',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: isMobile ? '20px' : '24px',
          flexShrink: 0,
          boxShadow: '0 4px 14px rgba(0, 138, 96, 0.3)'
        }}>
          <FaBuilding />
        </div>
        <div>
          <div style={{ color: C.employeePrimary || C.teal || '#0F766E', fontSize: 12, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase' }}>
            Employee Self-Service
          </div>
          <h1 style={{ color: C.text, fontSize: isMobile ? '22px' : '28px', fontWeight: 900, margin: '4px 0 2px' }}>
            HR Department
          </h1>
          <p style={{ color: C.textMid, margin: 0, fontSize: '13px' }}>
            Promotion requests, incentives, salary, payslips, documents &amp; reports — all {hrDepartmentModules.length} modules in one place.
          </p>
        </div>
      </header>

      <div style={{
        background: C.card,
        border: `1.5px solid ${C.border}`,
        borderRadius: '20px',
        padding: isMobile ? '18px 14px' : '26px 28px',
        boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)'
      }}>
        {/* Tab Navigation across the modules */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          overflowX: 'auto',
          paddingBottom: '12px',
          marginBottom: '20px',
          scrollbarWidth: 'none'
        }}>
          <button
            type="button"
            onClick={() => setActiveHrModule(null)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '10px',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
              border: activeHrModule === null ? `1.5px solid ${C.teal || '#008A60'}` : `1px solid ${C.border}`,
              background: activeHrModule === null ? (isDark ? 'rgba(0, 212, 170, 0.15)' : '#E6F4EA') : C.bgSecondary,
              color: activeHrModule === null ? (isDark ? '#00D4AA' : '#008A60') : C.text,
              whiteSpace: 'nowrap',
              transition: 'all 0.2s ease'
            }}
          >
            <FaBuilding size={13} />
            <span>All {hrDepartmentModules.length} Modules</span>
          </button>

          {hrDepartmentModules.map((mod) => {
            const isSelected = activeHrModule === mod.id;
            const ModIcon = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveHrModule(mod.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 16px',
                  borderRadius: '10px',
                  fontSize: '13px',
                  fontWeight: isSelected ? 800 : 600,
                  cursor: 'pointer',
                  border: isSelected ? `1.5px solid ${mod.color}` : `1px solid ${C.border}`,
                  background: isSelected ? (isDark ? `${mod.color}25` : mod.bg) : C.bgSecondary,
                  color: isSelected ? mod.color : C.text,
                  whiteSpace: 'nowrap',
                  transition: 'all 0.2s ease'
                }}
              >
                <ModIcon size={14} style={{ color: isSelected ? mod.color : C.textMid }} />
                <span>{mod.title}</span>
              </button>
            );
          })}
        </div>

        {/* Module Cards Grid View (when activeHrModule === null) */}
        {activeHrModule === null ? (
          <div style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr' : (isTablet ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)'),
            gap: isMobile ? '12px' : '16px'
          }}>
            {hrDepartmentModules.map((mod, idx) => {
              const ModIcon = mod.icon;
              return (
                <div
                  key={mod.id}
                  onClick={() => setActiveHrModule(mod.id)}
                  style={{
                    background: isDark ? '#1E293B' : '#FFFFFF',
                    border: `1px solid ${C.border}`,
                    borderRadius: '16px',
                    padding: isMobile ? '16px' : '20px',
                    cursor: 'pointer',
                    transition: 'all 0.25s ease',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    boxShadow: '0 4px 14px rgba(16, 24, 40, 0.04)'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-3px)';
                    e.currentTarget.style.borderColor = mod.color;
                    e.currentTarget.style.boxShadow = `0 8px 24px ${mod.color}20`;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.borderColor = C.border;
                    e.currentTarget.style.boxShadow = '0 4px 14px rgba(16, 24, 40, 0.04)';
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                      <div style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '14px',
                        background: isDark ? `${mod.color}25` : mod.bg,
                        color: mod.color,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '20px'
                      }}>
                        <ModIcon />
                      </div>
                      <span style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: '8px',
                        background: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9',
                        color: C.textMid
                      }}>
                        Module {idx + 1}
                      </span>
                    </div>

                    <h3 style={{ fontSize: '16px', fontWeight: 800, margin: '0 0 6px 0', color: C.text }}>
                      {mod.title}
                    </h3>
                    <p style={{ fontSize: '13px', color: C.textMid, margin: '0 0 16px 0', lineHeight: 1.4 }}>
                      {mod.desc}
                    </p>
                  </div>

                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderTop: `1px solid ${C.border}`,
                    paddingTop: '12px'
                  }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: mod.color, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      View Module <FaArrowRight size={11} />
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(mod.route);
                      }}
                      title="Open in Dedicated Full Page"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: C.textLight,
                        cursor: 'pointer',
                        fontSize: '12px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 6px'
                      }}
                    >
                      <FaExternalLinkAlt size={10} /> Full Page
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Selected Module View - Rendering the existing component directly inside HR Department */
          <div style={{
            background: isDark ? '#0F172A' : '#FAFAFA',
            border: `1px solid ${C.border}`,
            borderRadius: '16px',
            padding: isMobile ? '12px 8px' : '20px',
            boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.03)'
          }}>
            {/* Module Header Bar */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '16px',
              paddingBottom: '12px',
              borderBottom: `1px solid ${C.border}`,
              flexWrap: 'wrap',
              gap: '10px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setActiveHrModule(null)}
                  style={{
                    background: C.card,
                    border: `1px solid ${C.border}`,
                    color: C.text,
                    padding: '6px 12px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <FaArrowLeft size={10} /> Back to Modules
                </button>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: C.text }}>
                  {hrDepartmentModules.find(m => m.id === activeHrModule)?.title}
                </h3>
              </div>
            </div>

            {/* Render the Existing Component */}
            <React.Suspense fallback={
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '300px' }}>
                <LoadingLogo size={80} />
              </div>
            }>
              {activeHrModule === 'promotion' && <PromotionRequestPage />}
              {activeHrModule === 'incentive' && <MyIncentives />}
              {activeHrModule === 'salary' && <EmployeeMySalary />}
              {activeHrModule === 'payslip' && <EmployeePayslip />}
              {activeHrModule === 'document' && <EmployeeDocumentsReports />}
              {activeHrModule === 'report' && <EmployeeSalesReports />}
            </React.Suspense>
          </div>
        )}
      </div>
    </div>
  );
}
