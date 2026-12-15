/**
 * subAdminExportGuard.middleware.js
 * ─────────────────────────────────────────────────────────────────────────
 * Blocks SUB_ADMIN accounts from every file/report/document download and
 * export endpoint. SUB_ADMIN mirrors SUPER_ADMIN for all other workflows;
 * this guard is the ONLY behavioral difference.
 *
 * Mount globally BEFORE the API routers (see server.js). It runs ahead of
 * router-level auth, so the caller's role is resolved by decoding the JWT
 * directly — no DB hit required.
 *
 * SUPER_ADMIN (and every other role) is completely unaffected.
 */
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../../config/jwt.js');

const BLOCKED_MESSAGE = 'Download and export actions are restricted for Sub Admin';

// Path fragments that always indicate a file/report/document export or download.
const BLOCKED_PATH_PATTERNS = [
  /\/export(\/|$|\?)/i,                    // /export, /export/csv, */export, */export/*
  /export-/i,                              // bulk-export, payouts-export, partners-export, export-partners, exportApplicationsCSV style paths
  /-export(\/|$|\?)/i,                     // */export suffix segments
  /\/download(\/|$|\?)/i,                 // */download endpoints
  /download-/i,
  /\.pdf(\/|$|\?)/i,
  /\/pdf(\/|$|\?)/i,                      // /statement/pdf, /payslip-requests/:id/pdf
  /\bexcel\b/i,
  /\bcsv\b/i,
  /appointment-letter/i,                  // generate-appointment-letter
  /\/documents?\/[^/]+\/(view|download|file|preview)(\/|$|\?)/i, // KYC/document file serving
  /\/hr-documents\/[^/]+\/download/i,
  /\/payslip-requests\/[^/]+\/(pdf|download)/i,
  /\/payslips\/[^/]+\/download/i,
];

// File-fetch endpoints (GET only) — messenger media & chat attachments.
const BLOCKED_GET_PATTERNS = [
  /\/media\/[^/]+/i,
  /\/attachments?\/(file\/)?[^/]+/i,
];

// Despite the "export" name, these endpoints return JSON data (not files)
// and are used to populate dashboards — they must stay reachable.
const ALLOWED_PATH_PATTERNS = [
  /\/reports\/(export-partners|partners-export)\/?$/i,
];

const isBlockedPath = (pathname, method) => {
  const path = String(pathname || '');
  if (ALLOWED_PATH_PATTERNS.some((re) => re.test(path))) return false;
  if (BLOCKED_PATH_PATTERNS.some((re) => re.test(path))) return true;
  if (method === 'GET' || method === 'HEAD') {
    return BLOCKED_GET_PATTERNS.some((re) => re.test(path));
  }
  return false;
};

const isSubAdminToken = (req) => {
  // If a previous middleware already resolved the DB user, prefer the
  // preserved actual role (req.user.role may be normalized to SUPER_ADMIN).
  if (req.user) {
    if (req.user.is_sub_admin === true) return true;
    const actual = String(req.user.actual_role || req.user.role || '').toUpperCase();
    if (actual === 'SUB_ADMIN') return true;
    // If syncUser normalized role to SUPER_ADMIN, actual_role is authoritative.
    if (String(req.user.role || '').toUpperCase() === 'SUB_ADMIN') return true;
    return false;
  }

  const header = req.headers?.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return false;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return String(decoded?.role || '').toUpperCase() === 'SUB_ADMIN';
  } catch (_) {
    return false; // invalid/expired token — route auth will reject it anyway
  }
};

const subAdminExportGuard = (req, res, next) => {
  try {
    const pathname = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
    if (!isBlockedPath(pathname, req.method)) return next();
    if (!isSubAdminToken(req)) return next();

    return res.status(403).json({
      success: false,
      message: BLOCKED_MESSAGE,
      code: 'SUB_ADMIN_EXPORT_RESTRICTED'
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = subAdminExportGuard;
module.exports.isBlockedPath = isBlockedPath;
