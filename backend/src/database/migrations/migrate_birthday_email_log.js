const db = require('../../config/database');
const logger = require('../../config/logger');

/**
 * One row per employee and year: the birthday email was sent (or is being sent now).
 * The unique pair stops a second email after a restart or from another server. Idempotent - safe to run on every boot.
 */
async function migrateBirthdayEmailLog() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS employee_birthday_email_notifications (
      id BIGSERIAL PRIMARY KEY,
      employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      birthday_year INTEGER NOT NULL,
      sent_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (employee_id, birthday_year)
    )
  `);
  logger.info('migrate_birthday_email_log: done');
}

module.exports = { migrateBirthdayEmailLog };

if (require.main === module) {
  migrateBirthdayEmailLog().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}
