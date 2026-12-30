const { query } = require('../../config/database');
const { success, created, error, paginate } = require('../../utils/response/response');
const { getPaginationParams } = require('../../utils/helpers/helpers');
const crypto = require('crypto');
const { OTP_PEPPER } = require('../../config/jwt');
const { isApprovalStatus, applicationDecisionSQL, appFileYesSQL, BANK_IN_PROCESS_MESSAGE } = require('../../utils/helpers/applicationDecision');
const { sendSmsOtp } = require('../../services/otp/msg91.service');
const logger = require('../../config/logger');

const hashOtp = (otp) => crypto.createHmac('sha256', OTP_PEPPER || 'gkp-otp-secret-key').update(String(otp)).digest('hex');

// POST /card-applications/send-otp — Send mobile OTP for public card application flow
const sendApplicationOtp = async (req, res, next) => {
  try {
    const mobile = String(req.body.mobile || req.body.mobile_number || '').trim().replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return error(res, 'Please provide a valid 10-digit mobile number', 400);
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashOtp(otp);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await query(`DELETE FROM otp_verifications WHERE identity IN ($1, $2, $3, $4)`, [
      `cardapp_${mobile}`, `mobile_${mobile}`, mobile, `91${mobile}`
    ]);
    await query(`
      INSERT INTO otp_verifications (identity, otp_hash, expires_at)
      VALUES ($1, $2, $3), ($4, $2, $3)
    `, [`cardapp_${mobile}`, otpHash, expiresAt, mobile]);

    let smsDelivered = false;
    try {
      const smsResult = await sendSmsOtp(mobile, otp);
      smsDelivered = smsResult !== false;
    } catch (smsErr) {
      logger.error(`[CARD-APP OTP] SMS send failed for mobile ending ${mobile.slice(-4)}: ${smsErr.message}`);
    }

    if (!smsDelivered && process.env.NODE_ENV === 'production') {
      return res.status(502).json({
        success: false,
        message: 'Unable to deliver OTP SMS to this mobile number right now. Please try again shortly.'
      });
    }

    return res.json({
      success: true,
      sms_delivered: smsDelivered,
      message: 'OTP sent to mobile number',
      debug_otp: process.env.NODE_ENV !== 'production' ? otp : undefined
    });
  } catch (err) {
    next(err);
  }
};

// POST /card-applications/verify-otp — Verify mobile OTP for public card application flow
const verifyApplicationOtp = async (req, res, next) => {
  try {
    const mobile = String(req.body.mobile || req.body.mobile_number || '').trim().replace(/\D/g, '').slice(-10);
    const otp = String(req.body.otp || '').trim();
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return error(res, 'Please provide a valid 10-digit mobile number', 400);
    }
    if (!/^\d{6}$/.test(otp)) {
      return error(res, 'Please enter the 6-digit OTP', 400);
    }

    const otpHash = hashOtp(otp);
    const { rows: [record] } = await query(
      `SELECT id FROM otp_verifications WHERE identity IN ($1, $2, $3, $4) AND otp_hash = $5 AND expires_at > NOW()`,
      [`cardapp_${mobile}`, `mobile_${mobile}`, mobile, `91${mobile}`, otpHash]
    );

    if (!record) {
      return error(res, 'Invalid or expired OTP. Please try again.', 400);
    }

    await query(`DELETE FROM otp_verifications WHERE identity IN ($1, $2, $3, $4)`, [
      `cardapp_${mobile}`, `mobile_${mobile}`, mobile, `91${mobile}`
    ]);

    return success(res, { mobile_verified: true }, 'Mobile number verified successfully');
  } catch (err) {
    next(err);
  }
};

