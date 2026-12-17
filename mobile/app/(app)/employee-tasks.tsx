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
  Modal,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { Icon } from '../../components/Icon';
import { spacing } from '../../theme/spacing';
import {
  getEmployeeBanks,
  getEmployeeTodayTasks,
  saveTaskProgress,
  triggerDayStatusRefresh,
} from '../../services/employee.service';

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

interface EditableTask {
  id: string;
  bank_name?: string;
  task_category?: string;
  task_description?: string;
  committed_count?: number;
  latest_completed_count?: number;
  bankInput: string;
  processInput: string;
  processDetail: string;
  targetInput: string;
  completedInput: string;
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
        commitments.map((task: any) => ({
          ...task,
          bankInput: task.bank_name || '',
          processInput: task.task_category || '',
          processDetail: task.task_description || '',
          targetInput: String(task.committed_count ?? 0),
          completedInput: String(task.latest_completed_count ?? 0),
        }))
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

    const updates: Array<{
      commitment_id: string;
      completed_count: number;
      bank_name: string;
      process_type: string;
      process_detail?: string;
    }> = [];

    for (const task of tasks) {
      const target = Number(task.targetInput);
      const completed = Number(task.completedInput);

      if (!task.bankInput || !task.processInput) {
        setError('Please select a bank name and process type for every task.');
        return;
      }

      if (
        task.completedInput === '' ||
        !Number.isInteger(completed) ||
        completed < 0 ||
        completed > target
      ) {
        setError(
          `Completed Tasks must be between 0 and ${target} (morning target) for ${task.bankInput}.`
        );
        return;
      }

      updates.push({
        commitment_id: task.id,
        completed_count: completed,
        bank_name: task.bankInput,
        process_type: task.processInput,
        process_detail: task.processDetail || '',
      });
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

  const cardBg = isDark ? '#1E293B' : '#FFFFFF';
  const inputBg = isDark ? '#0F172A' : '#F8FAFC';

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
        <Text style={[styles.title, { color: colors.text }]}>Update Tasks</Text>
        <Text style={[styles.subtitle, { color: colors.textLight }]}>
          Update completed tasks against your morning targets ({istTimeLabel()}).
        </Text>

        {!!error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}
        {!!message && (
          <View style={styles.successBox}>
            <Text style={styles.successText}>{message}</Text>
          </View>
        )}

        {!activeCheckpoint && (
          <View style={styles.warnBox}>
            <Text style={styles.warnText}>
              Updates are locked right now ({istTimeLabel()}). The next checkpoint opens at{' '}
              {nowMins < CHECKPOINT_STARTS['12PM'] ? '12:00 PM' : nowMins < CHECKPOINT_STARTS['4PM'] ? '4:00 PM' : '6:00 PM'} IST.
            </Text>
          </View>
        )}

        {tasks.length === 0 ? (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border }]}>
            <Text style={{ color: colors.textLight, textAlign: 'center', fontWeight: '600' }}>
              No morning task targets found for today.
            </Text>
          </View>
        ) : (
          <>
            <View style={{ marginBottom: 16 }}>
              <Text style={[styles.label, { color: colors.text }]}>Update Checkpoint</Text>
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
                      <Text style={{ fontSize: 12, fontWeight: '800', color: isSel ? '#fff' : colors.text }}>
                        {CHECKPOINT_LABELS[cp]} {isOpen ? '• Open' : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {activeCheckpoint && checkpoint !== activeCheckpoint && (
                <Text style={{ fontSize: 11.5, color: '#D97706', marginTop: 6, fontWeight: '700' }}>
                  Only the {CHECKPOINT_LABELS[activeCheckpoint]} checkpoint is open right now ({istTimeLabel()}).
                </Text>
              )}
            </View>

            {tasks.map((task, idx) => (
              <View key={task.id || idx} style={[styles.card, { backgroundColor: cardBg, borderColor: colors.border, gap: 10 }]}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primary }}>
                  Task #{idx + 1}
                </Text>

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
                    <Text style={[styles.label, { color: colors.textMid }]}>Total Tasks (Target)</Text>
                    <TextInput
                      value={task.targetInput}
                      editable={false}
                      style={[styles.input, { backgroundColor: isDark ? '#334155' : '#E2E8F0', borderColor: colors.border, color: colors.textLight }]}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.label, { color: colors.textMid }]}>Completed Tasks</Text>
                    <TextInput
                      keyboardType="number-pad"
                      value={task.completedInput}
                      onChangeText={(val) => updateTask(task.id, 'completedInput', val.replace(/[^0-9]/g, ''))}
                      style={[styles.input, { backgroundColor: inputBg, borderColor: colors.border, color: colors.text }]}
                    />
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
  title: { fontSize: 22, fontWeight: '900', marginBottom: 4 },
  subtitle: { fontSize: 13, marginBottom: 16 },
  errorBox: { backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12 },
  errorText: { color: '#B91C1C', fontSize: 13, fontWeight: '600' },
  successBox: { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12 },
  successText: { color: '#047857', fontSize: 13, fontWeight: '600' },
  warnBox: { backgroundColor: '#FFFBEB', borderColor: '#FDE68A', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12 },
  warnText: { color: '#92400E', fontSize: 13, fontWeight: '600' },
  card: { borderRadius: 14, borderWidth: 1, padding: 16, marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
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
