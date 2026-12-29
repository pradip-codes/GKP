// Department rules of the daily task updates. Same as the website:
// frontend/src/modules/employee/attendance/departmentCommitments.js. Keep both in step.
const DEPARTMENTS = ['Sales', 'Backend', 'MIS', 'IT', 'HR', 'Accounts', 'Trainer', 'Other'];

/** Departments whose progress is a completed quantity (more than the target is allowed). */
export const COUNT_DEPARTMENTS = ['Sales', 'Backend', 'IT', 'Trainer', 'Other'];
/** Departments that must describe the work completed at each checkpoint. */
export const DESCRIPTION_REQUIRED_DEPARTMENTS = ['MIS', 'IT', 'Accounts'];

export const BACKEND_COUNT_FIELDS = [
  { key: 'kyc_count', label: 'KYC' },
  { key: 'activation_count', label: 'Activation' },
  { key: 'transaction_count', label: 'Transaction' },
  { key: 'physical_count', label: 'Physical' },
  { key: 'digital_count', label: 'Digital' },
];

/** The department of a saved commitment, or '' for older rows, which use the bank / process form. */
export const departmentOf = (value: any): string => {
  const raw = String(value || '').trim();
  if (/^sales(?:\s*[-&].*)?$/i.test(raw)) return 'Sales';
  if (/^it(?:\s*\/.*)?$/i.test(raw)) return 'IT';
  return DEPARTMENTS.find((d) => d.toLowerCase() === raw.toLowerCase()) || '';
};

/** The target given in the morning. The sums cover rows saved before the server stored the total. */
export const morningTargetOf = (task: any, department: string): number => {
  const data = task?.commitment_data || {};
  const stored = Number(task?.committed_count || 0);
  if (stored) return stored;
  if (department === 'Backend') return BACKEND_COUNT_FIELDS.reduce((sum, f) => sum + (Number(data[f.key]) || 0), 0);
  if (department === 'HR') return (Number(data.interview_count) || 0) + (Number(data.joining_count) || 0);
  return 0;
};

const isCount = (v: any) => v !== '' && v !== null && v !== undefined && Number.isInteger(Number(v)) && Number(v) >= 0;

export interface ProgressUpdate {
  commitment_id: string;
  completed_count: number;
  progress_data?: Record<string, string | number>;
  bank_name?: string;
  process_type?: string;
  process_detail?: string;
}

export interface ProgressForm {
  id: string;
  department: string;
  bankInput: string;
  processInput: string;
  processDetail: string;
  completedInput: string;
  progress: Record<string, string>;
}

/** What to send for one task, or the message to show when something is missing. */
export const buildProgressUpdate = (task: ProgressForm): { error: string } | { update: ProgressUpdate } => {
  const { department, progress } = task;
  if (!department) {
    if (!task.bankInput || !task.processInput) return { error: 'Please select a bank name and process type for every task.' };
    if (!isCount(task.completedInput)) return { error: `Completed Tasks must be 0 or greater for ${task.bankInput}.` };
    return {
      update: {
        commitment_id: task.id, completed_count: Number(task.completedInput),
        bank_name: task.bankInput, process_type: task.processInput, process_detail: task.processDetail || '',
      },
    };
  }

  const description = (progress.completed_description || '').trim();
  const data: Record<string, string | number> = { completed_description: description };
  let completed = 0;

  if (COUNT_DEPARTMENTS.includes(department)) {
    const skipped = department === 'Other' && task.completedInput === '';
    if (!skipped && !isCount(task.completedInput)) return { error: `Completed Tasks must be 0 or greater for ${task.bankInput || department}.` };
    completed = skipped ? 0 : Number(task.completedInput);
  }
  if (department === 'Backend') {
    for (const f of BACKEND_COUNT_FIELDS) {
      const value = progress[f.key];
      if (value === '' || value === undefined) continue;
      if (!isCount(value)) return { error: `Enter a valid ${f.label} completed count.` };
      data[f.key] = Number(value);
    }
  }
  if (department === 'HR') {
    if (!isCount(progress.interview_count) || !isCount(progress.joining_count)) {
      return { error: 'Enter both completed interview and joining counts. Zero is allowed.' };
    }
    data.interview_count = Number(progress.interview_count);
    data.joining_count = Number(progress.joining_count);
    completed = data.interview_count + data.joining_count;
  }
  if (DESCRIPTION_REQUIRED_DEPARTMENTS.includes(department) && !description) {
    return { error: `Enter the completed task description for ${department}.` };
  }
  // The morning description stays as it was; the completed one travels in progress_data only
  return { update: { commitment_id: task.id, completed_count: completed, progress_data: data } };
};
