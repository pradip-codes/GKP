const express = require('express');
const router = express.Router();
const { query } = require('../../config/database');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware');
const roleCheck = require('../../middleware/authorization/role.middleware');
const { denyAdministrativeOperatorWrites } = require('../../middleware/authentication/auth.middleware');
const bcrypt = require('bcryptjs');
const { sendEmployeeInvitationEmail, sendCandidateAssignedToHrEmail, sendCandidateSelectedEmail, sendCandidateRejectionEmail } = require('../../services/email/email.service');
const { sendSms, sendEmployeeInviteSms } = require('../../services/sms/sms.service');
const logger = require('../../config/logger');
const { ensureSalaryCtcColumns, saveSalaryStructure, saveSalaryCopies } = require('../../utils/helpers/salaryProfile');
const { getSignedDownloadUrl } = require('../../services/aws/s3.service');
const { resolveActiveHr, isUuid } = require('../../services/hrDirectory.service');
const { reassignCandidateAssessmentRound } = require('../public/candidate-assessment.service');
const { normalizeBranchOffice } = require('../../constants/branches');

// HR Endpoints protected by auth and role (HR, ADMIN, SUPER_ADMIN)
router.use(jwtAuth);
router.use(roleCheck('HR', 'ADMIN', 'SUPER_ADMIN'));

// Helper: Generate unique Employee ID using sequence or fallback
async function generateEmployeeId() {
  try {
    const { rows } = await query(`SELECT nextval('candidate_reference_seq') AS seq`);
    if (rows[0]?.seq) {
      return `CAND${rows[0].seq}`;
    }
  } catch (err) {
    console.warn("Sequence candidate_reference_seq query error, using fallback ID:", err.message);
  }
  let isUnique = false;
  let employeeId = '';
  while (!isUnique) {
    const num = Math.floor(10000 + Math.random() * 90000);
    employeeId = `CAND${num}`;
    const { rows: check } = await query(`SELECT id FROM users WHERE employee_id = $1`, [employeeId]);
    if (check.length === 0) isUnique = true;
  }
  return employeeId;
}

// Helper: Generate presigned download URL for private S3 resume objects
async function getCandidateSignedResumeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let key = rawUrl;
  if (rawUrl.includes('.amazonaws.com/')) {
    key = rawUrl.split('.amazonaws.com/')[1];
  } else if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return rawUrl;
  }
  
  key = key.split('?')[0];

  try {
    const signedUrl = await getSignedDownloadUrl(key, 7200); // 2 hours validity
    return signedUrl;
  } catch (err) {
    logger.warn(`Failed to generate presigned S3 download URL for key ${key}: ${err.message}`);
    return rawUrl;
  }
}

// Helper: Ensure assigned_hr_id and selection columns exist
// Schema is permanently provisioned via database migrations (migrate_runtime_ddl_cleanup.js).
// Runtime DDL eliminated to prevent AccessExclusiveLock contention and connection pool exhaustion.
async function ensureHRColumnsExist() {
  return;
}

// Fetch a candidate only when the requesting HR is allowed to see them.
// HR users are scoped to their assigned/branch candidates; ADMIN and
// SUPER_ADMIN can access any candidate.
async function getHrScopedCandidate(req, candidateId) {
  const { rows } = await query(
    `SELECT id, full_name, reference_code, target_role, interview_status,
            assigned_hr_id, assigned_hr_name, hr_name, branch_office
     FROM employee_candidates
     WHERE id = $1`,
    [candidateId]
  );
  const cand = rows[0];
  if (!cand) return null;

  const userRole = String(req.user?.role || '').toUpperCase();
  if (userRole !== 'HR') return cand;

  const userId = req.user?.id;
  const userName = String(req.user?.full_name || req.user?.fullName || '').trim().toLowerCase();
  const assignedToHr =
    (cand.assigned_hr_id && String(cand.assigned_hr_id) === String(userId)) ||
    (!cand.assigned_hr_id && userName &&
      [cand.assigned_hr_name, cand.hr_name].some(name => String(name || '').trim().toLowerCase() === userName));
  if (!assignedToHr) return null;

  const hrBranch = normalizeBranchOffice(req.user?.branch_office);
  if (hrBranch && cand.branch_office && String(cand.branch_office).trim().toUpperCase() !== hrBranch) {
    return null;
  }

  return cand;
}

