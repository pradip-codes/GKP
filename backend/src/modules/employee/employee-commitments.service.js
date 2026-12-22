const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');

let tablesVerified = false;

/**
 * Ensure employee_tasks table and attendance columns exist idempotently
 */
async function ensureTasksTableExists() {
  if (tablesVerified) return;
  try {
    await query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);

    await query(`
      ALTER TABLE employee_attendance 
      ADD COLUMN IF NOT EXISTS commitments_submitted_at TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS check_in TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS check_out TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS date DATE NULL,
      ADD COLUMN IF NOT EXISTS attendance_type VARCHAR(20) DEFAULT 'FULL_TIME',
      ADD COLUMN IF NOT EXISTS is_re_attendance BOOLEAN DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS re_attendance_granted_at TIMESTAMPTZ NULL,
      ADD COLUMN IF NOT EXISTS re_attendance_granted_by UUID NULL;
    `);

    try {
      await query(`ALTER TABLE employee_attendance DROP CONSTRAINT IF EXISTS employee_attendance_status_check;`);
      await query(`
        ALTER TABLE employee_attendance 
        ADD CONSTRAINT employee_attendance_status_check 
        CHECK (status IN ('PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'LEAVE', 'PART_TIME', 'FULL_TIME'));
      `);
    } catch (e) {}

    await query(`
      CREATE TABLE IF NOT EXISTS employee_tasks (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        task_date DATE NOT NULL,
        title VARCHAR(255) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
        completed_at TIMESTAMPTZ NULL,
        carried_from_date DATE NULL,
        carry_count INT NOT NULL DEFAULT 0,
        original_task_id UUID NULL,
        task_type VARCHAR(20) NOT NULL DEFAULT 'STANDARD' CHECK (task_type IN ('STANDARD', 'EXTRA')),
        submitted_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE employee_tasks 
      ADD COLUMN IF NOT EXISTS task_type VARCHAR(20) NOT NULL DEFAULT 'STANDARD';

      CREATE INDEX IF NOT EXISTS idx_employee_tasks_emp_date ON employee_tasks(employee_id, task_date);
      CREATE INDEX IF NOT EXISTS idx_employee_tasks_status ON employee_tasks(status);
      CREATE INDEX IF NOT EXISTS idx_employee_tasks_submitted ON employee_tasks(submitted_at);
      CREATE INDEX IF NOT EXISTS idx_employee_tasks_type ON employee_tasks(employee_id, task_date, task_type);
    `);

    // Structured daily task commitments (morning targets: bank/process/count)
    await query(`
      CREATE TABLE IF NOT EXISTS employee_task_commitments (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        task_date DATE NOT NULL,
        designation VARCHAR(100),
        bank_name VARCHAR(150),
        task_category VARCHAR(100) NOT NULL,
        task_description TEXT,
        committed_count NUMERIC(12,2) NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      -- Progress snapshots: cumulative completed count at each checkpoint
      CREATE TABLE IF NOT EXISTS employee_task_progress (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        commitment_id UUID NOT NULL REFERENCES employee_task_commitments(id) ON DELETE CASCADE,
        employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        task_date DATE NOT NULL,
        checkpoint VARCHAR(20) NOT NULL,
        completed_count NUMERIC(12,2) NOT NULL DEFAULT 0,
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (commitment_id, checkpoint)
      );

      CREATE INDEX IF NOT EXISTS idx_task_commitments_employee_date
      ON employee_task_commitments(employee_id, task_date);

      CREATE INDEX IF NOT EXISTS idx_task_progress_employee_date
      ON employee_task_progress(employee_id, task_date);
    `);

    // Department-wise commitment payloads (additive; must run AFTER the
    // CREATE TABLE statements above so fresh databases succeed too).
    // NOTE: the UNIQUE (commitment_id, checkpoint) constraint is required by
    // saveTaskProgress's ON CONFLICT upsert and must never be dropped.
    await query(`
      ALTER TABLE employee_task_commitments
        ADD COLUMN IF NOT EXISTS department VARCHAR(100),
        ADD COLUMN IF NOT EXISTS commitment_data JSONB NOT NULL DEFAULT '{}'::jsonb;

      ALTER TABLE employee_task_progress
        ADD COLUMN IF NOT EXISTS progress_data JSONB NOT NULL DEFAULT '{}'::jsonb;
    `);

    // One-time backfill: legacy attendance_tasks -> employee_tasks (idempotent)
    try {
      const { rows: [tbl] } = await query(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'attendance'
         ) AS exists`
      );
      const { rows: [tasksTbl] } = await query(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'public' AND table_name = 'attendance_tasks'
         ) AS exists`
      );
      if (tbl?.exists && tasksTbl?.exists) {
        await query(
          `INSERT INTO employee_tasks (employee_id, task_date, title, status, completed_at, task_type, created_at)
           SELECT e.id, att.attendance_date, at.task,
                  CASE WHEN LOWER(at.status) = 'completed' THEN 'completed' ELSE 'pending' END,
                  at.completed_at, 'STANDARD', at.created_at
           FROM attendance_tasks at
           JOIN attendance att ON att.id = at.attendance_id
           JOIN employees e ON (e.id = att.employee_id OR e.user_id = att.employee_id)
           WHERE att.attendance_date IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM employee_tasks et
               WHERE et.employee_id = e.id
                 AND et.task_date = att.attendance_date
                 AND LOWER(et.title) = LOWER(at.task)
             )`
        );
      }
    } catch (backfillErr) {
      logger.warn('[EMPLOYEE COMMITMENTS] Legacy attendance_tasks backfill skipped:', backfillErr.message);
    }

    tablesVerified = true;
  } catch (err) {
    logger.warn('[EMPLOYEE COMMITMENTS] Table auto-creation notice:', err.message);
  }
}

const { resolveEmployeeId } = require('../attendance/resolve-employee.helper');

const normalizeMobile10Local = (mobile) => {
  const digits = String(mobile || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
};

/**
 * Resolve ALL non-terminated employees rows linked to this user.
 * Re-onboarded candidates can end up with duplicate employee profiles
 * (candidate row + auto-provisioned staff row), and attendance may have been
 * marked against any of them. Day-status and attendance lookups must span
 * every linked id; writes stay on the canonical resolved id.
 */
async function resolveLinkedEmployeeIds(reqUser) {
  const canonicalId = await resolveEmployeeId(reqUser);
  const ids = [];
  const seen = new Set();
  const push = (id) => {
    if (id && !seen.has(id)) { seen.add(id); ids.push(id); }
  };
  push(canonicalId);

  try {
    const empCode = String(
      reqUser?.employeeId || reqUser?.employee_id || reqUser?.employee_code || reqUser?.emp_code || ''
    ).trim();
    const mobileRaw = String(reqUser?.mobile || reqUser?.mobile_number || reqUser?.phone || '').trim();
    const mobile10 = normalizeMobile10Local(mobileRaw);
    const email = String(reqUser?.email || reqUser?.email_id || '').toLowerCase().trim();

    const { rows } = await query(
      `SELECT id FROM employees
       WHERE employee_status != 'TERMINATED'
         AND (
           ($1::uuid IS NOT NULL AND user_id = $1::uuid)
           OR ($2 <> '' AND employee_id = $2)
           OR ($3 <> '' AND mobile_number = $3)
           OR ($4 <> '' AND LENGTH(REGEXP_REPLACE(COALESCE(mobile_number, ''), '[^0-9]', '', 'g')) >= 10
                AND RIGHT(REGEXP_REPLACE(COALESCE(mobile_number, ''), '[^0-9]', '', 'g'), 10) = $4)
           OR ($5 <> '' AND email_id IS NOT NULL AND LOWER(TRIM(email_id)) = $5)
         )`,
      [reqUser?.id || null, empCode, mobileRaw, mobile10, email]
    );
    (rows || []).forEach((r) => push(r.id));
  } catch (e) {
    logger.warn('[EMPLOYEE COMMITMENTS] Linked employee ids lookup failed:', e.message);
  }

  return { employeeIds: ids, canonicalId };
}

/**
 * Helper: Server date in Asia/Kolkata (YYYY-MM-DD)
 */
async function getKolkataDateString() {
  try {
    const { rows } = await query(`SELECT (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE::TEXT AS today_date`);
    if (rows && rows[0] && rows[0].today_date) {
      return rows[0].today_date;
    }
  } catch (e) {}
  const now = new Date();
  const kolkataTime = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now);
  return kolkataTime;
}

