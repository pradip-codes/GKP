const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { hdfcDumpSelectSql } = require('../../utils/helpers/hdfcDump');

/**
 * Controller: KYC Operator
 * Restricts access exclusively to authorized KYC Operators and eligible bank applications.
 */

// Note: KYC columns are now managed in migrations/migrate.js
// No runtime DDL needed
const ensureKycColumns = async () => {};

// ── KYC Operator scope: HDFC only, and only applications that carry a VALID KYC (VKYC) link ─────────
// Link can live on applications.vkyc_link, applications.vkyc_url or physical_application_details.vkyc_url.
// A value counts as a link ONLY if it is a single http(s) URL (no spaces). Any other text such as
// 'PROCESS DONE', 'NA', 'None', bank app numbers or remarks is NOT a link -> application is hidden.
const KYC_URL_REGEX_SQL = `'^https?://[^[:space:]]+$'`;
// Picks the FIRST column that holds a valid URL (so junk text in one column cannot mask a valid link in another).
const KYC_LINK_VALUE_SQL = `(CASE
  WHEN TRIM(COALESCE(a.vkyc_link, '')) ~* ${KYC_URL_REGEX_SQL} THEN TRIM(a.vkyc_link)
  WHEN TRIM(COALESCE(a.vkyc_url, '')) ~* ${KYC_URL_REGEX_SQL} THEN TRIM(a.vkyc_url)
  WHEN TRIM(COALESCE(pad.vkyc_url, '')) ~* ${KYC_URL_REGEX_SQL} THEN TRIM(pad.vkyc_url)
  WHEN TRIM(COALESCE(to_jsonb(a)->'metadata'->>'vkyc_url', '')) ~* ${KYC_URL_REGEX_SQL} THEN TRIM(to_jsonb(a)->'metadata'->>'vkyc_url')
  WHEN TRIM(COALESCE(to_jsonb(a)->'metadata'->>'vkyc_link', '')) ~* ${KYC_URL_REGEX_SQL} THEN TRIM(to_jsonb(a)->'metadata'->>'vkyc_link')
  ELSE ''
END)`;
const KYC_HAS_LINK_SQL = `(${KYC_LINK_VALUE_SQL} <> '')`;

// ── KYC queue eligibility (Final form + VKYC link) ──────────────────────────────────────────────────
// Non-finalized HDFC applications where:
//   1. A valid VKYC link exists, OR
//   2. FINAL CARD APPROVE (final_status) = 'in process' with CURRENT STAGE pending Bio/VKYC or KYC STAGE pending/link-sent, OR
//   3. CURRENT STAGE (in_process_stage) is Pending for Bio KYC / VKYC/SVKYC.
const KYC_FINAL_STATUS_SQL = `LOWER(TRIM(CASE WHEN LOWER(TRIM(COALESCE(to_jsonb(pad)->>'final_status', ''))) NOT IN ('', 'none', 'na', 'n/a', 'null') THEN to_jsonb(pad)->>'final_status' WHEN LOWER(TRIM(COALESCE(to_jsonb(a)->>'final_status', ''))) NOT IN ('', 'none', 'na', 'n/a', 'null') THEN to_jsonb(a)->>'final_status' ELSE '' END))`;
const KYC_CURRENT_STAGE_SQL = `LOWER(TRIM(COALESCE(NULLIF(to_jsonb(a)->>'in_process_stage', ''), NULLIF(to_jsonb(pad)->>'in_process_stage', ''), '')))`;
// Remark & Stage Tracking form → KYC STAGE (HDFC options include "VKYC Pending" / "BIO Pending")
const KYC_REMARK_STAGE_SQL = `LOWER(TRIM(COALESCE(NULLIF(a.kyc_stage, ''), NULLIF(pad.kyc_stage, ''), NULLIF(a.vkyc_stage, ''), NULLIF(a.vkyc_status, ''), NULLIF(pad.vkyc_stage, ''), '')))`;
const KYC_NOT_FINALIZED_SQL = `(
  ${KYC_FINAL_STATUS_SQL} NOT IN ('approve', 'approved', 'final card approve', 'final card approved', 'decline', 'declined', 'rejected')
  AND ${KYC_FINAL_STATUS_SQL} NOT LIKE '%approve%'
  AND ${KYC_FINAL_STATUS_SQL} NOT LIKE '%decline%'
  AND ${KYC_FINAL_STATUS_SQL} NOT LIKE '%reject%'
  AND LOWER(COALESCE(a.status::text, '')) NOT IN ('approved', 'rejected', 'declined', 'cancelled', 'canceled', 'disbursed', 'sanctioned')
)`;
const KYC_ELIGIBLE_STAGE_SQL = `(
  ${KYC_NOT_FINALIZED_SQL}
  AND (
    ${KYC_HAS_LINK_SQL}
    OR (${KYC_CURRENT_STAGE_SQL} LIKE '%pending%' AND (${KYC_CURRENT_STAGE_SQL} LIKE '%bio%' OR ${KYC_CURRENT_STAGE_SQL} LIKE '%vkyc%'))
    OR (${KYC_FINAL_STATUS_SQL} IN ('in process', 'in_process', 'inprocess') AND ${KYC_REMARK_STAGE_SQL} IN ('vkyc pending', 'bio pending', 'svkyc pending', 'vkyc link send', 'bio link send', 'id-com pending'))
  )
)`;
// JS twin of the SQL rule (used to validate operator input before saving)
const isValidKycLink = (v) => /^https?:\/\/\S+$/i.test(String(v || '').trim());
// Manual VKYC Executive Code: letters, digits, '-', '_' only, max 30 chars
const normalizeVkycExecutiveCode = (v) => String(v || '').trim().toUpperCase();
const isValidVkycExecutiveCode = (v) => v === '' || /^[A-Z0-9_-]{1,30}$/.test(v);
// NOTE: do NOT reference a.bank_name here - applications.bank_name does not exist in the production DB.
const KYC_HDFC_BANK_SQL = `(
  COALESCE(a.bank_id, p.bank_id) = 'f0b5742d-f04d-4a91-b162-6009ddf6e345'::uuid
  OR LOWER(COALESCE(b.short_code, to_jsonb(a)->'metadata'->>'bank_code', to_jsonb(a)->'metadata'->>'bankCode', '')) LIKE '%hdfc%'
  OR LOWER(COALESCE(b.name, to_jsonb(a)->'metadata'->>'bank_name', to_jsonb(a)->'metadata'->>'bankName', '')) LIKE '%hdfc%'
)`;

