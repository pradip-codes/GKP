import api from '../../services/api';
import { formatDay } from '../promotions/promotionUtils';

export const MEDICAL = 'Medical Emergency';
export const REASONS = [MEDICAL, 'Family Issues / Family Emergency', 'Educational Purpose', 'Family Function', 'Personal Work', 'Religious Function', 'Other'];
export const SESSION_LABELS = { FIRST_HALF: 'First Half', SECOND_HALF: 'Second Half' };
export const STATUS_LABELS = { PENDING_APPROVAL: 'With approver', PENDING_SUPER_ADMIN: 'With Super Admin', APPROVED: 'Approved', REJECTED: 'Rejected' };
// [light, dark] text color; the background is the same color, faded
export const STATUS_COLORS = { PENDING_APPROVAL: ['#1D4ED8', '#60A5FA'], PENDING_SUPER_ADMIN: ['#92400E', '#FBBF24'], APPROVED: ['#166534', '#4ADE80'], REJECTED: ['#B91C1C', '#F87171'] };
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const isPending = (leave) => leave.status.startsWith('PENDING');
export const datesOf = (leave) => (leave.start_date === leave.end_date ? formatDay(leave.start_date) : `${formatDay(leave.start_date)} to ${formatDay(leave.end_date)}`);
export const lengthOf = (leave) => (leave.leave_type === 'HALF_DAY' ? `Half day (${SESSION_LABELS[leave.half_day_session] || 'session not set'})` : `${leave.total_days} working day${leave.total_days === 1 ? '' : 's'}`);

/** Opens the file in a new tab. The tab is opened first, because browsers block one that opens after a wait. Throws an Error with a readable text. */
export async function openMedicalReport(id) {
  const tab = window.open('', '_blank');
  if (!tab) throw new Error('The browser blocked the new tab. Please allow pop-ups for this site.');
  tab.opener = null;
  try {
    const res = await api.get(`/employee/leave/${id}/medical-report`, { responseType: 'blob', skipCache: true });
    const url = URL.createObjectURL(res.data);
    tab.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    tab.close();
    throw new Error('The medical report could not be opened.', { cause: err });
  }
}
