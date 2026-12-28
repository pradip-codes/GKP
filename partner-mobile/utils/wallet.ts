// Plain wording for the wallet records the server sends.

export const WITHDRAW_MIN = 100;
export const WITHDRAW_MAX = 50000;
export const TDS_RATE = 0.02;

export const num = (v: any): number => Number(v) || 0;
export const inr = (v: any): string => {
  const n = num(v);
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

/** The server rounds the same way when it creates the request. */
export const tdsOf = (amount: number) => Math.round(amount * TDS_RATE * 100) / 100;

export const shortDate = (v: any): string => {
  const d = new Date(v);
  return !v || isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** "•••• 4321", or nothing when the number is missing or could not be read. */
export const maskAccount = (v: any): string => {
  const digits = String(v || '');
  return /^\d{4,}$/.test(digits) ? `•••• ${digits.slice(-4)}` : '';
};

export type Tone = 'good' | 'wait' | 'bad' | 'plain';

export const withdrawalStatus = (status: any): { label: string; tone: Tone; open: boolean } => {
  const s = String(status || '').toLowerCase();
  if (s === 'pending') return { label: 'Waiting for approval', tone: 'wait', open: true };
  if (s === 'approved') return { label: 'Approved', tone: 'wait', open: true };
  if (s === 'processing') return { label: 'Sent to bank', tone: 'wait', open: true };
  if (['transferred', 'processed', 'completed', 'paid'].includes(s)) return { label: 'Paid', tone: 'good', open: false };
  if (s === 'rejected') return { label: 'Rejected', tone: 'bad', open: false };
  if (s === 'failed') return { label: 'Failed', tone: 'bad', open: false };
  if (s === 'cancelled') return { label: 'Cancelled', tone: 'plain', open: false };
  return { label: s ? s.replace(/_/g, ' ') : 'Unknown', tone: 'plain', open: false };
};

const TITLES: Record<string, string> = {
  PERSONAL_COMMISSION: 'Commission', TEAM_COMMISSION: 'Team commission', REFERRAL_BONUS: 'Referral bonus',
  OVERRIDE_COMMISSION: 'Override commission', COMMISSION_RELEASE: 'Commission released', INCENTIVE_RELEASE: 'Incentive',
  OVERTIME_BONUS: 'Overtime pay', WITHDRAWAL_SETTLED: 'Paid to bank', WITHDRAWAL: 'Withdrawal', REVERSAL: 'Money returned', RECHARGE: 'Recharge',
  ADJUSTMENT: 'Adjustment', COMMISSION_REJECTED: 'Commission rejected', PENALTY_DEDUCTION: 'Deduction',
};

/**
 * Rows that repeat another row: a hold that was released (its release has its own row), a withdrawal request
 * (listed under Withdrawals), and the note added when a commission is rejected.
 */
export const isRepeatRow = (tx: any): boolean => {
  const type = String(tx.transaction_type || '').toUpperCase();
  const status = String(tx.status || '').toLowerCase();
  return status === 'hold released' || (type === 'WITHDRAWAL' && status === 'pending') || (!num(tx.credit) && !num(tx.debit));
};

export interface Activity { id: string; title: string; detail: string; date: string; amount: number; out: boolean; note?: string; tone: Tone }

/** One ledger entry, with the wording that explains rows left out of Transactions. */
export const toLedgerEntry = (tx: any): Activity => {
  const a = toActivity(tx);
  const status = String(tx.status || '').toLowerCase();
  if (status === 'hold released') return { ...a, note: 'Moved from hold', tone: 'plain' };
  if (String(tx.transaction_type || '').toUpperCase() === 'WITHDRAWAL' && status === 'pending') return { ...a, note: 'Requested', tone: 'plain' };
  return a;
};

export const toActivity = (tx: any): Activity => {
  const type = String(tx.transaction_type || '').toUpperCase();
  const status = String(tx.status || '').toLowerCase();
  const out = num(tx.debit) > 0;
  const text = String(tx.description || '').replace(/\s*\[[^\]]*by Admin\]\s*/gi, '').trim();
  // The server fills these in when it finds no customer or product
  const product = tx.product_name && tx.product_name !== 'General Financial Commission' ? tx.product_name : '';
  const customer = tx.application_id && tx.customer_name !== 'Customer Applicant' ? tx.customer_name : '';
  const rejected = status === 'rejected';
  const waiting = ['pending', 'pending approval'].includes(status);
  return {
    id: String(tx.id),
    title: TITLES[type] || type.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) || 'Transaction',
    detail: [customer, product].filter(Boolean).join(' • ') || text,
    date: shortDate(tx.created_at),
    amount: out ? num(tx.debit) : num(tx.credit),
    out,
    note: rejected ? 'Rejected' : waiting ? 'On hold' : undefined,
    tone: rejected ? 'bad' : waiting ? 'wait' : out ? 'plain' : 'good',
  };
};

/** What stops a withdrawal of this amount, or an empty string. */
export const withdrawError = (text: string, available: number): string => {
  if (!text) return 'Enter an amount';
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return 'Enter a valid amount, for example 1500';
  const amount = Number(text);
  if (amount < WITHDRAW_MIN) return `The smallest withdrawal is ${inr(WITHDRAW_MIN)}`;
  if (amount > available) return `You can withdraw up to ${inr(available)}`;
  if (amount > WITHDRAW_MAX) return `You can withdraw up to ${inr(WITHDRAW_MAX)} at a time`;
  return '';
};
