/**
 * Senior HR Command Center: read-only queries for the overview, directory and employee drawer.
 * Nothing here writes to the database. calculateEmployeeVerificationState and GET /employees are not reused
 * because both change employee records when read.
 */
const { query } = require('../../config/database');
const { PERSON_KEY_SQL, BRANCH_SQL, awaitingFreshCheckInSql } = require('../../utils/helpers/attendanceSql');
const { normalizeBranchOffice, getActiveBranches } = require('../../constants/branches');
const {
  PAN_DOCUMENT_TYPES, AADHAAR_DOCUMENT_TYPES, BANK_DOCUMENT_TYPES, VIDEO_DOCUMENT_TYPES
} = require('../../constants/documentTypes');

const NOT_SET = 'NOT_SET';
const IST_TODAY = `(NOW() AT TIME ZONE 'Asia/Kolkata')::date`;
const HR_ROLES = ['HR', 'SENIOR_HR'];
const PRESENT_STATUSES = ['PRESENT', 'PART_TIME', 'FULL_TIME'];
// Same list the incentive module counts as an approved application
const APPROVED_STATUSES = ['approved', 'super_admin_approved', 'sanctioned', 'disbursed', 'commission_released', 'commission_received', 'released'];
const EMPLOYEE_STATUSES = ['ACTIVE', 'ONBOARDING', 'INACTIVE', 'TERMINATED'];
const ATTENDANCE_FILTERS = ['IN', 'PRESENT', 'LATE', 'HALF_DAY', 'LEAVE', 'ABSENT', 'NOT_MARKED'];

const sqlList = (values) => values.map(v => `'${v}'`).join(', ');

/**
 * One row per person. Duplicate profiles share a mobile, email or user; the active one wins, then the one
 * with today's attendance, exactly as on the attendance screen.
 */
const PEOPLE_CTE = `
  people AS (
    SELECT DISTINCT ON (person) * FROM (
      SELECT
        ${PERSON_KEY_SQL} AS person,
        e.id, e.user_id, e.employee_id AS code, e.full_name, e.email_id, e.mobile_number, e.designation, e.department,
        e.joining_date, UPPER(COALESCE(e.employee_status, '')) AS employee_status, e.created_at,
        UPPER(COALESCE(u.role::text, 'EMPLOYEE')) AS role, u.employee_id AS login_code, u.is_active AS login_active,
        ${BRANCH_SQL} AS branch,
        CASE WHEN att.status IN (${sqlList(PRESENT_STATUSES)}) THEN 'PRESENT' ELSE COALESCE(att.status, 'NOT_MARKED') END AS today_status,
        att.check_in_time, att.check_out_time, att.attendance_type, att.is_re_attendance, att.source, att.id AS attendance_id
      FROM employees e
      LEFT JOIN users u ON u.id = e.user_id
      LEFT JOIN employee_attendance att
        ON att.employee_id = e.id AND att.attendance_date = ${IST_TODAY} AND NOT ${awaitingFreshCheckInSql()}
    ) profiles
    ORDER BY person,
      CASE employee_status WHEN 'ACTIVE' THEN 0 WHEN 'ONBOARDING' THEN 1 ELSE 2 END,
      CASE WHEN attendance_id IS NOT NULL THEN 0 ELSE 1 END,
      CASE WHEN code ~ '^CAND' THEN 0 WHEN code ~ '^EMP' THEN 1 ELSE 2 END,
      created_at ASC NULLS LAST, id ASC
  )`;

// One row per employee in docs: the newest document of each kind; NULL when there is none
const DOC_KINDS = { pan: PAN_DOCUMENT_TYPES, aadhaar: AADHAAR_DOCUMENT_TYPES, bank: BANK_DOCUMENT_TYPES, video: VIDEO_DOCUMENT_TYPES };
const newestDocSql = (kind, column) =>
  `(ARRAY_AGG(${column} ORDER BY created_at DESC) FILTER (WHERE LOWER(TRIM(document_type)) IN (${sqlList(DOC_KINDS[kind])})))[1]`;

