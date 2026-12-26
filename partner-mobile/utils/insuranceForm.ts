// Insurance part of the Apply form. Same rules as frontend/src/utils/insuranceConfig.js and the server.
export const FAMILY_FLOATER = 'Family Floater';
export const GENDERS = ['Male', 'Female'];
export const MARITAL_STATUSES = ['Single', 'Married', 'Divorced', 'Widowed'];
export const CHILD_TYPES = ['Son', 'Daughter'];
export const MAX_CHILDREN = 3;
const POLICY_TYPES = ['Individual', FAMILY_FLOATER];

export interface PolicyChild { type: string; name: string; age: string }
export interface PolicyForm {
  sum_insured: string; policy_tenure: string; policy_type: string; gender: string; marital_status: string;
  spouse_name: string; spouse_age: string; children: PolicyChild[];
}

const text = (v: any) => String(v ?? '').trim();

export const isInsurance = (p: any) => [p?.category, p?.product_category].some((v) => text(v).toLowerCase().includes('insurance'));

const parseList = (value: any): string[] => {
  let list = value;
  if (typeof value === 'string') {
    if (!value.trim()) return [];
    try { list = JSON.parse(value); } catch { list = value.split(','); }
  }
  if (list === null || list === undefined) return [];
  return Array.from(new Set((Array.isArray(list) ? list : [list]).map(text).filter(Boolean)));
};

/** Policy types the Super Admin selected on the product; never a default. */
export const getAllowedPolicyTypes = (p: any) => {
  const saved = parseList(p?.policy_type).map((v) => v.toLowerCase());
  return POLICY_TYPES.filter((t) => saved.includes(t.toLowerCase()));
};
export const getSumInsuredOptions = (p: any): number[] =>
  Array.from(new Set(parseList(p?.sum_insured_options).map(Number).filter((n) => Number.isFinite(n) && n > 0))).sort((a, b) => a - b);
export const getTenureOptions = (p: any) => parseList(p?.policy_tenure);
export const getSpouseRelation = (gender: string) => (gender === 'Male' ? 'Wife' : gender === 'Female' ? 'Husband' : 'Spouse');

export const formatSumInsured = (amount: number | string) => {
  const n = Number(amount || 0);
  const short = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (n >= 10000000) return `₹${short(n / 10000000)} Crore`;
  if (n >= 100000) return `₹${short(n / 100000)} Lakh`;
  return `₹${n.toLocaleString('en-IN')}`;
};

/** First values of the form; a single configured option is already selected. */
export const createPolicyForm = (p: any): PolicyForm => {
  const only = (list: (string | number)[]) => (list.length === 1 ? String(list[0]) : '');
  return {
    sum_insured: only(getSumInsuredOptions(p)), policy_tenure: only(getTenureOptions(p)), policy_type: only(getAllowedPolicyTypes(p)),
    gender: '', marital_status: '', spouse_name: '', spouse_age: '', children: [],
  };
};

const isAge = (value: string, min: number, max: number) => /^\d{1,3}$/.test(text(value)) && Number(value) >= min && Number(value) <= max;

export const validatePolicyForm = (p: any, form: PolicyForm): Record<string, string> => {
  const errors: Record<string, string> = {};
  const allowed = getAllowedPolicyTypes(p);
  if (allowed.length === 0) errors.policy_type = 'Policy Type is not configured for this policy. Please contact the administrator.';
  else if (!allowed.includes(form.policy_type)) errors.policy_type = 'Please select a Policy Type.';

  const amounts = getSumInsuredOptions(p);
  const amount = Number(form.sum_insured);
  if (!(amount > 0) || (amounts.length > 0 && !amounts.includes(amount))) errors.sum_insured = 'Please select the Sum Assured.';
  const tenures = getTenureOptions(p);
  if (!text(form.policy_tenure) || (tenures.length > 0 && !tenures.includes(form.policy_tenure))) errors.policy_tenure = 'Please select the Policy Tenure.';

  if (form.policy_type === FAMILY_FLOATER) {
    if (!GENDERS.includes(form.gender)) errors.gender = 'Please select the Gender.';
    if (!MARITAL_STATUSES.includes(form.marital_status)) errors.marital_status = 'Please select the Marital Status.';
    if (form.marital_status === 'Married') {
      if (text(form.spouse_name).length < 2) errors.spouse_name = `${getSpouseRelation(form.gender)} name is required.`;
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
export const buildPolicyPayload = (form: PolicyForm) => {
  const payload = { policy_type: form.policy_type, sum_insured: Number(form.sum_insured), policy_tenure: text(form.policy_tenure) };
  if (form.policy_type !== FAMILY_FLOATER) return payload;
  return {
    ...payload,
    gender: form.gender,
    marital_status: form.marital_status,
    family_members: {
      spouse: form.marital_status === 'Married' ? { name: text(form.spouse_name), age: Number(form.spouse_age) } : null,
      children: form.children.map((c) => ({ type: c.type, name: text(c.name), age: Number(c.age) })),
    },
  };
};
