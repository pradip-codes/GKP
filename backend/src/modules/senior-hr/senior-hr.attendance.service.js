/**
 * Senior HR attendance: today's overview, history, manual marking, re-attendance and verification exemptions.
 * Nobody can change their own attendance here, whichever of their profiles is used.
 */
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { logAction } = require('../admin/audit.service');
const { BRANCH_SQL } = require('../../utils/helpers/attendanceSql');
const attendanceAdmin = require('../attendance-admin/attendance-admin.service');
const environmentBypass = require('../attendance-admin/environmentBypass.service');
const reports = require('../attendance-reports/attendance-reports.service');
const {
  PEOPLE_CTE, IST_TODAY, branchValue, branchCondition, searchWords, searchCondition, upper, text, findPerson, getOwnEmployeeIds
} = require('./senior-hr.service');

const MARK_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY', 'LEAVE', 'ABSENT'];
const WORKED_STATUSES = ['PRESENT', 'LATE', 'HALF_DAY'];
const TODAY_FILTERS = [...MARK_STATUSES, 'NOT_MARKED'];
const RE_ATTENDANCE_MODES = ['RESET_CHECKOUT', 'FULL_RESET'];
const MAX_HISTORY_DAYS = 92;
const MAX_EXEMPTION_DAYS = 366;
const DAY_MS = 86400000;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** 'YYYY-MM-DD' of a real calendar day, or null. */
const parseDate = (value) => {
  const date = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
};
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;

const requireReason = (value) => {
  const reason = text(value).slice(0, 500);
  if (reason.length < 3) throw fail('Please write a reason');
  return reason;
};

/** The person behind an employee record. Throws for the caller's own record and for staff who are not active. */
const loadTarget = async (actor, employeeId) => {
  const person = await findPerson(employeeId);
  if (!person) throw fail('Employee not found', 404);
  const own = await getOwnEmployeeIds(actor.id);
  if (person.employee_ids.some(id => own.has(id))) throw fail('You cannot change your own attendance. Ask another Senior HR or the Super Admin.', 403);
  // The profile the attendance app uses comes first: linked to a login, then the usual code order
  const { rows } = await query(`
    SELECT id, employee_id AS code, full_name, joining_date::text AS joining_date, employee_status
    FROM employees WHERE id = ANY($1::uuid[]) AND employee_status = 'ACTIVE'
    ORDER BY (user_id IS NOT NULL) DESC, CASE WHEN employee_id ~ '^CAND' THEN 0 WHEN employee_id ~ '^EMP' THEN 1 ELSE 2 END, created_at ASC NULLS LAST, id ASC
  `, [person.employee_ids]);
  if (!rows.length) throw fail('This employee is not active');
  return { ...rows[0], profiles: rows };
};

/** The saved row of a date on any of the person's profiles; the one with a check-in first. */
const findRecord = async (target, date) => {
  const { rows } = await query(`
    SELECT id, employee_id, status, attendance_type, check_in_time, check_out_time, source, is_re_attendance
    FROM employee_attendance WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2::date
    ORDER BY (check_in_time IS NOT NULL) DESC, (employee_id = $3::uuid) DESC, created_at DESC LIMIT 1
  `, [target.profiles.map(p => p.id), date, target.id]);
  return rows[0] || null;
};

