const path = require('path');
const { query } = require('../../config/database');
const insurance = require('../crm/insurance.service');
const { httpError } = require('./whatsapp.compliance.service');
const { uploadToS3, getSignedDownloadUrl } = require('../../services/aws/s3.service');

/**
 * Files shared through the "Official WhatsApp Message" form: staff reports, product and
 * application summaries, and uploads. Files are stored under the sender's own S3 prefix and are
 * only handed out as short-lived signed links, because reports contain customer data.
 */

const SHARE_PREFIX = 'whatsapp-share';
const SIGNED_URL_SECONDS = 3600;
const MAX_REPORT_ROWS = 5000;
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png'];
const SHAREABLE_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.csv', ...IMAGE_EXTENSIONS];

const isAdminUser = (user) => ['ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN'].includes(String(user?.role || '').toUpperCase());

// ── Files ──────────────────────────────────────────────────────────────────

// WhatsApp accepts CSV only as plain text.
const signShareKey = (key) => getSignedDownloadUrl(
  key,
  SIGNED_URL_SECONDS,
  key.endsWith('.csv') ? { ResponseContentType: 'text/plain' } : {}
);

async function storeShareFile(user, buffer, fileName) {
  const { key } = await uploadToS3(buffer, fileName, `${SHARE_PREFIX}/${user.id}`);
  return {
    document_key: key,
    document_name: fileName,
    document_url: await signShareKey(key),
    document_type: path.extname(fileName).slice(1).toUpperCase(),
    size_bytes: buffer.length
  };
}

/**
 * Turn what the client sent into something Meta can download.
 * A key must belong to the sender, otherwise any private file in the bucket could be sent out.
 */
async function resolveAttachment(user, { documentKey, documentUrl, documentName }) {
  // Stored messages keep an uploaded file as "s3:<key>", which is what a resend passes back
  const storedKey = documentKey || (String(documentUrl || '').startsWith('s3:') ? documentUrl.slice(3) : null);
  if (storedKey) {
    const key = String(storedKey);
    // Super Admin can resend any shared file from the audit log
    const owned = String(user?.role || '').toUpperCase() === 'SUPER_ADMIN' ? `${SHARE_PREFIX}/` : `${SHARE_PREFIX}/${user?.id}/`;
    if (!key.startsWith(owned) || key.includes('..')) {
      throw httpError('This attachment does not belong to you. Please attach it again.', 403);
    }
    return describeAttachment({ key, link: await signShareKey(key), name: documentName || path.basename(key), extension: path.extname(key) });
  }
  if (documentUrl) {
    let url;
    try { url = new URL(documentUrl); } catch (_) { throw httpError('The document link is not a valid URL.'); }
    if (url.protocol !== 'https:') throw httpError('The document link must start with https://');
    const extension = path.extname(url.pathname);
    return describeAttachment({ key: null, link: url.href, name: documentName || path.basename(url.pathname) || 'Document', extension });
  }
  return null;
}

function describeAttachment({ key, link, name, extension }) {
  const ext = String(extension || path.extname(name)).toLowerCase();
  const fileName = ext && !name.toLowerCase().endsWith(ext) ? `${name}${ext}` : name;
  return {
    key,
    link,
    name: fileName,
    type: ext ? ext.slice(1).toUpperCase() : 'DOCUMENT',
    media: IMAGE_EXTENSIONS.includes(ext) ? 'image' : 'document'
  };
}

// ── Report definitions ─────────────────────────────────────────────────────

