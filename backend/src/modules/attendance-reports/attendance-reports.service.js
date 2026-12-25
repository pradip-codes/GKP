const { query } = require('../../config/database');
const logger = require('../../config/logger');
const security = require('../auth/security.service');
const { PassThrough } = require('stream');
const ExcelJS = require('exceljs');
const { awaitingFreshCheckInSql, BRANCH_SQL } = require('../../utils/helpers/attendanceSql');

// Most attendance rows, and most task rows, in one export; a larger range is refused with a clear message
const EXPORT_MAX_ROWS = 20000;
// Rows written before other requests get a turn
const EXPORT_YIELD_EVERY = 200;

// Creating a formatter is slow and memory-heavy, so one is shared by every row
const kolkataTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
});

/**
 * Get current Asia/Kolkata date string (YYYY-MM-DD)
 */
const getKolkataTodayDate = async () => {
  const { rows } = await query(`SELECT (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE::TEXT AS today_date`);
  return rows[0].today_date;
};

/**
 * Helper to validate YYYY-MM-DD date format
 */
const isValidDateFormat = (dateStr) => {
  if (!dateStr || typeof dateStr !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim());
};

/**
 * Format minutes into display string e.g. "8h 32m"
 */
const formatDurationDisplay = (durationMinutes) => {
  if (durationMinutes === null || durationMinutes === undefined || isNaN(durationMinutes) || durationMinutes < 0) {
    return null;
  }
  const mins = parseInt(durationMinutes, 10);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins < 10 ? '0' : ''}${remMins}m`;
};

// Characters not allowed in XML (control characters, unpaired surrogates); Excel cannot open a file with them
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Cs}/gu;

/**
 * Make text safe for CSV and Excel: no invalid XML characters, no formula injection
 */
const sanitizeCsvField = (val) => {
  if (typeof val !== 'string' || val === '-') return val;
  const clean = val.replace(INVALID_XML_CHARS, '');
  return /^[=+\-@\t\r]/.test(clean.trim()) ? `'${clean}` : clean;
};

/**
 * Format ISO time into Asia/Kolkata time string HH:mm:ss
 */
const formatKolkataTime = (isoString) => {
  if (!isoString) return '-';
  try {
    return kolkataTimeFormatter.format(new Date(isoString));
  } catch (e) {
    return '-';
  }
};

/**
 * Shared CTE builder for active-employee attendance reports & exports.
 * Synthesizes ABSENT rows for past working dates (Mon-Sat, >= joining_date, < kolkataToday)
 * where an ACTIVE employee has no attendance record, and computes daily Active/Present/Absent counts.
 * includeDaysOff also returns WEEKEND / HOLIDAY rows (used by the export only).
 */
