const { requireValidIdentity } = require('./identity-check.service');
const { publicIdentityLimiter } = require('../../middleware/rate-limit/rateLimit.middleware.js');

/** Checks the customer's PAN when an application or lead is submitted. Drafts are left alone. */
const checkCustomerPan = requireValidIdentity(({ body, skipIdentityCheck }) => {
  if (skipIdentityCheck || !body || body.is_draft) return null;
  const customer = body.customer || {};
  return { pan: customer.pan_number || customer.pan || body.pan_number || body.pan || body.panNumber };
});

// Without a login, one address gets a limited number of paid checks; after that the form still works, unchecked
const checkPublicCustomerPan = [publicIdentityLimiter, checkCustomerPan];

module.exports = { checkCustomerPan, checkPublicCustomerPan };
