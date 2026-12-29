/**
 * Insurance module: policy validation, access scope, masking and the products / insurance controllers (database mocked).
 * Run: node src/tests/test_insurance_module.js
 */
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@127.0.0.1:1/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

// Mocked before the controllers load: every query is recorded, answers come from `respond`
const calls = [];
let respond = () => [];
const db = require('../config/database');
db.query = async (sql, params = []) => {
  calls.push({ sql, params });
  const rows = respond(sql, params) || [];
  return { rows, rowCount: rows.length };
};
let client = null; // the transaction client of the test that needs one
db.getClient = async () => client;

const s3 = require('../services/aws/s3.service'); // no file leaves the test
const uploads = [];
s3.uploadToS3 = async (buffer, name, folder) => { uploads.push({ buffer, name, folder }); return { key: `${folder}/new.pdf`, url: 'x' }; };
s3.getSignedDownloadUrl = async (key, seconds) => `https://signed.test/${key}?expires=${seconds}`;

const ins = require('../modules/crm/insurance.service');
const insCtrl = require('../modules/crm/insurance_application.controller');
const products = require('../modules/products/controller');
const whatsapp = require('../modules/whatsapp/whatsapp.controller');
const applications = require('../modules/crm/application.controller');
const superAdmin = require('../modules/super-admin/controller');

let passed = 0;
const test = async (name, fn) => { calls.length = 0; respond = () => []; await fn(); passed++; console.log(`  ok - ${name}`); };
const run = async (handler, req) => {
  const out = { status: 200, body: null };
  const res = {
    status(code) { out.status = code; return res; }, json(body) { out.body = body; return res; }, setHeader() {}, set() { return res; }, send() { return res; }, end() { return res; }
  };
  await handler({ query: {}, params: {}, body: {}, headers: {}, ip: '127.0.0.1', get: () => '', ...req }, res, (err) => { if (err) throw err; });
  return out;
};
/** Highest $n in the SQL must equal the number of parameters, with no gaps. */
const checkPlaceholders = ({ sql, params }) => {
  const used = new Set([...sql.matchAll(/\$(\d+)/g)].map(m => Number(m[1])));
  assert.deepStrictEqual([...used].sort((a, b) => a - b), params.map((_, i) => i + 1), 'placeholders and parameters differ');
};

const product = {
  id: 'p1', category: 'insurance', sub_category: 'Health Insurance', is_active: true,
  policy_type: ['Individual', 'Family Floater'], policy_tenure: ['1 Year', '2 Years'], sum_insured_options: [500000, 1000000]
};
const base = { process_type: 'lead_punching', pan_number: 'abcde1234f', policy_type: 'Individual', sum_insured: 500000, policy_tenure: '1 Year' };
const floater = {
  ...base, policy_type: 'Family Floater', gender: 'Male', marital_status: 'Married',
  family_members: { spouse: { name: 'Asha', age: 30 }, children: [{ type: 'Son', name: 'Ravi', age: 0 }] }
};
const submit = (body, p = product) => ins.validateInsuranceSubmission(p, body);

const SUPER = { id: 'u-super', role: 'SUPER_ADMIN' };
const PARTNER = { id: 'u-partner', role: 'PARTNER' };
const EMPLOYEE = { id: 'u-emp', role: 'EMPLOYEE', designation: 'Telecaller' };
const SALES = { id: 'u-sales', role: 'ADMIN', designation: 'Administrative Sales Executive' };
const OPERATOR = { id: 'u-op', role: 'ADMIN', designation: 'Administrative Operator' };

