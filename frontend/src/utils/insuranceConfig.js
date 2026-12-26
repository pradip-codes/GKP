/**
 * Insurance settings shared by the Super Admin product form, the apply form, the remark form and exports.
 * Keep in step with backend/src/modules/crm/insurance.service.js
 */
export const INSURANCE_TYPES = [
  { slug: 'health-insurance', title: 'Health Insurance' },
  { slug: 'life-insurance', title: 'Life Insurance' },
  { slug: 'term-insurance', title: 'Term Insurance' },
  { slug: 'general-insurance', title: 'General Insurance' },
  { slug: 'motor-insurance', title: 'Motor Insurance' }
];
export const INSURANCE_TYPE_NAMES = INSURANCE_TYPES.map(t => t.title);

export const POLICY_TYPES = ['Individual', 'Family Floater'];
export const FAMILY_FLOATER = 'Family Floater';
export const GENDERS = ['Male', 'Female'];
export const MARITAL_STATUSES = ['Single', 'Married', 'Divorced', 'Widowed'];
export const CHILD_TYPES = ['Son', 'Daughter'];
export const MAX_CHILDREN = 3;
export const POLICY_TENURES = ['1 Year', '2 Years', '3 Years', '5 Years', '10 Years', '15 Years', '20 Years', '25 Years', '30 Years'];
export const SUM_INSURED_AMOUNTS = [
  50000, 100000, 200000, 300000, 500000, 750000, 1000000, 1500000, 2000000, 2500000,
  5000000, 7500000, 10000000, 15000000, 20000000, 30000000, 50000000, 100000000
];

const text = (v) => String(v ?? '').trim();

/** True for a product, application, lead or wallet row that belongs to insurance. */
export const isInsurance = (row) =>
  [row?.category, row?.product_category, row?.category_slug, row?.product?.category].some(v => text(v).toLowerCase().includes('insurance'));

// First match wins, so an insurer's own name ("HDFC Life ... Term Plan") does not hide the real type
const INSURANCE_TYPE_RULES = [
  ['motor-insurance', /motor|vehicle|\bcars?\b|\bbikes?\b|wheeler|scooter/],
  ['health-insurance', /health|mediclaim|hospital|critical illness/],
  ['term-insurance', /\bterm\b|\bterm(?:insurance|plan)/],
  ['life-insurance', /life(?!style|line)/]
];

/** Slug of one of the five types (same rules as the backend): type fields, then the policy name, then General. */
export const getInsuranceTypeSlug = (row) => {
  const find = (value) => {
    const s = text(value).toLowerCase().replace(/[-_]+/g, ' ').replace(/\b(?:long|short|mid) ?term\b/g, ' ');
    return INSURANCE_TYPE_RULES.find(([, pattern]) => pattern.test(s))?.[0];
  };
  return [row?.insurance_type, row?.insurance_type_slug, row?.sub_category, row?.category,
    row?.product_category, row?.product_name, row?.policy_name, row?.name].map(find).find(Boolean) || 'general-insurance';
};

export const getInsuranceTypeTitle = (slug) => INSURANCE_TYPES.find(t => t.slug === slug)?.title || 'Insurance';

/** Label of an insurance application row, e.g. "Health Insurance". */
export const getInsuranceTypeLabel = (row) => getInsuranceTypeTitle(getInsuranceTypeSlug(row));

/** Type slugs an account may work on. insurance_types empty with has_insurance set = every type. */
export const getAssignedInsuranceTypes = (account) => {
  if (!account?.has_insurance) return [];
  const all = INSURANCE_TYPES.map(t => t.slug);
  return account.insurance_types ? all.filter(slug => account.insurance_types.includes(slug)) : all;
};

/** Accepts an array, a JSON array string or a comma separated string. */
export const parseList = (value) => {
  let list = value;
  if (typeof value === 'string') {
    if (!value.trim()) return [];
    try { list = JSON.parse(value); } catch { list = value.split(','); }
  }
  if (list === null || list === undefined) return [];
  return [...new Set((Array.isArray(list) ? list : [list]).map(text).filter(Boolean))];
};

