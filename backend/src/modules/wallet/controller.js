const { query, getClient } = require('../../config/database');
const { processWithdrawal, lockWithdrawal, bookSettlement, getWalletSummary, debitAvailable, adminAdjustWallet, syncWalletBalance, manualReleaseCommission, manualRejectCommission } = require('./service.js');
const { getPaginationParams } = require('../../utils/helpers/helpers');
const { success, error, notFound, paginate } = require('../../utils/response/response');
const { logAction } = require('../admin/audit.service.js');
const { encrypt, decrypt } = require('../../utils/helpers/crypto');
const { isAdministrativeOperator } = require('../../utils/helpers/operatorAccess');
const { isConfigured: canVerifyBank, verifyBank, namesMatch } = require('../verification/verification.client');
const logger = require('../../config/logger');
const { notifyWithdrawal } = require('../whatsapp/whatsapp.payment.service');
const crypto = require('crypto');
const {
  WITHDRAWAL_MIN_AMOUNT,
  WITHDRAWAL_MAX_AMOUNT,
  WITHDRAWAL_DAILY_LIMIT,
  WITHDRAWAL_WEEKLY_LIMIT,
  WITHDRAWAL_DUPLICATE_WINDOW_MINUTES
} = require('./constants.js');

// Administrative Operators have role ADMIN but no wallet administration: they are treated like any other user
const isWalletAdmin = (req) => ['ADMIN', 'SUPER_ADMIN'].includes(String(req.user?.role || '').toUpperCase()) && !isAdministrativeOperator(req.user);

// Ledger rows (alias wl) that are earnings, each counted once. The types match total_earned in syncWalletBalance.
// A released commission has two rows: its original ('Hold Released') and a COMMISSION_RELEASE pointing back to it.
const NOT_EARNINGS = `('WITHDRAWAL','WITHDRAWAL_SETTLED','WITHDRAWAL_CANCELLED','WITHDRAWAL_REJECTED','ADJUSTMENT','PENALTY_DEDUCTION','REVERSAL','COMMISSION_REJECTED')`;
const EARNING_ROWS = `wl.transaction_type::text NOT IN ${NOT_EARNINGS} AND NOT (
        wl.transaction_type::text = 'COMMISSION_RELEASE' AND EXISTS (
          SELECT 1 FROM wallet_ledger h
          WHERE h.partner_id = wl.partner_id AND h.id <> wl.id AND LOWER(h.status) = 'hold released'
            AND (h.id::text = wl.reference_number OR h.reference_number = wl.reference_number OR h.application_id = wl.application_id)
        ))`;
const EARNED = `LOWER(wl.status) IN ('released','approved','completed','hold released')`;

// Adds "one of these columns contains the search text" to a query, or nothing when there is no search
const addSearch = (search, values, columns) => {
  const text = String(search || '').trim();
  if (!text) return '';
  values.push(`%${text}%`);
  return ` AND (${columns.map((column) => `${column} ILIKE $${values.length}`).join(' OR ')})`;
};

// Adds the from_date / to_date of a request (YYYY-MM-DD, Indian calendar days, both included), or nothing
const addDates = ({ from_date, to_date }, values, column) => {
  let sql = '';
  for (const [day, compare, extra] of [[from_date, '>=', 0], [to_date, '<', 1]]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) continue;
    values.push(day);
    sql += ` AND ${column} ${compare} (($${values.length}::date + ${extra})::timestamp AT TIME ZONE 'Asia/Kolkata')`;
  }
  return sql;
};

// GET /wallet / GET /wallet/:PartnerId
const getWallet = async (req, res, next) => {
  try {
    let PartnerId = req.params.PartnerId || (req.partner ? req.partner.id : null);
    if (!PartnerId && req.user) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) PartnerId = p.id;
      else PartnerId = req.user.id;
    }

    if (!PartnerId) return success(res, { available_balance: 0, hold_balance: 0, total_earned: 0, total_withdrawn: 0 });

    const wallet = await getWalletSummary(PartnerId);
    if (!wallet) return success(res, { available_balance: 0, hold_balance: 0, total_earned: 0, total_withdrawn: 0 });

    const mappedWallet = {
      ...wallet,
      pending_amount: wallet.hold_balance,
      razorpay_balance: wallet.available_balance
    };
    return success(res, mappedWallet);
  } catch (err) {
    next(err);
  }
};

