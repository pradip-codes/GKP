const { query, getClient } = require('../../config/database');
const { uploadToS3, getSignedDownloadUrl } = require('../../services/aws/s3.service.js');
const { ensureWallet } = require('../wallet/service.js');
const { notify } = require('../notifications/service.js');
const { getPaginationParams } = require('../../utils/helpers/helpers');
const { success, created, error, notFound, paginate } = require('../../utils/response/response');
const { logAction } = require('../admin/audit.service.js');
const logger = require('../../config/logger');
const { autoVerifyPartnerKyc, getAadhaarKyc, AADHAAR_FAILED } = require('./kyc-auto-verify.service.js');

// GET /Partners/:PartnerId/profile (Partner profile)
const getProfile = async (req, res, next) => {
  try {
    const { PartnerId } = req.params;
    const { rows: [Partner] } = await query(`
      SELECT ap.*, u.email, u.mobile, u.status as account_status, u.last_login,
        abd.bank_name, abd.account_number, abd.ifsc_code, abd.account_holder_name, abd.is_verified as bank_verified
      FROM partner_profiles ap
      JOIN users u ON u.id = ap.user_id
      LEFT JOIN partner_bank_details abd ON abd.partner_id = ap.id
      WHERE ap.id::text = $1
    `, [PartnerId]);
    if (!Partner) return notFound(res);

    const { rows: [privacySetting] } = await query("SELECT value FROM system_settings WHERE key = 'admin_privacy_mode'");
    const isPrivacyOn = privacySetting && privacySetting.value === 'on';
    const isSuperAdmin = req.user && req.user.role === 'SUPER_ADMIN';
    const isAdmin = req.user && req.user.role === 'ADMIN';
    const isTeamMember = req.user && req.user.role === 'TEAM_MEMBER';
    const isPartner = req.user && req.user.role === 'PARTNER';
    
    // Check if viewer is a team member viewing a partner (not themselves)
    const isTeamMemberViewingPartner = isTeamMember && Partner.user_id !== req.user.id;
    // Check if viewer is a partner viewing a team member (not themselves)
    const isPartnerViewingTeamMember = isPartner && Partner.user_id !== req.user.id;

    const shouldMask = (isAdmin && isPrivacyOn) || (!isSuperAdmin && !isAdmin) || isTeamMemberViewingPartner || isPartnerViewingTeamMember;

    // Decrypt bank account number
    if (Partner && Partner.account_number) {
      const { decrypt } = require('../../utils/helpers/crypto');
      try {
        const decrypted = decrypt(Partner.account_number);
        if (shouldMask) {
          Partner.account_number = 'HIDDEN';
        } else {
          Partner.account_number = decrypted;
        }
      } catch (err) {
        logger.error('Failed to decrypt bank account number:', err.message);
      }
    }

    if (shouldMask) {
      Partner.first_name = 'Partner';
      Partner.last_name = Partner.partner_code;
      Partner.email = 'masked@gharkapaisa.in';
      Partner.mobile = '**********';
      Partner.current_address = 'HIDDEN';
      Partner.business_location = 'HIDDEN';
      Partner.company_name = 'HIDDEN';
      Partner.gst_number = 'HIDDEN';
      Partner.pincode = 'HIDDEN';
      Partner.bank_name = 'HIDDEN';
      Partner.account_number = 'HIDDEN';
      Partner.ifsc_code = 'HIDDEN';
      Partner.account_holder_name = 'HIDDEN';
    }

    const { rows: kyc } = await query(
      `SELECT id, doc_type, doc_number, file_url, s3_key, verified, verification_status, uploaded_at FROM kyc_documents WHERE partner_id = $1`, [PartnerId]
    );

    const { rows: [video] } = await query(
      `SELECT id, video_url, video_duration, video_size, storage_key, uploaded_at, verification_status FROM partner_videos WHERE partner_id = $1`, [PartnerId]
    );

    const { getSignedDownloadUrl } = require('../../services/aws/s3.service.js');

    const processedKyc = shouldMask ? [] : await Promise.all(kyc.map(async (doc) => {
      let key = doc.s3_key || doc.file_url;
      if (key) {
        if (key.includes('.amazonaws.com/')) key = key.split('.amazonaws.com/')[1];
        key = key.replace(/^\//, '');
        try {
          const signed = await getSignedDownloadUrl(key);
          doc.file_url = signed;
          doc.signed_url = signed;
        } catch (e) {}
      }
      return doc;
    }));

    let processedVideo = shouldMask ? null : video;
    if (processedVideo) {
      let vKey = processedVideo.storage_key || processedVideo.video_url;
      if (vKey) {
        if (vKey.includes('.amazonaws.com/')) vKey = vKey.split('.amazonaws.com/')[1];
        vKey = vKey.replace(/^\//, '');
        try {
          const signed = await getSignedDownloadUrl(vKey);
          processedVideo.video_url = signed;
          processedVideo.signed_url = signed;
        } catch (e) {}
      }
    }

    return success(res, { ...Partner, kyc_documents: processedKyc, partner_video: processedVideo });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message, stack: err.stack });
  }
};

// PUT /Partners/:PartnerId/profile (Update partner profile)
const updateProfile = async (req, res, next) => {
  try {
    const { PartnerId } = req.params;
    const { first_name, last_name, current_address, business_location, company_name, company_type, gst_number, pincode } = req.body;
    await query(`
      UPDATE partner_profiles SET
        first_name = COALESCE($1, first_name),
        last_name = COALESCE($2, last_name),
        current_address = COALESCE($3, current_address),
        business_location = COALESCE($4, business_location),
        company_name = COALESCE($5, company_name),
        company_type = COALESCE($6, company_type),
        gst_number = COALESCE($7, gst_number),
        pincode = COALESCE($8, pincode),
        updated_at = NOW()
      WHERE id = $9
    `, [first_name, last_name, current_address, business_location, company_name, company_type, gst_number, pincode, PartnerId]);

    await logAction(req, 'UPDATE_PARTNER_PROFILE', PartnerId, { first_name, last_name, company_name });
    return success(res, {}, 'Profile updated');
  } catch (err) {
    next(err);
  }
};

/** Checks the PAN and bank proof that were just uploaded. */
const verifyUploaded = async (partnerId, uploaded) => {
  const kinds = [...(uploaded.includes('pan') ? ['pan'] : []), ...(uploaded.includes('cancelled_cheque') ? ['bank'] : [])];
  if (kinds.length) await autoVerifyPartnerKyc(partnerId, kinds);
};

// POST /Partners/:PartnerId/kyc-documents — Partner KYC (multer fields: aadhaar, pan, gst_cert, cancelled_cheque)
const uploadKYCDocuments = async (req, res, next) => {
  try {
    const { PartnerId } = req.params;
    const { aadhaar_number, pan_number } = req.body;
    const files = req.files;

    // S3 configuration check
    const isS3Configured = !!process.env.AWS_S3_BUCKET;
    if (!isS3Configured) {
      return error(res, 'S3 bucket is not configured.', 503);
    }

    const uploaded = [];

    const docMap = {
      aadhaar: { number: aadhaar_number, label: 'Aadhaar' },
      pan: { number: pan_number, label: 'PAN' },
      gst_cert: { number: null, label: 'GST Certificate' },
      cancelled_cheque: { number: null, label: 'Cancelled Cheque' },
    };

    const allowedMimeTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
    const maxFileSize = 5 * 1024 * 1024; // 5MB

    // Validate size and types before starting any upload
    for (const [field, meta] of Object.entries(docMap)) {
      if (files && files[field] && files[field][0]) {
        const file = files[field][0];
        if (!allowedMimeTypes.includes(file.mimetype)) {
          return error(res, `Invalid file type for ${meta.label}. Only PDF, PNG, and JPEG are allowed.`, 400);
        }
        if (file.size > maxFileSize) {
          return error(res, `File size too large for ${meta.label}. Maximum size is 5MB.`, 400);
        }
      }
    }

    for (const [field, meta] of Object.entries(docMap)) {
      if (files && files[field] && files[field][0]) {
        const file = files[field][0];
        const { url, key } = await uploadToS3(file.buffer, file.originalname, `kyc/${PartnerId}`);
        await query(`
          INSERT INTO kyc_documents (partner_id, doc_type, doc_number, file_url, s3_key)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (partner_id, doc_type) DO UPDATE SET
            doc_number = EXCLUDED.doc_number,
            file_url = EXCLUDED.file_url,
            s3_key = EXCLUDED.s3_key,
            verified = false,
            uploaded_at = NOW()
        `, [PartnerId, field, meta.number || null, url, key]);
        uploaded.push(field);
      }
    }

    await verifyUploaded(PartnerId, uploaded);
    // Bulk upload documents without automatically marking KYC under review
    return success(res, { uploaded }, `${uploaded.length} document(s) uploaded successfully.`);
  } catch (err) {
    next(err);
  }
};

const isUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);

const getDashboardStats = async (req, res, next) => {
  try {
    const { PartnerId } = req.params;

    let targetPartnerId = null;
    let targetUserId = req.user?.id || null;

    if (PartnerId && PartnerId !== 'me' && isUuid(PartnerId)) {
      const { rows: [pProf] } = await query(
        `SELECT id, user_id FROM partner_profiles WHERE id = $1 OR user_id = $1 LIMIT 1`,
        [PartnerId]
      );
      if (pProf) {
        targetPartnerId = pProf.id;
        targetUserId = pProf.user_id;
      }
    }

    if (!targetPartnerId && req.user?.id) {
      const { rows: [pProf] } = await query(
        `SELECT id, user_id FROM partner_profiles WHERE user_id = $1 LIMIT 1`,
        [req.user.id]
      );
      if (pProf) {
        targetPartnerId = pProf.id;
        targetUserId = pProf.user_id;
      }
    }

    // Safety fallback UUID if neither partner profile nor user ID was resolved
    const fallbackId = '00000000-0000-0000-0000-000000000000';
    const finalPartnerId = targetPartnerId || fallbackId;
    const finalUserId = targetUserId || fallbackId;

    const teamSubquery = `
      SELECT $1::uuid
      UNION
      SELECT $2::uuid
      UNION
      SELECT id FROM partner_profiles WHERE parent_partner_id = $1::uuid OR referred_by_id = $1::uuid
      UNION
      SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1::uuid OR sponsor_id = $1::uuid
      UNION
      SELECT id FROM partner_profiles WHERE user_id = $2::uuid
    `;

    const [appStats, wallet, recentApps, topProducts] = await Promise.all([
      query(`
        SELECT
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE status IN ('approved','disbursed','confirmed')) as approved,
          COUNT(*) FILTER (WHERE status = 'rejected') as rejected,
          COUNT(*) FILTER (WHERE status IN ('submitted','under_review','pending')) as pending
        FROM (
          SELECT a.id, a.partner_id, a.status::text FROM applications a WHERE a.partner_id IN (${teamSubquery})
          UNION ALL
          SELECT l.id, l.partner_id, l.status::text FROM leads l WHERE l.partner_id IN (${teamSubquery}) AND l.id NOT IN (SELECT lead_id FROM applications WHERE lead_id IS NOT NULL)
        ) combined
      `, [finalPartnerId, finalUserId]),
      query(`SELECT * FROM partner_wallets WHERE partner_id = $1 OR partner_id = $2`, [finalPartnerId, finalUserId]),
      query(`
        SELECT combined.app_number, combined.status, combined.commission_amount, combined.created_at,
          COALESCE(c.full_name, combined.cust_name, 'Customer') as customer_name,
          COALESCE(p.name, 'Product') as product_name, COALESCE(b.short_code, b.name, 'GKP') as bank_code
        FROM (
          SELECT a.id, a.app_number, a.status::text, a.commission_amount, a.created_at, a.customer_id, a.product_id, a.partner_id, NULL as cust_name
          FROM applications a
          WHERE a.partner_id IN (${teamSubquery})
          UNION ALL
          SELECT l.id, CONCAT('LEAD-', UPPER(SUBSTRING(l.id::text, 1, 8))) as app_number, l.status::text, p_lead.commission_value as commission_amount, l.created_at, l.customer_id, l.product_id, l.partner_id, l.customer_name as cust_name
          FROM leads l
          LEFT JOIN products p_lead ON p_lead.id = l.product_id
          WHERE l.partner_id IN (${teamSubquery}) AND l.id NOT IN (SELECT lead_id FROM applications WHERE lead_id IS NOT NULL)
        ) combined
        LEFT JOIN customers c ON (c.id = combined.customer_id)
        LEFT JOIN products p ON p.id = combined.product_id
        LEFT JOIN banks b ON b.id = p.bank_id
        ORDER BY combined.created_at DESC LIMIT 5
      `, [finalPartnerId, finalUserId]),
      query(`
        SELECT p.id, p.name, p.image_url, COALESCE(MAX(b.short_code), MAX(b.name), 'GKP') as bank_code, COUNT(a.id) as sales_count
        FROM products p
        LEFT JOIN banks b ON b.id = p.bank_id
        LEFT JOIN applications a ON a.product_id = p.id AND a.partner_id IN (${teamSubquery}) AND a.status IN ('approved', 'disbursed')
        GROUP BY p.id, p.name, p.image_url
        ORDER BY sales_count DESC
        LIMIT 5
      `, [finalPartnerId, finalUserId])
    ]);

    const walletData = wallet.rows[0] ? {
      ...wallet.rows[0],
      available_balance: wallet.rows[0].available_balance || wallet.rows[0].balance || 0,
      pending_amount: wallet.rows[0].hold_balance || 0
    } : { total_earned: 0, available_balance: 0, hold_balance: 0, pending_amount: 0, total_withdrawn: 0 };

    return success(res, {
      applications: appStats.rows[0],
      wallet: walletData,
      recent_applications: recentApps.rows,
      leads: appStats.rows[0],
      top_products: topProducts.rows
    });
  } catch (err) {
    next(err);
  }
};