(async () => {
  console.log('Insurance module');

  await test('type is recognised for all five types and never for cards or loans', () => {
    assert.deepStrictEqual(ins.INSURANCE_TYPE_NAMES.map(n => ins.getInsuranceTypeSlug({ category: 'insurance', sub_category: n })), ins.INSURANCE_TYPE_SLUGS);
    assert.strictEqual(ins.getInsuranceTypeSlug({ category: 'insurance', sub_category: 'Motor Car' }), 'motor-insurance');
    assert.strictEqual(ins.getInsuranceTypeSlug({ category: 'credit_card', sub_category: 'Health Insurance' }), null);
    assert.strictEqual(ins.getInsuranceTypeSlug({ category: 'personal_loan' }), null);
  });

  await test('type falls back to the policy name; web and server agree', async () => {
    const web = await import(pathToFileURL(path.resolve(__dirname, '../../../frontend/src/utils/insuranceConfig.js')).href);
    for (const [name, slug, sub] of [
      ['HDFC ERGO HEALTH INSURANCE', 'health-insurance'],
      ['HDFC ERGO HEALTH INSURANCE', 'health-insurance', 'General Insurance'], // unknown types used to be saved as General
      ['Star Long Term Health Cover', 'health-insurance'],
      ['Royal Lifeline Health', 'health-insurance'],
      ['HDFC Life Click 2 Protect Term Plan', 'term-insurance'],
      ['LIC Whole Life Policy', 'life-insurance'],
      ['Bajaj Allianz Car Insurance', 'motor-insurance'],
      ['Two Wheeler Cover', 'motor-insurance'],
      ['ICICI Lombard Bike Policy', 'motor-insurance'],
      ['Care Secure', 'general-insurance'],
      ['Tata AIG General Insurance', 'general-insurance'],
      ['Any Health Name', 'motor-insurance', 'Motor Insurance'] // the type field wins over the name
    ]) {
      for (const key of ['name', 'product_name', 'policy_name']) {
        const row = { category: 'insurance', sub_category: sub || null, [key]: name };
        assert.strictEqual(ins.getInsuranceTypeSlug(row), slug, `server: ${name}`);
        assert.strictEqual(web.getInsuranceTypeSlug(row), slug, `web: ${name}`);
      }
    }
    for (const [i, title] of ins.INSURANCE_TYPE_NAMES.entries()) {
      const slug = web.getInsuranceTypeSlug({ category: 'insurance', insurance_type: title });
      assert.strictEqual(slug, ins.INSURANCE_TYPE_SLUGS[i]);
      assert.strictEqual(web.getInsuranceTypeTitle(slug), title);
    }
  });

  await test('details entered while a policy was taken for General stay visible', () => {
    assert.deepStrictEqual(ins.readRemarkDetails({ health_customer_details: null, general_customer_details: { a: '1' } }, 'health-insurance'), { a: '1' });
    assert.deepStrictEqual(ins.readRemarkDetails({ health_customer_details: { b: '2' }, general_customer_details: { a: '1' } }, 'health-insurance'), { b: '2' });
    assert.deepStrictEqual(ins.readRemarkDetails(undefined, 'health-insurance'), {});
  });

  await test('insurance access is saved, confirmed and returned when the modal opens again', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    let stored = false;
    let ignoreWrite = false;
    const answer = (sql, params = []) => {
      if (/UPDATE users SET has_insurance/.test(sql)) { if (!ignoreWrite) stored = params[0]; return [{ has_insurance: stored }]; }
      if (/has_insurance/.test(sql) && /FROM users/.test(sql)) return [{ has_insurance: stored }];
      return /FROM users WHERE id::text/.test(sql) ? [{ id, role: 'ADMIN', designation: 'Administrative Operator' }] : [];
    };
    respond = answer;
    const statements = [];
    client = { query: async (sql, params) => { statements.push(sql); return { rows: answer(sql, params) }; }, release() {} };
    try {
      const save = (has_insurance) => run(superAdmin.updateAdminBanks, { user: SUPER, params: { id }, body: { category_assignments: [], bank_ids: [], has_insurance } });
      const reopen = async () => (await run(superAdmin.getAdminBanks, { user: SUPER, params: { id } })).body;
      for (const flag of [true, false, true]) {
        const saved = await save(flag);
        assert.deepStrictEqual([saved.status, saved.body.data.has_insurance], [200, flag]);
        const opened = await reopen();
        assert.deepStrictEqual([opened.has_insurance, opened.data], [flag, []]);
      }
      assert.strictEqual((await save(undefined)).status, 200); // callers that send banks only leave it unchanged
      assert.strictEqual((await reopen()).has_insurance, true);
      ignoreWrite = true;
      statements.length = 0;
      assert.strictEqual((await save(false)).status, 500); // never reported as saved when it was not
      assert.ok(statements.includes('ROLLBACK') && !statements.includes('COMMIT'));
    } finally { client = null; }
  });

  await test('edit form keeps the category of every bank and saves insurance access', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    const bankId = '66666666-6666-4666-8666-666666666666';
    respond = (sql) => {
      if (/FROM banks WHERE id/.test(sql)) return [{ id: bankId }];
      return /FROM users WHERE id::text/.test(sql) ? [{ id, role: 'ADMIN', designation: 'Administrative Operator' }] : [];
    };
    for (const category of ['personal_loan', 'business_loan', 'loc_eoc', 'credit_card']) {
      calls.length = 0;
      const out = await run(superAdmin.updateAdmin, { user: SUPER, params: { id }, body: { category_assignments: [{ category, bank_id: bankId }], has_insurance: true } });
      assert.strictEqual(out.status, 200);
      assert.strictEqual(calls.find(c => /INSERT INTO admin_bank_assignments/.test(c.sql)).params[2], category);
      assert.deepStrictEqual(calls.find(c => /UPDATE users SET has_insurance/.test(c.sql)).params, [true, id]);
    }
  });

  await test('applications list: insurance access adds all insurance applications; without a bank nothing else', async () => {
    const id = '55555555-5555-4555-8555-555555555555';
    const bank = { bank_id: '66666666-6666-4666-8666-666666666666', category: 'credit_card', short_code: 'SBI', name: 'SBI Card' };
    const only = ` AND ${ins.INSURANCE_APP_SQL}`;
    const listSQL = async (user, banks) => {
      calls.length = 0;
      respond = (sql) => (/FROM admin_bank_assignments aba/.test(sql) ? banks : []);
      const out = await run(applications.listApplications, { user: { ...user, id: require('crypto').randomUUID() }, query: {} });
      assert.strictEqual(out.status, 200);
      return calls.filter(c => /\) combined/.test(c.sql)).map(c => c.sql);
    };
    for (const designation of [undefined, 'Operational Head', 'Administrative Operator', 'Administrative Sales Executive', 'PAN Checker', 'QD Operator', 'Remark Operator',
      'KYC Operator', 'Final Status Operator', 'Card Activation Operator', 'Querable Operator', 'Physical Curable Operator', 'Digital Curable Operator']) {
      const user = { id, role: 'ADMIN', designation, has_insurance: true };
      const alone = await listSQL(user, []);
      assert.ok(alone.length >= 2 && alone.every(sql => sql.includes(only)), `${designation}: insurance only`);
      const withBank = await listSQL(user, [bank]);
      assert.ok(withBank.length >= 2 && withBank.every(sql => sql.includes(` OR ${ins.INSURANCE_APP_SQL})`) && !sql.includes(only)), `${designation}: banks and insurance`);
      const withoutFlag = await listSQL({ ...user, has_insurance: false }, [bank]);
      assert.ok(withoutFlag.every(sql => !sql.includes(ins.INSURANCE_APP_SQL)), `${designation}: no flag, no change`);
    }
  });

  await test('insurance page: a linked record is listed under its policy type', async () => {
    const policies = [{ id: 'h1', name: 'HDFC ERGO HEALTH INSURANCE', category: 'insurance' }, { id: 'g1', name: 'Home Cover', category: 'insurance' }];
    respond = (sql) => (/FROM products/.test(sql) ? policies : /COUNT/.test(sql) ? [{ count: '0' }] : []);
    await run(insCtrl.listInsuranceApplications, { user: SUPER, query: { insurance_type_slug: 'health-insurance' } });
    const list = calls.find(c => /ia\.\*/.test(c.sql));
    checkPlaceholders(list);
    assert.deepStrictEqual(list.params.slice(0, 3), [['h1', 'g1'], ['h1'], ['health-insurance']]);

    // An operator limited to types: the page and changes to a record stay inside them
    const motorOnly = { ...SALES, has_insurance: true, insurance_types: ['motor-insurance'] };
    calls.length = 0;
    await run(insCtrl.listInsuranceApplications, { user: motorOnly, query: { insurance_type_slug: 'health-insurance' } });
    assert.deepStrictEqual(calls.find(c => /ia\.\*/.test(c.sql)).params.slice(1, 3), [[], []]);
    calls.length = 0;
    const id = '11111111-1111-4111-8111-111111111111';
    respond = (sql) => (/FROM products/.test(sql) ? policies : []);
    assert.strictEqual((await run(insCtrl.updateInsurancePolicy, { user: motorOnly, params: { id }, body: { remarks: 'x' } })).status, 403);
    assert.ok(!calls.some(c => /UPDATE insurance_applications/.test(c.sql)));
  });

  await test('insurance access can be limited to types', async () => {
    const health = { ...SALES, has_insurance: true, insurance_types: ['health-insurance'] };
    assert.deepStrictEqual([ins.getAllowedInsuranceTypes(health), ins.getAllowedInsuranceTypes({ has_insurance: true })], [['health-insurance'], null]);
    assert.strictEqual(ins.insuranceProductSQL({ insurance_types: [] }), '1=0'); // never "every type"
    assert.strictEqual(ins.insuranceAccessSQL({ has_insurance: true }), ins.INSURANCE_APP_SQL);
    assert.ok(ins.insuranceAccessSQL(health).includes("IN ('health-insurance')"));
    for (const [category, sub_category, expected] of [['insurance', 'Health Insurance', true], ['insurance', 'Motor Insurance', false]]) {
      respond = (sql) => (/FROM products/.test(sql) ? [{ name: 'Plan', category, sub_category }] : []);
      assert.strictEqual(await ins.canAccessInsuranceApplication(db.query, health, { id: 'a1', product_id: 'p1' }), expected);
    }
    respond = () => [];
    assert.deepStrictEqual(ins.readInsuranceAccess({ has_insurance: true, insurance_types: ['motor-insurance'] }), { has: true, types: ['motor-insurance'] });
    assert.deepStrictEqual(ins.readInsuranceAccess({ has_insurance: true, insurance_types: ins.INSURANCE_TYPE_SLUGS }), { has: true, types: null });
    assert.deepStrictEqual(ins.readInsuranceAccess({ has_insurance: false, insurance_types: ['motor-insurance'] }), { has: false, types: null });
    assert.deepStrictEqual(ins.readInsuranceAccess({}), { has: undefined });
    assert.ok(ins.readInsuranceAccess({ has_insurance: true, insurance_types: [] }).error);
    assert.ok(ins.readInsuranceAccess({ insurance_types: ["x' OR 1=1"] }).error);
  });

  await test('product needs at least one known policy type', () => {
    assert.ok(ins.validateProductPolicy({ policy_type: [] }, true).error);
    assert.ok(ins.validateProductPolicy({}, true).error);
    assert.ok(ins.validateProductPolicy({ policy_type: ['Group'] }, true).error);
    assert.deepStrictEqual(ins.validateProductPolicy({ policy_type: '["Family Floater"]' }, true).data.policy_type, ['Family Floater']);
    assert.strictEqual(ins.validateProductPolicy({}, false).data.policy_type, null);
    assert.ok(ins.validateProductPolicy({ policy_type: [] }, false).error);
  });

  await test('apply form: valid individual and family floater', () => {
    const one = submit(base).data;
    assert.deepStrictEqual([one.pan_number, one.policy_type, one.sum_insured, one.family_members], ['ABCDE1234F', 'Individual', 500000, null]);
    const family = submit(floater).data;
    assert.strictEqual(family.family_members.spouse.relation, 'Wife');
    assert.strictEqual(submit({ ...floater, gender: 'Female' }).data.family_members.spouse.relation, 'Husband');
    assert.deepStrictEqual(submit({ ...floater, marital_status: 'Single' }).data.family_members.spouse, null);
    assert.deepStrictEqual(submit({ ...floater, family_members: { spouse: { name: 'Asha', age: 30 } } }).data.family_members.children, []);
  });

  await test('apply form: PAN is not required', () => {
    for (const pan_number of [undefined, null, '', '  ']) {
      const { data, error } = submit({ ...floater, pan_number });
      assert.strictEqual(error, undefined);
      assert.strictEqual(data.pan_number, null);
    }
  });

  // Runs a submit handler up to the end of its transaction and returns the statements it sent
  const submitLead = async (handler, body, productRow) => {
    const sent = [];
    const answer = (sql) => {
      if (/FROM products p/.test(sql)) return [productRow];
      if (/^\s*SELECT id FROM customers WHERE mobile/.test(sql)) return [{ id: 'c1' }];
      if (/nextval/.test(sql)) return [{ nextval: 1 }];
      if (/INSERT INTO (leads|applications)/.test(sql)) return [{ id: 'new1', app_number: 'APP1' }];
      if (/partner_profiles/.test(sql)) return [{ id: 'pp1', partner_code: 'P1' }];
      return [];
    };
    respond = answer;
    client = { query: async (sql, params = []) => { sent.push({ sql, params }); const rows = answer(sql); return { rows, rowCount: rows.length }; }, release() {} };
    const out = await run(handler, { user: { ...PARTNER, mobile: '9000000000' }, partner: { id: 'pp1' }, body });
    client = null;
    return { ...out, sent, find: (re) => sent.find(c => re.test(c.sql)) };
  };
  const { pan_number: _pan, ...noPan } = base;

  await test('partner-apply: an insurance lead without PAN is saved with NULL and keeps the PAN of the customer', async () => {
    const body = { product_id: 'p1', full_name: 'Amit Rao', mobile: '9876543210', agree_terms: true, ...noPan };
    const r = await submitLead(applications.submitPartnerApplication, body, product);
    assert.ok(r.find(/^COMMIT/), JSON.stringify(r.body));
    assert.strictEqual(r.find(/INSERT INTO insurance_applications/).params[5], null);
    assert.strictEqual(r.find(/INSERT INTO applications/).params[23], null);
    assert.match(r.find(/UPDATE customers SET/).sql, /pan_number = COALESCE\(\$11, pan_number\)/);
  });

  await test('partner-apply: a card loan keeps the requested amount and tenure in metadata, not in loan_amount', async () => {
    const card = { id: 'p3', category: 'loc_eoc', name: 'HDFC Jumbo Loan', bank_name: 'HDFC Bank', is_active: true };
    const body = { product_id: 'p3', full_name: 'Amit Rao', mobile: '9876543210', agree_terms: true, process_type: 'lead_punching' };
    const r = await submitLead(applications.submitPartnerApplication, { ...body, loan_required_amount: 150000, tenure: '1 Year' }, card);
    assert.ok(r.find(/^COMMIT/), JSON.stringify(r.body));
    const update = r.find(/UPDATE applications SET metadata/);
    checkPlaceholders(update);
    assert.deepStrictEqual(JSON.parse(update.params[0]), { loan_required_amount: 150000, requested_tenure: '1 Year' });
    assert.strictEqual(r.find(/INSERT INTO applications/).params[8], 0);
    const none = await submitLead(applications.submitPartnerApplication, body, card);
    assert.ok(none.find(/^COMMIT/) && !none.find(/UPDATE applications SET metadata/));
    const bad = await submitLead(applications.submitPartnerApplication, { ...body, loan_required_amount: 'abc' }, card);
    assert.strictEqual(bad.status, 400);
    assert.ok(!bad.find(/INSERT INTO applications/));
  });

  await test('partner-apply: an HDFC card still needs a PAN', async () => {
    const card = { id: 'p2', category: 'credit_card', name: 'HDFC Regalia', bank_name: 'HDFC Bank', is_active: true };
    const r = await submitLead(applications.submitPartnerApplication, { product_id: 'p2', full_name: 'Amit Rao', mobile: '9876543210', agree_terms: true, process_type: 'lead_punching' }, card);
    assert.strictEqual(r.status, 400);
    assert.match(r.body.message, /PAN Card/);
    assert.ok(!r.find(/INSERT INTO applications/));
  });

  await test('applications: an insurance lead without PAN keeps the PAN of the customer; cards are saved as before', async () => {
    const customer = { full_name: 'Amit Rao', mobile: '9876543210' };
    const r = await submitLead(applications.submitApplication, { product_id: 'p1', partner_id: 'pp1', customer, ...noPan }, product);
    const update = r.find(/UPDATE customers SET/);
    assert.ok(update, JSON.stringify(r.body));
    assert.match(update.sql, /pan_number=COALESCE\(\$3, pan_number\)/);
    assert.strictEqual(update.params[2], null);
    const card = await submitLead(applications.submitApplication, { product_id: 'p2', partner_id: 'pp1', customer: { ...customer, pan_number: 'ABCDE1234F' } }, { id: 'p2', category: 'credit_card', name: 'Card' });
    assert.match(card.find(/UPDATE customers SET/).sql, /pan_number=\$3,/);
    assert.strictEqual(card.find(/UPDATE customers SET/).params[2], 'ABCDE1234F');
  });

  await test('apply form: every rule is enforced on the server', () => {
    const child = { type: 'Son', name: 'Ravi', age: 3 };
    const family = (extra) => ({ ...floater, family_members: { ...floater.family_members, ...extra } });
    for (const [label, body, p] of [
      ['other process type', { ...base, process_type: 'linked_share' }],
      ['missing process type', { ...base, process_type: undefined }],
      ['bad PAN', { ...base, pan_number: 'ABC1234567' }],
      ['sum assured not offered', { ...base, sum_insured: 999 }],
      ['tenure not offered', { ...base, policy_tenure: '9 Years' }],
      ['policy type not selected by Super Admin', base, { ...product, policy_type: ['Family Floater'] }],
      ['no policy type configured', base, { ...product, policy_type: null }],
      ['inactive policy', base, { ...product, is_active: false }],
      ['no gender', { ...floater, gender: '' }],
      ['no marital status', { ...floater, marital_status: '' }],
      ['married without spouse', family({ spouse: null })],
      ['spouse too young', family({ spouse: { name: 'Asha', age: 12 } })],
      ['four children', family({ children: [child, child, child, child] })],
      ['wrong child type', family({ children: [{ ...child, type: 'Nephew' }] })],
      ['child without age', family({ children: [{ ...child, age: '' }] })]
    ]) assert.ok(submit(body, p).error, `accepted: ${label}`);
    assert.strictEqual(submit(family({ children: [child, child, child] })).data.family_members.children.length, 3);
  });

  await test('remark form: values go to the column of the type; bad dates and types are refused', () => {
    for (const [name, column] of [['Health', 'health'], ['Life', 'life'], ['Term', 'term'], ['General', 'general'], ['Motor', 'motor']]) {
      const { data } = ins.validateRemarkFields({ ...product, sub_category: `${name} Insurance` }, { insurance_details: { nominee_name: 'A', 'bad key;': 'x' } });
      assert.deepStrictEqual(data, { [`${column}_customer_details`]: '{"nominee_name":"A"}' });
    }
    assert.ok(ins.validateRemarkFields(product, { policy_start_date: '2026-02-30' }).error);
    assert.ok(ins.validateRemarkFields(product, { policy_start_date: '2026-02-02', policy_end_date: '2026-02-01' }).error);
    assert.ok(ins.validateRemarkFields({ ...product, policy_type: ['Individual'] }, { policy_type: 'Family Floater' }).error);
    assert.strictEqual(ins.validateRemarkFields(product, {}).data, null);
  });

  await test('linked row is written for insurance only, with matching placeholders', async () => {
    const client = { query: db.query };
    const args = { applicationId: 'a1', submittedBy: 'u1', name: 'N', mobile: '9876543210', policy: submit(floater).data };
    await ins.createLinkedInsuranceApplication(client, { ...args, product: { category: 'credit_card' } });
    assert.strictEqual(calls.length, 0);
    await ins.createLinkedInsuranceApplication(client, { ...args, product });
    checkPlaceholders(calls[0]);
    await ins.saveRemarkFields(client, { product, app: { id: 'a1' }, data: { policy_number: 'P1' }, remarks: 'ok' });
    checkPlaceholders(calls[1]);
  });

  await test('access: super admin all, partner and employee own, sales executive and operator by flag', async () => {
    const scope = (user) => ins.getInsuranceScope(db.query, user);
    assert.strictEqual(await scope(SUPER), 'all');
    assert.strictEqual(await scope(PARTNER), 'own');
    assert.strictEqual(await scope(EMPLOYEE), 'own');
    assert.strictEqual(await scope(SALES), 'none');
    assert.strictEqual(await scope({ ...SALES, has_insurance: true }), 'all');
    assert.strictEqual(await scope({ ...PARTNER, has_insurance: true }), 'own');
    respond = () => [{ ok: 1 }]; // has bank assignments
    assert.strictEqual(await scope(OPERATOR), 'none');
    assert.strictEqual(await scope({ ...OPERATOR, has_insurance: true }), 'all');
  });

  await test('route guard blocks other people\'s insurance applications', async () => {
    const guard = ins.createInsuranceAccessGuard(db.query);
    const id = '11111111-1111-4111-8111-111111111111';
    const attempt = async (user, submittedBy) => {
      respond = (sql) => (/FROM applications a JOIN products/.test(sql) ? [{ id, submitted_by: submittedBy }] : []);
      let next = false;
      let status = 200;
      const res = { status(c) { status = c; return res; }, json() { return res; } };
      await guard({ params: { id }, user }, res, (e) => { if (e) throw e; next = true; });
      return next ? 'next' : status;
    };
    assert.strictEqual(await attempt(PARTNER, 'someone-else'), 403);
    assert.strictEqual(await attempt(PARTNER, PARTNER.id), 'next');
    assert.strictEqual(await attempt(SALES, 'someone-else'), 403);
    respond = () => [];
    let passedOn = false;
    await guard({ params: { id }, user: PARTNER }, {}, () => { passedOn = true; }); // a card application
    assert.ok(passedOn);
  });

  await test('WhatsApp search hides other people\'s insurance applications and keeps cards', async () => {
    const row = (id, category, submitted_by) => ({ id, category, submitted_by, customer_name: 'N', customer_mobile: '9876543210' });
    respond = (sql) => (/ILIKE '%'/.test(sql) ? [row('card', 'credit_card', 'x'), row('mine', 'insurance', PARTNER.id), row('other', 'insurance', 'x')] : []);
    const ids = async (user) => (await run(whatsapp.searchApplications, { user, query: { q: 'n' } })).body.data.map(r => r.id);
    assert.deepStrictEqual(await ids(PARTNER), ['card', 'mine']);
    assert.deepStrictEqual(await ids(SALES), ['card']);
    assert.deepStrictEqual(await ids(SUPER), ['card', 'mine', 'other']);
    respond = (sql) => (/LIMIT 1;/.test(sql) ? [row('other', 'insurance', 'x')] : []);
    assert.strictEqual((await run(whatsapp.getApplicationRecipientContext, { user: PARTNER, params: { applicationId: 'x' } })).status, 404);
    assert.strictEqual((await run(whatsapp.getApplicationRecipientContext, { user: SUPER, params: { applicationId: 'x' } })).status, 200);
  });

  await test('insurance list: export is masked for every role and partners only see their own', async () => {
    respond = (sql) => (/COUNT\(\*\)/.test(sql) ? [{ count: '1' }] : [{ id: 'i1', mobile: '9876543210', pan_number: 'ABCDE1234F' }]);
    for (const user of [SUPER, PARTNER, { ...SALES, has_insurance: true }]) {
      const { body } = await run(insCtrl.listInsuranceApplications, { user, query: { export: 'true' } });
      assert.deepStrictEqual([body.data[0].mobile, body.data[0].pan_number], ['XXXXXX3210', 'XXXXXX234F'], user.role);
    }
    calls.length = 0;
    await run(insCtrl.listInsuranceApplications, { user: PARTNER, query: { search: 'x', status: 'approved', insurance_type_slug: 'term-insurance' } });
    const list = calls.find(c => /LIMIT/.test(c.sql) && /ia\.\*/.test(c.sql));
    assert.match(list.sql, /ia\.submitted_by = \$1/);
    checkPlaceholders(list);
    calls.length = 0;
    await run(insCtrl.listInsuranceApplications, { user: SALES, query: {} });
    assert.ok(calls.filter(c => /insurance_applications/.test(c.sql)).every(c => /1=0/.test(c.sql)));
  });

  await test('applications export: every filtered column exists in both halves of the query', async () => {
    for (const user of [PARTNER, EMPLOYEE, { ...SALES, has_insurance: true }, SUPER]) {
      calls.length = 0;
      await run(applications.exportApplicationsCSV, { user: { ...user, id: '33333333-3333-4333-8333-333333333333' } });
      const { sql, params } = calls.find(c => /UNION ALL/.test(c.sql) && /FROM leads l/.test(c.sql));
      const [body, where] = sql.split(/\) combined\s+(?=WHERE|ORDER)/);
      const halves = body.split(/UNION ALL/);
      assert.strictEqual(halves.length, 2);
      for (const [, column] of where.matchAll(/combined\.(\w+)/g)) {
        halves.forEach((half, i) => assert.match(half.split(/\n\s+FROM (?:applications a|leads l)\n/)[0], new RegExp(`(?:\\.|as )${column}\\b,?`), `${user.role}: ${column} missing in part ${i + 1}`));
      }
      if (params.length) checkPlaceholders({ sql, params });
      else assert.ok(!/\$\d/.test(sql));
    }
  });

  await test('status of a linked record is changed in Applications only', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    respond = () => [{ application_id: 'a1' }];
    const linked = await run(insCtrl.updateInsuranceStatus, { user: SUPER, params: { id }, body: { status: 'approved' } });
    assert.strictEqual(linked.status, 409);
    respond = () => [{ application_id: null }];
    assert.strictEqual((await run(insCtrl.updateInsuranceStatus, { user: SUPER, params: { id }, body: { status: 'approved' } })).status, 200);
  });

  await test('product save: insurance has no bank and needs a policy type; cards still need a bank', async () => {
    const body = {
      name: 'Care Plus', category: 'insurance', sub_category: 'Motor Insurance', insurance_provider: 'Acme', policy_type: ['Individual'],
      policy_tenure: ['1 Year'], sum_insured_options: [500000], premium_amount: 4999, commission_value: 750, benefits_list: ['A'], eligibility: { motor_policy_type: 'Comprehensive' }
    };
    respond = (sql) => (/INSERT INTO products/.test(sql) ? [{ id: 'new' }] : []);
    const saved = await run(products.createProduct, { user: SUPER, body });
    assert.strictEqual(saved.status, 201, JSON.stringify(saved.body));
    const insert = calls.find(c => /INSERT INTO products/.test(c.sql));
    checkPlaceholders(insert);
    assert.strictEqual(insert.params[0], null);
    const columns = insert.sql.match(/INSERT INTO products \(([\s\S]*?)\)\s*VALUES/)[1].split(',').length;
    assert.strictEqual(columns, insert.params.length);

    assert.strictEqual((await run(products.createProduct, { user: SUPER, body: { ...body, policy_type: [] } })).status, 400);
    assert.strictEqual((await run(products.createProduct, { user: SUPER, body: { ...body, sub_category: 'Motor Car' } })).status, 400);
    assert.strictEqual((await run(products.createProduct, { user: SUPER, body: { name: 'Card', category: 'credit_card' } })).status, 400);

    calls.length = 0;
    respond = (sql) => (/SELECT \* FROM products WHERE id/.test(sql) ? [{ id: 'p1', category: 'insurance', sub_category: 'Motor Insurance' }] : []);
    assert.strictEqual((await run(products.updateProduct, { user: SUPER, params: { id: 'p1' }, body })).status, 200);
    checkPlaceholders(calls.find(c => /UPDATE products SET/.test(c.sql)));
    assert.strictEqual((await run(products.updateProduct, { user: SUPER, params: { id: 'p1' }, body: { policy_type: [] } })).status, 400);
  });

  await test('brochure: a PDF sent with the form is saved, replaced and removed', async () => {
    const express = require('express');
    const { productUpload } = require('../modules/products/brochure.service');
    const { errorHandler } = require('../middleware/error/error.middleware');
    const app = express();
    app.use(express.json(), (req, res, next) => { req.user = SUPER; next(); });
    app.post('/products', productUpload, products.createProduct);
    app.put('/products/:id', productUpload, products.updateProduct);
    app.use(errorHandler);
    const server = await new Promise((done) => { const s = app.listen(0, '127.0.0.1', () => done(s)); });
    const bucket = process.env.AWS_S3_BUCKET;
    process.env.AWS_S3_BUCKET = 'test-bucket';
    const fields = { name: 'Care', category: 'insurance', sub_category: 'Health Insurance', policy_type: '["Individual"]', policy_tenure: '["1 Year"]', sum_insured_options: '[500000]' };
    const send = async (method, url, { file, name = 'Care प्लान.pdf', type = 'application/pdf', extra = {}, json } = {}) => {
      calls.length = 0; uploads.length = 0;
      respond = (sql) => {
        if (/INSERT INTO products/.test(sql)) return [{ id: 'new' }];
        return /SELECT \* FROM products WHERE id/.test(sql) ? [{ id: 'p1', category: 'insurance', sub_category: 'Health Insurance' }] : [];
      };
      let options = { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) };
      if (!json) {
        const body = new FormData();
        Object.entries({ ...fields, ...extra }).forEach(([k, v]) => body.append(k, v));
        if (file) body.append('brochure', new Blob([file], { type }), name);
        options = { method, body };
      }
      const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, options);
      const saved = calls.find(c => /INSERT INTO products|UPDATE products SET/.test(c.sql));
      if (saved) checkPlaceholders(saved);
      return { status: res.status, body: await res.json(), saved };
    };
    const pdf = '%PDF-1.7 test';
    try {
      const made = await send('POST', '/products', { file: pdf });
      assert.strictEqual(made.status, 201, JSON.stringify(made.body));
      assert.deepStrictEqual([uploads.length, uploads[0].folder, uploads[0].buffer.toString()], [1, 'products/brochures', pdf]);
      assert.deepStrictEqual(made.saved.params.slice(-2), ['products/brochures/new.pdf', 'Care प्लान.pdf']);

      const changed = await send('PUT', '/products/p1', { file: pdf });
      assert.strictEqual(changed.status, 200);
      assert.match(changed.saved.sql, /brochure_key = \$\d+,\s*brochure_name = \$\d+,/);

      // Saving without touching the brochure keeps it, and a key sent by the client is ignored
      const kept = await send('PUT', '/products/p1', { json: { name: 'Care', brochure_key: 'kyc/secret.pdf', brochure_url: 'https://evil.test' } });
      assert.strictEqual(kept.status, 200);
      assert.doesNotMatch(kept.saved.sql, /brochure/);

      for (const removed of [await send('PUT', '/products/p1', { json: { remove_brochure: true } }), await send('PUT', '/products/p1', { extra: { remove_brochure: 'true' } })]) {
        assert.match(removed.saved.sql, /brochure_key = /);
        assert.deepStrictEqual(removed.saved.params.slice(-2), [null, null]);
      }

      for (const bad of [{ file: 'not a pdf' }, { file: pdf, name: 'a.exe' }, { file: pdf, name: 'a.png' }, { file: pdf, type: 'text/html' }]) {
        const r = await send('PUT', '/products/p1', bad);
        assert.deepStrictEqual([r.status, uploads.length, r.saved], [400, 0, undefined], JSON.stringify(bad));
      }
      assert.strictEqual((await send('PUT', '/products/p1', { file: pdf + ' '.repeat(5 * 1024 * 1024) })).status, 413);

      delete process.env.AWS_S3_BUCKET;
      const noStorage = await send('PUT', '/products/p1', { file: pdf });
      assert.deepStrictEqual([noStorage.status, noStorage.saved], [503, undefined]);
    } finally {
      if (bucket === undefined) delete process.env.AWS_S3_BUCKET; else process.env.AWS_S3_BUCKET = bucket;
      await new Promise((done) => server.close(done));
    }
  });

  await test('brochure: lists and details return a signed link and never the key', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const row = { id, name: 'Care', category: 'insurance', brochure_key: 'products/brochures/a.pdf', brochure_name: 'a.pdf', full_count: '1' };
    const read = async (handler, req, stored) => {
      respond = (sql) => {
        if (/FROM products p/.test(sql)) return /SELECT COUNT/.test(sql) ? [{ count: '1' }] : [{ ...stored }];
        return /product_ratings/.test(sql) ? [{ avg_rating: 0, total_reviews: 0 }] : [];
      };
      const { status, body } = await run(handler, { socket: {}, ...req });
      assert.strictEqual(status, 200, JSON.stringify(body));
      return Array.isArray(body.data) ? body.data[0] : body.data;
    };
    for (const [handler, req] of [[products.listProducts, { user: EMPLOYEE }], [products.getInsurance, {}], [products.getProduct, { params: { id }, user: SUPER }]]) {
      const item = await read(handler, req, row);
      assert.strictEqual(item.brochure_url, 'https://signed.test/products/brochures/a.pdf?expires=86400');
      assert.strictEqual(item.brochure_name, 'a.pdf');
      assert.ok(!('brochure_key' in item));
      assert.strictEqual((await read(handler, req, { ...row, brochure_key: null })).brochure_url, null);
      assert.strictEqual((await read(handler, req, { ...row, brochure_key: 'kyc/secret.pdf' })).brochure_url, null);
    }
  });

  await test('frontend and backend share the same rules', async () => {
    const file = path.resolve(__dirname, '../../../frontend/src/utils/insuranceConfig.js');
    const web = await import(pathToFileURL(file).href);
    assert.deepStrictEqual([...web.INSURANCE_TYPES.map(t => t.slug)].sort(), [...ins.INSURANCE_TYPE_SLUGS].sort());
    assert.deepStrictEqual([...web.INSURANCE_TYPE_NAMES].sort(), [...ins.INSURANCE_TYPE_NAMES].sort());
    assert.deepStrictEqual(web.POLICY_TYPES, ins.POLICY_TYPES);
    for (const slug of ins.INSURANCE_TYPE_SLUGS) {
      assert.ok(web.PRODUCT_FIELDS[slug].length > 0 && web.CUSTOMER_FIELDS[slug].length > 0, slug);
      const keys = web.CUSTOMER_FIELDS[slug].map(f => f.key);
      assert.ok(keys.length <= 40 && new Set(keys).size === keys.length && keys.every(k => /^[a-z0-9_]{1,60}$/.test(k)), `${slug} fields`);
    }
    // What the web form accepts and builds is accepted by the server
    const form = {
      ...web.createPolicyForm(product), policy_type: 'Family Floater', sum_insured: '500000', policy_tenure: '1 Year', gender: 'Female',
      marital_status: 'Married', spouse_name: 'Ajay', spouse_age: '40', children: [{ type: 'Daughter', name: 'Mira', age: '5' }]
    };
    assert.deepStrictEqual(web.validatePolicyForm(product, form), {});
    assert.ok(!submit({ process_type: 'lead_punching', ...web.buildPolicyPayload(form) }).error);
    assert.deepStrictEqual(web.getAllowedPolicyTypes({ policy_type: ['Individual'] }), ['Individual']);
    assert.ok(web.validatePolicyForm({ ...product, policy_type: ['Individual'] }, form).policy_type);
    // Every name the list endpoints use for the product category must trigger the masking
    for (const key of ['category', 'product_category', 'category_slug']) {
      assert.ok(web.isInsurance({ [key]: 'insurance' }) && !web.isInsurance({ [key]: 'credit_card' }), key);
    }
    assert.strictEqual(web.maskInsuranceMobile('9876543210'), ins.maskInsuranceMobile('9876543210'));
    assert.strictEqual(web.maskInsurancePan('ABCDE1234F'), ins.maskInsurancePan('ABCDE1234F'));
  });

  console.log(`\n${passed} insurance tests passed`);
  process.exit(0);
})().catch((err) => { console.error('FAILED', err); process.exit(1); });
