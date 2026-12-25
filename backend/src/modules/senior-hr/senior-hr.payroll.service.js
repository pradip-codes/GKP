/**
 * Senior HR payroll: generate, approve, reject, payslip PDF, payslip requests and CSV export.
 * All amounts come from the shared payroll.service.js. Marking a salary as paid and editing a salary are not offered here.
 * Nobody can approve or reject their own payroll or payslip request, whichever of their profiles is used.
 */
const PDFDocument = require('pdfkit');
const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');
const { logAction } = require('../admin/audit.service');
const { createNotification } = require('../notifications/service');
const { PERSON_KEY_SQL, BRANCH_SQL } = require('../../utils/helpers/attendanceSql');
const { getKolkataTodayDate, sanitizeCsvField } = require('../attendance-reports/attendance-reports.service');
const payroll = require('../payroll/payroll.service');
const { streamPayslipPdf } = require('../payroll/payslipPdf.service');
const { fail, requireReason } = require('./senior-hr.attendance.service');
const { branchValue, branchCondition, nameCondition, upper, text, findPerson, getOwnEmployeeIds } = require('./senior-hr.service');

const RECORD_STATUSES = ['PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED'];
const REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];
const MAX_BATCH = 50; // the screen sends larger jobs in parts, so no request runs into a timeout
const MAX_EXPORT_ROWS = 20000;
const PAGE_SIZE = 25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const monthKey = (year, month) => `${year}-${String(month).padStart(2, '0')}`;
const pageOf = (filters) => Math.max(1, parseInt(filters.page, 10) || 1);

/** 'YYYY-MM' that is not in the future. ended: the whole month is over in India. */
const parseMonth = async (value) => {
  const key = text(value);
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(key)) throw fail('Please choose a month');
  const current = (await getKolkataTodayDate()).slice(0, 7);
  if (key > current) throw fail('Payroll is not available for a future month');
  const [year, month] = key.split('-').map(Number);
  return { key, year, month, ended: key < current };
};
const requireEnded = async (year, month) => {
  const { ended } = await parseMonth(monthKey(year, month));
  if (!ended) throw fail('This is possible after the month ends. Until then the remaining days count as unpaid.', 409);
};

const parseIds = (value) => {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_BATCH || !value.every(id => typeof id === 'string' && UUID_RE.test(id))) {
    throw fail(`Please choose 1 to ${MAX_BATCH} records`);
  }
  return [...new Set(value)];
};

/** Refuses the caller's own records and returns every profile of the person. */
const requireSomeoneElse = async (actor, employeeId, message) => {
  const [person, own] = await Promise.all([findPerson(employeeId), getOwnEmployeeIds(actor.id)]);
  if (!person) throw fail('Employee not found', 404);
  if (person.employee_ids.some(id => own.has(id))) throw fail(message, 403);
  return person;
};

// $1 = year, $2 = month
const RECORDS = `(
  SELECT pr.id, pr.employee_id, e.full_name, e.employee_id AS code, e.designation, e.department, ${BRANCH_SQL} AS branch,
    CASE pr.status WHEN 'DRAFT' THEN 'PENDING_APPROVAL' ELSE pr.status END AS status, pr.rejection_reason,
    pr.working_days, pr.present_days::float AS present_days, pr.leave_days::float AS leave_days, pr.lop_days::float AS unpaid_days, pr.late_count,
    pr.gross_earnings::float AS gross, pr.total_deductions::float AS deductions_total, pr.net_pay::float AS net_pay,
    pr.earnings, pr.deductions, pr.company_name, COALESCE(pr.attendance_summary->'warnings', '[]'::jsonb) AS warnings,
    pr.approved_at, a.full_name AS approved_by, pr.paid_at
  FROM payroll_records pr
  JOIN employees e ON e.id = pr.employee_id
  LEFT JOIN users u ON u.id = e.user_id
  LEFT JOIN users a ON a.id = pr.approved_by
  WHERE pr.year = $1 AND pr.month = $2
) x`;

/**
 * Active staff who can get a payroll for the month, one profile per person. A person with two profiles must not be
 * paid twice: the profile that already has a payroll wins, then the one with a salary, then the one with a login.
 */
