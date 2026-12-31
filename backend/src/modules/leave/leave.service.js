/**
 * Leave applications.
 *  - The reporting line (Team Leader, Manager, Senior Manager, Branch Head) approves one after the other, then the Super Admin.
 *    The Super Admin can decide at any stage. A Sub Admin only sees the list. Nobody decides on their own leave.
 *  - A leave is full days, one half day, or mixed: each working day is a full day, a first half or a second half (day_breakdown).
 *  - The employee can withdraw a leave until the final decision.
 *  - The final approval writes LEAVE (paid) or HALF_DAY (0.5 day) per day to attendance, in the same transaction. Payroll reads it from there.
 *    A day with a check-in or other attendance is never overwritten; it is named to the approver.
 *  - A person with two employee profiles counts as one.
 * Files are only sent by getMedicalReport, never in a list.
 */
const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');
const payroll = require('../payroll/payroll.service');
const { logAction } = require('../admin/audit.service');
const { lockSalary } = require('../incentives/designation-incentive.service');
const { getOwnEmployeeIds, branchValue } = require('../senior-hr/senior-hr.service');
const { resolveEmployeeId } = require('../attendance/resolve-employee.helper');
const { resolveLinkedIncentiveEmployeeIds } = require('../../utils/helpers/employeeIncentiveRules');
const { isDay } = require('../../utils/helpers/designationIncentiveCalc');

