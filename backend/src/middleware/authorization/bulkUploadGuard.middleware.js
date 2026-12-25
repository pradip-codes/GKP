// Importing or bulk uploading applications is restricted to SUPER_ADMIN (strictly — SUB_ADMIN is
// normalized to SUPER_ADMIN on req.user.role by syncUser, so the real DB role
// on actual_role/dbUser must be checked) or users whose designation is exactly
// ADMINISTRATIVE OPERATOR. Everyone else gets 403.
const bulkUploadGuard = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }
  const realRole = String(req.user.actual_role || req.dbUser?.role || req.user.role || '').toUpperCase();
  const designation = String(req.user.designation || req.dbUser?.designation || '')
    .trim().toUpperCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
  if (realRole === 'SUPER_ADMIN' || designation === 'ADMINISTRATIVE OPERATOR') {
    return next();
  }
  return res.status(403).json({
    success: false,
    code: 'HDFC_MIS_UPLOAD_FORBIDDEN',
    message: 'Application import and bulk upload are restricted to Super Admin and Administrative Operator.'
  });
};

module.exports = bulkUploadGuard;
