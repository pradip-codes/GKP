const { query } = require('../../config/database');
const logger = require('../../config/logger');

/**
 * Bank + designation incentive rules, month-end shortfall recoveries and salary-paid incentives.
 * Idempotent and additive - safe to run many times.
 * Run: node src/database/migrations/migrate_bank_designation_incentives.js
 */
async function migrateBankDesignationIncentives() {
  // One row per bank + designation + period, so saving one designation never touches another
  await query(`
    CREATE TABLE IF NOT EXISTS bank_designation_incentive_rules (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      bank_id UUID NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      designation VARCHAR(30) NOT NULL CHECK (designation IN ('TC', 'TL', 'MANAGER', 'SENIOR_MANAGER')),
      target_type VARCHAR(20) NOT NULL DEFAULT 'FIXED' CHECK (target_type IN ('FIXED', 'SALARY_BASED')),
      fixed_target INTEGER NOT NULL DEFAULT 0 CHECK (fixed_target >= 0),
      salary_divisor NUMERIC(12,2) NOT NULL DEFAULT 1000 CHECK (salary_divisor > 0),
      card_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
      priority_category VARCHAR(100),
      cross_sale_bank_id UUID REFERENCES banks(id) ON DELETE SET NULL,
      cross_sale_incentive_rate NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (cross_sale_incentive_rate >= 0),
      target_slabs JSONB NOT NULL DEFAULT '[]'::jsonb,
      effective_from DATE NOT NULL,
      effective_to DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      created_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      CONSTRAINT chk_incentive_effective_dates CHECK (effective_to >= effective_from),
      CONSTRAINT uq_bank_designation_incentive UNIQUE (bank_id, designation, target_type, effective_from)
    )
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_bank_designation_incentive_lookup
    ON bank_designation_incentive_rules (bank_id, designation, status, effective_from, effective_to)
  `);

  // The month whose salary carries the incentive. NULL = an incentive from before go-live (wallet).
  await query(`
    ALTER TABLE employee_incentive_transactions
    ADD COLUMN IF NOT EXISTS bank_id UUID REFERENCES banks(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS incentive_month DATE
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_emp_incentive_tx_month
    ON employee_incentive_transactions (incentive_month, employee_id) WHERE incentive_month IS NOT NULL
  `);
  // incentive_month = the month the cards were approved in. payout_month = the salary that pays it, when that is a later
  // one because the salary of incentive_month was already approved (NULL = the salary of incentive_month itself).
  // carry_no: a team incentive is one row per bank and month (0), plus one row for each later payout of late cards.
  await query(`
    ALTER TABLE employee_incentive_transactions
    ADD COLUMN IF NOT EXISTS payout_month DATE,
    ADD COLUMN IF NOT EXISTS carry_no SMALLINT NOT NULL DEFAULT 0
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_emp_incentive_tx_payout
    ON employee_incentive_transactions (payout_month, employee_id) WHERE payout_month IS NOT NULL
  `);

  // One row per person deducted, so an approved payroll locks only that person's deduction
  await query(`
    CREATE TABLE IF NOT EXISTS incentive_shortfall_recoveries (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      recovery_reference VARCHAR(200) NOT NULL UNIQUE,
      incentive_month DATE NOT NULL,
      source_employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      bank_id UUID NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      deducted_employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      designation VARCHAR(30) NOT NULL CHECK (designation IN ('TL', 'MANAGER', 'SENIOR_MANAGER')),
      recovery_type VARCHAR(30) NOT NULL CHECK (recovery_type IN ('ABSCONDING', 'TARGET_FAILURE')),
      target_cards INTEGER NOT NULL DEFAULT 0,
      eligible_cards INTEGER NOT NULL DEFAULT 0,
      shortfall_cards INTEGER NOT NULL CHECK (shortfall_cards >= 0),
      rate NUMERIC(12,2) NOT NULL CHECK (rate >= 0),
      amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
      status VARCHAR(20) NOT NULL DEFAULT 'PROCESSED' CHECK (status IN ('PROCESSED', 'REVERSED')),
      reversed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_incentive_recovery_deducted
    ON incentive_shortfall_recoveries (deducted_employee_id, incentive_month, status)
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_incentive_recovery_source
    ON incentive_shortfall_recoveries (source_employee_id, incentive_month)
  `);

  // Normally there already; the calculation cannot run without it
  await query(`ALTER TABLE employee_hierarchy ADD COLUMN IF NOT EXISTS senior_manager_id UUID REFERENCES employees(id)`);

  // Incentive plans: up to 3 main products and any number of cross-sale products, for selected employees or a whole designation
  await query(`
    CREATE TABLE IF NOT EXISTS incentive_plans (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      designation VARCHAR(30) NOT NULL CHECK (designation IN ('TC', 'TL', 'MANAGER', 'SENIOR_MANAGER')),
      applies_to VARCHAR(20) NOT NULL DEFAULT 'SELECTED' CHECK (applies_to IN ('SELECTED', 'ALL')),
      effective_from DATE NOT NULL,
      effective_to DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      created_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      CONSTRAINT chk_incentive_plan_dates CHECK (effective_to >= effective_from)
    )
  `);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_incentive_plans_lookup
    ON incentive_plans (designation, status, effective_from, effective_to)
  `);
  await query(`ALTER TABLE incentive_plans ADD COLUMN IF NOT EXISTS description TEXT`);
  await query(`
    CREATE TABLE IF NOT EXISTS incentive_plan_products (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      plan_id UUID NOT NULL REFERENCES incentive_plans(id) ON DELETE CASCADE,
      bank_id UUID NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      priority_order SMALLINT NOT NULL CHECK (priority_order BETWEEN 1 AND 3),
      target_type VARCHAR(20) NOT NULL DEFAULT 'FIXED' CHECK (target_type IN ('FIXED', 'SALARY_BASED')),
      fixed_target INTEGER NOT NULL DEFAULT 0 CHECK (fixed_target >= 0),
      salary_divisor NUMERIC(12,2) NOT NULL DEFAULT 1000 CHECK (salary_divisor > 0),
      card_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
      priority_category VARCHAR(100),
      target_slabs JSONB NOT NULL DEFAULT '[]'::jsonb,
      CONSTRAINT uq_incentive_plan_product UNIQUE (plan_id, bank_id),
      CONSTRAINT uq_incentive_plan_priority UNIQUE (plan_id, priority_order)
    )
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS incentive_plan_cross_sales (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      plan_id UUID NOT NULL REFERENCES incentive_plans(id) ON DELETE CASCADE,
      bank_id UUID NOT NULL REFERENCES banks(id) ON DELETE CASCADE,
      card_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
      sort_order SMALLINT NOT NULL DEFAULT 1,
      CONSTRAINT uq_incentive_plan_cross_sale UNIQUE (plan_id, bank_id)
    )
  `);
  // A plan item is a Credit Card bank, a Loan on Card bank or an insurance type (which has no bank).
  // Only CREDIT_CARD items are calculated and paid (see PLAN_ITEMS_SQL in designation-incentive.service.js).
  for (const [table, oldUnique] of [['incentive_plan_products', 'uq_incentive_plan_product'], ['incentive_plan_cross_sales', 'uq_incentive_plan_cross_sale']]) {
    await query(`
      ALTER TABLE ${table}
      ADD COLUMN IF NOT EXISTS product_category VARCHAR(20) NOT NULL DEFAULT 'CREDIT_CARD' CHECK (product_category IN ('CREDIT_CARD', 'LOAN_ON_CARD', 'INSURANCE')),
      ADD COLUMN IF NOT EXISTS insurance_type VARCHAR(20) CHECK (insurance_type IN ('HEALTH', 'LIFE', 'TERM', 'GENERAL', 'MOTOR')),
      ADD COLUMN IF NOT EXISTS fixed_target INTEGER NOT NULL DEFAULT 0 CHECK (fixed_target >= 0),
      ALTER COLUMN bank_id DROP NOT NULL
    `);
    await query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_${table}_item' AND conrelid = '${table}'::regclass) THEN
          ALTER TABLE ${table} ADD CONSTRAINT chk_${table}_item
            CHECK (CASE WHEN product_category = 'INSURANCE' THEN bank_id IS NULL AND insurance_type IS NOT NULL ELSE bank_id IS NOT NULL AND insurance_type IS NULL END);
        END IF;
      END $$
    `);
    // The same bank can be there once as a card and once as a loan. New index first, so a plan is never without one.
    await query(`
      CREATE UNIQUE INDEX IF NOT EXISTS ux_${table}_item
      ON ${table} (plan_id, product_category, COALESCE(bank_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(insurance_type, ''))
    `);
    await query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${oldUnique}`);
  }
  // Last of the plan tables: when it exists, the others do too (see loadPlan in the service)
  await query(`
    CREATE TABLE IF NOT EXISTS incentive_plan_employees (
      plan_id UUID NOT NULL REFERENCES incentive_plans(id) ON DELETE CASCADE,
      employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      PRIMARY KEY (plan_id, employee_id)
    )
  `);
  await query(`CREATE INDEX IF NOT EXISTS idx_incentive_plan_employees_employee ON incentive_plan_employees (employee_id)`);

  await query(`
    CREATE TABLE IF NOT EXISTS incentive_month_settlements (
      incentive_month DATE PRIMARY KEY,
      settled_at TIMESTAMPTZ,
      summary JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // A card of this month changed after the month was calculated
  await query(`ALTER TABLE incentive_month_settlements ADD COLUMN IF NOT EXISTS dirty_at TIMESTAMPTZ`);

  // Created last: when this index exists, everything above does too (see isReady in the service)
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_emp_incentive_tx_team_part
    ON employee_incentive_transactions (employee_id, bank_id, incentive_month, carry_no) WHERE transaction_type = 'TEAM'
  `);
  await query(`DROP INDEX IF EXISTS ux_emp_incentive_tx_team`); // allowed one team row per month only
  logger.info('migrate_bank_designation_incentives: done');
}

module.exports = { migrateBankDesignationIncentives };

if (require.main === module) {
  migrateBankDesignationIncentives()
    .then(() => process.exit(0))
    .catch((e) => { console.error(e); process.exit(1); });
}