// GET /Partners (Admin — list all partners)
const listPartners = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPaginationParams(req.query);
    const { status, kyc_status, search, kyc_filter } = req.query;

    const { rows: [privacySetting] } = await query("SELECT value FROM system_settings WHERE key = 'admin_privacy_mode'");
    const isPrivacyOn = privacySetting && privacySetting.value === 'on';
    const shouldMask = isPrivacyOn && req.user && req.user.role === 'ADMIN';

    let where = "WHERE (u.role IS NULL OR u.role IN ('PARTNER', 'TEAM_MEMBER') OR u.role NOT IN ('EMPLOYEE', 'ADMIN', 'HR', 'SUPER_ADMIN', 'SUB_ADMIN'))";
    const values = [];
    let idx = 1;

    if (status) { where += ` AND u.status = $${idx++}`; values.push(status); }
    if (kyc_status) {
      where += ` AND ap.kyc_status = $${idx++}`;
      values.push(kyc_status);
    }
    if (kyc_filter === 'new') {
      where += ` AND (ap.kyc_status IS NULL OR ap.kyc_status NOT IN ('approved', 'rejected'))`;
    } else if (kyc_filter === 'old') {
      where += ` AND ap.kyc_status IN ('approved', 'rejected')`;
    }
    if (search) {
      if (shouldMask) {
        where += ` AND ap.partner_code ILIKE $${idx}`;
      } else {
        where += ` AND (ap.first_name ILIKE $${idx} OR ap.last_name ILIKE $${idx} OR u.mobile ILIKE $${idx} OR ap.partner_code ILIKE $${idx})`;
      }
      values.push(`%${search}%`); idx++;
    }

    let hasParentCol = true;
    try {
      await query(`SELECT parent_partner_id FROM partner_profiles LIMIT 1`);
    } catch(e) {
      hasParentCol = false;
    }

    const countQuery = `SELECT COUNT(*) FROM partner_profiles ap JOIN users u ON u.id = ap.user_id ${where}`;
    
    let selectFields = `ap.id, ap.partner_code, ap.first_name, ap.last_name, ap.kyc_status, ap.company_name, u.email, u.mobile, u.status, u.created_at`;
    let joinClause = ``;
    if (hasParentCol) {
      selectFields += `, ap.parent_partner_id, pap.partner_code as parent_code`;
      joinClause = `LEFT JOIN partner_profiles pap ON pap.id = ap.parent_partner_id`;
    }

    const dataQuery = `
      SELECT ${selectFields}
      FROM partner_profiles ap JOIN users u ON u.id = ap.user_id
      ${joinClause}
      ${where} ORDER BY u.created_at DESC LIMIT $${idx} OFFSET $${idx + 1}
    `;

    const [count, data] = await Promise.all([
      query(countQuery, values),
      query(dataQuery, [...values, limit, offset]),
    ]);

    const processedRows = data.rows.map(row => {
      if (shouldMask) {
        return {
          ...row,
          first_name: 'Partner',
          last_name: row.partner_code,
          company_name: 'HIDDEN',
          email: 'masked@gharkapaisa.in',
          mobile: '**********'
        };
      }
      return row;
    });

    return paginate(res, processedRows, parseInt(count.rows[0].count), page, limit);
  } catch (err) {
    next(err);
  }
};

// PATCH /Partners/:PartnerId/approve (Admin — approve partner)
const approvePartner = async (req, res, next) => {
  const client = await getClient();
  try {
    const { PartnerId } = req.params;
    const { approved, rejection_reason } = req.body;

    const { rows: [Partner] } = await client.query(`SELECT user_id FROM partner_profiles WHERE id = $1`, [PartnerId]);
    if (!Partner) return notFound(res, 'Partner not found');

    await client.query('BEGIN');

    if (approved) {
      await client.query(`
        UPDATE partner_profiles SET kyc_status = 'approved', approved_by = $1, approved_at = NOW() WHERE id = $2
      `, [req.user.id, PartnerId]);
      await client.query(`UPDATE users SET status = 'active'::user_status WHERE id = $1`, [Partner.user_id]);
      await client.query(`
        INSERT INTO partner_wallets (partner_id) VALUES ($1)
        ON CONFLICT (partner_id) DO NOTHING
      `, [PartnerId]);
      await client.query('COMMIT');
      await logAction(req, 'APPROVE_KYC', PartnerId, { userId: Partner.user_id });
      await notify.kycApproved(Partner.user_id);

      const { rows: [pUser] } = await client.query(`SELECT mobile, full_name FROM users WHERE id = $1`, [Partner.user_id]);
      if (pUser?.mobile) {
        const { sendKycStatusUpdateSms } = require('../../services/sms/sms.service');
        sendKycStatusUpdateSms(pUser.mobile, pUser.full_name || 'Partner', 'Approved').catch(() => {});
      }
    } else {
      await client.query(`
        UPDATE partner_profiles SET kyc_status = 'rejected', rejection_reason = $1 WHERE id = $2
      `, [rejection_reason, PartnerId]);
      await client.query('COMMIT');
      await logAction(req, 'REJECT_KYC', PartnerId, { userId: Partner.user_id, rejection_reason });
      await notify.kycRejected(Partner.user_id, rejection_reason);

      const { rows: [pUser] } = await client.query(`SELECT mobile, full_name FROM users WHERE id = $1`, [Partner.user_id]);
      if (pUser?.mobile) {
        const { sendKycStatusUpdateSms } = require('../../services/sms/sms.service');
        sendKycStatusUpdateSms(pUser.mobile, pUser.full_name || 'Partner', 'Rejected').catch(() => {});
      }
    }

    return success(res, {}, `Partner ${approved ? 'approved' : 'rejected'} successfully`);
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

// GET /partner/profile (Self profile)
const getSelfProfile = async (req, res, next) => {
  try {
    const userId = req.user.id;
    // Find the partner profile associated with the user
    const { rows: [Partner] } = await query(`
      SELECT ap.*, u.email, u.mobile, u.status as account_status, u.last_login,
        abd.bank_name, abd.account_number, abd.ifsc_code, abd.account_holder_name, abd.is_verified as bank_verified
      FROM partner_profiles ap
      JOIN users u ON u.id = ap.user_id
      LEFT JOIN partner_bank_details abd ON abd.partner_id = ap.id
      WHERE ap.user_id = $1
    `, [userId]);
    if (!Partner) return notFound(res, 'Partner profile not found');

    if (Partner.profile_photo_url) {
      const { getCloudFrontUrl } = require('../../services/aws/s3.service.js');
      Partner.profile_photo_url = getCloudFrontUrl(Partner.profile_photo_url);
    }

    // Mask bank account number
    if (Partner && Partner.account_number) {
      const { decrypt } = require('../../utils/helpers/crypto');
      const decrypted = decrypt(Partner.account_number);
      const accLen = decrypted.length;
      if (accLen > 4) {
        Partner.account_number = '*'.repeat(accLen - 4) + decrypted.slice(-4);
      } else {
        Partner.account_number = '*'.repeat(accLen);
      }
    }

    const { rows: kyc } = await query(
      `SELECT id, doc_type, doc_number, file_url, s3_key, verified, uploaded_at FROM kyc_documents WHERE partner_id = $1`, [Partner.id]
    );

    return success(res, { ...Partner, kyc_documents: kyc });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message, stack: err.stack });
  }
};

// POST /partner/upload-docs (Self upload KYC)
const uploadSelfKYC = async (req, res, next) => {
  try {
    if (!req.partner) {
      return error(res, 'Partner profile not found. Please complete registration first.', 404);
    }
    const PartnerId = req.partner.id;
    const { aadhaar_number, pan_number } = req.body;
    const files = req.files;

    // S3 configuration check
    const isS3Configured = !!process.env.AWS_S3_BUCKET;
    if (!isS3Configured) {
      return error(res, 'S3 bucket is not configured.', 503);
    }

    const uploaded = [];

    const docMap = {
      aadhaar: { number: aadhaar_number, label: 'Aadhaar' },
      pan: { number: pan_number, label: 'PAN' },
      gst_cert: { number: null, label: 'GST Certificate' },
      cancelled_cheque: { number: null, label: 'Cancelled Cheque' },
    };

    const allowedMimeTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
    const maxFileSize = 5 * 1024 * 1024; // 5MB

    // Validate size and types before starting any upload
    for (const [field, meta] of Object.entries(docMap)) {
      if (files && files[field] && files[field][0]) {
        const file = files[field][0];
        if (!allowedMimeTypes.includes(file.mimetype)) {
          return error(res, `Invalid file type for ${meta.label}. Only PDF, PNG, and JPEG are allowed.`, 400);
        }
        if (file.size > maxFileSize) {
          return error(res, `File size too large for ${meta.label}. Maximum size is 5MB.`, 400);
        }
      }
    }

    for (const [field, meta] of Object.entries(docMap)) {
      if (files && files[field] && files[field][0]) {
        const file = files[field][0];
        const { url, key } = await uploadToS3(file.buffer, file.originalname, `kyc/${PartnerId}`);
        await query(`
          INSERT INTO kyc_documents (partner_id, doc_type, doc_number, file_url, s3_key)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (partner_id, doc_type) DO UPDATE SET
            doc_number = EXCLUDED.doc_number,
            file_url = EXCLUDED.file_url,
            s3_key = EXCLUDED.s3_key,
            verified = false,
            uploaded_at = NOW()
        `, [PartnerId, field, meta.number || null, url, key]);
        uploaded.push(field);
      }
    }

    await verifyUploaded(PartnerId, uploaded);
    // Log the KYC upload to audit logs
    await logAction(req, 'UPLOAD_KYC', PartnerId, { uploaded });

    return success(res, { uploaded }, `${uploaded.length} document(s) uploaded successfully.`);
  } catch (err) {
    next(err);
  }
};

