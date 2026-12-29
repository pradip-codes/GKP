const axios = require('axios');
const logger = require('../../config/logger');

/**
 * WhatsApp through MSG91 (WHATSAPP_PROVIDER=msg91). MSG91 holds the Meta connection, so no Meta token is used.
 * The rest of the module works with Meta's formats; this file translates them to MSG91's and back.
 */
const BASE = 'https://control.msg91.com/api/v5/whatsapp';
const CREATE_URL = 'https://api.msg91.com/api/v5/whatsapp/client-panel-template/';
// Templates whose name at MSG91 differs from ours
const MSG91_NAMES = { partner_registration_welcome: 'partner_registration_welcome1' };

const isEnabled = () => String(process.env.WHATSAPP_PROVIDER || '').trim().toLowerCase() === 'msg91';
const authKey = () => String(process.env.MSG91_AUTH_KEY || '').trim();
const digits = (value) => String(value || '').replace(/\D/g, '');
const nameAtMsg91 = (name) => MSG91_NAMES[name] || name;
const ourName = (name) => Object.keys(MSG91_NAMES).find(key => MSG91_NAMES[key] === name) || name;

/** Resolves to MSG91's reply, or throws an Error with a readable message. */
async function call(method, url, { data, params, timeout = 20000 } = {}) {
  if (!authKey()) throw new Error('MSG91_AUTH_KEY is not set on the server.');
  let reply;
  try {
    reply = (await axios.request({
      method, url, data, params, timeout, headers: { authkey: authKey(), accept: 'application/json', 'Content-Type': 'application/json' }
    })).data;
  } catch (err) {
    reply = err.response?.data;
    if (!reply || typeof reply !== 'object' || !Object.keys(reply).length) {
      throw new Error(`MSG91: ${err.response ? `refused the request (HTTP ${err.response.status})` : 'could not be reached. Please try again.'}`);
    }
    reply = { ...reply, hasError: true };
  }
  // MSG91 can answer 200 with an error inside
  if (!reply || reply.hasError || reply.status !== 'success') {
    const reason = [reply?.errors, reply?.message, reply?.data].find(Boolean) || 'gave an unexpected answer';
    throw Object.assign(new Error(`MSG91: ${typeof reason === 'string' ? reason : JSON.stringify(reason)}`.slice(0, 500)), { reply });
  }
  return reply;
}

function toTemplateBody(from, payload) {
  const components = {};
  for (const { type, parameters } of payload.template.components || []) {
    parameters.forEach((parameter, i) => {
      if (type === 'body') components[`body_${i + 1}`] = { type: 'text', value: parameter.text };
      else components.header_1 = { type: 'document', value: parameter.document.link, filename: parameter.document.filename };
    });
  }
  return {
    integrated_number: from,
    content_type: 'template',
    payload: {
      messaging_product: 'whatsapp',
      type: 'template',
      template: {
        name: nameAtMsg91(payload.template.name),
        language: { code: payload.template.language.code, policy: 'deterministic' },
        to_and_components: [{ to: [payload.to], components }]
      }
    }
  };
}

/** Sends a message given in Meta's format. The returned id is MSG91's request id, which its delivery reports carry. */
async function sendMessage(phoneNumber, payload) {
  const from = digits(phoneNumber);
  try {
    let reply;
    if (payload.type === 'template') {
      reply = await call('post', `${BASE}/whatsapp-outbound-message/bulk/`, { data: toTemplateBody(from, payload) });
    } else if (payload.type === 'text') {
      reply = await call('post', `${BASE}/whatsapp-outbound-message/`, {
        params: { integrated_number: from, recipient_number: payload.to, content_type: 'text', text: payload.text.body }
      });
    } else {
      throw new Error('Files can only be sent with a template that has a document header.');
    }
    const id = reply.request_id || reply.data?.request_id || reply.data?.message_uuid;
    if (!id) logger.warn('[WhatsApp MSG91] Accepted without a request id, so delivery cannot be tracked');
    return { success: true, metaMessageId: id ? String(id) : null, responseData: reply };
  } catch (err) {
    logger.error(`[WhatsApp MSG91] ${err.message}`);
    return { success: false, error: err.message, metaMessageId: null, responseData: err.reply || null };
  }
}

