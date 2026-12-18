// Contest dates are always entered and shown in Indian time, whatever the device is set to.
const IST = 'Asia/Kolkata';

// "2026-12-31" + "18:00" → timestamp with the IST offset, ready for the API
export const istToIso = (date, time) => `${date}T${time || '23:59'}:00+05:30`;

// Timestamp → { date: "2026-12-31", time: "18:00" } for date and time inputs
export const toIstParts = (value) => {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return { date: '', time: '' };
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d),
    time: new Intl.DateTimeFormat('en-GB', { timeZone: IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
  };
};

// "31/12/2026, 6:00 pm"
export const formatContestEnd = (value) =>
  new Date(value).toLocaleString('en-IN', {
    timeZone: IST, day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
  });
