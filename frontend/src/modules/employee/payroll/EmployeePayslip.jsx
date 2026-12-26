import React, { useState, useEffect, useCallback } from 'react';
import { useTheme } from '../../../contexts/ThemeContext';
import { useAuthStore } from '../../../app/store/authStore';
import { canExportData } from '../../../utils/subAdminUtils';
import api from '../../../services/api';
import yohesaLogo from '../../../assets/yohesa-logo.webp';
import {
  FaPrint, FaDownload, FaChevronDown,
  FaCheckCircle, FaTimesCircle, FaHourglassHalf, FaPaperPlane
} from 'react-icons/fa';

const fmt = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

// A payslip can be requested once the month is over
function lastMonthValue() {
  const today = new Date();
  const now = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function formatReqMonth(value) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 7)}-01T12:00:00`);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function formatReqDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function EmployeePayslip() {
  const { C } = useTheme();
  const user = useAuthStore((s) => s.user);
  const canExport = canExportData(user);

  const [payslips, setPayslips] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  const [requests, setRequests] = useState([]);
  const [salaryMonth, setSalaryMonth] = useState(lastMonthValue);
  const [reqLoading, setReqLoading] = useState(true);
  const [reqSubmitting, setReqSubmitting] = useState(false);
  const [reqDownloadingId, setReqDownloadingId] = useState('');
  const [reqError, setReqError] = useState('');
  const [reqMessage, setReqMessage] = useState('');

  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

  const fetchPayslips = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/employee/payroll/payslips');
      if (res.data?.success) {
        const list = res.data.data || [];
        setPayslips(list);
        if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
      } else {
        setError(res.data?.message || 'Failed to load payslips');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load payslips');
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  const fetchRequests = useCallback(async ({ showLoading = true } = {}) => {
    if (showLoading) setReqLoading(true);
    setReqError('');
    try {
      const response = await api.get('/employee/payslip-requests');
      if (!response.data?.success) throw new Error(response.data?.message || 'Unable to load payslip requests.');
      setRequests(response.data.data || []);
    } catch (err) {
      setReqError(err.response?.data?.message || err.message || 'Unable to load payslip requests.');
    } finally {
      if (showLoading) setReqLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPayslips();
    fetchRequests();
    const refreshTimer = window.setInterval(() => {
      fetchRequests({ showLoading: false });
      fetchPayslips();
    }, 30000);
    return () => window.clearInterval(refreshTimer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmitMonthRequest = async (event) => {
    event.preventDefault();
    setReqSubmitting(true);
    setReqError('');
    setReqMessage('');
    try {
      const response = await api.post('/employee/payslip-requests', { salary_month: salaryMonth });
      if (!response.data?.success) throw new Error(response.data?.message || 'Unable to submit your request.');
      setReqMessage('Payslip request submitted to HR.');
      await Promise.all([fetchRequests({ showLoading: false }), fetchPayslips()]);
    } catch (err) {
      setReqError(err.response?.data?.message || err.message || 'Unable to submit your request.');
    } finally {
      setReqSubmitting(false);
    }
  };

  const handleDownloadRequestPdf = async (request) => {
    setReqDownloadingId(request.id);
    setReqError('');
    try {
      const response = await api.get(`/employee/payslip-requests/${encodeURIComponent(request.id)}/download`);
      const download = response.data?.data;
      if (!response.data?.success || !download?.url) {
        throw new Error(response.data?.message || 'Approved payslip is unavailable.');
      }
      if (download.streamViaApi || download.url.startsWith('/api/v1/')) {
        const apiPath = download.url.replace(/^\/api\/v1/, '');
        const blobRes = await api.get(apiPath, { responseType: 'blob' });
        const blobUrl = window.URL.createObjectURL(new Blob([blobRes.data], { type: 'application/pdf' }));
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = download.fileName || 'payslip.pdf';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
      } else {
        const link = document.createElement('a');
        link.href = download.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.download = download.fileName || '';
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
    } catch (err) {
      setReqError(err.response?.data?.message || err.message || 'Unable to download this payslip.');
    } finally {
      setReqDownloadingId('');
    }
  };

  const fetchDetail = useCallback(async (id) => {
    if (!id) return;
    setDetailLoading(true);
    try {
      const res = await api.get(`/employee/payroll/payslips/${id}`);
      if (res.data?.success) setDetail(res.data.data);
    } catch (err) {
      setDetail(null);
      setError(err.response?.data?.message || 'Failed to load payslip');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => { fetchDetail(selectedId); }, [selectedId, fetchDetail]);

  const selected = payslips.find((p) => p.id === selectedId);

  const handleRequest = async () => {
    if (!selectedId) return;
    const reqYear = detail?.year ?? selected?.year;
    const reqMonth = detail?.month ?? selected?.month;
    if (!reqYear || !reqMonth) {
      setActionMsg('Unable to determine salary month for this payslip.');
      return;
    }
    const salaryMonth = `${reqYear}-${String(reqMonth).padStart(2, '0')}`;
    setActionMsg('');
    try {
      const res = await api.post('/employee/payslip-requests', { salary_month: salaryMonth });
      if (res.data?.success) {
        setActionMsg(res.data.message || 'Payslip request submitted');
        await Promise.all([fetchRequests({ showLoading: false }), fetchPayslips()]);
      }
    } catch (err) {
      setActionMsg(err.response?.data?.message || 'Request failed');
    }
  };

  const handleDownload = async () => {
    if (!selectedId) return;
    try {
      const res = await api.get(`/employee/payroll/payslips/${selectedId}/download`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `payslip-${detail?.year || ''}-${String(detail?.month || '').padStart(2, '0')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      // blob error → try JSON message
      try {
        const text = await err.response?.data?.text?.();
        setActionMsg(text ? JSON.parse(text).message : 'Download not approved yet');
      } catch {
        setActionMsg('Download not approved yet');
      }
    }
  };

  const handlePrint = () => window.print();

  const earnings = detail?.earnings || [];
  const billableDeductions = (detail?.deductions || []).filter((d) => d.amount > 0);
  const employerRows = (detail?.employerContributions || []).filter((c) => c.amount > 0);
  const totalEarnings = earnings.reduce((t, i) => t + (i.amount || 0), 0);
  const totalDeductions = billableDeductions.reduce((t, i) => t + (i.amount || 0), 0);
  const totalEmployer = employerRows.reduce((t, i) => t + (i.amount || 0), 0);
  const netPay = detail?.netPay ?? (totalEarnings - totalDeductions);

  const statusBadge = (p) => {
    if (!p) return null;
    if (p.payrollStatus === 'PAID') return { icon: <FaCheckCircle />, text: 'Paid', bg: '#D1FAE5', border: '#10B981', color: '#065F46' };
    if (p.requestStatus === 'APPROVED') return { icon: <FaCheckCircle />, text: 'Approved — Downloadable', bg: '#D1FAE5', border: '#10B981', color: '#065F46' };
    if (p.requestStatus === 'REJECTED') return { icon: <FaTimesCircle />, text: `Rejected${p.requestRejectionReason ? ': ' + p.requestRejectionReason : ''}`, bg: '#FEE2E2', border: '#EF4444', color: '#991B1B' };
    if (p.requestStatus === 'PENDING') return { icon: <FaHourglassHalf />, text: 'Request Pending', bg: '#FEF3C7', border: '#F59E0B', color: '#92400E' };
    return { icon: <FaPaperPlane />, text: 'Request Payslip', bg: '#ecfdf5', border: '#10b981', color: '#065f46' };
  };

  const badge = statusBadge(selected);

  return (
    <div className="employee-payslip-page" style={{ maxWidth: '860px', margin: '0 auto', padding: isMobile ? '12px 10px 60px' : '0 0 48px', fontFamily: "'Inter', sans-serif", color: C.text }}>
      <style>{`
        @media print{
          @page { size: A4; margin: 12mm; }
          body { background: #ffffff !important; }
          .employee-payslip-page { max-width: 100% !important; padding: 0 !important; color: #111827 !important; }
          .payslip-no-print { display: none !important; }
          .payslip-print-card { box-shadow: none !important; border: 1px solid #dddddd !important; break-inside: avoid; }
          .payslip-print-section { break-inside: avoid; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      {/* Request Payslip Form & History (Unified HR Request Flow) */}
      <div className="payslip-no-print" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '18px', padding: isMobile ? '16px' : '20px 24px', marginBottom: '20px' }}>
        <div style={{ marginBottom: '14px' }}>
          <h2 style={{ fontSize: isMobile ? '16px' : '18px', fontWeight: 900, margin: '0 0 4px 0', color: C.text }}>Request Monthly Payslip</h2>
          <p style={{ margin: 0, fontSize: '12.5px', color: C.textMid }}>Select any salary month to send a payslip request to HR and track approval status.</p>
        </div>

        <form onSubmit={handleSubmitMonthRequest} style={{ display: 'flex', alignItems: 'end', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
          <label style={{ color: C.textMid, display: 'grid', gap: '6px', fontSize: '12.5px', fontWeight: 700 }}>
            Salary month
            <input
              type="month"
              required
              max={lastMonthValue()}
              value={salaryMonth}
              onChange={(event) => setSalaryMonth(event.target.value)}
              style={{ minHeight: '40px', padding: '8px 10px', border: `1px solid ${C.border}`, borderRadius: '10px', background: C.bgSecondary, color: C.text, fontWeight: 700 }}
            />
          </label>
          <button
            type="submit"
            disabled={reqSubmitting}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: 'none', borderRadius: '10px', padding: '10px 16px', minHeight: '40px', background: '#0F766E', color: '#fff', fontSize: '13px', fontWeight: 800, cursor: reqSubmitting ? 'wait' : 'pointer', opacity: reqSubmitting ? 0.7 : 1 }}
          >
            <FaPaperPlane style={{ fontSize: '11px' }} /> {reqSubmitting ? 'Submitting...' : 'Request Payslip'}
          </button>
        </form>

        {reqError && <div role="alert" style={{ color: '#B91C1C', fontSize: '13px', fontWeight: 700, marginBottom: '10px' }}>{reqError}</div>}
        {reqMessage && <div role="status" style={{ color: '#047857', fontSize: '13px', fontWeight: 700, marginBottom: '10px' }}>{reqMessage}</div>}

        {reqLoading ? (
          <p style={{ color: C.textMid, fontSize: '13px', margin: 0 }}>Loading payslip requests…</p>
        ) : requests.length > 0 && (
          <div style={{ display: 'grid', gap: '8px', marginTop: '10px' }}>
            {requests.map((request) => {
              const reqSt = String(request.status || '').toUpperCase();
              const reqColor = reqSt === 'APPROVED' ? '#047857' : reqSt === 'REJECTED' ? '#B91C1C' : '#B45309';
              return (
                <div key={request.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: '12px', background: C.bgSecondary }}>
                  <div>
                    <div style={{ color: C.text, fontWeight: 800, fontSize: '13.5px' }}>{formatReqMonth(request.salary_month)}</div>
                    <div style={{ color: C.textMid, fontSize: '11.5px', marginTop: '2px' }}>
                      Requested {formatReqDate(request.requested_at)}
                      {request.reviewed_at ? ` · Reviewed ${formatReqDate(request.reviewed_at)}` : ''}
                      {' · '}<strong style={{ color: reqColor }}>{reqSt || 'PENDING'}</strong>
                    </div>
                    {reqSt === 'REJECTED' && request.review_note && (
                      <div style={{ color: '#B91C1C', fontSize: '11.5px', marginTop: '3px' }}>HR note: {request.review_note}</div>
                    )}
                  </div>
                  {reqSt === 'APPROVED' && canExport && (
                    <button
                      type="button"
                      onClick={() => handleDownloadRequestPdf(request)}
                      disabled={reqDownloadingId === request.id}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', border: 'none', borderRadius: '9px', padding: '8px 13px', background: '#008A60', color: '#fff', fontSize: '12px', fontWeight: 800, cursor: reqDownloadingId === request.id ? 'wait' : 'pointer', opacity: reqDownloadingId === request.id ? 0.7 : 1 }}
                    >
                      <FaDownload style={{ fontSize: '11px' }} /> {reqDownloadingId === request.id ? 'Preparing...' : 'Download Payslip'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Status + actions bar */}
      <div className="payslip-no-print" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '14px', padding: '12px 18px', marginBottom: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '13px', fontWeight: 800, color: C.text }}>Payslip Approval Status</span>
        {badge && (
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', background: badge.bg, border: `1px solid ${badge.border}`, borderRadius: '20px', padding: '5px 12px', color: badge.color, fontSize: '12px', fontWeight: 700 }}>
            {badge.icon} {badge.text}
          </span>
        )}
      </div>

      {actionMsg && <p className="payslip-no-print" style={{ color: '#2875D0', fontSize: '13px', fontWeight: 600, margin: '0 0 12px' }}>{actionMsg}</p>}

      {/* Header Controls */}
      <div className="payslip-no-print" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', padding: isMobile ? '16px' : '20px 24px', marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexDirection: isMobile ? 'column' : 'row', gap: '12px' }}>
        <div>
          <h1 style={{ fontSize: isMobile ? '18px' : '22px', fontWeight: 900, margin: '0 0 2px 0', color: C.text }}>Payslip</h1>
          <p style={{ margin: 0, fontSize: '12.5px', color: C.textMid }}>Salary slip for the selected month</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <select
              value={selectedId || ''}
              onChange={(e) => setSelectedId(e.target.value || null)}
              style={{ appearance: 'none', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '12px', padding: '8px 32px 8px 12px', fontSize: '13px', fontWeight: 700, color: C.text, cursor: 'pointer', outline: 'none' }}
            >
              {payslips.length === 0 && <option value="">No payslips available</option>}
              {payslips.map((p) => (
                <option key={p.id} value={p.id}>{p.monthName}</option>
              ))}
            </select>
            <FaChevronDown style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', color: C.textMid, fontSize: '11px', pointerEvents: 'none' }} />
          </div>

          <button onClick={handlePrint} disabled={!detail} style={{ display: 'flex', alignItems: 'center', gap: '6px', background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '12px', padding: '9px 14px', color: C.text, fontSize: '13px', fontWeight: 700, cursor: detail ? 'pointer' : 'not-allowed', opacity: detail ? 1 : 0.5 }}>
            <FaPrint style={{ fontSize: '12px' }} /> Print
          </button>

          {(!(selected?.requestStatus === 'APPROVED' || selected?.payrollStatus === 'PAID') || canExport) && (
          <button
            onClick={selected?.requestStatus === 'APPROVED' || selected?.payrollStatus === 'PAID' ? handleDownload : handleRequest}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', background: '#008A60', border: 'none', borderRadius: '12px', padding: '9px 16px', color: '#FFFFFF', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
          >
            {selected?.requestStatus === 'APPROVED' || selected?.payrollStatus === 'PAID' ? <><FaDownload style={{ fontSize: '12px' }} /> Download PDF</> : <><FaPaperPlane style={{ fontSize: '12px' }} /> Request Payslip</>}
          </button>
          )}
        </div>
      </div>

      {loading && <p style={{ color: C.textMid, textAlign: 'center', padding: '30px 0' }}>Loading payslips…</p>}
      {error && <p style={{ color: '#DC5555', textAlign: 'center', padding: '10px 0' }}>{error}</p>}
      {!loading && !error && payslips.length === 0 && (
        <div style={{ ...{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px' }, padding: '40px 20px', textAlign: 'center' }}>
          <p style={{ color: C.textMid, fontSize: '14px', margin: 0 }}>No approved payslips yet. Payslips appear here after HR generates and approves the monthly payroll.</p>
        </div>
      )}

      {detailLoading && <p style={{ color: C.textMid, textAlign: 'center', padding: '20px 0' }}>Loading payslip…</p>}

      {/* ── Payslip Document ── */}
      {detail && !detailLoading && (
        <div className="payslip-print-card" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', overflow: 'hidden' }}>
          {/* Header */}
          <div style={{ background: '#FFFFFF', color: '#111827', padding: isMobile ? '20px' : '24px 32px', borderBottom: '1px solid #E5E7EB', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexDirection: isMobile ? 'column' : 'row', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <img src={yohesaLogo} alt="YOHESA" style={{ width: 40, height: 40, objectFit: 'contain', flexShrink: 0 }} />
              <div>
                <h2 style={{ margin: '0 0 4px 0', fontSize: '19px', fontWeight: 900, color: '#111827' }}>{detail.employee?.company_name || 'Yohesa Marketing And Consultation Pvt Ltd'}</h2>
                <p style={{ margin: 0, fontSize: '12px', color: '#4B5563' }}>Rajnandani Tower, 401-4010, Fourth Floor, Above HDFC Bank, Dighi, Pune - 411015</p>
              </div>
            </div>
            <div style={{ textAlign: isMobile ? 'left' : 'right' }}>
              <p style={{ margin: '0 0 2px 0', fontSize: '11.5px', color: '#6B7280', fontWeight: 600 }}>Payslip For the Month</p>
              <p style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 900, color: '#111827' }}>{detail.monthName}</p>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: detail.status === 'PAID' ? '#ECFDF5' : '#ecfdf5', border: `1px solid ${detail.status === 'PAID' ? '#A7F3D0' : '#a7f3d0'}`, borderRadius: '20px', padding: '3px 10px', color: detail.status === 'PAID' ? '#065F46' : '#065f46', fontSize: '11px', fontWeight: 800 }}>
                <FaCheckCircle /> Status: {detail.status}
              </span>
            </div>
          </div>

          {/* Employee Summary & Attendance Summary Boxes */}
          <div className="payslip-print-section" style={{ padding: isMobile ? '16px' : '20px 32px', borderBottom: `1px solid ${C.border}`, display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '16px' }}>
            <div style={{ border: `1px solid ${C.border}`, borderRadius: '12px', padding: '14px 16px' }}>
              <h3 style={{ margin: '0 0 10px', fontSize: '13px', fontWeight: 800, color: C.text }}>EMPLOYEE SUMMARY</h3>
              {[
                ['Employee Name', detail.employee?.full_name || '—'],
                ['Employee Code', detail.employee?.emp_code || '—'],
                ['Designation', detail.employee?.designation || '—'],
                ['Department', detail.employee?.department || '—'],
                ['Unit / Location', (() => {
                  const raw = String(detail.employee?.branch_office || detail.employee?.work_location || '').trim();
                  if (!raw) return '-';
                  const city = raw.split('-')[0].trim();
                  return city ? city.charAt(0).toUpperCase() + city.slice(1).toLowerCase() : raw;
                })()],
                ['Pay Period', detail.monthName]
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', padding: '3px 0' }}>
                  <span style={{ color: C.textMid }}>{k}</span>
                  <strong style={{ color: C.text }}>{v}</strong>
                </div>
              ))}
            </div>
            <div style={{ border: `1px solid ${C.border}`, borderRadius: '12px', padding: '14px 16px' }}>
              <h3 style={{ margin: '0 0 10px', fontSize: '13px', fontWeight: 800, color: C.text }}>ATTENDANCE SUMMARY</h3>
              {[
                ['Total Working Days', Number(detail.workingDays ?? detail.attendanceSummary?.workingDays ?? 0).toFixed(1)],
                ['Present Days', Number(detail.presentDays ?? detail.attendanceSummary?.presentDays ?? 0).toFixed(1)],
                ['Bank Name', detail.employee?.bank_name || '-'],
                ['Bank Account No', detail.employee?.bank_account_number || '-'],
                ['EPF No', detail.employee?.epf_number || '-'],
                ['UAN No', detail.employee?.uan_number || '-']
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', padding: '3px 0' }}>
                  <span style={{ color: C.textMid }}>{k}</span>
                  <strong style={{ color: C.text }}>{v}</strong>
                </div>
              ))}
            </div>
          </div>

          {/* Earnings / Deductions */}
          <div className="payslip-print-section" style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr' }}>
            <div style={{ borderRight: isMobile ? 'none' : `1px solid ${C.border}`, borderBottom: isMobile ? `1px solid ${C.border}` : 'none' }}>
              <div style={{ padding: '12px 24px', background: '#F0FDF4', borderBottom: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '13px', fontWeight: 800, color: '#065F46' }}>EARNINGS</span>
              </div>
              {earnings.map((item, index) => (
                <div key={index} style={{ padding: '10px 24px', borderBottom: index < earnings.length - 1 ? `1px solid ${C.border}` : 'none', display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '13px', color: C.textMid }}>{item.label}</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: C.text }}>{fmt(item.amount)}</span>
                </div>
              ))}
              <div style={{ padding: '12px 24px', background: C.bgSecondary, display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '13px', fontWeight: 800, color: C.text }}>Gross Earnings</span>
                <span style={{ fontSize: '14px', fontWeight: 900, color: '#008A60' }}>{fmt(totalEarnings)}</span>
              </div>
            </div>

            <div>
              <div style={{ padding: '12px 24px', background: '#FEF2F2', borderBottom: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '13px', fontWeight: 800, color: '#991B1B' }}>DEDUCTIONS</span>
              </div>
              {billableDeductions.length > 0 ? billableDeductions.map((item, index) => (
                <div key={index} style={{ padding: '10px 24px', borderBottom: index < billableDeductions.length - 1 ? `1px solid ${C.border}` : 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '13px', color: C.textMid }}>{item.label}</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: '#DC2626' }}>{fmt(item.amount)}</span>
                </div>
              )) : (
                <div style={{ padding: '15px 24px', color: C.textMid }}>No deductions for this month.</div>
              )}
              <div style={{ padding: '12px 24px', background: C.bgSecondary, display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '13px', fontWeight: 800, color: C.text }}>Total Deductions</span>
                <span style={{ fontSize: '14px', fontWeight: 900, color: '#DC2626' }}>- {fmt(totalDeductions)}</span>
              </div>
            </div>
          </div>

          {/* Net Pay */}
          <div className="payslip-print-section" style={{ padding: isMobile ? '20px' : '20px 32px', background: '#059669', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexDirection: isMobile ? 'column' : 'row', gap: '8px', textAlign: isMobile ? 'center' : 'left' }}>
            <div>
              <p style={{ margin: '0 0 2px 0', fontSize: '12px', color: 'rgba(255,255,255,0.75)', fontWeight: 600 }}>NET PAY (TAKE HOME)</p>
              <p style={{ margin: 0, fontSize: isMobile ? '26px' : '32px', fontWeight: 900, color: '#FFFFFF' }}>{fmt(netPay)}</p>
            </div>
            <div style={{ textAlign: isMobile ? 'center' : 'right' }}>
              <p style={{ margin: '0 0 2px 0', fontSize: '11px', color: 'rgba(255,255,255,0.7)', fontWeight: 600 }}>EMPLOYER CONTRIBUTIONS</p>
              <p style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#FFFFFF' }}>{fmt(totalEmployer)}</p>
              <p style={{ margin: '4px 0 0 0', fontSize: '11px', color: 'rgba(255,255,255,0.75)' }}>Not deducted from employee salary</p>
            </div>
          </div>

          {/* Employer contribution details */}
          {employerRows.length > 0 && (
            <div className="payslip-print-section" style={{ padding: isMobile ? '16px' : '20px 32px', borderTop: `1px solid ${C.border}` }}>
              <h3 style={{ margin: '0 0 12px', fontSize: '14px', fontWeight: 800, color: C.text }}>Employer Contribution Details</h3>
              {employerRows.map((item, index) => (
                <div key={index} style={{ padding: '9px 0', display: 'flex', justifyContent: 'space-between', borderBottom: `1px solid ${C.border}` }}>
                  <span style={{ fontSize: '13px', color: C.textMid }}>{item.label}</span>
                  <strong style={{ fontSize: '13px', color: C.text }}>{fmt(item.amount)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <p className="payslip-no-print" style={{ marginTop: '14px', fontSize: '11.5px', color: C.textMid, textAlign: 'center', lineHeight: 1.5 }}>
        Employer contributions are displayed separately and are not deducted from take-home salary.
        Payslip download is enabled only after HR approves your payslip request.
      </p>
    </div>
  );
}
