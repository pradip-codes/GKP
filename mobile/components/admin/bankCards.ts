// Shared rules for bank-wise credit card applications.
// Mirrors the website's ManageBankCardApplications.jsx; the backend compares these values exactly.
import apiClient from '../../services/api';

export const FINAL_STAGES = [
  'Customer Details', 'PAN Check', 'Resident Pincode Verification', 'QD Verification', 'Income Verification',
  'Office Mail Verification', 'Telco Verification', 'Application Generated', 'V-KYC', 'Dispatch',
  'Approved', 'Delivered', 'Declined',
];
export const QD_STATUSES = ['Pending', 'Completed', 'Failed'];
export const DISPATCH_STAGES = ['Not Dispatched', 'In Transit', 'Delivered', 'Returned'];

export const STATUS_FIELDS: { key: string; label: string; options: string[] }[] = [
  { key: 'final_stage', label: 'Final Stage', options: FINAL_STAGES },
  { key: 'app_code_status', label: 'App Code Status', options: ['Generated', 'Hold', 'Declined', 'Curable'] },
  { key: 'qd_status', label: 'QD Status', options: QD_STATUSES },
  { key: 'surrogate', label: 'Surrogate', options: ['Income Proof', 'Card on Card', 'CIBIL Score', 'Salary Surrogate', 'FD Backed'] },
  { key: 'income_status', label: 'Income Status', options: ['Verified', 'Unverified', 'Exempt'] },
  { key: 'blaze_status', label: 'Blaze Status', options: ['Clear', 'Match Flagged', 'In Process'] },
  { key: 'telco_stage', label: 'Telco Stage', options: ['Verified', 'Unverified', 'Failed', 'Not Initiated'] },
  { key: 'official_mail_status', label: 'Official Mail', options: ['Verified', 'Pending', 'Failed'] },
  { key: 'vkyc_status', label: 'V-KYC Status', options: ['Pending', 'Completed', 'Failed'] },
  { key: 'dispatch_stage', label: 'Dispatch Stage', options: DISPATCH_STAGES },
];

const ASSIST_KEYS = ['dob', 'mother_name', 'residence_address', 'company_name', 'designation', 'email', 'official_email', 'gross_monthly_income'];
const STATUS_KEYS = [...STATUS_FIELDS.map(f => f.key), 'not_interested_comment', 'kyc_pending_comment'];
const DECLINE_KEYS = ['decline_description', 'decline_code', 'curable_solved', 'curable_executive', 'other_comments'];
const SBI_ONLY_KEYS = [
  'credit_card_category', 'customer_name', 'customer_mobile', 'pan_number', 'resident_pincode', 'process_by',
  'pan_check_comments', 'qd_executive_name', 'resident_pin_comments', 'next_qd_date', 'resident_pin_comment', 'pan_check_executive',
];

export type BankCardForm = Record<string, string>;

/** SBI has its own table and endpoints. */
export const isSbiBank = (bank: any): boolean => {
  const code = String(bank?.short_code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = String(bank?.name || bank?.bank_name || '').toLowerCase();
  return code === 'sbi' || /^sbi\b/.test(name) || name.includes('state bank of india');
};

export const bankCardBase = (sbi: boolean) => (sbi ? '/sbi-credit-card-applications' : '/admin/bank-cards');

/** DATE columns arrive as a timestamp; use the local day, not the UTC one, so the date doesn't slip back. */
export const toDateInput = (v: any): string => {
  if (!v) return '';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const isValidDateInput = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export const formFromRecord = (record: any, sbi: boolean): BankCardForm => {
  const form: BankCardForm = { timeline_note: '' };
  [...ASSIST_KEYS, ...STATUS_KEYS, ...DECLINE_KEYS, ...SBI_ONLY_KEYS, 'pan_check_executive_name'].forEach(k => {
    const raw = k === 'app_code_status' && sbi ? record?.application_code_status : record?.[k];
    form[k] = k === 'dob' || k === 'next_qd_date' ? toDateInput(raw) : raw == null ? '' : String(raw);
  });
  return form;
};

const pick = (form: BankCardForm, keys: string[]) =>
  Object.fromEntries(keys.map(k => [k, (form[k] || '').trim() || null]));

// The SBI update clears the customer's DOB and email when they are left out, so always send the whole record.
const sbiPayload = (form: BankCardForm) => pick(form, [...ASSIST_KEYS, ...STATUS_KEYS, ...DECLINE_KEYS, ...SBI_ONLY_KEYS]);

export const saveBankCardDetails = async (id: string, form: BankCardForm, sbi: boolean) => {
  if (sbi) return apiClient.put(`${bankCardBase(true)}/${id}`, sbiPayload(form));
  return apiClient.patch(`${bankCardBase(false)}/${id}/assist`, pick(form, [...ASSIST_KEYS, 'pan_check_executive_name']));
};

export const saveBankCardStatus = async (id: string, form: BankCardForm, sbi: boolean) => {
  const note = (form.timeline_note || '').trim();
  if (sbi) {
    await apiClient.put(`${bankCardBase(true)}/${id}`, sbiPayload(form));
    if (note) {
      await apiClient.post(`${bankCardBase(true)}/${id}/timeline`, { stage: form.final_stage, activity: 'Status Notes logged', note });
    }
    return;
  }
  await apiClient.patch(`${bankCardBase(false)}/${id}/status`, { ...pick(form, STATUS_KEYS), timeline_note: note || null });
  // Decline details have their own endpoint, accepted only once the stage is Declined
  if (form.final_stage === 'Declined') {
    await apiClient.patch(`${bankCardBase(false)}/${id}/decline`, pick(form, DECLINE_KEYS));
  }
};