const MEDICAL = 'Medical Emergency';
const REASONS = [MEDICAL, 'Family Issues / Family Emergency', 'Educational Purpose', 'Family Function', 'Personal Work', 'Religious Function', 'Other'];
const SESSIONS = ['FIRST_HALF', 'SECOND_HALF'];
const DAY_TYPES = ['FULL_DAY', ...SESSIONS];
const STATUSES = ['PENDING_SUPER_ADMIN', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED'];
const STATUS_WORDS = { APPROVED: 'approved', REJECTED: 'rejected', CANCELLED: 'withdrawn' };
const MAX_DAYS_BACK = 7;
const MAX_DAYS_AHEAD = 180;
const MAX_RANGE_DAYS = 183;
const PAGE_SIZE = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const dayNumber = (day) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const dayAt = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
const showDay = (day) => day.split('-').reverse().join('-');
const dayCount = (n) => `${n} day${n === 1 ? '' : 's'}`;

const isSubAdmin = (user) => user?.is_sub_admin === true || [user?.role, user?.actual_role].some((r) => String(r || '').toUpperCase() === 'SUB_ADMIN');
const isSuperAdmin = (user) => String(user?.role || '').toUpperCase() === 'SUPER_ADMIN' && !isSubAdmin(user);
const isPending = (status) => status.startsWith('PENDING');

// ── People ────────────────────────────────────────────────────────────────────

/** All active profiles of a person, the one attendance uses first (as in Senior HR attendance). */
const loadActiveProfiles = async (ids, db = query) => (await db(`
  SELECT id, employee_id AS code, full_name, TO_CHAR(joining_date, 'YYYY-MM-DD') AS joining_date FROM employees
  WHERE id = ANY($1::uuid[]) AND COALESCE(employee_status::text, 'ACTIVE') = 'ACTIVE'
  ORDER BY (user_id IS NOT NULL) DESC, CASE WHEN employee_id ~ '^CAND' THEN 0 WHEN employee_id ~ '^EMP' THEN 1 ELSE 2 END, created_at ASC NULLS LAST, id
`, [ids])).rows;

/** Every profile id of the logged-in employee. */
const loadOwnIds = async (user) => {
  const id = await resolveEmployeeId(user);
  if (!id) throw fail('Employee profile not found', 404);
  return resolveLinkedIncentiveEmployeeIds(id);
};

/** Reporting line of a person, lowest first: active employees only, never the person. */
const loadApprovalChain = async (ids) => {
  const { rows: [h] } = await query(`
    SELECT team_leader_id, manager_id, senior_manager_id, branch_head_id FROM employee_hierarchy
    WHERE employee_id = ANY($1::uuid[]) AND is_active = true ORDER BY (employee_id = $2) DESC, assigned_at DESC NULLS LAST LIMIT 1
  `, [ids, ids[0]]);
  const wanted = [...new Set([h?.team_leader_id, h?.manager_id, h?.senior_manager_id, h?.branch_head_id].filter(Boolean).map(String))].filter((id) => !ids.includes(id));
  const active = new Set((await loadActiveProfiles(wanted)).map((p) => String(p.id)));
  return wanted.filter((id) => active.has(id));
};

// ── Days ──────────────────────────────────────────────────────────────────────

/** Every day from start to end, off: 'WEEKLY_OFF', 'HOLIDAY' or null on a working day. Calendar of the employee, as payroll counts it. */
const listDays = async (ids, start, end) => {
  const calendars = new Map();
  const days = [];
  for (let n = dayNumber(start); n <= dayNumber(end); n += 1) {
    const day = dayAt(n);
    const month = day.slice(0, 7);
    if (!calendars.has(month)) calendars.set(month, await payroll.getWorkCalendar(ids, Number(month.slice(0, 4)), Number(month.slice(5))));
    const { isWorkday, holidays } = calendars.get(month);
    days.push({ date: day, off: !isWorkday(WEEKDAYS[new Date(n * DAY_MS).getUTCDay()]) ? 'WEEKLY_OFF' : holidays.has(day) ? 'HOLIDAY' : null });
  }
  return days;
};
const listWorkingDays = async (ids, start, end) => (await listDays(ids, start, end)).filter((d) => !d.off).map((d) => d.date);

const creditOf = (type) => (type === 'FULL_DAY' ? 1 : 0.5);
const toDay = (date, type) => ({ date, type, days: creditOf(type) });
const sumDays = (days) => days.reduce((sum, d) => sum + creditOf(d.type), 0);

/** The days of a saved leave. Rows from before day_breakdown: every working day. */
const breakdownOf = async (ids, leave) => leave.day_breakdown
  || (await listWorkingDays(ids, leave.start_date, leave.end_date)).map((day) => toDay(day, leave.leave_type === 'HALF_DAY' ? leave.half_day_session || 'HALF_DAY' : 'FULL_DAY'));

const checkRange = (start, end) => {
  if (!isDay(start) || !isDay(end)) throw fail('Please choose valid leave dates');
  if (end < start) throw fail('The end date cannot be before the start date');
  if (dayNumber(end) - dayNumber(start) + 1 > MAX_RANGE_DAYS) throw fail(`One application can cover at most ${MAX_RANGE_DAYS} days`);
};

/** The days of a range for the form, so the employee can choose per working day. */
const getCalendar = async (user, { start_date: start, end_date: end } = {}) => {
  checkRange(String(start || ''), String(end || ''));
  return { days: await listDays(await loadOwnIds(user), start, end) };
};

// ── Sending a leave ───────────────────────────────────────────────────────────

const readFile = (file) => {
  if (!file) return null;
  const isPdf = file.buffer.subarray(0, 5).toString('latin1') === '%PDF-';
  const isJpeg = file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  if (!isPdf && !isJpeg) throw fail('The medical report must be a real PDF, JPG or JPEG file');
  return { buffer: file.buffer, name: String(file.originalname || 'medical-report').slice(0, 200), type: isPdf ? 'application/pdf' : 'image/jpeg' };
};

/** The chosen type per date of a mixed leave, sent as JSON: [{ date, type }]. */
const readDayTypes = (text) => {
  let days;
  try { days = JSON.parse(text); } catch { days = null; }
  if (!Array.isArray(days) || days.length > MAX_RANGE_DAYS || days.some((d) => !isDay(d?.date) || !DAY_TYPES.includes(d.type))) throw fail('Please choose full day, first half or second half for each day');
  const types = new Map(days.map((d) => [d.date, d.type]));
  if (types.size !== days.length) throw fail('Each date can only be chosen once');
  return types;
};

/** Checks the form. Past days are only for sick leave and half days. */
const readForm = (body = {}, file = null) => {
  const type = String(body.leave_type || '').toUpperCase();
  if (!['FULL_DAY', 'HALF_DAY', 'MIXED'].includes(type)) throw fail('Please choose full day, half day or mixed days');
  if (!REASONS.includes(body.reason)) throw fail('Please choose a leave reason');
  const description = String(body.description || '').trim();
  if (description.length < 3) throw fail('Please describe the reason for your leave');
  if (description.length > 1000) throw fail('The description can have at most 1000 letters');

  const start = String(body.start_date || '').trim();
  const end = String(body.end_date || '').trim();
  checkRange(start, end);
  if (type === 'HALF_DAY' && start !== end) throw fail('A half-day leave is for one date only');
  const session = type === 'HALF_DAY' ? String(body.half_day_session || '').toUpperCase() : null;
  if (type === 'HALF_DAY' && !SESSIONS.includes(session)) throw fail('Please choose first half or second half');
  const dayTypes = type === 'MIXED' ? readDayTypes(body.day_breakdown) : null;

  const back = dayNumber(todayIst()) - dayNumber(start);
  if (back > 0 && type === 'FULL_DAY' && body.reason !== MEDICAL) throw fail(`Past dates are only possible for ${MEDICAL} or a half day`);
  if (back > MAX_DAYS_BACK) throw fail(`Leave can be applied for at most ${MAX_DAYS_BACK} days back`);
  if (-back > MAX_DAYS_AHEAD) throw fail(`Leave can be applied for at most ${MAX_DAYS_AHEAD} days ahead`);

  const report = body.reason === MEDICAL ? readFile(file) : null;
  if (body.reason === MEDICAL && !report) throw fail(`A medical report is required for ${MEDICAL}`);
  return { type, reason: body.reason, description, start, end, session, dayTypes, report };
};

/** What is saved for the working days of the form. Weekly offs and holidays the form still named are left out. */
const planDays = (form, workingDays) => {
  const days = workingDays.map((day) => {
    const type = form.dayTypes ? form.dayTypes.get(day) : form.session || 'FULL_DAY';
    if (!type) throw fail(`Please choose full day, first half or second half for ${showDay(day)}`);
    if (type === 'FULL_DAY' && day < todayIst() && form.reason !== MEDICAL) throw fail(`Past dates are only possible for ${MEDICAL} or a half day (${showDay(day)})`);
    return toDay(day, type);
  });
  const half = days.filter((d) => d.type !== 'FULL_DAY').length;
  // Mixed days that are all full, or one half day, are saved as what they are
  const single = half === 1 && days.length === 1 && form.start === form.end;
  return { days, half, full: days.length - half, total: sumDays(days), type: !half ? 'FULL_DAY' : single ? 'HALF_DAY' : 'MIXED', session: single ? days[0].type : null };
};

const inTransaction = async (work) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const result = await work(client.query.bind(client));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
};

