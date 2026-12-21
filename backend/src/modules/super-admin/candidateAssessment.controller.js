const { query } = require('../../config/database');
const {
  reassignCandidateAssessmentRound
} = require('../public/candidate-assessment.service');

exports.approveReExam = async (req, res) => {
  try {
    const { candidateId } = req.params;
    const { reason } = req.body || {};

    if (!reason || !String(reason).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Re-exam reason is required.'
      });
    }

    const { rows: candidates } = await query(
      `SELECT id, target_role
       FROM employee_candidates
       WHERE id = $1`,
      [candidateId]
    );

    if (!candidates.length) {
      return res.status(404).json({
        success: false,
        message: 'Candidate not found.'
      });
    }

    const candidate = candidates[0];

    const { rows: previous } = await query(
      `SELECT id, round_number, status
       FROM candidate_assessment_assignments
       WHERE candidate_id = $1
         AND assessment_type = 'TECHNICAL'
       ORDER BY round_number DESC
       LIMIT 1`,
      [candidateId]
    );

    const previousAssignment = previous[0] || null;

    // Idempotency: a re-exam that is already assigned/in-progress must not
    // spawn unlimited duplicate rounds on repeated approvals.
    if (previousAssignment && ['ASSIGNED', 'IN_PROGRESS'].includes(String(previousAssignment.status || '').toUpperCase())) {
      return res.status(409).json({
        success: false,
        message: 'A re-exam is already pending for this candidate.'
      });
    }

    const nextRound = Number(previousAssignment?.round_number || 0) + 1;

    const client = await require('../../config/database').getClient();

    try {
      await client.query('BEGIN');

      await client.query(
        `UPDATE candidate_assessment_assignments
         SET status = 'COMPLETED',
             completed_at = NOW(),
             updated_at = NOW()
         WHERE candidate_id = $1
           AND assessment_type = 'TECHNICAL'
           AND status IN ('ASSIGNED', 'IN_PROGRESS')`,
        [candidateId]
      );

      const { rows: inserted } = await client.query(
        `INSERT INTO candidate_assessment_assignments
         (candidate_id, assessment_type, status, assigned_at,
          round_number)
         VALUES ($1, 'TECHNICAL', 'ASSIGNED', NOW(), $2)
         RETURNING id`,
        [candidateId, nextRound]
      );

      const newAssignment = inserted[0];

      await client.query(
        `INSERT INTO candidate_assessment_reexam_authorizations
         (candidate_id, previous_assignment_id, new_assignment_id,
          assessment_type, round_number, approved_by, reason)
         VALUES ($1, $2, $3, 'TECHNICAL', $4, $5, $6)`,
        [
          candidateId,
          previousAssignment?.id || null,
          newAssignment.id,
          nextRound,
          req.user.id,
          String(reason).trim()
        ]
      );

      await client.query('COMMIT');

      return res.json({
        success: true,
        message: 'Re-exam approved successfully.',
        data: {
          roundNumber: nextRound,
          assignmentId: newAssignment.id
        }
      });
    } catch (error) {
      await client.query('ROLLBACK');
      // Concurrent approvals race past the pre-check above; the second one
      // loses on UNIQUE(candidate_id, assessment_type, round_number).
      if (error && error.code === '23505') {
        return res.status(409).json({
          success: false,
          message: 'A re-exam is already pending for this candidate.'
        });
      }
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('[Super Admin Approve Re-Exam]', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to approve candidate re-exam.'
    });
  }
};

