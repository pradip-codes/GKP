const service = require('./whatsapp.service');
const templateService = require('./whatsapp.template.service');
const { query } = require('../../config/database');
const { success, error } = require('../../utils/response/response');
const logger = require('../../config/logger');
const insurance = require('../crm/insurance.service');
const share = require('./whatsapp.share.service');
const admin = require('./whatsapp.admin.service');
const recipients = require('./whatsapp.recipients.service');
const compliance = require('./whatsapp.compliance.service');
const { validateDataScope, applicationScopeUserId, applicationScopeSQL } = require('./whatsapp.permission.service');

async function getDashboard(req, res, next) {
  try {
    const metrics = await service.getDashboardMetrics();
    return success(res, metrics, 'WhatsApp dashboard metrics retrieved');
  } catch (err) {
    next(err);
  }
}

async function getMessages(req, res, next) {
  try {
    const user = req.user;
    const { search, status, category, page, limit, period, documents } = req.query;
    const data = await service.getWhatsAppMessages(user, { search, status, category, page, limit, period, documents: documents === 'true' });
    return success(res, data, 'WhatsApp messages retrieved');
  } catch (err) {
    next(err);
  }
}

async function getMessageById(req, res, next) {
  try {
    const { id } = req.params;
    const { rows: [msg] } = await query(`
      SELECT 
        m.*,
        u.full_name AS sender_name,
        u.email AS sender_email,
        u.role AS sender_role,
        a.app_number AS application_number,
        (
          SELECT json_agg(json_build_object(
            'id', e.id,
            'event_type', e.event_type,
            'event_time', e.event_time,
            'created_at', e.created_at
          ) ORDER BY e.event_time ASC)
          FROM whatsapp_delivery_events e
          WHERE e.message_id = m.id
        ) AS delivery_events
      FROM whatsapp_messages m
      LEFT JOIN users u ON u.id = m.sender_user_id
      LEFT JOIN applications a ON a.id = m.application_id
      WHERE m.id = $1 AND ($2::boolean OR m.sender_user_id = $3);
    `, [id, service.canSeeAllMessages(req.user), req.user.id]);

    if (!msg) {
      return error(res, 'WhatsApp message not found', 404);
    }
    return success(res, msg, 'Message details retrieved');
  } catch (err) {
    next(err);
  }
}

async function sendTemplate(req, res, next) {
  try {
    const sender = req.user;
    const {
      template_name,
      recipient_mobile,
      recipient_name,
      recipient_type,
      variables,
      application_id,
      lead_id,
      customer_id,
      partner_id,
      employee_id,
      document_id,
      document_name,
      document_url,
      document_key
    } = req.body;

    if (!template_name || !recipient_mobile) {
      return error(res, 'Template name and recipient mobile are required', 400);
    }

    const message = await service.sendTemplateMessage(sender, {
      templateName: template_name,
      recipientMobile: recipient_mobile,
      recipientName: recipient_name,
      recipientType: recipient_type || 'CUSTOMER',
      variables: variables || {},
      applicationId: application_id,
      leadId: lead_id,
      customerId: customer_id,
      partnerId: partner_id,
      employeeId: employee_id,
      documentId: document_id,
      documentName: document_name,
      documentUrl: document_url,
      documentKey: document_key
    });

    return success(res, message, message.status === 'FAILED' ? 'WhatsApp did not accept the message' : 'WhatsApp message sent successfully', 201);
  } catch (err) {
    next(err);
  }
}

async function sendDocument(req, res, next) {
  try {
    const sender = req.user;
    const {
      recipient_mobile,
      recipient_name,
      recipient_type,
      document_url,
      document_name,
      caption,
      application_id,
      lead_id,
      customer_id
    } = req.body;

    if (!recipient_mobile || !document_url || !document_name) {
      return error(res, 'Recipient mobile, document URL, and document name are required', 400);
    }

    const message = await service.sendDocumentMessage(sender, {
      recipientMobile: recipient_mobile,
      recipientName: recipient_name,
      recipientType: recipient_type || 'CUSTOMER',
      documentUrl: document_url,
      documentName: document_name,
      caption: caption || '',
      applicationId: application_id,
      leadId: lead_id,
      customerId: customer_id
    });

    return success(res, message, 'WhatsApp document sent successfully', 201);
  } catch (err) {
    next(err);
  }
}