const apply = async (user, body, file) => {
  const form = readForm(body, file);
  const ids = await loadOwnIds(user);
  const [profile, ...others] = await loadActiveProfiles(ids);
  if (!profile) throw fail('Only active employees can apply for leave', 403);
  const joined = [profile, ...others].map((p) => p.joining_date).filter(Boolean).sort()[0];
  if (joined && form.start < joined) throw fail(`Leave cannot start before your joining date (${showDay(joined)})`);

  const days = await listWorkingDays(ids, form.start, form.end);
  if (!days.length) throw fail(form.start === form.end ? 'This date is a weekly off or holiday. You do not need leave for it.' : 'These dates are only weekly offs and holidays. You do not need leave for them.');
  const plan = planDays(form, days);
  const chain = await loadApprovalChain([String(profile.id), ...ids.filter((id) => id !== String(profile.id))]);
  const status = chain.length ? 'PENDING_APPROVAL' : 'PENDING_SUPER_ADMIN';

  const id = await inTransaction(async (db) => {
    // Two applications of one person sent at the same moment take turns, whichever profile is used
    for (const own of [...ids].sort()) await db(`SELECT pg_advisory_xact_lock(hashtext('leave:' || $1::text))`, [own]);
    const { rows: [other] } = await db(`
      SELECT TO_CHAR(start_date, 'DD-MM-YYYY') AS start, TO_CHAR(end_date, 'DD-MM-YYYY') AS "end", status FROM employee_leave_applications
      WHERE (employee_id = ANY($1::uuid[]) OR profile_ids && $1::uuid[]) AND status NOT IN ('REJECTED', 'CANCELLED') AND start_date <= $3::date AND end_date >= $2::date
      ORDER BY start_date LIMIT 1
    `, [ids, form.start, form.end]);
    if (other) throw fail(`You already have ${other.status === 'APPROVED' ? 'an approved' : 'a pending'} leave for ${other.start === other.end ? other.start : `${other.start} to ${other.end}`}`, 409);
    const { rows: [row] } = await db(`
      INSERT INTO employee_leave_applications (employee_id, profile_ids, leave_type, reason, description, half_day_count, full_day_count, half_day_session, total_days, start_date, end_date,
        medical_report, medical_report_name, medical_report_mimetype, approval_chain, approval_step, current_approver_id, status, day_breakdown)
      VALUES ($1, $2::uuid[], $3, $4, $5, $6, $7, $8, $9, $10::date, $11::date, $12, $13, $14, $15::jsonb, 0, $16, $17, $18::jsonb) RETURNING id
    `, [profile.id, ids, plan.type, form.reason, form.description, plan.half, plan.full, plan.session, plan.total, form.start, form.end,
      form.report?.buffer || null, form.report?.name || null, form.report?.type || null, JSON.stringify(chain), chain[0] || null, status, JSON.stringify(plan.days)]);
    return row.id;
  });
  await logAction(user, 'LEAVE_APPLIED', id, { employee_id: profile.id, leave_type: plan.type, start_date: form.start, end_date: form.end, total_days: plan.total });
  return { id, status, total_days: plan.total, message: `Your leave application for ${dayCount(plan.total)} was sent.` };
};

// ── Reading ───────────────────────────────────────────────────────────────────

