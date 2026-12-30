/**
 * Promotion requests and direct promotions.
 *  - An employee can ask for themselves after 90 days of service. A Senior Manager (own team), HR and Senior HR can ask for others at any time.
 *  - Only a Super Admin (not a Sub Admin) approves, rejects or promotes directly.
 *  - One person has at most one pending request. A person with two employee profiles counts as one, the profile that gets the salary is used.
 *  - Approval saves designation, salary and reporting line together or not at all. Afterwards the pending payrolls are calculated again and the
 *    email is sent; a problem there does not undo the promotion.
 */
const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');
const cache = require('../../services/cache.service');
const payroll = require('../payroll/payroll.service');
const { logAction } = require('../admin/audit.service');
const { lockSalary } = require('../incentives/designation-incentive.service');
const { designationCode, isDay } = require('../../utils/helpers/designationIncentiveCalc');
const { resolveLinkedIncentiveEmployeeIds } = require('../../utils/helpers/employeeIncentiveRules');
const { PAYROLL_TARGETS_SQL, OFFERED_SALARY_SQL, payrollProfile, ensureSalaryCtcColumns, saveSalaryStructure, saveSalaryCopies } = require('../../utils/helpers/salaryProfile');
const { PERSON_KEY_SQL } = require('../../utils/helpers/attendanceSql');
const { applicationBucketSQL, GROUP_BUCKETS } = require('../../utils/helpers/applicationDecision');
const { sendPromotionEmail } = require('./promotion.email');

const MIN_SERVICE_DAYS = 90;
const PERFORMANCE_DAYS = 90;
const MAX_SALARY = 99999999;
const PAGE_SIZE = 20;
const PEOPLE_LIMIT = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];
const ALREADY_PENDING = 'This employee already has a pending promotion request. It must be approved or rejected first.';

// The sales hierarchy, lowest first: level, designation as saved by the Team Hierarchy screen, column of employee_hierarchy
const LEVELS = [
  { level: 'TC', designation: 'TC', label: 'Telecaller (TC)' },
  { level: 'TEAM_LEADER', designation: 'Team Leader', column: 'team_leader_id' },
  { level: 'MANAGER', designation: 'Manager', column: 'manager_id' },
  { level: 'SENIOR_MANAGER', designation: 'Senior Manager', column: 'senior_manager_id' },
  { level: 'BRANCH_HEAD', designation: 'Branch Head', column: 'branch_head_id' }
];
const rankOf = (level) => LEVELS.findIndex((l) => l.level === level); // -1: outside the sales hierarchy
const DESIGNATIONS = LEVELS.map((l, rank) => ({ value: l.designation, label: l.label || l.designation, rank }));

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const dayNumber = (day) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const addDays = (day, days) => new Date((dayNumber(day) + days) * DAY_MS).toISOString().slice(0, 10);

/** Level of a designation, or null outside the sales hierarchy. */
const levelOf = (designation, savedLevel = null) => {
  const saved = String(savedLevel || '').toUpperCase();
  if (/\bbranch (head|manager)\b/i.test(designation || '') || (!designation && saved === 'BRANCH_HEAD')) return 'BRANCH_HEAD';
  const code = designationCode(designation, savedLevel);
  return code === 'TL' ? 'TEAM_LEADER' : code;
};

/** 90 full days since the joining date ('YYYY-MM-DD'), counted in India. */
const getEligibility = (joiningDate, today = todayIst()) => {
  if (!joiningDate) return { eligible: false, joining_date: null, days_completed: null, days_remaining: null, eligible_date: null, message: 'Your joining date is not saved yet. Please contact HR.' };
  const eligibleDate = addDays(joiningDate, MIN_SERVICE_DAYS);
  const remaining = Math.max(0, dayNumber(eligibleDate) - dayNumber(today));
  return {
    eligible: remaining === 0, joining_date: joiningDate, days_completed: Math.max(0, dayNumber(today) - dayNumber(joiningDate)), days_remaining: remaining, eligible_date: eligibleDate,
    message: remaining ? `You can request a promotion after 3 months (${MIN_SERVICE_DAYS} days) of service. ${remaining} day${remaining === 1 ? '' : 's'} remaining.` : ''
  };
};