// POST /admin/approve-kyc (Admin)
const approvePartnerKYC = async (req, res, next) => {
  try {
    const partnerId = req.body.partnerId || req.params.PartnerId;
    if (!partnerId) {
      return error(res, 'partnerId is required', 400);
    }
    req.params.PartnerId = partnerId;
    return approvePartner(req, res, next);
  } catch (err) {
    next(err);
  }
};

// POST /partner/:PartnerId/team (Create child partner)
const addTeamMember = async (req, res, next) => {
  const { first_name, last_name, name, fullName, full_name, email, mobile, password } = req.body;
  const inputName = fullName || full_name || name || '';
  const memberFirstName = first_name || (inputName ? inputName.trim().split(' ')[0] : '');
  const memberLastName = last_name || (inputName ? inputName.trim().split(' ').slice(1).join(' ') : '');

  if (!memberFirstName || !email || !mobile) {
    return error(res, 'Name, email, and mobile are required', 400);
  }

  const client = await getClient();
  try {
    let partnerId = req.params.PartnerId;
    if (!partnerId || partnerId === 'self' || partnerId === 'me') {
      const p = await client.query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      partnerId = p.rows[0]?.id;
    }
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    // Check if parent exists and allows team creation
    const { rows: [parentPartner] } = await client.query(`
      SELECT id, partner_code, first_name, last_name, allow_team_creation, team_status, team_enabled FROM partner_profiles WHERE id = $1
    `, [partnerId]);
    if (!parentPartner) return error(res, 'Parent partner not found', 404);
    if (parentPartner.allow_team_creation === false) {
      return error(res, 'Your profile does not allow team creation. Please contact support.', 403);
    }
    if (parentPartner.team_enabled === false) {
      return error(res, 'Team building is switched off. Turn it on in Team > Settings to add members.', 403);
    }
    // Check if user with email or mobile already exists
    const { rows: existingUsers } = await client.query(`
      SELECT id, email, mobile, status, role FROM users WHERE LOWER(email) = LOWER($1) OR mobile = $2
    `, [email.trim(), mobile.trim()]);

    if (existingUsers.length > 0) {
      const isEmailMatch = existingUsers.some(u => u.email.toLowerCase() === email.trim().toLowerCase());
      const msg = isEmailMatch
        ? 'A user with this email address is already registered or invited.'
        : 'A user with this mobile number is already registered or invited.';
      return error(res, msg, 400);
    }

    await client.query('BEGIN');

    // Create user record for invited team member
    const bcrypt = require('bcryptjs');
    const tempPassword = password || ('GKP' + Math.floor(100000 + Math.random() * 900000));
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(tempPassword, salt);

    const { rows: [newUser] } = await client.query(`
      INSERT INTO users (email, mobile, password_hash, role, status, must_change_password, full_name, email_verified)
      VALUES ($1, $2, $3, 'TEAM_MEMBER', 'pending', true, $4, true)
      RETURNING id
    `, [email, mobile, passwordHash, `${memberFirstName} ${memberLastName}`.trim()]);

    // Generate unique partner code
    const partnerCode = 'AG' + Math.floor(10000 + Math.random() * 90000);

    // Create partner profile for team member immediately
    const { rows: [insertedProfile] } = await client.query(`
      INSERT INTO partner_profiles (
        user_id, parent_partner_id, first_name, last_name, partner_code, partner_type, kyc_status
      )
      VALUES ($1, $2, $3, $4, $5, 'TEAM_MEMBER', 'draft')
      RETURNING id
    `, [newUser.id, partnerId, memberFirstName, memberLastName, partnerCode]);

    // Create wallet for team member
    await client.query(`
      INSERT INTO partner_wallets (partner_id, available_balance, hold_balance)
      VALUES ($1, 0, 0)
      ON CONFLICT (partner_id) DO NOTHING
    `, [insertedProfile.id]);

    // Create immediate team relationship record
    await client.query(`
      INSERT INTO partner_team_relationships (parent_partner_id, child_partner_id, level)
      VALUES ($1, $2, 1)
      ON CONFLICT DO NOTHING
    `, [partnerId, insertedProfile.id]).catch(() => {});

    // Update parent's team member count
    await client.query(`
      UPDATE partner_profiles SET children_count = children_count + 1 WHERE id = $1
    `, [partnerId]).catch(() => {});

    // Save invitation record to invitation_history table
    await client.query(`
      INSERT INTO invitation_history (
        partner_id, invite_type, recipient_name, recipient_email, recipient_mobile, referral_code, status, sent_at
      )
      VALUES ($1, 'TEAM_MEMBER', $2, $3, $4, $5, 'SENT', NOW())
    `, [partnerId, `${memberFirstName} ${memberLastName}`.trim(), email, mobile, parentPartner.partner_code]);

    await client.query('COMMIT');

    const { generateInviteToken } = require('../../utils/helpers/inviteToken');
    const appUrl = process.env.FRONTEND_URL || 'https://gharkapaisa.in';
    const inviteToken = generateInviteToken({ partnerCode: parentPartner.partner_code, role: 'TEAM_MEMBER' });
    const inviteLink = `${appUrl}/login?token=${inviteToken}`;
    const messageText = `Hi ${memberFirstName}, you have been invited to join the GharKaPaisa Team!\n\nYour Login Credentials:\nEmail: ${email}\nTemporary Password: ${tempPassword}\n\nClick the link to login, set your new password, and complete your KYC verification: ${inviteLink}\n\nWelcome aboard!`;

    const cleanMobile = String(mobile).replace(/\D/g, '');

    // Send automated SMS to the invitee's mobile number
    try {
      const { sendPartnerInviteSms } = require('../../services/sms/sms.service');
      const smsTo = cleanMobile.startsWith('91') ? `+${cleanMobile}` : `+91${cleanMobile}`;
      await sendPartnerInviteSms(smsTo, parentPartner.first_name || 'Partner', inviteLink);
    } catch (smsErr) {
      console.warn('[addTeamMember] SMS send error:', smsErr.message);
    }

    // Send automated WhatsApp message to the invitee (login password goes by email only)
    const { notifyPartnerInvited } = require('../whatsapp/whatsapp.automation.service');
    notifyPartnerInvited(req.user, {
      name: `${memberFirstName} ${memberLastName}`.trim(),
      mobile,
      inviterName: [parentPartner.first_name, parentPartner.last_name].filter(Boolean).join(' ') || 'A GharKaPaisa partner',
      inviteLink,
      partnerId: insertedProfile.id
    });

    // Send automated Email to the invitee's email address with temporary password and login email
    try {
      const { sendTeamInvitationEmail } = require('../../services/email/email.service');
      await sendTeamInvitationEmail({
        email,
        firstName: memberFirstName,
        inviterCode: parentPartner.partner_code,
        tempPassword,
        inviteLink
      });
    } catch (emailErr) {
      console.warn('[addTeamMember] Email send error:', emailErr.message);
    }

    return created(res, {
      partner_code: parentPartner.partner_code,
      invite_link: inviteLink,
      whatsapp_link: `https://wa.me/91${cleanMobile}?text=${encodeURIComponent(messageText)}`,
      sms_link: `sms:+91${cleanMobile}?body=${encodeURIComponent(messageText)}`,
      email_link: `mailto:${email}?subject=${encodeURIComponent("Invitation to Join GharKaPaisa Team")}&body=${encodeURIComponent(messageText)}`
    }, 'Invitation sent successfully. Invitee can complete registration using the invitation link.');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      if (err.constraint === 'users_email_key' || (err.detail && err.detail.includes('email'))) {
        return error(res, 'A user with this email address is already registered or invited.', 400);
      }
      if (err.constraint === 'users_mobile_key' || (err.detail && err.detail.includes('mobile'))) {
        return error(res, 'A user with this mobile number is already registered or invited.', 400);
      }
    }
    next(err);
  } finally {
    client.release();
  }
};

