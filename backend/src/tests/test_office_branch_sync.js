/**
 * Office branch and gender on real SQL: candidate registration, automatic sync, selection, activation, Super Admin create/edit, HR account edit,
 * the employee report, the attendance report and the Senior HR screens.
 * The database is an in-process Postgres (PGlite) that exists only in memory. Your own database is never opened, no email is sent.
 * Setup of PGlite: see the top of test_salary_incentive_flow.js.
 */
const assert = require('assert');
const http = require('http');
const path = require('path');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.SKIP_DB = 'true';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/test';

let PGlite;
let uuid;
try {
  const dir = process.env.PGLITE_DIR || '@electric-sql/pglite';
  ({ PGlite } = require(process.env.PGLITE_DIR ? path.join(dir, 'dist/index.cjs') : dir));
  ({ uuid_ossp: uuid } = require(process.env.PGLITE_DIR ? path.join(dir, 'dist/contrib/uuid_ossp.cjs') : `${dir}/contrib/uuid_ossp`));
} catch (err) {
  console.log(`SKIPPED: PGlite is not installed (see the top of test_salary_incentive_flow.js). ${err.code || err.message}`);
  process.exit(0);
}

const pg = new PGlite({ extensions: { uuid_ossp: uuid } });
const query = async (sql, params) => {
  const res = params?.length ? await pg.query(sql, params.map((p) => (p === undefined ? null : p))) : (await pg.exec(sql)).at(-1) || { rows: [] };
  return { rows: res.rows, rowCount: res.rows.length || res.affectedRows || 0 };
};
const stub = (file, exports) => { const p = require.resolve(file); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
const logged = [];
const note = (...args) => logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
const silent = () => new Proxy({}, { get: () => async () => ({ url: null }) });
stub('../config/database', { query, getClient: async () => ({ query, release() {} }), pool: { on() {}, query } });
stub('../config/logger', { info() {}, debug() {}, http() {}, warn: note, error: note });
stub('../services/email/email.service.js', silent());
stub('../services/sms/sms.service.js', silent());
stub('../services/otp/msg91.service.js', silent());
stub('../services/aws/s3.service.js', silent());
stub('../modules/notifications/service.js', silent());
stub('../modules/admin/audit.service.js', silent());
stub('../modules/public/candidate-assessment.service.js', silent());
const pass = (req, res, next) => next();
stub('../middleware/authentication/jwtAuth.middleware.js', pass);
stub('../middleware/authorization/candidateOnboarding.middleware.js', pass);
stub('../middleware/attendance/requireDayUnlocked.middleware.js', pass);
stub('../modules/verification/identity-check.service.js', { requireValidIdentity: () => pass });
stub('../services/cache.service.js', silent());

const PUNE = 'PUNE - MAHARASHTRA';
const PATNA = 'PATNA - BIHAR';
const MUMBAI = 'MUMBAI - MAHARASHTRA'; // inactive
const ADMIN = '00000000-0000-4000-8000-000000000001';
const HR = '00000000-0000-4000-8000-000000000002';

const SCHEMA = `
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
  CREATE SEQUENCE candidate_reference_seq START 10001;
  CREATE TYPE user_role AS ENUM ('SUPER_ADMIN', 'ADMIN', 'HR', 'EMPLOYEE', 'PARTNER');
  CREATE TYPE user_status AS ENUM ('active', 'pending', 'suspended');
  CREATE TABLE users (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), email VARCHAR(255) UNIQUE, mobile VARCHAR(15) UNIQUE, role user_role NOT NULL, status user_status, password_hash TEXT, full_name TEXT,
    employee_id VARCHAR(50) UNIQUE, department TEXT, designation TEXT, branch_office VARCHAR(100), is_active BOOLEAN DEFAULT true, must_change_password BOOLEAN, created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ, last_login TIMESTAMPTZ);
  CREATE TABLE hr_profiles (user_id UUID, employee_id TEXT UNIQUE, full_name TEXT, email TEXT, mobile_number TEXT, designation TEXT, department TEXT, branch_office VARCHAR(100), status TEXT, updated_at TIMESTAMPTZ);
  CREATE TABLE employee_candidates (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), reference_code TEXT, full_name TEXT, first_name TEXT, middle_name TEXT, last_name TEXT, age INTEGER, mobile_number TEXT, email_id TEXT,
    date_of_birth DATE, current_address TEXT, address_flat_no TEXT, address_society TEXT, address_area TEXT, address_state TEXT, address_district TEXT, address_city TEXT, pincode TEXT, highest_qualification TEXT,
    education_stream TEXT, education_detail TEXT, pursuing_year TEXT, passing_year INTEGER, experience_type TEXT, total_experience_years NUMERIC, current_company TEXT, current_designation TEXT, last_salary_ctc NUMERIC,
    expected_salary NUMERIC, previous_salary NUMERIC, immediate_joining BOOLEAN, notice_period_days INTEGER, comfortable_with_location BOOLEAN, relevant_experience BOOLEAN, how_did_you_hear TEXT, referred_by_employee_id UUID,
    resume_url TEXT, resume_file_name TEXT, target_role TEXT, hr_name TEXT, selected_hr TEXT, hr_reference TEXT, assigned_hr_id UUID, assigned_hr_name TEXT, mobile_verified BOOLEAN, email_verified BOOLEAN, otp_verified BOOLEAN,
    interview_status TEXT, fluent_languages TEXT, branch_office VARCHAR(100), gender VARCHAR(10), created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ, offered_salary NUMERIC, annual_ctc NUMERIC, offered_designation TEXT,
    offered_department TEXT, expected_joining_date DATE, employee_id TEXT, interview_feedback TEXT, converted_to_employee_id UUID, conversion_date TIMESTAMPTZ);
  CREATE TABLE employees (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), user_id UUID UNIQUE REFERENCES users(id), candidate_id UUID, employee_id VARCHAR(50) UNIQUE, full_name TEXT, mobile_number VARCHAR(15) UNIQUE NOT NULL,
    email_id TEXT, designation TEXT, department TEXT, work_location TEXT, whatsapp_number TEXT, date_of_birth DATE, gender VARCHAR(10), offered_salary NUMERIC, annual_ctc NUMERIC, employment_type TEXT, emergency_contact_name TEXT,
    emergency_contact_number TEXT, current_address TEXT, permanent_address TEXT, company_name TEXT, joining_date DATE, branch_office VARCHAR(100), employee_status TEXT, activation_status TEXT, activated_at TIMESTAMPTZ,
    recruitment_source TEXT, interviewer_id UUID, interview_feedback TEXT, interview_result TEXT, fluent_languages TEXT, created_by UUID, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ);
  CREATE TABLE employee_hierarchy (employee_id UUID, team_leader_id UUID, manager_id UUID, senior_manager_id UUID, branch_head_id UUID, hierarchy_level TEXT, assigned_by UUID, is_active BOOLEAN, created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE employee_onboarding_checklist (employee_id UUID UNIQUE, interview_completed BOOLEAN, interview_completed_at TIMESTAMPTZ, employee_created BOOLEAN, employee_created_at TIMESTAMPTZ, joining_form_completed BOOLEAN, joining_form_completed_at TIMESTAMPTZ,
    kyc_submitted BOOLEAN, kyc_verified BOOLEAN, kyc_verified_at TIMESTAMPTZ, terms_completed BOOLEAN, activated BOOLEAN, activated_at TIMESTAMPTZ, overall_progress INTEGER, current_stage TEXT);
  CREATE TABLE partner_profiles (id UUID, user_id UUID, partner_code TEXT);
  CREATE TABLE banks (id UUID PRIMARY KEY);
  CREATE TABLE products (id UUID PRIMARY KEY, bank_id UUID, name TEXT, category TEXT, logo TEXT);
  ALTER TABLE banks ADD name TEXT;
  CREATE TABLE employee_product_links (employee_id UUID, product_id UUID, status TEXT);
  CREATE TABLE employee_joining_details (employee_id UUID UNIQUE, full_name TEXT, mobile_number TEXT, whatsapp_number TEXT, email_id TEXT, date_of_birth DATE, gender VARCHAR(10) NOT NULL, current_address TEXT, permanent_address TEXT,
    emergency_contact_name TEXT, emergency_contact_number TEXT, designation TEXT, department TEXT, joining_date DATE, work_location TEXT, reporting_manager TEXT, employment_type TEXT, highest_qualification TEXT, passing_year INTEGER,
    experience_type TEXT, previous_company TEXT, previous_designation TEXT, total_experience_years NUMERIC, offered_salary NUMERIC, annual_ctc NUMERIC, incentive_structure TEXT, target_applicable TEXT, notice_period_days INTEGER,
    referred_by TEXT, recruitment_source TEXT, bank_account_holder_name TEXT, bank_account_number TEXT, ifsc_code TEXT, pan_number TEXT, aadhaar_number TEXT, declaration_accepted BOOLEAN, declaration_date DATE,
    signature_ip_address TEXT, form_status TEXT, submitted_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ);
  CREATE TABLE employee_kyc (employee_id UUID UNIQUE, pan_number TEXT, aadhaar_number TEXT, bank_account_number TEXT, pan_document_url TEXT, aadhaar_document_url TEXT, bank_document_url TEXT, pan_status TEXT, pan_verified BOOLEAN,
    pan_rejection_reason TEXT, aadhaar_status TEXT, aadhaar_verified BOOLEAN, aadhaar_rejection_reason TEXT, bank_status TEXT, bank_verified BOOLEAN, bank_rejection_reason TEXT, kyc_status TEXT, reviewed_by UUID, reviewed_at TIMESTAMPTZ,
    review_notes TEXT, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ);
  CREATE TABLE employee_documents (employee_id UUID, document_type TEXT, verification_status TEXT, rejection_reason TEXT, created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE employee_terms_acceptance (employee_id UUID UNIQUE, terms_version TEXT, terms_content TEXT, accepted BOOLEAN, accepted_at TIMESTAMPTZ, verification_status TEXT, verification_notes TEXT, video_url TEXT, verified_by UUID,
    verified_at TIMESTAMPTZ, updated_at TIMESTAMPTZ);
  CREATE TABLE employee_attendance (id UUID PRIMARY KEY DEFAULT uuid_generate_v4(), employee_id UUID, attendance_date DATE, status TEXT, check_in_time TIMESTAMPTZ, check_out_time TIMESTAMPTZ, attendance_type TEXT, is_re_attendance BOOLEAN,
    source TEXT, verification_status TEXT, verification_reference TEXT, matched_environment_code TEXT, liveness_status TEXT, face_status TEXT, environment_status TEXT, created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE employee_tasks (employee_id UUID, task_date DATE, status TEXT, task_type TEXT, carried_from_date DATE, carry_count INTEGER);
  CREATE TABLE admin_working_hour_policies (is_enabled BOOLEAN, scope_type TEXT, user_id UUID, user_ids UUID[], designations TEXT[], roles TEXT[], schedule_config JSONB, priority INTEGER, created_at TIMESTAMPTZ);
  CREATE TABLE admin_working_hour_holidays (is_active BOOLEAN, holiday_date DATE, scope_type TEXT, user_id UUID, designations TEXT[], roles TEXT[]);
  CREATE TABLE employee_incentive_transactions (employee_id UUID, amount NUMERIC, status TEXT);
  CREATE TABLE customers (id UUID, created_by UUID);
  CREATE TABLE applications (id UUID, employee_id UUID, submitted_by UUID, partner_id UUID, status TEXT, final_status TEXT, approved_amount NUMERIC, loan_amount NUMERIC, commission_amount NUMERIC);
  INSERT INTO users (id, email, mobile, role, status, full_name, employee_id) VALUES
    ('${ADMIN}', 'sa@mail.test', '9000000001', 'SUPER_ADMIN', 'active', 'Admin', 'SA1'), ('${HR}', 'hr@mail.test', '9000000002', 'HR', 'active', 'Hema HR', 'HR1');
  INSERT INTO hr_profiles (user_id, employee_id, full_name) VALUES ('${HR}', 'HR1', 'Hema HR');
  INSERT INTO employees (user_id, employee_id, full_name, mobile_number, designation) VALUES ('${HR}', 'HR1', 'Hema HR', '9000000002', 'HR Manager');
  -- Saving this branch on this login fails, to see that nothing is half saved
  CREATE FUNCTION refuse() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'login could not be saved'; END $$ LANGUAGE plpgsql;
`;

const one = async (sql, params) => (await query(sql, params)).rows[0];
/** Branch on the employee record and on its login. */
const branches = async (mobile) => {
  const row = await one(`SELECT e.branch_office AS employee, u.branch_office AS login FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.mobile_number = $1`, [mobile]);
  return row && [row.employee, row.login];
};
const until = async (work) => {
  for (let i = 0; i < 100; i += 1) { const value = await work(); if (value) return value; await new Promise((r) => { setTimeout(r, 20); }); }
  throw new Error('timed out');
};
let passed = 0;
const test = async (name, work) => {
  try { await work(); passed += 1; console.log(`  ok - ${name}`); } catch (err) {
    console.error(`  FAILED - ${name}\n`, err, '\nLogged:', logged.slice(-8));
    process.exit(1);
  }
};

(async () => {
  await pg.exec(SCHEMA);
  const { MASTER_BRANCHES } = require('../constants/branches');
  const { updateAdmin } = require('../modules/super-admin/controller');
  const { getEmployeeReportData } = require('../modules/reports/reportQueries');
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { one(`SELECT id, role, email, mobile, full_name FROM users WHERE id = $1`, [req.headers['x-employee'] || ADMIN]).then((user) => { req.user = user; next(); }, next); });
  app.use('/careers', require('../modules/public/public.routes'));
  app.use('/employees', require('../modules/employee-management/employee-management.routes'));
  app.put('/admins/:id', updateAdmin);
  app.use('/employee', require('../modules/employee/employee.routes'));
  const auth = require('../middleware/authentication/auth.middleware');
  auth.authenticate = (req, res, next) => next();
  auth.syncUser = (req, res, next) => next();
  app.use('/hr', require('../modules/hr/hr.routes'));
  app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ success: false, message: err.message })); // eslint-disable-line no-unused-vars
  const server = http.createServer(app);
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const call = async (method, url, body, employee) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(employee && { 'x-employee': employee }) }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const good = async (...args) => { const res = await call(...args); assert.ok(res.status < 300, JSON.stringify(res.body)); return res.body; };
  const register = (mobile, branch, gender = 'Female') => call('POST', '/careers/register', {
    full_name: `Candidate ${mobile}`, mobile_number: mobile, email_id: `c${mobile}@mail.test`, highest_qualification: 'Graduate', branch_office: branch, selected_hr: 'Other', gender
  });
  const person = (mobile) => one(`SELECT id, user_id, candidate_id, gender, employee_status FROM employees WHERE mobile_number = $1`, [mobile]);
  /** Gender in Super Admin > Employee Details. */
  const shown = async (mobile) => (await good('GET', `/employees/${(await person(mobile)).id}`)).data.employee.gender;

  await test('registration still lists every branch, active and inactive', async () => {
    const list = (await good('GET', '/careers/branches')).data;
    assert.deepStrictEqual(list, MASTER_BRANCHES);
    assert.ok(list.some((b) => b.isActive) && list.some((b) => !b.isActive));
  });

  await test('registration saves the chosen branch on the candidate, the employee and the login', async () => {
    for (const [mobile, branch] of [['9100000001', PUNE], ['9100000002', MUMBAI]]) {
      const res = await register(mobile, branch);
      assert.ok(res.status < 300, JSON.stringify(res.body));
      assert.strictEqual((await one(`SELECT branch_office FROM employee_candidates WHERE mobile_number = $1`, [mobile])).branch_office, branch);
      assert.deepStrictEqual(await until(() => branches(mobile)), [branch, branch]);
    }
    assert.strictEqual((await register('9100000003', 'DELHI')).status, 400);
    assert.strictEqual((await register('9100000003', '')).status, 400);
  });

  await test('the automatic sync copies the branch, also to a login that already existed, and keeps a branch already set', async () => {
    await query(`INSERT INTO users (email, mobile, role, status, full_name, branch_office) VALUES ('old@mail.test', '9200000002', 'EMPLOYEE', 'active', 'Old login', NULL),
      ('set@mail.test', '9200000003', 'EMPLOYEE', 'active', 'Own branch', '${PATNA}'), ('direct@mail.test', '9200000004', 'EMPLOYEE', 'active', 'No candidate', '${PUNE}')`);
    await query(`INSERT INTO employee_candidates (reference_code, full_name, mobile_number, email_id, branch_office) VALUES
      ('CAND201', 'New', '9200000001', 'new@mail.test', '  patna -  bihar '), ('CAND202', 'Old login', '9200000002', 'old@mail.test', '${MUMBAI}'),
      ('CAND203', 'Own branch', '9200000003', 'set@mail.test', '${PUNE}'), ('CAND205', 'No branch', '9200000005', 'none@mail.test', NULL)`);
    const rows = (await good('GET', '/employees?lite=true&limit=100')).data;
    assert.deepStrictEqual(await branches('9200000001'), [PATNA, PATNA], logged.join('\n'));
    assert.deepStrictEqual(await branches('9200000002'), [MUMBAI, MUMBAI]);
    assert.deepStrictEqual(await branches('9200000003'), [PUNE, PATNA], 'the branch of the login is not overwritten');
    assert.deepStrictEqual(await branches('9200000004'), [PUNE, PUNE]);
    assert.deepStrictEqual(await branches('9200000005'), [null, null]);
    assert.strictEqual(rows.find((r) => r.mobile_number === '9200000001').branch_office, PATNA, 'the list sends the branch to the drawer');
  });

  await test('selecting a candidate gives the employee and the login the branch of the candidate', async () => {
    const cand = await one(`INSERT INTO employee_candidates (reference_code, full_name, mobile_number, email_id, branch_office) VALUES ('CAND301', 'Selected', '9300000001', 'sel@mail.test', '${MUMBAI}') RETURNING id`);
    await good('POST', `/hr/candidates/${cand.id}/select`, { offered_salary: 20000 });
    assert.deepStrictEqual(await branches('9300000001'), [MUMBAI, MUMBAI]);
  });

  await test('gender: required on registration, saved on the candidate and the employee, and shown in Employee Details', async () => {
    for (const gender of [undefined, '', 'Unknown']) {
      const refused = await call('POST', '/careers/register', { full_name: 'X', mobile_number: '9500000009', email_id: 'x9@mail.test', highest_qualification: '12th', branch_office: PUNE, gender });
      assert.deepStrictEqual([refused.status, refused.body.message], [400, 'Please select your Gender']);
    }
    for (const [mobile, gender] of [['9500000001', 'Female'], ['9500000002', 'Other'], ['9500000003', 'Male']]) {
      const res = await register(mobile, PUNE, gender);
      assert.strictEqual(res.status, 201, JSON.stringify(res.body));
      assert.strictEqual((await one(`SELECT gender FROM employee_candidates WHERE mobile_number = $1`, [mobile])).gender, gender);
      assert.strictEqual((await until(() => person(mobile))).gender, gender);
      assert.strictEqual(await shown(mobile), gender);
    }
  });

  await test('gender: stays the same through selection, the joining form, activation and a save by the Super Admin', async () => {
    const mobile = '9500000001';
    const { id: employee, user_id: login, candidate_id: candidate } = await person(mobile);
    await good('POST', `/hr/candidates/${candidate}/select`, { offered_salary: 20000 });
    assert.strictEqual(await shown(mobile), 'Female');
    assert.strictEqual((await good('POST', '/employee/joining-form', { full_name: 'Joined' }, login)).data.gender, 'Female', 'the joining form does not send a gender');
    await good('POST', `/employees/${employee}/kyc-verify`, { pan_action: 'VERIFIED', aadhaar_action: 'VERIFIED', bank_action: 'VERIFIED', video_action: 'VERIFIED' });
    assert.deepStrictEqual([(await person(mobile)).employee_status, await shown(mobile)], ['ACTIVE', 'Female']);
    assert.deepStrictEqual(await branches(mobile), [PUNE, PUNE]);
    for (const gender of [undefined, '']) await good('PUT', `/employees/${employee}`, { full_name: 'Saved', gender });
    assert.strictEqual(await shown(mobile), 'Female', 'a save without a gender keeps it');
    assert.strictEqual((await call('PUT', `/employees/${employee}`, { gender: 'Unknown' })).status, 400);
    await good('PUT', `/employees/${employee}`, { gender: 'Other' });
    await good('POST', `/hr/candidates/${candidate}/select`, { offered_salary: 20000 });
    assert.strictEqual(await shown(mobile), 'Other', 'a correction by the Super Admin is not undone by selecting again');
  });

  await test('gender: selection creates an employee with it, and an employee record made at login gets it too', async () => {
    const add = (code, mobile, gender) => one(`INSERT INTO employee_candidates (reference_code, full_name, mobile_number, email_id, gender) VALUES ($1, $1, $2, $1 || '@mail.test', $3) RETURNING id`, [code, mobile, gender]);
    await good('POST', `/hr/candidates/${(await add('CAND501', '9500000011', 'Female')).id}/select`, { offered_salary: 20000 });
    assert.strictEqual(await shown('9500000011'), 'Female');
    await add('CAND502', '9500000012', 'Female');
    const login = await one(`INSERT INTO users (email, mobile, role, status, full_name) VALUES ('login502@mail.test', '9500000012', 'EMPLOYEE', 'active', 'Login first') RETURNING id`);
    await call('POST', '/employee/joining-form', {}, login.id);
    assert.strictEqual((await person('9500000012'))?.gender, 'Female', logged.slice(-4).join('\n'));
  });

  await test('gender: the automatic sync copies it, fills an empty one and keeps one already set', async () => {
    await query(`INSERT INTO employee_candidates (reference_code, full_name, mobile_number, email_id, gender) VALUES
      ('CAND511', 'New', '9500000021', 'g1@mail.test', 'Female'), ('CAND512', 'Empty', '9500000022', 'g2@mail.test', 'Other'), ('CAND513', 'Set', '9500000023', 'g3@mail.test', 'Female'), ('CAND514', 'Before', '9500000024', 'g4@mail.test', NULL)`);
    await query(`INSERT INTO employees (employee_id, full_name, mobile_number, email_id, designation, gender) VALUES ('CAND512', 'Empty', '9500000022', 'g2@mail.test', 'TC', ''), ('CAND513', 'Set', '9500000023', 'g3@mail.test', 'TC', 'Male')`);
    const realNow = Date.now; // the sync runs at most once a minute
    Date.now = () => realNow() + 120000;
    try { await good('GET', '/employees?lite=true&limit=100'); } finally { Date.now = realNow; }
    const genders = await Promise.all(['9500000021', '9500000022', '9500000023', '9500000024'].map(async (m) => (await person(m)).gender));
    assert.deepStrictEqual(genders, ['Female', 'Other', 'Male', null], logged.slice(-4).join('\n'));
    await query(`INSERT INTO employee_joining_details (employee_id, gender) VALUES ($1, 'Other')`, [(await person('9500000024')).id]);
    assert.strictEqual(await shown('9500000024'), null, 'the placeholder of the joining form is not shown as a choice');
  });

  let id;
  await test('Super Admin create: active branch or none, saved on employee and login', async () => {
    const create = (mobile, extra) => call('POST', '/employees/create', { full_name: 'Created', mobile_number: mobile, ...extra });
    const made = await create('9400000001', { branch_office: PUNE });
    assert.strictEqual(made.status, 201, JSON.stringify(made.body));
    id = made.body.data.id;
    assert.deepStrictEqual(await branches('9400000001'), [PUNE, PUNE]);
    assert.strictEqual((await create('9400000002', { branch_office: '' })).status, 201);
    assert.strictEqual((await create('9400000003', {})).status, 201);
    assert.deepStrictEqual([await branches('9400000002'), await branches('9400000003')], [[null, null], [null, null]]);
    for (const branch of [MUMBAI, 'DELHI']) {
      const refused = await create('9400000004', { branch_office: branch });
      assert.deepStrictEqual([refused.status, refused.body.message], [400, 'Please select a valid active Office Branch']);
    }
    assert.strictEqual(await one(`SELECT id FROM users WHERE mobile = '9400000004'`), undefined);
  });

  await test('create: when the employee record fails, no login is left behind', async () => {
    await query(`CREATE TRIGGER no_employee BEFORE INSERT ON employees FOR EACH ROW WHEN (NEW.mobile_number = '9400000005') EXECUTE FUNCTION refuse()`);
    const failed = await call('POST', '/employees/create', { full_name: 'Half', mobile_number: '9400000005', branch_office: PUNE });
    assert.deepStrictEqual([failed.status, failed.body.message], [500, 'login could not be saved']);
    assert.strictEqual(await one(`SELECT id FROM users WHERE mobile = '9400000005'`), undefined);
  });

  await test('Super Admin edit: change, keep when not sent, clear, refuse', async () => {
    const edit = (branch, employee = id) => call('PUT', `/employees/${employee}`, { full_name: 'Edited', branch_office: branch });
    const saved = await edit(PATNA);
    assert.deepStrictEqual([saved.status, saved.body.data.branch_office], [200, PATNA], JSON.stringify(saved.body));
    assert.deepStrictEqual(await branches('9400000001'), [PATNA, PATNA]);
    await good('PUT', `/employees/${id}`, { full_name: 'Not sent' });
    assert.deepStrictEqual(await branches('9400000001'), [PATNA, PATNA]);
    assert.strictEqual((await good('GET', `/employees/${id}`)).data.employee.branch_office, PATNA, 'the drawer loads it');
    for (const branch of [MUMBAI, 'DELHI']) assert.strictEqual((await edit(branch)).status, 400);
    assert.strictEqual((await one(`SELECT full_name FROM employees WHERE id = $1`, [id])).full_name, 'Not sent', 'a refused save changes nothing');
    await edit('');
    assert.deepStrictEqual(await branches('9400000001'), [null, null]);
    await edit(PUNE);
    await edit(null);
    assert.deepStrictEqual(await branches('9400000001'), [null, null]);

    const inactive = await one(`SELECT id FROM employees WHERE mobile_number = '9100000002'`);
    assert.strictEqual((await edit(MUMBAI, inactive.id)).status, 200, 'an inactive branch already saved can stay');
    assert.deepStrictEqual(await branches('9100000002'), [MUMBAI, MUMBAI]);
  });

  await test('edit: an employee without a date of birth or gender can be saved, and the saved work location stays', async () => {
    await query(`UPDATE employees SET work_location = 'Old office', date_of_birth = NULL, gender = NULL WHERE id = $1`, [id]);
    await good('PUT', `/employees/${id}`, { full_name: 'No birth date', date_of_birth: '', gender: '', branch_office: PATNA });
    assert.deepStrictEqual(await branches('9400000001'), [PATNA, PATNA]);
    assert.deepStrictEqual(await one(`SELECT work_location, date_of_birth, gender FROM employees WHERE id = $1`, [id]), { work_location: 'Old office', date_of_birth: null, gender: null });
  });

  await test('attendance report and Senior HR screens show the branch that was saved, active, inactive or none', async () => {
    const seniorHr = require('../modules/senior-hr/senior-hr.service');
    const { getAttendanceReports } = require('../modules/attendance-reports/attendance-reports.service');
    const inactive = await one(`SELECT id FROM employees WHERE mobile_number = '9100000002'`);
    await query(`UPDATE employees SET employee_status = 'ACTIVE' WHERE id = $1`, [inactive.id]);
    await query(`INSERT INTO employee_attendance (employee_id, attendance_date, status, check_in_time) SELECT e, (NOW() AT TIME ZONE 'Asia/Kolkata')::date, 'PRESENT', NOW() FROM UNNEST($1::uuid[]) e`, [[id, inactive.id]]);
    const seen = async (employee, filter) => {
      const list = (await seniorHr.listEmployees({ branch: filter, limit: 100 })).rows.find((r) => r.id === employee);
      const report = (await getAttendanceReports({ branch: filter, limit: 100 })).data.find((r) => r.employee_id === employee);
      return [list?.branch, (await seniorHr.getEmployee(employee)).branch, report?.branch_office];
    };
    for (const branch of [PUNE, PATNA]) {
      await good('PUT', `/employees/${id}`, { branch_office: branch });
      assert.deepStrictEqual(await seen(id, branch), [branch, branch, branch]);
    }
    await good('PUT', `/employees/${id}`, { branch_office: '' });
    assert.deepStrictEqual(await seen(id, 'NOT_SET'), [null, null, null]);
    assert.deepStrictEqual(await seen(inactive.id, MUMBAI), [MUMBAI, MUMBAI, MUMBAI]);
    const { gender } = await person('9100000002');
    assert.deepStrictEqual([gender, (await seniorHr.getEmployee(inactive.id)).gender], ['Female', 'Female']);
  });

  await test('edit: when the login cannot be saved, the employee is not changed and the real error is sent', async () => {
    await good('PUT', `/employees/${id}`, { full_name: 'Before', branch_office: PUNE });
    await query(`CREATE TRIGGER no_login BEFORE UPDATE ON users FOR EACH ROW WHEN (NEW.mobile = '9400000001' AND NEW.branch_office = '${PATNA}') EXECUTE FUNCTION refuse()`);
    const failed = await call('PUT', `/employees/${id}`, { full_name: 'After', branch_office: PATNA });
    assert.deepStrictEqual([failed.status, failed.body.message], [500, 'login could not be saved']);
    assert.strictEqual((await one(`SELECT full_name FROM employees WHERE id = $1`, [id])).full_name, 'Before');
    assert.deepStrictEqual(await branches('9400000001'), [PUNE, PUNE]);
  });

  await test('PATCH /:id/branch follows the same rules', async () => {
    const patch = (body) => call('PATCH', `/employees/${id}/branch`, body);
    assert.strictEqual((await patch({})).status, 400);
    assert.strictEqual((await patch({ branch_office: MUMBAI })).status, 400);
    assert.strictEqual((await patch({ branch_office: '' })).status, 200);
    assert.deepStrictEqual(await branches('9400000001'), [null, null]);
    assert.strictEqual((await patch({ branch_code: 'PUNE' })).body.data.branch_office, PUNE);
    assert.deepStrictEqual(await branches('9400000001'), [PUNE, PUNE]);
  });

  await test('HR account edit: login, HR profile and employee record get the same branch', async () => {
    const all = async () => [...await branches('9000000002'), (await one(`SELECT branch_office FROM hr_profiles WHERE user_id = $1`, [HR])).branch_office];
    await good('PUT', `/admins/${HR}`, { branch_office: PATNA });
    assert.deepStrictEqual(await all(), [PATNA, PATNA, PATNA]);
    await good('PUT', `/admins/${HR}`, { fullName: 'Hema HR' });
    assert.deepStrictEqual(await all(), [PATNA, PATNA, PATNA], 'not sent: stays');
    assert.strictEqual((await call('PUT', `/admins/${HR}`, { branch_office: MUMBAI })).status, 400);
    await good('PUT', `/admins/${HR}`, { branch_office: '' });
    assert.deepStrictEqual(await all(), [null, null, null]);
  });

  await test('the employee report shows the real branch', async () => {
    const report = await getEmployeeReportData();
    const branchOf = (mobile) => report.find((r) => r.mobile === mobile).branch;
    assert.deepStrictEqual(['9100000001', '9100000002', '9200000001', '9400000001', '9400000002'].map(branchOf), [PUNE, MUMBAI, PATNA, PUNE, 'N/A']);
    assert.ok(!report.some((r) => r.branch === 'Head Office'));
  });

  server.close();
  console.log(`\n${passed} passed, 0 failed`);
  process.exit(0);
})().catch((err) => { console.error(err, logged.slice(-8)); process.exit(1); });
