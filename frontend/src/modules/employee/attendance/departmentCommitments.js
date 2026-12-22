/**
 * Department-wise daily commitment helpers (shared by CommitmentsScreen,
 * EmployeeUpdateTasks and EndOfDayReviewModal).
 *
 * Supported departments: Sales, Backend, MIS, IT, HR, Accounts, Trainer, Other.
 * Legacy stored values are remapped on the frontend only (no data migration):
 *   "Sales - <Bank>"  -> Sales (bank locked to <Bank>)
 *   "Sales & Support" -> Sales
 *   "IT / Technical"  -> IT
 *   bare bank name    -> Sales (bank locked to that bank)
 * Anything else resolves to '' and callers fall back to the generic
 * (legacy) category / bank / quantity commitment form.
 */

export const COMMITMENT_DEPARTMENTS = ['Sales', 'Backend', 'MIS', 'IT', 'HR', 'Accounts', 'Trainer', 'Other'];

export const BACKEND_COUNT_FIELDS = [
  { key: 'kyc_count', label: 'KYC' },
  { key: 'activation_count', label: 'Activation' },
  { key: 'transaction_count', label: 'Transaction' },
  { key: 'physical_count', label: 'Physical' },
  { key: 'digital_count', label: 'Digital' }
];

const bankLabel = (bank) => String(bank?.name || bank?.bank_name || '').trim();

/**
 * @param {string} rawDepartment  stored department value
 * @param {Array}  banks          optional bank list ({ name | bank_name, short_code })
 * @returns {{ type: string, bankName: string }}
 */
export function resolveCommitmentDepartment(rawDepartment, banks = []) {
  const raw = String(rawDepartment || '').trim();
  if (!raw) return { type: '', bankName: '' };

  const salesWithBank = raw.match(/^sales\s*-\s*(.+)$/i);
  if (salesWithBank) return { type: 'Sales', bankName: salesWithBank[1].trim() };
  if (/^sales(?:\s*&.*)?$/i.test(raw)) return { type: 'Sales', bankName: '' };
  if (/^it(?:\s*\/.*)?$/i.test(raw)) return { type: 'IT', bankName: '' };

  const direct = COMMITMENT_DEPARTMENTS.find(d => d.toLowerCase() === raw.toLowerCase());
  if (direct) return { type: direct, bankName: '' };

  const lower = raw.toLowerCase();
  const bank = (Array.isArray(banks) ? banks : []).find(b =>
    bankLabel(b).toLowerCase() === lower ||
    String(b?.short_code || '').trim().toLowerCase() === lower
  );
  if (bank) return { type: 'Sales', bankName: bankLabel(bank) };

  return { type: '', bankName: '' };
}

/**
 * Effective morning target for a saved commitment. The backend already stores
 * this in committed_count; the JSON fallback covers rows saved before that.
 */
export function getMorningTarget(commitment, departmentType) {
  const data = commitment?.commitment_data || {};
  const stored = Number(commitment?.committed_count || 0);
  if (departmentType === 'Backend') {
    const sum = BACKEND_COUNT_FIELDS.reduce((total, f) => total + (Number(data[f.key]) || 0), 0);
    return stored || sum;
  }
  if (departmentType === 'HR') {
    const sum = (Number(data.interview_count) || 0) + (Number(data.joining_count) || 0);
    return stored || sum;
  }
  return stored;
}

const isFilled = (value) => value !== '' && value !== null && value !== undefined;
const isNonNegInt = (value) => isFilled(value) && Number.isInteger(Number(value)) && Number(value) >= 0;

/**
 * Validate one morning commitment row for a department.
 * Returns '' when valid, or a user-facing error message.
 */
export function validateCommitmentRow(task, departmentType, salesBankName = '') {
  const description = String(task?.task_description || '').trim();
  const count = Number(task?.committed_count);
  const hasPositiveCount = isFilled(task?.committed_count) && Number.isFinite(count) && count > 0;
  const data = task?.commitment_data || {};

  switch (departmentType) {
    case 'Sales':
      if (!salesBankName && !String(task?.bank_name || '').trim()) return 'Select the bank for your Sales commitment.';
      return hasPositiveCount ? '' : 'Enter a committed quantity greater than 0.';
    case 'IT':
    case 'Trainer':
      return hasPositiveCount ? '' : `Enter a committed quantity greater than 0 for ${departmentType}.`;
    case 'Backend': {
      if (!String(task?.bank_name || '').trim()) return 'Select a bank for the Backend commitment.';
      const filled = BACKEND_COUNT_FIELDS.filter(f => isFilled(data[f.key]));
      if (filled.some(f => !isNonNegInt(data[f.key]))) return 'Backend process counts must be whole numbers of 0 or more.';
      return (filled.length || description) ? '' : 'Enter at least one Backend process count or a task description.';
    }
    case 'MIS':
    case 'Accounts':
      return description ? '' : `Describe today's ${departmentType} task.`;
    case 'HR':
      return (isNonNegInt(data.interview_count) && isNonNegInt(data.joining_count))
        ? ''
        : 'Enter both committed interviews and joinings (0 is allowed).';
    case 'Other':
      if (isFilled(task?.committed_count) && !(Number.isFinite(count) && count >= 0)) return 'Committed quantity must be 0 or more.';
      return '';
    default:
      // Generic / legacy form
      return (String(task?.task_category || '').trim() && hasPositiveCount)
        ? ''
        : 'Complete the category and committed quantity for every structured task row, or remove the empty row.';
  }
}
