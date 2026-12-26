/**
 * Automatic WhatsApp messages for partner leads, invitations and registrations.
 * Database and Meta API are mocked: nothing is written or sent.
 */
process.env.FRONTEND_URL = 'https://gharkapaisa.in';
process.env.WHATSAPP_ACCESS_TOKEN = 'test-token';
process.env.WHATSAPP_PHONE_NUMBER_ID = '12345';
const assert = require('assert');
const axios = require('axios');
const db = require('../config/database');

let posts = [], saved = [], optedOut = false, metaError = null, templates = {};
axios.post = async (url, body) => {
  if (url.includes('graph.facebook.com')) {
    if (metaError) { const e = new Error('meta'); e.response = { data: { error: metaError } }; throw e; }
    posts.push(body);
    return { data: { messages: [{ id: 'wamid.real' }] } };
  }
  return { data: {} };
};

const row = (sql, params = []) => {
  if (sql.includes('INSERT INTO whatsapp_templates')) {
    templates[params[0]] = { id: params[0], template_name: params[0], template_category: params[1], body: params[2],
      variables: JSON.parse(params[3]), language: 'en', meta_template_name: params[7] };
    return [];
  }
  if (sql.includes('FROM whatsapp_templates')) return templates[params[0]] ? [templates[params[0]]] : [];
  if (sql.includes('FROM whatsapp_consents')) return optedOut ? [{}] : [];
  if (sql.includes('INSERT INTO whatsapp_messages')) {
    const m = { id: 'm1', status: params[22], failure_reason: params[23], params };
    saved.push(m);
    return [m];
  }
  if (sql.includes('FROM products')) return [{ id: 'prod', is_active: true, name: 'Axis Card', partner_url: 'https://bank.example/apply', direct_process_link: 'https://bank.example/direct' }];
  if (sql.includes('INSERT INTO customers')) return [{ id: 'cust' }];
  if (sql.includes('INSERT INTO leads')) return [{ id: 'lead', customer_id: 'cust', mobile: '9876543210' }];
  if (sql.includes('INSERT INTO applications')) return [{ id: 'app', app_number: 'APP1' }];
  if (sql.includes('INSERT INTO users')) return [{ id: 'newuser' }];
  if (sql.includes('INSERT INTO partner_profiles')) return [{ id: 'newpartner' }];
  if (sql.includes('nextval')) return [{ nextval: '10025' }];
  if (/FROM (applications|leads|users|blacklist|registration_logs)\b/.test(sql)) return [];
  if (sql.includes('FROM partner_profiles')) return [{ id: 'partner', partner_code: 'AG1', first_name: 'Pooja', last_name: 'Verma', allow_team_creation: true }];
  return [];
};
db.query = async (s, p) => ({ rows: row(s, p) });
db.getClient = async () => ({ query: async (s, p) => ({ rows: row(s, p) }), release() {} });

const email = require('../services/email/email.service');
for (const k of Object.keys(email)) if (/^send/.test(k)) email[k] = async () => ({});

const call = async (handler, body, user) => {
  posts = []; saved = [];
  const out = { code: 200 };
  const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
  const req = { body, user, params: {}, headers: {}, socket: {}, query: {}, get: () => undefined, protocol: 'https' };
  await handler(req, res, e => { throw e; });
  await new Promise(r => setTimeout(r, 50)); // WhatsApp is sent in the background
  return out;
};
const params = () => posts[0].template.components[0].parameters.map(p => p.text);

(async () => {
  await require('../database/migrations/migrate_whatsapp').migrateWhatsApp();
  const { createLead } = require('../modules/crm/lead.controller');
  const { addTeamMember } = require('../modules/partner/partner.controller');
  const { sendInvite } = require('../modules/team/team.controller');
  const { register } = require('../modules/auth/controller');
  const partner = { id: 'u1', role: 'PARTNER' };
  const lead = { product_id: 'prod', customer_name: 'Rahul Patil', mobile: '9876543210' };

  for (const process_type of ['lead_punching', 'linked_share', 'direct_bank', 'physical_process', 'co_browsing']) {
    const out = await call(createLead, { ...lead, process_type }, partner);
    assert.strictEqual(out.code, 201, `${process_type}: ${JSON.stringify(out.body)}`);
    assert.strictEqual(posts.length, 1, process_type);
    assert.strictEqual(posts[0].type, 'template');
    assert.strictEqual(posts[0].template.name, 'partner_lead_created');
    assert.strictEqual(posts[0].to, '919876543210');
    assert.deepStrictEqual(params(), ['Rahul Patil', 'Axis Card', 'APP1', 'https://gharkapaisa.in/track?app_number=APP1']);
    assert.strictEqual(saved[0].status, 'SENT');
  }
  console.log('PASS - every lead process type messages the customer once');

  const { submitPartnerApplication } = require('../modules/crm/application.controller');
  const productsPageLead = { ...lead, full_name: lead.customer_name, process_type: 'lead_punching' };
  const applied = await call(submitPartnerApplication, productsPageLead, partner);
  assert.strictEqual(applied.code, 200, JSON.stringify(applied.body));
  assert.strictEqual(posts.length, 1);
  assert.deepStrictEqual(params(), ['Rahul Patil', 'Axis Card', 'APP1', 'https://gharkapaisa.in/track?app_number=APP1']);
  await call(submitPartnerApplication, { ...productsPageLead, is_draft: true }, partner);
  assert.strictEqual(posts.length, 0);
  console.log('PASS - Products page leads message the customer, drafts do not');

  await call(createLead, lead, { id: 'u2', role: 'EMPLOYEE' });
  assert.strictEqual(posts.length, 0);
  await call(createLead, { ...lead, mobile: '0000000000' }, partner);
  assert.strictEqual(posts.length, 0);
  optedOut = true;
  await call(createLead, lead, partner);
  assert.strictEqual(posts.length, 0);
  optedOut = false;
  console.log('PASS - staff leads, placeholder numbers and opted-out customers are skipped');

  metaError = { code: 190, type: 'OAuthException', message: 'token expired' };
  const failedSend = await call(createLead, lead, partner);
  assert.strictEqual(failedSend.code, 201);
  assert.strictEqual(saved[0].status, 'FAILED');
  metaError = null;
  console.log('PASS - expired token is recorded as FAILED and the lead still succeeds');

  const invite = { name: 'Amit Sharma', email: 'amit@example.com', mobile: '9876543211' };
  let out = await call(addTeamMember, { ...invite, password: 'Secret-Temp-1' }, partner);
  assert.strictEqual(out.code, 201, JSON.stringify(out.body));
  assert.strictEqual(posts[0].template.name, 'partner_invitation');
  assert.deepStrictEqual(params(), ['Amit Sharma', 'Pooja Verma', out.body.data.invite_link]);
  assert.ok(!JSON.stringify([posts, saved]).includes('Secret-Temp-1'), 'password must not be sent');
  out = await call(sendInvite, invite, partner);
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(params()[2], out.body.data.invite_url);
  await call(sendInvite, { name: 'A', email: 'a@example.com' }, partner);
  assert.strictEqual(posts.length, 0);
  console.log('PASS - both invite forms message the invitee, without the password');

  out = await call(register, { ...invite, first_name: 'Amit', last_name: 'Sharma', account_number: '123456789' });
  assert.strictEqual(out.code, 201, JSON.stringify(out.body));
  assert.strictEqual(posts.length, 1);
  assert.strictEqual(posts[0].template.name, 'partner_registration_welcome');
  assert.strictEqual(params()[1], out.body.data.partner_code);
  console.log('PASS - new registration gets a welcome message');
  process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
