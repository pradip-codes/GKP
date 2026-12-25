const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * migrate_senior_hr_role.js
 * Idempotent boot migration: ensures the `user_role` enum contains 'SENIOR_HR', so Super Admin
 * can create Senior HR accounts. Same rules as migrate_sub_admin_role.js: skipped when the value
 * exists or users.role is not an enum, and never run inside a transaction.
 */
const migrateSeniorHrRole = async () => {
  try {
    const { rows: [col] } = await query(`
      SELECT data_type, udt_name
      FROM information_schema.columns
      WHERE table_name = 'users' AND column_name = 'role'
      LIMIT 1
    `);

    if (!col) {
      logger.warn('[MIGRATION] users.role column not found — skipping SENIOR_HR enum migration.');
      return;
    }
    if (col.udt_name !== 'user_role') {
      logger.info(`[MIGRATION] users.role is ${col.data_type} (${col.udt_name}) — no enum update needed for SENIOR_HR.`);
      return;
    }

    const { rows } = await query(`
      SELECT 1 FROM pg_type t
      JOIN pg_enum e ON t.oid = e.enumtypid
      WHERE t.typname = 'user_role' AND e.enumlabel = 'SENIOR_HR'
    `);

    if (rows.length === 0) {
      await query(`ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'SENIOR_HR'`);
      logger.info('[MIGRATION] Added SENIOR_HR to user_role enum.');
    }
  } catch (err) {
    // Non-fatal: without the value, creating a Senior HR account returns a clear DB error.
    logger.warn(`[MIGRATION] SENIOR_HR role enum note: ${err.message}`);
  }
};

module.exports = migrateSeniorHrRole;
module.exports.migrateSeniorHrRole = migrateSeniorHrRole;
