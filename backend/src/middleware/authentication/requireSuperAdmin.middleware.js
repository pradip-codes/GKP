const { error } = require('../../utils/response/response');

const requireSuperAdmin = (req, res, next) => {
  const role = String(req.user?.role || '').trim().toUpperCase();

  // SUB_ADMIN mirrors SUPER_ADMIN for all non-download workflows.
  if (role !== 'SUPER_ADMIN' && role !== 'SUB_ADMIN') {
    return error(res, 'Access denied. Only Super Admin can perform this action.', 403);
  }

  next();
};

module.exports = requireSuperAdmin;
