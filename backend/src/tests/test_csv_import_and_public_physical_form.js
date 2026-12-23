/**
 * CSV import (POST /applications/import) and the public physical form.
 * Runs over HTTP against the real router and controller with the database module replaced.
 *
 *   node src/tests/test_csv_import_and_public_physical_form.js
 *
 * Set PGLITE_PATH to an installed @electric-sql/pglite to run the SQL on a throwaway Postgres.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const express = require('express');
const jwt = require('jsonwebtoken');

const ADMIN = '22222222-2222-4222-8222-222222222222';
const PARTNER_USER = '33333333-3333-4333-8333-333333333333';
const APP = '66666666-6666-4666-8666-666666666666';

const SCHEMA = `
  CREATE FUNCTION uuid_generate_v4() RETURNS uuid AS 'SELECT gen_random_uuid()' LANGUAGE sql;
  CREATE TYPE application_status AS ENUM ('submitted','details_submitted','operational_verified','approved','rejected','cancelled');
  CREATE SEQUENCE app_number_seq START 10001;
  CREATE TABLE users (id uuid PRIMARY KEY, role text, email text, status text DEFAULT 'active', designation text, password_hash text, verification_token text);
  CREATE TABLE partner_profiles (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), user_id uuid, parent_partner_id uuid, kyc_status text, status text, first_name text, last_name text, partner_code text);
  CREATE TABLE banks (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), name text);
  CREATE TABLE products (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), name text, bank_id uuid, is_active boolean DEFAULT true, category text, sub_category text, commission_type text, commission_value numeric);
  CREATE TABLE commission_rules (id uuid, product_id uuid, partner_percentage numeric, parent_percentage numeric, status text, effective_to timestamptz, created_at timestamptz);
  CREATE TABLE commission_structures (product_id uuid, partner_id uuid, commission_type text, commission_value numeric, effective_to timestamptz);
  CREATE TABLE customers (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), full_name varchar NOT NULL, mobile varchar NOT NULL, email text, dob date, pan_number text, created_by uuid, updated_at timestamptz);
  CREATE TABLE leads (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), lead_number varchar(50) UNIQUE, partner_id uuid, parent_partner_id uuid, created_by uuid, customer_id uuid, product_id uuid, customer_name text, mobile text, status text, process_type text, otp_verified boolean, source varchar(100), pipeline_stage varchar(50), application_id uuid);
  CREATE TABLE applications (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), app_number varchar(20) UNIQUE NOT NULL, application_number text, lead_id uuid, customer_id uuid NOT NULL REFERENCES customers(id), product_id uuid NOT NULL REFERENCES products(id),
    partner_id uuid, parent_partner_id uuid, bank_id uuid, submitted_by uuid NOT NULL REFERENCES users(id), commission_amount numeric(12,2), status application_status DEFAULT 'submitted', process_type text, source varchar(100), submitted_at timestamptz, status_history jsonb,
    created_at timestamptz DEFAULT now(), updated_at timestamptz, approved_at timestamptz, tracking_token text, bank_ref_number text, bank_application_number text, vkyc_url text, vkyc_link text, appcode_status text, soft_approval_status text, vkyc_stage text, iqa_stage text,
    dispatch_status text, bank_remark text, final_status text, decline_reason text, eligible_reqd text, app_file_generated text);
  CREATE TABLE customer_access_tokens (token text, application_id uuid, customer_id uuid);
  CREATE TABLE physical_application_details (application_id uuid PRIMARY KEY, aadhaar_linked_mobile text, pan_name text, dob date, pan_number text, mother_name text, personal_email text, company_name text, designation text, flat_no text, sub_area text, landmark text, pincode text, company_address text, bank_ref_number text, bank_application_number text, vkyc_url text, app_file_generated text, updated_at timestamptz);
  CREATE TABLE audit_logs (id serial, user_id uuid, action text, target_id text, details jsonb, ip_address text, user_agent text, created_at timestamptz DEFAULT now());
  CREATE TABLE application_timeline (application_id uuid, status text, activity text, event_type text, title text, description text, remarks text, actor_type text, actor_id uuid, performed_by uuid, created_at timestamptz);
  INSERT INTO users (id, role) VALUES ('${ADMIN}','ADMIN'), ('${PARTNER_USER}','PARTNER');
  INSERT INTO partner_profiles (user_id, kyc_status, status) VALUES ('${PARTNER_USER}','approved','active');
  INSERT INTO banks (name) VALUES ('SBI');
  INSERT INTO products (name, bank_id, commission_type, commission_value) SELECT n, id, 'flat', 500 FROM banks, unnest(ARRAY['Gold Card','Twin','Twin']) n;
  INSERT INTO customers (full_name, mobile) VALUES ('Original Name','9876500000');
`;

(async () => {
  if (!process.env.PGLITE_PATH) { console.log('SKIPPED: set PGLITE_PATH to run this test'); return; }
  const { PGlite } = await import(pathToFileURL(path.join(process.env.PGLITE_PATH, 'dist/index.js')).href);
  const db = new PGlite();
  await db.exec(SCHEMA);
  const query = async (text, params = []) => {
    // The employee incentive sync is not under test here: "application not found" makes it stop early
    if (/AS dump_bucket/.test(text)) return { rows: [], rowCount: 0 };
    const r = await db.query(text, params.map((v) => (v === undefined ? null : v))); return { rows: r.rows, rowCount: r.affectedRows || r.rows.length };
  };
  const stub = (file, exports) => { const id = require.resolve(file); require.cache[id] = { id, filename: id, loaded: true, exports }; };

  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
  stub('../config/database', { query, getClient: async () => ({ query, release() {} }), pool: { query, on() {} } });
  const auth = require('../middleware/authentication/auth.middleware.js');
  auth.authenticate = (req, res, next) => { req.user = req.headers['x-as'] === 'partner' ? { id: PARTNER_USER, role: 'PARTNER' } : { id: ADMIN, role: 'ADMIN' }; next(); };
  auth.syncUser = async (req, res, next) => { req.partner = (await query('SELECT * FROM partner_profiles WHERE user_id = $1', [req.user.id])).rows[0]; next(); };
  auth.requireApprovedPartnerOrAdmin = (req, res, next) => next();

  const app = express();
  app.use(express.json());
  app.use('/applications', require('../modules/crm/application.routes.js'));
  app.use(require('../middleware/error/error.middleware.js').errorHandler || ((e, req, res, next) => res.status(e.statusCode || 500).json({ message: e.message })));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/applications`;
  const upload = async (text, { name = 'a.csv', type = 'text/csv' } = {}) => {
    const form = new FormData();
    form.append('file', new Blob([text], { type }), name);
    const r = await fetch(`${base}/import`, { method: 'POST', body: form, headers: { 'x-as': 'partner' } });
    return { status: r.status, body: await r.json() };
  };
  const one = async (sql, p) => (await query(sql, p)).rows[0];
  const ok = (name) => console.log('ok  ', name);

  try {
    let r = await upload('\uFEFFcustomer_name,mobile,product_name\r\nAsha,9876543210,gold  card\r\nRenamed,+91 98765 00000,Gold Card\r\nAsha,9876543210,Gold Card\r\nBad,12345,Gold Card\r\nNo,9876543211,Missing\r\nTwo,9876543212,Twin\r\n');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.imported, 2);
    assert.equal(r.body.data.total_rows, 6);
    assert.deepEqual(r.body.data.skipped.map((s) => s.row), [4, 5, 6, 7]);
    ok('good rows imported, bad ones reported by row');
    const rows = (await query(`SELECT a.*, c.full_name, l.application_id AS linked FROM applications a JOIN customers c ON c.id = a.customer_id JOIN leads l ON l.id = a.lead_id ORDER BY app_number`)).rows;
    assert.equal(rows.length, 2);
    assert.ok(rows.every((a) => a.submitted_by === PARTNER_USER && a.partner_id && a.status === 'details_submitted' && a.linked === a.id && Number(a.commission_amount) === 500));
    assert.equal(rows[1].full_name, 'Original Name');
    ok('applications are complete and existing customers keep their name');
    for (const type of ['application/vnd.ms-excel', 'application/octet-stream']) assert.equal((await upload('customer_name,mobile\na,b', { type })).status, 400);
    r = await upload('x', { name: 'a.exe', type: 'text/csv' });
    assert.deepEqual([r.status, r.body.message], [400, 'Only CSV files are allowed']);
    ok('other files and missing columns are refused');

    const p = await one('SELECT id FROM products LIMIT 1');
    await query(`INSERT INTO applications (id, app_number, customer_id, product_id, submitted_by, status, tracking_token, final_status) SELECT $1, 'APPX', id, $2, $3, 'submitted', 'tok', 'In-Process' FROM customers LIMIT 1`, [APP, p.id, ADMIN]);
    const send = async (token, body, headers = {}) => (await fetch(`${base}/physical-application/${token}/submit`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })).status;
    const attack = { pan_name: 'Customer', app_file_generated: 'Yes', final_status: 'Approve', decline_reason: 'x', dispatch_status: 'Dispatched', bank_remark: 'fake', vkyc_stage: 'Pending' };
    const state = () => one('SELECT status, final_status, app_file_generated, decline_reason, dispatch_status, bank_remark, vkyc_stage, approved_at FROM applications WHERE id = $1', [APP]);
    const partnerToken = jwt.sign({ id: PARTNER_USER, role: 'ADMIN' }, process.env.JWT_SECRET);
    const untouched = { status: 'submitted', final_status: 'In-Process', app_file_generated: null, decline_reason: null, dispatch_status: null, bank_remark: null, vkyc_stage: 'Pending', approved_at: null };
    for (const [who, token, headers] of [['link, no login', 'tok', {}], ['application number', 'APPX', {}], ['alternate field name', 'tok', {}], ['bad token', 'tok', { authorization: 'Bearer nope' }], ['signed-in partner', 'tok', { authorization: `Bearer ${partnerToken}` }]]) {
      const body = who === 'alternate field name' ? { ...attack, app_file_generated: undefined, appfile_generated: 'Yes' } : attack;
      assert.equal(await send(token, body, headers), 200, who);
      assert.deepEqual(await state(), untouched, who);
      ok(`cannot approve: ${who}`);
    }
    assert.equal((await one('SELECT pan_name FROM physical_application_details WHERE application_id = $1', [APP])).pan_name, 'Customer');
    ok('customer details are still saved');
    const adminToken = jwt.sign({ id: ADMIN, role: 'ADMIN' }, process.env.JWT_SECRET);
    assert.equal(await send('tok', attack, { authorization: `Bearer ${adminToken}` }), 200);
    const after = await state();
    assert.deepEqual([after.status, after.dispatch_status, after.bank_remark], ['approved', 'Dispatched', 'fake']);
    ok('signed-in admin can still approve and set dispatch status and bank remark');
  } finally {
    server.close();
  }
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
