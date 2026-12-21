
import React, { useEffect, useState, useCallback, useRef } from 'react';
import api from '../../services/api';
import { getTechnicalAssessmentState } from './assessmentSelection';
import './CandidateMyAssessment.css';

const DURATION_SECONDS = 10 * 60;

const CandidateMyAssessment = () => {
  const [assessments, setAssessments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(600);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const submittingRef = useRef(false);

  const loadAssessments = useCallback(async () => {
    try {
      setLoading(true);
      setError('');

      const response = await api.get('/auth/my-assessments', {
        skipCache: true
      });

      setAssessments(response.data?.assessments || []);
    } catch (err) {
      setError(
        err.response?.data?.message ||
        'Unable to load your assessments. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAssessments();
  }, [loadAssessments]);

    const saveAnswer = async (questionId, selectedOption) => {
    if (!attempt) return;

    try {
        await api.post(
        `/auth/my-assessments/attempts/${attempt.attemptId}/answer`,
        { questionId, selectedOption }
        );
    } catch (err) {
        setError(
        err.response?.data?.message ||
        'Unable to save your answer. Please check your connection.'
        );
    }
    };

  const startAssessment = async (assignmentId) => {
    try {
      setError('');

      const response = await api.post(
        `/auth/my-assessments/${assignmentId}/start`
      );

      const data = response.data?.data;

      if (!data?.attemptId || !Array.isArray(data.questions)) {
        throw new Error('Invalid assessment response from server.');
      }

      setAnswers(data.answers || {});
      setCurrentQuestion(0);
      setResult(null);
      setAttempt(data);
    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.message ||
        'Unable to start assessment.'
      );
      await loadAssessments();
    }
  };


const submitAssessment = async (automatic = false) => {
    if (!attempt || submittingRef.current) return;

    if (
    !automatic &&
    !window.confirm('Are you sure you want to submit your assessment?')
    ) {
    return;
    }

    submittingRef.current = true;

  try {
    setSubmitting(true);

    const response = await api.post(
      `/auth/my-assessments/attempts/${attempt.attemptId}/submit`,
      { answers: answersRef.current }
    );

    setResult(response.data?.data || null);
    setAttempt(null);
    setAnswers({});
    setRemainingSeconds(600);
    await loadAssessments();
  } catch (err) {
    setError(
      err.response?.data?.message ||
      'Unable to submit assessment. Please try again.'
    );
  } finally {
    setSubmitting(false);
  }
};

useEffect(() => {
  if (!attempt?.startedAt) return;

  const updateTimer = () => {
    const deadline =
      new Date(attempt.startedAt).getTime() +
      DURATION_SECONDS * 1000;

    const remaining = Math.max(
      0,
      Math.ceil((deadline - Date.now()) / 1000)
    );

    setRemainingSeconds(remaining);

    if (remaining <= 0) {
      submitAssessment(true);
    }
  };

  updateTimer();

  const timer = setInterval(updateTimer, 1000);

  return () => clearInterval(timer);
}, [attempt?.attemptId, attempt?.startedAt]);

useEffect(() => {
  if (!attempt?.attemptId) return;

  const handleVisibilityChange = () => {
    if (document.hidden) {
      submitAssessment(true);
    }
  };

  const handleBlur = () => {
    submitAssessment(true);
  };

  document.addEventListener(
    'visibilitychange',
    handleVisibilityChange
  );

  window.addEventListener('blur', handleBlur);

  return () => {
    document.removeEventListener(
      'visibilitychange',
      handleVisibilityChange
    );

    window.removeEventListener('blur', handleBlur);
  };
}, [attempt?.attemptId]);

  const getTitle = (type) => {
    if (type === 'TECHNICAL') return 'Technical Assessment';
    if (type === 'HR_ROUND') return 'HR Round Assessment';
    if (type === 'AI_VOICE') return 'AI Voice Assessment';
    return type?.replaceAll('_', ' ') || 'Assessment';
  };

  const getStatus = (status) => {
    const labels = {
      LOCKED: 'Locked',
      ASSIGNED: 'Assigned',
      IN_PROGRESS: 'In Progress',
      COMPLETED: 'Completed',
      PASSED: 'Passed',
      FAILED: 'Failed'
    };

    return labels[status] || status;
  };

  // Latest round wins for display; pass/fail mirrors the backend's
  // authoritative latest-submitted-attempt rule so a newer unsubmitted
  // round (e.g. an approved re-exam) cannot mask an earlier PASS.
  const { passed: technicalPassed } = getTechnicalAssessmentState(assessments);

  if (loading) {
    return (
      <div className="candidate-assessment-page">
        <div className="candidate-assessment-loading">
          Loading your assessments...
        </div>
      </div>
    );
  }

  if (attempt) {
    const question = attempt.questions[currentQuestion];
    const total = attempt.questions.length;
    const minutes = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
    const seconds = String(remainingSeconds % 60).padStart(2, '0');

    if (!question) {
      return (
        <div className="candidate-assessment-page">
          <div className="candidate-assessment-message error">
            No questions were received. Please contact HR.
          </div>
        </div>
      );
    }

    return (
      <div className="candidate-assessment-page">
        <div className="candidate-assessment-header">
            <div>
                <h1>{attempt.assessmentType === 'HR_ROUND' ? 'HR Round Assessment' : 'Technical Assessment'}</h1>
                <p>Answer all 20 questions and submit when you are ready.</p>
            </div>
            <div
              className={`candidate-assessment-timer${remainingSeconds <= 60 ? ' danger' : ''}`}
              title="Time remaining — the test auto-submits at 00:00"
            >
              {minutes}:{seconds}
            </div>
        </div>
        <div className="candidate-assessment-card">
          <div className="candidate-assessment-card-top">
            <strong>Question {currentQuestion + 1} of {total}</strong>
            <span>
              {Object.keys(answers).length} / {total} answered
            </span>
          </div>

          <div className="candidate-assessment-progress">
            <div
              style={{ width: `${((currentQuestion + 1) / total) * 100}%` }}
            />
          </div>

          <h2>{question.question}</h2>

          <div className="candidate-assessment-options">
            {question.options.map(option => (
              <label
                key={option.key}
                className={`candidate-assessment-option ${
                  answers[question.id] === option.key ? 'selected' : ''
                }`}
              >
                <input
                  type="radio"
                  name={`question-${question.id}`}
                  value={option.key}
                  checked={answers[question.id] === option.key}
                  onChange={() => {
                    setAnswers(previous => ({
                        ...previous,
                        [question.id]: option.key
                    }));
                    saveAnswer(question.id, option.key);
                }}
                />
                <span>{option.key}. {option.text}</span>
              </label>
            ))}
          </div>

          <div className="candidate-assessment-question-nav">
            <button
              type="button"
              disabled={currentQuestion === 0}
              onClick={() => setCurrentQuestion(value => value - 1)}
            >
              Previous
            </button>

            {currentQuestion < total - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentQuestion(value => value + 1)}
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={submitAssessment}
              >
                {submitting ? 'Submitting...' : 'Submit Assessment'}
              </button>
            )}
          </div>

          <div className="candidate-assessment-question-grid">
            {attempt.questions.map((item, index) => (
              <button
                type="button"
                key={item.id}
                className={[
                  currentQuestion === index ? 'active' : '',
                  answers[item.id] ? 'answered' : ''
                ].join(' ')}
                onClick={() => setCurrentQuestion(index)}
              >
                {index + 1}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="candidate-assessment-page">
      <div className="candidate-assessment-header">
        <div>
          <h1>My Assessment</h1>
          <p>Complete your assigned assessments to proceed with recruitment.</p>
        </div>
      </div>

      {error && (
        <div className="candidate-assessment-message error">{error}</div>
      )}

      {result && (
        <div className="candidate-assessment-message">
          <h2>{result.passed ? 'Assessment Passed!' : 'Assessment Not Passed'}</h2>
          <p>
            Score: <strong>{result.scorePercentage}%</strong>
            {' '}({result.correctAnswers}/{result.totalQuestions})
          </p>
          <p>Required passing score: {result.passingScore}%</p>

          {result.combinedResult && (
            <div className="candidate-assessment-combined-result">
              <h3>Final Assessment Score</h3>
              <p>
                Technical Test:{' '}
                <strong>
                  {result.combinedResult.technicalCorrect}/
                  {result.combinedResult.technicalTotal}
                </strong>
              </p>
              <p>
                HR Round:{' '}
                <strong>
                  {result.combinedResult.hrCorrect}/
                  {result.combinedResult.hrTotal}
                </strong>
              </p>
              <h3>
                Total Score: {result.combinedResult.totalCorrect}/
                {result.combinedResult.totalQuestions}
              </h3>
              <p>
                Overall Percentage:{' '}
                <strong>{result.combinedResult.percentage}%</strong>
              </p>
            </div>
          )}

          <p>Your result has been recorded. HR will review your recruitment progress.</p>
        </div>
      )}

      {assessments.length === 0 ? (
        <div className="candidate-assessment-empty">
          <div className="candidate-assessment-empty-icon">📝</div>
          <h2>No assessments assigned yet.</h2>
          <p>Your HR team has not assigned any assessments yet. Please check again later.</p>
        </div>
      ) : (
        <div className="candidate-assessment-list">
          {assessments.map(item => (
            <div className="candidate-assessment-card" key={item.id}>
              <div className="candidate-assessment-card-top">
                <div>
                  <h2>{getTitle(item.assessment_type)}</h2>
                  <p>
                    Assigned:{' '}
                    {item.assigned_at
                      ? new Date(item.assigned_at).toLocaleDateString('en-IN')
                      : 'Pending'}
                  </p>
                </div>

                <span className={`candidate-assessment-status ${String(item.status).toLowerCase()}`}>
                  {getStatus(item.status)}
                </span>
              </div>

              {item.score_percentage !== null &&
                item.score_percentage !== undefined && (
                  <div className="candidate-assessment-score">
                    Score: <strong>{Number(item.score_percentage)}%</strong>
                  </div>
                )}

              {item.due_at && (
                <p className="candidate-assessment-due">
                  Due: {new Date(item.due_at).toLocaleDateString('en-IN')}
                </p>
              )}

              {['TECHNICAL', 'HR_ROUND'].includes(item.assessment_type) &&
                ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && (
                  item.assessment_type === 'HR_ROUND' && !technicalPassed ? (
                    <button
                      type="button"
                      className="candidate-assessment-start"
                      disabled
                      title="HR Round is locked. Clear Technical Round first."
                      style={{ opacity: 0.55, cursor: 'not-allowed' }}
                    >
                      Locked
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="candidate-assessment-start"
                      onClick={() => startAssessment(item.id)}
                    >
                      {item.status === 'IN_PROGRESS' ? 'Resume Assessment' : 'Start Assessment'}
                    </button>
                  )
                )}

              <div className="candidate-assessment-card-footer">
                {item.status === 'LOCKED'
                  ? 'This assessment will unlock after the previous round.'
                  : item.status === 'PASSED'
                    ? 'Assessment passed successfully.'
                    : item.status === 'FAILED'
                      ? 'Assessment not passed.'
                      : item.assessment_type === 'AI_VOICE'
                        ? 'Complete your assigned AI voice assessment as instructed by HR.'
                        : 'Your technical assessment is assigned.'}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default CandidateMyAssessment;