// remarks: what the approvers wrote, oldest first
const LEAVE_SQL = `
  SELECT l.id, l.leave_type, l.reason, l.description, l.half_day_session, l.half_day_count::float AS half_days, l.full_day_count AS full_days, l.total_days::float AS total_days, TO_CHAR(l.start_date, 'YYYY-MM-DD') AS start_date, TO_CHAR(l.end_date, 'YYYY-MM-DD') AS end_date,
    l.status, l.rejection_remark, (l.medical_report_name IS NOT NULL) AS has_medical_report, l.attendance_result, l.created_at, l.decided_at,
    e.full_name AS employee_name, e.employee_id AS employee_code, e.designation, d.full_name AS decided_by, CASE WHEN l.status = 'PENDING_APPROVAL' THEN w.full_name END AS waiting_with,
    COALESCE((
      SELECT JSON_AGG(JSON_BUILD_OBJECT('by', COALESCE(a.full_name, au.full_name), 'role', COALESCE(g.actor_role, 'APPROVER'), 'action', g.action, 'remark', g.remark, 'at', g.created_at) ORDER BY g.created_at)
      FROM employee_leave_approval_logs g LEFT JOIN employees a ON a.id = g.approver_id LEFT JOIN users au ON au.id = g.actor_user_id
      WHERE g.application_id = l.id AND g.remark IS NOT NULL
    ), '[]'::json) AS remarks
  FROM employee_leave_applications l
  JOIN employees e ON e.id = l.employee_id
  LEFT JOIN users d ON d.id = l.decided_by
  LEFT JOIN employees w ON w.id = l.current_approver_id`;

const listOwn = async (user) => {
  const ids = await loadOwnIds(user);
  return (await query(`${LEAVE_SQL} WHERE (l.employee_id = ANY($1::uuid[]) OR l.profile_ids && $1::uuid[]) AND l.deleted_by_employee = false ORDER BY l.created_at DESC`, [ids])).rows;
};

/** Leave of the team that waits for this approver. */
const listForApprover = async (user) => {
  const ids = await loadOwnIds(user);
  return (await query(`
    ${LEAVE_SQL} WHERE l.status = 'PENDING_APPROVAL' AND l.current_approver_id = ANY($1::uuid[]) AND NOT (l.employee_id = ANY($1::uuid[]) OR l.profile_ids && $1::uuid[]) ORDER BY l.created_at
  `, [ids])).rows;
};

const listAll = async (user, { status = '', search = '', page = 1 } = {}) => {
  const params = [`%${String(search).trim().slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`];
  const where = `WHERE (e.full_name ILIKE $1 OR e.employee_id ILIKE $1 OR l.reason ILIKE $1)`;
  const { rows: totals } = await query(`SELECT l.status, COUNT(*)::int AS n FROM employee_leave_applications l JOIN employees e ON e.id = l.employee_id ${where} GROUP BY 1`, params);
  const counts = Object.fromEntries(STATUSES.map((s) => [s, totals.find((t) => t.status === s)?.n || 0]));
  const wanted = STATUSES.includes(String(status).toUpperCase()) ? String(status).toUpperCase() : STATUSES[0];
  const totalPages = Math.max(1, Math.ceil(counts[wanted] / PAGE_SIZE));
  const current = Math.min(totalPages, Math.max(1, parseInt(page, 10) || 1));
  const { rows } = await query(`${LEAVE_SQL} ${where} AND l.status = $2 ORDER BY l.created_at ${wanted.startsWith('PENDING') ? 'ASC' : 'DESC'}, l.id LIMIT ${PAGE_SIZE} OFFSET ${(current - 1) * PAGE_SIZE}`, [...params, wanted]);
  return { rows, counts, page: current, total: counts[wanted], total_pages: totalPages, can_decide: isSuperAdmin(user) };
};

/**
 * Who may open one application, as the parameters of VISIBLE_SQL: [own profile ids or null for all, ids as an approver].
 * The reporting line is the one saved with the application. Somebody who left the company is no approver any more.
 */
const loadAccess = async (user) => {
  if (isSuperAdmin(user) || isSubAdmin(user)) return [null, []];
  const ids = await loadOwnIds(user);
  return [ids, (await loadActiveProfiles(ids)).length ? ids : []];
};
const VISIBLE_SQL = `($2::uuid[] IS NULL OR l.employee_id = ANY($2::uuid[]) OR l.profile_ids && $2::uuid[] OR l.approval_chain ?| $3::text[] OR l.current_approver_id = ANY($3::uuid[]))`;

