const express = require('express');
const router = express.Router();
const { query } = require('../../config/database');
const payrollService = require('./payroll.service');
const logger = require('../../config/logger');

// This router is mounted inside employee.routes.js AFTER jwtAuth + resolveEmployee,
// so req.employee (employees row) and req.user are already populated.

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
    const view = await payrollService.getEmployeeMonthView(req.employee.id, ym.year, ym.month);

    // Available months = months that have a payroll record OR current month
    const { rows: periodRows } = await query(
      `SELECT DISTINCT year, month FROM payroll_records WHERE employee_id = $1 ORDER BY year DESC, month DESC LIMIT 12`,
      [req.employee.id]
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
      `SELECT pr.id, pr.month, pr.year, pr.gross_earnings, pr.total_deductions, pr.net_pay,
              pr.status AS payroll_status, pr.approved_at, pr.paid_at,
              ps.id AS request_id, ps.status AS request_status, ps.rejection_reason AS request_rejection_reason,
              ps.reviewed_at
       FROM payroll_records pr
       LEFT JOIN payslip_requests ps ON ps.payroll_record_id = pr.id
       WHERE pr.employee_id = $1 AND pr.status IN ('APPROVED','PAID')
       ORDER BY pr.year DESC, pr.month DESC`,
      [req.employee.id]
    );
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
        downloadable: r.payroll_status === 'PAID' || r.request_status === 'APPROVED'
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
       LEFT JOIN payslip_requests ps ON ps.payroll_record_id = pr.id
       WHERE pr.id = $1 AND pr.employee_id = $2`,
      [req.params.id, req.employee.id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Payslip not found' });
    const r = rows[0];
    if (!['APPROVED', 'PAID'].includes(r.status)) {
      return res.status(403).json({ success: false, message: 'Payslip is not approved yet' });
    }
    const { rows: emp } = await query(
      `SELECT e.employee_id AS emp_code, e.full_name, e.designation, e.department, u.email
       FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = $1`,
      [req.employee.id]
    );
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

// POST /api/v1/employee/payroll/payslips/:id/request — request payslip download
router.post('/payslips/:id/request', async (req, res, next) => {
  try {
    const { rows: rec } = await query(
      `SELECT * FROM payroll_records WHERE id = $1 AND employee_id = $2`,
      [req.params.id, req.employee.id]
    );
    if (rec.length === 0) return res.status(404).json({ success: false, message: 'Payslip not found' });
    if (!['APPROVED', 'PAID'].includes(rec[0].status)) {
      return res.status(403).json({ success: false, message: 'Payroll is not approved yet' });
    }

    const { rows } = await query(
      `INSERT INTO payslip_requests (employee_id, payroll_record_id, month, year, status)
       VALUES ($1,$2,$3,$4,'PENDING')
       ON CONFLICT (payroll_record_id) DO UPDATE SET
         status = CASE WHEN payslip_requests.status = 'REJECTED' THEN 'PENDING' ELSE payslip_requests.status END,
         rejection_reason = NULL, reviewed_by = NULL, reviewed_at = NULL, updated_at = NOW()
       RETURNING *`,
      [req.employee.id, rec[0].id, rec[0].month, rec[0].year]
    );
    res.json({ success: true, message: 'Payslip request submitted', data: rows[0] });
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
       LEFT JOIN payslip_requests ps ON ps.payroll_record_id = pr.id
       WHERE pr.id = $1 AND pr.employee_id = $2`,
      [req.params.id, req.employee.id]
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

    const PDFDocument = require('pdfkit');
    const { rows: emp } = await query(
      `SELECT e.employee_id AS emp_code, e.full_name, e.designation, e.department
       FROM employees e WHERE e.id = $1`,
      [req.employee.id]
    );
    const e = emp[0] || {};
    const monthName = new Date(r.year, r.month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
    const lastDay = new Date(r.year, r.month, 0).getDate();
    const fmt = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    function numberToIndianWords(num) {
      const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
        'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
      const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
      const twoDigits = (n) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`);
      const threeDigits = (n) => (n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + twoDigits(n % 100) : ''}` : twoDigits(n));
      const intWords = (n) => {
        if (n === 0) return 'Zero';
        let parts = [];
        const crore = Math.floor(n / 10000000); n %= 10000000;
        const lakh = Math.floor(n / 100000); n %= 100000;
        const thousand = Math.floor(n / 1000); n %= 1000;
        if (crore) parts.push(`${twoDigits(crore)} Crore`);
        if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
        if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
        if (n) parts.push(threeDigits(n));
        return parts.join(' ');
      };
      const val = Math.max(0, Number(num || 0));
      const rupees = Math.floor(val);
      const paise = Math.round((val - rupees) * 100);
      return paise > 0 ? `${intWords(rupees)} and ${twoDigits(paise)} Paise only` : `${intWords(rupees)} only`;
    }

    const doc = new PDFDocument({ margin: 36, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="payslip-${r.year}-${String(r.month).padStart(2, '0')}.pdf"`);
    doc.pipe(res);

    const left = 36;
    const pageW = 595.28 - 72; // 523.28

    // ── Header (Reference PDF 2 layout + PDF 1 company details) ──
    doc.font('Helvetica-Bold').fontSize(15).fillColor('#111827')
      .text('Yohesa Marketing And Consultation Pvt Ltd', left, 38, { width: 340 });
    doc.font('Helvetica').fontSize(8.5).fillColor('#4B5563')
      .text('Rajnandani Tower, 401-4010, Fourth Floor, Above HDFC Bank, Dighi, Pune - 411015', left, 58, { width: 340 });

    doc.font('Helvetica').fontSize(9).fillColor('#6B7280')
      .text('Payslip For the Month', left + 350, 38, { width: pageW - 350, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#111827')
      .text(monthName, left + 350, 52, { width: pageW - 350, align: 'right' });

    doc.moveTo(left, 82).lineTo(left + pageW, 82).strokeColor('#E5E7EB').lineWidth(1).stroke();

    // ── Two Side-by-Side Rounded Boxes: EMPLOYEE SUMMARY & ATTENDANCE SUMMARY ──
    const boxY = 96;
    const boxGap = 14;
    const boxW = (pageW - boxGap) / 2;
    const boxH = 148;

    doc.roundedRect(left, boxY, boxW, boxH, 8).strokeColor('#CBD5E1').lineWidth(1).stroke();
    doc.roundedRect(left + boxW + boxGap, boxY, boxW, boxH, 8).strokeColor('#CBD5E1').lineWidth(1).stroke();

    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#111827')
      .text('EMPLOYEE SUMMARY', left + 14, boxY + 12);
    const empRows = [
      ['Employee Name', e.full_name || '—'],
      ['Employee Code', e.emp_code || '—'],
      ['Designation', e.designation || '—'],
      ['Department', e.department || '—'],
      ['Pay Period', monthName],
      ['Pay Cycle', `From: 1 To: ${lastDay}`]
    ];
    let ey = boxY + 34;
    empRows.forEach(([k, v]) => {
      doc.font('Helvetica').fontSize(8.5).fillColor('#4B5563').text(k, left + 14, ey, { width: 92 });
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827').text(`: ${v}`, left + 106, ey, { width: boxW - 118 });
      ey += 17;
    });

    const rightBoxX = left + boxW + boxGap;
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#111827')
      .text('ATTENDANCE SUMMARY', rightBoxX + 14, boxY + 12);
    const attRows = [
      ['Total Working Days', String(r.working_days ?? 0)],
      ['Days Present', String(parseFloat(r.present_days || 0))],
      ['Leave Days', String(parseFloat(r.leave_days || 0))],
      ['LOP Days', String(parseFloat(r.lop_days || 0))],
      ['Late Marks', String(r.late_count ?? 0)],
      ['Overtime Hours', `${Number(r.overtime_hours || 0).toFixed(2)} hrs`]
    ];
    let ay = boxY + 34;
    attRows.forEach(([k, v]) => {
      doc.font('Helvetica').fontSize(8.5).fillColor('#4B5563').text(k, rightBoxX + 14, ay, { width: 112 });
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827').text(`: ${v}`, rightBoxX + 128, ay, { width: boxW - 140 });
      ay += 17;
    });

    // ── EARNINGS & DEDUCTIONS Two-Column Table ──
    const earningsList = Array.isArray(r.earnings) ? r.earnings : [];
    const deductionsList = (Array.isArray(r.deductions) ? r.deductions : []).filter((d) => Number(d.amount || 0) > 0);
    const maxRows = Math.max(earningsList.length, deductionsList.length, 1);
    const rowH = 20;
    const tableY = boxY + boxH + 18;
    const headerH = 44;
    const footerBarH = 28;
    const tableH = headerH + maxRows * rowH + footerBarH + 8;

    doc.roundedRect(left, tableY, pageW, tableH, 8).strokeColor('#CBD5E1').lineWidth(1).stroke();

    const halfW = pageW / 2;
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827')
      .text('EARNINGS', left + 14, tableY + 10)
      .text('DEDUCTIONS', left + halfW + 14, tableY + 10);

    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#4B5563')
      .text('Particular', left + 14, tableY + 28)
      .text('Amount', left + halfW - 95, tableY + 28, { width: 80, align: 'right' })
      .text('Particular', left + halfW + 14, tableY + 28)
      .text('Amount', left + pageW - 95, tableY + 28, { width: 80, align: 'right' });

    doc.moveTo(left + 10, tableY + 42).lineTo(left + pageW - 10, tableY + 42).strokeColor('#E5E7EB').stroke();

    for (let i = 0; i < maxRows; i++) {
      const ry = tableY + headerH + 6 + i * rowH;
      const earn = earningsList[i];
      const ded = deductionsList[i];
      if (earn) {
        doc.font('Helvetica').fontSize(8.8).fillColor('#1F2937')
          .text(earn.label, left + 14, ry, { width: halfW - 115 })
          .text(fmt(earn.amount), left + halfW - 95, ry, { width: 80, align: 'right' });
      }
      if (ded) {
        doc.font('Helvetica').fontSize(8.8).fillColor('#1F2937')
          .text(ded.label, left + halfW + 14, ry, { width: halfW - 115 })
          .text(fmt(ded.amount), left + pageW - 95, ry, { width: 80, align: 'right' });
      }
    }

    // Blue bottom bar inside Earnings/Deductions box
    const barY = tableY + tableH - footerBarH;
    doc.rect(left + 1, barY, pageW - 2, footerBarH - 1).fill('#2563EB');
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#FFFFFF')
      .text('Gross Earnings:', left + 14, barY + 8)
      .text(fmt(r.gross_earnings), left + halfW - 110, barY + 8, { width: 95, align: 'right' })
      .text('Total Deductions:', left + halfW + 14, barY + 8)
      .text(fmt(r.total_deductions), left + pageW - 110, barY + 8, { width: 95, align: 'right' });

    // ── NET AMOUNT DUE Rounded Box ──
    const netY = tableY + tableH + 16;
    const netH = 44;
    doc.roundedRect(left, netY, pageW, netH, 8).strokeColor('#CBD5E1').lineWidth(1).stroke();
    doc.rect(left + pageW - 145, netY + 1, 144, netH - 2).fill('#2563EB');

    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827')
      .text('NET AMOUNT DUE:', left + 14, netY + 9);
    doc.font('Helvetica').fontSize(8).fillColor('#6B7280')
      .text('Gross Earnings - Total Deductions', left + 14, netY + 24);
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#FFFFFF')
      .text(fmt(r.net_pay), left + pageW - 140, netY + 14, { width: 130, align: 'center' });

    // ── Amount in Words ──
    const wordsY = netY + netH + 14;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#111827')
      .text(`Amount In Words: `, left, wordsY, { continued: true })
      .font('Helvetica').text(numberToIndianWords(r.net_pay));

    // ── Employer Contributions (displayed separately, not deducted) ──
    const er = Array.isArray(r.employer_contributions) ? r.employer_contributions : [];
    const empBoxY = wordsY + 22;
    if (er.length > 0) {
      const empBoxH = 26 + er.length * 15 + 8;
      doc.roundedRect(left, empBoxY, pageW, empBoxH, 6).strokeColor('#E2E8F0').lineWidth(1).stroke();
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#334155')
        .text('Employer Contributions (Displayed Separately — Not Deducted from Take-Home Pay)', left + 12, empBoxY + 8);
      let cy = empBoxY + 24;
      er.forEach((c) => {
        doc.font('Helvetica').fontSize(8.5).fillColor('#475569')
          .text(c.label, left + 12, cy, { width: 250 })
          .text(fmt(c.amount), left + pageW - 110, cy, { width: 95, align: 'right' });
        cy += 15;
      });
    }

    // ── Footer ──
    doc.font('Helvetica').fontSize(8.5).fillColor('#6B7280')
      .text('--- This Is A Computer Generated Payslip, No Signature Required. ---', left, 780, { width: pageW, align: 'center' });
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
    const ytd = await payrollService.getEmployeePfYtd(req.employee.id, year);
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
