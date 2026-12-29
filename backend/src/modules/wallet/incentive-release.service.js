const { getClient } = require('../../config/database');
const logger = require('../../config/logger');
const { syncWalletBalance, syncTransactionTable } = require('./service.js');
const { INCENTIVE_MONTH_TS_SQL, IST } = require('../../utils/helpers/employeeIncentiveRules');
const { isGoLiveMonth } = require('../../utils/helpers/designationIncentiveCalc');
const { requireReady, openSalaryMonth, lockSalary, refreshPendingPayrolls } = require('../incentives/designation-incentive.service.js');
const { notifyLedgerEntry } = require('../whatsapp/whatsapp.payment.service');

const RELEASED_STATUSES = ['RELEASE', 'RELEASED', 'PAID', 'COMPLETED'];
const CLOSED_STATUSES = ['REJECTED', 'REVERSED', 'CANCELLED', 'FAILED'];
const ELIGIBLE_APPLICATION_STATUSES = [
  'approved', 'super_admin_approved', 'sanctioned', 'disbursed',
  'commission_released', 'commission_received', 'released'
];

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** Finds or creates the employee's wallet and locks it. Runs inside the caller's transaction. */
const lockEmployeeWallet = async (client, employee) => {
  if (!employee.user_id) {
    throw fail(`${employee.full_name} has no login account, so there is no wallet to credit. Link a login first.`);
  }
  // Serialises first-time wallet creation for this employee
  await client.query(`SELECT id FROM employees WHERE id = $1 FOR UPDATE`, [employee.employee_id]);

  let { rows: [owner] } = await client.query(`SELECT id FROM partner_profiles WHERE user_id = $1 LIMIT 1`, [employee.user_id]);
  if (!owner) {
    // Wallets belong to partner_profiles, so an employee needs a matching row to own one
    const [firstName, ...rest] = String(employee.full_name || 'Employee').trim().split(/\s+/);
    const code = 'EMPW' + String(Math.floor(100000 + Math.random() * 900000));
    ({ rows: [owner] } = await client.query(
      `INSERT INTO partner_profiles (user_id, partner_code, first_name, last_name, status, kyc_status)
       VALUES ($1, $2, $3, $4, 'active', 'approved') RETURNING id`,
      [employee.user_id, code, firstName, rest.join(' ') || 'Employee']
    ));
  }
  await client.query(
    `INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`, [owner.id]
  );
  const { rows: [wallet] } = await client.query(
    `SELECT id FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`, [owner.id]
  );
  return { walletId: wallet.id, ownerId: owner.id };
};

/**
 * Incentive of a go-live month: released for the salary of that month, never credited to a wallet. When that salary is
 * already approved or paid, the next open salary pays it (payout_month); incentive_month stays the month it was earned in.
 * wallet_ledger_id stays empty, which is what makes payroll include it.
 */
const releaseToSalary = async (client, row, paymentReference, processedBy) => {
  const month = `${row.salary_month}-01`;
  const { rows: [{ open_month: payoutMonth }] } = await client.query(
    `SELECT TO_CHAR(${openSalaryMonth('$1::uuid', '$2::date')}, 'YYYY-MM-DD') AS open_month`, [row.employee_id, month]
  );
  if (!payoutMonth) throw fail(`${row.full_name} has no open salary month for this incentive.`, 409);
  const { rows: [updated] } = await client.query(
    `UPDATE employee_incentive_transactions
     SET status = 'RELEASE', hold_reason = NULL, released_at = NOW(), incentive_month = $1::date, payout_month = $5::date,
         payment_method = 'SALARY', payment_reference = COALESCE($2, payment_reference),
         processed_by = $3, updated_at = NOW()
     WHERE id = $4
     RETURNING *`,
    [month, paymentReference, processedBy, row.id, payoutMonth > month ? payoutMonth : null]
  );
  return { ...updated, user_id: row.user_id, salary_month: payoutMonth.slice(0, 7) };
};

/**
 * Releases incentives and credits each amount to the employee's wallet (from go-live: to the salary, see above).
 * One database transaction: either every incentive is released and credited, or none is.
 * An incentive that is already released is skipped, never credited twice.
 */
