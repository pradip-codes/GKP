const db = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Recharge orders sent to RechargKit. Idempotent - safe to run many times.
 * Run: node src/database/migrations/migrate_recharge_transactions.js
 */
async function migrateRechargeTransactions() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS recharge_transactions (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      partner_id UUID NOT NULL REFERENCES partner_profiles(id),
      user_id UUID,
      service VARCHAR(20) NOT NULL,
      operator_code INTEGER NOT NULL,
      operator_name VARCHAR(100) NOT NULL,
      circle_code INTEGER,
      circle_name VARCHAR(100),
      customer_number VARCHAR(30) NOT NULL,
      customer_email VARCHAR(150),
      plan_id VARCHAR(50),
      amount NUMERIC(15,2) NOT NULL CHECK (amount > 0),
      status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SUCCESS', 'FAILED')),
      request_id VARCHAR(50) NOT NULL UNIQUE,
      idempotency_key VARCHAR(64) NOT NULL,
      provider_order_id VARCHAR(100),
      operator_ref VARCHAR(100),
      provider_commission NUMERIC(15,2) NOT NULL DEFAULT 0,
      message VARCHAR(500),
      debit_ledger_id UUID,
      refund_ledger_id UUID,
      resolved_by UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (partner_id, idempotency_key)
    )
  `);
  await db.query(`ALTER TABLE recharge_transactions ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_recharge_txn_partner ON recharge_transactions(partner_id, created_at DESC)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_recharge_txn_pending ON recharge_transactions(created_at) WHERE status = 'PENDING'`);
  logger.info('migrate_recharge_transactions: done');
}

module.exports = { migrateRechargeTransactions };

if (require.main === module) {
  migrateRechargeTransactions()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
