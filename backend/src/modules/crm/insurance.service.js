/**
 * Insurance rules shared by the products, applications and insurance controllers:
 * types, policy validation, access scope, masking and the linked insurance_applications row.
 */
const INSURANCE_TYPE_SLUGS = ['health-insurance', 'life-insurance', 'term-insurance', 'general-insurance', 'motor-insurance'];
const INSURANCE_TYPE_NAMES = ['Health Insurance', 'Life Insurance', 'Term Insurance', 'General Insurance', 'Motor Insurance'];
const POLICY_TYPES = ['Individual', 'Family Floater'];
const GENDERS = ['Male', 'Female'];
const MARITAL_STATUSES = ['Single', 'Married', 'Divorced', 'Widowed'];
const CHILD_TYPES = ['Son', 'Daughter'];
const MAX_CHILDREN = 3;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/** Condition on a "combined" row that has a category column. */
const INSURANCE_APP_SQL = `(LOWER(COALESCE(combined.category::text, '')) LIKE '%insurance%')`;

const text = (v) => String(v ?? '').trim();

const isInsuranceProduct = (product) => text(product?.category).toLowerCase().includes('insurance');

// First match wins, so an insurer's own name ("HDFC Life ... Term Plan") does not hide the real type
const INSURANCE_TYPE_RULES = [
  ['motor-insurance', /motor|vehicle|\bcars?\b|\bbikes?\b|wheeler|scooter/],
  ['health-insurance', /health|mediclaim|hospital|critical illness/],
  ['term-insurance', /\bterm\b|\bterm(?:insurance|plan)/],
  ['life-insurance', /life(?!style|line)/]
];

/**
 * Slug of one of the five types, or null when the product is not insurance.
 * The type fields decide first, then the policy name. "General" is also what an unknown type was saved as,
 * so it only applies when nothing names another type.
 */
const getInsuranceTypeSlug = (product) => {
  if (!isInsuranceProduct(product)) return null;
  const find = (value) => {
    const s = text(value).toLowerCase().replace(/[-_]+/g, ' ').replace(/\b(?:long|short|mid) ?term\b/g, ' ');
    return INSURANCE_TYPE_RULES.find(([, pattern]) => pattern.test(s))?.[0];
  };
  return [product?.insurance_type, product?.insurance_type_slug, product?.sub_category, product?.category,
    product.product_name, product.policy_name, product.name].map(find).find(Boolean) || 'general-insurance';
};

/** The same rules in SQL for a products alias; keep in step with getInsuranceTypeSlug. */
const typeRulesSQL = (column) => {
  const value = `regexp_replace(regexp_replace(LOWER(COALESCE(${column}::text, '')), '[-_]+', ' ', 'g'), '\\y(long|short|mid) ?term\\y', ' ', 'g')`;
  return `CASE ${INSURANCE_TYPE_RULES.map(([slug, pattern]) => `WHEN ${value} ~ '${pattern.source.replace(/\\b/g, '\\y')}' THEN '${slug}'`).join(' ')} END`;
};
const insuranceTypeSQL = (alias, nameColumn = 'name') => `COALESCE(${['sub_category', 'category', nameColumn].map((c) => typeRulesSQL(`${alias}.${c}`)).join(', ')}, 'general-insurance')`;

/**
 * The insurance_type filter of a list: "all", a slug, or a name with or without "Insurance" ("Health").
 * @returns {string|null|undefined} 'all' or a slug; null when nothing was sent; undefined when it is not a known type
 */
const parseInsuranceTypeFilter = (value) => {
  const sent = text(value).toLowerCase().replace(/[\s_-]+/g, '-');
  if (!sent) return null;
  if (sent === 'all') return 'all';
  return INSURANCE_TYPE_SLUGS.find((slug) => sent === slug || `${sent}-insurance` === slug);
};

/** Condition on a "combined" row with category, sub_category and product_name; the type is the one the list shows. */
const insuranceTypeFilterSQL = (type) => (type === 'all'
  ? INSURANCE_APP_SQL
  : `(${INSURANCE_APP_SQL} AND ${insuranceTypeSQL('combined', 'product_name')} = '${type}')`);

