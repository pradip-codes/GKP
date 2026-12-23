const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { awaitingFreshCheckInSql } = require('../../utils/helpers/attendanceSql');

/**
 * Get current Asia/Kolkata date string (YYYY-MM-DD)
 */
const getKolkataTodayDate = async () => {
  const { rows } = await query(`SELECT (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE::TEXT AS today_date`);
  return rows[0].today_date;
};

/**
 * Helper to validate date format (YYYY-MM-DD)
 */
const isValidDateFormat = (dateStr) => {
  if (!dateStr || typeof dateStr !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim());
};

/**
 * 1. Get Today's Admin Attendance Overview and List
 */
const getTodayAdminAttendance = async ({
  date,
  search,
  status,
  department,
  page = 1,
  limit = 20,
}) => {
  const targetDate = isValidDateFormat(date) ? date.trim() : await getKolkataTodayDate();

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const offset = (pageNum - 1) * limitNum;

  // Deduplicate active/non-terminated employees per person identity (normalized 10-digit mobile, email, or user_id)
  const dedupCte = `
    WITH ranked_employees AS (
      SELECT
        e.*,
        ROW_NUMBER() OVER (
          PARTITION BY COALESCE(
            NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
              THEN RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g'), 10)
            END, ''),
            NULLIF(LOWER(TRIM(COALESCE(u.email, e.email_id, ''))), ''),
            e.user_id::TEXT,
            e.id::TEXT
          )
          ORDER BY
            CASE WHEN att.id IS NOT NULL THEN 0 ELSE 1 END,
            CASE WHEN e.employee_status = 'ACTIVE' THEN 0 WHEN e.employee_status = 'ONBOARDING' THEN 1 ELSE 2 END,
            CASE WHEN e.employee_id ~ '^CAND' THEN 0 WHEN e.employee_id ~ '^EMP' THEN 1 ELSE 2 END,
            e.created_at ASC NULLS LAST,
            e.id ASC
        ) AS _rn
      FROM employees e
      LEFT JOIN users u ON u.id = e.user_id
      LEFT JOIN employee_attendance att ON att.employee_id = e.id AND att.attendance_date = $1 AND NOT ${awaitingFreshCheckInSql()}
      WHERE e.employee_status = 'ACTIVE'
    ),
    deduped_employees AS (
      SELECT * FROM ranked_employees WHERE _rn = 1
    )
  `;

  // 2. Build filtered employee attendance list for targetDate
  const params = [targetDate];
  let paramIdx = 2;

  let baseWhere = `
    WHERE 1=1
  `;

  if (search && search.trim()) {
    const searchPattern = `%${search.trim()}%`;
    baseWhere += ` AND (e.full_name ILIKE $${paramIdx} OR e.employee_id ILIKE $${paramIdx} OR e.email_id ILIKE $${paramIdx} OR e.mobile_number ILIKE $${paramIdx})`;
    params.push(searchPattern);
    paramIdx++;
  }

  if (department && department.trim() && department.toUpperCase() !== 'ALL') {
    baseWhere += ` AND e.department = $${paramIdx}`;
    params.push(department.trim());
    paramIdx++;
  }

  // Summary cards use the same search/department as the list but not the status filter,
  // so each card always equals the records shown when it is clicked
  const summaryQuery = `
    ${dedupCte}
    SELECT
      COUNT(e.id)::INT AS total_employees,
      COUNT(e.id) FILTER (WHERE att.id IS NULL)::INT AS total_not_marked,
      COUNT(att.id) FILTER (WHERE att.status = 'PRESENT' OR att.status = 'PART_TIME' OR att.status = 'FULL_TIME')::INT AS total_present,
      COUNT(att.id) FILTER (WHERE att.status = 'LATE')::INT AS total_late,
      COUNT(att.id) FILTER (WHERE att.status = 'HALF_DAY')::INT AS total_half_day,
      COUNT(att.id) FILTER (WHERE att.status = 'LEAVE')::INT AS total_leave,
      COUNT(att.id) FILTER (WHERE att.status = 'ABSENT')::INT AS total_absent,
      COUNT(att.id) FILTER (WHERE att.attendance_type = 'PART_TIME' OR att.status = 'PART_TIME')::INT AS total_part_time,
      COUNT(att.id) FILTER (WHERE att.attendance_type = 'FULL_TIME' OR (att.status = 'PRESENT' AND (att.attendance_type IS NULL OR att.attendance_type = 'FULL_TIME')))::INT AS total_full_time,
      COUNT(att.id) FILTER (WHERE att.is_re_attendance = TRUE)::INT AS total_re_attendance
    FROM deduped_employees e
    LEFT JOIN employee_attendance att ON att.employee_id = e.id AND att.attendance_date = $1 AND NOT ${awaitingFreshCheckInSql()}
    ${baseWhere}
  `;
  const { rows: [summaryRow] } = await query(summaryQuery, params);

  const totalEmployees = summaryRow ? summaryRow.total_employees : 0;
  const totalPresent = summaryRow ? summaryRow.total_present : 0;
  const totalLate = summaryRow ? summaryRow.total_late : 0;
  const totalHalfDay = summaryRow ? summaryRow.total_half_day : 0;
  const totalLeave = summaryRow ? summaryRow.total_leave : 0;
  const totalAbsent = summaryRow ? summaryRow.total_absent : 0;
  const totalPartTime = summaryRow ? summaryRow.total_part_time : 0;
  const totalFullTime = summaryRow ? summaryRow.total_full_time : 0;
  const totalReAttendance = summaryRow ? summaryRow.total_re_attendance : 0;

  const totalNotMarked = summaryRow ? summaryRow.total_not_marked : 0;

  if (status && status.trim() && status.toUpperCase() !== 'ALL') {
    const normalizedStatus = status.trim().toUpperCase();
    if (normalizedStatus === 'NOT_MARKED') {
      baseWhere += ` AND att.id IS NULL`;
    } else if (normalizedStatus === 'PART_TIME') {
      baseWhere += ` AND (att.attendance_type = 'PART_TIME' OR att.status = 'PART_TIME')`;
    } else if (normalizedStatus === 'FULL_TIME') {
      baseWhere += ` AND (att.attendance_type = 'FULL_TIME' OR (att.status = 'PRESENT' AND (att.attendance_type IS NULL OR att.attendance_type = 'FULL_TIME')))`;
    } else if (normalizedStatus === 'PRESENT') {
      baseWhere += ` AND att.status IN ('PRESENT', 'PART_TIME', 'FULL_TIME')`;
    } else {
      baseWhere += ` AND att.status = $${paramIdx}`;
      params.push(normalizedStatus);
      paramIdx++;
    }
  }

  // Count query for pagination
  const countQuery = `
    ${dedupCte}
    SELECT COUNT(e.id)::INT AS total
    FROM deduped_employees e
    LEFT JOIN users u ON u.id = e.user_id
    LEFT JOIN employee_attendance att ON att.employee_id = e.id AND att.attendance_date = $1 AND NOT ${awaitingFreshCheckInSql()}
    ${baseWhere}
  `;
  const { rows: [countRow] } = await query(countQuery, params);
  const totalFiltered = countRow ? countRow.total : 0;

  // Records query
  const listParams = [...params, limitNum, offset];
  const recordsQuery = `
    ${dedupCte}
    SELECT
      e.id AS employee_id,
      e.employee_id AS employee_code,
      e.full_name,
      e.email_id,
      e.mobile_number,
      e.department,
      e.designation,
      e.work_location,
      att.id AS attendance_id,
      att.attendance_date::TEXT AS attendance_date,
      att.check_in_time,
      att.check_out_time,
      COALESCE(att.status, 'NOT_MARKED') AS attendance_status,
      att.attendance_type,
      att.is_re_attendance,
      att.re_attendance_granted_at,
      att.commitments_submitted_at,
      att.verification_status,
      att.verification_reference,
      att.source,
      att.matched_environment_code,
      att.liveness_status,
      att.face_status,
      att.environment_status,
      att.created_at AS marked_at,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = e.id AND et.task_date = $1), 0) AS total_tasks,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = e.id AND et.task_date = $1 AND et.status = 'completed'), 0) AS completed_tasks,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = e.id AND et.task_date = $1 AND et.task_type = 'EXTRA'), 0) AS extra_tasks_count,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = e.id AND et.task_date = $1 AND (et.carried_from_date IS NOT NULL OR et.carry_count > 0 OR et.task_type = 'CARRY_OVER')), 0) AS carry_forward_tasks_count
    FROM deduped_employees e
    LEFT JOIN users u ON u.id = e.user_id
    LEFT JOIN employee_attendance att ON att.employee_id = e.id AND att.attendance_date = $1 AND NOT ${awaitingFreshCheckInSql()}
    ${baseWhere}
    ORDER BY e.employee_id ASC
    LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
  `;

  const { rows: records } = await query(recordsQuery, listParams);

  // Get list of distinct departments for filtering dropdown
  const { rows: deptRows } = await query(`
    SELECT DISTINCT department 
    FROM employees 
    WHERE department IS NOT NULL AND employee_status = 'ACTIVE' 
    ORDER BY department ASC
  `);

  return {
    date: targetDate,
    summary: {
      totalEmployees,
      totalPresent,
      totalLate,
      totalHalfDay,
      totalLeave,
      totalAbsent,
      totalNotMarked,
      totalPartTime,
      totalFullTime,
      totalReAttendance,
    },
    departments: deptRows.map(d => d.department),
    pagination: {
      totalRecords: totalFiltered,
      currentPage: pageNum,
      totalPages: Math.ceil(totalFiltered / limitNum) || 1,
      limit: limitNum,
    },
    records,
  };
};

