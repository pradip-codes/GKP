const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Idempotent boot migration for PayU payments.
 * One row per PayU transaction (txnid). The status is only moved to SUCCESS
 * after the reverse hash AND PayU's verify_payment API confirm it.
 */
async function migratePayuTransactions() {
  await query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`).catch(() => {});
  await query(`
    CREATE TABLE IF NOT EXISTS payu_transactions (
      id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      txnid          VARCHAR(40) NOT NULL UNIQUE,
      user_id        UUID,
      partner_id     UUID,
      purpose        VARCHAR(40) NOT NULL DEFAULT 'WALLET_TOPUP',
      amount         NUMERIC(12,2) NOT NULL,
      productinfo    VARCHAR(100) NOT NULL,
      firstname      VARCHAR(60),
      email          VARCHAR(150),
      phone          VARCHAR(20),
      status         VARCHAR(20) NOT NULL DEFAULT 'INITIATED',
      mihpayid       VARCHAR(60),
      payment_mode   VARCHAR(40),
      bank_ref_num   VARCHAR(100),
      error_message  TEXT,
      credited       BOOLEAN NOT NULL DEFAULT FALSE,
      credited_at    TIMESTAMPTZ,
      last_source    VARCHAR(20),
      raw_response   JSONB,
      created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await query(`CREATE INDEX IF NOT EXISTS idx_payu_txn_user ON payu_transactions (user_id, created_at DESC)`).catch(() => {});
  await query(`CREATE INDEX IF NOT EXISTS idx_payu_txn_status ON payu_transactions (status, created_at)`).catch(() => {});
  logger.info('[MIGRATION] payu_transactions ensured');
}

module.exports = migratePayuTransactions;