/** Adds the policy columns of the insurance list to application rows (changes the rows). */
const addPolicyDetails = async (q, rows) => {
  if (rows.length === 0) return;
  const { rows: policies } = await q(`
    SELECT a.id, ia.policy_type, ia.sum_insured, ia.policy_tenure, ia.policy_number, p.insurance_provider,
      COALESCE(NULLIF(ia.premium_amount, 0), p.premium_amount) AS premium_amount
    FROM applications a
    LEFT JOIN insurance_applications ia ON ia.application_id = a.id
    LEFT JOIN products p ON p.id = a.product_id
    WHERE a.id = ANY($1::uuid[])
  `, [rows.map((r) => r.id)]);
  const byId = new Map(policies.map((p) => [String(p.id), p]));
  const amount = (v) => (Number(v) > 0 ? Number(v) : null);
  for (const row of rows) {
    const policy = byId.get(String(row.id)) || {};
    row.insurance_type_slug = getInsuranceTypeSlug(row);
    row.insurance_provider = policy.insurance_provider || null;
    row.policy_type = policy.policy_type || null;
    row.sum_insured = amount(policy.sum_insured);
    row.policy_tenure = policy.policy_tenure || null;
    row.premium_amount = amount(policy.premium_amount);
    row.policy_number = policy.policy_number || null;
  }
};

/** insurance_applications column that holds the type-specific form values. */
const detailsColumnFor = (slug) => `${INSURANCE_TYPE_SLUGS.includes(slug) ? slug.split('-')[0] : 'general'}_customer_details`;

/** Accepts an array, a JSON array string or a comma separated string. */
const parseList = (value) => {
  let list = value;
  if (typeof value === 'string') {
    if (!value.trim()) return [];
    try { list = JSON.parse(value); } catch (_) { list = value.split(','); }
  }
  if (list === null || list === undefined) return [];
  return [...new Set((Array.isArray(list) ? list : [list]).map(text).filter(Boolean))];
};

const parsePolicyTypes = (value) => {
  const list = parseList(value);
  const known = POLICY_TYPES.filter((t) => list.some((v) => v.toLowerCase() === t.toLowerCase()));
  const invalid = list.filter((v) => !POLICY_TYPES.some((t) => t.toLowerCase() === v.toLowerCase()));
  return { values: known, invalid };
};

const parseAmounts = (value) => [...new Set(parseList(value).map((v) => Number(v.replace(/[₹,\s]/g, ''))).filter((n) => Number.isFinite(n) && n > 0))];

/**
 * Checks the policy settings of an insurance product before it is saved.
 * @param {object} body request body
 * @param {boolean} isCreate on update, fields that are not sent stay unchanged (null)
 */
const validateProductPolicy = (body, isCreate) => {
  const out = { policy_type: null, policy_tenure: null, sum_insured_options: null, premium_amount: null, benefits_list: null, fees_structure: null };
  if (isCreate || body.policy_type !== undefined) {
    const { values, invalid } = parsePolicyTypes(body.policy_type);
    if (invalid.length > 0) return { error: `Invalid Policy Type: ${invalid.join(', ')}. Allowed: ${POLICY_TYPES.join(', ')}` };
    if (values.length === 0) return { error: 'Select at least one Policy Type (Individual or Family Floater)' };
    out.policy_type = values;
  }
  if (body.policy_tenure !== undefined) out.policy_tenure = parseList(body.policy_tenure);
  if (body.sum_insured_options !== undefined) out.sum_insured_options = parseAmounts(body.sum_insured_options);
  if (text(body.premium_amount) !== '') {
    const premium = Number(body.premium_amount);
    if (!Number.isFinite(premium) || premium < 0) return { error: 'Premium amount must be a valid non-negative number' };
    out.premium_amount = premium;
  }
  for (const [key, isValid, label] of [
    ['benefits_list', Array.isArray, 'Benefits must be a valid list'],
    ['fees_structure', (v) => v && typeof v === 'object' && !Array.isArray(v), 'Fees must be a valid object']
  ]) {
    if (body[key] === undefined || body[key] === null) continue;
    let parsed = body[key];
    if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed); } catch (_) { return { error: label }; } }
    if (!isValid(parsed)) return { error: label };
    out[key] = parsed;
  }
  return { data: out };
};

const parseAge = (value, min, max) => {
  if (!/^\d{1,3}$/.test(text(value))) return null;
  const age = Number(value);
  return age >= min && age <= max ? age : null;
};