// The same rules as the status buckets on the Applications page (APP_STATUS_BUCKET_SQL in
// application.controller.js), so report totals agree with it.
const appText = (column) => `LOWER(TRIM(COALESCE(to_jsonb(a)->>'${column}', '')))`;
const STATUS_BUCKET_SQL = `(CASE
  WHEN ${appText('status')} IN ('cancelled', 'cancel', 'canceled')
    OR ${appText('final_status')} LIKE '%cancel%' OR ${appText('bank_current_lead_status')} LIKE '%cancel%' THEN 'cancelled'
  WHEN ${appText('status')} IN ('commission_received', 'commission_released', 'released', 'credited', 'paid') THEN 'commission_received'
  WHEN ${appText('status')} IN ('approved', 'sanctioned', 'super_admin_approved', 'disbursed')
    OR ${appText('final_status')} IN ('approve', 'approved') THEN 'approved'
  WHEN ${appText('status')} = 'technical_error' OR ${appText('final_status')} = 'technical_error'
    OR ${appText('status')} ~ 'decline|reject' OR ${appText('final_status')} ~ 'decline|reject'
    OR ${appText('bank_current_lead_status')} ~ 'decline|reject' OR ${appText('decline_code')} NOT IN ('', 'none') THEN 'rejected'
  WHEN ${appText('status')} IN ('pending', 'lead_created', 'new', 'draft', 'initiated', 'link_sent', 'confirmed', 'link_pending') THEN 'pending'
  WHEN ${appText('status')} IN ('details_submitted', 'submitted', 'bank_form_submitted') THEN 'details_submitted'
  WHEN ${appText('status')} IN ('operational_verified', 'under_review', 'under review', 'verification', 'in_process', 'in_progress', 'vkyc_pending', 'vkyc_completed') THEN 'operational_verified'
  ELSE 'other'
END)`;
const STATUS = {
  APPROVED: ['approved', 'commission_received'],
  DECLINED: ['rejected'],
  IN_PROCESS: ['operational_verified'],
  PENDING: ['pending', 'details_submitted']
};

const CREATED = 'a.created_at';
// `date` decides which day an application counts towards.
const REPORTS = {
  APPROVED_APPS: { name: 'Approved Applications', statuses: STATUS.APPROVED, date: 'COALESCE(a.approved_at, a.created_at)' },
  APPLIED_APPS: { name: 'Applied Applications' },
  DECLINED_APPS: { name: 'Declined Applications', statuses: STATUS.DECLINED, date: 'COALESCE(a.updated_at, a.created_at)' },
  IN_PROCESS_APPS: { name: 'In-Process Applications', statuses: STATUS.IN_PROCESS },
  PENDING_APPS: { name: 'Pending Applications', statuses: STATUS.PENDING },
  KYC_APPS: { name: 'KYC Applications', filter: `(a.status::text ILIKE '%kyc%' OR COALESCE(to_jsonb(a)->>'kyc_stage', '') <> '')`, detail: 'kyc_stage' },
  DISPATCH_APPS: { name: 'Dispatch Applications', filter: `COALESCE(to_jsonb(a)->>'dispatch_status', '') <> ''`, detail: 'dispatch_status' },
  WEEKLY_APP: { name: 'Weekly Application Report', defaultPeriod: 'THIS_WEEK', ownPeriodName: true },
  MONTHLY_APP: { name: 'Monthly Application Report', defaultPeriod: 'THIS_MONTH', ownPeriodName: true },
  MONTHLY_APPROVAL: { name: 'Monthly Approval Report', statuses: STATUS.APPROVED, date: 'COALESCE(a.approved_at, a.created_at)', defaultPeriod: 'THIS_MONTH', ownPeriodName: true },
  MONTHLY_SUMMARY: { name: 'Status-wise Application Summary', groupBy: 'status', defaultPeriod: 'THIS_MONTH', ownPeriodName: true },
  PRODUCT_WISE: { name: 'Product-wise Application Report', groupBy: 'product_name', defaultPeriod: 'THIS_MONTH', ownPeriodName: true },
  BANK_WISE: { name: 'Bank-wise Application Report', groupBy: 'bank_name', defaultPeriod: 'THIS_MONTH', ownPeriodName: true },
  CUSTOMER_DETAILED: { name: 'Customer/Application Detailed Report', defaultPeriod: 'THIS_MONTH', ownPeriodName: true }
};

const listReports = () => Object.entries(REPORTS).map(([id, r]) => ({
  id, name: r.name, default_period: r.defaultPeriod || 'TODAY'
}));

