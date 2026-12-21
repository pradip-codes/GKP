const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
const { query } = require('../../config/database');
const logger = require('../../config/logger');

async function migrateSmartEmiAndLoccSchema() {
  logger.info('[Migration] Adding Smart EMI and Loan on Credit Card columns to applications table...');
  try {
    // 1. Smart EMI fields on applications table
    // (The unused *_tenure_months / reference / decline-reason / incentive columns were
    //  dropped by migrate_drop_unused_application_columns.js — do not add them back.)
    await query(`
      ALTER TABLE applications
      ADD COLUMN IF NOT EXISTS smart_emi_amount DECIMAL(15,2),
      ADD COLUMN IF NOT EXISTS bank_smart_emi_offer DECIMAL(15,2),
      ADD COLUMN IF NOT EXISTS disbursed_smart_emi DECIMAL(15,2),
      ADD COLUMN IF NOT EXISTS smart_emi_offer_status VARCHAR(20),
      ADD COLUMN IF NOT EXISTS final_smart_emi_disbursed DECIMAL(15,2);
    `);

    // 2. Loan on Credit Card (LOCC) fields on applications table
    await query(`
      ALTER TABLE applications
      ADD COLUMN IF NOT EXISTS customer_loan_offer DECIMAL(15,2),
      ADD COLUMN IF NOT EXISTS final_loan_disbursed DECIMAL(15,2);
    `);

    logger.info('[Migration] Smart EMI & LOCC database migration completed successfully.');
  } catch (err) {
    logger.error('[Migration] Smart EMI & LOCC database migration error:', err);
  }
}

if (require.main === module) {
  migrateSmartEmiAndLoccSchema().then(() => process.exit(0)).catch(() => process.exit(1));
}

module.exports = { migrateSmartEmiAndLoccSchema };
