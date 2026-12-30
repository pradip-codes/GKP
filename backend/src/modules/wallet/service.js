const { query, getClient } = require('../../config/database');
const { notify } = require('../notifications/service.js');
const logger = require('../../config/logger');
const { employeeApplicationSql, isEmployeeApplication, NO_COMMISSION_MESSAGE } = require('../../utils/helpers/employeeApplication');
const { applicationDecisionSQL } = require('../../utils/helpers/applicationDecision');
const { notifyLedgerEntry, notifyWithdrawal } = require('../whatsapp/whatsapp.payment.service');

// users only has full_name; partner_profiles needs a first and a last name (both NOT NULL)
const splitFullName = (fullName, defaultFirst, defaultLast) => {
  const [first, ...rest] = String(fullName || '').trim().split(/\s+/);
  return [(first || defaultFirst).slice(0, 100), (rest.join(' ') || defaultLast).slice(0, 100)];
};

// Helper to resolve canonical partner_profiles.id safely from partnerId, user_id, partner_code, email, or mobile
const resolvePartnerProfileId = async (dbOrClient, partnerId) => {
  if (!partnerId) return null;
  const searchStr = String(partnerId).trim();
  if (!searchStr) return null;

  const db = dbOrClient || { query };
  try {
    // 1. Direct search in partner_profiles
    const { rows: [pRec] } = await db.query(
      `SELECT id FROM partner_profiles 
       WHERE id::text = $1 
          OR user_id::text = $1 
          OR partner_code ILIKE $1 
       LIMIT 1`,
      [searchStr]
    );
    if (pRec) return pRec.id;

    // 2. Search users table by id, email, or mobile
    const { rows: [uRec] } = await db.query(
      `SELECT id, full_name FROM users 
       WHERE id::text = $1 
          OR email ILIKE $1 
          OR mobile = $1 
       LIMIT 1`,
      [searchStr]
    );

    if (uRec) {
      const { rows: [existingP] } = await db.query(
        `SELECT id FROM partner_profiles WHERE user_id::text = $1::text LIMIT 1`,
        [uRec.id]
      );
      if (existingP) return existingP.id;

      // Auto-create missing partner_profile for existing user to ensure walletFK works
      const partnerCode = 'PART' + String(Math.floor(100000 + Math.random() * 900000));
      const { rows: [newP] } = await db.query(`
        INSERT INTO partner_profiles (user_id, partner_code, first_name, last_name, status, kyc_status)
        VALUES ($1, $2, $3, $4, 'active', 'approved')
        ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
        RETURNING id
      `, [uRec.id, partnerCode, ...splitFullName(uRec.full_name, 'Partner', 'User')]);
      if (newP) return newP.id;
    }
  } catch (err) {
    logger.warn(`[resolvePartnerProfileId] resolution error: ${err.message}`);
  }

  return null;
};

// Ensure wallet exists for partner (called on partner approval)
const ensureWallet = async (partnerId, client = null) => {
  const db = client || { query };
  const resolvedPartnerId = await resolvePartnerProfileId(db, partnerId);
  if (!resolvedPartnerId) return;
  await db.query(`
    INSERT INTO partner_wallets (partner_id) VALUES ($1)
    ON CONFLICT (partner_id) DO NOTHING
  `, [resolvedPartnerId]);
};

// Sync transactions table helper to ensure wallet_transactions replicates wallet_ledger
const syncTransactionTable = async (client, ledgerTxnId, walletId, partnerId, applicationId, type, amount, balanceBefore, balanceAfter, status, description, referenceType, referenceId, processedBy, meta = {}) => {
  const { rows } = await client.query(`SELECT id FROM wallet_transactions WHERE id = $1`, [ledgerTxnId]);
  
  let targetWalletId = walletId;
  if (!targetWalletId && partnerId) {
    const { rows: [w] } = await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1`, [partnerId]);
    if (w) {
      targetWalletId = w.id;
    } else {
      await client.query(`INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`, [partnerId]);
      const { rows: [w2] } = await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1`, [partnerId]);
      targetWalletId = w2 ? w2.id : null;
    }
  }

  let tds = parseFloat(meta.tds || 0);
  let gst = parseFloat(meta.gst || 0);
  let netAmount = parseFloat(meta.net_amount || amount);

  if (['PERSONAL_COMMISSION', 'TEAM_COMMISSION', 'OVERRIDE_COMMISSION'].includes(type) && !meta.net_amount) {
    tds = parseFloat((amount * 0.05).toFixed(2)); // default 5% TDS
    netAmount = parseFloat((amount - tds).toFixed(2));
  }

  if (rows.length > 0) {
    await client.query(`
      UPDATE wallet_transactions SET
        status = $1,
        processed_by = $2,
        processed_at = NOW(),
        description = COALESCE($3, description),
        remarks = COALESCE($4, remarks)
      WHERE id = $5
    `, [status, processedBy, description, meta.remarks || null, ledgerTxnId]);
  } else {
    await client.query(`
      INSERT INTO wallet_transactions (
        id, wallet_id, partner_id, application_id, type, amount, balance_before, balance_after, status, description, reference_type, reference_id, processed_by, processed_at, created_at,
        product_id, commission_type, gst, tds, net_amount, remarks
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW(), $14, $15, $16, $17, $18, $19)
    `, [
      ledgerTxnId,
      targetWalletId,
      partnerId,
      applicationId || null,
      type,
      amount,
      balanceBefore || 0,
      balanceAfter || 0,
      status,
      description || '',
      referenceType || null,
      referenceId || null,
      processedBy || null,
      meta.product_id || null,
      meta.commission_type || null,
      gst,
      tds,
      netAmount,
      meta.remarks || null
    ]);
  }
};

// Sync Wallet Balance Cache in partner_wallets table
const syncWalletBalance = async (partnerId, client) => {
  const { rows: [p] } = await client.query(`SELECT id, user_id FROM partner_profiles WHERE id::text = $1::text OR user_id::text = $1::text`, [partnerId]);
  const pId = p ? p.id : partnerId;
  const uId = p ? p.user_id : partnerId;

  // Lock first, in its own statement: the totals below are then read after any concurrent
  // release or payout has committed, so neither one can overwrite the other's balance.
  await client.query(
    `SELECT id FROM partner_wallets WHERE partner_id = ANY(ARRAY[$1::uuid, $2::uuid]) ORDER BY id FOR UPDATE`, [pId, uId]
  );

  // Single SQL CTE enforcing exact PostgreSQL NUMERIC(15,2) arithmetic
  const { rows: [updated] } = await client.query(`
    WITH credit_stats AS (
      SELECT 
        COALESCE(SUM(credit), 0.00)::numeric as completed_credits,
        COALESCE(SUM(CASE WHEN transaction_type = 'TEAM_COMMISSION' THEN credit ELSE 0 END), 0.00)::numeric as team_earn,
        COALESCE(SUM(CASE WHEN transaction_type = 'PERSONAL_COMMISSION' THEN credit ELSE 0 END), 0.00)::numeric as personal_earn,
        COALESCE(SUM(CASE WHEN transaction_type = 'REFERRAL_BONUS' THEN credit ELSE 0 END), 0.00)::numeric as ref_bonus,
        COALESCE(SUM(CASE WHEN transaction_type = 'OVERRIDE_COMMISSION' THEN credit ELSE 0 END), 0.00)::numeric as override_earn,
        COALESCE(SUM(CASE WHEN transaction_type = 'COMMISSION_RELEASE' THEN credit ELSE 0 END), 0.00)::numeric as release_earn,
        COALESCE(SUM(CASE WHEN transaction_type NOT IN ('TEAM_COMMISSION','PERSONAL_COMMISSION','REFERRAL_BONUS','OVERRIDE_COMMISSION','COMMISSION_RELEASE','WITHDRAWAL','WITHDRAWAL_SETTLED','WITHDRAWAL_CANCELLED','WITHDRAWAL_REJECTED','ADJUSTMENT','PENALTY_DEDUCTION','REVERSAL','COMMISSION_REJECTED') AND credit > 0 THEN credit ELSE 0 END), 0.00)::numeric as other_commission_earn
      FROM wallet_ledger 
      WHERE (partner_id = $1::uuid OR ($2::uuid IS NOT NULL AND partner_id = $2::uuid) OR wallet_id IN (SELECT id FROM partner_wallets WHERE partner_id = ANY(ARRAY[$1::uuid, $2::uuid]))) 
        AND LOWER(status) IN ('released', 'approved', 'completed')
        AND transaction_type NOT IN ('WITHDRAWAL_CANCELLED', 'WITHDRAWAL_REJECTED')
    ),
    debit_stats AS (
      SELECT 
        COALESCE(SUM(debit), 0.00)::numeric as completed_debits,
        COALESCE(SUM(CASE WHEN transaction_type IN ('WITHDRAWAL_SETTLED','WITHDRAWAL') THEN debit ELSE 0 END), 0.00)::numeric as payout_debits
      FROM wallet_ledger 
      WHERE (partner_id = $1::uuid OR ($2::uuid IS NOT NULL AND partner_id = $2::uuid) OR wallet_id IN (SELECT id FROM partner_wallets WHERE partner_id = ANY(ARRAY[$1::uuid, $2::uuid]))) AND LOWER(status) IN ('released', 'approved', 'completed')
    ),
    hold_stats AS (
      SELECT 
        COALESCE(SUM(credit), 0.00)::numeric as hold_bal,
        COALESCE(SUM(CASE WHEN transaction_type = 'TEAM_COMMISSION' THEN credit ELSE 0 END), 0.00)::numeric as team_pending
      FROM wallet_ledger 
      WHERE (partner_id = $1::uuid OR ($2::uuid IS NOT NULL AND partner_id = $2::uuid) OR wallet_id IN (SELECT id FROM partner_wallets WHERE partner_id = ANY(ARRAY[$1::uuid, $2::uuid]))) AND LOWER(status) IN ('pending approval', 'pending')
    ),
    locked_stats AS (
      SELECT 
        COALESCE(SUM(w.amount), 0.00)::numeric as locked_bal
      FROM wallet_withdrawals w
      WHERE (w.partner_id = $1::uuid OR ($2::uuid IS NOT NULL AND w.partner_id = $2::uuid)) 
        AND w.status IN ('pending', 'approved', 'processing')
        AND NOT EXISTS (
          SELECT 1 FROM wallet_ledger wl 
          WHERE wl.reference_number = w.id::text 
            AND wl.transaction_type = 'WITHDRAWAL_SETTLED'
            AND LOWER(wl.status) IN ('released', 'approved', 'completed')
        )
    )
    UPDATE partner_wallets PW SET
      available_balance = GREATEST(0.00, (CS.completed_credits - DS.completed_debits - LS.locked_bal)::numeric),
      hold_balance = HS.hold_bal,
      total_earned = (CS.team_earn + CS.personal_earn + CS.ref_bonus + CS.override_earn + CS.release_earn + CS.other_commission_earn)::numeric,
      total_withdrawn = DS.payout_debits,
      personal_earnings = CS.personal_earn,
      team_earnings = CS.team_earn,
      referral_bonus = CS.ref_bonus,
      pending_team_commission = HS.team_pending,
      pending_balance = HS.hold_bal,
      withdrawn_balance = DS.payout_debits,
      override_balance = CS.override_earn,
      locked_balance = LS.locked_bal,
      last_updated = NOW()
    FROM credit_stats CS, debit_stats DS, hold_stats HS, locked_stats LS
    WHERE PW.partner_id = ANY(ARRAY[$1::uuid, $2::uuid])
    RETURNING available_balance, hold_balance, total_earned
  `, [pId, uId]);

  return {
    availableBalance: updated ? updated.available_balance : 0,
    holdBalance: updated ? updated.hold_balance : 0,
    totalEarned: updated ? updated.total_earned : 0
  };
};

