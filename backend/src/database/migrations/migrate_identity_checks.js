const db = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Results of the PAN, bank, GST and Aadhaar checks. Rows are found by a keyed hash, so no document number is stored here.
 * Idempotent. Run: node src/database/migrations/migrate_identity_checks.js
 */
async function migrateIdentityChecks() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS identity_checks (
      kind VARCHAR(10) NOT NULL CHECK (kind IN ('pan', 'bank', 'gst', 'aadhaar')),
      number_hash CHAR(64) NOT NULL,
      verified BOOLEAN NOT NULL,
      registered_name VARCHAR(200),
      message VARCHAR(300),
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (kind, number_hash)
    )
  `);
  logger.info('migrate_identity_checks: done');
}

module.exports = { migrateIdentityChecks };

if (require.main === module) {
  migrateIdentityChecks()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