// History: longest range for which dates without a saved row are filled in
const MISSING_DATES_MAX_DAYS = 31;
const MISSING_DATES_MAX_DAYS_FILTERED = 92; // with a search, department or employee filter

/**
 * History including dates that have no attendance row (read only, nothing is saved).
 * Every saved row is kept. For each person (linked duplicate profiles count as one) the other dates from the
 * joining date up to today (IST) are ABSENT (past working day), NOT_MARKED (today), or WEEKEND / HOLIDAY
 * (only when searching for an employee, and never counted in totalRecords).
 */
const getHistoryWithMissingDates = async ({
  validStartDate, validEndDate, kolkataToday, search, status, department, employeeId, pageNum, limitNum
}) => {
  const searchText = (search || '').trim();
  const departmentText = department && department.trim().toUpperCase() !== 'ALL' ? department.trim() : '';
  const employeeText = (employeeId || '').trim();

  const lastDate = validEndDate < kolkataToday ? validEndDate : kolkataToday;
  const rangeDays = Math.round((Date.parse(lastDate) - Date.parse(validStartDate)) / 86400000) + 1;
  const maxDays = searchText || departmentText || employeeText ? MISSING_DATES_MAX_DAYS_FILTERED : MISSING_DATES_MAX_DAYS;
  const applied = rangeDays <= maxDays;
  const includeNonWorking = applied && Boolean(searchText || employeeText);

  const params = [validStartDate, validEndDate, kolkataToday, applied, includeNonWorking];
  const addParam = (value) => { params.push(value); return `$${params.length}`; };

  let employeeWhere = '1=1';
  if (searchText) {
    const p = addParam(`%${searchText}%`);
    employeeWhere += ` AND (e.full_name ILIKE ${p} OR e.employee_code ILIKE ${p} OR e.email_id ILIKE ${p} OR e.mobile_number ILIKE ${p})`;
  }
  if (departmentText) employeeWhere += ` AND e.department = ${addParam(departmentText)}`;
  if (employeeText) {
    const p = addParam(employeeText);
    employeeWhere += ` AND (e.id::text = ${p} OR e.user_id::text = ${p} OR e.employee_code = ${p} OR e.mobile_number = ${p})`;
  }

  const cte = `
    WITH people AS (
      SELECT
        e.id, e.employee_id AS employee_code, e.user_id, e.full_name, e.email_id, e.mobile_number,
        e.department, e.designation, e.work_location, e.joining_date::date AS joining_date, e.created_at,
        UPPER(COALESCE(u.role::text, 'EMPLOYEE')) AS user_role,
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
    matched AS (
      SELECT e.* FROM people e WHERE ${employeeWhere}
    ),
    person_marked AS (
      SELECT p.person_key, p.id AS employee_id, att.attendance_date
      FROM employee_attendance att
      JOIN people p ON p.id = att.employee_id
      WHERE att.attendance_date >= $1::date AND att.attendance_date <= $2::date
        AND NOT ${awaitingFreshCheckInSql()}
    ),
    -- One profile per person: the one attendance is saved on, else the same order as the reports
    one_profile AS (
      SELECT DISTINCT ON (m.person_key) m.*
      FROM matched m
      ORDER BY
        m.person_key,
        CASE WHEN EXISTS (SELECT 1 FROM person_marked pm WHERE pm.employee_id = m.id) THEN 0 ELSE 1 END,
        CASE WHEN m.employee_code ~ '^CAND' THEN 0 WHEN m.employee_code ~ '^EMP' THEN 1 ELSE 2 END,
        m.created_at ASC NULLS LAST,
        m.id ASC
    ),
    scheduled AS (
      SELECT o.*, pol.schedule_config
      FROM one_profile o
      LEFT JOIN LATERAL (
        SELECT p.schedule_config
        FROM admin_working_hour_policies p
        WHERE p.is_enabled = TRUE
          AND (
            (p.scope_type = 'USER' AND (p.user_id = o.user_id OR o.user_id = ANY(p.user_ids)))
            OR (p.scope_type = 'DESIGNATION' AND EXISTS (SELECT 1 FROM unnest(p.designations) dg WHERE LOWER(dg) = LOWER(COALESCE(o.designation, ''))))
            OR (p.scope_type = 'ROLE' AND o.user_role = ANY(p.roles))
            OR p.scope_type = 'GLOBAL'
          )
        ORDER BY
          CASE p.scope_type WHEN 'USER' THEN 1 WHEN 'DESIGNATION' THEN 2 WHEN 'ROLE' THEN 3 ELSE 4 END ASC,
          p.priority DESC,
          p.created_at DESC
        LIMIT 1
      ) pol ON TRUE
    ),
    missing AS (
      SELECT
        s.*,
        d.dt::date AS dt,
        CASE
          WHEN EXISTS (
            SELECT 1 FROM admin_working_hour_holidays h
            WHERE h.is_active = TRUE
              AND h.holiday_date = d.dt::date
              AND (
                (h.scope_type = 'USER' AND h.user_id = s.user_id)
                OR (h.scope_type = 'DESIGNATION' AND s.designation = ANY(h.designations))
                OR (h.scope_type = 'ROLE' AND s.user_role = ANY(h.roles))
                OR h.scope_type = 'GLOBAL'
              )
          ) THEN 'HOLIDAY'
          WHEN COALESCE(((s.schedule_config -> TRIM(LOWER(TO_CHAR(d.dt, 'Day')))) ->> 'is_working')::boolean, EXTRACT(DOW FROM d.dt) <> 0) = FALSE THEN 'WEEKEND'
          WHEN d.dt::date = $3::date THEN 'NOT_MARKED'
          ELSE 'ABSENT'
        END AS day_status
      FROM scheduled s
      CROSS JOIN LATERAL generate_series(
        GREATEST($1::date, COALESCE(s.joining_date, $1::date))::timestamp,
        LEAST($2::date, $3::date)::timestamp,
        '1 day'::interval
      ) AS d(dt)
      WHERE $4::boolean
        AND NOT EXISTS (SELECT 1 FROM person_marked pm WHERE pm.person_key = s.person_key AND pm.attendance_date = d.dt::date)
    ),
    history_rows AS (
      SELECT
        att.id AS attendance_id, e.id AS employee_id, e.employee_code, e.full_name, e.email_id, e.mobile_number,
        e.department, e.designation, e.work_location,
        att.attendance_date::TEXT AS attendance_date,
        att.check_in_time, att.check_out_time,
        att.status::text AS attendance_status,
        att.attendance_type::text AS attendance_type,
        COALESCE(att.is_re_attendance, FALSE) AS is_re_attendance,
        att.verification_status::text AS verification_status, att.verification_reference::text AS verification_reference,
        att.source::text AS source, att.matched_environment_code::text AS matched_environment_code,
        att.liveness_status::text AS liveness_status, att.face_status::text AS face_status, att.environment_status::text AS environment_status,
        att.created_at, att.updated_at,
        FALSE AS is_missing
      FROM employee_attendance att
      JOIN matched e ON e.id = att.employee_id
      WHERE att.attendance_date >= $1::date AND att.attendance_date <= $2::date
        AND NOT ${awaitingFreshCheckInSql()}
      UNION ALL
      SELECT
        NULL, m.id, m.employee_code, m.full_name, m.email_id, m.mobile_number,
        m.department, m.designation, m.work_location,
        m.dt::TEXT,
        NULL, NULL,
        m.day_status,
        NULL, FALSE, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
        TRUE
      FROM missing m
      WHERE $5::boolean OR m.day_status NOT IN ('WEEKEND', 'HOLIDAY')
    )
  `;

  // Summary cards ignore the status filter so clicking one does not zero the others
  const summaryTask = query(`
    ${cte}
    SELECT
      COUNT(*) FILTER (WHERE h.attendance_status NOT IN ('WEEKEND', 'HOLIDAY'))::INT AS total_records,
      COUNT(*) FILTER (WHERE h.attendance_status IN ('PRESENT', 'PART_TIME', 'FULL_TIME'))::INT AS total_present,
      COUNT(*) FILTER (WHERE h.attendance_status = 'LATE')::INT AS total_late,
      COUNT(*) FILTER (WHERE h.attendance_status = 'HALF_DAY')::INT AS total_half_day,
      COUNT(*) FILTER (WHERE h.attendance_status = 'LEAVE')::INT AS total_leave,
      COUNT(*) FILTER (WHERE h.attendance_status = 'ABSENT')::INT AS total_absent,
      COUNT(*) FILTER (WHERE h.attendance_status = 'NOT_MARKED')::INT AS total_not_marked,
      COALESCE(SUM(EXTRACT(EPOCH FROM (h.check_out_time - h.check_in_time))), 0)::BIGINT AS total_working_seconds
    FROM history_rows h
  `, [...params]);

  let statusWhere = '';
  const normalizedStatus = (status || '').trim().toUpperCase();
  if (normalizedStatus && normalizedStatus !== 'ALL') {
    if (normalizedStatus === 'FULL_TIME' || normalizedStatus === 'PART_TIME') {
      statusWhere = `WHERE h.attendance_type = ${addParam(normalizedStatus)}`;
    } else if (normalizedStatus === 'PRESENT') {
      statusWhere = `WHERE h.attendance_status IN ('PRESENT', 'PART_TIME', 'FULL_TIME')`;
    } else {
      statusWhere = `WHERE h.attendance_status = ${addParam(normalizedStatus)}`;
    }
  }

  const countTask = query(`${cte} SELECT COUNT(*)::INT AS total FROM history_rows h ${statusWhere}`, [...params]);
  const limitParam = addParam(limitNum);
  const offsetParam = addParam((pageNum - 1) * limitNum);
  const listTask = query(`
    ${cte},
    page_rows AS (
      SELECT h.* FROM history_rows h
      ${statusWhere}
      ORDER BY h.attendance_date DESC, h.check_in_time DESC NULLS LAST, h.full_name ASC, h.employee_id ASC
      LIMIT ${limitParam} OFFSET ${offsetParam}
    )
    SELECT
      r.*,
      t.total_tasks, t.completed_tasks, t.extra_tasks_count, t.carry_forward_tasks_count
    FROM page_rows r
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*)::INT AS total_tasks,
        COUNT(*) FILTER (WHERE et.status = 'completed')::INT AS completed_tasks,
        COUNT(*) FILTER (WHERE et.task_type = 'EXTRA')::INT AS extra_tasks_count,
        COUNT(*) FILTER (WHERE et.carried_from_date IS NOT NULL OR et.carry_count > 0 OR et.task_type = 'CARRY_OVER')::INT AS carry_forward_tasks_count
      FROM employee_tasks et
      WHERE et.employee_id = r.employee_id AND et.task_date = r.attendance_date::date
    ) t ON TRUE
    ORDER BY r.attendance_date DESC, r.check_in_time DESC NULLS LAST, r.full_name ASC, r.employee_id ASC
  `, params);

  const [{ rows: [summaryRow] }, { rows: [countRow] }, { rows: records }] = await Promise.all([summaryTask, countTask, listTask]);
  const totals = summaryRow || {};
  const totalFiltered = countRow?.total || 0;
  const totalSeconds = Number(totals.total_working_seconds || 0);

  return {
    startDate: validStartDate,
    endDate: validEndDate,
    missingDates: { applied, maxDays, rangeDays, includesNonWorkingDays: includeNonWorking },
    summary: {
      totalRecords: totals.total_records || 0,
      totalPresent: totals.total_present || 0,
      totalLate: totals.total_late || 0,
      totalHalfDay: totals.total_half_day || 0,
      totalLeave: totals.total_leave || 0,
      totalAbsent: totals.total_absent || 0,
      totalNotMarked: totals.total_not_marked || 0,
      totalWorkingHoursFormatted: `${Math.floor(totalSeconds / 3600)}h ${Math.floor((totalSeconds % 3600) / 60)}m`,
    },
    pagination: {
      totalRecords: totalFiltered,
      currentPage: pageNum,
      totalPages: Math.ceil(totalFiltered / limitNum) || 1,
      limit: limitNum,
    },
    records,
  };
};

