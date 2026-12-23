const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { query, getClient } = require('../../config/database');
const roleCheck = require('../../middleware/authorization/role.middleware');
const { uploadToS3 } = require('../../services/aws/s3.service');
const { createNotification } = require('../notifications/service');
const { success, error, notFound } = require('../../utils/response/response');
const logger = require('../../config/logger');
const { PERSON_KEY_SQL, awaitingFreshCheckInSql } = require('../../utils/helpers/attendanceSql');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SALARY_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

const payslipUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    if (mime === 'application/pdf' && ext === '.pdf') {
      return cb(null, true);
    }
    const err = new Error('Invalid file type. Only PDF files (.pdf) are allowed.');
    err.statusCode = 400;
    return cb(err, false);
  }
});

function formatDurationDisplay(durationMinutes, checkInTime, checkOutTime) {
  if (durationMinutes !== null && durationMinutes !== undefined && !Number.isNaN(Number(durationMinutes)) && Number(durationMinutes) >= 0) {
    const mins = parseInt(durationMinutes, 10);
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${String(remMins).padStart(2, '0')}m`;
  }
  if (checkInTime && !checkOutTime) return 'In Progress';
  return '—';
}

async function storeOfficialPayslipPdf(file) {
  if (process.env.AWS_S3_BUCKET && process.env.AWS_ACCESS_KEY_ID) {
    return await uploadToS3(file.buffer, file.originalname, 'official-payslips');
  }
  logger.warn('[HR PAYSLIP] AWS_S3_BUCKET not configured, using local uploads fallback');
  const uploadsDir = path.join(__dirname, '../../../public/uploads/official-payslips');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  const filename = `${uuidv4()}.pdf`;
  fs.writeFileSync(path.join(uploadsDir, filename), file.buffer);
  return { url: `/uploads/official-payslips/${filename}`, key: null, originalFilename: file.originalname };
}

// GET /api/v1/hr/attendance-history?date&month&year&status&search&page&limit
router.get('/attendance-history', roleCheck('HR', 'SUPER_ADMIN'), async (req, res, next) => {
  try {
    const now = new Date();
    const rawDate = String(req.query.date || '').trim();
    const rawStatus = String(req.query.status || 'ALL').trim().toUpperCase();
    const page = Math.max(1, parseInt(req.query.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '50', 10) || 50));
    const offset = (page - 1) * limit;
    const search = String(req.query.search || '').trim();

    let startDate;
    let endDate;

    if (rawDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        return error(res, 'Invalid date format. Expected YYYY-MM-DD', 400);
      }
      const [y, m, d] = rawDate.split('-').map(Number);
      const parsed = new Date(Date.UTC(y, m - 1, d));
      if (parsed.getUTCFullYear() !== y || parsed.getUTCMonth() + 1 !== m || parsed.getUTCDate() !== d) {
        return error(res, 'Invalid calendar date', 400);
      }
      startDate = rawDate;
      endDate = rawDate;
    } else {
      const month = parseInt(req.query.month || (now.getMonth() + 1), 10);
      const year = parseInt(req.query.year || now.getFullYear(), 10);

      if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) {
        return error(res, 'Invalid month or year', 400);
      }

      startDate = `${year}-${String(month).padStart(2, '0')}-01`;
      const lastDay = new Date(year, month, 0).getDate();
      endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    }

    const ALLOWED_STATUS_FILTERS = ['ALL', 'LATE', 'HALF_DAY', 'ABSENT', 'PRESENT', 'PART_TIME', 'LEAVE'];
    if (rawStatus && !ALLOWED_STATUS_FILTERS.includes(rawStatus)) {
      return error(res, 'Invalid status filter', 400);
    }

    const conditions = ['1=1'];
    const params = [startDate, endDate];

    if (search) {
      params.push(`%${search}%`);
      const pIdx = `$${params.length}`;
      // Matches any linked profile, so searching either employee code finds the person
      conditions.push(`e.person_key IN (SELECT ap.person_key FROM active_profiles ap WHERE ap.full_name ILIKE ${pIdx} OR ap.employee_id ILIKE ${pIdx} OR ap.email_id ILIKE ${pIdx})`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const historyCte = `
      WITH deduped_active_employees AS (
        SELECT DISTINCT ON (
          COALESCE(
            NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
              THEN RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g'), 10)
            END, ''),
            NULLIF(LOWER(TRIM(COALESCE(u.email, e.email_id, ''))), ''),
            e.user_id::TEXT,
            e.id::TEXT
          )
        )
          e.id,
          e.employee_id,
          e.user_id,
          e.full_name,
          e.email_id,
          e.department,
          e.designation,
          UPPER(COALESCE(u.role::text, 'EMPLOYEE')) AS user_role,
          e.joining_date,
          ${PERSON_KEY_SQL} AS person_key
        FROM employees e
        LEFT JOIN users u ON u.id = e.user_id
        WHERE e.employee_status = 'ACTIVE'
        ORDER BY
          COALESCE(
            NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
              THEN RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g'), 10)
            END, ''),
            NULLIF(LOWER(TRIM(COALESCE(u.email, e.email_id, ''))), ''),
            e.user_id::TEXT,
            e.id::TEXT
          ),
          CASE WHEN e.employee_id ~ '^CAND' THEN 0 WHEN e.employee_id ~ '^EMP' THEN 1 ELSE 2 END,
          e.created_at ASC NULLS LAST,
          e.id ASC
      ),
      active_profiles AS (
        SELECT e.id, e.employee_id, e.full_name, e.email_id, ${PERSON_KEY_SQL} AS person_key
        FROM employees e
        LEFT JOIN users u ON u.id = e.user_id
        WHERE e.employee_status = 'ACTIVE'
      ),
      -- One row per person and date, also when it was saved on a linked duplicate profile
      person_att AS (
        SELECT DISTINCT ON (d.id, att.attendance_date)
          att.*,
          d.id AS person_employee_id
        FROM employee_attendance att
        JOIN active_profiles ap ON ap.id = att.employee_id
        JOIN deduped_active_employees d ON d.person_key = ap.person_key
        WHERE att.attendance_date >= $1::date AND att.attendance_date <= $2::date
          AND NOT ${awaitingFreshCheckInSql()}
        ORDER BY d.id, att.attendance_date, CASE WHEN att.employee_id = d.id THEN 0 ELSE 1 END, att.created_at DESC NULLS LAST, att.id DESC
      ),
      working_dates AS (
        SELECT d::date AS dt
        FROM generate_series($1::date, LEAST($2::date, (NOW() AT TIME ZONE 'Asia/Kolkata')::date), '1 day'::interval) d
      ),
      combined_history AS (
        SELECT
          att.id AS attendance_id,
          TO_CHAR(wd.dt, 'YYYY-MM-DD') AS date,
          e.employee_id AS employee_code,
          e.full_name AS employee_name,
          e.department,
          att.check_in_time,
          att.check_out_time,
          CASE
            WHEN att.check_in_time IS NOT NULL AND att.check_out_time IS NOT NULL AND att.check_out_time >= att.check_in_time
            THEN ROUND(EXTRACT(EPOCH FROM (att.check_out_time - att.check_in_time)) / 60)::INT
            ELSE NULL
          END AS duration_minutes,
          COALESCE(att.status, 'ABSENT') AS status
        FROM deduped_active_employees e
        CROSS JOIN working_dates wd
        LEFT JOIN LATERAL (
          SELECT p.schedule_config
          FROM admin_working_hour_policies p
          WHERE p.is_enabled = TRUE
            AND (
              (p.scope_type = 'USER' AND (p.user_id = e.user_id OR e.user_id = ANY(p.user_ids)))
              OR (p.scope_type = 'DESIGNATION' AND (e.designation = ANY(p.designations) OR EXISTS (SELECT 1 FROM unnest(p.designations) dg WHERE LOWER(dg) = LOWER(COALESCE(e.designation, '')))))
              OR (p.scope_type = 'ROLE' AND e.user_role = ANY(p.roles))
              OR p.scope_type = 'GLOBAL'
            )
          ORDER BY
            CASE
              WHEN p.scope_type = 'USER' AND (p.user_id = e.user_id OR e.user_id = ANY(p.user_ids)) THEN 1
              WHEN p.scope_type = 'DESIGNATION' AND (e.designation = ANY(p.designations) OR EXISTS (SELECT 1 FROM unnest(p.designations) dg WHERE LOWER(dg) = LOWER(COALESCE(e.designation, '')))) THEN 2
              WHEN p.scope_type = 'ROLE' AND e.user_role = ANY(p.roles) THEN 3
              ELSE 4
            END ASC,
            p.priority DESC,
            p.created_at DESC
          LIMIT 1
        ) pol ON TRUE
        LEFT JOIN person_att att
          ON att.person_employee_id = e.id AND att.attendance_date = wd.dt
        ${whereClause}
          AND (e.joining_date IS NULL OR wd.dt >= e.joining_date::date)
          AND (
            att.id IS NOT NULL
            OR (
              wd.dt < (NOW() AT TIME ZONE 'Asia/Kolkata')::date
              AND COALESCE(((pol.schedule_config -> TRIM(LOWER(TO_CHAR(wd.dt, 'Day')))) ->> 'is_working')::boolean, EXTRACT(DOW FROM wd.dt) <> 0) = TRUE
              AND NOT EXISTS (
                SELECT 1 FROM admin_working_hour_holidays h
                WHERE h.is_active = TRUE
                  AND h.holiday_date = wd.dt
                  AND (
                    (h.scope_type = 'USER' AND h.user_id = e.user_id)
                    OR (h.scope_type = 'DESIGNATION' AND e.designation = ANY(h.designations))
                    OR (h.scope_type = 'ROLE' AND e.user_role = ANY(h.roles))
                    OR h.scope_type = 'GLOBAL'
                  )
              )
            )
          )
      )
    `;

    let statusFilterClause = '';
    const finalParams = [...params];
    if (rawStatus && rawStatus !== 'ALL') {
      finalParams.push(rawStatus);
      statusFilterClause = `WHERE UPPER(REPLACE(REPLACE(TRIM(status), ' ', '_'), '-', '_')) = $${finalParams.length}`;
    }

    const [countRes, rowsRes] = await Promise.all([
      query(
        `${historyCte}
         SELECT COUNT(*)::INT AS total FROM combined_history ${statusFilterClause}`,
        finalParams
      ),
      query(
        `${historyCte}
         SELECT *
         FROM combined_history
         ${statusFilterClause}
         ORDER BY date DESC, check_in_time DESC NULLS LAST, employee_name ASC, employee_code ASC
         LIMIT $${finalParams.length + 1} OFFSET $${finalParams.length + 2}`,
        [...finalParams, limit, offset]
      )
    ]);

    const total = countRes.rows[0]?.total || 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const data = rowsRes.rows.map((r) => ({
      attendance_id: r.attendance_id,
      date: r.date,
      employee_code: r.employee_code,
      employee_name: r.employee_name,
      department: r.department,
      check_in_time: r.check_in_time,
      check_out_time: r.check_out_time,
      duration_display: formatDurationDisplay(r.duration_minutes, r.check_in_time, r.check_out_time),
      status: r.status
    }));

    return success(res, {
      data,
      pagination: { page, limit, total, total_pages: totalPages }
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/hr/payslip-requests?status&month&search&page&limit
router.get('/payslip-requests', roleCheck('HR', 'SUPER_ADMIN'), async (req, res, next) => {
  try {
    const rawStatus = String(req.query.status || 'PENDING').trim().toUpperCase();
    const rawMonth = String(req.query.month || '').trim();
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(req.query.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '30', 10) || 30));
    const offset = (page - 1) * limit;

    const conditions = ['1=1'];
    const params = [];

    if (rawStatus && rawStatus !== 'ALL') {
      if (!['PENDING', 'APPROVED', 'REJECTED'].includes(rawStatus)) {
        return error(res, 'Invalid status filter', 400);
      }
      params.push(rawStatus);
      conditions.push(`pr_req.status = $${params.length}`);
    }

    if (rawMonth) {
      if (!SALARY_MONTH_REGEX.test(rawMonth)) {
        return error(res, 'month filter must be in YYYY-MM format', 400);
      }
      const [yStr, mStr] = rawMonth.split('-');
      params.push(rawMonth, parseInt(yStr, 10), parseInt(mStr, 10));
      conditions.push(`(pr_req.salary_month = $${params.length - 2} OR (pr_req.year = $${params.length - 1} AND pr_req.month = $${params.length}))`);
    }

    if (search) {
      params.push(`%${search}%`);
      const pIdx = `$${params.length}`;
      conditions.push(`(e.full_name ILIKE ${pIdx} OR e.employee_id ILIKE ${pIdx} OR e.email_id ILIKE ${pIdx} OR u.email ILIKE ${pIdx})`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const [countRes, rowsRes] = await Promise.all([
      query(
        `SELECT COUNT(pr_req.id)::INT AS total
         FROM payslip_requests pr_req
         JOIN employees e ON e.id = pr_req.employee_id
         LEFT JOIN users u ON u.id = e.user_id
         ${whereClause}`,
        params
      ),
      query(
        `SELECT
           pr_req.id,
           pr_req.employee_id,
           e.full_name,
           e.employee_id AS employee_code,
           COALESCE(e.email_id, u.email) AS email_id,
           e.department,
           e.designation,
           COALESCE(pr_req.salary_month, LPAD(pr_req.year::text, 4, '0') || '-' || LPAD(pr_req.month::text, 2, '0')) AS salary_month,
           pr_req.status,
           COALESCE(pr_req.requested_at, pr_req.created_at) AS requested_at,
           COALESCE(pr_req.review_note, pr_req.rejection_reason) AS review_note,
           pr_req.reviewed_at,
           pr_req.payroll_verified,
           pr_req.payslip_file_name,
           pr.gross_earnings,
           pr.total_deductions,
           pr.net_pay,
           pr.working_days,
           pr.present_days,
           pr.lop_days,
           (to_jsonb(pr)->'attendance_summary') AS attendance_summary,
           (to_jsonb(e)->>'offered_salary') AS offered_salary,
           e.company_name
         FROM payslip_requests pr_req
         JOIN employees e ON e.id = pr_req.employee_id
         LEFT JOIN users u ON u.id = e.user_id
         LEFT JOIN payroll_records pr
           ON pr.id = pr_req.payroll_record_id
           OR (pr_req.payroll_record_id IS NULL AND pr.employee_id = pr_req.employee_id AND pr.year = pr_req.year AND pr.month = pr_req.month)
         ${whereClause}
         ORDER BY COALESCE(pr_req.requested_at, pr_req.created_at) DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      )
    ]);

    const total = countRes.rows[0]?.total || 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const enrichedRequests = rowsRes.rows.map((r) => {
      const att = r.attendance_summary && typeof r.attendance_summary === 'object' ? r.attendance_summary : null;
      const warnings = Array.isArray(att?.warnings) ? [...att.warnings] : [];
      if (warnings.length === 0) {
        if ((r.gross_earnings != null && Number(r.gross_earnings) <= 0) || (r.gross_earnings == null && Number(r.offered_salary || 0) <= 0)) {
          warnings.push('Missing salary configuration (no active salary structure or offered salary > 0).');
        }
        if (att && att.hasAttendanceData === false) {
          warnings.push('Zero attendance records found for this month — verify attendance before approving.');
        }
      }
      return { ...r, warnings };
    });

    return success(res, {
      requests: enrichedRequests,
      pagination: { total, page, limit, totalPages }
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/hr/payslip-requests/:id/pdf — auto-generate/retrieve and stream 2-part PDF preview for HR
router.get('/payslip-requests/:id/pdf', roleCheck('HR', 'SUPER_ADMIN'), async (req, res, next) => {
  try {
    const reqId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(reqId)) {
      return error(res, 'Invalid payslip request ID', 400);
    }

    const { rows } = await query(
      `SELECT pr_req.*, e.employee_id AS emp_code, e.full_name, e.designation, e.department, e.joining_date, e.company_name, e.branch_office, e.bank_name, e.epf_number, e.uan_number,
              (SELECT jd.bank_account_number FROM employee_joining_details jd WHERE jd.employee_id = e.id LIMIT 1) AS bank_account_number
       FROM payslip_requests pr_req
       JOIN employees e ON e.id = pr_req.employee_id
       WHERE pr_req.id = $1
       LIMIT 1`,
      [reqId]
    );
    if (rows.length === 0) {
      return notFound(res, 'Payslip request not found');
    }

    const existing = rows[0];
    const monthText = existing.salary_month || `${existing.year}-${String(existing.month).padStart(2, '0')}`;
    const [yStr, mStr] = monthText.split('-');
    const pYear = existing.year || parseInt(yStr, 10);
    const pMonth = existing.month || parseInt(mStr, 10);

    const payrollService = require('../payroll/payroll.service');
    const PDFDocument = require('pdfkit');
    const { streamPayslipPdf } = require('../payroll/payslipPdf.service');

    const { rows: existingPrRows } = await query(
      `SELECT * FROM payroll_records WHERE employee_id = $1 AND year = $2 AND month = $3 LIMIT 1`,
      [existing.employee_id, pYear, pMonth]
    );
    const companyOverride = String(req.query.company_name || '').trim() || null;
    let prRecord = existingPrRows[0] || null;
    if (!prRecord || !['APPROVED', 'PAID'].includes(String(prRecord.status || '').toUpperCase())) {
      const comp = await payrollService.computePayroll(existing.employee_id, pYear, pMonth, { companyName: companyOverride || undefined });
      prRecord = await payrollService.upsertPayrollRecord(existing.employee_id, comp, req.user.id, 'PENDING_APPROVAL');
    }

    if (prRecord?.id && !existing.payroll_record_id) {
      await query(
        `UPDATE payslip_requests SET payroll_record_id = NULL WHERE payroll_record_id = $1 AND id <> $2`,
        [prRecord.id, reqId]
      ).catch(() => {});
      await query(
        `UPDATE payslip_requests SET payroll_record_id = $2, updated_at = NOW() WHERE id = $1 AND payroll_record_id IS NULL`,
        [reqId, prRecord.id]
      ).catch(() => {});
    }

    const empObj = {
      emp_code: existing.emp_code,
      full_name: existing.full_name,
      designation: existing.designation,
      department: existing.department,
      joining_date: existing.joining_date,
      company_name: companyOverride || existing.company_name || null,
      bank_account_number: existing.bank_account_number || null
    };
    const attSummary = (prRecord?.attendance_summary && typeof prRecord.attendance_summary === 'object' && Object.keys(prRecord.attendance_summary).length > 0)
      ? prRecord.attendance_summary
      : await payrollService.getAttendanceSummary(existing.employee_id, pYear, pMonth, existing.joining_date || null).catch(() => ({}));

    const doc = new PDFDocument({ margin: 36, size: 'A4' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="payslip-${pYear}-${String(pMonth).padStart(2, '0')}.pdf"`);
    doc.pipe(res);
    streamPayslipPdf(doc, prRecord, empObj, attSummary);
    doc.end();
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/hr/payslip-requests/:id/review
router.post(
  '/payslip-requests/:id/review',
  roleCheck('HR', 'SUPER_ADMIN'),
  async (req, res, next) => {
    const reqId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(reqId)) {
      return error(res, 'Invalid payslip request ID', 400);
    }

    const action = String(req.body?.action || '').trim().toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(action)) {
      return error(res, 'action must be APPROVE or REJECT', 400);
    }

    const payrollVerified =
      req.body?.payroll_verified === true ||
      String(req.body?.payroll_verified || '').trim().toLowerCase() === 'true';
    const reviewNote = String(req.body?.review_note || '').trim();

    if (action === 'APPROVE') {
      if (!payrollVerified) {
        return error(res, 'You must confirm payroll verification before approving', 400);
      }
      if (!reviewNote) {
        return error(res, 'Payroll verification note is required when approving', 400);
      }
      if (req.file) {
        const ext = path.extname(String(req.file.originalname || '')).toLowerCase();
        const mime = String(req.file.mimetype || '').toLowerCase();
        if (mime !== 'application/pdf' || ext !== '.pdf') {
          return error(res, 'Only valid PDF files are accepted for official payslips', 400);
        }
      }
    } else if (!reviewNote) {
      return error(res, 'A rejection reason is required when rejecting', 400);
    }

    let client = null;
    try {
      client = await getClient();
      await client.query('BEGIN');

      const { rows: lockedRows } = await client.query(
        `SELECT pr_req.*, e.user_id AS emp_user_id, e.full_name AS emp_full_name
         FROM payslip_requests pr_req
         JOIN employees e ON e.id = pr_req.employee_id
         WHERE pr_req.id = $1
         FOR UPDATE`,
        [reqId]
      );

      if (lockedRows.length === 0) {
        await client.query('ROLLBACK');
        return notFound(res, 'Payslip request not found');
      }

      const existing = lockedRows[0];
      if (String(existing.status || '').toUpperCase() !== 'PENDING') {
        await client.query('ROLLBACK');
        return error(res, 'Only PENDING payslip requests can be reviewed', 409);
      }

      let storedFile = null;
      let resolvedPayrollRecordId = existing.payroll_record_id || null;
      if (action === 'APPROVE') {
        if (req.file) {
          storedFile = await storeOfficialPayslipPdf(req.file);
        } else {
          // Auto-generate payroll record & approve it so employee can download the 2-part PDF
          const payrollService = require('../payroll/payroll.service');
          const monthText = existing.salary_month || `${existing.year}-${String(existing.month).padStart(2, '0')}`;
          const [yStr, mStr] = monthText.split('-');
          const pYear = existing.year || parseInt(yStr, 10);
          const pMonth = existing.month || parseInt(mStr, 10);
          const companyOverride = String(req.body?.company_name || '').trim();
          const comp = await payrollService.computePayroll(existing.employee_id, pYear, pMonth, { companyName: companyOverride || undefined });
          // Persist the explicitly selected company on the employee profile so
          // future payslip generations default to the same company.
          if (companyOverride) {
            await client.query(
              `UPDATE employees SET company_name = $2, updated_at = NOW()
               WHERE id = $1 AND company_name IS DISTINCT FROM $2`,
              [existing.employee_id, companyOverride]
            ).catch((e) => logger.warn('[HR PAYSLIP] company_name sync warning:', e.message));
          }
          const savedPr = await payrollService.upsertPayrollRecord(existing.employee_id, comp, req.user.id, 'APPROVED', client);
          resolvedPayrollRecordId = savedPr?.id || resolvedPayrollRecordId;
          if (resolvedPayrollRecordId) {
            try {
              await client.query('SAVEPOINT appr_pr_sp');
              await client.query(
                `UPDATE payroll_records SET status = 'APPROVED', approved_by = $2, approved_at = NOW(), updated_at = NOW()
                 WHERE id = $1 AND status IN ('DRAFT','PENDING_APPROVAL','REJECTED')`,
                [resolvedPayrollRecordId, req.user.id]
              );
              await client.query('RELEASE SAVEPOINT appr_pr_sp');
            } catch (apprErr) {
              await client.query('ROLLBACK TO SAVEPOINT appr_pr_sp').catch(() => {});
              logger.warn('[HR PAYSLIP] Approve payroll_records update warning:', apprErr.message);
            }
            storedFile = {
              key: null,
              url: `/api/v1/employee/payroll/payslips/${resolvedPayrollRecordId}/download`,
              originalFilename: `payslip-${monthText}.pdf`
            };
          }
        }
      }

      const nextStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      if (nextStatus === 'APPROVED' && resolvedPayrollRecordId) {
        try {
          await client.query('SAVEPOINT clear_rej_sp');
          await client.query(
            `UPDATE payslip_requests
             SET payroll_record_id = NULL
             WHERE payroll_record_id = $1 AND id <> $2`,
            [resolvedPayrollRecordId, reqId]
          );
          await client.query('RELEASE SAVEPOINT clear_rej_sp');
        } catch (clearErr) {
          await client.query('ROLLBACK TO SAVEPOINT clear_rej_sp').catch(() => {});
        }
      }
      if (nextStatus === 'REJECTED' && resolvedPayrollRecordId) {
        try {
          await client.query('SAVEPOINT rej_pr_sp');
          await client.query(
            `UPDATE payroll_records
             SET status = 'REJECTED', rejection_reason = $2, updated_at = NOW()
             WHERE id = $1 AND status IN ('DRAFT', 'PENDING_APPROVAL')`,
            [resolvedPayrollRecordId, reviewNote]
          );
          await client.query('RELEASE SAVEPOINT rej_pr_sp');
        } catch (rejErr) {
          await client.query('ROLLBACK TO SAVEPOINT rej_pr_sp').catch(() => {});
        }
      }
      const updateParams = [
        reqId,
        nextStatus,
        action === 'APPROVE' ? true : false,
        reviewNote,
        req.user.id,
        storedFile?.key || null,
        storedFile ? (req.file?.originalname || storedFile.originalFilename) : null,
        storedFile?.url || null
      ];
      let updatedRows;
      try {
        await client.query('SAVEPOINT upd_pr_id_sp');
        const upd = await client.query(
          `UPDATE payslip_requests
           SET status = $2::varchar,
               payroll_verified = $3,
               review_note = $4,
               rejection_reason = CASE WHEN $2::varchar = 'REJECTED' THEN $4 ELSE NULL END,
               reviewed_by = $5,
               reviewed_at = NOW(),
               payslip_file_key = COALESCE($6, payslip_file_key),
               payslip_file_name = COALESCE($7, payslip_file_name),
               payslip_file_url = COALESCE($8, payslip_file_url),
               payroll_record_id = COALESCE($9, payroll_record_id),
               updated_at = NOW()
           WHERE id = $1
           RETURNING id, employee_id, salary_month, status, payroll_verified, review_note, reviewed_at, payslip_file_name`,
          [...updateParams, resolvedPayrollRecordId || null]
        );
        await client.query('RELEASE SAVEPOINT upd_pr_id_sp');
        updatedRows = upd.rows;
      } catch (updErr) {
        await client.query('ROLLBACK TO SAVEPOINT upd_pr_id_sp').catch(() => {});
        if (updErr.code !== '42703' && updErr.code !== '23505') throw updErr;
        const updFallback = await client.query(
          `UPDATE payslip_requests
           SET status = $2::varchar,
               payroll_verified = $3,
               review_note = $4,
               rejection_reason = CASE WHEN $2::varchar = 'REJECTED' THEN $4 ELSE NULL END,
               reviewed_by = $5,
               reviewed_at = NOW(),
               payslip_file_key = COALESCE($6, payslip_file_key),
               payslip_file_name = COALESCE($7, payslip_file_name),
               payslip_file_url = COALESCE($8, payslip_file_url),
               updated_at = NOW()
           WHERE id = $1
           RETURNING id, employee_id, salary_month, status, payroll_verified, review_note, reviewed_at, payslip_file_name`,
          updateParams
        );
        updatedRows = updFallback.rows;
      }

      try {
        await client.query('SAVEPOINT audit_log_sp');
        await client.query(
          `INSERT INTO audit_logs (user_id, role, action, target_id, details, ip_address)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            req.user.id,
            req.user.role,
            action === 'APPROVE' ? 'PAYSLIP_REQUEST_APPROVED' : 'PAYSLIP_REQUEST_REJECTED',
            existing.id,
            JSON.stringify({
              module: 'payslip_requests',
              old_data: { id: existing.id, status: existing.status, salary_month: existing.salary_month },
              new_data: updatedRows[0],
              device: req.headers['user-agent'] || null
            }),
            req.ip || null
          ]
        );
        await client.query('RELEASE SAVEPOINT audit_log_sp');
      } catch (auditErr) {
        await client.query('ROLLBACK TO SAVEPOINT audit_log_sp').catch(() => {});
        logger.warn('[HR PAYSLIP] Audit log insert failed:', auditErr.message);
      }

      await client.query('COMMIT');

      if (existing.emp_user_id) {
        const monthText = existing.salary_month || `${existing.year}-${String(existing.month).padStart(2, '0')}`;
        createNotification(
          existing.emp_user_id,
          action === 'APPROVE' ? 'Payslip Approved' : 'Payslip Request Rejected',
          action === 'APPROVE'
            ? `Your payslip for ${monthText} has been approved and is ready to download.`
            : `Your payslip request for ${monthText} was rejected: ${reviewNote}`,
          action === 'APPROVE' ? 'success' : 'warning',
          '/employee/hr/payslips',
          { category: 'payroll' }
        ).catch((nErr) => logger.warn('[HR PAYSLIP] Employee notification failed:', nErr.message));
      }

      return success(res, updatedRows[0], `Payslip request ${nextStatus.toLowerCase()}`);
    } catch (err) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      logger.error('[HR PAYSLIP] Review failed:', err);
      next(err);
    } finally {
      if (client) client.release();
    }
  }
);

module.exports = router;
