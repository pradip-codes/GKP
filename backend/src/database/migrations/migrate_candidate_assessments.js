
const { query } = require('../../config/database');
const logger = require('../../config/logger');

async function migrateCandidateAssessments() {
  try {
    // Assessment assignments for each candidate
    await query(`
      CREATE TABLE IF NOT EXISTS candidate_assessment_assignments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        candidate_id UUID NOT NULL REFERENCES employee_candidates(id) ON DELETE CASCADE,
        assessment_type VARCHAR(30) NOT NULL
          CHECK (assessment_type IN ('TECHNICAL', 'HR_ROUND', 'AI_VOICE')),
        status VARCHAR(20) NOT NULL DEFAULT 'LOCKED'
          CHECK (status IN ('LOCKED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'PASSED', 'FAILED')),
        google_form_url TEXT,
        google_response_id VARCHAR(255),
        assigned_at TIMESTAMPTZ,
        due_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        round_number INTEGER NOT NULL DEFAULT 1,
        UNIQUE(candidate_id, assessment_type, round_number)
      )
    `);

    await query(`
      ALTER TABLE candidate_assessment_assignments
      ADD COLUMN IF NOT EXISTS round_number INTEGER NOT NULL DEFAULT 1
    `);

    // Question-bank category for TECHNICAL assignments (BANKING / HR)
    await query(`
      ALTER TABLE candidate_assessment_assignments
      ADD COLUMN IF NOT EXISTS category VARCHAR(20)
    `);

    // Allow the new HR_ROUND assessment type on existing deployments.
    await query(`
      ALTER TABLE candidate_assessment_assignments
      DROP CONSTRAINT IF EXISTS candidate_assessment_assignments_assessment_type_check
    `);

    await query(`
      ALTER TABLE candidate_assessment_assignments
      ADD CONSTRAINT candidate_assessment_assignments_assessment_type_check
      CHECK (assessment_type IN ('TECHNICAL', 'HR_ROUND', 'AI_VOICE'))
    `);

    // Repair existing TECHNICAL assignment rows whose category is missing/invalid:
    // HR/Recruiter roles -> 'HR', everything else -> 'BANKING'.
    const { rows: brokenAssignments } = await query(`
      SELECT a.id, c.target_role, c.current_designation, c.offered_designation
      FROM candidate_assessment_assignments a
      JOIN employee_candidates c ON c.id = a.candidate_id
      WHERE a.assessment_type = 'TECHNICAL'
        AND (a.category IS NULL OR UPPER(a.category) NOT IN ('BANKING', 'HR'))
    `);

    const BANKING_ROLES = [
      'TC', 'TELECALLER', 'TL', 'TEAM LEADER', 'MANAGER',
      'SENIOR MANAGER', 'BRANCH HEAD', 'FINANCIAL SALES EXECUTIVE',
      'SALES EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE'
    ];
    const HR_ROLES = [
      'HR', 'HR EXECUTIVE', 'HR MANAGER', 'SENIOR HR MANAGER', 'RECRUITER'
    ];
    const normalizeRole = (v) => String(v || '')
      .trim().toUpperCase()
      .replace(/\s*\(.*?\)\s*/g, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ');
    const resolveCategory = (...roles) => {
      for (const raw of roles) {
        const role = normalizeRole(raw);
        if (!role) continue;
        if (BANKING_ROLES.includes(role)) return 'BANKING';
        if (HR_ROLES.includes(role)) return 'HR';
        if (/\bHR\b|\bRECRUITER\b|\bHRBP\b|\bHUMAN RESOURCE\b/.test(role)) return 'HR';
      }
      return 'BANKING';
    };

    for (const row of brokenAssignments) {
      const cat = resolveCategory(row.target_role, row.offered_designation, row.current_designation);
      await query(
        `UPDATE candidate_assessment_assignments SET category = $2, updated_at = NOW() WHERE id = $1`,
        [row.id, cat]
      );
    }
    if (brokenAssignments.length) {
      logger.info(`[MIGRATION] Repaired category on ${brokenAssignments.length} candidate assessment assignment(s).`);
    }

    await query(`
      ALTER TABLE candidate_assessment_assignments
      DROP CONSTRAINT IF EXISTS candidate_assessment_assignments_candidate_id_assessment_type_key
    `);

    await query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_candidate_assessment_round_unique
      ON candidate_assessment_assignments(candidate_id, assessment_type, round_number)
    `);

    await query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_candidate_voice_one_per_candidate
      ON candidate_assessment_assignments(candidate_id)
      WHERE assessment_type = 'AI_VOICE'
    `);

    // Purge stale UNATTEMPTED (status = 'ASSIGNED') assignment rows for old
    // ("purane") candidates and anyone already selected/onboarded — they must
    // never be routed to /my-assessment. Rows with any attempt
    // (IN_PROGRESS/COMPLETED/PASSED/FAILED) are preserved.
    const { rowCount: purgedCount } = await query(`
      DELETE FROM candidate_assessment_assignments a
      USING employee_candidates c
      WHERE a.candidate_id = c.id
        AND a.status = 'ASSIGNED'
        AND (
          c.created_at < '2026-12-16'::date
          OR c.interview_status IN ('EMPLOYEE_CREATED', 'SELECTED', 'ONBOARDED')
          OR c.converted_to_employee_id IS NOT NULL
          OR EXISTS (
            SELECT 1 FROM employees e
            WHERE e.candidate_id = c.id
              AND e.employee_status = 'ACTIVE'
          )
        )
    `);
    if (purgedCount) {
      logger.info(`[MIGRATION] Purged ${purgedCount} stale candidate assessment assignment(s) for old/onboarded candidates.`);
    }

    // Repair: pre-onboarding candidates registered ON/AFTER the assessment
    // cutoff that have NO TECHNICAL assignment at all (e.g. registration
    // raced/failed before assignment ran). Old candidates are never
    // auto-assigned on boot. Runs after the unique indexes above so
    // ON CONFLICT targets exist.
    const { rows: missingAssignments } = await query(`
      SELECT DISTINCT c.id AS candidate_id, c.target_role
      FROM employee_candidates c
      JOIN employees e ON e.candidate_id = c.id
      WHERE c.interview_status = 'REGISTERED'
        AND e.employee_status = 'ONBOARDING'
        AND e.activation_status = 'PENDING'
        AND c.created_at >= '2026-12-16'::date
        AND NOT EXISTS (
          SELECT 1 FROM candidate_assessment_assignments a
          WHERE a.candidate_id = c.id AND a.assessment_type = 'TECHNICAL'
        )
    `);

    if (missingAssignments.length) {
      const { assignCandidateAssessments } = require('../../modules/public/candidate-assessment.service');
      let repaired = 0;
      for (const row of missingAssignments) {
        try {
          await assignCandidateAssessments(row.candidate_id, row.target_role);
          repaired += 1;
        } catch (assignErr) {
          logger.error(`[MIGRATION] Failed to assign assessments for candidate ${row.candidate_id}:`, assignErr.message);
        }
      }
      logger.info(`[MIGRATION] Assigned missing assessments to ${repaired}/${missingAssignments.length} pre-onboarding candidate(s).`);
    }

    // Backfill the HR Round assignment for candidates that already have a
    // TECHNICAL assignment but no HR_ROUND row. Locked until Technical passes.
    // New candidates only — old candidates never get assessments added on boot.
    const { rowCount: hrBackfilled } = await query(`
      INSERT INTO candidate_assessment_assignments
        (candidate_id, assessment_type, status, assigned_at, round_number)
      SELECT c.id,
             'HR_ROUND',
             CASE WHEN latest.status = 'PASSED' THEN 'ASSIGNED' ELSE 'LOCKED' END,
             NOW(),
             1
      FROM employee_candidates c
      JOIN LATERAL (
        SELECT status
        FROM candidate_assessment_assignments
        WHERE candidate_id = c.id AND assessment_type = 'TECHNICAL'
        ORDER BY round_number DESC
        LIMIT 1
      ) latest ON TRUE
      WHERE c.created_at >= '2026-12-16'::date
        AND NOT EXISTS (
        SELECT 1 FROM candidate_assessment_assignments h
        WHERE h.candidate_id = c.id AND h.assessment_type = 'HR_ROUND'
      )
      ON CONFLICT (candidate_id, assessment_type, round_number) DO NOTHING
    `);
    if (hrBackfilled) {
      logger.info(`[MIGRATION] Backfilled HR_ROUND assignment for ${hrBackfilled} candidate(s).`);
    }

    // Technical question bank
    await query(`
      CREATE TABLE IF NOT EXISTS candidate_assessment_questions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        role_category VARCHAR(100) NOT NULL,
        topic VARCHAR(150),
        question_text TEXT NOT NULL,
        options JSONB NOT NULL,
        correct_option VARCHAR(10) NOT NULL,
        explanation TEXT,
        difficulty VARCHAR(20) DEFAULT 'MEDIUM',
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    await query(`
      ALTER TABLE candidate_assessment_questions
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()
    `);

    await query(`
      CREATE INDEX IF NOT EXISTS idx_candidate_questions_category_active
      ON candidate_assessment_questions(role_category, is_active)
    `);

    await query(`
      CREATE INDEX IF NOT EXISTS idx_candidate_questions_topic
      ON candidate_assessment_questions(role_category, topic)
    `);

    // Candidate assessment attempts
    await query(`
      CREATE TABLE IF NOT EXISTS candidate_assessment_attempts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        assignment_id UUID NOT NULL REFERENCES candidate_assessment_assignments(id) ON DELETE CASCADE,
        attempt_number INTEGER NOT NULL DEFAULT 1,
        questions_snapshot JSONB,
        total_questions INTEGER DEFAULT 50,
        correct_answers INTEGER DEFAULT 0,
        score_percentage DECIMAL(5,2),
        passing_score DECIMAL(5,2) DEFAULT 50,
        status VARCHAR(20) DEFAULT 'IN_PROGRESS',
        started_at TIMESTAMPTZ DEFAULT NOW(),
        submitted_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(assignment_id, attempt_number)
      )
    `);

    // Individual candidate answers
    await query(`
      CREATE TABLE IF NOT EXISTS candidate_assessment_responses (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        attempt_id UUID NOT NULL REFERENCES candidate_assessment_attempts(id) ON DELETE CASCADE,
        question_id UUID REFERENCES candidate_assessment_questions(id) ON DELETE SET NULL,
        question_snapshot JSONB,
        selected_option VARCHAR(10),
        is_correct BOOLEAN,
        answered_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(attempt_id, question_id)
      )
    `);

    // Mandatory AI voice assessment records
    await query(`
      CREATE TABLE IF NOT EXISTS candidate_voice_assessments (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        assignment_id UUID NOT NULL UNIQUE REFERENCES candidate_assessment_assignments(id) ON DELETE CASCADE,
        recording_url TEXT,
        transcript TEXT,
        language VARCHAR(100),
        fluency_score DECIMAL(5,2),
        communication_score DECIMAL(5,2),
        pronunciation_score DECIMAL(5,2),
        listening_score DECIMAL(5,2),
        confidence_score DECIMAL(5,2),
        response_quality_score DECIMAL(5,2),
        customer_handling_score DECIMAL(5,2),
        overall_score DECIMAL(5,2),
        ai_feedback JSONB,
        review_status VARCHAR(20) DEFAULT 'PENDING',
        reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // Indexes
    await query(`
      CREATE INDEX IF NOT EXISTS idx_candidate_assessment_candidate
      ON candidate_assessment_assignments(candidate_id)
    `);

    await query(`
      CREATE INDEX IF NOT EXISTS idx_candidate_assessment_status
      ON candidate_assessment_assignments(status)
    `);

    await query(`
      CREATE INDEX IF NOT EXISTS idx_candidate_questions_role
      ON candidate_assessment_questions(role_category, is_active)
    `);

    await query(` 
      CREATE INDEX IF NOT EXISTS idx_candidate_attempt_assignment
      ON candidate_assessment_attempts(assignment_id)
    `);

    // Super Admin re-exam approval audit history
    await query(`
      ALTER TABLE candidate_assessment_attempts
      ADD COLUMN IF NOT EXISTS submission_reason VARCHAR(30)
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS candidate_assessment_reexam_authorizations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        candidate_id UUID NOT NULL
          REFERENCES employee_candidates(id) ON DELETE CASCADE,
        previous_assignment_id UUID
          REFERENCES candidate_assessment_assignments(id) ON DELETE SET NULL,
        new_assignment_id UUID
          REFERENCES candidate_assessment_assignments(id) ON DELETE SET NULL,
        assessment_type VARCHAR(30) NOT NULL DEFAULT 'TECHNICAL',
        round_number INTEGER NOT NULL,
        approved_by UUID NOT NULL
          REFERENCES users(id) ON DELETE RESTRICT,
        reason TEXT NOT NULL,
        approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await query(`
      CREATE INDEX IF NOT EXISTS
      idx_candidate_reexam_candidate
      ON candidate_assessment_reexam_authorizations(candidate_id, approved_at DESC)
    `);

    logger.info('[Migration] Candidate assessment schema ready.');
    return { success: true };
  } catch (error) {
    logger.error('[Migration] Candidate assessment migration failed:', error);
    throw error;
  }
}

module.exports = { migrateCandidateAssessments };
