const db = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Lets support_tickets hold Contact Us queries from people without a partner profile,
 * and records who raised each ticket so staff see only their own.
 * Idempotent - safe to run many times.
 * Run: node src/database/migrations/migrate_support_contact_tickets.js
 */
async function migrateSupportContactTickets() {
  await db.query(`
    ALTER TABLE support_tickets
    ALTER COLUMN partner_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS mobile VARCHAR(20),
    ADD COLUMN IF NOT EXISTS contact_email VARCHAR(255),
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL
  `);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_support_tickets_created_by ON support_tickets(created_by)`);
  // Older staff tickets only carry the sender's email. Contact Us queries are left out: anyone can type any email there.
  await db.query(`
    UPDATE support_tickets t SET created_by = u.id
    FROM users u
    WHERE t.created_by IS NULL AND t.partner_id IS NULL
      AND t.category <> 'General Contact Query'
      AND COALESCE(t.contact_email, '') <> '' AND LOWER(u.email) = LOWER(t.contact_email)
  `);
  logger.info('migrate_support_contact_tickets: done');
}

module.exports = { migrateSupportContactTickets };

if (require.main === module) {
  migrateSupportContactTickets()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
