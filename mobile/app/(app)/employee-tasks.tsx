import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { KeyboardModal as Modal } from '../../components/KeyboardSpace';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { spacing } from '../../theme/spacing';
import {
  getEmployeeBanks,
  getEmployeeTodayTasks,
  saveTaskProgress,
  triggerDayStatusRefresh,
} from '../../services/employee.service';
import {
  BACKEND_COUNT_FIELDS,
  ProgressForm,
  ProgressUpdate,
  buildProgressUpdate,
  departmentOf,
  morningTargetOf,
} from '../../utils/departmentCommitments';

// Checkpoint windows (Asia/Kolkata / IST):
// 12PM -> 12:00-15:59, 4PM -> 16:00-17:59, 6PM -> 18:00-23:59
const CHECKPOINTS = ['12PM', '4PM', '6PM'] as const;
const CHECKPOINT_LABELS: Record<string, string> = { '12PM': '12 PM', '4PM': '4 PM', '6PM': '6 PM' };
const CHECKPOINT_STARTS = { '12PM': 12 * 60, '4PM': 16 * 60, '6PM': 18 * 60 };
const PROCESS_TYPES = [
  'Credit Card', 'Credit Card Sales', 'Personal Loan', 'Business Loan',
  'LOC/EOC', 'Curing', 'Curable', 'KYC', 'Activation', 'IT', 'Other',
];

function istMinutesNow(): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(new Date());
  let hour = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
  if (hour === 24) hour = 0;
  const minute = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
  return hour * 60 + minute;
}

function openCheckpoint(): string | null {
  const mins = istMinutesNow();
  if (mins >= CHECKPOINT_STARTS['6PM']) return '6PM';
  if (mins >= CHECKPOINT_STARTS['4PM']) return '4PM';
  if (mins >= CHECKPOINT_STARTS['12PM']) return '12PM';
  return null;
}

function istTimeLabel(): string {
  return (
    new Date().toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }) + ' IST'
  );
}

interface EditableTask extends ProgressForm {
  task_description?: string;
  commitment_data?: any;
  progress_history?: any[];
  targetInput: string;
}

const onlyDigits = (v: string) => v.replace(/[^0-9]/g, '');

const historyTime = (at?: string) =>
  at ? ` · ${new Date(at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}` : '';

function ExtraTasks({ target, completed }: { target: string; completed: string }) {
  const { colors } = useTheme();
  const extra = Number(completed) - Number(target);
  if (!(extra > 0)) return null;
  return <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.primary, marginTop: 5 }}>+{extra} Extra Tasks</Text>;
}

