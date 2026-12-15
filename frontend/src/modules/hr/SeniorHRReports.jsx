import React, { useEffect, useMemo, useState } from 'react';
import { FaCalendarAlt, FaDownload, FaFileCsv, FaSyncAlt } from 'react-icons/fa';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuthStore } from '../../app/store/authStore';
import { canExportData } from '../../utils/subAdminUtils';
import api from '../../services/api';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const fmtCurrency = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

function exportToCSV(filename, rows) {
  if (!rows || rows.length === 0) {
    alert('No report data available to export.');
    return;
  }
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const escapeCSV = (value) => {
    const text = value === null || value === undefined ? '' : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csvContent = [
    headers.map(escapeCSV).join(','),
    ...rows.map((row) => headers.map((header) => escapeCSV(row[header])).join(','))
  ].join('\r\n');

  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function SeniorHRReports() {
  const { C } = useTheme();
  const user = useAuthStore((s) => s.user);
  const canExport = canExportData(user);
  const now = new Date();

  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [refreshKey, setRefreshKey] = useState(0);

  const [employees, setEmployees] = useState([]);
  const [empLoading, setEmpLoading] = useState(true);
  const [empError, setEmpError] = useState('');

  const [candidateStats, setCandidateStats] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [candLoading, setCandLoading] = useState(true);

  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [attendanceTotal, setAttendanceTotal] = useState(0);
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [attendanceError, setAttendanceError] = useState('');

  const [payslipSummary, setPayslipSummary] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [payslipRequests, setPayslipRequests] = useState([]);
  const [payrollRecords, setPayrollRecords] = useState([]);
  const [payrollLoading, setPayrollLoading] = useState(true);

  // 1. Fetch all employees (for accurate counts, new joiners, department distribution & CSV)
  useEffect(() => {
    let active = true;
    setEmpLoading(true);
    setEmpError('');

    (async () => {
      try {
        const res = await api.get('/hr/employees');
        if (active && res.data?.success) {
          setEmployees(res.data.data || []);
        }
      } catch (err) {
        if (active) setEmpError(err.response?.data?.message || 'Unable to load employee records.');
      } finally {
        if (active) setEmpLoading(false);
      }
    })();

    return () => { active = false; };
  }, [refreshKey]);

  // 2. Fetch candidate stats & records
  useEffect(() => {
    let active = true;
    setCandLoading(true);

    Promise.all([
      api.get('/hr/candidates/stats').catch(() => ({ data: {} })),
      api.get('/hr/candidates', { params: { limit: 200 } }).catch(() => ({ data: {} }))
    ]).then(([statsRes, listRes]) => {
      if (!active) return;
      if (statsRes.data?.success) setCandidateStats(statsRes.data.data || null);
      if (listRes.data?.success) setCandidates(listRes.data.data || []);
    }).finally(() => {
      if (active) setCandLoading(false);
    });

    return () => { active = false; };
  }, [refreshKey]);

  // 3. Fetch monthly attendance history (all pages for accurate CSV & summary)
  useEffect(() => {
    let active = true;
    setAttendanceLoading(true);
    setAttendanceError('');

    (async () => {
      try {
        let page = 1;
        let totalPages = 1;
        let total = 0;
        const all = [];
        do {
          const res = await api.get('/hr/attendance-history', {
            params: { month, year, page, limit: 100 }
          });
          if (!res.data?.success) throw new Error(res.data?.message || 'Unable to load attendance.');
          const payload = res.data.data || {};
          all.push(...(payload.data || []));
          total = payload.pagination?.total ?? all.length;
          totalPages = Number(payload.pagination?.total_pages) || 1;
          page += 1;
        } while (page <= totalPages);
        if (active) {
          setAttendanceRecords(all);
          setAttendanceTotal(total);
        }
      } catch (err) {
        if (active) setAttendanceError(err.response?.data?.message || err.message || 'Unable to load attendance.');
      } finally {
        if (active) setAttendanceLoading(false);
      }
    })();

    return () => { active = false; };
  }, [month, year, refreshKey]);

  // 4. Fetch payslip request counts + payroll records for selected month/year
  useEffect(() => {
    let active = true;
    setPayrollLoading(true);

    const monthParam = `${year}-${String(month).padStart(2, '0')}`;
    Promise.all([
      api.get('/hr/payslip-requests', { params: { status: 'PENDING', month: monthParam, page: 1, limit: 50 } }).catch(() => ({ data: {} })),
      api.get('/hr/payslip-requests', { params: { status: 'APPROVED', month: monthParam, page: 1, limit: 50 } }).catch(() => ({ data: {} })),
      api.get('/hr/payslip-requests', { params: { status: 'REJECTED', month: monthParam, page: 1, limit: 50 } }).catch(() => ({ data: {} })),
      api.get('/hr/payroll/records', { params: { month, year } }).catch(() => ({ data: {} }))
    ]).then(([pendRes, appRes, rejRes, payRes]) => {
      if (!active) return;
      const pendList = pendRes.data?.data?.requests || [];
      const appList = appRes.data?.data?.requests || [];
      const rejList = rejRes.data?.data?.requests || [];
      setPayslipSummary({
        pending: pendRes.data?.data?.pagination?.total ?? pendList.length,
        approved: appRes.data?.data?.pagination?.total ?? appList.length,
        rejected: rejRes.data?.data?.pagination?.total ?? rejList.length
      });
      setPayslipRequests([...pendList, ...appList, ...rejList]);
      if (payRes.data?.success) setPayrollRecords(payRes.data.data || []);
    }).finally(() => {
      if (active) setPayrollLoading(false);
    });

    return () => { active = false; };
  }, [month, year, refreshKey]);

  // Computed metrics
  const empMetrics = useMemo(() => {
    const activeCount = employees.filter((e) => String(e.employee_status || '').toUpperCase() === 'ACTIVE').length;
    const inactiveCount = employees.filter((e) => String(e.employee_status || '').toUpperCase() === 'INACTIVE').length;
    const newJoinersCount = employees.filter((e) => {
      if (!e.joining_date) return false;
      const d = new Date(e.joining_date);
      return !Number.isNaN(d.getTime()) && d.getFullYear() === Number(year) && d.getMonth() + 1 === Number(month);
    }).length;

    const deptMap = employees.reduce((acc, e) => {
      const dept = (e.department || '').trim() || 'Unassigned';
      acc[dept] = (acc[dept] || 0) + 1;
      return acc;
    }, {});
    const departments = Object.entries(deptMap)
      .map(([department, count]) => ({ department, count }))
      .sort((a, b) => b.count - a.count);

    return { total: employees.length, activeCount, inactiveCount, newJoinersCount, departments };
  }, [employees, month, year]);

  const payrollTotals = useMemo(() => {
    return payrollRecords.reduce(
      (acc, r) => ({
        gross: acc.gross + Number(r.gross_earnings || 0),
        deductions: acc.deductions + Number(r.total_deductions || 0),
        net: acc.net + Number(r.net_pay || 0)
      }),
      { gross: 0, deductions: 0, net: 0 }
    );
  }, [payrollRecords]);

  // CSV Export handlers
  const handleExportEmployees = () => {
    exportToCSV(`hr-employees-${year}-${String(month).padStart(2, '0')}.csv`, employees.map((e) => ({
      'Employee Code': e.employee_id || '',
      'Full Name': e.full_name || '',
      'Email': e.email_id || '',
      'Mobile': e.mobile || '',
      'Department': e.department || 'Unassigned',
      'Designation': e.designation || '',
      'Joining Date': e.joining_date ? String(e.joining_date).slice(0, 10) : '',
      'Status': e.employee_status || ''
    })));
  };

  const handleExportCandidates = () => {
    exportToCSV(`hr-candidates-${year}-${String(month).padStart(2, '0')}.csv`, candidates.map((c) => ({
      'Candidate ID': c.candidate_code || c.id || '',
      'Full Name': c.full_name || '',
      'Mobile': c.mobile || '',
      'Email': c.email || '',
      'Applied Role': c.applied_designation || c.designation || '',
      'Status': c.status || '',
      'Assigned HR': c.assigned_hr_name || '',
      'Created At': c.created_at ? String(c.created_at).slice(0, 10) : ''
    })));
  };

  const handleExportAttendance = () => {
    exportToCSV(`hr-attendance-${year}-${String(month).padStart(2, '0')}.csv`, attendanceRecords.map((r) => ({
      'Attendance ID': r.attendance_id || '',
      'Employee Code': r.employee_code || '',
      'Employee Name': r.employee_name || '',
      'Department': r.department || '',
      'Date': r.date ? String(r.date).slice(0, 10) : '',
      'Check-in': r.check_in_time || '',
      'Check-out': r.check_out_time || '',
      'Working Hours': r.duration_display || '',
      'Status': r.status || ''
    })));
  };

  const handleExportPayroll = () => {
    exportToCSV(`hr-payroll-${year}-${String(month).padStart(2, '0')}.csv`, payrollRecords.map((r) => ({
      'Employee Code': r.emp_code || '',
      'Employee Name': r.full_name || '',
      'Designation': r.designation || '',
      'Department': r.department || '',
      'Working Days': r.working_days ?? '',
      'Present Days': r.present_days ?? '',
      'LOP Days': r.lop_days ?? '',
      'Gross Earnings': r.gross_earnings ?? 0,
      'Total Deductions': r.total_deductions ?? 0,
      'Net Pay': r.net_pay ?? 0,
      'Status': r.status || ''
    })));
  };

  const cardStyle = {
    background: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: 14,
    padding: 18
  };
  const inputStyle = {
    minHeight: 38,
    padding: '7px 12px',
    border: `1px solid ${C.border}`,
    borderRadius: 9,
    background: C.bgSecondary,
    color: C.text,
    fontSize: 13,
    fontWeight: 600
  };
  const csvBtnStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '7px 12px',
    borderRadius: 8,
    border: `1px solid ${C.employeePrimary || '#0F766E'}`,
    background: 'transparent',
    color: C.employeePrimary || '#0F766E',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer'
  };

  return (
    <div style={{ background: C.bg, minHeight: '100%', padding: '22px 24px', color: C.text }}>
      <div style={{ maxWidth: 1320, margin: '0 auto', display: 'grid', gap: 18 }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ color: C.employeePrimary || C.teal || '#0F766E', fontSize: 12, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase' }}>
              HR Department
            </div>
            <h1 style={{ fontSize: 26, fontWeight: 900, margin: '6px 0 4px' }}>Senior HR Reports</h1>
            <p style={{ color: C.textMid, margin: 0, fontSize: 13 }}>
              Consolidated employee, recruitment, attendance, payroll, and payslip analytics with CSV export.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <FaCalendarAlt style={{ color: C.textMid }} />
            <select aria-label="Report month" value={month} onChange={(e) => setMonth(Number(e.target.value))} style={inputStyle}>
              {MONTHS.map((name, idx) => <option key={name} value={idx + 1}>{name}</option>)}
            </select>
            <select aria-label="Report year" value={year} onChange={(e) => setYear(Number(e.target.value))} style={inputStyle}>
              {Array.from({ length: 7 }, (_, idx) => now.getFullYear() - idx).map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <button type="button" onClick={() => setRefreshKey((k) => k + 1)} style={{ ...inputStyle, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FaSyncAlt size={12} /> Refresh
            </button>
          </div>
        </header>

        {/* Summary KPIs */}
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
          <div style={cardStyle}>
            <div style={{ fontSize: 12, color: C.textMid, fontWeight: 700 }}>Total Employees</div>
            <div style={{ fontSize: 28, fontWeight: 900, marginTop: 6 }}>{empLoading ? '—' : empMetrics.total}</div>
            <div style={{ fontSize: 12, color: C.textMid, marginTop: 4 }}>
              Active: {empMetrics.activeCount} · Inactive: {empMetrics.inactiveCount}
            </div>
          </div>
          <div style={cardStyle}>
            <div style={{ fontSize: 12, color: C.textMid, fontWeight: 700 }}>New Joiners ({MONTHS[month - 1]})</div>
            <div style={{ fontSize: 28, fontWeight: 900, marginTop: 6 }}>{empLoading ? '—' : empMetrics.newJoinersCount}</div>
          </div>
          <div style={cardStyle}>
            <div style={{ fontSize: 12, color: C.textMid, fontWeight: 700 }}>Attendance Records ({MONTHS[month - 1]})</div>
            <div style={{ fontSize: 28, fontWeight: 900, marginTop: 6 }}>{attendanceLoading ? '—' : attendanceTotal}</div>
          </div>
          <div style={cardStyle}>
            <div style={{ fontSize: 12, color: C.textMid, fontWeight: 700 }}>Payslip Requests ({MONTHS[month - 1]})</div>
            <div style={{ fontSize: 28, fontWeight: 900, marginTop: 6 }}>{payrollLoading ? '—' : payslipSummary.pending}</div>
            <div style={{ fontSize: 12, color: C.textMid, marginTop: 4 }}>
              Approved: {payslipSummary.approved} · Rejected: {payslipSummary.rejected}
            </div>
          </div>
        </section>

        {/* Employee & Department Report */}
        <section style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ fontSize: 17, fontWeight: 800, margin: 0 }}>Employee Overview by Department</h2>
              {empError && <p style={{ color: '#B91C1C', fontSize: 12, margin: '4px 0 0' }}>{empError}</p>}
            </div>
            {canExport && (
            <button type="button" onClick={handleExportEmployees} style={csvBtnStyle}>
              <FaFileCsv /> Export Employees CSV
            </button>
            )}
          </div>
          {empLoading ? (
            <div style={{ color: C.textMid, fontSize: 13 }}>Loading employee summary...</div>
          ) : empMetrics.departments.length === 0 ? (
            <div style={{ color: C.textMid, fontSize: 13 }}>No employee records found.</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              {empMetrics.departments.map((d) => (
                <div key={d.department} style={{ background: C.bgSecondary, borderRadius: 10, padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 13, fontWeight: 700 }}>{d.department}</span>
                  <span style={{ fontSize: 15, fontWeight: 900 }}>{d.count}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recruitment Report */}
        <section style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: 17, fontWeight: 800, margin: 0 }}>Recruitment Report</h2>
            {canExport && (
            <button type="button" onClick={handleExportCandidates} style={csvBtnStyle}>
              <FaDownload /> Export Candidates CSV
            </button>
            )}
          </div>
          {candLoading ? (
            <div style={{ color: C.textMid, fontSize: 13 }}>Loading recruitment stats...</div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              {[
                ['Total Candidates', candidateStats?.total ?? candidates.length],
                ['Pending / New', candidateStats?.pending ?? 0],
                ['Interviewed', candidateStats?.interviewed ?? 0],
                ['Selected', candidateStats?.selected ?? 0],
                ['Rejected', candidateStats?.rejected ?? 0]
              ].map(([label, val]) => (
                <div key={label} style={{ background: C.bgSecondary, borderRadius: 10, padding: '10px 14px' }}>
                  <div style={{ fontSize: 11.5, color: C.textMid, fontWeight: 700 }}>{label}</div>
                  <div style={{ fontSize: 20, fontWeight: 900, marginTop: 4 }}>{val}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Attendance & Payroll Reports */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
          <section style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 17, fontWeight: 800, margin: 0 }}>Attendance Report ({MONTHS[month - 1]} {year})</h2>
              {canExport && (
              <button type="button" onClick={handleExportAttendance} style={csvBtnStyle}>
                <FaFileCsv /> Export Attendance CSV
              </button>
              )}
            </div>
            {attendanceError ? (
              <div style={{ color: '#B91C1C', fontSize: 13 }}>{attendanceError}</div>
            ) : attendanceLoading ? (
              <div style={{ color: C.textMid, fontSize: 13 }}>Loading attendance records...</div>
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: C.textMid }}>
                Total attendance entries for {MONTHS[month - 1]} {year}: <strong style={{ color: C.text }}>{attendanceTotal}</strong>
              </p>
            )}
          </section>

          <section style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 17, fontWeight: 800, margin: 0 }}>Payroll Report ({MONTHS[month - 1]} {year})</h2>
              {canExport && (
              <button type="button" onClick={handleExportPayroll} style={csvBtnStyle}>
                <FaFileCsv /> Export Payroll CSV
              </button>
              )}
            </div>
            {payrollLoading ? (
              <div style={{ color: C.textMid, fontSize: 13 }}>Loading payroll records...</div>
            ) : (
              <div style={{ fontSize: 13, color: C.textMid, display: 'grid', gap: 6 }}>
                <div>Payroll Records: <strong style={{ color: C.text }}>{payrollRecords.length}</strong></div>
                <div>Gross Earnings: <strong style={{ color: C.text }}>{fmtCurrency(payrollTotals.gross)}</strong></div>
                <div>Total Deductions: <strong style={{ color: '#991B1B' }}>{fmtCurrency(payrollTotals.deductions)}</strong></div>
                <div>Net Payable: <strong style={{ color: '#065F46' }}>{fmtCurrency(payrollTotals.net)}</strong></div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
