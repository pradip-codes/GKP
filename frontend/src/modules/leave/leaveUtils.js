import api from '../../services/api';
import { formatDay } from '../promotions/promotionUtils';

export const MEDICAL = 'Medical Emergency';
export const REASONS = [MEDICAL, 'Family Issues / Family Emergency', 'Educational Purpose', 'Family Function', 'Personal Work', 'Religious Function', 'Other'];
export const SESSION_LABELS = { FIRST_HALF: 'First Half', SECOND_HALF: 'Second Half' };
export const DAY_LABELS = { FULL_DAY: 'Full Day', ...SESSION_LABELS, HALF_DAY: 'Half Day' };
export const STATUS_LABELS = { PENDING_APPROVAL: 'With approver', PENDING_SUPER_ADMIN: 'With Super Admin', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Withdrawn' };
// [light, dark] text color; the background is the same color, faded
export const STATUS_COLORS = { PENDING_APPROVAL: ['#1D4ED8', '#60A5FA'], PENDING_SUPER_ADMIN: ['#92400E', '#FBBF24'], APPROVED: ['#166534', '#4ADE80'], REJECTED: ['#B91C1C', '#F87171'], CANCELLED: ['#475569', '#CBD5E1'] };
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const isPending = (leave) => leave.status.startsWith('PENDING');
export const datesOf = (leave) => (leave.start_date === leave.end_date ? formatDay(leave.start_date) : `${formatDay(leave.start_date)} to ${formatDay(leave.end_date)}`);
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
/** '1.5 Days = 1 Full Day + 1 Half Day' */
export const summaryOf = (full, half) => `${plural(full + half * 0.5, 'Day')} = ${[full && plural(full, 'Full Day'), half && plural(half, 'Half Day')].filter(Boolean).join(' + ')}`;
export const lengthOf = (leave) => {
  if (leave.leave_type === 'HALF_DAY') return `Half day (${SESSION_LABELS[leave.half_day_session] || 'session not set'})`;
  if (leave.leave_type === 'MIXED') return summaryOf(leave.full_days, leave.half_days);
  return plural(leave.total_days, 'working day');
};

/** The file as a Blob. Throws an Error with a readable text. */
export async function loadMedicalReport(id) {
  try {
    return (await api.get(`/employee/leave/${id}/medical-report`, { responseType: 'blob', skipCache: true })).data;
  } catch (err) {
    throw new Error('The medical report could not be opened.', { cause: err });
  }
}

/** Opens the file in a new tab. The tab is opened first, because browsers block one that opens after a wait. Throws an Error with a readable text. */
export async function openMedicalReport(id) {
  const tab = window.open('', '_blank');
  if (!tab) throw new Error('The browser blocked the new tab. Please allow pop-ups for this site.');
  tab.opener = null;
  try {
    const url = URL.createObjectURL(await loadMedicalReport(id));
    tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    tab.close();
    throw err;
  }
}