const docStatusSql = (kind) => `CASE
  WHEN docs.${kind} IN ('APPROVED', 'VERIFIED') THEN 'APPROVED'
  WHEN docs.${kind} = 'REJECTED' THEN 'REJECTED'
  WHEN docs.${kind} IS NOT NULL THEN 'UNDER_REVIEW' END`;

/** Fallback for older staff whose document is stored on employee_kyc. */
const legacyDocSql = (doc) => `CASE
  WHEN k.${doc}_verified OR UPPER(k.${doc}_status) = 'VERIFIED' THEN 'APPROVED'
  WHEN UPPER(k.${doc}_status) = 'REJECTED' THEN 'REJECTED'
  WHEN NULLIF(k.${doc}_document_url, '') IS NOT NULL THEN 'UNDER_REVIEW' END`;

/** KYC and video status with the rules of verification.service.js, read only. Needs people first. */
const KYC_CTE = `
  docs AS (
    SELECT employee_id, ${Object.keys(DOC_KINDS).map(k => `
      ${newestDocSql(k, `UPPER(COALESCE(verification_status, ''))`)} AS ${k}, ${newestDocSql(k, 'rejection_reason')} AS ${k}_reason`).join(',')}
    FROM employee_documents WHERE employee_id IN (SELECT id FROM people)
    GROUP BY employee_id
  ),
  kyc_items AS (
    SELECT p.id,
      COALESCE(${docStatusSql('pan')}, ${legacyDocSql('pan')}, 'NOT_UPLOADED') AS pan,
      COALESCE(${docStatusSql('aadhaar')}, ${legacyDocSql('aadhaar')}, 'NOT_UPLOADED') AS aadhaar,
      COALESCE(${docStatusSql('bank')}, ${legacyDocSql('bank')}, 'NOT_UPLOADED') AS bank,
      CASE
        WHEN docs.video IN ('APPROVED', 'VERIFIED') THEN 'APPROVED'
        WHEN docs.video = 'REJECTED' THEN 'REJECTED'
        WHEN UPPER(t.verification_status) IN ('APPROVED', 'VERIFIED') THEN 'APPROVED'
        WHEN UPPER(t.verification_status) = 'REJECTED' THEN 'REJECTED'
        WHEN docs.video IS NOT NULL OR NULLIF(t.video_url, '') IS NOT NULL THEN 'UNDER_REVIEW'
        ELSE 'NOT_UPLOADED'
      END AS video,
      COALESCE(docs.pan_reason, k.pan_rejection_reason) AS pan_reason,
      COALESCE(docs.aadhaar_reason, k.aadhaar_rejection_reason) AS aadhaar_reason,
      COALESCE(docs.bank_reason, k.bank_rejection_reason) AS bank_reason,
      COALESCE(docs.video_reason, t.verification_notes) AS video_reason
    FROM people p
    LEFT JOIN docs ON docs.employee_id = p.id
    LEFT JOIN employee_kyc k ON k.employee_id = p.id
    LEFT JOIN employee_terms_acceptance t ON t.employee_id = p.id
  ),
  kyc AS (
    SELECT *, CASE
      WHEN 'REJECTED' IN (pan, aadhaar, bank, video) THEN 'REJECTED'
      WHEN 'NOT_UPLOADED' IN (pan, aadhaar, bank, video) THEN 'PENDING'
      WHEN 'UNDER_REVIEW' IN (pan, aadhaar, bank, video) THEN 'UNDER_REVIEW'
      ELSE 'COMPLETE'
    END AS overall
    FROM kyc_items
  )`;

const upper = (v) => String(v ?? '').trim().toUpperCase();
const text = (v) => (typeof v === 'string' ? v.trim() : '');

