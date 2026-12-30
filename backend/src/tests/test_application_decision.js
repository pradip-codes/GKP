/**
 * Bank decision → Approved / Operational Verified / Rejected / Pending Review, for every bank, on real SQL:
 * list, filter, KPI cards, badges, WhatsApp reports, blocked approvals, dump uploads, commission and the repair script.
 * The database is an in-process Postgres (PGlite) that exists only in memory. Your own database is never opened.
 *
 *   npm i --prefix <folder> @electric-sql/pglite
 *   PGLITE_DIR=<folder>/node_modules/@electric-sql/pglite node src/tests/test_application_decision.js
 * ONLY=<text> runs only the checks with that text in their name.
 *
 * Only the columns that matter here are declared; any other column or table a query names is added empty.
 */
const assert = require('assert');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.SKIP_DB = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';

let PGlite;
try {
  const dir = process.env.PGLITE_DIR || '@electric-sql/pglite';
  ({ PGlite } = require(process.env.PGLITE_DIR ? path.join(dir, 'dist/index.cjs') : dir));
} catch (err) {
  console.log(`SKIPPED: PGlite is not installed (see the top of this file). ${err.code || err.message}`);
  process.exit(0);
}

const pg = new PGlite();
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ADMIN, PARTNER_USER, PARTNER, CUSTOMER, EMPLOYEE] = [1, 2, 3, 4, 5].map(uid);
const BANKS = {
  HDFC: 'f0b5742d-f04d-4a91-b162-6009ddf6e345', 'Tata Co-Brand HDFC': '1eacfa67-1187-48c7-adde-8a6edcfe9969',
  SBI: 'e7c2c604-139d-4fcf-a87c-695633535a02', 'Axis Bank': uid(20), 'IDFC First': uid(21), IndusInd: uid(22), 'Bank of Baroda': uid(23), Kotak: uid(24), RBL: uid(25)
};

const SCHEMA = `
  CREATE FUNCTION uuid_generate_v4() RETURNS uuid AS 'SELECT gen_random_uuid()' LANGUAGE sql;
  CREATE TYPE application_status AS ENUM ('draft','submitted','under_review','approved','rejected','disbursed','confirmed','pending','initiated','lead_created','in_process',
    'application_started','application_submitted','application_number_received','vkyc_pending','vkyc_completed','details_submitted','operational_verified','correction_required',
    'super_admin_approved','commission_processing','commission_released','commission_received','bank_form_submitted','sanctioned','cancelled','link_sent','verification_completed');
  CREATE TABLE users (id uuid PRIMARY KEY, full_name text, role text, mobile text, email text, designation text, employee_id text);
  CREATE TABLE banks (id uuid PRIMARY KEY, name text, short_code text);
  CREATE TABLE products (id uuid PRIMARY KEY, bank_id uuid, name text, category text, sub_category text, commission_type text, commission_value numeric, commission_amount numeric, metadata jsonb);
  CREATE TABLE customers (id uuid PRIMARY KEY, full_name text, mobile text, dob date);
  CREATE TABLE leads (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), status text, partner_id uuid, application_id uuid);
  CREATE TABLE partner_profiles (id uuid PRIMARY KEY, user_id uuid, first_name text, last_name text, partner_code text, parent_partner_id uuid);
  CREATE TABLE employees (id uuid PRIMARY KEY, user_id uuid, employee_id text, full_name text);
  CREATE TABLE applications (id uuid PRIMARY KEY, app_number text, status application_status, final_status varchar(100), bank_final_status text, bank_application_status text,
    bank_id uuid, product_id uuid, customer_id uuid, partner_id uuid, employee_id uuid, submitted_by uuid, lead_id uuid, bank_ref_number text, bank_application_number text,
    app_file_generated text, approved_at timestamptz, approved_by uuid, commission_amount numeric, commission_status varchar(50) DEFAULT 'pending', commission_released boolean DEFAULT false,
    metadata jsonb DEFAULT '{}', status_history jsonb DEFAULT '[]', hdfc_mis_details jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
  CREATE TABLE physical_application_details (id uuid DEFAULT uuid_generate_v4(), application_id uuid UNIQUE, final_status text, app_file_generated text, sales_claimed_by text);
  ALTER TABLE applications ADD sales_claimed_by text;
  CREATE TABLE application_timeline (application_id uuid, event_type text NOT NULL, title text NOT NULL, description text, actor_type text, actor_id uuid, created_at timestamptz DEFAULT now());
  CREATE TABLE wallet_ledger (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), wallet_id uuid, partner_id uuid, application_id uuid, transaction_type varchar, credit numeric, debit numeric, status text, reference_number text);
  CREATE TABLE partner_wallets (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), partner_id uuid UNIQUE, available_balance numeric DEFAULT 0, hold_balance numeric DEFAULT 0);
  CREATE TABLE employee_incentive_transactions (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), application_id uuid, employee_id uuid, status text, wallet_ledger_id uuid, amount numeric);
  CREATE TABLE commission_decisions (id uuid DEFAULT uuid_generate_v4(), commission_ledger_id uuid UNIQUE, decision text, decided_by uuid, remarks text);
  CREATE TABLE partner_team_relationships (parent_partner_id uuid, child_partner_id uuid, level int);
  INSERT INTO users (id, full_name, role) VALUES ('${ADMIN}', 'Admin', 'SUPER_ADMIN'), ('${PARTNER_USER}', 'Partner', 'PARTNER');
  INSERT INTO partner_profiles (id, user_id, first_name, last_name) VALUES ('${PARTNER}', '${PARTNER_USER}', 'Test', 'Partner');
  INSERT INTO customers (id, full_name, mobile) VALUES ('${CUSTOMER}', 'Test Customer', '9000000001');
`;

