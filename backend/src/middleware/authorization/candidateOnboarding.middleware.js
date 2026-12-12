
const candidateOnboardingGuard = (req, res, next) => {
  try {
    if (String(req.user?.role || '').toUpperCase() !== 'EMPLOYEE') {
      return next();
    }

    const employee = req.employee;

    const isPendingCandidate =
      Boolean(employee?.candidate_id) &&
      String(employee.employee_status || '').toUpperCase() === 'ONBOARDING' &&
      String(employee.activation_status || '').toUpperCase() === 'PENDING';

    if (isPendingCandidate) {
      return res.status(403).json({
        success: false,
        code: 'CANDIDATE_ONBOARDING_PENDING',
        message: 'Complete your recruitment assessments and wait for HR onboarding.'
      });
    }

    return next();
  } catch (error) {
    console.error('[Candidate Onboarding Guard]', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to verify employee onboarding status.'
    });
  }
};

module.exports = candidateOnboardingGuard;