function buildAttendanceReportCte({ validStartDate, validEndDate, kolkataToday, search, department, status, source, employeeId, branch, includeDaysOff = false }) {
  const params = [validStartDate, validEndDate, kolkataToday];
  let paramIdx = 4;

  let empFilter = `1=1`;
  let recordFilter = `1=1`;

  if (search && search.trim()) {
    const searchPattern = `%${search.trim()}%`;
    // Matches any linked profile, so searching either employee code finds the person
    empFilter += ` AND e.person_key IN (SELECT ap.person_key FROM active_profiles ap WHERE ap.full_name ILIKE $${paramIdx} OR ap.employee_id ILIKE $${paramIdx} OR ap.email_id ILIKE $${paramIdx} OR ap.mobile_number ILIKE $${paramIdx})`;
    params.push(searchPattern);
    paramIdx++;
  }

  if (department && department.trim() && department.toUpperCase() !== 'ALL') {
    empFilter += ` AND e.department = $${paramIdx}`;
    params.push(department.trim());
    paramIdx++;
  }

  if (employeeId && employeeId.trim()) {
    empFilter += ` AND (e.id::text = $${paramIdx} OR e.employee_id = $${paramIdx} OR e.user_id::text = $${paramIdx} OR e.mobile_number = $${paramIdx})`;
    params.push(employeeId.trim());
    paramIdx++;
  }

  // Used by the Senior HR panel: a normalised branch name, or NOT_SET for staff without one
  if (branch === 'NOT_SET') {
    empFilter += ' AND e.branch_key IS NULL';
  } else if (branch) {
    empFilter += ` AND e.branch_key = $${paramIdx}`;
    params.push(branch);
    paramIdx++;
  }

  if (status && status.trim() && status.toUpperCase() !== 'ALL') {
    const normalizedStatus = status.trim().toUpperCase();
    if (normalizedStatus === 'NOT_MARKED') {
      recordFilter += ` AND b.attendance_id IS NULL`;
    } else if (normalizedStatus === 'FULL_TIME' || normalizedStatus === 'PART_TIME') {
      recordFilter += ` AND b.attendance_type = $${paramIdx}`;
      params.push(normalizedStatus);
      paramIdx++;
    } else if (normalizedStatus === 'PRESENT') {
      recordFilter += ` AND b.status IN ('PRESENT', 'PART_TIME', 'FULL_TIME')`;
    } else {
      recordFilter += ` AND b.status = $${paramIdx}`;
      params.push(normalizedStatus);
      paramIdx++;
    }
  }

  if (source && source.trim() && source.toUpperCase() !== 'ALL') {
    recordFilter += ` AND b.source = $${paramIdx}`;
    params.push(source.trim().toUpperCase());
    paramIdx++;
  }

  const isWorkingDaySql = `COALESCE(((pol.schedule_config -> TRIM(LOWER(TO_CHAR(wd.dt, 'Day')))) ->> 'is_working')::boolean, EXTRACT(DOW FROM wd.dt) <> 0) = TRUE`;
  const isHolidaySql = `EXISTS (
              SELECT 1 FROM admin_working_hour_holidays h
              WHERE h.is_active = TRUE
                AND h.holiday_date = wd.dt
                AND (
                  (h.scope_type = 'USER' AND h.user_id = e.user_id)
                  OR (h.scope_type = 'DESIGNATION' AND e.designation = ANY(h.designations))
                  OR (h.scope_type = 'ROLE' AND e.user_role = ANY(h.roles))
                  OR h.scope_type = 'GLOBAL'
                )
            )`;
  const missingStatusSql = includeDaysOff
    ? `CASE WHEN ${isHolidaySql} THEN 'HOLIDAY' WHEN NOT (${isWorkingDaySql}) THEN 'WEEKEND' ELSE 'ABSENT' END`
    : `'ABSENT'`;
  // Today without a record is not final yet, so it is never listed as absent
  const missingRowSql = includeDaysOff
    ? `(wd.dt < $3::date OR NOT (${isWorkingDaySql}) OR ${isHolidaySql})`
    : `(
            wd.dt < $3::date
            AND ${isWorkingDaySql}
            AND NOT ${isHolidaySql}
          )`;

  const cte = `
    WITH deduped_active_employees AS (
      SELECT DISTINCT ON (
        COALESCE(
          NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
            THEN RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g'), 10)
          END, ''),
          NULLIF(LOWER(TRIM(COALESCE(u.email, e.email_id, ''))), ''),
          e.user_id::TEXT,
          e.id::TEXT
        )
      )
        e.id,
        e.employee_id,
        e.user_id,
        e.full_name,
        e.email_id,
        e.mobile_number,
        e.department,
        e.designation,
        UPPER(COALESCE(u.role::text, 'EMPLOYEE')) AS user_role,
        e.work_location,
        COALESCE(NULLIF(TRIM(e.branch_office), ''), NULLIF(TRIM(u.branch_office), '')) AS branch_office,
        ${BRANCH_SQL} AS branch_key,
        e.joining_date,
        COALESCE(
          NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
            THEN RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g'), 10)
          END, ''),
          NULLIF(LOWER(TRIM(COALESCE(u.email, e.email_id, ''))), ''),
          e.user_id::TEXT,
          e.id::TEXT
        ) AS person_key
      FROM employees e
      LEFT JOIN users u ON u.id = e.user_id
      WHERE e.employee_status = 'ACTIVE'
      ORDER BY
        COALESCE(
          NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
            THEN RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g'), 10)
          END, ''),
          NULLIF(LOWER(TRIM(COALESCE(u.email, e.email_id, ''))), ''),
          e.user_id::TEXT,
          e.id::TEXT
        ),
        CASE WHEN e.employee_id ~ '^CAND' THEN 0 WHEN e.employee_id ~ '^EMP' THEN 1 ELSE 2 END,
        e.created_at ASC NULLS LAST,
        e.id ASC
    ),
    active_profiles AS (
      SELECT
        e.id,
        e.employee_id,
        e.full_name,
        e.email_id,
        e.mobile_number,
        COALESCE(
          NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
            THEN RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g'), 10)
          END, ''),
          NULLIF(LOWER(TRIM(COALESCE(u.email, e.email_id, ''))), ''),
          e.user_id::TEXT,
          e.id::TEXT
        ) AS person_key
      FROM employees e
      LEFT JOIN users u ON u.id = e.user_id
      WHERE e.employee_status = 'ACTIVE'
    ),
    working_dates AS (
      SELECT d::date AS dt
      FROM generate_series($1::date, LEAST($2::date, $3::date), '1 day'::interval) d
    ),
    -- One row per person and date, also when it was saved on a linked duplicate profile
    latest_att AS (
      SELECT DISTINCT ON (d.id, att.attendance_date)
        att.*,
        d.id AS person_employee_id
      FROM employee_attendance att
      JOIN active_profiles ap ON ap.id = att.employee_id
      JOIN deduped_active_employees d ON d.person_key = ap.person_key
      WHERE att.attendance_date >= $1::date AND att.attendance_date <= $2::date
        AND NOT ${awaitingFreshCheckInSql()}
      ORDER BY d.id, att.attendance_date, CASE WHEN att.employee_id = d.id THEN 0 ELSE 1 END, att.created_at DESC NULLS LAST, att.id DESC
    ),
    report_base AS (
      SELECT
        att.id AS attendance_id,
        e.id AS employee_uuid,
        COALESCE(att.employee_id, e.id) AS employee_id,
        wd.dt::TEXT AS attendance_date,
        e.employee_id AS employee_code,
        e.full_name AS employee_name,
        e.email_id,
        e.mobile_number,
        e.department,
        e.designation,
        e.work_location,
        e.branch_office,
        att.check_in_time,
        att.check_out_time,
        CASE
          WHEN att.check_in_time IS NOT NULL AND att.check_out_time IS NOT NULL AND att.check_out_time >= att.check_in_time
          THEN ROUND(EXTRACT(EPOCH FROM (att.check_out_time - att.check_in_time)) / 60)::INT
          ELSE NULL
        END AS duration_minutes,
        COALESCE(att.status, ${missingStatusSql}) AS status,
        COALESCE(att.status, ${missingStatusSql}) AS attendance_status,
        COALESCE(att.attendance_type, 'FULL_TIME') AS attendance_type,
        COALESCE(att.is_re_attendance, FALSE) AS is_re_attendance,
        COALESCE(att.source, CASE WHEN att.id IS NULL THEN 'SYSTEM' ELSE 'WEB' END) AS source,
        att.verification_status,
        att.verification_reference,
        att.matched_environment_code,
        att.liveness_status,
        att.face_status,
        att.environment_status,
        att.created_at
      FROM deduped_active_employees e
      CROSS JOIN working_dates wd
      LEFT JOIN LATERAL (
        SELECT p.schedule_config
        FROM admin_working_hour_policies p
        WHERE p.is_enabled = TRUE
          AND (
            (p.scope_type = 'USER' AND (p.user_id = e.user_id OR e.user_id = ANY(p.user_ids)))
            OR (p.scope_type = 'DESIGNATION' AND (e.designation = ANY(p.designations) OR EXISTS (SELECT 1 FROM unnest(p.designations) dg WHERE LOWER(dg) = LOWER(COALESCE(e.designation, '')))))
            OR (p.scope_type = 'ROLE' AND e.user_role = ANY(p.roles))
            OR p.scope_type = 'GLOBAL'
          )
        ORDER BY
          CASE
            WHEN p.scope_type = 'USER' AND (p.user_id = e.user_id OR e.user_id = ANY(p.user_ids)) THEN 1
            WHEN p.scope_type = 'DESIGNATION' AND (e.designation = ANY(p.designations) OR EXISTS (SELECT 1 FROM unnest(p.designations) dg WHERE LOWER(dg) = LOWER(COALESCE(e.designation, '')))) THEN 2
            WHEN p.scope_type = 'ROLE' AND e.user_role = ANY(p.roles) THEN 3
            ELSE 4
          END ASC,
          p.priority DESC,
          p.created_at DESC
        LIMIT 1
      ) pol ON TRUE
      LEFT JOIN latest_att att
        ON att.person_employee_id = e.id AND att.attendance_date = wd.dt
      WHERE ${empFilter}
        AND (e.joining_date IS NULL OR wd.dt >= e.joining_date::date)
        AND (
          att.id IS NOT NULL
          OR ${missingRowSql}
        )
    ),
    daily_counts AS (
      SELECT
        b.attendance_date,
        COUNT(*) FILTER (WHERE b.status NOT IN ('WEEKEND', 'HOLIDAY'))::INT AS total_active_employees,
        COUNT(*) FILTER (WHERE b.status IN ('PRESENT', 'LATE', 'HALF_DAY', 'PART_TIME', 'FULL_TIME'))::INT AS present_count,
        COUNT(*) FILTER (WHERE b.status = 'LATE')::INT AS late_count,
        COUNT(*) FILTER (WHERE b.status = 'HALF_DAY')::INT AS half_day_count,
        COUNT(*) FILTER (WHERE b.status = 'LEAVE')::INT AS leave_count,
        COUNT(*) FILTER (WHERE b.status = 'ABSENT')::INT AS absent_count
      FROM report_base b
      GROUP BY b.attendance_date
    ),
    filtered_report AS (
      SELECT
        b.*,
        dc.total_active_employees AS daily_active_employees,
        dc.present_count AS daily_present_count,
        dc.absent_count AS daily_absent_count
      FROM report_base b
      JOIN daily_counts dc ON dc.attendance_date = b.attendance_date
      WHERE ${recordFilter}
    )
  `;

  return { cte, params, nextParamIdx: paramIdx };
}

