import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  FaSearch, FaCheckCircle, FaClock, FaTimesCircle, FaShieldAlt,
  FaBuilding, FaCreditCard, FaUser, FaPhoneAlt, FaCalendarAlt,
  FaRupeeSign, FaArrowLeft, FaSync, FaExclamationTriangle
} from 'react-icons/fa';
import axios from 'axios';
import { getApiV1Url } from '../../config/api';

export default function CustomerTrackApplication() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  // Extract query params (supports multiple variations like appNumber / app_number / mobile / phone)
  const queryAppNumber = searchParams.get('appNumber') || searchParams.get('app_number') || searchParams.get('app') || searchParams.get('applicationNumber') || '';
  const queryMobile = searchParams.get('mobile') || searchParams.get('mobileNumber') || searchParams.get('phone') || '';

  const [appNumber, setAppNumber] = useState(queryAppNumber);
  const [mobile, setMobile] = useState(queryMobile);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [trackResult, setTrackResult] = useState(null);
  const [autoTracked, setAutoTracked] = useState(false);

  // Auto-Track Trigger when URL query parameters are present
  useEffect(() => {
    if (queryAppNumber && queryMobile && !autoTracked) {
      setAutoTracked(true);
      performTracking(queryAppNumber, queryMobile);
    }
  }, [queryAppNumber, queryMobile]);

  const performTracking = async (appNumToUse, mobileToUse) => {
    const cleanApp = (appNumToUse || appNumber || '').trim();
    const cleanMob = (mobileToUse || mobile || '').trim();

    if (!cleanApp || !cleanMob) {
      setError('Please enter both Application Number and Mobile Number.');
      return;
    }

    setLoading(true);
    setError('');
    setTrackResult(null);

    try {
      const url = `${getApiV1Url()}/customer-portal/public/track-application?app_number=${encodeURIComponent(cleanApp)}&mobile=${encodeURIComponent(cleanMob)}`;
      const response = await axios.get(url);

      if (response.data && response.data.success) {
        setTrackResult(response.data.data);
      } else {
        setError(response.data?.message || 'Application record not found. Please check details.');
      }
    } catch (err) {
      console.error('Tracking fetch error:', err);
      setError(err.response?.data?.message || 'Unable to locate application. Please check your Application Number and Mobile Number.');
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    performTracking(appNumber, mobile);
  };

  // Helper Stage Map
  const stages = [
    { id: 1, title: 'Submitted' },
    { id: 2, title: 'Under Review' },
    { id: 3, title: 'Bank Processing' },
    { id: 4, title: 'Approved & Disbursed' }
  ];

  const getStageIcon = (stageId, currentStage, stageStatus) => {
    if (stageStatus === 'rejected') {
      return <FaTimesCircle style={{ color: '#F04444' }} />;
    }
    if (stageId < currentStage || (stageId === currentStage && stageStatus === 'completed')) {
      return <FaCheckCircle style={{ color: '#008A60' }} />;
    }
    if (stageId === currentStage) {
      return <FaClock style={{ color: '#F59E0B', animation: 'spin 3s linear infinite' }} />;
    }
    return <div style={{ width: 12, height: 12, borderRadius: '8px', background: '#CBD5E1' }} />;
  };

  return (
    <div className="track-page-root">
      <style>{`
        @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        .track-page-root {
          min-height: 100vh;
          background: #F5F8F7;
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
          color: #101828;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 32px 16px;
          box-sizing: border-box;
        }
        .track-container {
          width: 100%;
          max-width: 720px;
          margin: 0 auto;
        }
        .track-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 20px;
        }
        .track-card {
          background: #FFFFFF;
          border: 1px solid #E3EBE8;
          border-radius: 8px;
          box-shadow: 0 4px 20px rgba(16, 24, 40, 0.06);
          padding: 28px;
          animation: fadeIn 0.35s ease-out;
        }
        .track-form-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
          margin-bottom: 20px;
        }
        .track-input {
          width: 100%;
          padding: 12px 14px;
          background: #FFFFFF;
          border: 1px solid #CBD5E1;
          border-radius: 8px;
          color: #101828;
          font-size: 14px;
          font-weight: 600;
          outline: none;
          box-sizing: border-box;
          transition: border-color 0.2s, box-shadow 0.2s;
        }
        .track-input::placeholder {
          color: #94A3B8;
          font-weight: 400;
        }
        .track-input:focus {
          border-color: #008A60 !important;
          box-shadow: 0 0 0 3px rgba(0, 138, 96, 0.16) !important;
        }
        .track-submit-btn {
          width: 100%;
          padding: 13px 20px;
          background: #008A60;
          border: none;
          border-radius: 8px;
          color: #FFFFFF;
          font-size: 15px;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          transition: background-color 0.2s, transform 0.15s;
        }
        .track-submit-btn:hover:not(:disabled) {
          background: #007F5B;
        }
        .track-overview-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 16px;
          background: #F5F8F7;
          border: 1px solid #E3EBE8;
          border-radius: 8px;
          padding: 18px;
          margin-bottom: 24px;
        }
        .track-stages-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
        }
        .track-banner {
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          border-bottom: 1px solid #E3EBE8;
          padding-bottom: 20px;
          margin-bottom: 20px;
        }
        .track-status-align {
          text-align: right;
        }
        @media (max-width: 640px) {
          .track-page-root {
            padding: 20px 12px;
          }
          .track-card {
            padding: 20px 16px;
          }
          .track-form-grid {
            grid-template-columns: 1fr;
          }
          .track-overview-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .track-stages-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .track-status-align {
            text-align: left;
          }
        }
        @media (max-width: 420px) {
          .track-overview-grid,
          .track-stages-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <div className="track-container">

        {/* Header Bar */}
        <div className="track-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={() => navigate('/')}
              style={{
                background: '#FFFFFF',
                border: '1px solid #E3EBE8',
                color: '#475569',
                borderRadius: '8px',
                width: '38px',
                height: '38px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.2s',
                flexShrink: 0
              }}
              title="Go Home"
            >
              <FaArrowLeft size={14} />
            </button>
            <div>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#008A60', letterSpacing: '0.8px', textTransform: 'uppercase' }}>
                GHARKAPAISA CUSTOMER SELF-SERVICE
              </div>
              <h1 style={{ fontSize: '22px', fontWeight: 800, margin: '2px 0 0', color: '#101828' }}>
                Track Application Status
              </h1>
            </div>
          </div>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: '#E8F7EF',
            border: '1px solid #B7E4CE',
            padding: '6px 12px',
            borderRadius: '8px',
            color: '#008A60',
            fontSize: '12px',
            fontWeight: 700
          }}>
            <FaShieldAlt size={12} /> Secure Portal
          </div>
        </div>

        {/* Input Form Card */}
        <div className="track-card" style={{ marginBottom: trackResult || error ? '20px' : '0' }}>
          <form onSubmit={handleFormSubmit}>
            <div className="track-form-grid">
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                  Application Number / Lead ID
                </label>
                <input
                  type="text"
                  placeholder="e.g. GKP100293 or LEAD-8812"
                  value={appNumber}
                  onChange={(e) => setAppNumber(e.target.value)}
                  className="track-input"
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>
                  Registered Mobile Number
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  placeholder="Enter 10-digit mobile number"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
                  className="track-input"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="track-submit-btn"
              style={{
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.75 : 1
              }}
            >
              {loading ? (
                <>
                  <FaSync style={{ animation: 'spin 1s linear infinite' }} size={14} /> Fetching Application Status...
                </>
              ) : (
                <>
                  <FaSearch size={14} /> Track Application Status
                </>
              )}
            </button>
          </form>
        </div>

        {/* Error Alert */}
        {error && (
          <div style={{
            background: '#FEE2E2',
            border: '1px solid #FECACA',
            borderRadius: '8px',
            padding: '14px 16px',
            marginBottom: trackResult ? '20px' : '0',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            color: '#991B1B',
            fontSize: '14px',
            lineHeight: 1.45,
            animation: 'fadeIn 0.3s ease-out'
          }}>
            <FaExclamationTriangle size={18} style={{ flexShrink: 0, color: '#F04444' }} />
            <div>{error}</div>
          </div>
        )}

        {/* Tracking Details View */}
        {trackResult && (
          <div className="track-card">

            {/* Top Info Banner */}
            <div className="track-banner">
              <div>
                <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>
                  Application Number
                </span>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#008A60', letterSpacing: '0.3px', marginTop: '2px' }}>
                  {trackResult.app_number}
                </div>
                {trackResult.bank_application_number && (
                  <div style={{ fontSize: '12px', color: '#475569', marginTop: '4px' }}>
                    Bank Ref #: <strong>{trackResult.bank_application_number}</strong>
                  </div>
                )}
              </div>

              <div className="track-status-align">
                <span style={{ fontSize: '11px', color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>
                  Current Status
                </span>
                <div style={{ marginTop: '4px' }}>
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 700,
                    background: trackResult.stage_status === 'rejected'
                      ? '#FEE2E2'
                      : trackResult.current_stage === 4
                      ? '#DDF8EA'
                      : '#FEF3C7',
                    color: trackResult.stage_status === 'rejected'
                      ? '#B91C1C'
                      : trackResult.current_stage === 4
                      ? '#007F5B'
                      : '#B45309',
                    border: trackResult.stage_status === 'rejected'
                      ? '1px solid #FECACA'
                      : trackResult.current_stage === 4
                      ? '1px solid #A7F3D0'
                      : '1px solid #FDE68A'
                  }}>
                    {trackResult.stage_status === 'rejected' ? <FaTimesCircle /> : trackResult.current_stage === 4 ? <FaCheckCircle /> : <FaClock />}
                    {trackResult.status_label}
                  </span>
                </div>
              </div>
            </div>

            {/* Application Overview Details */}
            <div className="track-overview-grid">
              <div>
                <div style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                  <FaUser size={11} /> Customer Name
                </div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#101828' }}>
                  {trackResult.customer_name_masked}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                  <FaPhoneAlt size={11} /> Mobile Number
                </div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#101828' }}>
                  {trackResult.customer_mobile_masked}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                  <FaCreditCard size={11} /> Product
                </div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#101828' }}>
                  {trackResult.product_name}
                </div>
              </div>

              <div>
                <div style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                  <FaBuilding size={11} /> Partner Bank
                </div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#101828' }}>
                  {trackResult.bank_name}
                </div>
              </div>

              {trackResult.loan_amount && (
                <div>
                  <div style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                    <FaRupeeSign size={11} /> Requested / Limit
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 800, color: '#008A60' }}>
                    ₹{Number(trackResult.loan_amount).toLocaleString('en-IN')}
                  </div>
                </div>
              )}

              <div>
                <div style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                  <FaCalendarAlt size={11} /> Applied Date
                </div>
                <div style={{ fontSize: '14px', fontWeight: 600, color: '#101828' }}>
                  {new Date(trackResult.applied_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </div>
              </div>
            </div>

            {/* Visual 4-Stage Progress Stepper */}
            <div style={{ marginBottom: (trackResult.rejection_reason || (trackResult.timeline && trackResult.timeline.length > 0)) ? '24px' : '0' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 800, color: '#101828', marginBottom: '14px' }}>
                Application Journey
              </h3>

              <div className="track-stages-grid">
                {stages.map((stage) => {
                  const isDone = stage.id < trackResult.current_stage || (stage.id === trackResult.current_stage && trackResult.stage_status === 'completed');
                  const isCurrent = stage.id === trackResult.current_stage && trackResult.stage_status !== 'completed' && trackResult.stage_status !== 'rejected';
                  const isRejected = stage.id === trackResult.current_stage && trackResult.stage_status === 'rejected';

                  return (
                    <div
                      key={stage.id}
                      style={{
                        background: isCurrent
                          ? '#EAF2FF'
                          : isDone
                          ? '#E8F7EF'
                          : isRejected
                          ? '#FEE2E2'
                          : '#F5F8F7',
                        border: isCurrent
                          ? '1px solid #6ee7b7'
                          : isDone
                          ? '1px solid #A7F3D0'
                          : isRejected
                          ? '1px solid #FECACA'
                          : '1px solid #E3EBE8',
                        borderRadius: '8px',
                        padding: '14px',
                        position: 'relative'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                        <span style={{ fontSize: '11px', fontWeight: 800, color: isCurrent ? '#047857' : isDone ? '#008A60' : isRejected ? '#B91C1C' : '#64748B' }}>
                          STAGE 0{stage.id}
                        </span>
                        {getStageIcon(stage.id, trackResult.current_stage, trackResult.stage_status)}
                      </div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#101828' }}>
                        {stage.title}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Rejection Remarks Warning if Rejected */}
            {trackResult.rejection_reason && (
              <div style={{
                background: '#FEE2E2',
                border: '1px solid #FECACA',
                borderRadius: '8px',
                padding: '14px 16px',
                color: '#991B1B',
                fontSize: '14px',
                lineHeight: 1.5,
                marginBottom: (trackResult.timeline && trackResult.timeline.length > 0) ? '24px' : '0'
              }}>
                <strong style={{ color: '#B91C1C' }}>Status Remark:</strong> {trackResult.rejection_reason}
              </div>
            )}

            {/* Event Timeline History */}
            {trackResult.timeline && trackResult.timeline.length > 0 && (
              <div>
                <h4 style={{ fontSize: '14px', fontWeight: 800, color: '#101828', marginBottom: '12px' }}>
                  Activity Audit Logs
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {trackResult.timeline.map((evt, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                        background: '#F5F8F7',
                        border: '1px solid #E3EBE8',
                        borderRadius: '8px',
                        padding: '10px 14px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ width: '8px', height: '8px', borderRadius: '8px', background: '#008A60', flexShrink: 0 }} />
                        <div style={{ fontSize: '13px', fontWeight: 600, color: '#101828' }}>
                          {evt.title || evt.event_type}
                        </div>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500 }}>
                        {new Date(evt.created_at).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>
        )}

      </div>
    </div>
  );
}
