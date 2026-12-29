const { query, getClient } = require('../../config/database');
const { logAction } = require('../admin/audit.service.js');
const { creditHold, releaseHold } = require('../wallet/service.js');

const EMPLOYEE_PARTNER_ID = '00000000-0000-0000-0000-000000000000';

const runner = (client) => (client && typeof client.query === 'function')
  ? (text, params) => client.query(text, params)
  : query;

const toAmount = (type, value, baseAmount) => {
  const rate = parseFloat(value) || 0;
  if (type !== 'percentage') return rate;
  return Math.round((parseFloat(baseAmount) || 0) * rate) / 100;
};

/**
 * Commission the Super Admin assigned on the Partner Commissions page: the partner's own
 * rate first, then the all-partners rate. Returns null when nothing is assigned.
 * Same lookup as resolvePartnerCommissions, so the partner is paid the amount they see.
 */
const getAssignedCommission = async (productId, partnerId, baseAmount = 0, client = null) => {
  if (!productId || !partnerId || partnerId === EMPLOYEE_PARTNER_ID) return null;
  const { rows: [rule] } = await runner(client)(`
    SELECT commission_type, commission_value
    FROM commission_structures
    WHERE product_id = $1 AND (partner_id = $2 OR partner_id IS NULL)
      AND (effective_from IS NULL OR effective_from <= CURRENT_DATE)
      AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
    ORDER BY (partner_id IS NULL), created_at DESC
    LIMIT 1
  `, [productId, partnerId]);
  return rule ? toAmount(rule.commission_type, rule.commission_value, baseAmount) : null;
};

/**
 * Commission for a new application. Partners earn what is assigned to them and 0 otherwise.
 * Insurance policies (payout set on the policy) and staff applications keep the product's amount.
 */
const calculatePartnerCommission = async (productId, partnerId, loanAmount, client = null, { isStaff = false } = {}) => {
  if (!isStaff) {
    const assigned = await getAssignedCommission(productId, partnerId, loanAmount, client);
    if (assigned !== null) return assigned;
  }

  const { rows: [product] } = await runner(client)(
    `SELECT category::text AS category, commission_type, commission_value FROM products WHERE id = $1`,
    [productId]
  );
  if (!product) return 0;

  const keepsProductAmount = isStaff || !partnerId || partnerId === EMPLOYEE_PARTNER_ID
    || String(product.category || '').includes('insurance');
  return keepsProductAmount ? toAmount(product.commission_type, product.commission_value, loanAmount) : 0;
};

/**
 * Fills in the assigned commission on an application that has none yet and returns the amount.
 * Applications approved earlier are left alone, so a later edit never pays them retroactively.
 * `app` is the row as it was before the approval; its commission_amount is updated in place.
 */
const ensureApplicationCommission = async (app, client = null) => {
  const current = parseFloat(app.commission_amount || 0);
  if (current > 0 || app.employee_id || app.approved_at) return current;

  const assigned = await getAssignedCommission(app.product_id, app.partner_id, app.loan_amount, client);
  if (!(assigned > 0)) return current;

  await runner(client)(`UPDATE applications SET commission_amount = $1 WHERE id = $2`, [assigned, app.id]);
  app.commission_amount = assigned;
  return assigned;
};

