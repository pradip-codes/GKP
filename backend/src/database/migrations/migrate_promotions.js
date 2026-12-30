const db = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Promotion requests and direct promotions. Idempotent - safe to run on every boot.
 *  - profile_ids: every employee profile of the person, so payroll finds the promotion from any of them
 *  - old_hierarchy: level and supervisors before the promotion, for incentives of the months before it
 *  - the partial unique index allows one PENDING request per employee, also when two are sent at the same moment
 */
async function migratePromotions() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS employee_promotions (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      requested_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      requester_role VARCHAR(20) NOT NULL CHECK (requester_role IN ('EMPLOYEE', 'SENIOR_MANAGER', 'HR', 'SENIOR_HR', 'SUPER_ADMIN')),
      old_designation VARCHAR(100),
      new_designation VARCHAR(100) NOT NULL,
      old_salary NUMERIC(12,2),
      new_salary NUMERIC(12,2),
      hike_amount NUMERIC(12,2),
      hike_percentage NUMERIC(12,2),
      old_manager_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      new_manager_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      effective_date DATE NOT NULL,
      justification TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
      reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TIMESTAMPTZ,
      review_remark TEXT,
      email_sent_at TIMESTAMPTZ,
      profile_ids UUID[] NOT NULL DEFAULT '{}',
      old_hierarchy JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS ux_employee_promotions_pending ON employee_promotions(employee_id) WHERE status = 'PENDING'`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_employee_promotions_employee ON employee_promotions(employee_id)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_employee_promotions_status ON employee_promotions(status, created_at DESC)`);
  logger.info('migrate_promotions: done');
}

module.exports = { migratePromotions };

if (require.main === module) {
  migratePromotions().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}