/**
 * 2. Get Admin Attendance History with Pagination & Filters
 */
const getAdminAttendanceHistory = async ({
  startDate,
  endDate,
  search,
  status,
  department,
  employeeId,
  page = 1,
  limit = 20,
  includeMissing = false,
}) => {
  const kolkataToday = await getKolkataTodayDate();

  const validEndDate = isValidDateFormat(endDate) ? endDate.trim() : kolkataToday;
  let validStartDate = isValidDateFormat(startDate) ? startDate.trim() : null;

  if (!validStartDate) {
    // Default to 30 days prior to validEndDate
    const endD = new Date(validEndDate);
    endD.setDate(endD.getDate() - 30);
    validStartDate = endD.toISOString().split('T')[0];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const offset = (pageNum - 1) * limitNum;

  if (includeMissing) {
    return getHistoryWithMissingDates({
      validStartDate, validEndDate, kolkataToday, search, status, department, employeeId, pageNum, limitNum
    });
  }

  const params = [validStartDate, validEndDate];
  let paramIdx = 3;

  let baseWhere = `
    WHERE att.attendance_date >= $1 AND att.attendance_date <= $2
      AND e.employee_status = 'ACTIVE'
      AND NOT ${awaitingFreshCheckInSql()}
  `;

  if (search && search.trim()) {
    const searchPattern = `%${search.trim()}%`;
    baseWhere += ` AND (e.full_name ILIKE $${paramIdx} OR e.employee_id ILIKE $${paramIdx} OR e.email_id ILIKE $${paramIdx} OR e.mobile_number ILIKE $${paramIdx})`;
    params.push(searchPattern);
    paramIdx++;
  }

  if (department && department.trim() && department.toUpperCase() !== 'ALL') {
    baseWhere += ` AND e.department = $${paramIdx}`;
    params.push(department.trim());
    paramIdx++;
  }

  if (employeeId && employeeId.trim()) {
    const isEmpUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId.trim());
    if (isEmpUuid) {
      baseWhere += ` AND (att.employee_id = $${paramIdx} OR e.employee_id = $${paramIdx} OR e.user_id = $${paramIdx})`;
    } else {
      baseWhere += ` AND (e.employee_id = $${paramIdx} OR e.mobile_number = $${paramIdx})`;
    }
    params.push(employeeId.trim());
    paramIdx++;
  }

  // The summary cards ignore the status filter so clicking one does not zero the others
  const summaryWhere = baseWhere;
  const summaryParams = [...params];

  if (status && status.trim() && status.toUpperCase() !== 'ALL') {
    const normalizedStatus = status.trim().toUpperCase();
    if (normalizedStatus === 'FULL_TIME' || normalizedStatus === 'PART_TIME') {
      baseWhere += ` AND att.attendance_type = $${paramIdx}`;
      params.push(normalizedStatus);
      paramIdx++;
    } else if (normalizedStatus === 'PRESENT') {
      baseWhere += ` AND att.status IN ('PRESENT', 'PART_TIME', 'FULL_TIME')`;
    } else {
      baseWhere += ` AND att.status = $${paramIdx}`;
      params.push(normalizedStatus);
      paramIdx++;
    }
  }

  // Count query
  const countQuery = `
    SELECT COUNT(att.id)::INT AS total
    FROM employee_attendance att
    JOIN employees e ON e.id = att.employee_id
    LEFT JOIN users u ON u.id = e.user_id
    ${baseWhere}
  `;
  const { rows: [countRow] } = await query(countQuery, params);
  const totalFiltered = countRow ? countRow.total : 0;

  // History list query
  const listParams = [...params, limitNum, offset];
  const listQuery = `
    SELECT
      att.id AS attendance_id,
      att.employee_id,
      e.employee_id AS employee_code,
      e.full_name,
      e.email_id,
      e.mobile_number,
      e.department,
      e.designation,
      e.work_location,
      att.attendance_date::TEXT AS attendance_date,
      att.check_in_time,
      att.check_out_time,
      att.status AS attendance_status,
      att.verification_status,
      att.verification_reference,
      att.source,
      att.matched_environment_code,
      att.liveness_status,
      att.face_status,
      att.environment_status,
      att.created_at,
      att.updated_at,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = att.employee_id AND et.task_date = att.attendance_date), 0) AS total_tasks,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = att.employee_id AND et.task_date = att.attendance_date AND et.status = 'completed'), 0) AS completed_tasks,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = att.employee_id AND et.task_date = att.attendance_date AND et.task_type = 'EXTRA'), 0) AS extra_tasks_count,
      COALESCE((SELECT COUNT(*)::INT FROM employee_tasks et WHERE et.employee_id = att.employee_id AND et.task_date = att.attendance_date AND (et.carried_from_date IS NOT NULL OR et.carry_count > 0 OR et.task_type = 'CARRY_OVER')), 0) AS carry_forward_tasks_count
    FROM employee_attendance att
    JOIN employees e ON e.id = att.employee_id
    LEFT JOIN users u ON u.id = e.user_id
    ${baseWhere}
    ORDER BY att.attendance_date DESC, att.check_in_time DESC NULLS LAST
    LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
  `;

  const { rows: records } = await query(listQuery, listParams);

  // Aggregated summary for history date range
  const summaryQuery = `
    SELECT
      COUNT(att.id)::INT AS total_records,
      COUNT(att.id) FILTER (WHERE att.status IN ('PRESENT', 'PART_TIME', 'FULL_TIME'))::INT AS total_present,
      COUNT(att.id) FILTER (WHERE att.status = 'LATE')::INT AS total_late,
      COUNT(att.id) FILTER (WHERE att.status = 'HALF_DAY')::INT AS total_half_day,
      COUNT(att.id) FILTER (WHERE att.status = 'LEAVE')::INT AS total_leave,
      COUNT(att.id) FILTER (WHERE att.status = 'ABSENT')::INT AS total_absent,
      COALESCE(SUM(EXTRACT(EPOCH FROM (att.check_out_time - att.check_in_time))), 0)::BIGINT AS total_working_seconds
    FROM employee_attendance att
    JOIN employees e ON e.id = att.employee_id
    LEFT JOIN users u ON u.id = e.user_id
    ${summaryWhere}
  `;
  const { rows: [rangeSummaryRow] } = await query(summaryQuery, summaryParams);

  const rangeSummary = rangeSummaryRow || {};
  const totalSeconds = Number(rangeSummary.total_working_seconds || 0);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  return {
    startDate: validStartDate,
    endDate: validEndDate,
    summary: {
      totalRecords: rangeSummary.total_records || 0,
      totalPresent: rangeSummary.total_present || 0,
      totalLate: rangeSummary.total_late || 0,
      totalHalfDay: rangeSummary.total_half_day || 0,
      totalLeave: rangeSummary.total_leave || 0,
      totalAbsent: rangeSummary.total_absent || 0,
      totalWorkingHoursFormatted: `${hours}h ${minutes}m`,
    },
    pagination: {
      totalRecords: totalFiltered,
      currentPage: pageNum,
      totalPages: Math.ceil(totalFiltered / limitNum) || 1,
      limit: limitNum,
    },
    records,
  };
};