/** percentage null: there was no salary before. */
const calculateHike = (oldSalary, newSalary) => {
  const amount = round2(newSalary - (oldSalary || 0));
  return { amount, percentage: oldSalary > 0 ? round2((amount / oldSalary) * 100) : null };
};

// ── People ────────────────────────────────────────────────────────────────────

const supervisorOf = (h) => h?.team_leader_id || h?.manager_id || h?.senior_manager_id || h?.branch_head_id || null;

/** One person with all profiles; `id` is the profile that gets the salary. Null: no such employee. */
const loadPerson = async (employeeId, db = query) => {
  if (!employeeId) return null;
  const ids = await resolveLinkedIncentiveEmployeeIds(employeeId, db);
  const [year, month] = todayIst().split('-').map(Number);
  const id = await payrollProfile(ids, year, month, db);
  const { rows } = await db(`
    SELECT e.id, e.user_id, e.employee_id AS code, e.full_name, e.designation, e.department, UPPER(COALESCE(e.employee_status::text, 'ACTIVE')) AS status,
      TO_CHAR(e.joining_date, 'YYYY-MM-DD') AS joining_date, COALESCE(NULLIF(TRIM(e.email_id), ''), u.email) AS email,
      e.offered_salary::float AS own_salary, ${OFFERED_SALARY_SQL}::float AS salary
    FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = ANY($1::uuid[])
    ORDER BY (e.id = $2) DESC, e.created_at, e.id
  `, [ids, id]);
  if (!rows.length) return null;
  const { rows: [hierarchy] } = await db(`
    SELECT hierarchy_level, team_leader_id, manager_id, senior_manager_id, branch_head_id FROM employee_hierarchy
    WHERE employee_id = ANY($1::uuid[]) AND is_active = true ORDER BY (employee_id = $2) DESC, assigned_at DESC NULLS LAST LIMIT 1
  `, [ids, id]);
  const first = (key) => rows.map((r) => r[key]).find((v) => v !== null && v !== '') ?? null;
  const salary = rows.find((r) => r.own_salary > 0)?.own_salary || rows.find((r) => r.salary > 0)?.salary
    || (await payroll.resolveSalaryStructure(rows[0].id)).offeredSalary || 0;
  return {
    id: rows[0].id, ids: rows.map((r) => String(r.id)), code: rows[0].code, full_name: rows[0].full_name, department: first('department'), status: rows[0].status,
    designation: first('designation'), joining_date: first('joining_date'), email: first('email'), salary, hierarchy: hierarchy || null
  };
};

const ownEmployeeId = async (user) => (await query(`
  SELECT id FROM employees WHERE user_id = $1 ORDER BY (COALESCE(employee_status::text, 'ACTIVE') = 'ACTIVE') DESC, created_at LIMIT 1
`, [user.id])).rows[0]?.id || null;

/** Everybody below a supervisor, at any level. */
const loadDownline = async (supervisorIds) => {
  const { rows } = await query(`
    WITH RECURSIVE down AS (
      SELECT h.employee_id FROM employee_hierarchy h
      WHERE h.is_active = true AND ARRAY[h.branch_head_id, h.senior_manager_id, h.manager_id, h.team_leader_id] && $1::uuid[]
      UNION
      SELECT h.employee_id FROM employee_hierarchy h JOIN down d
        ON d.employee_id IN (h.branch_head_id, h.senior_manager_id, h.manager_id, h.team_leader_id) WHERE h.is_active = true
    ) SELECT employee_id FROM down WHERE NOT (employee_id = ANY($1::uuid[]))
  `, [supervisorIds]);
  return rows.map((r) => String(r.employee_id));
};

/** Who asks: { role, ownIds, teamIds }. teamIds null: everybody. Throws for everyone who may not promote others. */
const loadRequester = async (user) => {
  const ownId = await ownEmployeeId(user);
  const own = ownId ? await loadPerson(ownId) : null;
  const role = String(user.role || '').toUpperCase();
  if (user.is_sub_admin !== true && ['SUPER_ADMIN', 'HR', 'SENIOR_HR'].includes(role)) return { role, ownIds: own?.ids || [], teamIds: null };
  if (role === 'EMPLOYEE' && own?.status === 'ACTIVE' && levelOf(own.designation, own.hierarchy?.hierarchy_level) === 'SENIOR_MANAGER') {
    return { role: 'SENIOR_MANAGER', ownIds: own.ids, teamIds: await loadDownline(own.ids) };
  }
  throw fail('Only a Senior Manager, HR, Senior HR or the Super Admin can do this', 403);
};

