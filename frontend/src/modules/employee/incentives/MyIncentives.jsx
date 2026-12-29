import React, { useState, useEffect } from 'react';
import { kpiCardProps, kpiCardStyle } from '../../../utils/kpiCard';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTheme } from '../../../contexts/ThemeContext';
import { FaArrowLeft, FaCoins, FaClock, FaCheckCircle, FaMoneyBillWave, FaShieldAlt } from 'react-icons/fa';
import api from '../../../services/api';

import MonthlyIncentiveReportView from './MonthlyIncentiveReportView';
import { monthLabel } from './salaryIncentive';

export default function MyIncentives() {
  const { C } = useTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams(); // ?month=YYYY-MM, e.g. from My Salary

  const [activeView, setActiveView] = useState('monthly'); // 'monthly' or 'all'
  const [transactions, setTransactions] = useState([]);
  const [stats, setStats] = useState({ total_paid: 0, pending_incentive: 0, total_leads_converted: 0 });
  const [loading, setLoading] = useState(true);
  const [kpiFilter, setKpiFilter] = useState('');

  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Same status groups the totals are calculated with
  const visibleTransactions = transactions.filter(tx => {
    const st = String(tx.status || '').toUpperCase();
    if (kpiFilter === 'released') return ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'].includes(st);
    if (kpiFilter === 'pending') return ['PENDING', 'HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING', 'IN_REVIEW'].includes(st);
    return true;
  });

  const fetchIncentives = async () => {
    setLoading(true);
    try {
      const res = await api.get('/employee/incentives');
      if (res.data?.success) {
        setTransactions(res.data.transactions || []);
        setStats(res.data.stats || {});
      }
    } catch (err) {
      console.error('Fetch employee incentives error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncentives();
  }, []);

  const formatINR = (amt) => {
    const val = parseFloat(amt || 0);
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);
  };

  const renderStatusBadge = (st) => {
    const s = String(st || 'PENDING').toUpperCase();
    if (['PAID', 'COMPLETED', 'RELEASE', 'RELEASED'].includes(s)) {
      return <span style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 800, background: '#10B98120', color: '#10B981', border: '1px solid #10B98140' }}>RELEASED</span>;
    } else if (['PENDING', 'HOLD', 'ON_HOLD', 'HELD', 'HELD_APPFILE_PENDING', 'HELD_TARGET_PENDING'].includes(s)) {
      return <span style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 800, background: '#F59E0B20', color: '#F59E0B', border: '1px solid #F59E0B40' }}>PENDING</span>;
    } else if (s === 'IN_REVIEW') {
      return <span style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 800, background: '#10b98120', color: '#10b981', border: '1px solid #10b98140' }}>IN REVIEW</span>;
    } else {
      return <span style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '11px', fontWeight: 800, background: '#EF444420', color: '#EF4444', border: '1px solid #EF444440' }}>REJECTED</span>;
    }
  };

  return (
    <div style={{ background: C.bg, minHeight: '100vh', padding: isMobile ? '16px 8px 60px' : '32px 24px 80px', fontFamily: "'Inter', sans-serif", color: C.text }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button 
              onClick={() => navigate('/employee/dashboard')} 
              style={{ 
                background: C.card, border: `1px solid ${C.border}`, borderRadius: '50%', 
                width: '38px', height: '38px', display: 'flex', alignItems: 'center', 
                justifyContent: 'center', cursor: 'pointer', color: C.textMid, flexShrink: 0 
              }}
            >
              <FaArrowLeft />
            </button>
            <div>
              <span style={{ fontSize: '11px', fontWeight: 800, color: C.teal, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Financial Ledger</span>
              <h1 style={{ fontSize: isMobile ? '20px' : '26px', fontWeight: 900, color: C.text, margin: 0 }}>My Incentives & Earnings</h1>
            </div>
          </div>

          <button
            onClick={() => navigate('/employee/wallet')}
            style={{ marginLeft: 'auto', padding: '10px 16px', borderRadius: '12px', border: 'none', background: C.teal, color: '#FFF', fontSize: '13px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', width: isMobile ? '100%' : 'auto' }}
          >
            <FaMoneyBillWave /> My Wallet & Withdraw
          </button>

          {/* View Switcher */}
          <div style={{ display: 'flex', gap: '6px', background: C.card, padding: '4px', borderRadius: '12px', border: `1px solid ${C.border}`, flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
            <button
              onClick={() => setActiveView('monthly')}
              style={{
                flex: isMobile ? 1 : 'none',
                padding: '8px 14px', borderRadius: '9px', border: 'none',
                background: activeView === 'monthly' ? C.teal : 'transparent',
                color: activeView === 'monthly' ? '#FFF' : C.textMid,
                fontSize: isMobile ? '12px' : '13px', fontWeight: 800, cursor: 'pointer',
                transition: 'all 0.2s ease',
                textAlign: 'center'
              }}
            >
              🗓️ Monthly Audit
            </button>
            <button
              onClick={() => setActiveView('all')}
              style={{
                flex: isMobile ? 1 : 'none',
                padding: '8px 14px', borderRadius: '9px', border: 'none',
                background: activeView === 'all' ? C.teal : 'transparent',
                color: activeView === 'all' ? '#FFF' : C.textMid,
                fontSize: isMobile ? '12px' : '13px', fontWeight: 800, cursor: 'pointer',
                transition: 'all 0.2s ease',
                textAlign: 'center'
              }}
            >
              📜 Ledger
            </button>
          </div>
        </div>

        {activeView === 'monthly' ? (
          <MonthlyIncentiveReportView initialMonth={searchParams.get('month')} />
        ) : (
          <>

        {/* Stats Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', marginBottom: '32px' }}>
          
          <div {...kpiCardProps(kpiFilter === 'released', () => setKpiFilter('released'))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', padding: '20px', display: 'flex', alignItems: 'center', gap: '16px', ...kpiCardStyle(kpiFilter === 'released', '#10B981') }}>
            <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: `${C.teal}15`, color: C.teal, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px' }}>
              <FaCoins />
            </div>
            <div>
              <span style={{ fontSize: '12px', color: C.textMid, fontWeight: 700, display: 'block' }}>Total Released</span>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#10B981' }}>{formatINR(stats.total_paid)}</div>
            </div>
          </div>

          <div {...kpiCardProps(kpiFilter === 'pending', () => setKpiFilter('pending'))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', padding: '20px', display: 'flex', alignItems: 'center', gap: '16px', ...kpiCardStyle(kpiFilter === 'pending', '#F59E0B') }}>
            <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#F59E0B15', color: '#F59E0B', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px' }}>
              <FaClock />
            </div>
            <div>
              <span style={{ fontSize: '12px', color: C.textMid, fontWeight: 700, display: 'block' }}>Pending Incentives</span>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#F59E0B' }}>{formatINR(stats.pending_incentive)}</div>
            </div>
          </div>

          <div {...kpiCardProps(kpiFilter === '', () => setKpiFilter(''))} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', padding: '20px', display: 'flex', alignItems: 'center', gap: '16px', ...kpiCardStyle(kpiFilter === '', C.teal) }}>
            <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#10b98115', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px' }}>
              <FaCheckCircle />
            </div>
            <div>
              <span style={{ fontSize: '12px', color: C.textMid, fontWeight: 700, display: 'block' }}>Leads Converted</span>
              <div style={{ fontSize: '22px', fontWeight: 900, color: C.text }}>{stats.total_leads_converted || transactions.length}</div>
            </div>
          </div>

        </div>

        {transactions.some((tx) => tx.incentive_month_key) && (
          <p style={{ margin: '-14px 0 20px', fontSize: '12.5px', color: C.textMid }}>
            Entries marked “With salary” are paid in that month's salary, not in the wallet.
          </p>
        )}

        {/* Transactions Table */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.02)' }}>
          <div style={{ padding: '20px', borderBottom: `1px solid ${C.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 800, margin: 0, color: C.text }}>Incentive Transactions Ledger</h3>
            <span style={{ fontSize: '12px', color: C.textMid, fontWeight: 600 }}>{visibleTransactions.length} Total Entries</span>
          </div>

          {loading ? (
            <div style={{ padding: '60px', textAlign: 'center', color: C.textMid }}>Loading transactions...</div>
          ) : visibleTransactions.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center', color: C.textMid }}>
              <p style={{ margin: 0, fontSize: '14px', fontWeight: 700 }}>No incentive transactions recorded yet.</p>
              <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: C.textLight }}>Your earned incentives will automatically appear here once approved.</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
                <thead>
                  <tr style={{ background: C.bgSecondary, borderBottom: `1px solid ${C.border}`, color: C.textMid, fontWeight: 700 }}>
                    <th style={{ padding: '14px 20px' }}>App / Customer</th>
                    <th style={{ padding: '14px 20px' }}>Product</th>
                    <th style={{ padding: '14px 20px', textAlign: 'right' }}>Incentive Amount</th>
                    <th style={{ padding: '14px 20px', textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '14px 20px' }}>Payment Ref / Date</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTransactions.map((tx, idx) => (
                    <tr key={tx.id || idx} style={{ borderBottom: `1px solid ${C.border}` }}>
                      <td style={{ padding: '14px 20px' }}>
                        <span style={{ fontWeight: 800, color: C.text, display: 'block' }}>{tx.customer_name || 'Customer Lead'}</span>
                        <span style={{ fontSize: '11px', color: C.textLight }}>{tx.transaction_type === 'TEAM' ? 'Own + team cards' : `App: ${tx.app_number || 'N/A'}`}</span>
                      </td>
                      <td style={{ padding: '14px 20px', fontWeight: 600, color: C.text }}>
                        {tx.transaction_type === 'TEAM' ? (tx.bank_name || 'Bank') : (tx.product_name || 'Financial Product')}
                        {tx.transaction_type !== 'TEAM' && tx.bank_name && <span style={{ display: 'block', fontSize: '11px', color: C.textMid }}>{tx.bank_name}</span>}
                      </td>
                      <td style={{ padding: '14px 20px', textAlign: 'right', fontWeight: 900, color: C.teal }}>{formatINR(tx.amount)}</td>
                      <td style={{ padding: '14px 20px', textAlign: 'center' }}>{renderStatusBadge(tx.status)}</td>
                      <td style={{ padding: '14px 20px', color: C.textMid, fontSize: '12px' }}>
                        <span style={{ display: 'block', fontWeight: 600, color: C.text }}>{tx.created_at ? new Date(tx.created_at).toLocaleDateString() : 'N/A'}</span>
                        {tx.incentive_month_key && <span style={{ display: 'block', fontSize: '11px' }}>With salary: {monthLabel(tx.payout_month_key || tx.incentive_month_key)}</span>}
                        {tx.payout_month_key && tx.payout_month_key !== tx.incentive_month_key && <span style={{ display: 'block', fontSize: '11px' }}>Earned in: {monthLabel(tx.incentive_month_key)}</span>}
                        {tx.payment_reference && <span style={{ fontSize: '11px', color: C.teal }}>Ref: {tx.payment_reference}</span>}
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
      </div>
    </div>
  );
}
