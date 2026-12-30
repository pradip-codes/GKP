/** Dates and "closed" marks of the birthday popup and banners. All dates are the dates in India. */

/** Today in India as 'YYYY-MM-DD'. */
export const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const lastDayOfMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Days until the birthday in the current month: 0 = today. Null when it is in another month, already over, or unknown.
 * A 29 February birthday is on 28 February in a year without that day.
 */
export function birthdayThisMonth(dateOfBirth, today = todayInIndia()) {
  if (!dateOfBirth) return null;
  const date = new Date(dateOfBirth);
  if (Number.isNaN(date.getTime())) return null;
  // The API sends the date as midnight of the server, in UTC or in IST: +5:30 gives the right day for both
  const [, month, day] = new Date(date.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10).split('-').map(Number);
  const [year, thisMonth, thisDay] = today.split('-').map(Number);
  if (month !== thisMonth) return null;
  const daysLeft = Math.min(day, lastDayOfMonth(year, month)) - thisDay;
  return daysLeft >= 0 ? daysLeft : null;
}

/** Whether `name` was closed for this period (a day or a month) in this browser. One key per name, so nothing piles up. */
export function isClosed(name, period) {
  try {
    return localStorage.getItem(`birthday:${name}`) === period;
  } catch {
    return false;
  }
}

export function markClosed(name, period) {
  try {
    localStorage.setItem(`birthday:${name}`, period);
  } catch {
    // Storage is off or full: it stays closed until the page is opened again
  }
}
