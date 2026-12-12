/**
 * Backfill: ensure every active ADMIN / HR user has an ACTIVE employees row.
 *
 * Idempotent — safe to run on every startup. Never updates or duplicates
 * existing employees records; only inserts missing ones via
 * provisionStaffEmployeeRecord (which itself guards on user_id).
 */
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { provisionStaffEmployeeRecord } = require('../../services/staffEmployeeProvision.service');

const migrateAdminHrEmployeeRecords = async () => {
  try {
    // Ensure the sequence used for ADM-#### / HR-#### codes exists.
    await query(`CREATE SEQUENCE IF NOT EXISTS staff_employee_code_seq START 1`);
    // employees.branch_office is expected by staff attendance/letter flows.
    await query(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS branch_office VARCHAR(100)`);

    const { rows: staffUsers } = await query(
      `SELECT id FROM users
       WHERE UPPER(role::text) IN ('ADMIN', 'HR')
         AND is_active IS DISTINCT FROM false
         AND status::text <> 'blocked'`
    );

    let provisioned = 0;
    let skipped = 0;
    for (const u of staffUsers) {
      const result = await provisionStaffEmployeeRecord({ userId: u.id });
      if (result.provisioned) provisioned += 1;
      else skipped += 1;
    }

    logger.info(`[STAFF-BACKFILL] Admin/HR employee records: ${provisioned} provisioned, ${skipped} already present/skipped (${staffUsers.length} staff users scanned)`);
  } catch (err) {
    logger.error(`[STAFF-BACKFILL] Migration error: ${err.message}`);
  }
};

module.exports = { migrateAdminHrEmployeeRecords };
