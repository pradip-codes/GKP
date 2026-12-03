const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Payroll v2 schema extensions (idempotent, backward-compatible):
 * - Extend employee_salary_structures with conveyance, medical_allowance, other_fixed_allowance
 * - Extend payroll_records with overtime_amount, overtime_hours, bonus_amount, other_earnings_amount, advance_recovery_amount
 * - Create employee_overtime_records
 * - Create employee_payroll_adjustments (bonus, special incentives, advances, loan EMI, other deductions)
 * - Seed system_config keys for EPF (3.67%), EPS (8.33%), and Maharashtra PT policy
 */
async function migratePayrollV2() {
  try {
    // 1. Extend employee_salary_structures
    await query(`
      ALTER TABLE employee_salary_structures
        ADD COLUMN IF NOT EXISTS conveyance DECIMAL(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS medical_allowance DECIMAL(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS other_fixed_allowance DECIMAL(12,2) NOT NULL DEFAULT 0
    `);

    // 2. Extend payroll_records
    await query(`
      ALTER TABLE payroll_records
        ADD COLUMN IF NOT EXISTS overtime_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS overtime_hours NUMERIC(6,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS bonus_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS other_earnings_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS advance_recovery_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS attendance_summary JSONB NOT NULL DEFAULT '{}'::jsonb
    `);

    // 3. Employee Overtime Records
    await query(`
      CREATE TABLE IF NOT EXISTS employee_overtime_records (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        ot_date DATE NOT NULL,
        approved_hours NUMERIC(5,2) NOT NULL DEFAULT 0,
        hourly_rate DECIMAL(10,2) NOT NULL DEFAULT 0,
        multiplier NUMERIC(4,2) NOT NULL DEFAULT 2.00,
        ot_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
        approved_by UUID REFERENCES users(id),
        approved_at TIMESTAMPTZ,
        remarks TEXT,
        created_by UUID REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_emp_ot_emp_date ON employee_overtime_records(employee_id, ot_date)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_emp_ot_status ON employee_overtime_records(status)`);

    // 4. Employee Payroll Adjustments (Bonus, Special Incentives, Advances, Loan EMI, Other Deductions)
    await query(`
      CREATE TABLE IF NOT EXISTS employee_payroll_adjustments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
        year INTEGER NOT NULL,
        adjustment_type VARCHAR(30) NOT NULL CHECK (
          adjustment_type IN ('BONUS','SPECIAL_INCENTIVE','OTHER_EARNING','SALARY_ADVANCE','LOAN_EMI','OTHER_DEDUCTION')
        ),
        label VARCHAR(160) NOT NULL,
        amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
        reference_id VARCHAR(100),
        approved_by UUID REFERENCES users(id),
        remarks TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_emp_adj_emp_period ON employee_payroll_adjustments(employee_id, year, month)`);
    await query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_emp_adj_ref
      ON employee_payroll_adjustments(employee_id, year, month, adjustment_type, reference_id)
      WHERE reference_id IS NOT NULL
    `);

    // 5. Seed system_config keys for EPF / EPS / PT policy
    const configs = [
      ['payroll_epf_employer_rate', '0.0367', 'Employer EPF contribution rate (3.67%)'],
      ['payroll_eps_employer_rate', '0.0833', 'Employer EPS contribution rate (8.33%)'],
      ['payroll_pt_policy', 'MAHARASHTRA', 'Professional Tax policy: MAHARASHTRA (with Feb ₹300 slab) or FLAT'],
      ['payroll_standard_daily_hours', '8', 'Standard daily working hours for OT hourly rate calculation']
    ];
    for (const [key, value, description] of configs) {
      await query(
        `INSERT INTO system_config (config_key, config_value, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (config_key) DO NOTHING`,
        [key, value, description]
      ).catch(() => {});
    }

    logger.info('[MIGRATION] Payroll v2 migration completed');
  } catch (err) {
    logger.error('[MIGRATION] Payroll v2 migration error:', err.message);
    throw err;
  }
}

module.exports = { migratePayrollV2 };