const TARGETS = `(
  SELECT DISTINCT ON (person) * FROM (
    SELECT ${PERSON_KEY_SQL} AS person, e.id, e.full_name, e.employee_id AS code, ${BRANCH_SQL} AS branch, pr.status, e.joining_date::date AS joined, e.user_id, e.created_at,
      (COALESCE(e.offered_salary, 0) > 0 OR EXISTS (SELECT 1 FROM employee_salary_structures s WHERE s.employee_id = e.id AND s.is_active)) AS has_salary
    FROM employees e
    LEFT JOIN users u ON u.id = e.user_id
    LEFT JOIN payroll_records pr ON pr.employee_id = e.id AND pr.year = $1 AND pr.month = $2
    WHERE e.employee_status = 'ACTIVE'
  ) profiles
  ORDER BY person, CASE WHEN status IN ('APPROVED', 'PAID') THEN 0 WHEN status IS NOT NULL THEN 1 ELSE 2 END, has_salary DESC, (user_id IS NOT NULL) DESC,
    CASE WHEN code ~ '^CAND' THEN 0 WHEN code ~ '^EMP' THEN 1 ELSE 2 END, created_at ASC NULLS LAST, id ASC
) x`;
const JOINED = ` (x.joined IS NULL OR x.joined <= (MAKE_DATE($1::int, $2::int, 1) + INTERVAL '1 month' - INTERVAL '1 day')::date)`;