const getToday = async (actor, filters = {}) => {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(filters.limit, 10) || 25));
  const params = [];
  const where = `WHERE p.employee_status = 'ACTIVE'${branchCondition(filters.branch, params)}${searchCondition(searchWords(filters.search), params)}`;
  // The counts ignore the status filter, so choosing one status does not zero the others
  const listParams = [...params];
  const status = upper(filters.status);
  let statusWhere = '';
  if (TODAY_FILTERS.includes(status)) { listParams.push(status); statusWhere = ` AND p.today_status = $${listParams.length}`; }

  const [counts, list, own, { rows: [{ today }] }] = await Promise.all([
    query(`WITH ${PEOPLE_CTE} SELECT p.today_status AS status, COUNT(*)::int AS n FROM people p ${where} GROUP BY 1`, params),
    query(`
      WITH ${PEOPLE_CTE}
      SELECT p.id, p.code, p.full_name, p.designation, p.department, p.branch, p.today_status AS status, p.check_in_time, p.check_out_time,
        p.attendance_type, p.source, COALESCE(p.is_re_attendance, FALSE) AS is_re_attendance
      FROM people p ${where}${statusWhere} ORDER BY p.full_name ASC, p.code ASC LIMIT ${limit} OFFSET ${(page - 1) * limit}
    `, listParams),
    getOwnEmployeeIds(actor.id),
    query(`SELECT ${IST_TODAY}::text AS today`)
  ]);
  const summary = Object.fromEntries(TODAY_FILTERS.map(s => [s, 0]));
  for (const c of counts.rows) summary[c.status] = c.n;
  summary.TOTAL = counts.rows.reduce((n, c) => n + c.n, 0);
  const total = statusWhere ? summary[status] : summary.TOTAL;
  return {
    date: today, summary, total, page, limit, total_pages: Math.max(1, Math.ceil(total / limit)),
    rows: list.rows.map(r => ({ ...r, is_self: own.has(r.id) }))
  };
};

/** Filters for the shared attendance report; the history and the export use the same ones. */
const reportFilters = async (filters) => {
  const today = await reports.getKolkataTodayDate();
  const endDate = parseDate(filters.end_date) || today;
  const startDate = parseDate(filters.start_date) || `${endDate.slice(0, 7)}-01`;
  if (startDate > endDate) throw fail('The start date must be on or before the end date');
  if (daysBetween(startDate, endDate) > MAX_HISTORY_DAYS) throw fail(`Please choose at most ${MAX_HISTORY_DAYS} days`);
  const status = upper(filters.status);
  return {
    startDate, endDate, search: text(filters.search).slice(0, 80), branch: branchValue(filters.branch),
    status: MARK_STATUSES.includes(status) ? status : ''
  };
};

/** One row per person and date (IST). A past working day without a record is listed as Absent. */
const getHistory = async (actor, filters = {}) => {
  const range = await reportFilters(filters);
  const [report, own] = await Promise.all([
    reports.getAttendanceReports({ ...range, page: filters.page, limit: filters.limit || 50 }),
    getOwnEmployeeIds(actor.id)
  ]);
  const { summary: s, pagination: p } = report;
  return {
    start_date: report.startDate,
    end_date: report.endDate,
    summary: { TOTAL: s.total_records, PRESENT: s.present_count, LATE: s.late_count, HALF_DAY: s.half_day_count, LEAVE: s.leave_count, ABSENT: s.absent_count },
    total: p.total, page: p.page, limit: p.limit, total_pages: p.total_pages,
    rows: report.data.map(r => ({
      id: r.employee_id, date: r.date, code: r.employee_code, full_name: r.full_name, designation: r.designation, department: r.department,
      branch: branchValue(r.branch_office) || null,
      status: ['PART_TIME', 'FULL_TIME'].includes(r.status) ? 'PRESENT' : r.status,
      check_in_time: r.check_in_time, check_out_time: r.check_out_time, duration: r.check_out_time ? r.duration_display : null,
      attendance_type: r.is_missing ? null : r.attendance_type, source: r.source, is_missing: r.is_missing, is_re_attendance: r.is_re_attendance,
      is_self: own.has(r.employee_id)
    }))
  };
};

const exportHistory = async (req) => {
  const format = text(req.query.format).toLowerCase() || 'csv';
  return reports.exportAttendanceReports({ ...(await reportFilters(req.query)), format, reqUser: req.user, req });
};

const istTime = (date, value, label) => {
  const time = text(value);
  if (!time) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw fail(`${label} must be a time like 09:30`);
  return new Date(`${date}T${time}:00+05:30`);
};

