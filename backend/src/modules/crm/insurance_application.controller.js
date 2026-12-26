const { query } = require('../../config/database');
const { success, created, error, paginate, forbidden } = require('../../utils/response/response');
const { getPaginationParams } = require('../../utils/helpers/helpers');
const {
  INSURANCE_TYPE_SLUGS, POLICY_TYPES, isSuperAdminUser, isRealDate, getInsuranceScope, getInsuranceTypeSlug, getAllowedInsuranceTypes, maskInsuranceMobile, maskInsurancePan
} = require('./insurance.service');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ['submitted', 'pending', 'approved', 'rejected'];

// A record linked to a main application always shows that application's status.
const STATUS_SQL = `CASE
        WHEN a.id IS NULL THEN COALESCE(ia.status, 'submitted')
        WHEN a.status::text IN ('approved', 'super_admin_approved', 'sanctioned', 'disbursed', 'commission_processing', 'commission_received', 'commission_released') THEN 'approved'
        WHEN a.status::text IN ('rejected', 'declined', 'cancelled') THEN 'rejected'
        ELSE 'submitted'
      END`;
const FROM_SQL = `FROM insurance_applications ia
      LEFT JOIN applications a ON a.id = ia.application_id
      LEFT JOIN partner_profiles pp ON pp.id = ia.partner_id`;

/** Insurance types an operator is limited to, or null. */
const limitedTypes = (user, scope) => (scope === 'all' && user?.has_insurance === true && !isSuperAdminUser(user) ? getAllowedInsuranceTypes(user) : null);

/** WHERE conditions shared by the list and the reports; partners and employees only get their own records. */
const buildFilters = async (req) => {
  const scope = await getInsuranceScope(query, req.user);
  const conditions = [];
  const values = [];
  const add = (sql, value) => { values.push(value); conditions.push(sql.replace(/\?/g, `$${values.length}`)); };

  if (scope === 'none') conditions.push('1=0');
  if (scope === 'own') {
    add(`(ia.submitted_by = ? OR a.submitted_by = ?
        OR ia.partner_id IN (SELECT id FROM partner_profiles WHERE user_id = ?)
        OR a.employee_id IN (SELECT id FROM employees WHERE user_id = ?))`, req.user.id);
  }
  const requested = String(req.query?.insurance_type_slug || '').trim().toLowerCase();
  const allowed = limitedTypes(req.user, scope);
  const wanted = requested && requested !== 'all' ? [requested] : null;
  const types = wanted && allowed ? wanted.filter((t) => allowed.includes(t)) : wanted || allowed;
  if (types) {
    // A linked record follows its policy's type, as the remark form does: older rows may be stored as General
    const { rows: policies } = await query(
      `SELECT id, name, category::text AS category, sub_category FROM products WHERE LOWER(category::text) LIKE '%insurance%'`
    );
    values.push(policies.map(p => p.id), policies.filter(p => types.includes(getInsuranceTypeSlug(p))).map(p => p.id), types);
    const n = values.length;
    conditions.push(`(CASE WHEN a.product_id = ANY($${n - 2}::uuid[]) THEN a.product_id = ANY($${n - 1}::uuid[]) ELSE LOWER(ia.insurance_type_slug) = ANY($${n}::text[]) END)`);
  }
  return { conditions, values, add };
};
/** Changing a record: the user needs access to all records, or to this record's insurance type. */
const isOutsideTypes = async (req, id) => {
  if (!limitedTypes(req.user, 'all')) return false;
  const { conditions, values, add } = await buildFilters({ user: req.user, query: {} });
  add('ia.id = ?', id);
  const { rows } = await query(`SELECT 1 ${FROM_SQL} ${whereSQL(conditions)}`, values);
  return rows.length === 0;
};
const whereSQL = (conditions) => (conditions.length ? `WHERE ${conditions.join(' AND ')}` : '');