const requireAllowed = (requester, person) => {
  if (person?.ids.some((id) => requester.ownIds.includes(id))) throw fail('You cannot promote yourself. Use "Request Promotion" in your own profile.', 403);
  if (!person || (requester.teamIds && !person.ids.some((id) => requester.teamIds.includes(id)))) throw fail('Employee not found in your team', 404);
};

/**
 * Approved applications and cards, and attendance, of the last 90 days.
 * people: [{ key, ids }] → Map key → { approved_cards, approved_applications, total_applications, present_days, late_days }
 */
const loadPerformance = async (people) => {
  if (!people.length) return new Map();
  const { rows } = await query(`
    WITH people AS (
      SELECT x->>'key' AS key, ARRAY(SELECT jsonb_array_elements_text(x->'ids'))::uuid[] AS ids FROM jsonb_array_elements($1::jsonb) x
    ), apps AS (
      SELECT p.key, a.id FROM people p JOIN applications a ON a.employee_id = ANY(p.ids)
      UNION
      SELECT p.key, a.id FROM people p JOIN employees e ON e.id = ANY(p.ids) JOIN applications a ON a.submitted_by = e.user_id AND a.employee_id IS NULL
    ), work AS (
      SELECT x.key, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE a.bucket = ANY($3::text[]))::int AS approved,
        COUNT(*) FILTER (WHERE a.bucket = ANY($3::text[]) AND a.is_card)::int AS cards
      FROM apps x JOIN LATERAL (
        SELECT ${applicationBucketSQL('app')} AS bucket, COALESCE(pr.category::text IN ('credit_card', 'co_branded_card', 'fd_card'), false) AS is_card
        FROM applications app LEFT JOIN products pr ON pr.id = app.product_id
        WHERE app.id = x.id AND GREATEST(app.created_at, app.approved_at) >= NOW() - $2::int * INTERVAL '1 day'
      ) a ON true GROUP BY x.key
    ), days AS (
      SELECT p.key, COUNT(DISTINCT t.attendance_date) FILTER (WHERE UPPER(t.status::text) IN ('PRESENT', 'LATE', 'FULL_TIME', 'PART_TIME', 'HALF_DAY'))::int AS present,
        COUNT(DISTINCT t.attendance_date) FILTER (WHERE UPPER(t.status::text) = 'LATE')::int AS late
      FROM people p JOIN employee_attendance t ON t.employee_id = ANY(p.ids) AND t.attendance_date > (NOW() AT TIME ZONE 'Asia/Kolkata')::date - $2::int
      GROUP BY p.key
    )
    SELECT p.key, COALESCE(w.total, 0) AS total, COALESCE(w.approved, 0) AS approved, COALESCE(w.cards, 0) AS cards, COALESCE(d.present, 0) AS present, COALESCE(d.late, 0) AS late
    FROM people p LEFT JOIN work w ON w.key = p.key LEFT JOIN days d ON d.key = p.key
  `, [JSON.stringify(people), PERFORMANCE_DAYS, GROUP_BUCKETS.approved]);
  return new Map(rows.map((r) => [r.key, {
    days: PERFORMANCE_DAYS, approved_cards: r.cards, approved_applications: r.approved, total_applications: r.total, present_days: r.present, late_days: r.late
  }]));
};

// ── Reading ───────────────────────────────────────────────────────────────────

const PROMOTIONS_SQL = `
  SELECT p.id, p.employee_id, e.full_name, e.employee_id AS code, e.department, p.requester_role, r.full_name AS requested_by, p.old_designation, p.new_designation,
    p.old_salary::float AS old_salary, p.new_salary::float AS new_salary, p.hike_amount::float AS hike_amount, p.hike_percentage::float AS hike_percentage,
    om.full_name AS old_manager, nm.full_name AS new_manager, TO_CHAR(p.effective_date, 'YYYY-MM-DD') AS effective_date, p.justification, p.status,
    v.full_name AS reviewed_by, p.reviewed_at, p.review_remark, p.email_sent_at, p.created_at, p.profile_ids
  FROM employee_promotions p
  JOIN employees e ON e.id = p.employee_id
  LEFT JOIN users r ON r.id = p.requested_by_user_id
  LEFT JOIN users v ON v.id = p.reviewed_by
  LEFT JOIN employees om ON om.id = p.old_manager_id
  LEFT JOIN employees nm ON nm.id = p.new_manager_id`;
