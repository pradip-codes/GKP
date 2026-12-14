const { query } = require('../../config/database');
const { success, created, error, notFound } = require('../../utils/response/response');
const { logAction } = require('../admin/audit.service.js');

const clean = (value) => String(value ?? '').trim();

// Create public support contact query (from the Contact Us page on the website and the app)
const createPublicContactQuery = async (req, res, next) => {
  try {
    const body = req.body || {};
    // App versions already installed send name / emailOrPhone / message
    const fullName = clean(body.fullName || body.name);
    const description = clean(body.description || body.message);
    const either = clean(body.emailOrPhone);
    const email = clean(body.email) || (either.includes('@') ? either : '');
    const rawMobile = clean(body.mobile) || (either.includes('@') ? '' : either);

    if (!fullName || !description || (!rawMobile && !email)) {
      return error(res, 'Full Name, Mobile Number or Email, and Description of Issue are required', 400);
    }
    if (fullName.length > 200) return error(res, 'Full Name is too long', 400);

    // Accept +91 / 0 prefixes, spaces and dashes
    const mobile = rawMobile.replace(/[\s()-]/g, '').replace(/^(\+?91|0)(?=[6-9]\d{9}$)/, '');
    if (mobile && !/^[6-9]\d{9}$/.test(mobile)) {
      return error(res, 'Please provide a valid 10-digit mobile number', 400);
    }
    if (email && (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return error(res, 'Please provide a valid email address', 400);
    }

    const subject = (clean(body.subject) || `Support Query from ${fullName}`).slice(0, 255);

    const { rows: [ticket] } = await query(`
      INSERT INTO support_tickets (customer_name, mobile, contact_email, subject, description, category, priority, status)
      VALUES ($1, $2, $3, $4, $5, 'General Contact Query', 'medium', 'open')
      RETURNING *
    `, [fullName, mobile || null, email || null, subject, description]);

    // Dispatch email to support@gharkapaisa.in
    try {
      const { sendContactQueryEmail } = require('../../services/email/email.service');
      sendContactQueryEmail({ fullName, mobile, email, description })
        .catch(err => console.error('Failed to send contact query email:', err.message));
    } catch (e) {
      console.error('Email dispatch error:', e.message);
    }

    return created(res, ticket, 'Thank you! Your support query has been submitted.');
  } catch (err) {
    next(err);
  }
};

// Create a new support ticket (partners, and staff without a partner profile)
const createTicket = async (req, res, next) => {
  try {
    const subject = clean(req.body.subject).slice(0, 255);
    const description = clean(req.body.description);
    const category = clean(req.body.category) || 'Other'; // the app does not ask for a category
    const priority = clean(req.body.priority).toLowerCase() || 'medium';
    if (!subject || !description) {
      return error(res, 'Subject and description are required', 400);
    }

    // Resolve partner ID
    let partnerId = req.partner?.id || req.user?.PartnerId || req.user?.partner_id;
    if (!partnerId && req.user) {
      const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
      if (p) partnerId = p.id;
    }

    // Staff have no partner profile, so the ticket carries their own contact details
    let contact = {};
    if (!partnerId) {
      const { rows: [u] } = await query(`SELECT full_name, email, mobile FROM users WHERE id = $1`, [req.user.id]);
      contact = u || {};
    }

    const { rows: [ticket] } = await query(`
      INSERT INTO support_tickets (partner_id, customer_name, mobile, contact_email, subject, description, category, priority, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open') RETURNING *
    `, [partnerId || null, contact.full_name || null, contact.mobile || null, contact.email || null, subject, description, category, priority]);

    await logAction(req, 'CREATE_SUPPORT_TICKET', ticket.id, { subject });

    return created(res, ticket, 'Support ticket created successfully');
  } catch (err) {
    next(err);
  }
};

// List support tickets (Partner gets own, Admin gets all)
const listTickets = async (req, res, next) => {
  try {
    const role = (req.user?.role || '').toUpperCase();
    let ticketsQuery;
    const values = [];

    if (role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'EMPLOYEE') {
      ticketsQuery = `
        SELECT t.*,
               COALESCE(NULLIF(to_jsonb(t)->>'customer_name', ''), pp.first_name, 'Contact Lead') as first_name,
               COALESCE(pp.last_name, '') as last_name,
               COALESCE(pp.partner_code, 'PUBLIC') as partner_code,
               COALESCE(NULLIF(to_jsonb(t)->>'contact_email', ''), u.email) as partner_email,
               COALESCE(NULLIF(to_jsonb(t)->>'mobile', ''), u.mobile) as mobile
        FROM support_tickets t
        LEFT JOIN partner_profiles pp ON pp.id = t.partner_id
        LEFT JOIN users u ON u.id = pp.user_id
        ORDER BY t.created_at DESC
      `;
    } else {
      let partnerId = req.partner?.id || req.user?.PartnerId || req.user?.partner_id;
      if (!partnerId && req.user) {
        const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
        if (p) partnerId = p.id;
      }

      if (!partnerId) return success(res, []);

      ticketsQuery = `
        SELECT t.*, pp.partner_code, pp.first_name, pp.last_name
        FROM support_tickets t
        JOIN partner_profiles pp ON pp.id = t.partner_id
        WHERE t.partner_id = $1
        ORDER BY t.created_at DESC
      `;
      values.push(partnerId);
    }

    const { rows } = await query(ticketsQuery, values);
    return success(res, rows);
  } catch (err) {
    next(err);
  }
};

// Get single support ticket detail
const getTicketDetail = async (req, res, next) => {
  try {
    const { id } = req.params;
    const role = (req.user?.role || '').toUpperCase();

    const { rows: [ticket] } = await query(`
      SELECT t.*,
             COALESCE(NULLIF(to_jsonb(t)->>'customer_name', ''), pp.first_name, 'Contact Lead') as first_name,
             COALESCE(pp.last_name, '') as last_name,
             COALESCE(pp.partner_code, 'PUBLIC') as partner_code,
             COALESCE(NULLIF(to_jsonb(t)->>'contact_email', ''), u.email) as partner_email,
             COALESCE(NULLIF(to_jsonb(t)->>'mobile', ''), u.mobile) as mobile
      FROM support_tickets t
      LEFT JOIN partner_profiles pp ON pp.id = t.partner_id
      LEFT JOIN users u ON u.id = pp.user_id
      WHERE t.id = $1
    `, [id]);

    if (!ticket) return notFound(res, 'Support ticket not found');

    // Partner access validation
    if (role !== 'ADMIN' && role !== 'SUPER_ADMIN' && role !== 'EMPLOYEE') {
      let partnerId = req.partner?.id || req.user?.PartnerId || req.user?.partner_id;
      if (!partnerId && req.user) {
        const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
        if (p) partnerId = p.id;
      }
      if (ticket.partner_id !== partnerId) {
        return error(res, 'Access denied', 403);
      }
    }

    return success(res, ticket);
  } catch (err) {
    next(err);
  }
};

// Add reply to support ticket
const addReply = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { message } = req.body;
    if (!message || !message.trim()) {
      return error(res, 'Reply message cannot be empty', 400);
    }

    const role = (req.user?.role || '').toUpperCase();
    const senderType = (role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'EMPLOYEE') ? 'admin' : 'partner';

    const { rows: [ticket] } = await query(`SELECT * FROM support_tickets WHERE id = $1`, [id]);
    if (!ticket) return notFound(res, 'Support ticket not found');

    // Partner access validation
    if (senderType === 'partner') {
      let partnerId = req.partner?.id || req.user?.PartnerId || req.user?.partner_id;
      if (!partnerId && req.user) {
        const { rows: [p] } = await query(`SELECT id FROM partner_profiles WHERE user_id = $1`, [req.user.id]);
        if (p) partnerId = p.id;
      }
      if (ticket.partner_id !== partnerId) {
        return error(res, 'Access denied', 403);
      }
    }

    const newReply = {
      sender: senderType,
      message: message.trim(),
      sent_at: new Date().toISOString()
    };

    const updatedReplies = [...(ticket.replies || []), newReply];

    // Auto-update status to in_progress if admin replies, or open if partner replies
    let newStatus = ticket.status;
    if (senderType === 'admin') {
      newStatus = 'in_progress';
    } else if (senderType === 'partner' && ticket.status === 'resolved') {
      newStatus = 'open';
    }

    const { rows: [updatedTicket] } = await query(`
      UPDATE support_tickets
      SET replies = $1, status = $2, updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [JSON.stringify(updatedReplies), newStatus, id]);

    return success(res, updatedTicket, 'Reply added successfully');
  } catch (err) {
    next(err);
  }
};

// Update ticket status (Admin only)
const updateTicketStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!status || !['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
      return error(res, 'Valid status is required (open, in_progress, resolved, closed)', 400);
    }

    const { rows: [updated] } = await query(`
      UPDATE support_tickets
      SET status = $1, updated_at = NOW()
      WHERE id = $2 RETURNING *
    `, [status, id]);

    if (!updated) return notFound(res, 'Support ticket not found');

    await logAction(req, 'UPDATE_TICKET_STATUS', id, { status });

    return success(res, updated, `Ticket status set to ${status}`);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createPublicContactQuery,
  createTicket,
  listTickets,
  getTicketDetail,
  addReply,
  updateTicketStatus
};