// ── Periods (calendar days in India) ───────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_PREFIX = {
  TODAY: "Today's", YESTERDAY: "Yesterday's", THIS_WEEK: "This Week's", THIS_MONTH: "This Month's", LAST_MONTH: "Last Month's"
};
const toIso = (date) => date.toISOString().slice(0, 10);
const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value)) && toIso(new Date(value)) === value;
const longDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function resolvePeriod(period, startDate, endDate, now = new Date()) {
  const todayIso = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const today = new Date(todayIso);
  let start = todayIso;
  let end = todayIso;

  if (period === 'YESTERDAY') {
    start = end = toIso(new Date(today - DAY_MS));
  } else if (period === 'THIS_WEEK') {
    start = toIso(new Date(today - ((today.getUTCDay() || 7) - 1) * DAY_MS)); // Monday
  } else if (period === 'THIS_MONTH') {
    start = `${todayIso.slice(0, 7)}-01`;
  } else if (period === 'LAST_MONTH') {
    start = toIso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)));
    end = toIso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)));
  } else if (period === 'CUSTOM') {
    if (!isIsoDate(startDate) || !isIsoDate(endDate)) throw httpError('Choose a start date and an end date for the custom period.');
    if (startDate > endDate) throw httpError('The start date must be on or before the end date.');
    start = startDate;
    end = endDate;
  } else if (period !== 'TODAY') {
    throw httpError('Unknown report period.');
  }
  return { start, end, display: start === end ? longDate(start) : `${longDate(start)} to ${longDate(end)}` };
}

// ── Report data ────────────────────────────────────────────────────────────

async function findStaff(idOrCode) {
  const { rows } = await query(`
    SELECT
      u.id,
      COALESCE(u.employee_id, e.employee_id, 'USR-' || UPPER(SUBSTRING(u.id::text FROM 1 FOR 6))) AS staff_code,
      COALESCE(u.full_name, to_jsonb(e)->>'full_name', 'Staff Member') AS full_name,
      COALESCE(u.designation, to_jsonb(e)->>'designation', u.role::text) AS designation,
      u.role::text AS role,
      COALESCE(u.department, to_jsonb(e)->>'department', '') AS department
    FROM users u
    LEFT JOIN employees e ON e.user_id = u.id OR (u.employee_id IS NOT NULL AND e.employee_id = u.employee_id)
    WHERE u.id::text = $1 OR u.employee_id = $1 OR e.employee_id = $1
    LIMIT 1
  `, [String(idOrCode)]);
  return rows[0] || null;
}

/** Staff may build reports about themselves; only admins may build them about somebody else. */
async function getReportStaff(user, idOrCode) {
  const staff = await findStaff(idOrCode);
  if (!staff) throw httpError('Staff member not found.', 404);
  if (!isAdminUser(user) && staff.id !== user.id) {
    throw httpError('You can only generate your own reports.', 403);
  }
  return staff;
}

async function fetchReportRows(user, staff, report, { start, end }) {
  const params = [staff.id, isAdminUser(staff), start, end];
  let filter = report.filter ? `AND ${report.filter}` : '';
  if (report.statuses) {
    params.push(report.statuses);
    filter = `AND ${STATUS_BUCKET_SQL} = ANY($${params.length}::text[])`;
  }
  const { rows } = await query(`
    SELECT
      a.id, a.app_number, a.status::text AS status, ${STATUS_BUCKET_SQL} AS bucket, a.created_at,
      to_jsonb(a)->>'kyc_stage' AS kyc_stage,
      to_jsonb(a)->>'dispatch_status' AS dispatch_status,
      COALESCE(NULLIF(to_jsonb(a)->>'customer_name', ''), c.full_name, '') AS customer_name,
      COALESCE(NULLIF(to_jsonb(a)->>'customer_mobile', ''), c.mobile, '') AS customer_mobile,
      a.submitted_by, a.partner_id, a.employee_id, p.category::text AS category,
      p.name AS product_name,
      b.name AS bank_name
    FROM applications a
    LEFT JOIN customers c ON c.id = a.customer_id
    LEFT JOIN products p ON p.id = a.product_id
    LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
    WHERE (
      $2::boolean
      OR a.submitted_by = $1::uuid
      OR a.employee_id IN (SELECT id FROM employees WHERE user_id = $1::uuid)
      OR a.partner_id IN (SELECT id FROM partner_profiles WHERE user_id = $1::uuid)
      OR COALESCE(to_jsonb(a)->>'assigned_to_user_id', to_jsonb(a)->>'assigned_to') = $1::text
    )
    AND (${report.date || CREATED} AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $3::date AND $4::date
    ${filter}
    ORDER BY a.created_at DESC
    LIMIT ${MAX_REPORT_ROWS + 1}
  `, params);
  if (rows.length > MAX_REPORT_ROWS) {
    throw httpError(`This report has more than ${MAX_REPORT_ROWS} applications. Please choose a shorter period.`);
  }
  return insurance.filterInsuranceApplications(query, user, rows);
}