/**
 * Direct-by-id guard for detail / documents / verify / reject / request-info / update-stage.
 * The queue (list) is already scoped; without this a KYC operator could act on ANY application by id.
 * Rule: HDFC applications only, and only banks assigned to this operator (no assignment = all HDFC).
 * Super Admin is exempt. Sends the 403 itself and returns false when access is denied.
 */
const ensureKycAppAccess = async (req, res, idOrNumber) => {
  const role = String(req.user?.role || '').toUpperCase();
  if (role === 'SUPER_ADMIN' || role === 'SUPERADMIN') return true;

  const { rows } = await query(`
    SELECT 1
    FROM applications a
    LEFT JOIN physical_application_details pad ON pad.application_id = a.id
    LEFT JOIN products p ON p.id = a.product_id
    LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
    WHERE (a.id::text = $1 OR a.app_number = $1 OR a.application_number = $1)
      AND ${KYC_HDFC_BANK_SQL}
      AND ${KYC_ELIGIBLE_STAGE_SQL}
      AND (
        EXISTS (
          SELECT 1 FROM admin_bank_assignments aba
          WHERE (
            aba.admin_id = $2::uuid
            OR aba.admin_id IN (SELECT id FROM employees WHERE user_id = $2::uuid)
            OR aba.admin_id IN (SELECT user_id FROM employees WHERE id = $2::uuid)
          )
          AND (
            aba.bank_id = COALESCE(a.bank_id, p.bank_id)
            OR aba.bank_id = b.id
          )
        ) OR NOT EXISTS (
          SELECT 1 FROM admin_bank_assignments aba2
          WHERE aba2.admin_id = $2::uuid
             OR aba2.admin_id IN (SELECT id FROM employees WHERE user_id = $2::uuid)
             OR aba2.admin_id IN (SELECT user_id FROM employees WHERE id = $2::uuid)
        )
      )
    LIMIT 1
  `, [String(idOrNumber), req.user.id]);

  if (rows.length === 0) {
    res.status(403).json({
      success: false,
      message: 'Access Denied: KYC Operators can only access HDFC applications whose Final Card Approve is In Process with Current Stage Pending for Bio KYC or VKYC/SVKYC, and that are assigned to them.'
    });
    return false;
  }
  return true;
};

// Helper to format operator code
const getOperatorCode = (user) => {
  if (!user) return 'ADM-KYC-0000';
  return user.employee_code || user.admin_code || user.employee_id || user.code || `ADM-KYC-${String(user.id || '0000').slice(0, 6)}`;
};

// Helper to record operator audit log
const recordOperatorAudit = async (appId, user, actionType, changes, notes) => {
  try {
    const operatorCode = getOperatorCode(user);
    const opId = user.id || null;
    const opName = user.full_name || user.name || user.email || 'KYC Operator';
    const opRole = user.role || 'ADMIN';
    const opDesignation = user.designation || 'KYC_OPERATOR';

    await query(`
      INSERT INTO application_operator_history 
        (application_id, operator_id, operator_name, operator_role, operator_designation, operator_code, action_type, field_changes, notes, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
    `, [appId, opId, opName, opRole, opDesignation, operatorCode, actionType, JSON.stringify(changes || {}), notes || null]);

    await query(`
      UPDATE applications 
      SET last_operator_id = $1,
          last_operator_name = $2,
          last_operator_code = $3,
          last_operator_role = $4,
          last_operator_designation = $5,
          last_operated_at = NOW()
      WHERE id = $6
    `, [opId, opName, operatorCode, opRole, opDesignation, appId]).catch(() => {});
  } catch (err) {
    logger.error('Failed to record KYC operator audit log:', err.message);
  }
};

// Helper to check soft approval decline
const isSoftApprovalDeclined = (softApprovalStatus) => {
  const status = String(softApprovalStatus || '').trim().toLowerCase();
  return status === 'declined' || status === 'rejected';
};