/** 'PUNE - MAHARASHTRA' -> 'Pune'. The full name is kept when two branches share the short one. */
const branchLabels = (names) => {
  const short = (n) => n.split(' - ')[0].toLowerCase().replace(/(^|[\s(])\S/g, c => c.toUpperCase());
  const full = (n) => n.toLowerCase().replace(/(^|[\s(-])\S/g, c => c.toUpperCase());
  const seen = names.map(short);
  return new Map(names.map((n, i) => [n, seen.filter(s => s === seen[i]).length > 1 ? full(n) : seen[i]]));
};

/** The branch filter as stored: '' for all, NOT_SET, or the normalised name. */
const branchValue = (branch) => {
  const value = upper(branch);
  if (!value || value === 'ALL') return '';
  return value === NOT_SET ? NOT_SET : normalizeBranchOffice(value);
};

/** Adds the filter value to params and returns the SQL condition, or '' when no branch is chosen. */
const branchCondition = (branch, params, column = 'p.branch') => {
  const value = branchValue(branch);
  if (!value) return '';
  if (value === NOT_SET) return ` AND ${column} IS NULL`;
  params.push(value);
  return ` AND ${column} = $${params.length}`;
};

/** Every word must match, so "pune amit" finds Amit in Pune. Needs people as p. */
const searchWords = (search) => text(search).slice(0, 80).split(/\s+/).filter(Boolean).slice(0, 6);
const searchCondition = (words, params) => words.map((word) => {
  params.push(`%${word.replace(/[\\%_]/g, '\\$&')}%`);
  const n = `$${params.length}`;
  return ` AND (p.full_name ILIKE ${n} OR p.code ILIKE ${n} OR p.login_code ILIKE ${n} OR COALESCE(p.branch, 'NOT SET') ILIKE ${n}
      OR p.mobile_number ILIKE ${n} OR p.email_id ILIKE ${n} OR p.designation ILIKE ${n} OR p.department ILIKE ${n})`;
}).join('');

/** The same for lists that only show the name and code. Needs the rows as x. */
const nameCondition = (search, params) => searchWords(search).map((word) => {
  const n = `$${params.push(`%${word.replace(/[\\%_]/g, '\\$&')}%`)}`;
  return ` AND (x.full_name ILIKE ${n} OR x.code ILIKE ${n})`;
}).join('');

/** Branches stored on staff, plus the active branches of the system, plus "Not set" when it is in use. */
const listBranches = async () => {
  const { rows } = await query(`
    WITH ${PEOPLE_CTE}
    SELECT branch, COUNT(*) FILTER (WHERE employee_status = 'ACTIVE')::int AS staff
    FROM people GROUP BY branch
  `);
  const counts = new Map(getActiveBranches().map(b => [b.name, 0]));
  let notSet = null;
  for (const r of rows) {
    if (r.branch) counts.set(r.branch, r.staff);
    else notSet = r.staff;
  }
  const names = [...counts.keys()].sort((a, b) => a.localeCompare(b));
  const labels = branchLabels(names);
  const branches = names.map(name => ({ value: name, label: labels.get(name), staff: counts.get(name) }));
  if (notSet !== null) branches.push({ value: NOT_SET, label: 'Not set', staff: notSet });
  return branches;
};

const emptyDay = () => ({ total: 0, present: 0, late: 0, half_day: 0, leave: 0, absent: 0, not_marked: 0, checked_in: 0 });
const DAY_KEY = { PRESENT: 'present', LATE: 'late', HALF_DAY: 'half_day', LEAVE: 'leave', ABSENT: 'absent', NOT_MARKED: 'not_marked' };

const addToDay = (day, status, count) => {
  day.total += count;
  day[DAY_KEY[status] || 'not_marked'] += count;
  day.checked_in = day.present + day.late + day.half_day;
};

const getOverview = async ({ branch } = {}) => {
  const params = [];
  const where = `WHERE p.employee_status = 'ACTIVE'${branchCondition(branch, params)}`;
  const onboardingParams = [];
  const onboardingBranch = branchCondition(branch, onboardingParams);

  const [branches, groups, extra, trend] = await Promise.all([
    listBranches(),
    // Every figure for today comes from these rows, so cards, branches and departments always add up
    query(`
      WITH ${PEOPLE_CTE}
      SELECT p.branch, COALESCE(NULLIF(TRIM(p.department), ''), 'Not set') AS department, p.today_status, COUNT(*)::int AS n,
        COUNT(*) FILTER (WHERE p.role IN (${sqlList(HR_ROLES)}))::int AS hr
      FROM people p ${where} GROUP BY 1, 2, 3
    `, params),
    query(`
      WITH ${PEOPLE_CTE}, ${KYC_CTE}
      SELECT
        COUNT(*) FILTER (WHERE p.employee_status = 'ACTIVE' AND k.overall <> 'COMPLETE')::int AS kyc_incomplete,
        COUNT(*) FILTER (WHERE p.employee_status = 'ACTIVE' AND k.overall = 'UNDER_REVIEW')::int AS kyc_review,
        COUNT(*) FILTER (WHERE p.employee_status = 'ONBOARDING')::int AS onboarding,
        COUNT(*) FILTER (WHERE p.employee_status = 'ACTIVE' AND p.joining_date >= DATE_TRUNC('month', ${IST_TODAY})::date AND p.joining_date <= ${IST_TODAY})::int AS joined_this_month,
        ${IST_TODAY}::text AS today
      FROM people p JOIN kyc k ON k.id = p.id WHERE TRUE${onboardingBranch}
    `, onboardingParams),
    // A person's check-in may be on any of their active profiles, so marks are matched by person
    query(`
      WITH ${PEOPLE_CTE}, days AS (
        SELECT g::date AS day FROM GENERATE_SERIES(${IST_TODAY} - 13, ${IST_TODAY}, INTERVAL '1 day') g
      ), marks AS (
        SELECT a.attendance_date AS day, ${PERSON_KEY_SQL} AS person, a.status
        FROM employee_attendance a
        JOIN employees e ON e.id = a.employee_id AND e.employee_status = 'ACTIVE'
        LEFT JOIN users u ON u.id = e.user_id
        WHERE a.attendance_date BETWEEN ${IST_TODAY} - 13 AND ${IST_TODAY}
      ), chosen AS (
        SELECT m.* FROM marks m JOIN people p ON p.person = m.person ${where}
      )
      SELECT d.day::text AS date,
        COUNT(DISTINCT m.person) FILTER (WHERE m.status IN (${sqlList([...PRESENT_STATUSES, 'LATE', 'HALF_DAY'])}))::int AS checked_in,
        COUNT(DISTINCT m.person) FILTER (WHERE m.status = 'LEAVE')::int AS on_leave
      FROM days d LEFT JOIN chosen m ON m.day = d.day
      GROUP BY d.day ORDER BY d.day
    `, params)
  ]);

  const today = emptyDay();
  const byBranch = new Map();
  const byDepartment = new Map();
  let hrStaff = 0;
  for (const g of groups.rows) {
    addToDay(today, g.today_status, g.n);
    const key = g.branch || NOT_SET;
    if (!byBranch.has(key)) byBranch.set(key, emptyDay());
    addToDay(byBranch.get(key), g.today_status, g.n);
    byDepartment.set(g.department, (byDepartment.get(g.department) || 0) + g.n);
    hrStaff += g.hr;
  }
  const { today: date, ...counts } = extra.rows[0];

  return {
    date,
    generated_at: new Date().toISOString(),
    branches,
    kpis: { active_staff: today.total, hr_staff: hrStaff, ...counts },
    today,
    branch_split: branches
      .filter(b => byBranch.has(b.value))
      .map(b => ({ value: b.value, label: b.label, ...byBranch.get(b.value) })),
    departments: [...byDepartment].map(([name, staff]) => ({ name, staff })).sort((a, b) => b.staff - a.staff || a.name.localeCompare(b.name)),
    trend: trend.rows
  };
};

const TEAM_SQL = {
  HR: `p.role IN (${sqlList(HR_ROLES)})`,
  ADMIN: `p.role IN ('ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'KYC_OPERATOR')`,
  EMPLOYEE: `p.role NOT IN (${sqlList(HR_ROLES)}, 'ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN', 'KYC_OPERATOR')`
};
const KYC_FILTERS = { INCOMPLETE: `k.overall <> 'COMPLETE'`, COMPLETE: `k.overall = 'COMPLETE'`, UNDER_REVIEW: `k.overall = 'UNDER_REVIEW'`, REJECTED: `k.overall = 'REJECTED'` };

const listEmployees = async (filters = {}) => {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(filters.limit, 10) || 25));
  const params = [];
  let where = `WHERE TRUE${branchCondition(filters.branch, params)}`;

  const status = upper(filters.status) || 'ACTIVE';
  if (EMPLOYEE_STATUSES.includes(status)) { params.push(status); where += ` AND p.employee_status = $${params.length}`; }

  const attendance = upper(filters.attendance);
  if (attendance === 'IN') where += ` AND p.today_status IN ('PRESENT', 'LATE', 'HALF_DAY')`;
  else if (ATTENDANCE_FILTERS.includes(attendance)) { params.push(attendance); where += ` AND p.today_status = $${params.length}`; }

  const team = TEAM_SQL[upper(filters.team)];
  if (team) where += ` AND ${team}`;
  const kycFilter = KYC_FILTERS[upper(filters.kyc)];
  if (kycFilter) where += ` AND ${kycFilter}`;

  let order = `p.full_name ASC, p.code ASC`;
  const words = searchWords(filters.search);
  where += searchCondition(words, params);
  if (words.length) {
    params.push(words.join(' ').toLowerCase());
    const n = `$${params.length}`;
    order = `CASE WHEN LOWER(p.code) = ${n} OR LOWER(p.login_code) = ${n} THEN 0 WHEN STARTS_WITH(LOWER(p.full_name), ${n}) THEN 1 ELSE 2 END, ${order}`;
  }

  const from = `FROM people p JOIN kyc k ON k.id = p.id ${where}`;
  // The search ranking parameter is not used by the count query
  const countParams = words.length ? params.slice(0, -1) : params;
  const [count, list] = await Promise.all([
    query(`WITH ${PEOPLE_CTE}, ${KYC_CTE} SELECT COUNT(*)::int AS total ${from}`, countParams),
    query(`
      WITH ${PEOPLE_CTE}, ${KYC_CTE}
      SELECT p.id, p.code, p.full_name, p.designation, p.department, p.branch, p.role, p.employee_status,
        p.login_active, p.joining_date::text AS joining_date, p.today_status, p.check_in_time, k.overall AS kyc_status, k.video AS video_status
      ${from} ORDER BY ${order} LIMIT ${limit} OFFSET ${(page - 1) * limit}
    `, params)
  ]);
  const { total } = count.rows[0];
  return { rows: list.rows, total, page, limit, total_pages: Math.max(1, Math.ceil(total / limit)) };
};

