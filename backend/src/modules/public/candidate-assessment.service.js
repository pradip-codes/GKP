
const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');

const BANKING_ROLES = [
  'TC', 'TELECALLER', 'TL', 'TEAM LEADER', 'MANAGER',
  'SENIOR MANAGER', 'BRANCH HEAD', 'FINANCIAL SALES EXECUTIVE',
  'SALES EXECUTIVE', 'ADMINISTRATIVE SALES EXECUTIVE'
];

const HR_ROLES = [
  'HR', 'HR EXECUTIVE', 'HR MANAGER', 'SENIOR HR MANAGER', 'RECRUITER'
];

const TOTAL_QUESTIONS = 20;
const TECHNICAL_PASSING_SCORE = 50;
const HR_ROUND_PASSING_SCORE = 50;
const FINAL_PASSING_SCORE = 50;
const DURATION_MINUTES = 10;

// Cutoff: only candidates registered on/after this date are eligible for the
// /my-assessment pending-onboarding flow. Older ("purane") candidates and
// already-onboarded employees must never be routed there.
const ASSESSMENT_PENDING_CUTOFF = '2026-12-16';

// True when a NEW candidate has an UNCOMPLETED assessment assignment.
// "New" is decided by when the person registered, never by the assignment
// row's own date: assignment rows are also backfilled on boot (HR_ROUND), so
// their created_at can be recent for people who joined long before the cutoff.
// Anyone whose employee record predates the cutoff is an old user as well.
// Expects $1 = candidate_id, $2 = cutoff date.
const PENDING_ASSESSMENT_EXISTS_SQL = `
  EXISTS (
    SELECT 1
    FROM candidate_assessment_assignments a
    JOIN employee_candidates nc ON nc.id = a.candidate_id
    WHERE a.candidate_id = $1
      AND a.status NOT IN ('COMPLETED', 'PASSED', 'FAILED')
      AND (
        (
          nc.created_at >= $2::date
          AND NOT EXISTS (
            SELECT 1 FROM employees oe
            WHERE oe.candidate_id = nc.id
              AND oe.created_at < $2::date
          )
        )
        OR a.assigned_at >= $2::date
      )
  )`;

// A (re)assigned pending round is explicitly accessible to the candidate even
// when the employee record is no longer ONBOARDING/PENDING — e.g. an approved
// re-exam for an already-ACTIVE employee, or an HR reassignment for an older
// candidate. assigned_at is refreshed on every assign/reassign/unlock, so a
// stale pre-cutoff row can never satisfy this.
const FRESH_PENDING_ASSIGNMENT_SQL = (alias) =>
  `(${alias}.assigned_at >= '${ASSESSMENT_PENDING_CUTOFF}'::date AND ${alias}.status IN ('ASSIGNED', 'IN_PROGRESS'))`;

// True when the candidate has already been selected/onboarded by HR.
// Expects $1 = candidate_id.
const CANDIDATE_ALREADY_ONBOARDED_SQL = `
  EXISTS (
    SELECT 1
    FROM employee_candidates c
    WHERE c.id = $1
      AND (
        c.interview_status IN ('EMPLOYEE_CREATED', 'SELECTED', 'ONBOARDED')
        OR c.converted_to_employee_id IS NOT NULL
      )
  )`;