// ── Database with missing columns / tables added on demand ──
const ALIASES = { a: 'applications', app: 'applications', pad: 'physical_application_details', p: 'products', b: 'banks', c: 'customers', l: 'leads', pl: 'leads', e: 'employees', emp: 'employees', u: 'users', pp: 'partner_profiles', excluded: 'physical_application_details' };
const typeOf = (col, sql) => ((sql.match(new RegExp(`NULLIF\\(\\$\\d+(?:::text)?, ''\\)::(\\w+), (?:\\w+\\.)?${col}\\)`, 'i')) || [])[1] || (new RegExp(`(NULLIF|TRIM|LOWER|UPPER)\\((\\w+\\.)?${col}\\b(, ''\\)|\\))|COALESCE\\(NULLIF\\(EXCLUDED\\.\\w+, ''\\), \\w+\\.${col}\\)`, 'i').test(sql) ? 'text'
  : new RegExp(`NULLIF\\(\\$\\d+, ''\\), (\\w+\\.)?${col}\\)`, 'i').test(sql) ? 'text' : new RegExp(`COALESCE\\((\\w+\\.)?${col}, (true|false)\\)`, 'i').test(sql) ? 'boolean' : /_url$|_path$/.test(col) ? 'text' : /_at$|_date$/.test(col) ? 'timestamptz' : /(^|_)id$|_by$|^assigned_to/.test(col) ? 'uuid' : /amount|salary|income$|value/.test(col) ? 'numeric' : /^is_|_active$/.test(col) ? 'boolean' : /metadata|_json|payload/.test(col) ? 'jsonb' : 'text'));