/** Approved days in this month and this year (of today, in India) and pending ones, over all profiles of the person. */
const summarizeLeaves = async (ids) => {
  const today = todayIst();
  const [year, month] = [today.slice(0, 4), today.slice(0, 7)];
  const { rows } = await query(`
    SELECT leave_type, half_day_session, status, day_breakdown, TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date, TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date FROM employee_leave_applications
    WHERE (employee_id = ANY($1::uuid[]) OR profile_ids && $1::uuid[])
      AND (status LIKE 'PENDING%' OR (status = 'APPROVED' AND start_date <= MAKE_DATE($2::int, 12, 31) AND end_date >= MAKE_DATE($2::int, 1, 1)))
  `, [ids, Number(year)]);
  const count = { approved_month: { days: 0, applications: 0 }, approved_year: { days: 0, applications: 0 }, pending: { days: 0, applications: 0 } };
  const add = (key, days) => { if (days.length) { count[key].days += sumDays(days); count[key].applications += 1; } };
  for (const row of rows) {
    const days = await breakdownOf(ids, row);
    if (row.status !== 'APPROVED') { add('pending', days); continue; }
    add('approved_month', days.filter((d) => d.date.startsWith(month)));
    add('approved_year', days.filter((d) => d.date.startsWith(year)));
  }
  return { month, year, ...count };
};

/** Every step from sending to the final decision. state: DONE, APPROVED, REJECTED, WAITING, UPCOMING, SKIPPED or CANCELLED. */
const buildTimeline = async (ids, leave) => {
  const chain = leave.approval_chain.map(String);
  const [{ rows: logs }, { rows: people }, { rows: [line = {}] }] = await Promise.all([
    query(`
      SELECT g.approver_id, g.action, g.remark, g.created_at AS at, COALESCE(e.full_name, u.full_name) AS name, g.actor_role FROM employee_leave_approval_logs g
      LEFT JOIN employees e ON e.id = g.approver_id LEFT JOIN users u ON u.id = g.actor_user_id WHERE g.application_id = $1 ORDER BY g.created_at, g.id
    `, [leave.id]),
    query('SELECT id, full_name, designation FROM employees WHERE id = ANY($1::uuid[])', [chain]),
    query(`SELECT team_leader_id, manager_id, senior_manager_id, branch_head_id FROM employee_hierarchy WHERE employee_id = ANY($1::uuid[]) AND is_active = true
      ORDER BY (employee_id = $2) DESC, assigned_at DESC NULLS LAST LIMIT 1`, [ids, leave.employee_id])
  ]);
  const roleOf = (id, person) => [['team_leader_id', 'Team Leader'], ['manager_id', 'Manager'], ['senior_manager_id', 'Senior Manager'], ['branch_head_id', 'Branch Head']]
    .find(([key]) => String(line[key]) === id)?.[1] || person?.designation || 'Approver';
  const logStep = (role, log) => ({ role, name: log.name, state: log.action === 'REJECT' ? 'REJECTED' : 'APPROVED', at: log.at, remark: log.remark });

  const approverLogs = logs.filter((l) => !['SUPER_ADMIN', 'EMPLOYEE'].includes(l.actor_role));
  const unknown = approverLogs.filter((l) => !chain.includes(String(l.approver_id))); // the profile was merged into another one or deleted
  const open = isPending(leave.status);
  const steps = [{ role: 'Employee', name: leave.employee_name, state: 'DONE', at: leave.created_at, remark: null }];
  chain.forEach((id, i) => {
    const person = people.find((p) => String(p.id) === id);
    const log = approverLogs.find((l) => String(l.approver_id) === id) || (!person && unknown.shift());
    if (log) { steps.push(logStep(roleOf(id, person), log)); return; }
    const waiting = leave.status === 'PENDING_APPROVAL' && i === leave.approval_step;
    const state = waiting ? 'WAITING' : leave.status === 'PENDING_APPROVAL' && i > leave.approval_step ? 'UPCOMING' : 'SKIPPED';
    steps.push({ role: roleOf(id, person), name: (waiting && leave.waiting_with) || person?.full_name || null, state, at: null, remark: null });
  });
  const final = logs.find((l) => l.actor_role === 'SUPER_ADMIN');
  if (final) steps.push(logStep('Super Admin', final));
  else if (open) steps.push({ role: 'Super Admin', name: null, state: leave.status === 'PENDING_SUPER_ADMIN' ? 'WAITING' : 'UPCOMING', at: null, remark: null });
  else if (leave.status === 'CANCELLED') steps.push({ role: 'Employee', name: leave.employee_name, state: 'CANCELLED', at: logs.find((l) => l.action === 'WITHDRAW')?.at || null, remark: null });
  return steps;
};

