/** Shared by the incentive plan list and its form. Same rules as the website's incentivePlan.js. */
export const PLANS_URL = '/employees/designation-incentive-rules/plans';
export const OPTIONS_URL = '/employees/designation-incentive-rules/plan-options';
export const OLDER_RULES_URL = '/employees/designation-incentive-rules';

export const MAX_PRODUCTS = 3;
export const MAX_DESCRIPTION = 1000;
export const DESIGNATIONS = [{ value: 'TC', label: 'TC' }, { value: 'TL', label: 'TL' }, { value: 'MANAGER', label: 'Manager' }, { value: 'SENIOR_MANAGER', label: 'Senior Manager' }];
export const designationLabel = (code: string) => DESIGNATIONS.find((d) => d.value === code)?.label || code;
export const formatINR = (value: any) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

export interface Rate { category: string; incentive_rate: string | number }
export interface Slab { min_target: number; max_target: number | null; incentive: string | number }

// Dates are 'YYYY-MM-DD' text and months 'YYYY-MM', so no time zone can move a day
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const lastDay = (month: string) => {
  const [year, number] = month.split('-').map(Number);
  return `${month}-${String(new Date(year, number, 0).getDate()).padStart(2, '0')}`;
};
export const formatMonth = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
export const isWholeMonths = (from: string, to: string) => from.endsWith('-01') && to === lastDay(to.slice(0, 7));
export const formatDay = (date: string) => date.split('-').reverse().join('/');
/** "Dec 2026", "Dec 2026 to Mar 2027", or exact days when a month is covered only partly */
export const formatPeriod = ({ effective_from: from, effective_to: to }: { effective_from: string; effective_to: string }) => {
  if (!isWholeMonths(from, to)) return from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`;
  return from.slice(0, 7) === to.slice(0, 7) ? formatMonth(from) : `${formatMonth(from)} to ${formatMonth(to)}`;
};

export const isDirectRate = (categories: Rate[]) => categories.length === 1;
export const targetText = (p: any) => (p.target_type === 'SALARY_BASED' ? `salary ÷ ${Number(p.salary_divisor).toLocaleString('en-IN')}` : `${p.fixed_target} cards`);
/** "NTB ₹500, ETB ₹300", the slabs when they pay instead, or "₹400 per card" */
export const ratesText = ({ card_categories: categories = [], target_slabs: slabs = [] }: { card_categories?: Rate[]; target_slabs?: Slab[] }) => {
  if (slabs.length) return `Cards above target: ${slabs.map((s) => `${s.min_target + 1}${s.max_target === null ? '+' : `–${s.max_target}`} at ${formatINR(s.incentive)}`).join(', ')}`;
  if (isDirectRate(categories)) return `${formatINR(categories[0].incentive_rate)} per card`;
  return categories.map((c) => `${c.category} ${formatINR(c.incentive_rate)}`).join(', ');
};