/** Progress form of one department, with the same fields as the website. */
function DepartmentCard({ task, onChange, onProgress }: {
  task: EditableTask;
  onChange: (id: string, field: keyof EditableTask, value: string) => void;
  onProgress: (id: string, key: string, value: string) => void;
}) {
  const { colors, isDark } = useTheme();
  const dept = task.department;
  const morning = task.commitment_data || {};
  const inputStyle = [styles.input, { backgroundColor: isDark ? colors.bg : '#FFFFFF', borderColor: colors.border, color: colors.text }];
  const note = { fontSize: 12.5, lineHeight: 18, color: colors.textMid };

  const count = (label: string, value: string, set: (v: string) => void, extra?: React.ReactNode) => (
    <View key={label} style={{ flexGrow: 1, flexBasis: '46%' }}>
      <Text style={[styles.label, { color: colors.textMid }]}>{label}</Text>
      <TextInput keyboardType="number-pad" value={value} onChangeText={(v) => set(onlyDigits(v))} accessibilityLabel={label} style={inputStyle} />
      {extra}
    </View>
  );
  const quantity = (label: string) =>
    count(label, task.completedInput, (v) => onChange(task.id, 'completedInput', v), <ExtraTasks target={task.targetInput} completed={task.completedInput} />);
  const part = (label: string, key: string) => count(label, task.progress[key] || '', (v) => onProgress(task.id, key, v));
  const description = (required: boolean, placeholder: string) => {
    const label = `Completed Task Description${required ? ' *' : ' (optional)'}`;
    return (
      <View style={{ width: '100%' }}>
        <Text style={[styles.label, { color: colors.textMid }]}>{label}</Text>
        <TextInput
          multiline
          value={task.progress.completed_description || ''}
          onChangeText={(v) => onProgress(task.id, 'completed_description', v)}
          placeholder={placeholder}
          placeholderTextColor={colors.textLight}
          accessibilityLabel={label}
          style={[...inputStyle, { height: undefined, minHeight: 72, paddingVertical: 10, textAlignVertical: 'top' }]}
        />
      </View>
    );
  };

  const committed = BACKEND_COUNT_FIELDS.filter((f) => morning[f.key] !== undefined).map((f) => `${f.label}: ${morning[f.key]}`).join(' · ');

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={[styles.deptHead, { borderBottomColor: colors.border }]}>
        <View style={[styles.deptLetter, { backgroundColor: colors.primarySoft }]}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: colors.primary }}>{dept[0]}</Text>
        </View>
        <Text style={{ flex: 1, fontSize: 16, fontWeight: '800', color: colors.text }}>{dept}</Text>
        <View style={[styles.deptTag, { backgroundColor: colors.primarySoft, borderColor: colors.primary + '40' }]}>
          <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '800', color: colors.primary }}>{task.bankInput || dept}</Text>
        </View>
      </View>

      <View style={[styles.morning, { backgroundColor: colors.bg, borderColor: colors.border }]}>
        {dept === 'HR' ? (
          <>
            <Text style={[styles.label, { color: colors.textMid, marginBottom: 0 }]}>Morning Commitments</Text>
            <Text style={[note, { color: colors.text, fontWeight: '600' }]}>Interviews: {morning.interview_count ?? 0} · Joinings: {morning.joining_count ?? 0}</Text>
          </>
        ) : (
          <>
            {!['MIS', 'Accounts'].includes(dept) && (
              <Text style={note}>Total Tasks (Morning Target): <Text style={{ fontWeight: '800', color: colors.primary }}>{task.targetInput}</Text></Text>
            )}
            {dept === 'Backend' && <Text style={note}>{committed || 'No process counts committed'}</Text>}
            <Text style={note}>{task.task_description || 'No description provided'}</Text>
          </>
        )}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {dept === 'Sales' && quantity('Completed Tasks *')}
        {dept === 'Backend' && (
          <>
            {BACKEND_COUNT_FIELDS.map((f) => part(`${f.label} (optional)`, f.key))}
            {quantity('Total Completed *')}
          </>
        )}
        {(dept === 'MIS' || dept === 'Accounts') && description(true, `Describe completed ${dept} work`)}
        {dept === 'IT' && description(true, 'Describe completed IT work')}
        {(dept === 'IT' || dept === 'Trainer') && quantity('Completed Quantity *')}
        {dept === 'HR' && (
          <>
            {part('Completed Interviews *', 'interview_count')}
            {part('Completed Joinings *', 'joining_count')}
          </>
        )}
        {dept === 'Other' && (
          <>
            {description(false, 'Optional description')}
            {quantity('Completed Quantity (optional)')}
          </>
        )}
      </View>

      {!!task.progress_history?.length && (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, marginTop: 14, paddingTop: 12 }}>
          <Text style={[styles.label, { color: colors.textMid }]}>Submission history</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
            {task.progress_history.map((h, i) => (
              <View key={`${h.checkpoint}-${i}`} style={[styles.historyChip, { backgroundColor: colors.primarySoft }]}>
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.primary }}>{h.checkpoint} · {h.completed_count} completed{historyTime(h.submitted_at)}</Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

export default function EmployeeUpdateTasksScreen() {
  const { colors, isDark } = useTheme();
  const [tasks, setTasks] = useState<EditableTask[]>([]);
  const [banks, setBanks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [nowMins, setNowMins] = useState(() => istMinutesNow());

  const activeCheckpoint = useMemo(() => openCheckpoint(), [nowMins]);
  const [checkpoint, setCheckpoint] = useState<string>(() => openCheckpoint() || '12PM');

  // Selector modal state for bank or process type
  const [pickerState, setPickerState] = useState<{
    taskId: string;
    field: 'bankInput' | 'processInput';
    title: string;
    options: string[];
  } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMins(istMinutesNow()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (activeCheckpoint) setCheckpoint(activeCheckpoint);
  }, [activeCheckpoint]);

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError('');

      const [taskRes, bankRes] = await Promise.all([
        getEmployeeTodayTasks(),
        getEmployeeBanks().catch(() => []),
      ]);

      const taskData = taskRes?.data || taskRes || {};
      const commitments = Array.isArray(taskData.commitments) ? taskData.commitments : [];
      setBanks(Array.isArray(bankRes) ? bankRes : []);
      setTasks(
        commitments.map((task: any) => {
          const department = departmentOf(task.department);
          const history = Array.isArray(task.progress_history) ? task.progress_history : [];
          const latest = history[history.length - 1]?.progress_data || {};
          const keys = [...BACKEND_COUNT_FIELDS.map((f) => f.key), 'interview_count', 'joining_count', 'completed_description'];
          return {
          ...task,
          department,
          progress_history: history,
          progress: Object.fromEntries(keys.map((k) => [k, String(latest[k] ?? '')])),
          bankInput: task.bank_name || '',
          processInput: task.task_category || '',
          processDetail: task.task_description || '',
          targetInput: String(morningTargetOf(task, department)),
          completedInput: String(task.latest_completed_count ?? 0),
          };
        })
      );
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Unable to load tasks.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateTask = (id: string, field: keyof EditableTask, value: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, [field]: value } : t)));
  };

  const updateProgress = (id: string, key: string, value: string) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, progress: { ...t.progress, [key]: value } } : t)));
  };

  const handleSubmit = async () => {
    setError('');
    setMessage('');

    if (!activeCheckpoint) {
      setError(
        `Task updates are closed right now (${istTimeLabel()}). Checkpoints open at 12:00 PM, 4:00 PM and 6:00 PM IST.`
      );
      return;
    }
    if (checkpoint !== activeCheckpoint) {
      setError(
        `The ${CHECKPOINT_LABELS[checkpoint] || checkpoint} checkpoint is not open. The currently open checkpoint is ${CHECKPOINT_LABELS[activeCheckpoint]} (${istTimeLabel()}).`
      );
      return;
    }

    const updates: ProgressUpdate[] = [];
    for (const task of tasks) {
      const result = buildProgressUpdate(task);
      if ('error' in result) {
        setError(result.error);
        return;
      }
      updates.push(result.update);
    }

    if (!updates.length) {
      setError('No task targets found for today.');
      return;
    }

    try {
      setSaving(true);
      const res = await saveTaskProgress(checkpoint, updates);
      setMessage(res?.message || 'Progress submitted successfully.');
      triggerDayStatusRefresh();
      await loadData(true);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Unable to submit progress.');
    } finally {
      setSaving(false);
    }
  };

  const cardBg = colors.card;
  const inputBg = isDark ? colors.bg : '#FFFFFF';
  const notice = {
    error: isDark ? { backgroundColor: colors.errorSoft, borderColor: colors.error, color: colors.error } : { backgroundColor: '#FEF2F2', borderColor: '#FECACA', color: '#B91C1C' },
    success: isDark ? { backgroundColor: colors.successSoft, borderColor: colors.success, color: colors.success } : { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', color: '#065F46' },
    warn: isDark ? { backgroundColor: colors.warningSoft, borderColor: colors.warning, color: colors.warning } : { backgroundColor: '#FFFBEB', borderColor: '#FCD34D', color: '#78350F' },
  };

  const bankOptions = useMemo(() => {
    const names = banks.map((b) => String(b.name || b.bank_name || '')).filter(Boolean);
    return Array.from(new Set(names));
  }, [banks]);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.textLight, marginTop: 10 }}>Loading tasks...</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: spacing.md, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} tintColor={colors.primary} />}
      >
        <View style={styles.hero}>
          <View style={{ flex: 1, minWidth: 180 }}>
            <Text style={styles.heroTitle}>Update Tasks</Text>
            <Text style={styles.heroSub}>Update completed tasks against your morning targets.</Text>
          </View>
          <View style={[styles.heroBadge, !activeCheckpoint && { backgroundColor: 'rgba(251,191,36,0.25)', borderColor: 'rgba(253,230,138,0.5)' }]}>
            <View style={[styles.heroDot, { backgroundColor: activeCheckpoint ? '#6EE7B7' : '#FCD34D' }]} />
            <Text style={{ fontSize: 11.5, fontWeight: '800', color: activeCheckpoint ? '#FFFFFF' : '#FEF3C7' }}>
              {activeCheckpoint ? `${CHECKPOINT_LABELS[activeCheckpoint]} Open Now` : 'Checkpoints Locked'}
            </Text>
          </View>
        </View>

        {!!error && <Text accessibilityRole="alert" style={[styles.notice, notice.error]}>{error}</Text>}
        {!!message && <Text accessibilityLiveRegion="polite" style={[styles.notice, notice.success]}>{message}</Text>}
        {!activeCheckpoint && (
          <Text style={[styles.notice, notice.warn]}>
            Updates are locked right now ({istTimeLabel()}). The next checkpoint opens at{' '}
            {nowMins < CHECKPOINT_STARTS['12PM'] ? '12:00 PM' : nowMins < CHECKPOINT_STARTS['4PM'] ? '4:00 PM' : '6:00 PM'} IST.
          </Text>
        )}

        {tasks.length === 0 ? (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border }]}>
            <Text style={{ color: colors.textLight, textAlign: 'center', fontWeight: '600' }}>
              No morning task targets found for today.
            </Text>
          </View>
        ) : (
          <>
            <View style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.textMid }]}>Update Checkpoint</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {CHECKPOINTS.map((cp) => {
                  const isSel = checkpoint === cp;
                  const isOpen = cp === activeCheckpoint;
                  return (
                    <TouchableOpacity
                      key={cp}
                      disabled={!activeCheckpoint}
                      onPress={() => setCheckpoint(cp)}
                      style={[
                        styles.cpChip,
                        {
                          backgroundColor: isSel ? colors.primary : cardBg,
                          borderColor: isSel ? colors.primary : colors.border,
                          opacity: !activeCheckpoint ? 0.5 : 1,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 12, textAlign: 'center', fontWeight: '800', color: isSel ? '#fff' : colors.text }}>
                        {CHECKPOINT_LABELS[cp]}{isOpen ? ' (open now)' : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {activeCheckpoint && checkpoint !== activeCheckpoint && (
                <Text style={{ fontSize: 11.5, color: isDark ? colors.warning : '#B45309', marginTop: 6, fontWeight: '700' }}>
                  Only the {CHECKPOINT_LABELS[activeCheckpoint]} checkpoint is open right now ({istTimeLabel()}).
                </Text>
              )}
            </View>

            {tasks.map((task, idx) => task.department ? (
              <DepartmentCard key={task.id || idx} task={task} onChange={updateTask} onProgress={updateProgress} />
            ) : (
              <View key={task.id || idx} style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border, gap: 10 }]}>
                <View>
                  <Text style={[styles.label, { color: colors.textMid }]}>Bank Name</Text>
                  <TouchableOpacity
                    style={[styles.selectBox, { backgroundColor: inputBg, borderColor: colors.border }]}
                    onPress={() =>
                      setPickerState({
                        taskId: task.id,
                        field: 'bankInput',
                        title: 'Select Bank Name',
                        options: Array.from(new Set([...(task.bankInput ? [task.bankInput] : []), ...bankOptions])),
                      })
                    }
                  >
                    <Text style={{ fontSize: 13, color: task.bankInput ? colors.text : colors.textLight, fontWeight: '600' }}>
                      {task.bankInput || 'Select Bank'}
                    </Text>
                    <Icon name="chevron-down" size={16} color={colors.textLight} />
                  </TouchableOpacity>
                </View>

                <View>
                  <Text style={[styles.label, { color: colors.textMid }]}>Process Type</Text>
                  <TouchableOpacity
                    style={[styles.selectBox, { backgroundColor: inputBg, borderColor: colors.border }]}
                    onPress={() =>
                      setPickerState({
                        taskId: task.id,
                        field: 'processInput',
                        title: 'Select Process Type',
                        options: Array.from(new Set([...(task.processInput ? [task.processInput] : []), ...PROCESS_TYPES])),
                      })
                    }
                  >
                    <Text style={{ fontSize: 13, color: task.processInput ? colors.text : colors.textLight, fontWeight: '600' }}>
                      {task.processInput || 'Select Process Type'}
                    </Text>
                    <Icon name="chevron-down" size={16} color={colors.textLight} />
                  </TouchableOpacity>
                </View>

                <View>
                  <Text style={[styles.label, { color: colors.textMid }]}>Process Details (optional)</Text>
                  <TextInput
                    value={task.processDetail}
                    onChangeText={(val) => updateTask(task.id, 'processDetail', val)}
                    placeholder="Enter process details"
                    placeholderTextColor={colors.textLight}
                    style={[styles.input, { backgroundColor: inputBg, borderColor: colors.border, color: colors.text }]}
                  />
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.label, { color: colors.textMid }]}>Total (Morning Target)</Text>
                    <TextInput
                      value={task.targetInput}
                      editable={false}
                      style={[styles.input, { backgroundColor: isDark ? colors.bgSecondary : '#F1F5F9', borderColor: colors.border, color: colors.textLight }]}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.label, { color: colors.textMid }]}>Completed Tasks</Text>
                    <TextInput
                      keyboardType="number-pad"
                      value={task.completedInput}
                      onChangeText={(val) => updateTask(task.id, 'completedInput', onlyDigits(val))}
                      style={[styles.input, { backgroundColor: inputBg, borderColor: colors.border, color: colors.text }]}
                    />
                    <ExtraTasks target={task.targetInput} completed={task.completedInput} />
                  </View>
                </View>
              </View>
            ))}

            <TouchableOpacity
              onPress={handleSubmit}
              disabled={saving || !activeCheckpoint || checkpoint !== activeCheckpoint}
              style={[
                styles.submitBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: saving || !activeCheckpoint || checkpoint !== activeCheckpoint ? 0.5 : 1,
                },
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.submitText}>
                  Submit {CHECKPOINT_LABELS[checkpoint] || checkpoint} Progress
                </Text>
              )}
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {/* Bank / Process Picker Modal */}
      <Modal visible={!!pickerState} transparent animationType="slide" onRequestClose={() => setPickerState(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: cardBg }]}>
            <View style={styles.modalHeader}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{pickerState?.title}</Text>
              <TouchableOpacity onPress={() => setPickerState(null)}>
                <Icon name="close" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              {(pickerState?.options || []).map((opt) => (
                <TouchableOpacity
                  key={opt}
                  style={[styles.pickerRow, { borderBottomColor: colors.border }]}
                  onPress={() => {
                    if (pickerState) updateTask(pickerState.taskId, pickerState.field, opt);
                    setPickerState(null);
                  }}
                >
                  <Text style={{ fontSize: 14, color: colors.text, fontWeight: '600' }}>{opt}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  hero: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, backgroundColor: '#047857', borderRadius: 16, padding: 16, marginBottom: 16 },
  heroTitle: { fontSize: 20, fontWeight: '900', color: '#FFFFFF' },
  heroSub: { fontSize: 12.5, color: '#ECFDF5', marginTop: 4 },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 99, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 12, paddingVertical: 5 },
  heroDot: { width: 8, height: 8, borderRadius: 4 },
  notice: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, marginBottom: 12, fontSize: 13, lineHeight: 18, fontWeight: '600', overflow: 'hidden' },
  deptHead: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, paddingBottom: 12, marginBottom: 14 },
  deptLetter: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  deptTag: { maxWidth: '50%', borderRadius: 99, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 4 },
  morning: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 5, marginBottom: 14 },
  historyChip: { borderRadius: 99, paddingHorizontal: 11, paddingVertical: 5 },
  card: { borderRadius: 14, borderWidth: 1, padding: 16, marginBottom: 14 },
  label: { fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.3, marginBottom: 6 },
  cpChip: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
  selectBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 42 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 42, fontSize: 13, fontWeight: '600' },
  submitBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  submitText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  pickerRow: { paddingVertical: 12, borderBottomWidth: 1 },
});
