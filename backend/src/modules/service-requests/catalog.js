/**
 * Services our own team completes: the website and both apps build their forms from this list.
 * payFirst: the customer knows the amount and pays with the request. Otherwise staff quote a price first.
 */
const text = (key, label, extra = {}) => ({ key, label, type: 'text', required: true, max: 100, ...extra });
const digits = (key, label, pattern, max, hint) => ({ key, label, type: 'digits', required: true, pattern, max, hint });
const choice = (key, label, options, extra = {}) => ({ key, label, type: 'choice', required: true, options, ...extra });
const date = (key, label, extra = {}) => ({ key, label, type: 'date', required: true, ...extra });
const mobile = (key = 'mobile', label = 'Mobile number') => digits(key, label, '^[6-9][0-9]{9}$', 10, '10 digits');
const people = (label) => ({ key: 'people', label, type: 'people', required: true, max: 6 });
const note = { key: 'note', label: 'Anything else we should know? (optional)', type: 'text', required: false, max: 300 };
const contact = [mobile('contact', 'Contact mobile number'), note];
const SIM = ['Airtel', 'Jio', 'Vi', 'BSNL', 'MTNL'];

const SERVICES = {
  prepaid: { label: 'Prepaid recharge', category: 'recharge', payFirst: true, max: 10000, fields: [mobile(), choice('operator', 'Operator', SIM), text('plan', 'Plan or validity (optional)', { required: false })] },
  postpaid: { label: 'Postpaid bill', category: 'recharge', payFirst: true, max: 10000, fields: [mobile(), choice('operator', 'Operator', SIM)] },
  dth: {
    label: 'DTH recharge', category: 'recharge', payFirst: true, max: 10000,
    fields: [digits('customer_id', 'Customer ID / smart card number', '^[0-9]{6,20}$', 20, '6 to 20 digits'), choice('operator', 'Operator', ['Tata Play', 'Airtel Digital TV', 'Dish TV', 'd2h', 'Sun Direct'])],
  },
  fastag: {
    label: 'FASTag recharge', category: 'recharge', payFirst: true, max: 10000,
    fields: [text('vehicle', 'Vehicle number', { pattern: '^[A-Z0-9]{5,12}$', max: 12, upper: true, hint: 'For example MH12AB1234' }), text('bank', 'FASTag issuing bank')],
  },
  loan: {
    label: 'Loan repayment', category: 'recharge', payFirst: true, max: 100000,
    fields: [text('lender', 'Bank or finance company'), text('loan_account', 'Loan account number', { pattern: '^[A-Z0-9\\/\\-]{5,30}$', max: 30, upper: true }), text('borrower', 'Borrower name'), mobile('mobile', 'Mobile number registered with the lender')],
  },
  flight: {
    label: 'Flight booking', category: 'travel',
    fields: [text('from', 'From city'), text('to', 'To city'), date('date', 'Travel date'), date('return_date', 'Return date (optional)', { required: false, after: 'date' }), choice('travel_class', 'Class', ['Economy', 'Premium Economy', 'Business']), people('Passengers'), ...contact],
  },
  train: {
    label: 'Train booking', category: 'travel',
    fields: [text('from', 'From station'), text('to', 'To station'), date('date', 'Travel date'), text('train', 'Train name or number (optional)', { required: false }), choice('travel_class', 'Class', ['Sleeper', 'AC 3 Tier', 'AC 3 Economy', 'AC 2 Tier', 'AC First', 'Chair Car', 'Second Sitting']), choice('quota', 'Quota', ['General', 'Tatkal', 'Ladies', 'Senior Citizen']), people('Passengers'), ...contact],
  },
  bus: {
    label: 'Bus booking', category: 'travel',
    fields: [text('from', 'From city'), text('to', 'To city'), date('date', 'Travel date'), choice('bus_type', 'Bus type', ['AC Sleeper', 'AC Seater', 'Non-AC Sleeper', 'Non-AC Seater']), choice('time', 'Departure', ['Morning', 'Afternoon', 'Evening', 'Night', 'Any time']), people('Passengers'), ...contact],
  },
  hotel: {
    label: 'Hotel booking', category: 'travel',
    fields: [text('city', 'City or area'), date('date', 'Check-in'), date('return_date', 'Check-out', { after: 'date' }), choice('rooms', 'Rooms', ['1', '2', '3', '4', '5']), choice('budget', 'Budget per night', ['Up to ₹1,500', '₹1,500 to ₹3,000', '₹3,000 to ₹6,000', 'Above ₹6,000']), people('Guests'), ...contact],
  },
};

