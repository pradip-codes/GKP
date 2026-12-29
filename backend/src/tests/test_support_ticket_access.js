// Run: node src/tests/test_support_ticket_access.js   (no database)
const assert = require('assert');
const db = require('../config/database');

const tickets = {
  mine: { id: 'mine', created_by: 'emp-1', partner_id: null, status: 'resolved', replies: [] },
  colleague: { id: 'colleague', created_by: 'emp-2', partner_id: null, status: 'open', replies: [] },
  partner: { id: 'partner', created_by: null, partner_id: 'p-1', status: 'open', replies: [] },
  website: { id: 'website', created_by: null, partner_id: null, status: 'open', replies: [] },
};
let calls = [];
db.query = async (text, values = []) => {
  calls.push({ text, values });
  if (text.includes('FROM partner_profiles WHERE user_id')) return { rows: values[0] === 'partner-user' ? [{ id: 'p-1' }] : [] };
  if (text.includes('UPDATE support_tickets')) return { rows: [{ replies: JSON.parse(values[0]), status: values[1] }] };
  if (text.includes('FROM support_tickets') && /WHERE (t\.)?id = \$1/.test(text)) return { rows: tickets[values[0]] ? [tickets[values[0]]] : [] };
  if (text.includes('INSERT INTO support_tickets')) return { rows: [{ id: 'new' }] };
  return { rows: [] };
};
const ctrl = require('../modules/support/support.controller.js');

const call = async (fn, user, id, body = {}) => {
  calls = [];
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await fn({ user, params: { id }, body, headers: {} }, res, (e) => { throw e; });
  return res;
};
const employee = { id: 'emp-1', role: 'EMPLOYEE' };
const hr = { id: 'hr-1', role: 'HR' };
const partner = { id: 'partner-user', role: 'PARTNER' };
const admin = { id: 'admin-1', role: 'ADMIN' };

(async () => {
  for (const [user, allowed] of [[employee, ['mine']], [hr, []], [partner, ['partner']], [admin, Object.keys(tickets)]]) {
    for (const id of Object.keys(tickets)) {
      const expected = allowed.includes(id) ? 200 : 403;
      assert.strictEqual((await call(ctrl.getTicketDetail, user, id)).code, expected, `${user.role} opens ${id}`);
      assert.strictEqual((await call(ctrl.addReply, user, id, { message: 'hello' })).code, expected, `${user.role} replies to ${id}`);
      if (expected === 403) assert(!calls.some((c) => c.text.includes('UPDATE')), 'a refused reply is not saved');
    }
    await call(ctrl.listTickets, user);
    const list = calls.find((c) => c.text.includes('FROM support_tickets'));
    if (user === admin) assert(!list.text.includes('WHERE'));
    else assert(list.text.includes('WHERE t.partner_id = $1 OR t.created_by = $2') && list.values[1] === user.id);
  }

  const own = (await call(ctrl.addReply, employee, 'mine', { message: 'still broken' })).body.data;
  assert.strictEqual(own.replies[0].sender, 'partner', 'an employee does not answer as the support team');
  assert.strictEqual(own.status, 'open', 'a reply reopens a resolved ticket');
  assert.strictEqual((await call(ctrl.addReply, admin, 'mine', { message: 'done' })).body.data.replies[0].sender, 'admin');

  await call(ctrl.createTicket, employee, undefined, { subject: 'a', description: 'b' });
  const insert = calls.find((c) => c.text.includes('INSERT INTO support_tickets'));
  assert(insert.text.includes('created_by') && insert.values[8] === 'emp-1');
  console.log('PASS support ticket access');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
