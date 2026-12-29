/**
 * Monthly Top Performers: sales staff ranked by counted cards ÷ monthly target.
 *
 * Counts and targets are those of calculateEmployeeMonth (designation-incentive.service.js), read for everybody at once
 * instead of person by person. test_top_performers.js checks that both give the same numbers.
 *  - Card: APPROVED + App File YES, not declined by the bank, in the India-time month. A plan counts only cards inside its dates.
 *  - Target: the main products of the person's incentive plan, else the older bank + designation rules. Cross-sale has no target.
 *  - TL / Manager / Senior Manager: own + team cards.
 *  - No limit at 100%. Nobody without a counted card or without a target is listed.
 * Read only.
 */
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const cache = require('../../services/cache.service');
const { getSignedDownloadUrl } = require('../../services/aws/s3.service');
const incentiveRules = require('../../utils/helpers/employeeIncentiveRules');
const { matchBankIdsByDepartment } = require('../../utils/helpers/departmentBank');
const { OFFERED_SALARY_SQL, CANDIDATE_SALARY_SQL } = require('../../utils/helpers/salaryProfile');
const calc = require('../../utils/helpers/designationIncentiveCalc');
const { PLAN_ITEMS_SQL, loadDesignationRules } = require('./designation-incentive.service');

const CACHE_SECONDS = 10 * 60;
const PHOTO_LINK_SECONDS = 24 * 60 * 60;
const LISTS = [['tc', 'TC', 20], ['tl', 'TL', 5], ['manager', 'MANAGER', 5], ['senior_manager', 'SENIOR_MANAGER', 5]];
const SUPERVISOR_COLUMN = { TL: 'team_leader_id', MANAGER: 'manager_id', SENIOR_MANAGER: 'senior_manager_id' };

const lower = (value) => String(value).toLowerCase();
const currentMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
/** Rows by the values of keysOf(row). */
const indexBy = (rows, keysOf) => {
  const map = new Map();
  for (const row of rows) {
    for (const key of new Set(keysOf(row).filter(Boolean))) map.set(key, [...(map.get(key) || []), row]);
  }
  return (key) => map.get(key) || [];
};

const loadStaff = async () => (await query(`
  SELECT e.id::text AS id, e.user_id::text AS user_id, e.full_name, e.designation, to_jsonb(e)->>'profile_photo_url' AS profile_photo_url, e.created_at,
    e.department AS own_department, COALESCE(NULLIF(TRIM(e.department), ''), to_jsonb(u)->>'department') AS department,
    COALESCE(e.offered_salary, 0) > 0 AS has_salary, UPPER(COALESCE(e.employee_status::text, 'ACTIVE')) AS status, COALESCE(to_jsonb(e)->>'is_active', 'true') = 'true' AS is_active,
    NULLIF(TRIM(COALESCE(e.employee_id, '')), '') AS code,
    RIGHT(CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(e.mobile_number, ''), '[^0-9]', '', 'g')) >= 10
      THEN REGEXP_REPLACE(e.mobile_number, '[^0-9]', '', 'g')
      ELSE REGEXP_REPLACE(COALESCE(u.mobile, ''), '[^0-9]', '', 'g') END, 10) AS mobile,
    ARRAY_REMOVE(ARRAY[NULLIF(LOWER(TRIM(e.email_id::text)), ''), NULLIF(LOWER(TRIM(u.email::text)), '')], NULL) AS emails
  FROM employees e LEFT JOIN users u ON u.id = e.user_id
`)).rows;

/** The profiles of the same person, as in resolveLinkedIncentiveEmployeeIds, their own one first. */
const linkedProfiles = (staff) => {
  const phone = (p) => (p.mobile.length === 10 ? p.mobile : null);
  const keysOf = (p) => [p.user_id && `u:${p.user_id}`, p.code && `c:${p.code}`, phone(p) && `m:${phone(p)}`, ...p.emails.map((e) => `e:${e}`)];
  const byKey = indexBy(staff, keysOf);
  return (me) => {
    const found = new Set([me]);
    for (const key of keysOf(me).filter(Boolean)) {
      for (const other of byKey(key)) {
        // Two different mobiles are two people, even with the same email
        const otherPerson = key.startsWith('e:') && phone(me) && phone(other) && phone(me) !== phone(other);
        if (other.status !== 'TERMINATED' && !otherPerson) found.add(other);
      }
    }
    return [...found];
  };
};