// Used only while the automatic recharge for the same service is not available
const REPLACED_BY_RECHARGE = ['prepaid', 'postpaid', 'dth'];
const GENDERS = ['Male', 'Female', 'Other'];

const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const bad = (message) => Object.assign(new Error(message), { statusCode: 400 });
const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

const readPeople = (field, value) => {
  const list = Array.isArray(value) ? value : [];
  if (!list.length || list.length > field.max) throw bad(`${field.label}: add 1 to ${field.max} people`);
  return list.map((person) => {
    const name = clean(person?.name);
    const age = Number(person?.age);
    if (name.length < 2 || name.length > 80 || !/\p{L}/u.test(name)) throw bad(`${field.label}: enter each person's full name`);
    if (clean(person?.age) === '' || !Number.isInteger(age) || age < 0 || age > 120) throw bad(`${field.label}: enter a valid age for ${name}`);
    if (!GENDERS.includes(person?.gender)) throw bad(`${field.label}: select the gender of ${name}`);
    return { name, age, gender: person.gender };
  });
};

const readDate = (field, value, details) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw bad(`${field.label}: enter a valid date`);
  if (value < todayInIndia()) throw bad(`${field.label}: the date has passed`);
  if (field.after && value < details[field.after]) throw bad(`${field.label}: choose a later date`);
  return value;
};

/** The checked answers of a form, by field key. Throws a 400 with the reason. */
const readDetails = (serviceId, input = {}) => {
  const details = {};
  for (const field of SERVICES[serviceId].fields) {
    if (field.type === 'people') { details[field.key] = readPeople(field, input[field.key]); continue; }
    let value = clean(input[field.key]);
    if (field.upper) value = value.toUpperCase().replace(/\s/g, '');
    if (!value) {
      if (field.required) throw bad(`${field.label} is required`);
      continue;
    }
    if (field.type === 'date') { details[field.key] = readDate(field, value, details); continue; }
    if (value.length > (field.max || 100)) throw bad(`${field.label} is too long`);
    if (field.type === 'choice' && !field.options.includes(value)) throw bad(`Select a valid option for ${field.label}`);
    if (field.pattern && !new RegExp(field.pattern).test(value)) throw bad(`${field.label}: ${field.hint || 'enter a valid value'}`);
    details[field.key] = value;
  }
  if (details.from && details.from.toLowerCase() === details.to.toLowerCase()) throw bad('From and To must be different');
  if (serviceId === 'hotel' && details.return_date === details.date) throw bad('Check-out must be after check-in');
  return details;
};

const showDate = (iso) => iso.split('-').reverse().join('-');
/** [{ label, value }] for showing a request on any screen */
const describe = (serviceId, details) => (SERVICES[serviceId]?.fields || []).filter((f) => details[f.key]).map((f) => ({
  label: f.label.replace(' (optional)', '').replace('Anything else we should know?', 'Note'),
  value: f.type === 'people' ? details.people.map((p) => `${p.name} (${p.age}, ${p.gender})`).join(', ') : f.type === 'date' ? showDate(details[f.key]) : details[f.key],
}));
const summarise = (serviceId, d) => {
  if (d.from) return `${d.from} to ${d.to}, ${showDate(d.date)}`;
  if (serviceId === 'hotel') return `${d.city}, ${showDate(d.date)} to ${showDate(d.return_date)}`;
  return [d.operator || d.bank || d.lender, d.mobile && serviceId !== 'loan' ? d.mobile : d.customer_id || d.vehicle || d.loan_account].filter(Boolean).join(' - ');
};

module.exports = { SERVICES, REPLACED_BY_RECHARGE, GENDERS, readDetails, describe, summarise };
