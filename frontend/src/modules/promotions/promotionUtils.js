export const POLICY = 'Promotions are granted based on verified monthly performance, target achievement, and attendance consistency.';

export const ROLE_LABELS = { EMPLOYEE: 'Employee (self)', SENIOR_MANAGER: 'Senior Manager', HR: 'HR', SENIOR_HR: 'Senior HR', SUPER_ADMIN: 'Super Admin (direct)' };
export const STATUS_LABELS = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', REVOKED: 'Revoked' };
// [light, dark] text color; the background is the same color, faded
export const STATUS_COLORS = { PENDING: ['#92400E', '#FBBF24'], APPROVED: ['#166534', '#4ADE80'], REJECTED: ['#B91C1C', '#F87171'], REVOKED: ['#475569', '#CBD5E1'] };

export const rupees = (value) => (Number(value) > 0 ? `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Not set');
/** Of a day 'YYYY-MM-DD' or a time. */
export const formatDay = (value) => (value ? new Date(String(value).length === 10 ? `${value}T00:00:00+05:30` : value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '');
export const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** percentage null: there was no salary before. */
export const calculateHike = (oldSalary, newSalary) => {
  const amount = Math.round((Number(newSalary) - Number(oldSalary || 0)) * 100) / 100;
  return { amount, percentage: Number(oldSalary) > 0 ? (amount / Number(oldSalary)) * 100 : null };
};
export const hikeText = (percentage) => `+${Number(percentage).toFixed(1)}%`;

export const messageOf = (err, fallback) => err?.response?.data?.message || fallback;