const readable = (value) => String(value || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const appDate = (value) => new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** Columns are [heading, share of the table width]. */
function buildTable(report, rows) {
  if (report.groupBy) {
    const groups = new Map();
    for (const row of rows) {
      const label = (report.groupBy === 'status' ? readable(row.bucket) : row[report.groupBy]) || 'Not specified';
      const group = groups.get(label) || { total: 0, approved: 0, declined: 0 };
      group.total += 1;
      if (STATUS.APPROVED.includes(row.bucket)) group.approved += 1;
      if (STATUS.DECLINED.includes(row.bucket)) group.declined += 1;
      groups.set(label, group);
    }
    const heading = { status: 'Status', product_name: 'Product', bank_name: 'Bank' }[report.groupBy];
    return {
      columns: [[heading, 0.4], ['Total', 0.15], ['Approved', 0.15], ['Declined', 0.15], ['Open', 0.15]],
      rows: [...groups].sort((a, b) => b[1].total - a[1].total)
        .map(([label, g]) => [label, g.total, g.approved, g.declined, g.total - g.approved - g.declined])
    };
  }
  return {
    columns: [['Application ID', 0.19], ['Customer Name', 0.2], ['Mobile', 0.13], ['Bank / Product', 0.24], ['Status', 0.12], ['Applied On', 0.12]],
    rows: rows.map((r) => [
      r.app_number,
      r.customer_name,
      insurance.maskInsuranceMobile(r.customer_mobile),
      [r.bank_name, r.product_name].filter(Boolean).join(' - '),
      readable((report.detail && r[report.detail]) || r.status),
      appDate(r.created_at)
    ])
  };
}

// ── File formats ───────────────────────────────────────────────────────────

// A cell starting with one of these would run as a formula when the file is opened in Excel.
const safeCell = (value) => (typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

function toCsv(meta, table) {
  const line = (cells) => cells.map((v) => `"${String(safeCell(v) ?? '').replace(/"/g, '""')}"`).join(',');
  const lines = [...meta.map(line), '', line(table.columns.map(([heading]) => heading)), ...table.rows.map(line)];
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

async function toExcel(meta, table) {
  const ExcelJS = require('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Report');
  meta.forEach((cells) => sheet.addRow(cells.map(safeCell)).getCell(1).font = { bold: true });
  sheet.addRow([]);
  sheet.addRow(table.columns.map(([heading]) => heading)).font = { bold: true };
  table.rows.forEach((cells) => sheet.addRow(cells.map(safeCell)));
  table.columns.forEach(([, share], i) => { sheet.getColumn(i + 1).width = Math.max(14, Math.round(share * 130)); });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

const PAGE = { left: 40, width: 515, bottom: 790 };
// The built-in PDF fonts have no rupee sign.
const pdfText = (value) => String(value ?? '').replace(/₹\s*/g, 'Rs. ');

function renderPdf(title, subtitle, draw) {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margins: { top: 40, left: 40, right: 40, bottom: 20 }, size: 'A4' });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(20).fillColor('#0052FF').text('GharKaPaisa', PAGE.left, 35);
    doc.fontSize(12).fillColor('#0F172A').text(pdfText(title), 230, 35, { width: 325, align: 'right' });
    doc.font('Helvetica').fontSize(8.5).fillColor('#64748B').text(pdfText(subtitle), 230, doc.y + 2, { width: 325, align: 'right' });
    const y = Math.max(doc.y, 60) + 8;
    doc.moveTo(PAGE.left, y).lineTo(PAGE.left + PAGE.width, y).strokeColor('#0052FF').lineWidth(1.5).stroke();
    draw(doc, y + 12);
    doc.end();
  });
}