const validateFamily = (body) => {
  const gender = GENDERS.find((g) => g.toLowerCase() === text(body.gender).toLowerCase());
  if (!gender) return { error: 'Gender is required for a Family Floater policy' };
  const maritalStatus = MARITAL_STATUSES.find((m) => m.toLowerCase() === text(body.marital_status).toLowerCase());
  if (!maritalStatus) return { error: 'Marital Status is required for a Family Floater policy' };

  const family = body.family_members && typeof body.family_members === 'object' ? body.family_members : {};
  let spouse = null;
  if (maritalStatus === 'Married') {
    const relation = gender === 'Male' ? 'Wife' : 'Husband';
    const name = text(family.spouse?.name);
    const age = parseAge(family.spouse?.age, 18, 100);
    if (name.length < 2 || name.length > 100) return { error: `${relation} name is required` };
    if (age === null) return { error: `${relation} age must be between 18 and 100` };
    spouse = { relation, name, age };
  }

  const rawChildren = family.children ?? [];
  if (!Array.isArray(rawChildren)) return { error: 'Children details are invalid' };
  if (rawChildren.length > MAX_CHILDREN) return { error: `A maximum of ${MAX_CHILDREN} children can be added` };
  const children = [];
  for (const [i, child] of rawChildren.entries()) {
    const type = CHILD_TYPES.find((t) => t.toLowerCase() === text(child?.type).toLowerCase());
    const name = text(child?.name);
    const age = parseAge(child?.age, 0, 100);
    if (!type) return { error: `Child ${i + 1}: select Son or Daughter` };
    if (name.length < 2 || name.length > 100) return { error: `Child ${i + 1}: name is required` };
    if (age === null) return { error: `Child ${i + 1}: age must be between 0 and 100` };
    children.push({ type, name, age });
  }
  return { data: { gender, marital_status: maritalStatus, family_members: { spouse, children } } };
};

/** Policy Type / Sum Assured / Tenure must be ones the Super Admin configured on the product. */
const validatePolicyChoice = (product, body) => {
  const allowedTypes = parsePolicyTypes(product.policy_type).values;
  if (allowedTypes.length === 0) return { error: 'Policy Type is not configured for this policy. Please contact the administrator.' };
  const policyType = allowedTypes.find((t) => t.toLowerCase() === text(body.policy_type).toLowerCase());
  if (!policyType) return { error: `Select a valid Policy Type: ${allowedTypes.join(' or ')}` };

  const amounts = parseAmounts(product.sum_insured_options);
  const sumInsured = Number(text(body.sum_insured).replace(/[₹,\s]/g, ''));
  if (!Number.isFinite(sumInsured) || sumInsured <= 0) return { error: 'Sum Assured is required' };
  if (amounts.length > 0 && !amounts.includes(sumInsured)) return { error: 'Select a valid Sum Assured for this policy' };

  const tenures = parseList(product.policy_tenure);
  const requested = text(body.policy_tenure);
  if (!requested || requested.length > 100) return { error: 'Policy Tenure is required' };
  const tenure = tenures.length > 0 ? tenures.find((t) => t.toLowerCase() === requested.toLowerCase()) : requested;
  if (!tenure) return { error: 'Select a valid Policy Tenure for this policy' };
  return { data: { policy_type: policyType, sum_insured: sumInsured, policy_tenure: tenure } };
};

/** Full server-side check of the partner / employee insurance apply form. */
const validateInsuranceSubmission = (product, body) => {
  if (product.is_active === false) return { error: 'This policy is not active' };
  if (text(body.process_type) !== 'lead_punching') return { error: 'Insurance applications can only be submitted through Lead Punching' };
  // The apply form does not ask for a PAN; one that is sent anyway must still be valid
  const pan = text(body.pan_number || body.pan).toUpperCase() || null;
  if (pan && !PAN_REGEX.test(pan)) return { error: 'Please enter a valid 10-character PAN Card number (e.g. ABCDE1234F)' };

  const choice = validatePolicyChoice(product, body);
  if (choice.error) return choice;
  const data = { ...choice.data, pan_number: pan, gender: null, marital_status: null, family_members: null };
  if (data.policy_type === 'Family Floater') {
    const family = validateFamily(body);
    if (family.error) return family;
    Object.assign(data, family.data);
  }
  return { data };
};

