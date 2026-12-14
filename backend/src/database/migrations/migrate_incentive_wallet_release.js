const db = require('../../config/database');
const logger = require('../../config/logger');

// All or nothing: the indexes that mention the fixed list are dropped, the column is
// converted, and the same indexes are created again.
async function convertTransactionTypeToText() {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const { rows: indexes } = await client.query(`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = current_schema() AND tablename = 'wallet_ledger' AND indexdef LIKE '%::ledger_transaction_type%'
    `);
    for (const index of indexes) await client.query(`DROP INDEX "${index.indexname}"`);
    await client.query(`ALTER TABLE wallet_ledger ALTER COLUMN transaction_type TYPE VARCHAR(100) USING transaction_type::text`);
    for (const index of indexes) await client.query(index.indexdef.replaceAll('::ledger_transaction_type', '::text'));
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Employee incentives are credited to the employee's wallet on release.
 * Idempotent - safe to run many times.
 * Run: node src/database/migrations/migrate_incentive_wallet_release.js
 */
async function migrateIncentiveWalletRelease() {
  // wallet_ledger_id marks an incentive as paid through the wallet, so payroll skips it
  await db.query(`
    ALTER TABLE employee_incentive_transactions
    ADD COLUMN IF NOT EXISTS wallet_ledger_id UUID,
    ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ
  `);
  await db.query(`ALTER TABLE wallet_withdrawals ADD COLUMN IF NOT EXISTS payout_started_at TIMESTAMPTZ`);
  // Saving a bank account writes these
  await db.query(`
    ALTER TABLE partner_bank_details
    ADD COLUMN IF NOT EXISTS razorpay_contact_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS razorpay_fund_account_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS validation_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS verification_status VARCHAR(50) DEFAULT 'UNVERIFIED'
  `);
  await db.query(`ALTER TABLE partner_profiles ADD COLUMN IF NOT EXISTS razorpay_contact_id VARCHAR(100)`);
  // Commission and incentive lines name their product and bank
  await db.query(`
    ALTER TABLE wallet_ledger
    ADD COLUMN IF NOT EXISTS product_id UUID,
    ADD COLUMN IF NOT EXISTS bank_id UUID
  `);
  // Older databases keep transaction_type as a fixed list, which the release and payout queries
  // cannot write to. migrate.js tries the same change, but
  // it fails there because indexes still refer to the fixed list.
  const { rows: [column] } = await db.query(`
    SELECT udt_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'wallet_ledger' AND column_name = 'transaction_type'
  `);
  if (column?.udt_name === 'ledger_transaction_type') {
    await convertTransactionTypeToText();
  }
  // The database itself refuses a second credit for the same incentive
  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_wallet_ledger_incentive_release
    ON wallet_ledger(reference_number) WHERE transaction_type = 'INCENTIVE_RELEASE'
  `);
  // Release and bank confirmation both need these. They were only created by
  // migrate_financial_tables.js, which no startup step runs.
  await db.query(`
    CREATE TABLE IF NOT EXISTS commission_decisions (
      commission_ledger_id UUID PRIMARY KEY REFERENCES wallet_ledger(id) ON DELETE RESTRICT,
      decision VARCHAR(30) NOT NULL CHECK (decision IN ('RELEASED', 'REJECTED')),
      decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
      decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      remarks TEXT
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS razorpay_webhook_events (
      event_id VARCHAR(100) PRIMARY KEY,
      event_type VARCHAR(100) NOT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'RECEIVED',
      error_message TEXT,
      received_at TIMESTAMPTZ DEFAULT NOW(),
      processed_at TIMESTAMPTZ
    )
  `);
  logger.info('migrate_incentive_wallet_release: done');
}

module.exports = { migrateIncentiveWalletRelease };

if (require.main === module) {
  migrateIncentiveWalletRelease()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