const listRecords = async (actor, filters = {}) => {
  const { key, year, month, ended } = await parseMonth(filters.month);
  const page = pageOf(filters);
  const params = [year, month];
  const where = `WHERE TRUE${branchCondition(filters.branch, params, 'x.branch')}${nameCondition(filters.search, params)}`;
  const listParams = [...params];
  const status = upper(filters.status);
  const statusWhere = RECORD_STATUSES.includes(status) ? ` AND x.status = $${listParams.push(status)}` : '';

  const [totals, list, missing, own] = await Promise.all([
    query(`SELECT x.status, COUNT(*)::int AS n, SUM(x.net_pay)::float AS net_pay FROM ${RECORDS} ${where} GROUP BY 1`, params),
    query(`SELECT x.* FROM ${RECORDS} ${where}${statusWhere} ORDER BY x.full_name, x.code, x.id LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, listParams),
    query(`SELECT COUNT(*)::int AS n FROM ${TARGETS} ${where} AND x.status IS NULL AND ${JOINED}`, params),
    getOwnEmployeeIds(actor.id)
  ]);
  const summary = { TOTAL: 0, NOT_GENERATED: missing.rows[0].n, net_pay: 0 };
  for (const s of RECORD_STATUSES) summary[s] = 0;
  for (const r of totals.rows) {
    summary[r.status] = r.n;
    summary.TOTAL += r.n;
    // Rejected payrolls are not going to be paid
    if (r.status !== 'REJECTED') summary.net_pay += r.net_pay;
  }
  const total = statusWhere ? summary[status] : summary.TOTAL;
  return {
    month: key, month_ended: ended, summary, total, page, limit: PAGE_SIZE, total_pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    rows: list.rows.map(r => ({ ...r, is_self: own.has(r.employee_id) }))
  };
};

/** What "generate" and "approve all" would work on for a branch. The screen sends the ids back in parts. */
const getPlan = async (actor, filters = {}) => {
  const { key, year, month, ended } = await parseMonth(filters.month);
  const params = [year, month];
  const where = `WHERE TRUE${branchCondition(filters.branch, params, 'x.branch')}`;
  const [targets, pending, own] = await Promise.all([
    query(`SELECT x.id, x.status FROM ${TARGETS} ${where} AND ${JOINED} ORDER BY x.full_name, x.id`, params),
    query(`SELECT x.id, x.employee_id FROM ${RECORDS} ${where} AND x.status = 'PENDING_APPROVAL' ORDER BY x.full_name, x.id`, params),
    getOwnEmployeeIds(actor.id)
  ]);
  const count = (...statuses) => targets.rows.filter(t => statuses.includes(t.status)).length;
  return {
    month: key, month_ended: ended, batch_size: 25,
    generate: targets.rows.filter(t => t.status === null || ['PENDING_APPROVAL', 'DRAFT'].includes(t.status)).map(t => t.id),
    already_final: count('APPROVED', 'PAID'),
    rejected: count('REJECTED'),
    approve: ended ? pending.rows.filter(r => !own.has(r.employee_id)).map(r => r.id) : []
  };
};

/** Calculates and saves the payroll of the given staff. Approved, paid and rejected payrolls stay as they are. */
const generate = async (actor, body = {}) => {
  const { key, year, month } = await parseMonth(body.month);
  const ids = parseIds(body.employee_ids);
  const { rows } = await query(
    `SELECT x.id FROM ${TARGETS} WHERE x.id = ANY($3::uuid[]) AND ${JOINED} AND (x.status IS NULL OR x.status IN ('PENDING_APPROVAL', 'DRAFT'))`, [year, month, ids]
  );
  // An empty list would mean "everyone" to the shared function
  const result = rows.length ? await payroll.generateMonthlyPayroll(year, month, rows.map(r => r.id), actor.id) : { generated: 0, failed: 0 };
  await logAction(actor, 'PAYROLL_GENERATED', null, { month: key, generated: result.generated, failed: result.failed, employee_ids: rows.map(r => r.id), panel: 'SENIOR_HR' });
  return { generated: result.generated, failed: result.failed, skipped: ids.length - rows.length };
};

const loadRecord = async (id) => {
  const { rows: [record] } = await query(
    `SELECT pr.*, e.full_name, e.employee_id AS code FROM payroll_records pr JOIN employees e ON e.id = pr.employee_id WHERE pr.id = $1`, [id]
  );
  if (!record) throw fail('Payroll not found', 404);
  return record;
};

/** Calculates one payroll again, also after a rejection. */
const recalculate = async (actor, id) => {
  const record = await loadRecord(id);
  await requireSomeoneElse(actor, record.employee_id, 'You cannot change your own payroll');
  if (['APPROVED', 'PAID'].includes(record.status)) throw fail('This payroll is already approved', 409);
  const computed = await payroll.computePayroll(record.employee_id, record.year, record.month, { companyName: record.company_name });
  await payroll.upsertPayrollRecord(record.employee_id, computed, actor.id, 'PENDING_APPROVAL');
  await logAction(actor, 'PAYROLL_GENERATED', id, { month: monthKey(record.year, record.month), previous_status: record.status, previous_net_pay: record.net_pay, net_pay: computed.netPay, panel: 'SENIOR_HR' });
  return { message: `Payroll of ${record.full_name} was calculated again` };
};

const sameAmount = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;

const approveRecord = async (actor, id, { stopOnWarning = false } = {}) => {
  const record = await loadRecord(id);
  const person = await requireSomeoneElse(actor, record.employee_id, 'You cannot approve your own payroll. Ask another Senior HR or the Super Admin.');
  await requireEnded(record.year, record.month);
  if (record.status === 'REJECTED') throw fail('This payroll was rejected. Calculate it again first.', 409);
  if (!['PENDING_APPROVAL', 'DRAFT'].includes(record.status)) throw fail('This payroll is already approved', 409);

  const { rows: [other] } = await query(`
    SELECT e.employee_id AS code FROM payroll_records pr JOIN employees e ON e.id = pr.employee_id
    WHERE pr.employee_id = ANY($1::uuid[]) AND pr.id <> $2 AND pr.year = $3 AND pr.month = $4 AND pr.status IN ('APPROVED', 'PAID') LIMIT 1
  `, [person.employee_ids, id, record.year, record.month]);
  if (other) throw fail(`This person already has an approved payroll for the month under the code ${other.code}`, 409);

  // The saved amounts may be from before the month ended, or from before a correction of attendance or salary
  const now = await payroll.computePayroll(record.employee_id, record.year, record.month, { companyName: record.company_name });
  if (!sameAmount(now.grossEarnings, record.gross_earnings) || !sameAmount(now.totalDeductions, record.total_deductions) || !sameAmount(now.netPay, record.net_pay)) {
    throw fail('Attendance or salary changed after this payroll was calculated. Calculate it again first.', 409);
  }
  if (stopOnWarning && now.attendanceSummary.warnings.length) throw fail(now.attendanceSummary.warnings[0], 409);

  const { rowCount } = await query(`
    UPDATE payroll_records SET status = 'APPROVED', approved_by = $2, approved_at = NOW(), rejection_reason = NULL, updated_at = NOW()
    WHERE id = $1 AND status IN ('PENDING_APPROVAL', 'DRAFT') AND gross_earnings = $3 AND total_deductions = $4 AND net_pay = $5
  `, [id, actor.id, record.gross_earnings, record.total_deductions, record.net_pay]);
  if (!rowCount) throw fail('This payroll was changed by someone else. Please check it again.', 409);
  await logAction(actor, 'PAYROLL_APPROVED', id, { employee_id: record.employee_id, month: monthKey(record.year, record.month), net_pay: record.net_pay, panel: 'SENIOR_HR' });
  return record;
};

const approve = async (actor, id) => ({ message: `Payroll of ${(await approveRecord(actor, id)).full_name} is approved` });

/** Approves several payrolls. One with a warning, such as no attendance, is left for a person to look at. */
const approveMany = async (actor, body = {}) => {
  const ids = parseIds(body.record_ids);
  let approved = 0;
  const failed = [];
  for (const id of ids) {
    try {
      await approveRecord(actor, id, { stopOnWarning: true });
      approved++;
    } catch (err) {
      if (!err.statusCode) logger.error(`[SENIOR HR] payroll approval failed for ${id}: ${err.message}`);
      const { rows: [r] } = await query(`SELECT e.full_name FROM payroll_records pr JOIN employees e ON e.id = pr.employee_id WHERE pr.id = $1`, [id]);
      failed.push({ id, full_name: r?.full_name || 'Unknown', reason: err.statusCode ? err.message : 'Could not be approved' });
    }
  }
  return { approved, failed };
};

const reject = async (actor, id, body = {}) => {
  const reason = requireReason(body.reason);
  const record = await loadRecord(id);
  await requireSomeoneElse(actor, record.employee_id, 'You cannot reject your own payroll');
  await requireEnded(record.year, record.month);
  if (record.status === 'PAID') throw fail('This salary is already paid', 409);
  if (record.status === 'REJECTED') throw fail('This payroll is already rejected', 409);
  // An approved payslip request lets the employee download the payslip, also after a rejection
  const { rowCount } = await query(`
    UPDATE payroll_records pr SET status = 'REJECTED', rejection_reason = $2, updated_at = NOW()
    WHERE pr.id = $1 AND pr.status IN ('PENDING_APPROVAL', 'DRAFT', 'APPROVED') AND NOT EXISTS (
      SELECT 1 FROM payslip_requests ps WHERE ps.status = 'APPROVED'
        AND (ps.payroll_record_id = pr.id OR (ps.employee_id = pr.employee_id AND ps.year = pr.year AND ps.month = pr.month)))
  `, [id, reason]);
  if (!rowCount) throw fail('The employee can already download this payslip, so it cannot be rejected here', 409);
  await logAction(actor, 'PAYROLL_REJECTED', id, { employee_id: record.employee_id, month: monthKey(record.year, record.month), previous_status: record.status, net_pay: record.net_pay, reason, panel: 'SENIOR_HR' });
  return { message: `Payroll of ${record.full_name} is rejected` };
};

const payslipPdf = async (id) => {
  const record = await loadRecord(id);
  const { rows: [employee] } = await query(`
    SELECT e.employee_id AS emp_code, e.full_name, e.designation, e.department, e.joining_date, e.company_name, e.branch_office, e.work_location, e.bank_name, e.epf_number, e.uan_number,
      (SELECT jd.bank_account_number FROM employee_joining_details jd WHERE jd.employee_id = e.id LIMIT 1) AS bank_account_number
    FROM employees e WHERE e.id = $1
  `, [record.employee_id]);
  const saved = record.attendance_summary;
  const attendance = saved && Object.keys(saved).length ? saved
    : await payroll.getAttendanceSummary(record.employee_id, record.year, record.month, employee.joining_date || null);
  const buffer = await new Promise((resolve, rejectPdf) => {
    const doc = new PDFDocument({ margin: 36, size: 'A4' });
    const chunks = [];
    doc.on('data', c => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', rejectPdf);
    streamPayslipPdf(doc, record, employee, attendance);
    doc.end();
  });
  const code = String(record.code || 'employee').replace(/[^\w-]/g, '');
  return { buffer, contentType: 'application/pdf', filename: `payslip-${code}-${monthKey(record.year, record.month)}.pdf` };
};

const CSV_COLUMNS = [
  ['Employee code', r => r.code], ['Name', r => r.full_name], ['Branch', r => r.branch || 'Not set'], ['Designation', r => r.designation], ['Department', r => r.department],
  ['Company', r => r.company_name], ['Working days', r => r.working_days], ['Present days', r => r.present_days], ['Paid leave', r => r.leave_days], ['Unpaid days', r => r.unpaid_days],
  ['Late marks', r => r.late_count], ['Gross earnings', r => r.gross.toFixed(2)], ['Total deductions', r => r.deductions_total.toFixed(2)], ['Net pay', r => r.net_pay.toFixed(2)],
  ['Status', r => ({ PENDING_APPROVAL: 'Pending approval', APPROVED: 'Approved', PAID: 'Paid', REJECTED: 'Rejected' })[r.status]], ['Rejection reason', r => r.rejection_reason]
];
const csvCell = (value) => `"${String(sanitizeCsvField(value ?? '')).replace(/"/g, '""')}"`;

const exportCsv = async (actor, filters = {}) => {
  const { key, year, month } = await parseMonth(filters.month);
  const params = [year, month];
  const status = upper(filters.status);
  let where = `WHERE TRUE${branchCondition(filters.branch, params, 'x.branch')}${nameCondition(filters.search, params)}`;
  if (RECORD_STATUSES.includes(status)) where += ` AND x.status = $${params.push(status)}`;
  const { rows } = await query(`SELECT x.* FROM ${RECORDS} ${where} ORDER BY x.full_name, x.code, x.id LIMIT ${MAX_EXPORT_ROWS + 1}`, params);
  if (rows.length > MAX_EXPORT_ROWS) throw fail('Too many rows. Please choose a branch.');
  const lines = [CSV_COLUMNS.map(([title]) => csvCell(title)), ...rows.map(r => CSV_COLUMNS.map(([, get]) => csvCell(get(r))))];
  await logAction(actor, 'PAYROLL_EXPORT', null, { month: key, branch: branchValue(filters.branch) || 'ALL', status: status || 'ALL', rows: rows.length, panel: 'SENIOR_HR' });
  // The byte order mark makes Excel read the file as UTF-8
  return { buffer: Buffer.from(`\uFEFF${lines.map(l => l.join(',')).join('\r\n')}\r\n`), contentType: 'text/csv; charset=utf-8', filename: `payroll-${key}.csv` };
};

const listRequests = async (actor, filters = {}) => {
  const page = pageOf(filters);
  const params = [];
  let where = `WHERE TRUE${branchCondition(filters.branch, params, 'x.branch')}${nameCondition(filters.search, params)}`;
  const status = upper(filters.status);
  if (REQUEST_STATUSES.includes(status)) where += ` AND x.status = $${params.push(status)}`;
  const from = `FROM (
      SELECT ps.id, ps.employee_id, e.full_name, e.employee_id AS code, e.designation, ${BRANCH_SQL} AS branch, ps.status,
        LPAD(ps.year::text, 4, '0') || '-' || LPAD(ps.month::text, 2, '0') AS month, COALESCE(ps.requested_at, ps.created_at) AS requested_at,
        COALESCE(ps.rejection_reason, ps.review_note) AS note, r.full_name AS reviewed_by,
        pr.id AS record_id, CASE pr.status WHEN 'DRAFT' THEN 'PENDING_APPROVAL' ELSE pr.status END AS payroll_status, pr.net_pay::float AS net_pay
      FROM payslip_requests ps
      JOIN employees e ON e.id = ps.employee_id
      LEFT JOIN users u ON u.id = e.user_id
      LEFT JOIN users r ON r.id = ps.reviewed_by
      LEFT JOIN payroll_records pr ON pr.employee_id = ps.employee_id AND pr.year = ps.year AND pr.month = ps.month
    ) x ${where}`;
  const [count, list, own] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total ${from}`, params),
    query(`SELECT x.* ${from} ORDER BY (x.status = 'PENDING') DESC, x.requested_at DESC, x.id LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`, params),
    getOwnEmployeeIds(actor.id)
  ]);
  const { total } = count.rows[0];
  return { rows: list.rows.map(r => ({ ...r, is_self: own.has(r.employee_id) })), total, page, limit: PAGE_SIZE, total_pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
};

/** Approving lets the employee download the payslip, so the payroll of the month must be approved first. */
const reviewRequest = async (actor, id, body = {}) => {
  const action = upper(body.action);
  if (!['APPROVE', 'REJECT'].includes(action)) throw fail('Please approve or reject the request');
  const approving = action === 'APPROVE';
  const note = approving ? text(body.reason).slice(0, 500) || 'Payroll checked' : requireReason(body.reason);

  const { rows: [seen] } = await query(`SELECT employee_id, year, month FROM payslip_requests WHERE id = $1`, [id]);
  if (!seen) throw fail('Payslip request not found', 404);
  await requireSomeoneElse(actor, seen.employee_id, 'You cannot review your own payslip request');
  if (approving) await requireEnded(seen.year, seen.month);

  const month = monthKey(seen.year, seen.month);
  const client = await getClient();
  let employee;
  try {
    await client.query('BEGIN');
    const { rows: [request] } = await client.query(`
      SELECT ps.status, e.user_id, e.full_name FROM payslip_requests ps JOIN employees e ON e.id = ps.employee_id WHERE ps.id = $1 FOR UPDATE OF ps
    `, [id]);
    if (request?.status !== 'PENDING') throw fail('This request is already reviewed', 409);
    employee = request;
    let recordId = null;
    if (approving) {
      const { rows: [record] } = await client.query(`
        SELECT id FROM payroll_records WHERE employee_id = $1 AND year = $2 AND month = $3 AND status IN ('APPROVED', 'PAID') FOR SHARE
      `, [seen.employee_id, seen.year, seen.month]);
      if (!record) throw fail('Approve the payroll of this month first', 409);
      recordId = record.id;
      // A payroll can be linked to one request only
      await client.query(`UPDATE payslip_requests SET payroll_record_id = NULL WHERE payroll_record_id = $1 AND id <> $2`, [recordId, id]);
    }
    await client.query(`
      UPDATE payslip_requests SET status = $2, payroll_verified = $3, review_note = $4, rejection_reason = $5, reviewed_by = $6, reviewed_at = NOW(),
        payroll_record_id = COALESCE($7, payroll_record_id), payslip_file_name = COALESCE($8, payslip_file_name), payslip_file_url = COALESCE($9, payslip_file_url), updated_at = NOW()
      WHERE id = $1
    `, [id, approving ? 'APPROVED' : 'REJECTED', approving, note, approving ? null : note, actor.id, recordId,
      recordId && `payslip-${month}.pdf`, recordId && `/api/v1/employee/payroll/payslips/${recordId}/download`]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  await logAction(actor, approving ? 'PAYSLIP_REQUEST_APPROVED' : 'PAYSLIP_REQUEST_REJECTED', id, { employee_id: seen.employee_id, month, note, panel: 'SENIOR_HR' });
  if (employee.user_id) {
    Promise.resolve(createNotification(
      employee.user_id,
      approving ? 'Payslip Approved' : 'Payslip Request Rejected',
      approving ? `Your payslip for ${month} has been approved and is ready to download.` : `Your payslip request for ${month} was rejected: ${note}`,
      approving ? 'success' : 'warning', '/employee/hr/payslips', { category: 'payroll' }
    )).catch(err => logger.warn(`[SENIOR HR] payslip notification failed: ${err.message}`));
  }
  return { message: approving ? `${employee.full_name} can now download the payslip` : `The request of ${employee.full_name} is rejected` };
};

module.exports = { listRecords, getPlan, generate, recalculate, approve, approveMany, reject, payslipPdf, exportCsv, listRequests, reviewRequest };