/**
 * Wallet vs Ledger Reconciliation Verification Function
 */
const verifyWalletReconciliation = async (partnerId, clientParam = null) => {
  const client = clientParam || await getClient();
  const isInternal = !clientParam;
  try {
    const { rows: [p] } = await client.query(
      `SELECT id FROM partner_profiles WHERE id::text = $1::text OR user_id::text = $1::text`,
      [partnerId]
    );
    const pId = p ? p.id : partnerId;

    const { rows: [w] } = await client.query(
      `SELECT available_balance, hold_balance, total_withdrawn, locked_balance FROM partner_wallets WHERE partner_id = $1`,
      [pId]
    );
    if (!w) return { isReconciled: true, difference: '0.00', status: 'PASS' };

    const { rows: [audit] } = await client.query(`
      WITH credits AS (
        SELECT COALESCE(SUM(credit), 0.00)::numeric as val
        FROM wallet_ledger WHERE partner_id = $1 AND LOWER(status) IN ('released', 'approved', 'completed')
      ),
      debits AS (
        SELECT COALESCE(SUM(debit), 0.00)::numeric as val
        FROM wallet_ledger WHERE partner_id = $1 AND LOWER(status) IN ('released', 'approved', 'completed')
      ),
      holds AS (
        SELECT COALESCE(SUM(w.amount), 0.00)::numeric as val
        FROM wallet_withdrawals w
        WHERE w.partner_id = $1 AND w.status IN ('pending', 'approved', 'processing')
          AND NOT EXISTS (
            SELECT 1 FROM wallet_ledger wl
            WHERE wl.reference_number = w.id::text AND wl.transaction_type = 'WITHDRAWAL_SETTLED' AND LOWER(wl.status) IN ('released', 'approved', 'completed')
          )
      )
      SELECT 
        (C.val - D.val - H.val)::numeric(15,2) as expected_available
      FROM credits C, debits D, holds H
    `, [pId]);

    const walletAvailable = parseFloat(w.available_balance || 0);
    const expectedAvailable = parseFloat(audit ? audit.expected_available : 0);
    const diff = Math.abs(walletAvailable - expectedAvailable);

    const isPass = diff < 0.001;

    return {
      partnerId: pId,
      walletBalance: walletAvailable,
      ledgerBalance: expectedAvailable,
      difference: diff.toFixed(2),
      status: isPass ? 'PASS' : 'FAIL'
    };
  } finally {
    if (isInternal) client.release();
  }
};

// Credit money to Hold Balance (e.g. commission credit pending verification)
const creditHold = async (partnerId, amount, meta = {}, existingClient = null) => {
  const client = existingClient || await getClient();
  const isInternalTxn = !existingClient;
  try {
    if (isInternalTxn) await client.query('BEGIN');

    // Resolve partner profile ID in case user_id/code was passed
    const resolvedPartnerId = await resolvePartnerProfileId(client, partnerId);
    if (!resolvedPartnerId) {
      logger.warn(`[WALLET_SERVICE] creditHold skipped: Partner profile not found for identifier "${partnerId}"`);
      if (isInternalTxn) await client.query('COMMIT');
      return null;
    }

    // Get/ensure wallet
    let { rows: [wallet] } = await client.query(
      `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
      [resolvedPartnerId]
    );
    if (!wallet) {
      await client.query(
        `INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`,
        [resolvedPartnerId]
      );
      const result = await client.query(
        `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
        [resolvedPartnerId]
      );
      wallet = result.rows[0];
    }

    if (!wallet) {
      throw new Error(`Partner wallet record does not exist for partner_id: ${resolvedPartnerId}`);
    }

    // Insert into wallet_ledger
    let txnType = 'PERSONAL_COMMISSION';
    if (meta.reference_type === 'team_commission') txnType = 'TEAM_COMMISSION';
    if (meta.reference_type === 'referral_bonus') txnType = 'REFERRAL_BONUS';
    if (meta.reference_type === 'override_commission') txnType = 'OVERRIDE_COMMISSION';

    let productId = meta.product_id || null;
    let bankId = meta.bank_id || null;
    let appId = meta.application_id || null;

    if (!appId && meta.reference_id) {
      const { rows: [foundApp] } = await client.query(
        `SELECT id FROM applications WHERE id::text = $1::text OR app_number = $1::text LIMIT 1`,
        [String(meta.reference_id)]
      );
      if (foundApp) appId = foundApp.id;
    }

    if (!appId) {
      throw new Error(`Application ID (application_id) is required for commission transaction type "${txnType}".`);
    }

    if (appId) {
      // ── Duplicate Credit Protection Guard ──────────────────────
      const { rows: existingTxns } = await client.query(
        `SELECT id FROM wallet_ledger WHERE application_id = $1 AND transaction_type = $2 AND partner_id = $3 LIMIT 1`,
        [appId, txnType, resolvedPartnerId]
      );
      if (existingTxns.length > 0) {
        logger.info(`[DUPLICATE_COMMISSION_GUARD] Commission for application ${appId} (${txnType}) already credited to partner ${resolvedPartnerId}. Skipping duplicate.`);
        if (isInternalTxn) await client.query('COMMIT');
        return existingTxns[0];
      }

      const { rows: [app] } = await client.query(
        `SELECT product_id, bank_id FROM applications WHERE id = $1`,
        [appId]
      );
      if (app) {
        productId = app.product_id || productId;
        bankId = app.bank_id || bankId;
      }

      // Automatically transition application status to approved when commission is added to wallet.
      // The bank's own decision (final_status) is never replaced; "Commission Received" is our own text, not a decision.
      await client.query(`
        UPDATE applications a
        SET status = 'approved',
            final_status = CASE WHEN ${applicationDecisionSQL('a')} IS NULL OR final_status IN ('Commission Received', 'Commission Released') THEN 'approved' ELSE final_status END,
            approved_at = COALESCE(approved_at, NOW()),
            commission_released = TRUE,
            updated_at = NOW()
        WHERE id = $1
      `, [appId]);

      await client.query(`
        UPDATE leads 
        SET status = 'approved',
            pipeline_stage = 'approved',
            updated_at = NOW()
        WHERE application_id = $1 OR id = $1
      `, [appId]);
    }

    const { rows: [txn] } = await client.query(`
      INSERT INTO wallet_ledger (
        wallet_id, partner_id, application_id, transaction_type, credit, debit, description, reference_number, status, created_by, product_id, bank_id
      )
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::varchar, $5::numeric, 0, $6::text, $7::text, 'Pending Approval', $8::uuid, $9::uuid, $10::uuid
      WHERE NOT EXISTS (
        SELECT 1 FROM wallet_ledger
        WHERE application_id = $3::uuid
          AND transaction_type::text = $4::text
          AND partner_id = $2::uuid
          AND $3::uuid IS NOT NULL
      )
      RETURNING id
    `, [
      wallet.id, resolvedPartnerId, appId, txnType, amount, 
      meta.description || 'Commission credit pending approval', 
      meta.reference_id || appId || null,
      meta.processed_by || null,
      productId,
      bankId
    ]);

    if (!txn) {
      const { rows: [existing] } = await client.query(
        `SELECT id FROM wallet_ledger WHERE application_id = $1 AND transaction_type = $2 AND partner_id = $3 LIMIT 1`,
        [appId, txnType, resolvedPartnerId]
      );
      if (isInternalTxn) await client.query('COMMIT');
      logger.info(`creditHold: Duplicate commission credit blocked at DB level for app: ${appId}`);
      return existing || { alreadyCredited: true };
    }

    // Also sync to wallet_transactions
    let commissionType = 'personal';
    if (meta.reference_type === 'team_commission') commissionType = 'team';
    if (meta.reference_type === 'referral_bonus') commissionType = 'referral';
    if (meta.reference_type === 'override_commission') commissionType = 'override';

    const balanceBefore = parseFloat(wallet.available_balance || 0);
    const balanceAfter = balanceBefore;

    await syncTransactionTable(client, txn.id, wallet.id, resolvedPartnerId, meta.application_id || null, txnType, amount, balanceBefore, balanceAfter, 'Pending Approval', meta.description || 'Commission credit pending approval', meta.reference_type, meta.reference_id || meta.application_id || null, meta.processed_by || null, {
      product_id: meta.product_id || null,
      commission_type: commissionType,
      remarks: meta.remarks || null
    });

    await syncWalletBalance(resolvedPartnerId, client);

    if (isInternalTxn) await client.query('COMMIT');
    logger.info(`creditHold ₹${amount} (pending approval) for partner ${resolvedPartnerId}, txn: ${txn.id}`);
    notifyLedgerEntry('commission_on_hold', txn.id);
    return txn;
  } catch (err) {
    if (isInternalTxn) await client.query('ROLLBACK');
    logger.error('creditHold failed', err.message);
    throw err;
  } finally {
    if (isInternalTxn) client.release();
  }
};