/**
 * 1. Get Attendance Reports (Paginated with Aggregations)
 */
const getAttendanceReports = async ({
  startDate,
  endDate,
  employeeId,
  department,
  status,
  source,
  search,
  branch,
  sortBy = 'attendance_date',
  sortOrder = 'DESC',
  page = 1,
  limit = 25,
}) => {
  const kolkataToday = await getKolkataTodayDate();
  const validEndDate = isValidDateFormat(endDate) ? endDate.trim() : kolkataToday;
  let validStartDate = isValidDateFormat(startDate) ? startDate.trim() : null;

  if (!validStartDate) {
    const endD = new Date(validEndDate);
    endD.setDate(endD.getDate() - 30);
    validStartDate = endD.toISOString().split('T')[0];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const offset = (pageNum - 1) * limitNum;

  const { cte, params, nextParamIdx } = buildAttendanceReportCte({
    validStartDate, validEndDate, kolkataToday, search, department, status, source, employeeId, branch
  });

  // Count total filtered records
  const countQuery = `${cte} SELECT COUNT(*)::INT AS total FROM filtered_report`;

  // Validate sort parameters
  const allowedSortFields = {
    attendance_date: 'fr.attendance_date',
    check_in_time: 'fr.check_in_time',
    check_out_time: 'fr.check_out_time',
    status: 'fr.status',
    source: 'fr.source',
    full_name: 'fr.employee_name'
  };
  const sortColumn = allowedSortFields[sortBy] || 'fr.attendance_date';
  const sortDirection = String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const listParams = [...params, limitNum, offset];
  const listQuery = `
    ${cte}
    SELECT
      fr.*,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date), 0) AS total_tasks,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date AND et.status = 'completed'), 0) AS completed_tasks,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date AND et.task_type = 'EXTRA'), 0) AS extra_tasks_count,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date AND (et.carried_from_date IS NOT NULL OR et.carry_count > 0 OR et.task_type = 'CARRY_OVER')), 0) AS carry_forward_tasks_count
    FROM filtered_report fr
    ORDER BY ${sortColumn} ${sortDirection}, fr.check_in_time DESC NULLS LAST, fr.employee_name ASC, fr.employee_uuid ASC, fr.attendance_date DESC
    LIMIT $${nextParamIdx} OFFSET $${nextParamIdx + 1}
  `;

  const [{ rows: [countRow] }, { rows: rawRecords }] = await Promise.all([
    query(countQuery, params),
    query(listQuery, listParams)
  ]);
  const totalFiltered = countRow ? countRow.total : 0;

  const data = rawRecords.map(r => {
    const totalTasks = r.total_tasks || 0;
    const completedTasks = r.completed_tasks || 0;
    const pendingTasks = Math.max(0, totalTasks - completedTasks);
    const extraTasks = r.extra_tasks_count || 0;
    const carryForwardTasks = r.carry_forward_tasks_count || 0;
    const completionPercentage = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    const endOfDayStatus = r.check_out_time ? 'COMPLETED' : (r.check_in_time ? 'PENDING' : 'NOT_MARKED');
    const faceVerificationStatus = r.face_status || (r.verification_status === 'VERIFIED' ? 'PASSED' : (r.verification_status || '-'));
    const locationVerificationStatus = r.environment_status || (r.matched_environment_code ? `MATCHED (${r.matched_environment_code})` : (r.verification_status === 'VERIFIED' ? 'PASSED' : '-'));

    return {
      attendance_id: r.attendance_id,
      date: r.attendance_date,
      attendance_date: r.attendance_date,
      // The profile the attendance is saved on, so row actions change that record
      employee_id: r.employee_id,
      employee_name: r.employee_name,
      full_name: r.employee_name,
      email_id: r.email_id,
      mobile_number: r.mobile_number,
      employee_code: r.employee_code,
      department: r.department,
      designation: r.designation,
      work_location: r.work_location,
      branch_office: r.branch_office,
      check_in_time: r.check_in_time,
      check_out_time: r.check_out_time,
      duration_minutes: r.duration_minutes,
      duration_display: formatDurationDisplay(r.duration_minutes) || (r.check_in_time && !r.check_out_time ? 'In Progress' : '-'),
      status: r.status,
      attendance_status: r.status,
      attendance_type: r.attendance_type || 'FULL_TIME',
      is_re_attendance: Boolean(r.is_re_attendance),
      is_missing: !r.attendance_id,
      source: r.source,
      verification_status: r.verification_status,
      verification_reference: r.verification_reference,
      environment_code: r.matched_environment_code,
      matched_environment_code: r.matched_environment_code,
      face_status: r.face_status,
      environment_status: r.environment_status,
      liveness_status: r.liveness_status,
      total_tasks: totalTasks,
      completed_tasks: completedTasks,
      pending_tasks: pendingTasks,
      extra_tasks: extraTasks,
      extra_tasks_count: extraTasks,
      carry_forward_tasks: carryForwardTasks,
      carry_forward_tasks_count: carryForwardTasks,
      task_completion_percentage: completionPercentage,
      end_of_day_submission_status: endOfDayStatus,
      face_verification_status: faceVerificationStatus,
      location_verification_status: locationVerificationStatus,
    };
  });

  // Summary aggregated stats + daily active/present/absent breakdown
  // (the status filter is left out so clicking one card does not zero the others)
  const { cte: summaryCte, params: summaryParams } = buildAttendanceReportCte({
    validStartDate, validEndDate, kolkataToday, search, department, source, employeeId, branch
  });
  const summaryQuery = `
    ${summaryCte}
    SELECT
      COUNT(*)::INT AS total_records,
      COUNT(*) FILTER (WHERE fr.status IN ('PRESENT', 'PART_TIME', 'FULL_TIME'))::INT AS present_count,
      COUNT(*) FILTER (WHERE fr.status = 'LATE')::INT AS late_count,
      COUNT(*) FILTER (WHERE fr.status = 'HALF_DAY')::INT AS half_day_count,
      COUNT(*) FILTER (WHERE fr.status = 'LEAVE')::INT AS leave_count,
      COUNT(*) FILTER (WHERE fr.status = 'ABSENT')::INT AS absent_count,
      COALESCE(SUM(fr.duration_minutes), 0)::BIGINT AS total_working_minutes
    FROM filtered_report fr
  `;
  const dailySummaryQuery = `
    ${cte}
    SELECT * FROM daily_counts ORDER BY attendance_date DESC
  `;
  const [{ rows: [summaryRow] }, { rows: dailySummaryRows }] = await Promise.all([
    query(summaryQuery, summaryParams),
    query(dailySummaryQuery, params)
  ]);

  const totalMinsAll = Number(summaryRow?.total_working_minutes || 0);
  const totalHours = Math.floor(totalMinsAll / 60);
  const totalMins = totalMinsAll % 60;

  // Fetch departments list for filtering dropdown
  const { rows: deptRows } = await query(`
    SELECT DISTINCT department 
    FROM employees 
    WHERE department IS NOT NULL AND employee_status = 'ACTIVE' 
    ORDER BY department ASC
  `);

  return {
    startDate: validStartDate,
    endDate: validEndDate,
    summary: {
      total_records: summaryRow?.total_records || 0,
      present_count: summaryRow?.present_count || 0,
      late_count: summaryRow?.late_count || 0,
      half_day_count: summaryRow?.half_day_count || 0,
      leave_count: summaryRow?.leave_count || 0,
      absent_count: summaryRow?.absent_count || 0,
      total_working_duration: `${totalHours}h ${totalMins}m`
    },
    daily_summary: dailySummaryRows,
    departments: deptRows.map(d => d.department),
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: totalFiltered,
      total_pages: Math.ceil(totalFiltered / limitNum) || 1,
    },
    data,
  };
};

