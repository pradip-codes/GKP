const { query } = require('../../config/database');

const candidateOnboardingGuard = async (req, res, next) => {
  try {
    if (!['EMPLOYEE', 'CANDIDATE'].includes(String(req.user?.role || '').toUpperCase())) {
      return next();
    }

    const employee = req.employee;

    const isPendingCandidate =
      Boolean(employee?.candidate_id) &&
      String(employee.employee_status || '').toUpperCase() === 'ONBOARDING' &&
      String(employee.activation_status || '').toUpperCase() === 'PENDING';

    if (!isPendingCandidate) {
      return next();
    }

    // Only lock candidates who actually have an assessment assignment AND
    // have not already been onboarded by HR. Older pending candidates and
    // HR-converted employees keep access to their normal employee APIs.
    const { rows: [ar] } = await query(
      `SELECT
         EXISTS(
           SELECT 1 FROM candidate_assessment_assignments
           WHERE candidate_id = $1
         ) AS has_assignment,
         EXISTS(
           SELECT 1 FROM employee_candidates
           WHERE id = $1
             AND (
               interview_status = 'EMPLOYEE_CREATED'
               OR converted_to_employee_id IS NOT NULL
             )
         ) AS already_onboarded`,
      [employee.candidate_id]
    ).catch(() => ({ rows: [{ has_assignment: false, already_onboarded: false }] }));

    if (!ar?.has_assignment || ar?.already_onboarded) {
      return next();
    }

    return res.status(403).json({
      success: false,
      code: 'CANDIDATE_ONBOARDING_PENDING',
      message: 'Complete your recruitment assessments and wait for HR onboarding.'
    });
  } catch (error) {
    console.error('[Candidate Onboarding Guard]', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to verify employee onboarding status.'
    });
  }
};

module.exports = candidateOnboardingGuard;