/**
 * GET /api/v1/kyc-operator/applications
 * Retrieves applications eligible for KYC Operator queue based on bank-specific business rules.
 */
const getKycApplications = async (req, res) => {
  try {
    await ensureKycColumns();
    const page = parseInt(req.query.page || '1', 10);
    const limit = parseInt(req.query.limit || '20', 10);
    const offset = (page - 1) * limit;

    const { search, product_id, bank_id, kyc_status, vkyc_stage, bio_stage, digilocker_stage, start_date, end_date } = req.query;

    const userId = req.user.id;
    const userRole = String(req.user.role || '').toUpperCase();
    const isSuperAdmin = userRole === 'SUPER_ADMIN' || userRole === 'SUPERADMIN';

    let whereConditions = [
      `LOWER(TRIM(COALESCE(NULLIF(a.soft_approval_status, ''), NULLIF(pad.soft_approval_status, ''), ''))) NOT IN ('declined', 'rejected')`,
      // (old kyc_stage exclusion removed: the Final form CURRENT STAGE now decides KYC queue membership)
      `LOWER(TRIM(COALESCE(a.kyc_status, a.vkyc_status, 'pending'))) NOT IN ('verified', 'rejected', 'approved')`
    ];
    let queryParams = [];
    let paramIdx = 1;

    // 1. Bank/Product Assignment Security Filter
    if (!isSuperAdmin) {
      whereConditions.push(`(
        EXISTS (
          SELECT 1 FROM admin_bank_assignments aba 
          WHERE (
            aba.admin_id = $${paramIdx}::uuid
            OR aba.admin_id IN (SELECT id FROM employees WHERE user_id = $${paramIdx}::uuid)
            OR aba.admin_id IN (SELECT user_id FROM employees WHERE id = $${paramIdx}::uuid)
          )
          AND (
            aba.bank_id = COALESCE(a.bank_id, p.bank_id)
            OR aba.bank_id = b.id
          )
        ) OR NOT EXISTS (
          SELECT 1 FROM admin_bank_assignments aba2
          WHERE aba2.admin_id = $${paramIdx}::uuid
             OR aba2.admin_id IN (SELECT id FROM employees WHERE user_id = $${paramIdx}::uuid)
             OR aba2.admin_id IN (SELECT user_id FROM employees WHERE id = $${paramIdx}::uuid)
        )
      )`);
      queryParams.push(userId);
      paramIdx++;
    }

    // 2. KYC queue rule: HDFC applications only, FINAL CARD APPROVE = in process and
    //    CURRENT STAGE = Pending for Bio KYC / Pending for VKYC/SVKYC.
    whereConditions.push(KYC_HDFC_BANK_SQL);
    whereConditions.push(KYC_ELIGIBLE_STAGE_SQL);

    // 3. Optional Search Filter across App #, Bank App #, Customer Name, Mobile, PAN
    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      whereConditions.push(`(
        a.id::text ILIKE $${paramIdx} OR 
        a.app_number ILIKE $${paramIdx} OR
        a.application_number ILIKE $${paramIdx} OR 
        a.customer_name ILIKE $${paramIdx} OR 
        a.customer_mobile ILIKE $${paramIdx} OR
        a.pan_number ILIKE $${paramIdx} OR
        a.bank_application_number ILIKE $${paramIdx} OR
        pad.full_name ILIKE $${paramIdx} OR
        pad.mobile ILIKE $${paramIdx} OR
        pad.pan_number ILIKE $${paramIdx} OR
        pad.bank_application_number ILIKE $${paramIdx}
      )`);
      queryParams.push(term);
      paramIdx++;
    }

    if (product_id) {
      whereConditions.push(`(a.product_id = $${paramIdx} OR a.product_id::text = $${paramIdx}::text)`);
      queryParams.push(product_id);
      paramIdx++;
    }

    if (bank_id) {
      whereConditions.push(`(COALESCE(a.bank_id, p.bank_id) = $${paramIdx} OR COALESCE(a.bank_id, p.bank_id)::text = $${paramIdx}::text OR b.id = $${paramIdx} OR b.id::text = $${paramIdx}::text)`);
      queryParams.push(bank_id);
      paramIdx++;
    }

    if (vkyc_stage) {
      whereConditions.push(`LOWER(COALESCE(a.vkyc_stage, pad.vkyc_stage, 'vkyc pending')) ILIKE $${paramIdx}`);
      queryParams.push(`%${vkyc_stage.toLowerCase()}%`);
      paramIdx++;
    }

    if (bio_stage) {
      whereConditions.push(`LOWER(COALESCE(a.bio_stage, pad.bio_stage, 'bio pending')) ILIKE $${paramIdx}`);
      queryParams.push(`%${bio_stage.toLowerCase()}%`);
      paramIdx++;
    }

    if (digilocker_stage) {
      whereConditions.push(`LOWER(COALESCE(a.digilocker_stage, pad.digilocker_stage, 'digilocker 1 rupee credit/debit pending')) ILIKE $${paramIdx}`);
      queryParams.push(`%${digilocker_stage.toLowerCase()}%`);
      paramIdx++;
    }

    if (start_date) {
      whereConditions.push(`a.created_at >= $${paramIdx}`);
      queryParams.push(start_date);
      paramIdx++;
    }

    if (end_date) {
      whereConditions.push(`a.created_at <= $${paramIdx}`);
      queryParams.push(end_date);
      paramIdx++;
    }

    // KPI cards ignore the KYC status filter, and each card uses the same rule as its filter
    const statsWhereClause = whereConditions.join(' AND ');
    const statsParams = [...queryParams];
    if (kyc_status) {
      const statusGroups = { pending: ['pending', 'new', 'under_review'], verified: ['verified', 'approved'] };
      const wanted = String(kyc_status).toLowerCase();
      whereConditions.push(`LOWER(COALESCE(a.kyc_status, a.vkyc_status, 'pending')) = ANY($${paramIdx}::text[])`);
      queryParams.push(statusGroups[wanted] || [wanted]);
      paramIdx++;
    }

    const whereClause = whereConditions.join(' AND ');

    // 1. Get Summary Stats
    const statsQuery = `
      SELECT 
        COUNT(*)::int as total_kyc,
        COUNT(CASE WHEN LOWER(COALESCE(a.kyc_status, a.vkyc_status, 'pending')) IN ('pending', 'new', 'under_review') THEN 1 END)::int as pending_kyc,
        COUNT(CASE WHEN LOWER(COALESCE(a.kyc_status, a.vkyc_status, 'pending')) IN ('verified', 'approved') THEN 1 END)::int as verified_kyc,
        COUNT(CASE WHEN LOWER(COALESCE(a.kyc_status, a.vkyc_status, 'pending')) = 'rejected' THEN 1 END)::int as rejected_kyc
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
      WHERE ${statsWhereClause}
    `;
    const statsRes = await query(statsQuery, statsParams).catch(() => ({ rows: [{ total_kyc: 0, pending_kyc: 0, verified_kyc: 0, rejected_kyc: 0 }] }));
    const stats = statsRes.rows[0] || { total_kyc: 0, pending_kyc: 0, verified_kyc: 0, rejected_kyc: 0 };

    // 2. Count Total Filtered Applications
    const countQuery = `
      SELECT COUNT(*)::int as total
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
      WHERE ${whereClause}
    `;
    const countRes = await query(countQuery, queryParams);
    const total = countRes.rows[0]?.total || 0;

    // 3. Get Application Records
    const dataQuery = `
      SELECT 
        a.id,
        COALESCE(NULLIF(a.app_number, ''), NULLIF(a.application_number, '')) as application_number,
        COALESCE(NULLIF(a.app_number, ''), NULLIF(a.application_number, '')) as app_number,
        COALESCE(NULLIF(a.customer_name, ''), pad.full_name, 'Customer') as customer_name,
        COALESCE(NULLIF(a.customer_mobile, ''), pad.mobile, 'N/A') as customer_mobile,
        COALESCE(NULLIF(a.pan_number, ''), NULLIF(pad.pan_number, ''), 'N/A') as pan_number,
        COALESCE(NULLIF(a.bank_application_number, ''), NULLIF(pad.bank_application_number, ''), 'N/A') as bank_application_number,
        ${KYC_LINK_VALUE_SQL} as vkyc_link,
        ${KYC_LINK_VALUE_SQL} as vkyc_url,
        COALESCE(NULLIF(TRIM(to_jsonb(a)->>'vkyc_executive_code'), ''), '') as vkyc_executive_code,
        COALESCE(NULLIF(a.user_remark, ''), NULLIF(pad.user_remark, ''), NULLIF(a.notes, ''), '') as user_remark,
        COALESCE(NULLIF(a.kyc_remarks, ''), NULLIF(pad.kyc_remarks, ''), '') as kyc_remarks,
        COALESCE(NULLIF(a.kyc_stage, ''), NULLIF(pad.kyc_stage, ''), 'Vkyc pending') as kyc_stage,
        COALESCE(NULLIF(a.vkyc_stage, ''), NULLIF(pad.vkyc_stage, ''), 'Vkyc pending') as vkyc_stage,
        COALESCE(NULLIF(a.bio_stage, ''), NULLIF(pad.bio_stage, ''), 'Bio pending') as bio_stage,
        COALESCE(NULLIF(a.digilocker_stage, ''), NULLIF(pad.digilocker_stage, ''), 'Digilocker 1 Rupee Credit/Debit Pending') as digilocker_stage,
        a.product_id,
        COALESCE(p.name, 'Product') as product_name,
        COALESCE(a.bank_id, p.bank_id) as bank_id,
        COALESCE(b.name, 'Bank') as bank_name,
        COALESCE(e.employee_id, u.employee_id, e.full_name, 'Direct') as referred_by,
        a.status as application_status,
        COALESCE(NULLIF(a.soft_approval_status, ''), NULLIF(pad.soft_approval_status, ''), 'PENDING') as soft_approval_status,
        COALESCE(NULLIF(a.ipa_stage, ''), NULLIF(pad.ipa_stage, ''), 'PENDING') as ipa_stage,
        COALESCE(a.kyc_status, a.vkyc_status, 'PENDING') as kyc_status,
        COALESCE(NULLIF(to_jsonb(a)->>'last_operator_name', ''), NULLIF(to_jsonb(a)->>'last_operator_code', ''), 'Not Assigned') as currently_working_by,
        (to_jsonb(a)->>'last_operator_code') as admin_code,
        NULLIF(to_jsonb(a)->>'last_operated_at', '')::timestamptz as last_operated_at,
        a.created_at,
        a.updated_at
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
      LEFT JOIN users u ON u.id = a.partner_id
      LEFT JOIN employees e ON e.user_id = u.id
      WHERE ${whereClause}
      ORDER BY a.created_at DESC
      LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
    `;
    const finalParams = [...queryParams, limit, offset];
    const appsRes = await query(dataQuery, finalParams);

    return res.json({
      success: true,
      stats,
      data: appsRes.rows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });

  } catch (err) {
    logger.error('Error fetching KYC Operator applications:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch KYC applications', error: err.message });
  }
};

