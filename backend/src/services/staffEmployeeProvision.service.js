/**
 * Staff (ADMIN / HR) employee-record provisioning.
 *
 * Admin-panel attendance, manual marking and the staff attendance gate all
 * resolve the logged-in user through the `employees` table. Staff accounts
 * created directly in `users` (role ADMIN/HR) historically had no matching
 * `employees` row, which hid them from Super Admin -> Employee Attendance and
 * let them bypass the daily attendance gate via the 404 onboarding bypass.
 *
 * `provisionStaffEmployeeRecord` is idempotent: it never updates or
 * duplicates an existing employees row for the same user_id.
 */
const { query } = require('../config/database');
const logger = require('../config/logger');

const STAFF_ROLES = ['ADMIN', 'HR'];

const sanitize = (v, max = 100) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};

/**
 * Generate a unique staff employee code: ADM-0001 / HR-0001 ...
 * Uses a dedicated sequence so codes never collide with CAND##### / YOH-HR####.
 */
async function generateStaffEmployeeCode(role) {
  const prefix = String(role).toUpperCase() === 'HR' ? 'HR' : 'ADM';
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const { rows } = await query(`SELECT nextval('staff_employee_code_seq') AS seq`);
      const code = `${prefix}-${String(rows[0].seq).padStart(4, '0')}`;
      const { rows: dup } = await query(
        `SELECT 1 FROM employees WHERE employee_id = $1 LIMIT 1`, [code]
      );
      if (!dup.length) return code;
    } catch (err) {
      // Sequence may not exist yet on very old DBs — fall back to random suffix.
      const code = `${prefix}-${String(Math.floor(1000 + Math.random() * 9000))}`;
      const { rows: dup } = await query(
        `SELECT 1 FROM employees WHERE employee_id = $1 LIMIT 1`, [code]
      ).catch(() => ({ rows: [] }));
      if (!dup.length) return code;
    }
  }
  return null;
}

/**
 * Ensure an ACTIVE employees row exists for a staff user.
 *
 * @param {object} params
 * @param {string} params.userId        users.id (UUID)
 * @param {string} [params.role]        'ADMIN' | 'HR' (defaults to users.role lookup)
 * @param {string} [params.employeeCode] optional override for employees.employee_id
 * @param {string} [params.fullName]
 * @param {string} [params.email]
 * @param {string} [params.mobile]
 * @param {string} [params.designation]
 * @param {string} [params.department]
 * @param {string} [params.branchOffice]
 * @param {object} [params.client]      optional pg client for transactional use
 * @returns {Promise<{provisioned: boolean, employeeId?: string, reason?: string}>}
 */
async function provisionStaffEmployeeRecord(params) {
  const {
    userId,
    role,
    employeeCode,
    fullName,
    email,
    mobile,
    designation,
    department,
    branchOffice,
    client,
  } = params || {};

  if (!userId) return { provisioned: false, reason: 'missing_user_id' };

  const exec = client ? (sql, vals) => client.query(sql, vals) : query;

  try {
    // Load authoritative user row (role/status/contact fallback source).
    const { rows: [u] } = await exec(
      `SELECT id, role::text AS role, full_name, email, mobile, designation, department,
              branch_office, employee_id, status::text AS status, is_active, created_at::date AS created_at
       FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    if (!u) return { provisioned: false, reason: 'user_not_found' };

    const userRole = String(role || u.role || '').toUpperCase();
    if (!STAFF_ROLES.includes(userRole)) {
      return { provisioned: false, reason: 'not_staff_role' };
    }
    if (u.is_active === false) {
      return { provisioned: false, reason: 'user_inactive' };
    }

    // Already provisioned? Never duplicate or touch existing rows.
    const { rows: existing } = await exec(
      `SELECT id, employee_id FROM employees WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    if (existing.length) {
      return { provisioned: false, reason: 'already_exists', employeeId: existing[0].employee_id };
    }

    const code = employeeCode
      || sanitize(u.employee_id, 20)
      || await generateStaffEmployeeCode(userRole);
    if (!code) return { provisioned: false, reason: 'code_generation_failed' };

    const name = sanitize(fullName || u.full_name, 100) || (userRole === 'HR' ? 'HR Executive' : 'Admin User');
    const desig = sanitize(designation || u.designation, 100) || (userRole === 'HR' ? 'HR Executive' : 'Admin');
    const dept = sanitize(department || u.department, 100) || (userRole === 'HR' ? 'Human Resources' : 'Operations');
    const branch = sanitize(branchOffice || u.branch_office, 100) || null;
    const joinDate = u.created_at || null;

    const userEmail = sanitize(email || u.email, 100);
    const userMobile = sanitize(mobile || u.mobile, 15);

    // employees.email_id / mobile_number are UNIQUE NOT NULL — use the user's
    // real values when free, otherwise deterministic unique placeholders so
    // staff without contact details can still be provisioned safely.
    const emailExpr = userEmail
      ? `CASE WHEN EXISTS (SELECT 1 FROM employees e2 WHERE e2.email_id = $5)
              THEN 'staff-' || substr(md5($2::text), 1, 10) || '@staff.local'
              ELSE $5 END`
      : `'staff-' || substr(md5($2::text), 1, 10) || '@staff.local'`;
    const mobileExpr = userMobile
      ? `CASE WHEN EXISTS (SELECT 1 FROM employees e2 WHERE e2.mobile_number = $6)
              THEN 'ADMOB' || upper(substr(md5($2::text), 1, 9))
              ELSE $6 END`
      : `'ADMOB' || upper(substr(md5($2::text), 1, 9))`;

    const insertSql = `
      INSERT INTO employees (
        employee_id, user_id, full_name, mobile_number, whatsapp_number, email_id,
        designation, department, branch_office, joining_date, employment_type,
        offered_salary, employee_status, activation_status, created_at, updated_at
      )
      SELECT $1, $2, $3,
             ${mobileExpr},
             NULL,
             ${emailExpr},
             $7, $8, $9,
             COALESCE($10::date, CURRENT_DATE),
             'Full-time', 0, 'ACTIVE', 'APPROVED', NOW(), NOW()
      WHERE NOT EXISTS (SELECT 1 FROM employees e3 WHERE e3.user_id = $2)
        AND NOT EXISTS (SELECT 1 FROM employees e4 WHERE e4.employee_id = $1)
      RETURNING id, employee_id
    `;

    const { rows: inserted } = await exec(insertSql, [
      code, userId, name, null, userEmail, userMobile, desig, dept, branch, joinDate,
    ]);

    if (!inserted.length) {
      // Lost a race or hit a residual unique conflict — verify whether a row now exists.
      const { rows: recheck } = await exec(
        `SELECT employee_id FROM employees WHERE user_id = $1 LIMIT 1`, [userId]
      );
      return recheck.length
        ? { provisioned: false, reason: 'already_exists', employeeId: recheck[0].employee_id }
        : { provisioned: false, reason: 'insert_skipped' };
    }

    logger.info(`[STAFF-PROVISION] Created employees record ${inserted[0].employee_id} for ${userRole} user ${userId}`);
    return { provisioned: true, employeeId: inserted[0].employee_id };
  } catch (err) {
    logger.error(`[STAFF-PROVISION] Failed to provision employee record for user ${userId}: ${err.message}`);
    return { provisioned: false, reason: 'error', error: err.message };
  }
}

module.exports = { provisionStaffEmployeeRecord, STAFF_ROLES };