const SOURCE_LABELS = {
  WEB: 'Employee App',
  MOBILE: 'Employee App',
  SUPER_ADMIN_MANUAL: 'Marked by Admin',
  ADMIN_MANUAL: 'Marked by Admin',
  SYSTEM: 'No Record (Absent)'
};
const DAY_OFF_STATUSES = ['WEEKEND', 'HOLIDAY'];

// Columns of the attendance sheet, the same in CSV and Excel
const EXPORT_COLUMNS = [
  { header: 'Employee Name', key: 'employee_name', width: 24 },
  { header: 'Employee Code', key: 'employee_code', width: 16 },
  { header: 'Department', key: 'department', width: 20 },
  { header: 'Branch', key: 'branch', width: 22 },
  { header: 'Designation', key: 'designation', width: 22 },
  { header: 'Date (IST)', key: 'date', width: 14 },
  { header: 'Status', key: 'status', width: 14 },
  { header: 'Check-In Time', key: 'check_in', width: 15 },
  { header: 'Check-Out Time', key: 'check_out', width: 15 },
  { header: 'Working Duration', key: 'duration', width: 17 },
  { header: 'Source', key: 'source', width: 20 },
  { header: 'Remarks/Location', key: 'remarks', width: 28 },
  { header: 'Attendance Type', key: 'attendance_type', width: 16 },
  { header: 'Face Verification Status', key: 'face_verification', width: 22 },
  { header: 'Location Verification Status', key: 'location_verification', width: 24 },
  { header: 'Total Tasks', key: 'total_tasks', width: 13 },
  { header: 'Completed Tasks', key: 'completed_tasks', width: 15 },
  { header: 'Pending Tasks', key: 'pending_tasks', width: 14 },
  { header: 'Extra Tasks', key: 'extra_tasks', width: 13 },
  { header: 'Carry-Forward Tasks', key: 'carry_forward_tasks', width: 18 },
  { header: 'Task Completion %', key: 'completion_pct', width: 18 },
  { header: 'End-of-Day Status', key: 'eod_status', width: 18 },
  { header: 'Task Titles', key: 'task_titles', width: 40 },
  { header: 'Daily Active Employees', key: 'daily_active_employees', width: 22 },
  { header: 'Daily Present', key: 'daily_present_count', width: 15 },
  { header: 'Daily Absent', key: 'daily_absent_count', width: 15 }
];