exports.listAssessments = async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT
         c.id AS candidate_id,
         c.full_name,
         c.reference_code,
         c.target_role,
         a.id AS assignment_id,
         a.assessment_type,
         a.status AS assessment_status,
         a.round_number,
         a.assigned_at,
         latest.score_percentage,
         latest.correct_answers,
         latest.total_questions,
         latest.submitted_at
       FROM employee_candidates c
       LEFT JOIN LATERAL (
         SELECT *
         FROM candidate_assessment_assignments
         WHERE candidate_id = c.id
           AND assessment_type = 'TECHNICAL'
         ORDER BY round_number DESC
         LIMIT 1
       ) a ON TRUE
       LEFT JOIN LATERAL (
         SELECT
           score_percentage,
           correct_answers,
           total_questions,
           submitted_at
         FROM candidate_assessment_attempts
         WHERE assignment_id = a.id
         ORDER BY attempt_number DESC
         LIMIT 1
       ) latest ON TRUE
       ORDER BY c.created_at DESC`
    );

    return res.json({
      success: true,
      data: rows
    });
  } catch (error) {
    console.error('[Super Admin Assessment List]', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load candidate assessments.'
    });
  }
};


exports.getCandidateResults = async (req, res) => {
  try {
    const { candidateId } = req.params;

    const { rows: candidates } = await query(
      `SELECT id, full_name, reference_code, target_role
       FROM employee_candidates
       WHERE id = $1`,
      [candidateId]
    );

    if (!candidates.length) {
      return res.status(404).json({
        success: false,
        message: 'Candidate not found.'
      });
    }

    const { rows } = await query(
      `SELECT
         a.id AS assignment_id,
         a.assessment_type,
         a.status AS assignment_status,
         a.round_number,
         a.assigned_at,
         t.id AS attempt_id,
         t.attempt_number,
         t.correct_answers,
         t.total_questions,
         t.score_percentage,
         t.passing_score,
         t.status AS attempt_status,
         t.started_at,
         t.submitted_at,
         t.questions_snapshot
       FROM candidate_assessment_assignments a
       LEFT JOIN candidate_assessment_attempts t
         ON t.assignment_id = a.id
       WHERE a.candidate_id = $1
         AND a.assessment_type IN ('TECHNICAL', 'HR_ROUND')
       ORDER BY
         CASE a.assessment_type
           WHEN 'TECHNICAL' THEN 1
           WHEN 'HR_ROUND' THEN 2
           ELSE 3
         END,
         a.round_number,
         t.attempt_number`,
      [candidateId]
    );

    const attempts = rows
      .filter(row => row.attempt_id)
      .map(row => ({
        ...row,
        correct_answers: Number(row.correct_answers || 0),
        total_questions: Number(row.total_questions || 0),
        score_percentage: Number(row.score_percentage || 0),
        passing_score: Number(row.passing_score || 0)
      }));

    // Fetch saved responses for all historical attempts.
    const attemptIds = attempts.map(item => item.attempt_id);

    let responseRows = [];
    let explanationRows = [];

    if (attemptIds.length) {
      const { rows } = await query(
        `SELECT
          attempt_id,
          question_id,
          selected_option,
          is_correct
        FROM candidate_assessment_responses
        WHERE attempt_id = ANY($1::uuid[])`,
        [attemptIds]
      );

      responseRows = rows;

      const questionIds = [
        ...new Set(
          attempts.flatMap(item =>
            (item.questions_snapshot || []).map(q => String(q.id))
          )
        )
      ];

      if (questionIds.length) {
        const { rows: explanations } = await query(
          `SELECT id, explanation
          FROM candidate_assessment_questions
          WHERE id = ANY($1::uuid[])`,
          [questionIds]
        );

        explanationRows = explanations;
      }
    }

    const responseMap = new Map(
      responseRows.map(row => [
        `${row.attempt_id}_${row.question_id}`,
        row
      ])
    );

    const explanationMap = new Map(
      explanationRows.map(row => [
        String(row.id),
        row.explanation
      ])
    );

    // Build question-by-question review for every historical attempt.
    const reviewedAttempts = attempts.map(attempt => ({
      ...attempt,
      questionReview: (attempt.questions_snapshot || []).map(question => {
        const response = responseMap.get(
          `${attempt.attempt_id}_${question.id}`
        );

        const options = question.options || [];

        const selectedOption = response?.selected_option || null;
        const correctOption = question.correct_option;

        return {
          questionId: question.id,
          question: question.question,
          options,
          selectedOption,
          correctOption,
          selectedAnswer:
            options.find(o => o.key === selectedOption)?.text || null,
          correctAnswer:
            options.find(o => o.key === correctOption)?.text || null,
          isCorrect: response?.is_correct === true,
          explanation: explanationMap.get(String(question.id)) || null,
          unanswered: !selectedOption
        };
      })
    }));

    const latestSubmitted = (type) =>
      attempts
        .filter(item =>
          item.assessment_type === type && item.submitted_at
        )
        .sort((a, b) =>
          Number(b.round_number) - Number(a.round_number) ||
          Number(b.attempt_number) - Number(a.attempt_number)
        )[0] || null;

    const technical = latestSubmitted('TECHNICAL');
    const hrRound = latestSubmitted('HR_ROUND');

    let combinedResult = null;

    if (technical && hrRound) {
      const technicalCorrect = Number(technical.correct_answers || 0);
      const technicalTotal = Number(technical.total_questions || 20);

      const hrCorrect = Number(hrRound.correct_answers || 0);
      const hrTotal = Number(hrRound.total_questions || 20);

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

    return res.json({
      success: true,
      data: {
        candidate: candidates[0],
        attempts: reviewedAttempts,
        combinedResult
      }
    });
  } catch (error) {
    console.error('[Super Admin Candidate Results]', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to load candidate assessment results.'
    });
  }
};

exports.reassignTests = async (req, res) => {
  try {
    const { candidateId } = req.params;

    const { assessmentType } = req.body || {};
    const type = String(assessmentType || '').toUpperCase();

    if (!['TECHNICAL', 'HR_ROUND'].includes(type)) {
      return res.status(400).json({
        success: false,
        message: 'Select either Technical Round or HR Round.'
      });
    }

    const { rows } = await query(
      `SELECT id, target_role
       FROM employee_candidates
       WHERE id = $1`,
      [candidateId]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Candidate not found.'
      });
    }

    const candidate = rows[0];

    const result = await reassignCandidateAssessmentRound(
      candidateId,
      candidate.target_role,
      type
    );

    return res.json({
      success: true,
      message: `${type === 'TECHNICAL' ? 'Technical' : 'HR'} Round reassigned successfully.`,
      data: result
    });
  } catch (error) {
    console.error('[Super Admin Reassign Candidate Tests]', error);

    return res.status(500).json({
      success: false,
      message: error.message || 'Unable to reassign candidate tests.'
    });
  }
};

module.exports = {
  approveReExam: exports.approveReExam,
  listAssessments: exports.listAssessments,
  getCandidateResults: exports.getCandidateResults,
  reassignTests: exports.reassignTests
};
