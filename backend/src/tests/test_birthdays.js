/**
 * Birthdays on real SQL: who is listed, what is sent to the screens, the reporting line, and the email job with a mocked mailer.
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
try {
  const dir = process.env.PGLITE_DIR || '@electric-sql/pglite';
  ({ PGlite } = require(process.env.PGLITE_DIR ? path.join(dir, 'dist/index.cjs') : dir));
} catch (err) {
  console.log(`SKIPPED: PGlite is not installed (see the top of test_salary_incentive_flow.js). ${err.code || err.message}`);
  process.exit(0);
}

const pg = new PGlite();
const query = async (sql, params) => {
  const res = params?.length ? await pg.query(sql, params) : (await pg.exec(sql)).at(-1) || { rows: [] };
  return { rows: res.rows, rowCount: res.rows.length || res.affectedRows || 0 };
};
const stub = (file, exports) => { const p = require.resolve(file); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
const logs = [];
const log = (...args) => logs.push(args.join(' '));
stub('../config/database', { query, getClient: async () => ({ query, release() {} }), pool: { on() {}, query } });
stub('../config/logger', { info: log, warn: log, error: log, debug() {}, http() {} });
let mailer;
stub('../services/email/email.service', { sendEmail: (mail) => mailer(mail) });
let schedule;
stub('node-cron', { schedule: (...args) => { schedule = args; } });
let currentUser;
stub('../middleware/authentication/jwtAuth.middleware.js', (req, res, next) => { req.user = { ...currentUser }; next(); });

const { getBirthdays, getTeamBirthdaysToday, sendTeamBirthdaysToday } = require('../modules/employee-management/birthday.service');
const { initBirthdayEmailJob, processBirthdayEmails } = require('../jobs/birthdayEmail.job');
const { migrateBirthdayEmailLog } = require('../database/migrations/migrate_birthday_email_log');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const user = (n) => id(1000 + n);
const userOf = (employeeId) => user(Number(employeeId.slice(-12)));
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const names = (rows) => rows.map((r) => r.name).sort();
let next = 0;
/** One employee and their login. The birthday defaults to today, in 1992 (a leap year). */
const add = async (name, { born = `1992${today.slice(4)}`, status = 'ACTIVE', active = true, login = true, above = {}, role = 'EMPLOYEE' } = {}) => {
  const n = ++next;
  if (login !== null) await query(`INSERT INTO users VALUES ($1, $2, $3, NULL, $4)`, [user(n), name, role, login]);
  await query(`INSERT INTO employees VALUES ($1, $2, $3, $4, $5, $6, 'Telecaller', $7, $8, '9999900000', 25000)`,
    [id(n), `CAND${n}`, login === null ? null : user(n), name, `${name.toLowerCase()}@mail.test`, born, status, active]);
  await query(`INSERT INTO employee_hierarchy VALUES ($1, $2, $3, $4, $5, true, NOW())`, [id(n), above.bh || null, above.sm || null, above.m || null, above.tl || null]);
  return id(n);
};
const check = async (name, run) => { await run(); console.log('ok  ', name); };

