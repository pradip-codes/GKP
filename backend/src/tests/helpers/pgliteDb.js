/**
 * An in-process Postgres (PGlite) that exists only in memory, for tests that need real SQL. Your own database is never opened.
 *
 *   npm i --prefix <folder> @electric-sql/pglite
 *   PGLITE_DIR=<folder>/node_modules/@electric-sql/pglite node src/tests/<test>.js
 *
 * Only the columns that matter are declared in SCHEMA; any other column or table a query names is added empty.
 */
const path = require('path');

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
`;

/** @returns the database, or null (with a message) when PGlite is not installed */
const createTestDb = () => {
  let PGlite;
  try {
    const dir = process.env.PGLITE_DIR || '@electric-sql/pglite';
    ({ PGlite } = require(process.env.PGLITE_DIR ? path.join(dir, 'dist/index.cjs') : dir));
  } catch (err) {
    console.log(`SKIPPED: PGlite is not installed (see src/tests/helpers/pgliteDb.js). ${err.code || err.message}`);
    return null;
  }
  const pg = new PGlite();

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
  return { run, query, client, isInTransaction: () => inTransaction };
};

module.exports = { createTestDb, SCHEMA };
