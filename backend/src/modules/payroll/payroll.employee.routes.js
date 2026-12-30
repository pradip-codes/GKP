const express = require('express');
const router = express.Router();
const { query } = require('../../config/database');
const payrollService = require('./payroll.service');
const logger = require('../../config/logger');
const { payrollProfile, ownProfileIds, isSalaryOutdated } = require('../../utils/helpers/salaryProfile');
const { salaryResolver } = require('../../utils/helpers/promotionHistory');

// This router is mounted inside employee.routes.js AFTER jwtAuth + resolveEmployee,
// so req.employee (employees row) and req.user are already populated.
// The salary can be on another profile of the same person: every query here covers all own profiles.

function parseMonthYear(req, res) {
  const now = new Date();
  const year = parseInt(req.query.year || req.body?.year || now.getFullYear(), 10);
  const month = parseInt(req.query.month || req.body?.month || (now.getMonth() + 1), 10);
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    res.status(400).json({ success: false, message: 'Invalid month/year' });
    return null;
  }
  return { year, month };
}

// GET /api/v1/employee/payroll/salary?month=&year=
// Live-computed salary view + persisted payroll record status (if generated)
router.get('/salary', async (req, res, next) => {
  try {
    const ym = parseMonthYear(req, res);
    if (!ym) return;
    const ids = await ownProfileIds(req.employee);
    const view = await payrollService.getEmployeeMonthView(await payrollProfile(ids, ym.year, ym.month), ym.year, ym.month);

    // Available months = months that have a payroll record OR current month
    const { rows: periodRows } = await query(
      `SELECT DISTINCT year, month FROM payroll_records WHERE employee_id = ANY($1::uuid[]) ORDER BY year DESC, month DESC LIMIT 12`,
      [ids]
    );
    const months = periodRows.map((r) => ({ year: r.year, month: r.month }));
    const now = new Date();
    if (!months.some((m) => m.year === now.getFullYear() && m.month === now.getMonth() + 1)) {
      months.unshift({ year: now.getFullYear(), month: now.getMonth() + 1 });
    }

    res.json({ success: true, data: { ...view, availableMonths: months } });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/payroll/payslips — approved/paid payroll records + request status
router.get('/payslips', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT pr.id, pr.employee_id, pr.month, pr.year, pr.gross_earnings, pr.total_deductions, pr.net_pay, pr.earnings, pr.status,
              pr.status AS payroll_status, pr.approved_at, pr.paid_at,
              ps.id AS request_id, ps.status AS request_status, ps.rejection_reason AS request_rejection_reason,
              ps.reviewed_at
       FROM payroll_records pr
       LEFT JOIN LATERAL (
         SELECT id, status, rejection_reason, reviewed_at
         FROM payslip_requests
         WHERE payroll_record_id = pr.id
            OR (payroll_record_id IS NULL AND employee_id = pr.employee_id AND year = pr.year AND month = pr.month)
         ORDER BY (payroll_record_id = pr.id) DESC, COALESCE(requested_at, created_at) DESC
         LIMIT 1
       ) ps ON true
       WHERE pr.employee_id = ANY($1::uuid[]) AND pr.status IN ('APPROVED','PAID')
       ORDER BY pr.year DESC, pr.month DESC`,
      [await ownProfileIds(req.employee)]
    );
    const offered = new Map();
    for (const id of new Set(rows.map((r) => r.employee_id))) offered.set(id, (await payrollService.resolveSalaryStructure(id)).offeredSalary);
    const salaryOf = await salaryResolver(rows);
    res.json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        month: r.month,
        year: r.year,
        monthName: new Date(r.year, r.month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }),
        grossEarnings: parseFloat(r.gross_earnings),
        totalDeductions: parseFloat(r.total_deductions),
        netPay: parseFloat(r.net_pay),
        payrollStatus: r.payroll_status,
        approvedAt: r.approved_at,
        paidAt: r.paid_at,
        requestId: r.request_id,
        requestStatus: r.request_status,
        requestRejectionReason: r.request_rejection_reason,
        downloadable: r.payroll_status === 'PAID' || (r.request_status === 'APPROVED' && !isSalaryOutdated(r, salaryOf(r, offered.get(r.employee_id))))
      }))
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/payroll/payslips/:id — payslip detail
router.get('/payslips/:id', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT pr.*, ps.status AS request_status, ps.rejection_reason AS request_rejection_reason
       FROM payroll_records pr
       LEFT JOIN LATERAL (
         SELECT status, rejection_reason
         FROM payslip_requests
         WHERE payroll_record_id = pr.id
            OR (payroll_record_id IS NULL AND employee_id = pr.employee_id AND year = pr.year AND month = pr.month)
         ORDER BY (payroll_record_id = pr.id) DESC, COALESCE(requested_at, created_at) DESC
         LIMIT 1
       ) ps ON true
       WHERE pr.id = $1 AND pr.employee_id = ANY($2::uuid[])`,
      [req.params.id, await ownProfileIds(req.employee)]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Payslip not found' });
    const r = rows[0];
    if (!['APPROVED', 'PAID'].includes(r.status) && r.request_status !== 'APPROVED') {
      return res.status(403).json({ success: false, message: 'Payslip is not approved yet' });
    }
    await payrollService.requireCurrentSalary(r, 'Your salary was corrected. HR has to calculate and approve this payslip again.');
    const { rows: emp } = await query(
      `SELECT e.employee_id AS emp_code, e.full_name, e.designation, e.department, e.joining_date, e.company_name, e.branch_office, e.bank_name, e.epf_number, e.uan_number, u.email,
              (SELECT jd.bank_account_number FROM employee_joining_details jd WHERE jd.employee_id = e.id LIMIT 1) AS bank_account_number
       FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = $1`,
      [r.employee_id]
    );
    const attSummary = (r.attendance_summary && typeof r.attendance_summary === 'object' && Object.keys(r.attendance_summary).length > 0)
      ? r.attendance_summary
      : await payrollService.getAttendanceSummary(r.employee_id, r.year, r.month, emp[0]?.joining_date || null).catch(() => ({}));
    res.json({
      success: true,
      data: {
        id: r.id,
        month: r.month,
        year: r.year,
        monthName: new Date(r.year, r.month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }),
        periodStart: `${r.year}-${String(r.month).padStart(2, '0')}-01`,
        workingDays: r.working_days,
        presentDays: parseFloat(r.present_days),
        leaveDays: parseFloat(r.leave_days),
        lopDays: parseFloat(r.lop_days),
        lateCount: r.late_count,
        overtimeHours: parseFloat(r.overtime_hours || 0),
        overtimeAmount: parseFloat(r.overtime_amount || 0),
        attendanceSummary: attSummary,
        paidOn: r.paid_at || r.approved_at,
        earnings: r.earnings,
        deductions: r.deductions,
        employerContributions: r.employer_contributions,
        grossEarnings: parseFloat(r.gross_earnings),
        totalDeductions: parseFloat(r.total_deductions),
        netPay: parseFloat(r.net_pay),
        status: r.status,
        requestStatus: r.request_status,
        requestRejectionReason: r.request_rejection_reason,
        employee: emp[0] || {}
      }
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/payroll/payslips/:id/download — PDF (requires approved request or PAID)
router.get('/payslips/:id/download', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT pr.*, ps.status AS request_status, ps.rejection_reason AS request_rejection_reason
       FROM payroll_records pr
       LEFT JOIN LATERAL (
         SELECT status, rejection_reason
         FROM payslip_requests
         WHERE payroll_record_id = pr.id
            OR (payroll_record_id IS NULL AND employee_id = pr.employee_id AND year = pr.year AND month = pr.month)
         ORDER BY (payroll_record_id = pr.id) DESC, COALESCE(requested_at, created_at) DESC
         LIMIT 1
       ) ps ON true
       WHERE pr.id = $1 AND pr.employee_id = ANY($2::uuid[])`,
      [req.params.id, await ownProfileIds(req.employee)]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Payslip not found' });
    const r = rows[0];
    const allowed = r.status === 'PAID' || r.request_status === 'APPROVED';
    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: r.request_status === 'REJECTED'
          ? `Payslip request rejected${r.request_rejection_reason ? ': ' + r.request_rejection_reason : ''}`
          : 'Payslip download is not approved yet. Please request a payslip.'
      });
    }
    await payrollService.requireCurrentSalary(r, 'Your salary was corrected. HR has to calculate and approve this payslip again.');

    const PDFDocument = require('pdfkit');
    const { streamPayslipPdf } = require('./payslipPdf.service');
    const { rows: emp } = await query(
      `SELECT e.employee_id AS emp_code, e.full_name, e.designation, e.department, e.joining_date, e.company_name, e.branch_office, e.bank_name, e.epf_number, e.uan_number,
              (SELECT jd.bank_account_number FROM employee_joining_details jd WHERE jd.employee_id = e.id LIMIT 1) AS bank_account_number
       FROM employees e WHERE e.id = $1`,
      [r.employee_id]
    );
    const e = emp[0] || {};
    let attSummary = (r.attendance_summary && typeof r.attendance_summary === 'object' && Object.keys(r.attendance_summary).length > 0)
      ? r.attendance_summary
      : await payrollService.getAttendanceSummary(r.employee_id, r.year, r.month, e.joining_date || null).catch(() => ({}));

    const doc = new PDFDocument({ margin: 36, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="payslip-${r.year}-${String(r.month).padStart(2, '0')}.pdf"`);
    doc.pipe(res);
    streamPayslipPdf(doc, r, e, attSummary);
    doc.end();
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/payroll/documents — employee's official documents
router.get('/documents', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT id, doc_type, name, period, issued_on, file_url, file_size, mime_type, status, created_at
       FROM employee_official_documents
       WHERE employee_id = $1 AND status != 'ARCHIVED'
       ORDER BY created_at DESC`,
      [req.employee.id]
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/payroll/documents/:id/download — signed URL or local file
router.get('/documents/:id/download', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT * FROM employee_official_documents WHERE id = $1 AND employee_id = $2`,
      [req.params.id, req.employee.id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Document not found' });
    const doc = rows[0];
    if (!doc.file_url) return res.status(404).json({ success: false, message: 'File not available' });

    // S3 objects → signed URL; local uploads → redirect to static path
    if (doc.file_url.includes('.amazonaws.com/') || doc.file_key) {
      try {
        const { getSignedDownloadUrl } = require('../../services/aws/s3.service');
        const key = doc.file_key || doc.file_url.split('.amazonaws.com/')[1];
        const url = await getSignedDownloadUrl(key.split('?')[0], 3600);
        return res.redirect(url);
      } catch (e) {
        logger.warn(`[PAYROLL] signed URL failed for doc ${doc.id}: ${e.message}`);
      }
    }
    if (doc.file_url.startsWith('http')) return res.redirect(doc.file_url);
    return res.redirect(doc.file_url);
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/employee/payroll/pf-summary — YTD PF/ESI from approved payroll records
router.get('/pf-summary', async (req, res, next) => {
  try {
    const year = parseInt(req.query.year || new Date().getFullYear(), 10);
    const ytd = await payrollService.getEmployeePfYtd(await ownProfileIds(req.employee), year);
    const { rows: emp } = await query(
      `SELECT pan_number, aadhaar_number FROM employee_joining_details WHERE employee_id = $1`,
      [req.employee.id]
    ).catch(() => ({ rows: [] }));
    res.json({
      success: true,
      data: {
        year,
        pan: emp[0]?.pan_number || null,
        employeePfYtd: ytd.employee_pf_ytd || 0,
        employeeEsiYtd: ytd.employee_esi_ytd || 0,
        employerPfYtd: ytd.employer_pf_ytd || 0,
        employerEsiYtd: ytd.employer_esi_ytd || 0,
        grossYtd: ytd.gross_ytd || 0,
        netYtd: ytd.net_ytd || 0,
        monthsCount: ytd.months_count || 0
      }
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
