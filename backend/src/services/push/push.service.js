/**
 * Phone push notifications through Firebase Cloud Messaging (HTTP v1 API).
 *
 * Key lookup order:
 *   1. FIREBASE_SERVICE_ACCOUNT_JSON  the key file's contents
 *   2. FIREBASE_SERVICE_ACCOUNT_PATH  path to the key file
 *   3. backend/firebase-service-account.json (git-ignored)
 * Without a key, push is skipped and everything else keeps working.
 */
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { query } = require('../../config/database');
const logger = require('../../config/logger');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const DEFAULT_KEY_PATH = path.join(__dirname, '../../../firebase-service-account.json');
const REQUEST_TIMEOUT_MS = 10000;
const MAX_CONCURRENT = 20;

let account; // undefined = not loaded yet, null = not configured
let accessToken = null; // { value, expiresAt }
let pendingToken = null;

const loadAccount = () => {
  if (account !== undefined) return account;
  account = null;
  try {
    const keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || DEFAULT_KEY_PATH;
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
      || (fs.existsSync(keyPath) ? fs.readFileSync(keyPath, 'utf8') : null);
    if (!raw) {
      logger.warn('[Push] No Firebase service account key found: phone push is disabled.');
      return account;
    }
    const parsed = JSON.parse(raw);
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      logger.error('[Push] The Firebase service account key is incomplete: phone push is disabled.');
      return account;
    }
    account = parsed;
  } catch {
    // The parse error can quote part of the key, so it is not logged.
    logger.error('[Push] The Firebase service account key could not be read: phone push is disabled.');
  }
  return account;
};

const requestAccessToken = async (acc) => {
  const assertion = jwt.sign({ scope: SCOPE }, acc.private_key, {
    algorithm: 'RS256', issuer: acc.client_email, audience: TOKEN_URL, expiresIn: '1h',
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Google sign-in failed with status ${res.status}`);
  const body = await res.json();
  accessToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in - 300) * 1000 };
  return accessToken.value;
};

const getAccessToken = async (acc) => {
  if (accessToken && accessToken.expiresAt > Date.now()) return accessToken.value;
  if (!pendingToken) pendingToken = requestAccessToken(acc).finally(() => { pendingToken = null; });
  return pendingToken;
};

const sendToToken = async (acc, token, { title, body, link, notificationId }) => {
  const data = {};
  if (link) data.redirect_url = String(link);
  if (notificationId) data.notification_id = String(notificationId);

  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${acc.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await getAccessToken(acc)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: String(title || 'GharKaPaisa').slice(0, 200), body: String(body || '').slice(0, 1000) },
        data,
        android: { priority: 'HIGH' },
      },
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (res.ok) return true;

  const failure = await res.json().catch(() => ({}));
  const code = failure.error?.details?.find((d) => d.errorCode)?.errorCode || failure.error?.status || res.status;
  if (res.status === 401) accessToken = null;
  if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH') {
    // The app was uninstalled, or the token belongs to another Firebase project.
    await query('UPDATE device_tokens SET is_active = FALSE, updated_at = NOW() WHERE token = $1', [token]);
  } else {
    logger.warn(`[Push] Firebase rejected a message: ${code}`);
  }
  return false;
};

const deliver = async (acc, userId, message) => {
  const { rows } = await query('SELECT token FROM device_tokens WHERE user_id = $1 AND is_active = TRUE', [userId]);
  const results = await Promise.allSettled(rows.map((r) => sendToToken(acc, r.token, message)));
  results.filter((r) => r.status === 'rejected')
    .forEach((r) => logger.warn(`[Push] Send failed: ${r.reason?.message}`));
  return results.filter((r) => r.status === 'fulfilled' && r.value).length;
};

// Announcements can reach thousands of users, so only a few sends run at a time.
const waiting = [];
let running = 0;
const runNext = () => {
  while (running < MAX_CONCURRENT && waiting.length) {
    const { job, resolve } = waiting.shift();
    running += 1;
    job()
      .catch((err) => { logger.warn(`[Push] Send failed: ${err.message}`); return 0; })
      .then((sent) => { running -= 1; resolve(sent); runNext(); });
  }
};

/**
 * Sends one push to every active phone of a user. Never throws, so callers need not await it.
 * @returns {Promise<number>} how many phones Firebase accepted the message for
 */
const sendPushToUser = (userId, message) => {
  const acc = loadAccount();
  if (!acc || !userId) return Promise.resolve(0);
  return new Promise((resolve) => {
    waiting.push({ job: () => deliver(acc, userId, message), resolve });
    runNext();
  });
};

module.exports = { sendPushToUser };
