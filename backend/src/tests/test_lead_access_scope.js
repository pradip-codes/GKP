/**
 * GET /leads and every /leads/:id route: regular employees reach only their own leads, partners their own and
 * their team's; operators, HR and admins reach all.
 */
const assert = require('assert');
const db = require('../config/database');

const calls = [];
let ownedLead = false;
db.query = async (text, values = []) => {
  calls.push({ text, values });
  if (text.includes('COUNT(DISTINCT l.id)')) return { rows: [{ count: '0' }] };
  if (text.startsWith('SELECT 1 FROM leads l')) return { rows: ownedLead ? [{}] : [] };
  return { rows: [] };
};
const { listLeads, requireLeadAccess } = require('../modules/crm/lead.controller.js');

const USER_ID = '00000000-1111-2222-3333-444444444444';
const run = async (user, params = {}) => {
  calls.length = 0;
  const res = { status() { return this; }, json() { return this; } };
  await listLeads({ user: { id: USER_ID, ...user }, query: params, headers: {} }, res, (err) => { if (err) throw err; });
  const leadQueries = calls.filter((c) => c.text.includes('FROM leads l'));
  assert.strictEqual(leadQueries.length, 2, 'count and list queries');
  leadQueries.forEach(({ text, values }) => {
    const highest = Math.max(0, ...[...text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
    assert.strictEqual(highest, values.length, 'every placeholder has a value');
  });
  return leadQueries;
};
const isScoped = (queries) => queries.every((q) => q.text.includes('l.created_by = $1::uuid') && q.values[0] === USER_ID);

(async () => {
  for (const designation of [undefined, '', 'Telecaller', 'Sales Executive', 'Team Leader', 'Trainer']) {
    assert(isScoped(await run({ role: 'EMPLOYEE', designation })), `${designation || 'no designation'} must be limited`);
  }
  const filtered = await run({ role: 'employee', designation: 'Telecaller' }, { status: 'pending', search: 'asha', from_date: '2026-12-01' });
  assert(isScoped(filtered), 'filters must not remove the limit');

  for (const designation of ['Administrative Operator', 'PAN Checker', 'QD_OPERATOR', 'Operational Head', 'Backend', 'HR', 'HR Manager',
    'Administrative Sales Executive', 'Card Activation', 'Digital Curable', 'KYC Operator']) {
    assert((await run({ role: 'EMPLOYEE', designation })).every((q) => !q.text.includes('l.created_by')), `${designation} keeps the full list`);
  }
  for (const role of ['TELECALLER', 'SOMETHING_NEW', undefined]) {
    assert(isScoped(await run({ role })), `${role} is not staff, so it must be limited`);
  }
  for (const role of ['ADMIN', 'SUPER_ADMIN', 'HR', 'SENIOR_HR', 'OPERATIONS_HEAD']) {
    assert((await run({ role })).every((q) => !q.text.includes('l.created_by')), `${role} keeps the full list`);
  }
  const partner = await run({ role: 'PARTNER' });
  assert(partner.every((q) => q.text.includes('partner_team_relationships')), 'partner scope is unchanged');

  // Single leads: the same rule, answered before the route's own code runs
  const LEAD_ID = '99999999-1111-2222-3333-444444444444';
  const open = async (user, { owned = false, id = LEAD_ID } = {}) => {
    let status = null, passed = false;
    calls.length = 0;
    const res = { status(code) { status = code; return this; }, json() { return this; } };
    ownedLead = owned;
    await requireLeadAccess({ user: { id: USER_ID, ...user }, params: { id } }, res, (err) => { if (err) throw err; passed = true; });
    return { status, passed, check: calls.find((c) => c.text.includes('FROM leads l')) };
  };
  for (const user of [{ role: 'EMPLOYEE', designation: 'Telecaller' }, { role: 'PARTNER' }, { role: 'TEAM_MEMBER' }]) {
    const denied = await open(user);
    assert(!denied.passed && denied.status === 404, `${user.role} must not reach another person's lead`);
    assert.strictEqual(denied.check.values[0], LEAD_ID);
    const highest = Math.max(...[...denied.check.text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
    assert.strictEqual(highest, denied.check.values.length, 'every placeholder has a value');
    assert((await open(user, { owned: true })).passed, `${user.role} reaches their own lead`);
    assert.strictEqual((await open(user, { owned: true, id: 'abc' })).status, 404, 'an invalid id is not found');
  }
  for (const user of [{ role: 'ADMIN' }, { role: 'SUPER_ADMIN' }, { role: 'EMPLOYEE', designation: 'PAN Checker' }, { role: 'EMPLOYEE', designation: 'HR' }]) {
    assert((await open(user)).passed, `${user.designation || user.role} reaches every lead`);
  }

  // Every /:id route is either admin-only or has the check
  const router = require('../modules/crm/lead.routes.js');
  const idRoutes = router.stack.filter((l) => l.route?.path.startsWith('/:id'));
  assert.strictEqual(idRoutes.length, 14);
  const source = require('fs').readFileSync(require.resolve('../modules/crm/lead.routes.js'), 'utf8');
  source.split('\n').filter((l) => l.includes("'/:id")).forEach((line) => {
    assert(line.includes("roleCheck('ADMIN', 'SUPER_ADMIN')") || line.includes('ctrl.requireLeadAccess'), `unprotected route: ${line}`);
  });

  console.log('PASS - lead access scope');
  process.exit(0);
})().catch((err) => { console.error('FAIL -', err.message); process.exit(1); });