// GET /partner/customers — CRM customer list for logged-in partner
const listPartnerCustomers = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    const { view } = req.query;
    const userRole = (req.user?.role || '').toUpperCase();
    const isTeamMember = userRole === 'TEAM_MEMBER';

    let custWhere;
    let leadWhere;

    if (isTeamMember) {
      custWhere = `(c.created_by = $2 OR l.created_by = $2 OR a.submitted_by = $2 OR a.partner_id = $1 OR l.partner_id = $1)`;
      leadWhere = `(l.created_by = $2 OR l.partner_id = $1)`;
    } else if (view === 'my') {
      custWhere = `(c.created_by = (SELECT user_id FROM partner_profiles WHERE id = $1) OR c.created_by = $1 OR a.submitted_by = (SELECT user_id FROM partner_profiles WHERE id = $1) OR l.created_by = (SELECT user_id FROM partner_profiles WHERE id = $1) OR a.partner_id = $1 OR l.partner_id = $1)`;
      leadWhere = `(l.created_by = (SELECT user_id FROM partner_profiles WHERE id = $1) OR l.created_by = $1 OR l.partner_id = $1)`;
    } else if (view === 'team') {
      custWhere = `(
        a.partner_id IN (SELECT id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1)
        OR l.partner_id IN (SELECT id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1)
        OR c.created_by IN (SELECT user_id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT user_id FROM partner_profiles WHERE id IN (SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1))
      )`;
      leadWhere = `(
        l.partner_id IN (SELECT id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1)
        OR l.created_by IN (SELECT user_id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT user_id FROM partner_profiles WHERE id IN (SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1))
      )`;
    } else {
      // view === 'all' or default
      custWhere = `(
        a.partner_id = $1 OR l.partner_id = $1 
        OR a.partner_id IN (SELECT id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1)
        OR l.partner_id IN (SELECT id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1)
        OR c.created_by = (SELECT user_id FROM partner_profiles WHERE id = $1) OR c.created_by = $1
        OR c.created_by IN (SELECT user_id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT user_id FROM partner_profiles WHERE id IN (SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1))
      )`;
      leadWhere = `(
        l.partner_id = $1 
        OR l.partner_id IN (SELECT id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1)
        OR l.created_by = (SELECT user_id FROM partner_profiles WHERE id = $1) OR l.created_by = $1
        OR l.created_by IN (SELECT user_id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT user_id FROM partner_profiles WHERE id IN (SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1))
      )`;
    }

    const queryParams = isTeamMember ? [partnerId, req.user.id] : [partnerId];

    // Customers this account can see (a superset; custWhere below decides), so that only they are joined.
    const teamIds = `SELECT id FROM partner_profiles WHERE parent_partner_id = $1 OR referred_by_id = $1 UNION SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1 OR sponsor_id = $1`;
    const scopeSQL = isTeamMember
      ? `scope_partners AS (SELECT $1::uuid AS id), scope_users AS (SELECT $2::uuid AS id)`
      : `scope_partners AS (SELECT $1::uuid AS id${view === 'my' ? '' : ` UNION ${teamIds}`}),
      scope_users AS (SELECT $1::uuid AS id UNION SELECT user_id FROM partner_profiles WHERE id IN (SELECT id FROM scope_partners))`;

    // The lead of a customer is matched by id or mobile with two plain joins: one OR join compared every customer with every lead.
    const { rows } = await query(`
      WITH ${scopeSQL},
      scope_leads AS (
        SELECT customer_id, mobile FROM leads WHERE partner_id IN (SELECT id FROM scope_partners) OR created_by IN (SELECT id FROM scope_users)
      ),
      candidates AS MATERIALIZED (
        SELECT id, mobile FROM customers WHERE created_by IN (SELECT id FROM scope_users)
        UNION SELECT c0.id, c0.mobile FROM applications a0 JOIN customers c0 ON c0.id = a0.customer_id
          WHERE a0.partner_id IN (SELECT id FROM scope_partners) OR a0.submitted_by IN (SELECT id FROM scope_users)
        UNION SELECT c0.id, c0.mobile FROM scope_leads sl JOIN customers c0 ON c0.id = sl.customer_id
        UNION SELECT c0.id, c0.mobile FROM scope_leads sl JOIN customers c0 ON c0.mobile = sl.mobile
      ),
      customer_leads AS MATERIALIZED (
        SELECT cd.id AS customer_id, l0.id AS lead_id, l0.product_id FROM candidates cd JOIN leads l0 ON l0.customer_id = cd.id
        UNION SELECT cd.id, l0.id, l0.product_id FROM candidates cd JOIN leads l0 ON l0.mobile = cd.mobile
      ),
      customer_interests AS (
        SELECT customer_id, jsonb_agg(DISTINCT name) AS names FROM (
          SELECT a2.customer_id, p2.name FROM candidates cd JOIN applications a2 ON a2.customer_id = cd.id JOIN products p2 ON p2.id = a2.product_id
          UNION SELECT l2.customer_id, p2.name FROM customer_leads l2 JOIN products p2 ON p2.id = l2.product_id
        ) interests GROUP BY customer_id
      )
      SELECT * FROM (
        SELECT
          c.id,
          COALESCE(NULLIF(c.full_name, ''), NULLIF(MAX(l.customer_name), ''), 'Customer') AS full_name,
          COALESCE(NULLIF(c.mobile, ''), MAX(l.mobile)) AS mobile,
          c.email AS email,
          c.pan_number AS pan_number,
          c.aadhaar_last4,
          COALESCE(NULLIF(c.city, ''), MAX(l.city)) AS city,
          c.state,
          COALESCE(NULLIF(c.employment_type, ''), 'salaried') AS employment_type,
          c.monthly_income AS monthly_income,
          c.employer AS employer,
          COALESCE(NULLIF(c.pipeline_status, ''), MAX(a.status::text), MAX(l.status::text), 'new') AS pipeline_status,
          COALESCE(ci.names::json, '[]'::json) AS product_interests,
          COALESCE(MAX(ap.first_name), MAX(lap.first_name)) AS partner_first_name,
          COALESCE(MAX(ap.last_name), MAX(lap.last_name)) AS partner_last_name,
          MIN(COALESCE(a.created_at, l.created_at, c.created_at)) AS first_application_at,
          COALESCE(MAX(a.created_at), MAX(l.created_at), c.created_at) AS created_at,
          (COUNT(DISTINCT a.id) + COUNT(DISTINCT l.id))::int AS application_count,
          COALESCE(
            json_agg(
              DISTINCT jsonb_build_object(
                'id', COALESCE(a.id::text, l.id::text),
                'app_number', COALESCE(a.app_number, CONCAT('LEAD-', UPPER(SUBSTRING(l.id::text, 1, 8)))),
                'status', COALESCE(a.status::text, l.status::text),
                'product_name', COALESCE(pa.name, pl.name),
                'bank_name', COALESCE(ba.name, bl.name),
                'bank_code', COALESCE(ba.short_code, bl.short_code),
                'commission_amount', COALESCE(a.commission_amount, pl.commission_value, 0),
                'created_at', COALESCE(a.created_at, l.created_at)
              )
            ) FILTER (WHERE a.id IS NOT NULL OR l.id IS NOT NULL),
            '[]'::json
          ) AS applications
        FROM candidates cand
        JOIN customers c ON c.id = cand.id
        LEFT JOIN applications a ON a.customer_id = c.id
        LEFT JOIN products pa ON pa.id = a.product_id
        LEFT JOIN banks ba ON ba.id = pa.bank_id
        LEFT JOIN partner_profiles ap ON ap.id = a.partner_id
        LEFT JOIN customer_interests ci ON ci.customer_id = c.id
        LEFT JOIN customer_leads cl ON cl.customer_id = c.id
        LEFT JOIN leads l ON l.id = cl.lead_id
        LEFT JOIN products pl ON pl.id = l.product_id
        LEFT JOIN banks bl ON bl.id = pl.bank_id
        LEFT JOIN partner_profiles lap ON lap.id = l.partner_id
        WHERE ${custWhere}
        GROUP BY c.id, ci.names

        UNION ALL

        SELECT
          l.id AS id,
          COALESCE(NULLIF(l.customer_name, ''), 'Customer') AS full_name,
          l.mobile AS mobile,
          NULL AS email,
          NULL AS pan_number,
          NULL AS aadhaar_last4,
          l.city AS city,
          NULL AS state,
          'salaried' AS employment_type,
          NULL::numeric AS monthly_income,
          NULL AS employer,
          COALESCE(NULLIF(l.status::text, ''), 'new') AS pipeline_status,
          CASE WHEN pl.name IS NOT NULL THEN json_build_array(pl.name) ELSE '[]'::json END AS product_interests,
          lap.first_name AS partner_first_name,
          lap.last_name AS partner_last_name,
          l.created_at AS first_application_at,
          l.created_at AS created_at,
          1 AS application_count,
          json_build_array(
            jsonb_build_object(
              'id', l.id::text,
              'app_number', COALESCE(NULLIF(l.lead_number, ''), CONCAT('LEAD-', UPPER(SUBSTRING(l.id::text, 1, 8)))),
              'status', l.status::text,
              'product_name', pl.name,
              'bank_name', COALESCE(bl.name, 'Bank Partner'),
              'bank_code', COALESCE(bl.short_code, 'LEAD'),
              'commission_amount', COALESCE(pl.commission_value, 0),
              'created_at', l.created_at
            )
          ) AS applications
        FROM leads l
        LEFT JOIN products pl ON pl.id = l.product_id
        LEFT JOIN banks bl ON bl.id = pl.bank_id
        LEFT JOIN partner_profiles lap ON lap.id = l.partner_id
        WHERE l.customer_id IS NULL 
          AND NOT EXISTS (SELECT 1 FROM customers c2 WHERE c2.mobile = l.mobile)
          AND ${leadWhere}
      ) combined_customers
      ORDER BY created_at DESC
    `, queryParams);

    return success(res, rows);
  } catch (err) {
    next(err);
  }
};

// POST /partner/customers — Add a new customer to CRM
const createPartnerCustomer = async (req, res, next) => {
  try {
    if (req.kycUnapproved) {
      return error(res, 'KYC not approved. Cannot create customers.', 403);
    }
    const {
      fullName,
      mobile,
      email,
      panNumber,
      employmentType,
      monthlyIncome,
      employer,
      city,
      state,
      pincode
    } = req.body;

    if (!fullName || !mobile) {
      return error(res, 'Full Name and Mobile number are required', 400);
    }

    const trimmedMobile = String(mobile).trim();

    // Check if customer already exists by mobile
    const { rows: [existingCust] } = await query(
      `SELECT id, created_by FROM customers WHERE mobile = $1`,
      [trimmedMobile]
    );

    let customerId;
    if (existingCust) {
      customerId = existingCust.id;
      await query(`
        UPDATE customers 
        SET 
          full_name = $1, 
          email = $2, 
          pan_number = $3, 
          employment_type = $4, 
          monthly_income = $5, 
          employer = $6, 
          city = $7, 
          state = $8, 
          pincode = $9, 
          created_by = COALESCE(created_by, $10),
          updated_at = NOW() 
        WHERE id = $11
      `, [
        fullName,
        email || null,
        panNumber || null,
        employmentType || null,
        monthlyIncome ? parseFloat(monthlyIncome) : null,
        employer || null,
        city || null,
        state || null,
        pincode || null,
        req.user.id,
        customerId
      ]);
    } else {
      const { rows: [newCust] } = await query(`
        INSERT INTO customers (
          full_name, mobile, email, pan_number, employment_type, 
          monthly_income, employer, city, state, pincode, created_by, 
          created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW(), NOW())
        RETURNING id
      `, [
        fullName,
        trimmedMobile,
        email || null,
        panNumber || null,
        employmentType || null,
        monthlyIncome ? parseFloat(monthlyIncome) : null,
        employer || null,
        city || null,
        state || null,
        pincode || null,
        req.user.id
      ]);
      customerId = newCust.id;
    }

    // Fetch the saved customer to return
    const { rows: [savedCustomer] } = await query(
      `SELECT id, full_name, mobile, email, pan_number, employment_type, monthly_income, employer, city, state, pincode FROM customers WHERE id = $1`,
      [customerId]
    );

    return created(res, savedCustomer, 'Customer added successfully');
  } catch (err) {
    next(err);
  }
};