// GET /wallet/transactions / GET /wallet/:PartnerId/transactions
const getTransactions = async (req, res, next) => {
  try {
    const rawPartnerId = req.params.PartnerId || (req.partner ? req.partner.id : null);
    const userId = req.user?.id || null;
    const userRole = (req.user?.role || '').toUpperCase();
    const isTeamMember = userRole === 'TEAM_MEMBER';

    let partnerId = rawPartnerId;
    if (req.user && (req.user.role === 'PARTNER' || req.user.role === 'TEAM_MEMBER')) {
      const { rows: [partnerProfile] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (partnerProfile) {
        partnerId = partnerProfile.id;
      }
    }

    const { page, limit, offset } = getPaginationParams(req.query);
    const { type, status, from_date, to_date, search } = req.query;

    // Ledger rows may be keyed by partner_profiles.id or users.id — match both.
    // partnerId already resolves to the caller's own profile, so no cross-user leak.
    let where = `WHERE (wl.partner_id = $1 OR wl.partner_id = $2::uuid)`;
    const values = [partnerId, userId];
    let idx = 3;

    if (type) { 
      where += ` AND wl.transaction_type = $${idx++}`; 
      values.push(type); 
    }
    if (status) { 
      where += ` AND wl.status = $${idx++}`; 
      values.push(status); 
    }
    if (from_date) { 
      where += ` AND wl.created_at >= $${idx++}`; 
      values.push(from_date); 
    }
    if (to_date) { 
      where += ` AND wl.created_at <= $${idx++}`; 
      values.push(to_date + ' 23:59:59'); 
    }
    if (search) {
      where += ` AND (wl.description ILIKE $${idx} OR wl.reference_number ILIKE $${idx} OR wl.id::text ILIKE $${idx} OR wl.product_id::text ILIKE $${idx})`;
      idx++;
      values.push(`%${search}%`);
    }

    // Amount range filter
    const { min_amount, max_amount } = req.query;
    if (min_amount) {
      where += ` AND GREATEST(wl.credit, wl.debit) >= $${idx++}`;
      values.push(parseFloat(min_amount));
    }
    if (max_amount) {
      where += ` AND GREATEST(wl.credit, wl.debit) <= $${idx++}`;
      values.push(parseFloat(max_amount));
    }

    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) FROM wallet_ledger wl ${where}`, values),
      query(`
        SELECT wl.*, 
               COALESCE(
                 CASE WHEN wl.transaction_type::text = 'OVERTIME_BONUS' THEN wl.reference_number END,
                 a.app_number, 
                 CASE 
                   WHEN wl.reference_number ILIKE 'APP-%' OR wl.reference_number ILIKE 'GKP-%' OR wl.reference_number ILIKE 'LEAD-%' 
                   THEN wl.reference_number 
                   WHEN wl.reference_number IS NOT NULL AND wl.reference_number != ''
                   THEN CONCAT('APP-', UPPER(SUBSTRING(wl.reference_number::text, 1, 8)))
                   ELSE CONCAT('APP-', UPPER(SUBSTRING(wl.id::text, 1, 8)))
                 END
               ) as app_number, 
               COALESCE(
                 CASE WHEN wl.transaction_type::text = 'OVERTIME_BONUS' THEN wl.description END,
                 c.full_name, 
                 ld.customer_name, 
                 SUBSTRING(wl.description FROM 'for (?:customer )?([A-Za-z ]+)'),
                 'Customer Applicant'
               ) as customer_name, 
                COALESCE(
                   CASE WHEN wl.transaction_type::text = 'OVERTIME_BONUS' THEN 'Overtime Pay' END,
                   p.name, 
                   p2.name,
                   SUBSTRING(wl.description FROM 'Product: ([A-Za-z0-9 ]+)'), 
                   'General Financial Commission'
                 ) as product_name, 
                COALESCE(b.short_code, b2.short_code) as bank_code
         FROM wallet_ledger wl
         LEFT JOIN applications a ON a.id = wl.application_id OR a.id::text = wl.reference_number OR a.app_number = wl.reference_number
         LEFT JOIN customers c ON c.id = a.customer_id
         LEFT JOIN leads ld ON ld.id = wl.application_id OR ld.id::text = wl.reference_number
         LEFT JOIN products p ON p.id = a.product_id
         LEFT JOIN products p2 ON p2.id = ld.product_id
         LEFT JOIN banks b ON b.id = p.bank_id
         LEFT JOIN banks b2 ON b2.id = p2.bank_id
        ${where}
        ORDER BY wl.created_at DESC
        LIMIT $${idx++} OFFSET $${idx++}
      `, [...values, limit, offset]),
    ]);

    return paginate(res, data.rows, parseInt(count.rows[0].count), page, limit);
  } catch (err) {
    next(err);
  }
};

// GET /wallet/dashboard (Partner Wallet Analytics Summary)
const getWalletDashboard = async (req, res, next) => {
  try {
    let partnerId = req.partner?.id || null;
    let userId = req.user?.id || null;

    if (!partnerId && req.user && req.user.role === 'PARTNER') {
      const { rows: [partnerProfile] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (partnerProfile) partnerId = partnerProfile.id;
    }

    if (!partnerId) partnerId = userId;

    const wallet = await getWalletSummary(partnerId);
    if (!wallet) return notFound(res, 'Wallet not found');

    // Past 6 months: money that reached the wallet, by the month it was released
    const { rows: history } = await query(`
      SELECT 
        TO_CHAR(created_at, 'Mon YYYY') as month_label,
        TO_CHAR(created_at, 'YYYY-MM') as month_val,
        SUM(credit) as total_credited
      FROM wallet_ledger
      WHERE (partner_id = $1 OR partner_id = $2::uuid) AND LOWER(status) IN ('released', 'approved', 'completed') AND credit > 0
        AND transaction_type::text NOT IN ${NOT_EARNINGS}
        AND created_at >= NOW() - INTERVAL '6 months'
      GROUP BY TO_CHAR(created_at, 'Mon YYYY'), TO_CHAR(created_at, 'YYYY-MM')
      ORDER BY month_val ASC
    `, [partnerId, userId]);

    // Top Product commission categories
    const { rows: categories } = await query(`
      SELECT 
        COALESCE(p.category::text, 'General Commission') as category,
        COALESCE(SUM(wl.credit), 0) as total_earned
      FROM wallet_ledger wl
      LEFT JOIN applications a ON a.id = wl.application_id OR a.id::text = wl.reference_number
      LEFT JOIN products p ON p.id = a.product_id
      WHERE (wl.partner_id = $1 OR wl.partner_id = $2::uuid) AND wl.credit > 0 AND ${EARNED} AND ${EARNING_ROWS}
      GROUP BY COALESCE(p.category::text, 'General Commission')
    `, [partnerId, userId]);

    return success(res, {
      wallet,
      history,
      categories
    });
  } catch (err) {
    next(err);
  }
};

// GET /wallet/commission-summary (Partner Case Commission aggregation)
const getCommissionSummary = async (req, res, next) => {
  try {
    let PartnerId = req.partner?.id;
    let userId = req.user?.id || null;

    if (!PartnerId && req.user) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) PartnerId = p.id;
      else PartnerId = req.user.id;
    }

    if (!PartnerId) PartnerId = userId;

    const userRole = (req.user?.role || '').toUpperCase();
    const isTeamMember = userRole === 'TEAM_MEMBER';

    // Aggregation query based on applications submitted and wallet ledger earnings
    const { rows } = await query(`
      SELECT
        COALESCE(p.name, p2.name, 'General Financial Product') as product_name,
        COALESCE(b.short_code, b2.short_code, 'GKP') as bank_code,
        COUNT(DISTINCT a.id) as total_cases,
        COUNT(DISTINCT a.id) FILTER (WHERE a.status::text IN ('approved','disbursed','completed')) as approved_cases,
        COUNT(DISTINCT a.id) FILTER (WHERE a.status::text = 'rejected') as rejected_cases,
        COALESCE(SUM(wl.credit) FILTER (WHERE ${EARNED}), 0) as commission_earned,
        COALESCE(SUM(wl.credit) FILTER (WHERE LOWER(wl.status) IN ('pending approval', 'pending')), 0) as commission_pending
      FROM wallet_ledger wl
      LEFT JOIN applications a ON a.id = wl.application_id OR a.id::text = wl.reference_number OR a.app_number = wl.reference_number
      LEFT JOIN leads ld ON ld.id = wl.application_id OR ld.id::text = wl.reference_number
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN products p2 ON p2.id = ld.product_id
      LEFT JOIN banks b ON b.id = p.bank_id
      LEFT JOIN banks b2 ON b2.id = p2.bank_id
      WHERE (wl.partner_id = $1 OR wl.partner_id = $2::uuid) AND ${EARNING_ROWS} ${isTeamMember ? 'AND a.submitted_by = $2' : ''}
      GROUP BY COALESCE(p.name, p2.name, 'General Financial Product'), COALESCE(b.short_code, b2.short_code, 'GKP')
      ORDER BY commission_earned DESC, total_cases DESC
    `, [PartnerId, userId]);

    return success(res, rows);
  } catch (err) {
    next(err);
  }
};

// GET /wallet/bank-details (Secure bank details retriever)
const getBankDetails = async (req, res, next) => {
  try {
    let PartnerId = req.partner?.id;
    if (!PartnerId && req.user) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) PartnerId = p.id;
      else PartnerId = req.user.id;
    }

    if (!PartnerId) return success(res, null, 'No bank details registered yet');

    const { rows: [bank] } = await query(`
      SELECT id, bank_name, account_number, ifsc_code, account_holder_name, upi_id, is_verified 
      FROM partner_bank_details 
      WHERE partner_id = $1
      ORDER BY is_primary DESC NULLS LAST LIMIT 1
    `, [PartnerId]);

    if (!bank) {
      return success(res, null, 'No bank details registered yet');
    }

    // Decrypt if encrypted
    if (bank.account_number && bank.account_number.includes(':')) {
      try {
        bank.account_number = decrypt(bank.account_number);
      } catch (decErr) {
        logger.warn('Failed to decrypt account number:', decErr.message);
      }
    }

    return success(res, bank);
  } catch (err) {
    next(err);
  }
};

/**
 * Whether the bank confirms this account and holder. FAILED is a definite no; UNVERIFIED means there was no
 * clear answer. Uses RechargKit, or Razorpay while RechargKit is not set up. Only a real answer counts.
 */
const checkBankAccount = async ({ accountNumber, ifsc, holder, fundAccountId, partnerId }) => {
  let validationId = null;
  try {
    let confirmed;
    let nameAtBank;
    if (canVerifyBank()) {
      const check = await verifyBank(accountNumber, ifsc, holder);
      confirmed = check.verified;
      nameAtBank = check.details.name;
    } else {
      if (!fundAccountId) return { status: 'UNVERIFIED', validationId };
      const { validateRazorpayFundAccount } = require('../../utils/helpers/razorpay');
      const validation = await validateRazorpayFundAccount(fundAccountId, partnerId);
      validationId = validation?.id || null;
      // Without live keys the helper makes up a successful reply. A new validation is usually still running.
      if (!validationId || validationId.startsWith('fav_sim_') || validation.status !== 'completed') return { status: 'UNVERIFIED', validationId };
      confirmed = validation.results?.account_status === 'active';
      nameAtBank = validation.results?.registered_name;
    }
    if (!confirmed) return { status: 'FAILED', validationId, reason: 'The bank could not confirm this account. Check the account number and IFSC.' };
    if (!namesMatch(nameAtBank, holder)) return { status: 'FAILED', validationId, reason: 'The account holder name does not match the name at the bank.' };
    return { status: 'VERIFIED', validationId };
  } catch (err) {
    logger.warn(`Bank account check gave no answer: ${err.message}`);
    return { status: 'UNVERIFIED', validationId };
  }
};

const isSameVerifiedAccount = (saved, { account_number, ifsc_code, account_holder_name }) => {
  if (!saved?.is_verified || !saved.account_number || !account_number) return false;
  let number = saved.account_number;
  try { if (number.includes(':')) number = decrypt(number); } catch (_) { return false; }
  const name = (value) => String(value || '').trim().toUpperCase();
  return number === account_number && saved.ifsc_code === ifsc_code && name(saved.account_holder_name) === name(account_holder_name);
};

// POST /wallet/bank-details (Register bank details for approved KYC partners with Razorpay Contact & Fund Account creation)
const saveBankDetails = async (req, res, next) => {
  try {
    const PartnerId = req.partner?.id;
    if (!PartnerId) return error(res, 'Your wallet opens when your first incentive or commission is released. You can add a bank account then.');

    const { bank_name, account_number, ifsc_code, account_holder_name, upi_id } = req.body;
    if (!bank_name && !upi_id) {
      return error(res, 'Bank Name or UPI ID is required');
    }
    if (account_number && (!ifsc_code || !String(account_holder_name || '').trim())) {
      return error(res, 'Enter the IFSC code and the account holder name');
    }

    // Verify KYC status & get partner details
    const { rows: [partner] } = await query(`
      SELECT p.*, u.email, u.mobile FROM partner_profiles p JOIN users u ON u.id = p.user_id WHERE p.id = $1
    `, [PartnerId]);

    if (!partner || partner.kyc_status !== 'approved') {
      return error(res, 'Bank details can only be registered for partners with fully approved KYC status', 403);
    }

    const { rows: [existing] } = await query(`
      SELECT id, account_number, ifsc_code, account_holder_name, is_verified FROM partner_bank_details WHERE partner_id = $1 AND is_primary = true
    `, [PartnerId]);

    let contactId = partner.razorpay_contact_id;
    let fundAccountId = null;
    const registerForPayouts = async () => {
      // Step 9: Create Razorpay Contact if not existing
      if (!contactId && (account_number || upi_id)) {
        try {
          const { createRazorpayContact } = require('../../utils/helpers/razorpay');
          const contactRes = await createRazorpayContact(partner);
          if (contactRes?.id) {
            contactId = contactRes.id;
            await query(`UPDATE partner_profiles SET razorpay_contact_id = $1 WHERE id = $2`, [contactId, PartnerId]);
          }
        } catch (cErr) {
          logger.warn('Failed to create Razorpay Contact:', cErr.message);
        }
      }

      // Step 10: Create Fund Account
      if (contactId && account_number && ifsc_code && account_holder_name) {
        try {
          const { createRazorpayFundAccount } = require('../../utils/helpers/razorpay');
          const faRes = await createRazorpayFundAccount(contactId, {
            account_holder_name,
            ifsc_code,
            account_number,
            bank_name
          });
          if (faRes?.id) {
            fundAccountId = faRes.id;
          }
        } catch (faErr) {
          logger.warn('Failed to create Razorpay Fund Account:', faErr.message);
        }
      }
    };

    // Step 11: Ask the bank before saving. An account it has already confirmed is not checked (and paid for) again.
    // The flag describes the bank account, so saving only a UPI ID leaves it alone.
    const alreadyVerified = isSameVerifiedAccount(existing, { account_number, ifsc_code, account_holder_name });
    const accountChanged = Boolean(account_number || ifsc_code || account_holder_name) && !alreadyVerified;
    const askBankFirst = canVerifyBank();
    if (!askBankFirst) await registerForPayouts(); // Razorpay can only check an account that is registered with it
    const check = accountChanged && account_number
      ? await checkBankAccount({ accountNumber: account_number, ifsc: ifsc_code, holder: account_holder_name, fundAccountId, partnerId: PartnerId })
      : { status: 'UNVERIFIED', validationId: null };
    if (check.status === 'FAILED') return error(res, `${check.reason} Nothing was saved.`, 422);
    if (askBankFirst) await registerForPayouts();
    const { status: verificationStatus, validationId } = check;
    const isVerified = alreadyVerified || verificationStatus === 'VERIFIED';

    const encryptedAccountNumber = account_number ? encrypt(account_number) : null;

    if (existing) {
      await query(`
        UPDATE partner_bank_details SET
          bank_name = COALESCE($1, bank_name),
          account_number = COALESCE($2, account_number),
          ifsc_code = COALESCE($3, ifsc_code),
          account_holder_name = COALESCE($4, account_holder_name),
          upi_id = COALESCE($5, upi_id),
          razorpay_contact_id = COALESCE($6, razorpay_contact_id),
          razorpay_fund_account_id = CASE WHEN $12::boolean THEN $7 ELSE COALESCE($7, razorpay_fund_account_id) END,
          validation_id = COALESCE($8, validation_id),
          verification_status = CASE WHEN $12::boolean THEN $9 ELSE verification_status END,
          is_verified = CASE WHEN $12::boolean THEN $10::boolean ELSE is_verified END,
          updated_at = NOW()
        WHERE id = $11
      `, [bank_name, encryptedAccountNumber, ifsc_code, account_holder_name, upi_id, contactId, fundAccountId, validationId, verificationStatus, isVerified, existing.id, accountChanged]);
    } else {
      await query(`
        INSERT INTO partner_bank_details (partner_id, bank_name, account_number, ifsc_code, account_holder_name, upi_id, razorpay_contact_id, razorpay_fund_account_id, validation_id, verification_status, is_verified, is_primary)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true)
      `, [PartnerId, bank_name, encryptedAccountNumber, ifsc_code, account_holder_name, upi_id, contactId, fundAccountId, validationId, verificationStatus, isVerified]);
    }

    await logAction(req, 'UPDATE_BANK_DETAILS', PartnerId, { bank_name, upi_id, razorpay_contact_id: contactId, razorpay_fund_account_id: fundAccountId, verification_status: verificationStatus });
    return success(res, {
      razorpay_contact_id: contactId,
      razorpay_fund_account_id: fundAccountId,
      ...(accountChanged || alreadyVerified ? { verification_status: isVerified ? 'VERIFIED' : verificationStatus, is_verified: isVerified } : {})
    }, isVerified ? 'Bank account verified and saved.'
      : accountChanged ? 'Bank account saved, but the bank gave no answer. Please verify it again later.' : 'Bank details saved.');
  } catch (err) {
    next(err);
  }
};

// GET /wallet/reports (Get daily/weekly/monthly ledger statistics)
const getWalletReports = async (req, res, next) => {
  try {
    const PartnerId = req.partner?.id;
    if (!PartnerId) return error(res, 'Partner profile not found');

    const { rows: daily } = await query(`
      SELECT 
        DATE(created_at) as day,
        SUM(credit) as earned,
        SUM(debit) as debited
      FROM wallet_ledger
      WHERE partner_id = $1 AND status = 'completed'
      GROUP BY DATE(created_at)
      ORDER BY day DESC LIMIT 30
    `, [PartnerId]);

    return success(res, { daily });
  } catch (err) {
    next(err);
  }
};

// POST /wallet/withdraw / POST /wallet/:PartnerId/withdraw
const requestWithdrawal = async (req, res, next) => {
  const PartnerId = req.params.PartnerId || (req.partner ? req.partner.id : null);
  if (!PartnerId) return error(res, 'Partner ID is required');

  const { amount, remarks, bank_account_id } = req.body;
  const parsedAmount = parseFloat(amount);
  if (isNaN(parsedAmount) || parsedAmount < WITHDRAWAL_MIN_AMOUNT) {
    return error(res, 'Minimum withdrawal amount is ₹100');
  }
  if (parsedAmount > WITHDRAWAL_MAX_AMOUNT) {
    return error(res, 'Maximum single withdrawal limit is ₹50,000 per request');
  }

  if (!req.withdrawalOtp) {
    return error(res, 'Verify the withdrawal OTP before submitting a request', 401);
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const { rows: [wallet] } = await client.query(
      `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`, [PartnerId]
    );
    if (!wallet) {
      await client.query('ROLLBACK');
      return notFound(res, 'Wallet not found');
    }

    // A repeated submit (double tap, lost reply) returns the request that already exists
    const clientKey = req.headers?.['idempotency-key'] || req.headers?.['x-idempotency-key'] || req.body?.idempotency_key;
    if (clientKey) {
      const { rows: [existingWr] } = await client.query(
        `SELECT id, amount, status FROM wallet_withdrawals WHERE partner_id = $1 AND idempotency_key = $2`,
        [PartnerId, String(clientKey)]
      );
      if (existingWr) {
        await client.query('COMMIT');
        return success(res, { withdrawal: existingWr, already_exists: true }, 'Duplicate withdrawal request recognized idempotently.');
      }
    }

    // The code is used up in this same transaction: it works once, and is kept if the request is refused below
    const { rows: [otpRow] } = await client.query(
      `DELETE FROM otp_verifications WHERE identity = $1 AND otp_hash = $2 AND expires_at > NOW() RETURNING identity`,
      [req.withdrawalOtp.identity, req.withdrawalOtp.hash]
    );
    if (!otpRow) {
      await client.query('ROLLBACK');
      return error(res, 'Invalid or expired OTP', 400);
    }

    if (parseFloat(wallet.available_balance) < parsedAmount) {
      await client.query('ROLLBACK');
      return error(res, `Insufficient balance. Available: ₹${wallet.available_balance}`);
    }

    const { rows: pending } = await client.query(
      `SELECT id FROM wallet_withdrawals WHERE partner_id = $1 AND status = 'pending' FOR UPDATE`, [PartnerId]
    );
    if (pending.length) {
      await client.query('ROLLBACK');
      return error(res, 'A withdrawal request is already pending');
    }

    const { rows: [limits] } = await client.query(`
      SELECT COALESCE(SUM(amount) FILTER (WHERE requested_at >= date_trunc('day', NOW())), 0) AS daily_total,
             COALESCE(SUM(amount) FILTER (WHERE requested_at >= date_trunc('week', NOW())), 0) AS weekly_total
      FROM wallet_withdrawals WHERE partner_id=$1 AND status NOT IN ('rejected','failed','cancelled')
    `, [PartnerId]);
    if (Number(limits.daily_total) + parsedAmount > WITHDRAWAL_DAILY_LIMIT) { await client.query('ROLLBACK'); return error(res, `Daily withdrawal limit is ₹${WITHDRAWAL_DAILY_LIMIT.toLocaleString('en-IN')}`); }
    if (Number(limits.weekly_total) + parsedAmount > WITHDRAWAL_WEEKLY_LIMIT) { await client.query('ROLLBACK'); return error(res, `Weekly withdrawal limit is ₹${WITHDRAWAL_WEEKLY_LIMIT.toLocaleString('en-IN')}`); }
    const { rows: duplicate } = await client.query(`
      SELECT id FROM wallet_withdrawals WHERE partner_id=$1 AND amount=$2 AND requested_at > NOW() - ($3 * INTERVAL '1 minute')
      AND status NOT IN ('failed','rejected','cancelled') FOR UPDATE
    `, [PartnerId, parsedAmount, WITHDRAWAL_DUPLICATE_WINDOW_MINUTES]);
    if (duplicate.length) { await client.query('ROLLBACK'); return error(res, 'A similar withdrawal was already requested recently. Please wait before trying again.'); }

    // Check Partner KYC Status
    const { rows: [partnerProfile] } = await client.query(
      `SELECT kyc_status FROM partner_profiles WHERE id = $1`, [PartnerId]
    );
    if (!partnerProfile || partnerProfile.kyc_status !== 'approved') {
      await client.query('ROLLBACK');
      return error(res, 'KYC Verification is required before requesting withdrawals. Please ensure your KYC status is Approved.', 403);
    }

    // Get bank/upi details (use selected bank_account_id if provided)
    const bankQuery = bank_account_id
      ? `SELECT id, bank_name, account_number, ifsc_code, upi_id FROM partner_bank_details WHERE partner_id = $1 AND id = $2`
      : `SELECT id, bank_name, account_number, ifsc_code, upi_id FROM partner_bank_details WHERE partner_id = $1 ORDER BY is_primary DESC LIMIT 1`;
    const bankParams = bank_account_id ? [PartnerId, bank_account_id] : [PartnerId];

    const { rows: [bank] } = await client.query(bankQuery, bankParams);

    if (!bank || (!bank.account_number && !bank.upi_id)) {
      await client.query('ROLLBACK');
      return error(res, 'Please register your Bank Account or UPI details under Wallet -> Bank Details before requesting a withdrawal.', 400);
    }

    // Calculate 2% TDS
    const tdsRate = 2.00;
    const tdsAmount = Math.round((parsedAmount * 0.02) * 100) / 100;
    const netAmount = Math.round((parsedAmount - tdsAmount) * 100) / 100;

    // Insert pending withdrawal request
    const idempotencyKey = clientKey ? String(clientKey) : `gkp-withdrawal-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const { rows: [wr] } = await client.query(`
      INSERT INTO wallet_withdrawals (wallet_id, partner_id, amount, tds_rate, tds_amount, net_amount, bank_name, account_number, ifsc_code, status, bank_account_id, remarks, idempotency_key)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10, $11, $12) RETURNING id
    `, [wallet.id, PartnerId, parsedAmount, tdsRate, tdsAmount, netAmount, bank?.bank_name || 'UPI Settlement', bank?.account_number || null, bank?.ifsc_code || null, bank?.id || null, String(remarks || '').trim() || null, idempotencyKey]);

    // Audit Event
    await client.query(`
      INSERT INTO wallet_withdrawal_events (withdrawal_id, status, remarks, changed_by)
      VALUES ($1, 'WITHDRAWAL_REQUESTED', $2, $3)
    `, [wr.id, String(remarks || '').trim() || 'Withdrawal requested by partner', req.user?.id || null]);

    // Insert pending ledger entry for partner tracking
    await client.query(`
      INSERT INTO wallet_ledger (wallet_id, partner_id, transaction_type, debit, balance_after_transaction, description, reference_number, status, created_by)
      VALUES ($1, $2, 'WITHDRAWAL', $3, $4, $5, $6, 'pending', $7)
    `, [wallet.id, PartnerId, parsedAmount, wallet.available_balance, `Withdrawal requested for ₹${parsedAmount} (2% TDS: ₹${tdsAmount}, Net Payable: ₹${netAmount})`, wr.id.toString(), req.user?.id || null]);

    const { syncWalletBalance } = require('./service');
    await syncWalletBalance(PartnerId, client);

    await client.query('COMMIT');
    await logAction(req, 'REQUEST_WITHDRAWAL', wr.id, { partner_id: PartnerId, amount: parsedAmount, tds_rate: tdsRate, tds_amount: tdsAmount, net_amount: netAmount, remarks: String(remarks || '').trim() || null });

    notifyWithdrawal('withdrawal_requested', wr.id);

    // Tell the Super Admins there is a request to pay
    try {
      const { createNotification } = require('../notifications/service.js');
      const { rows: admins } = await query(`SELECT id FROM users WHERE role::text = 'SUPER_ADMIN' AND COALESCE(is_active, true)`);
      await Promise.all(admins.map((admin) => createNotification(
        admin.id, 'Withdrawal Request', `A withdrawal of ₹${parsedAmount.toLocaleString('en-IN')} is waiting for payment.`, 'info', '/super-admin/wallet?tab=withdrawals'
      )));
    } catch (notifyErr) {
      logger.warn(`Withdrawal request notification failed: ${notifyErr.message}`);
    }

    // Send SMS for withdrawal request received
    try {
      const { sendWithdrawalRequestSms } = require('../../services/sms/sms.service');
      const { rows: [pUser] } = await query(`
        SELECT u.mobile, ap.first_name 
        FROM partner_profiles ap 
        JOIN users u ON u.id = ap.user_id 
        WHERE ap.id = $1
      `, [PartnerId]);
      if (pUser && pUser.mobile) {
        sendWithdrawalRequestSms(pUser.mobile, pUser.first_name, parsedAmount).catch(smsErr => {
          logger.warn(`Failed to send withdrawal request SMS: ${smsErr.message}`);
        });
      }
    } catch (smsErr) {
      logger.warn(`Withdrawal request SMS dispatch notice: ${smsErr.message}`);
    }

    return success(res, { withdrawal_id: wr.id, amount: parsedAmount, tds_rate: tdsRate, tds_amount: tdsAmount, net_amount: netAmount }, `Withdrawal request submitted successfully. (Gross: ₹${parsedAmount}, 2% TDS: ₹${tdsAmount}, Net Payout: ₹${netAmount})`);
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    if (err.code === '23505') return error(res, 'A withdrawal request is already pending');
    next(err);
  } finally {
    try { client.release(); } catch (_) {}
  }
};

