const db = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Leave applications and the log of their decisions. Idempotent - safe to run on every boot.
 *  - profile_ids: every employee profile of the person, so a leave is found from any of them
 *  - approval_chain: employee ids of the reporting line when the leave was sent, current_approver_id: whose turn it is
 *  - day_breakdown: [{ date, type: FULL_DAY | FIRST_HALF | SECOND_HALF, days: 1 | 0.5 }], working days only. NULL on older rows: worked out when read
 *  - attendance_result: which days were written to attendance on approval, and which were left alone
 * A table that was created by hand from the first version gets the missing columns.
 */
async function migrateLeaveApplications() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS employee_leave_applications (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      reason VARCHAR(100) NOT NULL,
      description TEXT NOT NULL,
      half_day_count NUMERIC(4,1) NOT NULL DEFAULT 0,
      full_day_count INTEGER NOT NULL DEFAULT 0,
      half_day_session VARCHAR(20),
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      medical_report BYTEA,
      medical_report_name TEXT,
      medical_report_mimetype VARCHAR(100),
      approval_chain JSONB NOT NULL DEFAULT '[]',
      approval_step INTEGER NOT NULL DEFAULT 0,
      current_approver_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      status VARCHAR(30) NOT NULL DEFAULT 'PENDING_SUPER_ADMIN',
      rejection_remark TEXT,
      deleted_by_employee BOOLEAN NOT NULL DEFAULT false,
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    ALTER TABLE employee_leave_applications
      ADD COLUMN IF NOT EXISTS leave_type VARCHAR(10),
      ADD COLUMN IF NOT EXISTS total_days NUMERIC(5,1),
      ADD COLUMN IF NOT EXISTS profile_ids UUID[] NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS attendance_result JSONB,
      ADD COLUMN IF NOT EXISTS day_breakdown JSONB,
      ADD COLUMN IF NOT EXISTS deleted_by_employee BOOLEAN NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ
  `);
  // Rows from before these columns
  await db.query(`
    UPDATE employee_leave_applications SET
      leave_type = CASE WHEN half_day_count > 0 AND full_day_count = 0 AND start_date = end_date THEN 'HALF_DAY' ELSE 'FULL_DAY' END,
      total_days = COALESCE(total_days, full_day_count + half_day_count * 0.5)
    WHERE leave_type IS NULL
  `);
  await db.query(`ALTER TABLE employee_leave_applications ALTER COLUMN leave_type SET NOT NULL`);
  // The first version of this rule knew no mixed days and no withdrawn applications
  await db.query(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'employee_leave_applications'::regclass AND conname = 'leave_applications_valid' AND pg_get_constraintdef(oid) NOT LIKE '%MIXED%') THEN
        ALTER TABLE employee_leave_applications DROP CONSTRAINT leave_applications_valid;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'employee_leave_applications'::regclass AND conname = 'leave_applications_valid') THEN
        ALTER TABLE employee_leave_applications ADD CONSTRAINT leave_applications_valid CHECK (
          status IN ('PENDING_APPROVAL', 'PENDING_SUPER_ADMIN', 'APPROVED', 'REJECTED', 'CANCELLED')
          AND start_date <= end_date
          AND (leave_type IN ('FULL_DAY', 'MIXED') OR (leave_type = 'HALF_DAY' AND start_date = end_date))
        ) NOT VALID;
      END IF;
    END $$
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS employee_leave_approval_logs (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      application_id UUID NOT NULL REFERENCES employee_leave_applications(id) ON DELETE CASCADE,
      approver_id UUID REFERENCES employees(id) ON DELETE SET NULL,
      action VARCHAR(20) NOT NULL,
      remark TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    ALTER TABLE employee_leave_approval_logs
      ADD COLUMN IF NOT EXISTS actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS actor_role VARCHAR(30)
  `);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_leave_applications_employee ON employee_leave_applications(employee_id, start_date)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_leave_applications_profiles ON employee_leave_applications USING GIN (profile_ids)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_leave_applications_status ON employee_leave_applications(status, created_at DESC)`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_leave_applications_approver ON employee_leave_applications(current_approver_id) WHERE status = 'PENDING_APPROVAL'`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_leave_approval_logs_application ON employee_leave_approval_logs(application_id)`);
  logger.info('migrate_leave_applications: done');
}

module.exports = { migrateLeaveApplications };

if (require.main === module) {
  migrateLeaveApplications().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}
