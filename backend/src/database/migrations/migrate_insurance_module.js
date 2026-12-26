const db = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Insurance module: policy configuration on products, policy and family details on
 * insurance_applications, and the bank-independent insurance access flag on users.
 * Idempotent - safe to run many times. Must run before the insurance code is used.
 * Run: node src/database/migrations/migrate_insurance_module.js
 */
async function migrateInsuranceModule() {
  // Operators / sales executives: insurance policies belong to no bank, so access is a flag, not a bank assignment
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS has_insurance BOOLEAN DEFAULT FALSE`);
  // Types that access covers, e.g. ["health-insurance"]; NULL = every type
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS insurance_types JSONB`);

  await db.query(`
    ALTER TABLE products
    ADD COLUMN IF NOT EXISTS insurance_provider VARCHAR(200),
    ADD COLUMN IF NOT EXISTS policy_type JSONB,
    ADD COLUMN IF NOT EXISTS policy_tenure JSONB,
    ADD COLUMN IF NOT EXISTS sum_insured_options JSONB,
    ADD COLUMN IF NOT EXISTS premium_amount NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS benefits_list JSONB,
    ADD COLUMN IF NOT EXISTS fees_structure JSONB,
    ADD COLUMN IF NOT EXISTS brochure_key VARCHAR(500),
    ADD COLUMN IF NOT EXISTS brochure_name VARCHAR(255)
  `);
  // Insurance products and their applications have no bank
  await db.query(`ALTER TABLE products ALTER COLUMN bank_id DROP NOT NULL`);
  await db.query(`ALTER TABLE applications ALTER COLUMN bank_id DROP NOT NULL`);

  await db.query(`
    ALTER TABLE insurance_applications
    ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES applications(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS submitted_by UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS policy_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS policy_start_date DATE,
    ADD COLUMN IF NOT EXISTS policy_end_date DATE,
    ADD COLUMN IF NOT EXISTS policy_tenure VARCHAR(100),
    ADD COLUMN IF NOT EXISTS pan_number VARCHAR(20),
    ADD COLUMN IF NOT EXISTS gender VARCHAR(20),
    ADD COLUMN IF NOT EXISTS marital_status VARCHAR(30),
    ADD COLUMN IF NOT EXISTS family_members JSONB,
    ADD COLUMN IF NOT EXISTS health_customer_details JSONB,
    ADD COLUMN IF NOT EXISTS life_customer_details JSONB,
    ADD COLUMN IF NOT EXISTS term_customer_details JSONB,
    ADD COLUMN IF NOT EXISTS general_customer_details JSONB,
    ADD COLUMN IF NOT EXISTS motor_customer_details JSONB
  `);
  // One insurance record per application; the save queries rely on this index
  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_insurance_applications_application_id
    ON insurance_applications(application_id) WHERE application_id IS NOT NULL
  `);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_insurance_applications_submitted_by ON insurance_applications(submitted_by)`);
  logger.info('migrate_insurance_module: done');
}

module.exports = { migrateInsuranceModule };

if (require.main === module) {
  migrateInsuranceModule()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