/**
 * GET /api/v1/kyc-operator/applications/:id
 * Fetches details of a specific application including operator audit history.
 */
const getKycApplicationById = async (req, res) => {
  try {
    await ensureKycColumns();
    const { id } = req.params;
    if (!(await ensureKycAppAccess(req, res, id))) return;

    const appRes = await query(`
      SELECT 
        a.*,
        COALESCE(NULLIF(a.app_number, ''), NULLIF(a.application_number, '')) as application_number,
        COALESCE(NULLIF(a.app_number, ''), NULLIF(a.application_number, '')) as app_number,
        COALESCE(NULLIF(a.customer_name, ''), pad.full_name, 'Customer') as customer_name,
        COALESCE(NULLIF(a.customer_mobile, ''), pad.mobile, 'N/A') as customer_mobile,
        COALESCE(NULLIF(a.pan_number, ''), NULLIF(pad.pan_number, ''), 'N/A') as pan_number,
        COALESCE(NULLIF(a.bank_application_number, ''), NULLIF(pad.bank_application_number, ''), 'N/A') as bank_application_number,
        ${KYC_LINK_VALUE_SQL} as vkyc_link,
        ${KYC_LINK_VALUE_SQL} as vkyc_url,
        COALESCE(NULLIF(TRIM(to_jsonb(a)->>'vkyc_executive_code'), ''), '') as vkyc_executive_code,
        COALESCE(NULLIF(a.user_remark, ''), NULLIF(pad.user_remark, ''), NULLIF(a.notes, ''), '') as user_remark,
        COALESCE(NULLIF(a.kyc_remarks, ''), NULLIF(pad.kyc_remarks, ''), '') as kyc_remarks,
        COALESCE(NULLIF(a.kyc_stage, ''), NULLIF(pad.kyc_stage, ''), 'Vkyc pending') as kyc_stage,
        COALESCE(NULLIF(a.vkyc_stage, ''), NULLIF(pad.vkyc_stage, ''), 'Vkyc pending') as vkyc_stage,
        COALESCE(NULLIF(a.bio_stage, ''), NULLIF(pad.bio_stage, ''), 'Bio pending') as bio_stage,
        COALESCE(NULLIF(a.digilocker_stage, ''), NULLIF(pad.digilocker_stage, ''), 'Digilocker 1 Rupee Credit/Debit Pending') as digilocker_stage,
        COALESCE(NULLIF(a.soft_approval_status, ''), NULLIF(pad.soft_approval_status, ''), 'PENDING') as soft_approval_status,
        COALESCE(NULLIF(a.ipa_stage, ''), NULLIF(pad.ipa_stage, ''), 'PENDING') as ipa_stage,
        COALESCE(a.kyc_status, a.vkyc_status, 'PENDING') as kyc_status,
        COALESCE(NULLIF(to_jsonb(a)->>'last_operator_name', ''), NULLIF(to_jsonb(a)->>'last_operator_code', ''), 'Not Assigned') as currently_working_by,
        (to_jsonb(a)->>'last_operator_code') as admin_code,
        p.name as product_name,
        b.name as bank_name,
        COALESCE(e.employee_id, u.employee_id, e.full_name, 'Direct') as referred_by,
        ${hdfcDumpSelectSql('a', 'COALESCE(a.bank_id, p.bank_id)', 'b.name')}
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
      LEFT JOIN users u ON u.id = a.partner_id
      LEFT JOIN employees e ON e.user_id = u.id
      WHERE a.id::text = $1 OR a.app_number = $1 OR a.application_number = $1
    `, [id]);

    if (appRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    const application = appRes.rows[0];

    // STRICT CHECK: Deny access if soft approval is declined or rejected
    if (isSoftApprovalDeclined(application.soft_approval_status)) {
      return res.status(403).json({
        success: false,
        message: 'Access Denied: This application has been DECLINED at the Soft Approval stage and cannot be accessed by KYC Operator.'
      });
    }

    // Fetch associated application documents
    const docRes = await query(`
      SELECT * FROM application_documents 
      WHERE application_id = $1 OR application_id::text = $1
      ORDER BY uploaded_at DESC
    `, [application.id]).catch(() => ({ rows: [] }));

    // Fetch immutable operator audit trail
    const auditRes = await query(`
      SELECT * FROM application_operator_history
      WHERE application_id::text = $1::text
      ORDER BY created_at DESC
    `, [application.id]).catch(() => ({ rows: [] }));

    return res.json({
      success: true,
      data: {
        ...application,
        documents: docRes.rows,
        operator_history: auditRes.rows
      }
    });

  } catch (err) {
    logger.error('Error fetching KYC application by ID:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch application details' });
  }
};

