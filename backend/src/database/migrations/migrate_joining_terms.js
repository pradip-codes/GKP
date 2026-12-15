const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Idempotent boot migration for Onboarding Joining Terms & Conditions.
 * Runs unconditionally on startup (independent of AUTO_MIGRATE) so the
 * verification-status endpoint never references missing columns.
 */
const migrateJoiningTerms = async () => {
  try {
    await query(`
      ALTER TABLE employee_onboarding_checklist
        ADD COLUMN IF NOT EXISTS joining_terms_accepted BOOLEAN DEFAULT false,
        ADD COLUMN IF NOT EXISTS joining_terms_accepted_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS joining_terms_version VARCHAR(20),
        ADD COLUMN IF NOT EXISTS joining_terms_branch VARCHAR(30),
        ADD COLUMN IF NOT EXISTS joining_terms_checked_items JSONB DEFAULT '[]'::jsonb
    `);

    await query(`ALTER TABLE employee_kyc ADD COLUMN IF NOT EXISTS video_status VARCHAR(20) DEFAULT 'PENDING'`);
    await query(`ALTER TABLE employee_kyc ADD COLUMN IF NOT EXISTS video_verified BOOLEAN DEFAULT false`);
    await query(`ALTER TABLE employee_kyc ADD COLUMN IF NOT EXISTS video_rejection_reason TEXT`);
    await query(`ALTER TABLE employee_kyc ADD COLUMN IF NOT EXISTS bank_name VARCHAR(100)`);
    await query(`ALTER TABLE employee_kyc ADD COLUMN IF NOT EXISTS branch_name VARCHAR(100)`);

    logger.info('[MIGRATION] Joining terms & employee_kyc columns verified.');
  } catch (err) {
    logger.warn(`[MIGRATION] joining terms columns note: ${err.message}`);
  }
};

module.exports = migrateJoiningTerms;