const getExportRemarks = (r) => {
  if (r.status === 'WEEKEND') return 'Weekly off';
  if (r.status === 'HOLIDAY') return 'Holiday';
  if (!r.attendance_id) return 'No attendance record';
  if (SOURCE_LABELS[r.source] === 'Marked by Admin') return 'Marked by Admin';
  return r.matched_environment_code || r.work_location || '-';
};

const toExportRow = (r) => {
  const hasRecord = Boolean(r.attendance_id);
  const isDayOff = !hasRecord && DAY_OFF_STATUSES.includes(r.status);
  // PART_TIME / FULL_TIME saved as a status mean present; the type column carries the difference
  const isTypeStatus = ['PART_TIME', 'FULL_TIME'].includes(r.status);
  const totalTasks = r.total_tasks || 0;
  const completedTasks = r.completed_tasks || 0;
  const verifiedStatus = r.verification_status === 'VERIFIED' ? 'PASSED' : null;
  const row = {
    employee_name: r.employee_name || '-',
    employee_code: r.employee_code || '-',
    department: r.department || '-',
    branch: r.branch_office || '-',
    designation: r.designation || '-',
    date: r.attendance_date,
    status: isTypeStatus ? 'PRESENT' : r.status,
    check_in: formatKolkataTime(r.check_in_time),
    check_out: formatKolkataTime(r.check_out_time),
    duration: formatDurationDisplay(r.duration_minutes) || (r.check_in_time && !r.check_out_time ? 'In Progress' : '-'),
    source: isDayOff ? '-' : (SOURCE_LABELS[r.source] || r.source || '-'),
    remarks: getExportRemarks(r),
    attendance_type: !hasRecord ? '-' : (isTypeStatus ? r.status : r.attendance_type),
    face_verification: r.face_status || verifiedStatus || r.verification_status || '-',
    location_verification: r.environment_status || (r.matched_environment_code ? `MATCHED (${r.matched_environment_code})` : (verifiedStatus || '-')),
    total_tasks: totalTasks,
    completed_tasks: completedTasks,
    pending_tasks: Math.max(0, totalTasks - completedTasks),
    extra_tasks: r.extra_tasks_count || 0,
    carry_forward_tasks: r.carry_forward_tasks_count || 0,
    completion_pct: totalTasks > 0 ? `${Math.round((completedTasks / totalTasks) * 100)}%` : '0%',
    eod_status: r.check_out_time ? 'COMPLETED' : (r.check_in_time ? 'PENDING' : 'NOT_MARKED'),
    task_titles: r.task_titles || '-',
    daily_active_employees: r.daily_active_employees ?? 0,
    daily_present_count: r.daily_present_count ?? 0,
    daily_absent_count: r.daily_absent_count ?? 0
  };
  Object.keys(row).forEach((key) => { row[key] = sanitizeCsvField(row[key]); });
  return row;
};

