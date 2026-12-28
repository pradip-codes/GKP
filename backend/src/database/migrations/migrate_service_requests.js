const db = require('../../config/database');
const logger = require('../../config/logger');

/** Travel bookings and payments completed by our team. Idempotent - safe to run many times.
 * Not "service_requests": that is the older table of the CMS module, with other columns. */
async function migrateServiceRequests() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS partner_service_requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      request_no VARCHAR(30) NOT NULL UNIQUE,
      partner_id UUID NOT NULL REFERENCES partner_profiles(id),
      user_id UUID NOT NULL,
      service VARCHAR(20) NOT NULL,
      category VARCHAR(20) NOT NULL,
      details JSONB NOT NULL,
      amount NUMERIC(15,2) CHECK (amount > 0),
      status VARCHAR(20) NOT NULL CHECK (status IN ('REQUESTED', 'QUOTED', 'PAID', 'COMPLETED', 'CANCELLED', 'REFUNDED')),
      staff_note VARCHAR(500),
      reference VARCHAR(100),
      handled_by UUID,
      debit_ledger_id UUID,
      refund_ledger_id UUID,
      idempotency_key VARCHAR(64) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (partner_id, idempotency_key)
    )
  `);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_partner_service_requests_partner ON partner_service_requests(partner_id, created_at DESC)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_partner_service_requests_status ON partner_service_requests(status, created_at)`);
  logger.info('migrate_service_requests: done');
}

module.exports = { migrateServiceRequests };

if (require.main === module) {
  migrateServiceRequests().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}
