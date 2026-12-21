import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLatestByType,
  getTechnicalAssessmentState,
  sortByLatestRound
} from './assessmentSelection.js';

const tech = (over = {}) => ({
  id: 't1',
  assessment_type: 'TECHNICAL',
  status: 'ASSIGNED',
  round_number: 1,
  assigned_at: '2026-01-01T00:00:00Z',
  score_percentage: null,
  submitted_at: null,
  latest_submitted_score: null,
  ...over
});

test('latestByType picks highest round_number, then newest assigned_at', () => {
  const items = [
    tech({ id: 'r1', round_number: 1, assigned_at: '2026-01-01T00:00:00Z' }),
    tech({ id: 'r2', round_number: 2, assigned_at: '2026-01-02T00:00:00Z' })
  ];
  assert.equal(getLatestByType(items, 'TECHNICAL').id, 'r2');
  assert.equal(sortByLatestRound(items)[0].id, 'r2');
});

test('old FAILED round does not mask newer ASSIGNED round for display', () => {
  const { latestItem } = getTechnicalAssessmentState([
    tech({ id: 'r1', round_number: 1, status: 'FAILED', latest_submitted_score: 30 }),
    tech({ id: 'r2', round_number: 2, round_number: 2, status: 'ASSIGNED', assigned_at: '2026-02-01T00:00:00Z' })
  ]);
  assert.equal(latestItem.id, 'r2');
});

test('re-exam approved after PASS keeps HR Round eligible (backend parity)', () => {
  // Round 1 passed; round 2 re-exam approved but not yet submitted.
  // Backend startTechnicalAssessment uses the latest SUBMITTED attempt,
  // so HR Round must remain unlocked in the UI as well.
  const { passed } = getTechnicalAssessmentState([
    tech({ id: 'r1', round_number: 1, status: 'PASSED', latest_submitted_score: 80 }),
    tech({ id: 'r2', round_number: 2, status: 'ASSIGNED', assigned_at: '2026-03-01T00:00:00Z' })
  ]);
  assert.equal(passed, true);
});

test('newer submitted FAILED round overrides earlier PASS', () => {
  const { passed } = getTechnicalAssessmentState([
    tech({ id: 'r1', round_number: 1, status: 'PASSED', latest_submitted_score: 80 }),
    tech({ id: 'r2', round_number: 2, status: 'FAILED', latest_submitted_score: 40 })
  ]);
  assert.equal(passed, false);
});

test('in-progress newer attempt does not hide earlier submitted PASS', () => {
  // Round 2 attempt 2 is IN_PROGRESS (latest_attempt score/submitted null),
  // but attempt 1 was submitted and passed — backend still sees it.
  const { passed } = getTechnicalAssessmentState([
    tech({
      id: 'r2',
      round_number: 2,
      status: 'IN_PROGRESS',
      score_percentage: null,
      submitted_at: null,
      latest_submitted_score: 75
    })
  ]);
  assert.equal(passed, true);
});

test('fallback uses latest attempt score when it is the submitted one', () => {
  const { passed } = getTechnicalAssessmentState([
    tech({
      status: 'PASSED',
      score_percentage: 60,
      submitted_at: '2026-01-05T00:00:00Z',
      latest_submitted_score: null
    })
  ]);
  assert.equal(passed, true);
});

test('no technical assessments or all unsubmitted -> not passed', () => {
  assert.equal(getTechnicalAssessmentState([]).passed, false);
  assert.equal(
    getTechnicalAssessmentState([tech({ status: 'ASSIGNED' })]).passed,
    false
  );
  assert.equal(
    getTechnicalAssessmentState([
      tech({ status: 'FAILED', latest_submitted_score: 20 })
    ]).passed,
    false
  );
});