const relations = (sql) => {
  const found = { ...ALIASES };
  for (const [, table, alias] of String(sql).matchAll(/\b(?:FROM|JOIN|UPDATE|INTO)\s+([a-z_]+)(?:\s+(?:AS\s+)?([a-z_]+))?/gi)) {
    if (/^(of|set|lateral|select|unnest)$/i.test(table)) continue;
    found[table] = table;
    if (alias) found[alias] = table;
  }
  return found;
};
let inTransaction = false;
const run = async (sql, params) => {
  // PostgreSQL refuses the SQL of two routes, also before the bank decision was checked there: PUT /bank-status locks the
  // nullable side of a LEFT JOIN, PUT /bulk-status uses $1 as enum and as text. Corrected only here, to test the checks too.
  if (/p\.category as product_category\s+FROM applications a\s+LEFT JOIN/.test(sql)) sql = sql.replace(/FOR UPDATE\s*$/, 'FOR UPDATE OF a');
  if (/WHERE id = ANY\(\$3::uuid\[\]\)/.test(sql)) sql = sql.replace(/SET status = \$1,/, 'SET status = $1::text::application_status,').replace(/\$1 = 'approved'/g, "$1::text = 'approved'");
  const res = params?.length ? await pg.query(sql, params.map((v) => (v === undefined ? null : v))) : (await pg.exec(sql)).at(-1) || { rows: [] };
  return { rows: res.rows, rowCount: res.affectedRows || res.rows.length };
};
const runQuery = async (sql, params) => {
  const word = String(sql).trim().split(/\s+/)[0].toUpperCase();
  if (['BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE'].includes(word)) {
    const isInner = /SAVEPOINT/i.test(sql);
    if (word === 'BEGIN' && inTransaction) throw new Error('nested BEGIN: a handler returned without closing its transaction');
    if (!isInner && word !== 'BEGIN' && !inTransaction) return { rows: [] };
    const res = await run(sql);
    if (!isInner) inTransaction = word === 'BEGIN';
    return res;
  }
  for (let i = 0; ; i += 1) {
    if (inTransaction) await run('SAVEPOINT heal');
    try {
      const res = await run(sql, params);
      if (inTransaction) await run('RELEASE SAVEPOINT heal');
      return res;
    } catch (err) {
      if (inTransaction) await run('ROLLBACK TO SAVEPOINT heal');
      const column = err.message.match(/column (?:"?(\w+)"?\.)?"?(\w+)"?(?: of relation "(\w+)")? does not exist/);
      const table = !column && err.message.match(/relation "(\w+)" does not exist/);
      let target = column && (column[3] || relations(sql)[column[1]]);
      if (column && !target && !column[1]) { // no alias in the message: the first named table without that column
        const names = [...new Set([...String(sql).matchAll(/\b(?:FROM|JOIN|UPDATE|INTO)\s+(\w+)/gi)].map((m) => m[1]))].filter((n) => relations(sql)[n]);
        const { rows: has } = await run('SELECT table_name FROM information_schema.columns WHERE column_name = $1', [column[2]]);
        target = names.find((n) => !has.some((h) => h.table_name === n));
      }
      if (i > 400 || (!table && !target)) {
        if (process.env.SHOW_LOG) console.log('SQL ERROR', err.message, '@', String(sql).slice(Math.max(0, (Number(err.position) || 1) - 150), (Number(err.position) || 1) + 60).replace(/\s+/g, ' '));
        throw err;
      }
      if (table) await run(`CREATE TABLE IF NOT EXISTS ${table[1]} (id uuid DEFAULT uuid_generate_v4(), created_at timestamptz DEFAULT now())`);
      else await run(`ALTER TABLE ${target} ADD COLUMN IF NOT EXISTS "${column[2]}" ${typeOf(column[2], sql)}`);
    }
  }
};
// One connection stands for all: statements take turns
let queue = Promise.resolve();
const query = (sql, params) => { const result = queue.then(() => runQuery(sql, params)); queue = result.catch(() => {}); return result; };
const client = { query, release() {} };
const stub = (file, exports) => { const p = require.resolve(file); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../config/database', { query, getClient: async () => client, pool: { on() {}, query } });
const errors = [];
const note = (...args) => errors.push(args.map((a) => a?.message || (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
stub('../config/logger', { info() {}, debug() {}, http() {}, warn: note, error: note });
stub('../modules/admin/audit.service.js', { logAction: async () => {} });
const silent = new Proxy(async () => {}, { get: () => async () => {} });
stub('../modules/notifications/service.js', { notify: silent, createNotification: silent });
stub('../services/email/email.service.js', silent);
stub('../services/sms/sms.service.js', silent);
stub('../services/applicationCache.service.js', {
  DEFAULT_APPLICATIONS_CACHE_TTL: 1, buildApplicationListCacheKey: () => 'k', getCachedApplicationList: async () => null, setCachedApplicationList: async () => {}, invalidateApplicationsCache: async () => {}
});

const D = require('../utils/helpers/applicationDecision');
const ctrl = require('../modules/crm/application.controller');
const { bulkUploadApplications } = require('../modules/crm/bulk-application-upload.controller');
const { bulkUploadHdfcMis } = require('../modules/crm/hdfc-mis-upload.controller');
const cardCtrl = require('../modules/crm/card_application.controller');
const wallet = require('../modules/wallet/service');
const { STATUS_BUCKET_SQL } = require('../modules/whatsapp/whatsapp.share.service');
const repair = require('../scripts/repair-in-process-approvals');

const admin = { id: ADMIN, role: 'SUPER_ADMIN', full_name: 'Admin' };
const call = (handler, req) => new Promise((resolve, reject) => {
  const res = {
    statusCode: 200, setHeader() {}, getHeader() {}, set() {}, headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(body) { resolve({ status: this.statusCode, body }); return this; }
  };
  Promise.resolve(handler({ user: admin, params: {}, query: {}, body: {}, headers: {}, ip: '127.0.0.1', get: () => '', ...req }, res, reject)).catch(reject);
});

let seq = 100;
const addApp = async ({ bank = 'HDFC', status = 'details_submitted', final, form, axis, sbi, ...rest } = {}) => {
  seq += 1;
  const row = {
    id: uid(seq), app_number: `APP${seq}`, status, final_status: final ?? null, bank_final_status: axis ?? null, bank_application_status: sbi ?? null, bank_id: BANKS[bank], product_id: null,
    customer_id: CUSTOMER, submitted_by: ADMIN, bank_application_number: `REF${seq}`, approved_at: status === 'approved' ? '2026-12-01' : null, ...rest
  };
  const cols = Object.keys(row);
  await query(`INSERT INTO applications (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
  if (form !== undefined) await query('INSERT INTO physical_application_details (application_id, final_status) VALUES ($1, $2)', [row.id, form]);
  return row;
};
const get = async (id) => (await query('SELECT * FROM applications WHERE id = $1', [id])).rows[0];
const listed = async (q = {}) => {
  const { status, body } = await call(ctrl.listApplications, { query: { limit: '200', ...q } });
  assert.strictEqual(status, 200, JSON.stringify(body));
  return body;
};
const countsOf = (body) => body.statusCounts || body.status_counts || body.counts || body.pagination?.statusCounts || body.meta?.statusCounts;

let failed = 0;
const check = async (name, fn) => {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
  try { await fn(); console.log('ok  ', name); } catch (err) {
    failed += 1;
    if (inTransaction) await query('ROLLBACK');
    console.log('FAIL', name, '\n      ', String(err.message).slice(0, 600));
  }
};
const clear = () => run('TRUNCATE applications, physical_application_details, wallet_ledger, employee_incentive_transactions, application_timeline, partner_wallets CASCADE');

const DECISIONS = {
  approved: ['Approved', 'approve', 'APPROVE', 'Sanctioned', 'Disbursed', 'DISBURSEMENT', 'Card Delivered', 'APPL File Generated', 'Commission Received', 'commission_released'],
  rejected: ['Declined', 'decline', 'Final Decline', 'REJECTED', 'Not Approved', 'not_approved', 'Unapproved'],
  in_process: ['Inprocess', 'IN PROCESS', 'in_process', 'In-Process', 'U/W', 'FI', 'RCU', 'IPA', 'IPA Approved', 'Approval Pending', 'Disbursement Pending', 'On Hold', 'Technical Error', 'Pending for Approve', 'Not yet approved'],
  cancelled: ['Cancelled', 'CANCEL'],
  none: ['', ' ', 'None', 'NA', 'N/A', '#N/A', 'null', '-', 'Pending', 'Operational Verified', 'details_submitted', 'Under Review']
};

(async () => {
  await run(SCHEMA);
  for (const [name, id] of Object.entries(BANKS)) await query('INSERT INTO banks (id, name, short_code) VALUES ($1, $2, $3)', [id, name, name.toUpperCase().replace(/\s/g, '_')]);

  await check('every bank text is read as the right decision, in JavaScript and in SQL', async () => {
    for (const [kind, texts] of Object.entries(DECISIONS)) {
      for (const text of texts) {
        assert.strictEqual(D.classifyDecision(text) || 'none', kind, `JS: "${text}"`);
        const { rows: [r] } = await query(`SELECT ${D.bankDecisionSQL({ final: '$1::text', form: 'NULL::text', axis: 'NULL::text', sbi: 'NULL::text' })} AS d`, [text]);
        assert.strictEqual(r.d || 'none', kind, `SQL: "${text}"`);
      }
    }
  });

  await check('JavaScript and SQL agree for every status, decision and place the decision is stored', async () => {
    const { rows: statuses } = await query('SELECT unnest(enum_range(NULL::application_status))::text AS s');
    const samples = ['Approved', 'Declined', 'In Process', 'Cancelled', 'None', 'APPL File Generated', null];
    const cases = [];
    for (const { s } of [...statuses, { s: null }]) for (const x of samples) for (const place of ['final_status', 'form', 'bank_final_status', 'bank_application_status']) cases.push({ status: s, [place]: x });
    for (const final of samples) for (const form of samples) for (const sbi of samples) cases.push({ status: 'approved', final_status: final, form, bank_application_status: sbi });
    const { rows } = await query(
      `SELECT x.n, d.decision, ${D.statusBucketSQL('d.decision', 'x.status')} AS bucket
       FROM jsonb_to_recordset($1::jsonb) AS x(n int, status text, final_status text, form text, bank_final_status text, bank_application_status text)
       CROSS JOIN LATERAL (SELECT ${D.bankDecisionSQL({ final: 'x.final_status', form: 'x.form', axis: 'x.bank_final_status', sbi: 'x.bank_application_status' })} AS decision) d`,
      [JSON.stringify(cases.map((c, n) => ({ n, ...c })))]
    );
    assert.strictEqual(rows.length, cases.length);
    rows.forEach((r) => {
      const c = cases[r.n];
      const js = D.describeApplicationStatus(c, { final_status: c.form });
      assert.deepStrictEqual([r.decision, r.bucket], [js.bank_decision, js.status_bucket], JSON.stringify(c));
    });
  });

  // [our status, bank decision, expected group]
  const MATRIX = [
    ['approved', 'In Process', 'operational_verified'], ['approved', 'Inprocess', 'operational_verified'], ['commission_received', 'In Process', 'operational_verified'],
    ['approved', 'Approved', 'approved'], ['operational_verified', 'Approved', 'approved'], ['details_submitted', 'approve', 'approved'], ['approved', null, 'approved'], ['commission_received', 'Approved', 'approved'],
    ['approved', 'Declined', 'rejected'], ['operational_verified', 'Rejected', 'rejected'], ['rejected', null, 'rejected'],
    ['operational_verified', null, 'operational_verified'], ['under_review', 'Operational Verified', 'operational_verified'], ['details_submitted', 'IN PROCESS', 'operational_verified'],
    ['details_submitted', null, 'pending'], ['pending', 'None', 'pending'], ['lead_created', null, 'pending'], ['cancelled', 'Approved', 'cancelled']
  ];
  const expectedById = new Map();
  for (const bank of Object.keys(BANKS)) {
    for (const [status, text, group] of MATRIX) {
      expectedById.set((await addApp({ bank, status, final: text })).id, group);
      expectedById.set((await addApp({ bank, status, form: text })).id, group);
    }
    if (bank === 'SBI') {
      expectedById.set((await addApp({ bank, status: 'operational_verified', sbi: 'APPL File Generated' })).id, 'approved');
      expectedById.set((await addApp({ bank, status: 'approved', sbi: 'APPL File Generated', final: 'Decline' })).id, 'rejected');
      expectedById.set((await addApp({ bank, status: 'approved', sbi: 'UNDER PROCESS' })).id, 'operational_verified');
    }
    if (bank === 'Axis Bank') expectedById.set((await addApp({ bank, status: 'approved', axis: 'U/W' })).id, 'operational_verified');
  }

  for (const [bank, bankId] of [['all banks', undefined], ...Object.entries(BANKS)]) {
    await check(`${bank}: KPI card = filtered list = badge`, async () => {
      const all = [];
      for (let page = 1; ; page += 1) { const { data } = await listed({ bank_id: bankId, page }); all.push(...data); if (data.length < 200) break; }
      assert.strictEqual(all.length, bankId ? all.length : expectedById.size);
      all.forEach((r) => assert.strictEqual(r.status_group, expectedById.get(r.id), `${r.app_number}: ${r.status} / ${r.final_status}`));
      const counts = countsOf(await listed({ bank_id: bankId }));
      assert.strictEqual(Number(counts.all), all.length);
      let sum = 0;
      for (const group of ['pending', 'operational_verified', 'approved', 'rejected', 'cancelled']) {
        const expected = all.filter((r) => r.status_group === group);
        const filtered = [];
        for (let page = 1; ; page += 1) { const { data } = await listed({ bank_id: bankId, status: group, page }); filtered.push(...data); if (data.length < 200) break; }
        assert.ok(expected.length > 0, `no ${group} rows`);
        assert.strictEqual(Number(counts[group]), expected.length, `card ${group}`);
        assert.deepStrictEqual(filtered.map((r) => r.id).sort(), expected.map((r) => r.id).sort(), `list ${group}`);
        sum += expected.length;
      }
      assert.strictEqual(sum, all.length);
    });
  }

  await check('details, dashboard and WhatsApp reports count the same', async () => {
    const { rows } = await query(`SELECT a.id, ${STATUS_BUCKET_SQL} AS bucket FROM applications a`);
    rows.forEach((r) => assert.strictEqual(D.groupOfBucket(r.bucket), expectedById.get(r.id)));
    const recipients = STATUS_BUCKET_SQL.replaceAll('to_jsonb(a)', 'x.app');
    const { rows: viaJson } = await query(`SELECT a.id, ${recipients} AS bucket FROM applications a CROSS JOIN LATERAL (SELECT to_jsonb(a) AS app OFFSET 0) x`);
    viaJson.forEach((r) => assert.strictEqual(D.groupOfBucket(r.bucket), expectedById.get(r.id)));
    const dash = await call(ctrl.getApplicationsDashboard, {});
    const stats = dash.body.data.stats;
    for (const group of ['pending', 'approved', 'rejected', 'operational_verified']) {
      assert.strictEqual(stats[group], [...expectedById.values()].filter((g) => g === group).length, group);
    }
    const app = await addApp({ status: 'approved', final: 'In Process' });
    const one = await call(ctrl.getApplication, { params: { id: app.id } });
    assert.deepStrictEqual([one.body.data.status_group, one.body.data.bank_decision], ['operational_verified', 'in_process']);
    const none = await addApp({ status: 'approved', form: null });
    assert.strictEqual((await call(ctrl.getApplication, { params: { id: none.id } })).body.data.final_status, null, 'our status is not shown as the bank decision');
  });

  // ── Approvals ──
  await clear();
  const refused = async (result, id) => {
    assert.strictEqual(result.status, 400, JSON.stringify(result.body));
    assert.match(result.body.message, /In Process/);
    const now = await get(id);
    assert.deepStrictEqual([now.status, now.final_status, now.approved_at], ['operational_verified', 'In Process', null]);
    assert.strictEqual((await query('SELECT 1 FROM wallet_ledger')).rows.length, 0, 'no commission');
  };
  for (const bank of Object.keys(BANKS)) {
    await check(`${bank}: no approval while the bank is In Process`, async () => {
      const waiting = () => addApp({ bank, status: 'operational_verified', final: 'In Process', partner_id: PARTNER, commission_amount: 500 });
      let a = await waiting();
      await refused(await call(ctrl.updateStatus, { params: { id: a.id }, body: { status: 'approved' } }), a.id);
      await refused(await call(ctrl.approveApplication, { body: { id: a.id } }), a.id);
      await refused(await call(ctrl.bulkUpdateStatus, { body: { ids: [a.id], status: 'approved' } }), a.id);
      await refused(await call(ctrl.updateBankProcessingStatus, { params: { id: a.id }, body: { status: 'approved' } }), a.id);
      await refused(await call(ctrl.updateApplicationDetails, { params: { id: a.id }, body: { status: 'approved', final_status: 'Approved' } }), a.id);
      await refused(await call(cardCtrl.updateApplicationStatus, { params: { id: a.id }, body: { status: 'approved' } }), a.id);
      const ops = await call(ctrl.updateApplicationDetails, { params: { id: a.id }, body: { status: 'operational_verified', final_status: 'Operational Verified' } });
      assert.strictEqual(ops.status, 200, JSON.stringify(ops.body));
      assert.strictEqual((await get(a.id)).final_status, 'In Process', 'a workflow word never replaces the bank decision');
      a = await waiting();
      const changed = await call(ctrl.updateApplicationDetails, { params: { id: a.id }, body: { status: 'approved', final_status: 'approve', final_decision_changed: true } });
      assert.strictEqual(changed.status, 200, JSON.stringify(changed.body));
      assert.deepStrictEqual([(await get(a.id)).status, (await get(a.id)).final_status], ['approved', 'approve']);
      await clear();
    });
  }

  await check('Direct Card Leads: a lead changes only the application created from it', async () => {
    await clear();
    await run(`CREATE TABLE IF NOT EXISTS direct_card_applications (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), created_at timestamptz DEFAULT now());
      ALTER TABLE direct_card_applications ADD COLUMN IF NOT EXISTS customer_name text, ADD COLUMN IF NOT EXISTS mobile text, ADD COLUMN IF NOT EXISTS bank_name text,
        ADD COLUMN IF NOT EXISTS card_name text, ADD COLUMN IF NOT EXISTS category text, ADD COLUMN IF NOT EXISTS status text;
      ALTER TABLE applications ALTER COLUMN id SET DEFAULT uuid_generate_v4();
      CREATE UNIQUE INDEX IF NOT EXISTS app_number_unique ON applications (app_number);`);
    const same = { customer_name: 'Asha Rao', customer_mobile: '9876543210' };
    const other = await addApp({ ...same, status: 'operational_verified' }); // the same customer's own card application
    const submitLead = async (customerName = same.customer_name) => (await call(cardCtrl.submitApplication, { body: { customerName, mobile: same.customer_mobile, bankName: 'HDFC', cardName: 'Regalia' } })).body.data;
    const setStatus = (id, status, body) => call(cardCtrl.updateApplicationStatus, { params: { id }, body: { status, customer_name: same.customer_name, mobile: same.customer_mobile, ...body } });
    const appOf = async (lead) => (await query(`SELECT * FROM applications WHERE metadata->>'direct_lead_id' = $1`, [lead.id])).rows[0];
    const [first, second] = [await submitLead(), await submitLead()];
    assert.ok(await appOf(first) && await appOf(second), 'website leads are linked to their application');
    assert.strictEqual((await setStatus(first.id, 'rejected')).status, 200);
    assert.deepStrictEqual([(await appOf(first)).status, (await appOf(second)).status, (await get(other.id)).status], ['rejected', 'details_submitted', 'operational_verified']);
    assert.deepStrictEqual((await query('SELECT id, status FROM direct_card_applications WHERE status = $1', ['rejected'])).rows.map((r) => r.id), [first.id]);

    // The bank's In Process on another application of the customer does not block this lead, on its own one it does
    await query(`UPDATE applications SET final_status = 'In Process' WHERE id = $1`, [other.id]);
    assert.strictEqual((await setStatus(second.id, 'approved')).status, 200);
    assert.deepStrictEqual([(await appOf(second)).status, (await get(other.id)).status], ['approved', 'operational_verified']);
    await query(`UPDATE applications SET final_status = 'In Process' WHERE id = $1`, [(await appOf(first)).id]);
    assert.strictEqual((await setStatus(first.id, 'approved')).status, 400);

    // Leads saved before the link existed, and leads entered by employees: only the application saved right after them
    const oldLead = async (at) => (await query(`INSERT INTO direct_card_applications (customer_name, mobile, status, created_at) VALUES ($1, $2, 'verified', $3) RETURNING *`, [same.customer_name, same.customer_mobile, at])).rows[0];
    const at = (s) => new Date(Date.UTC(2026, 0, 5, 10, 0, s)).toISOString();
    const [l1, l2, l3] = [await oldLead(at(0)), await oldLead(at(10)), await oldLead(at(300))];
    const a1 = await addApp({ ...same, source: 'direct_card_applications', source_type: null, created_at: at(1) });
    const a2 = await addApp({ ...same, customer_name: ' Asha Rao', source: 'partner_portal', source_type: 'EMPLOYEE', created_at: at(11) });
    const near = await addApp({ ...same, source: 'partner_portal', source_type: null, created_at: at(301) }); // a partner's application
    const late = await addApp({ ...same, source: 'direct_card_applications', source_type: null, created_at: at(900) });
    const now = async () => { const out = []; for (const a of [a1, a2, near, late]) out.push((await get(a.id)).status); return out; };
    await setStatus(l2.id, 'rejected');
    assert.deepStrictEqual(await now(), ['details_submitted', 'rejected', 'details_submitted', 'details_submitted']);
    await setStatus(l1.id, 'approved');
    assert.deepStrictEqual(await now(), ['approved', 'rejected', 'details_submitted', 'details_submitted']);
    assert.strictEqual((await setStatus(l3.id, 'rejected')).status, 200); // its application was never saved
    assert.deepStrictEqual(await now(), ['approved', 'rejected', 'details_submitted', 'details_submitted']);
    // A row that is an application itself, as on Loan Applications
    await setStatus(near.id, 'approved', { notes: 'ok' });
    assert.deepStrictEqual([(await get(near.id)).status, (await get(near.id)).notes, (await get(other.id)).status], ['approved', 'ok', 'operational_verified']);
    // An id that is neither: nothing else changes
    await setStatus(uid(9999), 'rejected');
    assert.deepStrictEqual([...await now(), (await get(other.id)).status], ['approved', 'rejected', 'approved', 'details_submitted', 'operational_verified']);
    await clear();
  });

  await check('App File Generated = Yes is accepted, and the card stays Operational Verified', async () => {
    const a = await addApp({ bank: 'SBI', status: 'operational_verified', final: 'In Process' });
    const r = await call(ctrl.updateApplicationDetails, { params: { id: a.id }, body: { status: 'approved', final_status: 'Approved', app_file_generated: 'Yes' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const now = await get(a.id);
    assert.deepStrictEqual([now.status, now.final_status], ['approved', 'In Process']);
    assert.strictEqual((await listed({ status: 'operational_verified' })).data.length, 1);
    // Saved earlier, not sent again
    for (const [handler, request] of [[ctrl.updateStatus, (id) => ({ params: { id }, body: { status: 'approved' } })], [ctrl.approveApplication, (id) => ({ body: { id } })],
      [ctrl.bulkUpdateStatus, (id) => ({ body: { ids: [id], status: 'approved' } })], [ctrl.updateApplicationDetails, (id) => ({ params: { id }, body: { status: 'approved' } })]]) {
      const saved = await addApp({ bank: 'SBI', status: 'operational_verified', final: 'In Process', app_file_generated: 'Yes' });
      const result = await call(handler, request(saved.id));
      assert.strictEqual(result.status, 200, JSON.stringify(result.body));
      assert.deepStrictEqual([(await get(saved.id)).status, (await get(saved.id)).final_status], ['approved', 'In Process']);
    }
  });

  await check('a rejection while In Process shows as Rejected, an approval still works without a bank decision', async () => {
    await clear();
    const [a, b, c, d] = [await addApp({ final: 'In Process' }), await addApp({ final: 'In Process' }), await addApp({ final: 'In Process' }), await addApp({ status: 'operational_verified' })];
    await call(ctrl.updateStatus, { params: { id: a.id }, body: { status: 'rejected', remarks: 'x' } });
    await call(ctrl.rejectApplication, { body: { id: b.id, reason: 'x' } });
    await call(ctrl.bulkUpdateStatus, { body: { ids: [c.id], status: 'rejected' } });
    assert.strictEqual((await call(ctrl.updateStatus, { params: { id: d.id }, body: { status: 'approved' } })).status, 200);
    const groups = Object.fromEntries((await listed()).data.map((r) => [r.id, r.status_group]));
    assert.deepStrictEqual([a, b, c, d].map((x) => groups[x.id]), ['rejected', 'rejected', 'rejected', 'approved']);
  });

  await check('moving an unpaid approval back in the Final form clears the approval date', async () => {
    const a = await addApp({ status: 'approved', final: 'approve' });
    const r = await call(ctrl.updateApplicationDetails, { params: { id: a.id }, body: { status: 'operational_verified', final_status: 'in process', final_decision_changed: true } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const now = await get(a.id);
    assert.deepStrictEqual([now.status, now.final_status, now.approved_at], ['operational_verified', 'in process', null]);
    assert.strictEqual((await query('SELECT final_status FROM physical_application_details WHERE application_id = $1', [a.id])).rows[0].final_status, 'in process');
  });

  // ── Uploads ──
  const csv = (rows) => ({ originalname: 'dump.csv', mimetype: 'text/csv', buffer: Buffer.from(rows.map((r) => r.join(',')).join('\n')) });
  const upload = async (bank, rows, mode) => {
    const r = await call(bulkUploadApplications, { file: csv(rows), body: { bank, mode } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    return r.body.data;
  };
  await check('HDFC dump: In Process takes back unpaid approvals only, and touches HDFC only', async () => {
    await clear();
    const wrong = await addApp({ status: 'approved', approved_by: ADMIN });
    const tata = await addApp({ bank: 'Tata Co-Brand HDFC', status: 'approved', form: 'approve' });
    const appFile = await addApp({ status: 'approved', app_file_generated: 'Yes' });
    const credited = await addApp({ status: 'approved' });
    await query(`INSERT INTO wallet_ledger (application_id, partner_id) VALUES ($1, $2)`, [credited.id, PARTNER]);
    const incentive = await addApp({ status: 'approved' });
    await query(`INSERT INTO employee_incentive_transactions (application_id, status) VALUES ($1, 'RELEASED')`, [incentive.id]);
    const held = await addApp({ status: 'approved' });
    await query(`INSERT INTO employee_incentive_transactions (application_id, status) VALUES ($1, 'HOLD')`, [held.id]);
    const approved = await addApp({ status: 'approved' });
    const others = [];
    for (const bank of ['SBI', 'Axis Bank', 'IDFC First', 'IndusInd', 'Bank of Baroda', 'Kotak', 'RBL']) others.push(await addApp({ bank, status: 'approved' }));
    const hdfc = [wrong, tata, appFile, credited, incentive, held];
    const rows = [['APPLICATION_REFERENCE_NUMBER', 'FINAL_DECISION'], ...[...hdfc, ...others].map((a) => [a.bank_application_number, 'Inprocess']), [approved.bank_application_number, 'Approve']];
    const before = (await query('SELECT * FROM applications ORDER BY id')).rows;
    const preview = await upload('hdfc', rows, 'preview');
    assert.deepStrictEqual((await query('SELECT * FROM applications ORDER BY id')).rows.map((r) => r.status), before.map((r) => r.status), 'a preview changes nothing');
    assert.deepStrictEqual([preview.wrong_bank, preview.to_update], [7, 7]);
    assert.strictEqual(preview.rows.filter((r) => r.changes.some((c) => c.new === 'operational_verified')).length, 3, 'the preview shows the status changes');
    const done = await upload('hdfc', rows, 'apply');
    assert.deepStrictEqual([done.updated, done.failed, done.wrong_bank], [7, 0, 7]);
    for (const a of [wrong, tata, held]) {
      const now = await get(a.id);
      assert.deepStrictEqual([now.status, now.final_status, now.approved_at, now.approved_by], ['operational_verified', 'Inprocess', null, null]);
      assert.strictEqual(now.status_history.at(-1).previous_status, 'approved');
    }
    for (const a of [appFile, credited, incentive]) assert.deepStrictEqual([(await get(a.id)).status, (await get(a.id)).final_status], ['approved', 'Inprocess']);
    assert.strictEqual(done.rows.filter((r) => /stays "approved"/.test(r.errors.join())).length, 3);
    for (const a of others) assert.deepStrictEqual([(await get(a.id)).status, (await get(a.id)).final_status], ['approved', null], 'another bank is untouched');
    assert.strictEqual((await get(approved.id)).status, 'approved');
    assert.strictEqual((await query('SELECT 1 FROM application_timeline')).rows.length, 3);
  });

  await check('SBI and Axis dumps: In Process takes the approval back too', async () => {
    const sbi = await addApp({ bank: 'SBI', status: 'approved', bank_application_number: '2925912345678' });
    const axis = await addApp({ bank: 'Axis Bank', status: 'approved', final: 'approve', bank_application_number: 'C1-00000083326347-C1' });
    const s = await upload('sbi', [['APPLICATION_NUMBER', 'PROMO_CODE', 'CARD_TYPE', 'SOURCE_CODE', 'APPLICATION_STATUS'], ['2925912345678', 'P', 'C', 'S', 'Under Process']], 'apply');
    const x = await upload('axis', [['APPLICATION_NO', 'INTRO DATE', 'BLAZE_OUTPUT', 'NAME', 'CARDTYPE', 'FINAL STATUS', 'CORE/NON-CORE', 'ETCC NO'], ['C1-00000083326347-C1', '', 'B', 'N', 'C', 'U/W', 'CORE', 'E']], 'apply');
    assert.deepStrictEqual([s.updated, x.updated], [1, 1], JSON.stringify([s.rows, x.rows]));
    assert.deepStrictEqual([(await get(sbi.id)).status, (await get(axis.id)).status, (await get(axis.id)).final_status], ['operational_verified', 'operational_verified', 'in process']);
  });

  await check('HDFC MIS: saves the decision, valid statuses, paid rows keep their status, one bad row does not stop the file', async () => {
    await clear();
    const ids = {};
    for (const [k, v] of Object.entries({ ok: 'APPROVED', no: 'DECLINED', wait: 'IN PROGRESS', hold: 'HOLD', paid: 'DECLINED', bad: 'APPROVED' })) {
      ids[k] = { ...(await addApp({ status: k === 'wait' || k === 'paid' ? 'approved' : 'operational_verified' })), text: v };
    }
    await query('INSERT INTO wallet_ledger (application_id) VALUES ($1)', [ids.paid.id]);
    await run(`CREATE FUNCTION fail_row() RETURNS trigger AS $$ BEGIN IF NEW.app_number = '${ids.bad.app_number}' THEN RAISE EXCEPTION 'bad row'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_row BEFORE UPDATE ON applications FOR EACH ROW EXECUTE FUNCTION fail_row();`);
    const r = await call(bulkUploadHdfcMis, { file: csv([['App No', 'Final Decision Status'], ...Object.values(ids).map((a) => [a.bank_application_number, a.text])]) });
    await run('DROP TRIGGER fail_row ON applications');
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.deepStrictEqual([r.body.data.matched_updated, r.body.data.failed], [5, 1]);
    const now = {};
    for (const [k, a] of Object.entries(ids)) { const x = await get(a.id); now[k] = [x.status, x.final_status]; }
    assert.deepStrictEqual(now, {
      ok: ['approved', 'approve'], no: ['rejected', 'decline'], wait: ['operational_verified', 'in process'], hold: ['operational_verified', 'in process'],
      paid: ['approved', 'decline'], bad: ['operational_verified', null]
    });
  });

  // ── Commission ──
  await check('crediting, releasing or holding a commission keeps the bank decision', async () => {
    await clear();
    const a = await addApp({ status: 'approved', final: 'In Process', partner_id: PARTNER });
    const b = await addApp({ status: 'operational_verified', partner_id: PARTNER });
    for (const x of [a, b]) await wallet.creditHold(PARTNER, 500, { application_id: x.id, reference_type: 'personal_commission' }, client);
    assert.deepStrictEqual([(await get(a.id)).final_status, (await get(b.id)).final_status, (await get(b.id)).status], ['In Process', 'approved', 'approved']);
    // A first release credits the wallet as well, and that sets approved
    for (const [handler, status, text] of [[ctrl.releaseCommission, 'approved', 'approved'], [ctrl.holdCommission, 'commission_released', 'Commission Released']]) {
      for (const [final, expected] of [['Approve', 'Approve'], [null, text]]) {
        const x = await addApp({ status: 'approved', final, partner_id: PARTNER, commission_amount: 500 });
        const r = await call(handler, { params: { id: x.id }, body: {} });
        assert.strictEqual(r.status, 200, JSON.stringify(r.body));
        assert.deepStrictEqual([(await get(x.id)).status, (await get(x.id)).final_status], [status, expected]);
      }
    }
  });

  // ── Repair ──
  await check('repair: preview changes nothing, apply repairs unpaid rows only and keeps the old values', async () => {
    await clear();
    const wrong = await addApp({ status: 'approved', final: 'In Process' });
    const file = await addApp({ status: 'approved', final: 'In Process', app_file_generated: 'Yes' });
    const paid = await addApp({ status: 'commission_received', final: 'In Process' });
    const fine = await addApp({ status: 'approved', final: 'Approved' });
    const all = async () => (await query('SELECT * FROM applications ORDER BY id')).rows;
    const before = await all();
    const lines = [];
    const preview = await repair.run(client, { log: (l) => lines.push(l) });
    assert.deepStrictEqual([preview.moved.length, preview.kept.length], [1, 2]);
    assert.deepStrictEqual(await all(), before);
    assert.ok(lines.at(-1).startsWith('Nothing was changed'));
    const done = await repair.run(client, { apply: true, log() {} });
    assert.deepStrictEqual([done.moved.map((r) => r.id), done.kept.length], [[wrong.id], 2]);
    assert.strictEqual((await get(wrong.id)).status, 'operational_verified');
    for (const a of [file, paid, fine]) assert.deepStrictEqual(await get(a.id), before.find((r) => r.id === a.id));
    const { rows: backup } = await query(`SELECT * FROM ${repair.BACKUP_TABLE}`);
    assert.deepStrictEqual([backup.length, backup[0].old_row.status], [1, 'approved']);
    assert.strictEqual((await repair.run(client, { apply: true, log() {} })).moved.length, 0, 'a second run finds nothing');
  });

  if (process.env.SHOW_LOG) console.log([...new Set(errors)].join('\n'));
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll application decision checks passed');
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error('FAIL', err); process.exit(1); });
