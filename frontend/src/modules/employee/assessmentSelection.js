// Pure helpers for CandidateMyAssessment — kept JSX-free so they can be
// unit-tested with plain Node.

export const PASSED_SCORE = 50;

const byLatestRound = (a, b) =>
  (Number(b.round_number) || 0) - (Number(a.round_number) || 0) ||
  new Date(b.assigned_at || 0).getTime() - new Date(a.assigned_at || 0).getTime();

export const sortByLatestRound = (items) => [...items].sort(byLatestRound);

export const getLatestByType = (assessments, type) =>
  sortByLatestRound(
    (assessments || []).filter(a => a.assessment_type === type)
  )[0] || null;

// Score of the assignment's latest SUBMITTED attempt. The /my-assessments
// payload exposes `latest_submitted_score` (latest attempt with
// submitted_at IS NOT NULL); fall back to the latest attempt's own score
// when it happens to be the submitted one.
const latestSubmittedScore = (assignment) => {
  if (assignment.latest_submitted_score !== null &&
      assignment.latest_submitted_score !== undefined) {
    return Number(assignment.latest_submitted_score);
  }
  if (assignment.submitted_at && assignment.score_percentage !== null &&
      assignment.score_percentage !== undefined) {
    return Number(assignment.score_percentage);
  }
  return null;
};

// Mirrors the backend HR-Round gate in startTechnicalAssessment: the latest
// submitted Technical attempt (highest round_number, then latest attempt)
// must score >= 50. A newer ASSIGNED/IN_PROGRESS round with no submitted
// attempt must NOT mask an earlier PASS — e.g. a re-exam approved after a
// pass keeps HR Round accessible until the re-exam itself is submitted.
export const getTechnicalAssessmentState = (assessments) => {
  const technical = sortByLatestRound(
    (assessments || []).filter(a => a.assessment_type === 'TECHNICAL')
  );

  const latestSubmitted = technical.find(a => latestSubmittedScore(a) !== null);

  return {
    latestItem: technical[0] || null,
    passed: latestSubmitted !== undefined &&
      latestSubmitted !== null &&
      latestSubmittedScore(latestSubmitted) >= PASSED_SCORE
  };
};
