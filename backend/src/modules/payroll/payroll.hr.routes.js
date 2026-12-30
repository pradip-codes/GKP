const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { query, getClient } = require('../../config/database');
const payrollService = require('./payroll.service');
const logger = require('../../config/logger');
const { ensureSalaryCtcColumns, OFFERED_SALARY_SQL, splitSalary, salaryOfPayroll, isSalaryOutdated, saveSalaryCopies } = require('../../utils/helpers/salaryProfile');
const { salaryResolver } = require('../../utils/helpers/promotionHistory');

// Mounted inside hr.routes.js — jwtAuth + roleCheck('HR','ADMIN','SUPER_ADMIN') already applied.

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png',
      'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(new Error('Invalid file type. Allowed: PDF, JPG, PNG, DOC, DOCX'));
  }
});

async function saveDocumentFile(file) {
  try {
    const { uploadToS3 } = require('../../services/aws/s3.service');
    if (process.env.AWS_S3_BUCKET && process.env.AWS_ACCESS_KEY_ID) {
      return await uploadToS3(file.buffer, file.originalname, 'employee-documents');
    }
  } catch (e) {
    logger.warn(`[PAYROLL] S3 upload fallback to local: ${e.message}`);
  }
  const uploadsDir = path.join(__dirname, '../../../public/uploads/employee-documents');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  const ext = path.extname(file.originalname) || '.pdf';
  const filename = `${uuidv4()}${ext}`;
  fs.writeFileSync(path.join(uploadsDir, filename), file.buffer);
  return { url: `/uploads/employee-documents/${filename}`, key: filename };
}

// ── Salary Structures ─────────────────────────────────────────────────────────

// GET /api/v1/hr/payroll/salary-structure/:employeeId
router.get('/salary-structure/:employeeId', async (req, res, next) => {
  try {
    const structure = await payrollService.resolveSalaryStructure(req.params.employeeId);
    const { rows } = await query(
      `SELECT * FROM employee_salary_structures WHERE employee_id = $1 ORDER BY is_active DESC, effective_from DESC LIMIT 1`,
      [req.params.employeeId]
    );
    res.json({ success: true, data: { resolved: structure, record: rows[0] || null } });
  } catch (err) { next(err); }
});

const SALARY_PARTS = ['basic', 'da', 'hra', 'conveyance', 'medical_allowance', 'special_allowance', 'other_fixed_allowance'];

// PUT /api/v1/hr/payroll/salary-structure/:employeeId — upsert active structure
// The total is the offered salary. It is split like in payroll and saved everywhere the salary is shown, all together or not at all.
router.put('/salary-structure/:employeeId', async (req, res, next) => {
  const { employeeId } = req.params;
  const parts = SALARY_PARTS.map((key) => (String(req.body?.[key] ?? '').trim() === '' ? 0 : Number(req.body[key])));
  const total = Math.round(parts.reduce((sum, n) => sum + n, 0) * 100) / 100;
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return res.status(400).json({ success: false, message: 'Salary amounts must be numbers of ₹0 or more' });
  if (!(total > 0)) return res.status(400).json({ success: false, message: 'The salary must be more than ₹0. Nothing was saved.' });
  if (total > 99999999) return res.status(400).json({ success: false, message: 'The salary is too high. Nothing was saved.' });
  const s = splitSalary(total);

  const client = await getClient().catch(next);
  if (!client) return undefined;
  let saved;
  try {
    await ensureSalaryCtcColumns();
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `UPDATE employees SET offered_salary = $1, annual_ctc = $2, updated_at = NOW() WHERE id = $3`, [total, Math.round(total * 12), employeeId]
    );
    if (!rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }
    await client.query(`UPDATE employee_salary_structures SET is_active = false, updated_at = NOW() WHERE employee_id = $1 AND is_active = true`, [employeeId]);
    ({ rows: [saved] } = await client.query(
      `INSERT INTO employee_salary_structures
         (employee_id, basic, da, hra, conveyance, medical_allowance, special_allowance, other_fixed_allowance, effective_from, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9::date, CURRENT_DATE),$10)
       RETURNING *`,
      [employeeId, s.basic, s.da, s.hra, s.conveyance, s.medicalAllowance, s.specialAllowance, s.otherFixedAllowance, req.body.effective_from || null, req.user.id]
    ));
    await saveSalaryCopies(client.query.bind(client), employeeId, total);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
  const pending = await payrollService.afterSalaryChange(employeeId, req.user.id);
  return res.json({ success: true, message: `Salary structure saved.${pending}`, data: saved });
});

