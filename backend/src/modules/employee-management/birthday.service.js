/**
 * Birthdays of active staff, by the date in India. Read only.
 * Screens get the day and month only: never the birth year, mobile, email or salary.
 * A 29 February birthday is celebrated on 28 February in a year without that day.
 */
const { query } = require('../../config/database');
const { canStartDirectChat } = require('../messenger/messenger.service');

const UPCOMING_DAYS = 30;

const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Active staff with a birthday from $1 (today) to $2 days later. b.day is the next birthday. */
const BIRTHDAYS_SQL = `
  FROM employees e
  LEFT JOIN users u ON u.id = e.user_id
  CROSS JOIN LATERAL (
    SELECT MIN(c.day) AS day
    FROM generate_series(EXTRACT(YEAR FROM $1::date)::int, EXTRACT(YEAR FROM $1::date)::int + 1) AS y(year)
    CROSS JOIN LATERAL (SELECT make_date(y.year, EXTRACT(MONTH FROM e.date_of_birth)::int, 1) AS first) m
    CROSS JOIN LATERAL (
      SELECT LEAST(m.first + EXTRACT(DAY FROM e.date_of_birth)::int - 1, (m.first + INTERVAL '1 month')::date - 1) AS day
    ) c
    WHERE c.day >= $1::date
  ) b
  WHERE e.date_of_birth IS NOT NULL
    AND UPPER(COALESCE(e.employee_status::text, '')) = 'ACTIVE'
    AND COALESCE(to_jsonb(e)->>'is_active', 'true') <> 'false'
    AND COALESCE(to_jsonb(u)->>'is_active', 'true') <> 'false'
    AND b.day - $1::date <= $2::int`;

const PUBLIC_FIELDS_SQL = `
  e.full_name AS name, e.employee_id AS employee_code, e.designation, e.user_id::text AS user_id,
  EXTRACT(DAY FROM b.day)::int AS day, EXTRACT(MONTH FROM b.day)::int AS month, (b.day - $1::date)::int AS days_until`;

/** Everyone: { today: [...], upcoming: [...] } (the next 30 days). */
const getBirthdays = async (today = todayInIndia()) => {
  const { rows } = await query(`SELECT ${PUBLIC_FIELDS_SQL} ${BIRTHDAYS_SQL} ORDER BY days_until, e.full_name`, [today, UPCOMING_DAYS]);
  return { today: rows.filter((r) => r.days_until === 0), upcoming: rows.filter((r) => r.days_until > 0) };
};

/**
 * Today's birthdays in the reporting line of one employee, without their own: the staff below them at any level,
 * their supervisors, and the colleagues who share their nearest supervisor (the same people My Team shows).
 */
const getTeamBirthdaysToday = async (employeeId, today = todayInIndia()) => {
  if (!employeeId) return [];
  const { rows } = await query(`
    WITH RECURSIVE place AS (
      SELECT DISTINCT ON (h.employee_id) h.employee_id, h.branch_head_id, h.senior_manager_id, h.manager_id, h.team_leader_id,
        COALESCE(h.team_leader_id, h.manager_id, h.senior_manager_id, h.branch_head_id) AS nearest
      FROM employee_hierarchy h WHERE h.is_active = true
      ORDER BY h.employee_id, h.updated_at DESC NULLS LAST
    ),
    below AS (
      SELECT $3::uuid AS employee_id
      UNION
      SELECT p.employee_id FROM place p
      JOIN below d ON d.employee_id IN (p.branch_head_id, p.senior_manager_id, p.manager_id, p.team_leader_id)
    ),
    me AS (SELECT * FROM place WHERE employee_id = $3::uuid),
    line AS (
      SELECT employee_id FROM below
      UNION SELECT unnest(ARRAY[me.branch_head_id, me.senior_manager_id, me.manager_id, me.team_leader_id]) FROM me
      UNION SELECT p.employee_id FROM place p JOIN me ON me.nearest = p.nearest
    )
    SELECT ${PUBLIC_FIELDS_SQL} ${BIRTHDAYS_SQL}
      AND e.id <> $3::uuid AND e.id IN (SELECT employee_id FROM line)
    ORDER BY e.full_name`, [today, 0, employeeId]);
  return rows;
};

/** For the email job only: who gets a birthday email today. */
const getBirthdayEmailRecipients = async (today = todayInIndia()) => (await query(`
  SELECT e.id::text AS id, e.employee_id AS employee_code, e.full_name AS name, TRIM(e.email_id) AS email,
    EXTRACT(YEAR FROM $1::date)::int AS birthday_year
  ${BIRTHDAYS_SQL} AND COALESCE(TRIM(e.email_id), '') <> ''
  ORDER BY e.employee_id`, [today, 0])).rows;

/** GET /employees/birthdays: Admin and Super Admin. */
const sendBirthdays = async (req, res, next) => {
  try {
    res.json({ success: true, data: await getBirthdays() });
  } catch (err) {
    next(err);
  }
};

/** GET /employee/birthdays/today: can_message follows the Messenger rules, so the page can hide the button. */
const sendTeamBirthdaysToday = async (req, res, next) => {
  try {
    const rows = await getTeamBirthdaysToday(req.employee?.id);
    const data = await Promise.all(rows.map(async (row) => ({
      ...row, can_message: Boolean(row.user_id) && await canStartDirectChat(req.user.id, row.user_id)
    })));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};

module.exports = { getBirthdays, getTeamBirthdaysToday, getBirthdayEmailRecipients, sendBirthdays, sendTeamBirthdaysToday };