/**
 * Helper: Extract Asia/Kolkata clock parts (hour 0-23, minute 0-59, second 0-59, totalMinutes)
 */
function getKolkataClockParts(timestamp = new Date()) {
  const dateObj = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (isNaN(dateObj.getTime())) {
    return { hour: NaN, minute: NaN, second: NaN, totalMinutes: NaN };
  }
  const timeFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour12: false,
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric'
  });
  const parts = timeFormatter.formatToParts(dateObj);
  let hour = parseInt(parts.find(p => p.type === 'hour')?.value, 10);
  if (hour === 24) hour = 0;
  const minute = parseInt(parts.find(p => p.type === 'minute')?.value, 10);
  const second = parseInt(parts.find(p => p.type === 'second')?.value, 10);
  const totalMinutes = (!isNaN(hour) && !isNaN(minute)) ? (hour * 60 + minute) : NaN;
  return { hour, minute, second, totalMinutes };
}

/**
 * Helper: Check whether check-in occurred after 9:35 AM IST (excluding >= 7:00 PM evening part-time shift)
 */
function isLateCheckIn(checkInTimestamp) {
  if (!checkInTimestamp) return false;
  const { hour, totalMinutes } = getKolkataClockParts(checkInTimestamp);
  if (isNaN(totalMinutes) || isNaN(hour) || hour >= 19) return false;
  // Strictly after 09:35 AM (i.e. 09:36 AM onwards)
  return totalMinutes > (9 * 60 + 35);
}

/**
 * Helper: Check whether check-in or check-out occurred between 11:00 AM and 5:00 PM IST (inclusive) -> Half Day
 */
function isHalfDayWindow(timestamp) {
  if (!timestamp) return false;
  const { totalMinutes } = getKolkataClockParts(timestamp);
  if (isNaN(totalMinutes)) return false;
  return totalMinutes >= (11 * 60) && totalMinutes <= (17 * 60);
}

const isHalfDayCheckOut = isHalfDayWindow;

/**
 * Helper: Determine Part-Time vs Full-Time and Half-Day/Late/Present status based on Asia/Kolkata check-in time
 * Rules:
 *   - Check-in at or after 7:00 PM (19:00:00) IST -> PART_TIME
 *   - Check-in between 11:00 AM and 5:00 PM IST (inclusive) -> FULL_TIME, status = 'HALF_DAY'
 *   - Check-in after 9:35 AM IST (09:36 - 10:59, or 17:01 - 18:59) -> FULL_TIME, status = 'LATE'
 *   - Check-in up to 9:35 AM IST -> FULL_TIME, status = 'PRESENT'
 */
function evaluateAttendanceType(checkInTimestamp = new Date()) {
  const { hour, minute, totalMinutes } = getKolkataClockParts(checkInTimestamp);
  const isPartTime = !isNaN(hour) && hour >= 19;
  const isHalfDay = !isPartTime && isHalfDayWindow(checkInTimestamp);
  const isLate = !isPartTime && !isHalfDay && !isNaN(totalMinutes) && totalMinutes > (9 * 60 + 35);
  return {
    attendanceType: isPartTime ? 'PART_TIME' : 'FULL_TIME',
    status: isPartTime ? 'PART_TIME' : (isHalfDay ? 'HALF_DAY' : (isLate ? 'LATE' : 'PRESENT')),
    hour,
    minute,
    isPartTime,
    isHalfDay,
    isLate
  };
}

/**
 * Helper: Determine final attendance status on check-out based on Asia/Kolkata time
 * Rule: Check-in or Check-out between 11:00 AM and 5:00 PM IST -> HALF_DAY (unless LEAVE / ABSENT / PART_TIME)
 */
function evaluateCheckOutStatus(checkOutTimestamp = new Date(), currentStatus = 'PRESENT') {
  const normalized = String(currentStatus || 'PRESENT').toUpperCase();
  if (normalized === 'LEAVE' || normalized === 'ABSENT' || normalized === 'PART_TIME') {
    return normalized;
  }
  if (normalized === 'HALF_DAY' || isHalfDayWindow(checkOutTimestamp)) {
    return 'HALF_DAY';
  }
  return normalized;
}

/**
 * Helper: format duration in human-readable form (e.g. "2h 30m")
 */
function formatWorkingHours(seconds) {
  if (seconds === null || seconds === undefined || isNaN(seconds)) return '0h 0m';
  const sec = Math.max(0, Math.round(Number(seconds)));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  return `${hours}h ${mins}m`;
}

/**
 * Idempotent Carry-Over Logic
 * On first day-status call of a new day:
 * Find previous tasks where status = 'pending' and submitted_at is not null,
 * and no copy exists for today. Create copies for today with carried_from_date = original date and carry_count + 1.
 */
