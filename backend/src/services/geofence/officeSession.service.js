const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../../config/jwt');
const buildingGeofenceService = require('./buildingGeofence.service');
const logger = require('../../config/logger');

const TOKEN_TYPE = 'office_geo_session';
// Short-lived session token: the frontend re-verifies GPS every 60s and
// refreshes this token, so a 10-minute TTL only bridges missed checks.
const TOKEN_TTL_SECONDS = 10 * 60;

/**
 * Verify live GPS coordinates against active office building polygons and,
 * on success, issue a signed short-lived session token that protected
 * Admin/HR API requests must present via the `x-office-geo-token` header.
 */
async function verifyOfficeLocation({ userId, latitude, longitude, accuracy }) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      allowed: false,
      status: 'INVALID_COORDINATES',
      message: 'Valid GPS coordinates are required for office verification.',
      building: null,
      token: null,
      expiresAt: null
    };
  }

  const geo = await buildingGeofenceService.verifyLocationInBuilding(lat, lng, accuracy);
  const allowed = Boolean(geo.matched || geo.allowed);

  if (!allowed) {
    logger.warn(`[OFFICE GEOFENCE] Session check denied for user ${userId}: ${geo.status} (${geo.message})`);
    return {
      allowed: false,
      status: geo.status,
      reason: geo.reason || null,
      message: geo.message || 'Access restricted to authorized office premises.',
      building: null,
      token: null,
      expiresAt: null
    };
  }

  const now = Math.floor(Date.now() / 1000);
  const token = jwt.sign(
    {
      typ: TOKEN_TYPE,
      uid: String(userId),
      lat,
      lng,
      bldg: geo.building?.code || geo.building?.name || null,
      iat: now,
      exp: now + TOKEN_TTL_SECONDS
    },
    JWT_SECRET
  );

  logger.info(`[OFFICE GEOFENCE] Session verified for user ${userId} at "${geo.building?.name || 'office'}"`);

  return {
    allowed: true,
    status: geo.status,
    message: geo.message || 'Office location verified.',
    building: geo.building || null,
    token,
    expiresAt: new Date((now + TOKEN_TTL_SECONDS) * 1000).toISOString(),
    expiresInSeconds: TOKEN_TTL_SECONDS
  };
}

/**
 * Verify an office geo session token. Returns the payload or null.
 */
function verifyOfficeToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (!payload || payload.typ !== TOKEN_TYPE || !payload.uid) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

module.exports = {
  verifyOfficeLocation,
  verifyOfficeToken,
  TOKEN_TTL_SECONDS
};
