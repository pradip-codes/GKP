import React, { useState, useEffect } from 'react';
import { formatContestEnd } from '../../../utils/contestTime';
import { useTheme } from '../../../contexts/ThemeContext';
import { 
  HiOutlineTrophy, 
  HiOutlineMagnifyingGlass, 
  HiOutlineCalendar, 
  HiOutlineCheckCircle, 
  HiOutlineClock,
  HiOutlineSparkles,
  HiOutlineInformationCircle,
  HiOutlineXMark,
  HiOutlineFire,
  HiOutlineArrowLeft,
  HiOutlineMagnifyingGlassPlus
} from 'react-icons/hi2';
import PartnerBannerCarousel from '../../../components/PartnerBannerCarousel';
import api from '../../../services/api';
import { getImageUrl } from '../../../config/api';

const DEFAULT_CONTEST_BANNER = 'https://images.unsplash.com/photo-1559526324-4b87b5e36e44?auto=format&fit=crop&w=1200&q=80';

export default function EmployeeContests() {
  const { C, isDark } = useTheme();
  const [activeTab, setActiveTab] = useState('ACTIVE'); // 'ACTIVE', 'UPCOMING', 'COMPLETED'
  const [searchQuery, setSearchQuery] = useState('');
  const [contests, setContests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedContest, setSelectedContest] = useState(null);
  const [descExpanded, setDescExpanded] = useState(false);
  const [zoomImage, setZoomImage] = useState(null);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    fetchContests();
  }, []);

  const fetchContests = async () => {
    setLoading(true);
    try {
      const res = await api.get('/contests');
      if (res.data?.success) {
        setContests(res.data.data || []);
      } else {
        setContests([]);
      }
    } catch (err) {
      console.warn('Failed to load contests:', err);
      setContests([]);
    } finally {
      setLoading(false);
    }
  };

  // Helper to determine status tab
  const getContestCategory = (contest) => {
    const now = new Date();
    const start = new Date(contest.start_date);
    const end = new Date(contest.end_date);

    if (contest.status === 'COMPLETED' || now > end) return 'COMPLETED';
    if (contest.status === 'UPCOMING' || now < start) return 'UPCOMING';
    return 'ACTIVE';
  };

  const filteredContests = (Array.isArray(contests) ? contests : []).filter((c) => {
    const category = getContestCategory(c);
    const matchesTab = category === activeTab;
    const matchesSearch = 
      c.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.short_description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.department_id?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesTab && matchesSearch;
  });

  const getDaysRemaining = (endDateStr) => {
    const diffMs = new Date(endDateStr) - new Date();
    const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    if (days < 0) return 'Ended';
    if (days === 0) return 'Ends Today';
    return `${days} Days Left`;
  };

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', paddingBottom: '40px' }}>
      
      {/* ── Top Header Banner ── */}
      <div
        style={{
          background: isDark
            ? 'linear-gradient(135deg, #047857 0%, #1E293B 100%)'
            : 'linear-gradient(135deg, #047857 0%, #059669 100%)',
          borderRadius: '20px',
          padding: '24px 28px',
          color: '#FFFFFF',
          marginBottom: '24px',
          boxShadow: '0 10px 25px rgba(15, 118, 110, 0.25)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <div style={{ background: 'rgba(255,255,255,0.2)', padding: '8px', borderRadius: '12px', display: 'flex' }}>
              <HiOutlineTrophy size={24} color="#F59E0B" />
            </div>
            <h1 style={{ fontSize: '24px', fontWeight: 900, margin: 0, letterSpacing: '-0.5px' }}>
              Employee Contests
            </h1>
          </div>
          <p style={{ margin: 0, fontSize: '13.5px', opacity: 0.9, fontWeight: 500 }}>
            Participate • Achieve Targets • Earn Rewards & Recognition
          </p>
        </div>

        {/* Search Input */}
        <div style={{ position: 'relative', width: isMobile ? '100%' : '280px' }}>
          <HiOutlineMagnifyingGlass
            size={18}
            style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }}
          />
          <input
            type="text"
            placeholder="Search contests..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '10px 14px 10px 38px',
              borderRadius: '12px',
              border: 'none',
              background: isDark ? 'rgba(15, 23, 42, 0.6)' : 'rgba(255, 255, 255, 0.9)',
              color: isDark ? '#F8FAFC' : '#0F172A',
              fontSize: '13px',
              outline: 'none',
              backdropFilter: 'blur(4px)'
            }}
          />
        </div>
      </div>

      {/* ── Employee Top Banner Carousel ── */}
      <div style={{ marginBottom: '28px' }}>
        <PartnerBannerCarousel targetPanel="employee" />
      </div>

      {/* ── Contest Status Tabs ── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          borderBottom: `2px solid ${isDark ? '#334155' : '#E2E8F0'}`,
          paddingBottom: '12px',
          marginBottom: '24px',
          overflowX: 'auto'
        }}
      >
        {[
          { id: 'ACTIVE', label: 'Active Contests', icon: <HiOutlineFire color="#EF4444" /> },
          { id: 'UPCOMING', label: 'Upcoming Contests', icon: <HiOutlineClock color="#F59E0B" /> },
          { id: 'COMPLETED', label: 'Completed Contests', icon: <HiOutlineCheckCircle color="#10B981" /> }
        ].map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 18px',
                borderRadius: '12px',
                border: 'none',
                background: isActive ? (C.employeePrimary || '#047857') : 'transparent',
                color: isActive ? '#FFFFFF' : (isDark ? '#94A3B8' : '#64748B'),
                fontSize: '13.5px',
                fontWeight: isActive ? 800 : 600,
                cursor: 'pointer',
                transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                whiteSpace: 'nowrap'
              }}
            >
              <span style={{ fontSize: '16px' }}>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ── Contests Grid ── */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: isDark ? '#94A3B8' : '#64748B' }}>
          <div style={{ fontSize: '15px', fontWeight: 600 }}>Loading active contests...</div>
        </div>
      ) : filteredContests.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '60px 20px',
            background: C.card,
            borderRadius: '16px',
            border: `1px solid ${C.border}`,
            color: isDark ? '#94A3B8' : '#64748B'
          }}
        >
          <HiOutlineTrophy size={48} style={{ opacity: 0.3, marginBottom: '12px' }} />
          <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 6px 0', color: C.text }}>
            No {activeTab.toLowerCase()} contests found
          </h3>
          <p style={{ fontSize: '13px', margin: 0 }}>
            Check back soon for new contests and reward opportunities.
          </p>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(300px, 1fr))',
            gap: isMobile ? '16px' : '24px'
          }}
        >
          {filteredContests.map((contest) => {
            const progress = contest.progress || {
              current_value: 0,
              target_value: contest.target_value,
              percentage: 0,
              qualified: false,
              remaining: contest.target_value
            };

            const isCompleted = activeTab === 'COMPLETED';

            return (
              <div
                key={contest.id}
                style={{
                  background: C.card,
                  borderRadius: '18px',
                  border: `1px solid ${C.border}`,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  boxShadow: '0 4px 20px rgba(0,0,0,0.06)',
                  transition: 'transform 0.2s, box-shadow 0.2s'
                }}
              >
                {/* Contest Image Banner (layered showcase, uncropped) */}
                <div style={{ position: 'relative', width: '100%', height: '210px', background: '#0B1220', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '12px', boxSizing: 'border-box', overflow: 'hidden', borderBottom: `1px solid ${C.border}` }}>
                  <img
                    src={getImageUrl(contest.image_url) || DEFAULT_CONTEST_BANNER}
                    alt=""
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      filter: 'blur(22px)',
                      transform: 'scale(1.15)',
                      opacity: 0.35,
                      pointerEvents: 'none'
                    }}
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                  <div style={{ position: 'absolute', inset: 0, background: 'rgba(8, 15, 28, 0.56)', pointerEvents: 'none' }} />
                  <img
                    src={getImageUrl(contest.image_url) || DEFAULT_CONTEST_BANNER}
                    alt={contest.title}
                    style={{
                      position: 'relative',
                      zIndex: 1,
                      maxWidth: '100%',
                      maxHeight: '100%',
                      objectFit: 'contain',
                      borderRadius: '10px',
                      border: '1px solid rgba(251, 191, 36, 0.3)',
                      boxShadow: '0 12px 28px rgba(0, 0, 0, 0.45)'
                    }}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = DEFAULT_CONTEST_BANNER;
                    }}
                  />
                  {/* Status Overlay Badge */}
                  <div
                    style={{
                      position: 'absolute',
                      top: '12px',
                      right: '12px',
                      background: activeTab === 'ACTIVE' 
                        ? 'linear-gradient(135deg, #EF4444, #DC2626)' 
                        : activeTab === 'UPCOMING'
                        ? 'linear-gradient(135deg, #F59E0B, #D97706)'
                        : 'linear-gradient(135deg, #10B981, #059669)',
                      color: '#FFFFFF',
                      fontSize: '11px',
                      fontWeight: 800,
                      padding: '4px 10px',
                      borderRadius: '20px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.5px',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    {activeTab === 'ACTIVE' && <HiOutlineFire size={12} />}
                    {activeTab === 'ACTIVE' ? getDaysRemaining(contest.end_date) : activeTab}
                  </div>
                </div>

                {/* Card Body */}
                <div style={{ padding: '20px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <h3 style={{ fontSize: '17px', fontWeight: 800, color: C.text, margin: '0 0 8px 0', lineHeight: 1.3 }}>
                      {contest.title}
                    </h3>
                    <p style={{ fontSize: '13px', color: isDark ? '#94A3B8' : '#64748B', margin: '0 0 16px 0', lineHeight: 1.5 }}>
                      {contest.short_description || contest.description}
                    </p>

                    {/* Reward Badge */}
                    <div
                      style={{
                        background: isDark ? 'rgba(245, 158, 11, 0.1)' : '#FEF3C7',
                        border: `1px solid ${isDark ? 'rgba(245, 158, 11, 0.3)' : '#FDE68A'}`,
                        borderRadius: '12px',
                        padding: '10px 14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '16px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <HiOutlineSparkles size={18} color="#D97706" />
                        <span style={{ fontSize: '12px', fontWeight: 700, color: isDark ? '#FBBF24' : '#92400E' }}>
                          Reward Prize:
                        </span>
                      </div>
                      <span style={{ fontSize: '14px', fontWeight: 900, color: isDark ? '#FBBF24' : '#B45309' }}>
                        {contest.reward_type === 'Fixed Cash Reward' || contest.reward_type === 'Fixed Amount'
                          ? `₹${parseFloat(contest.reward_value).toLocaleString('en-IN')}`
                          : contest.reward_type}
                      </span>
                    </div>

                    {/* Progress Section */}
                    {!isCompleted && (
                      <div style={{ marginBottom: '16px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>
                          <span style={{ color: C.text }}>Your Target Progress:</span>
                          <span style={{ color: C.employeePrimary || '#047857' }}>
                            {progress.current_value} / {progress.target_value} {contest.target_unit || 'Apps'}
                          </span>
                        </div>

                        {/* Progress Bar Container */}
                        <div
                          style={{
                            width: '100%',
                            height: '10px',
                            background: isDark ? '#334155' : '#E2E8F0',
                            borderRadius: '10px',
                            overflow: 'hidden',
                            marginBottom: '6px'
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.min(100, progress.percentage)}%`,
                              background: progress.qualified
                                ? 'linear-gradient(90deg, #10B981, #059669)'
                                : 'linear-gradient(90deg, #047857, #059669)',
                              borderRadius: '10px',
                              transition: 'width 0.5s ease-out'
                            }}
                          />
                        </div>

                        {/* Remaining Target Text */}
                        <div style={{ fontSize: '11.5px', fontWeight: 600, color: progress.qualified ? '#10B981' : (isDark ? '#94A3B8' : '#64748B') }}>
                          {progress.qualified
                            ? '🎉 Target Achieved! Reward Qualified.'
                            : `${progress.remaining} more needed to reach target! (${progress.percentage}% completed)`}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* View Details Action Button */}
                  <button
                    onClick={() => {
                      setDescExpanded(false);
                      setSelectedContest(contest);
                    }}
                    style={{
                      width: '100%',
                      padding: '11px',
                      borderRadius: '12px',
                      border: 'none',
                      background: isDark ? '#334155' : '#F1F5F9',
                      color: C.text,
                      fontSize: '13px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      transition: 'background 0.2s'
                    }}
                  >
                    <HiOutlineInformationCircle size={16} /> View Contest Details
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Contest Detail Modal ── */}
      {selectedContest && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(4px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
        >
          <div
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: isMobile ? '20px' : '24px',
              width: '100%',
              maxWidth: '640px',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(0,0,0,0.3)',
              position: 'relative',
              padding: isMobile ? '18px 14px' : '24px'
            }}
          >
            {/* Close Button */}
            <button
              onClick={() => setSelectedContest(null)}
              style={{
                position: 'absolute',
                top: '20px',
                right: '20px',
                background: isDark ? '#334155' : '#E2E8F0',
                border: 'none',
                borderRadius: '50%',
                width: '32px',
                height: '32px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: C.text
              }}
            >
              <HiOutlineXMark size={20} />
            </button>

            {/* Modal Contest Header & Uncropped Poster */}
            <div style={{ marginBottom: '20px' }}>
              <h2
                style={{
                  color: C.text,
                  fontSize: '20px',
                  fontWeight: 900,
                  margin: '0 0 12px 0',
                  paddingRight: '36px'
                }}
              >
                {selectedContest.title}
              </h2>
              <div style={{
                position: 'relative',
                borderRadius: '14px',
                overflow: 'hidden',
                background: '#0B1220',
                border: `1px solid ${C.border}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '16px'
              }}>
                <img
                  src={getImageUrl(selectedContest.image_url) || DEFAULT_CONTEST_BANNER}
                  alt=""
                  aria-hidden="true"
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
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
                <div style={{ position: 'absolute', inset: 0, background: 'rgba(8, 15, 28, 0.58)', pointerEvents: 'none' }} />
                <div
                  onClick={() => setZoomImage({ url: getImageUrl(selectedContest.image_url) || DEFAULT_CONTEST_BANNER, title: selectedContest.title })}
                  title="Click to view full size"
                  style={{
                    position: 'relative',
                    zIndex: 1,
                    cursor: 'zoom-in',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    border: '1px solid rgba(251, 191, 36, 0.35)',
                    boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)',
                    maxWidth: '100%'
                  }}
                >
                  <img
                    src={getImageUrl(selectedContest.image_url) || DEFAULT_CONTEST_BANNER}
                    alt={selectedContest.title}
                    style={{ width: '100%', maxHeight: '360px', objectFit: 'contain', display: 'block' }}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = DEFAULT_CONTEST_BANNER;
                    }}
                  />
                  <div style={{
                    position: 'absolute',
                    bottom: '8px',
                    right: '8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 10px',
                    borderRadius: '20px',
                    background: 'rgba(15, 23, 42, 0.78)',
                    border: '1px solid rgba(255,255,255,0.2)',
                    color: '#F8FAFC',
                    fontSize: '10.5px',
                    fontWeight: 700
                  }}>
                    <HiOutlineMagnifyingGlassPlus size={13} />
                    Click to view full size
                  </div>
                </div>
              </div>
            </div>

            {/* Contest Overview */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <h4 style={{ fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', color: isDark ? '#94A3B8' : '#64748B', margin: '0 0 6px 0' }}>
                  Contest Description & Rules
                </h4>
                {(() => {
                  const descText = String(selectedContest.description || selectedContest.short_description || '');
                  const isLong = descText.length > 220 || descText.split('\n').length > 4;
                  const collapsed = isLong && !descExpanded;
                  return (
                    <>
                      <div style={{ position: 'relative' }}>
                        <p style={{
                          fontSize: '14px',
                          color: C.text,
                          margin: 0,
                          lineHeight: 1.65,
                          whiteSpace: 'pre-wrap',
                          ...(collapsed ? {
                            maxHeight: '108px',
                            overflow: 'hidden',
                            display: '-webkit-box',
                            WebkitLineClamp: 5,
                            WebkitBoxOrient: 'vertical'
                          } : {})
                        }}>
                          {descText}
                        </p>
                        {collapsed && (
                          <div style={{
                            position: 'absolute',
                            bottom: 0,
                            left: 0,
                            right: 0,
                            height: '28px',
                            background: `linear-gradient(to bottom, transparent, ${C.card})`,
                            pointerEvents: 'none'
                          }} />
                        )}
                      </div>
                      {isLong && (
                        <button
                          type="button"
                          onClick={() => setDescExpanded(prev => !prev)}
                          style={{
                            marginTop: '6px',
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            color: '#10B981',
                            fontSize: '12.5px',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                        >
                          {descExpanded ? 'View Less ▲' : 'View More ▼'}
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Contest Key Details Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, 1fr)',
                  gap: '12px',
                  background: isDark ? '#1E293B' : '#F8FAFC',
                  padding: isMobile ? '12px' : '16px',
                  borderRadius: '16px',
                  border: `1px solid ${C.border}`
                }}
              >
                <div>
                  <span style={{ fontSize: '11.5px', color: isDark ? '#94A3B8' : '#64748B', display: 'block' }}>Target Goal:</span>
                  <strong style={{ fontSize: '14px', color: C.text }}>
                    {selectedContest.target_value} {selectedContest.target_unit || 'Approved Apps'}
                  </strong>
                </div>

                <div>
                  <span style={{ fontSize: '11.5px', color: isDark ? '#94A3B8' : '#64748B', display: 'block' }}>Reward Prize:</span>
                  <strong style={{ fontSize: '14px', color: '#10B981' }}>
                    {selectedContest.reward_type === 'Fixed Cash Reward' || selectedContest.reward_type === 'Fixed Amount'
                      ? `₹${parseFloat(selectedContest.reward_value).toLocaleString('en-IN')}`
                      : selectedContest.reward_value}
                  </strong>
                </div>

                <div>
                  <span style={{ fontSize: '11.5px', color: isDark ? '#94A3B8' : '#64748B', display: 'block' }}>Department / Category:</span>
                  <strong style={{ fontSize: '13.5px', color: C.text }}>{selectedContest.department_id || 'All'}</strong>
                </div>

                <div>
                  <span style={{ fontSize: '11.5px', color: isDark ? '#94A3B8' : '#64748B', display: 'block' }}>Eligible Employees:</span>
                  <strong style={{ fontSize: '13.5px', color: C.text }}>{selectedContest.eligible_employees || 'All'}</strong>
                </div>
              </div>

              {/* Duration Info */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '12px 16px',
                  borderRadius: '12px',
                  background: `${C.employeePrimary || '#047857'}15`,
                  border: `1px solid ${C.employeePrimary || '#047857'}30`,
                  color: C.employeePrimary || '#047857',
                  fontSize: '13px',
                  fontWeight: 700
                }}
              >
                <HiOutlineCalendar size={18} />
                <span>
                  Valid From: {new Date(selectedContest.start_date).toLocaleDateString('en-IN')} to {formatContestEnd(selectedContest.end_date)}
                </span>
              </div>

              {/* Back / Close Button */}
              <button
                type="button"
                onClick={() => setSelectedContest(null)}
                style={{
                  width: '100%',
                  marginTop: '12px',
                  padding: '12px',
                  borderRadius: '12px',
                  border: `1px solid ${C.border}`,
                  background: isDark ? '#334155' : '#F1F5F9',
                  color: C.text,
                  fontSize: '14px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
              >
                <HiOutlineArrowLeft size={18} /> Back to Contests
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Size Poster Lightbox */}
      {zoomImage && (
        <div
          onClick={() => setZoomImage(null)}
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
            onClick={() => setZoomImage(null)}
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
            <HiOutlineXMark size={20} />
          </button>
          <img
            src={zoomImage.url}
            alt={zoomImage.title || 'Contest Poster'}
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
    </div>
  );
}