const releaseCommission = async (applicationId, adminUserId) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    
    const { rows: [app] } = await client.query(`
      SELECT * FROM applications WHERE id = $1 FOR UPDATE
    `, [applicationId]);
    
    if (!app) throw new Error('Application not found');
    const { isEmployeeApplication, NO_COMMISSION_MESSAGE } = require('../../utils/helpers/employeeApplication');
    if (await isEmployeeApplication(app, (q, p) => client.query(q, p))) throw Object.assign(new Error(NO_COMMISSION_MESSAGE), { statusCode: 400 });
    if (app.commission_status === 'processed') throw new Error('Commission already processed');
    if (!app.commission_amount || app.commission_amount <= 0) throw new Error('No commission to release');
    
    // Release only what THIS partner actually holds. On team splits the child
    // holds childPct and the parent holds parentPct as separate pending ledger
    // rows — releasing app.commission_amount would over-credit the child.
    const { rows: [held] } = await client.query(`
      SELECT COALESCE(SUM(credit), 0)::numeric as held_amount
      FROM wallet_ledger
      WHERE partner_id = $1 AND application_id = $2
        AND LOWER(status) IN ('pending', 'pending approval')
        AND transaction_type IN ('PERSONAL_COMMISSION', 'TEAM_COMMISSION', 'OVERRIDE_COMMISSION', 'REFERRAL_BONUS')
    `, [app.partner_id, app.id]);

    const releaseAmount = parseFloat(held?.held_amount || 0) > 0
      ? parseFloat(held.held_amount)
      : parseFloat(app.commission_amount);

    // Release the hold from the wallet with idempotency check
    const relRes = await releaseHold(app.partner_id, releaseAmount, {
      application_id: app.id,
      reference_type: 'commission',
      reference_id: app.id,
      description: `Commission released for App ${app.app_number}`
    }, client);

    if (relRes && relRes.alreadyReleased) {
      await client.query('COMMIT');
      return { alreadyReleased: true };
    }
    
    // Update application status
    await client.query(`
      UPDATE applications SET commission_status = 'processed', updated_at = NOW() WHERE id = $1
    `, [app.id]);
    
    await logAction(adminUserId, 'RELEASE_COMMISSION', app.id, { amount: app.commission_amount }, null, null, client);
    
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const reverseCommission = async (applicationId, adminUserId, reason) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const { rows: [app] } = await client.query(`
      SELECT * FROM applications WHERE id = $1 FOR UPDATE
    `, [applicationId]);

    if (!app) throw new Error('Application not found');
    if (app.commission_status === 'rejected') throw new Error('Commission already reversed');
    if (!app.commission_amount || parseFloat(app.commission_amount) <= 0) {
      throw new Error('No commission to reverse');
    }

    const partnerId = app.partner_id;

    const { rows: [wallet] } = await client.query(`
      SELECT id FROM partner_wallets WHERE partner_id = $1 FOR UPDATE
    `, [partnerId]);
    if (!wallet) throw new Error('Wallet not found');

    // Reject pending transactions, or insert REVERSAL for completed ones.
    const { rows: txns } = await client.query(`
      SELECT id, status, credit, transaction_type, partner_id 
      FROM wallet_ledger 
      WHERE application_id = $1 AND transaction_type IN ('PERSONAL_COMMISSION', 'TEAM_COMMISSION')
    `, [applicationId]);

    for (const txn of txns) {
      if (txn.status === 'Pending Approval') {
        await client.query(`
          INSERT INTO wallet_ledger (
            wallet_id, partner_id, application_id, transaction_type, credit, debit, description, status, created_by
          ) VALUES ($1, $2, $3, 'COMMISSION_REJECTED', 0, 0, $4, 'Released', $5)
        `, [
          wallet.id, txn.partner_id, applicationId,
          `Pending commission rejected for App ${app.app_number}${reason ? `: ${reason}` : ''}`,
          adminUserId
        ]);
      } else if (txn.status === 'Released') {
        // Insert REVERSAL
        await client.query(`
          INSERT INTO wallet_ledger (
            wallet_id, partner_id, application_id, transaction_type, credit, debit, description, status, created_by
          ) VALUES ($1, $2, $3, 'REVERSAL', 0, $4, $5, 'Released', $6)
        `, [
          wallet.id, txn.partner_id, applicationId, txn.credit, 
          `Commission reversed for App ${app.app_number}${reason ? `: ${reason}` : ''}`,
          adminUserId
        ]);
      }
    }

    // Sync balance for main partner
    const { syncWalletBalance } = require('../wallet/service.js');
    await syncWalletBalance(partnerId, client);

    // Sync balance for parent partner if they got team commission
    const parentTxn = txns.find(t => t.transaction_type === 'TEAM_COMMISSION');
    if (parentTxn) {
      await syncWalletBalance(parentTxn.partner_id, client);
    }

    await client.query(`
      UPDATE applications SET
        commission_status = 'rejected',
        rejection_reason = COALESCE($2, rejection_reason),
        updated_at = NOW()
      WHERE id = $1
    `, [applicationId, reason || null]);

    await logAction(adminUserId, 'REVERSE_COMMISSION', applicationId, {
      reason,
      amount: app.commission_amount,
      prior_status: app.commission_status,
    }, null, null, client);

    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

module.exports = {
  getAssignedCommission,
  calculatePartnerCommission,
  ensureApplicationCommission,
  releaseCommission,
  reverseCommission
};