// GET /partner/training — training academy module catalog
const getTrainingModules = async (req, res, next) => {
  try {
    const { rows: [partner] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
    const partnerId = partner ? partner.id : null;

    let { rows: dbModules } = await query(`
      SELECT m.*, COALESCE(p.progress, 0) as progress_pct, 
             COALESCE(p.completed, false) as is_completed,
             p.completed_at
      FROM training_modules m
      LEFT JOIN partner_training_progress p ON m.id = p.training_id AND p.partner_id = $1
      WHERE m.is_active = true
      ORDER BY m.created_at ASC
    `, [partnerId]);

    // If database has no modules yet, seed default standard curriculum
    if (!dbModules || dbModules.length === 0) {
      try {
        await query(`
          INSERT INTO training_modules (title, description, video_url, is_active)
          VALUES 
          ('Introduction to GharKaPaisa Platform', 'Essential platform rules, KYC requirements, and guides to start earning.', 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4', true),
          ('Pitching Credit Cards effectively', 'Learn best practices on customer eligibility and recommending the right card benefits.', 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4', true),
          ('Pitching Personal & Business Loans', 'Step-by-step walkthrough for documentation, application tracking, and disbursals.', 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4', true)
          ON CONFLICT DO NOTHING;
        `);
        const seeded = await query(`
          SELECT m.*, COALESCE(p.progress, 0) as progress_pct, 
                 COALESCE(p.completed, false) as is_completed,
                 p.completed_at
          FROM training_modules m
          LEFT JOIN partner_training_progress p ON m.id = p.training_id AND p.partner_id = $1
          WHERE m.is_active = true
          ORDER BY m.created_at ASC
        `, [partnerId]);
        dbModules = seeded.rows;
      } catch (seedErr) {
        logger.warn('Failed to auto-seed training modules:', seedErr.message);
      }
    }

    const modules = (dbModules || []).map(m => ({
      id: m.id,
      title: m.title,
      description: m.description,
      type: m.video_url ? 'Video' : 'Document',
      duration: m.video_url ? '15:00' : '5 Pages',
      category: 'Sales Training',
      status: m.is_completed ? 'completed' : (m.progress_pct > 0 ? 'in_progress' : 'not_started'),
      is_completed: Boolean(m.is_completed),
      progress_pct: m.progress_pct || 0,
      video_url: m.video_url,
      pdf_url: m.pdf_url
    }));

    return success(res, modules);
  } catch (err) {
    next(err);
  }
};

// POST /partner/training/:moduleId/complete — mark training module as completed
const completeTrainingModule = async (req, res, next) => {
  try {
    const { moduleId } = req.params;
    const { rows: [partner] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
    let partnerId = partner ? partner.id : null;

    if (!partnerId && req.user?.id) {
      // Auto-provision a partner_profile stub so any authenticated role can track training
      try {
        const userRes = await query(`SELECT name, email, phone FROM users WHERE id = $1`, [req.user.id]);
        const u = userRes.rows[0];
        const fullName = ((u && u.name) || 'User').trim().split(/\s+/);
        const firstName = fullName[0] || 'User';
        const lastName = fullName.slice(1).join(' ') || '';
        const pCode = 'P' + Math.random().toString(36).substring(2, 8).toUpperCase();

        const insertRes = await query(`
          INSERT INTO partner_profiles (user_id, first_name, last_name, partner_code, partner_type, kyc_status)
          VALUES ($1, $2, $3, $4, 'INDIVIDUAL', 'approved')
          ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
          RETURNING id
        `, [req.user.id, firstName, lastName, pCode]);
        partnerId = insertRes.rows[0]?.id;
      } catch (autoErr) {
        logger.warn('Could not auto-provision partner profile for training progress:', autoErr.message);
      }
    }

    if (!partnerId) {
      return error(res, 'User profile not found for training progress', 404);
    }

    // Upsert progress to completed
    await query(`
      INSERT INTO partner_training_progress (partner_id, training_id, progress, completed, completed_at)
      VALUES ($1, $2, 100, true, NOW())
      ON CONFLICT (partner_id, training_id) 
      DO UPDATE SET progress = 100, completed = true, completed_at = NOW(), updated_at = NOW()
    `, [partnerId, moduleId]);

    return success(res, { message: 'Module marked as completed successfully', moduleId, is_completed: true });
  } catch (err) {
    next(err);
  }
};

// GET /partner/:PartnerId/team (List child partners)
const getTeamMembers = async (req, res, next) => {
  try {
    const { PartnerId } = req.params;
    const isPartner = req.user && req.user.role === 'PARTNER';
    
    // Check if parent_partner_id column exists safely (in case migration is pending)
    let hasParentCol = true;
    try {
      await query(`SELECT parent_partner_id FROM partner_profiles LIMIT 1`);
    } catch(e) {
      hasParentCol = false;
    }

    if (!hasParentCol) {
       return success(res, [], 'Team management not fully initialized yet.');
    }

    const { rows: team } = await query(`
      SELECT ap.id, ap.partner_code, ap.first_name, ap.last_name, ap.kyc_status,
             u.email, u.mobile, u.status, u.created_at,
             (SELECT COUNT(*)::int FROM applications WHERE partner_id = ap.id) as applications_count,
             (SELECT COALESCE(SUM(wt.amount), 0)::float 
              FROM wallet_transactions wt 
              JOIN partner_wallets w ON w.id = wt.wallet_id 
              WHERE w.partner_id = ap.id AND wt.reference_type = 'commission') as commission_amount,
             (SELECT COALESCE(available_balance, 0)::float FROM partner_wallets WHERE partner_id = ap.id) as wallet_balance
      FROM partner_profiles ap
      JOIN users u ON u.id = ap.user_id
      WHERE ap.parent_partner_id = $1 AND ap.deleted_at IS NULL
      ORDER BY u.created_at DESC
    `, [PartnerId]);

    // Mask personal details for partners viewing team members
    if (isPartner) {
      team.forEach(member => {
        member.email = '***@***.***';
        member.mobile = '******';
      });
    }

    return success(res, team);
  } catch (err) {
    next(err);
  }
};

// DELETE /partner/:PartnerId/team/:TeamMemberId (Soft delete team member)
const removeTeamMember = async (req, res, next) => {
  try {
    const { PartnerId, TeamMemberId } = req.params;
    
    // Verify the team member belongs to this partner
    const { rows: [member] } = await query(`
      SELECT id FROM partner_profiles 
      WHERE id = $1 AND parent_partner_id = $2 AND deleted_at IS NULL
    `, [TeamMemberId, PartnerId]);
    
    if (!member) {
      return notFound(res, 'Team member not found or already removed');
    }
    
    // Soft delete by setting deleted_at timestamp
    await query(`
      UPDATE partner_profiles 
      SET deleted_at = NOW(), 
          parent_partner_id = NULL
      WHERE id = $1
    `, [TeamMemberId]);
    
    return success(res, {}, 'Team member removed successfully');
  } catch (err) {
    next(err);
  }
};

// GET /partner/:PartnerId/team/deleted (List deleted team members)
const getDeletedTeamMembers = async (req, res, next) => {
  try {
    const { PartnerId } = req.params;
    const isPartner = req.user && req.user.role === 'PARTNER';
    
    const { rows: deletedTeam } = await query(`
      SELECT ap.id, ap.partner_code, ap.first_name, ap.last_name, ap.kyc_status,
             u.email, u.mobile, u.status, u.created_at, ap.deleted_at,
             (SELECT COUNT(*)::int FROM applications WHERE partner_id = ap.id) as applications_count
      FROM partner_profiles ap
      JOIN users u ON u.id = ap.user_id
      WHERE ap.id IN (
        SELECT child_partner_id FROM partner_team_relationships 
        WHERE parent_partner_id = $1
      ) AND ap.deleted_at IS NOT NULL
      ORDER BY ap.deleted_at DESC
    `, [PartnerId]);

    // Mask personal details for partners viewing team members
    if (isPartner) {
      deletedTeam.forEach(member => {
        member.email = '***@***.***';
        member.mobile = '******';
      });
    }

    return success(res, deletedTeam);
  } catch (err) {
    next(err);
  }
};

// POST /partner/:PartnerId/team/:TeamMemberId/reactivate (Reactivate deleted team member)
const reactivateTeamMember = async (req, res, next) => {
  try {
    const { PartnerId, TeamMemberId } = req.params;

    // Verify the team member was previously under this partner
    const { rows: [member] } = await query(`
      SELECT ap.id, ap.user_id FROM partner_profiles ap
      WHERE ap.id = $1
        AND ap.deleted_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM partner_team_relationships ptr
          WHERE ptr.child_partner_id = $1 AND ptr.parent_partner_id = $2
        )
    `, [TeamMemberId, PartnerId]);

    if (!member) {
      return notFound(res, 'Deleted team member not found');
    }

    // Reactivate by clearing deleted_at and restoring parent relationship
    await query(`
      UPDATE partner_profiles
      SET deleted_at = NULL,
          parent_partner_id = $2,
          status = 'approved',
          updated_at = NOW()
      WHERE id = $1
    `, [TeamMemberId, PartnerId]);

    // Also reactivate the corresponding users table record if user_id exists
    if (member.user_id) {
      const { activateAccount } = require('../super-admin/accountStatus.service.js');
      await activateAccount(member.user_id, req.user.id, { reason: 'Team member reactivated by partner' }, req).catch(err => {
        logger.warn(`Failed to activate user account for team member ${TeamMemberId}:`, err.message);
      });
    }

    return success(res, {}, 'Team member reactivated successfully');
  } catch (err) {
    next(err);
  }
};

const invitePartnerClick = async (req, res, next) => {
  try {
    const { ref } = req.query;
    if (!ref) return error(res, 'Referral code is required', 400);

    await query(`
      UPDATE partner_referrals 
      SET total_invites = total_invites + 1 
      WHERE referral_code = $1
    `, [ref]);

    return success(res, {}, 'Invite recorded');
  } catch (err) {
    next(err);
  }
};

const getTeamTree = async (req, res, next) => {
  try {
    const partnerId = req.params.PartnerId || req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    if (req.kycUnapproved) {
      return success(res, {
        id: partnerId,
        label: 'Me',
        children: []
      });
    }

    const { rows } = await query(`
      SELECT 
        ap.id, ap.partner_code, ap.first_name, ap.last_name, ap.kyc_status, ap.parent_partner_id,
        u.email, u.mobile, u.status as account_status, u.created_at, r.level
      FROM partner_team_relationships r
      JOIN partner_profiles ap ON ap.id = r.child_partner_id
      JOIN users u ON u.id = ap.user_id
      WHERE r.parent_partner_id = $1
      ORDER BY r.level ASC, u.created_at DESC
    `, [partnerId]);

    const nodeMap = {
      [partnerId]: {
        id: partnerId,
        label: 'Me',
        children: []
      }
    };

    rows.forEach(r => {
      nodeMap[r.id] = {
        id: r.id,
        partner_code: r.partner_code,
        first_name: r.first_name,
        last_name: r.last_name,
        kyc_status: r.kyc_status,
        parent_partner_id: r.parent_partner_id,
        email: r.email,
        mobile: r.mobile,
        account_status: r.account_status,
        created_at: r.created_at,
        level: r.level,
        children: []
      };
    });

    rows.forEach(r => {
      const parentId = r.parent_partner_id;
      if (nodeMap[parentId]) {
        nodeMap[parentId].children.push(nodeMap[r.id]);
      } else {
        nodeMap[partnerId].children.push(nodeMap[r.id]);
      }
    });

    return success(res, nodeMap[partnerId].children);
  } catch (err) {
    next(err);
  }
};

const getTeamDashboard = async (req, res, next) => {
  try {
    const partnerId = req.params.PartnerId || req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    if (req.kycUnapproved) {
      return success(res, {
        total_members: 0,
        joined_today: 0,
        pending_kyc: 0,
        approved_partners: 0,
        rejected_partners: 0,
        suspended_partners: 0,
        blocked_partners: 0,
        monthly_team_earnings: 0,
        today_team_commission: 0
      });
    }

    const { rows: summary } = await query(`
      SELECT 
        COUNT(*)::int as total_members,
        COUNT(CASE WHEN ap.created_at >= CURRENT_DATE THEN 1 END)::int as joined_today,
        COUNT(CASE WHEN ap.kyc_status = 'pending' THEN 1 END)::int as pending_kyc,
        COUNT(CASE WHEN ap.kyc_status = 'approved' THEN 1 END)::int as approved_partners,
        COUNT(CASE WHEN ap.kyc_status = 'rejected' THEN 1 END)::int as rejected_partners,
        COUNT(CASE WHEN u.status = 'suspended' THEN 1 END)::int as suspended_partners,
        COUNT(CASE WHEN u.status = 'blocked' THEN 1 END)::int as blocked_partners
      FROM partner_team_relationships r
      JOIN partner_profiles ap ON ap.id = r.child_partner_id
      JOIN users u ON u.id = ap.user_id
      WHERE r.parent_partner_id = $1
    `, [partnerId]);

    const { rows: [commissions] } = await query(`
      SELECT
        COALESCE(SUM(wt.amount) FILTER (WHERE wt.created_at >= DATE_TRUNC('month', CURRENT_DATE)), 0)::float as monthly_earnings,
        COALESCE(SUM(wt.amount) FILTER (WHERE wt.created_at >= CURRENT_DATE), 0)::float as today_earnings
      FROM partner_wallets w
      JOIN wallet_transactions wt ON wt.wallet_id = w.id
      WHERE w.partner_id = $1 AND wt.reference_type = 'team_commission'
    `, [partnerId]);

    const dashboard = {
      ...(summary[0] || {
        total_members: 0,
        joined_today: 0,
        pending_kyc: 0,
        approved_partners: 0,
        rejected_partners: 0,
        suspended_partners: 0,
        blocked_partners: 0
      }),
      monthly_team_earnings: commissions?.monthly_earnings || 0,
      today_team_commission: commissions?.today_earnings || 0
    };

    return success(res, dashboard);
  } catch (err) {
    next(err);
  }
};

const getTeamEarnings = async (req, res, next) => {
  try {
    const partnerId = req.params.PartnerId || req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    if (req.kycUnapproved) {
      return success(res, []);
    }

    const { rows: earnings } = await query(`
      SELECT wt.*, p.name as product_name
      FROM partner_wallets w
      JOIN wallet_transactions wt ON wt.wallet_id = w.id
      LEFT JOIN applications a ON a.id = wt.reference_id::uuid
      LEFT JOIN products p ON p.id = a.product_id
      WHERE w.partner_id = $1 AND wt.reference_type = 'team_commission'
      ORDER BY wt.created_at DESC
    `, [partnerId]);

    return success(res, earnings);
  } catch (err) {
    next(err);
  }
};

const getReferralInfo = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    if (req.kycUnapproved) {
      return success(res, {
        referral_code: '',
        referral_link: '',
        total_invites: 0,
        total_registered: 0
      });
    }

    let { rows: [referral] } = await query(`
      SELECT * FROM partner_referrals WHERE partner_id = $1
    `, [partnerId]);

    if (!referral) {
      const { rows: [partner] } = await query(`
        SELECT partner_code FROM partner_profiles WHERE id = $1
      `, [partnerId]);
      
      const code = partner?.partner_code || partner?.partner_code || 'GKP' + Math.floor(100000 + Math.random() * 900000);
      const referralLink = `${process.env.FRONTEND_URL || 'https://gharkapaisa.in'}/register?ref=${code}`;
      
      const { rows: [newRef] } = await query(`
        INSERT INTO partner_referrals (partner_id, referral_code, referral_link)
        VALUES ($1, $2, $3)
        ON CONFLICT (partner_id) DO UPDATE SET referral_code = EXCLUDED.referral_code RETURNING *
      `, [partnerId, code, referralLink]);
      referral = newRef;
    }

    return success(res, referral);
  } catch (err) {
    next(err);
  }
};