// Deduct money from Available Balance (e.g. withdrawal request)
const debitAvailable = async (partnerId, amount, meta = {}, existingClient = null) => {
  const client = existingClient || await getClient();
  const isInternalTxn = !existingClient;
  try {
    if (isInternalTxn) await client.query('BEGIN');

    // Get wallet and check balance in PostgreSQL NUMERIC
    const { rows: [wallet] } = await client.query(
      `SELECT id, available_balance, (available_balance >= $2::numeric) as has_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
      [partnerId, amount]
    );
    if (!wallet) throw new Error('Wallet not found');
    if (!wallet.has_balance) {
      throw new Error(`Insufficient available balance. Available: ₹${wallet.available_balance}`);
    }

    let txnType = 'WITHDRAWAL';
    if (meta.reference_type === 'adjustment') txnType = 'ADJUSTMENT';

    // Log txn as pending or completed debit
    const status = meta.status || 'pending';
    const balanceBefore = parseFloat(wallet.available_balance || 0);
    const balanceAfter = balanceBefore - amount;

    const { rows: [txn] } = await client.query(`
      INSERT INTO wallet_ledger (
        wallet_id, partner_id, transaction_type, credit, debit, description, reference_number, status, created_by
      ) VALUES ($1, $2, $3, 0, $4, $5, $6, $7, $8)
      RETURNING id
    `, [
      wallet.id, partnerId, txnType, amount,
      meta.description || 'Withdrawal request debit',
      meta.reference_id || null, status,
      meta.processed_by || null
    ]);

    await syncTransactionTable(client, txn.id, wallet.id, partnerId, null, txnType, amount, balanceBefore, balanceAfter, status, meta.description || 'Withdrawal request debit', meta.reference_type, meta.reference_id || null, meta.processed_by || null, {
      remarks: meta.remarks || null
    });

    await syncWalletBalance(partnerId, client);

    if (isInternalTxn) await client.query('COMMIT');
    logger.info(`debitAvailable: Debited ₹${amount} from partner ${partnerId}, status: ${status}`);
    return txn;
  } catch (err) {
    if (isInternalTxn) await client.query('ROLLBACK');
    logger.error('debitAvailable failed', err.message);
    throw err;
  } finally {
    if (isInternalTxn) client.release();
  }
};

// Credit commission helper wrapper for application approval flow (supports ACID transactions)
const creditCommission = async (partnerId, applicationId, amount, description, userId, existingClient = null) => {
  const db = existingClient || { query };
  const resolvedPartnerId = await resolvePartnerProfileId(db, partnerId);
  if (!resolvedPartnerId) {
    logger.warn(`[COMMISSION_SERVICE] creditCommission skipped: Partner profile not found for identifier "${partnerId}"`);
    return null;
  }
  partnerId = resolvedPartnerId;

  const { rows: [app] } = await db.query(`
    SELECT a.*, p.name as product_name, p.category as product_category, b.name as bank_name
    FROM applications a
    JOIN products p ON p.id = a.product_id
    JOIN banks b ON b.id = p.bank_id
    WHERE a.id = $1
  `, [applicationId]);

  const { rows: [partner] } = await db.query(`
    SELECT parent_partner_id, first_name, last_name, partner_code FROM partner_profiles WHERE id = $1
  `, [partnerId]);

  const meta = {
    application_id: applicationId,
    product_id: app ? app.product_id : null,
    reference_type: 'commission',
    reference_id: applicationId,
    bank_name: app ? app.bank_name : null,
    product_type: app ? app.product_category : null,
    description: description,
    processed_by: userId
  };

  if (partner && partner.parent_partner_id && app) {
    const { rows: [rule] } = await db.query(`
      SELECT partner_percentage, parent_percentage
      FROM commission_rules
      WHERE product_id = $1 AND status = 'active'
      AND (effective_to IS NULL OR effective_to >= NOW())
      ORDER BY created_at DESC LIMIT 1
    `, [app.product_id]);

    let childPct = 90;
    let parentPct = 10;
    
    // Check if team member has custom commission rate set by parent partner
    const { rows: [memberProfile] } = await db.query(`
      SELECT commission_rate FROM partner_profiles WHERE id::text = $1::text OR user_id::text = $1::text
    `, [partnerId]);

    if (memberProfile && memberProfile.commission_rate !== null && memberProfile.commission_rate !== undefined) {
      childPct = parseFloat(memberProfile.commission_rate);
      parentPct = parseFloat((100 - childPct).toFixed(2));
    } else if (rule) {
      childPct = parseFloat(rule.partner_percentage);
      parentPct = parseFloat(rule.parent_percentage);
    } else {
      const { rows: settingsRows } = await db.query(`
        SELECT key, value FROM system_settings WHERE key IN ('team_commission_child_pct', 'team_commission_parent_pct')
      `);
      settingsRows.forEach(row => {
        if (row.key === 'team_commission_child_pct') childPct = parseFloat(row.value);
        if (row.key === 'team_commission_parent_pct') parentPct = parseFloat(row.value);
      });
    }

    const { rows: [calcSplit] } = await db.query(`
      SELECT 
        ROUND(($1::numeric * ($2::numeric / 100.0)), 2)::numeric(15,2) as child_amount,
        ROUND(($1::numeric * ($3::numeric / 100.0)), 2)::numeric(15,2) as parent_amount
    `, [amount, childPct, parentPct]);

    const childAmount = calcSplit ? calcSplit.child_amount : '0.00';
    const parentAmount = calcSplit ? calcSplit.parent_amount : '0.00';

    const childMeta = {
      ...meta,
      description: `${description} (Child ${childPct}%)`
    };
    const childTxn = await creditHold(partnerId, childAmount, childMeta, existingClient);

    const parentMeta = {
      ...meta,
      reference_type: 'team_commission',
      description: `Team Commission from ${partner.first_name} ${partner.last_name || ''} (${partner.partner_code}) - Parent ${parentPct}%`
    };
    await creditHold(partner.parent_partner_id, parentAmount, parentMeta, existingClient);

    try {
      const { rows: [parentUser] } = await db.query(`SELECT user_id FROM partner_profiles WHERE id = $1`, [partner.parent_partner_id]);
      if (parentUser) {
        const { createNotification } = require('../notifications/service.js');
        await createNotification(
          parentUser.user_id,
          'Team Member Earned Commission',
          `Your team member ${partner.first_name} earned commission. Your team split of ₹${parentAmount} has been credited (on hold).`,
          'success'
        );
      }
    } catch (notifyErr) {
      logger.error('Failed to notify parent of team commission split:', notifyErr.message);
    }

    return childTxn;
  } else {
    return creditHold(partnerId, amount, meta, existingClient);
  }
};

// Release money from Hold Balance to Available Balance (Approved commission)
const releaseHold = async (partnerId, amount, meta = {}, existingClient = null) => {
  const client = existingClient || await getClient();
  const isInternalTxn = !existingClient;
  try {
    if (isInternalTxn) await client.query('BEGIN');

    // Resolve partner profile ID
    const resolvedPartnerId = await resolvePartnerProfileId(client, partnerId);
    if (!resolvedPartnerId) {
      logger.warn(`[WALLET_SERVICE] releaseHold skipped: Partner profile not found for identifier "${partnerId}"`);
      if (isInternalTxn) await client.query('COMMIT');
      return null;
    }

    // Get/ensure wallet
    let { rows: [wallet] } = await client.query(
      `SELECT id, available_balance, hold_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
      [resolvedPartnerId]
    );
    if (!wallet) {
      await client.query(
        `INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`,
        [resolvedPartnerId]
      );
      const result = await client.query(
        `SELECT id, available_balance, hold_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
        [resolvedPartnerId]
      );
      wallet = result.rows[0];
    }

    if (!wallet) {
      throw new Error(`Partner wallet not found for partner_id: ${resolvedPartnerId}`);
    }

    const txnType = 'COMMISSION_RELEASE';
    const status = 'Released';
    const numAmount = amount;
    const balanceBefore = wallet.available_balance || '0.00';
    const { rows: [calc] } = await client.query(
      `SELECT ($1::numeric + $2::numeric)::numeric(15,2) as balance_after`,
      [balanceBefore, amount]
    );
    const balanceAfter = calc ? calc.balance_after : balanceBefore;

    let txnIdToReturn = meta.txn_id || null;

    // Unify decision gate with commission_decisions table if txn_id is provided
    if (meta.txn_id) {
      const { rows: [decisionRow] } = await client.query(`
        INSERT INTO commission_decisions (commission_ledger_id, decision, decided_by, remarks)
        VALUES ($1, 'RELEASED', $2, $3)
        ON CONFLICT (commission_ledger_id) DO NOTHING
        RETURNING *
      `, [meta.txn_id, meta.processed_by || null, meta.description || 'Automated Hold Release']);

      if (!decisionRow) {
        if (isInternalTxn) await client.query('COMMIT');
        logger.info(`releaseHold: Commission ledger ${meta.txn_id} already decided in commission_decisions gate. Skipping.`);
        return { alreadyReleased: true, id: meta.txn_id, net_amount: numAmount, tds: 0 };
      }
    }

    // Append-Only Financial Event with Idempotency Guard (Zero UPDATE on historical rows)
    const refNum = meta.reference_id || (meta.txn_id ? String(meta.txn_id) : null);
    let appId = meta.application_id || null;

    if (!appId && (meta.txn_id || refNum)) {
      const targetRef = meta.txn_id || refNum;
      const { rows: [prevLedger] } = await client.query(
        `SELECT application_id FROM wallet_ledger WHERE (id::text = $1::text OR reference_number = $1::text) AND application_id IS NOT NULL LIMIT 1`,
        [String(targetRef)]
      );
      if (prevLedger) appId = prevLedger.application_id;
    }

    if (!appId && refNum) {
      const { rows: [foundApp] } = await client.query(
        `SELECT id FROM applications WHERE id::text = $1::text OR app_number = $1::text LIMIT 1`,
        [String(refNum)]
      );
      if (foundApp) appId = foundApp.id;
    }

    if (!appId) {
      throw new Error(`Application ID (application_id) is required for commission release transaction.`);
    }

    const { rows: [txn] } = await client.query(`
      INSERT INTO wallet_ledger (
        wallet_id, partner_id, application_id, transaction_type, credit, debit, description, reference_number, status, created_by
      )
      SELECT $1::uuid, $2::uuid, $7::uuid, 'COMMISSION_RELEASE'::varchar, $3::numeric, 0, $4::text, $5::text, 'Released', $6::uuid
      WHERE NOT EXISTS (
        SELECT 1 FROM wallet_ledger
        WHERE transaction_type::text = 'COMMISSION_RELEASE'
          AND reference_number = $5::text
          AND $5::text IS NOT NULL
      )
      RETURNING id
    `, [
      wallet.id, resolvedPartnerId, numAmount,
      meta.description || (meta.txn_id ? `Commission release for hold txn #${meta.txn_id}` : 'Commission release to available balance'),
      refNum,
      meta.processed_by || null,
      appId
    ]);

    if (!txn) {
      const { rows: [existing] } = await client.query(
        `SELECT id FROM wallet_ledger WHERE transaction_type = 'COMMISSION_RELEASE' AND reference_number = $1 LIMIT 1`,
        [refNum]
      );
      if (isInternalTxn) await client.query('COMMIT');
      logger.info(`releaseHold: Commission already released for ref: ${refNum}`);
      return { alreadyReleased: true, id: existing?.id || meta.txn_id || null, net_amount: numAmount, tds: 0 };
    }

    txnIdToReturn = txn.id;

    // Close the originating pending hold row(s) so hold_balance is released
    // exactly once. 'Hold Released' is intentionally outside both the pending
    // set (hold_stats) and the released/approved/completed set (credit_stats) —
    // the COMMISSION_RELEASE entry above is the single counted credit.
    if (meta.txn_id) {
      await client.query(`
        UPDATE wallet_ledger SET status = 'Hold Released', updated_at = NOW()
        WHERE id::text = $1::text AND LOWER(status) IN ('pending', 'pending approval')
      `, [String(meta.txn_id)]);
    } else if (appId) {
      await client.query(`
        UPDATE wallet_ledger SET status = 'Hold Released', updated_at = NOW()
        WHERE partner_id = $1::uuid AND application_id = $2::uuid
          AND LOWER(status) IN ('pending', 'pending approval')
          AND transaction_type IN ('PERSONAL_COMMISSION', 'TEAM_COMMISSION', 'OVERRIDE_COMMISSION', 'REFERRAL_BONUS')
          AND credit = $3::numeric
      `, [resolvedPartnerId, appId, numAmount]);
    }

    await syncTransactionTable(client, txn.id, wallet.id, resolvedPartnerId, meta.application_id || null, txnType, numAmount, balanceBefore, balanceAfter, status, meta.description || 'Commission release to available balance', meta.reference_type || 'hold_release', meta.reference_id || null, meta.processed_by || null, {
      remarks: meta.remarks || null
    });

    await syncWalletBalance(resolvedPartnerId, client);

    if (isInternalTxn) await client.query('COMMIT');
    logger.info(`releaseHold: Released ₹${numAmount} to available balance for partner ${resolvedPartnerId}`);
    notifyLedgerEntry('commission_credited', txn.id);
    return { id: txnIdToReturn, net_amount: numAmount, tds: 0 };
  } catch (err) {
    if (isInternalTxn) await client.query('ROLLBACK');
    logger.error('releaseHold failed', err.message);
    throw err;
  } finally {
    if (isInternalTxn) client.release();
  }
};

