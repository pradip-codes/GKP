const { verifyOfficeToken } = require('../../services/geofence/officeSession.service');

/**
 * Roles restricted to authorized office premises during an active session.
 * SUPER_ADMIN is intentionally exempt (can work from anywhere).
 */
const isOfficeRestrictedRole = (role) => {
  const r = String(role || '').toUpperCase();
  return r === 'ADMIN' || r === 'HR' || r.startsWith('HR_');
};

/**
 * Backend geofence guard: Admin/HR API requests must carry a valid,
 * unexpired `x-office-geo-token` issued by POST /attendance/geofence-check
 * after a successful live GPS verification inside an office building.
 */
const officeGeofenceGuard = (req, res, next) => {
  try {
    if (!isOfficeRestrictedRole(req.user?.role)) {
      return next();
    }

    const token = req.headers['x-office-geo-token'];
    const payload = token ? verifyOfficeToken(token) : null;

    if (!payload || String(payload.uid) !== String(req.user.id)) {
      return res.status(403).json({
        success: false,
        code: 'OFFICE_GEOFENCE_REQUIRED',
        message: 'Office location verification required. Please verify your location inside authorized office premises.'
      });
    }

    req.officeGeo = payload;
    return next();
  } catch (error) {
    console.error('[Office Geofence Guard]', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to verify office location session.'
    });
  }
};

module.exports = officeGeofenceGuard;
module.exports.isOfficeRestrictedRole = isOfficeRestrictedRole;