// Public & Admin route to submit verified card / loan / insurance application lead
const submitApplication = async (req, res, next) => {
  try {
    const { customerName, mobile, bankName, cardName, category } = req.body;

    if (!customerName || !mobile || !bankName || !cardName) {
      return error(res, 'Customer Name, Mobile Number, Bank/Provider Name, and Product/Card Name are required', 400);
    }

    // Basic mobile validation
    if (!/^[6-9]\d{9}$/.test(mobile.trim())) {
      return error(res, 'Please provide a valid 10-digit mobile number', 400);
    }

    const leadCategory = category ? category.trim().toLowerCase() : 'credit_card';

    const { rows: [application] } = await query(
      `INSERT INTO direct_card_applications (customer_name, mobile, bank_name, card_name, category, status)
       VALUES ($1, $2, $3, $4, $5, 'verified') RETURNING *`,
      [customerName.trim(), mobile.trim(), bankName.trim(), cardName.trim(), leadCategory]
    );

    // Dual-sync to main applications table to preserve single source of truth
    try {
      // Find matching bank and product if available
      const { rows: [bank] } = await query(`SELECT id FROM banks WHERE LOWER(name) ILIKE $1 OR LOWER(short_code) ILIKE $1 LIMIT 1`, [`%${bankName.trim()}%`]);
      let productId = null;
      let bankId = bank ? bank.id : null;

      if (bankId) {
        const { rows: [prod] } = await query(`SELECT id FROM products WHERE bank_id = $1 AND LOWER(name) ILIKE $2 LIMIT 1`, [bankId, `%${cardName.trim()}%`]);
        productId = prod ? prod.id : null;
      }

      // Upsert lead
      const { rows: [lead] } = await query(
        `INSERT INTO leads (customer_name, mobile, status, source) VALUES ($1, $2, 'details_submitted', 'direct_card') RETURNING id`,
        [customerName.trim(), mobile.trim()]
      );

      const appNum = `DIR${Date.now().toString().slice(-6)}${Math.floor(100 + Math.random() * 900)}`;

      await query(
        `INSERT INTO applications (app_number, lead_id, bank_id, product_id, status, process_type, source, customer_name, customer_mobile, metadata)
         VALUES ($1, $2, $3, $4, 'details_submitted', 'direct_lead', 'direct_card_applications', $5, $6, $7::jsonb)
         ON CONFLICT (app_number) DO NOTHING`,
        [appNum, lead.id, bankId, productId, customerName.trim(), mobile.trim(), JSON.stringify({ direct_lead_id: application.id })]
      );
    } catch (syncErr) {
      // Non-blocking sync error logging
      console.error('Direct application single-source sync warning:', syncErr.message);
    }

    return created(res, application, 'Direct lead recorded successfully');
  } catch (err) {
    next(err);
  }
};

