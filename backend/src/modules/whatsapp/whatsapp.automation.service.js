const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { sendTemplateMessage } = require('./whatsapp.service');

/**
 * Automatic WhatsApp messages triggered by partner panel events.
 *
 * Recipients have usually never messaged us, so these go out as Meta-approved templates
 * (see whatsapp_templates.meta_template_name). Nothing here ever throws: a WhatsApp problem
 * must not fail the lead or registration that triggered it. Call only after COMMIT.
 */

// Returns the 10-digit number, or null for blanks and placeholders such as 0000000000.
function toIndianMobile(raw) {
  const digits = String(raw || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

async function hasOptedOut(mobile) {
  const { rows } = await query(
    `SELECT 1 FROM whatsapp_consents
     WHERE RIGHT(regexp_replace(mobile, '\\D', '', 'g'), 10) = $1
       AND (utility_opt_in = FALSE OR opted_out_at IS NOT NULL)
     LIMIT 1`,
    [mobile]
  );
  return rows.length > 0;
}

async function sendAutomated(sender, { mobile, ...message }) {
  try {
    const recipientMobile = toIndianMobile(mobile);
    if (!recipientMobile) {
      logger.info(`[WhatsApp Automation] ${message.templateName} skipped: no valid mobile number`);
      return null;
    }
    if (await hasOptedOut(recipientMobile)) {
      logger.info(`[WhatsApp Automation] ${message.templateName} skipped: recipient opted out`);
      return null;
    }
    const sent = await sendTemplateMessage(sender || {}, { ...message, recipientMobile, systemTriggered: true });
    if (sent?.status === 'FAILED') {
      logger.warn(`[WhatsApp Automation] ${message.templateName} failed: ${sent.failure_reason}`);
    }
    return sent;
  } catch (err) {
    logger.warn(`[WhatsApp Automation] ${message.templateName} not sent: ${err.message}`);
    return null;
  }
}

// Customer: a partner or team member has added them as a lead.
function notifyLeadCreated(sender, { name, mobile, productName, appNumber, leadId, applicationId, customerId, partnerId }) {
  const role = String(sender?.role || '').toUpperCase();
  if (!['PARTNER', 'TEAM_MEMBER'].includes(role)) return Promise.resolve(null);
  return sendAutomated(sender, {
    templateName: 'partner_lead_created',
    mobile,
    recipientName: name,
    recipientType: 'CUSTOMER',
    variables: { customer_name: name, product_name: productName, application_id: appNumber },
    leadId,
    applicationId,
    customerId,
    partnerId
  });
}

// Invitee: a partner has invited them to join. Never put the temporary password in this message.
function notifyPartnerInvited(sender, { name, mobile, inviterName, inviteLink, partnerId }) {
  return sendAutomated(sender, {
    templateName: 'partner_invitation',
    mobile,
    recipientName: name,
    recipientType: 'PARTNER',
    variables: { customer_name: name, inviter_name: inviterName, invite_link: inviteLink },
    partnerId
  });
}

// New partner: their registration has been saved.
function notifyPartnerRegistered(sender, { name, mobile, partnerCode, partnerId }) {
  return sendAutomated(sender, {
    templateName: 'partner_registration_welcome',
    mobile,
    recipientName: name,
    recipientType: 'PARTNER',
    variables: { customer_name: name, partner_code: partnerCode },
    partnerId
  });
}

module.exports = { toIndianMobile, notifyLeadCreated, notifyPartnerInvited, notifyPartnerRegistered };