// GET /api/v1/hr/candidates — List candidate applications with search and filters
router.get('/candidates', async (req, res, next) => {
  try {
    await ensureHRColumnsExist();
    const { status, search, hr_id, include_closed, limit = 50, offset = 0 } = req.query;

    const userRole = (req.user?.role || '').toUpperCase();
    const userId = req.user?.id;
    const userName = req.user?.full_name || req.user?.fullName || '';
    const filterHrId = userRole !== 'HR' && isUuid(hr_id) ? String(hr_id).trim() : null;
    const hideClosed = String(include_closed || '').toLowerCase() === 'false';

    let queryStr = `SELECT ec.*,
      tech_attempt.correct_answers AS tech_correct_answers,
      tech_attempt.total_questions AS tech_total_questions,
      tech_attempt.score_percentage AS tech_score_percentage,
      tech_attempt.passing_score AS tech_passing_score,
      tech_attempt.submitted_at AS tech_submitted_at,
      tech_attempt.round_number AS tech_round_number,
      tech_attempt.tech_assessment_status,
      hr_attempt.correct_answers AS hr_correct_answers,
      hr_attempt.total_questions AS hr_total_questions,
      hr_attempt.score_percentage AS hr_score_percentage,
      hr_attempt.passing_score AS hr_passing_score,
      hr_attempt.submitted_at AS hr_submitted_at,
      hr_attempt.round_number AS hr_round_number,
      hr_attempt.hr_assessment_status
      FROM employee_candidates ec
      LEFT JOIN LATERAL (
        SELECT a.status AS tech_assessment_status, a.round_number, att.correct_answers, att.total_questions, att.score_percentage, att.passing_score, att.submitted_at
        FROM candidate_assessment_assignments a
        JOIN candidate_assessment_attempts att ON att.assignment_id = a.id
        WHERE a.candidate_id = ec.id AND a.assessment_type = 'TECHNICAL'
        ORDER BY a.round_number DESC, att.attempt_number DESC
        LIMIT 1
      ) tech_attempt ON TRUE
      LEFT JOIN LATERAL (
        SELECT a.status AS hr_assessment_status, a.round_number, att.correct_answers, att.total_questions, att.score_percentage, att.passing_score, att.submitted_at
        FROM candidate_assessment_assignments a
        JOIN candidate_assessment_attempts att ON att.assignment_id = a.id
        WHERE a.candidate_id = ec.id AND a.assessment_type = 'HR_ROUND'
        ORDER BY a.round_number DESC, att.attempt_number DESC
        LIMIT 1
      ) hr_attempt ON TRUE
      WHERE 1=1`;
    const params = [];

    // HR users see ONLY candidates assigned specifically to them (within their branch if assigned)
    if (userRole === 'HR') {
      const hrBranch = normalizeBranchOffice(req.user?.branch_office);
      params.push(userId, userName);
      queryStr += ` AND (assigned_hr_id = $1 OR (assigned_hr_id IS NULL AND NULLIF(TRIM($2::text), '') IS NOT NULL AND (LOWER(TRIM(assigned_hr_name)) = LOWER(TRIM($2::text)) OR LOWER(TRIM(hr_name)) = LOWER(TRIM($2::text)))))`;
      if (hrBranch) {
        params.push(hrBranch);
        queryStr += ` AND (branch_office IS NULL OR UPPER(TRIM(branch_office)) = $${params.length})`;
      }
    }

    if (filterHrId) {
      params.push(filterHrId);
      queryStr += ` AND assigned_hr_id = $${params.length}`;
    }

    if (hideClosed) {
      queryStr += ` AND interview_status::text NOT IN ('REJECTED', 'SUSPENDED', 'EMPLOYEE_CREATED')`;
    }

    if (status) {
      params.push(status);
      queryStr += ` AND interview_status = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      queryStr += ` AND (full_name ILIKE $${params.length} OR mobile_number ILIKE $${params.length} OR email_id ILIKE $${params.length} OR reference_code ILIKE $${params.length})`;
    }

    queryStr += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(parseInt(limit), parseInt(offset));

    let rows;
    try {
      const res = await query(queryStr, params);
      rows = res.rows;
    } catch (joinErr) {
      // If the assessment join fails (e.g., assessment tables not yet migrated),
      // fall back to the plain candidate list so the pipeline never 500s.
      logger.warn('[HR candidates] assessment join failed, using fallback query:', joinErr.message);
      const fallbackParams = [...params];
      let fb = `SELECT * FROM employee_candidates WHERE 1=1`;
      // Rebuild the same filters without the lateral join.
      const fbParams = [];
      if (userRole === 'HR') {
        const hrBranch = normalizeBranchOffice(req.user?.branch_office);
        fbParams.push(userId, userName);
        fb += ` AND (assigned_hr_id = $1 OR (assigned_hr_id IS NULL AND NULLIF(TRIM($2::text), '') IS NOT NULL AND (LOWER(TRIM(assigned_hr_name)) = LOWER(TRIM($2::text)) OR LOWER(TRIM(hr_name)) = LOWER(TRIM($2::text)))))`;
        if (hrBranch) {
          fbParams.push(hrBranch);
          fb += ` AND (branch_office IS NULL OR UPPER(TRIM(branch_office)) = $${fbParams.length})`;
        }
      }
      if (filterHrId) { fbParams.push(filterHrId); fb += ` AND assigned_hr_id = $${fbParams.length}`; }
      if (hideClosed) { fb += ` AND interview_status::text NOT IN ('REJECTED', 'SUSPENDED', 'EMPLOYEE_CREATED')`; }
      if (status) { fbParams.push(status); fb += ` AND interview_status = $${fbParams.length}`; }
      if (search) { fbParams.push(`%${search}%`); fb += ` AND (full_name ILIKE $${fbParams.length} OR mobile_number ILIKE $${fbParams.length} OR email_id ILIKE $${fbParams.length} OR reference_code ILIKE $${fbParams.length})`; }
      fb += ` ORDER BY created_at DESC LIMIT $${fbParams.length + 1} OFFSET $${fbParams.length + 2}`;
      fbParams.push(parseInt(limit), parseInt(offset));
      const fbRes = await query(fb, fbParams);
      rows = fbRes.rows;
    }

    // Count query
    let countStr = `SELECT COUNT(*) FROM employee_candidates WHERE 1=1`;
    const countParams = [];
    if (userRole === 'HR') {
      const hrBranch = normalizeBranchOffice(req.user?.branch_office);
      countParams.push(userId, userName);
      countStr += ` AND (assigned_hr_id = $1 OR (assigned_hr_id IS NULL AND NULLIF(TRIM($2::text), '') IS NOT NULL AND (LOWER(TRIM(assigned_hr_name)) = LOWER(TRIM($2::text)) OR LOWER(TRIM(hr_name)) = LOWER(TRIM($2::text)))))`;
      if (hrBranch) {
        countParams.push(hrBranch);
        countStr += ` AND (branch_office IS NULL OR UPPER(TRIM(branch_office)) = $${countParams.length})`;
      }
    }
    if (filterHrId) {
      countParams.push(filterHrId);
      countStr += ` AND assigned_hr_id = $${countParams.length}`;
    }
    if (hideClosed) {
      countStr += ` AND interview_status::text NOT IN ('REJECTED', 'SUSPENDED', 'EMPLOYEE_CREATED')`;
    }
    if (status) {
      countParams.push(status);
      countStr += ` AND interview_status = $${countParams.length}`;
    }
    if (search) {
      countParams.push(`%${search}%`);
      countStr += ` AND (full_name ILIKE $${countParams.length} OR mobile_number ILIKE $${countParams.length} OR email_id ILIKE $${countParams.length} OR reference_code ILIKE $${countParams.length})`;
    }

    const countRes = await query(countStr, countParams);

    const formattedRows = await Promise.all(
      rows.map(async (cand) => {
        let signedResumeUrl = cand.resume_url;
        if (cand.resume_url) {
          signedResumeUrl = await getCandidateSignedResumeUrl(cand.resume_url);
        }
        return {
          ...cand,
          resume_url: signedResumeUrl
        };
      })
    );

    res.json({
      success: true,
      data: formattedRows,
      total: parseInt(countRes.rows[0]?.count || 0)
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/hr/candidates/transfer - ADMIN / SUPER_ADMIN: move candidates to another (active) HR.
// Use when an HR leaves / is replaced / is deactivated. Scope (first match wins):
//   candidate_ids[]  -> exactly these candidates
//   from_hr_id       -> every candidate currently assigned to that HR account
//   orphaned_only    -> candidates whose assigned HR is deleted or no longer an active HR
// Closed candidates (REJECTED / SUSPENDED / EMPLOYEE_CREATED) are skipped unless include_closed = true.
// dry_run = true only returns how many candidates would move.
router.post('/candidates/transfer', async (req, res, next) => {
  try {
    const role = (req.user?.role || '').toUpperCase();
    if (!['ADMIN', 'SUPER_ADMIN'].includes(role)) {
      return res.status(403).json({ success: false, message: 'Only Admin / Super Admin can transfer candidates between HRs' });
    }
    const { from_hr_id, to_hr_id, candidate_ids, orphaned_only, include_closed, dry_run } = req.body || {};

    const toHr = await resolveActiveHr({ hrId: to_hr_id });
    if (!toHr) return res.status(400).json({ success: false, message: 'to_hr_id must be an active HR account' });

    const params = [toHr.id, toHr.full_name];
    let scope;
    if (Array.isArray(candidate_ids) && candidate_ids.length) {
      if (candidate_ids.length > 500 || !candidate_ids.every(isUuid)) {
        return res.status(400).json({ success: false, message: 'candidate_ids must be up to 500 valid ids' });
      }
      if (isUuid(from_hr_id) && from_hr_id.trim().toLowerCase() === String(toHr.id).toLowerCase()) {
        return res.status(400).json({ success: false, message: 'from_hr_id and to_hr_id are the same' });
      }
      params.push(candidate_ids.map((id) => id.trim()));
      scope = `ec.id = ANY($${params.length}::uuid[])`;
      if (isUuid(from_hr_id)) {
        params.push(from_hr_id.trim());
        scope += ` AND ec.assigned_hr_id = $${params.length}`;
      }
    } else if (isUuid(from_hr_id)) {
      const cleanFromHrId = from_hr_id.trim();
      if (cleanFromHrId.toLowerCase() === String(toHr.id).toLowerCase()) {
        return res.status(400).json({ success: false, message: 'from_hr_id and to_hr_id are the same' });
      }
      params.push(cleanFromHrId);
      scope = `ec.assigned_hr_id = $${params.length}`;
    } else if (orphaned_only === true) {
      scope = `ec.assigned_hr_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM users u
         WHERE u.id = ec.assigned_hr_id AND UPPER(u.role::text) = 'HR' AND LOWER(u.status::text) = 'active')`;
    } else {
      return res.status(400).json({ success: false, message: 'Provide candidate_ids, from_hr_id or orphaned_only' });
    }

    const closedFilter = include_closed === true
      ? ''
      : ` AND ec.interview_status::text NOT IN ('REJECTED', 'SUSPENDED', 'EMPLOYEE_CREATED')`;
    const where = `${scope} AND ec.assigned_hr_id IS DISTINCT FROM $1${closedFilter}`;

    if (dry_run === true) {
      const { rows } = await query(`SELECT COUNT(*)::int AS n FROM employee_candidates ec WHERE ${where} AND $2::text IS NOT NULL`, params);
      return res.json({ success: true, data: { dry_run: true, would_transfer: rows[0].n, to_hr: { id: toHr.id, name: toHr.full_name } } });
    }

    const { rows } = await query(
      `UPDATE employee_candidates ec
          SET assigned_hr_id = $1, assigned_hr_name = $2, hr_name = $2, selected_hr = $2, updated_at = NOW()
        WHERE ${where}
        RETURNING ec.id`,
      params
    );
    logger.info(`HR candidate transfer by ${req.user.id}: ${rows.length} candidate(s) -> HR ${toHr.id}`);
    res.json({ success: true, message: `${rows.length} candidate(s) transferred to ${toHr.full_name}`, data: { transferred: rows.length, to_hr: { id: toHr.id, name: toHr.full_name } } });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/hr/candidates/:id/assign-hr — Assign candidate to specific HR Manager & Send Email
router.post('/candidates/:id/assign-hr', async (req, res, next) => {
  try {
    await ensureHRColumnsExist();
    const { id } = req.params;
    const { hr_id, hr_name } = req.body;

    // Only candidates who selected "Other" (or have no HR assignment yet) may be manually assigned
    const candCheck = await query(
      `SELECT id, assigned_hr_id, selected_hr FROM employee_candidates WHERE id = $1`,
      [id]
    );
    if (candCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Candidate record not found' });
    }
    const candRow = candCheck.rows[0];
    if (candRow.assigned_hr_id) {
      return res.status(409).json({ success: false, message: 'Candidate is already assigned to an HR' });
    }
    // Candidates without an assigned_hr_id are assignable: "Other" registrations and candidates whose HR account was removed.

    let hrName = hr_name;
    let hrEmail = null;

    if (hr_id) {
      const hrRes = await query(`SELECT full_name, email FROM users WHERE id = $1 AND UPPER(role::text) = 'HR' AND status::text = 'active'`, [hr_id]);
      if (hrRes.rows.length === 0) {
        return res.status(400).json({ success: false, message: 'Selected user is not an active HR account' });
      }
      if (!hrName) hrName = hrRes.rows[0].full_name;
      hrEmail = hrRes.rows[0].email;
    } else {
      return res.status(400).json({ success: false, message: 'hr_id is required' });
    }

    if (!hrEmail && hrName) {
      const hrRes = await query(`SELECT email, full_name FROM users WHERE full_name ILIKE $1 OR email ILIKE $1 LIMIT 1`, [hrName]);
      if (hrRes.rows.length > 0) {
        hrEmail = hrRes.rows[0].email;
        if (!hrName) hrName = hrRes.rows[0].full_name;
      }
    }

    const { rows } = await query(
      `UPDATE employee_candidates SET assigned_hr_id = $1, assigned_hr_name = $2, hr_name = $2 WHERE id = $3 RETURNING *`,
      [hr_id || null, hrName || null, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Candidate record not found' });
    }

    const candidate = rows[0];

    // Trigger email notification to assigned HR manager asynchronously
    if (hrEmail) {
      sendCandidateAssignedToHrEmail({
        hrEmail,
        hrName: hrName || 'HR Manager',
        candidateName: candidate.full_name,
        referenceCode: candidate.reference_code,
        targetRole: candidate.target_role || candidate.current_designation,
        candidateMobile: candidate.mobile_number,
        candidateEmail: candidate.email_id
      }).catch(emailErr => {
        logger.warn(`Failed to dispatch candidate assignment email to ${hrEmail}: ${emailErr.message}`);
      });
    }

    res.json({
      success: true,
      message: 'Candidate assigned to HR successfully and email notification sent',
      data: candidate
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/hr/candidates/:id/resume — Presigned URL endpoint for candidate resume
router.get('/candidates/:id/resume', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { rows } = await query(`SELECT resume_url FROM employee_candidates WHERE id = $1`, [id]);
    if (rows.length === 0 || !rows[0].resume_url) {
      return res.status(404).json({ success: false, message: 'Resume document not found for candidate' });
    }
    const signedUrl = await getCandidateSignedResumeUrl(rows[0].resume_url);
    if (req.query.redirect === 'true') {
      return res.redirect(signedUrl);
    }
    res.json({ success: true, url: signedUrl });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/hr/candidates/stats — Candidate summary metrics
router.get('/candidates/stats', async (req, res, next) => {
  try {
    await ensureHRColumnsExist();
    const userRole = (req.user?.role || '').toUpperCase();
    const userId = req.user?.id;
    const userName = req.user?.full_name || req.user?.fullName || '';

    let whereClause = `WHERE 1=1`;
    const params = [];

    if (userRole === 'HR') {
      const hrBranch = normalizeBranchOffice(req.user?.branch_office);
      params.push(userId, userName);
      whereClause += ` AND (assigned_hr_id = $1 OR (assigned_hr_id IS NULL AND NULLIF(TRIM($2::text), '') IS NOT NULL AND (LOWER(TRIM(assigned_hr_name)) = LOWER(TRIM($2::text)) OR LOWER(TRIM(hr_name)) = LOWER(TRIM($2::text)))))`;
      if (hrBranch) {
        params.push(hrBranch);
        whereClause += ` AND (branch_office IS NULL OR UPPER(TRIM(branch_office)) = $${params.length})`;
      }
    }

    const { rows } = await query(`
      SELECT 
        COUNT(*) as total_candidates,
        COUNT(*) FILTER (WHERE interview_status = 'REGISTERED') as registered,
        COUNT(*) FILTER (WHERE interview_status = 'INTERVIEW_PENDING') as interview_pending,
        COUNT(*) FILTER (WHERE interview_status = 'SELECTED') as selected,
        COUNT(*) FILTER (WHERE interview_status = 'REJECTED') as rejected,
        COUNT(*) FILTER (WHERE interview_status = 'EMPLOYEE_CREATED') as converted
      FROM employee_candidates
      ${whereClause}
    `, params);

    res.json({ success: true, data: rows[0] });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/hr/candidates/:id — Candidate 360 view
router.get('/candidates/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { rows } = await query(`SELECT * FROM employee_candidates WHERE id = $1`, [id]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }
    res.json({ success: true, data: rows[0] });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/hr/candidates/:id/assessment-review — Technical + HR Round Q&A for HR / Super Admin
router.get('/candidates/:id/assessment-review', async (req, res, next) => {
  try {
    const { id } = req.params;
    const cand = await getHrScopedCandidate(req, id);
    if (!cand) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }

    const { rows: attempts } = await query(
      `SELECT a.assessment_type, a.round_number AS assignment_round, a.status AS assignment_status,
              att.id AS attempt_id, att.attempt_number, att.questions_snapshot,
              att.total_questions, att.correct_answers, att.score_percentage,
              att.passing_score, att.status, att.started_at, att.submitted_at
       FROM candidate_assessment_attempts att
       JOIN candidate_assessment_assignments a ON a.id = att.assignment_id
       WHERE a.candidate_id = $1 AND a.assessment_type IN ('TECHNICAL', 'HR_ROUND')
       ORDER BY a.assessment_type, a.round_number DESC, att.attempt_number DESC`,
      [id]
    );

    const byType = {};
    for (const row of attempts) {
      const type = String(row.assessment_type || '').toUpperCase();
      if (!byType[type]) byType[type] = [];
      byType[type].push(row);
    }

    const buildAttemptEntry = async (row) => {
      const snapshot = row.questions_snapshot;
      const qIds = (Array.isArray(snapshot) ? snapshot : []).map((q) => q.id).filter(Boolean);
      const { rows: respRows } = qIds.length
        ? await query(
            `SELECT question_id, selected_option, is_correct FROM candidate_assessment_responses WHERE attempt_id = $1`,
            [row.attempt_id]
          )
        : { rows: [] };
      const respMap = new Map(respRows.map((r) => [String(r.question_id), r]));

      const questions = (Array.isArray(snapshot) ? snapshot : []).map((q, idx) => {
        const resp = respMap.get(String(q.id));
        const options = Array.isArray(q.options) ? q.options : [];
        const correctKey = String(q.correct_option || '');
        const selectedKey = resp?.selected_option != null ? String(resp.selected_option) : null;
        return {
          index: idx + 1,
          id: q.id,
          topic: q.topic || null,
          question: q.question,
          options: options.map((o) => ({
            key: o.key,
            text: o.text,
            isCorrect: o.key === correctKey,
            isSelected: o.key === selectedKey
          })),
          selected_option: selectedKey,
          correct_option: correctKey,
          is_correct: Boolean(resp?.is_correct)
        };
      });

      return {
        attempt: {
          attempt_id: row.attempt_id,
          attempt_number: row.attempt_number,
          round_number: row.assignment_round,
          total_questions: row.total_questions,
          correct_answers: row.correct_answers,
          score_percentage: row.score_percentage,
          passing_score: row.passing_score,
          status: row.status,
          assignment_status: row.assignment_status,
          started_at: row.started_at,
          submitted_at: row.submitted_at
        },
        questions
      };
    };

    // Return EVERY attempt for both rounds (all attempt numbers / rounds) so
    // HR and Super Admin can review any historical Q&A.
    const rounds = [];
    for (const type of ['TECHNICAL', 'HR_ROUND']) {
      const entries = [];
      for (const row of byType[type] || []) {
        entries.push(await buildAttemptEntry(row));
      }
      rounds.push({ assessment_type: type, attempts: entries });
    }

    // Latest submitted attempt per round for the combined score.
    const latestSubmitted = {};
    for (const row of attempts) {
      if (!row.submitted_at) continue;
      const type = String(row.assessment_type || '').toUpperCase();
      if (!latestSubmitted[type]) latestSubmitted[type] = row;
    }

    let combinedResult = null;
    const techSub = latestSubmitted.TECHNICAL;
    const hrSub = latestSubmitted.HR_ROUND;
    if (techSub && hrSub) {
      const technicalCorrect = Number(techSub.correct_answers || 0);
      const technicalTotal = Number(techSub.total_questions || 20);
      const hrCorrect = Number(hrSub.correct_answers || 0);
      const hrTotal = Number(hrSub.total_questions || 20);
      const totalCorrect = technicalCorrect + hrCorrect;
      const totalQuestions = technicalTotal + hrTotal;
      const technicalPercentage = technicalTotal
        ? Number(((technicalCorrect / technicalTotal) * 100).toFixed(2))
        : 0;
      const hrPercentage = hrTotal
        ? Number(((hrCorrect / hrTotal) * 100).toFixed(2))
        : 0;
      const percentage = totalQuestions
        ? Number(((totalCorrect / totalQuestions) * 100).toFixed(2))
        : 0;

      combinedResult = {
        technicalCorrect,
        technicalTotal,
        technicalPercentage,
        hrCorrect,
        hrTotal,
        hrPercentage,
        totalCorrect,
        totalQuestions,
        percentage,
        passingScore: 50,
        passed:
          technicalPercentage >= 50 &&
          hrPercentage >= 50 &&
          percentage >= 50
      };
    }

    const technicalAttempts = rounds.find((r) => r.assessment_type === 'TECHNICAL')?.attempts || [];

    res.json({
      success: true,
      data: {
        candidate: cand,
        rounds,
        attempt: technicalAttempts[0]?.attempt || null,
        questions: technicalAttempts[0]?.questions || [],
        combinedResult
      }
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/hr/candidates/:id/re-assign-assessment — Fresh shuffled Technical or HR Round test (Super Admin & Senior HR only)
router.post('/candidates/:id/re-assign-assessment', roleCheck('SUPER_ADMIN', 'SENIOR_HR'), async (req, res, next) => {
  try {
    const { id } = req.params;
    const assessmentType = String(req.body?.assessment_type || 'TECHNICAL').toUpperCase();
    if (!['TECHNICAL', 'HR_ROUND'].includes(assessmentType)) {
      return res.status(400).json({ success: false, message: 'Select either Technical Round or HR Round.' });
    }

    const cand = await getHrScopedCandidate(req, id);
    if (!cand) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }

    const result = await reassignCandidateAssessmentRound(id, cand.target_role, assessmentType);

    logger.info(`[HR] Re-assigned ${assessmentType} assessment to candidate ${id} (round ${result.roundNumber}) by ${req.user?.id}`);
    res.json({
      success: true,
      message: `${assessmentType === 'TECHNICAL' ? 'Technical' : 'HR'} Round reassigned successfully.`,
      data: result
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/hr/candidates/:id/interview — Update interview status and feedback
router.post('/candidates/:id/interview', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { interview_status, interview_date, interview_feedback, interview_rating } = req.body;
    const normalizedStatus = String(interview_status || 'INTERVIEWED').trim().toUpperCase();

    const { rows } = await query(
      `UPDATE employee_candidates 
       SET interview_status = $1, interview_date = $2, interview_feedback = $3, interview_rating = $4, interviewer_id = $5, updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [normalizedStatus, interview_date || new Date(), interview_feedback, interview_rating, req.user.id, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }

    const updatedCandidate = rows[0];

    if (normalizedStatus === 'SELECTED' && updatedCandidate.email_id && typeof sendCandidateSelectedEmail === 'function') {
      sendCandidateSelectedEmail({
        candidateEmail: updatedCandidate.email_id,
        candidateName: updatedCandidate.full_name,
        referenceCode: updatedCandidate.reference_code,
        targetRole: updatedCandidate.offered_designation || updatedCandidate.target_role,
        interviewFeedback: interview_feedback || updatedCandidate.interview_feedback
      }).catch(e => logger.warn(`[SELECT-FEEDBACK-EMAIL] Failed to send selection email to ${updatedCandidate.email_id}: ${e.message}`));
    }

    if (normalizedStatus === 'REJECTED' && updatedCandidate.email_id && typeof sendCandidateRejectionEmail === 'function') {
      sendCandidateRejectionEmail({
        candidateEmail: updatedCandidate.email_id,
        candidateName: updatedCandidate.full_name,
        referenceCode: updatedCandidate.reference_code,
        targetRole: updatedCandidate.target_role || updatedCandidate.current_designation,
        rejectionReason: interview_feedback || updatedCandidate.interview_feedback || 'Not meeting selection criteria'
      }).catch(e => logger.warn(`[REJECT-FEEDBACK-EMAIL] Failed to send rejection email to ${updatedCandidate.email_id}: ${e.message}`));
    }

    res.json({
      success: true,
      message: normalizedStatus === 'SELECTED'
        ? 'Interview details updated and selection notification email sent.'
        : normalizedStatus === 'REJECTED'
          ? 'Candidate marked as Rejected and rejection notification email sent.'
          : 'Interview details updated',
      data: updatedCandidate
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/hr/candidates/:id/select — Select candidate & generate Employee ID
router.post('/candidates/:id/select', async (req, res, next) => {
  try {
    const { id } = req.params;
    const offered_designation = req.body.offered_designation || req.body.designation || 'TC';
    const offered_department = req.body.offered_department || req.body.department || 'Sales & Distribution';
    const expected_joining_date = req.body.expected_joining_date || req.body.expectedJoiningDate || new Date();
    const employment_type = req.body.employment_type || req.body.employmentType || 'Full-time';

    const candRes = await query(`SELECT * FROM employee_candidates WHERE id = $1`, [id]);
    if (candRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }
    const candidate = candRes.rows[0];

    const offered_salary = parseFloat(req.body.offered_salary || req.body.offeredSalary || req.body.salary) || parseFloat(candidate.offered_salary) || 25000;
    if (!(offered_salary > 0)) return res.status(400).json({ success: false, message: 'Please enter a valid offered salary' });
    const annual_ctc_input = parseFloat(req.body.annual_ctc || req.body.annualCtc || req.body.ctc);
    const annual_ctc = Number.isFinite(annual_ctc_input) && annual_ctc_input > 0
      ? Math.round(annual_ctc_input)
      : Math.round(offered_salary * 12);

    // Selection resets the password and role of a matching login, so the match must be the candidate's own
    // EMPLOYEE login. Mobile and email can belong to two different accounts: every match is checked.
    // (An "EMPW" partner profile is only the wallet of an employee, not a partner account.)
    const userRes = await query(
      `SELECT u.id, u.role::text AS role,
              EXISTS (SELECT 1 FROM partner_profiles pp WHERE pp.user_id = u.id AND COALESCE(pp.partner_code, '') NOT LIKE 'EMPW%') AS is_partner
         FROM users u
        WHERE u.mobile = $1 OR LOWER(u.email) = LOWER($2)`,
      [candidate.mobile_number, candidate.email_id]
    );
    if (userRes.rows.some(u => String(u.role || '').toUpperCase() !== 'EMPLOYEE' || u.is_partner)) {
      return res.status(409).json({
        success: false,
        code: 'ACCOUNT_CONFLICT',
        message: 'This mobile number or email already belongs to a Partner, Admin or other non-employee account. That account was not changed. Correct the candidate\'s mobile number or email before selecting.'
      });
    }
    if (userRes.rows.length > 1) {
      return res.status(409).json({
        success: false,
        code: 'ACCOUNT_CONFLICT',
        message: 'This mobile number and email belong to two different employee accounts. No account was changed. Correct the candidate\'s mobile number or email before selecting.'
      });
    }
    let userId = userRes.rows[0]?.id || null;

    let employee_id = (candidate.reference_code && /^CAND\d+$/.test(candidate.reference_code))
      ? candidate.reference_code
      : (candidate.employee_id && /^CAND\d+$/.test(candidate.employee_id))
        ? candidate.employee_id
        : await generateEmployeeId();

    const { rows: existingUserOwner } = await query(
      `SELECT id FROM users WHERE employee_id = $1 AND ($2::uuid IS NULL OR id <> $2::uuid) LIMIT 1`,
      [employee_id, userId]
    );
    if (existingUserOwner.length > 0) {
      employee_id = await generateEmployeeId();
    }

    // Generate readable temporary password
    const tempPassword = `GKP@${Math.floor(100000 + Math.random() * 900000)}`;
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(tempPassword, salt);

    if (userRes.rows.length > 0) {
      // The role is checked again in the UPDATE, in case it changed after the lookup
      const updated = await query(
        `UPDATE users SET status = 'active', password_hash = $1, designation = $2, department = $3, employee_id = $4, must_change_password = true WHERE id = $5 AND role = 'EMPLOYEE' RETURNING id`,
        [hashedPassword, offered_designation, offered_department, employee_id, userId]
      );
      if (updated.rows.length === 0) {
        return res.status(409).json({ success: false, code: 'ACCOUNT_CONFLICT', message: 'This account is no longer an employee account. It was not changed.' });
      }
    } else {
      const newUser = await query(
        `INSERT INTO users (full_name, mobile, email, role, status, employee_id, designation, department, password_hash, must_change_password)
         VALUES ($1, $2, $3, 'EMPLOYEE', 'active', $4, $5, $6, $7, true) RETURNING id`,
        [candidate.full_name, candidate.mobile_number, candidate.email_id, employee_id, offered_designation, offered_department, hashedPassword]
      );
      userId = newUser.rows[0].id;
    }

    // Partner profiles are never deleted here: the only one possible at this point is the employee's own wallet.

    // Check if employee_id already belongs to another employee row before INSERT INTO employees
    const { rows: existingEmpOwner } = await query(
      `SELECT id FROM employees WHERE employee_id = $1 AND ($2::uuid IS NULL OR user_id IS DISTINCT FROM $2::uuid) LIMIT 1`,
      [employee_id, userId]
    );
    if (existingEmpOwner.length > 0) {
      employee_id = await generateEmployeeId();
      await query(
        `UPDATE users SET employee_id = $1 WHERE id = $2 AND NOT EXISTS (SELECT 1 FROM users u2 WHERE u2.employee_id = $1 AND u2.id <> $2)`,
        [employee_id, userId]
      ).catch(() => {});
    }

    // Create Employee record
    await ensureSalaryCtcColumns();
    const empInsert = await query(
      `INSERT INTO employees (
        employee_id, user_id, candidate_id, full_name, mobile_number, email_id,
        date_of_birth, current_address, designation, department, joining_date,
        employment_type, offered_salary, annual_ctc, recruitment_source, interviewer_id,
        interview_feedback, interview_result, employee_status, activation_status, activated_at, created_by,
        fluent_languages, branch_office, gender
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $20, $14, $15,
        $16, 'SELECTED', 'ONBOARDING', 'PENDING', NULL, $17, $18, $19, $21
      ) ON CONFLICT (user_id) DO UPDATE SET
          designation = EXCLUDED.designation,
          offered_salary = EXCLUDED.offered_salary,
          annual_ctc = EXCLUDED.annual_ctc,
          -- Selection does NOT activate the account. The new employee stays in
          -- ONBOARDING / PENDING until every onboarding document (PAN, Aadhaar,
          -- bank proof, video KYC) is approved — see
          -- verification.service.calculateEmployeeVerificationState.
          -- An employee who is already active (re-selection) is left active.
          employee_status = CASE
            WHEN UPPER(COALESCE(employees.employee_status, '')) = 'ACTIVE'
             AND UPPER(COALESCE(employees.activation_status, '')) = 'APPROVED'
            THEN employees.employee_status ELSE 'ONBOARDING' END,
          activation_status = CASE
            WHEN UPPER(COALESCE(employees.employee_status, '')) = 'ACTIVE'
             AND UPPER(COALESCE(employees.activation_status, '')) = 'APPROVED'
            THEN employees.activation_status ELSE 'PENDING' END,
          branch_office = COALESCE(EXCLUDED.branch_office, employees.branch_office),
          gender = COALESCE(NULLIF(employees.gender, ''), EXCLUDED.gender),
          updated_at = NOW()
        RETURNING *`,
      [
        employee_id, userId, id, candidate.full_name, candidate.mobile_number, candidate.email_id,
        candidate.date_of_birth, candidate.current_address, offered_designation, offered_department, expected_joining_date || new Date(),
        employment_type, offered_salary, candidate.how_did_you_hear || 'Career Portal', req.user.id,
        candidate.interview_feedback, req.user.id, candidate.fluent_languages || null,
        normalizeBranchOffice(candidate.branch_office), annual_ctc, candidate.gender || null
      ]
    );

    const createdEmp = empInsert.rows[0];

    // The login gets the same office branch as the employee record
    if (createdEmp.branch_office) {
      await query(`UPDATE users SET branch_office = $1 WHERE id = $2`, [createdEmp.branch_office, userId]);
    }

    // The salary structure and the joining form get the same salary
    await saveSalaryStructure(query, createdEmp.id, offered_salary, req.user.id)
      .then(() => saveSalaryCopies(query, createdEmp.id, offered_salary, annual_ctc))
      .catch(e => logger.error(`[SELECT] salary copies of ${employee_id} were not saved: ${e.message}`));

    // Create Onboarding Checklist
    await query(
      `INSERT INTO employee_onboarding_checklist (
        employee_id, interview_completed, interview_completed_at, employee_created, employee_created_at, overall_progress, current_stage
      ) VALUES ($1, true, NOW(), true, NOW(), 20, 'JOINING_FORM_PENDING')
      ON CONFLICT (employee_id) DO NOTHING`,
      [createdEmp.id]
    );

    // Update candidate status & selection details
    await query(
      `UPDATE employee_candidates 
       SET interview_status = 'EMPLOYEE_CREATED', 
           converted_to_employee_id = $1, 
           conversion_date = NOW(),
           offered_salary = $2,
           annual_ctc = $8,
           offered_designation = $3,
           offered_department = $4,
           expected_joining_date = $5,
           employee_id = $6
       WHERE id = $7`,
      [userId, offered_salary, offered_designation, offered_department, expected_joining_date || null, employee_id, id, annual_ctc]
    );

    // Someone selected again can have payrolls with the old salary
    await require('../payroll/payroll.service').afterSalaryChange(createdEmp.id, req.user.id);

    // Send invitation email and SMS to candidate with credentials & login instructions
    try {
      if (candidate.email_id) {
        sendEmployeeInvitationEmail({
          email: candidate.email_id,
          fullName: candidate.full_name,
          employeeId: employee_id,
          tempPassword,
          mobileNumber: candidate.mobile_number
        }).catch(e => console.warn(`[INVITE-EMAIL] Failed to send employee invitation email: ${e.message}`));
      }

      if (candidate.mobile_number) {
        sendEmployeeInviteSms(candidate.mobile_number, employee_id, tempPassword, 'https://gharkapaisa.in/login')
          .catch(e => console.warn(`[INVITE-SMS] Failed to send employee invitation SMS: ${e.message}`));
      }
    } catch (inviteErr) {
      console.warn(`[INVITE-WARN] Invitation dispatch error: ${inviteErr.message}`);
    }

    res.json({
      success: true,
      message: `Candidate selected! Employee ID generated: ${employee_id}. Temporary Password sent via Mobile SMS & Email. The account is in onboarding and will be activated automatically once all onboarding documents (PAN, Aadhaar, Bank proof, Video KYC) are approved.`,
      data: {
        employee_id,
        temp_password: tempPassword,
        employee_record: createdEmp
      }
    });

  } catch (err) {
    next(err);
  }
});

// POST /api/v1/hr/candidates/:id/reject — Reject candidate, purge their data & notify by email
router.post('/candidates/:id/reject', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { rejection_reason } = req.body;
    const reason = rejection_reason || 'Not meeting selection criteria';

    const candRes = await query(`SELECT * FROM employee_candidates WHERE id = $1`, [id]);
    if (candRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Candidate not found' });
    }
    const candidate = candRes.rows[0];

    // Purge all candidate-related records (auto-provisioned user/employee shell included).
    // Each step is isolated so a FK/reference miss doesn't block the rest.
    const empRows = await query(`SELECT id FROM employees WHERE candidate_id = $1`, [id]).catch(() => ({ rows: [] }));
    const empIds = empRows.rows.map(r => r.id);

    if (empIds.length) {
      await query(`DELETE FROM employee_onboarding_checklist WHERE employee_id = ANY($1)`, [empIds]).catch(e => logger.warn('Reject cleanup checklist:', e.message));
      await query(`DELETE FROM employees WHERE candidate_id = $1`, [id]).catch(e => logger.warn('Reject cleanup employees:', e.message));
    }

    // Remove the auto-created shell user account (only EMPLOYEE role rows created by registration).
    // Clear likely FK dependents first so the user delete doesn't fail on references.
    const shellUser = await query(
      `SELECT id FROM users WHERE role = 'EMPLOYEE' AND (employee_id = $1 OR (mobile = $2 AND LOWER(email) = LOWER($3))) LIMIT 1`,
      [candidate.reference_code, candidate.mobile_number, candidate.email_id]
    ).catch(() => ({ rows: [] }));
    const shellUserId = shellUser.rows[0]?.id;

    if (shellUserId) {
      for (const tbl of ['refresh_tokens', 'security_alerts', 'notifications', 'device_tokens', 'notification_preferences', 'attendance_verification_sessions']) {
        await query(`DELETE FROM ${tbl} WHERE user_id = $1`, [shellUserId]).catch(() => {});
      }
      await query(`DELETE FROM users WHERE id = $1 AND role = 'EMPLOYEE'`, [shellUserId])
        .catch(e => logger.warn('Reject cleanup users:', e.message));
    }

    // Clear any stored OTP verification rows for this candidate's contacts
    await query(
      `DELETE FROM otp_verifications WHERE identity IN ($1, $2, $3, $4, $5, $6)`,
      [
        candidate.mobile_number, `mobile_${String(candidate.mobile_number).replace(/\D/g, '').slice(-10)}`,
        candidate.email_id, `email_${String(candidate.email_id).trim().toLowerCase()}`,
        candidate.mobile_number && `91${String(candidate.mobile_number).replace(/\D/g, '').slice(-10)}`,
        `mobile_91${String(candidate.mobile_number).replace(/\D/g, '').slice(-10)}`
      ].filter(Boolean)
    ).catch(() => {});

    // Finally remove the candidate record itself
    await query(`DELETE FROM employee_candidates WHERE id = $1`, [id]);

    // Send professional "not selected" email asynchronously
    if (candidate.email_id) {
      sendCandidateRejectionEmail({
        candidateEmail: candidate.email_id,
        candidateName: candidate.full_name,
        referenceCode: candidate.reference_code,
        targetRole: candidate.target_role || candidate.current_designation,
        rejectionReason: reason
      }).catch(e => logger.warn(`[REJECT-EMAIL] Failed to send rejection email to ${candidate.email_id}: ${e.message}`));
    }

    res.json({ success: true, message: 'Candidate rejected. Profile data removed and notification email sent.', data: { id, reference_code: candidate.reference_code } });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/hr/employees — List all employees
router.get('/employees', async (req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT
        e.*,
        c.overall_progress,
        c.current_stage,
        h.hierarchy_level,
        h.branch_head_id,
        h.senior_manager_id,
        h.manager_id,
        h.team_leader_id
      FROM employees e
      LEFT JOIN employee_onboarding_checklist c
        ON c.employee_id = e.id
      LEFT JOIN employee_hierarchy h
        ON h.employee_id = e.id
        AND h.is_active = true
      ORDER BY e.created_at DESC
    `);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/hr/kyc/pending — List pending employee KYC submissions
router.get('/kyc/pending', async (req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT k.*, e.employee_id as emp_code, e.full_name, e.mobile_number, e.designation 
      FROM employee_kyc k
      JOIN employees e ON e.id = k.employee_id
      WHERE k.kyc_status IN ('SUBMITTED', 'UNDER_REVIEW', 'PENDING')
      ORDER BY k.created_at DESC
    `);
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/hr/kyc/:id/verify — Verify or Reject employee KYC
router.post('/kyc/:id/verify', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { kyc_status, review_notes, pan_verified, aadhaar_verified, bank_verified } = req.body;

    const { rows } = await query(
      `UPDATE employee_kyc 
       SET kyc_status = $1, review_notes = $2, pan_verified = $3, aadhaar_verified = $4, bank_verified = $5, reviewed_by = $6, reviewed_at = NOW()
       WHERE id = $7 RETURNING *`,
      [kyc_status || 'VERIFIED', review_notes, pan_verified !== false, aadhaar_verified !== false, bank_verified !== false, req.user.id, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'KYC record not found' });
    }

    if (kyc_status === 'VERIFIED') {
      await query(
        `UPDATE employee_onboarding_checklist SET kyc_verified = true, kyc_verified_at = NOW(), overall_progress = 80 WHERE employee_id = $1`,
        [rows[0].employee_id]
      );
    }

    res.json({ success: true, message: 'KYC verification updated', data: rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── Appointment Letter Generation (HR / ADMIN / SUPER_ADMIN) ──
const { generateAppointmentLetterPdf } = require('../../services/pdf/appointmentLetterPdf.service');
const { uploadToS3 } = require('../../services/aws/s3.service');

router.post('/employees/:id/generate-appointment-letter', async (req, res, next) => {
  try {
    const empId = req.params.id;
    const { rows } = await query(
      `SELECT e.id, e.employee_id, e.user_id, e.full_name AS emp_full_name, e.designation,
              e.branch_office, e.joining_date, e.offered_salary, e.annual_ctc, e.current_address AS emp_address,
              u.full_name AS user_full_name,
              c.full_name AS cand_full_name, c.current_address AS cand_address, c.branch_office AS cand_branch,
              jd.current_address AS jd_current_address, jd.permanent_address AS jd_permanent_address
       FROM employees e
       LEFT JOIN users u ON u.id = e.user_id
       LEFT JOIN LATERAL (
         SELECT full_name, current_address, branch_office
         FROM employee_candidates
         WHERE user_id = e.user_id
         ORDER BY created_at DESC NULLS LAST
         LIMIT 1
       ) c ON true
       LEFT JOIN LATERAL (
         SELECT current_address, permanent_address
         FROM employee_joining_details
         WHERE employee_id = e.id
         ORDER BY created_at DESC NULLS LAST
         LIMIT 1
       ) jd ON true
       WHERE e.id = $1`,
      [empId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Employee not found' });
    }
    const emp = rows[0];

    const missing = [];
    if (!emp.joining_date) missing.push('joining_date');
    if (!(parseFloat(emp.offered_salary) > 0)) missing.push('offered_salary');
    if (!emp.designation || !String(emp.designation).trim()) missing.push('designation');
    const branch = (emp.branch_office && String(emp.branch_office).trim()) ||
      (emp.cand_branch && String(emp.cand_branch).trim()) || '';
    if (!branch) missing.push('branch_office');

    if (missing.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot generate appointment letter. Missing mandatory fields: ${missing.join(', ')}`,
        missing_fields: missing
      });
    }

    const rawAddress = emp.jd_current_address || emp.jd_permanent_address || emp.cand_address || emp.emp_address || '';
    const addressLines = String(rawAddress)
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);

    const pdfBuffer = await generateAppointmentLetterPdf({
      candidateName: emp.emp_full_name || emp.user_full_name || emp.cand_full_name || 'Employee',
      addressLines,
      employeeCode: emp.employee_id || '',
      designation: String(emp.designation).trim(),
      location: branch,
      joiningDate: emp.joining_date,
      monthlySalary: parseFloat(emp.offered_salary) || 0,
      annualCtc: parseFloat(emp.annual_ctc) || Math.round((parseFloat(emp.offered_salary) || 0) * 12)
    });

    const empCode = emp.employee_id || String(emp.id).slice(0, 8);
    const fileName = `Appointment_Letter_${empCode}.pdf`;

    // Persist to employee_documents so it appears in the Employee Portal
    let documentUrl = null;
    try {
      const s3Res = await uploadToS3(pdfBuffer, fileName, 'employees/appointment-letters');
      documentUrl = s3Res.url;
      const existing = await query(
        `SELECT id FROM employee_documents WHERE employee_id = $1 AND document_type = 'appointment_letter' ORDER BY created_at DESC LIMIT 1`,
        [emp.id]
      );
      if (existing.rows.length > 0) {
        await query(
          `UPDATE employee_documents SET document_url = $1, document_key = $2, document_file_name = $3, verification_status = 'VERIFIED', updated_at = NOW() WHERE id = $4`,
          [s3Res.url, s3Res.key, fileName, existing.rows[0].id]
        );
      } else {
        await query(
          `INSERT INTO employee_documents (employee_id, document_type, document_url, document_key, document_file_name, verification_status)
           VALUES ($1, 'appointment_letter', $2, $3, $4, 'VERIFIED')`,
          [emp.id, s3Res.url, s3Res.key, fileName]
        );
      }
    } catch (s3Err) {
      logger.warn(`Appointment letter S3 upload failed for employee ${emp.id}: ${s3Err.message}`);
    }

    res.json({
      success: true,
      message: 'Appointment letter generated',
      data: {
        file_name: fileName,
        document_url: documentUrl,
        pdf_base64: pdfBuffer.toString('base64')
      }
    });
  } catch (err) {
    next(err);
  }
});

// ── HR Attendance History & Payslip Requests ──
const hrPayslipsAttendanceRouter = require('./hr.payslips-attendance.routes.js');
router.use('/', hrPayslipsAttendanceRouter);

// ── Payroll Management (salary structures, payroll generation, approvals, documents) ──
const hrPayrollRouter = require('../payroll/payroll.hr.routes.js');
router.use('/payroll', denyAdministrativeOperatorWrites, hrPayrollRouter);

module.exports = router;
