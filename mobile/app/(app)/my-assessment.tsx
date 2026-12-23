import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Alert, AppState, RefreshControl } from 'react-native';
import apiClient from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { spacing } from '../../theme/spacing';
import { Card } from '../../components/Card';
import { apiError, KitButton, ListState, ScreenHeader } from '../../components/ScreenKit';

const LIMIT_MS = 10 * 60 * 1000;
const TYPE_LABEL: Record<string, string> = { TECHNICAL: 'Technical Assessment', HR_ROUND: 'HR Round', AI_VOICE: 'AI Voice Round' };
const FINISHED = ['COMPLETED', 'PASSED', 'FAILED'];
const typeOf = (a: any) => String(a?.assessment_type || '').toUpperCase();

/** Candidate assessments: technical test, then the HR round once the technical score is 50% or more. */
export default function MyAssessmentScreen() {
  const { colors } = useTheme();
  const { reloadUser } = useAuth();
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [startingId, setStartingId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<any>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [index, setIndex] = useState(0);
  const [left, setLeft] = useState(LIMIT_MS);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [saveWarning, setSaveWarning] = useState(false);
  const [result, setResult] = useState<any>(null);
  const answersRef = useRef<Record<string, string>>({});
  const submittingRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await apiClient.get('/auth/my-assessments');
      const rows = res.data?.assessments ?? res.data?.data?.assessments;
      setList(Array.isArray(rows) ? rows : []);
    } catch (e) {
      setError(apiError(e, 'Could not load your assessments'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Latest technical round that has been submitted decides whether the HR round opens
  const technicalScore = useMemo(() => {
    const done = list
      .filter((a) => typeOf(a) === 'TECHNICAL' && (a.latest_submitted_score ?? a.score_percentage) != null)
      .sort((a, b) => (Number(b.round_number) || 0) - (Number(a.round_number) || 0))[0];
    return done ? Number(done.latest_submitted_score ?? done.score_percentage) : null;
  }, [list]);

  const start = async (a: any) => {
    setStartingId(a.id);
    try {
      const res = await apiClient.post(`/auth/my-assessments/${a.id}/start`);
      const data = res.data?.data;
      if (!data?.attemptId || !Array.isArray(data.questions) || !data.questions.length) throw new Error('This assessment has no questions. Please contact HR.');
      const saved = data.answers && typeof data.answers === 'object' && !Array.isArray(data.answers) ? data.answers : {};
      answersRef.current = saved;
      setAnswers(saved);
      setIndex(0); setSubmitError(''); setSaveWarning(false); setResult(null);
      setAttempt(data);
    } catch (e) {
      Alert.alert('Could not start', apiError(e, 'Please try again'));
    } finally {
      setStartingId(null);
    }
  };

  const confirmStart = (a: any) => {
    Alert.alert(
      TYPE_LABEL[typeOf(a)] || 'Assessment',
      'You have 10 minutes. The timer keeps running once you start, and your answers are submitted automatically when time is up or if you leave the app.',
      [{ text: 'Not now', style: 'cancel' }, { text: 'Start', onPress: () => start(a) }],
    );
  };

  const submit = useCallback(async () => {
    if (!attempt || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true); setSubmitError('');
    try {
      const res = await apiClient.post(`/auth/my-assessments/attempts/${attempt.attemptId}/submit`, { answers: answersRef.current });
      setResult({ ...(res.data?.data || {}), type: attempt.assessmentType });
      setAttempt(null);
      load();
      reloadUser?.();
    } catch (e) {
      setSubmitError(apiError(e, 'Could not submit. Check your connection and try again.'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [attempt, load, reloadUser]);

  // The timer counts from the server's start time, so reopening the app does not add time
  const autoSubmitted = useRef(false);
  useEffect(() => {
    if (!attempt) return;
    autoSubmitted.current = false;
    const parsed = new Date(attempt.startedAt).getTime();
    const deadline = (Number.isFinite(parsed) ? parsed : Date.now()) + LIMIT_MS;
    const tick = () => {
      const ms = Math.max(0, deadline - Date.now());
      setLeft(Math.min(ms, LIMIT_MS));
      if (ms === 0 && !autoSubmitted.current) { autoSubmitted.current = true; submit(); }
    };
    tick();
    const timer = setInterval(tick, 1000);
    // 'inactive' also fires for a notification shade or call banner, so only a real exit counts
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') submit(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [attempt, submit]);

  const choose = async (questionId: string, key: string) => {
    if (submittingRef.current || left === 0) return;
    answersRef.current = { ...answersRef.current, [questionId]: key };
    setAnswers(answersRef.current);
    try {
      await apiClient.post(`/auth/my-assessments/attempts/${attempt.attemptId}/answer`, { questionId, selectedOption: key });
      setSaveWarning(false);
    } catch {
      setSaveWarning(true); // still kept on the phone and sent with the final submit
    }
  };

  // ── Test in progress ──
  if (attempt) {
    const questions: any[] = attempt.questions;
    const q = questions[index];
    const answered = questions.filter((x) => answers[x.id]).length;
    const mm = Math.floor(left / 60000);
    const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
    const askSubmit = () => {
      if (answered === questions.length) return submit();
      Alert.alert('Submit now?', `${questions.length - answered} question(s) are not answered.`, [{ text: 'Keep going', style: 'cancel' }, { text: 'Submit', onPress: submit }]);
    };
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', color: colors.text, fontSize: 15 }}>{TYPE_LABEL[String(attempt.assessmentType).toUpperCase()] || 'Assessment'}</Text>
            <Text style={{ color: colors.textMid, fontSize: 12 }}>Question {index + 1} of {questions.length} • {answered} answered</Text>
          </View>
          <Text accessibilityLabel={`Time left ${mm} minutes ${ss} seconds`} style={{ fontSize: 20, fontWeight: '900', color: left < 60000 ? colors.error : colors.primary }}>{mm}:{ss}</Text>
        </View>
        <ScrollView contentContainerStyle={{ padding: spacing.md }}>
          <Card>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', lineHeight: 23, marginBottom: 14 }}>{q.question}</Text>
            {(q.options || []).map((o: any) => {
              const on = answers[q.id] === o.key;
              return (
                <TouchableOpacity
                  key={o.key}
                  onPress={() => choose(q.id, o.key)}
                  disabled={submitting}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={{ flexDirection: 'row', gap: 10, padding: 13, marginBottom: 9, borderRadius: 12, borderWidth: 1.5, borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.card }}
                >
                  <Text style={{ fontWeight: '800', color: on ? colors.primary : colors.textMid }}>{o.key}</Text>
                  <Text style={{ flex: 1, color: colors.text, fontSize: 14 }}>{o.text}</Text>
                </TouchableOpacity>
              );
            })}
          </Card>
          {saveWarning && <Text style={{ color: colors.warning, fontSize: 12, marginBottom: 10 }}>Your last answer has not reached the server yet. It will be sent when you submit.</Text>}
          {!!submitError && <Text style={{ color: colors.error, fontSize: 13, marginBottom: 10 }}>{submitError}</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <KitButton title="Previous" outline flex onPress={() => setIndex((i) => i - 1)} disabled={index === 0 || submitting} />
            {index < questions.length - 1 && left > 0
              ? <KitButton title="Next" flex onPress={() => setIndex((i) => i + 1)} disabled={submitting} />
              : <KitButton title={submitError ? 'Try again' : 'Submit'} flex onPress={left === 0 ? submit : askSubmit} busy={submitting} />}
          </View>
        </ScrollView>
      </View>
    );
  }

  // ── List and result ──
  const combined = result?.combinedResult;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScreenHeader title="My Assessment" subtitle="Complete these rounds to finish your selection" />
      <ScrollView contentContainerStyle={{ padding: spacing.md }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} colors={[colors.primary]} />}>
        {result && (
          <Card>
            <Text style={{ fontWeight: '800', fontSize: 16, color: result.passed ? colors.success : colors.error }}>{result.passed ? 'You passed' : 'You did not pass this time'}</Text>
            <Text style={{ color: colors.text, marginTop: 6 }}>Score: {Number(result.scorePercentage) || 0}% ({result.correctAnswers ?? 0} of {result.totalQuestions ?? 0} correct)</Text>
            {result.passingScore != null && <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 2 }}>Passing score: {result.passingScore}%</Text>}
            {!!combined && <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 6 }}>Technical {combined.technicalCorrect}/{combined.technicalTotal} • HR {combined.hrCorrect}/{combined.hrTotal} • Overall {combined.percentage}%</Text>}
          </Card>
        )}
        <ListState loading={loading} error={error} empty={!list.length} emptyText="No assessment has been assigned to you yet." onRetry={load} />
        {!loading && !error && list.map((a) => {
          const type = typeOf(a);
          const status = String(a.status || '').toUpperCase();
          const done = FINISHED.includes(status);
          const hrLocked = type === 'HR_ROUND' && (technicalScore === null || technicalScore < 50);
          const open = ['ASSIGNED', 'IN_PROGRESS'].includes(status) && !hrLocked && type !== 'AI_VOICE';
          const score = a.latest_submitted_score ?? a.score_percentage;
          return (
            <Card key={a.id}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Text style={{ flex: 1, fontWeight: '800', fontSize: 15, color: colors.text }}>{TYPE_LABEL[type] || type}{Number(a.round_number) > 1 ? ` (round ${a.round_number})` : ''}</Text>
                <Text style={{ fontWeight: '800', fontSize: 11, color: status === 'FAILED' ? colors.error : done ? colors.success : colors.textMid }}>{status.replace(/_/g, ' ')}</Text>
              </View>
              {!!a.due_at && !done && <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 4 }}>Due {new Date(a.due_at).toLocaleString('en-IN')}</Text>}
              {score != null && <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 4 }}>Score {Number(score)}%</Text>}
              {!done && hrLocked && <Text style={{ color: colors.warning, fontSize: 12, marginTop: 8 }}>Opens after you score at least 50% in the Technical Assessment.</Text>}
              {!done && type === 'AI_VOICE' && <Text style={{ color: colors.textMid, fontSize: 12, marginTop: 8 }}>HR will contact you about this round.</Text>}
              {open && <View style={{ marginTop: 12 }}><KitButton title={status === 'IN_PROGRESS' ? 'Continue' : 'Start'} onPress={() => (status === 'IN_PROGRESS' ? start(a) : confirmStart(a))} busy={startingId === a.id} /></View>}
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}