// ── Payroll Generation & Records ──────────────────────────────────────────────

// POST /api/v1/hr/payroll/generate { month, year, employee_ids? }
router.post('/generate', async (req, res, next) => {
  try {
    const now = new Date();
    const year = parseInt(req.body.year || now.getFullYear(), 10);
    const month = parseInt(req.body.month || (now.getMonth() + 1), 10);
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return res.status(400).json({ success: false, message: 'Invalid month' });
    }
    const result = await payrollService.generateMonthlyPayroll(year, month, req.body.employee_ids || null, req.user.id);
    res.json({ success: true, message: `Payroll generated for ${result.generated}/${result.total} employees`, data: result });
  } catch (err) { next(err); }
});

// GET /api/v1/hr/payroll/records?month=&year=&status=
router.get('/records', async (req, res, next) => {
  try {
    const now = new Date();
    const year = parseInt(req.query.year || now.getFullYear(), 10);
    const month = parseInt(req.query.month || (now.getMonth() + 1), 10);
    const status = req.query.status || null;

    const conditions = ['pr.year = $1', 'pr.month = $2'];
    const params = [year, month];
    if (status) { params.push(status); conditions.push(`pr.status = $${params.length}`); }

    const { rows } = await query(
      `SELECT pr.*, e.employee_id AS emp_code, e.full_name, e.designation, e.department,
              u.email, ${OFFERED_SALARY_SQL}::float AS offered_salary
       FROM payroll_records pr
       JOIN employees e ON e.id = pr.employee_id
       LEFT JOIN users u ON u.id = e.user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.full_name ASC`,
      params
    );
    const salaryOf = await salaryResolver(rows);
    res.json({
      success: true,
      data: rows.map((r) => ({
        ...r,
        offered_salary: salaryOf(r, r.offered_salary) || salaryOfPayroll(r),
        salary_outdated: isSalaryOutdated(r, salaryOf(r, r.offered_salary)),
        gross_earnings: parseFloat(r.gross_earnings),
        total_deductions: parseFloat(r.total_deductions),
        net_pay: parseFloat(r.net_pay),
        incentive_amount: parseFloat(r.incentive_amount)
      }))
    });
  } catch (err) { next(err); }
});

// POST /api/v1/hr/payroll/records/:id/approve
router.post('/records/:id/approve', async (req, res, next) => {
  try {
    const record = await payrollService.approvePayroll(req.params.id, req.user.id);
    res.json({ success: true, message: 'Payroll approved', data: record });
  } catch (err) { next(err); }
});