const publicRow = ({ profile_ids, ...row }) => row; // eslint-disable-line no-unused-vars

const historyOf = async (person) => (await query(
  `${PROMOTIONS_SQL} WHERE p.employee_id = ANY($1::uuid[]) OR p.profile_ids && $1::uuid[] ORDER BY p.created_at DESC LIMIT 10`, [person.ids]
)).rows.map(publicRow);

/** What the form shows about the employee. */
const describePerson = async (person) => {
  const [performance, history] = await Promise.all([loadPerformance([{ key: person.id, ids: person.ids }]), historyOf(person)]);
  return {
    employee: {
      id: person.id, code: person.code, full_name: person.full_name, designation: person.designation, department: person.department, joining_date: person.joining_date, salary: person.salary,
      rank: rankOf(levelOf(person.designation, person.hierarchy?.hierarchy_level))
    },
    performance: performance.get(person.id), history, has_pending: history.some((h) => h.status === 'PENDING'), designations: DESIGNATIONS
  };
};

const requireOwn = async (user) => {
  const id = await ownEmployeeId(user);
  const person = id ? await loadPerson(id) : null;
  if (!person) throw fail('Employee profile not found', 404);
  if (person.status !== 'ACTIVE') throw fail('Only active employees can request a promotion', 403);
  return person;
};

const getOwn = async (user) => {
  const person = await requireOwn(user);
  return { ...(await describePerson(person)), eligibility: getEligibility(person.joining_date) };
};

/** Active staff the requester can promote, one entry per person. */
const listPeople = async (user, { search = '' } = {}) => {
  const requester = await loadRequester(user);
  const [year, month] = todayIst().split('-').map(Number);
  const params = [year, month, requester.ownIds, `%${String(search).trim().replace(/[\\%_]/g, '\\$&')}%`];
  const persons = (n) => `SELECT ${PERSON_KEY_SQL} FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = ANY($${n}::uuid[])`;
  const team = requester.teamIds ? `AND x.person IN (${persons(params.push(requester.teamIds))})` : '';
  const { rows } = await query(`
    SELECT x.id, x.full_name, x.code, t.designation,
      EXISTS (SELECT 1 FROM employee_promotions p WHERE p.status = 'PENDING' AND (p.employee_id = x.id OR x.id = ANY(p.profile_ids))) AS has_pending
    FROM ${PAYROLL_TARGETS_SQL} JOIN employees t ON t.id = x.id
    WHERE (x.full_name ILIKE $4 OR x.code ILIKE $4) AND x.person NOT IN (${persons(3)}) ${team}
    ORDER BY x.full_name, x.code LIMIT ${PEOPLE_LIMIT + 1}
  `, params);
  return { rows: rows.slice(0, PEOPLE_LIMIT), has_more: rows.length > PEOPLE_LIMIT };
};

/** Active supervisors a promoted employee can report to. rank: position in the sales hierarchy. */
const listManagers = async (person) => {
  const { rows } = await query(`
    SELECT e.id, e.full_name, e.employee_id AS code, e.designation, h.hierarchy_level FROM employees e
    LEFT JOIN LATERAL (SELECT hierarchy_level FROM employee_hierarchy WHERE employee_id = e.id AND is_active = true ORDER BY assigned_at DESC NULLS LAST LIMIT 1) h ON true
    WHERE COALESCE(e.employee_status::text, 'ACTIVE') = 'ACTIVE' AND NOT (e.id = ANY($1::uuid[])) ORDER BY e.full_name
  `, [person.ids]);
  return rows.map(({ hierarchy_level: saved, ...m }) => ({ ...m, rank: rankOf(levelOf(m.designation, saved)) })).filter((m) => m.rank > 0);
};

const getPerson = async (user, employeeId) => {
  const requester = await loadRequester(user);
  const person = await loadPerson(employeeId);
  requireAllowed(requester, person);
  const [details, managers] = await Promise.all([describePerson(person), listManagers(person)]);
  return { ...details, managers, manager_id: supervisorOf(person.hierarchy) };
};

