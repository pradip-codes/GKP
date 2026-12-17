import React, { useCallback, useEffect, useMemo, useState } from 'react';
import employeeCommitmentsService from '../../../services/employeeCommitments.service';
import { useAttendanceGate } from '../attendance/AttendanceGate';

// Checkpoint windows (Asia/Kolkata / IST). Each checkpoint unlocks at its
// scheduled time and stays open until the next one:
//   12PM → 12:00–15:59, 4PM → 16:00–17:59, 6PM → 18:00–23:59
const CHECKPOINTS = ['12PM', '4PM', '6PM'];
const CHECKPOINT_LABELS = { '12PM': '12 PM', '4PM': '4 PM', '6PM': '6 PM' };
const CHECKPOINT_STARTS = { '12PM': 12 * 60, '4PM': 16 * 60, '6PM': 18 * 60 };
const PROCESS_TYPES = [
  'Credit Card', 'Credit Card Sales', 'Personal Loan', 'Business Loan',
  'LOC/EOC', 'Curing', 'Curable', 'KYC', 'Activation', 'IT', 'Other'
];

function ExtraTaskBadge({ targetInput, completedInput }) {
  const target = Number(targetInput);
  const completed = Number(completedInput);
  const extra = Number.isFinite(target) && Number.isFinite(completed) && completed > target
    ? completed - target
    : 0;

  if (extra <= 0) return null;

  return (
    <div className="mt-1 text-sm font-semibold text-green-700">
      +{extra} Extra Tasks
    </div>
  );
}

function istMinutesNow() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false
  }).formatToParts(new Date());
  let hour = parseInt(parts.find(p => p.type === 'hour')?.value, 10);
  if (hour === 24) hour = 0;
  const minute = parseInt(parts.find(p => p.type === 'minute')?.value, 10);
  return hour * 60 + minute;
}

function openCheckpoint() {
  const mins = istMinutesNow();
  if (mins >= CHECKPOINT_STARTS['6PM']) return '6PM';
  if (mins >= CHECKPOINT_STARTS['4PM']) return '4PM';
  if (mins >= CHECKPOINT_STARTS['12PM']) return '12PM';
  return null;
}

function istTimeLabel() {
  return new Date().toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }) + ' IST';
}