/** One application with its days, the leave summary of the employee and the approval steps. */
const getDetails = async (user, id) => {
  const access = await loadAccess(user);
  const { rows: [row] } = await query(`
    SELECT x.*, l.employee_id, l.profile_ids, l.approval_chain, l.approval_step, l.current_approver_id, l.day_breakdown,
      COALESCE(NULLIF(TRIM(e.department), ''), u.department) AS department, COALESCE(NULLIF(TRIM(e.branch_office), ''), u.branch_office) AS branch
    FROM (${LEAVE_SQL} WHERE l.id = $1) x JOIN employee_leave_applications l ON l.id = x.id JOIN employees e ON e.id = l.employee_id LEFT JOIN users u ON u.id = e.user_id
    WHERE ${VISIBLE_SQL}
  `, [id, ...access]);
  if (!row) throw fail('Leave application not found', 404);
  const { employee_id: employeeId, profile_ids: profileIds, approval_chain: chain, approval_step: step, current_approver_id: current, day_breakdown: saved, ...leave } = row;
  const ids = [...new Set([employeeId, ...(await resolveLinkedIncentiveEmployeeIds(employeeId)), ...profileIds].map(String))];
  const myIds = [...(await getOwnEmployeeIds(user.id)), ...(access[0] || [])].map(String);
  const own = ids.some((e) => myIds.includes(e));
  const [days, summary, timeline] = await Promise.all([
    breakdownOf(ids, { ...leave, day_breakdown: saved }), summarizeLeaves(ids), buildTimeline(ids, { ...leave, employee_id: employeeId, approval_chain: chain, approval_step: step })
  ]);
  return {
    ...leave, branch: branchValue(leave.branch) || null, days, summary, timeline,
    can_decide: !own && isPending(leave.status) && (isSuperAdmin(user) || (leave.status === 'PENDING_APPROVAL' && !isSubAdmin(user) && myIds.includes(String(current)))),
    can_open_report: leave.has_medical_report && !isSubAdmin(user)
  };
};

/** The file, for the employee, their reporting line and the Super Admin. Never for a Sub Admin. */
const getMedicalReport = async (user, id) => {
  if (isSubAdmin(user)) throw fail('Sub Admins cannot open medical reports', 403);
  const { rows: [row] } = await query(`
    SELECT l.medical_report, l.medical_report_name, l.medical_report_mimetype FROM employee_leave_applications l
    WHERE l.id = $1 AND l.medical_report IS NOT NULL AND ${VISIBLE_SQL}
  `, [id, ...(await loadAccess(user))]);
  if (!row) throw fail('Medical report not found', 404);
  return {
    file: Buffer.from(row.medical_report), type: row.medical_report_mimetype === 'application/pdf' ? 'application/pdf' : 'image/jpeg',
    name: String(row.medical_report_name || 'medical-report').replace(/[^a-zA-Z0-9._-]/g, '_')
  };
};

/** Takes back an own leave that is not decided yet. A decision at the same moment wins or loses as a whole. */
const withdraw = async (user, id) => {
  const ids = await loadOwnIds(user);
  const leave = await inTransaction(async (db) => {
    const { rows: [row] } = await db(`
      SELECT employee_id, status, TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date, TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date FROM employee_leave_applications
      WHERE id = $1 AND (employee_id = ANY($2::uuid[]) OR profile_ids && $2::uuid[]) FOR UPDATE
    `, [id, ids]);
    if (!row) throw fail('Leave application not found', 404);
    if (!isPending(row.status)) throw fail(`This application is already ${STATUS_WORDS[row.status]} and cannot be withdrawn`, 409);
    await db(`UPDATE employee_leave_applications SET status = 'CANCELLED', current_approver_id = NULL, updated_at = NOW() WHERE id = $1`, [id]);
    await db(`INSERT INTO employee_leave_approval_logs (application_id, approver_id, action, actor_user_id, actor_role) VALUES ($1, NULL, 'WITHDRAW', $2, 'EMPLOYEE')`, [id, user.id]);
    return row;
  });
  await logAction(user, 'LEAVE_WITHDRAWN', id, { employee_id: leave.employee_id, start_date: leave.start_date, end_date: leave.end_date });
  return { id, status: 'CANCELLED', message: 'Your leave application was withdrawn.' };
};

/** Hides a closed leave from the employee's own list. The application stays for the Super Admin. */
const hideOwn = async (user, id) => {
  const ids = await loadOwnIds(user);
  const { rows } = await query(`
    UPDATE employee_leave_applications SET deleted_by_employee = true, deleted_at = NOW(), updated_at = NOW()
    WHERE id = $1 AND (employee_id = ANY($2::uuid[]) OR profile_ids && $2::uuid[]) AND status NOT LIKE 'PENDING%' AND deleted_by_employee = false RETURNING id
  `, [id, ids]);
  if (!rows.length) throw fail('Only approved, rejected or withdrawn applications can be removed from your history');
  return { id, message: 'Application removed from your history.' };
};