/** Every profile id and user id of the person behind one employee record, or null when it does not exist. */
const findPerson = async (employeeId) => {
  const { rows: [row] } = await query(`
    WITH target AS (
      SELECT ${PERSON_KEY_SQL} AS person FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = $1
    )
    SELECT ARRAY_AGG(e.id) AS employee_ids, ARRAY_REMOVE(ARRAY_AGG(e.user_id), NULL) AS user_ids
    FROM employees e LEFT JOIN users u ON u.id = e.user_id
    WHERE ${PERSON_KEY_SQL} = (SELECT person FROM target)
  `, [employeeId]);
  return row?.employee_ids ? row : null;
};

const last10 = (column) => `NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(${column}, ''), '[^0-9]', '', 'g')) >= 10 THEN RIGHT(REGEXP_REPLACE(${column}, '[^0-9]', '', 'g'), 10) END, '')`;
const cleanEmail = (column) => `NULLIF(LOWER(TRIM(${column})), '')`;

/** Every employee profile that belongs to this login: linked to it, or with the same mobile or email. */
const getOwnEmployeeIds = async (userId) => {
  const { rows } = await query(`
    WITH me AS (
      SELECT mobile, email FROM users WHERE id = $1
      UNION ALL SELECT mobile_number, email_id FROM employees WHERE user_id = $1
    )
    SELECT e.id FROM employees e LEFT JOIN users u ON u.id = e.user_id
    WHERE e.user_id = $1 OR EXISTS (
      SELECT 1 FROM me WHERE ${last10('me.mobile')} IN (${last10('e.mobile_number')}, ${last10('u.mobile')})
        OR ${cleanEmail('me.email')} IN (${cleanEmail('e.email_id')}, ${cleanEmail('u.email')})
    )
  `, [userId]);
  return new Set(rows.map(r => r.id));
};

