const { query } = require('../../config/database');

const candidateOnboardingGuard = async (req, res, next) => {
  try {
    if (String(req.user?.role || '').toUpperCase() !== 'EMPLOYEE') {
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

    // Only lock candidates who actually have an assessment assignment.
    // Older pending candidates (registered before the assessment feature)
    // keep access to their normal employee APIs.
    const { rows: [ar] } = await query(
      `SELECT EXISTS(
         SELECT 1 FROM candidate_assessment_assignments
         WHERE candidate_id = $1
       ) AS has`,
      [employee.candidate_id]
    ).catch(() => ({ rows: [{ has: false }] }));

    if (!ar?.has) {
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