/** Run a step for each row, regularly letting other requests (and /health) run in between */
const forEachRow = async (rows, step) => {
  for (let i = 0; i < rows.length; i++) {
    step(rows[i]);
    if ((i + 1) % EXPORT_YIELD_EVERY === 0) await new Promise((resolve) => setImmediate(resolve));
  }
};

const buildCsvBuffer = async (records) => {
  const toLine = (values) => values.map((val) => `"${String(val ?? '').replace(/"/g, '""')}"`).join(',');
  const lines = [toLine(EXPORT_COLUMNS.map((col) => col.header))];
  await forEachRow(records, (record) => {
    const row = toExportRow(record);
    lines.push(toLine(EXPORT_COLUMNS.map((col) => row[col.key])));
  });
  // UTF-8 BOM so Excel on Windows reads the text correctly
  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf-8');
};

/** Write one sheet of a streaming workbook; each row is released as soon as it is written */
const writeExportSheet = async (workbook, name, columns, headerColor, rows, toRow = (row) => row) => {
  const sheet = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns;
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerColor } };
  header.alignment = { vertical: 'middle', horizontal: 'center' };
  header.commit();
  await forEachRow(rows, (row) => sheet.addRow(toRow(row)).commit());
  sheet.commit();
};

const toTaskRow = (t) => {
  const taskType = String(t.task_type || '').toUpperCase();
  const isExtra = taskType === 'EXTRA';
  const isCarry = Boolean(t.carried_from_date || Number(t.carry_count) > 0 || taskType === 'CARRY_OVER');
  return {
    date: t.task_date,
    employee_code: sanitizeCsvField(t.employee_code || '-'),
    employee_name: sanitizeCsvField(t.employee_name || '-'),
    department: sanitizeCsvField(t.department || '-'),
    designation: sanitizeCsvField(t.designation || '-'),
    task_title: sanitizeCsvField(t.title || '-'),
    task_type: isExtra ? 'EXTRA' : (isCarry ? 'CARRY_OVER' : 'STANDARD'),
    task_category: isExtra ? 'Extra Task' : (isCarry ? 'Carry-Forward Task' : 'Morning Commitment'),
    task_status: String(t.task_status || '').toLowerCase() === 'completed' ? 'COMPLETED' : 'PENDING',
    carried_from_date: t.carried_from_date || '-',
    created_at: formatKolkataTime(t.created_at),
    submitted_at: formatKolkataTime(t.submitted_at)
  };
};

