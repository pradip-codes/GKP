const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * migrate_employee_task_commitments.js
 * ─────────────────────────────────────────────────────────────────────────
 * Idempotent boot migration for the Team Hierarchy with Tasks feature:
 *  - employee_task_commitments : morning daily targets (bank/process/count)
 *  - employee_task_progress    : cumulative progress per checkpoint
 *  - employee_hierarchy senior_manager_id / branch_head_id columns used by
 *    the /employee/team reporting views and /hr/employees listing.
 *
 * Safe to run on every boot — every statement is IF NOT EXISTS.
 */
const migrateEmployeeTaskCommitments = async () => {
  try {
    await query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);

    await query(`
      CREATE TABLE IF NOT EXISTS employee_task_commitments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        task_date DATE NOT NULL,
        designation VARCHAR(100),
        bank_name VARCHAR(150),
        task_category VARCHAR(100) NOT NULL,
        task_description TEXT,
        committed_count NUMERIC(12,2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS employee_task_progress (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        commitment_id UUID NOT NULL REFERENCES employee_task_commitments(id) ON DELETE CASCADE,
        employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        task_date DATE NOT NULL,
        checkpoint VARCHAR(20) NOT NULL,
        completed_count NUMERIC(12,2) NOT NULL DEFAULT 0,
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (commitment_id, checkpoint)
      )
    `);

    await query(`CREATE INDEX IF NOT EXISTS idx_task_commitments_employee_date
      ON employee_task_commitments(employee_id, task_date)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_task_progress_employee_date
      ON employee_task_progress(employee_id, task_date)`);

    // Department-wise commitment fields (Sales / Backend / MIS / IT / HR /
    // Accounts / Trainer / Other). Additive only — existing rows keep working
    // with department NULL and empty JSON payloads.
    await query(`
      ALTER TABLE employee_task_commitments
        ADD COLUMN IF NOT EXISTS department VARCHAR(100),
        ADD COLUMN IF NOT EXISTS commitment_data JSONB NOT NULL DEFAULT '{}'::jsonb
    `);
    await query(`
      ALTER TABLE employee_task_progress
        ADD COLUMN IF NOT EXISTS progress_data JSONB NOT NULL DEFAULT '{}'::jsonb
    `);

    // saveTaskProgress upserts with ON CONFLICT (commitment_id, checkpoint).
    // Guarantee a matching unique index exists even if the original table
    // constraint was ever dropped. Isolated so a failure never blocks boot.
    try {
      await query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_task_progress_commitment_checkpoint
        ON employee_task_progress(commitment_id, checkpoint)`);
    } catch (idxErr) {
      logger.warn(`[MIGRATION] Task progress unique index note: ${idxErr.message}`);
    }

    // Reporting-hierarchy columns consumed by /employee/team and /hr/employees
    await query(`
      ALTER TABLE employee_hierarchy
        ADD COLUMN IF NOT EXISTS senior_manager_id UUID REFERENCES employees(id),
        ADD COLUMN IF NOT EXISTS branch_head_id UUID REFERENCES employees(id)
    `);

    logger.info('[MIGRATION] Employee task commitments & hierarchy columns ensured.');
  } catch (err) {
    logger.warn(`[MIGRATION] Employee task commitments note: ${err.message}`);
  }
};

module.exports = migrateEmployeeTaskCommitments;
module.exports.migrateEmployeeTaskCommitments = migrateEmployeeTaskCommitments;