async function getTemplates(req, res, next) {
  try {
    const templates = await templateService.listTemplatesForUser(req.user);
    return success(res, templates, 'Templates retrieved');
  } catch (err) {
    next(err);
  }
}

async function createTemplate(req, res, next) {
  try {
    const role = (req.user?.role || '').toUpperCase();
    if (role !== 'SUPER_ADMIN') {
      return error(res, 'Access denied: Only Super Admin can create templates', 403);
    }

    const {
      template_name,
      template_category,
      language = 'en',
      header_type = 'NONE',
      header_content,
      body,
      footer,
      variables = [],
      sample_values = {},
      allowed_roles = ['SUPER_ADMIN', 'ADMIN', 'EMPLOYEE', 'PARTNER', 'TEAM_MEMBER'],
      allowed_designations = []
    } = req.body;

    if (!template_name || !template_category || !body) {
      return error(res, 'Template name, category, and body text are required', 400);
    }

    const cleanName = template_name.toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (!/^[a-z0-9_]{1,100}$/.test(cleanName)) {
      return error(res, 'Template names can use only letters, numbers and underscores', 400);
    }

    const sql = `
      INSERT INTO whatsapp_templates (
        template_name, template_category, language, header_type, header_content,
        body, footer, variables, sample_values, allowed_roles, allowed_designations,
        status, created_by, approved_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'APPROVED', $12, NOW())
      ON CONFLICT (template_name) DO NOTHING
      RETURNING *;
    `;

    const { rows: [created] } = await query(sql, [
      cleanName,
      template_category,
      language,
      header_type,
      header_content || null,
      body,
      footer || 'GharKaPaisa',
      JSON.stringify(variables),
      JSON.stringify(sample_values),
      JSON.stringify(allowed_roles),
      JSON.stringify(allowed_designations),
      req.user.id
    ]);

    if (!created) {
      return error(res, `A template named "${cleanName}" already exists`, 409);
    }
    return success(res, created, 'Template created successfully', 201);
  } catch (err) {
    next(err);
  }
}

