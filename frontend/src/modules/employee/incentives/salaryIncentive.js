// Shared by the screens that show incentives paid through salary (December 2026 onward).
export const ROLE_NAMES = { TC: 'TC', TL: 'Team Leader', MANAGER: 'Manager', SENIOR_MANAGER: 'Senior Manager' };

export const isSupervisor = (role) => ['TL', 'MANAGER', 'SENIOR_MANAGER'].includes(role);

export const formatINR = (amount) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(amount || 0));

export const plural = (count, word) => `${count} ${word}${Number(count) === 1 ? '' : 's'}`;

/** 'YYYY-MM' as "January 2027" */
export const monthLabel = (key) => {
  const [year, month] = String(key).split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};

/** The current month in India as 'YYYY-MM' */
export const currentMonthIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
