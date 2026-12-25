/**
 * Staff (ADMIN / HR) employee-record provisioning.
 *
 * Admin-panel attendance, manual marking and the staff attendance gate all
 * resolve the logged-in user through the `employees` table. Staff accounts
 * created directly in `users` (role ADMIN/HR) historically had no matching
 * `employees` row, which hid them from Super Admin -> Employee Attendance and
 * let them bypass the daily attendance gate via the 404 onboarding bypass.
 *
 * `provisionStaffEmployeeRecord` is idempotent: it never duplicates an
 * existing employees row, and promotes stale ONBOARDING/PENDING staff rows
 * to ACTIVE/APPROVED for active ADMIN/HR users.
 */
const crypto = require('crypto');
const { query } = require('../config/database');
const logger = require('../config/logger');

const STAFF_ROLES = ['ADMIN', 'HR', 'SENIOR_HR'];
const PROMOTABLE_STATUSES = ['ONBOARDING', 'PENDING'];

const sanitize = (v, max = 100) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};

/**
 * Generate a unique staff employee code: ADM-0001 / HR-0001 ...
 * Uses a dedicated sequence so codes never collide with CAND##### / YOH-HR####.
 */
async function generateStaffEmployeeCode(role, exec) {
  const prefix = ['HR', 'SENIOR_HR'].includes(String(role).toUpperCase()) ? 'HR' : 'ADM';
  const run = exec || query;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const { rows } = await run(`SELECT nextval('staff_employee_code_seq') AS seq`);
      const code = `${prefix}-${String(rows[0].seq).padStart(4, '0')}`;
      const { rows: dup } = await run(
        `SELECT 1 FROM employees WHERE employee_id = $1 LIMIT 1`, [code]
      );
      if (!dup.length) return code;
    } catch (err) {
      // Sequence may not exist yet on very old DBs — fall back to random suffix.
      const code = `${prefix}-${String(Math.floor(1000 + Math.random() * 9000))}`;
      const { rows: dup } = await run(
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
 * @param {string} [params.role]        'ADMIN' | 'HR' | 'SENIOR_HR' (defaults to users.role lookup)
 * @param {string} [params.employeeCode] optional override for employees.employee_id
 * @param {string} [params.fullName]
 * @param {string} [params.email]
 * @param {string} [params.mobile]
 * @param {string} [params.designation]
 * @param {string} [params.department]
 * @param {string} [params.branchOffice]
 * @param {object} [params.client]      optional pg client for transactional use
 * @returns {Promise<{provisioned: boolean, promoted?: boolean, employeeId?: string, reason?: string}>}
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
       FROM users WHERE id = $1::uuid LIMIT 1`,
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

    // Existing employees row? Never duplicate — but promote stale
    // ONBOARDING/PENDING staff rows to ACTIVE so they appear in attendance.
    const { rows: existing } = await exec(
      `SELECT id, employee_id, employee_status, activation_status
       FROM employees WHERE user_id = $1::uuid LIMIT 1`,
      [userId]
    );
    if (existing.length) {
      const emp = existing[0];
      const needsPromotion = PROMOTABLE_STATUSES.includes(String(emp.employee_status || '').toUpperCase())
        || String(emp.activation_status || '').toUpperCase() === 'PENDING';
      if (needsPromotion) {
        const { rows: promoted } = await exec(
          `UPDATE employees
           SET employee_status = 'ACTIVE',
               activation_status = 'APPROVED',
               updated_at = NOW()
           WHERE id = $1::uuid
             AND (employee_status IN ('ONBOARDING', 'PENDING')
                  OR activation_status = 'PENDING')
           RETURNING id, employee_id`,
          [emp.id]
        );
        if (promoted.length) {
          logger.info(`[STAFF-PROVISION] Promoted employees record ${emp.employee_id} (${emp.employee_status}/${emp.activation_status} -> ACTIVE/APPROVED) for ${userRole} user ${userId}`);
          return { provisioned: false, promoted: true, employeeId: emp.employee_id };
        }
      }
      return { provisioned: false, reason: 'already_exists', employeeId: emp.employee_id };
    }

    const code = employeeCode
      || sanitize(u.employee_id, 20)
      || await generateStaffEmployeeCode(userRole, exec);
    if (!code) return { provisioned: false, reason: 'code_generation_failed' };

    const name = sanitize(fullName || u.full_name, 100) || (userRole === 'HR' ? 'HR Executive' : 'Admin User');
    const desig = sanitize(designation || u.designation, 100) || (userRole === 'SENIOR_HR' ? 'Senior HR Manager' : userRole === 'HR' ? 'HR Executive' : 'Admin');
    const dept = sanitize(department || u.department, 100) || (['HR', 'SENIOR_HR'].includes(userRole) ? 'Human Resources' : 'Operations');
    const branch = sanitize(branchOffice || u.branch_office, 100) || null;
    const joinDate = u.created_at || null;

    const userEmail = sanitize(email || u.email, 100);
    const userMobile = sanitize(mobile || u.mobile, 15);

    // employees.email_id / mobile_number are UNIQUE NOT NULL — use the user's
    // real values when free, otherwise deterministic unique placeholders
    // (derived from user_id hash in JS — no SQL-side type ambiguity).
    const uidHash = crypto.createHash('md5').update(String(userId)).digest('hex');
    const placeholderEmail = `staff-${uidHash.slice(0, 10)}@staff.local`;
    const placeholderMobile = `ADMOB${uidHash.slice(0, 9).toUpperCase()}`;

    const { rows: inserted } = await exec(
      `INSERT INTO employees (
        employee_id, user_id, full_name, mobile_number, whatsapp_number, email_id,
        designation, department, branch_office, joining_date, employment_type,
        offered_salary, employee_status, activation_status, created_at, updated_at
      )
      SELECT $1::varchar, $2::uuid, $3::varchar,
             CASE WHEN $4::varchar IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM employees e2 WHERE e2.mobile_number = $4::varchar)
                  THEN $4::varchar ELSE $10::varchar END,
             NULL,
             CASE WHEN $5::varchar IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM employees e2 WHERE e2.email_id = $5::varchar)
                  THEN $5::varchar ELSE $11::varchar END,
             $6::varchar, $7::varchar, $8::varchar,
             COALESCE($9::date, CURRENT_DATE),
             'Full-time', 0, 'ACTIVE', 'APPROVED', NOW(), NOW()
      WHERE NOT EXISTS (SELECT 1 FROM employees e3 WHERE e3.user_id = $2::uuid)
        AND NOT EXISTS (SELECT 1 FROM employees e4 WHERE e4.employee_id = $1::varchar)
      RETURNING id, employee_id`,
      [code, userId, name, userMobile, userEmail, desig, dept, branch, joinDate, placeholderMobile, placeholderEmail]
    );

    if (!inserted.length) {
      // Lost a race or hit a residual unique conflict — verify whether a row now exists.
      const { rows: recheck } = await exec(
        `SELECT employee_id, employee_status, activation_status FROM employees WHERE user_id = $1::uuid LIMIT 1`,
        [userId]
      );
      if (recheck.length) {
        const r = recheck[0];
        const needsPromotion = PROMOTABLE_STATUSES.includes(String(r.employee_status || '').toUpperCase())
          || String(r.activation_status || '').toUpperCase() === 'PENDING';
        if (needsPromotion) {
          await exec(
            `UPDATE employees SET employee_status = 'ACTIVE', activation_status = 'APPROVED', updated_at = NOW()
             WHERE id = (SELECT id FROM employees WHERE user_id = $1::uuid LIMIT 1)
               AND (employee_status IN ('ONBOARDING', 'PENDING') OR activation_status = 'PENDING')`,
            [userId]
          ).catch(() => {});
          return { provisioned: false, promoted: true, employeeId: r.employee_id };
        }
        return { provisioned: false, reason: 'already_exists', employeeId: r.employee_id };
      }
      return { provisioned: false, reason: 'insert_skipped' };
    }

    logger.info(`[STAFF-PROVISION] Created employees record ${inserted[0].employee_id} for ${userRole} user ${userId}`);
    return { provisioned: true, employeeId: inserted[0].employee_id };
  } catch (err) {
    logger.error(`[STAFF-PROVISION] Failed to provision employee record for user ${userId}: ${err.message}`);
    return { provisioned: false, reason: 'error', error: err.message };
  }
}

module.exports = { provisionStaffEmployeeRecord, STAFF_ROLES };