/**
 * GET /api/v1/kyc-operator/applications/:id/documents
 * Fetches KYC documents for an application. Enforces non-declined soft approval rule.
 */
const getKycApplicationDocuments = async (req, res) => {
  try {
    const { id } = req.params;
    if (!(await ensureKycAppAccess(req, res, id))) return;

    const appRes = await query(`
      SELECT a.id, COALESCE(NULLIF(a.soft_approval_status, ''), NULLIF(pad.soft_approval_status, ''), 'PENDING') as soft_approval_status
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      WHERE a.id::text = $1 OR a.app_number = $1 OR a.application_number = $1
    `, [id]);

    if (appRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    if (isSoftApprovalDeclined(appRes.rows[0].soft_approval_status)) {
      return res.status(403).json({
        success: false,
        message: 'Access Denied: Soft approval is declined.'
      });
    }

    const appId = appRes.rows[0].id;
    const docRes = await query(`
      SELECT * FROM application_documents 
      WHERE application_id = $1 OR application_id::text = $1
      ORDER BY uploaded_at DESC
    `, [appId]);

    return res.json({
      success: true,
      data: docRes.rows
    });

  } catch (err) {
    logger.error('Error fetching KYC application documents:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch documents' });
  }
};

/**
 * POST /api/v1/kyc-operator/applications/:id/verify
 * Approves / Verifies KYC for an application and records immutable audit log.
 */