const maskTail = (value, visible = 4) => {
  const s = String(value || '').replace(/\s/g, '');
  if (!s) return null;
  return s.length <= visible ? '•'.repeat(s.length) : '•'.repeat(Math.min(8, s.length - visible)) + s.slice(-visible);
};

const getEmployee = async (employeeId) => {
  const { rows: [row] } = await query(`
    WITH people AS (SELECT id FROM employees WHERE id = $1), ${KYC_CTE}
    SELECT e.id, e.employee_id AS code, e.full_name, e.email_id, e.mobile_number, e.designation, e.department,
      e.work_location, e.employment_type, e.joining_date::text AS joining_date, e.date_of_birth::text AS date_of_birth, e.gender,
      UPPER(COALESCE(e.employee_status, '')) AS employee_status, UPPER(COALESCE(u.role::text, 'EMPLOYEE')) AS role,
      ${BRANCH_SQL} AS branch, u.is_active AS login_active, u.last_login,
      COALESCE(mgr.full_name, tl.full_name, j.reporting_manager) AS reports_to,
      k.pan, k.aadhaar, k.bank, k.video, k.overall, k.pan_reason, k.aadhaar_reason, k.bank_reason, k.video_reason,
      COALESCE(ek.pan_number, j.pan_number) AS pan_number, COALESCE(ek.aadhaar_number, j.aadhaar_number) AS aadhaar_number,
      COALESCE(ek.bank_account_number, j.bank_account_number) AS bank_number
    FROM employees e
    JOIN kyc k ON k.id = e.id
    LEFT JOIN users u ON u.id = e.user_id
    LEFT JOIN employee_kyc ek ON ek.employee_id = e.id
    LEFT JOIN employee_joining_details j ON j.employee_id = e.id
    LEFT JOIN LATERAL (
      SELECT manager_id, team_leader_id FROM employee_hierarchy WHERE employee_id = e.id AND is_active ORDER BY created_at DESC LIMIT 1
    ) h ON TRUE
    LEFT JOIN employees mgr ON mgr.id = h.manager_id
    LEFT JOIN employees tl ON tl.id = h.team_leader_id
    WHERE e.id = $1
  `, [employeeId]);
  if (!row) return null;

  const {
    pan, aadhaar, bank, video, overall, pan_reason, aadhaar_reason, bank_reason, video_reason,
    pan_number, aadhaar_number, bank_number, ...profile
  } = row;
  const item = (key, label, status, reason, number) => ({ key, label, status, reason: status === 'REJECTED' ? reason || null : null, number: maskTail(number) });
  return {
    ...profile,
    kyc: {
      overall,
      items: [
        item('pan', 'PAN card', pan, pan_reason, pan_number),
        item('aadhaar', 'Aadhaar card', aadhaar, aadhaar_reason, aadhaar_number),
        item('bank', 'Bank proof', bank, bank_reason, bank_number),
        item('video', 'Video verification', video, video_reason, null)
      ]
    }
  };
};

