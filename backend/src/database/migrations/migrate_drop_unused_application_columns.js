const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const { getClient } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * ONE-TIME migration (run by hand, after a database backup):
 *   node src/database/migrations/migrate_drop_unused_application_columns.js
 *
 * 1. HDFC bank dump date mapping fix:
 *      CREATION_DATE_TIME        → applications.submission_date  (was: created_at)
 *      Final DAP Submission Date → applications.final_dap        (was: submission_date)
 *    Every value in submission_date so far came from "Final DAP Submission Date", so it is
 *    moved to final_dap (same IST text format the upload writes) and submission_date is
 *    cleared for CREATION_DATE_TIME. A column comment marks this as done, so running the
 *    script again never moves real creation dates.
 *
 * 2. Drops 17 applications columns that no code reads or writes (their two indexes go with them).
 *    No CASCADE: if anything still depends on a column, the whole migration rolls back.
 *
 * Everything runs in one transaction.
 */
const UNUSED_COLUMNS = [
  'smart_emi_tenure_months',
  'smart_emi_reference_number',
  'smart_emi_offer_decline_reason',
  'smart_emi_incentive_eligible',
  'bank_smart_emi_tenure_months',
  'disbursed_smart_emi_tenure_months',
  'final_smart_emi_tenure_months',
  'loan_on_cc_tenure_months',
  'loan_on_cc_required_amount',
  'loan_on_cc_reference_number',
  'loan_on_cc_incentive_eligible',
  'loan_on_cc_disbursed_amount',
  'loan_on_cc_disbursed_tenure_months',
  'loan_on_cc_decline_reason',
  'loan_offer_tenure_months',
  'final_loan_tenure_months',
  'instant_jumbo_offer_status'
];

const DATE_MAPPING_MARKER = 'HDFC dump CREATION_DATE_TIME';

async function migrateDropUnusedApplicationColumns() {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // ── 1. Move Final DAP Submission Date values: submission_date → final_dap ──
    const { rows: [{ marker }] } = await client.query(
      `SELECT col_description('applications'::regclass, a.attnum) AS marker
       FROM pg_attribute a WHERE a.attrelid = 'applications'::regclass AND a.attname = 'submission_date'`
    );
    if (marker === DATE_MAPPING_MARKER) {
      logger.info('[MIGRATION] Dump date mapping already moved — skipped');
    } else {
      const { rowCount } = await client.query(`
        UPDATE applications
        SET final_dap = to_char(submission_date AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS"+05:30"'),
            submission_date = NULL
        WHERE submission_date IS NOT NULL`);
      await client.query(`COMMENT ON COLUMN applications.submission_date IS '${DATE_MAPPING_MARKER}'`);
      await client.query(`COMMENT ON COLUMN applications.final_dap IS 'HDFC dump Final DAP Submission Date'`);
      logger.info(`[MIGRATION] Moved ${rowCount} Final DAP Submission Date value(s) from submission_date to final_dap`);
    }

    // ── 2. Drop the unused columns ──
    await client.query(
      `ALTER TABLE applications ${UNUSED_COLUMNS.map(c => `DROP COLUMN IF EXISTS ${c}`).join(', ')}`
    );
    logger.info(`[MIGRATION] Dropped unused applications columns: ${UNUSED_COLUMNS.join(', ')}`);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error(`[MIGRATION] Drop unused application columns failed, nothing changed: ${err.message}`);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  migrateDropUnusedApplicationColumns().then(() => process.exit(0)).catch(() => process.exit(1));
}

module.exports = { migrateDropUnusedApplicationColumns, UNUSED_COLUMNS };