const listRaised = async (user) => (await query(
  `${PROMOTIONS_SQL} WHERE p.requested_by_user_id = $1 AND p.requester_role <> 'EMPLOYEE' ORDER BY p.created_at DESC LIMIT 20`, [user.id]
)).rows.map(publicRow);

const countPending = async () => (await query(`SELECT COUNT(*)::int AS n FROM employee_promotions WHERE status = 'PENDING'`)).rows[0].n;

const listAll = async ({ status = '', search = '', page = 1 } = {}) => {
  const params = [`%${String(search).trim().replace(/[\\%_]/g, '\\$&')}%`];
  const where = `WHERE (e.full_name ILIKE $1 OR e.employee_id ILIKE $1)`;
  const { rows: totals } = await query(`SELECT p.status, COUNT(*)::int AS n FROM employee_promotions p JOIN employees e ON e.id = p.employee_id ${where} GROUP BY 1`, params);
  const counts = Object.fromEntries(STATUSES.map((s) => [s, totals.find((t) => t.status === s)?.n || 0]));
  counts.ALL = STATUSES.reduce((sum, s) => sum + counts[s], 0);
  const wanted = STATUSES.includes(String(status).toUpperCase()) ? String(status).toUpperCase() : null;
  const total = counts[wanted || 'ALL'];
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(totalPages, Math.max(1, parseInt(page, 10) || 1));
  const { rows } = await query(`${PROMOTIONS_SQL} ${where}${wanted ? ` AND p.status = $${params.push(wanted)}` : ''}
    ORDER BY (p.status = 'PENDING') DESC, p.created_at DESC, p.id LIMIT ${PAGE_SIZE} OFFSET ${(current - 1) * PAGE_SIZE}`, params);
  const performance = await loadPerformance(rows.map((r) => ({ key: r.id, ids: r.profile_ids.length ? r.profile_ids : [r.employee_id] })));
  return { rows: rows.map((r) => ({ ...publicRow(r), performance: performance.get(r.id) })), counts, page: current, total, total_pages: totalPages };
};

// ── Requests ──────────────────────────────────────────────────────────────────