(async () => {
  await pg.exec(`
    CREATE TABLE users (id UUID PRIMARY KEY, full_name TEXT, role TEXT, designation TEXT, is_active BOOLEAN);
    CREATE TABLE employees (id UUID PRIMARY KEY, employee_id TEXT, user_id UUID, full_name TEXT, email_id TEXT, date_of_birth DATE,
      designation TEXT, employee_status TEXT, is_active BOOLEAN, mobile_number TEXT, offered_salary NUMERIC);
    CREATE TABLE employee_hierarchy (employee_id UUID, branch_head_id UUID, senior_manager_id UUID, manager_id UUID, team_leader_id UUID, is_active BOOLEAN, updated_at TIMESTAMPTZ);
    CREATE TABLE messenger_assignments (account_user_id UUID, assigned_messenger_user_id UUID, status TEXT);
  `);
  await migrateBirthdayEmailLog();
  await migrateBirthdayEmailLog();

  await check('dates: today, tomorrow, 30 days, year end and 29 February', async () => {
    await add('Leap', { born: '1996-02-29' });
    await add('NewYear', { born: '1990-01-05' });
    const on = async (day) => { const r = await getBirthdays(day); return [names(r.today), r.upcoming.map((p) => [p.name, p.days_until, p.day, p.month])]; };
    assert.deepStrictEqual(await on('2027-02-28'), [['Leap'], []], 'no 29 February in 2027');
    assert.deepStrictEqual(await on('2028-02-28'), [[], [['Leap', 1, 29, 2]]], 'leap year: the day itself');
    assert.deepStrictEqual(await on('2028-02-29'), [['Leap'], []]);
    assert.deepStrictEqual(await on('2028-03-01'), [[], []], 'over');
    assert.deepStrictEqual(await on('2026-12-30'), [[], [['NewYear', 6, 5, 1]]], 'across the year end');
    assert.deepStrictEqual(await on('2026-12-06'), [[], [['NewYear', 30, 5, 1]]], '30 days is the limit');
    assert.deepStrictEqual(await on('2026-12-05'), [[], []], '31 days is too far');
    await pg.exec('DELETE FROM employees; DELETE FROM users; DELETE FROM employee_hierarchy;');
  });

  const bh = await add('Branch');
  const sm = await add('Senior', { above: { bh } });
  const m = await add('Manager', { above: { sm } });
  const m2 = await add('OtherManager', { above: { sm } });
  const tl = await add('Leader', { above: { m } });
  const tc = await add('Caller', { above: { tl } });
  await add('Colleague', { above: { tl } });
  await add('FarCaller', { above: { m: m2 } });
  await add('Outsider');
  await add('Terminated', { status: 'TERMINATED', above: { tl } });
  await add('Inactive', { status: 'INACTIVE', above: { tl } });
  await add('Onboarding', { status: 'ONBOARDING', above: { tl } });
  await add('SwitchedOff', { active: false, above: { tl } });
  await add('LoginOff', { login: false, above: { tl } });
  await add('NoLogin', { login: null, above: { tl } });
  await add('NoDate', { born: null, above: { tl } });
  const ACTIVE = ['Branch', 'Caller', 'Colleague', 'FarCaller', 'Leader', 'Manager', 'NoLogin', 'OtherManager', 'Outsider', 'Senior'];

  await check('only active staff, and only the public fields', async () => {
    const { today: rows } = await getBirthdays();
    assert.deepStrictEqual(names(rows), ACTIVE);
    for (const row of rows) assert.deepStrictEqual(Object.keys(row).sort(), ['day', 'days_until', 'designation', 'employee_code', 'month', 'name', 'user_id']);
    assert.ok(!/1992|99999|25000|mail\.test/.test(JSON.stringify(rows)));
  });

  await check('reporting line: below at any level, supervisors, and colleagues of the same supervisor', async () => {
    assert.deepStrictEqual(names(await getTeamBirthdaysToday(tc)), ['Colleague', 'Leader', 'NoLogin']);
    assert.deepStrictEqual(names(await getTeamBirthdaysToday(tl)), ['Caller', 'Colleague', 'Manager', 'NoLogin']);
    assert.deepStrictEqual(names(await getTeamBirthdaysToday(m)), ['Caller', 'Colleague', 'Leader', 'NoLogin', 'OtherManager', 'Senior']);
    assert.deepStrictEqual(names(await getTeamBirthdaysToday(sm)), ['Branch', 'Caller', 'Colleague', 'FarCaller', 'Leader', 'Manager', 'NoLogin', 'OtherManager']);
    assert.deepStrictEqual(names(await getTeamBirthdaysToday(bh)), ACTIVE.filter((n) => !['Branch', 'Outsider'].includes(n)));
    assert.deepStrictEqual(await getTeamBirthdaysToday(null), []);
  });

  await check('a loop in the hierarchy does not hang', async () => {
    await query(`UPDATE employee_hierarchy SET team_leader_id = $1 WHERE employee_id = $2`, [tc, bh]);
    assert.ok((await getTeamBirthdaysToday(tc)).length > 0);
    await query(`UPDATE employee_hierarchy SET team_leader_id = NULL WHERE employee_id = $1`, [bh]);
  });

  const app = express();
  app.use('/employees', require('../modules/employee-management/employee-management.routes'));
  app.get('/employee/birthdays/today', (req, res, nxt) => { req.user = currentUser; req.employee = { id: tc }; nxt(); }, sendTeamBirthdaysToday);
  app.use((err, req, res, nxt) => res.status(500).json({ message: err.message })); // eslint-disable-line no-unused-vars
  const server = http.createServer(app).listen(0);
  const get = async (url) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${url}`); return { status: r.status, body: await r.json() }; };

  await check('GET /employees/birthdays: Admin and Super Admin only, not read as an employee id', async () => {
    for (const [role, status] of [['SUPER_ADMIN', 200], ['ADMIN', 200], ['EMPLOYEE', 403], ['PARTNER', 403]]) {
      currentUser = { id: user(1), role };
      const { status: got, body } = await get('/employees/birthdays');
      assert.strictEqual(got, status, role);
      if (status === 200) assert.strictEqual(body.data.today.length, ACTIVE.length);
    }
  });

  await check('GET /employee/birthdays/today: the Wish button follows the Messenger rules', async () => {
    const me = userOf(tc);
    currentUser = { id: me, role: 'EMPLOYEE' };
    const allowed = async () => (await get('/employee/birthdays/today')).body.data.filter((p) => p.can_message).map((p) => [p.name, p.user_id]);
    assert.deepStrictEqual(await allowed(), []);
    await query(`INSERT INTO messenger_assignments VALUES ($1, $2, 'ACTIVE')`, [me, userOf(tl)]);
    assert.deepStrictEqual(await allowed(), [['Leader', userOf(tl)]], 'an assigned contact, with the user id');
  });
  server.close();

  const saved = async () => (await query('SELECT employee_id::text AS id, birthday_year FROM employee_birthday_email_notifications')).rows;
  const deliver = async (reply) => { const mails = []; mailer = async (mail) => { mails.push(mail); return reply(mail); }; logs.length = 0; await processBirthdayEmails(); return mails; };

  await check('no email service: nothing is recorded, so the next run tries again', async () => {
    assert.strictEqual((await deliver(() => ({ messageId: 'email-processed' }))).length, ACTIVE.length);
    assert.deepStrictEqual(await saved(), []);
    assert.ok(logs.some((l) => l.includes('Failed for CAND')));
  });

  await check('one failure does not stop the others, and only that one is tried again', async () => {
    const first = await deliver((mail) => { if (mail.to === 'caller@mail.test') throw new Error(`rejected ${mail.to}`); return { MessageId: 'ses' }; });
    assert.strictEqual(first.length, ACTIVE.length);
    assert.strictEqual((await saved()).length, ACTIVE.length - 1);
    assert.ok(!logs.join('\n').includes('@mail.test'), 'no address in the log');
    const second = await deliver(() => ({ messageId: 'smtp' }));
    assert.deepStrictEqual(second.map((mail) => mail.to), ['caller@mail.test']);
  });

  await check('no second email in the same year, also when two servers run together', async () => {
    assert.strictEqual((await deliver(() => ({ MessageId: 'ses' }))).length, 0);
    await pg.exec('DELETE FROM employee_birthday_email_notifications');
    const mails = [];
    mailer = async (mail) => { mails.push(mail.to); return { MessageId: 'ses' }; };
    await Promise.all([processBirthdayEmails(), processBirthdayEmails()]);
    assert.strictEqual(mails.length, ACTIVE.length);
    assert.strictEqual(new Set(mails).size, ACTIVE.length);
    assert.ok((await saved()).every((r) => r.birthday_year === Number(today.slice(0, 4))));
  });

  await check('the email: signature, and a name cannot add HTML', async () => {
    await pg.exec('DELETE FROM employee_birthday_email_notifications');
    await query(`UPDATE employees SET full_name = '<b>Caller</b>' WHERE id = $1`, [tc]);
    const mail = (await deliver(() => ({ MessageId: 'ses' }))).find((x) => x.to === 'caller@mail.test');
    assert.ok(mail.html.includes('Yohesa Marketing &amp; Consultation Pvt. Ltd.') && mail.text.includes('Yohesa Marketing & Consultation Pvt. Ltd.'));
    assert.ok(mail.html.includes('&lt;b&gt;Caller') && !mail.html.includes('<b>Caller'));
  });

  await check('a database problem is logged, not thrown', async () => {
    await pg.exec('ALTER TABLE employees RENAME TO employees_gone');
    await deliver(() => ({ MessageId: 'ses' }));
    assert.ok(logs.some((l) => l.includes('Job failed')));
  });

  await check('schedule: hourly from 9 AM to 6 PM in India', async () => {
    initBirthdayEmailJob();
    assert.deepStrictEqual([schedule[0], schedule[1], schedule[2]], ['0 9-18 * * *', processBirthdayEmails, { timezone: 'Asia/Kolkata', noOverlap: true }]);
  });

  console.log('\nAll birthday tests passed.');
  process.exit(0);
})().catch((err) => { console.error('FAILED', err); process.exit(1); });
