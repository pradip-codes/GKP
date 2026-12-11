const PDFDocument = require('pdfkit');

// YOHESA 7-page Appointment Letter generator
// Layout/colors mirror the official YOHESA/OL letter template.

const COMPANY_NAME = 'YOHESA MARKETING AND CONSULTATION PVT LTD';
const COMPANY_ADDRESS = 'Rajnandani Tower, Fourth Floor, Above HDFC Bank, Dighi, Pune - 411015';
const COMPANY_EMAIL = 'Sharad.singh@yohesa.com';

const COLOR_HEADER = '#1B5E20';
const COLOR_TEXT = '#262D2C';
const COLOR_MUTED = '#66766B';
const COLOR_FILL = '#EAF4EE';
const COLOR_FILL_ALT = '#F5F9F7';
const COLOR_BORDER = '#DCE7DF';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 48;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const TOTAL_PAGES = 7;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function fmtDate(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function todayFormatted() {
  return fmtDate(new Date());
}

function inr(n) {
  return `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Salary computation mirrors payroll.service.js statutory rules applied to
// the authoritative monthly offered_salary (employees.offered_salary).
function computeSalaryStructure(monthlySalary) {
  const basic = round2(monthlySalary || 0);
  const da = 0, hra = 0, special = 0, otherEarnings = 0;
  const grossA = round2(basic + da + hra + special + otherEarnings);

  const minSalary = 16000, pfCeiling = 15000;
  const statutoryApplies = grossA >= minSalary;
  const pfBase = Math.min(basic + da, pfCeiling);
  const employeePF = statutoryApplies ? round2(pfBase * 0.12) : 0;
  const employerEPF = statutoryApplies ? round2(pfBase * 0.0367) : 0;
  const employerEPS = statutoryApplies ? round2(pfBase * 0.0833) : 0;

  const esiEligible = grossA > 0 && grossA <= 21000;
  const employeeESI = esiEligible ? round2(grossA * 0.0075) : 0;
  const employerESI = esiEligible ? round2(grossA * 0.0325) : 0;

  // Maharashtra Professional Tax slabs (non-February)
  let professionalTax = 0;
  if (grossA > 7500 && grossA <= 10000) professionalTax = 175;
  else if (grossA > 10000) professionalTax = 200;

  const totalDeductions = round2(employeePF + employeeESI + professionalTax);
  const netSalary = round2(grossA - totalDeductions);
  const totalBenefits = round2(employerEPF + employerEPS + employerESI);
  const totalCost = round2(grossA + totalBenefits);

  return {
    basic, da, hra, special, otherEarnings, grossA,
    employeePF, employeeESI, professionalTax, totalDeductions, netSalary,
    employerEPF, employerEPS, employerESI, totalBenefits, totalCost
  };
}

function drawHeader(doc, pageNo, opts = {}) {
  // Thin dark-green strip at the very top of every page
  doc.save();
  doc.rect(0, 0, PAGE_W, 6).fill(COLOR_HEADER);
  doc.restore();

  const top = 22;
  doc.font('Helvetica-Bold').fontSize(12.5).fillColor(COLOR_HEADER)
    .text(COMPANY_NAME, MARGIN_X, top, { width: CONTENT_W * 0.62 });
  doc.font('Helvetica').fontSize(8).fillColor(COLOR_MUTED)
    .text(COMPANY_ADDRESS, MARGIN_X + CONTENT_W * 0.38, top + 2, { width: CONTENT_W * 0.62, align: 'right' })
    .text(COMPANY_EMAIL, MARGIN_X + CONTENT_W * 0.38, top + 12, { width: CONTENT_W * 0.62, align: 'right' });

  if (opts.kicker || opts.title) {
    const y = 58;
    if (opts.kicker) {
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLOR_MUTED)
        .text(opts.kicker, MARGIN_X, y, { width: CONTENT_W, align: 'right' });
    }
    doc.font('Helvetica-Bold').fontSize(14).fillColor(COLOR_HEADER)
      .text(opts.title || '', MARGIN_X, y + (opts.kicker ? 14 : 4), { width: CONTENT_W });
    const ruleY = y + (opts.kicker ? 32 : 22);
    doc.moveTo(MARGIN_X, ruleY).lineTo(PAGE_W - MARGIN_X, ruleY)
      .strokeColor(COLOR_BORDER).lineWidth(1).stroke();
    return ruleY + 12;
  }
  return 62;
}

function drawFooter(doc, pageNo) {
  const y = PAGE_H - 46;
  doc.font('Helvetica').fontSize(8).fillColor(COLOR_MUTED)
    .text(`${COMPANY_NAME}  Page ${pageNo} of ${TOTAL_PAGES}`, MARGIN_X, y, { width: CONTENT_W, align: 'center' });
}

function drawSignatory(doc, y) {
  doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT)
    .text('Authorized Signatory ________________________', MARGIN_X, y)
    .text('Designation ________________________', MARGIN_X, y + 16);
  return y + 34;
}

function drawFieldRow(doc, label, value, x, y, labelW = 110) {
  doc.font('Helvetica-Bold').fontSize(10).fillColor(COLOR_TEXT).text(label, x, y, { width: labelW });
  doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT).text(value || '', x + labelW, y, { width: CONTENT_W - labelW });
}

function generateAppointmentLetterPdf(data) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
      const chunks = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const name = data.candidateName || 'Employee';
      const firstName = String(name).trim().split(/\s+/)[0] || name;
      const empCode = data.employeeCode || '';
      const designation = data.designation || '';
      const location = String(data.location || '').toUpperCase();
      const joiningDate = fmtDate(data.joiningDate) || '';
      const letterDate = data.letterDate ? fmtDate(data.letterDate) : todayFormatted();
      const refNo = `YOHESA/OL/${empCode}`;
      const addressLines = Array.isArray(data.addressLines) && data.addressLines.length
        ? data.addressLines : ['Not specified'];
      const salary = computeSalaryStructure(data.monthlySalary);
      const annual = (n) => round2(n * 12);

      // ── Page 1: Appointment Letter ──
      let y = drawHeader(doc, 1);
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT);
      doc.text(`Ref: ${refNo}`, MARGIN_X, y, { width: CONTENT_W * 0.55 });
      doc.text(`Date: ${letterDate}`, MARGIN_X + CONTENT_W * 0.55, y, { width: CONTENT_W * 0.45, align: 'right' });
      y = doc.y + 18;

      doc.font('Helvetica-Bold').fontSize(11).fillColor(COLOR_TEXT).text(name, MARGIN_X, y);
      y = doc.y + 2;
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT);
      addressLines.forEach((line) => { doc.text(String(line), MARGIN_X, y); y = doc.y + 1; });
      y += 6;
      doc.text(`Emp Code: ${empCode}`, MARGIN_X, y); y = doc.y + 14;

      doc.font('Helvetica-Bold').fontSize(10.5).fillColor(COLOR_TEXT)
        .text(`Sub: Appointment as ${designation} at ${location} with effect from ${joiningDate}. Joining time: As communicated.`, MARGIN_X, y, { width: CONTENT_W });
      y = doc.y + 12;

      const body = [
        `Dear ${firstName},`,
        'With reference to your application, interviews and information submitted by you, we are pleased to appoint you in the position, location and from the date mentioned above.',
        'Your appointment is subject to performance, productivity and the terms of employment. Your salary structure is provided in Annexure-I.',
        'The terms and conditions of employment are appended as Annexure-II. Please read and understand them carefully.',
        'Please sign and return the duplicate copy of this letter as acknowledgement of your acceptance.',
        'Yours faithfully,',
        'For YOHESA MARKETING AND CONSULTATION PVT LTD'
      ];
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT);
      body.forEach((para) => {
        doc.text(para, MARGIN_X, y, { width: CONTENT_W });
        y = doc.y + (para === 'Yours faithfully,' || para.startsWith('For YOHESA') ? 4 : 8);
      });
      y += 18;
      drawSignatory(doc, y);
      drawFooter(doc, 1);

      // ── Page 2: Annexure-I Salary Structure ──
      doc.addPage();
      y = drawHeader(doc, 2, { kicker: 'ANNEXURE-I', title: 'ANNEXURE I — SALARY STRUCTURE' });
      doc.font('Helvetica').fontSize(9).fillColor(COLOR_MUTED)
        .text(`Ref: ${refNo} dated ${letterDate}`, MARGIN_X, y);
      y = doc.y + 10;

      const cols = [CONTENT_W * 0.52, CONTENT_W * 0.24, CONTENT_W * 0.24];
      const x0 = MARGIN_X;
      const rows = [
        { section: 'EARNINGS' },
        { label: 'Basic Salary', m: salary.basic },
        { label: 'DA', m: salary.da },
        { label: 'HRA', m: salary.hra },
        { label: 'Special Allowance', m: salary.special },
        { label: 'Other Applicable Earnings', m: salary.otherEarnings },
        { label: 'Gross Total Earnings (A)', m: salary.grossA, bold: true, fill: true },
        { section: 'DEDUCTIONS' },
        { label: 'Employee PF', m: salary.employeePF },
        { label: 'Employee ESI', m: salary.employeeESI },
        { label: 'Professional Tax (PTS)', m: salary.professionalTax },
        { label: 'Other Applicable Deductions', m: 0 },
        { label: 'Total Deductions (B)', m: salary.totalDeductions, bold: true, fill: true },
        { label: 'Net Salary (A-B)', m: salary.netSalary, bold: true },
        { section: 'EMPLOYER CONTRIBUTIONS' },
        { label: 'Employer EPF', m: salary.employerEPF },
        { label: 'Employer EPS', m: salary.employerEPS },
        { label: 'Employer ESI', m: salary.employerESI },
        { label: 'Other Employer Benefits', m: 0 },
        { label: 'Total Benefits (C)', m: salary.totalBenefits, bold: true, fill: true },
        { label: 'Total Cost to Company (A+C)', m: salary.totalCost, bold: true, fill: true }
      ];

      // Header row
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(COLOR_TEXT);
      doc.rect(x0, y, CONTENT_W, 20).fill(COLOR_FILL);
      doc.fillColor(COLOR_HEADER)
        .text('Components', x0 + 8, y + 6, { width: cols[0] - 8 })
        .text('Monthly (INR)', x0 + cols[0] + 8, y + 6, { width: cols[1] - 8, align: 'right' })
        .text('Annually (INR)', x0 + cols[0] + cols[1] + 8, y + 6, { width: cols[2] - 8, align: 'right' });
      doc.strokeColor(COLOR_BORDER).lineWidth(1)
        .rect(x0, y, CONTENT_W, 20).stroke();
      y += 20;

      rows.forEach((r) => {
        if (r.section) {
          doc.font('Helvetica-Bold').fontSize(9).fillColor(COLOR_HEADER)
            .text(r.section, x0 + 8, y + 6, { width: CONTENT_W - 16 });
          doc.rect(x0, y, CONTENT_W, 18).fillAndStroke(COLOR_FILL_ALT, COLOR_BORDER);
          y += 18;
          return;
        }
        const h = 20;
        if (r.fill) doc.rect(x0, y, CONTENT_W, h).fill(COLOR_FILL);
        doc.strokeColor(COLOR_BORDER).lineWidth(0.75).rect(x0, y, CONTENT_W, h).stroke();
        const f = r.bold ? 'Helvetica-Bold' : 'Helvetica';
        doc.font(f).fontSize(9.5).fillColor(COLOR_TEXT);
        doc.text(r.label, x0 + 8, y + 5, { width: cols[0] - 8 });
        doc.text(inr(r.m), x0 + cols[0] + 8, y + 5, { width: cols[1] - 8, align: 'right' });
        doc.text(inr(annual(r.m)), x0 + cols[0] + cols[1] + 8, y + 5, { width: cols[2] - 8, align: 'right' });
        y += h;
      });

      y += 24;
      drawSignatory(doc, y);
      drawFooter(doc, 2);

      // ── Page 3: Annexure-II Terms & Conditions ──
      doc.addPage();
      y = drawHeader(doc, 3, { kicker: 'ANNEXURE-II', title: 'ANNEXURE-II — TERMS AND CONDITIONS' });
      doc.font('Helvetica').fontSize(9).fillColor(COLOR_MUTED)
        .text(`Appendix to Appointment Letter: ${refNo}`, MARGIN_X, y);
      doc.text(`Date ${letterDate}`, MARGIN_X + CONTENT_W * 0.6, y, { width: CONTENT_W * 0.4, align: 'right' });
      y = doc.y + 14;

      const terms = [
        '1. All new employees shall be on a probation period of six (6) months from the date of joining. During this period, the employee\u2019s performance, conduct and suitability for the position will be evaluated. Confirmation will be based on satisfactory completion of probation as determined by management and communicated in writing.',
        '2. Login time is 9:30 AM sharp, as per the official office clock. Any login after 9:30 AM will be recorded as a late mark. A deduction of Rs. 50 per late mark may apply, subject to applicable law.',
        '3. Employees must provide a minimum notice period of 30 days before resignation, subject to the applicable employment terms and law.',
        '4. Leave taken immediately before and after a weekly off may be treated as sandwich leave, with applicable leave or wage adjustments made in accordance with company policy and applicable law.',
        '5. Unplanned leave without prior approval may attract disciplinary action. Any proposed penalty or deduction of Rs. 500 per day will be subject to applicable law.',
        '6. The monthly salary cycle will run from the 1st to the last calendar day of each month. Salary will ordinarily be credited on the 15th of the following month, subject to applicable statutory requirements.',
        '7. All employees are required to read, understand and comply with the company\u2019s Code of Conduct, office rules, attendance requirements and HR policies. Acceptance of these terms is mandatory at the time of joining.'
      ];
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT);
      terms.forEach((t) => {
        doc.text(t, MARGIN_X, y, { width: CONTENT_W });
        y = doc.y + 10;
      });
      drawFooter(doc, 3);

      // ── Page 4: Self Declaration ──
      doc.addPage();
      y = drawHeader(doc, 4, { kicker: 'SELF DECLARATION', title: 'SELF DECLARATION' });
      doc.font('Helvetica').fontSize(9).fillColor(COLOR_MUTED)
        .text(`Date: ${letterDate}`, MARGIN_X, y, { width: CONTENT_W, align: 'right' });
      y = doc.y + 14;

      const declaration = [
        `I, ${name}, employed as ${designation} at ${COMPANY_NAME}, hereby declare that the personal information, educational qualifications, employment history and supporting documents submitted by me during the recruitment and joining process are true, complete and accurate to the best of my knowledge.`,
        'I understand that my appointment is subject to verification of the information and documents provided by me. I agree to promptly inform the HR department of any changes to my personal details, contact information or banking information.',
        'I confirm that I have read and understood the appointment letter, salary structure, Terms and Conditions, Code of Conduct, confidentiality requirements and applicable company policies.',
        'I agree to perform my assigned duties honestly, maintain professional conduct, protect confidential company and customer information, and comply with lawful instructions issued by the management.',
        'I understand that any material misrepresentation, submission of false documents or serious violation of company policies may result in appropriate disciplinary action in accordance with applicable law.',
        'I confirm that I am accepting the employment voluntarily and that I have had the opportunity to read and understand the terms applicable to my employment.',
        'I hereby acknowledge and accept the above declaration.'
      ];
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT);
      declaration.forEach((p) => {
        doc.text(p, MARGIN_X, y, { width: CONTENT_W });
        y = doc.y + 8;
      });
      y += 10;
      drawFieldRow(doc, 'Name', name, MARGIN_X, y); y += 18;
      drawFieldRow(doc, 'Employee Code', empCode, MARGIN_X, y); y += 18;
      drawFieldRow(doc, 'Designation', designation, MARGIN_X, y); y += 22;
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT)
        .text('Employee Signature: ________________________', MARGIN_X, y);
      doc.text(`Date ${letterDate}`, MARGIN_X + CONTENT_W * 0.6, y, { width: CONTENT_W * 0.4, align: 'right' });
      drawFooter(doc, 4);

      // ── Page 5: Employee Code of Conduct ──
      doc.addPage();
      y = drawHeader(doc, 5, { kicker: 'EMPLOYEE CODE OF CONDUCT', title: 'EMPLOYEE CODE OF CONDUCT' });
      y += 6;
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT)
        .text(`This Code of Conduct applies to employees of ${COMPANY_NAME} and must be read with applicable company policies.`, MARGIN_X, y, { width: CONTENT_W });
      y = doc.y + 10;

      const coc = [
        '1. OFFICE TIMING AND LATE MARKS: The official reporting time is 9:30 AM as per the office clock. Any entry after 9:30 AM will be recorded as a late mark. A deduction of Rs. 50 per late mark may apply, subject to applicable law and company policy.',
        '2. UNAUTHORIZED ABSENCE: Employees must maintain regular attendance and inform their reporting manager or HR about any absence. Absence from work for seven consecutive days without communication or a valid reason may be treated as unauthorized absence and may initiate disciplinary proceedings. Salary and incentives will be dealt with according to applicable law and the relevant incentive policy.',
        '3. LEAVE APPLICATION AND APPROVAL: Employees wishing to take leave on working days must submit a Leave Application Form and obtain prior approval from their reporting manager. Employees should not assume leave is approved until confirmation is received.',
        '4. UNPLANNED LEAVE: Leave taken without prior approval may attract disciplinary action. A proposed penalty of Rs. 500 per day shall apply only to the extent permitted by applicable law.',
        '5. SANDWICH LEAVE POLICY: Where an employee takes leave immediately before and after a weekly off, the intervening weekly off may also be counted for leave calculation, subject to applicable law and company policy.',
        '6. RESIGNATION AND NOTICE PERIOD: Employees intending to resign must provide a minimum written notice of 30 days. Failure to serve the required notice may be handled in accordance with the employment agreement and applicable law. Final salary settlement will be processed within the legally applicable timelines. Incentives, if any, will be calculated according to the applicable incentive scheme.',
        '7. WORKPLACE BEHAVIOUR AND DISCIPLINE: Personal chatting, personal phone calls and other non-work-related activities during working hours, particularly on the operational floor, should be avoided. Rude, disrespectful or inappropriate behaviour towards seniors, colleagues or other persons at the workplace may result in a written warning or further disciplinary action, following applicable company procedures.',
        '8. SALARY CYCLE: The monthly salary period runs from the 1st to the last calendar day of the month. Salary is ordinarily credited on the 15th of the following month, subject to applicable statutory requirements.',
        '9. PROBATION PERIOD: All new employees shall undergo a probation period of six (6) months from their date of joining. During this period, performance, conduct and suitability for the assigned position will be evaluated. Employment confirmation will depend on satisfactory completion of probation as determined by management and communicated in writing.'
      ];
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT);
      coc.forEach((t) => {
        doc.text(t, MARGIN_X, y, { width: CONTENT_W });
        y = doc.y + 10;
      });
      drawFooter(doc, 5);

      // ── Page 6: Confidentiality Undertaking ──
      doc.addPage();
      y = drawHeader(doc, 6, { kicker: 'EMPLOYEE CONFIDENTIALITY UNDERTAKING', title: 'EMPLOYEE CONFIDENTIALITY UNDERTAKING' });
      y += 6;
      const conf = [
        `I, ${name}, acknowledge that during employment I may access confidential or proprietary information belonging to ${COMPANY_NAME}, its employees, customers, suppliers or business partners.`,
        'I agree to protect such information, use it only for authorized work and not disclose, copy, transfer or retain it except as permitted by the company and applicable law.',
        'Upon request or separation, I will return or securely delete company information, subject to lawful record-retention requirements.',
        'I will promptly report suspected loss, unauthorized access or disclosure of confidential information.'
      ];
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT);
      conf.forEach((p) => {
        doc.text(p, MARGIN_X, y, { width: CONTENT_W });
        y = doc.y + 8;
      });
      y += 16;
      drawFieldRow(doc, 'Name', name, MARGIN_X, y); y += 18;
      drawFieldRow(doc, 'Employee ID', empCode, MARGIN_X, y); y += 18;
      drawFieldRow(doc, 'Date', letterDate, MARGIN_X, y); y += 22;
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT)
        .text('Employee Signature: ________________________', MARGIN_X, y);
      drawFooter(doc, 6);

      // ── Page 7: Acceptance & Acknowledgement ──
      doc.addPage();
      y = drawHeader(doc, 7, { kicker: 'EMPLOYEE ACCEPTANCE AND ACKNOWLEDGEMENT', title: 'EMPLOYEE ACCEPTANCE AND ACKNOWLEDGEMENT' });
      y += 6;
      const accept = [
        'I confirm that I have received, read and understood this appointment letter, Annexure-I (Salary Structure), Annexure-II (Terms and Conditions), Employee Code of Conduct, Self Declaration and Confidentiality Undertaking.',
        'I voluntarily accept the terms of employment and agree to comply with the company policies, lawful instructions and applicable employment requirements.'
      ];
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT);
      accept.forEach((p) => {
        doc.text(p, MARGIN_X, y, { width: CONTENT_W });
        y = doc.y + 8;
      });
      y += 12;
      drawFieldRow(doc, 'Employee Name', name, MARGIN_X, y); y += 18;
      drawFieldRow(doc, 'Employee ID', empCode, MARGIN_X, y); y += 18;
      drawFieldRow(doc, 'Designation', designation, MARGIN_X, y); y += 18;
      drawFieldRow(doc, 'Date', letterDate, MARGIN_X, y); y += 24;
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT)
        .text('Employee Signature ________________________', MARGIN_X, y);
      y = doc.y + 30;

      // FOR OFFICE USE ONLY
      doc.font('Helvetica-Bold').fontSize(11).fillColor(COLOR_HEADER)
        .text('FOR OFFICE USE ONLY', MARGIN_X, y, { width: CONTENT_W, align: 'center' });
      y = doc.y + 12;
      doc.font('Helvetica').fontSize(10).fillColor(COLOR_TEXT)
        .text('For YOHESA MARKETING AND CONSULTATION PVT LTD', MARGIN_X, y, { width: CONTENT_W, align: 'center' });
      y = doc.y + 20;
      drawSignatory(doc, y);
      doc.text('Company Seal: ________________________', MARGIN_X + CONTENT_W * 0.5, y - 34, { width: CONTENT_W * 0.5, align: 'left' });
      drawFooter(doc, 7);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = { generateAppointmentLetterPdf, computeSalaryStructure, fmtDate };