export default function EmployeeUpdateTasks() {
  const { refreshDayStatus } = useAttendanceGate() || {};
  const [tasks, setTasks] = useState([]);
  const [banks, setBanks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [nowMins, setNowMins] = useState(() => istMinutesNow());

  const activeCheckpoint = useMemo(() => openCheckpoint(), [nowMins]);
  const [checkpoint, setCheckpoint] = useState(() => openCheckpoint() || '12PM');

  // Keep the open-checkpoint state fresh every 30s so the form locks/unlocks
  // automatically as IST time crosses 12:00 / 16:00 / 18:00.
  useEffect(() => {
    const timer = setInterval(() => setNowMins(istMinutesNow()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (activeCheckpoint) setCheckpoint(activeCheckpoint);
  }, [activeCheckpoint]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError('');

      const [taskRes, bankRes] = await Promise.all([
        employeeCommitmentsService.getTodayTasks(),
        employeeCommitmentsService.getBanks().catch(() => [])
      ]);

      const taskData = taskRes?.data || taskRes || {};
      const commitments = Array.isArray(taskData.commitments) && taskData.commitments.length
        ? taskData.commitments
        : [];

      setBanks(Array.isArray(bankRes) ? bankRes : []);

      setTasks(commitments.map(task => ({
        ...task,
        bankInput: task.bank_name || '',
        processInput: task.task_category || '',
        processDetail: task.task_description || '',
        // Total Tasks is the morning check-in target — auto-filled and read-only
        targetInput: String(task.committed_count ?? 0),
        completedInput: String(task.latest_completed_count ?? 0)
      })));
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateTask = (id, field, value) => {
    setTasks(previous => previous.map(task =>
      task.id === id ? { ...task, [field]: value } : task
    ));
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');

    if (!activeCheckpoint) {
      setError(`Task updates are closed right now (${istTimeLabel()}). Checkpoints open at 12:00 PM, 4:00 PM and 6:00 PM IST.`);
      return;
    }
    if (checkpoint !== activeCheckpoint) {
      setError(`The ${CHECKPOINT_LABELS[checkpoint] || checkpoint} checkpoint is not open. The currently open checkpoint is ${CHECKPOINT_LABELS[activeCheckpoint]} (${istTimeLabel()}).`);
      return;
    }

    const updates = [];

    for (const task of tasks) {
      const completed = Number(task.completedInput);

      if (!task.bankInput || !task.processInput) {
        setError('Please select a bank name and process type for every task.');
        return;
      }

      if (
        task.completedInput === '' ||
        !Number.isInteger(completed) ||
        completed < 0
      ) {
        setError(`Completed Tasks must be 0 or greater for ${task.bankInput}.`);
        return;
      }

      updates.push({
        commitment_id: task.id,
        completed_count: completed,
        bank_name: task.bankInput,
        process_type: task.processInput,
        process_detail: task.processDetail || ''
      });
    }

    if (!updates.length) {
      setError('No task targets found for today.');
      return;
    }

    try {
      setSaving(true);
      const res = await employeeCommitmentsService.saveTaskProgress(checkpoint, updates);
      setMessage(res?.message || 'Progress submitted successfully.');
      // Immediately re-check day status so the checkpoint screen lock releases
      // as soon as the pending checkpoint progress is saved.
      if (typeof refreshDayStatus === 'function') {
        refreshDayStatus().catch(() => {});
      }
      await loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to submit progress.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-4">Loading tasks...</div>;

  return (
    <div className="p-4">
      <h2 className="mb-1 text-2xl font-bold">Update Tasks</h2>
      <p className="mb-5 text-sm text-gray-500">
        Update completed tasks against your morning targets.
      </p>

      {error && <div className="mb-4 rounded-lg bg-red-50 p-3 text-red-700">{error}</div>}
      {message && <div className="mb-4 rounded-lg bg-green-50 p-3 text-green-700">{message}</div>}

      {!activeCheckpoint && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-800">
          Updates are locked right now ({istTimeLabel()}). The next checkpoint opens at{' '}
          {nowMins < CHECKPOINT_STARTS['12PM'] ? '12:00 PM' : nowMins < CHECKPOINT_STARTS['4PM'] ? '4:00 PM' : '6:00 PM'} IST.
        </div>
      )}

      {tasks.length === 0 ? (
        <div className="rounded-lg border p-5">
          No morning task targets found for today.
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="mb-5">
            <label className="mb-1 block font-medium">Update Checkpoint</label>
            <select
              value={checkpoint}
              onChange={e => setCheckpoint(e.target.value)}
              disabled={!activeCheckpoint}
              className="w-full max-w-xs rounded-lg border p-2 disabled:bg-gray-100"
            >
              {CHECKPOINTS.map(cp => (
                <option key={cp} value={cp}>
                  {CHECKPOINT_LABELS[cp]} {cp === activeCheckpoint ? '(open now)' : ''}
                </option>
              ))}
            </select>
            {activeCheckpoint && checkpoint !== activeCheckpoint && (
              <p className="mt-1 text-xs text-amber-600">
                Only the {CHECKPOINT_LABELS[activeCheckpoint]} checkpoint is open right now ({istTimeLabel()}).
              </p>
            )}
          </div>

          {tasks.map(task => (
            <div key={task.id} className="mb-4 rounded-xl border p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium">Bank Name</label>
                  <select
                    value={task.bankInput}
                    onChange={e => updateTask(task.id, 'bankInput', e.target.value)}
                    className="w-full rounded-lg border p-2"
                  >
                    <option value="">Select Bank</option>
                    {banks.map(bank => (
                      <option
                        key={bank.id || bank.bank_id || bank.name}
                        value={bank.name || bank.bank_name}
                      >
                        {bank.name || bank.bank_name}
                      </option>
                    ))}
                    {task.bankInput && !banks.some(
                      b => (b.name || b.bank_name) === task.bankInput
                    ) && <option value={task.bankInput}>{task.bankInput}</option>}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium">Process Type</label>
                  <select
                    value={task.processInput}
                    onChange={e => updateTask(task.id, 'processInput', e.target.value)}
                    className="w-full rounded-lg border p-2"
                  >
                    <option value="">Select Process Type</option>
                    {PROCESS_TYPES.map(pt => (
                      <option key={pt} value={pt}>{pt}</option>
                    ))}
                    {task.processInput && !PROCESS_TYPES.includes(task.processInput) && (
                      <option value={task.processInput}>{task.processInput}</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium">Process Details (optional)</label>
                  <input
                    type="text"
                    value={task.processDetail}
                    onChange={e => updateTask(task.id, 'processDetail', e.target.value)}
                    placeholder="Enter process details"
                    className="w-full rounded-lg border p-2"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium">Total Tasks (Morning Target)</label>
                  <input
                    value={task.targetInput}
                    readOnly
                    disabled
                    className="w-full rounded-lg border bg-gray-100 p-2 text-gray-600"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium">Completed Tasks</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={task.completedInput}
                    onChange={e => updateTask(task.id, 'completedInput', e.target.value)}
                    className="w-full rounded-lg border p-2"
                  />
                  <ExtraTaskBadge
                    targetInput={task.targetInput}
                    completedInput={task.completedInput}
                  />
                </div>
              </div>
            </div>
          ))}

          <button
            type="submit"
            disabled={saving || !activeCheckpoint || (activeCheckpoint && checkpoint !== activeCheckpoint)}
            className="rounded-lg bg-green-700 px-6 py-3 font-semibold text-white disabled:opacity-50"
          >
            {saving ? 'Submitting...' : `Submit ${CHECKPOINT_LABELS[checkpoint] || checkpoint} Progress`}
          </button>
        </form>
      )}
    </div>
  );
}