// Release commission helper wrapper for matured releases scheduler
const releaseCommission = async (partnerId, walletId, txnId, amount) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // 1. Lock the wallet_ledger row and check status to prevent concurrent releases
    const { rows: [txn] } = await client.query(
      `SELECT status FROM wallet_ledger WHERE id::text = $1::text FOR UPDATE`,
      [String(txnId)]
    );

    // creditHold stores the status as 'Pending Approval' (mixed case) — a
    // case-sensitive 'pending' check here made the matured-commission
    // scheduler a silent no-op.
    if (!txn || !['pending', 'pending approval'].includes(String(txn.status || '').toLowerCase())) {
      await client.query('ROLLBACK');
      logger.info(`Commission transaction ${txnId} is already processed or not found.`);
      return;
    }

    const meta = {
      txn_id: txnId,
      reference_type: 'commission_release',
      reference_id: txnId
    };

    // Pass the active transaction client to releaseHold to execute within transaction
    await releaseHold(partnerId, amount, meta, client);

    await client.query(`
      UPDATE applications SET commission_status = 'approved' 
      WHERE id::text = (SELECT application_id::text FROM wallet_ledger WHERE id::text = $1::text)
    `, [String(txnId)]);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    try { client.release(); } catch (_) {}
  }
};

// Process withdrawal request
const withdrawalError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const inTransaction = async (work) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
};

// Locks the wallet, then the request: the same order everywhere, so two actions cannot deadlock
const lockWithdrawal = async (client, withdrawalId) => {
  await client.query(
    `SELECT id FROM partner_wallets
     WHERE partner_id = (SELECT partner_id FROM wallet_withdrawals WHERE id::text = $1) FOR UPDATE`,
    [String(withdrawalId)]
  );
  const { rows: [wr] } = await client.query(
    `SELECT wr.*, w.id AS wallet_id,
            COALESCE(wr.payout_started_at > NOW() - INTERVAL '2 minutes', false) AS payout_in_flight
     FROM wallet_withdrawals wr
     JOIN partner_wallets w ON w.partner_id = wr.partner_id
     WHERE wr.id::text = $1 FOR UPDATE OF wr`,
    [String(withdrawalId)]
  );
  if (!wr) throw withdrawalError('Withdrawal request not found', 404);
  return wr;
};

const addWithdrawalEvent = (client, withdrawalId, status, remarks, changedBy = null) => client.query(
  `INSERT INTO wallet_withdrawal_events (withdrawal_id, status, remarks, changed_by) VALUES ($1, $2, $3, $4)`,
  [withdrawalId, status, remarks, changedBy]
);

// Books the one debit for a paid withdrawal. The caller holds the row lock and updates the request status.
const bookSettlement = async (client, wr, { reference, paymentMode, description, processedBy = null }) => {
  await client.query(`
    INSERT INTO wallet_ledger (
      wallet_id, partner_id, transaction_type, credit, debit, description, reference_number, status, created_by
    )
    SELECT $1::uuid, $2::uuid, 'WITHDRAWAL_SETTLED'::varchar, 0, $3::numeric, $4::text, $5::text, 'Released'::varchar, $6::uuid
    WHERE NOT EXISTS (
      SELECT 1 FROM wallet_ledger
      WHERE transaction_type = 'WITHDRAWAL_SETTLED'
        AND reference_number = $5::text
        AND LOWER(status) IN ('released', 'approved', 'completed')
    )
  `, [wr.wallet_id, wr.partner_id, wr.amount, description, String(wr.id), processedBy]);

  await client.query(`
    INSERT INTO partner_settlements (withdrawal_id, partner_id, payment_mode, utr_number, settled_at, status)
    VALUES ($1, $2, $3, $4, NOW(), 'completed')
    ON CONFLICT (withdrawal_id) DO NOTHING
  `, [wr.id, wr.partner_id, paymentMode, reference]);

  await addWithdrawalEvent(client, wr.id, 'RAZORPAY_PAYOUT_SUCCESS', `Paid. Bank reference: ${reference}`, processedBy);
};

const approveWithdrawal = (withdrawalId, processedBy, adminNote) => inTransaction(async (client) => {
  const wr = await lockWithdrawal(client, withdrawalId);
  if (wr.status !== 'pending') throw withdrawalError('Withdrawal request must be pending to approve');
  // Approval alone does not settle funds: the amount stays locked until the payout is booked
  await client.query(`
    UPDATE wallet_withdrawals SET
      status = 'approved', approved_by = $1, approved_at = NOW(), processed_by = $1, processed_at = NOW(),
      admin_note = $2, updated_at = NOW()
    WHERE id = $3
  `, [processedBy, adminNote, wr.id]);
  await addWithdrawalEvent(client, wr.id, 'WITHDRAWAL_APPROVED', adminNote || 'Approved by Super Admin', processedBy);
  await syncWalletBalance(wr.partner_id, client);
  return { wr, status: 'approved' };
});

const rejectWithdrawal = (withdrawalId, processedBy, rejectionReason, adminNote) => inTransaction(async (client) => {
  const wr = await lockWithdrawal(client, withdrawalId);
  if (wr.status === 'processing') {
    // Rejecting now would return the money to the wallet while the bank may still pay it out
    throw withdrawalError('This payout was already sent to the bank, so it cannot be rejected. Wait for the bank result.');
  }
  if (!['pending', 'approved', 'failed'].includes(wr.status)) {
    throw withdrawalError(`Cannot reject withdrawal in status: ${wr.status}`);
  }
  const reason = rejectionReason || 'Rejected by Admin';

  // Refund only if a settlement debit was actually booked, otherwise this would mint balance
  await client.query(`
    INSERT INTO wallet_ledger (
      wallet_id, partner_id, transaction_type, credit, debit, description, reference_number, status, created_by
    )
    SELECT $1::uuid, $2::uuid, 'REVERSAL'::varchar, $3::numeric, 0, $4::text, $5::text, 'Released'::varchar, $6::uuid
    WHERE EXISTS (
      SELECT 1 FROM wallet_ledger
      WHERE transaction_type = 'WITHDRAWAL_SETTLED'
        AND reference_number = $5::text
        AND LOWER(status) IN ('released', 'approved', 'completed')
    )
  `, [
    wr.wallet_id, wr.partner_id, wr.amount,
    `Withdrawal rejected - Reason: ${reason} - Amount restored to available balance`,
    String(wr.id), processedBy
  ]);
  await client.query(`
    UPDATE wallet_withdrawals SET
      status = 'rejected', rejection_reason = $1, processed_by = $2, processed_at = NOW(),
      admin_note = $3, updated_at = NOW()
    WHERE id = $4
  `, [reason, processedBy, adminNote, wr.id]);
  await addWithdrawalEvent(client, wr.id, 'WITHDRAWAL_REJECTED', `Rejection reason: ${reason}`, processedBy);
  await syncWalletBalance(wr.partner_id, client);
  return { wr, status: 'rejected' };
});