const changeParentPartner = async (req, res, next) => {
  const { PartnerId } = req.params;
  const { new_parent_id } = req.body;

  if (new_parent_id && new_parent_id === PartnerId) {
    return error(res, 'Cannot set a partner as their own parent', 400);
  }

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const { rows: [partner] } = await client.query(`
      SELECT id, parent_partner_id, team_level FROM partner_profiles WHERE id = $1 FOR UPDATE
    `, [PartnerId]);

    if (!partner) {
      await client.query('ROLLBACK');
      return notFound(res, 'Partner not found');
    }

    if (new_parent_id) {
      const { rows: [cycleCheck] } = await client.query(`
        SELECT 1 FROM partner_team_relationships 
        WHERE parent_partner_id = $1 AND child_partner_id = $2
      `, [PartnerId, new_parent_id]);
      if (cycleCheck) {
        await client.query('ROLLBACK');
        return error(res, 'Cycle detected: new parent is a child/descendant of this partner', 400);
      }
    }

    const { rows: descendants } = await client.query(`
      SELECT child_partner_id FROM partner_team_relationships WHERE parent_partner_id = $1
      UNION
      SELECT $1::uuid as child_partner_id
    `, [PartnerId]);

    const descendantIds = descendants.map(d => d.child_partner_id);

    await client.query(`
      DELETE FROM partner_team_relationships
      WHERE child_partner_id = ANY($1)
        AND NOT (parent_partner_id = ANY($1))
    `, [descendantIds]);

    if (partner.parent_partner_id) {
      await client.query(`
        UPDATE partner_profiles 
        SET children_count = GREATEST(0, children_count - 1) 
        WHERE id = $1
      `, [partner.parent_partner_id]);

      await client.query(`
        UPDATE partner_referrals
        SET total_registered = GREATEST(0, total_registered - 1)
        WHERE partner_id = $1
      `, [partner.parent_partner_id]);
    }

    let newTeamLevel = 1;
    if (new_parent_id) {
      const { rows: [newParent] } = await client.query(`
        SELECT team_level FROM partner_profiles WHERE id = $1
      `, [new_parent_id]);
      newTeamLevel = parseInt(newParent?.team_level || 1) + 1;
    }

    await client.query(`
      UPDATE partner_profiles
      SET parent_partner_id = $1::uuid, team_level = $2, team_joined_at = CASE WHEN $1::uuid IS NOT NULL THEN NOW() ELSE NULL END
      WHERE id = $3
    `, [new_parent_id, newTeamLevel, PartnerId]);

    if (new_parent_id) {
      const { rows: ancestors } = await client.query(`
        SELECT parent_partner_id, level FROM partner_team_relationships
        WHERE child_partner_id = $1
        UNION
        SELECT $1::uuid as parent_partner_id, 0 as level
      `, [new_parent_id]);

      ancestors.sort((a, b) => a.level - b.level);

      for (const descId of descendantIds) {
        let relLevel = 0;
        if (descId !== PartnerId) {
          const { rows: [rel] } = await client.query(`
            SELECT level FROM partner_team_relationships WHERE parent_partner_id = $1 AND child_partner_id = $2
          `, [PartnerId, descId]);
          relLevel = rel ? rel.level : 1;
        }

        for (const anc of ancestors) {
          const newRelLevel = anc.level + 1 + relLevel;
          await client.query(`
            INSERT INTO partner_team_relationships (parent_partner_id, child_partner_id, level)
            VALUES ($1, $2, $3)
            ON CONFLICT (parent_partner_id, child_partner_id) DO NOTHING
          `, [anc.parent_partner_id, descId, newRelLevel]);
        }
      }

      await client.query(`
        UPDATE partner_profiles SET children_count = children_count + 1 WHERE id = $1
      `, [new_parent_id]);
      await client.query(`
        UPDATE partner_referrals SET total_registered = total_registered + 1 WHERE partner_id = $1
      `, [new_parent_id]);
    }

    const updateDescendantLevels = async (parentId, parentLevel) => {
      const { rows: children } = await client.query(`
        SELECT id FROM partner_profiles WHERE parent_partner_id = $1
      `, [parentId]);
      for (const child of children) {
        const nextLevel = parentLevel + 1;
        await client.query(`
          UPDATE partner_profiles SET team_level = $1 WHERE id = $2
        `, [nextLevel, child.id]);
        await updateDescendantLevels(child.id, nextLevel);
      }
    };
    await updateDescendantLevels(PartnerId, newTeamLevel);

    await client.query('COMMIT');
    return success(res, {}, 'Parent partner changed successfully. Team hierarchy rebuilt.');
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

const deactivateTeam = async (req, res, next) => {
  try {
    const { PartnerId } = req.params;
    const { team_status, allow_team_creation } = req.body;

    const updates = [];
    const params = [];
    let idx = 1;

    if (team_status) {
      updates.push(`team_status = $${idx++}`);
      params.push(team_status);
    }
    if (allow_team_creation !== undefined) {
      updates.push(`allow_team_creation = $${idx++}`);
      params.push(allow_team_creation);
    }

    if (updates.length === 0) return error(res, 'No update parameters provided', 400);

    params.push(PartnerId);
    await query(`
      UPDATE partner_profiles
      SET ${updates.join(', ')}, updated_at = NOW()
      WHERE id = $${idx}
    `, params);

    // If team_status is 'INACTIVE' or 'DEACTIVATED', also deactivate all team members' user accounts
    if (team_status === 'INACTIVE' || team_status === 'DEACTIVATED') {
      const { deactivateAccount } = require('../super-admin/accountStatus.service.js');
      const { rows: teamMembers } = await query(`
        SELECT ap.user_id FROM partner_profiles ap
        WHERE ap.parent_partner_id = $1 AND ap.user_id IS NOT NULL
      `, [PartnerId]);

      for (const member of teamMembers) {
        await deactivateAccount(member.user_id, req.user.id, { reason: 'Team deactivated by partner' }, req).catch(err => {
          logger.warn(`Failed to deactivate user account for team member ${member.user_id}:`, err.message);
        });
      }
    }

    return success(res, {}, 'Team status updated successfully');
  } catch (err) {
    next(err);
  }
};

const getWholeNetwork = async (req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT 
        ap.id, ap.partner_code, ap.first_name, ap.last_name, ap.kyc_status, ap.parent_partner_id, ap.team_level, ap.team_status, ap.children_count,
        u.email, u.mobile, u.status as account_status,
        pap.partner_code as parent_code, pap.first_name as parent_first_name, pap.last_name as parent_last_name
      FROM partner_profiles ap
      JOIN users u ON u.id = ap.user_id
      LEFT JOIN partner_profiles pap ON pap.id = ap.parent_partner_id
      ORDER BY ap.team_level ASC, ap.created_at DESC
    `);
    return success(res, rows);
  } catch (err) {
    next(err);
  }
};

const getUploadedFile = (req) => {
  if (req.file) return req.file;
  if (Array.isArray(req.files) && req.files.length > 0) return req.files[0];
  if (req.files && typeof req.files === 'object') {
    const keys = Object.keys(req.files);
    for (const k of keys) {
      if (Array.isArray(req.files[k]) && req.files[k].length > 0) return req.files[k][0];
    }
  }
  return null;
};

/** The saved document with the result of its automatic check. */
const withCheck = (doc, check) => ({
  ...doc,
  verification_status: check?.status || 'pending',
  verified: check?.status === 'approved',
  rejection_reason: check?.status === 'rejected' ? check.message : null,
});

const uploadPan = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    const file = getUploadedFile(req);
    const { pan_number } = req.body;

    const { rows: [existing] } = await query(
      `SELECT * FROM kyc_documents WHERE partner_id = $1 AND doc_type = 'pan'`,
      [partnerId]
    );

    if (!file && !existing) {
      return error(res, 'PAN Card file is required', 400);
    }

    let url = existing?.file_url || null;
    let key = existing?.s3_key || null;

    if (file) {
      const uploadRes = await uploadToS3(file.buffer, file.originalname, `kyc/${partnerId}`);
      url = uploadRes.url;
      key = uploadRes.key;
    }

    const cleanPan = pan_number ? pan_number.trim().toUpperCase() : null;

    const { rows: [doc] } = await query(`
      INSERT INTO kyc_documents (partner_id, doc_type, doc_number, file_url, s3_key, verification_status, verified)
      VALUES ($1, 'pan', $2, $3, $4, 'pending', false)
      ON CONFLICT (partner_id, doc_type) DO UPDATE SET
        doc_number = COALESCE(EXCLUDED.doc_number, kyc_documents.doc_number),
        file_url = COALESCE(EXCLUDED.file_url, kyc_documents.file_url),
        s3_key = COALESCE(EXCLUDED.s3_key, kyc_documents.s3_key),
        verification_status = 'pending',
        rejection_reason = NULL,
        verified = false,
        verified_by = NULL,
        verified_at = NULL,
        uploaded_at = NOW()
      RETURNING *
    `, [partnerId, cleanPan, url, key]);

    if (cleanPan) {
      await query(`UPDATE partner_profiles SET pan_number = $1 WHERE id = $2`, [cleanPan, partnerId]).catch(() => {});
    }

    const { pan: check } = await autoVerifyPartnerKyc(partnerId, ['pan']);
    return success(res, withCheck(doc, check), check?.message || 'PAN document saved successfully');
  } catch (err) {
    next(err);
  }
};

const uploadCheque = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    const file = getUploadedFile(req);
    const { account_number, ifsc_code, bank_name, account_holder_name } = req.body || {};

    if (!file && !(account_number || ifsc_code || bank_name || account_holder_name)) {
      return error(res, 'Cancelled cheque file or bank details are required', 400);
    }

    let bankChanged = false;
    // Persist bank details to partner_bank_details (account number is encrypted at rest)
    if (account_number || ifsc_code || bank_name || account_holder_name) {
      const { encrypt, decrypt } = require('../../utils/helpers/crypto');
      // The same account that is checked and paid to: the primary one
      const { rows: [existingBank] } = await query(
        `SELECT id, account_number, ifsc_code FROM partner_bank_details WHERE partner_id = $1 ORDER BY is_primary DESC NULLS LAST LIMIT 1`,
        [partnerId]
      );
      const newNumber = account_number && !String(account_number).includes('*') ? String(account_number).trim() : null;
      bankChanged = Boolean((newNumber && newNumber !== decrypt(existingBank?.account_number))
        || (ifsc_code && String(ifsc_code).trim().toUpperCase() !== existingBank?.ifsc_code));

      const sets = [];
      const vals = [];
      let idx = 1;
      // Ignore masked values (e.g. "******1234") echoed back from the client
      if (account_number && !String(account_number).includes('*')) {
        sets.push(`account_number = $${idx++}`);
        vals.push(encrypt(String(account_number).trim()));
      }
      if (ifsc_code) { sets.push(`ifsc_code = $${idx++}`); vals.push(String(ifsc_code).trim().toUpperCase()); }
      if (bank_name) { sets.push(`bank_name = $${idx++}`); vals.push(String(bank_name).trim()); }
      if (account_holder_name) { sets.push(`account_holder_name = $${idx++}`); vals.push(String(account_holder_name).trim()); }
      // A changed account has to be verified again
      if (sets.length) sets.push(`is_verified = false`, `verification_status = 'UNVERIFIED'`);
      sets.push(`updated_at = NOW()`);

      if (existingBank) {
        vals.push(existingBank.id);
        await query(`UPDATE partner_bank_details SET ${sets.join(', ')} WHERE id = $${idx}`, vals);
      } else if (account_number && !String(account_number).includes('*')) {
        // Insert requires all NOT NULL columns — only possible with a real account number
        await query(`
          INSERT INTO partner_bank_details (partner_id, bank_name, account_number, ifsc_code, account_holder_name)
          VALUES ($1, $2, $3, $4, $5)
        `, [partnerId, bank_name || 'Bank', vals[0], ifsc_code ? String(ifsc_code).trim().toUpperCase() : '', account_holder_name || 'Partner']);
      }
    }

    if (!file) {
      // Proof that was approved for another account does not cover this one, and a rejected one gets a new check
      await query(`
        UPDATE kyc_documents
        SET verification_status = 'pending', verified = false, verified_by = NULL, verified_at = NULL, rejection_reason = NULL
        WHERE partner_id = $1 AND doc_type = 'cancelled_cheque' AND ($2::boolean OR verification_status = 'rejected')
      `, [partnerId, bankChanged]);
      const { bank: check } = await autoVerifyPartnerKyc(partnerId, ['bank']);
      return success(res, withCheck({}, check), check?.message || 'Bank details saved successfully');
    }

    const { url, key } = await uploadToS3(file.buffer, file.originalname, `kyc/${partnerId}`);

    const { rows: [doc] } = await query(`
      INSERT INTO kyc_documents (partner_id, doc_type, file_url, s3_key, verification_status, verified)
      VALUES ($1, 'cancelled_cheque', $2, $3, 'pending', false)
      ON CONFLICT (partner_id, doc_type) DO UPDATE SET
        file_url = EXCLUDED.file_url,
        s3_key = EXCLUDED.s3_key,
        verification_status = 'pending',
        rejection_reason = NULL,
        verified = false,
        verified_by = NULL,
        verified_at = NULL,
        uploaded_at = NOW()
      RETURNING *
    `, [partnerId, url, key]);

    const { bank: check } = await autoVerifyPartnerKyc(partnerId, ['bank']);
    return success(res, withCheck(doc, check), check?.message || 'Cancelled cheque uploaded successfully');
  } catch (err) {
    next(err);
  }
};

/** POST /partner/kyc/verify-aadhaar. The number is saved only once its OTP is right. */
const verifyKycAadhaar = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);
    const { isAadhaarVerified, confirmAadhaar } = require('../verification/identity-check.service.js');
    const aadhaar = String(req.body?.aadhaar ?? '').replace(/[\s-]/g, '');
    const [refId, otp] = [req.body?.ref_id, req.body?.otp].map((v) => String(v ?? '').trim());
    if (!/^[2-9]\d{11}$/.test(aadhaar)) return error(res, 'Enter a valid 12-digit Aadhaar number');

    const { rows: [profile] } = await query('SELECT aadhaar_number FROM partner_profiles WHERE id = $1', [partnerId]);
    if (!profile) return error(res, 'Partner profile not found', 404);
    const { rows: [other] } = await query('SELECT 1 FROM partner_profiles WHERE aadhaar_number = $1 AND id <> $2 LIMIT 1', [aadhaar, partnerId]);
    if (other) return error(res, 'This Aadhaar is already registered with another account.', 409);
    const owner = req.user.email || req.user.id;
    if (profile.aadhaar_number && profile.aadhaar_number !== aadhaar && await isAadhaarVerified(profile.aadhaar_number, owner)) {
      return error(res, 'Your Aadhaar is already verified. Please contact support to change it.', 409);
    }

    if (!await isAadhaarVerified(aadhaar, owner)) {
      if (!/^[A-Z0-9-]{1,64}$/i.test(refId)) return error(res, 'Request a new OTP');
      if (!/^\d{4,8}$/.test(otp)) return error(res, 'Enter the OTP');
      const verified = await confirmAadhaar(aadhaar, owner, refId, otp, { keepFailure: true });
      await logAction(req, 'IDENTITY_VERIFICATION', partnerId, { type: 'aadhaar', number: `XXXX${aadhaar.slice(-4)}`, verified });
      if (!verified) return error(res, AADHAAR_FAILED, 422);
    }
    await query('UPDATE partner_profiles SET aadhaar_number = $1 WHERE id = $2', [aadhaar, partnerId]);
    const result = await getAadhaarKyc(partnerId);
    return success(res, result, result.message || 'Aadhaar verified successfully.');
  } catch (err) {
    if (err.code === '23505') return error(res, 'This Aadhaar is already registered with another account.', 409);
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const uploadVideo = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);
    if (!req.file) return error(res, 'Video file is required', 400);

    const { duration } = req.body;
    const { url, key } = await uploadToS3(req.file.buffer, req.file.originalname, `kyc/${partnerId}`);

    const { rows: [video] } = await query(`
      INSERT INTO partner_videos (partner_id, video_url, video_duration, video_size, storage_key, verification_status)
      VALUES ($1, $2, $3, $4, $5, 'pending')
      ON CONFLICT (partner_id) DO UPDATE SET
        video_url = EXCLUDED.video_url,
        video_duration = EXCLUDED.video_duration,
        video_size = EXCLUDED.video_size,
        storage_key = EXCLUDED.storage_key,
        verification_status = 'pending',
        rejection_reason = NULL,
        uploaded_at = NOW()
      RETURNING *
    `, [partnerId, url, parseInt(duration || 0), req.file.size, key]);

    // Clear rejection reason if re-uploading video
    await query(`
      UPDATE partner_profiles 
      SET rejection_reason = NULL, kyc_rejection_reason = NULL 
      WHERE id = $1
    `, [partnerId]);

    return success(res, video, 'Verification video uploaded successfully');
  } catch (err) {
    next(err);
  }
};


const submitKyc = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    // Checks that got no answer when the document was saved
    const { rows: waiting } = await query(
      `SELECT doc_type FROM kyc_documents WHERE partner_id = $1 AND doc_type IN ('pan', 'cancelled_cheque') AND verification_status = 'pending'`,
      [partnerId]
    );
    if (waiting.length) await autoVerifyPartnerKyc(partnerId, waiting.map((d) => (d.doc_type === 'pan' ? 'pan' : 'bank')));

    const { rows: [pan] } = await query(
      `SELECT verification_status FROM kyc_documents WHERE partner_id = $1 AND doc_type = 'pan' ORDER BY uploaded_at DESC LIMIT 1`,
      [partnerId]
    );

    const { rows: [cheque] } = await query(
      `SELECT verification_status FROM kyc_documents WHERE partner_id = $1 AND doc_type = 'cancelled_cheque' ORDER BY uploaded_at DESC LIMIT 1`,
      [partnerId]
    );

    const { rows: [video] } = await query(
      `SELECT verification_status FROM partner_videos WHERE partner_id = $1 ORDER BY uploaded_at DESC LIMIT 1`,
      [partnerId]
    );

    if (!pan || !cheque || !video) {
      return error(res, 'Cannot submit KYC. Please upload all required documents: PAN Card, Bank Account Proof (Cancelled Cheque), and Verification Video.', 400);
    }

    const aadhaar = await getAadhaarKyc(partnerId);
    if (['missing', 'rejected'].includes(aadhaar.status)) {
      return error(res, 'Cannot submit KYC. Please verify your Aadhaar with the OTP first.', 400);
    }

    if (pan.verification_status === 'rejected' || cheque.verification_status === 'rejected' || video.verification_status === 'rejected') {
      const rejectedItems = [];
      if (pan.verification_status === 'rejected') rejectedItems.push('PAN Card');
      if (cheque.verification_status === 'rejected') rejectedItems.push('Bank Account Proof');
      if (video.verification_status === 'rejected') rejectedItems.push('Verification Video');
      return error(res, `Cannot submit KYC. The following item(s) are marked as rejected and must be re-uploaded: ${rejectedItems.join(', ')}.`, 400);
    }

    await query(`
      UPDATE partner_profiles 
      SET kyc_status = 'under_review', 
          kyc_submitted_at = NOW(), 
          rejection_reason = NULL,
          kyc_rejection_reason = NULL
      WHERE id = $1
    `, [partnerId]);

    try {
      const { notify } = require('../notifications/service.js');
      const { sendKycSubmittedEmail } = require('../../services/email/email.service.js');
      await notify.kycSubmitted(req.user.id);
      if (req.user.email) {
        await sendKycSubmittedEmail(req.user.email);
      }
    } catch (notifErr) {
      logger.error('Failed to send KYC submission notifications:', notifErr.message);
    }

    return success(res, {}, 'KYC documents submitted successfully. Status is now pending review.');
  } catch (err) {
    next(err);
  }
};

const getKycStatus = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    const { rows: [partner] } = await query(`
      SELECT kyc_status, kyc_rejection_reason, rejection_reason FROM partner_profiles WHERE id = $1
    `, [partnerId]);

    const { rows: [pan] } = await query(`SELECT id, verification_status, verified FROM kyc_documents WHERE partner_id = $1 AND doc_type = 'pan'`, [partnerId]);
    const { rows: [cheque] } = await query(`SELECT id, verification_status, verified FROM kyc_documents WHERE partner_id = $1 AND doc_type = 'cancelled_cheque'`, [partnerId]);
    const { rows: [video] } = await query(`SELECT id, verification_status FROM partner_videos WHERE partner_id = $1`, [partnerId]);

    let progress = 0;
    const aadhaar = await getAadhaarKyc(partnerId);
    if (pan) progress += 25;
    if (cheque) progress += 25;
    if (['approved', 'pending'].includes(aadhaar.status)) progress += 25;
    if (video) progress += 25;

    return success(res, {
      kyc_status: partner?.kyc_status || 'draft',
      rejection_reason: partner?.kyc_rejection_reason || partner?.rejection_reason || null,
      progress,
      kyc_completed: partner?.kyc_status === 'approved',
      documents: {
        pan: pan ? { status: pan.verification_status } : null,
        cancelled_cheque: cheque ? { status: cheque.verification_status } : null,
        aadhaar: aadhaar.status === 'missing' ? null : { status: aadhaar.status },
        verification_video: video ? { status: video.verification_status } : null
      }
    });
  } catch (err) {
    next(err);
  }
};

const getKycDetails = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);

    const { rows: [partner] } = await query(`
      SELECT pp.kyc_status, pp.kyc_rejection_reason, pp.rejection_reason, pp.kyc_submitted_at, pp.kyc_reviewed_at,
             pp.first_name, pp.last_name, pp.partner_code, pp.company_name, pp.company_type,
             pp.current_address, pp.pincode, pp.business_location, pp.gst_number, pp.pan_number,
             u.email, u.mobile
      FROM partner_profiles pp
      JOIN users u ON u.id = pp.user_id
      WHERE pp.id = $1
    `, [partnerId]);

    const { rows: [bankDetails] } = await query(`
      SELECT bank_name, account_number, ifsc_code, account_holder_name, is_verified
      FROM partner_bank_details WHERE partner_id = $1 ORDER BY is_primary DESC NULLS LAST LIMIT 1
    `, [partnerId]);

    let bank = null;
    if (bankDetails) {
      const { decrypt } = require('../../utils/helpers/crypto');
      let accountNumber = bankDetails.account_number;
      try { accountNumber = decrypt(accountNumber); } catch (e) { /* already plain */ }
      const len = String(accountNumber || '').length;
      bank = {
        bank_name: bankDetails.bank_name,
        ifsc_code: bankDetails.ifsc_code,
        account_holder_name: bankDetails.account_holder_name,
        is_verified: bankDetails.is_verified,
        // Masked — clients must not echo this back as a real account number
        account_number: len > 4 ? '*'.repeat(len - 4) + String(accountNumber).slice(-4) : '*'.repeat(len),
      };
    }

    const { rows: documents } = await query(`
      SELECT id, doc_type, doc_number, file_url, s3_key, verification_status, verified, rejection_reason, uploaded_at 
      FROM kyc_documents 
      WHERE partner_id = $1
    `, [partnerId]);

    const { rows: [video] } = await query(`
      SELECT id, video_url, video_duration, video_size, storage_key, uploaded_at, verification_status 
      FROM partner_videos 
      WHERE partner_id = $1
    `, [partnerId]);

    return success(res, {
      kyc_status: partner?.kyc_status || 'draft',
      rejection_reason: partner?.kyc_rejection_reason || partner?.rejection_reason || null,
      kyc_submitted_at: partner?.kyc_submitted_at,
      kyc_reviewed_at: partner?.kyc_reviewed_at,
      partner: partner || null,
      bank_details: bank,
      documents,
      aadhaar: await getAadhaarKyc(partnerId).catch((err) => { logger.error(`Aadhaar KYC status not read: ${err.message}`); return null; }),
      video
    });
  } catch (err) {
    next(err);
  }
};

const validatePan = async (req, res, next) => {
  try {
    const { pan_number } = req.body;
    if (!pan_number) return error(res, 'PAN number required', 400);
    const isFormatValid = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/i.test(pan_number);
    return success(res, { valid: isFormatValid, pan: String(pan_number).toUpperCase() });
  } catch (err) {
    next(err);
  }
};

const validateAadhaar = async (req, res, next) => {
  try {
    const { aadhaar_number } = req.body;
    if (!aadhaar_number) return error(res, 'Aadhaar number required', 400);
    const clean = String(aadhaar_number).replace(/\s+/g, '');
    const isFormatValid = /^\d{12}$/.test(clean);
    return success(res, { valid: isFormatValid });
  } catch (err) {
    next(err);
  }
};

const validateGst = async (req, res, next) => {
  try {
    const { gst_number } = req.body;
    if (!gst_number) return error(res, 'GST number required', 400);
    const isFormatValid = /^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}[Z]{1}[A-Z\d]{1}$/i.test(gst_number);
    return success(res, { valid: isFormatValid, gst: String(gst_number).toUpperCase() });
  } catch (err) {
    next(err);
  }
};

const uploadProfilePhoto = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);
    if (!req.file) return error(res, 'Photo file is required', 400);
    const { url, key } = await uploadToS3(req.file.buffer, req.file.originalname, `profile/${partnerId}`);
    const { getCloudFrontUrl } = require('../../services/aws/s3.service.js');
    const photoUrl = getCloudFrontUrl(url) || url;
    await query(`UPDATE partner_profiles SET profile_photo_url = $1 WHERE id = $2`, [photoUrl, partnerId]);
    return success(res, { url: photoUrl, key }, 'Profile photo uploaded successfully');
  } catch (err) {
    next(err);
  }
};

const uploadCompanyLogo = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);
    if (!req.file) return error(res, 'Logo file is required', 400);
    const { url, key } = await uploadToS3(req.file.buffer, req.file.originalname, `logo/${partnerId}`);
    await query(`UPDATE partner_profiles SET company_logo_url = $1 WHERE id = $2`, [url, partnerId]);
    return success(res, { url, key }, 'Company logo uploaded successfully');
  } catch (err) {
    next(err);
  }
};

const updateReferralMessage = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);
    const { message } = req.body;
    await query(`UPDATE partner_referrals SET custom_message = $1 WHERE partner_id = $2`, [message, partnerId]);
    return success(res, {}, 'Referral message updated');
  } catch (err) {
    next(err);
  }
};

const getInvitationHistory = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);
    return success(res, []);
  } catch (err) {
    next(err);
  }
};

const createInvitation = async (req, res, next) => {
  try {
    const partnerId = req.partner?.id || req.user.partner_id;
    if (!partnerId) return error(res, 'Partner profile not found', 404);
    return success(res, {}, 'Invitation sent');
  } catch (err) {
    next(err);
  }
};

const resendInvitation = async (req, res, next) => {
  try {
    return success(res, {}, 'Invitation resent');
  } catch (err) {
    next(err);
  }
};

const getReferralCampaigns = async (req, res, next) => {
  try {
    return success(res, []);
  } catch (err) {
    next(err);
  }
};

const createReferralCampaign = async (req, res, next) => {
  try {
    return success(res, {}, 'Campaign created');
  } catch (err) {
    next(err);
  }
};

const completeTeamOnboarding = async (req, res, next) => {
  const {
    newPassword,
    first_name, last_name, mobile, email,
    company_name, company_type, current_address, pincode, business_location, gst_number,
    bank_name, account_number, ifsc_code, account_holder_name,
    pan_number
  } = req.body;

  if (newPassword && newPassword.length < 8) {
    return error(res, 'Password must be at least 8 characters long', 400);
  }

  const client = await getClient();
  try {
    const userId = req.user.id;

    await client.query('BEGIN');

    // 1. Update password if newPassword provided
    if (newPassword) {
      const bcrypt = require('bcryptjs');
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(newPassword, salt);
      await client.query(`
        UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2
      `, [passwordHash, userId]);
    } else {
      await client.query(`
        UPDATE users SET must_change_password = false WHERE id = $1
      `, [userId]);
    }

    // 2. Mark user active and email verified
    const fullName = `${first_name || ''} ${last_name || ''}`.trim();
    await client.query(`
      UPDATE users 
      SET status = 'active', email_verified = true, full_name = COALESCE(NULLIF($1, ''), full_name), updated_at = NOW()
      WHERE id = $2
    `, [fullName, userId]);

    // 3. Find partner profile for this team member
    const { rows: [partnerProfile] } = await client.query(`
      SELECT id FROM partner_profiles WHERE user_id = $1
    `, [userId]);

    let partnerId = partnerProfile?.id;
    const cleanPan = (pan_number || '').toUpperCase().trim();

    if (partnerId) {
      await client.query(`
        UPDATE partner_profiles SET
          first_name = COALESCE($1, first_name),
          last_name = COALESCE($2, last_name),
          company_name = COALESCE($3, company_name),
          company_type = COALESCE($4, company_type),
          current_address = COALESCE($5, current_address),
          pincode = COALESCE($6, pincode),
          business_location = COALESCE($7, business_location),
          gst_number = COALESCE($8, gst_number),
          pan_number = COALESCE(NULLIF($9, ''), pan_number),
          updated_at = NOW()
        WHERE id = $10
      `, [first_name, last_name, company_name, company_type, current_address, pincode, business_location, gst_number || null, cleanPan || null, partnerId]);
    } else {
      const { generatePartnerCode } = require('../../utils/helpers/partnerCode');
      const { rows: [{ nextval }] } = await client.query(`SELECT nextval('partner_code_seq')`);
      const partnerCode = generatePartnerCode(parseInt(nextval));

      const { rows: [newProf] } = await client.query(`
        INSERT INTO partner_profiles (
          user_id, partner_code, first_name, last_name, company_name, company_type,
          current_address, pincode, business_location, gst_number, pan_number, partner_type, kyc_status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'TEAM_MEMBER', 'draft')
        RETURNING id
      `, [userId, partnerCode, first_name, last_name, company_name, company_type, current_address, pincode, business_location, gst_number || null, cleanPan || null]);
      partnerId = newProf.id;
    }

    // 4. Save bank details if provided
    if (account_number && bank_name && ifsc_code) {
      const { encrypt } = require('../../utils/helpers/crypto');
      const encryptedAccountNumber = encrypt(account_number);
      
      const { rows: [existingBank] } = await client.query(
        `SELECT id FROM partner_bank_details WHERE partner_id = $1 LIMIT 1`,
        [partnerId]
      );

      if (existingBank) {
        await client.query(`
          UPDATE partner_bank_details SET
            bank_name = $1,
            account_number = $2,
            ifsc_code = $3,
            account_holder_name = $4,
            is_verified = false,
            verification_status = 'UNVERIFIED',
            updated_at = NOW()
          WHERE id = $5
        `, [bank_name, encryptedAccountNumber, ifsc_code.toUpperCase(), account_holder_name || `${first_name} ${last_name}`, existingBank.id]);
      } else {
        await client.query(`
          INSERT INTO partner_bank_details (partner_id, bank_name, account_number, ifsc_code, account_holder_name)
          VALUES ($1, $2, $3, $4, $5)
        `, [partnerId, bank_name, encryptedAccountNumber, ifsc_code.toUpperCase(), account_holder_name || `${first_name} ${last_name}`]);
      }
    }

    // 5. Create wallet if missing
    const { rows: [existingWallet] } = await client.query(
      `SELECT id FROM partner_wallets WHERE partner_id = $1 LIMIT 1`,
      [partnerId]
    );
    if (!existingWallet) {
      await client.query(
        `INSERT INTO partner_wallets (partner_id) VALUES ($1)`,
        [partnerId]
      );
    }

    await client.query('COMMIT');

    return success(res, {
      partner_id: partnerId,
      kyc_status: 'draft',
      message: 'Team member onboarding and profile completed successfully'
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

module.exports = {
  getProfile,
  updateProfile,
  uploadKYCDocuments,
  getDashboardStats,
  listPartners,
  approvePartner,
  getSelfProfile,
  uploadSelfKYC,
  approvePartnerKYC,
  addTeamMember,
  getTeamMembers,
  removeTeamMember,
  getDeletedTeamMembers,
  reactivateTeamMember,
  listPartnerCustomers,
  createPartnerCustomer,
  getTrainingModules,
  completeTrainingModule,
  invitePartnerClick,
  getTeamTree,
  getTeamDashboard,
  getTeamEarnings,
  getReferralInfo,
  changeParentPartner,
  deactivateTeam,
  getWholeNetwork,
  uploadPan,
  uploadCheque,
  uploadVideo,
  verifyKycAadhaar,
  submitKyc,
  getKycStatus,
  getKycDetails,
  updatePartnerKYCStatus: approvePartnerKYC,
  validatePan,
  validateAadhaar,
  validateGst,
  uploadProfilePhoto,
  uploadCompanyLogo,
  updateReferralMessage,
  getInvitationHistory,
  createInvitation,
  resendInvitation,
  getReferralCampaigns,
  createReferralCampaign,
  completeTeamOnboarding
};