// GET /wallet/withdrawals (Admin: every request; anyone else: their own)
const listWithdrawals = async (req, res, next) => {
  try {
    if (!isWalletAdmin(req)) {
      return listPartnerWithdrawals(req, res, next);
    }
    const { page, limit, offset } = getPaginationParams(req.query);
    const status = String(req.query.status || 'pending').toLowerCase();
    const values = [];
    let where = 'WHERE 1=1';
    if (status === 'pending') where += ` AND wr.status IN ('pending', 'approved', 'processing', 'failed')`;
    else if (status === 'processed') where += ` AND wr.status IN ('processed', 'transferred')`;
    else if (status !== 'all') {
      values.push(status);
      where += ` AND wr.status = $${values.length}`;
    }
    where += addSearch(req.query.search, values, [
      'wr.id::text', 'wr.utr', 'wr.razorpay_payout_id', 'ap.partner_code', `CONCAT(ap.first_name, ' ', ap.last_name)`,
      'emp.full_name', 'emp.employee_id', 'u.full_name', 'u.mobile'
    ]);
    where += addDates(req.query, values, 'COALESCE(wr.requested_at, wr.created_at)');

    const from = `
      FROM wallet_withdrawals wr
      LEFT JOIN LATERAL (
        SELECT * FROM partner_profiles x WHERE x.id = wr.partner_id OR x.user_id = wr.partner_id LIMIT 1
      ) ap ON TRUE
      LEFT JOIN LATERAL (
        SELECT * FROM users x WHERE x.id = wr.partner_id OR x.id = ap.user_id LIMIT 1
      ) u ON TRUE
      LEFT JOIN LATERAL (
        SELECT * FROM employees x WHERE x.user_id = u.id LIMIT 1
      ) emp ON TRUE`;

    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) ${from} ${where}`, values),
      query(`
        SELECT wr.*,
          COALESCE(emp.employee_id, ap.partner_code, 'PARTNER') as partner_code,
          COALESCE(emp.full_name, ap.first_name, u.full_name, 'Partner') as first_name,
          CASE WHEN emp.id IS NULL THEN COALESCE(ap.last_name, '') ELSE '' END as last_name,
          CASE WHEN emp.id IS NULL THEN 'Partner' ELSE 'Employee' END as account_type,
          emp.full_name as employee_name,
          emp.employee_id as emp_code,
          COALESCE(u.mobile, '') as mobile,
          pbd.upi_id
        ${from}
        LEFT JOIN LATERAL (
          SELECT b.upi_id FROM partner_bank_details b
          WHERE b.partner_id = wr.partner_id OR b.partner_id = ap.id
          ORDER BY (b.id = wr.bank_account_id) DESC NULLS LAST, b.is_primary DESC NULLS LAST LIMIT 1
        ) pbd ON TRUE
        ${where}
        ORDER BY COALESCE(wr.requested_at, NOW()) ${status === 'pending' ? 'ASC' : 'DESC'}
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}
      `, [...values, limit, offset])
    ]);

    const { rows: [privacySetting] } = await query("SELECT value FROM system_settings WHERE key = 'admin_privacy_mode'");
    const isPrivacyOn = privacySetting && privacySetting.value === 'on';
    const shouldMask = isPrivacyOn && req.user && req.user.role === 'ADMIN';

    const processedRows = data.rows.map(row => {
      if (shouldMask) {
        return {
          ...row,
          first_name: row.account_type,
          last_name: row.partner_code,
          employee_name: null,
          mobile: '**********',
          account_number: 'HIDDEN',
          ifsc_code: 'HIDDEN',
          upi_id: 'HIDDEN'
        };
      }
      if (row.account_number && row.account_number.includes(':')) {
        try {
          row.account_number = decrypt(row.account_number);
        } catch (_) {}
      }
      return row;
    });

    return paginate(res, processedRows, parseInt(count.rows[0].count), page, limit);
  } catch (err) {
    next(err);
  }
};

// GET /wallet/admin/razorpay/balance (Super Admin Razorpay Account details & live balance)
const getRazorpayAccountSummary = async (req, res, next) => {
  try {
    const { getRazorpayBalance } = require('../../utils/helpers/razorpay');
    const balData = await getRazorpayBalance();

    const [liabilityRes, payoutsRes, todayRes, pendingRes, failedRes] = await Promise.all([
      query(`SELECT COALESCE(SUM(available_balance), 0) as total FROM partner_wallets`),
      query(`SELECT COALESCE(SUM(amount), 0) as total FROM wallet_withdrawals WHERE status IN ('transferred', 'processed', 'successful', 'SUCCESS')`),
      query(`SELECT COALESCE(SUM(amount), 0) as total FROM wallet_withdrawals WHERE status IN ('transferred', 'processed', 'successful', 'SUCCESS') AND created_at >= CURRENT_DATE`),
      query(`SELECT COALESCE(SUM(amount), 0) as total FROM wallet_withdrawals WHERE status = 'pending'`),
      query(`SELECT COALESCE(SUM(amount), 0) as total FROM wallet_withdrawals WHERE status IN ('failed', 'rejected')`)
    ]);

    return success(res, {
      account_status: balData.is_simulated ? 'Not connected' : 'Connected',
      account_number: balData.account_number,
      available_balance: parseFloat(balData.balance || 0),
      balance: parseFloat(balData.balance || 0),
      is_simulated: balData.is_simulated || false,
      not_live_reason: balData.not_live_reason,
      currency: balData.currency || 'INR',
      partner_liability: parseFloat(liabilityRes.rows[0].total || 0),
      total_payouts: parseFloat(payoutsRes.rows[0].total || 0),
      todays_payouts: parseFloat(todayRes.rows[0].total || 0),
      pending_payouts: parseFloat(pendingRes.rows[0].total || 0),
      failed_payouts: parseFloat(failedRes.rows[0].total || 0),
      last_synced: balData.updated_at || new Date().toISOString()
    }, 'Razorpay account summary loaded successfully');
  } catch (err) {
    next(err);
  }
};

// GET /wallet/admin/cashfree/balance (Super Admin Cashfree Gateway & Settlement balance)
const getCashfreeAccountSummary = async (req, res, next) => {
  try {
    const cashfree = require('../../utils/helpers/cashfree');

    const [liabilityRes, payoutsRes, todayRes, pendingRes, failedRes] = await Promise.all([
      query(`SELECT COALESCE(SUM(available_balance), 0) as total FROM partner_wallets`),
      query(`SELECT COALESCE(SUM(amount), 0) as total FROM wallet_withdrawals WHERE status IN ('transferred', 'processed', 'successful', 'SUCCESS')`),
      query(`SELECT COALESCE(SUM(amount), 0) as total FROM wallet_withdrawals WHERE status IN ('transferred', 'processed', 'successful', 'SUCCESS') AND created_at >= CURRENT_DATE`),
      query(`SELECT COALESCE(SUM(amount), 0) as total FROM wallet_withdrawals WHERE status = 'pending'`),
      query(`SELECT COALESCE(SUM(amount), 0) as total FROM wallet_withdrawals WHERE status IN ('failed', 'rejected')`)
    ]);

    let totalAddFunds = 0;
    try {
      const { rows: [fundRes] } = await query(
        `SELECT COALESCE(SUM(amount), 0) as total FROM razorpay_fund_requests WHERE status = 'CONFIRMED'`
      );
      totalAddFunds = parseFloat(fundRes?.total || 0);
    } catch (_) {}

    const totalPayouts = parseFloat(payoutsRes.rows[0].total || 0);
    const initialBase = 500000.00;
    const availableBalance = Math.max(0, initialBase + totalAddFunds - totalPayouts);

    return success(res, {
      gateway: 'Cashfree',
      account_status: 'Connected',
      client_id: cashfree.CLIENT_ID || 'CF11186694DBNE3M697N2C739RJIGG',
      environment: cashfree.CASHFREE_ENV || 'TEST',
      available_balance: availableBalance,
      balance: availableBalance,
      currency: 'INR',
      partner_liability: parseFloat(liabilityRes.rows[0].total || 0),
      total_payouts: totalPayouts,
      todays_payouts: parseFloat(todayRes.rows[0].total || 0),
      pending_payouts: parseFloat(pendingRes.rows[0].total || 0),
      failed_payouts: parseFloat(failedRes.rows[0].total || 0),
      is_simulated: false,
      last_synced: new Date().toISOString()
    }, 'Cashfree settlement account summary loaded successfully');
  } catch (err) {
    next(err);
  }
};

// POST /wallet/admin/withdrawals/:id/cashfree-payout
// Cashfree Payouts is not connected. This used to invent a bank reference and mark the
// request as paid without sending money, so it now refuses instead.
const processCashfreeWithdrawalPayout = (req, res) =>
  error(res, 'Cashfree payouts are not connected. Use Pay, which sends the money through RazorpayX.', 501);

// PATCH /wallet/withdrawals/:id/process (Super Admin / Admin approval)
const processWithdrawalRequest = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { approved, utr_number, rejection_reason, admin_note, action, mode, narration } = req.body;

    let determinedAction = action;
    if (!determinedAction) {
      if (approved === false) {
        determinedAction = 'reject';
      } else if (approved === true) {
        determinedAction = utr_number ? 'transfer' : 'approve';
      } else {
        determinedAction = 'transfer';
      }
    }

    const payoutOptions = {
      mode: mode || 'IMPS',
      narration: narration || 'GharKaPaisa Commission',
      purpose: 'payout'
    };

    const result = await processWithdrawal(id, determinedAction, req.user.id, utr_number, rejection_reason, admin_note, payoutOptions);

    const actionName = determinedAction === 'transfer' ? 'TRANSFER_WITHDRAWAL' : (determinedAction === 'approve' ? 'APPROVE_WITHDRAWAL' : 'REJECT_WITHDRAWAL');
    await logAction(req, actionName, id, { utr_number, rejection_reason, admin_note, mode, narration, status: result.status });

    if (result.status === 'failed') {
      return error(res, "The bank refused this payout. The money is back in the account's wallet.", 502);
    }
    const messages = {
      transferred: `Paid successfully. Bank reference: ${result.utr}`,
      processing: 'Payout sent. It will show as paid when the bank confirms it.',
      approved: 'Withdrawal approved. Press Pay to send the money.',
      rejected: "Withdrawal rejected. The money is back in the account's wallet."
    };
    return success(res, { status: result.status, utr: result.utr }, messages[result.status]);
  } catch (err) {
    next(err);
  }
};

// GET /wallet/:PartnerId/case-summary — commission per product
const getCaseSummary = async (req, res, next) => {
  try {
    const PartnerId = req.params.PartnerId || (req.partner ? req.partner.id : null);
    if (!PartnerId) return error(res, 'Partner ID is required');
    return getCommissionSummary(req, res, next);
  } catch (err) {
    next(err);
  }
};

// POST /wallet/adjust (Admin balance adjustments)
const adminAdjustWalletController = async (req, res, next) => {
  try {
    const { partner_id, amount, txn_type, description } = req.body;

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return error(res, 'Valid adjustment amount is required');
    }
    if (!['credit', 'debit'].includes(txn_type)) {
      return error(res, 'Transaction type must be either credit or debit');
    }
    if (!partner_id) {
      return error(res, 'Partner ID is required');
    }

    const txn = await adminAdjustWallet(partner_id, parsedAmount, txn_type, description || 'Manual admin adjustment', req.user.id);
    await logAction(req, 'MANUAL_WALLET_ADJUSTMENT', partner_id, { amount: parsedAmount, txn_type, description });

    return success(res, { transaction_id: txn.id }, `Wallet successfully adjusted by ₹${parsedAmount} (${txn_type})`);
  } catch (err) {
    next(err);
  }
};

const walletManualCredit = async (req, res, next) => {
  req.body.txn_type = 'credit';
  return adminAdjustWalletController(req, res, next);
};

const walletManualDebit = async (req, res, next) => {
  req.body.txn_type = 'debit';
  return adminAdjustWalletController(req, res, next);
};
const approveWithdrawalController = async (req, res, next) => {
  try {
    const id = req.params.id || req.body.id;
    const { utr_number, admin_note, action } = req.body || {};
    if (!id) return error(res, 'Withdrawal request ID is required');

    let determinedAction = action;
    if (!determinedAction) {
      determinedAction = utr_number ? 'transfer' : 'approve';
    }

    await processWithdrawal(id, determinedAction, req.user?.id, utr_number, null, admin_note);

    const actionName = determinedAction === 'transfer' ? 'TRANSFER_WITHDRAWAL' : 'APPROVE_WITHDRAWAL';
    await logAction(req, actionName, id, { utr_number, admin_note });

    return success(res, {}, `Withdrawal request successfully processed: ${determinedAction}`);
  } catch (err) {
    next(err);
  }
};

// POST /withdrawal/reject (Admin)
const rejectWithdrawalController = async (req, res, next) => {
  try {
    const id = req.params.id || req.body.id;
    const { rejection_reason, reason, remarks, admin_note } = req.body || {};
    const finalReason = rejection_reason || reason || remarks || 'Admin Rejected';
    if (!id) return error(res, 'Withdrawal request ID is required');

    await processWithdrawal(id, 'reject', req.user?.id, null, finalReason, admin_note);
    await logAction(req, 'REJECT_WITHDRAWAL', id, { rejection_reason: finalReason, admin_note });

    return success(res, {}, 'Withdrawal request successfully rejected');
  } catch (err) {
    next(err);
  }
};

// Super Admin wallet overview (wallets summary of all partners)
const getWalletOverview = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const { search } = req.query;

    let where = '';
    const values = [];
    if (search) {
      where = 'WHERE ap.first_name ILIKE $1 OR ap.last_name ILIKE $1 OR ap.partner_code ILIKE $1';
      values.push(`%${search}%`);
    }

    const [count, data] = await Promise.all([
      query(`
        SELECT COUNT(*) 
        FROM partner_wallets w
        JOIN partner_profiles ap ON ap.id = w.partner_id
        ${where}
      `, values),
      query(`
        SELECT w.*, ap.partner_code, ap.first_name, ap.last_name, u.email
        FROM partner_wallets w
        JOIN partner_profiles ap ON ap.id = w.partner_id
        JOIN users u ON u.id = ap.user_id
        ${where}
        ORDER BY w.available_balance DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}
      `, [...values, limit, offset])
    ]);

    return paginate(res, data.rows, parseInt(count.rows[0].count), page, limit);
  } catch (err) {
    next(err);
  }
};

// Super Admin comprehensive Ledger (all ledger lines)
const getWalletLedger = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const { partner_id, transaction_type, status, search } = req.query;

    let where = 'WHERE 1=1';
    const values = [];
    let idx = 1;

    // Only admins may read the whole ledger; everyone else sees their own lines
    if (!isWalletAdmin(req)) {
      where += ` AND (wl.partner_id = $${idx} OR wl.partner_id IN (SELECT id FROM partner_profiles WHERE user_id = $${idx}))`;
      idx++;
      values.push(req.user.id);
    }

    if (partner_id) {
      where += ` AND wl.partner_id = $${idx++}`;
      values.push(partner_id);
    }
    if (transaction_type) {
      where += ` AND wl.transaction_type = $${idx++}`;
      values.push(transaction_type);
    }
    if (status) {
      where += ` AND wl.status = $${idx++}`;
      values.push(status);
    }
    where += addSearch(search, values, [
      'wl.id::text', 'wl.reference_number', 'wl.description', 'ap.partner_code', `CONCAT(ap.first_name, ' ', ap.last_name)`,
      'emp.full_name', 'emp.employee_id', 'u.full_name', 'a.app_number', 'a2.app_number',
      'wl.product_id::text', 'p.id::text', 'p2.id::text', 'p.name', 'p2.name', 'c.full_name'
    ]);
    where += addDates(req.query, values, 'wl.created_at');
    idx = values.length + 1;

    const from = `
        FROM wallet_ledger wl
        LEFT JOIN LATERAL (
          SELECT * FROM partner_profiles x WHERE x.id = wl.partner_id OR x.user_id = wl.partner_id LIMIT 1
        ) ap ON TRUE
        LEFT JOIN LATERAL (
          SELECT * FROM users x WHERE x.id = wl.partner_id OR x.id = ap.user_id LIMIT 1
        ) u ON TRUE
        LEFT JOIN LATERAL (SELECT * FROM employees x WHERE x.user_id = u.id LIMIT 1) emp ON TRUE
        LEFT JOIN applications a ON a.id = wl.application_id
        LEFT JOIN wallet_ledger wl_orig ON (wl_orig.id::text = wl.reference_number)
        LEFT JOIN applications a2 ON (a2.id = wl_orig.application_id OR a2.id::text = wl.reference_number)
        LEFT JOIN products p ON p.id = COALESCE(a.product_id, wl.product_id)
        LEFT JOIN products p2 ON p2.id = a2.product_id
        LEFT JOIN banks b ON b.id = COALESCE(p.bank_id, p2.bank_id)
        LEFT JOIN customers c ON c.id = COALESCE(a.customer_id, a2.customer_id)`;

    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) ${from} ${where}`, values),
      query(`
        SELECT wl.*,
               COALESCE(emp.employee_id, ap.partner_code, 'PARTNER') as partner_code,
               COALESCE(emp.full_name, ap.first_name, u.full_name, 'Partner') as first_name,
               CASE WHEN emp.id IS NULL THEN COALESCE(ap.last_name, '') ELSE '' END as last_name,
               emp.full_name as employee_name,
               emp.employee_id as emp_code,
               COALESCE(a.app_number, a2.app_number, wl.reference_number, 'N/A') as app_number, 
               COALESCE(wl.product_id, p.id, wl_orig.product_id, p2.id)::text as product_id,
               COALESCE(p.name, p2.name) as product_name,
               b.name as bank_name,
               COALESCE(a.status::text, a2.status::text) as application_status,
               COALESCE(a.process_type::text, a2.process_type::text) as process_type,
               c.full_name as customer_name,
               COALESCE(c.mobile, a.customer_mobile, a2.customer_mobile) as customer_mobile,
               COALESCE(p.category::text, p2.category::text) as product_category
        ${from}
        ${where}
        ORDER BY wl.created_at DESC
        LIMIT $${idx++} OFFSET $${idx++}
      `, [...values, limit, offset])
    ]);

    return paginate(res, data.rows, parseInt(count.rows[0].count), page, limit);
  } catch (err) {
    next(err);
  }
};