// Admin & Super Admin route to list direct applications with category filter
const listApplications = async (req, res, next) => {
  try {
    let { page, limit, offset } = getPaginationParams(req.query);
    limit = Math.min(Math.max(parseInt(limit) || 10, 1), 100);
    offset = (Math.max(parseInt(page) || 1, 1) - 1) * limit;

    const { search, category } = req.query;

    let whereClause = 'WHERE 1=1';
    const values = [];
    let idx = 1;

    const userRole = (req.user?.role || '').toUpperCase();
    if (userRole !== 'SUPER_ADMIN' && req.user?.id) {
      const { rows: abRows } = await query(`
        SELECT aba.bank_id, b.short_code, b.name 
        FROM admin_bank_assignments aba
        LEFT JOIN banks b ON b.id = aba.bank_id
        WHERE aba.admin_id = $1
      `, [req.user.id]);
      if (abRows.length > 0) {
        const hasLocEoc = abRows.some(b => (b.short_code || '').toUpperCase() === 'LOC_EOC' || /loc[\s/_]*eoc|loan\s+on\s+card|smart\s*emi/i.test(b.name || ''));
        const regBankRows = abRows.filter(b => (b.short_code || '').toUpperCase() !== 'LOC_EOC' && !/loc[\s/_]*eoc|loan\s+on\s+card|smart\s*emi/i.test(b.name || ''));
        const locCondition = `(LOWER(COALESCE(category, '')) IN ('loc_eoc', 'loan_on_credit_card', 'smart_emi') OR LOWER(COALESCE(card_name, '')) LIKE '%insta loan%' OR LOWER(COALESCE(card_name, '')) LIKE '%jumbo loan%' OR LOWER(COALESCE(card_name, '')) LIKE '%smartemi%')`;
        if (hasLocEoc && regBankRows.length === 0) {
          whereClause += ` AND ${locCondition}`;
        } else if (hasLocEoc && regBankRows.length > 0) {
          const regIds = regBankRows.map(b => b.bank_id);
          const bankMatchSql = `(bank_name IN (SELECT name FROM banks WHERE id = ANY($${idx}::uuid[])) OR bank_name IN (SELECT short_code FROM banks WHERE id = ANY($${idx}::uuid[])) OR EXISTS (SELECT 1 FROM banks b WHERE b.id = ANY($${idx}::uuid[]) AND (LOWER(bank_name) LIKE '%' || LOWER(b.short_code) || '%' OR LOWER(b.name) LIKE '%' || LOWER(bank_name) || '%')))`;
          whereClause += ` AND (${bankMatchSql} OR ${locCondition})`;
          values.push(regIds);
          idx++;
        } else {
          const regIds = regBankRows.map(b => b.bank_id);
          const bankMatchSql = `(bank_name IN (SELECT name FROM banks WHERE id = ANY($${idx}::uuid[])) OR bank_name IN (SELECT short_code FROM banks WHERE id = ANY($${idx}::uuid[])) OR EXISTS (SELECT 1 FROM banks b WHERE b.id = ANY($${idx}::uuid[]) AND (LOWER(bank_name) LIKE '%' || LOWER(b.short_code) || '%' OR LOWER(b.name) LIKE '%' || LOWER(bank_name) || '%')))`;
          whereClause += ` AND ${bankMatchSql}`;
          values.push(regIds);
          idx++;
        }
      } else {
        whereClause += ` AND 1=0`;
      }


    }

    const catLower = (category || '').trim().toLowerCase();

    if (['loc_eoc', 'loc-eoc', 'loc/eoc', 'loc_eoc_all'].includes(catLower)) {
      whereClause += ` AND (
        LOWER(COALESCE(category, '')) IN ('loc_eoc', 'loc', 'eoc', 'loan_on_credit_card', 'smart_emi', 'loan', 'loans')
        OR LOWER(COALESCE(card_name, '')) LIKE '%loan%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%jumbo%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%insta%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%instant%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%smartemi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%smart emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%encash%'
      )`;
    } else if (catLower === 'loan_on_credit_card' || catLower === 'loc' || catLower === 'loan_on_card') {
      whereClause += ` AND (
        LOWER(COALESCE(category, '')) IN ('loan_on_credit_card', 'loc', 'loan_on_card')
        OR (
          (
            LOWER(COALESCE(category, '')) IN ('loc_eoc', 'loan', 'loans', 'loan_applications', 'credit_card', 'all')
            OR LOWER(COALESCE(card_name, '')) LIKE '%loan%'
            OR LOWER(COALESCE(card_name, '')) LIKE '%jumbo%'
            OR LOWER(COALESCE(card_name, '')) LIKE '%insta%'
            OR LOWER(COALESCE(card_name, '')) LIKE '%instant%'
            OR LOWER(COALESCE(card_name, '')) LIKE '%encash%'
          )
          AND LOWER(COALESCE(category, '')) NOT IN ('smart_emi', 'eoc', 'smartemi', 'emi')
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%smartemi%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%smart emi%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%emi on card%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%emi on credit card%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%easy emi%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%flexi emi%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%instant emi%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%quick emi%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%convert to emi%'
          AND LOWER(COALESCE(card_name, '')) NOT LIKE '%emi%'
        )
      )`;
    } else if (catLower === 'smart_emi' || catLower === 'eoc' || catLower === 'smartemi' || catLower === 'emi') {
      whereClause += ` AND (
        LOWER(COALESCE(category, '')) IN ('smart_emi', 'eoc', 'smartemi', 'emi')
        OR (
          LOWER(COALESCE(category, '')) IN ('loc_eoc', 'loan', 'loans', 'loan_applications', 'credit_card', 'all')
          AND (
            LOWER(COALESCE(card_name, '')) LIKE '%emi%'
            OR LOWER(COALESCE(card_name, '')) LIKE '%smartemi%'
            OR LOWER(COALESCE(card_name, '')) LIKE '%smart emi%'
          )
        )
        OR LOWER(COALESCE(card_name, '')) LIKE '%smartemi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%smart emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%emi on card%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%emi on credit card%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%easy emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%flexi emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%instant emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%quick emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%convert to emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%emi%'
      )`;
    } else if (['loan_applications', 'loan', 'loans', 'all_loans', 'all_loan_applications'].includes(catLower)) {
      whereClause += ` AND (
        LOWER(COALESCE(category, '')) IN ('loc_eoc', 'loc', 'eoc', 'loan_on_credit_card', 'smart_emi', 'loan', 'loans', 'personal_loan', 'home_loan', 'business_loan', 'instant_loan', 'used_car_loan', 'education_loan')
        OR LOWER(COALESCE(card_name, '')) LIKE '%loan%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%smartemi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%smart emi%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%insta%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%instant%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%jumbo%'
        OR LOWER(COALESCE(card_name, '')) LIKE '%encash%'
      )`;
    } else if (catLower === 'credit_card') {
      whereClause += ` AND (
        (LOWER(COALESCE(category, '')) = 'credit_card' OR category IS NULL OR category = '')
        AND LOWER(COALESCE(category, '')) NOT IN ('loc_eoc', 'loc', 'eoc', 'loan_on_credit_card', 'smart_emi', 'loan', 'loans')
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%loan%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%smart emi%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%smartemi%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%emi%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%insta%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%jumbo%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%encash%'
      )`;
    } else if (catLower && catLower !== 'all') {
      whereClause += ` AND LOWER(category) = $${idx}`;
      values.push(catLower);
      idx++;
    } else {
      whereClause += ` AND COALESCE(LOWER(category), '') NOT IN ('loan_on_credit_card', 'smart_emi', 'loc_eoc', 'loc', 'eoc')
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%loan on credit card%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%loan on card%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%smart emi%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%smartemi%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%insta%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%jumbo%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%loan%'
        AND LOWER(COALESCE(card_name, '')) NOT LIKE '%emi%'`;
    }

    if (search) {
      whereClause += ` AND (customer_name ILIKE $${idx} OR mobile ILIKE $${idx} OR bank_name ILIKE $${idx} OR card_name ILIKE $${idx})`;
      values.push(`%${search.trim()}%`);
      idx++;
    }

    if (req.query.today === 'true') {
      whereClause += ` AND created_at::date = CURRENT_DATE`;
    }

    const baseTableSql = `(
      SELECT 
        id::text as id,
        'LOCE' || substring(replace(id::text, '-', ''), 1, 8) as app_number,
        customer_name,
        mobile,
        NULL::text as pan_number,
        NULL::text as dob,
        NULL::text as resident_pincode,
        NULL::text as employer_name,
        NULL::text as designation,
        NULL::text as monthly_income,
        0::numeric as loan_amount,
        0::numeric as credit_limit,
        'Direct Link' as source,
        bank_name,
        card_name,
        COALESCE(
          CASE 
            WHEN LOWER(COALESCE(category, '')) IN ('smart_emi', 'eoc', 'smartemi', 'emi') THEN 'smart_emi'
            WHEN LOWER(COALESCE(category, '')) IN ('loan_on_credit_card', 'loc', 'loan_on_card') THEN 'loan_on_credit_card'
            WHEN LOWER(COALESCE(card_name, '')) LIKE '%smartemi%' 
              OR LOWER(COALESCE(card_name, '')) LIKE '%smart emi%' 
              OR LOWER(COALESCE(card_name, '')) LIKE '%emi on card%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%emi on credit card%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%easy emi%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%flexi emi%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%instant emi%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%quick emi%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%convert to emi%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%emi%' THEN 'smart_emi'
            WHEN LOWER(COALESCE(card_name, '')) LIKE '%loan%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%jumbo%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%insta%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%instant%'
              OR LOWER(COALESCE(card_name, '')) LIKE '%encash%' THEN 'loan_on_credit_card'
            ELSE category
          END,
          category,
          'credit_card'
        ) as category,
        CASE 
          WHEN LOWER(COALESCE(card_name, '')) LIKE '%smartemi%' 
            OR LOWER(COALESCE(card_name, '')) LIKE '%smart emi%' 
            OR LOWER(COALESCE(category, '')) IN ('smart_emi', 'eoc', 'emi') THEN 'EOC'
          ELSE 'LOC'
        END as sub_category,
        status,
        created_at
      FROM direct_card_applications
      UNION ALL
      SELECT
        a.id::text as id,
        COALESCE(a.app_number, 'LOAN' || substring(replace(a.id::text, '-', ''), 1, 8)) as app_number,
        COALESCE(NULLIF(l.customer_name, ''), NULLIF(c.full_name, ''), 'Customer') as customer_name,
        COALESCE(NULLIF(l.customer_mobile, ''), NULLIF(c.mobile, ''), '') as mobile,
        COALESCE(c.pan_number, '') as pan_number,
        c.dob::text as dob,
        COALESCE(c.pincode, '') as resident_pincode,
        COALESCE(c.employer, '') as employer_name,
        NULL::text as designation,
        COALESCE(c.monthly_income::text, '') as monthly_income,
        COALESCE(a.loan_amount, a.approved_amount, 0)::numeric as loan_amount,
        COALESCE(a.credit_limit, 0)::numeric as credit_limit,
        COALESCE(a.source, 'Partner Portal') as source,
        COALESCE(b.name, 'Partner Bank') as bank_name,
        COALESCE(p.name, 'LOC/EOC Loan') as card_name,
        COALESCE(
          CASE 
            WHEN LOWER(COALESCE(p.sub_category, '')) IN ('eoc', 'smart emi', 'smart_emi', 'emi', 'smartemi', 'emi on credit card', 'emi on card') THEN 'smart_emi'
            WHEN LOWER(COALESCE(p.sub_category, '')) IN ('loc', 'loan on credit card', 'loan_on_credit_card', 'loan on card', 'loan') THEN 'loan_on_credit_card'
            WHEN LOWER(COALESCE(to_jsonb(a)->>'sub_category', '')) IN ('eoc', 'smart emi', 'smart_emi', 'emi', 'smartemi') THEN 'smart_emi'
            WHEN LOWER(COALESCE(to_jsonb(a)->>'sub_category', '')) IN ('loc', 'loan on credit card', 'loan_on_credit_card') THEN 'loan_on_credit_card'
            WHEN LOWER(COALESCE(p.category::text, '')) IN ('smart_emi', 'eoc', 'smartemi', 'emi') THEN 'smart_emi'
            WHEN LOWER(COALESCE(p.category::text, '')) IN ('loan_on_credit_card', 'loc', 'loan_on_card') THEN 'loan_on_credit_card'
            WHEN LOWER(COALESCE(p.name, '')) LIKE '%smartemi%' 
              OR LOWER(COALESCE(p.name, '')) LIKE '%smart emi%' 
              OR LOWER(COALESCE(p.name, '')) LIKE '%emi on card%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%emi on credit card%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%easy emi%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%flexi emi%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%instant emi%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%quick emi%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%convert to emi%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%emi%' THEN 'smart_emi'
            WHEN LOWER(COALESCE(p.name, '')) LIKE '%loan%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%jumbo%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%insta%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%instant%'
              OR LOWER(COALESCE(p.name, '')) LIKE '%encash%' THEN 'loan_on_credit_card'
            ELSE p.category::text
          END,
          to_jsonb(a)->>'category', 
          'loc_eoc'
        ) as category,
        COALESCE(
          CASE 
            WHEN LOWER(COALESCE(p.sub_category, '')) IN ('eoc', 'smart emi', 'smart_emi', 'emi') THEN 'EOC'
            WHEN LOWER(COALESCE(p.sub_category, '')) IN ('loc', 'loan on credit card', 'loan_on_credit_card') THEN 'LOC'
            WHEN LOWER(COALESCE(p.category::text, '')) LIKE '%personal%' THEN 'Personal Loan'
            WHEN LOWER(COALESCE(p.category::text, '')) LIKE '%car%' THEN 'Car Loan'
            WHEN LOWER(COALESCE(p.category::text, '')) LIKE '%home%' THEN 'Home Loan'
            WHEN LOWER(COALESCE(p.category::text, '')) LIKE '%business%' THEN 'Business Loan'
            WHEN LOWER(COALESCE(p.category::text, '')) LIKE '%education%' THEN 'Education Loan'
            ELSE 'Personal Loan'
          END,
          'Personal Loan'
        ) as sub_category,
        a.status::text as status,
        a.created_at
      FROM applications a
      LEFT JOIN leads l ON l.id = a.lead_id
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
      LEFT JOIN customers c ON c.id = a.customer_id
      WHERE (
        p.category::text IN ('loc_eoc', 'loan_on_credit_card', 'smart_emi', 'loc', 'eoc', 'loan', 'loans', 'personal_loan', 'home_loan', 'car_loan', 'business_loan', 'education_loan')
        OR p.sub_category IN ('loc', 'eoc', 'LOC', 'EOC', 'Loan on Credit Card', 'Smart EMI', 'EMI on Credit Card', 'loan_on_credit_card', 'smart_emi')
        OR to_jsonb(a)->>'category' IN ('loc_eoc', 'loan_on_credit_card', 'smart_emi', 'loc', 'eoc', 'loan', 'loans')
        OR to_jsonb(a)->>'product_category' IN ('loc_eoc', 'loan_on_credit_card', 'smart_emi', 'loc', 'eoc')
        OR LOWER(COALESCE(p.name, '')) LIKE '%loan%'
        OR LOWER(COALESCE(p.name, '')) LIKE '%jumbo%'
        OR LOWER(COALESCE(p.name, '')) LIKE '%insta%'
        OR LOWER(COALESCE(p.name, '')) LIKE '%instant%'
        OR LOWER(COALESCE(p.name, '')) LIKE '%smartemi%'
        OR LOWER(COALESCE(p.name, '')) LIKE '%smart emi%'
        OR LOWER(COALESCE(p.name, '')) LIKE '%emi%'
        OR LOWER(COALESCE(p.name, '')) LIKE '%encash%'
      )
      AND COALESCE(a.source, '') != 'direct_card_applications'
      AND NOT EXISTS (
        SELECT 1 FROM direct_card_applications d2
        WHERE d2.mobile = COALESCE(NULLIF(l.customer_mobile, ''), c.mobile)
        AND d2.created_at >= a.created_at - INTERVAL '1 hour'
        AND d2.created_at <= a.created_at + INTERVAL '1 hour'
      )
      UNION ALL
      SELECT
        la.id::text as id,
        'LOAN' || substring(replace(la.id::text, '-', ''), 1, 8) as app_number,
        COALESCE(la.customer_name, 'Customer') as customer_name,
        COALESCE(la.mobile, '') as mobile,
        NULL::text as pan_number,
        NULL::text as dob,
        COALESCE(la.pincode, '') as resident_pincode,
        COALESCE(la.employer_name, '') as employer_name,
        NULL::text as designation,
        COALESCE(la.monthly_income::text, '') as monthly_income,
        COALESCE(la.loan_amount, 0)::numeric as loan_amount,
        0::numeric as credit_limit,
        'CRM Punch' as source,
        'Partner Bank' as bank_name,
        COALESCE(
          CASE 
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%personal%' THEN 'Personal Loan'
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%car%' THEN 'Car Loan'
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%home%' THEN 'Home Loan'
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%business%' THEN 'Business Loan'
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%education%' THEN 'Education Loan'
            ELSE 'Loan Application'
          END,
          'Loan Application'
        ) as card_name,
        'loan' as category,
        COALESCE(
          CASE 
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%personal%' THEN 'Personal Loan'
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%car%' THEN 'Car Loan'
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%home%' THEN 'Home Loan'
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%business%' THEN 'Business Loan'
            WHEN LOWER(COALESCE(la.loan_type_slug, '')) LIKE '%education%' THEN 'Education Loan'
            ELSE 'Personal Loan'
          END,
          'Personal Loan'
        ) as sub_category,
        COALESCE(la.status, 'new')::text as status,
        la.created_at
      FROM loan_applications la
    ) direct_card_applications`;

    const countQuery = `
      SELECT COUNT(*) 
      FROM ${baseTableSql}
      ${whereClause}
    `;

    const dataQuery = `
      SELECT * 
      FROM ${baseTableSql}
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${idx} OFFSET $${idx + 1}
    `;

    const [countResult, dataResult] = await Promise.all([
      query(countQuery, values),
      query(dataQuery, [...values, limit, offset])
    ]);

    const total = parseInt(countResult.rows[0].count);
    return paginate(res, dataResult.rows, total, page, limit);
  } catch (err) {
    next(err);
  }
};

