/**
 * Leave applications.
 *  - The reporting line (Team Leader, Manager, Senior Manager, Branch Head) approves one after the other, then the Super Admin.
 *    The Super Admin can decide at any stage. A Sub Admin only sees the list. Nobody decides on their own leave.
 *  - The final approval writes LEAVE (paid) or HALF_DAY (0.5 day) to attendance, in the same transaction. Payroll reads it from there.
 *    A day with a check-in or other attendance is never overwritten; it is named to the approver.
 *  - A person with two employee profiles counts as one.
 * Files are only sent by getMedicalReport, never in a list.
 */
const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');
const payroll = require('../payroll/payroll.service');
const { logAction } = require('../admin/audit.service');
const { lockSalary } = require('../incentives/designation-incentive.service');
const { getOwnEmployeeIds } = require('../senior-hr/senior-hr.service');
const { resolveEmployeeId } = require('../attendance/resolve-employee.helper');
const { resolveLinkedIncentiveEmployeeIds } = require('../../utils/helpers/employeeIncentiveRules');
const { isDay } = require('../../utils/helpers/designationIncentiveCalc');

const MEDICAL = 'Medical Emergency';
const REASONS = [MEDICAL, 'Family Issues / Family Emergency', 'Educational Purpose', 'Family Function', 'Personal Work', 'Religious Function', 'Other'];
const SESSIONS = ['FIRST_HALF', 'SECOND_HALF'];
const STATUSES = ['PENDING_SUPER_ADMIN', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'];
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

/** Working days from start to end: without the weekly offs and holidays of the employee, as payroll counts them. */
const listWorkingDays = async (ids, start, end) => {
  const calendars = new Map();
  const days = [];
  for (let n = dayNumber(start); n <= dayNumber(end); n += 1) {
    const day = dayAt(n);
    const month = day.slice(0, 7);
    if (!calendars.has(month)) calendars.set(month, await payroll.getWorkCalendar(ids, Number(month.slice(0, 4)), Number(month.slice(5))));
    const { isWorkday, holidays } = calendars.get(month);
    if (isWorkday(WEEKDAYS[new Date(n * DAY_MS).getUTCDay()]) && !holidays.has(day)) days.push(day);
  }
  return days;
};

// ── Sending a leave ───────────────────────────────────────────────────────────

const readFile = (file) => {
  if (!file) return null;
  const isPdf = file.buffer.subarray(0, 5).toString('latin1') === '%PDF-';
  const isJpeg = file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  if (!isPdf && !isJpeg) throw fail('The medical report must be a real PDF, JPG or JPEG file');
  return { buffer: file.buffer, name: String(file.originalname || 'medical-report').slice(0, 200), type: isPdf ? 'application/pdf' : 'image/jpeg' };
};

/** Checks the form. Past days are only for sick leave and half days. */
const readForm = (body = {}, file = null) => {
  const type = String(body.leave_type || '').toUpperCase();
  if (!['FULL_DAY', 'HALF_DAY'].includes(type)) throw fail('Please choose full day or half day');
  if (!REASONS.includes(body.reason)) throw fail('Please choose a leave reason');
  const description = String(body.description || '').trim();
  if (description.length < 3) throw fail('Please describe the reason for your leave');
  if (description.length > 1000) throw fail('The description can have at most 1000 letters');

  const start = String(body.start_date || '').trim();
  const end = String(body.end_date || '').trim();
  if (!isDay(start) || !isDay(end)) throw fail('Please choose valid leave dates');
  if (end < start) throw fail('The end date cannot be before the start date');
  if (type === 'HALF_DAY' && start !== end) throw fail('A half-day leave is for one date only');
  const session = type === 'HALF_DAY' ? String(body.half_day_session || '').toUpperCase() : null;
  if (type === 'HALF_DAY' && !SESSIONS.includes(session)) throw fail('Please choose first half or second half');

  const back = dayNumber(todayIst()) - dayNumber(start);
  if (back > 0 && type === 'FULL_DAY' && body.reason !== MEDICAL) throw fail(`Past dates are only possible for ${MEDICAL} or a half day`);
  if (back > MAX_DAYS_BACK) throw fail(`Leave can be applied for at most ${MAX_DAYS_BACK} days back`);
  if (-back > MAX_DAYS_AHEAD) throw fail(`Leave can be applied for at most ${MAX_DAYS_AHEAD} days ahead`);
  if (dayNumber(end) - dayNumber(start) + 1 > MAX_RANGE_DAYS) throw fail(`One application can cover at most ${MAX_RANGE_DAYS} days`);

  const report = body.reason === MEDICAL ? readFile(file) : null;
  if (body.reason === MEDICAL && !report) throw fail(`A medical report is required for ${MEDICAL}`);
  return { type, reason: body.reason, description, start, end, session, report };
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
  const total = form.type === 'HALF_DAY' ? 0.5 : days.length;
  const chain = await loadApprovalChain([String(profile.id), ...ids.filter((id) => id !== String(profile.id))]);
  const status = chain.length ? 'PENDING_APPROVAL' : 'PENDING_SUPER_ADMIN';

  const id = await inTransaction(async (db) => {
    // Two applications of one person sent at the same moment take turns, whichever profile is used
    for (const own of [...ids].sort()) await db(`SELECT pg_advisory_xact_lock(hashtext('leave:' || $1::text))`, [own]);
    const { rows: [other] } = await db(`
      SELECT TO_CHAR(start_date, 'DD-MM-YYYY') AS start, TO_CHAR(end_date, 'DD-MM-YYYY') AS "end", status FROM employee_leave_applications
      WHERE (employee_id = ANY($1::uuid[]) OR profile_ids && $1::uuid[]) AND status <> 'REJECTED' AND start_date <= $3::date AND end_date >= $2::date
      ORDER BY start_date LIMIT 1
    `, [ids, form.start, form.end]);
    if (other) throw fail(`You already have ${other.status === 'APPROVED' ? 'an approved' : 'a pending'} leave for ${other.start === other.end ? other.start : `${other.start} to ${other.end}`}`, 409);
    const { rows: [row] } = await db(`
      INSERT INTO employee_leave_applications (employee_id, profile_ids, leave_type, reason, description, half_day_count, full_day_count, half_day_session, total_days, start_date, end_date,
        medical_report, medical_report_name, medical_report_mimetype, approval_chain, approval_step, current_approver_id, status)
      VALUES ($1, $2::uuid[], $3, $4, $5, $6, $7, $8, $9, $10::date, $11::date, $12, $13, $14, $15::jsonb, 0, $16, $17) RETURNING id
    `, [profile.id, ids, form.type, form.reason, form.description, form.type === 'HALF_DAY' ? 1 : 0, form.type === 'HALF_DAY' ? 0 : days.length, form.session, total, form.start, form.end,
      form.report?.buffer || null, form.report?.name || null, form.report?.type || null, JSON.stringify(chain), chain[0] || null, status]);
    return row.id;
  });
  await logAction(user, 'LEAVE_APPLIED', id, { employee_id: profile.id, leave_type: form.type, start_date: form.start, end_date: form.end, total_days: total });
  return { id, status, total_days: total, message: `Your leave application for ${dayCount(total)} was sent.` };
};

// ── Reading ───────────────────────────────────────────────────────────────────

const LEAVE_SQL = `
  SELECT l.id, l.leave_type, l.reason, l.description, l.half_day_session, l.total_days::float AS total_days, TO_CHAR(l.start_date, 'YYYY-MM-DD') AS start_date, TO_CHAR(l.end_date, 'YYYY-MM-DD') AS end_date,
    l.status, l.rejection_remark, (l.medical_report_name IS NOT NULL) AS has_medical_report, l.attendance_result, l.created_at, l.decided_at,
    e.full_name AS employee_name, e.employee_id AS employee_code, e.designation, d.full_name AS decided_by, CASE WHEN l.status = 'PENDING_APPROVAL' THEN w.full_name END AS waiting_with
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

/** The file, only for the employee and the Super Admin. */
const getMedicalReport = async (user, id) => {
  if (isSubAdmin(user)) throw fail('Sub Admins cannot open medical reports', 403);
  const ids = isSuperAdmin(user) ? null : await loadOwnIds(user);
  const { rows: [row] } = await query(`
    SELECT medical_report, medical_report_name, medical_report_mimetype FROM employee_leave_applications
    WHERE id = $1 AND medical_report IS NOT NULL AND ($2::uuid[] IS NULL OR employee_id = ANY($2::uuid[]) OR profile_ids && $2::uuid[])
  `, [id, ids]);
  if (!row) throw fail('Medical report not found', 404);
  return {
    file: Buffer.from(row.medical_report), type: row.medical_report_mimetype === 'application/pdf' ? 'application/pdf' : 'image/jpeg',
    name: String(row.medical_report_name || 'medical-report').replace(/[^a-zA-Z0-9._-]/g, '_')
  };
};

/** Hides a decided leave from the employee's own list. The application stays for the Super Admin. */
const hideOwn = async (user, id) => {
  const ids = await loadOwnIds(user);
  const { rows } = await query(`
    UPDATE employee_leave_applications SET deleted_by_employee = true, deleted_at = NOW(), updated_at = NOW()
    WHERE id = $1 AND (employee_id = ANY($2::uuid[]) OR profile_ids && $2::uuid[]) AND status IN ('APPROVED', 'REJECTED') AND deleted_by_employee = false RETURNING id
  `, [id, ids]);
  if (!rows.length) throw fail('Only approved or rejected applications can be removed from your history');
  return { id, message: 'Application removed from your history.' };
};

// ── Deciding ──────────────────────────────────────────────────────────────────

/**
 * Writes the approved days. A day with a check-in, or with any attendance other than Absent, stays as it is.
 * Returns { status, written: [days], skipped: [days] }.
 */
const writeAttendance = async (db, ids, employeeId, days, status) => {
  const { rows } = await db(`
    SELECT employee_id, attendance_date::text AS day, status, (check_in_time IS NOT NULL) AS checked_in FROM employee_attendance
    WHERE employee_id = ANY($1::uuid[]) AND attendance_date = ANY($2::date[]) ORDER BY attendance_date, id FOR UPDATE
  `, [ids, days]);
  const written = [];
  const skipped = [];
  for (const day of days) {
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
  }
  return { status, written, skipped };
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
  if (action === 'REJECT' && !remark) throw fail('Please write why the leave is rejected');

  const superAdmin = isSuperAdmin(user);
  const myIds = superAdmin ? [] : await loadOwnIds(user);
  const ownIds = new Set([...(await getOwnEmployeeIds(user.id)), ...myIds].map(String));

  const { rows: [found] } = await query(`SELECT employee_id, TO_CHAR(start_date, 'YYYY-MM-DD') AS start, TO_CHAR(end_date, 'YYYY-MM-DD') AS "end" FROM employee_leave_applications WHERE id = $1`, [id]);
  if (!found) throw fail('Leave application not found', 404);
  const ids = await resolveLinkedIncentiveEmployeeIds(found.employee_id);
  const days = superAdmin && action === 'APPROVE' ? await listWorkingDays(ids, found.start, found.end) : [];

  const result = await inTransaction(async (db) => {
    const { rows: [leave] } = await db(`
      SELECT id, employee_id, profile_ids, leave_type, status, approval_chain, approval_step, current_approver_id FROM employee_leave_applications WHERE id = $1 FOR UPDATE
    `, [id]);
    if (!leave) throw fail('Leave application not found', 404);
    if ([leave.employee_id, ...leave.profile_ids, ...ids].some((e) => ownIds.has(String(e)))) throw fail('You cannot decide on your own leave', 403);
    if (['APPROVED', 'REJECTED'].includes(leave.status)) throw fail(`This application is already ${leave.status.toLowerCase()}`, 409);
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
      attendance = await writeAttendance(db, ids, profile.id, days, leave.leave_type === 'HALF_DAY' ? 'HALF_DAY' : 'LEAVE');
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

  await logAction(user, `LEAVE_${action === 'REJECT' ? 'REJECTED' : result.status === 'APPROVED' ? 'APPROVED' : 'FORWARDED'}`, id, { employee_id: found.employee_id, start_date: found.start, end_date: found.end, remark, attendance: result.attendance });
  if (result.status !== 'APPROVED') {
    return { id, status: result.status, message: { REJECTED: 'The leave application was rejected.', PENDING_APPROVAL: 'Approved and sent to the next approver.', PENDING_SUPER_ADMIN: 'Approved and sent to the Super Admin.' }[result.status], warning: null };
  }
  const { written, skipped, status: marked } = result.attendance;
  const { notes, warnings } = written.length ? await updatePayrolls(ids, written[0], written.at(-1)) : { notes: [], warnings: [] };
  if (skipped.length) warnings.unshift(`Not changed, because attendance is already saved for these days: ${skipped.map(showDay).join(', ')}.`);
  return {
    id, status: 'APPROVED', attendance: result.attendance, warning: warnings.join(' ') || null,
    message: ['The leave was approved.', written.length ? `Attendance marked as ${marked === 'LEAVE' ? 'Leave' : 'Half Day'}: ${dayCount(written.length)}.` : 'No attendance was changed.', ...notes].join(' ')
  };
};

module.exports = { apply, listOwn, listForApprover, listAll, getMedicalReport, hideOwn, decide, isSubAdmin };