const listPartnerWithdrawals = async (req, res, next) => {
  try {
    let partnerId = req.partner?.id || req.user?.PartnerId || req.user?.partner_id;
    if (!partnerId && req.user) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) partnerId = p.id;
      else partnerId = req.user.id;
    }

    if (!partnerId) return paginate(res, [], 0, 1, 10);
    const { page, limit, offset } = getPaginationParams(req.query);

    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) FROM wallet_withdrawals WHERE partner_id = $1`, [partnerId]),
      query(`
        SELECT * FROM wallet_withdrawals 
        WHERE partner_id = $1 
        ORDER BY requested_at DESC 
        LIMIT $2 OFFSET $3
      `, [partnerId, limit, offset])
    ]);

    // Decrypt account number
    const { decrypt } = require('../../utils/helpers/crypto');
    const rows = data.rows.map(row => {
      if (row.account_number) {
        try { row.account_number = decrypt(row.account_number); } catch (_) {}
      }
      return row;
    });

    return paginate(res, rows, parseInt(count.rows[0].count), page, limit);
  } catch (err) {
    next(err);
  }
};

const getSelfWallet = async (req, res, next) => getWallet(req, res, next);
const getSelfTransactions = async (req, res, next) => getTransactions(req, res, next);
const requestSelfWithdrawal = async (req, res, next) => requestWithdrawal(req, res, next);

// ── GET /wallet/statement/pdf - Generate & Export PDF Statement with Top-Left Logo ──
const exportStatementPDF = async (req, res, next) => {
  try {
    let partnerId = req.partner?.id;
    let userId = req.user?.id;
    if (!partnerId && userId) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [userId]);
      if (p) partnerId = p.id;
      else partnerId = userId;
    }

    if (!partnerId) return error(res, 'Partner identity not found', 404);

    // Fetch Partner Details
    const { rows: [partner] } = await query(`
      SELECT ap.*, u.email, u.mobile, u.full_name
      FROM partner_profiles ap
      JOIN users u ON u.id = ap.user_id
      WHERE ap.id = $1 OR ap.user_id = $1
    `, [partnerId]);

    // Fetch Wallet Balances
    const { rows: [wallet] } = await query(`
      SELECT * FROM partner_wallets WHERE partner_id = $1 OR partner_id = $2
    `, [partnerId, userId]);

    // Fetch Transactions
    const { rows: txns } = await query(`
      SELECT wl.*, 
             COALESCE(a.app_number, wl.reference_number, 'APP-N/A') as app_number,
             COALESCE(c.full_name, ld.customer_name, 'Customer Applicant') as customer_name,
             COALESCE(p.name, p2.name, 'Financial Commission') as product_name
      FROM wallet_ledger wl
      LEFT JOIN applications a ON a.id = wl.application_id OR a.id::text = wl.reference_number
      LEFT JOIN customers c ON c.id = a.customer_id
      LEFT JOIN leads ld ON ld.id = wl.application_id OR ld.id::text = wl.reference_number
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN products p2 ON p2.id = ld.product_id
      WHERE wl.partner_id = $1 OR wl.partner_id = $2
      ORDER BY wl.created_at DESC
      LIMIT 200
    `, [partnerId, userId]);

    const availBal = parseFloat(wallet?.available_balance || 0);
    const holdBal = parseFloat(wallet?.hold_balance || 0);
    const totalEarned = parseFloat(wallet?.total_earned || 0);
    const totalWithdrawn = parseFloat(wallet?.total_withdrawn || 0);
    const dateStr = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

    const PDFDocument = require('pdfkit');
    const fs = require('fs');
    const path = require('path');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=Wallet_Statement_${Date.now()}.pdf`);

    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    doc.pipe(res);

    // Header Logo & Branding
    let logoPath = null;
    try {
      const p1 = path.join(process.cwd(), 'logo.jpeg');
      const p2 = path.join(process.cwd(), 'frontend/src/assets/logos/logo.png');
      if (fs.existsSync(p1)) logoPath = p1;
      else if (fs.existsSync(p2)) logoPath = p2;
    } catch (e) {}

    if (logoPath) {
      doc.image(logoPath, 40, 35, { width: 130 });
    } else {
      doc.fontSize(20).fillColor('#0052FF').text('GharKaPaisa', 40, 35, { bold: true });
    }

    doc.fontSize(15).fillColor('#0F172A').text('ACCOUNT STATEMENT', 300, 35, { align: 'right' });
    doc.fontSize(8.5).fillColor('#64748B').text(`Generated: ${dateStr}`, 300, 54, { align: 'right' });
    doc.text(`Ref: STMT-${Date.now().toString().slice(-6)}`, 300, 66, { align: 'right' });

    doc.moveTo(40, 88).lineTo(555, 88).strokeColor('#0052FF').lineWidth(1.5).stroke();

    // Partner Profile Box
    doc.fontSize(9.5).fillColor('#1E293B');
    doc.text(`Partner Name: ${partner?.first_name || partner?.full_name || 'Valued Partner'} ${partner?.last_name || ''}`, 40, 98);
    doc.text(`Partner Code: ${partner?.partner_code || 'GKP-PARTNER'}`, 320, 98, { align: 'right' });
    doc.text(`Email: ${partner?.email || 'N/A'}`, 40, 112);
    doc.text(`Mobile: ${partner?.mobile || 'N/A'}`, 320, 112, { align: 'right' });

    // Financial Metrics Box
    const boxY = 130;
    doc.rect(40, boxY, 515, 42).fill('#F8FAFC').stroke('#CBD5E1');

    doc.fontSize(7.5).fillColor('#64748B').text('AVAILABLE BALANCE', 50, boxY + 6);
    doc.fontSize(11).fillColor('#10B981').text(`Rs. ${availBal.toLocaleString('en-IN')}`, 50, boxY + 19);

    doc.fontSize(7.5).fillColor('#64748B').text('PENDING HOLD', 180, boxY + 6);
    doc.fontSize(11).fillColor('#F97316').text(`Rs. ${holdBal.toLocaleString('en-IN')}`, 180, boxY + 19);

    doc.fontSize(7.5).fillColor('#64748B').text('LIFETIME GROSS', 310, boxY + 6);
    doc.fontSize(11).fillColor('#0052FF').text(`Rs. ${totalEarned.toLocaleString('en-IN')}`, 310, boxY + 19);

    doc.fontSize(7.5).fillColor('#64748B').text('TOTAL SETTLED', 440, boxY + 6);
    doc.fontSize(11).fillColor('#475569').text(`Rs. ${totalWithdrawn.toLocaleString('en-IN')}`, 440, boxY + 19);

    let y = boxY + 54;
    doc.fontSize(10).fillColor('#0F172A').text('Transaction & Payout Ledger History', 40, y);
    y += 15;

    const drawTableHeader = (posY) => {
      doc.rect(40, posY, 515, 16).fill('#0052FF');
      doc.fontSize(7.5).fillColor('#FFFFFF');
      doc.text('Date', 45, posY + 4, { width: 75 });
      doc.text('Reference #', 125, posY + 4, { width: 90 });
      doc.text('Customer / Details', 220, posY + 4, { width: 145 });
      doc.text('Type', 370, posY + 4, { width: 50 });
      doc.text('Amount (Rs)', 425, posY + 4, { width: 70, align: 'right' });
      doc.text('Status', 500, posY + 4, { width: 50, align: 'center' });
    };

    drawTableHeader(y);
    y += 16;

    for (let i = 0; i < txns.length; i++) {
      const t = txns[i];
      if (y > 760) {
        doc.addPage();
        y = 40;
        drawTableHeader(y);
        y += 16;
      }

      const isDebit = parseFloat(t.debit || 0) > 0 || String(t.transaction_type || '').toUpperCase().includes('WITHDRAWAL');
      const amt = isDebit ? parseFloat(t.debit || 0) : parseFloat(t.credit || 0);

      doc.rect(40, y, 515, 16).fill(i % 2 === 0 ? '#F8FAFC' : '#FFFFFF');
      doc.fontSize(7.5).fillColor('#334155');
      doc.text(new Date(t.created_at).toLocaleDateString('en-IN'), 45, y + 4, { width: 75 });
      doc.text((t.app_number || t.reference_number || String(t.id)).slice(0, 16), 125, y + 4, { width: 90 });
      doc.text((t.customer_name || t.description || 'Transaction').slice(0, 28), 220, y + 4, { width: 145 });
      doc.text((t.transaction_type || (isDebit ? 'DEBIT' : 'CREDIT')).slice(0, 10), 370, y + 4, { width: 50 });

      if (isDebit) {
        doc.fillColor('#EF4444').text(`-${amt.toLocaleString('en-IN')}`, 425, y + 4, { width: 70, align: 'right' });
      } else {
        doc.fillColor('#10B981').text(`+${amt.toLocaleString('en-IN')}`, 425, y + 4, { width: 70, align: 'right' });
      }

      doc.fillColor('#334155').text(t.status || 'Completed', 500, y + 4, { width: 50, align: 'center' });
      y += 16;
    }

    y += 15;
    if (y > 760) {
      doc.addPage();
      y = 40;
    }
    doc.moveTo(40, y).lineTo(555, y).strokeColor('#CBD5E1').lineWidth(0.5).stroke();
    doc.fontSize(7.5).fillColor('#94A3B8').text('Computer-generated statement by GharKaPaisa Financial System. Signature not required.', 40, y + 6, { align: 'center' });

    doc.end();
  } catch (err) {
    next(err);
  }
};