/** The plan of a person: the one that names the person, else the one for the whole designation (as loadPlan). */
const loadPlans = async (start, end) => {
  const { rows: [table] } = await query(`SELECT to_regclass('public.incentive_plan_employees') IS NOT NULL AS ok`);
  if (!table?.ok) return () => null;
  const { rows } = await query(`
    SELECT p.designation, p.applies_to, TO_CHAR(p.effective_from, 'YYYY-MM-DD') AS effective_from, TO_CHAR(p.effective_to, 'YYYY-MM-DD') AS effective_to, ${PLAN_ITEMS_SQL},
      ARRAY(SELECT pe.employee_id::text FROM incentive_plan_employees pe WHERE pe.plan_id = p.id) AS employee_ids
    FROM incentive_plans p
    WHERE p.status = 'ACTIVE' AND p.effective_from <= $2::date AND p.effective_to >= $1::date
    ORDER BY (p.applies_to = 'SELECTED') DESC, p.effective_from DESC, p.updated_at DESC
  `, [start, end]);
  return (role, ids) => rows.find((p) => p.designation === role && (p.applies_to === 'ALL' || p.employee_ids.some((id) => ids.has(id)))) || null;
};

/** Every counted card of the month: { owner, submitter, bank_id, day }. The first conditions keep the bank check to a few rows. */
const loadCards = async (start, end) => (await query(`
  SELECT app.id, app.employee_id::text AS owner, app.submitted_by::text AS submitter, LOWER(COALESCE(p.bank_id, app.bank_id)::text) AS bank_id,
    TO_CHAR((${incentiveRules.INCENTIVE_MONTH_TS_SQL}) AT TIME ZONE '${incentiveRules.IST}', 'YYYY-MM-DD') AS day
  FROM applications app
  LEFT JOIN products p ON p.id = app.product_id
  LEFT JOIN physical_application_details pd ON pd.application_id = app.id
  CROSS JOIN LATERAL (SELECT to_jsonb(app) AS j, to_jsonb(pd) AS pj) r
  WHERE app.status = 'approved' AND LOWER(TRIM(app.app_file_generated::text)) = 'yes'
    AND (app.approved_at IS NULL OR app.approved_at >= $1::date::timestamp AT TIME ZONE '${incentiveRules.IST}')
    AND ${incentiveRules.INCENTIVE_MONTH_TS_SQL} >= $1::date::timestamp AT TIME ZONE '${incentiveRules.IST}'
    AND ${incentiveRules.INCENTIVE_MONTH_TS_SQL} < ($2::date + 1)::timestamp AT TIME ZONE '${incentiveRules.IST}'
    AND COALESCE(${incentiveRules.DUMP_BUCKET_SQL}, '') <> 'rejected'
`, [start, end])).rows;

/** Monthly salary per profile, with the source order of loadEmployeeIncentiveRules: offered, candidate, structure. */
const loadSalaries = async (ids) => {
  if (!ids.length) return () => 0;
  const { rows } = await query(`
    SELECT id, source, gross::float AS gross FROM (
      SELECT e.id::text AS id, CASE WHEN e.offered_salary > 0 THEN 0 WHEN ${CANDIDATE_SALARY_SQL} > 0 THEN 1 ELSE 2 END AS source,
        COALESCE(${OFFERED_SALARY_SQL}, (
          SELECT COALESCE(s.basic, 0) + COALESCE(s.da, 0) + COALESCE(s.hra, 0) + COALESCE(s.conveyance, 0) + COALESCE(s.medical_allowance, 0) + COALESCE(s.special_allowance, 0) + COALESCE(s.other_fixed_allowance, 0)
          FROM employee_salary_structures s WHERE s.employee_id = e.id AND s.is_active = true ORDER BY s.effective_from DESC LIMIT 1)) AS gross
      FROM employees e WHERE e.id = ANY($1::uuid[])
    ) x WHERE gross > 0 ORDER BY source, id
  `, [ids]);
  return (person) => {
    const own = rows.filter((r) => person.ids.has(r.id));
    const best = own.filter((r) => r.source === own[0].source);
    return (best.find((r) => r.id === person.id) || best[0])?.gross || 0;
  };
};