// The admin already paid outside the platform and records the bank reference
const recordManualPayout = (withdrawalId, processedBy, utr, adminNote) => inTransaction(async (client) => {
  const wr = await lockWithdrawal(client, withdrawalId);
  if (!['pending', 'approved', 'processing'].includes(wr.status)) {
    throw withdrawalError(`Cannot transfer withdrawal in status: ${wr.status}`);
  }
  if (wr.status === 'processing' && wr.payout_in_flight && !wr.razorpay_payout_id) {
    throw withdrawalError('A payout for this request is being sent right now. Try again in 2 minutes.', 409);
  }
  await client.query(`
    UPDATE wallet_withdrawals SET
      status = 'transferred', utr = $1, transferred_by = $2, transferred_at = NOW(), admin_note = $3, updated_at = NOW()
    WHERE id = $4
  `, [utr, processedBy, adminNote, wr.id]);
  await bookSettlement(client, wr, {
    reference: utr, paymentMode: 'Bank Transfer', processedBy,
    description: `Withdrawal payout settled - UTR: ${utr}`
  });
  await syncWalletBalance(wr.partner_id, client);
  return { wr, status: 'transferred', utr };
});

/**
 * Pays a withdrawal through RazorpayX.
 * 1. Claim the request in a transaction, so a second click or a second admin is refused.
 * 2. Call the bank with no transaction open. The request id is the idempotency key,
 *    so repeating the call after a lost reply returns the same payout instead of paying again.
 * 3. Store the result and book the debit in one transaction.
 */
const payWithdrawal = async (withdrawalId, processedBy, adminNote, payoutOptions) => {
  const { wr, bank, owner, isRepeat } = await inTransaction(async (client) => {
    const row = await lockWithdrawal(client, withdrawalId);
    const repeat = row.status === 'processing';
    if (repeat && row.razorpay_payout_id) {
      throw withdrawalError('This payout was already sent. It will show as paid when the bank confirms it.', 409);
    }
    if (repeat && row.payout_in_flight) {
      throw withdrawalError('A payout for this request is being sent right now. Try again in 2 minutes.', 409);
    }
    if (!repeat && !['pending', 'approved'].includes(row.status)) {
      throw withdrawalError(`Cannot transfer withdrawal in status: ${row.status}`);
    }

    const { rows: [ownerRow] } = await client.query(
      `SELECT ap.first_name, ap.last_name, COALESCE(u.mobile, '') AS mobile, COALESCE(u.email, '') AS email, ap.id, ap.user_id
       FROM partner_profiles ap
       LEFT JOIN users u ON u.id = ap.user_id
       WHERE ap.id = $1`,
      [row.partner_id]
    );
    const { rows: [bankRow] } = await client.query(
      `SELECT id, bank_name, account_number, ifsc_code, account_holder_name FROM partner_bank_details
       WHERE partner_id = $1 AND ($2::uuid IS NULL OR id = $2::uuid) ORDER BY is_primary DESC LIMIT 1`,
      [row.partner_id, row.bank_account_id || null]
    );
    if (!bankRow) throw withdrawalError('This account has not registered bank details');

    // Pay the account shown on the request, even if the owner edited their bank details afterwards
    let accountNumber = row.account_number || bankRow.account_number;
    if (accountNumber && accountNumber.includes(':')) {
      const { decrypt } = require('../../utils/helpers/crypto');
      accountNumber = decrypt(accountNumber);
    }
    const ifsc = row.ifsc_code || bankRow.ifsc_code;
    if (!accountNumber || !ifsc) {
      throw withdrawalError('A bank account number and IFSC are needed to pay this request. UPI-only accounts cannot be paid here.');
    }

    await client.query(`
      UPDATE wallet_withdrawals SET
        status = 'processing', payout_started_at = NOW(),
        approved_by = COALESCE(approved_by, $1), approved_at = COALESCE(approved_at, NOW()),
        processed_by = $1, processed_at = NOW(), admin_note = COALESCE($2, admin_note),
        bank_account_id = $3, updated_at = NOW()
      WHERE id = $4
    `, [processedBy, adminNote, bankRow.id, row.id]);
    await addWithdrawalEvent(client, row.id, 'RAZORPAY_PAYOUT_PROCESSING', repeat ? 'Checking the earlier payout with the bank' : 'Payout started', processedBy);
    await syncWalletBalance(row.partner_id, client);
    return { wr: row, owner: ownerRow, isRepeat: repeat, bank: { ...bankRow, account_number: accountNumber, ifsc_code: ifsc } };
  });

  const { createRazorpayContact, createRazorpayFundAccount, createRazorpayPayout } = require('../../utils/helpers/razorpay');
  // TDS is withheld, so only the net amount goes to the bank. The wallet is debited the full amount.
  const payable = Number(wr.net_amount) > 0 ? Number(wr.net_amount) : Number(wr.amount);

  let payout;
  try {
    let contactId = wr.razorpay_contact_id;
    let fundAccountId = wr.razorpay_fund_account_id;
    if (!fundAccountId) {
      if (!contactId) contactId = (await createRazorpayContact(owner, wr.id)).id;
      fundAccountId = (await createRazorpayFundAccount(contactId, bank, wr.id)).id;
      // Stored before paying: a repeat call must send exactly the same details
      await query(
        `UPDATE wallet_withdrawals SET razorpay_contact_id = $1, razorpay_fund_account_id = $2 WHERE id = $3`,
        [contactId, fundAccountId, wr.id]
      );
    }
    payout = await createRazorpayPayout(fundAccountId, payable, wr.id, payoutOptions);
  } catch (err) {
    // Give the request back only when the bank certainly did not pay
    const notPaid = !isRepeat && !err.payoutUnknown;
    await inTransaction(async (client) => {
      const current = await lockWithdrawal(client, wr.id);
      if (current.status !== 'processing') return; // the webhook already decided it
      await client.query(
        `UPDATE wallet_withdrawals SET status = $1, failure_reason = $2, updated_at = NOW() WHERE id = $3`,
        [notPaid ? 'approved' : 'processing', err.message, wr.id]
      );
      await addWithdrawalEvent(client, wr.id, notPaid ? 'RAZORPAY_PAYOUT_FAILED' : 'RAZORPAY_PAYOUT_UNKNOWN', err.message, processedBy);
      await syncWalletBalance(wr.partner_id, client);
    });
    throw withdrawalError(notPaid
      ? `Payout not sent: ${err.message}`
      : 'The bank did not confirm this payout. It stays in processing so it cannot be paid twice. Press Pay again in 2 minutes to check it.', 502);
  }

  const reference = payout.utr || payout.id;
  const outcome = payout.status === 'processed' ? 'transferred'
    : ['reversed', 'failed', 'rejected', 'cancelled'].includes(payout.status) ? 'failed'
      : 'processing';

  return inTransaction(async (client) => {
    const current = await lockWithdrawal(client, wr.id);
    const decided = current.status !== 'processing'; // the webhook can arrive before this reply is stored
    const status = decided ? current.status : outcome;
    await client.query(`
      UPDATE wallet_withdrawals SET
        status = $1::varchar, razorpay_payout_id = $2, utr = COALESCE($3, utr), bank_reference = COALESCE($4, bank_reference),
        transferred_by = $5, transferred_at = CASE WHEN $1::varchar = 'transferred' THEN COALESCE(transferred_at, NOW()) ELSE transferred_at END,
        failure_reason = CASE WHEN $1::varchar = 'failed' THEN COALESCE($6, failure_reason) ELSE NULL END, updated_at = NOW()
      WHERE id = $7
    `, [status, payout.id, payout.utr || null, payout.bank_reference || null, processedBy, payout.failure_reason || null, wr.id]);

    if (!decided && status === 'transferred') {
      await bookSettlement(client, current, {
        reference, paymentMode: 'RazorpayX Payout', processedBy,
        description: `Withdrawal payout transferred - UTR: ${reference}`
      });
    } else if (!decided && status === 'failed') {
      await addWithdrawalEvent(client, wr.id, 'RAZORPAY_PAYOUT_FAILED', `Payout failed: ${payout.failure_reason || 'Processing failed'}`, processedBy);
    }
    await syncWalletBalance(wr.partner_id, client);
    return { wr: current, status, utr: reference, decidedByWebhook: decided };
  });
};

const WITHDRAWAL_MESSAGES = { approved: 'withdrawal_approved', transferred: 'withdrawal_paid', rejected: 'withdrawal_rejected', failed: 'withdrawal_failed' };

const notifyWithdrawalOutcome = async ({ wr, status, utr, decidedByWebhook }, rejectionReason) => {
  // The bank's webhook sends its own message when it settles the request first
  if (WITHDRAWAL_MESSAGES[status] && !decidedByWebhook) notifyWithdrawal(WITHDRAWAL_MESSAGES[status], wr.id);
  if (!['approved', 'rejected', 'transferred'].includes(status)) return;
  try {
    const { rows: [owner] } = await query(
      `SELECT ap.first_name, u.id AS user_id, u.mobile
       FROM partner_profiles ap JOIN users u ON u.id = ap.user_id WHERE ap.id = $1`,
      [wr.partner_id]
    );
    if (!owner) return;
    const sms = require('../../services/sms/sms.service');
    const smsFailed = (e) => logger.error(`Withdrawal SMS failed: ${e.message}`);
    if (status === 'rejected') {
      await notify.withdrawalRejected(owner.user_id, wr.amount, rejectionReason);
      if (owner.mobile) sms.sendWithdrawalFailedSms(owner.mobile, owner.first_name, wr.amount).catch(smsFailed);
    } else {
      await notify.withdrawalApproved(owner.user_id, wr.amount);
      if (status === 'transferred' && owner.mobile) {
        sms.sendPayoutReceiptSms(owner.mobile, owner.first_name, wr.net_amount || wr.amount, utr).catch(smsFailed);
      }
    }
  } catch (e) {
    logger.error('Withdrawal notify failed', { error: e.message });
  }
};

const processWithdrawal = async (withdrawalId, action, processedBy, utrNumber = null, rejectionReason = null, adminNote = null, payoutOptions = {}) => {
  try {
    let result;
    if (action === 'approve') result = await approveWithdrawal(withdrawalId, processedBy, adminNote);
    else if (action === 'reject') result = await rejectWithdrawal(withdrawalId, processedBy, rejectionReason, adminNote);
    else if (utrNumber) result = await recordManualPayout(withdrawalId, processedBy, utrNumber, adminNote);
    else if (action === 'transfer') result = await payWithdrawal(withdrawalId, processedBy, adminNote, payoutOptions);
    else throw withdrawalError(`Unknown withdrawal action: ${action}`);

    await notifyWithdrawalOutcome(result, rejectionReason);
    logger.info(`Withdrawal ${withdrawalId} action: ${action}, status: ${result.status}`);
    return { success: true, status: result.status, utr: result.utr || null };
  } catch (err) {
    logger.error('processWithdrawal failed', err.message);
    throw err;
  }
};