/** Policy types the Super Admin selected on the product; never a default. */
export const getAllowedPolicyTypes = (product) => {
  const saved = parseList(product?.policy_type).map(v => v.toLowerCase());
  return POLICY_TYPES.filter(t => saved.includes(t.toLowerCase()));
};

export const getSumInsuredOptions = (product) =>
  [...new Set(parseList(product?.sum_insured_options).map(Number).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);

export const getTenureOptions = (product) => parseList(product?.policy_tenure);

export const formatRupees = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export const formatSumInsured = (amount) => {
  const n = Number(amount || 0);
  const short = (v) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (n >= 10000000) return `₹${short(n / 10000000)} Crore`;
  if (n >= 100000) return `₹${short(n / 100000)} Lakh`;
  return formatRupees(n);
};

export const getSpouseRelation = (gender) => (gender === 'Male' ? 'Wife' : gender === 'Female' ? 'Husband' : 'Spouse');

// ── Export masking (insurance rows, every role) ────────────────────────────
export const maskInsuranceMobile = (value) => {
  const digits = text(value).replace(/\D/g, '');
  return digits ? `XXXXXX${digits.slice(-4)}` : '';
};
export const maskInsurancePan = (value) => {
  const pan = text(value).toUpperCase();
  if (!pan || pan === 'N/A' || pan === 'NA') return '';
  return `XXXXXX${pan.slice(-4)}`;
};

// ── Type-specific policy fields (Super Admin → Add Insurance) ──────────────
// type: text | number | select | multi | textarea
const YES_NO = ['Yes', 'No'];
const RIDERS = ['Accidental Death Benefit', 'Critical Illness', 'Waiver of Premium', 'Disability Benefit', 'Income Benefit', 'Terminal Illness'];

export const PRODUCT_FIELDS = {
  'health-insurance': [
    { key: 'health_plan_type', label: 'Plan Type', type: 'select', options: ['Basic Health Plan', 'Top-up', 'Super Top-up', 'Critical Illness', 'Senior Citizen', 'Hospital Cash'] },
    { key: 'health_room_rent_limit', label: 'Room Rent Limit', type: 'text', placeholder: 'e.g. Single Private AC Room' },
    { key: 'health_ped_waiting_period', label: 'Pre-existing Disease Waiting Period', type: 'text', placeholder: 'e.g. 3 Years' },
    { key: 'health_initial_waiting_period', label: 'Initial Waiting Period', type: 'text', placeholder: 'e.g. 30 Days' },
    { key: 'health_network_hospitals', label: 'Cashless Network Hospitals', type: 'number' },
    { key: 'health_co_payment', label: 'Co-payment', type: 'text', placeholder: 'e.g. 10% above 60 years' },
    { key: 'health_pre_hospitalisation', label: 'Pre-hospitalisation Cover (Days)', type: 'number' },
    { key: 'health_post_hospitalisation', label: 'Post-hospitalisation Cover (Days)', type: 'number' },
    { key: 'health_day_care', label: 'Day Care Procedures', type: 'select', options: YES_NO },
    { key: 'health_maternity', label: 'Maternity Cover', type: 'select', options: YES_NO },
    { key: 'health_restoration', label: 'Sum Insured Restoration', type: 'select', options: YES_NO },
    { key: 'health_no_claim_bonus', label: 'No Claim Bonus', type: 'text', placeholder: 'e.g. 50% per year, up to 100%' },
    { key: 'health_exclusions', label: 'Exclusions', type: 'textarea' }
  ],
  'life-insurance': [
    { key: 'life_plan_type', label: 'Plan Type', type: 'select', options: ['Endowment', 'Money Back', 'Whole Life', 'ULIP', 'Child Plan', 'Pension Plan'] },
    { key: 'life_policy_term_min', label: 'Minimum Policy Term (Years)', type: 'number' },
    { key: 'life_policy_term_max', label: 'Maximum Policy Term (Years)', type: 'number' },
    { key: 'life_premium_payment_term', label: 'Premium Payment Term', type: 'text', placeholder: 'e.g. 10 Years' },
    { key: 'life_benefit_type', label: 'Benefit Type', type: 'select', options: ['Death Benefit', 'Maturity Benefit', 'Death Benefit + Maturity Benefit'] },
    { key: 'life_bonus_type', label: 'Bonus Type', type: 'text', placeholder: 'e.g. Reversionary Bonus' },
    { key: 'life_surrender_available', label: 'Surrender Available', type: 'select', options: YES_NO },
    { key: 'life_partial_withdrawal', label: 'Partial Withdrawal', type: 'select', options: YES_NO },
    { key: 'life_max_maturity_age', label: 'Maximum Maturity Age', type: 'number' },
    { key: 'life_riders', label: 'Riders', type: 'multi', options: RIDERS }
  ],
  'term-insurance': [
    { key: 'term_plan_type', label: 'Plan Type', type: 'select', options: ['Pure Term', 'Return of Premium', 'Increasing Cover', 'Decreasing Cover'] },
    { key: 'term_policy_term_min', label: 'Minimum Policy Term (Years)', type: 'number' },
    { key: 'term_policy_term_max', label: 'Maximum Policy Term (Years)', type: 'number' },
    { key: 'term_premium_payment_term', label: 'Premium Payment Term', type: 'text', placeholder: 'e.g. Regular Pay' },
    { key: 'term_payout_option', label: 'Payout Option', type: 'select', options: ['Lump Sum', 'Monthly Income', 'Lump Sum + Monthly Income'] },
    { key: 'term_smoking_eligibility', label: 'Smoking Eligibility', type: 'select', options: ['Both', 'Smoker', 'Non-smoker'] },
    { key: 'term_max_maturity_age', label: 'Maximum Maturity Age', type: 'number' },
    { key: 'term_riders', label: 'Riders', type: 'multi', options: RIDERS }
  ],
  'general-insurance': [
    { key: 'general_plan_type', label: 'Plan Type', type: 'select', options: ['Home', 'Travel', 'Personal Accident', 'Fire', 'Marine', 'Business', 'Other'] },
    { key: 'general_coverage_type', label: 'Coverage Type', type: 'text', placeholder: 'e.g. Structure and contents' },
    { key: 'general_deductible', label: 'Deductible', type: 'text' },
    { key: 'general_addons', label: 'Add-ons', type: 'multi', options: ['Theft Cover', 'Natural Calamity', 'Electrical Breakdown', 'Loss of Rent', 'Baggage Loss', 'Medical Emergency'] },
    { key: 'general_claim_process', label: 'Claim Process', type: 'textarea' },
    { key: 'general_exclusions', label: 'Exclusions', type: 'textarea' }
  ],
  'motor-insurance': [
    { key: 'motor_policy_type', label: 'Cover Type', type: 'select', options: ['Comprehensive', 'Third Party', 'Own Damage'] },
    { key: 'motor_idv_min', label: 'Minimum IDV (₹)', type: 'number' },
    { key: 'motor_idv_max', label: 'Maximum IDV (₹)', type: 'number' },
    { key: 'motor_deductible', label: 'Deductible', type: 'text' },
    { key: 'motor_ncb_protection', label: 'NCB Protection', type: 'select', options: YES_NO },
    { key: 'motor_passenger_cover', label: 'Passenger Cover', type: 'select', options: YES_NO },
    { key: 'motor_roadside_assistance', label: 'Roadside Assistance', type: 'select', options: YES_NO },
    { key: 'motor_eligibility', label: 'Vehicle Eligibility', type: 'text', placeholder: 'e.g. Private cars up to 10 years old' },
    { key: 'motor_addons', label: 'Add-ons', type: 'multi', options: ['Zero Depreciation', 'Engine Protection', 'Return to Invoice', 'Consumables', 'Key Replacement', 'Tyre Protection'] },
    { key: 'motor_exclusions', label: 'Exclusions', type: 'textarea' }
  ]
};

// ── Type-specific customer fields (Remark form) ────────────────────────────
// type: text | number | date | select | textarea. At most 40 fields per type (backend limit).
const NOMINEE_FIELDS = [
  { key: 'nominee_name', label: 'Nominee Name', type: 'text' },
  { key: 'nominee_relationship', label: 'Nominee Relationship', type: 'text' },
  { key: 'nominee_dob', label: 'Nominee Date of Birth', type: 'date' }
];
const PREVIOUS_POLICY_FIELDS = [
  { key: 'previous_insurance', label: 'Previous Insurance', type: 'select', options: YES_NO },
  { key: 'previous_insurer', label: 'Previous Insurer', type: 'text' },
  { key: 'previous_policy_number', label: 'Previous Policy Number', type: 'text' },
  { key: 'previous_policy_expiry', label: 'Previous Policy Expiry', type: 'date' },
  { key: 'previous_claim_history', label: 'Previous Claim History', type: 'text' }
];
const LIFE_ASSURED_FIELDS = [
  { key: 'life_assured_dob', label: 'Life Assured Date of Birth', type: 'date' },
  { key: 'gender', label: 'Gender', type: 'select', options: ['Male', 'Female', 'Other'] },
  { key: 'marital_status', label: 'Marital Status', type: 'select', options: MARITAL_STATUSES },
  { key: 'occupation', label: 'Occupation', type: 'text' },
  { key: 'annual_income', label: 'Annual Income (₹)', type: 'number' },
  { key: 'smoking_status', label: 'Smoking Status', type: 'select', options: ['Smoker', 'Non-smoker', 'Former smoker'] },
  { key: 'tobacco_use', label: 'Tobacco Use', type: 'select', options: YES_NO },
  { key: 'height_cm', label: 'Height (cm)', type: 'number' },
  { key: 'weight_kg', label: 'Weight (kg)', type: 'number' },
  { key: 'existing_life_cover', label: 'Existing Life Cover (₹)', type: 'number' }
];
const MEDICAL_HISTORY = { key: 'medical_history', label: 'Medical History', type: 'textarea' };
const ADDITIONAL_DETAILS = { key: 'additional_details', label: 'Additional Details', type: 'textarea' };

export const CUSTOMER_FIELDS = {
  'health-insurance': [
    { key: 'insured_dob', label: 'Insured Date of Birth', type: 'date' },
    { key: 'gender', label: 'Gender', type: 'select', options: ['Male', 'Female', 'Other'] },
    { key: 'occupation', label: 'Occupation', type: 'text' },
    { key: 'height_cm', label: 'Height (cm)', type: 'number' },
    { key: 'weight_kg', label: 'Weight (kg)', type: 'number' },
    { key: 'blood_group', label: 'Blood Group', type: 'select', options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
    { key: 'pre_existing_disease', label: 'Pre-existing Disease', type: 'select', options: YES_NO },
    { key: 'pre_existing_details', label: 'Pre-existing Disease Details', type: 'text' },
    { key: 'smoking_status', label: 'Smoking Status', type: 'select', options: ['Smoker', 'Non-smoker', 'Former smoker'] },
    { key: 'current_medication', label: 'Current Medication', type: 'text' },
    { key: 'past_surgery', label: 'Past Surgery / Hospitalisation', type: 'text' },
    { key: 'preferred_hospital', label: 'Preferred Hospital', type: 'text' },
    { key: 'portability', label: 'Porting from Another Insurer', type: 'select', options: YES_NO },
    ...PREVIOUS_POLICY_FIELDS,
    ...NOMINEE_FIELDS,
    MEDICAL_HISTORY
  ],
  'life-insurance': [
    ...LIFE_ASSURED_FIELDS,
    { key: 'existing_life_policies', label: 'Existing Life Policies', type: 'text' },
    { key: 'policy_objective', label: 'Policy Objective', type: 'select', options: ['Protection', 'Savings', 'Child Education', 'Retirement', 'Wealth Creation'] },
    { key: 'premium_budget', label: 'Premium Budget (₹)', type: 'number' },
    { key: 'preferred_premium_frequency', label: 'Premium Frequency', type: 'select', options: ['Monthly', 'Quarterly', 'Half-yearly', 'Yearly', 'Single'] },
    ...NOMINEE_FIELDS,
    MEDICAL_HISTORY
  ],
  'term-insurance': [...LIFE_ASSURED_FIELDS, ...NOMINEE_FIELDS, MEDICAL_HISTORY],
  'general-insurance': [
    { key: 'general_subcategory', label: 'Cover For', type: 'select', options: ['Home', 'Travel', 'Personal Accident', 'Fire', 'Marine', 'Business', 'Other'] },
    { key: 'insured_item_description', label: 'Insured Item / Risk', type: 'text' },
    { key: 'insured_value', label: 'Insured Value (₹)', type: 'number' },
    { key: 'risk_location', label: 'Risk Location', type: 'text' },
    { key: 'property_type', label: 'Property Type', type: 'text', showFor: ['Home', 'Fire', 'Business'] },
    { key: 'property_usage', label: 'Property Usage', type: 'select', options: ['Residential', 'Commercial'], showFor: ['Home', 'Fire', 'Business'] },
    { key: 'travel_destination', label: 'Travel Destination', type: 'text', showFor: ['Travel'] },
    { key: 'travel_start_date', label: 'Travel Start Date', type: 'date', showFor: ['Travel'] },
    { key: 'travel_end_date', label: 'Travel End Date', type: 'date', showFor: ['Travel'] },
    { key: 'traveller_count', label: 'Number of Travellers', type: 'number', showFor: ['Travel'] },
    { key: 'accident_occupation', label: 'Occupation', type: 'text', showFor: ['Personal Accident'] },
    { key: 'accident_annual_income', label: 'Annual Income (₹)', type: 'number', showFor: ['Personal Accident'] },
    { key: 'marine_cargo_description', label: 'Cargo Description', type: 'text', showFor: ['Marine'] },
    { key: 'marine_transit_from', label: 'Transit From', type: 'text', showFor: ['Marine'] },
    { key: 'marine_transit_to', label: 'Transit To', type: 'text', showFor: ['Marine'] },
    { key: 'marine_transit_type', label: 'Transit Type', type: 'select', options: ['Road', 'Rail', 'Sea', 'Air'], showFor: ['Marine'] },
    { key: 'business_description', label: 'Business Description', type: 'text', showFor: ['Business'] },
    ...PREVIOUS_POLICY_FIELDS,
    ...NOMINEE_FIELDS,
    ADDITIONAL_DETAILS
  ],
  'motor-insurance': [
    { key: 'owner_name', label: 'Owner Name', type: 'text' },
    { key: 'owner_dob', label: 'Owner Date of Birth', type: 'date' },
    { key: 'owner_address', label: 'Owner Address', type: 'text' },
    { key: 'registration_number', label: 'Registration Number', type: 'text' },
    { key: 'registration_date', label: 'Registration Date', type: 'date' },
    { key: 'manufacturing_year', label: 'Manufacturing Year', type: 'number' },
    { key: 'vehicle_make', label: 'Vehicle Make', type: 'text' },
    { key: 'vehicle_model', label: 'Vehicle Model', type: 'text' },
    { key: 'vehicle_variant', label: 'Vehicle Variant', type: 'text' },
    { key: 'fuel_type', label: 'Fuel Type', type: 'select', options: ['Petrol', 'Diesel', 'CNG', 'LPG', 'Electric', 'Hybrid'] },
    { key: 'engine_capacity', label: 'Engine Capacity (cc)', type: 'number' },
    { key: 'chassis_number', label: 'Chassis Number', type: 'text' },
    { key: 'engine_number', label: 'Engine Number', type: 'text' },
    { key: 'rto_location', label: 'RTO Location', type: 'text' },
    { key: 'invoice_value', label: 'Invoice Value (₹)', type: 'number' },
    { key: 'declared_idv', label: 'Declared IDV (₹)', type: 'number' },
    { key: 'vehicle_usage', label: 'Vehicle Usage', type: 'select', options: ['Private', 'Commercial'] },
    { key: 'financier_name', label: 'Financier Name', type: 'text' },
    { key: 'selected_cover', label: 'Selected Cover', type: 'select', options: ['Comprehensive', 'Third Party', 'Own Damage'] },
    { key: 'selected_addons', label: 'Selected Add-ons', type: 'text', placeholder: 'e.g. Zero Depreciation' },
    { key: 'ncb_percentage', label: 'NCB (%)', type: 'select', options: ['0', '20', '25', '35', '45', '50'] },
    ...PREVIOUS_POLICY_FIELDS,
    ...NOMINEE_FIELDS,
    ADDITIONAL_DETAILS
  ]
};

// ── Apply form ─────────────────────────────────────────────────────────────
export const EMPTY_POLICY_FORM = {
  sum_insured: '', policy_tenure: '', policy_type: '', gender: '', marital_status: '',
  spouse_name: '', spouse_age: '', children: []
};

/** First values of the apply form; a single configured option is already selected. */
export const createPolicyForm = (product) => {
  const only = (list) => (list.length === 1 ? String(list[0]) : '');
  return {
    ...EMPTY_POLICY_FORM,
    sum_insured: only(getSumInsuredOptions(product)),
    policy_tenure: only(getTenureOptions(product)),
    policy_type: only(getAllowedPolicyTypes(product))
  };
};

const isAge = (value, min, max) => /^\d{1,3}$/.test(text(value)) && Number(value) >= min && Number(value) <= max;

/** Same rules as the server. Returns an object of field errors (empty when valid). */
export const validatePolicyForm = (product, form) => {
  const errors = {};
  const allowed = getAllowedPolicyTypes(product);
  if (allowed.length === 0) errors.policy_type = 'Policy Type is not configured for this policy. Please contact the administrator.';
  else if (!allowed.includes(form.policy_type)) errors.policy_type = 'Please select a Policy Type.';

  const amounts = getSumInsuredOptions(product);
  const amount = Number(form.sum_insured);
  if (!(amount > 0) || (amounts.length > 0 && !amounts.includes(amount))) errors.sum_insured = 'Please select the Sum Assured.';
  const tenures = getTenureOptions(product);
  if (!text(form.policy_tenure) || (tenures.length > 0 && !tenures.includes(form.policy_tenure))) errors.policy_tenure = 'Please select the Policy Tenure.';

  if (form.policy_type === FAMILY_FLOATER) {
    if (!GENDERS.includes(form.gender)) errors.gender = 'Please select the Gender.';
    if (!MARITAL_STATUSES.includes(form.marital_status)) errors.marital_status = 'Please select the Marital Status.';
    if (form.marital_status === 'Married') {
      const relation = getSpouseRelation(form.gender);
      if (text(form.spouse_name).length < 2) errors.spouse_name = `${relation} name is required.`;
      if (!isAge(form.spouse_age, 18, 100)) errors.spouse_age = 'Age must be between 18 and 100.';
    }
    form.children.forEach((child, i) => {
      if (!CHILD_TYPES.includes(child.type)) errors[`child_${i}_type`] = 'Select Son or Daughter.';
      if (text(child.name).length < 2) errors[`child_${i}_name`] = 'Name is required.';
      if (!isAge(child.age, 0, 100)) errors[`child_${i}_age`] = 'Age must be 0 to 100.';
    });
  }
  return errors;
};

/** Policy part of the POST /applications/partner-apply request. */
export const buildPolicyPayload = (form) => {
  const payload = { policy_type: form.policy_type, sum_insured: Number(form.sum_insured), policy_tenure: text(form.policy_tenure) };
  if (form.policy_type !== FAMILY_FLOATER) return payload;
  return {
    ...payload,
    gender: form.gender,
    marital_status: form.marital_status,
    family_members: {
      spouse: form.marital_status === 'Married' ? { name: text(form.spouse_name), age: Number(form.spouse_age) } : null,
      children: form.children.slice(0, MAX_CHILDREN).map(c => ({ type: c.type, name: text(c.name), age: Number(c.age) }))
    }
  };
};