const MONTH_RE = /^(20\d{2})-(0[1-9]|1[0-2])$/;

const getEmployeeAttendance = async (employeeId, month) => {
  const person = await findPerson(employeeId);
  if (!person) return null;
  const { rows: [{ today }] } = await query(`SELECT ${IST_TODAY}::text AS today`);
  const chosen = MONTH_RE.test(text(month)) ? text(month) : today.slice(0, 7);
  const { rows } = await query(`
    SELECT DISTINCT ON (att.attendance_date) att.attendance_date::text AS date, att.status, att.check_in_time, att.check_out_time
    FROM employee_attendance att
    WHERE att.employee_id = ANY($1::uuid[]) AND att.attendance_date >= $2::date
      AND att.attendance_date < ($2::date + INTERVAL '1 month') AND NOT ${awaitingFreshCheckInSql()}
    ORDER BY att.attendance_date, (att.employee_id = $3::uuid) DESC
  `, [person.employee_ids, `${chosen}-01`, employeeId]);

  const summary = { present: 0, late: 0, half_day: 0, leave: 0, absent: 0 };
  const days = rows.map((r) => {
    const status = PRESENT_STATUSES.includes(r.status) ? 'PRESENT' : r.status;
    summary[DAY_KEY[status]] += 1;
    return { ...r, status };
  });
  return { month: chosen, today, summary, days };
};