// Get full wallet summary for a Partner
const getWalletSummary = async (partnerId) => {
  // Resolve actual partner profile ID if user_id, code, or name was passed
  const searchStr = (partnerId || '').toString().trim();
  let { rows: [partner] } = await query(
    `SELECT id, user_id FROM partner_profiles 
     WHERE id::text = $1 
        OR user_id::text = $1 
        OR partner_code ILIKE $1 
        OR TRIM(CONCAT(first_name, ' ', last_name)) ILIKE $1`,
    [searchStr]
  );
  if (!partner) {
    // Fallback: employees / team members may not have partner_profiles —
    // their wallet can be keyed by users.id directly.
    const { rows: [userRow] } = await query(
      `SELECT id FROM users WHERE id::text = $1 OR employee_id ILIKE $1 LIMIT 1`,
      [searchStr]
    );
    if (!userRow) return null;
    partner = { id: userRow.id, user_id: userRow.id };
  }

  const actualPartnerId = partner.id;
  const hasProfile = actualPartnerId !== partner.user_id;
  // Wallets/ledger rows may be keyed by either partner_profiles.id or users.id —
  // query both so balances aren't missed.
  const ownerIds = [...new Set([actualPartnerId, partner.user_id].filter(Boolean).map(String))];

  let { rows: [wallet] } = await query(`
    SELECT id, partner_id, total_earned, total_withdrawn, hold_balance, available_balance, pending_balance, withdrawn_balance, override_balance, locked_balance, last_updated
    FROM partner_wallets WHERE partner_id = ANY($1::uuid[])
    ORDER BY (available_balance + COALESCE(hold_balance,0) + COALESCE(total_earned,0)) DESC NULLS LAST
    LIMIT 1
  `, [ownerIds]);

  // An employee's wallet is opened by their first released incentive
  if (!wallet && !hasProfile) {
    return {
      id: null, partner_id: null, total_earned: 0, total_withdrawn: 0, hold_balance: 0, available_balance: 0,
      pending_balance: 0, withdrawn_balance: 0, override_balance: 0, locked_balance: 0, last_updated: null
    };
  }

  if (!wallet) {
    await query(`
      INSERT INTO partner_wallets (partner_id) VALUES ($1)
      ON CONFLICT (partner_id) DO NOTHING
    `, [actualPartnerId]);

    const retry = await query(`
      SELECT id, partner_id, total_earned, total_withdrawn, hold_balance, available_balance, pending_balance, withdrawn_balance, override_balance, locked_balance, last_updated
      FROM partner_wallets WHERE partner_id = $1
    `, [actualPartnerId]);
    wallet = retry.rows[0];
  }

  // Recalculate cached balances from wallet_ledger — the cache can drift to
  // zeros/stale values when ledger entries exist but sync was skipped.
  try {
    await syncWalletBalance(actualPartnerId, { query });
    const { rows: [fresh] } = await query(`
      SELECT id, partner_id, total_earned, total_withdrawn, hold_balance, available_balance, pending_balance, withdrawn_balance, override_balance, locked_balance, last_updated
      FROM partner_wallets WHERE partner_id = $1
    `, [wallet?.partner_id || actualPartnerId]);
    if (fresh) wallet = fresh;
  } catch (syncErr) {
    // Non-fatal — return whatever cached row we have
  }

  return wallet;
};

// Release matured commissions scheduler check (Product-based dynamic hold period)
const releaseMaturedCommissions = async () => {
  try {
    const { rows } = await query(`
      SELECT l.id, l.wallet_id, l.credit as amount, l.partner_id
      FROM wallet_ledger l
      LEFT JOIN products p ON p.id = l.product_id
      WHERE LOWER(l.status) IN ('pending approval', 'pending') 
        AND (l.transaction_type = 'PERSONAL_COMMISSION' OR l.transaction_type = 'TEAM_COMMISSION' OR l.transaction_type = 'OVERRIDE_COMMISSION') 
        AND l.created_at <= NOW() - (COALESCE((to_jsonb(p)->>'commission_release_days')::int, 7) || ' days')::interval
        AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.id = l.application_id AND ${employeeApplicationSql('a')}) -- employees earn an incentive instead
    `);
    if (rows.length > 0) {
      logger.info(`Releasing ${rows.length} matured commission transaction(s)...`);
      for (const txn of rows) {
        await releaseCommission(txn.partner_id, txn.wallet_id, txn.id, txn.amount);
      }
    }
  } catch (err) {
    logger.error('releaseMaturedCommissions failed', { error: err.message });
  }
};

// Admin override to adjust a partner's wallet
const adminAdjustWallet = async (partnerId, amount, txnType, description, processedBy) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // Resolve canonical partner_profiles.id safely from UUID, partner_code, or full name
    const searchStr = (partnerId || '').toString().trim();
    let resolvedPartnerId = null;

    const { rows: [pRec] } = await client.query(
      `SELECT id FROM partner_profiles 
       WHERE id::text = $1 
          OR user_id::text = $1 
          OR partner_code ILIKE $1 
          OR TRIM(CONCAT(first_name, ' ', last_name)) ILIKE $1 
       LIMIT 1`,
      [searchStr]
    );

    if (pRec) {
      resolvedPartnerId = pRec.id;
    } else {
      // Search users table by full name, email, mobile, or ID
      const { rows: [uRec] } = await client.query(
        `SELECT id, full_name FROM users 
         WHERE id::text = $1 
            OR TRIM(full_name) ILIKE $1 
            OR email ILIKE $1 
            OR mobile = $1 
         LIMIT 1`,
        [searchStr]
      );

      if (uRec) {
        const { rows: [existingP] } = await client.query(
          `SELECT id FROM partner_profiles WHERE user_id = $1 LIMIT 1`,
          [uRec.id]
        );
        if (existingP) {
          resolvedPartnerId = existingP.id;
        } else {
          const partnerCode = 'SYS' + String(Math.floor(10000 + Math.random() * 90000));
          const { rows: [newP] } = await client.query(`
            INSERT INTO partner_profiles (user_id, partner_code, first_name, last_name, status, kyc_status)
            VALUES ($1, $2, $3, $4, 'active', 'approved')
            RETURNING id
          `, [uRec.id, partnerCode, ...splitFullName(uRec.full_name, 'Admin', 'System')]);
          resolvedPartnerId = newP.id;
        }
      } else {
        throw new Error(`Partner not found for identifier: "${searchStr}"`);
      }
    }

    partnerId = resolvedPartnerId;

    // Get/ensure wallet
    let { rows: [wallet] } = await client.query(
      `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
      [partnerId]
    );
    if (!wallet) {
      await client.query(`INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`, [partnerId]);
      const result = await client.query(
        `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
        [partnerId]
      );
      wallet = result.rows[0];
    }

    if (txnType === 'debit') {
      if (parseFloat(wallet.available_balance) < amount) {
        throw new Error(`Account has low balance. Insufficient available balance for debit adjustment. Available: ₹${wallet.available_balance}`);
      }
    } else if (txnType !== 'credit') {
      throw new Error(`Invalid transaction type: ${txnType}`);
    }

    // Log transaction in wallet_ledger
    const { rows: [txn] } = await client.query(`
      INSERT INTO wallet_ledger (
        wallet_id, partner_id, transaction_type, credit, debit, description, status, created_by
      ) VALUES ($1, $2, 'ADJUSTMENT', $3, $4, $5, 'completed', $6)
      RETURNING id
    `, [
      wallet.id, partnerId, 
      txnType === 'credit' ? amount : 0, 
      txnType === 'debit' ? amount : 0, 
          description || 'Manual Adjustment', 
      processedBy
    ]);

    const balanceBefore = parseFloat(wallet.available_balance || 0);
    const balanceAfter = txnType === 'credit' ? (balanceBefore + amount) : (balanceBefore - amount);

    await syncTransactionTable(client, txn.id, wallet.id, partnerId, null, 'ADJUSTMENT', amount, balanceBefore, balanceAfter, 'completed', description || 'Manual Adjustment', 'adjustment', null, processedBy, {
      remarks: description
    });

    await syncWalletBalance(partnerId, client);

    await client.query('COMMIT');
    logger.info(`adminAdjustWallet: Manually adjusted partner ${partnerId} wallet (type: ${txnType}, amount: ₹${amount})`);
    return txn;
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('adminAdjustWallet failed', err.message);
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Create Immutable Ledger Entry & Update Partner Wallet Atomically
 */
