/**
 * SQL shared by the attendance screens, reports and HR history.
 */

// One key per person: duplicate employee profiles share a mobile, email or user.
// Needs employees as e and users as u.
const PERSON_KEY_SQL = `COALESCE(
  NULLIF(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
    THEN RIGHT(REGEXP_REPLACE(COALESCE(u.mobile, e.mobile_number, ''), '[^0-9]', '', 'g'), 10)
  END, ''),
  NULLIF(LOWER(TRIM(COALESCE(u.email, e.email_id, ''))), ''),
  e.user_id::TEXT,
  e.id::TEXT
)`;

// A Full Reset row is stored as ABSENT without a check-in (the status constraint has no NOT_MARKED).
// Until the day is over the employee can still check in, so today it counts as not marked.
const awaitingFreshCheckInSql = (alias = 'att') => `(
  ${alias}.attendance_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
  AND ${alias}.check_in_time IS NULL
  AND ${alias}.status = 'ABSENT'
  AND COALESCE(${alias}.is_re_attendance, FALSE)
)`;

// Same result as normalizeBranchOffice(): trimmed, single spaces, upper case; NULL when empty.
// Needs employees as e and users as u.
const BRANCH_SQL = `NULLIF(UPPER(REGEXP_REPLACE(TRIM(COALESCE(NULLIF(TRIM(e.branch_office), ''), u.branch_office, '')), '\\s+', ' ', 'g')), '')`;

module.exports = { PERSON_KEY_SQL, awaitingFreshCheckInSql, BRANCH_SQL };