/** Creates the insurance_applications row of a newly submitted application (inside its transaction). */
const createLinkedInsuranceApplication = async (client, { product, applicationId, partnerId, submittedBy, name, mobile, email, policy = {} }) => {
  const slug = getInsuranceTypeSlug(product);
  if (!slug || !applicationId) return;
  await client.query(`
    INSERT INTO insurance_applications (
      application_id, insurance_type_slug, customer_name, mobile, email, pan_number, policy_type, sum_insured, policy_tenure,
      premium_amount, gender, marital_status, family_members, partner_id, submitted_by, status
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'submitted')
    ON CONFLICT (application_id) WHERE application_id IS NOT NULL DO NOTHING
  `, [
    applicationId, slug, name, mobile, email || null, policy.pan_number || null, policy.policy_type || null, policy.sum_insured || 0,
    policy.policy_tenure || null, product.premium_amount || 0, policy.gender || null, policy.marital_status || null,
    policy.family_members ? JSON.stringify(policy.family_members) : null, partnerId || null, submittedBy || null
  ]);
};

const cleanDetails = (raw) => {
  let value = raw;
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch (_) { return null; } }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value).slice(0, 40)
    .filter(([k]) => /^[a-z0-9_]{1,60}$/.test(k))
    .map(([k, v]) => [k, text(v).slice(0, 500)]));
};

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const isRealDate = (v) => {
  if (!DATE_REGEX.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** Remark form fields of an insurance application. Returns {error} or {data} (data is null when nothing was sent). */
const validateRemarkFields = (product, body) => {
  const data = {};
  const sent = (k) => body[k] !== undefined && text(body[k]) !== '';
  if (sent('policy_type')) {
    const allowed = parsePolicyTypes(product.policy_type).values;
    const match = (allowed.length > 0 ? allowed : POLICY_TYPES).find((t) => t.toLowerCase() === text(body.policy_type).toLowerCase());
    if (!match) return { error: 'Select a Policy Type that is configured for this policy' };
    data.policy_type = match;
  }
  if (sent('sum_insured')) {
    const amount = Number(text(body.sum_insured).replace(/[₹,\s]/g, ''));
    if (!Number.isFinite(amount) || amount < 0) return { error: 'Sum Assured must be a valid amount' };
    data.sum_insured = amount;
  }
  if (sent('policy_tenure')) data.policy_tenure = text(body.policy_tenure).slice(0, 100);
  if (sent('policy_number')) data.policy_number = text(body.policy_number).slice(0, 100);
  for (const key of ['policy_start_date', 'policy_end_date']) {
    if (!sent(key)) continue;
    if (!isRealDate(text(body[key]))) return { error: 'Policy dates must be valid (YYYY-MM-DD)' };
    data[key] = text(body[key]);
  }
  if (data.policy_start_date && data.policy_end_date && data.policy_start_date > data.policy_end_date) {
    return { error: 'Policy end date must be on or after the policy start date' };
  }
  if (body.insurance_details !== undefined) {
    const details = cleanDetails(body.insurance_details);
    if (!details) return { error: 'Insurance details are invalid' };
    data[detailsColumnFor(getInsuranceTypeSlug(product))] = JSON.stringify(details);
  }
  return { data: Object.keys(data).length > 0 ? data : null };
};

/** Saved type-specific values. Those entered while the policy was still taken for General stay visible. */
const readRemarkDetails = (policyRow, slug) => {
  const own = policyRow?.[detailsColumnFor(slug)];
  return own && Object.keys(own).length > 0 ? own : (policyRow?.general_customer_details || {});
};

/** Saves remark form fields; creates the row for an insurance application that has none yet. */
const saveRemarkFields = async (client, { product, app, data, remarks }) => {
  const fields = { ...(data || {}) };
  if (text(remarks)) fields.remarks = text(remarks);
  const columns = Object.keys(fields); // fixed names from validateRemarkFields, never user input
  if (columns.length === 0) return;
  const params = [app.id, getInsuranceTypeSlug(product), ...columns.map((c) => fields[c])];
  const placeholders = columns.map((_, i) => `$${i + 3}`);
  await client.query(`
    INSERT INTO insurance_applications (application_id, insurance_type_slug, customer_name, mobile, email, pan_number, partner_id, submitted_by, ${columns.join(', ')})
    SELECT a.id, $2, COALESCE(NULLIF(c.full_name, ''), 'Customer'), COALESCE(c.mobile, ''), c.email, COALESCE(NULLIF(a.pan_number, ''), c.pan_number), a.partner_id, a.submitted_by, ${placeholders.join(', ')}
    FROM applications a LEFT JOIN customers c ON c.id = a.customer_id
    WHERE a.id = $1
    ON CONFLICT (application_id) WHERE application_id IS NOT NULL
    DO UPDATE SET insurance_type_slug = EXCLUDED.insurance_type_slug, ${columns.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}, updated_at = NOW()
  `, params);
};

// ── Access ─────────────────────────────────────────────────────────────────
const upper = (v) => text(v).toUpperCase().replace(/_/g, ' ');
const STAFF_TITLES = [
  'OPERATIONAL HEAD', 'OPERATIONS HEAD', 'BACKEND', 'OPERATOR', 'ADMINISTRATIVE SALES EXECUTIVE', 'PAN CHECKER', 'QD CHECKER',
  'CARD ACTIVATION', 'PHYSICAL CURABLE', 'DIGITAL CURABLE', 'EMAIL CURABLE'
];
const isSuperAdminUser = (user) => ['SUPER ADMIN', 'SUPERADMIN', 'SUB ADMIN'].includes(upper(user?.role));
/** Partners, team members and plain employees: only their own sourced insurance applications. */
const isOwnScopeUser = (user) => {
  const role = upper(user?.role);
  if (['PARTNER', 'TEAM MEMBER'].includes(role)) return true;
  if (isSuperAdminUser(user) || ['ADMIN', 'HR'].includes(role)) return false;
  return !STAFF_TITLES.some((t) => role === t || role.includes(t) || upper(user?.designation).includes(t));
};
const isSalesExecUser = (user) => ['ADMINISTRATIVE SALES EXECUTIVE', 'ADMINISTRATIVE SALES OPERATOR']
  .some((t) => upper(user?.role) === t || upper(user?.designation) === t);

/** Bank-independent assignment in the shape of an admin_bank_assignments row (bank_id null). */
const INSURANCE_ASSIGNMENT = Object.freeze({ bank_id: null, category: 'insurance', short_code: null, name: null });
const isInsuranceAssignment = (row) => row?.category === 'insurance' && !row.bank_id;

/** users.has_insurance; req.user is read from the database on every request (syncUser). */
const hasInsuranceFlag = (user) => user?.has_insurance === true;

/**
 * users.insurance_types: the types an operator with insurance access may see.
 * @returns {string[]|null} null = every type (also accounts saved before types could be chosen)
 */
const getAllowedInsuranceTypes = (user) => {
  const saved = user?.insurance_types;
  return saved === null || saved === undefined ? null : parseList(saved).filter((t) => INSURANCE_TYPE_SLUGS.includes(t));
};

/** Condition on a products alias: the insurance policies this user's access covers. */
const insuranceProductSQL = (user, alias = 'p') => {
  const types = getAllowedInsuranceTypes(user);
  const base = `LOWER(${alias}.category::text) LIKE '%insurance%'`;
  if (!types) return base;
  return types.length > 0 ? `(${base} AND ${insuranceTypeSQL(alias)} IN (${types.map((t) => `'${t}'`).join(', ')}))` : '1=0';
};

/** Condition on a "combined" row (with product_id when types are limited): the insurance applications this user's access covers. */
const insuranceAccessSQL = (user) => (getAllowedInsuranceTypes(user)
  ? `(${INSURANCE_APP_SQL} AND combined.product_id IN (SELECT ip.id FROM products ip WHERE ${insuranceProductSQL(user, 'ip')}))`
  : INSURANCE_APP_SQL);

/** Insurance access that covers the type of this product (a products row with category, sub_category and name). */
const hasInsuranceTypeAccess = (user, product) => {
  const types = getAllowedInsuranceTypes(user);
  return hasInsuranceFlag(user) && (!types || types.includes(getInsuranceTypeSlug(product)));
};

/**
 * Insurance access in a Super Admin request.
 * @returns {{error?: string, has?: boolean, types?: string[]|null}} has undefined: not sent; types undefined: not sent, null: every type
 */
const readInsuranceAccess = (body) => {
  if (body?.has_insurance === false) return { has: false, types: null };
  if (body?.insurance_types === undefined || body?.insurance_types === null) return { has: body?.has_insurance === true ? true : undefined };
  const sent = parseList(body.insurance_types);
  if (sent.some((t) => !INSURANCE_TYPE_SLUGS.includes(t))) return { error: 'Unknown insurance type' };
  if (sent.length === 0) return body.has_insurance === true ? { error: 'Select at least one insurance type' } : { has: false, types: null };
  return { has: true, types: sent.length === INSURANCE_TYPE_SLUGS.length ? null : sent };
};

/** Saves the result of readInsuranceAccess. @returns the stored row, or null when nothing was sent */
const saveInsuranceAccess = async (q, userId, { has, types }) => {
  if (has === undefined) return null;
  const { rows: [saved] } = types === undefined
    ? await q(`UPDATE users SET has_insurance = $1 WHERE id = $2 RETURNING has_insurance`, [has, userId])
    : await q(`UPDATE users SET has_insurance = $1, insurance_types = $3::jsonb WHERE id = $2 RETURNING has_insurance, insurance_types`, [has, userId, types && JSON.stringify(types)]);
  return saved || {};
};

/** Adds the insurance assignment to the user's bank assignments when the flag is set. */
const withInsuranceAssignment = (user, assignments) =>
  hasInsuranceFlag(user) ? [...(assignments || []), { ...INSURANCE_ASSIGNMENT, insurance_types: getAllowedInsuranceTypes(user) }] : (assignments || []);

/**
 * Adds the insurance applications of the user's access to a condition on "combined" rows (starting with AND) when the user has the flag.
 * An empty condition means "no restriction" and stays empty.
 */
const orInsuranceSQL = (user, sql) => {
  const condition = text(sql).replace(/^AND\s+/i, '');
  return hasInsuranceFlag(user) && condition ? ` AND ((${condition}) OR ${insuranceAccessSQL(user)})` : sql;
};

/**
 * @param {(sql: string, params: any[]) => Promise<{rows: any[]}>} q
 * @returns 'all' | 'own' | 'none' for insurance applications.
 * An admin or operator with no assignment of any kind is unrestricted everywhere, so here too; sales executives never are.
 */
const getInsuranceScope = async (q, user) => {
  if (isSuperAdminUser(user)) return 'all';
  if (isOwnScopeUser(user)) return 'own';
  if (hasInsuranceFlag(user)) return 'all';
  if (isSalesExecUser(user)) return 'none';
  const { rows } = await q(`
    SELECT 1 FROM admin_bank_assignments
    WHERE admin_id = $1 OR admin_id IN (SELECT id FROM employees WHERE user_id = $1) OR admin_id IN (SELECT user_id FROM employees WHERE id = $1)
    LIMIT 1
  `, [user.id]);
  return rows.length === 0 ? 'all' : 'none';
};

/** May this user open or change this insurance application (a row of applications)? */
const canAccessInsuranceApplication = async (q, user, app) => {
  const scope = await getInsuranceScope(q, user);
  if (scope === 'none') return false;
  if (scope === 'all') {
    if (isSuperAdminUser(user) || !hasInsuranceFlag(user) || !getAllowedInsuranceTypes(user)) return true;
    const { rows: [product] } = await q(`
      SELECT name, category::text AS category, sub_category FROM products
      WHERE id::text = COALESCE(NULLIF($1, ''), (SELECT product_id::text FROM applications WHERE id::text = $2))
    `, [text(app.product_id), text(app.id)]);
    return hasInsuranceTypeAccess(user, product);
  }
  if (app.submitted_by && app.submitted_by === user.id) return true;
  const { rows } = await q(`
    SELECT 1 WHERE EXISTS (SELECT 1 FROM partner_profiles WHERE user_id = $1 AND id::text = $2)
       OR EXISTS (SELECT 1 FROM employees WHERE user_id = $1 AND id::text = $3)
  `, [user.id, text(app.partner_id), text(app.employee_id)]);
  return rows.length > 0;
};

/** Bulk actions: true when any of these ids is an insurance application the user may not change. */
const hasInaccessibleInsuranceApplication = async (q, user, ids) => {
  if (isSuperAdminUser(user)) return false;
  const { rows } = await q(`
    SELECT a.id, a.submitted_by, a.partner_id, a.employee_id FROM applications a JOIN products p ON p.id = a.product_id
    WHERE a.id = ANY($1::uuid[]) AND LOWER(p.category::text) LIKE '%insurance%'
  `, [ids]);
  for (const app of rows) {
    if (!await canAccessInsuranceApplication(q, user, app)) return true;
  }
  return false;
};

/** Lists: drops insurance applications the user may not see. Rows need category, submitted_by, partner_id and employee_id. */
const filterInsuranceApplications = async (q, user, rows) => {
  if (isSuperAdminUser(user) || !rows.some(isInsuranceProduct)) return rows;
  const allowed = await Promise.all(rows.map((row) => !isInsuranceProduct(row) || canAccessInsuranceApplication(q, user, row)));
  return rows.filter((_, i) => allowed[i]);
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Route guard for every /applications/:id endpoint. Applications of other categories pass unchanged. */
const createInsuranceAccessGuard = (q) => async (req, res, next) => {
  try {
    const id = text(req.params.id);
    if (!id || isSuperAdminUser(req.user)) return next();
    if (!isOwnScopeUser(req.user) && hasInsuranceFlag(req.user) && !getAllowedInsuranceTypes(req.user)) return next();
    // Use indexed branches instead of `a.id IN (SELECT ... UNION ...)` which forces a full table scan.
    const { rows } = UUID_REGEX.test(id)
      ? await q(`
          SELECT a.id, a.submitted_by, a.partner_id, a.employee_id
          FROM applications a JOIN products p ON p.id = a.product_id
          WHERE a.id = $1::uuid AND LOWER(p.category::text) LIKE '%insurance%'
          UNION
          SELECT a.id, a.submitted_by, a.partner_id, a.employee_id
          FROM applications a JOIN products p ON p.id = a.product_id
          WHERE a.lead_id = $1::uuid AND LOWER(p.category::text) LIKE '%insurance%'
          UNION
          SELECT a.id, a.submitted_by, a.partner_id, a.employee_id
          FROM physical_application_details pd
          JOIN applications a ON a.id = pd.application_id
          JOIN products p ON p.id = a.product_id
          WHERE pd.id = $1::uuid AND LOWER(p.category::text) LIKE '%insurance%'
          LIMIT 5
        `, [id])
      : await q(`
          SELECT a.id, a.submitted_by, a.partner_id, a.employee_id FROM applications a JOIN products p ON p.id = a.product_id
          WHERE LOWER(p.category::text) LIKE '%insurance%'
            AND (LOWER(a.app_number) = LOWER($1) OR a.tracking_token = $1 OR a.bank_application_number = $1 OR a.bank_ref_number = $1)
          LIMIT 5
        `, [id]);
    for (const app of rows) {
      if (!await canAccessInsuranceApplication(q, req.user, app)) {
        return res.status(403).json({ success: false, message: 'Access denied: You do not have access to this insurance application.' });
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

/** AND-clause for a "combined" row: other people's insurance applications are hidden. */
const ownInsuranceOnlySQL = (userParam) => ` AND (NOT ${INSURANCE_APP_SQL}
          OR combined.submitted_by = ${userParam}::uuid
          OR combined.partner_id IN (SELECT id FROM partner_profiles WHERE user_id = ${userParam}::uuid)
          OR combined.employee_id IN (SELECT id FROM employees WHERE user_id = ${userParam}::uuid))`;

// ── Masking (every insurance export, every role) ───────────────────────────
const maskInsuranceMobile = (mobile) => {
  const digits = text(mobile).replace(/\D/g, '');
  return digits ? `XXXXXX${digits.slice(-4)}` : '';
};
const maskInsurancePan = (pan) => {
  const clean = text(pan).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return !clean || clean === 'NA' ? '' : `XXXXXX${clean.slice(-4)}`;
};

module.exports = {
  INSURANCE_TYPE_SLUGS, INSURANCE_TYPE_NAMES, POLICY_TYPES, INSURANCE_APP_SQL,
  parseInsuranceTypeFilter, insuranceTypeFilterSQL, addPolicyDetails,
  filterInsuranceApplications, isInsuranceProduct, getInsuranceTypeSlug, detailsColumnFor, parsePolicyTypes,
  validateProductPolicy, validateInsuranceSubmission, validateRemarkFields, isRealDate,
  createLinkedInsuranceApplication, saveRemarkFields, readRemarkDetails, orInsuranceSQL,
  getAllowedInsuranceTypes, insuranceProductSQL, insuranceAccessSQL, hasInsuranceTypeAccess, readInsuranceAccess, saveInsuranceAccess,
  isSuperAdminUser, isOwnScopeUser, hasInsuranceFlag, isInsuranceAssignment, withInsuranceAssignment,
  getInsuranceScope, canAccessInsuranceApplication, hasInaccessibleInsuranceApplication, createInsuranceAccessGuard, ownInsuranceOnlySQL,
  maskInsuranceMobile, maskInsurancePan
};