const createImmutableLedgerEntry = async (partnerId, data, clientParam = null) => {
  const client = clientParam || await getClient();
  const isOuterClient = Boolean(clientParam);

  try {
    if (!isOuterClient) await client.query('BEGIN');

    await ensureWallet(partnerId, client);

    const {
      transaction_type, credit = 0, debit = 0, reference_number = null,
      description = '', product_id = null, lead_id = null, application_id = null,
      customer_name = null, remarks = null
    } = data;

    const numCredit = parseFloat(credit || 0);
    const numDebit = parseFloat(debit || 0);

    // Read current balances
    const { rows: [wallet] } = await client.query(
      `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
      [partnerId]
    );
    if (!wallet) throw new Error('Wallet not found');

    const status = numCredit > 0 ? 'Pending Approval' : 'Released';

    // 1. Create Immutable Ledger Row
    const { rows: [ledger] } = await client.query(`
      INSERT INTO wallet_ledger (
        wallet_id, partner_id, transaction_type, credit, debit,
        reference_number, description, product_id, lead_id, application_id,
        customer_name, status, remarks
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING *
    `, [
      wallet.id, partnerId, transaction_type, numCredit, numDebit,
      reference_number, description, product_id, lead_id, application_id,
      customer_name, status, remarks
    ]);

    // 2. Sync to wallet_transactions
    let commissionType = 'personal';
    if (transaction_type === 'TEAM_COMMISSION') commissionType = 'team';
    if (transaction_type === 'REFERRAL_BONUS') commissionType = 'referral';
    if (transaction_type === 'OVERRIDE_COMMISSION') commissionType = 'override';

    const balanceBefore = parseFloat(wallet.available_balance || 0);
    const balanceAfter = numCredit > 0 ? balanceBefore : (balanceBefore - numDebit);

    await syncTransactionTable(
      client, ledger.id, wallet.id, partnerId, application_id, transaction_type,
      numCredit > 0 ? numCredit : numDebit, balanceBefore, balanceAfter,
      status, description, transaction_type === 'TEAM_COMMISSION' ? 'team_commission' : 'commission',
      reference_number || application_id, null, {
        product_id,
        commission_type: commissionType,
        remarks
      }
    );

    // 3. Atomically Update Wallet Totals
    await syncWalletBalance(partnerId, client);

    if (!isOuterClient) await client.query('COMMIT');
    return ledger;
  } catch (err) {
    if (!isOuterClient) await client.query('ROLLBACK');
    logger.error(`Failed to create immutable ledger entry for partner ${partnerId}:`, err);
    throw err;
  } finally {
    if (!isOuterClient) client.release();
  }
};



/**
 * Send Withdrawal OTP
 */
const sendWithdrawalOTP = async (partnerId, amount) => {
  const crypto = require('crypto');
  const otpCode = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  // Hash OTP prior to storage
  const hashedOtp = crypto.createHash('sha256').update(otpCode).digest('hex');

  await query(`
    INSERT INTO wallet_withdrawals (partner_id, amount, status, otp_code, otp_expires_at)
    VALUES ($1, $2, 'otp_pending', $3, $4)
  `, [partnerId, amount, hashedOtp, expiresAt]);

  logger.info(`Withdrawal OTP generated and dispatched for partner ${partnerId}`);

  // Send notification to partner
  await notify.partner(
    partnerId,
    '🔐 Withdrawal Security OTP',
    `Your OTP for ₹${amount.toLocaleString()} payout request is: ${otpCode}. Valid for 10 minutes.`,
    { type: 'WITHDRAWAL_OTP' }
  ).catch(() => null);

  // Return standard metadata without exposing OTP or mock_otp
  return { otp_sent: true, expires_in_seconds: 600 };
};

/**
 * Verify Withdrawal OTP
 */
const verifyWithdrawalOTP = async (partnerId, otpCode) => {
  const crypto = require('crypto');
  const hashedOtp = crypto.createHash('sha256').update(String(otpCode).trim()).digest('hex');

  const { rows: [reqRow] } = await query(`
    SELECT * FROM wallet_withdrawals
    WHERE partner_id = $1 AND status = 'otp_pending' AND (otp_code = $2 OR otp_code = $3) AND otp_expires_at >= NOW()
    ORDER BY created_at DESC LIMIT 1
  `, [partnerId, hashedOtp, String(otpCode).trim()]);

  if (!reqRow) {
    throw new Error('Invalid or expired OTP code');
  }

  // Invalidate OTP after successful verification
  await query(`
    UPDATE wallet_withdrawals 
    SET status = 'pending', otp_expires_at = NOW() 
    WHERE id = $1
  `, [reqRow.id]);

  return reqRow;
};

/**
 * Process Daily Wallet Reconciliation
 */
const processWalletReconciliationDailyJob = async () => {
  const { rows: partners } = await query(`SELECT id FROM partner_profiles WHERE status = 'active'`);
  let totalReconciled = 0;
  let discrepanciesCount = 0;

  for (const p of partners) {
    const rec = await verifyWalletReconciliation(p.id);
    const isMatch = rec.status === 'PASS';
    const walletBal = rec.walletBalance;
    const ledgerBal = rec.ledgerBalance;
    const diff = parseFloat(rec.difference);

    await query(`
      INSERT INTO wallet_reconciliation (partner_id, wallet_balance, ledger_balance, discrepancy, status, notes)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [p.id, walletBal, ledgerBal, diff, isMatch ? 'matched' : 'mismatch', isMatch ? 'Daily audit verified' : 'Discrepancy detected']);

    totalReconciled++;
    if (!isMatch) discrepanciesCount++;
  }

  const { rows: logs } = await query(`
    SELECT r.*, ap.partner_code, ap.first_name, ap.last_name
    FROM wallet_reconciliation r
    JOIN partner_profiles ap ON ap.id = r.partner_id
    ORDER BY r.created_at DESC
    LIMIT 50
  `);

  return { total_reconciled: totalReconciled, discrepancies: discrepanciesCount, records: logs };
};

/**
 * Generate Statement Data
 */
const generateWalletStatementData = async (partnerId, fromDate = null, toDate = null) => {
  let where = `WHERE partner_id = $1 AND status = 'completed'`;
  const values = [partnerId];
  let idx = 2;

  if (fromDate) {
    where += ` AND created_at >= $${idx++}`;
    values.push(fromDate);
  }
  if (toDate) {
    where += ` AND created_at <= $${idx++}`;
    values.push(toDate + ' 23:59:59');
  }

  const { rows: txns } = await query(`SELECT * FROM wallet_ledger ${where} ORDER BY created_at ASC`, values);

  let creditTotal = 0;
  let debitTotal = 0;
  txns.forEach(t => {
    creditTotal += parseFloat(t.credit || 0);
    debitTotal += parseFloat(t.debit || 0);
  });

  const { rows: [w] } = await query(`SELECT available_balance, hold_balance, total_earned, total_withdrawn FROM partner_wallets WHERE partner_id = $1`, [partnerId]);

  return {
    partner_id: partnerId,
    period: { from_date: fromDate || 'Beginning', to_date: toDate || 'Present' },
    opening_balance: 0.00,
    credit_total: creditTotal,
    debit_total: debitTotal,
    closing_balance: parseFloat(w?.available_balance || 0),
    held_balance: parseFloat(w?.hold_balance || 0),
    total_earned: parseFloat(w?.total_earned || 0),
    total_withdrawn: parseFloat(w?.total_withdrawn || 0),
  };
};

const manualReleaseCommission = async (transactionId, processedBy, remarks = null) => {
  let partnerUserId = null;
  let amount = 0;
  const client = await getClient();
  try {
    await client.query('BEGIN');
    
    // 1. Get the ledger transaction (Use FOR UPDATE OF l to lock wallet_ledger only and avoid outer join lock error)
    const { rows: [ledgerTxn] } = await client.query(
      `SELECT l.id, l.partner_id, l.application_id, l.credit, l.transaction_type, l.description, l.status, p.user_id
       FROM wallet_ledger l
       LEFT JOIN partner_profiles p ON (p.id = l.partner_id OR p.user_id = l.partner_id)
       WHERE (l.id::text = $1::text OR l.reference_number = $1::text) FOR UPDATE OF l`,
      [transactionId]
    );
    if (!ledgerTxn) throw new Error('Transaction not found in ledger');
    if (ledgerTxn.status === 'Released' || ledgerTxn.status === 'Approved') {
      await client.query('COMMIT');
      return { alreadyProcessed: true, status: ledgerTxn.status, message: 'Commission already released' };
    }
    if (ledgerTxn.status === 'Rejected') {
      await client.query('COMMIT');
      return { alreadyProcessed: true, status: ledgerTxn.status, message: 'Commission already rejected' };
    }

    if (ledgerTxn.application_id) {
      const { rows: [app] } = await client.query(`SELECT employee_id, submitted_by FROM applications WHERE id = $1`, [ledgerTxn.application_id]);
      if (await isEmployeeApplication(app, (q, p) => client.query(q, p))) throw Object.assign(new Error(NO_COMMISSION_MESSAGE), { statusCode: 400 });
    }

    amount = ledgerTxn.credit || 0;
    partnerUserId = ledgerTxn.user_id;

    // 1b. Enforce Single Decision Gate in commission_decisions (PRIMARY KEY ON commission_ledger_id)
    const { rows: [decisionRow] } = await client.query(`
      INSERT INTO commission_decisions (commission_ledger_id, decision, decided_by, remarks)
      VALUES ($1, 'RELEASED', $2, $3)
      ON CONFLICT (commission_ledger_id) DO NOTHING
      RETURNING *
    `, [ledgerTxn.id, processedBy || null, remarks || null]);

    if (!decisionRow) {
      await client.query('COMMIT');
      logger.info(`Commission transaction ${transactionId} already decided (RELEASED or REJECTED).`);
      return { alreadyProcessed: true };
    }

    // 2. Append-Only Financial Entry for Commission Release (Zero UPDATE on historical rows)
    let { rows: [wallet] } = await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1`, [ledgerTxn.partner_id]);
    if (!wallet) {
      await client.query(`INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`, [ledgerTxn.partner_id]);
      const res = await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1`, [ledgerTxn.partner_id]);
      wallet = res.rows[0];
    }
    const resolvedWalletId = wallet ? wallet.id : null;
    const refNum = transactionId.toString();

    const { rows: [releaseTxn] } = await client.query(`
      INSERT INTO wallet_ledger (
        wallet_id, partner_id, transaction_type, credit, debit, description, reference_number, status, created_by
      )
      SELECT $1::uuid, $2::uuid, 'COMMISSION_RELEASE'::varchar, $3::numeric, 0, $4::text, $5::text, 'Released', $6::uuid
      WHERE NOT EXISTS (
        SELECT 1 FROM wallet_ledger
        WHERE transaction_type::text = 'COMMISSION_RELEASE'
          AND reference_number = $5::text
          AND $5::text IS NOT NULL
      )
      RETURNING id
    `, [
      resolvedWalletId, ledgerTxn.partner_id, amount,
      ledgerTxn.description ? `${ledgerTxn.description} [Released by Admin]` : 'Commission Released by Admin',
      refNum,
      processedBy
    ]);

    if (!releaseTxn) {
      await client.query('COMMIT');
      logger.info(`Commission transaction ${transactionId} already released.`);
      return { alreadyProcessed: true };
    }

    // 3. Update wallet_transactions
    await syncTransactionTable(
      client, 
      releaseTxn.id, 
      resolvedWalletId, 
      ledgerTxn.partner_id, 
      null, 
      'COMMISSION_RELEASE', 
      amount, 
      null, 
      null, 
      'Released', 
      ledgerTxn.description || 'Commission released by Admin', 
      null, 
      null, 
      processedBy, 
      { remarks }
    );

    // 4. Sync Wallet Balance and close the hold record.
    // The original row must NOT become 'Released' — credit_stats would then
    // count it AND the COMMISSION_RELEASE entry, doubling the partner's balance.
    // 'Hold Released' sits outside both the pending and released status sets.
    await client.query(`UPDATE wallet_ledger SET status = 'Hold Released' WHERE id = $1`, [ledgerTxn.id]);
    // A team/override/referral share does not decide the application's own commission
    if (ledgerTxn.application_id && ledgerTxn.transaction_type === 'PERSONAL_COMMISSION') {
      await client.query(`UPDATE applications SET commission_status = 'released' WHERE id = $1`, [ledgerTxn.application_id]);
    }
    await syncWalletBalance(ledgerTxn.partner_id, client);

    await client.query('COMMIT');
    logger.info(`Commission transaction ${transactionId} manually released by admin ${processedBy}`);
    notifyLedgerEntry('commission_credited', ledgerTxn.id);
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('manualReleaseCommission failed:', err.message);
    throw err;
  } finally {
    client.release();
  }

  // 5. Notify Partner
  if (partnerUserId) {
    try {
      await notify.commissionCredited(partnerUserId, amount);
      const { createNotification } = require('../notifications/service.js');
      await createNotification(
        partnerUserId,
        'Commission Released',
        `₹${amount} has been credited to your wallet.`,
        'success',
        '/partner/wallet'
      );
    } catch (notifyErr) {
      logger.error('Release notify failed', { error: notifyErr.message });
    }
  }
  return true;
};