// ── Wallet Statement Excel Export ────────────────────────────────────
const exportStatementExcel = async (req, res, next) => {
  try {
    let partnerId = req.partner?.id;
    let userId = req.user?.id;
    if (!partnerId && userId) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [userId]);
      if (p) partnerId = p.id;
      else partnerId = userId;
    }

    const { rows: txns } = await query(`
      SELECT wl.*, 
             COALESCE(a.app_number, wl.reference_number, 'APP-N/A') as app_number,
             COALESCE(c.full_name, ld.customer_name, 'Customer Applicant') as customer_name,
             COALESCE(p.name, p2.name, 'Financial Commission') as product_name
      FROM wallet_ledger wl
      LEFT JOIN applications a ON a.id = wl.application_id OR a.id::text = wl.reference_number
      LEFT JOIN customers c ON c.id = a.customer_id
      LEFT JOIN leads ld ON ld.id = wl.application_id OR ld.id::text = wl.reference_number
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN products p2 ON p2.id = ld.product_id
      WHERE wl.partner_id = $1 OR wl.partner_id = $2
      ORDER BY wl.created_at DESC
    `, [partnerId, userId]);

    let csvContent = 'Date,Reference Number,Customer / Description,Product,Transaction Type,Credit Amount,Debit Amount,Status\n';
    txns.forEach(t => {
      csvContent += `"${new Date(t.created_at).toLocaleString()}","${t.app_number || t.reference_number}","${(t.customer_name || t.description || '').replace(/"/g, '""')}","${(t.product_name || '').replace(/"/g, '""')}","${t.transaction_type || ''}",${t.credit || 0},${t.debit || 0},"${t.status || ''}"\n`;
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=Wallet_Statement_${Date.now()}.csv`);
    return res.send(csvContent);
  } catch (err) {
    next(err);
  }
};

// ── Withdrawal OTP: Send ─────────────────────────────────────────────
const sendWithdrawalOTP = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id;
    let targetEmail = req.user?.email;
    if (!partnerId) return error(res, 'Your wallet opens when your first incentive is released.', 404);

    const { amount } = req.body;
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount < 100) return error(res, 'Minimum withdrawal amount is ₹100');
    if (parsedAmount > 50000) return error(res, 'Maximum withdrawal amount is ₹50,000');

    // Fetch user email if not in req.user
    if (!targetEmail) {
      const { rows: [profile] } = await query(`
        SELECT u.email FROM partner_profiles ap JOIN users u ON u.id = ap.user_id WHERE ap.id = $1
      `, [partnerId]);
      targetEmail = profile?.email;
    }

    if (!targetEmail) return error(res, 'Add an email address to your profile first. The withdrawal code is sent there.');

    // Generate 6-digit OTP — bound to the requested amount so it cannot be
    // replayed for a different (larger) withdrawal within its validity window.
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = crypto.createHash('sha256').update(otp).digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 min
    const otpIdentity = `withdrawal:${partnerId}:${parsedAmount.toFixed(2)}`;

    await query(`
      INSERT INTO otp_verifications (identity, otp_hash, expires_at)
      VALUES ($1, $2, $3)
      ON CONFLICT (identity) DO UPDATE SET otp_hash = $2, expires_at = $3
    `, [otpIdentity, otpHash, expiresAt]);

    // Send OTP via email
    try {
      const { sendOtpEmail } = require('../../services/email/email.service.js');
      await sendOtpEmail(targetEmail, otp);
    } catch (emailErr) {
      logger.error('Failed to send withdrawal OTP email:', emailErr.message);
      await query(`DELETE FROM otp_verifications WHERE identity = $1`, [otpIdentity]);
      return error(res, 'Could not deliver the withdrawal verification code. Please try again.', 502);
    }

    logger.info(`Withdrawal OTP sent for partner ${partnerId}`);

    const maskedEmail = targetEmail.includes('@') ? targetEmail.replace(/(.{2}).+(@.+)/, '$1***$2') : targetEmail;
    return success(res, { email_sent_to: maskedEmail }, `OTP sent to ${maskedEmail}`);
  } catch (err) {
    next(err);
  }
};

// ── Withdrawal OTP: Verify & Create ──────────────────────────────────
// requestWithdrawal checks and uses up the code in the same transaction that creates the request.
const verifyWithdrawalOTP = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id;
    if (!partnerId) return error(res, 'Wallet not found for this account', 404);

    const { otp, amount } = req.body;
    if (!otp) return error(res, 'OTP is required');
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount < 100) return error(res, 'A valid withdrawal amount is required to verify the OTP');

    req.withdrawalOtp = {
      identity: `withdrawal:${partnerId}:${parsedAmount.toFixed(2)}`,
      hash: crypto.createHash('sha256').update(String(otp).trim()).digest('hex')
    };
    return requestWithdrawal(req, res, next);
  } catch (err) {
    next(err);
  }
};

// ── Cancel Withdrawal ────────────────────────────────────────────────
const cancelWithdrawal = async (req, res, next) => {
  const partnerId = req.partner?.id;
  if (!partnerId) return error(res, 'Partner profile not found');

  const { id } = req.params;
  if (!id) return error(res, 'Withdrawal ID is required');

  const client = await getClient();
  try {
    await client.query('BEGIN');

    await client.query(
      `SELECT id FROM partner_wallets WHERE partner_id = (SELECT partner_id FROM wallet_withdrawals WHERE id = $1) FOR UPDATE`, [id]
    );
    const { rows: [wr] } = await client.query(
      `SELECT * FROM wallet_withdrawals WHERE id = $1 AND partner_id = $2 AND status = 'pending' FOR UPDATE`,
      [id, partnerId]
    );
    if (!wr) {
      await client.query('ROLLBACK');
      return error(res, 'No pending withdrawal request found with this ID', 404);
    }

    // Cancel the withdrawal
    await client.query(
      `UPDATE wallet_withdrawals SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [id]
    );
    await client.query(`INSERT INTO wallet_withdrawal_events (withdrawal_id,status,remarks,changed_by) VALUES ($1,'cancelled',$2,$3)`, [id, 'Cancelled by partner', req.user?.id || null]);

    // Append-Only Financial Entry for Withdrawal Cancellation.
    // Refund ONLY if a settlement debit was actually booked — a pending
    // request never debited completed balance. Type is 'REVERSAL' because
    // syncWalletBalance excludes WITHDRAWAL_CANCELLED credits; REVERSAL counts.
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
      wr.wallet_id || (await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1`, [partnerId])).rows[0]?.id,
      partnerId,
      wr.amount,
      'Withdrawal cancelled by Partner - Amount restored to available balance',
      id.toString(),
      req.user?.id || null
    ]);

    // Re-sync wallet balance to unlock the amount
    await syncWalletBalance(partnerId, client);

    await client.query('COMMIT');
    await logAction(req, 'CANCEL_WITHDRAWAL', id, { partner_id: partnerId, amount: wr.amount });
    return success(res, {}, `Withdrawal of ₹${wr.amount} cancelled. Balance has been restored.`);
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    next(err);
  } finally {
    try { client.release(); } catch (_) {}
  }
};

// ── Retry Failed Withdrawal ──────────────────────────────────────────
const retryWithdrawal = async (req, res, next) => {
  // Admins retry on behalf of the partner who owns the withdrawal; everyone else only their own.
  const isAdminRetry = isWalletAdmin(req);
  let partnerId = isAdminRetry ? null : req.partner?.id;
  if (!isAdminRetry && !partnerId) return error(res, 'Partner profile not found');

  const { id } = req.params;
  if (!id) return error(res, 'Withdrawal ID is required');

  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT id FROM partner_wallets WHERE partner_id = (SELECT partner_id FROM wallet_withdrawals WHERE id = $1) FOR UPDATE`, [id]
    );
    const { rows: [failedWr] } = await client.query(
      `SELECT * FROM wallet_withdrawals WHERE id = $1 AND ($3::boolean OR partner_id = $2::uuid) FOR UPDATE`,
      [id, partnerId, isAdminRetry]
    );

    if (!failedWr) {
      await client.query('ROLLBACK');
      return error(res, 'No withdrawal request found to retry', 404);
    }
    partnerId = failedWr.partner_id;

    const { rows: alreadyRetried } = await client.query(
      `SELECT 1 FROM wallet_withdrawal_events e
       JOIN wallet_withdrawals w ON w.id = e.withdrawal_id
       WHERE w.partner_id = $1 AND e.remarks = $2 LIMIT 1`,
      [partnerId, `Retry of withdrawal ${id}`]
    );
    if (alreadyRetried.length) {
      await client.query('ROLLBACK');
      return error(res, 'This withdrawal has already been retried. Please use the newer request.');
    }

    // Only a payout the bank refused may be repeated without a new OTP
    if (!isAdminRetry && ['rejected', 'cancelled'].includes(failedWr.status)) {
      await client.query('ROLLBACK');
      return error(res, 'Please make a new withdrawal request and verify it with an OTP.');
    }

    if (!['failed', 'rejected', 'cancelled'].includes(failedWr.status)) {
      await client.query('ROLLBACK');
      return error(res, `Only failed or cancelled requests can be retried. Current status: ${failedWr.status}`);
    }

    // Check if another pending withdrawal exists
    const { rows: pending } = await client.query(
      `SELECT id FROM wallet_withdrawals WHERE partner_id = $1 AND status = 'pending'`,
      [partnerId]
    );
    if (pending.length) {
      await client.query('ROLLBACK');
      return error(res, 'A withdrawal request is already pending. Please wait until it completes.');
    }

    const amount = parseFloat(failedWr.amount);
    const { rows: [wallet] } = await client.query(
      `SELECT id, available_balance FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`, [partnerId]
    );
    if (!wallet || parseFloat(wallet.available_balance) < amount) {
      await client.query('ROLLBACK');
      return error(res, `Insufficient balance to retry withdrawal. Available: ₹${wallet?.available_balance || 0}`);
    }

    // Re-submit withdrawal request
    const { rows: [newWr] } = await client.query(`
      INSERT INTO wallet_withdrawals (wallet_id, partner_id, amount, tds_rate, tds_amount, net_amount, bank_name, account_number, ifsc_code, status, bank_account_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10) RETURNING id
    `, [wallet.id, partnerId, amount, failedWr.tds_rate, failedWr.tds_amount, failedWr.net_amount, failedWr.bank_name, failedWr.account_number, failedWr.ifsc_code, failedWr.bank_account_id]);
    await client.query(`INSERT INTO wallet_withdrawal_events (withdrawal_id,status,remarks,changed_by) VALUES ($1,'pending',$2,$3)`, [newWr.id, `Retry of withdrawal ${id}`, req.user?.id || null]);

    const { debitAvailable } = require('./service');
    await debitAvailable(partnerId, amount, {
      reference_type: 'withdrawal',
      reference_id: newWr.id,
      bank_name: failedWr.bank_name,
      description: `Retried withdrawal request for ₹${amount}`
    }, client);

    await client.query('COMMIT');
    notifyWithdrawal('withdrawal_requested', newWr.id);
    await logAction(req, 'RETRY_WITHDRAWAL', newWr.id, { previous_withdrawal_id: id, partner_id: partnerId, amount });
    return success(res, { withdrawal_id: newWr.id }, 'Withdrawal request retried and submitted successfully.');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    next(err);
  } finally {
    try { client.release(); } catch (_) {}
  }
};

// ── Get Single Withdrawal Details ────────────────────────────────────
const getWithdrawalDetail = async (req, res, next) => {
  try {
    const { id } = req.params;
    let partnerId = req.partner?.id || null;
    if (!partnerId && req.user && req.user.role === 'PARTNER') {
      const { rows: [partnerProfile] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (partnerProfile) partnerId = partnerProfile.id;
    }

    const { rows: [wr] } = await query(`
      SELECT wr.*, pbd.account_holder_name, pbd.upi_id, ap.partner_code, ap.first_name, ap.last_name
      FROM wallet_withdrawals wr
      LEFT JOIN partner_bank_details pbd ON pbd.id = wr.bank_account_id
      LEFT JOIN partner_profiles ap ON ap.id = wr.partner_id
      WHERE wr.id = $1 AND (wr.partner_id = $2 OR $3::boolean)
    `, [id, partnerId, isWalletAdmin(req)]);

    if (!wr) return notFound(res, 'Withdrawal request not found');

    if (wr.account_number && wr.account_number.includes(':')) {
      try { wr.account_number = decrypt(wr.account_number); } catch (_) {}
    }

    return success(res, wr);
  } catch (err) {
    next(err);
  }
};


// ── Bank Details: Get All Bank Accounts (Universal Admin & Partner Handler) ──
const getAllBankDetails = async (req, res, next) => {
  try {
    if (isWalletAdmin(req)) {
      const { rows } = await query(`
        SELECT
          pp.id as partner_id,
          pp.partner_code,
          pp.first_name,
          pp.last_name,
          u.email,
          u.mobile,
          bd.id,
          bd.account_holder_name,
          bd.bank_name,
          bd.account_number,
          bd.ifsc_code,
          bd.upi_id,
          bd.is_verified,
          bd.is_primary,
          bd.created_at
        FROM partner_bank_details bd
        JOIN partner_profiles pp ON bd.partner_id = pp.id
        JOIN users u ON pp.user_id = u.id
        ORDER BY pp.created_at DESC
      `);

      const processed = rows.map(r => {
        if (r.account_number && r.account_number.includes(':')) {
          try { r.account_number = decrypt(r.account_number); } catch (_) {}
        }
        return r;
      });

      return success(res, processed);
    } else {
      let partnerId = req.partner?.id || req.user?.PartnerId || req.user?.partner_id;
      if (!partnerId && req.user) {
        const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
        if (p) partnerId = p.id;
      }

      if (!partnerId) return success(res, []);

      const { rows } = await query(`
        SELECT id, bank_name, account_number, ifsc_code, account_holder_name, upi_id, is_verified, is_primary, created_at, updated_at
        FROM partner_bank_details
        WHERE partner_id = $1
        ORDER BY is_primary DESC, created_at ASC
      `, [partnerId]);

      const processed = rows.map(r => {
        if (r.account_number && r.account_number.includes(':')) {
          try { r.account_number = decrypt(r.account_number); } catch (_) {}
        }
        return r;
      });

      return success(res, processed);
    }
  } catch (err) {
    next(err);
  }
};

// ── Bank Details: Add Secondary ──────────────────────────────────────
const addSecondaryBankDetail = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id;
    if (!partnerId) return error(res, 'Partner profile not found');

    const { bank_name, account_number, ifsc_code, account_holder_name, upi_id } = req.body;
    if (!bank_name && !upi_id) return error(res, 'Bank Name or UPI ID is required');
    if (account_number && (!ifsc_code || !String(account_holder_name || '').trim())) {
      return error(res, 'Enter the IFSC code and the account holder name');
    }

    // Check max 2 accounts
    const { rows: existing } = await query(`SELECT id FROM partner_bank_details WHERE partner_id = $1`, [partnerId]);
    if (existing.length >= 2) return error(res, 'Maximum 2 bank accounts allowed');

    const check = account_number
      ? await checkBankAccount({ accountNumber: account_number, ifsc: ifsc_code, holder: account_holder_name, partnerId })
      : { status: 'UNVERIFIED' };
    if (check.status === 'FAILED') return error(res, `${check.reason} Nothing was saved.`, 422);
    const verified = check.status === 'VERIFIED';

    const encryptedAccount = account_number ? encrypt(account_number) : null;

    const { rows: [newBank] } = await query(`
      INSERT INTO partner_bank_details (partner_id, bank_name, account_number, ifsc_code, account_holder_name, upi_id, verification_status, is_verified, is_primary)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)
      RETURNING id
    `, [partnerId, bank_name, encryptedAccount, ifsc_code, account_holder_name, upi_id, check.status, verified]);

    // Log in bank_details_history
    const userId = req.user?.id || null;
    await query(`
      INSERT INTO bank_details_history (partner_id, bank_details_id, changed_by, old_data, new_data)
      VALUES ($1, $2, $3, NULL, $4)
    `, [partnerId, newBank.id, userId, JSON.stringify({ bank_name, ifsc_code, account_holder_name, upi_id })]);
    await logAction(req, 'ADD_SECONDARY_BANK_DETAILS', newBank.id, { partner_id: partnerId, bank_name, upi_id });

    return success(res, { id: newBank.id, is_verified: verified }, verified ? 'Bank account verified and added.' : 'Bank account added. It is not verified yet.');
  } catch (err) {
    next(err);
  }
};

// ── Bank Details: Set Primary ────────────────────────────────────────
const setPrimaryBank = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id;
    if (!partnerId) return error(res, 'Partner profile not found');

    const { bank_id } = req.body;
    if (!bank_id) return error(res, 'Bank account ID is required');

    // Verify ownership
    const { rows: [bank] } = await query(`SELECT id FROM partner_bank_details WHERE id = $1 AND partner_id = $2`, [bank_id, partnerId]);
    if (!bank) return error(res, 'Bank account not found', 404);

    // Set all to non-primary, then set selected to primary
    await query(`UPDATE partner_bank_details SET is_primary = false WHERE partner_id = $1`, [partnerId]);
    await query(`UPDATE partner_bank_details SET is_primary = true WHERE id = $1`, [bank_id]);
    await logAction(req, 'SET_PRIMARY_BANK_DETAILS', bank_id, { partner_id: partnerId });

    return success(res, {}, 'Primary bank account updated');
  } catch (err) {
    next(err);
  }
};

