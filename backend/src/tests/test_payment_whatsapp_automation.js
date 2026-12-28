/**
 * Automatic WhatsApp messages for commissions, incentives and withdrawals.
 * Database and Meta API are mocked: nothing is written or sent.
 */
process.env.WHATSAPP_ACCESS_TOKEN = 'test-token';
process.env.WHATSAPP_PHONE_NUMBER_ID = '12345';
const assert = require('assert');
const axios = require('axios');
const db = require('../config/database');

const templates = {};
let posts = [], ledger = null, withdrawal = null, linked = true, policyOff = null, lookups = 0;
axios.post = async (url, body) => {
  assert.ok(url.includes('graph.facebook.com'), url);
  posts.push(body);
  return { data: { messages: [{ id: 'wamid.test' }] } };
};
db.query = async (sql, params = []) => {
  if (sql.includes('INSERT INTO whatsapp_templates')) {
    templates[params[0]] = { id: params[0], template_name: params[0], template_category: params[1], body: params[2],
      variables: JSON.parse(params[3]), sample_values: JSON.parse(params[4]), language: 'en', meta_template_name: params[0] };
    return { rows: [] };
  }
  if (sql.includes("meta_status = 'APPROVED'")) return { rows: linked ? [{}] : [] };
  if (sql.includes('FROM whatsapp_templates')) return { rows: templates[params[0]] ? [templates[params[0]]] : [] };
  if (sql.includes('FROM wallet_ledger l')) { lookups += 1; return { rows: ledger ? [ledger] : [] }; }
  if (sql.includes('FROM wallet_withdrawals wr')) return { rows: withdrawal ? [withdrawal] : [] };
  if (sql.includes('FROM whatsapp_message_policies')) return { rows: params[0] === policyOff ? [{}] : [] };
  if (sql.includes('INSERT INTO whatsapp_messages')) return { rows: [{ id: 'm1', status: params[22] }] };
  return { rows: [] };
};
db.getClient = async () => ({ query: db.query, release() {} });

const payment = require('../modules/whatsapp/whatsapp.payment.service');
payment.LOOKUP_DELAYS_MS.splice(0, 3, 5, 30, 60);
const { encrypt } = require('../utils/helpers/crypto');

const keepAlive = setInterval(() => {}, 1000); // the service's own timers do not hold the process open
const sent = async (work) => { posts = []; lookups = 0; await work(); return posts.map(p => [p.template.name, ...p.template.components[0].parameters.map(x => x.text)]); };

(async () => {
  await require('../database/migrations/migrate_whatsapp').migrateWhatsApp();
  const names = ['commission_on_hold', 'commission_credited', 'commission_rejected', 'incentive_credited', 'withdrawal_requested',
    'withdrawal_approved', 'withdrawal_paid', 'withdrawal_rejected', 'withdrawal_failed'];
  for (const name of names) {
    const t = templates[name];
    assert.deepStrictEqual([...t.body.matchAll(/{{(\w+)}}/g)].map(m => m[1]), t.variables, name);
    assert.ok(t.variables.every(v => t.sample_values[v]), name);
  }
  console.log('PASS - all 9 templates are seeded with their variables in message order');

  ledger = { status: 'Pending Approval', credit: '1500.00', partner_id: 'p', application_id: 'a', name: 'Amit Sharma', mobile: '9876543210', app_number: 'APP1', product_name: 'HDFC Card', available_balance: '8250.50' };
  assert.deepStrictEqual(await sent(() => payment.notifyLedgerEntry('commission_on_hold', 'l')), [['commission_on_hold', 'Amit Sharma', '1,500', 'HDFC Card', 'APP1']]);
  ledger.status = 'Released';
  assert.deepStrictEqual(await sent(() => payment.notifyLedgerEntry('commission_credited', 'l')), [['commission_credited', 'Amit Sharma', '1,500', 'HDFC Card', 'APP1', '8,250.5']]);
  assert.deepStrictEqual(await sent(() => payment.notifyLedgerEntry('incentive_credited', 'l')), [['incentive_credited', 'Amit Sharma', '1,500', 'HDFC Card', 'APP1', '8,250.5']]);
  ledger.status = 'Hold Released';
  assert.deepStrictEqual(await sent(() => payment.notifyLedgerEntry('commission_on_hold', 'l')), []);
  ledger.status = 'Rejected';
  assert.deepStrictEqual(await sent(() => payment.notifyLedgerEntry('commission_rejected', 'l', { reason: 'Cancelled by bank.' })), [['commission_rejected', 'Amit Sharma', '1,500', 'APP1', 'Cancelled by bank']]);
  console.log('PASS - commission and incentive messages carry the saved amounts; an immediate release sends one message');

  ledger = null;
  assert.deepStrictEqual(await sent(() => payment.notifyLedgerEntry('commission_credited', 'l')), []);
  assert.strictEqual(lookups, 3);
  console.log('PASS - a rolled-back entry is never announced');

  const wr = { amount: '5000.00', tds_amount: '100.00', net_amount: '4900.00', partner_id: 'p', name: 'Amit Sharma', mobile: '9876543210', account_number: encrypt('123456784321'), utr: 'UTR1' };
  const run = (event, status, more) => { withdrawal = { ...wr, status, ...more }; return sent(() => payment.notifyWithdrawal(event, 'w')); };
  assert.deepStrictEqual(await run('withdrawal_requested', 'pending'), [['withdrawal_requested', 'Amit Sharma', '5,000', '100', '4,900']]);
  assert.deepStrictEqual(await run('withdrawal_approved', 'approved'), [['withdrawal_approved', 'Amit Sharma', '5,000', '4,900', '4321']]);
  assert.deepStrictEqual(await run('withdrawal_paid', 'transferred'), [['withdrawal_paid', 'Amit Sharma', '5,000', '4,900', '4321', 'UTR1']]);
  assert.ok(!JSON.stringify(posts).includes('12345678'), 'only the last 4 digits may be sent');
  assert.deepStrictEqual(await run('withdrawal_rejected', 'rejected', { rejection_reason: 'Wrong details' }), [['withdrawal_rejected', 'Amit Sharma', '5,000', 'Wrong details']]);
  assert.deepStrictEqual(await run('withdrawal_failed', 'failed', { failure_reason: null }), [['withdrawal_failed', 'Amit Sharma', '5,000', 'Not specified']]);
  assert.deepStrictEqual(await run('withdrawal_paid', 'processing'), []);
  assert.deepStrictEqual(await run('withdrawal_paid', 'transferred', { account_number: null }), []);
  console.log('PASS - withdrawal messages match the request and show only the last 4 bank digits');

  linked = false;
  assert.deepStrictEqual(await run('withdrawal_requested', 'pending'), []);
  linked = true; policyOff = 'Payment & Wallet';
  assert.deepStrictEqual(await run('withdrawal_requested', 'pending'), []);
  console.log('PASS - nothing is sent before Meta approval or when the policy is off');
  clearInterval(keepAlive);
  process.exit(0);
})().catch(err => { console.error('FAIL', err); process.exit(1); });