/** Label / value rows that grow with their text. Returns the next free y. */
function drawDetails(doc, y, details) {
  details.forEach(([label, value], i) => {
    const text = pdfText(value);
    doc.font('Helvetica').fontSize(9.5);
    const height = doc.heightOfString(text, { width: 335 }) + 12;
    if (y + height > PAGE.bottom) { doc.addPage(); y = 40; }
    doc.rect(PAGE.left, y, PAGE.width, height).fill(i % 2 ? '#FFFFFF' : '#F1F5F9');
    doc.font('Helvetica-Bold').fillColor('#475569').text(label, 50, y + 6, { width: 150 });
    doc.font('Helvetica').fillColor('#0F172A').text(text, 210, y + 6, { width: 335 });
    y += height;
  });
  return y;
}

function drawTable(doc, y, table) {
  const drawRow = (cells, top, fill, color, font) => {
    doc.rect(PAGE.left, top, PAGE.width, 16).fill(fill);
    doc.font(font).fontSize(7.5).fillColor(color);
    let x = PAGE.left;
    cells.forEach((cell, i) => {
      const width = table.columns[i][1] * PAGE.width;
      doc.text(pdfText(cell), x + 4, top + 4.5, { width: width - 6, height: 9, ellipsis: true, lineBreak: true });
      x += width;
    });
  };
  const drawHeading = (top) => drawRow(table.columns.map(([heading]) => heading), top, '#0052FF', '#FFFFFF', 'Helvetica-Bold');

  drawHeading(y);
  y += 16;
  table.rows.forEach((cells, i) => {
    if (y + 16 > PAGE.bottom) { doc.addPage(); drawHeading(40); y = 56; }
    drawRow(cells, y, i % 2 ? '#FFFFFF' : '#F8FAFC', '#334155', 'Helvetica');
    y += 16;
  });
  if (table.rows.length === 0) {
    doc.font('Helvetica').fontSize(9.5).fillColor('#64748B').text('No applications found for this period.', PAGE.left, y + 12, { width: PAGE.width, align: 'center' });
  }
}

const renderTablePdf = (title, subtitle, details, table) =>
  renderPdf(title, subtitle, (doc, y) => drawTable(doc, drawDetails(doc, y, details) + 14, table));