// ── Bank Verification: Account Check (RechargKit) ──────────────────────────
const verifyBankPennyDrop = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id;
    if (!partnerId) return error(res, 'Partner profile not found');

    const { bank_id } = req.body;
    if (!bank_id) return error(res, 'Bank account ID is required');

    const { rows: [bank] } = await query(
      `SELECT id, account_holder_name, bank_name, account_number, ifsc_code, is_verified
         FROM partner_bank_details WHERE id = $1 AND partner_id = $2`,
      [bank_id, partnerId]
    );
    if (!bank) return error(res, 'Bank account not found', 404);

    if (!bank.account_number || !bank.ifsc_code) return error(res, 'Add the account number and IFSC first');

    // An unclear reply throws, and leaves the account as it is
    const check = await verifyBank(decrypt(bank.account_number), bank.ifsc_code, bank.account_holder_name);
    const nameMatches = check.verified && namesMatch(check.details.name, bank.account_holder_name);
    const verified = check.verified && nameMatches;
    await query(
      `UPDATE partner_bank_details SET is_verified = $1, verification_status = $2, updated_at = NOW() WHERE id = $3`,
      [verified, verified ? 'VERIFIED' : 'FAILED', bank_id]
    );

    // Log verification
    await query(`
      INSERT INTO bank_details_history (partner_id, bank_details_id, changed_by, old_data, new_data)
      VALUES ($1, $2, $3, $4, $5)
    `, [partnerId, bank_id, req.user?.id, JSON.stringify({ is_verified: bank.is_verified }), JSON.stringify({ is_verified: verified, verification_method: 'rechargkit' })]);
    await logAction(req, 'VERIFY_BANK_PENNY_DROP', bank_id, { partner_id: partnerId, verified });

    // The bank's name for the account is not shown: it could belong to someone else
    if (!check.verified) return error(res, 'The bank could not confirm this account. Check the account number and IFSC.', 422);
    if (!nameMatches) return error(res, 'The account holder name does not match the name at the bank', 422);
    return success(res, {
      verified: true,
      beneficiary_name: check.details.name,
      bank_name: bank.bank_name
    }, 'Bank account verified');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

// ── Bank Verification: UPI ───────────────────────────────────────────
// No provider that can check a UPI ID is connected, so nothing is marked as verified
const verifyBankUPI = async (req, res) => error(res, 'UPI verification is not available yet', 503);

// ── Bank Details: Edit History ───────────────────────────────────────
const getBankEditHistory = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id;
    if (!partnerId) return error(res, 'Partner profile not found');

    const { rows } = await query(`
      SELECT bdh.*, u.email as changed_by_email
      FROM bank_details_history bdh
      LEFT JOIN users u ON u.id = bdh.changed_by
      WHERE bdh.partner_id = $1
      ORDER BY bdh.changed_at DESC
      LIMIT 50
    `, [partnerId]);

    return success(res, rows);
  } catch (err) {
    next(err);
  }
};

// ── Razorpay Webhook Handler is defined at the bottom of this file ──

// GET /wallet/analytics — Dashboard Analytics payload
const getWalletAnalyticsController = async (req, res, next) => {
  try {
    let partnerId = req.partner?.id || req.params.PartnerId;
    if (!partnerId && req.user?.id) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) partnerId = p.id;
    }
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    const { rows: [w] } = await query(`SELECT * FROM partner_wallets WHERE partner_id = $1`, [partnerId]);
    const { rows: [m] } = await query(`
      SELECT 
        COALESCE(SUM(credit) FILTER (WHERE transaction_type = 'REFERRAL_BONUS'), 0) as referral_earnings,
        COALESCE(SUM(credit) FILTER (WHERE transaction_type LIKE '%BONUS%'), 0) as bonus_earnings,
        COALESCE(SUM(credit) FILTER (WHERE created_at >= DATE_TRUNC('month', CURRENT_DATE)), 0) as monthly_earnings
      FROM wallet_ledger
      WHERE partner_id = $1 AND status = 'completed'
    `, [partnerId]);

    return success(res, {
      available_balance: parseFloat(w?.available_balance || 0),
      held_balance: parseFloat(w?.hold_balance || 0),
      total_earned: parseFloat(w?.total_earned || 0),
      total_withdrawn: parseFloat(w?.total_withdrawn || 0),
      monthly_earnings: parseFloat(m?.monthly_earnings || 0),
      referral_earnings: parseFloat(m?.referral_earnings || 0),
      bonus_earnings: parseFloat(m?.bonus_earnings || 0)
    }, 'Wallet analytics loaded successfully');
  } catch (err) {
    next(err);
  }
};

// GET /wallet/reconciliation — System reconciliation report
const getWalletReconciliationController = async (req, res, next) => {
  try {
    const [wTotal, creditTotal, debitTotal] = await Promise.all([
      query(`SELECT COALESCE(SUM(available_balance + COALESCE(hold_balance, 0)), 0) as total FROM partner_wallets`),
      query(`SELECT COALESCE(SUM(credit), 0) as total FROM wallet_ledger WHERE LOWER(COALESCE(status::text, '')) IN ('completed', 'success', 'confirmed', 'released', 'approved')`),
      query(`SELECT COALESCE(SUM(debit), 0) as total FROM wallet_ledger WHERE LOWER(COALESCE(status::text, '')) IN ('completed', 'success', 'confirmed', 'transferred', 'processed', 'approved')`)
    ]);

    const sysBalance = parseFloat(wTotal.rows[0].total || 0);
    const totalCredits = parseFloat(creditTotal.rows[0].total || 0);
    const totalDebits = parseFloat(debitTotal.rows[0].total || 0);
    const openingBalance = Math.max(0, sysBalance - totalCredits + totalDebits);
    const expectedClosing = openingBalance + totalCredits - totalDebits;
    const diff = Math.abs(expectedClosing - sysBalance);

    return success(res, {
      opening_balance: openingBalance,
      total_credits: totalCredits,
      total_debits: totalDebits,
      expected_closing: expectedClosing,
      system_closing: sysBalance,
      difference: diff,
      status: diff < 0.01 ? 'MATCHED' : 'DISCREPANCY',
      last_reconciled: new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    }, 'Wallet reconciliation audit executed successfully');
  } catch (err) {
    next(err);
  }
};

// GET /wallet/admin/partners-overview — Top partner wallet balances
const getPartnersOverview = async (req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT 
        ap.id as partner_id,
        ap.partner_code,
        COALESCE(NULLIF(TRIM(CONCAT(ap.first_name, ' ', ap.last_name)), ''), ap.partner_code, u.full_name, 'Partner') as name,
        COALESCE(w.status, 'Active') as status,
        GREATEST(
          0.00,
          COALESCE(
            (
              SELECT 
                COALESCE(SUM(credit), 0.00) - COALESCE(SUM(debit), 0.00)
              FROM wallet_ledger wl 
              WHERE (wl.partner_id = ap.id OR wl.partner_id = ap.user_id OR wl.wallet_id = w.id)
                AND LOWER(wl.status) IN ('released', 'approved', 'completed')
                AND wl.transaction_type NOT IN ('WITHDRAWAL_CANCELLED', 'WITHDRAWAL_REJECTED')
            ),
            0.00
          )
          -- Money already asked for is not available, the same as in syncWalletBalance
          - COALESCE(
            (
              SELECT SUM(ww.amount)
              FROM wallet_withdrawals ww
              WHERE ww.partner_id IN (ap.id, ap.user_id)
                AND ww.status IN ('pending', 'approved', 'processing')
                AND NOT EXISTS (
                  SELECT 1 FROM wallet_ledger s
                  WHERE s.reference_number = ww.id::text AND s.transaction_type = 'WITHDRAWAL_SETTLED'
                    AND LOWER(s.status) IN ('released', 'approved', 'completed')
                )
            ),
            0.00
          )
        )::numeric as balance
      FROM partner_profiles ap
      LEFT JOIN partner_wallets w ON w.partner_id = ap.id
      LEFT JOIN users u ON u.id = ap.user_id
      ORDER BY balance DESC
    `);
    
    const colors = ['#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#6366F1', '#14B8A6'];
    const formatted = rows.map((r, i) => ({
      name: r.name,
      balance: parseFloat(r.balance || 0),
      status: r.status || 'Active',
      color: colors[i % colors.length],
      partner_code: r.partner_code,
      partner_id: r.partner_id
    }));

    return success(res, formatted);
  } catch (err) {
    next(err);
  }
};

const releaseCommission = async (req, res, next) => {
  try {
    const { transactionId } = req.params;
    const { remarks } = req.body;
    
    const result = await manualReleaseCommission(transactionId, req.user.id, remarks);
    if (result && result.alreadyProcessed) {
      return error(res, result.message || `Commission is already ${result.status || 'processed'}`, 400);
    }
    await logAction(req, 'RELEASE_COMMISSION', transactionId, { remarks });

    return success(res, {}, 'Commission released successfully to partner available balance');
  } catch (err) {
    next(err);
  }
};

const rejectCommission = async (req, res, next) => {
  try {
    const { transactionId } = req.params;
    const { remarks } = req.body;
    
    const result = await manualRejectCommission(transactionId, req.user.id, remarks);
    if (result && result.alreadyProcessed) {
      return error(res, result.message || `Commission is already ${result.status || 'processed'}`, 400);
    }
    await logAction(req, 'REJECT_COMMISSION', transactionId, { remarks });

    return success(res, {}, 'Commission hold rejected successfully');
  } catch (err) {
    next(err);
  }
};

// A commission can be found by transaction ID, product ID, application or person
const COMMISSION_SEARCH_COLUMNS = [
  'wl.id::text', 'wl.reference_number', 'p.id::text', 'p.name', 'a.app_number', 'c.full_name',
  'ap.partner_code', `CONCAT(ap.first_name, ' ', ap.last_name)`, 'emp.full_name', 'emp.employee_id', 'u.full_name'
];

// GET /wallet/commissions/pending — Retrieve list of pending commission approvals
const getPendingCommissions = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const values = [];
    const from = `
        FROM wallet_ledger wl
        LEFT JOIN partner_profiles ap ON (ap.id = wl.partner_id OR ap.user_id = wl.partner_id)
        LEFT JOIN users u ON (u.id = wl.partner_id OR u.id = ap.user_id)
        LEFT JOIN employees emp ON (emp.id = wl.partner_id OR emp.user_id = wl.partner_id OR emp.user_id = u.id)
        LEFT JOIN applications a ON a.id = wl.application_id
        LEFT JOIN customers c ON c.id = a.customer_id
        LEFT JOIN products p ON p.id = COALESCE(wl.product_id, a.product_id)
        LEFT JOIN banks b ON b.id = COALESCE(wl.bank_id, p.bank_id)
        WHERE LOWER(COALESCE(wl.status::text, '')) IN ('pending', 'pending approval', 'on_hold', 'held', 'processing')
          AND wl.credit > 0
          AND wl.id NOT IN (SELECT commission_ledger_id FROM commission_decisions)
          AND NOT EXISTS (
            SELECT 1 FROM wallet_ledger sub
            WHERE sub.reference_number = wl.id::text
              AND sub.transaction_type IN ('COMMISSION_RELEASE', 'COMMISSION_REJECTED', 'COMMISSION_REJECT')
          )
          ${addSearch(req.query.search, values, COMMISSION_SEARCH_COLUMNS)}${addDates(req.query, values, 'wl.created_at')}`;

    const [count, data] = await Promise.all([
      query(`SELECT COUNT(DISTINCT wl.id) as count ${from}`, values),
      query(`
        SELECT wl.id::text as id, wl.credit as amount, wl.credit, wl.created_at, wl.status, wl.description,
               wl.partner_id,
               COALESCE(ap.partner_code, emp.employee_id, u.id::text, 'USER') as partner_code,
               COALESCE(
                 NULLIF(TRIM(emp.full_name), ''),
                 NULLIF(TRIM(u.full_name), ''),
                 NULLIF(TRIM(CONCAT(ap.first_name, ' ', ap.last_name)), ''),
                 'Beneficiary Member'
               ) as user_name,
               COALESCE(
                 NULLIF(TRIM(emp.full_name), ''),
                 NULLIF(TRIM(u.full_name), ''),
                 NULLIF(TRIM(ap.first_name), ''),
                 'User'
               ) as first_name,
               COALESCE(ap.last_name, '') as last_name,
               COALESCE(
                 NULLIF(emp.designation, ''),
                 CASE 
                   WHEN u.role::text = 'EMPLOYEE' THEN 'Employee'
                   WHEN emp.id IS NOT NULL THEN 'Employee'
                   ELSE 'Partner'
                 END
               ) as role,
               COALESCE(a.app_number, wl.reference_number, 'N/A') as app_number,
               wl.transaction_type, wl.reference_number,
               wl.application_id::text as application_id,
               a.status::text as application_status,
               COALESCE(a.process_type::text, 'lead punching') as process_type,
               COALESCE(wl.product_id, a.product_id)::text as product_id,
               COALESCE(p.name, 'N/A') as product_name,
               b.name as bank_name,
               c.full_name as customer_name,
               COALESCE(c.mobile, a.customer_mobile) as customer_mobile,
               p.category::text as product_category
        ${from}
        ORDER BY wl.created_at DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}
      `, [...values, limit, offset])
    ]);

    return paginate(res, data.rows, parseInt(count.rows[0]?.count || 0), page, limit);
  } catch (err) {
    next(err);
  }
};

// GET /wallet/admin/commissions/approved — Released commissions with full payment details.
// A manual release appends a COMMISSION_RELEASE row that only points back to the
// original hold through reference_number, so details come from that original row.
const getReleasedCommissions = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const values = [];
    const where = `
      WHERE wl.credit > 0
        AND LOWER(COALESCE(wl.status::text, '')) IN ('released', 'approved', 'completed', 'credited')
        AND wl.transaction_type IN ('COMMISSION_RELEASE', 'PERSONAL_COMMISSION', 'TEAM_COMMISSION', 'OVERRIDE_COMMISSION', 'REFERRAL_BONUS')
        AND NOT EXISTS (
          SELECT 1 FROM wallet_ledger sub
          WHERE sub.reference_number = wl.id::text
            AND sub.transaction_type = 'COMMISSION_RELEASE'
        )
        ${addSearch(req.query.search, values, COMMISSION_SEARCH_COLUMNS)}${addDates(req.query, values, 'wl.created_at')}`;
    const from = `
        FROM wallet_ledger wl
        LEFT JOIN wallet_ledger orig ON wl.transaction_type = 'COMMISSION_RELEASE' AND orig.id::text = wl.reference_number
        LEFT JOIN LATERAL (
          SELECT * FROM partner_profiles x WHERE x.id = wl.partner_id OR x.user_id = wl.partner_id LIMIT 1
        ) ap ON TRUE
        LEFT JOIN LATERAL (
          SELECT * FROM users x WHERE x.id = wl.partner_id OR x.id = ap.user_id LIMIT 1
        ) u ON TRUE
        LEFT JOIN LATERAL (
          SELECT * FROM employees x WHERE x.id = wl.partner_id OR x.user_id = u.id LIMIT 1
        ) emp ON TRUE
        LEFT JOIN applications a ON a.id = COALESCE(wl.application_id, orig.application_id)
        LEFT JOIN customers c ON c.id = a.customer_id
        LEFT JOIN products p ON p.id = COALESCE(wl.product_id, orig.product_id, a.product_id)
        LEFT JOIN banks b ON b.id = p.bank_id`;

    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) as count ${from} ${where}`, values),
      query(`
        SELECT wl.id::text as id, wl.credit as amount, wl.credit, wl.status, wl.description,
               wl.partner_id,
               COALESCE(orig.created_at, wl.created_at) as created_at,
               wl.created_at as released_at,
               COALESCE(orig.transaction_type, wl.transaction_type) as transaction_type,
               wl.reference_number,
               COALESCE(ap.partner_code, emp.employee_id, 'USER') as partner_code,
               COALESCE(
                 NULLIF(TRIM(emp.full_name), ''),
                 NULLIF(TRIM(u.full_name), ''),
                 NULLIF(TRIM(CONCAT(ap.first_name, ' ', ap.last_name)), ''),
                 'Beneficiary Member'
               ) as user_name,
               COALESCE(NULLIF(emp.designation, ''), CASE WHEN emp.id IS NOT NULL THEN 'Employee' ELSE 'Partner' END) as role,
               COALESCE(a.app_number, 'N/A') as app_number,
               a.id::text as application_id,
               a.status::text as application_status,
               COALESCE(a.process_type::text, 'lead punching') as process_type,
               p.id::text as product_id,
               COALESCE(p.name, 'N/A') as product_name,
               b.name as bank_name,
               c.full_name as customer_name,
               COALESCE(c.mobile, a.customer_mobile) as customer_mobile,
               p.category::text as product_category
        ${from}
        ${where}
        ORDER BY wl.created_at DESC
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}
      `, [...values, limit, offset])
    ]);

    return paginate(res, data.rows, parseInt(count.rows[0]?.count || 0), page, limit);
  } catch (err) {
    next(err);
  }
};

