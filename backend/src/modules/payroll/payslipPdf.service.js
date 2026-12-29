const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const { resolveCompany } = require('./companies');
const { salaryOfPayroll } = require('../../utils/helpers/salaryProfile');

// Resolve the YOHESA emblem across common deploy layouts so the payslip logo
// is found whether the process runs from src/, backend/, or the repo root.
const LOGO_CANDIDATES = [
  path.join(__dirname, '../../assets/yohesa-logo.png'),   // src/modules/payroll -> src/assets
  path.join(__dirname, '../../../assets/yohesa-logo.png'), // -> backend/assets
  path.join(process.cwd(), 'src/assets/yohesa-logo.png'),
  path.join(process.cwd(), 'assets/yohesa-logo.png'),
  path.join(process.cwd(), 'public/assets/yohesa-logo.png')
];
const LOGO_PATH = LOGO_CANDIDATES.find((p) => fs.existsSync(p)) || LOGO_CANDIDATES[0];
let logoWarned = false;
function warnLogoOnce(message) {
  if (!logoWarned) {
    logoWarned = true;
    console.warn(`[PAYSLIP] Logo issue: ${message}`);
  }
}

function numberToIndianWords(num) {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (n) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`);
  const threeDigits = (n) => (n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + twoDigits(n % 100) : ''}` : twoDigits(n));
  const intWords = (n) => {
    if (n === 0) return 'Zero';
    const parts = [];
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

/**
 * Generates the combined 2-part GKP Payslip PDF:
 * - Part 1 (Content): Company header, Employee Summary, Earnings | Deductions, Net Amount Due,
 *   Amount in Words, and Employer Contributions (EPF 3.67%, EPS 8.33%, ESI 3.25% — not deducted).
 * - Part 2 (Attendance Summary): Total Working Days, Present Days, Paid Leave Days,
 *   Unpaid Leave Days, Absent Days, Half Days, Holidays, Week Off Days, Total Overtime Hours, Total Payable Days.
 */
function streamPayslipPdf(doc, r, e = {}, attSummary = {}) {
  const monthName = new Date(r.year, r.month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const lastDay = new Date(r.year, r.month, 0).getDate();
  const fmt = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const left = 36;
  const pageW = 595.28 - 72; // 523.28

  // Company resolution: persisted payroll record > employee profile > default
  const company = resolveCompany(r.company_name || e.company_name);
  const companyName = company.name;
  const companyAddress = company.address;

  // ── Header: YOHESA emblem + dynamic company name & shared Pune address ──────
  let headerTextX = left;
  if (fs.existsSync(LOGO_PATH)) {
    try {
      doc.image(LOGO_PATH, left, 30, { fit: [42, 38], align: 'left', valign: 'center' });
      headerTextX = left + 52;
    } catch (logoErr) {
      warnLogoOnce(`failed to render ${LOGO_PATH}: ${logoErr.message}`);
    }
  } else {
    warnLogoOnce(`logo file not found (checked: ${LOGO_CANDIDATES.join(', ')})`);
  }
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#111827')
    .text(companyName, headerTextX, 34, { width: 330 });
  doc.font('Helvetica').fontSize(8.5).fillColor('#4B5563')
    .text(companyAddress, headerTextX, 52, { width: 340 });

  doc.font('Helvetica').fontSize(9).fillColor('#6B7280')
    .text('Payslip For the Month', left + 350, 36, { width: pageW - 350, align: 'right' });
  doc.font('Helvetica-Bold').fontSize(12).fillColor('#111827')
    .text(monthName, left + 350, 50, { width: pageW - 350, align: 'right' });

  doc.moveTo(left, 78).lineTo(left + pageW, 78).strokeColor('#E5E7EB').lineWidth(1).stroke();

  // ── Side-by-Side Rounded Boxes: EMPLOYEE SUMMARY & ATTENDANCE SUMMARY ──────
  const boxY = 92;
  const boxGap = 14;
  const boxW = (pageW - boxGap) / 2;
  const boxH = 198;

  doc.roundedRect(left, boxY, boxW, boxH, 8).strokeColor('#CBD5E1').lineWidth(1).stroke();
  doc.roundedRect(left + boxW + boxGap, boxY, boxW, boxH, 8).strokeColor('#CBD5E1').lineWidth(1).stroke();

  doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#111827')
    .text('EMPLOYEE SUMMARY', left + 14, boxY + 12);

  const unitLocation = (() => {
    const raw = String(e.branch_office || e.work_location || '').trim();
    if (!raw) return '-';
    const city = raw.split('-')[0].trim();
    return city ? city.charAt(0).toUpperCase() + city.slice(1).toLowerCase() : raw;
  })();

  const empRows = [
    ['Employee Name', e.full_name || '—'],
    ['Designation', e.designation || '—'],
    ['Employee Code', e.emp_code || e.employee_id || '—'],
    ['Department', e.department || '—'],
    ['Unit / Location', unitLocation],
    ['Pay Period', monthName],
    ['Pay Cycle', `From: 1 To: ${lastDay}`],
    ['Offered Salary', `${fmt(salaryOfPayroll(r))} / month`]
  ];
  let ey = boxY + 36;
  empRows.forEach(([k, v]) => {
    doc.font('Helvetica').fontSize(8.5).fillColor('#4B5563').text(k, left + 14, ey, { width: 92 });
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827').text(`: ${v}`, left + 106, ey, { width: boxW - 118 });
    ey += 20;
  });

  const rightBoxX = left + boxW + boxGap;
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#111827')
    .text('ATTENDANCE SUMMARY', rightBoxX + 14, boxY + 12);

  const workingDays = Number(r.working_days ?? attSummary.workingDays ?? 0);
  const presentDays = Number(r.present_days ?? attSummary.presentDays ?? 0);
  const bankAccountNo = e.bank_account_number || e.bank_account_no || '-';
  const bankName = e.bank_name || '-';
  const statutory = company.statutoryApplicable !== false;
  const epfNo = statutory ? (e.epf_number || e.pf_number || '-') : 'N/A';
  const uanNo = statutory ? (e.uan_number || '-') : 'N/A';

  const attRows = [
    ['Total Working Days', workingDays.toFixed(1)],
    ['Present Days', presentDays.toFixed(1)],
    ['Bank Name', String(bankName)],
    ['Bank Account No', String(bankAccountNo)],
    ['EPF No', String(epfNo)],
    ['UAN No', String(uanNo)]
  ];
  let ay = boxY + 36;
  attRows.forEach(([k, v]) => {
    doc.font('Helvetica').fontSize(8.5).fillColor('#4B5563').text(k, rightBoxX + 14, ay, { width: 140 });
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827').text(`: ${v}`, rightBoxX + 154, ay, { width: boxW - 166 });
    ay += 20;
  });

  // ── EARNINGS & DEDUCTIONS Two-Column Table ──────────────────────────────────
  const earningsList = Array.isArray(r.earnings) ? r.earnings : [];
  const deductionsList = (Array.isArray(r.deductions) ? r.deductions : []).filter((d) => Number(d.amount || 0) > 0);
  const maxRows = Math.max(earningsList.length, deductionsList.length, 1);
  const rowH = 19;
  const tableY = boxY + boxH + 14;
  const headerH = 42;
  const footerBarH = 26;
  const tableH = headerH + maxRows * rowH + footerBarH + 8;

  doc.roundedRect(left, tableY, pageW, tableH, 8).strokeColor('#CBD5E1').lineWidth(1).stroke();

  const halfW = pageW / 2;
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827')
    .text('EARNINGS', left + 14, tableY + 10)
    .text('DEDUCTIONS', left + halfW + 14, tableY + 10);

  doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#4B5563')
    .text('Particular', left + 14, tableY + 26)
    .text('Amount', left + halfW - 95, tableY + 26, { width: 80, align: 'right' })
    .text('Particular', left + halfW + 14, tableY + 26)
    .text('Amount', left + pageW - 95, tableY + 26, { width: 80, align: 'right' });

  doc.moveTo(left + 10, tableY + 40).lineTo(left + pageW - 10, tableY + 40).strokeColor('#E5E7EB').stroke();

  for (let i = 0; i < maxRows; i++) {
    const ry = tableY + headerH + 6 + i * rowH;
    const earn = earningsList[i];
    const ded = deductionsList[i];
    if (earn) {
      doc.font('Helvetica').fontSize(8.6).fillColor('#1F2937')
        .text(earn.label, left + 14, ry, { width: halfW - 115 })
        .text(fmt(earn.amount), left + halfW - 95, ry, { width: 80, align: 'right' });
    }
    if (ded) {
      doc.font('Helvetica').fontSize(8.6).fillColor('#1F2937')
        .text(ded.label, left + halfW + 14, ry, { width: halfW - 115 })
        .text(fmt(ded.amount), left + pageW - 95, ry, { width: 80, align: 'right' });
    }
  }

  // Blue summary bar inside Earnings/Deductions box
  const barY = tableY + tableH - footerBarH;
  doc.rect(left + 1, barY, pageW - 2, footerBarH - 1).fill('#2563EB');
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#FFFFFF')
    .text('Gross Earnings:', left + 14, barY + 7)
    .text(fmt(r.gross_earnings), left + halfW - 110, barY + 7, { width: 95, align: 'right' })
    .text('Total Deductions:', left + halfW + 14, barY + 7)
    .text(fmt(r.total_deductions), left + pageW - 110, barY + 7, { width: 95, align: 'right' });

  // ── NET AMOUNT DUE Rounded Box ──────────────────────────────────────────────
  const netY = tableY + tableH + 14;
  const netH = 42;
  doc.roundedRect(left, netY, pageW, netH, 8).strokeColor('#CBD5E1').lineWidth(1).stroke();
  doc.rect(left + pageW - 145, netY + 1, 144, netH - 2).fill('#2563EB');

  doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827')
    .text('NET AMOUNT DUE:', left + 14, netY + 8);
  doc.font('Helvetica').fontSize(8).fillColor('#6B7280')
    .text('Gross Earnings - Total Deductions', left + 14, netY + 23);
  doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#FFFFFF')
    .text(fmt(r.net_pay), left + pageW - 140, netY + 13, { width: 130, align: 'center' });

  // ── Amount in Words ─────────────────────────────────────────────────────────
  const wordsY = netY + netH + 12;
  doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#111827')
    .text('Amount In Words: ', left, wordsY, { continued: true })
    .font('Helvetica').text(numberToIndianWords(r.net_pay));

  // ── Employer Contributions (displayed separately, not deducted) ─────────────
  const er = Array.isArray(r.employer_contributions) ? r.employer_contributions : [];
  const empBoxY = wordsY + 20;
  if (er.length > 0) {
    const empBoxH = 24 + er.length * 14 + 6;
    doc.roundedRect(left, empBoxY, pageW, empBoxH, 6).strokeColor('#E2E8F0').lineWidth(1).stroke();
    doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#334155')
      .text('Employer Contributions (Displayed Separately — Not Deducted from Take-Home Pay)', left + 12, empBoxY + 7);
    let cy = empBoxY + 22;
    er.forEach((c) => {
      doc.font('Helvetica').fontSize(8.3).fillColor('#475569')
        .text(c.label, left + 12, cy, { width: 250 })
        .text(fmt(c.amount), left + pageW - 110, cy, { width: 95, align: 'right' });
      cy += 14;
    });
  }

  // ── Footer ──────────────────────────────────────────────────────────────────
  doc.font('Helvetica').fontSize(8.5).fillColor('#6B7280')
    .text('--- This Is A Computer Generated Payslip, No Signature Required. ---', left, 785, { width: pageW, align: 'center' });
}

function generatePayslipPdfBuffer(record, employee, attendanceSummary = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 36, size: 'A4' });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    streamPayslipPdf(doc, record, employee, attendanceSummary);
    doc.end();
  });
}

module.exports = {
  streamPayslipPdf,
  generatePayslipPdfBuffer,
  numberToIndianWords
};
