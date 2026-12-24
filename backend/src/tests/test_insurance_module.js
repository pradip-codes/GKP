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

const ins = require('../modules/crm/insurance.service');
const insCtrl = require('../modules/crm/insurance_application.controller');
const products = require('../modules/products/controller');
const whatsapp = require('../modules/whatsapp/whatsapp.controller');
const applications = require('../modules/crm/application.controller');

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

  await test('apply form: every rule is enforced on the server', () => {
    const child = { type: 'Son', name: 'Ravi', age: 3 };
    const family = (extra) => ({ ...floater, family_members: { ...floater.family_members, ...extra } });
    for (const [label, body, p] of [
      ['other process type', { ...base, process_type: 'linked_share' }],
      ['missing process type', { ...base, process_type: undefined }],
      ['missing PAN', { ...base, pan_number: '' }],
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
    assert.ok(!submit({ process_type: 'lead_punching', pan_number: 'ABCDE1234F', ...web.buildPolicyPayload(form) }).error);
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