/** Policy fields of the admin form, validated. */
const readPolicyFields = (body) => {
  const text = (key) => String(body[key] ?? '').trim();
  const policyType = text('policy_type');
  if (policyType && !POLICY_TYPES.includes(policyType)) return { error: `Policy Type must be ${POLICY_TYPES.join(' or ')}` };
  const amounts = {};
  for (const [key, label] of [['sum_insured', 'Sum Assured'], ['premium_amount', 'Premium amount']]) {
    const amount = Number(text(key) || 0);
    if (!Number.isFinite(amount) || amount < 0) return { error: `${label} must be a valid non-negative number` };
    amounts[key] = amount;
  }
  const [start, end] = [text('policy_start_date'), text('policy_end_date')];
  if ((start && !isRealDate(start)) || (end && !isRealDate(end))) return { error: 'Policy dates must be valid (YYYY-MM-DD)' };
  if (start && end && start > end) return { error: 'Policy end date must be on or after the policy start date' };
  return {
    data: {
      policy_type: policyType || null, ...amounts,
      policy_number: text('policy_number').slice(0, 100) || null,
      policy_tenure: text('policy_tenure').slice(0, 100) || null,
      policy_start_date: start || null, policy_end_date: end || null,
      nominee_name: text('nominee_name') || null, remarks: text('remarks') || null
    }
  };
};

// POST /api/v1/crm/insurance-applications — Submit insurance application
const submitInsuranceApplication = async (req, res, next) => {
  try {
    const { customer_name, mobile, email, pincode, city, state } = req.body;
    const typeSlug = String(req.body.insurance_type_slug || '').trim().toLowerCase();

    if (!typeSlug || !customer_name || !mobile) {
      return error(res, 'Insurance Type, Customer Name, and Mobile Number are required', 400);
    }
    if (!INSURANCE_TYPE_SLUGS.includes(typeSlug)) return error(res, 'Invalid Insurance Type', 400);
    if (!/^[6-9]\d{9}$/.test(String(mobile).trim())) {
      return error(res, 'Please provide a valid 10-digit Indian mobile number', 400);
    }
    const scope = await getInsuranceScope(query, req.user);
    if (scope === 'none') return forbidden(res, 'You do not have access to insurance applications.');
    const allowedTypes = limitedTypes(req.user, scope);
    if (allowedTypes && !allowedTypes.includes(typeSlug)) return forbidden(res, 'You do not have access to this type of insurance.');
    const policy = readPolicyFields(req.body);
    if (policy.error) return error(res, policy.error, 400);
    const p = policy.data;

    let partnerId = req.partner?.id || null;
    if (!partnerId && req.user?.id) {
      const { rows: [profile] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (profile) partnerId = profile.id;
    }

    const { rows: [application] } = await query(
      `INSERT INTO insurance_applications (
        insurance_type_slug, customer_name, mobile, email, policy_type, sum_insured,
        premium_amount, pincode, city, state, nominee_name, partner_id, remarks,
        policy_number, policy_start_date, policy_end_date, policy_tenure, submitted_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING *`,
      [
        typeSlug, String(customer_name).trim(), String(mobile).trim(), email ? String(email).trim() : null, p.policy_type, p.sum_insured,
        p.premium_amount, pincode || null, city || null, state || null, p.nominee_name, partnerId, p.remarks,
        p.policy_number, p.policy_start_date, p.policy_end_date, p.policy_tenure, req.user.id
      ]
    );

    return created(res, application, 'Insurance application recorded successfully');
  } catch (err) {
    next(err);
  }
};

// GET /api/v1/crm/insurance-applications — List insurance applications (?export=true: all rows, mobile and PAN masked)
const listInsuranceApplications = async (req, res, next) => {
  try {
    const isExport = req.query.export === 'true';
    if (isExport && req.user?.is_sub_admin) return forbidden(res, 'Download and export actions are restricted for Sub Admin');
    const paging = getPaginationParams(req.query);
    const { page, limit, offset } = isExport ? { page: 1, limit: 10000, offset: 0 } : paging;
    const { status, search } = req.query;
    const { conditions, values, add } = await buildFilters(req);

    if (status && status !== 'all') add(`(${STATUS_SQL}) = ?`, String(status).trim());
    if (search && String(search).trim()) {
      add('(ia.customer_name ILIKE ? OR ia.mobile ILIKE ? OR ia.city ILIKE ? OR ia.policy_number ILIKE ? OR a.app_number ILIKE ?)', `%${String(search).trim()}%`);
    }

    const where = whereSQL(conditions);
    const [countResult, dataResult] = await Promise.all([
      query(`SELECT COUNT(*) ${FROM_SQL} ${where}`, values),
      query(`
      SELECT ia.*, ia.policy_start_date::text AS policy_start_date, ia.policy_end_date::text AS policy_end_date,
        ${STATUS_SQL} AS status, a.app_number, pp.first_name as partner_first_name, pp.last_name as partner_last_name
      ${FROM_SQL}
      ${where}
      ORDER BY ia.created_at DESC
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}
    `, [...values, limit, offset])
    ]);

    const rows = isExport
      ? dataResult.rows.map((r) => ({ ...r, mobile: maskInsuranceMobile(r.mobile), pan_number: maskInsurancePan(r.pan_number) }))
      : dataResult.rows;
    return paginate(res, rows, parseInt(countResult.rows[0].count), page, limit);
  } catch (err) {
    next(err);
  }
};

// PUT /api/v1/crm/insurance-applications/:id — Update policy details
const updateInsurancePolicy = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return error(res, 'Insurance application not found', 404);
    if (await getInsuranceScope(query, req.user) !== 'all') return forbidden(res, 'You do not have access to insurance applications.');
    if (await isOutsideTypes(req, id)) return forbidden(res, 'You do not have access to this type of insurance.');
    const policy = readPolicyFields(req.body);
    if (policy.error) return error(res, policy.error, 400);
    const sent = Object.keys(policy.data).filter((key) => req.body[key] !== undefined); // fixed column names from readPolicyFields
    if (sent.length === 0) return error(res, 'Nothing to update', 400);

    const { rows: [application] } = await query(
      `UPDATE insurance_applications SET ${sent.map((key, i) => `${key} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id, ...sent.map((key) => policy.data[key])]
    );
    if (!application) return error(res, 'Insurance application not found', 404);
    return success(res, application, 'Policy details updated successfully');
  } catch (err) {
    next(err);
  }
};