/**
 * Sends a login or verification code with an approved AUTHENTICATION template (a "copy code" button).
 * Throws when MSG91 refuses it. The code is never logged.
 */
async function sendOtp(phoneNumber, templateName, mobile, otp) {
  const code = String(otp);
  return call('post', `${BASE}/whatsapp-outbound-message/bulk/`, {
    timeout: 6000, // the apps wait 15 seconds in all, and an SMS may still have to follow
    data: {
      integrated_number: digits(phoneNumber),
      content_type: 'template',
      payload: {
        messaging_product: 'whatsapp',
        type: 'template',
        template: {
          name: templateName,
          language: { code: 'en', policy: 'deterministic' },
          to_and_components: [{
            to: [`91${mobile}`],
            components: { body_1: { type: 'text', value: code }, button_1: { subtype: 'url', type: 'text', value: code } }
          }]
        }
      }
    }
  });
}

const listNumbers = async () => ((await call('get', `${BASE}/whatsapp-activation/`)).data || []).map(n => String(n.integrated_number));

/** Every template of the number, in the format Meta's own API uses. */
async function listTemplates(phoneNumber) {
  const { data } = await call('get', `${BASE}/get-template-client/${digits(phoneNumber)}`);
  return (data || []).flatMap(template => (template.languages || []).map(version => ({
    id: version.id, name: ourName(template.name), language: version.language,
    status: version.is_disabled ? 'DISABLED' : String(version.status).toUpperCase(),
    components: version.code || [], rejected_reason: version.rejection_reason
  })));
}

async function createTemplate(phoneNumber, { name, language, category, components }) {
  const { data } = await call('post', CREATE_URL, {
    data: { integrated_number: digits(phoneNumber), template_name: name, language, category, button_url: false, components }
  });
  return { id: data?.template_id, status: 'PENDING' };
}

const parsed = (value) => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return null; }
};

/** Seconds since 1970, or undefined when the time is missing or has no time zone. */
function toSeconds(value) {
  const text = String(value ?? '').trim();
  if (/^\d{10}$/.test(text)) return Number(text);
  if (/^\d{13}$/.test(text)) return Math.floor(Number(text) / 1000);
  const time = /(Z|[+-]\d{2}:?\d{2})$/.test(text) ? Date.parse(text) : NaN;
  return Number.isNaN(time) ? undefined : Math.floor(time / 1000);
}

/** One webhook call as { status } or { message }, in Meta's format, or {} when it is an event we do not use. */
function readWebhook(event) {
  const status = String(event?.eventName || '').trim().toLowerCase();
  if (event?.requestId && ['sent', 'delivered', 'read', 'failed'].includes(status)) {
    return { status: {
      id: String(event.requestId), status, recipient_id: event.customerNumber, timestamp: toSeconds(event.ts),
      ...(status === 'failed' && event.reason ? { errors: typeof event.reason === 'string' ? event.reason : JSON.stringify(event.reason) } : {})
    } };
  }
  if (String(event?.direction) === '1' || !event?.customerNumber) return {};
  const original = [].concat(parsed(event.messages) || [])[0] || {};
  const button = parsed(event.button);
  const text = original.text?.body || original.button?.text || original.interactive?.button_reply?.title
    || button?.text || (typeof event.text === 'string' ? event.text : event.text?.body);
  return text ? { message: { from: String(event.customerNumber), text: { body: text } } } : {};
}

module.exports = { isEnabled, authKey, digits, sendMessage, sendOtp, listNumbers, listTemplates, createTemplate, readWebhook };