// POST /api/v1/hr/payroll/records/:id/reject { reason }
router.post('/records/:id/reject', async (req, res, next) => {
  try {
    const reason = (req.body.reason || '').trim();
    if (!reason) return res.status(400).json({ success: false, message: 'Rejection reason is required' });
    const { rows } = await query(
      `UPDATE payroll_records SET status = 'REJECTED', rejection_reason = $2, updated_at = NOW()
       WHERE id = $1 AND status IN ('PENDING_APPROVAL','DRAFT','APPROVED')
       RETURNING *`,
      [req.params.id, reason]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Record not found or already paid' });
    res.json({ success: true, message: 'Payroll rejected', data: rows[0] });
  } catch (err) { next(err); }
});

// POST /api/v1/hr/payroll/records/bulk-approve { month, year }
router.post('/records/bulk-approve', async (req, res, next) => {
  try {
    const year = parseInt(req.body.year, 10);
    const month = parseInt(req.body.month, 10);
    const { rows } = await query(
      `SELECT pr.id, e.full_name FROM payroll_records pr JOIN employees e ON e.id = pr.employee_id
       WHERE pr.year = $1 AND pr.month = $2 AND pr.status = 'PENDING_APPROVAL' ORDER BY e.full_name, pr.id`,
      [year, month]
    );
    const { approved, failed } = await payrollService.approvePayrolls(rows.map((r) => r.id), req.user.id);
    const nameOf = new Map(rows.map((r) => [r.id, r.full_name]));
    const notApproved = failed.map((f) => ({ ...f, full_name: nameOf.get(f.id) }));
    const examples = notApproved.slice(0, 3).map((f) => `${f.full_name}: ${f.reason}`).join(' | ');
    res.json({
      success: true,
      message: `${approved} payroll records approved${notApproved.length ? `, ${notApproved.length} not approved. ${examples}${notApproved.length > 3 ? ' | ...' : ''}` : ''}`,
      data: { count: approved, failed: notApproved }
    });
  } catch (err) { next(err); }
});

// POST /api/v1/hr/payroll/records/:id/mark-paid
router.post('/records/:id/mark-paid', async (req, res, next) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await payrollService.requireCurrentSalary((await client.query(`SELECT * FROM payroll_records WHERE id = $1 FOR UPDATE`, [req.params.id])).rows[0]);
    const { rows } = await client.query(
      `UPDATE payroll_records SET status = 'PAID', paid_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'APPROVED' RETURNING *`,
      [req.params.id]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Record not found or not approved' });
    }
    const rec = rows[0];
    // Incentives become PAID only now that salary is actually paid
    // (RELEASE earlier meant merely "eligible for payroll").
    const monthStart = `${rec.year}-${String(rec.month).padStart(2, '0')}-01`;
    const monthEnd = `${rec.year}-${String(rec.month).padStart(2, '0')}-${String(new Date(rec.year, rec.month, 0).getDate()).padStart(2, '0')}`;
    try {
      await client.query('SAVEPOINT inc_paid_sp');
      await client.query(
        `UPDATE employee_incentive_transactions t
         SET status = 'PAID', paid_at = NOW(), updated_at = NOW()
         WHERE employee_id = $1
           AND UPPER(status::text) IN ('RELEASE','RELEASED')
           AND wallet_ledger_id IS NULL -- wallet-credited incentives are not part of salary
           AND (COALESCE((to_jsonb(t)->>'payout_month')::date, incentive_month) = $2::date OR (incentive_month IS NULL AND created_at::date BETWEEN $2::date AND $3::date))`,
        [rec.employee_id, monthStart, monthEnd]
      );
      await client.query('RELEASE SAVEPOINT inc_paid_sp');
    } catch (e) {
      await client.query('ROLLBACK TO SAVEPOINT inc_paid_sp').catch(() => {});
      logger.warn(`[PAYROLL] incentive PAID sync skipped: ${e.message}`);
    }
    try {
      await client.query('SAVEPOINT bonus_paid_sp');
      await client.query(
        `UPDATE employee_bonus_transactions
         SET status = 'PAID', paid_at = NOW(), updated_at = NOW()
         WHERE employee_id = $1
           AND UPPER(status::text) NOT IN ('PAID','COMPLETED','CANCELLED','REVERSED','FAILED')
           AND created_at::date BETWEEN $2::date AND $3::date`,
        [rec.employee_id, monthStart, monthEnd]
      );
      await client.query('RELEASE SAVEPOINT bonus_paid_sp');
    } catch (e) {
      await client.query('ROLLBACK TO SAVEPOINT bonus_paid_sp').catch(() => {});
      logger.warn(`[PAYROLL] bonus PAID sync skipped: ${e.message}`);
    }
    await client.query('COMMIT');
    res.json({ success: true, message: 'Marked as paid', data: rec });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    next(err);
  } finally {
    try { client.release(); } catch (_) {}
  }
});

// ── Payslip Requests ──────────────────────────────────────────────────────────