/**
 * 3. Get Single Employee Attendance Details, Daily Work Report & Monthly Breakdown
 */
const getEmployeeAttendanceDetails = async (employeeId, month, year, date) => {
  const kolkataToday = await getKolkataTodayDate();

  const targetDate = isValidDateFormat(date) ? date.trim() : kolkataToday;
  const dateParts = targetDate.split('-');

  const targetMonth = month ? parseInt(month, 10) : parseInt(dateParts[1], 10);
  const targetYear = year ? parseInt(year, 10) : parseInt(dateParts[0], 10);

  const cleanEmpId = String(employeeId || '').trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanEmpId);

  // Fetch employee details
  let empQuery;
  let empParams;
  if (isUuid) {
    empQuery = `
      SELECT id, employee_id, full_name, email_id, mobile_number, designation, department, work_location, joining_date::TEXT AS joining_date, employee_status
      FROM employees 
      WHERE (id = $1 OR user_id = $1 OR candidate_id = $1) AND employee_status != 'TERMINATED'
      ORDER BY CASE WHEN employee_status = 'ACTIVE' THEN 0 ELSE 1 END, created_at ASC NULLS LAST
      LIMIT 1
    `;
    empParams = [cleanEmpId];
  } else {
    empQuery = `
      SELECT id, employee_id, full_name, email_id, mobile_number, designation, department, work_location, joining_date::TEXT AS joining_date, employee_status
      FROM employees 
      WHERE (employee_id = $1 OR mobile_number = $1) AND employee_status != 'TERMINATED'
      ORDER BY CASE WHEN employee_status = 'ACTIVE' THEN 0 ELSE 1 END, created_at ASC NULLS LAST
      LIMIT 1
    `;
    empParams = [cleanEmpId];
  }

  const { rows: [emp] } = await query(empQuery, empParams);

  if (!emp) {
    const error = new Error('Employee not found or terminated');
    error.statusCode = 404;
    throw error;
  }

  // 1. Fetch Specific Daily Attendance Record for targetDate
  const { rows: [dailyAtt] } = await query(
    `SELECT
       id AS attendance_id,
       attendance_date::TEXT AS attendance_date,
       check_in_time,
       check_out_time,
       status AS attendance_status,
       attendance_type,
       is_re_attendance,
       verification_status,
       verification_reference,
       source,
       matched_environment_code,
       liveness_status,
       face_status,
       environment_status,
       commitments_submitted_at,
       created_at,
       updated_at
     FROM employee_attendance
     WHERE employee_id = $1 AND attendance_date = $2
     LIMIT 1`,
    [emp.id, targetDate]
  );

  // 2. Fetch Tasks for targetDate
  const { rows: dailyTasks } = await query(
    `SELECT id, title, task_type, status, task_date::TEXT AS task_date, carried_from_date::TEXT AS carried_from_date, carry_count, submitted_at, created_at
     FROM employee_tasks
     WHERE employee_id = $1 AND task_date = $2
     ORDER BY created_at ASC`,
    [emp.id, targetDate]
  );

  // Categorize tasks into Morning Commitments, Extra Tasks, and Carry-Forward Tasks
  const morningCommitments = [];
  const extraTasks = [];
  const carryForwardTasks = [];

  (dailyTasks || []).forEach(t => {
    const isCarry = Boolean(t.carried_from_date || (t.carry_count && Number(t.carry_count) > 0) || (t.task_type && String(t.task_type).toUpperCase() === 'CARRY_OVER'));
    const isExtra = Boolean(t.task_type && String(t.task_type).toUpperCase() === 'EXTRA');
    const taskStatus = (t.status && String(t.status).toLowerCase() === 'completed') ? 'COMPLETED' : 'PENDING';
    const taskType = isExtra ? 'EXTRA' : (isCarry ? 'CARRY_OVER' : 'STANDARD');
    const category = isExtra ? 'EXTRA' : (isCarry ? 'CARRY_FORWARD' : 'MORNING_COMMITMENT');

    const formattedTask = {
      id: t.id,
      title: t.title,
      task_type: taskType,
      category,
      status: taskStatus,
      carried_from_date: t.carried_from_date || null,
      carry_count: Number(t.carry_count) || 0,
      submitted_at: t.submitted_at,
      created_at: t.created_at,
    };

    if (isExtra) {
      extraTasks.push(formattedTask);
    } else if (isCarry) {
      carryForwardTasks.push(formattedTask);
    } else {
      morningCommitments.push(formattedTask);
    }
  });

  const totalTasksCount = dailyTasks ? dailyTasks.length : 0;
  const completedTasksCount = (dailyTasks || []).filter(t => t.status && String(t.status).toLowerCase() === 'completed').length;
  const pendingTasksCount = Math.max(0, totalTasksCount - completedTasksCount);
  const completionPercentage = totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;

  // Working duration
  let workingDurationFormatted = '-';
  let durationMinutes = null;
  if (dailyAtt?.check_in_time) {
    const cin = new Date(dailyAtt.check_in_time);
    const cout = dailyAtt.check_out_time ? new Date(dailyAtt.check_out_time) : null;
    if (cout && cout >= cin) {
      const diffMins = Math.round((cout - cin) / 60000);
      durationMinutes = diffMins;
      const hrs = Math.floor(diffMins / 60);
      const mins = diffMins % 60;
      workingDurationFormatted = `${hrs}h ${mins < 10 ? '0' : ''}${mins}m`;
    } else if (!cout) {
      workingDurationFormatted = 'In Progress';
    }
  }

  // End-of-Day submission status
  let endOfDaySubmissionStatus = 'NOT_MARKED';
  if (dailyAtt) {
    if (dailyAtt.check_out_time) {
      endOfDaySubmissionStatus = 'COMPLETED';
    } else if (dailyAtt.check_in_time) {
      endOfDaySubmissionStatus = 'PENDING'; // Active session / incomplete checkout
    }
  }

  // Face & location verification status
  const faceVerificationStatus = dailyAtt?.face_status 
    || (dailyAtt?.verification_status === 'VERIFIED' ? 'PASSED' : (dailyAtt?.verification_status || '-'));

  const locationVerificationStatus = dailyAtt?.environment_status
    || (dailyAtt?.matched_environment_code ? `MATCHED (${dailyAtt.matched_environment_code})` : (dailyAtt?.verification_status === 'VERIFIED' ? 'PASSED' : '-'));

  const dailyReport = {
    date: targetDate,
    attendance_date: targetDate,
    employee_id: emp.id,
    employee_code: emp.employee_id,
    employee_name: emp.full_name,
    department: emp.department,
    designation: emp.designation,
    work_location: emp.work_location,
    check_in_time: dailyAtt?.check_in_time || null,
    check_out_time: dailyAtt?.check_out_time || null,
    total_working_duration: workingDurationFormatted,
    duration_minutes: durationMinutes,
    attendance_status: dailyAtt?.attendance_status || (dailyAtt ? 'PRESENT' : 'NOT_MARKED'),
    attendance_type: dailyAtt?.attendance_type || 'FULL_TIME',
    is_re_attendance: Boolean(dailyAtt?.is_re_attendance),
    total_tasks: totalTasksCount,
    completed_tasks: completedTasksCount,
    pending_tasks: pendingTasksCount,
    extra_tasks: extraTasks.length,
    carry_forward_tasks: carryForwardTasks.length,
    task_completion_percentage: completionPercentage,
    end_of_day_submission_status: endOfDaySubmissionStatus,
    face_verification_status: faceVerificationStatus,
    location_verification_status: locationVerificationStatus,
    office_environment: dailyAtt?.matched_environment_code || '-',
    source: dailyAtt?.source || 'WEB',
    verification_reference: dailyAtt?.verification_reference || null,
    tasks: {
      morning_commitments: morningCommitments,
      extra_tasks: extraTasks,
      carry_forward_tasks: carryForwardTasks,
      all_tasks: [...morningCommitments, ...extraTasks, ...carryForwardTasks]
    }
  };

  // 3. Monthly records
  const { rows: monthlyRecords } = await query(
    `SELECT
       id AS attendance_id,
       attendance_date::TEXT AS attendance_date,
       check_in_time,
       check_out_time,
       status AS attendance_status,
       attendance_type,
       is_re_attendance,
       verification_status,
       verification_reference,
       source,
       matched_environment_code,
       liveness_status,
       face_status,
       environment_status,
       created_at
     FROM employee_attendance
     WHERE employee_id = $1
       AND EXTRACT(MONTH FROM attendance_date) = $2
       AND EXTRACT(YEAR FROM attendance_date) = $3
     ORDER BY attendance_date DESC`,
    [emp.id, targetMonth, targetYear]
  );

  // 4. Monthly summary
  const { rows: [monthlySummaryRow] } = await query(
    `SELECT
       COUNT(*)::INT AS total_marked,
       COUNT(*) FILTER (WHERE status = 'PRESENT' OR status = 'PART_TIME' OR status = 'FULL_TIME')::INT AS total_present,
       COUNT(*) FILTER (WHERE status = 'LATE')::INT AS total_late,
       COUNT(*) FILTER (WHERE status = 'HALF_DAY')::INT AS total_half_day,
       COUNT(*) FILTER (WHERE status = 'LEAVE')::INT AS total_leave,
       COUNT(*) FILTER (WHERE status = 'ABSENT')::INT AS total_absent,
       COALESCE(SUM(EXTRACT(EPOCH FROM (check_out_time - check_in_time))), 0)::BIGINT AS total_working_seconds
     FROM employee_attendance
     WHERE employee_id = $1
       AND EXTRACT(MONTH FROM attendance_date) = $2
       AND EXTRACT(YEAR FROM attendance_date) = $3`,
    [emp.id, targetMonth, targetYear]
  );

  const summary = monthlySummaryRow || {};
  const totalSeconds = Number(summary.total_working_seconds || 0);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  // 5. Monthly tasks
  const { rows: taskRecords } = await query(
    `SELECT id, title, task_type, status, task_date::TEXT AS task_date, carried_from_date::TEXT AS carried_from_date, carry_count, submitted_at, created_at
     FROM employee_tasks
     WHERE employee_id = $1
       AND EXTRACT(MONTH FROM task_date) = $2
       AND EXTRACT(YEAR FROM task_date) = $3
     ORDER BY task_date DESC, created_at ASC`,
    [emp.id, targetMonth, targetYear]
  );

  return {
    employee: emp,
    date: targetDate,
    selected_date: targetDate,
    daily_report: dailyReport,
    month: targetMonth,
    year: targetYear,
    summary: {
      totalMarkedDays: summary.total_marked || 0,
      totalPresent: summary.total_present || 0,
      totalLate: summary.total_late || 0,
      totalHalfDay: summary.total_half_day || 0,
      totalLeave: summary.total_leave || 0,
      totalAbsent: summary.total_absent || 0,
      totalWorkingHoursFormatted: `${hours}h ${minutes}m`,
    },
    records: monthlyRecords,
    tasks: taskRecords,
  };
};