// ── Deciding ──────────────────────────────────────────────────────────────────

/**
 * Writes the approved days [{ date, type }]: LEAVE for a full day, HALF_DAY for a half. A day with a check-in, or with any attendance other than Absent, stays as it is.
 * Returns { written: [dates], skipped: [dates], leave: number of LEAVE days written, half_day: number of HALF_DAY days written }.
 */
const writeAttendance = async (db, ids, employeeId, days) => {
  const { rows } = await db(`
    SELECT employee_id, attendance_date::text AS day, status, (check_in_time IS NOT NULL) AS checked_in FROM employee_attendance
    WHERE employee_id = ANY($1::uuid[]) AND attendance_date = ANY($2::date[]) ORDER BY attendance_date, id FOR UPDATE
  `, [ids, days.map((d) => d.date)]);
  const written = [];
  const skipped = [];
  const count = { LEAVE: 0, HALF_DAY: 0 };
  for (const { date: day, type } of days) {
    const status = type === 'FULL_DAY' ? 'LEAVE' : 'HALF_DAY';
    const saved = rows.filter((r) => r.day === day);
    if (saved.some((r) => r.checked_in || (r.status !== 'ABSENT' && r.status !== status))) { skipped.push(day); continue; }
    // The condition also covers a check-in that was saved after the rows were read
    const { rows: done } = await db(`
      INSERT INTO employee_attendance (employee_id, attendance_date, status, attendance_type, verification_status, verification_reference, source, created_at, updated_at)
      VALUES ($1, $2::date, $3, 'FULL_TIME', 'VERIFIED', 'LEAVE-APPROVED', 'SYSTEM', NOW(), NOW())
      ON CONFLICT (employee_id, attendance_date) DO UPDATE SET status = EXCLUDED.status, attendance_type = EXCLUDED.attendance_type, verification_status = EXCLUDED.verification_status,
        verification_reference = EXCLUDED.verification_reference, source = EXCLUDED.source, is_re_attendance = FALSE, updated_at = NOW()
      WHERE employee_attendance.check_in_time IS NULL AND employee_attendance.status IN ('ABSENT', EXCLUDED.status)
      RETURNING id
    `, [saved[0]?.employee_id || employeeId, day, status]);
    (done.length ? written : skipped).push(day);
    if (done.length) count[status] += 1;
  }
  return { written, skipped, leave: count.LEAVE, half_day: count.HALF_DAY };
};

/** After the attendance is saved: pending payrolls are calculated again, approved and paid ones are only named. */
const updatePayrolls = async (ids, start, end) => {
  const notes = [];
  const warnings = [];
  try {
    const { recalculated, failed } = await payroll.recalculatePendingPayrolls(ids, { from: start });
    if (recalculated) notes.push(`Pending payrolls calculated again: ${recalculated}.`);
    if (failed) warnings.push(`Payrolls not calculated: ${failed}. Please generate them again.`);
    const { rows } = await query(`
      SELECT TO_CHAR(MAKE_DATE(year, month, 1), 'Mon YYYY') AS label FROM payroll_records
      WHERE employee_id = ANY($1::uuid[]) AND status IN ('APPROVED', 'PAID') AND MAKE_DATE(year, month, 1) BETWEEN DATE_TRUNC('month', $2::date) AND $3::date ORDER BY year, month
    `, [ids, start, end]);
    if (rows.length) warnings.push(`The payroll of ${rows.map((r) => r.label).join(', ')} is already approved or paid and was not changed.`);
  } catch (err) {
    logger.error(`[LEAVE] pending payrolls were not calculated again: ${err.message}`);
    warnings.push('The pending payrolls could not be calculated again. Please generate them again.');
  }
  return { notes, warnings };
};

/** The next active person of the reporting line after this step, or null: the Super Admin is next. */
const findNextApprover = async (db, chain, step, skipIds) => {
  const active = new Set((await loadActiveProfiles(chain, db)).map((p) => String(p.id)));
  for (let next = step + 1; next < chain.length; next += 1) {
    if (active.has(chain[next]) && !skipIds.includes(chain[next])) return { id: chain[next], step: next };
  }
  return null;
};