const DAILY_COUNT_COLUMNS = [
  { header: 'Date', key: 'attendance_date', width: 14 },
  { header: 'Total Active Employees', key: 'total_active_employees', width: 22 },
  { header: 'Present (Incl. Late/Half-Day)', key: 'present_count', width: 28 },
  { header: 'Late', key: 'late_count', width: 12 },
  { header: 'Half Day', key: 'half_day_count', width: 12 },
  { header: 'Leave', key: 'leave_count', width: 12 },
  { header: 'Absent', key: 'absent_count', width: 12 }
];

const TASK_COLUMNS = [
  { header: 'Date', key: 'date', width: 14 },
  { header: 'Employee ID', key: 'employee_code', width: 16 },
  { header: 'Employee Name', key: 'employee_name', width: 24 },
  { header: 'Department', key: 'department', width: 20 },
  { header: 'Designation', key: 'designation', width: 22 },
  { header: 'Task Title', key: 'task_title', width: 36 },
  { header: 'Task Type', key: 'task_type', width: 16 },
  { header: 'Task Category', key: 'task_category', width: 22 },
  { header: 'Task Status', key: 'task_status', width: 15 },
  { header: 'Carried From Date', key: 'carried_from_date', width: 18 },
  { header: 'Created At (IST)', key: 'created_at', width: 18 },
  { header: 'Submitted At (IST)', key: 'submitted_at', width: 18 }
];

const buildExcelBuffer = async (records, dailyCounts, tasks) => {
  // Only the finished (compressed) file is kept in memory, so an error can still be sent as JSON
  const output = new PassThrough();
  const chunks = [];
  output.on('data', (chunk) => chunks.push(chunk));

  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: output,
    useStyles: true,
    useSharedStrings: false,
    creator: 'GharKaPaisa Super Admin Attendance System',
    created: new Date()
  });
  await writeExportSheet(workbook, 'Attendance', EXPORT_COLUMNS, 'FF0F172A', records, toExportRow);
  await writeExportSheet(workbook, 'Daily Counts', DAILY_COUNT_COLUMNS, 'FF0F172A', dailyCounts);
  await writeExportSheet(workbook, 'Individual Task Details', TASK_COLUMNS, 'FF0D9488', tasks, toTaskRow);
  await workbook.commit();

  return Buffer.concat(chunks);
};

/** Individual tasks for the Excel task sheet */
const getExportTasks = async ({ startDate, endDate, search, department, employeeId, branch }) => {
  const params = [startDate, endDate];
  let where = `et.task_date >= $1 AND et.task_date <= $2 AND e.employee_status = 'ACTIVE'`;

  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    const p = `$${params.length}`;
    where += ` AND (e.full_name ILIKE ${p} OR e.employee_id ILIKE ${p} OR e.email_id ILIKE ${p} OR et.title ILIKE ${p})`;
  }
  if (department && department.trim() && department.toUpperCase() !== 'ALL') {
    params.push(department.trim());
    where += ` AND e.department = $${params.length}`;
  }
  if (employeeId && employeeId.trim()) {
    params.push(employeeId.trim());
    const p = `$${params.length}`;
    where += ` AND (e.id::text = ${p} OR e.employee_id = ${p} OR e.user_id::text = ${p} OR e.mobile_number = ${p})`;
  }

  if (branch) {
    const matches = branch === 'NOT_SET' ? 'IS NULL' : `= $${params.push(branch)}`;
    where += ` AND et.employee_id IN (SELECT e.id FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE ${BRANCH_SQL} ${matches})`;
  }

  const { rows } = await query(`
    SELECT
      et.task_date::TEXT AS task_date,
      et.title,
      et.status AS task_status,
      et.task_type,
      et.carried_from_date::TEXT AS carried_from_date,
      et.carry_count,
      et.submitted_at,
      et.created_at,
      e.employee_id AS employee_code,
      e.full_name AS employee_name,
      e.department,
      e.designation
    FROM employee_tasks et
    JOIN employees e ON e.id = et.employee_id
    WHERE ${where}
    ORDER BY et.task_date DESC, e.employee_id ASC, et.created_at ASC
    LIMIT ${EXPORT_MAX_ROWS + 1}
  `, params);
  return rows;
};

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

