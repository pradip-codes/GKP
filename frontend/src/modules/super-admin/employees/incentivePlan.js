// Shared by the incentive plan list (IncentivePlansTab) and its form (DesignationIncentiveModal).
export const PLANS_URL = '/employees/designation-incentive-rules/plans';
export const OPTIONS_URL = '/employees/designation-incentive-rules/plan-options';
export const OLDER_RULES_URL = '/employees/designation-incentive-rules';

export const MAX_PRODUCTS = 3;
export const MAX_DESCRIPTION = 1000;
export const DESIGNATIONS = [['TC', 'TC'], ['TL', 'TL'], ['MANAGER', 'Manager'], ['SENIOR_MANAGER', 'Senior Manager']];
export const designationLabel = (code) => DESIGNATIONS.find(([value]) => value === code)?.[1] || code;
export const formatINR = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

// Only credit cards are calculated and paid. Loan on Card and Insurance are saved and shown as plan setup.
export const PRODUCT_CATEGORIES = [['CREDIT_CARD', 'Credit Card'], ['LOAN_ON_CARD', 'Loan on Card'], ['INSURANCE', 'Insurance']];
export const INSURANCE_TYPES = [['HEALTH', 'Health'], ['LIFE', 'Life'], ['TERM', 'Term'], ['GENERAL', 'General'], ['MOTOR', 'Motor']];
export const isCard = (item) => (item.product_category || 'CREDIT_CARD') === 'CREDIT_CARD';
export const unitOf = (item) => (isCard(item) ? 'card' : item.product_category === 'INSURANCE' ? 'policy' : 'case');
export const SETUP_LABEL = 'Setup only, not paid yet';

export const GOLD = '#D9A441';
export const HEADER_BACKGROUND = 'linear-gradient(120deg, #0B2239 0%, #0F3E63 60%, #166397 100%)';

// Dates are handled as 'YYYY-MM-DD' text and months as 'YYYY-MM'. toISOString() would move the 1st to the previous day in India.
export const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
export const currentMonth = () => today().slice(0, 7);
export const lastDay = (month) => {
  const [year, number] = month.split('-').map(Number);
  return `${month}-${String(new Date(year, number, 0).getDate()).padStart(2, '0')}`;
};
export const formatMonth = (date) => new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, 1)
  .toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
export const isWholeMonths = (from, to) => from.endsWith('-01') && to === lastDay(to.slice(0, 7));
const formatDay = (date) => date.split('-').reverse().join('/');
/** "Dec 2026", "Dec 2026 – Mar 2027", or "10/12/2026 – 25/12/2026" when a month is covered only partly */
export const formatPeriod = ({ effective_from: from, effective_to: to }) => {
  if (!isWholeMonths(from, to)) return from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`;
  return from.slice(0, 7) === to.slice(0, 7) ? formatMonth(from) : `${formatMonth(from)} – ${formatMonth(to)}`;
};

export const isDirectRate = (categories) => categories.length === 1;
export const targetText = (product) => (product.target_type === 'SALARY_BASED'
  ? `Salary ÷ ${Number(product.salary_divisor).toLocaleString('en-IN')}` : `${product.fixed_target} cards`);
/** "Target 25 cards", "Target 5 cases", or "No target" */
export const targetLine = (product) => {
  if (isCard(product)) return `Target ${targetText(product)}`;
  return product.fixed_target > 0 ? `Target ${product.fixed_target} ${product.product_category === 'INSURANCE' ? 'policies' : 'cases'}` : 'No target';
};
/** "NTB ₹500 · ETB ₹300", the slabs when they pay instead, or "₹400 per card" */
export const ratesText = (item) => {
  const { card_categories: categories = [], target_slabs: slabs = [] } = item;
  if (slabs.length) return `Cards above target: ${slabs.map((s) => `${s.min_target + 1}${s.max_target === null ? '+' : `–${s.max_target}`} at ${formatINR(s.incentive)}`).join(' · ')}`;
  if (isDirectRate(categories)) return `${formatINR(categories[0].incentive_rate)} per ${unitOf(item)}`;
  return categories.map((c) => `${c.category} ${formatINR(c.incentive_rate)}`).join(' · ');
};