/**
 * 4. Super Admin: Grant Re-Attendance for an employee on a specified date
 * Modes:
 * - 'RESET_CHECKOUT': Reopens the work day by clearing check_out_time (best for mistaken checkout past 10m).
 * - 'FULL_RESET': Clears check_in, check_out, verification and commitments so employee can check in fresh.
 *   Stored as ABSENT (the status constraint has no NOT_MARKED); shown as Not Marked while the date is today.
 */
const grantReAttendance = async ({ employeeId, date, mode = 'RESET_CHECKOUT', reason = '', adminUser }) => {
  if (!employeeId) {
    const error = new Error('employeeId is required to grant re-attendance');
    error.statusCode = 400;
    throw error;
  }

  const targetDate = isValidDateFormat(date) ? date.trim() : await getKolkataTodayDate();

  const { rows: [emp] } = await query(
    `SELECT id, full_name, employee_id FROM employees WHERE id = $1 LIMIT 1`,
    [employeeId]
  );

  if (!emp) {
    const error = new Error('Employee not found');
    error.statusCode = 404;
    throw error;
  }

  const { rows: [attendance] } = await query(
    `SELECT * FROM employee_attendance WHERE employee_id = $1 AND attendance_date = $2 LIMIT 1`,
    [employeeId, targetDate]
  );

  if (!attendance) {
    const error = new Error(`No attendance record found for ${emp.full_name} on ${targetDate}`);
    error.statusCode = 404;
    throw error;
  }

  if (mode === 'FULL_RESET') {
    // Full Reset: Clear check-in, check-out, commitments so employee starts fresh.
    // Check-in reuses this row because it has no check_in_time, and sets the real status.
    await query(
      `UPDATE employee_attendance 
       SET check_in_time = NULL,
           check_in = NULL,
           check_out_time = NULL,
           check_out = NULL,
           commitments_submitted_at = NULL,
           status = 'ABSENT',
           verification_status = 'MANUAL',
           verification_session_id = NULL,
           verification_reference = NULL,
           liveness_status = NULL,
           face_status = NULL,
           environment_status = NULL,
           matched_environment_code = NULL,
           is_re_attendance = TRUE,
           re_attendance_granted_at = NOW(),
           re_attendance_granted_by = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [adminUser?.id || null, attendance.id]
    );

    // Reopen draft tasks so they can be modified/resubmitted
    await query(
      `UPDATE employee_tasks 
       SET submitted_at = NULL 
       WHERE employee_id = $1 AND task_date = $2`,
      [employeeId, targetDate]
    );
  } else {
    // Default: RESET_CHECKOUT (reopen work day for mistaken check-out)
    await query(
      `UPDATE employee_attendance 
       SET check_out_time = NULL,
           check_out = NULL,
           is_re_attendance = TRUE,
           re_attendance_granted_at = NOW(),
           re_attendance_granted_by = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [adminUser?.id || null, attendance.id]
    );
  }

  // Keep what was cleared, so a reset can be traced or corrected by hand
  const { logAction } = require('../admin/audit.service');
  await logAction(adminUser, 'ATTENDANCE_RE_ATTENDANCE', employeeId, {
    date: targetDate,
    mode,
    reason: reason || null,
    previous_status: attendance.status,
    previous_check_in_time: attendance.check_in_time,
    previous_check_out_time: attendance.check_out_time,
    previous_verification_reference: attendance.verification_reference
  });

  const isToday = targetDate === await getKolkataTodayDate();

  logger.info(`[RE-ATTENDANCE] Super Admin ${adminUser?.id || 'ADMIN'} granted ${mode} re-attendance for ${emp.full_name} (${emp.employee_id}) on ${targetDate}`);

  return {
    success: true,
    message: mode === 'FULL_RESET'
      ? (isToday
        ? `Full re-attendance granted for ${emp.full_name}. Fresh check-in unlocked.`
        : `Attendance cleared for ${emp.full_name} on ${targetDate}. The date now counts as Absent: use Manual / Exemption to mark it.`)
      : `Check-out cleared for ${emp.full_name}. Work day reopened.`,
    mode,
    employeeId,
    employeeName: emp.full_name,
    date: targetDate
  };
};

