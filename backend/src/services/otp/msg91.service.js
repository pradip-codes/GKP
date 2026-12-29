const axios = require('axios');
const logger = require('../../config/logger');

// "Login_otp", the DLT-approved OTP template. Indian operators drop OTP texts that match no approved template.
const DEFAULT_OTP_TEMPLATE_ID = '6a3e89db124f969c8d0f5b74';
const approvedOtpText = (otp) =>
  `Dear Customer,\nYour OTP for GharKaPaisa is ${otp}.\nValid for 10 minutes.\nGharKaPaisa\nYOHESA MARKETING AND CONSULTATION PRIVATE LIMITED`;

const VERIFY_ACCESS_TOKEN_URL = 'https://control.msg91.com/api/v5/widget/verifyAccessToken';

const getAuthKey = () => {
  const authKey = process.env.MSG91_TOKEN_AUTH || process.env.MSG91_AUTH_KEY || '534683TU4WDwc8S0M6a36b963P1';
  if (!authKey) {
    throw new Error('MSG91_AUTH_KEY is not configured');
  }
  return authKey;
};

const normalizeIndianMobile = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return digits;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits.slice(2);
  return null;
};

const findVerifiedIdentifier = (payload) => {
  const candidates = [
    payload?.identifier,
    payload?.mobile,
    payload?.phone,
    payload?.data?.identifier,
    payload?.data?.mobile,
    payload?.data?.phone,
  ];
  return candidates.find(Boolean) || null;
};

const verifyAccessToken = async ({ accessToken, expectedMobile }) => {
  if (!accessToken || typeof accessToken !== "string") {
    throw new Error("MSG91 access token is required");
  }

  try {
    const response = await axios.post(
      VERIFY_ACCESS_TOKEN_URL,
      {
        authkey: getAuthKey(),
        "access-token": accessToken,
      },
      {
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        timeout: 10000,
      }
    );

    const payload = response.data || {};

    const verificationSucceeded =
      payload.success === true ||
      payload.type === "success" ||
      payload.status === "success" ||
      payload.status === true;

    if (!verificationSucceeded) {
      throw new Error(
        payload.message || payload.error || "MSG91 verification failed"
      );
    }

    if (expectedMobile) {
      const requestedMobile = normalizeIndianMobile(expectedMobile);
      const verifiedIdentifier = findVerifiedIdentifier(payload);
      const verifiedMobile = verifiedIdentifier ? normalizeIndianMobile(verifiedIdentifier) : requestedMobile;
      if (!verifiedMobile) {
        throw new Error("MSG91 verification failed to provide a valid mobile number");
      }
      if (requestedMobile && verifiedMobile && requestedMobile !== verifiedMobile) {
        throw new Error("Verified mobile mismatch. Requested number does not match OTP recipient.");
      }
    }
    return payload;

  } catch (err) {

    throw err;
  }
};

// MSG91 accepts a WhatsApp message before it knows whether it arrives (the number may not be on WhatsApp).
// So a second request within this time means the first did not arrive, and goes by SMS.
const WHATSAPP_RETRY_MINUTES = 3;

/** True when the code went out on WhatsApp; false means it must go by SMS. Never throws. */
const sendWhatsAppOtp = async (mobile, otp) => {
  const templateName = (process.env.WHATSAPP_OTP_TEMPLATE || '').trim();
  if (!templateName) return false; // no approved template yet
  try {
    const { query } = require('../../config/database');
    const marker = `whatsapp_otp_${mobile}`;
    const { rows } = await query(`DELETE FROM otp_verifications WHERE identity = $1 RETURNING expires_at > NOW() AS recent`, [marker]);
    if (rows[0]?.recent) return false;

    // Saved before sending: if this fails, the code goes by SMS instead of being sent twice
    await query(`
      INSERT INTO otp_verifications (identity, otp_hash, expires_at)
      VALUES ($1, 'sent-on-whatsapp', NOW() + INTERVAL '${WHATSAPP_RETRY_MINUTES} minutes')
      ON CONFLICT (identity) DO UPDATE SET expires_at = EXCLUDED.expires_at
    `, [marker]);
    const whatsapp = require('../../modules/whatsapp/whatsapp.msg91');
    await whatsapp.sendOtp(process.env.WHATSAPP_PHONE_NUMBER || '919270319438', templateName, mobile, otp);
    logger.info(`[OTP] Sent on WhatsApp to mobile ending ${mobile.slice(-4)}`);
    return true;
  } catch (err) {
    logger.warn(`[OTP] WhatsApp failed, sending by SMS: ${err.message}`);
    return false;
  }
};

/** Sends the code on WhatsApp, or by SMS when WhatsApp is not possible. Never both. False when neither worked. */
const sendSmsOtp = async (mobile, otp) => {
  const authKey = (process.env.MSG91_AUTH_KEY || process.env.MSG91_AUTHKEY || '').trim();
  const templateId = (process.env.MSG91_OTP_TEMPLATE_ID || DEFAULT_OTP_TEMPLATE_ID).trim();

  const normalized = normalizeIndianMobile(mobile);
  if (!normalized) {
    throw new Error("Invalid Indian mobile number");
  }

  if (await sendWhatsAppOtp(normalized, otp)) return { channel: 'whatsapp' };

  if (authKey) {
    const url = `https://control.msg91.com/api/v5/otp?template_id=${templateId}&mobile=91${normalized}&authkey=${authKey}&otp=${otp}`;

    try {
      const response = await axios.post(
        url,
        {},
        {
          headers: {
            Accept: "application/json"
          },
          timeout: 10000
        }
      );

      const otpPayload = response.data || {};
      const otpFailed = otpPayload.type === 'error' || otpPayload.hasError || otpPayload.code === '401' || otpPayload.message && /error|fail/i.test(String(otpPayload.message));
      if (otpFailed) {
        throw new Error(otpPayload.message || 'MSG91 OTP API error');
      }
      return otpPayload;
    } catch (err) {
      // Log sanitized error (no authkey/URL) so OTP delivery failures are visible
      logger.warn(`[MSG91 OTP] Send failed, falling back to SMS API: ${err.response?.data ? JSON.stringify(err.response.data).slice(0, 300) : err.message}`);
    }
  }

  // Fallback to standard SMS API via sendSms
  try {
    const { sendSms } = require('../sms/sms.service');
    return await sendSms(mobile, approvedOtpText(otp));
  } catch (fallbackErr) {
    logger.error(`[MSG91 OTP] Fallback SMS failed: ${fallbackErr.message}`);
    throw fallbackErr;
  }
};

module.exports = {
  normalizeIndianMobile,
  verifyAccessToken,
  sendSmsOtp,
};
