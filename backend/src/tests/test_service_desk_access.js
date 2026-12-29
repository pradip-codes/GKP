/** Who sees recharge and travel records, and how the dashboards count them. No database: node src/tests/test_service_desk_access.js */
const assert = require('assert');
const { isDeskAdmin } = require('../utils/helpers/operatorAccess');
const { tally } = require('../modules/service-requests/service');

const allowed = [{ role: 'SUPER_ADMIN' }, { role: 'ADMIN' }, { role: 'ADMIN', designation: 'Admin' }];
const refused = [{}, { role: 'PARTNER' }, { role: 'EMPLOYEE' }, { role: 'HR' }, { role: 'EMPLOYEE', designation: 'Admin' },
  ...['Administrative Operator', 'OPERATIONAL_HEAD', 'PAN Checker', 'KYC Operator', 'Administrative Sales Executive'].map((designation) => ({ role: 'ADMIN', designation }))];
allowed.forEach((u) => assert.strictEqual(isDeskAdmin(u), true, JSON.stringify(u)));
refused.forEach((u) => assert.strictEqual(isDeskAdmin(u), false, JSON.stringify(u)));

const found = tally([
  { service: 'flight', status: 'REQUESTED', count: 2, amount: null }, { service: 'flight', status: 'PAID', count: 1, amount: '4500.50' },
  { service: 'bus', status: 'COMPLETED', count: 3, amount: '1200' },
], ['REQUESTED', 'PAID']);
assert.deepStrictEqual(found, {
  total: 6, todo: 3, statuses: { REQUESTED: 2, PAID: 1, COMPLETED: 3 }, amounts: { REQUESTED: 0, PAID: 4500.5, COMPLETED: 1200 },
  services: { flight: { total: 3, todo: 3 }, bus: { total: 3, todo: 0 } },
});
assert.deepStrictEqual(tally([], ['PENDING']), { total: 0, todo: 0, statuses: {}, amounts: {}, services: {} });
console.log('Service desk access: all checks passed');
process.exit(0);
