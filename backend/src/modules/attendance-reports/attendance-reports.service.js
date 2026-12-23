const { query } = require('../../config/database');
const logger = require('../../config/logger');
const security = require('../auth/security.service');
const ExcelJS = require('exceljs');
const { awaitingFreshCheckInSql } = require('../../utils/helpers/attendanceSql');

// Most rows in one export file; the on-screen total can only differ beyond this
const EXPORT_MAX_ROWS = 50000;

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

/**
 * Sanitize text fields against CSV formula injection
 */
const sanitizeCsvField = (val) => {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${val}`;
  }
  return val;
};

/**
 * Format ISO time into Asia/Kolkata time string HH:mm:ss
 */
const formatKolkataTime = (isoString) => {
  if (!isoString) return '-';
  try {
    const d = new Date(isoString);
    return d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch (e) {
    return '-';
  }
};

/**
 * Shared CTE builder for active-employee attendance reports & exports.
 * Synthesizes ABSENT rows for past working dates (Mon-Sat, >= joining_date, < kolkataToday)
 * where an ACTIVE employee has no attendance record, and computes daily Active/Present/Absent counts.
 */
function buildAttendanceReportCte({ validStartDate, validEndDate, kolkataToday, search, department, status, source, employeeId }) {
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
    const isEmpUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId.trim());
    if (isEmpUuid) {
      empFilter += ` AND (e.id = $${paramIdx} OR e.employee_id = $${paramIdx} OR e.user_id = $${paramIdx})`;
    } else {
      empFilter += ` AND (e.employee_id = $${paramIdx} OR e.mobile_number = $${paramIdx})`;
    }
    params.push(employeeId.trim());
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
        att.check_in_time,
        att.check_out_time,
        CASE
          WHEN att.check_in_time IS NOT NULL AND att.check_out_time IS NOT NULL AND att.check_out_time >= att.check_in_time
          THEN ROUND(EXTRACT(EPOCH FROM (att.check_out_time - att.check_in_time)) / 60)::INT
          ELSE NULL
        END AS duration_minutes,
        COALESCE(att.status, 'ABSENT') AS status,
        COALESCE(att.status, 'ABSENT') AS attendance_status,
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
          OR (
            wd.dt < $3::date
            AND COALESCE(((pol.schedule_config -> TRIM(LOWER(TO_CHAR(wd.dt, 'Day')))) ->> 'is_working')::boolean, EXTRACT(DOW FROM wd.dt) <> 0) = TRUE
            AND NOT EXISTS (
              SELECT 1 FROM admin_working_hour_holidays h
              WHERE h.is_active = TRUE
                AND h.holiday_date = wd.dt
                AND (
                  (h.scope_type = 'USER' AND h.user_id = e.user_id)
                  OR (h.scope_type = 'DESIGNATION' AND e.designation = ANY(h.designations))
                  OR (h.scope_type = 'ROLE' AND e.user_role = ANY(h.roles))
                  OR h.scope_type = 'GLOBAL'
                )
            )
          )
        )
    ),
    daily_counts AS (
      SELECT
        b.attendance_date,
        COUNT(*)::INT AS total_active_employees,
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
    validStartDate, validEndDate, kolkataToday, search, department, status, source, employeeId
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
    validStartDate, validEndDate, kolkataToday, search, department, source, employeeId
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
  reqUser,
  req,
}) => {
  const kolkataToday = await getKolkataTodayDate();
  const validEndDate = isValidDateFormat(endDate) ? endDate.trim() : kolkataToday;
  let validStartDate = isValidDateFormat(startDate) ? startDate.trim() : null;

  if (!validStartDate) {
    const endD = new Date(validEndDate);
    endD.setDate(endD.getDate() - 30);
    validStartDate = endD.toISOString().split('T')[0];
  }

  // Build parameterized WHERE conditions
  const { cte, params } = buildAttendanceReportCte({
    validStartDate, validEndDate, kolkataToday, search, department, status, source, employeeId
  });

  // Fetch all matching attendance records (including synthesized ABSENT working days) + daily counts
  const exportQuery = `
    ${cte}
    SELECT
      fr.*,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date), 0) AS total_tasks,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date AND et.status = 'completed'), 0) AS completed_tasks,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date AND et.task_type = 'EXTRA'), 0) AS extra_tasks_count,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = fr.employee_id AND et.task_date = fr.attendance_date::date AND (et.carried_from_date IS NOT NULL OR et.carry_count > 0 OR et.task_type = 'CARRY_OVER')), 0) AS carry_forward_tasks_count
    FROM filtered_report fr
    ORDER BY fr.attendance_date DESC, fr.check_in_time DESC NULLS LAST, fr.employee_name ASC
    LIMIT ${EXPORT_MAX_ROWS}
  `;

  const [{ rows: dedupedRecords }, { rows: dailyCountsRows }] = await Promise.all([
    query(exportQuery, params),
    query(`${cte} SELECT * FROM daily_counts ORDER BY attendance_date DESC`, params)
  ]);
  const rawRecords = dedupedRecords;

  // Fetch individual tasks for the matching date range and filters in a single query (Zero N+1)
  const taskParams = [validStartDate, validEndDate];
  let taskParamIdx = 3;
  let taskBaseWhere = `
    WHERE et.task_date >= $1 AND et.task_date <= $2
      AND e.employee_status = 'ACTIVE'
  `;

  if (search && search.trim()) {
    const searchPattern = `%${search.trim()}%`;
    taskBaseWhere += ` AND (e.full_name ILIKE $${taskParamIdx} OR e.employee_id ILIKE $${taskParamIdx} OR e.email_id ILIKE $${taskParamIdx} OR et.title ILIKE $${taskParamIdx})`;
    taskParams.push(searchPattern);
    taskParamIdx++;
  }

  if (department && department.trim() && department.toUpperCase() !== 'ALL') {
    taskBaseWhere += ` AND e.department = $${taskParamIdx}`;
    taskParams.push(department.trim());
    taskParamIdx++;
  }

  if (employeeId && employeeId.trim()) {
    const isEmpUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId.trim());
    if (isEmpUuid) {
      taskBaseWhere += ` AND (et.employee_id = $${taskParamIdx} OR e.employee_id = $${taskParamIdx} OR e.user_id = $${taskParamIdx})`;
    } else {
      taskBaseWhere += ` AND (e.employee_id = $${taskParamIdx} OR e.mobile_number = $${taskParamIdx})`;
    }
    taskParams.push(employeeId.trim());
    taskParamIdx++;
  }

  const taskQuery = `
    SELECT
      et.id AS task_id,
      et.employee_id,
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
    LEFT JOIN users u ON u.id = e.user_id
    ${taskBaseWhere}
    ORDER BY et.task_date DESC, e.employee_id ASC, et.created_at ASC
    LIMIT 50000
  `;

  const { rows: rawTasks } = await query(taskQuery, taskParams);

  // Group tasks by employee_id + '_' + task_date for fast lookup
  const tasksByEmpAndDate = new Map();
  const matchedTaskIds = new Set();

  (rawTasks || []).forEach(t => {
    const key = `${t.employee_id}_${t.task_date}`;
    if (!tasksByEmpAndDate.has(key)) {
      tasksByEmpAndDate.set(key, []);
    }
    tasksByEmpAndDate.get(key).push(t);
  });

  // Audit export execution
  if (reqUser && reqUser.id) {
    await security.audit(reqUser.id, 'ATTENDANCE_REPORT_EXPORT', req, {
      export_format: format.toUpperCase(),
      record_count: rawRecords.length,
      task_count: (rawTasks || []).length,
      filters: {
        startDate: validStartDate,
        endDate: validEndDate,
        department: department || 'ALL',
        status: status || 'ALL',
        source: source || 'ALL',
        search: search || null,
      },
      timestamp: new Date().toISOString()
    }).catch(err => logger.error('Export audit error:', err.message));
  }

  let buffer;
  const filename = `attendance-report-${validStartDate}-to-${validEndDate}.${format === 'xlsx' ? 'xlsx' : 'csv'}`;

  if (format === 'xlsx') {
    // ── EXCEL EXPORT: 2 SEPARATE SHEETS ──
    // Sheet 1: Daily Summary
    // Sheet 2: Individual Task Details
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'GharKaPaisa Super Admin Attendance System';
    workbook.lastModifiedBy = 'Super Admin';
    workbook.created = new Date();

    // ── SHEET 1: Daily Summary ──
    const summarySheet = workbook.addWorksheet('Daily Summary', {
      views: [{ state: 'frozen', ySplit: 1 }]
    });

    summarySheet.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Employee ID', key: 'employee_code', width: 16 },
      { header: 'Employee Name', key: 'employee_name', width: 24 },
      { header: 'Department', key: 'department', width: 20 },
      { header: 'Designation', key: 'designation', width: 22 },
      { header: 'Check In', key: 'check_in', width: 14 },
      { header: 'Check Out', key: 'check_out', width: 14 },
      { header: 'Total Duration', key: 'duration', width: 15 },
      { header: 'Attendance Status', key: 'status', width: 18 },
      { header: 'Attendance Type', key: 'attendance_type', width: 16 },
      { header: 'Total Tasks', key: 'total_tasks', width: 13 },
      { header: 'Completed Tasks', key: 'completed_tasks', width: 15 },
      { header: 'Pending Tasks', key: 'pending_tasks', width: 14 },
      { header: 'Extra Tasks', key: 'extra_tasks', width: 13 },
      { header: 'Carry-Forward Tasks', key: 'carry_forward_tasks', width: 18 },
      { header: 'Task Completion %', key: 'completion_pct', width: 18 },
      { header: 'End-of-Day Status', key: 'eod_status', width: 18 },
      { header: 'Face Verification Status', key: 'face_verification', width: 22 },
      { header: 'Location Verification Status', key: 'location_verification', width: 24 },
      { header: 'Office Environment', key: 'office_environment', width: 18 },
      { header: 'Source', key: 'source', width: 12 },
      { header: 'Daily Active Employees', key: 'daily_active_employees', width: 22 },
      { header: 'Daily Present', key: 'daily_present_count', width: 15 },
      { header: 'Daily Absent', key: 'daily_absent_count', width: 15 }
    ];

    // Format Sheet 1 Header Row
    const headerRow1 = summarySheet.getRow(1);
    headerRow1.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow1.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' } // Dark Slate
    };
    headerRow1.alignment = { vertical: 'middle', horizontal: 'center' };

    dedupedRecords.forEach(r => {
      const durDisp = formatDurationDisplay(r.duration_minutes) || (r.check_in_time && !r.check_out_time ? 'In Progress' : '-');
      const checkInStr = formatKolkataTime(r.check_in_time);
      const checkOutStr = formatKolkataTime(r.check_out_time);
      const totalTasks = r.total_tasks || 0;
      const completedTasks = r.completed_tasks || 0;
      const pendingTasks = Math.max(0, totalTasks - completedTasks);
      const extraTasks = r.extra_tasks_count || 0;
      const carryForwardTasks = r.carry_forward_tasks_count || 0;
      const completionPct = totalTasks > 0 ? `${Math.round((completedTasks / totalTasks) * 100)}%` : '0%';
      const eodStatus = r.check_out_time ? 'COMPLETED' : (r.check_in_time ? 'PENDING' : 'NOT_MARKED');
      const faceStatus = r.face_status || (r.verification_status === 'VERIFIED' ? 'PASSED' : (r.verification_status || '-'));
      const locStatus = r.environment_status || (r.matched_environment_code ? `MATCHED (${r.matched_environment_code})` : (r.verification_status === 'VERIFIED' ? 'PASSED' : '-'));

      summarySheet.addRow({
        date: r.attendance_date,
        employee_code: sanitizeCsvField(r.employee_code || '-'),
        employee_name: sanitizeCsvField(r.employee_name || '-'),
        department: sanitizeCsvField(r.department || '-'),
        designation: sanitizeCsvField(r.designation || '-'),
        check_in: checkInStr,
        check_out: checkOutStr,
        duration: durDisp,
        status: r.attendance_status || 'NOT_MARKED',
        attendance_type: r.attendance_type || 'FULL_TIME',
        total_tasks: totalTasks,
        completed_tasks: completedTasks,
        pending_tasks: pendingTasks,
        extra_tasks: extraTasks,
        carry_forward_tasks: carryForwardTasks,
        completion_pct: completionPct,
        eod_status: eodStatus,
        face_verification: faceStatus,
        location_verification: locStatus,
        office_environment: sanitizeCsvField(r.matched_environment_code || '-'),
        source: r.source || 'WEB',
        daily_active_employees: r.daily_active_employees ?? 0,
        daily_present_count: r.daily_present_count ?? 0,
        daily_absent_count: r.daily_absent_count ?? 0
      });
    });

    // ── SHEET 1B: Daily Counts Summary ──
    const dailyCountsSheet = workbook.addWorksheet('Daily Counts', {
      views: [{ state: 'frozen', ySplit: 1 }]
    });
    dailyCountsSheet.columns = [
      { header: 'Date', key: 'attendance_date', width: 14 },
      { header: 'Total Active Employees', key: 'total_active_employees', width: 22 },
      { header: 'Present (Incl. Late/Half-Day)', key: 'present_count', width: 28 },
      { header: 'Late', key: 'late_count', width: 12 },
      { header: 'Half Day', key: 'half_day_count', width: 12 },
      { header: 'Leave', key: 'leave_count', width: 12 },
      { header: 'Absent', key: 'absent_count', width: 12 }
    ];
    const dcHeader = dailyCountsSheet.getRow(1);
    dcHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    dcHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    dcHeader.alignment = { vertical: 'middle', horizontal: 'center' };
    (dailyCountsRows || []).forEach((dc) => dailyCountsSheet.addRow(dc));

    // ── SHEET 2: Individual Task Details ──
    const taskSheet = workbook.addWorksheet('Individual Task Details', {
      views: [{ state: 'frozen', ySplit: 1 }]
    });

    taskSheet.columns = [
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

    // Format Sheet 2 Header Row
    const headerRow2 = taskSheet.getRow(1);
    headerRow2.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow2.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0D9488' } // Teal
    };
    headerRow2.alignment = { vertical: 'middle', horizontal: 'center' };

    (rawTasks || []).forEach(t => {
      const isCarry = Boolean(t.carried_from_date || (t.carry_count && Number(t.carry_count) > 0) || (t.task_type && String(t.task_type).toUpperCase() === 'CARRY_OVER'));
      const isExtra = Boolean(t.task_type && String(t.task_type).toUpperCase() === 'EXTRA');
      const taskType = isExtra ? 'EXTRA' : (isCarry ? 'CARRY_OVER' : 'STANDARD');
      const taskCategory = isExtra ? 'Extra Task' : (isCarry ? 'Carry-Forward Task' : 'Morning Commitment');
      const taskStatus = (t.task_status && String(t.task_status).toLowerCase() === 'completed') ? 'COMPLETED' : 'PENDING';

      taskSheet.addRow({
        date: t.task_date,
        employee_code: sanitizeCsvField(t.employee_code || '-'),
        employee_name: sanitizeCsvField(t.employee_name || '-'),
        department: sanitizeCsvField(t.department || '-'),
        designation: sanitizeCsvField(t.designation || '-'),
        task_title: sanitizeCsvField(t.title || '-'),
        task_type: taskType,
        task_category: taskCategory,
        task_status: taskStatus,
        carried_from_date: t.carried_from_date || '-',
        created_at: formatKolkataTime(t.created_at),
        submitted_at: formatKolkataTime(t.submitted_at)
      });
    });

    buffer = await workbook.xlsx.writeBuffer();
  } else {
    // ── CSV EXPORT: UNIFIED COMPREHENSIVE DATA (SUMMARY + INDIVIDUAL TASKS) ──
    const csvHeaders = [
      'Date',
      'Employee ID',
      'Employee Name',
      'Department',
      'Designation',
      'Check In',
      'Check Out',
      'Total Duration',
      'Attendance Status',
      'Attendance Type',
      'Total Tasks',
      'Completed Tasks',
      'Pending Tasks',
      'Extra Tasks',
      'Carry-Forward Tasks',
      'Task Completion %',
      'End-of-Day Status',
      'Face Verification Status',
      'Location Verification Status',
      'Office Environment',
      'Source',
      'Daily Active Employees',
      'Daily Present',
      'Daily Absent',
      'Task Title',
      'Task Type',
      'Task Category',
      'Task Status',
      'Carried From Date'
    ];

    const escapeCsv = (val) => {
      if (val === null || val === undefined) return '""';
      let str = String(val).trim();
      // Guard against CSV formula injection
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      str = str.replace(/"/g, '""');
      return `"${str}"`;
    };

    const csvRows = [];

    // Iterate through attendance records and emit row for each task, or 1 row if 0 tasks
    dedupedRecords.forEach(r => {
      const durDisp = formatDurationDisplay(r.duration_minutes) || (r.check_in_time && !r.check_out_time ? 'In Progress' : '-');
      const checkInStr = formatKolkataTime(r.check_in_time);
      const checkOutStr = formatKolkataTime(r.check_out_time);
      const totalTasks = r.total_tasks || 0;
      const completedTasks = r.completed_tasks || 0;
      const pendingTasks = Math.max(0, totalTasks - completedTasks);
      const extraTasks = r.extra_tasks_count || 0;
      const carryForwardTasks = r.carry_forward_tasks_count || 0;
      const completionPct = totalTasks > 0 ? `${Math.round((completedTasks / totalTasks) * 100)}%` : '0%';
      const eodStatus = r.check_out_time ? 'COMPLETED' : (r.check_in_time ? 'PENDING' : 'NOT_MARKED');
      const faceStatus = r.face_status || (r.verification_status === 'VERIFIED' ? 'PASSED' : (r.verification_status || '-'));
      const locStatus = r.environment_status || (r.matched_environment_code ? `MATCHED (${r.matched_environment_code})` : (r.verification_status === 'VERIFIED' ? 'PASSED' : '-'));

      const summaryFields = [
        escapeCsv(r.attendance_date),
        escapeCsv(r.employee_code || '-'),
        escapeCsv(r.employee_name || '-'),
        escapeCsv(r.department || '-'),
        escapeCsv(r.designation || '-'),
        escapeCsv(checkInStr),
        escapeCsv(checkOutStr),
        escapeCsv(durDisp),
        escapeCsv(r.attendance_status || 'NOT_MARKED'),
        escapeCsv(r.attendance_type || 'FULL_TIME'),
        escapeCsv(totalTasks),
        escapeCsv(completedTasks),
        escapeCsv(pendingTasks),
        escapeCsv(extraTasks),
        escapeCsv(carryForwardTasks),
        escapeCsv(completionPct),
        escapeCsv(eodStatus),
        escapeCsv(faceStatus),
        escapeCsv(locStatus),
        escapeCsv(r.matched_environment_code || '-'),
        escapeCsv(r.source || 'WEB'),
        escapeCsv(r.daily_active_employees ?? 0),
        escapeCsv(r.daily_present_count ?? 0),
        escapeCsv(r.daily_absent_count ?? 0)
      ];

      const empTasks = tasksByEmpAndDate.get(`${r.employee_id}_${r.attendance_date}`) || [];
      empTasks.forEach(t => matchedTaskIds.add(t.task_id));

      // One row per attendance record — task titles aggregated into a single field
      const taskTitles = empTasks.map(t => t.title).filter(Boolean).join('; ');
      csvRows.push([
        ...summaryFields,
        escapeCsv(taskTitles || '-'),
        escapeCsv('-'),
        escapeCsv('-'),
        escapeCsv('-'),
        escapeCsv('-')
      ].join(','));
    });

    // Task-only rows (no attendance record) are intentionally excluded —
    // the CSV is an attendance report, not a task export (tasks are in Excel Sheet 2)

    // Prepend UTF-8 BOM so Excel on Windows recognizes UTF-8 cleanly
    const csvContent = '\uFEFF' + [csvHeaders.join(','), ...csvRows].join('\r\n');
    buffer = Buffer.from(csvContent, 'utf-8');
  }

  return {
    buffer,
    filename,
    contentType: format === 'xlsx'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'text/csv'
  };
};

module.exports = {
  getKolkataTodayDate,
  getAttendanceReports,
  exportAttendanceReports,
};
