const { forbidden } = require('../../utils/response/response');
const { isDeskAdmin } = require('../../utils/helpers/operatorAccess');

/** Super Admin, or an admin who is not an operator or an operational head. */
module.exports = (req, res, next) =>
  (isDeskAdmin(req.user) ? next() : forbidden(res, 'Only admins can see recharge and travel records'));
