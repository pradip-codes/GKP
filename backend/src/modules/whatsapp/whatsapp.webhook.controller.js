const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { processMetaStatusEvent } = require('./whatsapp.service');
const { handleInboundMessage } = require('./whatsapp.compliance.service');
const { readWebhook } = require('./whatsapp.msg91');
const crypto = require('crypto');

/**
 * WhatsApp Webhook Controller
 * Handles Meta Challenge Verification (GET) and Incoming Events (POST)
 */

/**
 * Meta Webhook Verification Handler (GET /api/v1/whatsapp/webhook)
 */
async function verifyWebhook(req, res) {
  try {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    let settings = null;
    try {
      const { rows } = await query(`SELECT webhook_verify_token FROM whatsapp_settings LIMIT 1`);
      settings = rows[0];
    } catch (dbErr) {
      logger.warn('[WhatsApp Webhook] whatsapp_settings query note:', dbErr.message);
    }

    const configuredToken = process.env.WHATSAPP_VERIFY_TOKEN || process.env.META_WEBHOOK_VERIFY_TOKEN || settings?.webhook_verify_token || 'gharkapaisa_meta_webhook_secret_2026';

    if (mode === 'subscribe' && token === configuredToken) {
      logger.info('[WhatsApp Webhook] Meta challenge verification successful.');
      try {
        await query(`UPDATE whatsapp_settings SET last_webhook_at = NOW()`);
      } catch (e) {}
      return res.status(200).send(challenge);
    }

    logger.warn('[WhatsApp Webhook] Verification token mismatch.');
    return res.status(403).json({ success: false, message: 'Verification failed. Invalid token.' });
  } catch (err) {
    logger.error('[WhatsApp Webhook] Verification error:', err);
    return res.status(500).send('Internal Server Error');
  }
}

/**
 * Meta Incoming Event Processor (POST /api/v1/whatsapp/webhook)
 */
async function handleWebhookEvent(req, res) {
  try {
    const body = req.body;

    // Verify webhook signature for security (env first, then panel-configured app secret)
    let webhookSecret = process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET;
    if (!webhookSecret) {
      try {
        const { rows } = await query(`SELECT app_secret FROM whatsapp_settings LIMIT 1`);
        webhookSecret = rows[0]?.app_secret || null;
      } catch (e) {}
    }
    const signature = req.headers['x-hub-signature-256'];

    if (webhookSecret && signature) {
      const crypto = require('crypto');
      const rawPayload = req.rawBody || (typeof req.body === 'string' ? req.body : JSON.stringify(req.body));
      const expectedSignature = `sha256=${crypto.createHmac('sha256', webhookSecret).update(rawPayload).digest('hex')}`;

      if (signature !== expectedSignature) {
        logger.warn('[WhatsApp Webhook] Invalid webhook signature');
        return res.status(403).json({ success: false, message: 'Invalid webhook signature' });
      }
      logger.info('[WhatsApp Webhook] Signature verified successfully');
    } else if (process.env.NODE_ENV === 'production') {
      logger.warn('[WhatsApp Webhook] Missing webhook secret or signature in production');
      return res.status(403).json({ success: false, message: 'Webhook signature verification required in production' });
    }

    try {
      await query(`UPDATE whatsapp_settings SET last_webhook_at = NOW()`);
    } catch (e) {}

    if (body.object === 'whatsapp_business_account') {
      const entries = body.entry || [];
      for (const entry of entries) {
        const changes = entry.changes || [];
        for (const change of changes) {
          const value = change.value || {};
          const statuses = value.statuses || [];

          for (const st of statuses) {
            await processMetaStatusEvent(st);
          }
          for (const message of value.messages || []) {
            await handleInboundMessage(message).catch(err => logger.warn(`[WhatsApp Webhook] Reply not processed: ${err.message}`));
          }
        }
      }
    }

    return res.status(200).json({ success: true, message: 'EVENT_RECEIVED' });
  } catch (err) {
    logger.error('[WhatsApp Webhook] Event processing error:', err);
    return res.status(200).json({ success: true, message: 'EVENT_RECEIVED_WITH_ERROR' });
  }
}

/**
 * MSG91 delivery reports and replies (POST /api/v1/whatsapp/msg91-webhook).
 * MSG91 does not sign its calls, so it must send our secret in the x-webhook-secret header.
 */
async function handleMsg91Webhook(req, res) {
  const hash = (value) => crypto.createHash('sha256').update(String(value || '')).digest();
  const secret = process.env.MSG91_WEBHOOK_SECRET;
  if (!secret || !crypto.timingSafeEqual(hash(secret), hash(req.headers['x-webhook-secret']))) {
    logger.warn('[WhatsApp MSG91] Webhook refused: missing or wrong secret');
    return res.status(403).json({ success: false, message: 'Invalid webhook secret' });
  }
  try {
    await query(`UPDATE whatsapp_settings SET last_webhook_at = NOW()`);
    for (const event of [].concat(req.body || [])) {
      const { status, message } = readWebhook(event);
      if (status) await processMetaStatusEvent(status);
      else if (message) await handleInboundMessage(message);
      else logger.info(`[WhatsApp MSG91] Event not used: ${String(event?.eventName || 'unnamed').slice(0, 40)}`);
    }
    return res.status(200).json({ success: true, message: 'EVENT_RECEIVED' });
  } catch (err) {
    // MSG91 tries again after a 5xx, so a STOP reply is not lost
    logger.error('[WhatsApp MSG91] Webhook error:', err);
    return res.status(500).json({ success: false, message: 'Please retry' });
  }
}

/**
 * Fetch Webhook Events Log for Diagnostics
 */
async function getWebhookLogs(req, res, next) {
  try {
    const { rows } = await query(`
      SELECT e.*, m.recipient_name, m.recipient_mobile, m.template_name
      FROM whatsapp_delivery_events e
      LEFT JOIN whatsapp_messages m ON m.id = e.message_id
      ORDER BY e.created_at DESC
      LIMIT 50;
    `);
    return res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  verifyWebhook,
  handleWebhookEvent,
  handleMsg91Webhook,
  getWebhookLogs
};