/**
 * The one application a row of the direct leads list stands for: the application created from the lead, or the
 * application itself when the row is one. Never another application of the same customer.
 * Leads saved without a link (older ones, and those entered by employees) match only the application that was saved
 * right after them for the same person, before that person's next lead.
 */
const findLinkedApplicationId = async (id) => {
  const { rows: [lead] } = await query('SELECT id FROM direct_card_applications WHERE id::text = $1', [id]);
  if (!lead) return id;
  const { rows: [app] } = await query(
    `SELECT a.id::text AS id
     FROM direct_card_applications d
     JOIN applications a ON a.metadata->>'direct_lead_id' = d.id::text
       OR (a.metadata->>'direct_lead_id' IS NULL
         AND (a.source = 'direct_card_applications' OR a.source_type = 'EMPLOYEE')
         AND TRIM(a.customer_name) = d.customer_name AND TRIM(a.customer_mobile) = d.mobile
         AND a.created_at >= d.created_at AND a.created_at < d.created_at + INTERVAL '1 minute'
         AND NOT EXISTS (
           SELECT 1 FROM direct_card_applications d2
           WHERE d2.customer_name = d.customer_name AND d2.mobile = d.mobile AND d2.created_at > d.created_at AND d2.created_at <= a.created_at
         ))
     WHERE d.id::text = $1
     ORDER BY (a.metadata->>'direct_lead_id' IS NOT NULL) DESC, a.created_at
     LIMIT 1`,
    [id]
  );
  return app?.id || null;
};

