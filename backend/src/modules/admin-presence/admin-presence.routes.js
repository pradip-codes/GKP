/**
 * Admin panel office-presence check.
 *
 * The website's admin panel pings POST /api/v1/admin-presence/check every minute with the
 * browser's location. If the user is not inside the office, every session is revoked and the
 * client logs the user out.
 *
 *  - Mobile browsers: the same rule as attendance (inside an office building polygon/radius,
 *    GPS accuracy <= ATTENDANCE_MAX_GPS_ACCURACY, default 50 m) — buildingGeofence.verifyLocationInBuilding.
 *  - Desktop browsers: within ADMIN_DESKTOP_GEOFENCE_RADIUS_M (default 100 m) of an active office
 *    building. Desktop location comes from Wi-Fi, so accuracy is allowed up to
 *    ADMIN_DESKTOP_MAX_ACCURACY_M (default 500 m).
 *
 * The device type is decided from the request's User-Agent on the server, not from the client.
 */
const express = require('express');
const router = express.Router();
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const jwtAuth = require('../../middleware/authentication/jwtAuth.middleware');
const geofence = require('../../services/geofence/buildingGeofence.service');

const ENFORCED_ROLES = ['ADMIN', 'KYC_OPERATOR'];
const DESKTOP_RADIUS_M = Number(process.env.ADMIN_DESKTOP_GEOFENCE_RADIUS_M) || 100;
const DESKTOP_MAX_ACCURACY_M = Number(process.env.ADMIN_DESKTOP_MAX_ACCURACY_M) || 500;

const isMobileUserAgent = (ua = '') =>
  /android|iphone|ipad|ipod|mobile|opera mini|iemobile|blackberry|webos/i.test(String(ua));

const isEnforcedFor = (user) => ENFORCED_ROLES.includes(String(user?.role || '').toUpperCase());

/** Desktop rule: nearest active building (centre or polygon edge) within DESKTOP_RADIUS_M. */
async function verifyDesktopLocation(lat, lng, accuracy) {
  if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > DESKTOP_MAX_ACCURACY_M) {
    return {
      allowed: false,
      reason: 'LOW_ACCURACY',
      message: `Your computer's location is not accurate enough (${Number.isFinite(accuracy) ? Math.round(accuracy) + 'm' : 'unknown'}). Turn on Wi-Fi and location services and try again.`
    };
  }
  const buildings = await geofence.getActiveBuildings();
  let nearest = null;
  let nearestDist = Infinity;
  for (const b of buildings) {
    const bLat = Number(b.latitude);
    const bLng = Number(b.longitude);
    let dist = Infinity;
    if (Number.isFinite(bLat) && Number.isFinite(bLng)) {
      dist = geofence.calculateHaversineDistance(lat, lng, bLat, bLng);
    }
    if (Array.isArray(b.polygon_coordinates) && b.polygon_coordinates.length > 2) {
      if (geofence.isPointInPolygon(lat, lng, b.polygon_coordinates)) dist = 0;
      else dist = Math.min(dist, geofence.distanceToPolygonPerimeter(lat, lng, b.polygon_coordinates));
    }
    if (dist < nearestDist) { nearestDist = dist; nearest = b; }
  }
  if (nearest && nearestDist <= DESKTOP_RADIUS_M) {
    return { allowed: true, reason: 'LOCATION_VERIFIED', building: nearest.name, distanceMeters: Math.round(nearestDist) };
  }
  return {
    allowed: false,
    reason: 'OUTSIDE_OFFICE',
    distanceMeters: Number.isFinite(nearestDist) ? Math.round(nearestDist) : null,
    message: `The admin panel can only be used inside the office (within ${DESKTOP_RADIUS_M} m).`
  };
}

async function revokeAllSessions(userId) {
  await query(`UPDATE refresh_tokens SET revoked = true, revoked_at = NOW() WHERE user_id = $1 AND revoked = false`, [userId]);
  await query(`UPDATE users SET last_logout_at = NOW() WHERE id = $1`, [userId]).catch(() => {});
}

// POST /api/v1/admin-presence/check  { latitude, longitude, accuracy }  or  { error: 'PERMISSION_DENIED' | ... }
router.post('/check', jwtAuth, async (req, res, next) => {
  try {
    if (!isEnforcedFor(req.user)) {
      return res.json({ success: true, enforced: false, allowed: true });
    }

    if (process.env.ATTENDANCE_GEOFENCE_BYPASS === 'true' || process.env.DISABLE_GEOFENCE === 'true' || process.env.ADMIN_PRESENCE_BYPASS === 'true') {
      return res.json({ success: true, enforced: true, allowed: true, reason: 'BYPASS' });
    }

    const device = isMobileUserAgent(req.headers['user-agent']) ? 'mobile' : 'desktop';
    const lat = Number(req.body?.latitude);
    const lng = Number(req.body?.longitude);
    const accuracy = Number(req.body?.accuracy);
    const clientError = String(req.body?.error || '').trim();

    let result;
    if (clientError || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      result = {
        allowed: false,
        reason: clientError || 'NO_LOCATION',
        message: clientError === 'PERMISSION_DENIED'
          ? 'Location permission is required to use the admin panel. Allow location access for this site and log in again.'
          : 'Your location could not be read. Turn on location services and log in again from the office.'
      };
    } else if (device === 'mobile') {
      const r = await geofence.verifyLocationInBuilding(lat, lng, accuracy);
      result = {
        allowed: !!r.allowed,
        reason: r.allowed ? 'LOCATION_VERIFIED' : (r.reason || r.status),
        building: r.building?.name,
        distanceMeters: r.distanceMeters,
        message: r.allowed ? undefined : (r.message || 'You must be inside the office building to use the admin panel.')
      };
    } else {
      result = await verifyDesktopLocation(lat, lng, accuracy);
    }

    if (!result.allowed) {
      await revokeAllSessions(req.user.id);
      logger.warn(`[ADMIN PRESENCE] Logged out ${req.user.id} (${device}): ${result.reason} dist=${result.distanceMeters ?? '-'} acc=${Number.isFinite(accuracy) ? accuracy : '-'}`);
    }

    return res.json({ success: true, enforced: true, device, ...result });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports._internal = { isMobileUserAgent, verifyDesktopLocation, ENFORCED_ROLES };