const markAttendance = async (actor, body = {}) => {
  const target = await loadTarget(actor, body.employee_id);
  const today = await reports.getKolkataTodayDate();
  const date = parseDate(body.date);
  if (!date) throw fail('Please choose a valid date');
  if (date > today) throw fail('Attendance cannot be marked for a future date');
  if (target.joining_date && date < target.joining_date) throw fail(`${target.full_name} joined on ${target.joining_date}. Choose a later date.`);
  const status = upper(body.status);
  if (!MARK_STATUSES.includes(status)) throw fail('Please choose a status');
  const reason = requireReason(body.reason);
  const type = upper(body.attendance_type) === 'PART_TIME' ? 'PART_TIME' : 'FULL_TIME';

  // Leave and Absent have no times; the shared marking function would store the current time as check-in
  const worked = WORKED_STATUSES.includes(status);
  const checkIn = worked ? istTime(date, body.check_in, 'Check-in') : null;
  const checkOut = worked ? istTime(date, body.check_out, 'Check-out') : null;
  if (worked && !checkIn) throw fail('Please enter the check-in time');
  if (checkOut && checkOut <= checkIn) throw fail('Check-out must be after check-in');
  if ([checkIn, checkOut].some(t => t && t.getTime() > Date.now())) throw fail('The time cannot be in the future');

  const previous = await findRecord(target, date);
  const { rows: [record] } = await query(`
    INSERT INTO employee_attendance (
      employee_id, attendance_date, check_in_time, check_in, check_out_time, check_out, status, attendance_type,
      verification_status, verification_reference, source, matched_environment_code, created_at, updated_at
    ) VALUES ($1, $2::date, $3::timestamptz, $3::timestamptz, $4::timestamptz, $4::timestamptz, $5, $6, 'VERIFIED', 'MANUAL-SENIORHR', 'ADMIN_MANUAL', 'MANUAL_OVERRIDE', NOW(), NOW())
    ON CONFLICT (employee_id, attendance_date) DO UPDATE SET
      check_in_time = EXCLUDED.check_in_time, check_in = EXCLUDED.check_in,
      check_out_time = EXCLUDED.check_out_time, check_out = EXCLUDED.check_out,
      status = EXCLUDED.status, attendance_type = EXCLUDED.attendance_type,
      verification_status = 'VERIFIED', source = 'ADMIN_MANUAL',
      -- A reset day marked Absent by hand is final, no longer waiting for a fresh check-in
      is_re_attendance = CASE WHEN EXCLUDED.status = 'ABSENT' THEN FALSE ELSE employee_attendance.is_re_attendance END,
      updated_at = NOW()
    RETURNING id, employee_id, attendance_date::text AS date, status, attendance_type, check_in_time, check_out_time
  `, [previous?.employee_id || target.id, date, checkIn, checkOut, status, type]);

  await logAction(actor, 'ATTENDANCE_MANUAL_MARK', record.employee_id, {
    date, status, attendance_type: type, check_in_time: checkIn, check_out_time: checkOut, remarks: reason, marked_by_admin: actor.id, panel: 'SENIOR_HR',
    previous: previous && { status: previous.status, attendance_type: previous.attendance_type, check_in_time: previous.check_in_time, check_out_time: previous.check_out_time, source: previous.source }
  });
  logger.info(`[SENIOR HR] ${actor.id} marked ${target.code} as ${status} on ${date}`);

  const { rows: locked } = await query(
    `SELECT 1 FROM payroll_records WHERE employee_id = ANY($1::uuid[]) AND year = $2 AND month = $3 AND status IN ('APPROVED', 'PAID') LIMIT 1`,
    [target.profiles.map(p => p.id), Number(date.slice(0, 4)), Number(date.slice(5, 7))]
  ).catch(() => ({ rows: [] }));
  return {
    record,
    message: `Attendance saved for ${target.full_name}.${locked.length ? ' Payroll for this month is already approved, so the salary does not change.' : ''}`
  };
};

/** Lets an employee check out later, or check in again. Today only: other dates are corrected with a manual mark. */
const grantReAttendance = async (actor, body = {}) => {
  const target = await loadTarget(actor, body.employee_id);
  const mode = upper(body.mode);
  if (!RE_ATTENDANCE_MODES.includes(mode)) throw fail('Please choose what to reset');
  const reason = requireReason(body.reason);
  const date = await reports.getKolkataTodayDate();
  const record = await findRecord(target, date);
  if (!record) throw fail(`${target.full_name} has no attendance today`);
  if (mode === 'RESET_CHECKOUT' && !record.check_out_time) throw fail(`${target.full_name} has not checked out today`);
  const result = await attendanceAdmin.grantReAttendance({ employeeId: record.employee_id, date, mode, reason, adminUser: actor });
  return { message: result.message };
};