async function carryOverPendingTasks(employeeId, todayDate) {
  await ensureTasksTableExists();

  const client = await getClient();
  try {
    await client.query('BEGIN');

    // Query pending previous submitted tasks that have NOT been completed or superseded on any later day.
    // Checking newer.task_date > t.task_date AND newer.task_date <= $2 prevents an old ancestor row (still 'pending')
    // from being carried forward again once its carried-over copy was ticked 'completed' on an intermediate day.
    const { rows: pendingTasks } = await client.query(
      `SELECT t.* 
       FROM employee_tasks t
       WHERE t.employee_id = $1 
         AND t.task_date < $2 
         AND t.status = 'pending' 
         AND t.submitted_at IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM employee_tasks newer 
           WHERE newer.employee_id = t.employee_id 
             AND newer.task_date > t.task_date
             AND newer.task_date <= $2
             AND (
               newer.id = COALESCE(t.original_task_id, t.id)
               OR newer.original_task_id = COALESCE(t.original_task_id, t.id)
               OR LOWER(TRIM(newer.title)) = LOWER(TRIM(t.title))
             )
         )
       ORDER BY t.task_date ASC, t.created_at ASC`,
      [employeeId, todayDate]
    );

    for (const task of pendingTasks) {
      const origDate = task.carried_from_date || task.task_date;
      const newCarryCount = (parseInt(task.carry_count, 10) || 0) + 1;
      const origTaskId = task.original_task_id || task.id;

      await client.query(
        `INSERT INTO employee_tasks 
         (employee_id, task_date, title, status, carried_from_date, carry_count, original_task_id, submitted_at, created_at)
         VALUES ($1, $2, $3, 'pending', $4, $5, $6, NOW(), NOW())`,
        [employeeId, todayDate, task.title, origDate, newCarryCount, origTaskId]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('[EMPLOYEE COMMITMENTS] Error carrying over pending tasks:', err.message);
  } finally {
    client.release();
  }
}

/**
 * GET Day Status
 * Returns state: "NOT_CHECKED_IN" | "NEEDS_COMMITMENTS" | "UNLOCKED" | "CHECKED_OUT"
 */
async function getDayStatus({ reqUser }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId } = await resolveLinkedEmployeeIds(reqUser);
  const employeeId = canonicalId || employeeIds[0] || null;
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Authenticated user is not linked to an active employee profile');
    error.statusCode = 400;
    throw error;
  }

  const todayDate = await getKolkataDateString();

  // 1. Run idempotent carry-over (writes stay on the canonical employee id)
  await carryOverPendingTasks(employeeId, todayDate);

  // 2. Fetch today's attendance record across ALL linked employee profiles
  //    (duplicate employee rows must not hide an existing check-in). Prefer
  //    the canonical profile's row, then any row that actually has check-in.
  const { rows: [attendance] } = await query(
    `SELECT id, check_in_time, check_out_time, commitments_submitted_at, status, attendance_type
     FROM employee_attendance
     WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2
     ORDER BY (employee_id = $3::uuid) DESC, (check_in_time IS NOT NULL) DESC, created_at DESC
     LIMIT 1`,
    [employeeIds, todayDate, employeeId]
  );

  // 3. Fetch today's tasks across all linked employee profiles
  const { rows: allTasks } = await query(
    `SELECT id, employee_id, task_date, title, status, completed_at, carried_from_date, carry_count, original_task_id, task_type, submitted_at, created_at
     FROM employee_tasks
     WHERE employee_id = ANY($1::uuid[]) AND task_date = $2
     ORDER BY (carried_from_date IS NOT NULL) DESC, created_at ASC`,
    [employeeIds, todayDate]
  );

  const carryOverTasks = allTasks.filter(t => (t.carried_from_date !== null || t.carry_count > 0) && t.task_type !== 'EXTRA');
  const todayTasks = allTasks.filter(t => t.carried_from_date === null && (!t.carry_count || t.carry_count === 0) && t.task_type !== 'EXTRA');
  const extraTasks = allTasks.filter(t => t.task_type === 'EXTRA');

  // Determine state
  const hasCheckIn = !!(attendance && attendance.check_in_time);
  const hasCheckOut = !!(attendance && attendance.check_out_time);
  
  // Commitments are submitted if commitments_submitted_at is set OR today's tasks are locked/submitted
  const hasSubmittedCommitments = !!(
    attendance && attendance.commitments_submitted_at
  ) || (
    todayTasks.length > 0 && todayTasks.every(t => t.submitted_at !== null)
  );

  let state = 'NOT_CHECKED_IN';
  if (!hasCheckIn) {
    state = 'NOT_CHECKED_IN';
  } else if (hasCheckOut) {
    state = 'CHECKED_OUT';
  } else if (!hasSubmittedCommitments) {
    state = 'NEEDS_COMMITMENTS';
  } else {
    state = 'UNLOCKED';
  }

  // Calculate 10-minute check-out cancellation window
  const now = new Date();
  const checkOutDate = attendance?.check_out_time ? new Date(attendance.check_out_time) : null;
  const elapsedSeconds = checkOutDate ? Math.floor((now.getTime() - checkOutDate.getTime()) / 1000) : null;
  const cancelWindowSecondsRemaining = elapsedSeconds !== null ? Math.max(0, 600 - elapsedSeconds) : 0;
  const canCancelCheckOut = hasCheckOut && cancelWindowSecondsRemaining > 0;

  const resolvedAttendanceType = attendance?.attendance_type ||
    (attendance?.status === 'PART_TIME' ? 'PART_TIME' : 'FULL_TIME');

  // Checkpoint task lock: once the currently open checkpoint's 10-minute
  // grace period has passed (12:10 / 16:10 / 18:10 IST), an unlocked employee
  // who has morning task commitments must submit progress for that
  // checkpoint — otherwise the panel stays locked on /employee/update-tasks.
  // Reuses CHECKPOINT_WINDOWS / getCurrentCheckpointWindow (single source of
  // truth for IST checkpoint times); only the OPEN checkpoint can ever be
  // submitted, so only it can hold the lock.
  let checkpointLock = null;
  if (state === 'UNLOCKED') {
    const { checkpoint: openCheckpoint, totalMinutes } = getCurrentCheckpointWindow();
    const window = openCheckpoint ? CHECKPOINT_WINDOWS[openCheckpoint] : null;
    if (window && !isNaN(totalMinutes) && totalMinutes >= window.start + 10) {
      const { rows: [hasCommitment] } = await query(
        `SELECT 1 FROM employee_task_commitments
         WHERE employee_id = ANY($1::uuid[]) AND task_date = $2
         LIMIT 1`,
        [employeeIds, todayDate]
      );
      if (hasCommitment) {
        const { rows: [hasProgress] } = await query(
          `SELECT 1 FROM employee_task_progress
           WHERE employee_id = ANY($1::uuid[]) AND task_date = $2 AND checkpoint = $3
           LIMIT 1`,
          [employeeIds, todayDate, openCheckpoint]
        );
        if (!hasProgress) {
          const fmtIst = (mins) => {
            const h24 = Math.floor(mins / 60);
            const m = mins % 60;
            const h12 = h24 % 12 || 12;
            return `${h12}:${String(m).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
          };
          checkpointLock = {
            locked: true,
            checkpoint: openCheckpoint,
            checkpointLabel: fmtIst(window.start),
            lockTimeLabel: fmtIst(window.start + 10)
          };
        }
      }
    }
  }

  return {
    success: true,
    state,
    checkpointLock,
    todayDate,
    checkInTime: attendance?.check_in_time || null,
    checkOutTime: attendance?.check_out_time || null,
    commitmentsSubmittedAt: attendance?.commitments_submitted_at || null,
    attendanceType: resolvedAttendanceType,
    isPartTime: resolvedAttendanceType === 'PART_TIME',
    canCancelCheckOut,
    cancelWindowSecondsRemaining,
    carryOverTasks,
    todayTasks,
    extraTasks,
    allTasks
  };
}

/**
 * POST Check-In
 * Marks attendance check-in for the day
 * Rule: Check-in at or after 7:00 PM (19:00:00) IST -> PART_TIME
 *       Check-in before 7:00 PM (19:00:00) IST -> FULL_TIME
 */
async function executeCheckIn({ reqUser, body = {} }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Authenticated user is not linked to an active employee profile');
    error.statusCode = 400;
    throw error;
  }

  const todayDate = await getKolkataDateString();
  const { attendanceType, status: resolvedStatus, isPartTime } = evaluateAttendanceType(new Date());

  // Find today's attendance row across ALL linked employee profiles so a
  // check-in marked against a duplicate profile is reused instead of
  // creating a second row (or hitting the unique constraint).
  const { rows: [existingAny] } = await query(
    `SELECT id, employee_id, check_in_time, check_out_time
     FROM employee_attendance
     WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2
     ORDER BY (employee_id = $3::uuid) DESC, (check_in_time IS NOT NULL) DESC, created_at DESC
     LIMIT 1`,
    [employeeIds, todayDate, employeeId]
  );

  let attendance;
  if (existingAny) {
    // Idempotent upsert on the existing row (keeps first check-in timestamp,
    // refreshes status/type — same semantics as the previous ON CONFLICT).
    const { rows: [upd] } = await query(
      `UPDATE employee_attendance
       SET check_in_time = COALESCE(check_in_time, NOW()),
           check_in = COALESCE(check_in, NOW()),
           status = $2,
           attendance_type = $3,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, check_in_time, check_out_time, commitments_submitted_at, status, attendance_type`,
      [existingAny.id, resolvedStatus, attendanceType]
    );
    attendance = upd;
  } else {
    const { rows: [ins] } = await query(
      `INSERT INTO employee_attendance
       (employee_id, attendance_date, check_in_time, check_in, status, attendance_type, verification_status, source, created_at, updated_at)
       VALUES ($1, $2, NOW(), NOW(), $3, $4, 'VERIFIED', 'WEB', NOW(), NOW())
       ON CONFLICT (employee_id, attendance_date) DO UPDATE SET
         check_in_time = COALESCE(employee_attendance.check_in_time, NOW()),
         check_in = COALESCE(employee_attendance.check_in, NOW()),
         status = $3,
         attendance_type = $4,
         updated_at = NOW()
       RETURNING id, check_in_time, check_out_time, commitments_submitted_at, status, attendance_type`,
      [employeeId, todayDate, resolvedStatus, attendanceType]
    );
    attendance = ins;
  }

  // Trigger carry-over check
  await carryOverPendingTasks(employeeId, todayDate);

  const statusInfo = await getDayStatus({ reqUser });
  return {
    success: true,
    message: isPartTime ? 'Part-Time attendance marked successfully (Evening Shift)' : 'Full-Time attendance marked successfully',
    attendanceId: attendance.id,
    checkInTime: attendance.check_in_time,
    attendanceType,
    isPartTime,
    state: statusInfo.state
  };
}

/**
 * GET Today's Tasks
 * Returns { carryOver: [], today: [] }
 */
async function getTodayTasks({ reqUser }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  const todayDate = await getKolkataDateString();
  await carryOverPendingTasks(employeeId, todayDate);

  const { rows: allTasks } = await query(
    `SELECT id, employee_id, task_date, title, status, completed_at, carried_from_date, carry_count, original_task_id, task_type, submitted_at, created_at
     FROM employee_tasks
     WHERE employee_id = ANY($1::uuid[]) AND task_date = $2
     ORDER BY (carried_from_date IS NOT NULL) DESC, created_at ASC`,
    [employeeIds, todayDate]
  );

  const carryOver = allTasks.filter(t => (t.carried_from_date !== null || t.carry_count > 0) && t.task_type !== 'EXTRA');
  const today = allTasks.filter(t => t.carried_from_date === null && (!t.carry_count || t.carry_count === 0) && t.task_type !== 'EXTRA');
  const extra = allTasks.filter(t => t.task_type === 'EXTRA');

  // Structured daily commitments (morning targets) with per-checkpoint progress
  const { rows: commitmentRows } = await query(
    `SELECT id, employee_id, designation, department, bank_name, task_category,
            task_description, committed_count, commitment_data, created_at
     FROM employee_task_commitments
     WHERE employee_id = ANY($1::uuid[]) AND task_date = $2
     ORDER BY created_at ASC`,
    [employeeIds, todayDate]
  );

  const { rows: progressRows } = await query(
    `SELECT commitment_id, checkpoint, completed_count, progress_data, submitted_at
     FROM employee_task_progress
     WHERE employee_id = ANY($1::uuid[]) AND task_date = $2
     ORDER BY submitted_at ASC, id ASC`,
    [employeeIds, todayDate]
  );

  const commitments = (commitmentRows || []).map(c => {
    const progress = {};
    const history = (progressRows || [])
      .filter(p => p.commitment_id === c.id)
      .map(p => ({
        checkpoint: p.checkpoint,
        completed_count: Number(p.completed_count) || 0,
        progress_data: p.progress_data || {},
        submitted_at: p.submitted_at
      }));

    history.forEach(p => {
      progress[p.checkpoint] = {
        completed_count: p.completed_count,
        progress_data: p.progress_data,
        submitted_at: p.submitted_at
      };
    });

    const latest = history.length ? history[history.length - 1] : null;

    return {
      id: c.id,
      employee_id: c.employee_id,
      designation: c.designation,
      department: c.department || null,
      bank_name: c.bank_name,
      task_category: c.task_category,
      task_description: c.task_description,
      committed_count: Number(c.committed_count) || 0,
      commitment_data: c.commitment_data || {},
      progress,
      progress_history: history,
      latest_completed_count: latest ? latest.completed_count : 0
    };
  });

  return {
    carryOver,
    today,
    extra,
    all: allTasks,
    commitments
  };
}

/**
 * POST Add One Task (draft before submit)
 */
async function addDraftTask({ reqUser, title }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  if (!title || typeof title !== 'string' || !title.trim()) {
    const error = new Error('Task title is required');
    error.statusCode = 400;
    throw error;
  }

  const cleanTitle = title.trim();
  if (cleanTitle.length > 255) {
    const error = new Error('Task title cannot exceed 255 characters');
    error.statusCode = 400;
    throw error;
  }

  const todayDate = await getKolkataDateString();

  // Check if commitments are already submitted for today
  const { rows: [attendance] } = await query(
    `SELECT commitments_submitted_at FROM employee_attendance
     WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2
     ORDER BY (employee_id = $3::uuid) DESC, (check_in_time IS NOT NULL) DESC, created_at DESC
     LIMIT 1`,
    [employeeIds, todayDate, employeeId]
  );

  if (attendance && attendance.commitments_submitted_at) {
    const error = new Error("Commitments already submitted for today. You cannot add new tasks now.");
    error.statusCode = 400;
    throw error;
  }

  // Check case-insensitive duplicate for today
  const { rows: existing } = await query(
    `SELECT id FROM employee_tasks 
     WHERE employee_id = $1 AND task_date = $2 AND LOWER(TRIM(title)) = LOWER($3)
     LIMIT 1`,
    [employeeId, todayDate, cleanTitle]
  );

  if (existing.length > 0) {
    const error = new Error('A task with this title has already been added for today');
    error.statusCode = 400;
    throw error;
  }

  const { rows: [newTask] } = await query(
    `INSERT INTO employee_tasks (employee_id, task_date, title, status, submitted_at, created_at)
     VALUES ($1, $2, $3, 'pending', NULL, NOW())
     RETURNING id, employee_id, task_date, title, status, completed_at, carried_from_date, carry_count, submitted_at, created_at`,
    [employeeId, todayDate, cleanTitle]
  );

  return {
    success: true,
    data: newTask
  };
}

/**
 * DELETE Draft Task (only before submit)
 */
async function deleteDraftTask({ reqUser, taskId }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  const { rows: [task] } = await query(
    `SELECT id, employee_id, submitted_at, carried_from_date
     FROM employee_tasks
     WHERE id = $1 AND employee_id = ANY($2::uuid[])`,
    [taskId, employeeIds]
  );

  if (!task) {
    const error = new Error('Task not found or access denied');
    error.statusCode = 404;
    throw error;
  }

  if (task.carried_from_date !== null) {
    const error = new Error('Carried-over pending tasks cannot be deleted');
    error.statusCode = 400;
    throw error;
  }

  if (task.submitted_at !== null) {
    const error = new Error('Cannot delete a task after commitments have been submitted');
    error.statusCode = 400;
    throw error;
  }

  await query(`DELETE FROM employee_tasks WHERE id = $1`, [taskId]);

  return {
    success: true,
    message: 'Task removed successfully'
  };
}

/**
 * POST Submit Commitments
 * Locks list: sets submitted_at and commitments_submitted_at. Requires >= 1 task.
 */
async function submitCommitments({ reqUser }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  const todayDate = await getKolkataDateString();

  // Check if attendance exists across all linked employee profiles
  const { rows: [attendance] } = await query(
    `SELECT id, check_in_time, commitments_submitted_at
     FROM employee_attendance
     WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2
     ORDER BY (employee_id = $3::uuid) DESC, (check_in_time IS NOT NULL) DESC, created_at DESC
     LIMIT 1`,
    [employeeIds, todayDate, employeeId]
  );

  if (!attendance || !attendance.check_in_time) {
    const error = new Error('Please mark attendance check-in before submitting commitments');
    error.statusCode = 400;
    throw error;
  }

  // Count total tasks for today (draft + carried) across linked profiles,
  // plus structured daily target commitments (bank/process rows).
  const { rows: countRes } = await query(
    `SELECT (
       (SELECT COUNT(*) FROM employee_tasks WHERE employee_id = ANY($1::uuid[]) AND task_date = $2)
       +
       (SELECT COUNT(*) FROM employee_task_commitments WHERE employee_id = ANY($1::uuid[]) AND task_date = $2)
     )::int AS count`,
    [employeeIds, todayDate]
  );

  const totalTasks = countRes[0]?.count || 0;
  if (totalTasks < 1) {
    const error = new Error('At least 1 task is required to submit commitments');
    error.statusCode = 400;
    throw error;
  }

  // Lock draft tasks across linked profiles
  await query(
    `UPDATE employee_tasks
     SET submitted_at = NOW()
     WHERE employee_id = ANY($1::uuid[]) AND task_date = $2 AND submitted_at IS NULL`,
    [employeeIds, todayDate]
  );

  // Update attendance record
  await query(
    `UPDATE employee_attendance 
     SET commitments_submitted_at = NOW(), updated_at = NOW() 
     WHERE id = $1`,
    [attendance.id]
  );

  return {
    success: true,
    message: 'Commitments submitted successfully! Panel is now unlocked.',
    state: 'UNLOCKED'
  };
}

/**
 * POST Add Extra Task (during End-of-Day Review)
 * Saves task with task_type = 'EXTRA'
 */
async function addExtraTask({ reqUser, title, isCompleted = true }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  if (!title || typeof title !== 'string' || !title.trim()) {
    const error = new Error('Task title is required');
    error.statusCode = 400;
    throw error;
  }

  const cleanTitle = title.trim();
  if (cleanTitle.length > 255) {
    const error = new Error('Task title cannot exceed 255 characters');
    error.statusCode = 400;
    throw error;
  }

  const todayDate = await getKolkataDateString();

  // Validate employee has checked in today (across linked profiles)
  const { rows: [attendance] } = await query(
    `SELECT id, check_in_time, check_out_time, commitments_submitted_at
     FROM employee_attendance
     WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2
     ORDER BY (employee_id = $3::uuid) DESC, (check_in_time IS NOT NULL) DESC, created_at DESC
     LIMIT 1`,
    [employeeIds, todayDate, employeeId]
  );

  if (!attendance || !attendance.check_in_time) {
    const error = new Error('Please mark attendance check-in before adding tasks');
    error.statusCode = 400;
    throw error;
  }

  // Check case-insensitive duplicate for today
  const { rows: existing } = await query(
    `SELECT id FROM employee_tasks 
     WHERE employee_id = $1 AND task_date = $2 AND LOWER(TRIM(title)) = LOWER($3)
     LIMIT 1`,
    [employeeId, todayDate, cleanTitle]
  );

  if (existing.length > 0) {
    const error = new Error('A task with this title has already been added for today');
    error.statusCode = 400;
    throw error;
  }

  const status = isCompleted ? 'completed' : 'pending';
  const completedAt = isCompleted ? new Date() : null;

  const { rows: [newTask] } = await query(
    `INSERT INTO employee_tasks (employee_id, task_date, title, status, completed_at, task_type, submitted_at, created_at)
     VALUES ($1, $2, $3, $4, $5, 'EXTRA', NOW(), NOW())
     RETURNING id, employee_id, task_date, title, status, completed_at, carried_from_date, carry_count, task_type, submitted_at, created_at`,
    [employeeId, todayDate, cleanTitle, status, completedAt]
  );

  return {
    success: true,
    message: 'Extra task added successfully',
    data: newTask
  };
}

/**
 * POST Check-Out
 * Body { completedTaskIds: [], extraTasks: [], verificationSessionId: "" }
 * Enforces mandatory face & building geofence verification before check-out is allowed.
 * Executes atomically in a transaction.
 */
async function executeCheckOut({ reqUser, completedTaskIds = [], extraTasks = [], verificationSessionId }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  // 1. Mandatory Attendance Verification Validation (Face + Location Geofence)
  if (!verificationSessionId) {
    const error = new Error('Mandatory face and office location verification required before check-out.');
    error.statusCode = 403;
    error.code = 'VERIFICATION_REQUIRED';
    throw error;
  }

  const todayDate = await getKolkataDateString();
  const client = await getClient();

  try {
    await client.query('BEGIN');

    // 2. Fetch and lock verification session
    const { rows: [session] } = await client.query(
      `SELECT id, employee_id, status, face_status, environment_status, matched_environment_code, expires_at, consumed_at 
       FROM attendance_verification_sessions 
       WHERE id = $1 FOR UPDATE`,
      [verificationSessionId]
    );

    if (!session) {
      await client.query('ROLLBACK');
      const error = new Error('Attendance verification session not found');
      error.statusCode = 404;
      throw error;
    }

    if (session.employee_id !== employeeId) {
      await client.query('ROLLBACK');
      const error = new Error('Unauthorized: Verification session does not belong to authenticated employee');
      error.statusCode = 403;
      throw error;
    }

    if (session.status !== 'PASSED' || session.face_status !== 'PASSED' || session.environment_status !== 'PASSED') {
      await client.query('ROLLBACK');
      const error = new Error(`Verification incomplete or failed (status: ${session.status}, face: ${session.face_status}, location: ${session.environment_status}). Check-out rejected.`);
      error.statusCode = 403;
      throw error;
    }

    if (session.consumed_at) {
      await client.query('ROLLBACK');
      const error = new Error('Verification session has already been consumed. Please perform verification again.');
      error.statusCode = 409;
      error.code = 'VERIFICATION_SESSION_ALREADY_USED';
      throw error;
    }

    if (new Date(session.expires_at) < new Date()) {
      await client.query('ROLLBACK');
      const error = new Error('Verification session has expired. Please perform verification again.');
      error.statusCode = 410;
      throw error;
    }

    // 3. Atomically consume the verification session
    const { rowCount } = await client.query(
      `UPDATE attendance_verification_sessions 
       SET status = 'PASSED', consumed_at = NOW(), updated_at = NOW() 
       WHERE id = $1 AND consumed_at IS NULL`,
      [session.id]
    );

    if (rowCount === 0) {
      await client.query('ROLLBACK');
      const error = new Error('Verification session has already been consumed.');
      error.statusCode = 409;
      error.code = 'VERIFICATION_SESSION_ALREADY_USED';
      throw error;
    }

    // 4. Fetch today's attendance record FOR UPDATE (across linked profiles)
    const { rows: [attendance] } = await client.query(
      `SELECT id, check_in_time, check_out_time, commitments_submitted_at, status
       FROM employee_attendance
       WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2
       ORDER BY (employee_id = $3::uuid) DESC, (check_in_time IS NOT NULL) DESC, created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [employeeIds, todayDate, employeeId]
    );

    if (!attendance || !attendance.check_in_time) {
      await client.query('ROLLBACK');
      const error = new Error('Cannot check out without checking in first');
      error.statusCode = 400;
      throw error;
    }

    if (!attendance.commitments_submitted_at) {
      await client.query('ROLLBACK');
      const error = new Error('Submit your commitments first before checking out');
      error.statusCode = 400;
      throw error;
    }

    const mutableCompletedIds = Array.isArray(completedTaskIds) ? [...completedTaskIds] : [];

    // 5. Insert any extra tasks passed in checkout body (if any)
    if (Array.isArray(extraTasks) && extraTasks.length > 0) {
      for (const xtra of extraTasks) {
        if (!xtra || !xtra.title || typeof xtra.title !== 'string') continue;
        const cleanXtra = xtra.title.trim();
        if (!cleanXtra) continue;

        const { rows: existingXtra } = await client.query(
          `SELECT id FROM employee_tasks WHERE employee_id = $1 AND task_date = $2 AND LOWER(TRIM(title)) = LOWER($3) LIMIT 1`,
          [employeeId, todayDate, cleanXtra]
        );

        if (existingXtra.length === 0) {
          const isDone = xtra.isCompleted !== false;
          const { rows: [insXtra] } = await client.query(
            `INSERT INTO employee_tasks (employee_id, task_date, title, status, completed_at, task_type, submitted_at, created_at)
             VALUES ($1, $2, $3, $4, $5, 'EXTRA', NOW(), NOW())
             RETURNING id`,
            [employeeId, todayDate, cleanXtra, isDone ? 'completed' : 'pending', isDone ? new Date() : null]
          );
          if (isDone && insXtra?.id && !mutableCompletedIds.includes(insXtra.id)) {
            mutableCompletedIds.push(insXtra.id);
          }
        }
      }
    }

    // 6. Update tasks marked as completed
    if (mutableCompletedIds.length > 0) {
      await client.query(
        `UPDATE employee_tasks 
         SET status = 'completed', completed_at = NOW() 
         WHERE employee_id = $1 AND task_date = $2 AND id = ANY($3::uuid[])`,
        [employeeId, todayDate, mutableCompletedIds]
      );
    }

    // Tasks NOT in completedIds ensure status = 'pending'
    if (mutableCompletedIds.length > 0) {
      await client.query(
        `UPDATE employee_tasks 
         SET status = 'pending', completed_at = NULL 
         WHERE employee_id = $1 AND task_date = $2 AND NOT (id = ANY($3::uuid[]))`,
        [employeeId, todayDate, mutableCompletedIds]
      );
    } else {
      await client.query(
        `UPDATE employee_tasks 
         SET status = 'pending', completed_at = NULL 
         WHERE employee_id = $1 AND task_date = $2`,
        [employeeId, todayDate]
      );
    }

    // 7. Update attendance check_out_time, apply half-day rule if check-out is between 11:00 AM and 5:00 PM IST, and link verification session
    const nextCheckOutStatus = evaluateCheckOutStatus(new Date(), attendance.status);
    const { rows: [updatedAttendance] } = await client.query(
      `UPDATE employee_attendance 
       SET check_out_time = NOW(), 
           check_out = NOW(), 
           status = $4,
           verification_session_id = COALESCE(verification_session_id, $2),
           matched_environment_code = COALESCE(matched_environment_code, $3),
           updated_at = NOW() 
       WHERE id = $1
       RETURNING check_in_time, check_out_time, status`,
      [attendance.id, session.id, session.matched_environment_code || null, nextCheckOutStatus]
    );

    // 8. Compute stats (inside the transaction so this checkout's own
    //    uncommitted task status updates are counted)
    const { rows: stats } = await client.query(
      `SELECT 
         COUNT(CASE WHEN status = 'completed' THEN 1 END)::int AS completed_count,
         COUNT(CASE WHEN status = 'pending' THEN 1 END)::int AS pending_count,
         COUNT(CASE WHEN task_type = 'EXTRA' THEN 1 END)::int AS extra_count,
         COUNT(*)::int AS total_count
       FROM employee_tasks
       WHERE employee_id = $1 AND task_date = $2`,
      [employeeId, todayDate]
    );

    await client.query('COMMIT');

    const checkIn = new Date(updatedAttendance.check_in_time);
    const checkOut = new Date(updatedAttendance.check_out_time);
    const totalSeconds = Math.max(0, Math.floor((checkOut.getTime() - checkIn.getTime()) / 1000));

    return {
      success: true,
      message: 'Check-out completed successfully',
      state: 'CHECKED_OUT',
      summary: {
        completedCount: stats[0]?.completed_count || 0,
        pendingCount: stats[0]?.pending_count || 0,
        extraCount: stats[0]?.extra_count || 0,
        totalCount: stats[0]?.total_count || 0,
        totalWorkingHours: formatWorkingHours(totalSeconds),
        totalSeconds
      }
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    logger.error('[EXECUTE CHECK-OUT ERROR]', { message: err.message, stack: err.stack });
    throw err;
  } finally {
    client.release();
  }
}

/**
 * POST Cancel Check-Out
 * Allows employee to cancel an accidental check-out within a 10-minute (600s) window.
 * Reopens day back to UNLOCKED so the employee can resume working.
 */
async function cancelCheckOut({ reqUser }) {
  await ensureTasksTableExists();
  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  const todayDate = await getKolkataDateString();

  const { rows: [attendance] } = await query(
    `SELECT id, check_in_time, check_out_time, commitments_submitted_at
     FROM employee_attendance
     WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2
     ORDER BY (employee_id = $3::uuid) DESC, (check_in_time IS NOT NULL) DESC, created_at DESC
     LIMIT 1`,
    [employeeIds, todayDate, employeeId]
  );

  if (!attendance || !attendance.check_out_time) {
    const error = new Error('No active check-out found for today to cancel');
    error.statusCode = 400;
    throw error;
  }

  const checkOutTime = new Date(attendance.check_out_time);
  const now = new Date();
  const diffSeconds = (now.getTime() - checkOutTime.getTime()) / 1000;
  const TEN_MINUTES_SEC = 10 * 60; // 600 seconds

  if (diffSeconds > TEN_MINUTES_SEC) {
    const error = new Error(
      'The 10-minute cancellation window has expired. You can no longer cancel today’s check-out. Please contact Super Admin if you need re-attendance.'
    );
    error.statusCode = 400;
    throw error;
  }

  // Clear check_out_time and check_out, and restore check-in derived status (undoing any half-day check-out mark)
  const restoredStatus = evaluateAttendanceType(attendance.check_in_time || new Date()).status;
  await query(
    `UPDATE employee_attendance 
     SET check_out_time = NULL, check_out = NULL, status = $2, updated_at = NOW() 
     WHERE id = $1`,
    [attendance.id, restoredStatus]
  );

  const statusInfo = await getDayStatus({ reqUser });

  return {
    success: true,
    message: 'Check-out cancelled successfully. Work resumed!',
    state: statusInfo.state,
    statusInfo
  };
}

// ── Daily Task Commitments & Checkpoint Progress ────────────────────────────
// Checkpoint windows are evaluated in Asia/Kolkata (IST). Each checkpoint
// unlocks at its scheduled time and stays open until the next checkpoint:
//   12PM → 12:00–15:59 IST, 4PM → 16:00–17:59 IST, 6PM → 18:00–23:59 IST.
const CHECKPOINT_WINDOWS = {
  '12PM': { start: 12 * 60, end: 16 * 60 },   // [720, 960)
  '4PM':  { start: 16 * 60, end: 18 * 60 },   // [960, 1080)
  '6PM':  { start: 18 * 60, end: 24 * 60 }    // [1080, 1440)
};
const ALLOWED_CHECKPOINTS = Object.keys(CHECKPOINT_WINDOWS);

function getCurrentCheckpointWindow() {
  const { totalMinutes } = getKolkataClockParts(new Date());
  if (isNaN(totalMinutes)) return { checkpoint: null, totalMinutes: NaN };
  for (const [name, win] of Object.entries(CHECKPOINT_WINDOWS)) {
    if (totalMinutes >= win.start && totalMinutes < win.end) {
      return { checkpoint: name, totalMinutes };
    }
  }
  return { checkpoint: null, totalMinutes };
}

function assertCheckpointWindowOpen(checkpoint) {
  const { checkpoint: openCheckpoint, totalMinutes } = getCurrentCheckpointWindow();
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  const istLabel = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} IST`;

  if (!openCheckpoint) {
    const error = new Error(
      `Task progress updates are closed right now (${istLabel}). Checkpoints open at 12:00 PM, 4:00 PM and 6:00 PM IST.`
    );
    error.statusCode = 403;
    error.code = 'CHECKPOINT_WINDOW_CLOSED';
    throw error;
  }
  if (checkpoint !== openCheckpoint) {
    const error = new Error(
      `The ${checkpoint} checkpoint is not open yet. The currently open checkpoint is ${openCheckpoint} (${istLabel}).`
    );
    error.statusCode = 403;
    error.code = 'CHECKPOINT_WINDOW_CLOSED';
    throw error;
  }
}

// Final end-of-day progress snapshot submitted from the check-out review.
// Not bound to an IST window — it is only reachable while checking out.
const CHECKOUT_CHECKPOINT = 'CHECKOUT';

// ── Department-wise commitment rules ───────────────────────────────────────
// Departments: Sales, Backend, MIS, IT, HR, Accounts, Trainer, Other.
// Legacy / unknown departments (NULL department) keep the original generic
// rule: task category + positive committed count.
const COMMITMENT_DEPARTMENTS = ['Sales', 'Backend', 'MIS', 'IT', 'HR', 'Accounts', 'Trainer', 'Other'];
const BACKEND_COUNT_FIELDS = ['kyc_count', 'activation_count', 'transaction_count', 'physical_count', 'digital_count'];
const HR_COUNT_FIELDS = ['interview_count', 'joining_count'];

function normalizeCommitmentDepartment(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^sales(?:\s*[-&]|\s*$)/i.test(raw)) return 'Sales';
  if (/^it(?:\s*\/|\s*$)/i.test(raw)) return 'IT';
  const match = COMMITMENT_DEPARTMENTS.find(d => d.toLowerCase() === raw.toLowerCase());
  return match || '';
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

/**
 * Parse optional non-negative integer count fields from a JSON payload.
 * Returns { values, provided } where provided counts fields that were filled.
 */
function readCountFields(data, fields, { required = false, label = 'count' } = {}) {
  const values = {};
  let provided = 0;
  for (const field of fields) {
    const rawValue = data[field];
    if (rawValue === undefined || rawValue === null || rawValue === '') {
      if (required) throw badRequest(`Enter the ${field.replace(/_/g, ' ')} (${label}). Zero is allowed.`);
      continue;
    }
    const num = Number(rawValue);
    if (!Number.isInteger(num) || num < 0) {
      throw badRequest(`Invalid ${field.replace(/_/g, ' ')} — must be a whole number of 0 or more.`);
    }
    values[field] = num;
    provided += 1;
  }
  return { values, provided };
}

/**
 * Save the morning "Daily Target Commitments" (bank / process / committed
 * count) entered during the post-check-in commitments step. These rows are
 * the employee's total_tasks targets that checkpoint progress is measured
 * against, so they can only be (re)written before the day is checked out.
 *
 * Department-aware: committed_count always stores the effective morning
 * target (Backend = sum of process counts, HR = interviews + joinings) so
 * MyTeam / reports keep computing total & extra tasks correctly.
 */
async function saveDailyTaskCommitments({ reqUser, tasks }) {
  await ensureTasksTableExists();

  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  if (!Array.isArray(tasks) || tasks.length === 0) {
    const error = new Error('Enter at least one task commitment');
    error.statusCode = 400;
    throw error;
  }

  const today = await getKolkataDateString();

  // Attendance may live on any linked employee profile — check across all of
  // them so a checked-in employee is never falsely blocked.
  const { rows: [attendance] } = await query(
    `SELECT id, check_in_time
     FROM employee_attendance
     WHERE employee_id = ANY($1::uuid[]) AND attendance_date = $2
     ORDER BY (employee_id = $3::uuid) DESC, (check_in_time IS NOT NULL) DESC, created_at DESC
     LIMIT 1`,
    [employeeIds, today, employeeId]
  );

  const isLocalTest =
    process.env.NODE_ENV !== 'production' &&
    process.env.ALLOW_TASK_COMMITMENT_TEST === 'true';

  if (!attendance?.check_in_time && !isLocalTest) {
    const error = new Error('Mark attendance before submitting commitments');
    error.statusCode = 400;
    throw error;
  }

  const client = await getClient();

  try {
    await client.query('BEGIN');

    await client.query(
      `DELETE FROM employee_task_commitments
       WHERE employee_id = $1 AND task_date = $2`,
      [employeeId, today]
    );

    for (const task of tasks) {
      if (!isPlainObject(task)) continue;

      const department = normalizeCommitmentDepartment(task.department);
      const category = String(task.task_category || department || '').trim().slice(0, 100);
      const description = String(task.task_description || '').trim();
      const bankName = String(task.bank_name || '').trim().slice(0, 150) || null;
      const inputData = isPlainObject(task.commitment_data) ? task.commitment_data : {};

      if (!category) continue;

      const rawCount = task.committed_count;
      const hasRawCount = rawCount !== undefined && rawCount !== null && rawCount !== '';
      const parsedCount = hasRawCount ? Number(rawCount) : 0;
      if (hasRawCount && (!Number.isFinite(parsedCount) || parsedCount < 0)) {
        throw badRequest('Committed task count must be 0 or more');
      }

      let committedCount = parsedCount;
      let commitmentData = {};

      switch (department) {
        case 'Sales':
        case 'IT':
        case 'Trainer':
          if (!(parsedCount > 0)) {
            throw badRequest(`Committed quantity must be greater than 0 for ${department}`);
          }
          break;
        case 'Backend': {
          if (!bankName) throw badRequest('Select a bank for the Backend commitment');
          const { values, provided } = readCountFields(inputData, BACKEND_COUNT_FIELDS, { label: 'Backend' });
          if (!provided && !description) {
            throw badRequest('Enter at least one Backend process count or a task description');
          }
          commitmentData = values;
          committedCount = Object.values(values).reduce((sum, n) => sum + n, 0);
          break;
        }
        case 'HR': {
          const { values } = readCountFields(inputData, HR_COUNT_FIELDS, { required: true, label: 'HR' });
          commitmentData = values;
          committedCount = values.interview_count + values.joining_count;
          break;
        }
        case 'MIS':
        case 'Accounts':
          if (!description) throw badRequest(`Describe today's ${department} task`);
          break;
        case 'Other':
          break;
        default:
          // Legacy / unconfigured department — original generic rule.
          if (!(parsedCount > 0)) {
            throw badRequest('Committed task count must be a positive number');
          }
      }

      if (department) commitmentData.department = department;

      await client.query(
        `INSERT INTO employee_task_commitments
         (employee_id, task_date, designation, bank_name,
          task_category, task_description, committed_count,
          department, commitment_data)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
        [
          employeeId,
          today,
          task.designation || null,
          bankName,
          category,
          description || null,
          committedCount,
          department || null,
          JSON.stringify(commitmentData)
        ]
      );
    }

    await client.query('COMMIT');

    return { success: true, message: 'Daily commitments saved' };
  } catch (err) {
    await client.query('ROLLBACK');
    if (!err.statusCode) err.statusCode = 400;
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Submit cumulative task progress at the 12 PM / 4 PM / 6 PM IST checkpoints.
 * Only the currently-open checkpoint window may be submitted; completed_count
 * must be non-negative and may exceed the morning committed target, with the
 * excess tracked as extra tasks.
 */
async function saveTaskProgress({ reqUser, checkpoint, updates }) {
  await ensureTasksTableExists();

  const { employeeIds, canonicalId: employeeId } = await resolveLinkedEmployeeIds(reqUser);
  if (!employeeId || employeeIds.length === 0) {
    const error = new Error('Employee profile not found');
    error.statusCode = 400;
    throw error;
  }

  const normalizedCheckpoint = String(checkpoint || '').trim().toUpperCase();
  const isCheckoutSnapshot = normalizedCheckpoint === CHECKOUT_CHECKPOINT;

  if (
    (!ALLOWED_CHECKPOINTS.includes(normalizedCheckpoint) && !isCheckoutSnapshot) ||
    !Array.isArray(updates)
  ) {
    const error = new Error('Invalid checkpoint or progress data');
    error.statusCode = 400;
    throw error;
  }

  // Time-window enforcement: only the currently open IST checkpoint may be
  // submitted; anything else is rejected so direct API calls outside the
  // window fail with 403. The CHECKOUT snapshot (end-of-day review) is exempt.
  if (!isCheckoutSnapshot) {
    assertCheckpointWindowOpen(normalizedCheckpoint);
  }

  const today = await getKolkataDateString();

  // Progress rows may exist under any linked employee profile — scope
  // validation lookups to all of them but write against the canonical id.
  const client = await getClient();

  try {
    await client.query('BEGIN');

    for (const item of updates) {
      if (!isPlainObject(item)) throw badRequest('Invalid progress data');

      let completed = Number(item.completed_count);

      if (!Number.isFinite(completed) || completed < 0) {
        const err = new Error('Invalid completed task count');
        err.statusCode = 400;
        throw err;
      }

      if (item.progress_data !== undefined && item.progress_data !== null && !isPlainObject(item.progress_data)) {
        throw badRequest('Invalid department progress data');
      }
      const inputProgress = isPlainObject(item.progress_data) ? item.progress_data : {};

      const { rows: [commitment] } = await client.query(
        `SELECT id, employee_id, committed_count, department
         FROM employee_task_commitments
         WHERE id = $1 AND employee_id = ANY($2::uuid[]) AND task_date = $3`,
        [item.commitment_id, employeeIds, today]
      );

      if (!commitment) {
        const err = new Error('Commitment not found');
        err.statusCode = 404;
        throw err;
      }

      // Department-wise progress payload. Completed counts may still exceed
      // the morning target — the excess is tracked as extra tasks.
      const commitmentDepartment = normalizeCommitmentDepartment(commitment.department);
      const progressData = {};
      if (commitmentDepartment === 'Backend') {
        Object.assign(progressData, readCountFields(inputProgress, BACKEND_COUNT_FIELDS, { label: 'Backend' }).values);
      } else if (commitmentDepartment === 'HR') {
        const { values } = readCountFields(inputProgress, HR_COUNT_FIELDS, { required: true, label: 'HR' });
        Object.assign(progressData, values);
        completed = values.interview_count + values.joining_count;
      }
      const completedDescription = String(inputProgress.completed_description || '').trim();
      if (completedDescription) {
        progressData.completed_description = completedDescription.slice(0, 2000);
      }

      // Save additional fields: process details, bank and process type
      const detailFields = [];
      const detailValues = [];
      let paramIdx = 1;

      if (item.process_detail !== undefined) {
        detailFields.push(`task_description = $${paramIdx++}`);
        detailValues.push(item.process_detail || null);
      }
      if (item.bank_name !== undefined) {
        const bankName = String(item.bank_name || '').trim();
        if (bankName) {
          detailFields.push(`bank_name = $${paramIdx++}`);
          detailValues.push(bankName.slice(0, 150));
        }
      }
      if (item.process_type !== undefined || item.task_category !== undefined) {
        const processType = String(item.process_type ?? item.task_category ?? '').trim();
        if (processType) {
          detailFields.push(`task_category = $${paramIdx++}`);
          detailValues.push(processType.slice(0, 100));
        }
      }

      if (detailFields.length) {
        detailValues.push(commitment.id);
        await client.query(
          `UPDATE employee_task_commitments
           SET ${detailFields.join(', ')}
           WHERE id = $${paramIdx}`,
          detailValues
        );
      }

      await client.query(
        `INSERT INTO employee_task_progress
         (commitment_id, employee_id, task_date, checkpoint, completed_count, progress_data)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         ON CONFLICT (commitment_id, checkpoint)
         DO UPDATE SET
           completed_count = EXCLUDED.completed_count,
           progress_data = EXCLUDED.progress_data,
           submitted_at = NOW()`,
        [commitment.id, commitment.employee_id, today, normalizedCheckpoint, completed, JSON.stringify(progressData)]
      );
    }

    await client.query('COMMIT');

    return { success: true, message: 'Progress submitted successfully' };
  } catch (err) {
    await client.query('ROLLBACK');
    if (!err.statusCode) err.statusCode = 400;
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  ensureTasksTableExists,
  resolveEmployeeId,
  resolveLinkedEmployeeIds,
  getKolkataDateString,
  getKolkataClockParts,
  isLateCheckIn,
  isHalfDayCheckOut,
  evaluateAttendanceType,
  evaluateCheckOutStatus,
  carryOverPendingTasks,
  getDayStatus,
  executeCheckIn,
  getTodayTasks,
  addDraftTask,
  addExtraTask,
  deleteDraftTask,
  submitCommitments,
  executeCheckOut,
  cancelCheckOut,
  saveDailyTaskCommitments,
  saveTaskProgress,
  getCurrentCheckpointWindow,
  CHECKPOINT_WINDOWS,
  CHECKOUT_CHECKPOINT,
  normalizeCommitmentDepartment
};