function normalizeRoleText(targetRole) {
  return String(targetRole || '')
    .trim()
    .toUpperCase()
    .replace(/\s*\(.*?\)\s*/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function normalizeAssessmentCategory(value) {
  const v = String(value || '').trim().toUpperCase();
  return (v === 'BANKING' || v === 'HR') ? v : null;
}

function getCandidateAssessmentCategory(targetRole) {
  const role = normalizeRoleText(targetRole);

  if (BANKING_ROLES.includes(role)) return 'BANKING';
  if (HR_ROLES.includes(role)) return 'HR';
  // Roles like "HR Business Partner", "Technical Recruiter", "HRBP" etc.
  if (/\bHR\b|\bRECRUITER\b|\bHRBP\b|\bHUMAN RESOURCE\b/.test(role)) return 'HR';

  // Unknown roles still get the banking assessment rather than being blocked
  return 'BANKING';
}

async function assignCandidateAssessments(candidateId, targetRole) {
  if (!candidateId) throw new Error('Candidate ID is required.');

  const category = getCandidateAssessmentCategory(targetRole);
  let technicalAssigned = false;
  let hrRoundAssigned = false;
  let voiceAssigned = false;

  // TECHNICAL assessment — one active assignment per candidate; round_number
  // supports re-assessment rounds.
  try {
    await query(
      `INSERT INTO candidate_assessment_assignments
       (candidate_id, assessment_type, status, assigned_at, round_number, category)
       VALUES ($1, 'TECHNICAL', 'ASSIGNED', NOW(), 1, $2)
       ON CONFLICT (candidate_id, assessment_type, round_number)
       DO UPDATE SET category = COALESCE(candidate_assessment_assignments.category, EXCLUDED.category)`,
      [candidateId, category]
    );
    technicalAssigned = true;
  } catch (err) {
    logger.error(`[Assessment] TECHNICAL assignment failed for candidate ${candidateId}:`, err.message);
  }

  // HR_ROUND assessment — created LOCKED for new candidates and unlocked only
  // after the Technical Round is passed.
  try {
    const { rows: techStatusRows } = await query(
      `SELECT status
       FROM candidate_assessment_assignments
       WHERE candidate_id = $1 AND assessment_type = 'TECHNICAL'
       ORDER BY round_number DESC
       LIMIT 1`,
      [candidateId]
    );
    const technicalPassed = String(techStatusRows[0]?.status || '').toUpperCase() === 'PASSED';

    await query(
      `INSERT INTO candidate_assessment_assignments
       (candidate_id, assessment_type, status, assigned_at, round_number)
       VALUES ($1, 'HR_ROUND', $2, NOW(), 1)
       ON CONFLICT (candidate_id, assessment_type, round_number) DO NOTHING`,
      [candidateId, technicalPassed ? 'ASSIGNED' : 'LOCKED']
    );
    hrRoundAssigned = true;
  } catch (err) {
    logger.error(`[Assessment] HR_ROUND assignment failed for candidate ${candidateId}:`, err.message);
  }

  // AI_VOICE assessment — one row per candidate regardless of round.
  try {
    await query(
      `INSERT INTO candidate_assessment_assignments
       (candidate_id, assessment_type, status, assigned_at, round_number, category)
       VALUES ($1, 'AI_VOICE', 'ASSIGNED', NOW(), 1, $2)
       ON CONFLICT DO NOTHING`,
      [candidateId, category]
    );
    voiceAssigned = true;
  } catch (err) {
    logger.error(`[Assessment] AI_VOICE assignment failed for candidate ${candidateId}:`, err.message);
  }

  if (!technicalAssigned && !hrRoundAssigned && !voiceAssigned) {
    throw new Error('Failed to assign candidate assessments.');
  }

  logger.info(`[Assessment] Assigned candidate ${candidateId}`);

  return {
    success: true,
    technicalAssigned,
    hrRoundAssigned,
    voiceAssigned,
    category
  };
}

// Manual re-assignment of a single assessment round (Technical or HR Round).
// Resets the latest assignment back to ASSIGNED without deleting history —
// previous attempts stay intact and the next start creates a new attempt row
// with an incremented attempt_number.
async function reassignCandidateAssessmentRound(candidateId, targetRole, assessmentType) {
  const type = String(assessmentType || '').toUpperCase();
  if (!['TECHNICAL', 'HR_ROUND'].includes(type)) {
    throw new Error('Select either Technical Round or HR Round.');
  }

  if (type === 'HR_ROUND') {
    const { rows: techRows } = await query(
      `SELECT att.score_percentage
       FROM candidate_assessment_attempts att
       JOIN candidate_assessment_assignments a
         ON a.id = att.assignment_id
       WHERE a.candidate_id = $1
         AND a.assessment_type = 'TECHNICAL'
         AND att.submitted_at IS NOT NULL
       ORDER BY a.round_number DESC, att.attempt_number DESC
       LIMIT 1`,
      [candidateId]
    );
    if (Number(techRows[0]?.score_percentage || 0) < TECHNICAL_PASSING_SCORE) {
      const err = new Error('HR Round can only be reassigned after the Technical Round is passed (50%).');
      err.statusCode = 403;
      throw err;
    }
  }

  const category = getCandidateAssessmentCategory(targetRole);

  const { rows: latestRows } = await query(
    `SELECT id, round_number
     FROM candidate_assessment_assignments
     WHERE candidate_id = $1 AND assessment_type = $2
     ORDER BY round_number DESC
     LIMIT 1`,
    [candidateId, type]
  );

  const latest = latestRows[0] || null;
  let assignmentId = latest?.id || null;
  let roundNumber = latest?.round_number || 1;

  if (assignmentId) {
    // Expire any open attempt so the next start builds a fresh question set
    // instead of resuming the previous in-progress attempt.
    await query(
      `UPDATE candidate_assessment_attempts
       SET status = 'EXPIRED'
       WHERE assignment_id = $1 AND status = 'IN_PROGRESS'`,
      [assignmentId]
    );

    await query(
      `UPDATE candidate_assessment_assignments
       SET status = 'ASSIGNED',
           assigned_at = NOW(),
           completed_at = NULL,
           updated_at = NOW(),
           category = COALESCE(category, $2)
       WHERE id = $1`,
      [assignmentId, type === 'TECHNICAL' ? category : null]
    );
  } else {
    const { rows: inserted } = await query(
      `INSERT INTO candidate_assessment_assignments
       (candidate_id, assessment_type, status, assigned_at, round_number, category)
       VALUES ($1, $2, 'ASSIGNED', NOW(), 1, $3)
       ON CONFLICT (candidate_id, assessment_type, round_number)
       DO UPDATE SET status = 'ASSIGNED',
                     assigned_at = NOW(),
                     completed_at = NULL,
                     updated_at = NOW()
       RETURNING id, round_number`,
      [candidateId, type, type === 'TECHNICAL' ? category : null]
    );
    assignmentId = inserted[0]?.id || null;
    roundNumber = inserted[0]?.round_number || 1;
  }

  if (type === 'TECHNICAL') {
    // Restore pre-onboarding pipeline state ONLY for candidates that were
    // never converted/selected — a selected/onboarded candidate must never be
    // silently un-selected or have ACTIVE employee status overwritten. The
    // fresh assigned_at already grants assessment access on its own.
    await query(
      `UPDATE employee_candidates
       SET interview_status = 'INTERVIEW_PENDING',
           converted_to_employee_id = NULL,
           updated_at = NOW()
       WHERE id = $1
         AND converted_to_employee_id IS NULL
         AND UPPER(COALESCE(interview_status, '')) NOT IN ('EMPLOYEE_CREATED', 'SELECTED', 'ONBOARDED')`,
      [candidateId]
    );

    await query(
      `UPDATE employees
       SET employee_status = 'ONBOARDING',
           activation_status = 'PENDING',
           updated_at = NOW()
       WHERE candidate_id = $1
         AND employee_status = 'ONBOARDING'`,
      [candidateId]
    );

    // The HR Round is sequential: it stays LOCKED until the latest Technical
    // Round is passed again. Attempts/history are preserved untouched.
    await query(
      `UPDATE candidate_assessment_assignments
       SET status = 'LOCKED',
           updated_at = NOW()
       WHERE candidate_id = $1
         AND assessment_type = 'HR_ROUND'
         AND status <> 'LOCKED'`,
      [candidateId]
    );
  }

  const { rows: attemptRows } = await query(
    `SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_attempt
     FROM candidate_assessment_attempts
     WHERE assignment_id = $1`,
    [assignmentId]
  );
  const nextAttemptNumber = attemptRows[0]?.next_attempt || 1;

  logger.info(`[Assessment] Reassigned ${type} for candidate ${candidateId} (assignment ${assignmentId}, next attempt ${nextAttemptNumber})`);

  return {
    success: true,
    assignmentType: type,
    assignmentId,
    roundNumber,
    attemptNumber: nextAttemptNumber,
    category: type === 'TECHNICAL' ? category : null
  };
}

function shuffleArray(items) {
  const result = [...items];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

  function normalizeOptions(options) {
    if (Array.isArray(options)) {
      return options.map((option, index) => ({
        text: String(
          typeof option === 'object' && option !== null
            ? option.text ?? option.value ?? ''
            : option
        ),
        originalKey: String(
          typeof option === 'object' && option !== null
            ? option.key ?? String.fromCharCode(65 + index)
            : String.fromCharCode(65 + index)
        )
      }));
    }

    return Object.entries(options || {}).map(([key, value]) => ({
      text: String(
        typeof value === 'object' && value !== null
          ? value.text ?? value.value ?? ''
          : value
      ),
      originalKey: key
    }));
  }



async function startTechnicalAssessment(userId, assignmentId) {
  const client = await getClient();

  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT a.*, c.target_role, c.current_designation, c.offered_designation
       FROM candidate_assessment_assignments a
       JOIN employee_candidates c ON c.id = a.candidate_id
       WHERE a.id = $1
         AND a.assessment_type IN ('TECHNICAL', 'HR_ROUND')
         AND EXISTS (
           SELECT 1 FROM employees e
           WHERE e.candidate_id = c.id
             AND e.user_id = $2
             AND (
               (e.employee_status = 'ONBOARDING' AND e.activation_status = 'PENDING')
               OR ${FRESH_PENDING_ASSIGNMENT_SQL('a')}
             )
         )
       FOR UPDATE OF a`,
      [assignmentId, userId]
    );

    const assignment = rows[0];

    if (!assignment) throw new Error('Assessment not available.');

    const assessmentType = String(assignment.assessment_type || 'TECHNICAL').toUpperCase();

    if (assessmentType === 'HR_ROUND') {
      const { rows: techRows } = await client.query(
        `SELECT att.score_percentage
         FROM candidate_assessment_attempts att
         JOIN candidate_assessment_assignments a
           ON a.id = att.assignment_id
         WHERE a.candidate_id = $1
           AND a.assessment_type = 'TECHNICAL'
           AND att.submitted_at IS NOT NULL
         ORDER BY a.round_number DESC, att.attempt_number DESC
         LIMIT 1`,
        [assignment.candidate_id]
      );
      const technicalPassed = Number(techRows[0]?.score_percentage || 0) >= TECHNICAL_PASSING_SCORE;
      if (!technicalPassed) {
        const err = new Error('HR Round is locked. Clear Technical Round first.');
        err.statusCode = 403;
        throw err;
      }
    }

    if (assignment.status === 'LOCKED') {
      throw new Error('This assessment is not yet available.');
    }

    if (!['ASSIGNED', 'IN_PROGRESS'].includes(assignment.status)) {
      throw new Error('This assessment is not available.');
    }

    const { rows: existing } = await client.query(
      `SELECT *
       FROM candidate_assessment_attempts
       WHERE assignment_id = $1 AND status = 'IN_PROGRESS'
       ORDER BY started_at DESC
       LIMIT 1
       FOR UPDATE`,
      [assignmentId]
    );

    if (existing.length) {
      const attempt = existing[0];

      const { rows: savedResponses } = await client.query(
        `SELECT question_id, selected_option
         FROM candidate_assessment_responses
         WHERE attempt_id = $1`,
        [attempt.id]
      );

      const savedAnswers = Object.fromEntries(
        savedResponses.map(response => [
          String(response.question_id),
          response.selected_option
        ])
      );

      await client.query('COMMIT');

      return {
        attemptId: attempt.id,
        assessmentType,
        totalQuestions: (attempt.questions_snapshot || []).length,
        questions: (attempt.questions_snapshot || []).map(q => ({
          id: q.id,
          question: q.question,
          options: q.options
        })),
        answers: savedAnswers,
        startedAt: attempt.started_at
      };
    }

    const attemptPassingScore = assessmentType === 'HR_ROUND'
      ? HR_ROUND_PASSING_SCORE
      : TECHNICAL_PASSING_SCORE;

    let selected = [];

    if (assessmentType === 'HR_ROUND') {
      // Find the five-candidate cohort using registration order so each
      // cohort member receives a distinct HR Round question set.
      const { rows: cohort } = await client.query(
        `WITH ranked_candidates AS (
           SELECT
             id,
             FLOOR(
               (ROW_NUMBER() OVER (ORDER BY created_at, id) - 1) / 5
             ) AS group_number
           FROM employee_candidates
         )
         SELECT id
         FROM ranked_candidates
         WHERE group_number = (
           SELECT group_number
           FROM ranked_candidates
           WHERE id = $1
         )`,
        [assignment.candidate_id]
      );

      const cohortIds = cohort.map(row => row.id);

      // Read question sets already used by other candidates in this cohort.
      const { rows: previousAttempts } = await client.query(
        `SELECT att.questions_snapshot
         FROM candidate_assessment_attempts att
         JOIN candidate_assessment_assignments aa
           ON aa.id = att.assignment_id
         WHERE aa.candidate_id = ANY($1::uuid[])
           AND aa.assessment_type = 'HR_ROUND'
           AND att.questions_snapshot IS NOT NULL`,
        [cohortIds]
      );

      const usedSets = new Set(
        previousAttempts.map(row => {
          const ids = (row.questions_snapshot || [])
            .map(q => String(q.id))
            .sort();
          return ids.join(',');
        })
      );

      // Load the complete shared HR Round question bank.
      const result = await client.query(
        `SELECT id, topic, question_text, options, correct_option
         FROM candidate_assessment_questions
         WHERE role_category = 'HR_ROUND'
           AND is_active = TRUE`
      );

      const questions = result.rows;

      if (questions.length < TOTAL_QUESTIONS) {
        throw new Error('Not enough active HR Round questions are available.');
      }

      // Generate a question set not already used by another cohort member.
      for (let i = 0; i < 100; i++) {
        const candidateSet = shuffleArray(questions).slice(0, TOTAL_QUESTIONS);
        const signature = candidateSet
          .map(q => String(q.id))
          .sort()
          .join(',');
        if (!usedSets.has(signature)) {
          selected = candidateSet;
          break;
        }
      }

      if (!selected) {
        throw new Error('Unable to generate a unique HR Round question set for this group.');
      }
    } else {
      // Resolve the question-bank category: prefer the stored assignment
      // category, then the candidate's role/designation. Never block the
      // candidate — unknown roles fall back to the BANKING bank.
      let category = normalizeAssessmentCategory(assignment.category);
      if (!category) {
        category = getCandidateAssessmentCategory(
          assignment.target_role ||
          assignment.offered_designation ||
          assignment.current_designation
        );
        await client.query(
          `UPDATE candidate_assessment_assignments
           SET category = $2, updated_at = NOW()
           WHERE id = $1`,
          [assignmentId, category]
        ).catch((catErr) => {
          logger.warn('[Assessment] Failed to persist assignment category:', catErr.message);
        });
      }

      // Exclude questions already shown in this candidate's previous attempts
      // so a re-assigned test always presents a fresh shuffled set.
      const { rows: prevAttempts } = await client.query(
        `SELECT questions_snapshot
         FROM candidate_assessment_attempts a
         JOIN candidate_assessment_assignments pa ON pa.id = a.assignment_id
         WHERE pa.candidate_id = $1 AND pa.assessment_type = 'TECHNICAL'`,
        [assignment.candidate_id]
      );
      const seenIds = new Set();
      for (const att of prevAttempts) {
        for (const q of (att.questions_snapshot || [])) {
          if (q && q.id) seenIds.add(String(q.id));
        }
      }
      const seenArr = [...seenIds];

      let questions = [];
      if (seenArr.length) {
        const { rows } = await client.query(
          `SELECT id, topic, question_text, options, correct_option
           FROM candidate_assessment_questions
           WHERE role_category = $1 AND is_active = TRUE
             AND id::text <> ALL($3::text[])
           ORDER BY RANDOM()
           LIMIT $2`,
          [category, TOTAL_QUESTIONS, seenArr]
        );
        questions = rows;
      }
      if (questions.length < TOTAL_QUESTIONS) {
        // Pool exhausted — fall back to the full bank rather than block the test.
        const { rows } = await client.query(
          `SELECT id, topic, question_text, options, correct_option
           FROM candidate_assessment_questions
           WHERE role_category = $1 AND is_active = TRUE
           ORDER BY RANDOM()
           LIMIT $2`,
          [category, TOTAL_QUESTIONS]
        );
        questions = rows;
      }

      if (questions.length < TOTAL_QUESTIONS) {
        throw new Error('Not enough active questions are available.');
      }

      selected = shuffleArray(questions).slice(0, TOTAL_QUESTIONS);
    }

    const snapshot = selected.map(q => {
      const shuffledOptions = shuffleArray(normalizeOptions(q.options));

      return {
        id: q.id,
        question: q.question_text,
        topic: q.topic,
        options: shuffledOptions.map((o, i) => ({
          key: String.fromCharCode(65 + i),
          text: o.text
        })),
        correct_option: String.fromCharCode(
          65 + shuffledOptions.findIndex(
            o => o.originalKey === String(q.correct_option)
          )
        )
      };
    });

    const { rows: attempts } = await client.query(
      `SELECT COALESCE(MAX(attempt_number), 0) + 1 AS next_attempt
       FROM candidate_assessment_attempts
       WHERE assignment_id = $1`,
      [assignmentId]
    );

    const { rows: created } = await client.query(
      `INSERT INTO candidate_assessment_attempts
       (assignment_id, attempt_number, questions_snapshot,
        total_questions, passing_score, status)
       VALUES ($1, $2, $3, $4, $5, 'IN_PROGRESS')
       RETURNING id, started_at`,
      [
        assignmentId,
        attempts[0].next_attempt,
        JSON.stringify(snapshot),
        TOTAL_QUESTIONS,
        attemptPassingScore
      ]
    );

    await client.query(
      `UPDATE candidate_assessment_assignments
       SET status = 'IN_PROGRESS', updated_at = NOW()
       WHERE id = $1`,
      [assignmentId]
    );

    await client.query('COMMIT');

    const attempt = created[0];

    return {
      attemptId: attempt.id,
      assessmentType,
      totalQuestions: snapshot.length,
      questions: snapshot.map(q => ({
        id: q.id,
        question: q.question,
        options: q.options
      })),
      answers: {},
      startedAt: attempt.started_at
    };

  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {}

    throw error;
  } finally {
    client.release();
  }
}


async function saveTechnicalAssessmentAnswer(
  userId,
  attemptId,
  questionId,
  selectedOption
) {
  const { rows } = await query(
    `SELECT a.id, a.questions_snapshot, a.started_at, a.status,
            (NOW() >= a.started_at +
              ($3::integer * INTERVAL '1 minute')) AS expired
     FROM candidate_assessment_attempts a
     JOIN candidate_assessment_assignments ca
       ON ca.id = a.assignment_id
     JOIN employees e ON e.candidate_id = ca.candidate_id
     WHERE a.id = $1
       AND e.user_id = $2
       AND ca.assessment_type IN ('TECHNICAL', 'HR_ROUND')
       AND (
         (e.employee_status = 'ONBOARDING' AND e.activation_status = 'PENDING')
         OR ${FRESH_PENDING_ASSIGNMENT_SQL('ca')}
       )
     LIMIT 1`,
    [attemptId, userId, DURATION_MINUTES]
  );

  const attempt = rows[0];

  if (!attempt || attempt.status !== 'IN_PROGRESS') {
    throw new Error('Assessment attempt is not available.');
  }

  if (attempt.expired) {
    throw new Error(
      'Assessment time is over. Your test must be submitted.'
    );
  }

  const snapshot = attempt.questions_snapshot || [];

  const question = snapshot.find(
    item => String(item.id) === String(questionId)
  );

  if (!question) {
    throw new Error('Invalid assessment question.');
  }

  const selected = String(selectedOption || '');
  const validOptions = (question.options || []).map(
    option => option.key
  );

  if (!validOptions.includes(selected)) {
    throw new Error('Invalid answer option.');
  }

  await query(
    `INSERT INTO candidate_assessment_responses
     (attempt_id, question_id, question_snapshot,
      selected_option, is_correct)
     VALUES ($1, $2, $3, $4, FALSE)
     ON CONFLICT (attempt_id, question_id)
     DO UPDATE SET
       selected_option = EXCLUDED.selected_option,
       question_snapshot = EXCLUDED.question_snapshot`,
    [
      attemptId,
      question.id,
      JSON.stringify({
        question: question.question,
        options: question.options
      }),
      selected
    ]
  );

  return { saved: true };
}


async function submitTechnicalAssessment(userId, attemptId, answers) {
  const client = await getClient();

  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT a.*, ca.candidate_id, ca.id AS assignment_id, ca.assessment_type
       FROM candidate_assessment_attempts a
       JOIN candidate_assessment_assignments ca
         ON ca.id = a.assignment_id
       WHERE a.id = $1
         AND ca.assessment_type IN ('TECHNICAL', 'HR_ROUND')
         AND EXISTS (
           SELECT 1
           FROM employees e
           WHERE e.candidate_id = ca.candidate_id
             AND e.user_id = $2
             AND (
               (e.employee_status = 'ONBOARDING' AND e.activation_status = 'PENDING')
               OR ${FRESH_PENDING_ASSIGNMENT_SQL('ca')}
             )
         )
       FOR UPDATE OF a, ca`,
      [attemptId, userId]
    );

    const attempt = rows[0];

    if (!attempt) throw new Error('Attempt not found.');

    if (attempt.status !== 'IN_PROGRESS') {
      throw new Error('This attempt has already been submitted.');
    }

    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
      throw new Error('Invalid assessment answers.');
    }

    const startedAt = new Date(attempt.started_at).getTime();
    const expiresAt = startedAt + DURATION_MINUTES * 60 * 1000;
    const expired = Date.now() >= expiresAt;

    const snapshot = attempt.questions_snapshot || [];

    const { rows: savedResponses } = await client.query(
      `SELECT question_id, selected_option
       FROM candidate_assessment_responses
       WHERE attempt_id = $1`,
      [attemptId]
    );

    const savedAnswers = Object.fromEntries(
      savedResponses.map(response => [
        String(response.question_id),
        response.selected_option
      ])
    );

    // Ignore answers submitted after the deadline.
    const finalAnswers = expired
      ? savedAnswers
      : { ...savedAnswers, ...answers };

    let correct = 0;

    for (const question of snapshot) {
      const selectedValue = String(
        finalAnswers[question.id] || ''
      );

      const validOptions = (question.options || [])
        .map(option => option.key);

      const selected = validOptions.includes(selectedValue)
        ? selectedValue
        : '';

      const isCorrect = selected !== ''
        && selected === question.correct_option;

      if (isCorrect) correct++;

      await client.query(
        `INSERT INTO candidate_assessment_responses
         (attempt_id, question_id, question_snapshot,
          selected_option, is_correct)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (attempt_id, question_id)
         DO UPDATE SET
           selected_option = EXCLUDED.selected_option,
           is_correct = EXCLUDED.is_correct`,
        [
          attemptId,
          question.id,
          JSON.stringify({
            question: question.question,
            options: question.options
          }),
          selected || null,
          isCorrect
        ]
      );
    }

    const score = snapshot.length
      ? Number(((correct / snapshot.length) * 100).toFixed(2))
      : 0;

    const assessmentType = String(attempt.assessment_type || 'TECHNICAL').toUpperCase();
    const passingScore = assessmentType === 'HR_ROUND'
      ? HR_ROUND_PASSING_SCORE
      : TECHNICAL_PASSING_SCORE;
    const passed = score >= passingScore;

    await client.query(
      `UPDATE candidate_assessment_attempts
       SET correct_answers = $1,
           score_percentage = $2,
           status = 'COMPLETED',
           submitted_at = NOW()
       WHERE id = $3`,
      [correct, score, attemptId]
    );

    await client.query(
      `UPDATE candidate_assessment_assignments
       SET status = $1,
           completed_at = NOW(),
           updated_at = NOW()
       WHERE id = $2`,
      [
        passed ? 'PASSED' : 'FAILED',
        attempt.assignment_id
      ]
    );

    let combinedResult = null;

    if (passed && assessmentType === 'TECHNICAL') {
      // Unlock the HR Round once the Technical Round is passed.
      await client.query(
        `UPDATE candidate_assessment_assignments
         SET status = 'ASSIGNED',
             assigned_at = NOW(),
             completed_at = NULL,
             updated_at = NOW()
         WHERE candidate_id = $1
           AND assessment_type = 'HR_ROUND'
           AND status = 'LOCKED'`,
        [attempt.candidate_id]
      );
    } else if (passed && assessmentType === 'HR_ROUND') {
      const { rows: combinedRows } = await client.query(
        `SELECT
           a.assessment_type,
           a.round_number,
           att.correct_answers,
           att.total_questions,
           att.score_percentage,
           att.submitted_at
         FROM candidate_assessment_assignments a
         JOIN candidate_assessment_attempts att
           ON att.assignment_id = a.id
         WHERE a.candidate_id = $1
           AND a.assessment_type IN ('TECHNICAL', 'HR_ROUND')
           AND att.submitted_at IS NOT NULL`,
        [attempt.candidate_id]
      );

      const technical = combinedRows
        .filter(row => row.assessment_type === 'TECHNICAL')
        .sort((a, b) => Number(b.round_number) - Number(a.round_number))[0];
      const hrRound = combinedRows
        .filter(row => row.assessment_type === 'HR_ROUND')
        .sort((a, b) => Number(b.round_number) - Number(a.round_number))[0];

      if (technical && hrRound) {
        const technicalCorrect = Number(technical.correct_answers || 0);
        const technicalTotal = Number(technical.total_questions || TOTAL_QUESTIONS);
        const hrCorrect = Number(hrRound.correct_answers || 0);
        const hrTotal = Number(hrRound.total_questions || TOTAL_QUESTIONS);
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
          passingScore: FINAL_PASSING_SCORE,
          passed:
            technicalPercentage >= TECHNICAL_PASSING_SCORE &&
            hrPercentage >= HR_ROUND_PASSING_SCORE &&
            percentage >= FINAL_PASSING_SCORE
        };
      }
    }

    // Auto-reject candidates who fail the technical test so they appear
    // under the Rejected tab in HR / Super Admin candidate pipelines.
    // The candidate record is preserved (never deleted).
    if (!passed && assessmentType === 'TECHNICAL') {
      await client.query(
        `UPDATE employee_candidates
         SET interview_status = 'REJECTED',
             interview_feedback = COALESCE(interview_feedback, '') ||
               CASE WHEN COALESCE(interview_feedback, '') = '' THEN '' ELSE E'\n' END ||
               'Auto-rejected: Technical assessment score ' || $2::text || '% (below 50% passing mark).',
             updated_at = NOW()
         WHERE id = $1`,
        [attempt.candidate_id, score]
      ).catch((e) => logger.warn('[Assessment] candidate reject update warning:', e.message));
    }

    await client.query('COMMIT');

    return {
      totalQuestions: snapshot.length,
      correctAnswers: correct,
      scorePercentage: score,
      passingScore,
      passed,
      expired,
      combinedResult
    };

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}


module.exports = {
  assignCandidateAssessments,
  reassignCandidateAssessmentRound,
  getCandidateAssessmentCategory,
  ASSESSMENT_PENDING_CUTOFF,
  PENDING_ASSESSMENT_EXISTS_SQL,
  CANDIDATE_ALREADY_ONBOARDED_SQL,
  startTechnicalAssessment,
  submitTechnicalAssessment,
  saveTechnicalAssessmentAnswer
};