// PUT /api/v1/crm/insurance-applications/:id/status — Update insurance status
const updateInsuranceStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { remarks } = req.body;
    const status = String(req.body.status || '').trim().toLowerCase();

    if (!status) return error(res, 'Status is required', 400);
    if (!STATUSES.includes(status)) return error(res, `Status must be one of: ${STATUSES.join(', ')}`, 400);
    if (!UUID_REGEX.test(id)) return error(res, 'Insurance application not found', 404);
    if (await getInsuranceScope(query, req.user) !== 'all') return forbidden(res, 'You do not have access to insurance applications.');
    if (await isOutsideTypes(req, id)) return forbidden(res, 'You do not have access to this type of insurance.');

    const { rows: [existing] } = await query(`SELECT application_id FROM insurance_applications WHERE id = $1`, [id]);
    if (!existing) return error(res, 'Insurance application not found', 404);
    if (existing.application_id) {
      return error(res, 'This record belongs to an application. Change its status in Applications.', 409);
    }

    const { rows: [application] } = await query(
      `UPDATE insurance_applications SET status = $1, remarks = COALESCE($2, remarks), updated_at = NOW() WHERE id = $3 RETURNING *`,
      [status, remarks || null, id]
    );
    return success(res, application, 'Insurance application status updated successfully');
  } catch (err) {
    next(err);
  }
};

// GET /api/v1/crm/insurance-applications/reports — Insurance reports summary
const getInsuranceReports = async (req, res, next) => {
  try {
    const { conditions, values } = await buildFilters(req);
    const { rows: stats } = await query(`
      SELECT
        COUNT(*) as total_applications,
        COUNT(CASE WHEN s.status = 'approved' THEN 1 END) as approved_count,
        COUNT(CASE WHEN s.status = 'rejected' THEN 1 END) as rejected_count,
        COUNT(CASE WHEN s.status IN ('submitted', 'pending') THEN 1 END) as pending_count,
        COALESCE(SUM(CASE WHEN s.status = 'approved' THEN s.premium_amount ELSE 0 END), 0) as total_premium_amount
      FROM (SELECT ${STATUS_SQL} AS status, ia.premium_amount ${FROM_SQL} ${whereSQL(conditions)}) s
    `, values);

    return success(res, stats[0] || {});
  } catch (err) {
    next(err);
  }
};

module.exports = {
  submitInsuranceApplication,
  listInsuranceApplications,
  updateInsurancePolicy,
  updateInsuranceStatus,
  getInsuranceReports
};