const manualRejectCommission = async (transactionId, processedBy, remarks = null) => {
  let partnerUserId = null;
  const client = await getClient();
  try {
    await client.query('BEGIN');
    
    // 1. Get the ledger transaction (Use FOR UPDATE OF l to lock wallet_ledger only and avoid outer join lock error)
    const { rows: [ledgerTxn] } = await client.query(
      `SELECT l.id, l.partner_id, l.application_id, l.credit, l.transaction_type, l.description, l.status, p.user_id
       FROM wallet_ledger l
       LEFT JOIN partner_profiles p ON (p.id = l.partner_id OR p.user_id = l.partner_id)
       WHERE (l.id::text = $1::text OR l.reference_number = $1::text) FOR UPDATE OF l`,
      [transactionId]
    );
    if (!ledgerTxn) throw new Error('Transaction not found in ledger');
    if (ledgerTxn.status === 'Released' || ledgerTxn.status === 'Approved') {
      await client.query('COMMIT');
      return { alreadyProcessed: true, status: ledgerTxn.status, message: 'Commission already released' };
    }
    if (ledgerTxn.status === 'Rejected') {
      await client.query('COMMIT');
      return { alreadyProcessed: true, status: ledgerTxn.status, message: 'Commission already rejected' };
    }

    partnerUserId = ledgerTxn.user_id;

    // 1b. Enforce Single Decision Gate in commission_decisions (PRIMARY KEY ON commission_ledger_id)
    const { rows: [decisionRow] } = await client.query(`
      INSERT INTO commission_decisions (commission_ledger_id, decision, decided_by, remarks)
      VALUES ($1, 'REJECTED', $2, $3)
      ON CONFLICT (commission_ledger_id) DO NOTHING
      RETURNING *
    `, [ledgerTxn.id, processedBy || null, remarks || null]);

    if (!decisionRow) {
      await client.query('COMMIT');
      logger.info(`Commission transaction ${transactionId} already decided (RELEASED or REJECTED).`);
      return { alreadyProcessed: true };
    }

    // 2. Append-Only Financial Entry for Commission Rejection (Zero UPDATE on historical rows)
    let { rows: [wallet] } = await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1`, [ledgerTxn.partner_id]);
    if (!wallet) {
      await client.query(`INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`, [ledgerTxn.partner_id]);
      const res = await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1`, [ledgerTxn.partner_id]);
      wallet = res.rows[0];
    }
    const resolvedWalletId = wallet ? wallet.id : null;
    const refNum = transactionId.toString();

    const { rows: [rejectTxn] } = await client.query(`
      INSERT INTO wallet_ledger (
        wallet_id, partner_id, transaction_type, credit, debit, description, reference_number, status, created_by
      )
      SELECT $1::uuid, $2::uuid, 'COMMISSION_REJECTED'::varchar, 0, 0, $3::text, $4::text, 'Rejected', $5::uuid
      WHERE NOT EXISTS (
        SELECT 1 FROM wallet_ledger
        WHERE transaction_type::text = 'COMMISSION_REJECTED'
          AND reference_number = $4::text
          AND $4::text IS NOT NULL
      )
      RETURNING id
    `, [
      resolvedWalletId, ledgerTxn.partner_id,
      ledgerTxn.description ? `${ledgerTxn.description} [Rejected by Admin]` : 'Commission Rejected by Admin',
      refNum,
      processedBy
    ]);

    if (!rejectTxn) {
      await client.query('COMMIT');
      logger.info(`Commission transaction ${transactionId} already rejected.`);
      return { alreadyProcessed: true };
    }

    // 3. Update wallet_transactions
    await syncTransactionTable(
      client, 
      rejectTxn.id, 
      resolvedWalletId, 
      ledgerTxn.partner_id, 
      null, 
      'COMMISSION_REJECTED', 
      0, 
      null, 
      null, 
      'Rejected', 
      ledgerTxn.description || 'Commission rejected by Admin', 
      null, 
      null, 
      processedBy, 
      { remarks }
    );

    // 4. Sync Wallet Balance and update original ledger record status
    await client.query(`UPDATE wallet_ledger SET status = 'Rejected' WHERE id = $1`, [ledgerTxn.id]);
    // A team/override/referral share does not decide the application's own commission
    if (ledgerTxn.application_id && ledgerTxn.transaction_type === 'PERSONAL_COMMISSION') {
      await client.query(`UPDATE applications SET commission_status = 'rejected' WHERE id = $1`, [ledgerTxn.application_id]);
    }
    await syncWalletBalance(ledgerTxn.partner_id, client);

    await client.query('COMMIT');
    logger.info(`Commission transaction ${transactionId} manually rejected by admin ${processedBy}`);
    notifyLedgerEntry('commission_rejected', ledgerTxn.id, { reason: remarks });
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('manualRejectCommission failed:', err.message);
    throw err;
  } finally {
    client.release();
  }

  // 5. Notify Partner
  if (partnerUserId) {
    try {
      const { createNotification } = require('../notifications/service.js');
      await createNotification(
        partnerUserId,
        'Commission Rejected',
        `Reason: ${remarks || 'Duplicate Application'}`,
        'danger',
        '/partner/wallet'
      );
    } catch (notifyErr) {
      logger.error('Reject notify failed', { error: notifyErr.message });
    }
  }
  return true;
};

/**
 * Atomic & Idempotent Payment Credit from Razorpay Verification / Webhook
 * Prevents double-crediting if duplicate calls occur (handles 500+ concurrent requests non-blockingly).
 */
const creditWalletFromPayment = async (partnerId, amountInInr, paymentId, orderId, processedBy = null) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // 1. Resolve canonical partner_id
    let resolvedPartnerId = partnerId;
    const { rows: [p] } = await client.query(
      `SELECT id FROM partner_profiles WHERE id::text = $1::text OR user_id::text = $1::text`,
      [String(partnerId)]
    );
    if (p) {
      resolvedPartnerId = p.id;
    }

    // 3. IDEMPOTENCY CHECK: Atomic ON CONFLICT DO NOTHING RETURNING payment_id
    // This prevents PostgreSQL 23505 errors under high concurrency (500+ users).
    const { rows: insertedProc } = await client.query(`
      INSERT INTO razorpay_processed_payments (payment_id, order_id, partner_id, amount, status)
      VALUES ($1, $2, $3, $4, 'COMPLETED')
      ON CONFLICT (payment_id) DO NOTHING
      RETURNING payment_id
    `, [paymentId, orderId || 'N/A', resolvedPartnerId, amountInInr]);

    if (insertedProc.length === 0) {
      // Payment was already inserted by a prior or concurrent request
      await client.query('COMMIT');
      logger.info(`[IDEMPOTENCY_GUARD] Payment ${paymentId} already processed for partner ${resolvedPartnerId}. Skipping duplicate credit.`);
      return { alreadyProcessed: true, amount: amountInInr };
    }

    // 4. Lock partner wallet row
    let { rows: [wallet] } = await client.query(
      `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
      [resolvedPartnerId]
    );

    if (!wallet) {
      await client.query(
        `INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`,
        [resolvedPartnerId]
      );
      const res = await client.query(
        `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`,
        [resolvedPartnerId]
      );
      wallet = res.rows[0];
    }

    if (!wallet) {
      throw new Error(`Partner wallet not found for partner_id: ${resolvedPartnerId}`);
    }

    const numAmount = parseFloat(amountInInr);
    const balanceBefore = parseFloat(wallet.available_balance || 0);
    const balanceAfter = balanceBefore + numAmount;
    const description = `Wallet top-up via Razorpay: ${paymentId}`;

    // 5. Insert into wallet_ledger
    const { rows: [txn] } = await client.query(`
      INSERT INTO wallet_ledger (
        wallet_id, partner_id, transaction_type, credit, debit, description, reference_number, status, created_by
      ) VALUES ($1, $2, 'ADJUSTMENT', $3, 0, $4, $5, 'Released', $6)
      RETURNING id
    `, [
      wallet.id, resolvedPartnerId, numAmount, description, paymentId, processedBy
    ]);

    // 6. Sync to wallet_transactions
    await syncTransactionTable(
      client, txn.id, wallet.id, resolvedPartnerId, null, 'TOPUP', numAmount,
      balanceBefore, balanceAfter, 'success', description, 'razorpay_payout', paymentId, processedBy
    );

    // 7. Re-calculate & update wallet balance atomically
    await syncWalletBalance(resolvedPartnerId, client);

    await client.query('COMMIT');
    logger.info(`[PAYMENT_SUCCESS] Credited ₹${numAmount} to partner ${resolvedPartnerId} (Payment: ${paymentId})`);

    return { alreadyProcessed: false, amount: numAmount, transactionId: txn.id };
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error(`[PAYMENT_CREDIT_ERROR] Failed to credit wallet for payment ${paymentId}: ${err.message}`);
    throw err;
  } finally {
    client.release();
  }
};

module.exports = {
  resolvePartnerProfileId,
  ensureWallet,
  creditHold,
  releaseHold,
  debitAvailable,
  creditCommission,
  releaseCommission,
  processWithdrawal,
  lockWithdrawal,
  bookSettlement,
  syncTransactionTable,
  getWalletSummary,
  adminAdjustWallet,
  syncWalletBalance,
  createImmutableLedgerEntry,
  sendWithdrawalOTP,
  verifyWithdrawalOTP,
  processWalletReconciliationDailyJob,
  generateWalletStatementData,
  manualReleaseCommission,
  manualRejectCommission,
  creditWalletFromPayment,
  verifyWalletReconciliation
};