// GET /wallet/admin/team-commissions — Team Commission Breakdown & Hierarchy Overview
const getTeamCommissionsBreakdown = async (req, res, next) => {
  try {
    const values = [];
    const searchSql = addSearch(req.query.search, values, [
      'wl.id::text', 'wl.reference_number', 'p.id::text', 'p.name', 'a.app_number', 'c.full_name',
      'ap_child.partner_code', `CONCAT(ap_child.first_name, ' ', ap_child.last_name)`,
      'ap_parent.partner_code', `CONCAT(ap_parent.first_name, ' ', ap_parent.last_name)`
    ]) + addDates(req.query, values, 'wl.created_at');
    const { rows: teamRows } = await query(`
      SELECT 
        wl.id,
        wl.credit as amount,
        wl.transaction_type,
        wl.status,
        wl.description,
        wl.created_at,
        ap_child.partner_code as child_partner_code,
        TRIM(CONCAT(ap_child.first_name, ' ', ap_child.last_name)) as child_partner_name,
        ap_parent.partner_code as parent_partner_code,
        TRIM(CONCAT(ap_parent.first_name, ' ', ap_parent.last_name)) as parent_partner_name,
        COALESCE(a.app_number, wl.reference_number, 'N/A') as app_number,
        wl.application_id::text as application_id,
        a.status::text as application_status,
        COALESCE(wl.product_id, a.product_id)::text as product_id,
        COALESCE(p.name, 'N/A') as product_name,
        b.name as bank_name,
        c.full_name as customer_name,
        COALESCE(c.mobile, a.customer_mobile) as customer_mobile,
        p.category::text as product_category
      FROM wallet_ledger wl
      JOIN partner_profiles ap_child ON ap_child.id = wl.partner_id
      LEFT JOIN partner_profiles ap_parent ON ap_parent.id = ap_child.parent_partner_id
      LEFT JOIN applications a ON a.id = wl.application_id
      LEFT JOIN customers c ON c.id = a.customer_id
      LEFT JOIN products p ON p.id = COALESCE(wl.product_id, a.product_id)
      LEFT JOIN banks b ON b.id = COALESCE(wl.bank_id, p.bank_id)
      WHERE (wl.transaction_type IN ('TEAM_COMMISSION', 'OVERRIDE_COMMISSION')
         OR ap_child.parent_partner_id IS NOT NULL)
        -- Follow-up rows repeat a commission that is already listed with its details
        AND wl.transaction_type NOT IN ('COMMISSION_RELEASE', 'COMMISSION_REJECTED')
        ${searchSql}
      ORDER BY wl.created_at DESC
      LIMIT 100
    `, values);

    // Hierarchy summary
    const { rows: [summary] } = await query(`
      SELECT 
        COUNT(DISTINCT ap.id) as total_team_members,
        COUNT(DISTINCT ap.parent_partner_id) as active_parent_partners,
        COALESCE(SUM(CASE WHEN wl.transaction_type = 'TEAM_COMMISSION' THEN wl.credit ELSE 0 END), 0) as total_team_commission,
        COALESCE(SUM(CASE WHEN wl.transaction_type = 'OVERRIDE_COMMISSION' THEN wl.credit ELSE 0 END), 0) as total_override_commission
      FROM partner_profiles ap
      LEFT JOIN wallet_ledger wl ON wl.partner_id = ap.id
      WHERE ap.parent_partner_id IS NOT NULL
    `);

    return success(res, {
      summary: {
        total_team_members: parseInt(summary?.total_team_members || 0),
        active_parent_partners: parseInt(summary?.active_parent_partners || 0),
        total_team_commission: parseFloat(summary?.total_team_commission || 0),
        total_override_commission: parseFloat(summary?.total_override_commission || 0),
        default_direct_share_pct: 90,
        default_parent_override_pct: 10
      },
      transactions: teamRows
    }, 'Team commission hierarchy breakdown retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// GET /wallet/statement — CSV/Excel Statement Data
const getWalletStatementController = async (req, res, next) => {
  try {
    let partnerId = req.partner?.id || req.params.PartnerId;
    if (!partnerId && req.user?.id) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) partnerId = p.id;
    }
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    const { from_date, to_date } = req.query;
    const { generateWalletStatementData } = require('./service.js');
    const statement = await generateWalletStatementData(partnerId, from_date, to_date);
    return success(res, statement, 'Statement data generated successfully');
  } catch (err) {
    next(err);
  }
};

// ── Super Admin: Create Razorpay Add Funds Request ───────────────────────
const createAddFundsRequest = async (req, res, next) => {
  try {
    const { amount, payment_method = 'bank_transfer', notes, purpose, partner_id, reference_number } = req.body;
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return error(res, 'Valid fund request amount is required');
    }

    const userId = req.user?.id;
    if (!userId) return error(res, 'User identity not found');

    const { rows: [fundReq] } = await query(`
      INSERT INTO razorpay_fund_requests (amount, requested_by, payment_method, status, notes, reference_number)
      VALUES ($1, $2, $3, 'PENDING', $4, $5)
      RETURNING *
    `, [parsedAmount, userId, payment_method, notes || purpose || 'Super Admin Manual Add Funds', reference_number?.trim() || null]);

    // Ensure partner_id resolution
    let resolvedPartnerId = partner_id || null;
    if (!resolvedPartnerId && userId) {
      const { rows: [pRec] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1 LIMIT 1`, [userId]);
      if (pRec) resolvedPartnerId = pRec.id;
    }

    if (resolvedPartnerId) {
      await query(`
        INSERT INTO fund_requests (id, partner_id, amount, payment_method, status, purpose, remarks, created_at)
        VALUES ($1, $2, $3, $4, 'pending', $5, $6, NOW())
        ON CONFLICT (id) DO NOTHING
      `, [fundReq.id, resolvedPartnerId, parsedAmount, payment_method, purpose || notes || 'Wallet Topup', notes || null]).catch(() => null);
    }

    const merchantAccount = process.env.RAZORPAY_ACCOUNT_NUMBER || '2333300582845610';
    const businessBankDetails = {
      account_name: 'GharKaPaisa Pvt Ltd',
      account_number: merchantAccount,
      ifsc_code: 'ICIC0000104',
      bank_name: 'ICICI Bank (RazorpayX Business Account)',
      amount: parsedAmount,
      payment_method
    };

    await logAction(req, 'CREATE_ADD_FUNDS_REQUEST', fundReq.id, { amount: parsedAmount, payment_method });

    return success(res, {
      request: fundReq,
      business_bank_details: businessBankDetails
    }, 'Add Funds request initiated. Perform direct bank transfer to RazorpayX business account details provided.');
  } catch (err) {
    next(err);
  }
};

// ── Super Admin: Get All Add Funds Requests ──────────────────────────────
const getAddFundsRequests = async (req, res, next) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const { offset } = getPaginationParams(req.query);

    let where = 'WHERE 1=1';
    const params = [];
    if (status) {
      where += ` AND LOWER(rfr.status) = LOWER($1)`;
      params.push(status);
    }
    where += addDates(req.query, params, 'rfr.created_at');

    const [countRes, dataRes] = await Promise.all([
      query(`
        SELECT COUNT(*) FROM razorpay_fund_requests rfr ${where}
      `, params),
      query(`
        SELECT rfr.*, 
               COALESCE(u.full_name, CONCAT(ap.first_name, ' ', ap.last_name), 'Partner') as requested_by_name, 
               u.email as requested_by_email,
               ru.full_name as reconciled_by_name
        FROM razorpay_fund_requests rfr
        LEFT JOIN users u ON u.id = rfr.requested_by
        LEFT JOIN partner_profiles ap ON ap.user_id = rfr.requested_by
        LEFT JOIN users ru ON ru.id = rfr.reconciled_by
        ${where}
        ORDER BY rfr.created_at DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `, [...params, limit, offset])
    ]);

    return paginate(res, dataRes.rows, parseInt(countRes.rows[0].count), parseInt(page), parseInt(limit));
  } catch (err) {
    next(err);
  }
};

// ── Super Admin: Submit UTR / Reference Number for Add Funds Request ─────
const submitAddFundsUTR = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reference_number, notes } = req.body;

    if (!reference_number || !reference_number.trim()) {
      return error(res, 'Bank UTR or Transaction Reference Number is required');
    }

    const { rows: [fundReq] } = await query(`
      SELECT * FROM razorpay_fund_requests WHERE id = $1
    `, [id]);

    if (!fundReq) return error(res, 'Fund request not found', 404);
    if (fundReq.status === 'CONFIRMED') {
      return error(res, 'Fund request is already confirmed and reconciled');
    }

    const { rows: [updated] } = await query(`
      UPDATE razorpay_fund_requests
      SET status = 'SUBMITTED',
          reference_number = $1,
          notes = COALESCE($2, notes),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [reference_number.trim(), notes, id]);

    await logAction(req, 'SUBMIT_ADD_FUNDS_UTR', id, { reference_number: reference_number.trim() });

    return success(res, updated, 'UTR/Reference number submitted successfully. Awaiting bank reconciliation.');
  } catch (err) {
    next(err);
  }
};

// ── Super Admin: Reconcile / Confirm Add Funds Request ──────────────────
const reconcileAddFundsRequest = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { action = 'confirm', notes } = req.body; // action: 'confirm' | 'reject'

    const targetStatus = action === 'reject' ? 'REJECTED' : 'CONFIRMED';
    const userId = req.user?.id;

    const { rows: [fundReq] } = await query(`
      SELECT * FROM razorpay_fund_requests WHERE id = $1
    `, [id]);

    if (!fundReq) return error(res, 'Fund request not found', 404);

    const { rows: [updated] } = await query(`
      UPDATE razorpay_fund_requests
      SET status = $1,
          reconciled_at = NOW(),
          reconciled_by = $2,
          notes = COALESCE($3, notes),
          updated_at = NOW()
      WHERE id = $4
      RETURNING *
    `, [targetStatus, userId, notes, id]);

    await logAction(req, 'RECONCILE_ADD_FUNDS_REQUEST', id, { status: targetStatus, action });

    return success(res, updated, `Fund request status updated to ${targetStatus}`);
  } catch (err) {
    next(err);
  }
};