// Queries read one row more than the limit, so a larger export is noticed without loading all of it
const assertExportSize = (rows, label) => {
  if (rows.length > EXPORT_MAX_ROWS) {
    throw badRequest(`This export has more than ${EXPORT_MAX_ROWS.toLocaleString('en-IN')} ${label}. Please select a shorter date range.`);
  }
};

/**
 * 2. Export Attendance Reports (CSV or XLSX format)
 */
const exportAttendanceReports = async ({
  format = 'csv',
  startDate,
  endDate,
  employeeId,
  department,
  status,
  source,
  search,
  branch,
  reqUser,
  req,
}) => {
  if (!['csv', 'xlsx'].includes(format)) throw badRequest('Unsupported export format. Use csv or xlsx.');

  const kolkataToday = await getKolkataTodayDate();
  const validEndDate = isValidDateFormat(endDate) ? endDate.trim() : kolkataToday;
  let validStartDate = isValidDateFormat(startDate) ? startDate.trim() : null;

  if (!validStartDate) {
    const endD = new Date(validEndDate);
    endD.setDate(endD.getDate() - 30);
    validStartDate = endD.toISOString().split('T')[0];
  }
  if (validStartDate > validEndDate) throw badRequest('Start date must be on or before the end date.');

  // Without a status or source filter the file also lists weekly offs and holidays,
  // so every employee has a row for every past date
  const isAll = (value) => !value || !value.trim() || value.trim().toUpperCase() === 'ALL';
  const { cte, params } = buildAttendanceReportCte({
    validStartDate, validEndDate, kolkataToday, search, department, status, source, employeeId, branch,
    includeDaysOff: isAll(status) && isAll(source)
  });

  const { rows: records } = await query(`
    ${cte}
    SELECT
      fr.*,
      et.total_tasks,
      et.completed_tasks,
      et.extra_tasks_count,
      et.carry_forward_tasks_count,
      et.task_titles
    FROM filtered_report fr
    LEFT JOIN (
      SELECT
        t.employee_id,
        t.task_date,
        COUNT(*)::INT AS total_tasks,
        COUNT(*) FILTER (WHERE t.status = 'completed')::INT AS completed_tasks,
        COUNT(*) FILTER (WHERE t.task_type = 'EXTRA')::INT AS extra_tasks_count,
        COUNT(*) FILTER (WHERE t.carried_from_date IS NOT NULL OR t.carry_count > 0 OR t.task_type = 'CARRY_OVER')::INT AS carry_forward_tasks_count,
        STRING_AGG(t.title, '; ' ORDER BY t.created_at) AS task_titles
      FROM employee_tasks t
      WHERE t.task_date >= $1::date AND t.task_date <= $2::date
      GROUP BY t.employee_id, t.task_date
    ) et ON et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date
    ORDER BY fr.attendance_date DESC, fr.check_in_time DESC NULLS LAST, fr.employee_name ASC, fr.employee_uuid ASC
    LIMIT ${EXPORT_MAX_ROWS + 1}
  `, params);

  assertExportSize(records, 'attendance rows');

  let buffer;
  if (format === 'xlsx') {
    const [{ rows: dailyCounts }, tasks] = await Promise.all([
      query(`${cte} SELECT * FROM daily_counts ORDER BY attendance_date DESC`, params),
      getExportTasks({ startDate: validStartDate, endDate: validEndDate, search, department, employeeId, branch })
    ]);
    assertExportSize(tasks, 'task rows');
    buffer = await buildExcelBuffer(records, dailyCounts, tasks);
  } else {
    buffer = await buildCsvBuffer(records);
  }

  // Audit export execution
  if (reqUser && reqUser.id) {
    await security.audit(reqUser.id, 'ATTENDANCE_REPORT_EXPORT', req, {
      export_format: format.toUpperCase(),
      record_count: records.length,
      filters: {
        startDate: validStartDate,
        endDate: validEndDate,
        department: department || 'ALL',
        status: status || 'ALL',
        source: source || 'ALL',
        search: search || null,
        ...(branch && { branch }),
      },
      timestamp: new Date().toISOString()
    }).catch(err => logger.error('Export audit error:', err.message));
  }

  return {
    buffer,
    filename: `attendance-report-${validStartDate}-to-${validEndDate}.${format}`,
    contentType: format === 'xlsx'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'text/csv; charset=utf-8'
  };
};

module.exports = {
  getKolkataTodayDate,
  getAttendanceReports,
  exportAttendanceReports,
  sanitizeCsvField,
};