const decide = async (user, id, body = {}) => {
  if (isSubAdmin(user)) throw fail('Sub Admins can only view leave applications', 403);
  const action = String(body.action || '').toUpperCase();
  if (!['APPROVE', 'REJECT'].includes(action)) throw fail('Please choose approve or reject');
  const remark = String(body.remark || '').trim().slice(0, 1000) || null;

  const superAdmin = isSuperAdmin(user);
  const myIds = superAdmin ? [] : await loadOwnIds(user);
  const ownIds = new Set([...(await getOwnEmployeeIds(user.id)), ...myIds].map(String));

  const { rows: [found] } = await query(`SELECT employee_id, leave_type, half_day_session, day_breakdown, TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date, TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date FROM employee_leave_applications WHERE id = $1`, [id]);
  if (!found) throw fail('Leave application not found', 404);
  const ids = await resolveLinkedIncentiveEmployeeIds(found.employee_id);
  let days = [];
  if (superAdmin && action === 'APPROVE') {
    // A day that became a holiday or weekly off after the application was sent needs no leave
    const working = new Set(await listWorkingDays(ids, found.start_date, found.end_date));
    days = (await breakdownOf(ids, found)).filter((d) => working.has(d.date));
  }

  const result = await inTransaction(async (db) => {
    const { rows: [leave] } = await db(`
      SELECT id, employee_id, profile_ids, status, approval_chain, approval_step, current_approver_id FROM employee_leave_applications WHERE id = $1 FOR UPDATE
    `, [id]);
    if (!leave) throw fail('Leave application not found', 404);
    if ([leave.employee_id, ...leave.profile_ids, ...ids].some((e) => ownIds.has(String(e)))) throw fail('You cannot decide on your own leave', 403);
    if (!isPending(leave.status)) throw fail(`This application is already ${STATUS_WORDS[leave.status]}`, 409);
    if (!superAdmin && !(leave.status === 'PENDING_APPROVAL' && myIds.includes(String(leave.current_approver_id)))) throw fail('This application is not waiting for your approval', 403);

    let status = action === 'REJECT' ? 'REJECTED' : 'APPROVED';
    let next = null;
    let attendance = null;
    if (action === 'APPROVE' && !superAdmin) {
      next = await findNextApprover(db, leave.approval_chain.map(String), leave.approval_step, [...ownIds, ...ids]);
      status = next ? 'PENDING_APPROVAL' : 'PENDING_SUPER_ADMIN';
    } else if (action === 'APPROVE') {
      const [profile] = await loadActiveProfiles(ids, db);
      if (!profile) throw fail('This employee is not active any more. The leave can only be rejected.', 409);
      // A payroll approval at the same moment is waited for, or waits for this
      for (const own of [...ids].sort()) await lockSalary(db, own, { exclusive: true });
      attendance = await writeAttendance(db, ids, profile.id, days);
    }
    const final = ['APPROVED', 'REJECTED'].includes(status);
    await db(`
      UPDATE employee_leave_applications SET status = $2, current_approver_id = $3, approval_step = $4, rejection_remark = $5, attendance_result = $6::jsonb,
        decided_by = $7, decided_at = CASE WHEN $8::boolean THEN NOW() END, updated_at = NOW() WHERE id = $1
    `, [id, status, next?.id || null, next?.step ?? leave.approval_step, action === 'REJECT' ? remark : null, attendance && JSON.stringify(attendance), final ? user.id : null, final]);
    await db(`INSERT INTO employee_leave_approval_logs (application_id, approver_id, action, remark, actor_user_id, actor_role) VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, superAdmin ? null : leave.current_approver_id, action, remark, user.id, superAdmin ? 'SUPER_ADMIN' : 'APPROVER']);
    return { status, attendance };
  });

  await logAction(user, `LEAVE_${action === 'REJECT' ? 'REJECTED' : result.status === 'APPROVED' ? 'APPROVED' : 'FORWARDED'}`, id, { employee_id: found.employee_id, start_date: found.start_date, end_date: found.end_date, remark, attendance: result.attendance });
  if (result.status !== 'APPROVED') {
    return { id, status: result.status, message: { REJECTED: 'The leave application was rejected.', PENDING_APPROVAL: 'Approved and sent to the next approver.', PENDING_SUPER_ADMIN: 'Approved and sent to the Super Admin.' }[result.status], warning: null };
  }
  const { written, skipped, leave: leaveDays, half_day: halfDays } = result.attendance;
  const marked = [leaveDays && `Leave: ${dayCount(leaveDays)}`, halfDays && `Half Day: ${dayCount(halfDays)}`].filter(Boolean).join(', ');
  const { notes, warnings } = written.length ? await updatePayrolls(ids, written[0], written.at(-1)) : { notes: [], warnings: [] };
  if (skipped.length) warnings.unshift(`Not changed, because attendance is already saved for these days: ${skipped.map(showDay).join(', ')}.`);
  return {
    id, status: 'APPROVED', attendance: result.attendance, warning: warnings.join(' ') || null,
    message: ['The leave was approved.', written.length ? `Attendance marked as ${marked}.` : 'No attendance was changed.', ...notes].join(' ')
  };
};

module.exports = { getCalendar, apply, listOwn, listForApprover, listAll, getDetails, getMedicalReport, withdraw, hideOwn, decide, isSubAdmin };
