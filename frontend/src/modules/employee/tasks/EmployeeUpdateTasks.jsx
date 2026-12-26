import React, { useCallback, useEffect, useMemo, useState } from 'react';
import employeeCommitmentsService from '../../../services/employeeCommitments.service';
import { useAttendanceGate } from '../attendance/AttendanceGate';
import {
  BACKEND_COUNT_FIELDS,
  getMorningTarget,
  resolveCommitmentDepartment
} from '../attendance/departmentCommitments';

// Departments whose progress is a completed quantity (extra above target allowed)
const COUNT_DEPARTMENTS = ['Sales', 'Backend', 'IT', 'Trainer', 'Other'];
// Departments that must describe the work completed at each checkpoint
const DESCRIPTION_REQUIRED_DEPARTMENTS = ['MIS', 'IT', 'Accounts'];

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

/**
 * Department-wise checkpoint progress card. Count-based departments keep the
 * ExtraTaskBadge — completing more than the morning target is tracked as
 * extra tasks, never blocked.
 */
function DepartmentProgressCard({ task, onChange, onChangeData }) {
  const dept = task.deptType;
  const data = task.progressData || {};
  const morningData = task.commitment_data || {};
  const history = Array.isArray(task.progress_history) ? task.progress_history : [];
  const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100';
  const labelClass = 'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600';

  const completedQuantity = (label, optional = false) => (
    <div>
      <label className={labelClass}>{label}{optional ? ' (optional)' : ' *'}</label>
      <input
        type="number"
        min="0"
        step="1"
        value={task.completedInput}
        onChange={e => onChange(task.id, 'completedInput', e.target.value)}
        className={inputClass}
      />
      <ExtraTaskBadge targetInput={task.targetInput} completedInput={task.completedInput} />
    </div>
  );

  const completedDescription = (required, placeholder) => (
    <div className="md:col-span-2">
      <label className={labelClass}>Completed Task Description{required ? ' *' : ' (optional)'}</label>
      <textarea
        rows="2"
        value={data.completed_description}
        onChange={e => onChangeData(task.id, 'completed_description', e.target.value)}
        placeholder={placeholder}
        className={inputClass}
      />
    </div>
  );

  return (
    <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-emerald-200 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-sm font-bold text-emerald-700">
            {String(dept || 'T').slice(0, 1).toUpperCase()}
          </span>
          <h3 className="text-base font-bold text-slate-900">{dept}</h3>
        </div>
        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
          {task.bankInput || dept}
        </span>
      </div>

      <div className="mb-4 rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-sm">
        {dept === 'HR' ? (
          <>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Morning Commitments</div>
            <div className="mt-1 font-medium text-slate-800">Interviews: {morningData.interview_count ?? 0} · Joinings: {morningData.joining_count ?? 0}</div>
          </>
        ) : (
          <>
            {!['MIS', 'Accounts'].includes(dept) && (
              <div className="flex flex-wrap items-center gap-1.5 text-slate-700">
                <span className="font-medium text-slate-500">Total Tasks (Morning Target):</span>
                <span className="inline-flex items-center rounded-md bg-white px-2 py-0.5 font-bold text-emerald-700 ring-1 ring-emerald-200">{task.targetInput}</span>
              </div>
            )}
            {dept === 'Backend' && (
              <div className="mt-1.5 text-slate-600">
                {BACKEND_COUNT_FIELDS.filter(f => morningData[f.key] !== undefined)
                  .map(f => `${f.label}: ${morningData[f.key]}`).join(' · ') || 'No process counts committed'}
              </div>
            )}
            <div className="mt-1.5 text-slate-500">{task.task_description || 'No description provided'}</div>
          </>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {dept === 'Sales' && completedQuantity('Completed Tasks')}

        {dept === 'Backend' && (
          <>
            {BACKEND_COUNT_FIELDS.map(field => (
              <div key={field.key}>
                <label className={labelClass}>{field.label} Completed (optional)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={data[field.key]}
                  onChange={e => onChangeData(task.id, field.key, e.target.value)}
                  className={inputClass}
                />
              </div>
            ))}
            {completedQuantity('Total Completed Tasks')}
          </>
        )}

        {(dept === 'MIS' || dept === 'Accounts') &&
          completedDescription(true, `Describe completed ${dept} work`)}

        {dept === 'IT' && (
          <>
            {completedDescription(true, 'Describe completed IT work')}
            {completedQuantity('Completed Quantity')}
          </>
        )}

        {dept === 'Trainer' && completedQuantity('Completed Quantity')}

        {dept === 'HR' && (
          <>
            <div>
              <label className={labelClass}>Completed Interviews *</label>
              <input
                type="number"
                min="0"
                step="1"
                value={data.interview_count}
                onChange={e => onChangeData(task.id, 'interview_count', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Completed Joinings *</label>
              <input
                type="number"
                min="0"
                step="1"
                value={data.joining_count}
                onChange={e => onChangeData(task.id, 'joining_count', e.target.value)}
                className={inputClass}
              />
            </div>
          </>
        )}

        {dept === 'Other' && (
          <>
            {completedDescription(false, 'Optional description')}
            {completedQuantity('Completed Quantity', true)}
          </>
        )}
      </div>

      {history.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Submission history</div>
          <div className="flex flex-wrap gap-2">
            {history.map((entry, index) => (
              <span
                key={`${entry.checkpoint}-${entry.submitted_at}-${index}`}
                className="rounded-full bg-green-50 px-3 py-1 text-xs font-medium text-green-800"
              >
                {entry.checkpoint} · {entry.completed_count} completed
                {entry.submitted_at
                  ? ` · ${new Date(entry.submitted_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}`
                  : ''}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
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

      setTasks(commitments.map(task => {
        // Department rows were saved with a department; legacy rows (NULL)
        // keep the original generic bank / process form.
        const deptType = resolveCommitmentDepartment(task.department).type;
        const history = Array.isArray(task.progress_history) ? task.progress_history : [];
        const latestData = history.length ? (history[history.length - 1].progress_data || {}) : {};

        return {
          ...task,
          deptType,
          bankInput: task.bank_name || '',
          processInput: task.task_category || '',
          processDetail: task.task_description || '',
          // Total Tasks is the morning check-in target — auto-filled and read-only
          targetInput: String(deptType ? getMorningTarget(task, deptType) : (task.committed_count ?? 0)),
          completedInput: String(task.latest_completed_count ?? 0),
          progressData: {
            ...Object.fromEntries(BACKEND_COUNT_FIELDS.map(f => [f.key, latestData[f.key] ?? ''])),
            interview_count: latestData.interview_count ?? '',
            joining_count: latestData.joining_count ?? '',
            completed_description: latestData.completed_description || ''
          }
        };
      }));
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

  const updateProgressData = (id, field, value) => {
    setTasks(previous => previous.map(task =>
      task.id === id
        ? { ...task, progressData: { ...(task.progressData || {}), [field]: value } }
        : task
    ));
  };

  /** Build the progress update for a department row, or return an error string. */
  const buildDepartmentUpdate = (task) => {
    const dept = task.deptType;
    const data = task.progressData || {};
    const description = String(data.completed_description || '').trim();
    const isNonNegInt = (v) => v !== '' && v !== null && v !== undefined && Number.isInteger(Number(v)) && Number(v) >= 0;
    let completedCount = 0;

    if (COUNT_DEPARTMENTS.includes(dept)) {
      const optional = dept === 'Other' && task.completedInput === '';
      if (!optional && !isNonNegInt(task.completedInput)) {
        return { error: `Completed Tasks must be 0 or greater for ${task.bankInput || dept}.` };
      }
      completedCount = optional ? 0 : Number(task.completedInput);
    }

    if (dept === 'Backend') {
      const bad = BACKEND_COUNT_FIELDS.find(f => data[f.key] !== '' && data[f.key] != null && !isNonNegInt(data[f.key]));
      if (bad) return { error: `Enter a valid ${bad.label} completed count.` };
    }

    if (dept === 'HR') {
      if (!isNonNegInt(data.interview_count) || !isNonNegInt(data.joining_count)) {
        return { error: 'Enter both completed interview and joining counts. Zero is allowed.' };
      }
      completedCount = Number(data.interview_count) + Number(data.joining_count);
    }

    if (DESCRIPTION_REQUIRED_DEPARTMENTS.includes(dept) && !description) {
      return { error: `Enter the completed task description for ${dept}.` };
    }

    const progressData = { completed_description: description };
    if (dept === 'Backend') {
      BACKEND_COUNT_FIELDS.forEach(f => {
        if (data[f.key] !== '' && data[f.key] != null) progressData[f.key] = Number(data[f.key]);
      });
    }
    if (dept === 'HR') {
      progressData.interview_count = Number(data.interview_count);
      progressData.joining_count = Number(data.joining_count);
    }

    // The morning task_description is kept intact — the completed description
    // travels in progress_data only.
    return {
      update: {
        commitment_id: task.id,
        completed_count: completedCount,
        progress_data: progressData
      }
    };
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
      if (task.deptType) {
        const { error: deptError, update } = buildDepartmentUpdate(task);
        if (deptError) {
          setError(deptError);
          return;
        }
        updates.push(update);
        continue;
      }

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

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-3 py-8 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm font-medium text-slate-600 shadow-sm">
          Loading tasks...
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-3 py-4 sm:px-6 sm:py-6">
      {/* Page Header */}
      <div className="mb-5 rounded-2xl border border-emerald-200/70 bg-gradient-to-r from-emerald-700 to-teal-700 p-4 text-white shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">Update Tasks</h2>
            <p className="mt-1 text-xs text-emerald-50 sm:text-sm">
              Update completed tasks against your morning targets.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              activeCheckpoint
                ? 'bg-white/20 text-white ring-1 ring-white/30'
                : 'bg-amber-400/25 text-amber-100 ring-1 ring-amber-200/40'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${activeCheckpoint ? 'bg-emerald-300' : 'bg-amber-300'}`} />
            {activeCheckpoint ? `${CHECKPOINT_LABELS[activeCheckpoint]} Open Now` : 'Checkpoints Locked'}
          </span>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {message}
        </div>
      )}

      {!activeCheckpoint && (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Updates are locked right now ({istTimeLabel()}). The next checkpoint opens at{' '}
          {nowMins < CHECKPOINT_STARTS['12PM'] ? '12:00 PM' : nowMins < CHECKPOINT_STARTS['4PM'] ? '4:00 PM' : '6:00 PM'} IST.
        </div>
      )}

      {tasks.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm font-medium text-slate-500 shadow-sm">
          No morning task targets found for today.
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-600">
              Update Checkpoint
            </label>
            <select
              value={checkpoint}
              onChange={e => setCheckpoint(e.target.value)}
              disabled={!activeCheckpoint}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 shadow-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100 disabled:text-slate-500 sm:max-w-xs"
            >
              {CHECKPOINTS.map(cp => (
                <option key={cp} value={cp}>
                  {CHECKPOINT_LABELS[cp]} {cp === activeCheckpoint ? '(open now)' : ''}
                </option>
              ))}
            </select>
            {activeCheckpoint && checkpoint !== activeCheckpoint && (
              <p className="mt-2 text-xs font-medium text-amber-700">
                Only the {CHECKPOINT_LABELS[activeCheckpoint]} checkpoint is open right now ({istTimeLabel()}).
              </p>
            )}
          </div>

          {tasks.map(task => task.deptType ? (
            <DepartmentProgressCard
              key={task.id}
              task={task}
              onChange={updateTask}
              onChangeData={updateProgressData}
            />
          ) : (
            <div key={task.id} className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">Bank Name</label>
                  <select
                    value={task.bankInput}
                    onChange={e => updateTask(task.id, 'bankInput', e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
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
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">Process Type</label>
                  <select
                    value={task.processInput}
                    onChange={e => updateTask(task.id, 'processInput', e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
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
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">Process Details (optional)</label>
                  <input
                    type="text"
                    value={task.processDetail}
                    onChange={e => updateTask(task.id, 'processDetail', e.target.value)}
                    placeholder="Enter process details"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">Total Tasks (Morning Target)</label>
                  <input
                    value={task.targetInput}
                    readOnly
                    disabled
                    className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-slate-600"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">Completed Tasks</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={task.completedInput}
                    onChange={e => updateTask(task.id, 'completedInput', e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                  />
                  <ExtraTaskBadge
                    targetInput={task.targetInput}
                    completedInput={task.completedInput}
                  />
                </div>
              </div>
            </div>
          ))}

          <div className="pt-1">
            <button
              type="submit"
              disabled={saving || !activeCheckpoint || (activeCheckpoint && checkpoint !== activeCheckpoint)}
              className="w-full rounded-xl bg-emerald-700 px-6 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {saving ? 'Submitting...' : `Submit ${CHECKPOINT_LABELS[checkpoint] || checkpoint} Progress`}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
