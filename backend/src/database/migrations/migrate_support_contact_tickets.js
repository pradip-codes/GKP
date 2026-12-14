const db = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Lets support_tickets hold Contact Us queries from people without a partner profile.
 * Idempotent - safe to run many times.
 * Run: node src/database/migrations/migrate_support_contact_tickets.js
 */
async function migrateSupportContactTickets() {
  await db.query(`
    ALTER TABLE support_tickets
    ALTER COLUMN partner_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS mobile VARCHAR(20),
    ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255)
  `);
  logger.info('migrate_support_contact_tickets: done');
}

module.exports = { migrateSupportContactTickets };

if (require.main === module) {
  migrateSupportContactTickets()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
