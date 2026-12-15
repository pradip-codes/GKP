const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * migrate_sub_admin_role.js
 * ─────────────────────────────────────────────────────────────────────────
 * Idempotent boot migration: ensures the `user_role` enum contains
 * 'SUB_ADMIN' so Sub Admin accounts can be created and authenticated.
 *
 * Safe to run on every boot:
 *  - Skips when the enum value already exists.
 *  - Skips silently when `users.role` is not backed by the `user_role`
 *    enum (e.g. VARCHAR schema), where no enum change is needed.
 *  - Never runs inside a transaction (Postgres forbids ALTER TYPE ...
 *    ADD VALUE inside one); each statement is autocommitted.
 */
const migrateSubAdminRole = async () => {
  try {
    // Does users.role use the user_role enum?
    const { rows: [col] } = await query(`
      SELECT data_type, udt_name
      FROM information_schema.columns
      WHERE table_name = 'users' AND column_name = 'role'
      LIMIT 1
    `);

    if (!col) {
      logger.warn('[MIGRATION] users.role column not found — skipping SUB_ADMIN enum migration.');
      return;
    }

    const usesEnum = col.udt_name === 'user_role';
    if (!usesEnum) {
      logger.info(`[MIGRATION] users.role is ${col.data_type} (${col.udt_name}) — no enum update needed for SUB_ADMIN.`);
      return;
    }

    const { rows } = await query(`
      SELECT 1 FROM pg_type t
      JOIN pg_enum e ON t.oid = e.enumtypid
      WHERE t.typname = 'user_role' AND e.enumlabel = 'SUB_ADMIN'
    `);

    if (rows.length === 0) {
      await query(`ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'SUB_ADMIN'`);
      logger.info('[MIGRATION] Added SUB_ADMIN to user_role enum.');
    } else {
      logger.info('[MIGRATION] SUB_ADMIN already present in user_role enum.');
    }
  } catch (err) {
    // Non-fatal: log and continue boot. If the enum truly cannot be altered,
    // SUB_ADMIN creation will surface a clear DB error at write time.
    logger.warn(`[MIGRATION] SUB_ADMIN role enum note: ${err.message}`);
  }
};

module.exports = migrateSubAdminRole;
module.exports.migrateSubAdminRole = migrateSubAdminRole;