/** Checks the form against what the employee has now. */
const readProposal = (body = {}, person, { needsReason }) => {
  const designation = String(body.new_designation || '').trim().replace(/\s+/g, ' ');
  if (designation.length < 2 || designation.length > 60 || !/^[\p{L}\p{N}][\p{L}\p{N} .,&()/'-]*$/u.test(designation)) throw fail('Please enter the new designation (2 to 60 letters)');
  const sent = String(body.new_salary ?? '').trim();
  const salary = sent === '' ? null : round2(sent);
  if (salary !== null && !(salary > 0 && salary <= MAX_SALARY)) throw fail('Please enter a valid new salary');
  if (salary !== null && person.salary - salary >= 0.01) throw fail(`The new salary cannot be lower than the current salary (₹${person.salary.toLocaleString('en-IN')})`);
  const day = String(body.effective_date || '').trim();
  if (!isDay(day)) throw fail('Please choose the effective date');
  if (Math.abs(dayNumber(day) - dayNumber(todayIst())) > 366) throw fail('The effective date can be at most one year away');
  if (person.joining_date && day < person.joining_date) throw fail('The effective date cannot be before the joining date');
  const justification = String(body.justification || '').trim();
  if (needsReason && justification.length < 10) throw fail('Please write a justification (at least 10 letters)');
  if (justification.length > 1000) throw fail('The justification can have at most 1000 letters');
  const proposal = { new_designation: designation, new_salary: salary, effective_date: day, justification: justification || null, new_manager_id: String(body.new_manager_id || '').trim() || null };
  requireChange(proposal, person);
  return proposal;
};

const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const requireChange = (proposal, person) => {
  const raised = proposal.new_salary !== null && proposal.new_salary - person.salary >= 0.01;
  if (sameText(proposal.new_designation, person.designation) && !raised) throw fail('Nothing would change: choose another designation or a higher salary');
};

/** The new supervisor as { id, level, hierarchy }, or null when none was chosen. */
const loadNewManager = async (managerId, person, newDesignation, db = query) => {
  if (!managerId) return null;
  const manager = await loadPerson(managerId, db);
  if (!manager || manager.status !== 'ACTIVE') throw fail('The new reporting manager is not an active employee');
  if (manager.ids.some((id) => person.ids.includes(id))) throw fail('An employee cannot report to themselves');
  const level = levelOf(manager.designation, manager.hierarchy?.hierarchy_level);
  if (rankOf(level) < 1 || rankOf(level) <= rankOf(levelOf(newDesignation))) throw fail('The new reporting manager must have a higher position than the new designation');
  const above = LEVELS.map((l) => l.column && manager.hierarchy?.[l.column]).filter(Boolean).map(String);
  if (above.some((id) => person.ids.includes(id))) throw fail(`${manager.full_name} reports to this employee. Change that in Team Hierarchy first.`);
  return { id: String(managerId), level, hierarchy: manager.hierarchy };
};

const insertPromotion = async (db, person, proposal, user, role) => {
  const { rows: pending } = await db(`SELECT 1 FROM employee_promotions WHERE status = 'PENDING' AND (employee_id = ANY($1::uuid[]) OR profile_ids && $1::uuid[]) LIMIT 1`, [person.ids]);
  if (pending.length) throw fail(ALREADY_PENDING, 409);
  const hike = calculateHike(person.salary, proposal.new_salary ?? person.salary);
  try {
    const { rows: [row] } = await db(`
      INSERT INTO employee_promotions (employee_id, requested_by_user_id, requester_role, old_designation, new_designation, old_salary, new_salary, hike_amount, hike_percentage,
        old_manager_id, new_manager_id, effective_date, justification, profile_ids)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::date, $13, $14::uuid[]) RETURNING id
    `, [person.id, user.id, role, person.designation, proposal.new_designation, person.salary, proposal.new_salary ?? person.salary, hike.amount, hike.percentage,
      supervisorOf(person.hierarchy), proposal.new_manager_id, proposal.effective_date, proposal.justification, person.ids]);
    return row.id;
  } catch (err) {
    if (err.code === '23505') throw fail(ALREADY_PENDING, 409);
    throw err;
  }
};

const requestOwn = async (user, body) => {
  const person = await requireOwn(user);
  const eligibility = getEligibility(person.joining_date);
  if (!eligibility.eligible) throw fail(eligibility.message, 403);
  const proposal = { ...readProposal(body, person, { needsReason: true }), new_manager_id: null };
  const id = await insertPromotion(query, person, proposal, user, 'EMPLOYEE');
  await logAction(user, 'PROMOTION_REQUESTED', id, { employee_id: person.id, by: 'EMPLOYEE' });
  return { id, message: 'Your promotion request was sent. The Super Admin will review it.' };
};

const requestForOther = async (user, body = {}) => {
  const requester = await loadRequester(user);
  if (requester.role === 'SUPER_ADMIN') throw fail('Use Direct Promote instead of a request');
  const person = await loadPerson(body.employee_id);
  requireAllowed(requester, person);
  if (person.status !== 'ACTIVE') throw fail('Only active employees can be promoted');
  const proposal = readProposal(body, person, { needsReason: true });
  await loadNewManager(proposal.new_manager_id, person, proposal.new_designation);
  const id = await insertPromotion(query, person, proposal, user, requester.role);
  await logAction(user, 'PROMOTION_REQUESTED', id, { employee_id: person.id, by: requester.role });
  return { id, message: `The promotion request for ${person.full_name} was sent to the Super Admin.` };
};

// ── Approval ──────────────────────────────────────────────────────────────────

/** Saves level and supervisors as the new active row; the old row stays as history. Nothing to do: no new manager and the same level. */
const saveHierarchy = async (db, person, newDesignation, manager, actor) => {
  const current = person.hierarchy;
  const level = levelOf(newDesignation) || current?.hierarchy_level || 'STAFF';
  if (!manager && (!current || level === current.hierarchy_level)) return;
  const above = { ...(manager ? manager.hierarchy : current) };
  LEVELS.forEach(({ level: l, column }, rank) => {
    if (!column) return;
    if (manager && l === manager.level) above[column] = manager.id;
    else if (rank <= rankOf(level) || (manager && rank < rankOf(manager.level))) above[column] = null; // nobody reports to the own or a lower level
  });
  await db(`UPDATE employee_hierarchy SET is_active = false WHERE employee_id = ANY($1::uuid[]) AND is_active = true`, [person.ids]);
  await db(`
    INSERT INTO employee_hierarchy (employee_id, branch_head_id, senior_manager_id, manager_id, team_leader_id, hierarchy_level, assigned_by, is_active)
    VALUES ($1, $2, $3, $4, $5, $6, $7, true)
  `, [person.id, above.branch_head_id || null, above.senior_manager_id || null, above.manager_id || null, above.team_leader_id || null, level, actor.id]);
};

/** Saves an approved promotion inside the caller's transaction. promotionId: a PENDING row locked or created in it. */
const applyPromotion = async (db, promotionId, person, actor, remark) => {
  const { rows: [p] } = await db(`SELECT *, new_salary::float AS new_salary, TO_CHAR(effective_date, 'YYYY-MM-DD') AS effective_day FROM employee_promotions WHERE id = $1`, [promotionId]);
  if (person.status !== 'ACTIVE') throw fail(`${person.full_name} is not an active employee`, 409);
  // The salary or designation may have changed since the request
  const newSalary = Number(p.new_salary) > 0 ? p.new_salary : person.salary;
  if (person.salary - newSalary >= 0.01) throw fail(`The current salary (₹${person.salary.toLocaleString('en-IN')}) is now higher than the requested one. Reject this request and promote directly.`, 409);
  requireChange({ new_designation: p.new_designation, new_salary: newSalary }, person);
  const { rows: [later] } = await db(`
    SELECT TO_CHAR(MAX(effective_date), 'DD-MM-YYYY') AS day FROM employee_promotions
    WHERE status = 'APPROVED' AND (employee_id = ANY($1::uuid[]) OR profile_ids && $1::uuid[]) AND effective_date > $2::date
  `, [person.ids, p.effective_day]);
  if (later?.day) throw fail(`${person.full_name} already has a promotion effective ${later.day}. The new one cannot be earlier.`, 409);
  const manager = await loadNewManager(p.new_manager_id, person, p.new_designation, db);

  await db(`UPDATE employees SET designation = $2, updated_at = NOW() WHERE id = ANY($1::uuid[])`, [person.ids, p.new_designation]);
  await db(`UPDATE employee_joining_details SET designation = $2, updated_at = NOW() WHERE employee_id = ANY($1::uuid[])`, [person.ids, p.new_designation]); // shown first in the profile
  // The login only has a designation for some staff. It decides what they may open, so it follows only when it was the same.
  await db(`
    UPDATE users u SET designation = $2 FROM employees e
    WHERE e.id = ANY($1::uuid[]) AND u.id = e.user_id AND LOWER(TRIM(u.designation)) = LOWER(TRIM($3::text))
  `, [person.ids, p.new_designation, person.designation || '']);

  const hike = calculateHike(person.salary, newSalary);
  if (hike.amount >= 0.01) {
    await db(`UPDATE employees SET offered_salary = $2, annual_ctc = $3, updated_at = NOW() WHERE id = $1`, [person.id, newSalary, Math.round(newSalary * 12)]);
    await saveSalaryStructure(db, person.id, newSalary, actor.id);
    await saveSalaryCopies(db, person.id, newSalary);
  }
  await saveHierarchy(db, person, p.new_designation, manager, actor);

  // The figures of the moment of approval, so the record, the email and the old payrolls agree
  await db(`
    UPDATE employee_promotions SET status = 'APPROVED', reviewed_by = $2, reviewed_at = NOW(), review_remark = $3, employee_id = $4, old_designation = $5, old_salary = $6, new_salary = $7,
      hike_amount = $8, hike_percentage = $9, old_manager_id = $10, old_hierarchy = $11, profile_ids = $12::uuid[]
    WHERE id = $1
  `, [promotionId, actor.id, remark, person.id, person.designation, person.salary, newSalary, hike.amount, hike.percentage, supervisorOf(person.hierarchy),
    person.hierarchy ? JSON.stringify(person.hierarchy) : null, person.ids]);
  return {
    id: promotionId, code: person.code, full_name: person.full_name, old_designation: person.designation, new_designation: p.new_designation, old_salary: person.salary, new_salary: newSalary,
    hike_amount: hike.amount, hike_percentage: hike.percentage, effective_date: p.effective_day
  };
};

const inTransaction = async (work) => {
  await ensureSalaryCtcColumns();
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

/** Locks the person (also against a payroll approval at the same moment), then reads what is saved now. */
const lockPerson = async (db, employeeId) => {
  const ids = await resolveLinkedIncentiveEmployeeIds(employeeId, db);
  for (const id of [...ids].sort()) await lockSalary(db, id, { exclusive: true });
  await db(`SELECT id FROM employees WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [ids]);
  return loadPerson(employeeId, db);
};

/** After the promotion is saved: payrolls and email. Returns the message for the screen. */
const finish = async (person, saved, actor, action) => {
  await logAction(actor, action, saved.id, {
    employee_code: saved.code, old_designation: saved.old_designation, new_designation: saved.new_designation, old_salary: saved.old_salary, new_salary: saved.new_salary, effective_date: saved.effective_date
  });
  const notes = [`${saved.full_name} is now ${saved.new_designation}.`];
  await Promise.all(person.ids.map((id) => cache.del(`employee:profile:${id}`))).catch(() => {});
  try {
    const { recalculated, failed } = await payroll.recalculatePendingPayrolls(person.ids, { from: saved.effective_date });
    if (recalculated) notes.push(`Pending payrolls calculated again: ${recalculated}.`);
    if (failed) notes.push(`Payrolls not calculated: ${failed}. Please generate them again.`);
  } catch (err) {
    logger.error(`[PROMOTION] pending payrolls of ${saved.code} were not calculated again: ${err.message}`);
    notes.push('The pending payrolls could not be calculated again. Please generate them again.');
  }
  const emailSent = await sendPromotionEmail(person.email, saved);
  if (emailSent) await query(`UPDATE employee_promotions SET email_sent_at = NOW() WHERE id = $1`, [saved.id]).catch((err) => logger.error(`[PROMOTION] email time not saved: ${err.message}`));
  notes.push(emailSent ? 'The congratulations email was sent.' : 'The congratulations email could not be sent.');
  return { id: saved.id, email_sent: emailSent, message: notes.join(' ') };
};

const lockPending = async (db, id) => {
  const { rows: [p] } = await db(`SELECT id, employee_id, status FROM employee_promotions WHERE id = $1 FOR UPDATE`, [id]);
  if (!p) throw fail('Promotion request not found', 404);
  if (p.status !== 'PENDING') throw fail(`This request is already ${p.status.toLowerCase()}`, 409);
  return p;
};

const readRemark = (body) => String(body?.remark || '').trim().slice(0, 1000) || null;

const approve = async (actor, id, body) => {
  let person;
  const saved = await inTransaction(async (db) => {
    const { employee_id: employeeId } = await lockPending(db, id);
    person = await lockPerson(db, employeeId);
    return applyPromotion(db, id, person, actor, readRemark(body));
  });
  return finish(person, saved, actor, 'PROMOTION_APPROVED');
};

const promoteDirectly = async (actor, body = {}) => {
  let person;
  const saved = await inTransaction(async (db) => {
    person = body.employee_id ? await lockPerson(db, body.employee_id) : null;
    if (!person) throw fail('Employee not found', 404);
    const proposal = readProposal(body, person, { needsReason: false });
    const id = await insertPromotion(db, person, proposal, actor, 'SUPER_ADMIN');
    return applyPromotion(db, id, person, actor, readRemark(body));
  });
  return finish(person, saved, actor, 'PROMOTION_DIRECT');
};

const reject = async (actor, id, body) => {
  const remark = readRemark(body);
  if (!remark) throw fail('Please write why the request is rejected');
  await inTransaction(async (db) => {
    await lockPending(db, id);
    await db(`UPDATE employee_promotions SET status = 'REJECTED', reviewed_by = $2, reviewed_at = NOW(), review_remark = $3 WHERE id = $1`, [id, actor.id, remark]);
  });
  await logAction(actor, 'PROMOTION_REJECTED', id, { remark });
  return { id, message: 'The promotion request was rejected.' };
};

module.exports = {
  getEligibility, calculateHike, getOwn, requestOwn, listPeople, getPerson, requestForOther, listRaised, listAll, countPending, approve, reject, promoteDirectly
};