// GET /api/v1/hr/payroll/payslip-requests?status=&month=&search=&page=&limit=
// Canonical payslip-request listing (same table as legacy /hr/payslip-requests;
// filters + pagination mirror it, `data` stays an array for existing clients).
router.get('/payslip-requests', async (req, res, next) => {
  try {
    const rawStatus = String(req.query.status || 'PENDING').trim().toUpperCase();
    const rawMonth = String(req.query.month || '').trim();
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(req.query.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '100', 10) || 100));
    const offset = (page - 1) * limit;

    const conditions = [];
    const params = [];
    if (rawStatus && rawStatus !== 'ALL') {
      params.push(rawStatus);
      conditions.push(`ps.status = $${params.length}`);
    }
    if (rawMonth && /^\d{4}-\d{2}$/.test(rawMonth)) {
      const [yStr, mStr] = rawMonth.split('-');
      params.push(rawMonth, parseInt(yStr, 10), parseInt(mStr, 10));
      conditions.push(`(ps.salary_month = $${params.length - 2} OR (ps.year = $${params.length - 1} AND ps.month = $${params.length}))`);
    }
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(e.full_name ILIKE $${params.length} OR e.employee_id ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const [countRes, rowsRes] = await Promise.all([
      query(
        `SELECT COUNT(ps.id)::INT AS total
         FROM payslip_requests ps
         JOIN employees e ON e.id = ps.employee_id
         LEFT JOIN users u ON u.id = e.user_id
         ${whereClause}`,
        params
      ),
      query(
        `SELECT ps.*, e.employee_id AS emp_code, e.employee_id AS employee_code, e.full_name, e.designation, u.email,
                COALESCE(e.email_id, u.email) AS email_id,
                pr.month, pr.year, pr.net_pay, pr.gross_earnings, pr.status AS payroll_status
         FROM payslip_requests ps
         JOIN employees e ON e.id = ps.employee_id
         LEFT JOIN users u ON u.id = e.user_id
         LEFT JOIN payroll_records pr ON pr.id = ps.payroll_record_id
         ${whereClause}
         ORDER BY ps.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      ),
    ]);
    const total = parseInt(countRes.rows[0]?.total || 0, 10);
    res.json({
      success: true,
      data: rowsRes.rows.map((r) => ({ ...r, net_pay: parseFloat(r.net_pay || 0), gross_earnings: parseFloat(r.gross_earnings || 0) })),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) { next(err); }
});

// POST /api/v1/hr/payroll/payslip-requests/:id/approve
// Approving lets the employee download the payslip, so the payroll of the month must be approved first.
router.post('/payslip-requests/:id/approve', async (req, res, next) => {
  const client = await getClient().catch(next);
  if (!client) return undefined;
  try {
    await client.query('BEGIN');
    const { rows: [request] } = await client.query(`SELECT id, employee_id, year, month FROM payslip_requests WHERE id = $1 AND status = 'PENDING' FOR UPDATE`, [req.params.id]);
    if (!request) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Request not found or already reviewed' });
    }
    const salaryId = await payrollService.getSalaryProfileId(request.employee_id, request.year, request.month);
    const { rows: [record] } = await client.query(
      `SELECT * FROM payroll_records WHERE employee_id = $1 AND year = $2 AND month = $3 AND status IN ('APPROVED', 'PAID') FOR SHARE`,
      [salaryId, request.year, request.month]
    );
    if (!record) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Approve the payroll of this month first' });
    }
    await payrollService.requireCurrentSalary(record);
    // A payroll can be linked to one request only
    await client.query(`UPDATE payslip_requests SET payroll_record_id = NULL WHERE payroll_record_id = $1 AND id <> $2`, [record.id, request.id]);
    const { rows } = await client.query(
      `UPDATE payslip_requests SET status = 'APPROVED', payroll_record_id = $3, reviewed_by = $2, reviewed_at = NOW(),
              rejection_reason = NULL, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [request.id, req.user.id, record.id]
    );
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Payslip request approved — employee can now download', data: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// POST /api/v1/hr/payroll/payslip-requests/:id/reject { reason }
router.post('/payslip-requests/:id/reject', async (req, res, next) => {
  try {
    const reason = (req.body.reason || '').trim();
    if (!reason) return res.status(400).json({ success: false, message: 'Rejection reason is required' });
    const { rows } = await query(
      `UPDATE payslip_requests SET status = 'REJECTED', rejection_reason = $2,
              reviewed_by = $3, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'PENDING' RETURNING *`,
      [req.params.id, reason, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Request not found or already reviewed' });
    res.json({ success: true, message: 'Payslip request rejected', data: rows[0] });
  } catch (err) { next(err); }
});

// POST /api/v1/hr/payroll/payslip-requests/:id/review { action, payroll_verified, review_note, company_name? }
// Unified review (mirrors legacy /hr/payslip-requests/:id/review): approving
// auto-generates + approves the payroll record when none is linked yet.
router.post('/payslip-requests/:id/review', async (req, res, next) => {
  const client = await getClient();
  try {
    const action = String(req.body?.action || '').trim().toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(action)) {
      return res.status(400).json({ success: false, message: 'action must be APPROVE or REJECT' });
    }
    const payrollVerified = req.body?.payroll_verified === true
      || String(req.body?.payroll_verified || '').trim().toLowerCase() === 'true';
    const reviewNote = String(req.body?.review_note || '').trim();
    if (action === 'APPROVE' && !payrollVerified) {
      return res.status(400).json({ success: false, message: 'You must confirm payroll verification before approving' });
    }
    if (action === 'APPROVE' && !reviewNote) {
      return res.status(400).json({ success: false, message: 'Payroll verification note is required when approving' });
    }
    if (action === 'REJECT' && !reviewNote) {
      return res.status(400).json({ success: false, message: 'A rejection reason is required when rejecting' });
    }

    await client.query('BEGIN');
    const { rows: locked } = await client.query(
      `SELECT * FROM payslip_requests WHERE id = $1 FOR UPDATE`,
      [req.params.id]
    );
    if (locked.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Payslip request not found' });
    }
    const existing = locked[0];
    if (String(existing.status || '').toUpperCase() !== 'PENDING') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'Only PENDING payslip requests can be reviewed' });
    }

    let resolvedPayrollRecordId = existing.payroll_record_id || null;
    if (action === 'APPROVE') {
      const monthText = existing.salary_month || `${existing.year}-${String(existing.month).padStart(2, '0')}`;
      const [yStr, mStr] = monthText.split('-');
      const pYear = existing.year || parseInt(yStr, 10);
      const pMonth = existing.month || parseInt(mStr, 10);
      const companyOverride = String(req.body?.company_name || '').trim();
      const payroll = await payrollService.ensureApprovedPayroll(existing.employee_id, pYear, pMonth, req.user.id, { companyName: companyOverride || undefined });
      resolvedPayrollRecordId = payroll.id;
      if (companyOverride) {
        await client.query(
          `UPDATE employees SET company_name = $2, updated_at = NOW()
           WHERE id = $1 AND company_name IS DISTINCT FROM $2`,
          [existing.employee_id, companyOverride]
        ).catch((e) => logger.warn('[HR PAYSLIP] company_name sync warning:', e.message));
      }
    }

    const nextStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const { rows: updated } = await client.query(
      `UPDATE payslip_requests
       SET status = $2::varchar,
           payroll_verified = $3,
           review_note = $4,
           rejection_reason = CASE WHEN $2::varchar = 'REJECTED' THEN $4 ELSE NULL END,
           reviewed_by = $5,
           reviewed_at = NOW(),
           payroll_record_id = COALESCE($6, payroll_record_id),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id, nextStatus, action === 'APPROVE', reviewNote, req.user.id, resolvedPayrollRecordId]
    );
    await client.query('COMMIT');
    res.json({ success: true, message: `Payslip request ${nextStatus.toLowerCase()}`, data: updated[0] });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    next(err);
  } finally {
    try { client.release(); } catch (_) {}
  }
});

// ── Employee Documents ────────────────────────────────────────────────────────

const DOC_TYPES = ['PAYSLIP', 'PF_STATEMENT', 'FORM16', 'SALARY_CERT', 'EMPLOYMENT_CERT', 'BANK_PROOF', 'OTHER'];

// GET /api/v1/hr/payroll/documents?employee_id=
router.get('/documents', async (req, res, next) => {
  try {
    const params = [];
    let where = '';
    if (req.query.employee_id) { params.push(req.query.employee_id); where = `WHERE d.employee_id = $1`; }
    const { rows } = await query(
      `SELECT d.*, e.employee_id AS emp_code, e.full_name
       FROM employee_official_documents d
       JOIN employees e ON e.id = d.employee_id
       ${where}
       ORDER BY d.created_at DESC LIMIT 200`,
      params
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    if (err.code === '42P01') return res.json({ success: true, data: [] });
    next(err);
  }
});

// POST /api/v1/hr/payroll/documents — upload document for an employee
router.post('/documents', upload.single('file'), async (req, res, next) => {
  try {
    const { employee_id, doc_type, name, period, issued_on } = req.body;
    if (!employee_id || !doc_type || !name) {
      return res.status(400).json({ success: false, message: 'employee_id, doc_type and name are required' });
    }
    if (!DOC_TYPES.includes(doc_type)) {
      return res.status(400).json({ success: false, message: `doc_type must be one of: ${DOC_TYPES.join(', ')}` });
    }
    const { rows: emp } = await query(`SELECT id FROM employees WHERE id = $1`, [employee_id]);
    if (emp.length === 0) return res.status(404).json({ success: false, message: 'Employee not found' });

    let fileUrl = null, fileKey = null, fileSize = null, mimeType = null;
    if (req.file) {
      const saved = await saveDocumentFile(req.file);
      fileUrl = saved.url; fileKey = saved.key || null;
      fileSize = req.file.size; mimeType = req.file.mimetype;
    }

    const { rows } = await query(
      `INSERT INTO employee_official_documents
         (employee_id, doc_type, name, period, issued_on, file_url, file_key, file_size, mime_type, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [employee_id, doc_type, name, period || null, issued_on || null,
       fileUrl, fileKey, fileSize, mimeType, req.user.id]
    );
    res.json({ success: true, message: 'Document uploaded', data: rows[0] });
  } catch (err) { next(err); }
});

// DELETE /api/v1/hr/payroll/documents/:id
router.delete('/documents/:id', async (req, res, next) => {
  try {
    const { rows } = await query(
      `UPDATE employee_official_documents SET status = 'ARCHIVED', updated_at = NOW()
       WHERE id = $1 RETURNING id`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Document not found' });
    res.json({ success: true, message: 'Document archived' });
  } catch (err) { next(err); }
});

// GET /api/v1/hr/payroll/employees — lightweight employee list for pickers
router.get('/employees', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT e.id, e.employee_id AS emp_code, e.full_name, e.designation, e.department, ${OFFERED_SALARY_SQL} AS offered_salary
       FROM employees e
       WHERE e.employee_status IN ('ACTIVE','ONBOARDING')
       ORDER BY e.full_name ASC LIMIT 500`
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    if (err.code === '42P01') return res.json({ success: true, data: [] });
    next(err);
  }
});

// ── Overtime Records ──────────────────────────────────────────────────────────
router.get('/overtime', async (req, res, next) => {
  try {
    const now = new Date();
    const year = parseInt(req.query.year || now.getFullYear(), 10);
    const month = parseInt(req.query.month || (now.getMonth() + 1), 10);
    const { start, end } = payrollService.monthRange(year, month);
    const { rows } = await query(
      `SELECT ot.*, e.employee_id AS emp_code, e.full_name, e.designation
       FROM employee_overtime_records ot
       JOIN employees e ON e.id = ot.employee_id
       WHERE ot.ot_date BETWEEN $1::date AND $2::date
       ORDER BY ot.ot_date DESC, e.full_name ASC`,
      [start, end]
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    if (err.code === '42P01') return res.json({ success: true, data: [] });
    next(err);
  }
});

router.post('/overtime', async (req, res, next) => {
  try {
    const { employee_id, ot_date, approved_hours, hourly_rate, multiplier = 2, remarks } = req.body;
    const hrs = parseFloat(approved_hours);
    const mult = parseFloat(multiplier) || 2;
    if (!employee_id || !ot_date || !Number.isFinite(hrs) || hrs <= 0) {
      return res.status(400).json({ success: false, message: 'employee_id, ot_date and positive approved_hours are required' });
    }
    let rate = parseFloat(hourly_rate);
    if (!Number.isFinite(rate) || rate <= 0) {
      const cfg = await payrollService.getPayrollConfig();
      const dt = new Date(ot_date);
      const st = await payrollService.resolveSalaryStructure(employee_id, { year: dt.getFullYear(), month: dt.getMonth() + 1 });
      const wd = payrollService.countWorkingDays(dt.getFullYear(), dt.getMonth() + 1, null, cfg.workingDaysType) || 26;
      rate = Math.round((((st.basic + st.da) / wd / (cfg.standardDailyHours || 8)) + Number.EPSILON) * 100) / 100;
    }
    const otAmount = Math.round((hrs * rate * mult + Number.EPSILON) * 100) / 100;
    const { rows } = await query(
      `INSERT INTO employee_overtime_records
         (employee_id, ot_date, approved_hours, hourly_rate, multiplier, ot_amount, status, approved_by, approved_at, remarks, created_by)
       VALUES ($1,$2::date,$3,$4,$5,$6,'APPROVED',$7,NOW(),$8,$7)
       RETURNING *`,
      [employee_id, ot_date, hrs, rate, mult, otAmount, req.user.id, remarks || null]
    );
    res.json({ success: true, message: 'Overtime recorded and approved', data: rows[0] });
  } catch (err) { next(err); }
});

router.post('/overtime/:id/:action(approve|reject)', async (req, res, next) => {
  try {
    const nextStatus = req.params.action === 'approve' ? 'APPROVED' : 'REJECTED';
    const { rows } = await query(
      `UPDATE employee_overtime_records
       SET status = $2, approved_by = $3, approved_at = NOW(), updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [req.params.id, nextStatus, req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Overtime record not found' });
    res.json({ success: true, message: `Overtime ${nextStatus.toLowerCase()}`, data: rows[0] });
  } catch (err) { next(err); }
});

// ── Payroll Adjustments (Bonus, Special Incentives, Advances, Loan EMI, etc.) ─
router.get('/adjustments', async (req, res, next) => {
  try {
    const now = new Date();
    const year = parseInt(req.query.year || now.getFullYear(), 10);
    const month = parseInt(req.query.month || (now.getMonth() + 1), 10);
    const { rows } = await query(
      `SELECT adj.*, e.employee_id AS emp_code, e.full_name, e.designation
       FROM employee_payroll_adjustments adj
       JOIN employees e ON e.id = adj.employee_id
       WHERE adj.year = $1 AND adj.month = $2
       ORDER BY adj.created_at DESC`,
      [year, month]
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    if (err.code === '42P01') return res.json({ success: true, data: [] });
    next(err);
  }
});

router.post('/adjustments', async (req, res, next) => {
  try {
    const { employee_id, month, year, adjustment_type, label, amount, reference_id, remarks } = req.body;
    const amt = parseFloat(amount);
    const m = parseInt(month, 10);
    const y = parseInt(year, 10);
    if (!employee_id || !adjustment_type || !label || !Number.isFinite(amt) || amt <= 0 || !m || !y) {
      return res.status(400).json({ success: false, message: 'employee_id, month, year, adjustment_type, label and positive amount are required' });
    }
    const { rows } = await query(
      `INSERT INTO employee_payroll_adjustments
         (employee_id, month, year, adjustment_type, label, amount, status, reference_id, approved_by, remarks)
       VALUES ($1,$2,$3,$4,$5,$6,'APPROVED',$7,$8,$9)
       RETURNING *`,
      [employee_id, m, y, adjustment_type, label.trim(), amt, reference_id || null, req.user.id, remarks || null]
    );
    res.json({ success: true, message: 'Payroll adjustment added', data: rows[0] });
  } catch (err) { next(err); }
});

router.delete('/adjustments/:id', async (req, res, next) => {
  try {
    const { rows } = await query(`DELETE FROM employee_payroll_adjustments WHERE id = $1 RETURNING id`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Adjustment not found' });
    res.json({ success: true, message: 'Adjustment removed' });
  } catch (err) { next(err); }
});

module.exports = router;