const CATEGORY_SQL = `CASE
  WHEN p.category::text LIKE '%insurance' THEN 'insurance'
  WHEN p.category::text IN ('credit_card', 'co_branded_card', 'fd_card') THEN 'cards'
  WHEN p.category::text LIKE '%loan%' OR p.category::text IN ('lac', 'loc_eoc', 'smart_emi') THEN 'loans'
  ELSE 'other' END`;

/** Counts only: no customer names, numbers or application details leave this function. */
const getEmployeeWork = async (employeeId) => {
  const person = await findPerson(employeeId);
  if (!person) return null;
  const { rows } = await query(`
    WITH work AS (
      SELECT ${CATEGORY_SQL} AS category, LOWER(a.status::text) AS status, a.created_at
      FROM applications a LEFT JOIN products p ON p.id = a.product_id
      WHERE a.employee_id = ANY($1::uuid[]) OR a.submitted_by = ANY($2::uuid[])
      UNION ALL
      -- Older insurance records without a linked application
      SELECT 'insurance', LOWER(i.status), i.created_at
      FROM insurance_applications i WHERE i.application_id IS NULL AND i.submitted_by = ANY($2::uuid[])
    )
    SELECT category, COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status IN (${sqlList(APPROVED_STATUSES)}))::int AS approved,
      COUNT(*) FILTER (WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date >= DATE_TRUNC('month', ${IST_TODAY})::date)::int AS this_month
    FROM work GROUP BY category
  `, [person.employee_ids, person.user_ids]);
  const pick = (key, label) => ({ key, label, total: 0, approved: 0, this_month: 0, ...rows.find(r => r.category === key) });
  const categories = [pick('cards', 'Credit cards'), pick('loans', 'Loans'), pick('insurance', 'Insurance'), pick('other', 'Other')]
    .filter(c => c.key !== 'other' || c.total > 0)
    .map(({ category: _category, ...c }) => c);
  const sum = (field) => categories.reduce((n, c) => n + c[field], 0);
  return { total: sum('total'), approved: sum('approved'), this_month: sum('this_month'), categories };
};

module.exports = {
  PEOPLE_CTE, PRESENT_STATUSES, IST_TODAY, branchValue, branchCondition, searchWords, searchCondition, nameCondition, upper, text, findPerson, getOwnEmployeeIds,
  NOT_SET, listBranches, getOverview, listEmployees, getEmployee, getEmployeeAttendance, getEmployeeWork, branchLabels, maskTail
};