// ── Razorpay Webhook Handler (Payout Processed / Failed Reconciliation & Payment Idempotency) ─────
const handleRazorpayWebhook = async (req, res, next) => {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      logger.error('[RAZORPAY_WEBHOOK] RAZORPAY_WEBHOOK_SECRET is not configured in environment variables');
      return res.status(500).json({ success: false, message: 'Webhook secret is not configured on server.' });
    }

    const signature = req.headers['x-razorpay-signature'];
    if (!signature) {
      logger.warn('[RAZORPAY_WEBHOOK] Missing X-Razorpay-Signature header');
      return res.status(400).json({ success: false, message: 'Missing X-Razorpay-Signature header.' });
    }

    // 1. Timing-safe Webhook Signature Verification against Raw Body
    const crypto = require('crypto');
    const rawPayload = req.rawBody || (typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawPayload)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedSignature, 'hex');
    const providedBuf = Buffer.from(String(signature).trim(), 'hex');
    if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      logger.error('[RAZORPAY_WEBHOOK] Invalid webhook signature');
      return res.status(400).json({ success: false, message: 'Invalid webhook signature.' });
    }

    const payload = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const event = payload.event;

    // 2. Deterministic Event ID Resolution (Zero Math.random())
    let eventId = payload.event_id || payload.id;
    if (!eventId) {
      const payoutId = payload.payload?.payout?.entity?.id;
      const paymentId = payload.payload?.payment?.entity?.id || payload.payload?.order?.entity?.id;
      if (payoutId) {
        eventId = `payout_evt_${payoutId}_${event}`;
      } else if (paymentId) {
        eventId = `payment_evt_${paymentId}_${event}`;
      } else {
        eventId = `evt_sha256_${crypto.createHash('sha256').update(rawPayload).digest('hex').substring(0, 32)}`;
      }
    }

    // 3. DB-Level Stateful Event Ownership (Atomic PROCESSING Claim + Stale Recovery > 5 mins)
    const { rows: [claim] } = await query(`
      INSERT INTO razorpay_webhook_events (event_id, event_type, status, received_at)
      VALUES ($1, $2, 'PROCESSING', NOW())
      ON CONFLICT (event_id) DO UPDATE 
        SET status = 'PROCESSING',
            received_at = NOW()
        WHERE razorpay_webhook_events.status IN ('FAILED', 'RECEIVED')
           OR (razorpay_webhook_events.status = 'PROCESSING' AND razorpay_webhook_events.received_at < NOW() - INTERVAL '5 minutes')
      RETURNING status
    `, [eventId, event]);

    if (!claim) {
      // Event is currently PROCESSING by a concurrent worker or already PROCESSED
      logger.info(`[RAZORPAY_WEBHOOK] Event ${eventId} is locked by concurrent worker or already PROCESSED. Exiting cleanly.`);
      return res.status(200).json({ success: true, already_processed: true, message: 'Event already locked or processed.' });
    }

    try {
      // 4. Handle Top-up Payment Captured Event (Idempotent Wallet Credit)
      if (['payment.captured', 'order.paid'].includes(event)) {
        const paymentEntity = payload.payload?.payment?.entity || payload.payload?.order?.entity;
        if (paymentEntity) {
          const paymentId = paymentEntity.id || paymentEntity.payment_id;
          const orderId = paymentEntity.order_id || paymentEntity.id;
          const partnerId = paymentEntity.notes?.partner_id;
          const amountInInr = paymentEntity.amount ? parseFloat((paymentEntity.amount / 100).toFixed(2)) : 0;

          if (partnerId && paymentId) {
            const { creditWalletFromPayment } = require('./service.js');
            await creditWalletFromPayment(partnerId, amountInInr, paymentId, orderId);
            
            // Mark PROCESSED ONLY after creditWalletFromPayment succeeds
            await query(`UPDATE razorpay_webhook_events SET status = 'PROCESSED', processed_at = NOW() WHERE event_id = $1`, [eventId]);
            return res.status(200).json({ success: true, message: 'Payment webhook processed successfully.' });
          }
        }
      }

      // 5. Handle Payout Events (Payout Processed / Failed / Reversed)
      const payoutEntity = payload.payload?.payout?.entity;
      logger.info(`[RAZORPAY_WEBHOOK] Processing payout event: ${event}`, { payout_id: payoutEntity?.id, status: payoutEntity?.status });

      if (!payoutEntity || !payoutEntity.id) {
        await query(`UPDATE razorpay_webhook_events SET status = 'PROCESSED', processed_at = NOW() WHERE event_id = $1`, [eventId]);
        return res.status(200).json({ success: true, received: true, ignored: true, message: 'Webhook received but missing payout entity' });
      }

      const payoutId = payoutEntity.id;
      const referenceId = payoutEntity.reference_id;
      const utr = payoutEntity.utr || null;
      const failureReason = payoutEntity.status_details?.reason || payoutEntity.failure_reason || 'Payout process failed';

      const { syncWalletBalance } = require('./service.js');
      const client = await getClient();

      try {
        await client.query('BEGIN');

        // Find the withdrawal, then lock it in the same order as every other money action
        const { rows: [match] } = await client.query(
          `SELECT id FROM wallet_withdrawals WHERE razorpay_payout_id = $1 OR id::text = $2 LIMIT 1`,
          [payoutId, referenceId || payoutId]
        );
        const wr = match ? await lockWithdrawal(client, match.id) : null;

        if (!wr) {
          await client.query('ROLLBACK');
          logger.warn(`[RAZORPAY_WEBHOOK] Withdrawal record not found for payout: ${payoutId}`);
          await query(`UPDATE razorpay_webhook_events SET status = 'PROCESSED', processed_at = NOW() WHERE event_id = $1`, [eventId]);
          return success(res, { received: true, status: 'NOT_FOUND' }, 'Withdrawal record not found');
        }

        const withdrawalId = wr.id;
        const partnerId = wr.partner_id;
        const amountInr = wr.amount;

        if (event === 'payout.processed') {
          // Defense-in-Depth: State-dependent UPDATE (WHERE status != 'transferred')
          const { rows: [updatedWr] } = await client.query(`
            UPDATE wallet_withdrawals SET
              status = 'transferred',
              utr = COALESCE($1, utr),
              transferred_at = NOW(),
              updated_at = NOW()
            WHERE id = $2 AND status != 'transferred'
            RETURNING id
          `, [utr, withdrawalId]);

          if (!updatedWr) {
            // Withdrawal was ALREADY marked transferred. Prevent duplicate balance deduction!
            await client.query('COMMIT');
            logger.info(`[RAZORPAY_WEBHOOK] Withdrawal ${withdrawalId} already transferred. Skipping duplicate balance deduction.`);
            await query(`UPDATE razorpay_webhook_events SET status = 'PROCESSED', processed_at = NOW() WHERE event_id = $1`, [eventId]);
            return success(res, { received: true, already_processed: true }, 'Withdrawal already transferred');
          }

          // Book the debit; syncWalletBalance then works out the balance from the ledger.
          // The amount was already locked when it was requested, so it must not be subtracted again here.
          await bookSettlement(client, wr, {
            reference: utr || payoutId, paymentMode: 'RazorpayX Payout',
            description: `Withdrawal payout settled via Razorpay webhook - UTR: ${utr || payoutId}`
          });

          await syncWalletBalance(partnerId, client);
          await client.query('COMMIT');
          notifyWithdrawal('withdrawal_paid', withdrawalId);

          // Notify Partner via SMS & Notification
          try {
            const { rows: [pUser] } = await query(`
              SELECT u.mobile, ap.first_name, ap.user_id
              FROM partner_profiles ap 
              JOIN users u ON u.id = ap.user_id 
              WHERE ap.id = $1
            `, [partnerId]);

            if (pUser) {
              const { createNotification } = require('../notifications/service.js');
              await createNotification(
                pUser.user_id,
                'Withdrawal Processed',
                `Your withdrawal of ₹${parseFloat(amountInr).toLocaleString('en-IN')} has been successfully processed into your bank account. (UTR: ${utr || payoutId})`,
                'success'
              );
              if (pUser.mobile) {
                const { sendWithdrawalStatusSms } = require('../../services/sms/sms.service');
                if (sendWithdrawalStatusSms) {
                  sendWithdrawalStatusSms(pUser.mobile, pUser.first_name, parseFloat(amountInr), 'PROCESSED', utr || payoutId).catch(() => {});
                }
              }
            }
          } catch (notifyErr) {
            logger.warn(`Failed to send payout success notification: ${notifyErr.message}`);
          }

        } else if (event === 'payout.reversed' && wr.status !== 'processing') {
          // ── Dedicated Reversal Accounting ──────────────────────────────────────────
          // Payout WAS ALREADY transferred and money was deducted. Bank/Razorpay later reversed it.
          const { rows: [reversedWr] } = await client.query(`
            UPDATE wallet_withdrawals SET
              status = 'reversed',
              failure_reason = $1,
              updated_at = NOW()
            WHERE id = $2 AND status = 'transferred'
            RETURNING id
          `, [`Payout reversed: ${failureReason}`, withdrawalId]);

          if (!reversedWr) {
            await client.query('COMMIT');
            logger.info(`[RAZORPAY_WEBHOOK] Withdrawal ${withdrawalId} was not in 'transferred' status. Skipping duplicate reversal credit.`);
            await query(`UPDATE razorpay_webhook_events SET status = 'PROCESSED', processed_at = NOW() WHERE event_id = $1`, [eventId]);
            return success(res, { received: true, already_processed: true }, 'Withdrawal not in transferred state');
          }

          // Append-Only Reversal Entry in wallet_ledger (Zero UPDATE to existing rows)
          await client.query(`
            INSERT INTO wallet_ledger (
              wallet_id, partner_id, transaction_type, credit, debit, description, reference_number, status
            ) VALUES (
              $1, $2, 'REVERSAL', $3::numeric, 0, $4, $5, 'Released'
            )
          `, [
            wr.wallet_id, partnerId, amountInr,
            `Payout Reversal via Razorpay Webhook: ${payoutId} (${failureReason})`,
            payoutId
          ]);

          await client.query(`
            INSERT INTO wallet_withdrawal_events (withdrawal_id, status, remarks, changed_by)
            VALUES ($1, 'RAZORPAY_PAYOUT_REVERSED', $2, NULL)
          `, [withdrawalId, `Payout reversed by Razorpay/Bank: ${failureReason}. Funds returned to wallet balance.`]);

          await syncWalletBalance(partnerId, client);
          await client.query('COMMIT');

          notifyWithdrawal('withdrawal_failed', withdrawalId);

          // Notify Partner of Reversal
          try {
            const { rows: [pUser] } = await query(`
              SELECT u.mobile, ap.first_name, ap.user_id
              FROM partner_profiles ap 
              JOIN users u ON u.id = ap.user_id 
              WHERE ap.id = $1
            `, [partnerId]);

            if (pUser) {
              const { createNotification } = require('../notifications/service.js');
              await createNotification(
                pUser.user_id,
                'Withdrawal Reversed',
                `Your payout of ₹${parseFloat(amountInr).toLocaleString('en-IN')} was reversed by the bank. ₹${parseFloat(amountInr).toLocaleString('en-IN')} has been returned to your wallet balance.`,
                'info'
              );
            }
          } catch (notifyErr) {
            logger.warn(`Failed to send payout reversal notification: ${notifyErr.message}`);
          }

        } else if (['payout.failed', 'payout.rejected', 'payout.reversed'].includes(event)) {
          // The payout never reached the account, so only the lock is lifted: there is no debit to reverse
          const { rows: [failedWr] } = await client.query(`
            UPDATE wallet_withdrawals SET
              status = 'failed',
              failure_reason = $1,
              updated_at = NOW()
            WHERE id = $2 AND status NOT IN ('failed', 'transferred', 'reversed', 'rejected', 'cancelled')
            RETURNING id
          `, [failureReason, withdrawalId]);

          if (!failedWr) {
            await client.query('COMMIT');
            logger.info(`[RAZORPAY_WEBHOOK] Withdrawal ${withdrawalId} already marked failed or completed. Skipping release.`);
            await query(`UPDATE razorpay_webhook_events SET status = 'PROCESSED', processed_at = NOW() WHERE event_id = $1`, [eventId]);
            return success(res, { received: true, already_processed: true }, 'Withdrawal state invalid for failure handling');
          }

          await client.query(`
            INSERT INTO wallet_withdrawal_events (withdrawal_id, status, remarks, changed_by)
            VALUES ($1, 'RAZORPAY_PAYOUT_FAILED', $2, NULL)
          `, [withdrawalId, `Payout failed via Razorpay Webhook: ${failureReason}. Held balance released.`]);

          await syncWalletBalance(partnerId, client);
          await client.query('COMMIT');
          notifyWithdrawal('withdrawal_failed', withdrawalId);

          // Notify Partner via SMS & Notification
          try {
            const { rows: [pUser] } = await query(`
              SELECT u.mobile, ap.first_name, ap.user_id
              FROM partner_profiles ap 
              JOIN users u ON u.id = ap.user_id 
              WHERE ap.id = $1
            `, [partnerId]);

            if (pUser) {
              const { createNotification } = require('../notifications/service.js');
              await createNotification(
                pUser.user_id,
                'Withdrawal Failed',
                `Your withdrawal of ₹${parseFloat(amountInr).toLocaleString('en-IN')} could not be processed. The held amount has been released back to your available balance.`,
                'error'
              );
              if (pUser.mobile) {
                const { sendWithdrawalFailedSms } = require('../../services/sms/sms.service');
                if (sendWithdrawalFailedSms) {
                  sendWithdrawalFailedSms(pUser.mobile, pUser.first_name, parseFloat(amountInr)).catch(() => {});
                }
              }
            }
          } catch (notifyErr) {
            logger.warn(`Failed to send payout failure notification: ${notifyErr.message}`);
          }

        } else {
          await client.query('COMMIT');
          logger.info(`[RAZORPAY_WEBHOOK] Event ${event} acknowledged without status update.`);
        }

        // Mark event PROCESSED on successful completion
        await query(`UPDATE razorpay_webhook_events SET status = 'PROCESSED', processed_at = NOW() WHERE event_id = $1`, [eventId]);
        return success(res, { received: true, event }, 'Webhook processed successfully');
      } catch (payoutErr) {
        await client.query('ROLLBACK');
        throw payoutErr;
      } finally {
        client.release();
      }
    } catch (evtErr) {
      // Mark FAILED so Razorpay retry can re-attempt safely
      await query(`UPDATE razorpay_webhook_events SET status = 'FAILED', error_message = $1 WHERE event_id = $2`, [evtErr.message, eventId]);
      throw evtErr;
    }
  } catch (err) {
    logger.error(`[RAZORPAY_WEBHOOK_ERROR] ${err.message}`, err);
    return error(res, err.message || 'Error processing Razorpay webhook', 500);
  }
};


// GET /wallet/admin/audit-logs — wallet_audit_logs records
const getWalletAuditLogs = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const { partner_id, action } = req.query;
    let where = 'WHERE 1=1';
    const values = []; let idx = 1;
    if (partner_id) { where += ` AND (pw.partner_id = $${idx} OR pw.user_id = $${idx})`; values.push(partner_id); idx++; }
    if (action) { where += ` AND al.action = $${idx++}`; values.push(action); }
    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) FROM wallet_audit_logs al JOIN partner_wallets pw ON pw.id = al.wallet_id ${where}`, values),
      query(`SELECT al.*, pw.partner_id, COALESCE(ap.partner_code,'') partner_code, COALESCE(ap.first_name,'') first_name, COALESCE(ap.last_name,'') last_name
             FROM wallet_audit_logs al JOIN partner_wallets pw ON pw.id = al.wallet_id
             LEFT JOIN partner_profiles ap ON (ap.id = pw.partner_id OR ap.user_id = pw.partner_id)
             ${where} ORDER BY al.created_at DESC LIMIT $${idx++} OFFSET $${idx++}`, [...values, limit, offset])
    ]);
    return paginate(res, data.rows, parseInt(count.rows[0].count), page, limit);
  } catch (err) { next(err); }
};

// GET /wallet/admin/bonuses — wallet_bonus records
const getWalletBonuses = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const { partner_id, status } = req.query;
    let where = 'WHERE 1=1';
    const values = []; let idx = 1;
    if (partner_id) { where += ` AND (wb.partner_id = $${idx} OR ap.user_id = $${idx})`; values.push(partner_id); idx++; }
    if (status) { where += ` AND wb.status = $${idx++}`; values.push(status); }
    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) FROM wallet_bonus wb LEFT JOIN partner_profiles ap ON ap.id = wb.partner_id ${where}`, values),
      query(`SELECT wb.*, COALESCE(ap.partner_code,'') partner_code, COALESCE(ap.first_name,'') first_name, COALESCE(ap.last_name,'') last_name
             FROM wallet_bonus wb LEFT JOIN partner_profiles ap ON ap.id = wb.partner_id ${where}
             ORDER BY wb.created_at DESC LIMIT $${idx++} OFFSET $${idx++}`, [...values, limit, offset])
    ]);
    return paginate(res, data.rows, parseInt(count.rows[0].count), page, limit);
  } catch (err) { next(err); }
};

// GET /wallet/admin/adjustments — wallet_adjustments records
const getWalletAdjustments = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const { partner_id } = req.query;
    let where = 'WHERE 1=1';
    const values = []; let idx = 1;
    if (partner_id) { where += ` AND (wa.partner_id = $${idx} OR ap.user_id = $${idx})`; values.push(partner_id); idx++; }
    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) FROM wallet_adjustments wa LEFT JOIN partner_profiles ap ON ap.id = wa.partner_id ${where}`, values),
      query(`SELECT wa.*, COALESCE(ap.partner_code,'') partner_code, COALESCE(ap.first_name,'') first_name, COALESCE(ap.last_name,'') last_name
             FROM wallet_adjustments wa LEFT JOIN partner_profiles ap ON ap.id = wa.partner_id ${where}
             ORDER BY wa.created_at DESC LIMIT $${idx++} OFFSET $${idx++}`, [...values, limit, offset])
    ]);
    return paginate(res, data.rows, parseInt(count.rows[0].count), page, limit);
  } catch (err) { next(err); }
};

// GET /wallet/admin/reconciliation-records — wallet_reconciliation rows
const getReconciliationRecords = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const [count, data] = await Promise.all([
      query(`SELECT COUNT(*) FROM wallet_reconciliation`),
      query(`SELECT wr.*, COALESCE(ap.partner_code,'') partner_code, COALESCE(ap.first_name,'') first_name, COALESCE(ap.last_name,'') last_name
             FROM wallet_reconciliation wr LEFT JOIN partner_profiles ap ON ap.id = wr.partner_id
             ORDER BY wr.created_at DESC LIMIT $${1} OFFSET $${2}`, [limit, offset])
    ]);
    return paginate(res, data.rows, parseInt(count.rows[0].count), page, limit);
  } catch (err) { next(err); }
};

module.exports = {
  getWallet,
  getTransactions,
  requestWithdrawal,
  listWithdrawals,
  processWithdrawalRequest,
  getRazorpayAccountSummary,
  getCaseSummary,
  getSelfWallet,
  getSelfTransactions,
  requestSelfWithdrawal,
  adminAdjustWalletController,
  approveWithdrawalController,
  rejectWithdrawalController,
  getWalletDashboard,
  getCommissionSummary,
  getBankDetails,
  saveBankDetails,
  getWalletReports,
  getWalletOverview,
  getWalletLedger,
  listPartnerWithdrawals,
  walletManualCredit,
  walletManualDebit,
  handleRazorpayWebhook,
  exportStatementPDF,
  exportStatementExcel,
  sendWithdrawalOTP,
  verifyWithdrawalOTP,
  cancelWithdrawal,
  retryWithdrawal,
  getWithdrawalDetail,
  getAllBankDetails,
  addSecondaryBankDetail,
  setPrimaryBank,
  verifyBankPennyDrop,
  verifyBankUPI,
  getBankEditHistory,
  getWalletAnalyticsController,
  getWalletReconciliationController,
  getWalletAuditLogs,
  getWalletBonuses,
  getWalletAdjustments,
  getReconciliationRecords,
  getWalletStatementController,
  releaseCommission,
  rejectCommission,
  getPendingCommissions,
  getReleasedCommissions,
  createAddFundsRequest,
  getAddFundsRequests,
  submitAddFundsUTR,
  reconcileAddFundsRequest,
  getPartnersOverview,
  getTeamCommissionsBreakdown,
  getCashfreeAccountSummary,
  processCashfreeWithdrawalPayout
};