/** A new link to the photo, or null: the page then shows the person icon. */
const photoLink = async (stored) => {
  if (!stored) return null;
  try {
    const key = /^https?:\/\//i.test(stored) ? decodeURIComponent(new URL(stored).pathname) : stored;
    return await getSignedDownloadUrl(key.replace(/^\//, ''), PHOTO_LINK_SECONDS);
  } catch (err) {
    logger.warn(`[TOP PERFORMERS] photo link failed: ${err.message}`);
    return null;
  }
};

/** Everybody with a counted card and a target in the month ('YYYY-MM'), best first. */
const rankPerformers = async (month) => {
  const { start, end } = incentiveRules.monthRange(...month.split('-'));
  const [staff, planOf, olderRuleOf, cards, { rows: hierarchy }, { rows: assignments }] = await Promise.all([
    loadStaff(), loadPlans(start, end), loadDesignationRules(start, end, query), loadCards(start, end),
    query(`SELECT employee_id::text AS employee_id, hierarchy_level, team_leader_id::text AS team_leader_id, manager_id::text AS manager_id, senior_manager_id::text AS senior_manager_id
      FROM employee_hierarchy WHERE is_active = true ORDER BY assigned_at DESC NULLS LAST`),
    query(`SELECT employee_id::text AS employee_id, LOWER(bank_id::text) AS bank_id FROM employee_bank_assignments`)
  ]);
  const linkedOf = linkedProfiles(staff);
  const byId = new Map(staff.map((p) => [p.id, p]));
  const sameLogin = indexBy(staff, (p) => [p.user_id && `u:${p.user_id}`, p.code && `c:${p.code}`]);
  const placesOf = indexBy(hierarchy, (h) => [h.employee_id]);
  const banksOf = indexBy(assignments, (a) => [a.employee_id]);
  const cardsOfOwner = indexBy(cards, (c) => [c.owner]);
  // A card belongs to its employee, else to the person who submitted it
  const cardsOfSubmitter = indexBy(cards.filter((c) => !c.owner), (c) => [c.submitter]);
  const departmentBanks = new Map();
  for (const name of new Set(staff.flatMap((p) => [p.department, p.own_department]).filter(Boolean))) {
    departmentBanks.set(name, await matchBankIdsByDepartment(name));
  }
  const assignedBanks = (profiles, departments) => [
    ...profiles.flatMap((p) => banksOf(p.id).map((a) => a.bank_id)), ...departments.flatMap((d) => departmentBanks.get(d) || [])
  ];

  // One entry per person: the profile with the salary, else the one with the login, else the oldest
  const active = staff.filter((p) => p.status === 'ACTIVE' && p.is_active)
    .sort((a, b) => b.has_salary - a.has_salary || !!b.user_id - !!a.user_id || new Date(a.created_at || 0) - new Date(b.created_at || 0) || a.id.localeCompare(b.id));
  const listed = new Set();
  const people = [];
  for (const me of active) {
    if (listed.has(me.id)) continue;
    const profiles = linkedOf(me);
    const place = placesOf(me.id)[0] || hierarchy.find((h) => profiles.some((p) => p.id === h.employee_id));
    const role = calc.designationCode(me.designation, place?.hierarchy_level);
    if (!role) continue;
    profiles.forEach((p) => listed.add(p.id));
    const ids = new Set(profiles.map((p) => p.id));

    const team = new Set();
    if (role !== 'TC') {
      for (const { employee_id: memberId } of hierarchy.filter((h) => ids.has(h[SUPERVISOR_COLUMN[role]]))) {
        const member = byId.get(memberId);
        if (!member) continue;
        [member, ...(member.user_id ? sameLogin(`u:${member.user_id}`) : []), ...(member.code ? sameLogin(`c:${member.code}`) : [])]
          .filter((p) => !ids.has(p.id)).forEach((p) => team.add(p));
      }
    }
    const plan = planOf(role, ids);
    const rules = plan ? plan.products.map((rule) => ({ bankId: lower(rule.bank_id), rule }))
      : [...new Set([...assignedBanks(profiles, [me.department]), ...assignedBanks([...team], [...team].map((p) => p.own_department))])]
        .map((bankId) => ({ bankId, rule: olderRuleOf(bankId, role) })).filter((r) => r.rule);
    if (rules.length) people.push({ ...me, ids, profiles, role, plan, rules, everyone: [...profiles, ...team] });
  }

  const salaryBased = people.filter((p) => p.rules.some(({ rule }) => rule.target_type === 'SALARY_BASED'));
  const salaryOf = await loadSalaries([...new Set(salaryBased.flatMap((p) => [...p.ids]))]);
  return people.map((person) => {
    const salary = salaryBased.includes(person) ? salaryOf(person) : 0;
    const own = new Map([
      ...person.everyone.flatMap((p) => cardsOfOwner(p.id)),
      ...person.everyone.flatMap((p) => (p.user_id ? cardsOfSubmitter(p.user_id) : []))
    ].filter((c) => !person.plan || (c.day >= person.plan.effective_from && c.day <= person.plan.effective_to)).map((c) => [c.id, c]));
    let count = 0;
    let target = 0;
    for (const { bankId, rule } of person.rules) {
      const bank = calc.calculateBank(rule, [], salary);
      // Without a salary, or with a salary below the divisor, this bank has no target to measure against
      if (bank.ineligible || !(bank.target > 0)) continue;
      target += bank.target;
      count += [...own.values()].filter((c) => c.bank_id === bankId).length;
    }
    return { person, role: person.role, count, target };
  }).filter((r) => r.count > 0 && r.target > 0)
    .sort((a, b) => b.count / b.target - a.count / a.target || b.count - a.count || String(a.person.full_name).localeCompare(String(b.person.full_name)));
};

const buildTopPerformers = async (month) => {
  const ranked = await rankPerformers(month);
  const data = { month };
  for (const [key, role, limit] of LISTS) {
    data[key] = await Promise.all(ranked.filter((r) => r.role === role).slice(0, limit).map(async ({ person, count, target }, index) => ({
      rank: index + 1, full_name: person.full_name, employee_code: person.code, designation: person.designation,
      approved_cards: count, target_count: target, achievement_percentage: Math.round((count / target) * 10000) / 100,
      profile_photo_url: await photoLink(person.profiles.find((p) => p.profile_photo_url)?.profile_photo_url)
    })));
  }
  return data;
};

const running = new Map();
/** The lists of the current month in India. Calculated at most once in 10 minutes, also when many dashboards open together. */
const getTopPerformers = async () => {
  const month = currentMonth();
  const key = `top-performers:v1:${month}`;
  const saved = await cache.get(key);
  if (saved) return saved;
  if (!running.has(key)) {
    running.set(key, buildTopPerformers(month)
      .then(async (data) => { await cache.set(key, data, CACHE_SECONDS); return data; })
      .finally(() => running.delete(key)));
  }
  return running.get(key);
};

/** GET handler of the employee dashboard and of the Super Admin overview. */
const sendTopPerformers = async (req, res, next) => {
  try {
    res.json({ success: true, data: await getTopPerformers() });
  } catch (err) {
    next(err);
  }
};

module.exports = { rankPerformers, buildTopPerformers, getTopPerformers, sendTopPerformers, currentMonth };