async function updateTemplateStatus(req, res, next) {
  try {
    const role = (req.user?.role || '').toUpperCase();
    if (role !== 'SUPER_ADMIN') {
      return error(res, 'Access denied', 403);
    }
    const { id } = req.params;
    const { status } = req.body;
    if (!['APPROVED', 'DISABLED'].includes(status)) {
      return error(res, 'Status must be APPROVED or DISABLED', 400);
    }
    const { rows: [updated] } = await query(`
      UPDATE whatsapp_templates
      SET status = $2, updated_at = NOW()
      WHERE id = $1
      RETURNING *;
    `, [id, status]);
    if (!updated) {
      return error(res, 'Template not found', 404);
    }
    return success(res, updated, 'Template status updated');
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /templates/:id/meta - link a template to the one approved in Meta WhatsApp Manager.
 * Until a template is linked it is sent as plain text, which only reaches recipients who
 * messaged us within the last 24 hours.
 */
async function linkMetaTemplate(req, res, next) {
  try {
    const name = String(req.body.meta_template_name || '').trim();
    const language = String(req.body.language || 'en').trim();
    const headerType = req.body.header_type === 'DOCUMENT' ? 'DOCUMENT' : 'TEXT';
    if (name && !/^[a-z0-9_]{1,100}$/.test(name)) {
      return error(res, 'Meta template names use only lowercase letters, numbers and underscores', 400);
    }
    if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) {
      return error(res, 'Language must be a Meta language code such as en, en_US or hi', 400);
    }
    const { rows: [updated] } = await query(`
      UPDATE whatsapp_templates
      SET meta_template_name = $2, language = $3, header_type = $4, updated_at = NOW()
      WHERE id = $1
      RETURNING *;
    `, [req.params.id, name || null, language, headerType]);
    if (!updated) {
      return error(res, 'Template not found', 404);
    }
    return success(res, updated, name ? 'Template linked to Meta' : 'Template unlinked from Meta');
  } catch (err) {
    next(err);
  }
}

async function getSettings(req, res, next) {
  try {
    const role = (req.user?.role || '').toUpperCase();
    if (role !== 'SUPER_ADMIN') {
      return error(res, 'Access denied', 403);
    }
    const config = await service.getWhatsAppConfig();
    // Never expose raw secrets to the client — return presence + last4 only
    const masked = {
      ...config,
      apiToken: undefined,
      appSecret: undefined,
      has_access_token: Boolean(config.apiToken),
      access_token_last4: config.apiToken ? String(config.apiToken).slice(-4) : null,
      has_app_secret: Boolean(config.appSecret),
      app_secret_last4: config.appSecret ? String(config.appSecret).slice(-4) : null,
      has_msg91_key: Boolean(process.env.MSG91_AUTH_KEY),
      has_msg91_webhook_secret: Boolean(process.env.MSG91_WEBHOOK_SECRET),
    };
    return success(res, masked, 'WhatsApp settings retrieved');
  } catch (err) {
    next(err);
  }
}

async function updateSettings(req, res, next) {
  try {
    const role = (req.user?.role || '').toUpperCase();
    if (role !== 'SUPER_ADMIN') {
      return error(res, 'Access denied: Only Super Admin can modify WhatsApp settings', 403);
    }

    const {
      business_name,
      phone_number,
      phone_number_id,
      waba_id,
      meta_app_id,
      webhook_verify_token,
      test_mode,
      access_token,
      app_secret,
      api_version
    } = req.body;

    const { rows: [updated] } = await query(`
      UPDATE whatsapp_settings
      SET 
        business_name = COALESCE($1, business_name),
        phone_number = COALESCE($2, phone_number),
        phone_number_id = COALESCE($3, phone_number_id),
        waba_id = COALESCE($4, waba_id),
        meta_app_id = COALESCE($5, meta_app_id),
        webhook_verify_token = COALESCE($6, webhook_verify_token),
        test_mode = COALESCE($7::boolean, test_mode),
        access_token = COALESCE(NULLIF($9, ''), access_token),
        app_secret = COALESCE(NULLIF($10, ''), app_secret),
        api_version = COALESCE(NULLIF($11, ''), api_version),
        updated_by = $8,
        updated_at = NOW()
      WHERE id = (SELECT id FROM whatsapp_settings LIMIT 1)
      RETURNING *;
    `, [
      business_name,
      phone_number,
      phone_number_id,
      waba_id,
      meta_app_id,
      webhook_verify_token,
      typeof test_mode === 'boolean' ? test_mode : null,
      req.user.id,
      access_token,
      app_secret,
      api_version
    ]);

    if (!updated) {
      return error(res, 'WhatsApp settings are not set up yet. Run the WhatsApp migration first.', 500);
    }
    // Strip secrets from the response
    delete updated.access_token;
    delete updated.app_secret;

    return success(res, updated, 'WhatsApp settings updated successfully');
  } catch (err) {
    next(err);
  }
}

const isAdmin = (user) => ['ADMIN', 'SUPER_ADMIN'].includes(String(user?.role || '').toUpperCase());
const broadcastOptions = (input) => ({
  reportType: input.report_type || 'APPROVED_CARDS',
  period: input.period || 'THIS_MONTH',
  startDate: input.start_date,
  endDate: input.end_date,
  designation: input.designation || 'ALL'
});

/** GET /designation-report - figures, recipients and message text of a staff broadcast. */
async function getDesignationReport(req, res, next) {
  try {
    if (!isAdmin(req.user)) return error(res, 'Access denied', 403);
    return success(res, await admin.getBroadcastReport(broadcastOptions(req.query)), 'Designation report metrics retrieved');
  } catch (err) {
    next(err);
  }
}

/** POST /send-designation-report - sends the report as a PDF to the staff listed by the call above. */
async function sendDesignationReport(req, res, next) {
  try {
    if (!isAdmin(req.user)) return error(res, 'Access denied', 403);
    const result = await admin.sendBroadcastReport(req.user, broadcastOptions(req.body));
    return success(res, result, result.simulated
      ? 'Test mode: nothing was sent, the messages were only logged.'
      : `WhatsApp accepted the report for ${result.successCount} of ${result.totalRecipients} staff.`);
  } catch (err) {
    next(err);
  }
}

async function searchApplications(req, res, next) {
  try {
    const term = (req.query.q || req.query.search || '').trim();
    const limit = parseInt(req.query.limit || 15);

    const sql = `
      SELECT 
        a.id,
        a.app_number,
        a.status,
        to_jsonb(a)->>'kyc_stage' as kyc_stage,
        COALESCE(to_jsonb(a)->>'bank_app_number', to_jsonb(a)->>'bank_application_number', '') as bank_app_number,
        COALESCE(NULLIF(to_jsonb(a)->>'customer_name', ''), c.full_name, '') as customer_name,
        COALESCE(NULLIF(to_jsonb(a)->>'customer_mobile', ''), c.mobile, '') as customer_mobile,
        c.pan_number,
        a.submitted_by, a.partner_id, a.employee_id, p.category::text as category,
        p.name as product_name,
        b.name as bank_name
      FROM applications a
      LEFT JOIN products p ON p.id = a.product_id
      LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
      LEFT JOIN customers c ON c.id = a.customer_id
      WHERE ${applicationScopeSQL('$3')} AND ($1 = '' OR (
        a.app_number ILIKE '%' || $1 || '%' OR
        (to_jsonb(a)->>'customer_name') ILIKE '%' || $1 || '%' OR
        (to_jsonb(a)->>'customer_mobile') ILIKE '%' || $1 || '%' OR
        c.full_name ILIKE '%' || $1 || '%' OR
        c.mobile ILIKE '%' || $1 || '%' OR
        c.pan_number ILIKE '%' || $1 || '%' OR
        (to_jsonb(a)->>'bank_app_number') ILIKE '%' || $1 || '%' OR
        a.id::text ILIKE '%' || $1 || '%'
      ))
      ORDER BY a.created_at DESC
      LIMIT $2;
    `;

    const { rows } = await query(sql, [term, limit, applicationScopeUserId(req.user)]);

    const visible = await insurance.filterInsuranceApplications(query, req.user, rows);
    const formatted = visible.map(app => {
      let mob = (app.customer_mobile || '').replace(/\D/g, '');
      let mobileMasked = mob ? (mob.length >= 10 ? `+91 ${mob.slice(0, 4)}******` : `+91 ${mob}`) : 'N/A';
      
      let panMasked = '';
      if (app.pan_number && String(app.pan_number).trim().length >= 5) {
        panMasked = String(app.pan_number).trim().toUpperCase().slice(0, 4) + '******';
      }

      return {
        id: app.id,
        app_number: app.app_number || app.id,
        customer_name: app.customer_name,
        customer_mobile: app.customer_mobile,
        customer_mobile_masked: mobileMasked,
        pan_masked: panMasked,
        bank_name: app.bank_name || '',
        product_name: app.product_name || '',
        status: app.status,
        kyc_stage: app.kyc_stage,
        bank_app_number: app.bank_app_number
      };
    });

    return success(res, formatted, 'Applications search matches retrieved');
  } catch (err) {
    next(err);
  }
}

async function searchStaff(req, res, next) {
  try {
    const term = (req.query.q || req.query.search || '').trim();
    const limit = parseInt(req.query.limit || 20);

    const sql = `
      SELECT 
        u.id,
        COALESCE(u.employee_id, e.employee_id, 'USR-' || UPPER(SUBSTRING(u.id::text FROM 1 FOR 6))) as staff_code,
        COALESCE(u.full_name, e.full_name, 'User') as full_name,
        COALESCE(u.designation, e.designation, u.role::text, 'Staff Member') as designation,
        COALESCE(u.role::text, 'EMPLOYEE') as role,
        COALESCE(u.department, e.department, 'Operations') as department,
        COALESCE(to_jsonb(e)->>'work_location', to_jsonb(e)->>'branch_location', 'Head Office') as branch,
        COALESCE(u.mobile, to_jsonb(e)->>'mobile_number', to_jsonb(e)->>'mobile', '') as mobile,
        COALESCE(u.email, to_jsonb(e)->>'email_id', to_jsonb(e)->>'email', '') as email
      FROM users u
      LEFT JOIN employees e ON e.user_id = u.id OR (u.employee_id IS NOT NULL AND e.employee_id = u.employee_id)
      WHERE (UPPER(COALESCE(u.status::text, 'ACTIVE')) IN ('ACTIVE', 'ENABLED', 'TRUE', 'PENDING') OR u.status IS NULL)
        AND ($1 = '' OR (
          u.full_name ILIKE '%' || $1 || '%' OR
          e.full_name ILIKE '%' || $1 || '%' OR
          u.employee_id ILIKE '%' || $1 || '%' OR
          e.employee_id ILIKE '%' || $1 || '%' OR
          u.designation ILIKE '%' || $1 || '%' OR
          u.role::text ILIKE '%' || $1 || '%' OR
          COALESCE(u.mobile, to_jsonb(e)->>'mobile_number') ILIKE '%' || $1 || '%' OR
          COALESCE(u.email, to_jsonb(e)->>'email_id') ILIKE '%' || $1 || '%'
        ))
      ORDER BY u.full_name ASC
      LIMIT $2;
    `;

    const { rows } = await query(sql, [term, limit]);

    const formatted = rows.map(s => {
      let mob = (s.mobile || '').replace(/\D/g, '');
      let mobileMasked = mob ? (mob.length >= 10 ? `+91 ${mob.slice(0, 2)}******${mob.slice(-2)}` : `+91 ${mob}`) : 'N/A';
      return {
        id: s.id,
        full_name: s.full_name,
        staff_code: s.staff_code,
        designation: `${s.designation} (${s.role})`,
        role: s.role,
        mobile: s.mobile,
        mobile_masked: mobileMasked,
        email: s.email,
        branch: s.branch,
        department: s.department
      };
    });

    return success(res, formatted, 'Staff and user search matches retrieved');
  } catch (err) {
    next(err);
  }
}

async function searchProducts(req, res, next) {
  try {
    const term = (req.query.q || req.query.search || '').trim();
    const limit = parseInt(req.query.limit || 50);

    const sql = `
      SELECT 
        p.id,
        p.name as product_name,
        p.category,
        p.apply_url,
        COALESCE(p.commission_amount, p.commission_value, 0) as commission_amount,
        p.description,
        b.name as bank_name,
        b.logo_url as bank_logo
      FROM products p
      LEFT JOIN banks b ON b.id = p.bank_id
      WHERE (p.is_active = true OR p.is_active IS NULL)
        AND ($1 = '' OR (
          p.name ILIKE '%' || $1 || '%' OR
          b.name ILIKE '%' || $1 || '%' OR
          p.category::text ILIKE '%' || $1 || '%'
        ))
      ORDER BY p.name ASC
      LIMIT $2;
    `;

    const { rows } = await query(sql, [term, limit]);
    return success(res, rows, 'Products search results retrieved');
  } catch (err) {
    next(err);
  }
}

async function findApplication(user, applicationId) {
  const sql = `
    SELECT 
      a.id,
      a.app_number,
      a.status::text as status,
      to_jsonb(a)->>'kyc_stage' as kyc_stage,
      COALESCE(to_jsonb(a)->>'bank_app_number', to_jsonb(a)->>'bank_application_number', '') as bank_app_number,
      a.created_at,
      a.rejection_reason, a.approved_amount,
      COALESCE(NULLIF(to_jsonb(a)->>'customer_name', ''), c.full_name, '') as customer_name,
      COALESCE(NULLIF(to_jsonb(a)->>'customer_mobile', ''), c.mobile, '') as customer_mobile,
      c.id as customer_id,
      c.email as customer_email,
      c.pan_number,
      a.submitted_by, a.partner_id, a.employee_id, p.category::text as category,
      p.id as product_id,
      p.name as product_name,
      b.id as bank_id,
      b.name as bank_name
    FROM applications a
    LEFT JOIN products p ON p.id = a.product_id
    LEFT JOIN banks b ON b.id = COALESCE(a.bank_id, p.bank_id)
    LEFT JOIN customers c ON c.id = a.customer_id
    WHERE (a.id::text = $1 OR a.app_number = $1) AND ${applicationScopeSQL('$2')}
    LIMIT 1;
  `;

  const { rows } = await query(sql, [String(applicationId), applicationScopeUserId(user)]);
  const [application] = await insurance.filterInsuranceApplications(query, user, rows);
  return application || null;
}

async function getApplicationRecipientContext(req, res, next) {
  try {
    const app = await findApplication(req.user, req.params.applicationId);
    if (!app) {
      return error(res, 'Application record not found', 404);
    }

    let mob = (app.customer_mobile || '').replace(/\D/g, '');
    let mobileMasked = mob ? (mob.length >= 10 ? `+91 ${mob.slice(0, 4)}******` : `+91 ${mob}`) : 'N/A';

    let panMasked = '';
    if (app.pan_number && String(app.pan_number).trim().length >= 5) {
      panMasked = String(app.pan_number).trim().toUpperCase().slice(0, 4) + '******';
    }

    const responsePayload = {
      type: 'CUSTOMER',
      application: {
        id: app.id,
        application_number: app.app_number || app.id,
        bank_application_number: app.bank_app_number,
        status: app.status,
        kyc_stage: app.kyc_stage,
        created_at: app.created_at
      },
      customer: {
        id: app.customer_id,
        name: app.customer_name,
        mobile: app.customer_mobile,
        mobile_masked: mobileMasked,
        pan_masked: panMasked,
        email: app.customer_email
      },
      bank: {
        id: app.bank_id,
        name: app.bank_name || ''
      },
      product: {
        id: app.product_id,
        name: app.product_name || ''
      },
      template_variables: {
        customer_name: app.customer_name,
        pan_masked: panMasked,
        application_id: app.app_number || app.id,
        bank_name: app.bank_name || '',
        product_name: app.product_name || '',
        status: String(app.status || '').replace(/_/g, ' '),
        rejection_reason: app.rejection_reason || '',
        approved_amount: app.approved_amount ? Number(app.approved_amount).toLocaleString('en-IN') : '',
        bank_application_number: app.bank_app_number
      }
    };

    return success(res, responsePayload, 'Application context retrieved');
  } catch (err) {
    next(err);
  }
}

async function getStaffRecipientContext(req, res, next) {
  try {
    const { staffId } = req.params;

    const sql = `
      SELECT 
        u.id,
        COALESCE(u.employee_id, e.employee_id, 'USR-' || UPPER(SUBSTRING(u.id::text FROM 1 FOR 6))) as staff_code,
        COALESCE(u.full_name, e.full_name, 'User') as full_name,
        COALESCE(u.designation, e.designation, u.role::text, 'Staff Member') as designation,
        COALESCE(u.role::text, 'EMPLOYEE') as role,
        COALESCE(u.department, e.department, 'Operations') as department,
        COALESCE(to_jsonb(e)->>'work_location', to_jsonb(e)->>'branch_location', 'Head Office') as branch,
        COALESCE(u.mobile, to_jsonb(e)->>'mobile_number', to_jsonb(e)->>'mobile', '') as mobile,
        COALESCE(u.email, to_jsonb(e)->>'email_id', to_jsonb(e)->>'email', '') as email
      FROM users u
      LEFT JOIN employees e ON e.user_id = u.id OR (u.employee_id IS NOT NULL AND e.employee_id = u.employee_id)
      WHERE u.id::text = $1 OR u.employee_id = $1 OR e.employee_id = $1 OR u.full_name ILIKE $1
      LIMIT 1;
    `;

    const { rows } = await query(sql, [staffId]);
    if (rows.length === 0) {
      return error(res, 'Staff/User member record not found', 404);
    }

    const stf = rows[0];
    let mob = (stf.mobile || '').replace(/\D/g, '');
    let mobileMasked = mob ? (mob.length >= 10 ? `+91 ${mob.slice(0, 2)}******${mob.slice(-2)}` : `+91 ${mob}`) : 'N/A';

    const responsePayload = {
      type: 'STAFF',
      staff: {
        id: stf.id,
        name: stf.full_name,
        staff_code: stf.staff_code,
        role: stf.role,
        designation: `${stf.designation} (${stf.role})`,
        mobile: stf.mobile,
        mobile_masked: mobileMasked,
        email: stf.email,
        branch: stf.branch,
        department: stf.department
      },
      template_variables: {
        customer_name: stf.full_name,
        staff_name: stf.full_name,
        staff_code: stf.staff_code,
        designation: stf.designation,
        department: stf.department,
        branch: stf.branch
      }
    };

    return success(res, responsePayload, 'Staff context retrieved');
  } catch (err) {
    next(err);
  }
}

async function getProductContext(req, res, next) {
  try {
    const product = await share.findProduct(req.params.productId);
    if (!product) {
      return error(res, 'Product record not found', 404);
    }
    const info = share.describeProduct(product);
    return success(res, {
      id: product.id,
      product_name: product.name,
      bank_id: product.bank_id,
      bank_name: product.bank_name || '',
      category: product.category,
      ...info,
      template_variables: {
        product_name: product.name,
        bank_name: product.bank_name || '',
        interest_rate: info.interest_rate,
        processing_fee: info.processing_fee,
        eligibility: info.eligibility,
        documents_required: info.documents_required,
        product_link: info.apply_url,
        application_link: info.apply_url
      }
    }, 'Product context retrieved');
  } catch (err) {
    next(err);
  }
}

async function getAvailableStaffReports(req, res, next) {
  try {
    const staff = await share.getReportStaff(req.user, req.params.staffId);
    return success(res, { staff, reports: share.listReports() }, 'Available staff reports retrieved');
  } catch (err) {
    next(err);
  }
}

async function generateStaffReport(req, res, next) {
  try {
    const { staff_id, report_type, period, start_date, end_date, format } = req.body;
    if (!staff_id || !report_type) {
      return error(res, 'Staff ID and report type are required', 400);
    }
    const report = await share.generateStaffReport(req.user, {
      staffId: staff_id,
      reportType: report_type,
      period,
      startDate: start_date,
      endDate: end_date,
      format
    });
    return success(res, report, 'Staff report generated successfully');
  } catch (err) {
    next(err);
  }
}

async function generateProductInfoDoc(req, res, next) {
  try {
    const { product_id, fields } = req.body;
    if (!product_id) {
      return error(res, 'Product ID is required', 400);
    }
    const file = await share.generateProductDocument(req.user, { productId: product_id, fields });
    return success(res, file, 'Product information document generated');
  } catch (err) {
    next(err);
  }
}

async function generateApplicationInfoDoc(req, res, next) {
  try {
    const { application_id } = req.body;
    if (!application_id) {
      return error(res, 'Application ID is required', 400);
    }
    const application = await findApplication(req.user, application_id);
    if (!application) {
      return error(res, 'Application record not found', 404);
    }
    if (!await validateDataScope(req.user, { applicationId: application.id })) {
      return error(res, 'Access denied: this application is not in your scope', 403);
    }
    const file = await share.generateApplicationDocument(req.user, application);
    return success(res, file, 'Application summary generated');
  } catch (err) {
    next(err);
  }
}

async function uploadAttachment(req, res, next) {
  try {
    if (!req.file) {
      return error(res, 'Choose a file to upload', 400);
    }
    const file = await share.storeShareFile(req.user, req.file.buffer, req.file.originalname);
    return success(res, file, 'Document uploaded', 201);
  } catch (err) {
    next(err);
  }
}

/** Sender details shown in the send form. Contains no credentials. */
async function getSenderInfo(req, res, next) {
  try {
    const config = await service.getWhatsAppConfig();
    return success(res, {
      business_name: config.businessName,
      phone_number: config.phoneNumber,
      is_live: config.isLive
    }, 'Sender details retrieved');
  } catch (err) {
    next(err);
  }
}

/** The sender actually in use, after .env overrides. */
async function getSenderConfigs(req, res, next) {
  try {
    const config = await service.getWhatsAppConfig();
    return success(res, [{
      id: 'active',
      business_name: config.businessName,
      phone_number: config.phoneNumber,
      phone_number_id: config.phoneNumberId,
      waba_id: config.wabaId,
      meta_app_id: config.appId,
      status: config.isLive ? 'LIVE' : 'TEST'
    }], 'Sender configs retrieved');
  } catch (err) {
    next(err);
  }
}

const handle = (work, message) => async (req, res, next) => {
  try {
    return success(res, await work(req), message);
  } catch (err) {
    next(err);
  }
};
const searchTemplateRecipients = handle(req => recipients.findTemplateRecipients(req.user, {
  templateName: req.query.template_name, search: req.query.q, limit: req.query.limit
}), 'Suggestions retrieved');
const getMessagePolicies = handle(() => compliance.listPolicies(), 'Message policies retrieved');
const updateMessagePolicy = handle(req => compliance.updatePolicy(req.body), 'Message policy updated');
const getConsents = handle(req => compliance.listConsents(req.query.search), 'Marketing consents retrieved');
const saveConsent = handle(req => compliance.saveConsent({
  mobile: req.body.mobile, marketing: req.body.marketing_opt_in, utility: req.body.utility_opt_in, source: 'ADMIN_PANEL'
}), 'Consent saved');
const checkConnection = handle(() => admin.checkConnection(), 'Connected');
const syncMetaTemplates = handle(() => admin.syncTemplates(), 'Templates synced with Meta');
const getMetaSetup = handle(() => admin.getSetupStatus(), 'WhatsApp setup checked');
const runMetaSetup = handle(() => admin.setupAccount(), 'WhatsApp setup finished');
const submitMetaTemplate = handle(req => admin.submitTemplate(req.params.id, req.body.category, {
  withDocument: typeof req.body.with_document === 'boolean' ? req.body.with_document : undefined
}), 'Template sent to Meta for approval');

module.exports = {
  searchTemplateRecipients,
  getDashboard,
  getMessages,
  getMessageById,
  sendTemplate,
  sendDocument,
  getTemplates,
  createTemplate,
  updateTemplateStatus,
  linkMetaTemplate,
  getSettings,
  updateSettings,
  getDesignationReport,
  sendDesignationReport,
  searchApplications,
  searchStaff,
  searchProducts,
  getApplicationRecipientContext,
  getStaffRecipientContext,
  getProductContext,
  getAvailableStaffReports,
  generateStaffReport,
  generateProductInfoDoc,
  generateApplicationInfoDoc,
  uploadAttachment,
  getSenderInfo,
  getSenderConfigs,
  getMessagePolicies,
  updateMessagePolicy,
  getConsents,
  saveConsent,
  checkConnection,
  syncMetaTemplates,
  getMetaSetup,
  runMetaSetup,
  submitMetaTemplate
};