const safeFileName = (value) => String(value).replace(/[^\p{L}\p{N}'() ._-]+/gu, ' ').replace(/\s+/g, ' ').trim();

// ── Documents ──────────────────────────────────────────────────────────────

async function generateStaffReport(user, { staffId, reportType, period, startDate, endDate, format = 'PDF' }) {
  const report = Object.hasOwn(REPORTS, reportType) ? REPORTS[reportType] : null;
  if (!report) throw httpError('Unknown report type.');
  const fileFormat = String(format).toUpperCase();
  if (!['PDF', 'EXCEL', 'CSV'].includes(fileFormat)) throw httpError('Report format must be PDF, EXCEL or CSV.');

  const chosenPeriod = period || report.defaultPeriod || 'TODAY';
  const range = resolvePeriod(chosenPeriod, startDate, endDate);
  const staff = await getReportStaff(user, staffId);
  const rows = await fetchReportRows(user, staff, report, range);
  const table = buildTable(report, rows);
  const prefix = report.ownPeriodName ? '' : PERIOD_PREFIX[chosenPeriod];
  const reportName = [prefix, report.name].filter(Boolean).join(' ');

  const meta = [
    ['Report', reportName],
    ['Staff', `${staff.full_name} (${staff.staff_code})`],
    ['Designation', readable(staff.designation)],
    ['Period', range.display],
    ['Applications', rows.length]
  ];
  let buffer;
  if (fileFormat === 'CSV') buffer = toCsv(meta, table);
  else if (fileFormat === 'EXCEL') buffer = await toExcel(meta, table);
  else buffer = await renderTablePdf(reportName, range.display, meta.slice(1), table);

  const extension = { PDF: 'pdf', EXCEL: 'xlsx', CSV: 'csv' }[fileFormat];
  const file = await storeShareFile(user, buffer, `${safeFileName(reportName)}.${extension}`);
  return {
    ...file,
    report_name: reportName,
    record_count: rows.length,
    period_display: range.display,
    format: fileFormat,
    staff_name: staff.full_name,
    staff_code: staff.staff_code,
    staff_designation: readable(staff.designation),
    generated_at: new Date().toISOString()
  };
}

/** Plain text from a product field that may be text, a JSON list or a JSON object. Empty when not set. */
function fieldText(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(fieldText).filter(Boolean).join(', ');
  if (typeof value === 'object') {
    if (value.title || value.name || value.text) return [value.title || value.name || value.text, value.description].filter(Boolean).join(': ');
    return Object.entries(value).map(([k, v]) => [readable(k), fieldText(v)]).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(', ');
  }
  const text = String(value).trim();
  if (/^[[{]/.test(text)) {
    try { return fieldText(JSON.parse(text)); } catch (_) { return text; }
  }
  return text;
}

async function findProduct(idOrSlug) {
  const { rows } = await query(`
    SELECT p.*, b.name AS bank_name
    FROM products p
    LEFT JOIN banks b ON b.id = p.bank_id
    WHERE p.id::text = $1 OR LOWER(to_jsonb(p)->>'slug') = LOWER($1)
    LIMIT 1
  `, [String(idOrSlug)]);
  return rows[0] || null;
}

/** Only what is stored for the product: these terms go to customers, so nothing is assumed. */
function describeProduct(product) {
  const rate = fieldText(product.interest_rate);
  return {
    eligibility: fieldText(product.eligibility_criteria) || fieldText(product.eligibility),
    features: fieldText(product.features_list) || fieldText(product.features),
    processing_fee: fieldText(product.processing_fee),
    joining_fee: fieldText(product.joining_fee),
    annual_fee: fieldText(product.annual_fee),
    interest_rate: /^\d+(\.\d+)?$/.test(rate) ? `${rate}%` : rate,
    documents_required: fieldText(product.documents_required),
    apply_url: fieldText(product.apply_url)
  };
}

const PRODUCT_FIELDS = {
  eligibility: [['Eligibility', 'eligibility']],
  features: [['Features', 'features']],
  fee: [['Joining Fee', 'joining_fee'], ['Annual Fee', 'annual_fee'], ['Processing Fee', 'processing_fee']],
  rate: [['Interest Rate', 'interest_rate']],
  docs: [['Required Documents', 'documents_required']],
  link: [['Application Link', 'apply_url']]
};

async function generateProductDocument(user, { productId, fields }) {
  const product = await findProduct(productId);
  if (!product) throw httpError('Product not found.', 404);
  const info = describeProduct(product);
  const chosen = Array.isArray(fields) ? fields : Object.keys(PRODUCT_FIELDS);
  const details = [
    ['Product', product.name],
    ['Bank', product.bank_name],
    ['Category', readable(product.category)],
    ...Object.keys(PRODUCT_FIELDS).filter((f) => chosen.includes(f)).flatMap((f) => PRODUCT_FIELDS[f]).map(([label, key]) => [label, info[key]])
  ].filter(([, value]) => value);

  const title = [product.bank_name, product.name].filter(Boolean).join(' - ');
  const buffer = await renderPdf(title, 'Product information', (doc, y) => drawDetails(doc, y, details));
  return storeShareFile(user, buffer, `${safeFileName(title)}.pdf`);
}

async function generateApplicationDocument(user, application) {
  const buffer = await renderPdf(`Application ${application.app_number}`, `As on ${appDate(new Date())}`, (doc, y) => drawDetails(doc, y, [
    ['Application ID', application.app_number],
    ['Customer Name', application.customer_name],
    ['Mobile Number', insurance.maskInsuranceMobile(application.customer_mobile)],
    ['Bank', application.bank_name],
    ['Product', application.product_name],
    ['Current Status', readable(application.status)],
    ['Bank Application Number', application.bank_app_number],
    ['Applied On', appDate(application.created_at)]
  ].filter(([, value]) => value)));
  return storeShareFile(user, buffer, `Application ${safeFileName(application.app_number)}.pdf`);
}

module.exports = {
  SHAREABLE_EXTENSIONS,
  storeShareFile,
  resolveAttachment,
  listReports,
  resolvePeriod,
  renderTablePdf,
  STATUS_BUCKET_SQL,
  readable,
  getReportStaff,
  generateStaffReport,
  findProduct,
  describeProduct,
  generateProductDocument,
  generateApplicationDocument
};