const releaseIncentivesToWallet = async ({ incentiveIds, processedBy = null, paymentReference = null }) => {
  const ids = [...new Set(incentiveIds.map(String))];
  const released = [];
  const skipped = [];
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // A salary that is being approved right now is finished first: it either contains the release or the next one does
    const { rows: people } = await client.query(`SELECT DISTINCT employee_id FROM employee_incentive_transactions WHERE id = ANY($1::uuid[])`, [ids]);
    for (const { employee_id: employeeId } of people) await lockSalary(client.query.bind(client), employeeId);

    // Always locked in the same order, so two bulk releases cannot deadlock
    const { rows } = await client.query(
      `SELECT it.*, e.user_id, e.full_name, app.status::text AS app_status, app.app_number, p.name AS product_name,
              COALESCE(LEFT(to_jsonb(it)->>'incentive_month', 7),
                CASE WHEN app.id IS NOT NULL THEN TO_CHAR((${INCENTIVE_MONTH_TS_SQL}) AT TIME ZONE '${IST}', 'YYYY-MM') END) AS salary_month
       FROM employee_incentive_transactions it
       JOIN employees e ON e.id = it.employee_id
       LEFT JOIN applications app ON app.id = it.application_id
       CROSS JOIN LATERAL (SELECT to_jsonb(app) AS j) r
       LEFT JOIN products p ON p.id = it.product_id
       WHERE it.id = ANY($1::uuid[])
       ORDER BY it.employee_id, it.id
       FOR UPDATE OF it`,
      [ids]
    );
    if (rows.length !== ids.length) throw fail('Incentive transaction not found', 404);

    const wallets = new Map();
    for (const row of rows) {
      const status = String(row.status || '').toUpperCase();
      if (RELEASED_STATUSES.includes(status)) { skipped.push(row); continue; }
      if (CLOSED_STATUSES.includes(status)) throw fail(`The incentive for ${row.full_name} is ${status.toLowerCase()} and cannot be released.`);
      if (row.application_id && !ELIGIBLE_APPLICATION_STATUSES.includes(String(row.app_status || '').toLowerCase().trim())) {
        throw fail(`Cannot release the incentive for ${row.full_name}: application ${row.app_number || ''} is not approved.`);
      }
      if (!(Number(row.amount) > 0)) throw fail(`The incentive for ${row.full_name} has no amount to release.`);

      if (isGoLiveMonth(row.salary_month)) {
        await requireReady(); // never into a wallet instead
        released.push(await releaseToSalary(client, row, paymentReference, processedBy));
        continue;
      }

      if (!wallets.has(row.employee_id)) wallets.set(row.employee_id, await lockEmployeeWallet(client, row));
      const { walletId, ownerId } = wallets.get(row.employee_id);

      const description = ['Incentive released', row.product_name, row.app_number].filter(Boolean).join(' - ');
      const { rows: [ledger] } = await client.query(
        `INSERT INTO wallet_ledger (
           wallet_id, partner_id, application_id, product_id, transaction_type, credit, debit,
           description, reference_number, status, created_by
         ) VALUES ($1, $2, $3, $4, 'INCENTIVE_RELEASE', $5, 0, $6, $7, 'Released', $8)
         RETURNING id`,
        [walletId, ownerId, row.application_id, row.product_id, row.amount, description, row.id, processedBy]
      );
      await syncTransactionTable(
        client, ledger.id, walletId, ownerId, row.application_id, 'INCENTIVE_RELEASE', Number(row.amount),
        null, null, 'Released', description, 'employee_incentive', row.id, processedBy, { product_id: row.product_id }
      );
      const { rows: [updated] } = await client.query(
        `UPDATE employee_incentive_transactions
         SET status = 'RELEASE', hold_reason = NULL, wallet_ledger_id = $1, released_at = NOW(),
             payment_method = 'WALLET', payment_reference = COALESCE($2, payment_reference),
             processed_by = $3, updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [ledger.id, paymentReference, processedBy, row.id]
      );
      released.push({ ...updated, user_id: row.user_id });
    }

    for (const { ownerId } of wallets.values()) await syncWalletBalance(ownerId, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  // A payroll already waiting for approval must include what was just released
  const toSalary = released.filter((row) => row.salary_month);
  for (const month of new Set(toSalary.map((row) => row.salary_month))) {
    await refreshPendingPayrolls(...month.split('-').map(Number), [...new Set(toSalary.filter((row) => row.salary_month === month).map((row) => row.employee_id))])
      .catch((e) => logger.error(`Payroll refresh after incentive release failed: ${e.message}`));
  }

  // Only after the money is safely stored
  const { createNotification } = require('../notifications/service.js');
  for (const row of released) {
    if (row.wallet_ledger_id) notifyLedgerEntry('incentive_credited', row.wallet_ledger_id);
    if (!row.user_id) continue; // a salary release needs no login account
    const amount = `₹${Number(row.amount).toLocaleString('en-IN')}`;
    Promise.resolve(createNotification(
      row.user_id, 'Incentive Released',
      row.salary_month ? `${amount} will be paid with your ${row.salary_month} salary.` : `${amount} has been added to your wallet.`, 'success'
    )).catch((e) => logger.warn(`Incentive release notification failed: ${e.message}`));
  }
  return { released, skipped, toSalary: toSalary.length };
};

module.exports = { releaseIncentivesToWallet, RELEASED_STATUSES };