const EXEMPTION_STATE = `CASE
  WHEN b.is_active IS NOT TRUE THEN 'REVOKED'
  WHEN b.end_date < ${IST_TODAY} THEN 'ENDED'
  WHEN b.start_date > ${IST_TODAY} THEN 'UPCOMING' ELSE 'ACTIVE' END`;

const listExemptions = async (actor, filters = {}) => {
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const limit = 25;
  const params = [];
  let where = `WHERE TRUE${branchCondition(filters.branch, params, 'x.branch')}`;
  const state = upper(filters.state);
  if (['ACTIVE', 'UPCOMING', 'ENDED', 'REVOKED'].includes(state)) { params.push(state); where += ` AND x.state = $${params.length}`; }
  for (const word of searchWords(filters.search)) {
    params.push(`%${word.replace(/[\\%_]/g, '\\$&')}%`);
    where += ` AND (x.full_name ILIKE $${params.length} OR x.code ILIKE $${params.length})`;
  }
  const from = `FROM (
      SELECT b.id, b.employee_id, e.full_name, e.employee_id AS code, ${BRANCH_SQL} AS branch, b.start_date::text AS start_date, b.end_date::text AS end_date,
        b.bypass_location IS NOT FALSE AS location, b.bypass_face IS TRUE AS face, b.bypass_reason AS reason, a.full_name AS approved_by, b.created_at, ${EXEMPTION_STATE} AS state
      FROM environment_bypass_approvals b
      JOIN employees e ON e.id = b.employee_id LEFT JOIN users u ON u.id = e.user_id LEFT JOIN users a ON a.id = b.approved_by
    ) x ${where}`;
  const [count, list, own] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total ${from}`, params),
    query(`SELECT x.* ${from} ORDER BY (x.state = 'ACTIVE') DESC, x.created_at DESC, x.id LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params),
    getOwnEmployeeIds(actor.id)
  ]);
  const { total } = count.rows[0];
  return { rows: list.rows.map(r => ({ ...r, is_self: own.has(r.employee_id) })), total, page, limit, total_pages: Math.max(1, Math.ceil(total / limit)) };
};

const grantExemption = async (actor, body = {}) => {
  const target = await loadTarget(actor, body.employee_id);
  const today = await reports.getKolkataTodayDate();
  const startDate = parseDate(body.start_date);
  const endDate = parseDate(body.end_date);
  if (!startDate || !endDate) throw fail('Please choose valid dates');
  if (startDate < today) throw fail('The start date cannot be in the past');
  if (endDate < startDate) throw fail('The end date must be on or after the start date');
  if (daysBetween(startDate, endDate) > MAX_EXEMPTION_DAYS) throw fail('An exemption can last at most one year');
  const location = body.location === true;
  const face = body.face === true;
  if (!location && !face) throw fail('Choose location, face, or both');
  const reason = requireReason(body.reason);
  await environmentBypass.createEnvironmentBypass({
    employeeId: target.id, bypassReason: reason, startDate, endDate, bypassLocation: location, bypassFace: face, reqUser: actor
  });
  return { message: `Exemption saved for ${target.full_name}` };
};

const revokeExemption = async (actor, id) => {
  const { rows: [row] } = await query(`SELECT employee_id, is_active FROM environment_bypass_approvals WHERE id = $1`, [id]);
  if (!row) throw fail('Exemption not found', 404);
  const own = await getOwnEmployeeIds(actor.id);
  if (own.has(row.employee_id)) throw fail('You cannot change your own exemption', 403);
  if (!row.is_active) throw fail('This exemption is already revoked', 409);
  await environmentBypass.revokeEnvironmentBypass({ bypassId: id, reqUser: actor });
  return { message: 'Exemption revoked' };
};

module.exports = {
  getToday, getHistory, exportHistory, markAttendance, grantReAttendance, listExemptions, grantExemption, revokeExemption,
  fail, parseDate, requireReason
};
