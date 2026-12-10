const { getClient } = require('../../config/database');
const logger = require('../../config/logger');

async function migrateBranchOffice() {
  let client;
  try {
    client = await getClient();
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS branch_office VARCHAR(100)`);
    await client.query(`ALTER TABLE hr_profiles ADD COLUMN IF NOT EXISTS branch_office VARCHAR(100)`);
    await client.query(`ALTER TABLE employee_candidates ADD COLUMN IF NOT EXISTS branch_office VARCHAR(100)`);
    await client.query(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS branch_office VARCHAR(100)`);

    await client.query(`CREATE INDEX IF NOT EXISTS idx_users_branch_office ON users(branch_office) WHERE branch_office IS NOT NULL`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_cand_branch_office ON employee_candidates(branch_office) WHERE branch_office IS NOT NULL`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_emp_branch_office ON employees(branch_office) WHERE branch_office IS NOT NULL`);
    logger.info('[MIGRATION] branch_office columns & indexes verified.');
  } catch (err) {
    logger.warn(`[MIGRATION] branch_office migration warning: ${err.message}`);
  } finally {
    if (client) client.release();
  }
}

module.exports = { migrateBranchOffice };
