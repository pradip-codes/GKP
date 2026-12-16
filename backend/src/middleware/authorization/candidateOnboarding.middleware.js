const { query } = require('../../config/database');
const {
  ASSESSMENT_PENDING_CUTOFF,
  PENDING_ASSESSMENT_EXISTS_SQL,
  CANDIDATE_ALREADY_ONBOARDED_SQL
} = require('../../modules/public/candidate-assessment.service');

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

    // Only NEW candidates (post-cutoff registration or HR re-assign) with an
    // uncompleted assessment AND not yet onboarded are locked to
    // /my-assessment. Old candidates and ACTIVE employees keep access to
    // their normal employee APIs.
    const { rows: [ar] } = await query(
      `SELECT
         ${PENDING_ASSESSMENT_EXISTS_SQL} AS has_assignment,
         ${CANDIDATE_ALREADY_ONBOARDED_SQL} AS already_onboarded`,
      [employee.candidate_id, ASSESSMENT_PENDING_CUTOFF]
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