/**
 * 5. Super Admin / Admin: Mark Attendance Manually for an employee record
 */
const markManualAttendance = async ({
  employeeId,
  date,
  status = 'PRESENT',
  attendanceType = 'FULL_TIME',
  checkInTime,
  checkOutTime,
  remarks,
  adminUser
}) => {
  if (!employeeId) {
    const error = new Error('employeeId is required to mark manual attendance');
    error.statusCode = 400;
    throw error;
  }

  const targetDate = isValidDateFormat(date) ? date.trim() : await getKolkataTodayDate();

  const { rows: [emp] } = await query(
    `SELECT id, full_name, employee_id AS employee_code FROM employees WHERE (id::text = $1 OR employee_id = $1) AND employee_status != 'TERMINATED' LIMIT 1`,
    [employeeId]
  );

  if (!emp) {
    const error = new Error('Target employee record not found or terminated');
    error.statusCode = 404;
    throw error;
  }

  const normalizedStatus = (status || 'PRESENT').toUpperCase();
  const normalizedType = (attendanceType || 'FULL_TIME').toUpperCase();

  // Compute check_in and check_out timestamps
  let inTimeSql = `NOW()`;
  let outTimeSql = `NULL`;
  const queryParams = [emp.id, targetDate, normalizedStatus, normalizedType];
  let pIdx = 5;

  if (checkInTime && String(checkInTime).trim()) {
    const cleanIn = String(checkInTime).trim();
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(cleanIn)) {
      inTimeSql = `($${pIdx}::text)::TIMESTAMPTZ`;
      queryParams.push(`${targetDate} ${cleanIn}:00+05:30`);
      pIdx++;
    } else {
      inTimeSql = `$${pIdx}::TIMESTAMPTZ`;
      queryParams.push(cleanIn);
      pIdx++;
    }
  }

  if (checkOutTime && String(checkOutTime).trim()) {
    const cleanOut = String(checkOutTime).trim();
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(cleanOut)) {
      outTimeSql = `($${pIdx}::text)::TIMESTAMPTZ`;
      queryParams.push(`${targetDate} ${cleanOut}:00+05:30`);
      pIdx++;
    } else {
      outTimeSql = `$${pIdx}::TIMESTAMPTZ`;
      queryParams.push(cleanOut);
      pIdx++;
    }
  }

  const noteText = remarks ? String(remarks).trim() : 'Manual attendance marked by Super Admin';

  const upsertQuery = `
    INSERT INTO employee_attendance (
      employee_id,
      attendance_date,
      check_in_time,
      check_in,
      check_out_time,
      check_out,
      status,
      attendance_type,
      verification_status,
      verification_reference,
      source,
      liveness_status,
      face_status,
      environment_status,
      matched_environment_code,
      created_at,
      updated_at
    )
    VALUES (
      $1,
      $2,
      ${inTimeSql},
      ${inTimeSql},
      ${outTimeSql},
      ${outTimeSql},
      $3,
      $4,
      'VERIFIED',
      'MANUAL-SUPERADMIN',
      'SUPER_ADMIN_MANUAL',
      'PASSED',
      'PASSED',
      'PASSED',
      'MANUAL_OVERRIDE',
      NOW(),
      NOW()
    )
    ON CONFLICT (employee_id, attendance_date) DO UPDATE SET
      check_in_time = COALESCE(${inTimeSql}, employee_attendance.check_in_time, NOW()),
      check_in = COALESCE(${inTimeSql}, employee_attendance.check_in, NOW()),
      check_out_time = CASE WHEN ${outTimeSql} IS NOT NULL THEN ${outTimeSql} ELSE employee_attendance.check_out_time END,
      check_out = CASE WHEN ${outTimeSql} IS NOT NULL THEN ${outTimeSql} ELSE employee_attendance.check_out END,
      status = $3,
      attendance_type = $4,
      verification_status = 'VERIFIED',
      source = 'SUPER_ADMIN_MANUAL',
      updated_at = NOW()
    RETURNING *;
  `;

  const { rows: [record] } = await query(upsertQuery, queryParams);

  const { logAction } = require('../admin/audit.service');
  await logAction(adminUser, 'ATTENDANCE_MANUAL_MARK', emp.id, {
    date: targetDate,
    status: normalizedStatus,
    attendance_type: normalizedType,
    check_in_time: checkInTime || 'NOW',
    check_out_time: checkOutTime || null,
    remarks: noteText,
    marked_by_admin: adminUser?.id || null
  });

  logger.info(`[MANUAL ATTENDANCE] Admin ${adminUser?.id || 'ADMIN'} manually marked attendance for ${emp.full_name} (${emp.employee_code}) on ${targetDate} as ${normalizedStatus}`);

  return {
    success: true,
    message: `Manual attendance marked successfully for ${emp.full_name} (${normalizedStatus})`,
    data: record
  };
};

module.exports = {
  getKolkataTodayDate,
  getTodayAdminAttendance,
  getAdminAttendanceHistory,
  getEmployeeAttendanceDetails,
  grantReAttendance,
  markManualAttendance,
};