const verifyKycApplication = async (req, res) => {
  try {
    await ensureKycColumns();
    const { id } = req.params;
    if (!(await ensureKycAppAccess(req, res, id))) return;
    const { remarks } = req.body;

    const appRes = await query(`
      SELECT a.id, a.kyc_status, COALESCE(NULLIF(a.soft_approval_status, ''), NULLIF(pad.soft_approval_status, ''), 'PENDING') as soft_approval_status
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      WHERE a.id::text = $1 OR a.app_number = $1 OR a.application_number = $1
    `, [id]);

    if (appRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    if (isSoftApprovalDeclined(appRes.rows[0].soft_approval_status)) {
      return res.status(403).json({ success: false, message: 'Access Denied: Soft approval is declined.' });
    }

    const appId = appRes.rows[0].id;
    const prevStatus = appRes.rows[0].kyc_status || 'PENDING';
    const noteText = remarks || 'KYC Verified successfully by KYC Operator';

    await query(`
      UPDATE applications 
      SET kyc_status = 'VERIFIED',
          vkyc_status = 'APPROVED',
          kyc_remarks = $1,
          updated_at = NOW()
      WHERE id = $2
    `, [noteText, appId]);

    // Record immutable audit history
    await recordOperatorAudit(appId, req.user, 'KYC_VERIFIED', {
      previous_kyc_status: prevStatus,
      new_kyc_status: 'VERIFIED'
    }, noteText);

    // Also update all pending documents to VERIFIED
    await query(`
      UPDATE application_documents 
      SET status = 'VERIFIED' 
      WHERE application_id = $1 AND (status IS NULL OR status = 'PENDING')
    `, [appId]).catch(() => {});

    return res.json({
      success: true,
      message: 'KYC status updated to VERIFIED successfully.'
    });

  } catch (err) {
    logger.error('Error verifying KYC application:', err);
    return res.status(500).json({ success: false, message: 'Failed to verify KYC application' });
  }
};

/**
 * POST /api/v1/kyc-operator/applications/:id/reject
 * Rejects KYC for an application and records immutable audit log.
 */
const rejectKycApplication = async (req, res) => {
  try {
    await ensureKycColumns();
    const { id } = req.params;
    if (!(await ensureKycAppAccess(req, res, id))) return;
    const { remarks } = req.body;

    if (!remarks || !remarks.trim()) {
      return res.status(400).json({ success: false, message: 'Rejection reason / remarks are required' });
    }

    const appRes = await query(`
      SELECT a.id, a.kyc_status, COALESCE(NULLIF(a.soft_approval_status, ''), NULLIF(pad.soft_approval_status, ''), 'PENDING') as soft_approval_status
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      WHERE a.id::text = $1 OR a.app_number = $1 OR a.application_number = $1
    `, [id]);

    if (appRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    if (isSoftApprovalDeclined(appRes.rows[0].soft_approval_status)) {
      return res.status(403).json({ success: false, message: 'Access Denied: Soft approval is declined.' });
    }

    const appId = appRes.rows[0].id;
    const prevStatus = appRes.rows[0].kyc_status || 'PENDING';

    await query(`
      UPDATE applications 
      SET kyc_status = 'REJECTED',
          vkyc_status = 'FAILED',
          kyc_remarks = $1,
          updated_at = NOW()
      WHERE id = $2
    `, [remarks, appId]);

    // Record immutable audit history
    await recordOperatorAudit(appId, req.user, 'KYC_REJECTED', {
      previous_kyc_status: prevStatus,
      new_kyc_status: 'REJECTED'
    }, remarks);

    return res.json({
      success: true,
      message: 'KYC status updated to REJECTED successfully.'
    });

  } catch (err) {
    logger.error('Error rejecting KYC application:', err);
    return res.status(500).json({ success: false, message: 'Failed to reject KYC application' });
  }
};

/**
 * POST /api/v1/kyc-operator/applications/:id/request-information
 * Marks KYC as PENDING_MORE_INFO requesting additional details/documents.
 */
const requestInfoKycApplication = async (req, res) => {
  try {
    await ensureKycColumns();
    const { id } = req.params;
    if (!(await ensureKycAppAccess(req, res, id))) return;
    const { remarks } = req.body;

    if (!remarks || !remarks.trim()) {
      return res.status(400).json({ success: false, message: 'Specific details/remarks are required' });
    }

    const appRes = await query(`
      SELECT a.id, a.kyc_status, COALESCE(NULLIF(a.soft_approval_status, ''), NULLIF(pad.soft_approval_status, ''), 'PENDING') as soft_approval_status
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      WHERE a.id::text = $1 OR a.app_number = $1 OR a.application_number = $1
    `, [id]);

    if (appRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    if (isSoftApprovalDeclined(appRes.rows[0].soft_approval_status)) {
      return res.status(403).json({ success: false, message: 'Access Denied: Soft approval is declined.' });
    }

    const appId = appRes.rows[0].id;
    const prevStatus = appRes.rows[0].kyc_status || 'PENDING';

    await query(`
      UPDATE applications 
      SET kyc_status = 'PENDING_MORE_INFO',
          kyc_remarks = $1,
          updated_at = NOW()
      WHERE id = $2
    `, [remarks, appId]);

    // Record immutable audit history
    await recordOperatorAudit(appId, req.user, 'KYC_REQUESTED_INFO', {
      previous_kyc_status: prevStatus,
      new_kyc_status: 'PENDING_MORE_INFO'
    }, remarks);

    return res.json({
      success: true,
      message: 'KYC status set to PENDING_MORE_INFO.'
    });

  } catch (err) {
    logger.error('Error requesting info for KYC application:', err);
    return res.status(500).json({ success: false, message: 'Failed to update KYC application' });
  }
};

/**
 * POST /api/v1/kyc-operator/applications/:id/update-stage
 * Updates application KYC stages (VKYC, Bio, Digilocker), remarks, VKYC link, bank app #, and records audit trail.
 */
const updateKycStageAndDetails = async (req, res) => {
  try {
    await ensureKycColumns();
    const { id } = req.params;
    if (!(await ensureKycAppAccess(req, res, id))) return;
    const { 
      kyc_stage, 
      vkyc_stage, 
      bio_stage, 
      digilocker_stage, 
      bank_application_number, 
      vkyc_link, 
      vkyc_executive_code,
      user_remark, 
      kyc_remarks, 
      pan_number, 
      kyc_status 
    } = req.body;

    const appRes = await query(`
      SELECT 
        a.id, 
        a.kyc_stage, 
        a.vkyc_stage, 
        a.bio_stage, 
        a.digilocker_stage,
        a.kyc_remarks,
        a.user_remark,
        COALESCE(NULLIF(a.soft_approval_status, ''), NULLIF(pad.soft_approval_status, ''), 'PENDING') as soft_approval_status
      FROM applications a
      LEFT JOIN physical_application_details pad ON pad.application_id = a.id
      WHERE a.id::text = $1 OR a.app_number = $1 OR a.application_number = $1
    `, [id]);

    if (appRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Application not found' });
    }

    if (isSoftApprovalDeclined(appRes.rows[0].soft_approval_status)) {
      return res.status(403).json({ success: false, message: 'Access Denied: Soft approval is declined.' });
    }

    const currentApp = appRes.rows[0];
    const appId = currentApp.id;

    let updates = [];
    let params = [];
    let pIdx = 1;
    let fieldChanges = {};

    if (kyc_stage !== undefined) {
      updates.push(`kyc_stage = $${pIdx}`);
      params.push(kyc_stage);
      pIdx++;
      fieldChanges.kyc_stage = { from: currentApp.kyc_stage, to: kyc_stage };

      // Also sync vkyc_stage for legacy compatibility if vkyc_stage isn't set separately
      if (vkyc_stage === undefined) {
        updates.push(`vkyc_stage = $${pIdx}`);
        params.push(kyc_stage);
        pIdx++;
      }

      const stageLower = String(kyc_stage).toLowerCase();
      if (stageLower.includes('approved') || stageLower.includes('complete') || stageLower.includes('success') || stageLower.includes('done')) {
        updates.push(`vkyc_status = 'APPROVED'`);
        updates.push(`kyc_status = 'VERIFIED'`);
      } else if (stageLower.includes('failed') || stageLower.includes('expired') || stageLower.includes('decline') || stageLower.includes('error')) {
        updates.push(`vkyc_status = 'FAILED'`);
        updates.push(`kyc_status = 'REJECTED'`);
      }
    }

    if (vkyc_stage !== undefined) {
      updates.push(`vkyc_stage = $${pIdx}`);
      params.push(vkyc_stage);
      pIdx++;
      fieldChanges.vkyc_stage = { from: currentApp.vkyc_stage, to: vkyc_stage };

      const stageLower = String(vkyc_stage).toLowerCase();
      if (stageLower.includes('approved') || stageLower.includes('complete') || stageLower.includes('success') || stageLower.includes('done')) {
        updates.push(`vkyc_status = 'APPROVED'`);
        updates.push(`kyc_status = 'VERIFIED'`);
      } else if (stageLower.includes('failed') || stageLower.includes('expired')) {
        updates.push(`vkyc_status = 'FAILED'`);
        updates.push(`kyc_status = 'REJECTED'`);
      }
    }

    if (bio_stage !== undefined) {
      updates.push(`bio_stage = $${pIdx}`);
      params.push(bio_stage);
      pIdx++;
      fieldChanges.bio_stage = { from: currentApp.bio_stage, to: bio_stage };

      const bioLower = String(bio_stage).toLowerCase();
      if (bioLower.includes('done')) {
        updates.push(`kyc_status = 'VERIFIED'`);
      } else if (bioLower.includes('failed')) {
        updates.push(`kyc_status = 'REJECTED'`);
      }
    }

    if (digilocker_stage !== undefined) {
      updates.push(`digilocker_stage = $${pIdx}`);
      params.push(digilocker_stage);
      pIdx++;
      fieldChanges.digilocker_stage = { from: currentApp.digilocker_stage, to: digilocker_stage };
    }

    if (bank_application_number !== undefined) {
      updates.push(`bank_application_number = $${pIdx}`);
      params.push(bank_application_number);
      pIdx++;
      fieldChanges.bank_application_number = bank_application_number;
    }

    if (vkyc_link !== undefined && String(vkyc_link).trim() !== '' && !isValidKycLink(vkyc_link)) {
      return res.status(400).json({ success: false, message: 'VKYC link must be a valid URL starting with http:// or https://' });
    }

    if (vkyc_executive_code !== undefined) {
      const execCode = normalizeVkycExecutiveCode(vkyc_executive_code);
      if (!isValidVkycExecutiveCode(execCode)) {
        return res.status(400).json({ success: false, message: 'VKYC Executive Code may contain only letters, numbers, - and _ (max 30 characters).' });
      }
      updates.push(`vkyc_executive_code = $${pIdx}`);
      params.push(execCode || null);
      pIdx++;
      fieldChanges.vkyc_executive_code = execCode || null;
    }

    if (vkyc_link !== undefined) {
      updates.push(`vkyc_link = $${pIdx}::text`, `vkyc_url = $${pIdx}::text`);
      params.push(vkyc_link);
      pIdx++;
      fieldChanges.vkyc_link = vkyc_link;
    }

    if (user_remark !== undefined) {
      updates.push(`user_remark = $${pIdx}`);
      params.push(user_remark);
      pIdx++;
      fieldChanges.user_remark = user_remark;
    }

    if (kyc_remarks !== undefined) {
      updates.push(`kyc_remarks = $${pIdx}`);
      params.push(kyc_remarks);
      pIdx++;
      fieldChanges.kyc_remarks = kyc_remarks;
    }

    if (pan_number !== undefined) {
      updates.push(`pan_number = $${pIdx}`);
      params.push(pan_number);
      pIdx++;
      fieldChanges.pan_number = pan_number;
    }

    if (kyc_status !== undefined) {
      updates.push(`kyc_status = $${pIdx}`);
      params.push(kyc_status);
      pIdx++;
      fieldChanges.kyc_status = kyc_status;
    }

    if (updates.length > 0) {
      updates.push(`updated_at = NOW()`);
      params.push(appId);
      await query(`UPDATE applications SET ${updates.join(', ')} WHERE id = $${pIdx}`, params);
      if (vkyc_link !== undefined) {
        await query(`UPDATE physical_application_details SET vkyc_url = $1, updated_at = NOW() WHERE application_id = $2`, [vkyc_link, appId]);
      }

      // Record immutable audit history for this update
      let actionName = 'KYC_DETAILS_UPDATED';
      if (vkyc_stage !== undefined) actionName = 'VKYC_STAGE_UPDATED';
      if (bio_stage !== undefined) actionName = 'BIO_STAGE_UPDATED';
      if (digilocker_stage !== undefined) actionName = 'DIGILOCKER_STAGE_UPDATED';

      await recordOperatorAudit(appId, req.user, actionName, fieldChanges, kyc_remarks || user_remark || 'KYC stage updated.');
    }

    return res.json({
      success: true,
      message: 'KYC Stage & Application Details updated successfully!'
    });
  } catch (err) {
    logger.error('Error updating KYC stage:', err);
    return res.status(500).json({ success: false, message: 'Failed to update KYC stage details' });
  }
};

module.exports = {
  getKycApplications,
  getKycApplicationById,
  getKycApplicationDocuments,
  verifyKycApplication,
  rejectKycApplication,
  requestInfoKycApplication,
  updateKycStageAndDetails
};