// Admin route to update direct lead status & loan workflow details
const updateApplicationStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, notes, remarks, loan_amount, sanctioned_loan_amount } = req.body;

    if (!status && !notes && !remarks) return error(res, 'Status or update fields required', 400);

    const targetStatus = status ? status.trim() : 'verified';
    const applicationId = await findLinkedApplicationId(id);

    // The same application in the main list may still be In Process at the bank
    if (applicationId && isApprovalStatus(targetStatus)) {
      const { rows: undecided } = await query(
        `SELECT a.id FROM applications a
         WHERE a.id::text = $1 AND ${applicationDecisionSQL('a')} = 'in_process' AND NOT ${appFileYesSQL('a')} LIMIT 1`,
        [applicationId]
      );
      if (undecided.length) return error(res, BANK_IN_PROCESS_MESSAGE, 400);
    }

    const { rows: [application] } = await query(
      `UPDATE direct_card_applications SET status = $1 WHERE id::text = $2 RETURNING *`,
      [targetStatus, id]
    );

    // Also update the application created from this lead, and no other application of the customer
    if (applicationId) try {
      const parsedAmount = parseFloat(sanctioned_loan_amount || loan_amount || 0);
      await query(
        `UPDATE applications 
         SET status = $1, 
             notes = COALESCE($2, notes), 
             remarks = COALESCE($3, remarks), 
             loan_amount = CASE WHEN $4::numeric > 0 THEN $4::numeric ELSE loan_amount END,
             updated_at = NOW() 
         WHERE id::text = $5`,
        [
          targetStatus,
          notes || null,
          remarks || null,
          parsedAmount > 0 ? parsedAmount : null,
          applicationId
        ]
      );
    } catch (_) {}

    return success(res, application || { id, status: targetStatus }, 'Application updated successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  submitApplication,
  listApplications,
  updateApplicationStatus,
  sendApplicationOtp,
  verifyApplicationOtp
};
