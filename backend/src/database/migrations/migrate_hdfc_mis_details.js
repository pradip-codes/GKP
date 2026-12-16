const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Idempotent boot migration for the HDFC Bank MIS bulk-upload feature.
 * Adds structured MIS storage on applications so partial uploads never
 * destroy existing data:
 *  - hdfc_mis_details JSONB  -> merged per-row MIS payload
 *  - decline_category TEXT   -> HDFC declineCategory column
 *  - decline_description TEXT-> spare column for future decline detail
 */
async function migrateHdfcMisDetails() {
  await query(`
    ALTER TABLE applications
      ADD COLUMN IF NOT EXISTS hdfc_mis_details JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS decline_category VARCHAR(255),
      ADD COLUMN IF NOT EXISTS decline_description TEXT
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_applications_hdfc_mis
      ON applications USING gin (hdfc_mis_details)
  `).catch(() => {});
  logger.info('[MIGRATION] HDFC MIS details columns ensured on applications');
}

module.exports = migrateHdfcMisDetails;
