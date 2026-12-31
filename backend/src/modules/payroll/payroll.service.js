const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');
const { resolveCompany, DEFAULT_COMPANY_NAME } = require('./companies');
const { isGoLiveMonth, goLiveMonth, monthKey, designationCode } = require('../../utils/helpers/designationIncentiveCalc');
const { PERSON_KEY_SQL } = require('../../utils/helpers/attendanceSql');
const { resolveLinkedIncentiveEmployeeIds } = require('../../utils/helpers/employeeIncentiveRules');
const {
  PAYROLL_TARGETS_SQL, OFFERED_SALARY_SQL, payrollProfile, splitSalary, salaryOfPayroll, isSalaryOutdated, findOfferedSalary, backfillOfferedSalaries
} = require('../../utils/helpers/salaryProfile');
const { salaryResolver } = require('../../utils/helpers/promotionHistory');
const { logAction } = require('../admin/audit.service');
const cache = require('../../services/cache.service');
const designationIncentives = require('../incentives/designation-incentive.service');

// ── Config helpers (system_config with defaults) ──────────────────────────────
async function getPayrollConfig() {
  let rows = [];
  try {
    const res = await query(
      `SELECT config_key, config_value FROM system_config WHERE config_key LIKE 'payroll_%'`
    );
    rows = res.rows;
  } catch (e) {
    logger.warn(`[PAYROLL] system_config unavailable, using defaults: ${e.message}`);
  }
  const map = {};
  rows.forEach((r) => { map[r.config_key] = r.config_value; });
  const num = (k, d) => {
    const v = parseFloat(map[k]);
    return Number.isFinite(v) ? v : d;
  };
  return {
    minSalary: num('payroll_min_salary_for_statutory', 16000),
    pfRate: num('payroll_pf_rate', 0.12),
    pfCeiling: num('payroll_pf_wage_ceiling', 15000),
    epfEmployerRate: num('payroll_epf_employer_rate', 0.0367),
    epsEmployerRate: num('payroll_eps_employer_rate', 0.0833),
    esiEmployeeRate: num('payroll_esi_employee_rate', 0.0075),
    esiEmployerRate: num('payroll_esi_employer_rate', 0.0325),
    esiCeiling: num('payroll_esi_wage_ceiling', 21000),
    professionalTax: num('payroll_professional_tax', 200),
    ptPolicy: String(map.payroll_pt_policy || 'MAHARASHTRA').toUpperCase(),
    lateFine: num('payroll_late_fine_per_day', 50),
    workingDaysType: String(map.payroll_working_days_type || 'MON_SAT').toUpperCase(),
    standardDailyHours: num('payroll_standard_daily_hours', 8)
  };
}

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

function monthRange(year, month) {
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end, lastDay };
}

// Working days policy: MON_SAT (default), CALENDAR, or FIXED_30, prorated from joining_date if mid-month
function countWorkingDays(year, month, joiningDate = null, policy = 'MON_SAT') {
  const { lastDay } = monthRange(year, month);
  const join = joiningDate ? new Date(joiningDate) : null;
  const joinMidnight = join && !Number.isNaN(join.getTime())
    ? new Date(join.getFullYear(), join.getMonth(), join.getDate())
    : null;

  if (policy === 'FIXED_30') {
    if (!joinMidnight || joinMidnight <= new Date(year, month - 1, 1)) return 30;
    if (joinMidnight.getFullYear() === year && joinMidnight.getMonth() === month - 1) {
      return Math.max(0, 30 - (joinMidnight.getDate() - 1));
    }
    return 0;
  }

  let count = 0;
  for (let d = 1; d <= lastDay; d++) {
    const date = new Date(year, month - 1, d);
    if (joinMidnight && date < joinMidnight) continue;
    if (policy === 'CALENDAR' || date.getDay() !== 0) count++;
  }
  return count;
}

// Maharashtra Professional Tax slabs (including February ₹300)
function computeProfessionalTax(grossEarnings, month, cfg) {
  if (grossEarnings <= 0) return 0;
  if (cfg.ptPolicy === 'FLAT') return round2(cfg.professionalTax);
  if (grossEarnings <= 7500) return 0;
  if (grossEarnings <= 10000) return 175;
  return month === 2 ? 300 : 200;
}

// ── Salary structure resolution ───────────────────────────────────────────────
// The offered salary is the only source: employees.offered_salary, else the salary offered to the candidate.
// Only without both, the total of the active salary structure counts as the offered salary. The split is always the same.
const structureOf = (source, salary) => ({ source, hasSalaryConfig: true, offeredSalary: salary, ...splitSalary(salary), fixedGross: salary });

// payrollRecord: { year, month } of the payroll, with status and approved_at when it is saved. The salary before a promotion counts until it is effective.
async function resolveSalaryStructure(employeeId, payrollRecord = null) {
  const before = payrollRecord ? (await salaryResolver([{ ...payrollRecord, employee_id: employeeId }]))({ ...payrollRecord, employee_id: employeeId }, 0) : 0;
  if (before > 0) return structureOf('offered_salary', before);
  const { rows: emp } = await query(
    `SELECT offered_salary FROM employees WHERE id = $1`,
    [employeeId]
  );
  const offered = parseFloat(emp[0]?.offered_salary) || await findOfferedSalary(employeeId);
  if (offered > 0) return structureOf('offered_salary', offered);

  let rows = [];
  try {
    const res = await query(
      `SELECT * FROM employee_salary_structures
       WHERE employee_id = $1 AND is_active = true
       ORDER BY effective_from DESC LIMIT 1`,
      [employeeId]
    );
    rows = res.rows;
  } catch (e) {
    if (e.code !== '42P01') throw e;
    logger.warn('[PAYROLL] employee_salary_structures table missing, falling back to offered_salary');
  }
  const total = round2(['basic', 'da', 'hra', 'conveyance', 'medical_allowance', 'special_allowance', 'other_fixed_allowance']
    .reduce((sum, key) => sum + (parseFloat(rows[0]?.[key]) || 0), 0));
  if (total > 0) return structureOf('structure', total);

  return { source: 'offered_salary', hasSalaryConfig: false, offeredSalary: 0, ...splitSalary(0), fixedGross: 0 };
}

// ── Employee context: schedule and company holidays ─────────────────────────
// Same weekly-off schedule and holidays as the employee's attendance page.
const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

async function getWorkCalendar(employeeIds, year, month) {
  const employeeId = employeeIds[0];
  const { start, end } = monthRange(year, month);
  const sundayOff = (dayKey) => dayKey !== 'sunday';
  try {
    const { rows: empRows } = await query(
      `SELECT e.user_id, e.designation, u.role::text AS role
       FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = ANY($1::uuid[])
       ORDER BY (e.user_id IS NOT NULL) DESC, (e.id = $2) DESC LIMIT 1`,
      [employeeIds, employeeId]
    );
    const emp = empRows[0];
    if (!emp) return { isWorkday: sundayOff, holidays: new Set() };

    const { resolvePolicyForUser } = require('../auth/workingHours.service');
    const policy = await resolvePolicyForUser({ id: emp.user_id, role: emp.role || 'EMPLOYEE', designation: emp.designation || '' }, 'MONDAY');
    const schedule = policy?.scheduleConfig || {};
    const isWorkday = (dayKey) => (schedule[dayKey] ? schedule[dayKey].is_working !== false : sundayOff(dayKey));

    const { rows } = await query(
      `SELECT holiday_date::text AS d FROM admin_working_hour_holidays
       WHERE is_active = TRUE AND holiday_date BETWEEN $1::date AND $2::date
         AND (
           scope_type = 'GLOBAL'
           OR (scope_type = 'USER' AND user_id = $3)
           OR (scope_type = 'DESIGNATION' AND $4 = ANY(designations))
           OR (scope_type = 'ROLE' AND $5 = ANY(roles))
         )`,
      [start, end, emp.user_id || null, emp.designation || '', emp.role || '']
    ).catch((e) => {
      if (e.code !== '42P01' && e.code !== '42703') logger.warn(`[PAYROLL] holiday lookup failed for employee ${employeeId}: ${e.message}`);
      return { rows: [] };
    });
    return { isWorkday, holidays: new Set(rows.map((r) => String(r.d).slice(0, 10))) };
  } catch (e) {
    logger.warn(`[PAYROLL] work calendar lookup failed for employee ${employeeId}: ${e.message}`);
    return { isWorkday: sundayOff, holidays: new Set() };
  }
}

// 'YYYY-MM-DD' of a DATE column (pg returns local midnight) or a date string
function dateKey(value) {
  if (!value) return null;
  if (typeof value === 'string') return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const todayIst = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

// Part of a day's salary each attendance status earns.
// An evening shift is stored as PART_TIME and counts as present, like in every attendance report.
const DAY_CREDIT = { PRESENT: 1, LATE: 1, FULL_TIME: 1, PART_TIME: 1, HOLIDAY: 1, LEAVE: 1, HALF_DAY: 0.5, ABSENT: 0 };

// ── Attendance summary for the month ──────────────────────────────────────────
// Goes through the month day by day. Company holidays and weekly offs are paid and are not working days.
// estimate: today and later days are not counted as unpaid yet (what the employee sees during the month).
// Otherwise they are, so a payroll approved before the month ends never pays for days not worked.
// employeeId: one id, or all profiles of the person (the salary profile first). Attendance is stored on the profile of the login.
async function getAttendanceSummary(employeeId, year, month, joiningDate = null, workingDaysType = 'MON_SAT', { estimate = false } = {}) {
  const employeeIds = [].concat(employeeId);
  const { start, end, lastDay } = monthRange(year, month);
  const { rows } = await query(
    `SELECT attendance_date::text AS d, status
     FROM employee_attendance
     WHERE employee_id = ANY($1::uuid[]) AND attendance_date BETWEEN $2::date AND $3::date`,
    [employeeIds, start, end]
  ).catch((e) => {
    if (e.code === '42P01') return { rows: [] };
    throw e;
  });
  const raw = { PRESENT: 0, LATE: 0, HALF_DAY: 0, LEAVE: 0, ABSENT: 0, HOLIDAY: 0 };
  const statusOn = new Map();
  rows.forEach((r) => {
    const status = String(r.status || 'PRESENT').toUpperCase();
    const day = String(r.d).slice(0, 10);
    // Two profiles with the same day: the one that earns more counts, once
    if (!statusOn.has(day) || (DAY_CREDIT[status] ?? 0) > (DAY_CREDIT[statusOn.get(day)] ?? 0)) statusOn.set(day, status);
  });
  statusOn.forEach((status) => { raw[status] = (raw[status] || 0) + 1; });

  const { isWorkday, holidays } = await getWorkCalendar(employeeIds, year, month);
  const joined = dateKey(joiningDate);
  const today = todayIst();

  let workingDays = 0; // since joining
  let preJoiningDays = 0;
  let presentDays = 0;
  let leaveDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let remainingDays = 0;
  let unpaid = 0;
  let extraWorked = 0; // worked on a weekly off or holiday: makes up for an unpaid day
  let weekOffDays = 0;

  for (let d = 1; d <= lastDay; d++) {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const status = statusOn.get(iso);
    const credit = status ? (DAY_CREDIT[status] ?? 0) : 0;
    const worked = credit > 0 && status !== 'LEAVE' && status !== 'HOLIDAY';
    if (worked) presentDays += credit;

    const weeklyOff = !isWorkday(DAY_KEYS[new Date(Date.UTC(year, month - 1, d)).getUTCDay()]);
    if (weeklyOff) weekOffDays++;
    if (weeklyOff || holidays.has(iso)) {
      if (worked) extraWorked += credit;
      continue;
    }
    if (joined && iso < joined && !worked) { preJoiningDays++; continue; }

    workingDays++;
    if (status === 'LEAVE') leaveDays++;
    if (status === 'HALF_DAY') halfDays++;
    if (estimate && iso >= today && credit === 0) { remainingDays++; continue; }
    if (credit === 0) absentDays++;
    unpaid += 1 - credit;
  }

  const lopDays = Math.max(0, unpaid - extraWorked);
  const monthWorkingDays = workingDays + preJoiningDays;
  return {
    workingDays,
    monthWorkingDays,
    preJoiningDays,
    // A day's salary is the monthly salary divided by this
    salaryDays: workingDaysType === 'FIXED_30' ? 30 : (workingDaysType === 'CALENDAR' ? lastDay : monthWorkingDays),
    presentDays,
    leaveDays,
    lopDays,
    lateCount: raw.LATE,
    halfDays,
    absentDays,
    remainingDays,
    monthEnded: end < today,
    holidays: holidays.size || raw.HOLIDAY || 0,
    weekOffDays,
    payableDays: Math.max(0, workingDays - lopDays),
    hasAttendanceData: rows.length > 0,
    raw
  };
}

// ── Incentive earned in the month (from incentive + bonus transactions) ───────
async function getMonthIncentive(employeeId, year, month) {
  const { start, end } = monthRange(year, month);
  const bonusTx = await query(
    `SELECT COALESCE(SUM(bonus_amount),0)::float AS total
     FROM employee_bonus_transactions
     WHERE employee_id = $1
       AND UPPER(status::text) IN ('RELEASE','RELEASED','PAID','COMPLETED')
       AND created_at::date BETWEEN $2::date AND $3::date`,
    [employeeId, start, end]
  ).catch(() => ({ rows: [{ total: 0 }] }));
  const bonus = bonusTx.rows[0]?.total || 0;

  // From go-live the incentive month decides, not the day the row was created.
  // The shortfall recovery is returned separately and becomes a deduction line of its own.
  if (isGoLiveMonth(monthKey(year, month))) {
    await designationIncentives.requireReady();
    const salary = await designationIncentives.getSalaryIncentive(employeeId, year, month);
    return { ...salary, amount: salary.amount + bonus };
  }
  // Only Super-Admin-RELEASED incentives enter salary. Types in use:
  // DIRECT (application sync), BONUS (target rules), EARNED (legacy).
  // An incentive of a go-live month belongs to that salary only, whatever day its row was created.
  const { rows } = await query(
    `SELECT COALESCE(SUM(amount),0)::float AS total, COUNT(*)::int AS cnt
     FROM employee_incentive_transactions it
     WHERE employee_id = $1
       AND COALESCE((to_jsonb(it)->>'incentive_month')::date < $4::date, true)
       AND UPPER(transaction_type::text) IN ('EARNED','DIRECT','BONUS')
       AND UPPER(status::text) IN ('RELEASE','RELEASED','PAID','COMPLETED')
       AND wallet_ledger_id IS NULL -- already paid into the employee's wallet
       AND created_at::date BETWEEN $2::date AND $3::date`,
    [employeeId, start, end, `${goLiveMonth()}-01`]
  ).catch((e) => {
    if (e.code === '42P01') return { rows: [{ total: 0, cnt: 0 }] };
    throw e;
  });

  return {
    amount: (rows[0]?.total || 0) + bonus,
    count: rows[0]?.cnt || 0
  };
}

// ── Approved Overtime for the month ───────────────────────────────────────────
async function getMonthOvertime(employeeId, year, month) { // one id, or all profiles of the person
  const { start, end } = monthRange(year, month);
  const { rows } = await query(
    `SELECT COALESCE(SUM(approved_hours),0)::float AS hours,
            COALESCE(SUM(ROUND((approved_hours * hourly_rate * multiplier)::numeric, 2)),0)::float AS amount
     FROM employee_overtime_records
     WHERE employee_id = ANY($1::uuid[])
       AND status = 'APPROVED'
       AND ot_date BETWEEN $2::date AND $3::date`,
    [[].concat(employeeId), start, end]
  ).catch(() => ({ rows: [{ hours: 0, amount: 0 }] }));
  return { hours: rows[0]?.hours || 0, amount: rows[0]?.amount || 0 };
}

// ── Approved Adjustments (Bonus, Special Incentives, Advances, Loan EMI, etc.)
async function getMonthAdjustments(employeeId, year, month) { // one id, or all profiles of the person
  const { rows } = await query(
    `SELECT adjustment_type, label, amount::float AS amount
     FROM employee_payroll_adjustments
     WHERE employee_id = ANY($1::uuid[]) AND year = $2 AND month = $3 AND status = 'APPROVED'
     ORDER BY created_at ASC`,
    [[].concat(employeeId), year, month]
  ).catch(() => ({ rows: [] }));
  return rows;
}

// ── Wallet late penalties already deducted in the month (prevents double ₹50 charge)
async function getMonthWalletLatePenalties(employeeId, year, month) {
  const { start, end } = monthRange(year, month);
  const { rows } = await query(
    `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(ap.penalty_amount), 0)::float AS total
     FROM attendance_penalties ap
     JOIN employee_attendance ea ON ea.id = ap.attendance_id
     WHERE ap.employee_id = ANY($1::uuid[])
       AND ea.attendance_date BETWEEN $2::date AND $3::date
       AND ea.status = 'LATE'`,
    [[].concat(employeeId), start, end]
  ).catch((e) => {
    if (e.code === '42P01') return { rows: [{ cnt: 0, total: 0 }] };
    throw e;
  });
  return { count: rows[0]?.cnt || 0, amount: rows[0]?.total || 0 };
}

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// ── Core computation ──────────────────────────────────────────────────────────
// Team incentives and shortfall recoveries of an ended month. If this fails, the payroll carries a warning.
const settleIncentives = (year, month) => designationIncentives.ensureIncentiveMonthSettled(year, month)
  .catch((e) => logger.error(`[PAYROLL] month-end incentive calculation failed: ${e.message}`));

// Returns the full payroll computation for one employee/month (not persisted).
// opts.incentivesSettled: the caller has just run the month-end incentive calculation.
async function computePayroll(employeeId, year, month, opts = {}) {
  if (!opts.estimate && !opts.incentivesSettled) await settleIncentives(year, month);
  const cfg = await getPayrollConfig();
  const structure = await resolveSalaryStructure(employeeId, { year, month });
  const { rows: empRows } = await query(`SELECT joining_date, company_name, designation FROM employees WHERE id = $1`, [employeeId])
    .catch((e) => {
      if (e.code === '42703') return query(`SELECT joining_date, company_name FROM employees WHERE id = $1`, [employeeId]).catch(() => ({ rows: [] }));
      throw e;
    });
  // Company selection: explicit override (HR/Super Admin payslip review) >
  // employees.company_name (if still a valid company) > designation mapping > default.
  // Legacy/unknown stored names (e.g. 'Yohesa Marketing Solutions') fall through
  // to the designation-based mapping.
  const { findCompany, companyForDesignation } = require('./companies');
  const company = findCompany(opts.companyName)
    || findCompany(empRows[0]?.company_name)
    || companyForDesignation(empRows[0]?.designation);
  const statutoryCompany = company.statutoryApplicable !== false;
  const profileIds = await resolveLinkedIncentiveEmployeeIds(employeeId);
  const attendance = await getAttendanceSummary(profileIds, year, month, empRows[0]?.joining_date || null, cfg.workingDaysType, { estimate: opts.estimate === true });
  const incentive = await getMonthIncentive(employeeId, year, month);
  const overtime = await getMonthOvertime(profileIds, year, month);
  const adjustments = await getMonthAdjustments(profileIds, year, month);
  const walletLate = await getMonthWalletLatePenalties(profileIds, year, month);

  const basic = structure.basic;
  const da = structure.da;
  const hra = structure.hra;
  const conveyance = structure.conveyance;
  const medical = structure.medicalAllowance;
  const special = structure.specialAllowance;
  const otherFixed = structure.otherFixedAllowance;

  const specialIncentives = adjustments
    .filter((a) => a.adjustment_type === 'SPECIAL_INCENTIVE')
    .reduce((s, a) => s + (a.amount || 0), 0);
  const bonusAmount = round2(
    adjustments.filter((a) => a.adjustment_type === 'BONUS').reduce((s, a) => s + (a.amount || 0), 0)
  );
  const otherEarningsAmount = round2(
    adjustments.filter((a) => a.adjustment_type === 'OTHER_EARNING').reduce((s, a) => s + (a.amount || 0), 0)
  );

  const incentives = round2(incentive.amount + specialIncentives);
  const overtimeAmount = round2(overtime.amount);

  const fixedEarnings = round2(basic + da + hra + conveyance + medical + special + otherFixed);
  const grossEarnings = round2(fixedEarnings + incentives + overtimeAmount + bonusAmount + otherEarningsAmount);
  const statutoryApplies = statutoryCompany && grossEarnings >= cfg.minSalary;

  // A day's salary is the monthly salary over the whole month's working days, so somebody who
  // joined mid-month is paid from the joining date only.
  const perDaySalary = attendance.salaryDays > 0 ? fixedEarnings / attendance.salaryDays : 0;
  const preJoiningAmount = attendance.workingDays > 0
    ? Math.min(fixedEarnings, round2(perDaySalary * attendance.preJoiningDays))
    : (attendance.preJoiningDays > 0 ? fixedEarnings : 0);
  const employedShare = fixedEarnings > 0 ? 1 - preJoiningAmount / fixedEarnings : 1;

  // Employee PF: 12% of (Basic + DA) capped at ₹15,000 wage ceiling
  const pfBase = Math.min((basic + da) * employedShare, cfg.pfCeiling);
  const employeePF = statutoryApplies ? round2(pfBase * cfg.pfRate) : 0;

  // Employer PF split: EPF 3.67% + EPS 8.33% (never deducted from take-home)
  const employerEPF = statutoryApplies ? round2(pfBase * cfg.epfEmployerRate) : 0;
  const employerEPS = statutoryApplies ? round2(pfBase * cfg.epsEmployerRate) : 0;

  // LOP: proportional per-day fixed salary × unpaid days (split cleanly into Absent/Unpaid & Half-Day)
  const halfDayLopDays = round2(Math.min((attendance.halfDays || 0) * 0.5, attendance.lopDays));
  const absentLopDays = round2(Math.max(0, attendance.lopDays - halfDayLopDays));
  const halfDayDeduction = round2(perDaySalary * halfDayLopDays);
  const absentDeduction = round2(perDaySalary * absentLopDays);
  const lopAmount = round2(halfDayDeduction + absentDeduction);

  // ESI: employee 0.75% / employer 3.25% of earned gross (after Absent & Half-Day LOP, excluding Late Fine),
  // eligible only when the offered salary is > 0 and <= ₹21,000 ceiling (no ₹16,000 minimum floor;
  // annual_ctc is never re-divided here).
  const fixedBaseForEsi = structure.offeredSalary;
  // Overtime is excluded from ESI wages (statutory definition).
  const esiWageBase = Math.max(0, round2(grossEarnings - preJoiningAmount - lopAmount - overtimeAmount));
  const esiEligible = statutoryCompany && fixedBaseForEsi > 0 && fixedBaseForEsi <= cfg.esiCeiling && esiWageBase > 0;
  const employeeESI = esiEligible ? round2(esiWageBase * cfg.esiEmployeeRate) : 0;
  const employerESI = esiEligible ? round2(esiWageBase * cfg.esiEmployerRate) : 0;

  // Professional tax (Maharashtra slabs including February ₹300) — statutory companies only
  const professionalTax = statutoryCompany ? computeProfessionalTax(round2(grossEarnings - preJoiningAmount), month, cfg) : 0;

  // Late fine: ₹50 per qualifying late mark, excluding marks already deducted from wallet
  const payrollLateCount = Math.max(0, attendance.lateCount - (walletLate.count || 0));
  const lateFine = round2(payrollLateCount * cfg.lateFine);

  // Advance recovery, Loan EMI & Other permitted deductions
  const deductionAdjustments = adjustments.filter((a) =>
    ['SALARY_ADVANCE', 'LOAN_EMI', 'OTHER_DEDUCTION'].includes(a.adjustment_type)
  );
  const advanceRecoveryAmount = round2(
    deductionAdjustments.reduce((s, a) => s + (a.amount || 0), 0)
  );

  const earnings = [
    { label: 'Basic Salary', amount: round2(basic) },
    ...(da > 0 ? [{ label: 'Dearness Allowance', amount: round2(da) }] : []),
    ...(hra > 0 ? [{ label: 'HRA', amount: round2(hra) }] : []),
    ...(conveyance > 0 ? [{ label: 'Conveyance Allowance', amount: round2(conveyance) }] : []),
    ...(medical > 0 ? [{ label: 'Medical Allowance', amount: round2(medical) }] : []),
    ...(special > 0 ? [{ label: 'Special Allowance', amount: round2(special) }] : []),
    ...(otherFixed > 0 ? [{ label: 'Other Allowance', amount: round2(otherFixed) }] : []),
    { label: 'Incentives', amount: incentives, ...(incentive.carried > 0 ? { note: `Includes ₹${round2(incentive.carried).toFixed(2)} from earlier months` } : {}) },
    { label: 'Overtime', amount: overtimeAmount },
    ...(bonusAmount > 0 ? [{ label: 'Bonus', amount: bonusAmount }] : []),
    ...(otherEarningsAmount > 0 ? [{ label: 'Other Approved Earnings', amount: otherEarningsAmount }] : [])
  ];

  const deductions = [
    { label: 'Employee Provident Fund (PF)', amount: employeePF, note: statutoryApplies ? '12% of Basic+DA (ceiling ₹15,000)' : 'Below statutory threshold' },
    { label: 'Employee ESI', amount: employeeESI, note: esiEligible ? '0.75% of earned gross wages' : (fixedBaseForEsi > cfg.esiCeiling ? 'Above ESI wage ceiling' : 'Not applicable') },
    ...(professionalTax > 0 ? [{ label: 'Professional Tax', amount: professionalTax, note: month === 2 && cfg.ptPolicy === 'MAHARASHTRA' ? 'Maharashtra PT (Feb slab)' : 'Maharashtra PT' }] : []),
    ...(preJoiningAmount > 0 ? [{ label: `Days Before Joining (${attendance.preJoiningDays} day${attendance.preJoiningDays > 1 ? 's' : ''})`, amount: preJoiningAmount }] : []),
    ...(absentLopDays > 0 ? [{ label: `Absent / Unpaid Leave (${absentLopDays} day${absentLopDays > 1 ? 's' : ''})`, amount: absentDeduction }] : []),
    ...(halfDayLopDays > 0 ? [{ label: `Half-Day Deduction (${attendance.halfDays} half day${attendance.halfDays > 1 ? 's' : ''})`, amount: halfDayDeduction }] : []),
    ...(payrollLateCount > 0 ? [{ label: `Late Arrival Fine (${payrollLateCount} mark${payrollLateCount > 1 ? 's' : ''})`, amount: lateFine }] : []),
    ...(incentive.recovery > 0 ? [{ label: 'Incentive Recovery', amount: round2(incentive.recovery), note: 'Team target shortfall' }] : []),
    ...deductionAdjustments.map((d) => ({ label: d.label, amount: round2(d.amount) }))
  ];

  const employerContributions = [
    { label: 'Employer EPF (3.67%)', amount: employerEPF },
    { label: 'Employer EPS (8.33%)', amount: employerEPS },
    { label: 'Employer ESI (3.25%)', amount: employerESI }
  ];

  const totalDeductions = round2(deductions.reduce((t, d) => t + d.amount, 0));
  let netPay = round2(grossEarnings - totalDeductions);

  const warnings = [];
  if (!structure.hasSalaryConfig || fixedEarnings <= 0) {
    warnings.push('Missing salary configuration (no active salary structure or offered salary > 0).');
  }
  if (!attendance.hasAttendanceData) {
    warnings.push('Zero attendance records found for this month — verify attendance before approving.');
  }
  if (!attendance.monthEnded && !opts.estimate) {
    warnings.push('The month is not over: the remaining days count as unpaid. Calculate again after the month ends.');
  }
  if (incentive.pending > 0) {
    warnings.push(`Incentives of ₹${round2(incentive.pending).toFixed(2)} are not released yet and are not part of this salary.`);
  }
  // Only salary-paid months carry `settled`; staff outside the sales hierarchy have no month-end calculation to wait for
  if (incentive.settled === false && attendance.monthEnded && designationCode(empRows[0]?.designation)) {
    warnings.push('The month-end incentive calculation is not complete for this month. Calculate again.');
  }
  if (netPay < 0) {
    warnings.push(`Deductions exceed gross earnings by ₹${Math.abs(netPay).toFixed(2)} — net pay floored at ₹0; recover the excess next month.`);
    netPay = 0;
  }

  const attendanceSummaryObj = {
    workingDays: attendance.workingDays,
    presentDays: round2(attendance.presentDays),
    leaveDays: round2(attendance.leaveDays),
    lopDays: round2(attendance.lopDays),
    lateCount: attendance.lateCount,
    walletLatePenaltyCount: walletLate.count || 0,
    halfDays: attendance.halfDays,
    absentDays: attendance.absentDays,
    preJoiningDays: attendance.preJoiningDays,
    remainingDays: attendance.remainingDays,
    holidays: attendance.holidays,
    weekOffDays: attendance.weekOffDays,
    payableDays: round2(attendance.payableDays),
    overtimeHours: round2(overtime.hours),
    hasAttendanceData: attendance.hasAttendanceData,
    hasSalaryConfig: structure.hasSalaryConfig,
    warnings
  };

  return {
    employeeId,
    year,
    month,
    monthName: `${MONTH_NAMES[month - 1]} ${year}`,
    salarySource: structure.source,
    offeredSalary: round2(structure.offeredSalary),
    companyName: company.name,
    company,
    statutoryCompany,
    ...attendanceSummaryObj,
    attendanceSummary: attendanceSummaryObj,
    overtimeAmount,
    bonusAmount,
    otherEarningsAmount,
    advanceRecoveryAmount,
    incentiveCount: incentive.count,
    // Shown to the employee on My Salary; not part of any total
    ...(incentive.pending > 0 ? { incentivePending: round2(incentive.pending) } : {}),
    ...(incentive.on_hold > 0 ? { incentiveOnHold: round2(incentive.on_hold) } : {}),
    earnings,
    deductions,
    employerContributions,
    grossEarnings,
    totalDeductions,
    netPay,
    statutoryApplied: statutoryApplies
  };
}

/** An unpaid payroll that was calculated from another salary than the one that is right for its month. */
const isRecordOutdated = async (record) => isSalaryOutdated(record, (await resolveSalaryStructure(record.employee_id, record)).offeredSalary);

// ── Persist / upsert a payroll record ─────────────────────────────────────────
// onlyPending: a rejected payroll is not touched either (automatic recalculation).
// reopenApproved: an approved, unpaid payroll with another salary than the offered one is replaced and needs approval again.
async function upsertPayrollRecord(employeeId, computation, generatedBy, status = 'PENDING_APPROVAL', dbClient = null, { onlyPending = false, reopenApproved = false } = {}) {
  const untouched = onlyPending ? ['APPROVED', 'PAID', 'REJECTED'] : ['APPROVED', 'PAID'];
  const execQuery = dbClient ? (text, p) => dbClient.query(text, p) : query;

  // Never overwrite a PAID payroll, nor an APPROVED one unless it is reopened, also not one approved while this was calculated
  const finalRecord = async () => (await execQuery(
    `SELECT * FROM payroll_records WHERE employee_id = $1 AND year = $2 AND month = $3 LIMIT 1`,
    [employeeId, computation.year, computation.month]
  )).rows[0];
  const existing = await finalRecord();
  const existingStatus = String(existing?.status || '').toUpperCase();
  const reopen = reopenApproved && existingStatus === 'APPROVED' && await isRecordOutdated(existing);
  if (!reopen && untouched.includes(existingStatus)) return existing;
  const untouchedSql = (reopen ? ['PAID'] : untouched).map((s) => `'${s}'`).join(',');
  if (reopen) {
    // The employee must not download the payslip before the new amounts are approved
    await execQuery(
      `UPDATE payslip_requests SET status = 'PENDING', updated_at = NOW()
       WHERE status = 'APPROVED' AND (payroll_record_id = $1 OR (payroll_record_id IS NULL AND employee_id = $2 AND year = $3 AND month = $4))`,
      [existing.id, employeeId, computation.year, computation.month]
    );
    await logAction(generatedBy, 'PAYROLL_REOPENED', existing.id, {
      employee_id: employeeId, year: computation.year, month: computation.month, reason: 'Offered salary differs from the approved payroll',
      previous: { salary: salaryOfPayroll(existing), gross: existing.gross_earnings, deductions: existing.total_deductions, net: existing.net_pay, approved_by: existing.approved_by, approved_at: existing.approved_at },
      offered_salary: computation.offeredSalary
    });
  }

  const params = [
    employeeId, computation.month, computation.year,
    computation.workingDays, computation.presentDays, computation.leaveDays,
    computation.lopDays, computation.lateCount,
    computation.earnings.find((e) => e.label === 'Incentives')?.amount || 0,
    computation.overtimeAmount || 0,
    computation.overtimeHours || 0,
    computation.bonusAmount || 0,
    computation.otherEarningsAmount || 0,
    computation.advanceRecoveryAmount || 0,
    JSON.stringify(computation.earnings), JSON.stringify(computation.deductions),
    JSON.stringify(computation.employerContributions),
    JSON.stringify(computation.attendanceSummary || {}),
    computation.grossEarnings, computation.totalDeductions, computation.netPay,
    status, generatedBy || null, computation.companyName || DEFAULT_COMPANY_NAME
  ];
  try {
    if (dbClient) await dbClient.query('SAVEPOINT upsert_pr_sp');
    const { rows } = await execQuery(
      `INSERT INTO payroll_records (
        employee_id, month, year, working_days, present_days, leave_days, lop_days, late_count,
        incentive_amount, overtime_amount, overtime_hours, bonus_amount, other_earnings_amount, advance_recovery_amount,
        earnings, deductions, employer_contributions, attendance_summary,
        gross_earnings, total_deductions, net_pay, status, generated_by, company_name
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
      ON CONFLICT (employee_id, year, month) DO UPDATE SET
        working_days = EXCLUDED.working_days,
        present_days = EXCLUDED.present_days,
        leave_days = EXCLUDED.leave_days,
        lop_days = EXCLUDED.lop_days,
        late_count = EXCLUDED.late_count,
        incentive_amount = EXCLUDED.incentive_amount,
        overtime_amount = EXCLUDED.overtime_amount,
        overtime_hours = EXCLUDED.overtime_hours,
        bonus_amount = EXCLUDED.bonus_amount,
        other_earnings_amount = EXCLUDED.other_earnings_amount,
        advance_recovery_amount = EXCLUDED.advance_recovery_amount,
        earnings = EXCLUDED.earnings,
        deductions = EXCLUDED.deductions,
        employer_contributions = EXCLUDED.employer_contributions,
        attendance_summary = EXCLUDED.attendance_summary,
        gross_earnings = EXCLUDED.gross_earnings,
        total_deductions = EXCLUDED.total_deductions,
        net_pay = EXCLUDED.net_pay,
        status = EXCLUDED.status,
        rejection_reason = NULL,
        approved_by = NULL,
        approved_at = NULL,
        generated_by = EXCLUDED.generated_by,
        company_name = EXCLUDED.company_name,
        updated_at = NOW()
      WHERE payroll_records.status NOT IN (${untouchedSql})
      RETURNING *`,
      params
    );
    if (dbClient) await dbClient.query('RELEASE SAVEPOINT upsert_pr_sp');
    return rows[0] || await finalRecord();
  } catch (err) {
    if (dbClient) await dbClient.query('ROLLBACK TO SAVEPOINT upsert_pr_sp').catch(() => {});
    if (err.code !== '42703') throw err;
    // Fallback if migrate_payroll_v2 columns have not been applied yet
    const { rows } = await execQuery(
      `INSERT INTO payroll_records (
        employee_id, month, year, working_days, present_days, leave_days, lop_days, late_count,
        incentive_amount, earnings, deductions, employer_contributions,
        gross_earnings, total_deductions, net_pay, status, generated_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      ON CONFLICT (employee_id, year, month) DO UPDATE SET
        working_days = EXCLUDED.working_days,
        present_days = EXCLUDED.present_days,
        leave_days = EXCLUDED.leave_days,
        lop_days = EXCLUDED.lop_days,
        late_count = EXCLUDED.late_count,
        incentive_amount = EXCLUDED.incentive_amount,
        earnings = EXCLUDED.earnings,
        deductions = EXCLUDED.deductions,
        employer_contributions = EXCLUDED.employer_contributions,
        gross_earnings = EXCLUDED.gross_earnings,
        total_deductions = EXCLUDED.total_deductions,
        net_pay = EXCLUDED.net_pay,
        status = EXCLUDED.status,
        rejection_reason = NULL,
        approved_by = NULL,
        approved_at = NULL,
        generated_by = EXCLUDED.generated_by,
        updated_at = NOW()
      WHERE payroll_records.status NOT IN (${untouchedSql})
      RETURNING *`,
      [
        employeeId, computation.month, computation.year,
        computation.workingDays, computation.presentDays, computation.leaveDays,
        computation.lopDays, computation.lateCount,
        computation.earnings.find((e) => e.label === 'Incentives')?.amount || 0,
        JSON.stringify(computation.earnings), JSON.stringify(computation.deductions),
        JSON.stringify(computation.employerContributions),
        computation.grossEarnings, computation.totalDeductions, computation.netPay,
        status, generatedBy || null
      ]
    );
    return rows[0] || await finalRecord();
  }
}

/**
 * Calculates the payrolls waiting for approval again, after a change of salary, joining date or incentives.
 * Paid and rejected payrolls are never touched. year + month: only that month.
 * from ('YYYY-MM-DD'): only that month and later ones.
 * reopenApproved: also approved, unpaid payrolls with another salary than the offered one. They need approval again.
 */
async function recalculatePendingPayrolls(employeeIds, { year = null, month = null, from = null, incentivesSettled = false, reopenApproved = false, actorId = null } = {}) {
  const result = { recalculated: 0, reopened: 0, failed: 0 };
  if (!employeeIds.length) return result;
  const { rows } = await query(
    `SELECT employee_id, year, month, company_name, generated_by, status, approved_at, earnings, gross_earnings FROM payroll_records
     WHERE employee_id = ANY($1::uuid[]) AND status = ANY($4::text[])
       AND ($2::int IS NULL OR (year = $2::int AND month = $3::int))
       AND ($5::date IS NULL OR MAKE_DATE(year, month, 1) >= DATE_TRUNC('month', $5::date))
     ORDER BY year, month`,
    [employeeIds, year, month, ['PENDING_APPROVAL', 'DRAFT', ...(reopenApproved ? ['APPROVED'] : [])], from]
  );
  for (const record of rows) {
    try {
      const approved = record.status === 'APPROVED';
      if (approved && !(await isRecordOutdated(record))) continue;
      const computed = await computePayroll(record.employee_id, record.year, record.month, { companyName: record.company_name || undefined, incentivesSettled });
      await upsertPayrollRecord(record.employee_id, computed, approved ? actorId : record.generated_by, approved ? 'PENDING_APPROVAL' : record.status, null, { onlyPending: true, reopenApproved });
      result[approved ? 'reopened' : 'recalculated']++;
    } catch (err) {
      result.failed++; // an approval compares the amounts again, so an old one cannot be approved
      logger.error(`[PAYROLL] recalculation of ${record.year}-${record.month} failed for employee ${record.employee_id}: ${err.message}`);
    }
  }
  return result;
}

/** After a salary or joining date was saved. Returns the end of the message for the screen. A failure here does not undo the save. */
async function afterSalaryChange(employeeId, actorId = null) {
  try {
    const ids = await resolveLinkedIncentiveEmployeeIds(employeeId);
    await Promise.all(ids.map((id) => cache.del(`employee:profile:${id}`))).catch(() => {});
    const { recalculated, reopened, failed } = await recalculatePendingPayrolls(ids, { reopenApproved: true, actorId });
    return `${recalculated ? ` Pending payrolls calculated again: ${recalculated}.` : ''}${reopened ? ` Approved but unpaid payrolls calculated again, approve them again: ${reopened}.` : ''}${failed ? ` Not calculated: ${failed}. Please generate them again.` : ''}`;
  } catch (err) {
    logger.error(`[PAYROLL] pending payrolls of employee ${employeeId} were not calculated again: ${err.message}`);
    return ' The pending payrolls could not be calculated again. Please generate them again.';
  }
}

// ── Approval ──────────────────────────────────────────────────────────────────
const fail = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });
const sameAmount = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;

/**
 * The only way a payroll becomes APPROVED: /hr/payroll, /senior-hr/payroll and both payslip reviews use it.
 * A salary must be set, the month must be over, a rejected payroll must be calculated again first, the saved amounts must still be right, and
 * a person with two profiles is approved once per month.
 * stopOnWarning: also refuses a payroll with a warning (approval of many at once, where nobody looks at each).
 */
async function approvePayroll(recordId, approvedBy, { stopOnWarning = false } = {}) {
  const { rows: [record] } = await query(
    `SELECT pr.*, e.full_name, e.employee_id AS code FROM payroll_records pr JOIN employees e ON e.id = pr.employee_id WHERE pr.id = $1`, [recordId]
  );
  if (!record) throw fail('Payroll not found', 404);
  if (record.status === 'REJECTED') throw fail('This payroll was rejected. Calculate it again first.');
  if (!['PENDING_APPROVAL', 'DRAFT'].includes(record.status)) throw fail('This payroll is already approved');
  requireMonthEnded(record.year, record.month);

  await settleIncentives(record.year, record.month);
  const client = await getClient();
  try {
    await client.query('BEGIN');
    // Incentives of this person that are being saved or released right now are waited for, later ones go to the next salary
    await designationIncentives.lockSalary(client.query.bind(client), record.employee_id, { exclusive: true });

    const { rows: [other] } = await client.query(`
      SELECT e.employee_id AS code FROM payroll_records pr JOIN employees e ON e.id = pr.employee_id LEFT JOIN users u ON u.id = e.user_id
      WHERE pr.year = $1 AND pr.month = $2 AND pr.id <> $3 AND pr.status IN ('APPROVED', 'PAID')
        AND ${PERSON_KEY_SQL} = (SELECT ${PERSON_KEY_SQL} FROM employees e LEFT JOIN users u ON u.id = e.user_id WHERE e.id = $4)
      LIMIT 1
    `, [record.year, record.month, recordId, record.employee_id]);
    if (other) throw fail(`This person already has an approved payroll for the month under the code ${other.code}`);

    // The saved amounts may be from before the month ended, or from before a correction of attendance, salary or incentives
    const now = await computePayroll(record.employee_id, record.year, record.month, { companyName: record.company_name, incentivesSettled: true });
    if (!now.hasSalaryConfig) throw fail('No salary is set for this employee. Save the offered salary first, then calculate the payroll again.');
    if (!sameAmount(now.grossEarnings, record.gross_earnings) || !sameAmount(now.totalDeductions, record.total_deductions) || !sameAmount(now.netPay, record.net_pay)) {
      throw fail('Attendance, salary or incentives changed after this payroll was calculated. Calculate it again first.');
    }
    if (stopOnWarning && now.attendanceSummary.warnings.length) throw fail(now.attendanceSummary.warnings[0]);

    const { rows: [approved] } = await client.query(`
      UPDATE payroll_records SET status = 'APPROVED', approved_by = $2, approved_at = NOW(), rejection_reason = NULL, updated_at = NOW()
      WHERE id = $1 AND status IN ('PENDING_APPROVAL', 'DRAFT') AND gross_earnings = $3 AND total_deductions = $4 AND net_pay = $5
      RETURNING *
    `, [recordId, approvedBy, record.gross_earnings, record.total_deductions, record.net_pay]);
    if (!approved) throw fail('This payroll was changed by someone else. Please check it again.');
    await client.query('COMMIT');
    return { ...approved, full_name: record.full_name, code: record.code };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Refuses an approved, unpaid payroll that was calculated from an old salary: no payslip and no payment before it is corrected. */
const requireCurrentSalary = async (record, message = 'The offered salary is different from the one in this payroll. Calculate the payroll again first.') => {
  if (record?.status === 'APPROVED' && await isRecordOutdated(record)) throw fail(message);
};

/** Employees whose payroll of the month is approved but not paid, and was calculated from another salary than the offered one. */
async function outdatedApprovedPayrolls(year, month) {
  const { rows } = await query(
    `SELECT pr.employee_id, pr.year, pr.month, pr.status, pr.approved_at, pr.earnings, pr.gross_earnings, ${OFFERED_SALARY_SQL}::float AS offered FROM payroll_records pr JOIN employees e ON e.id = pr.employee_id
     WHERE pr.year = $1 AND pr.month = $2 AND pr.status = 'APPROVED'`, [year, month]
  );
  const salaryOf = await salaryResolver(rows);
  return new Set(rows.filter((r) => isSalaryOutdated(r, salaryOf(r, r.offered))).map((r) => r.employee_id));
}

const requireMonthEnded = (year, month) => {
  if (monthRange(year, month).end >= todayIst()) throw fail('This is possible after the month ends. Until then the remaining days count as unpaid.');
};

/** The profile of this person that gets the salary of the month. */
const getSalaryProfileId = async (employeeId, year, month) => payrollProfile(await resolveLinkedIncentiveEmployeeIds(employeeId), year, month);

/** For approving a payslip request: the approved payroll of the month, calculated and approved now when there is none yet. */
async function ensureApprovedPayroll(profileId, year, month, approvedBy, { companyName } = {}) {
  const employeeId = await getSalaryProfileId(profileId, year, month);
  const { rows: [existing] } = await query(
    `SELECT * FROM payroll_records WHERE employee_id = $1 AND year = $2 AND month = $3 LIMIT 1`, [employeeId, year, month]
  );
  const status = String(existing?.status || '').toUpperCase();
  await requireCurrentSalary(existing);
  if (['APPROVED', 'PAID'].includes(status)) return existing;
  if (status === 'REJECTED') throw fail('The payroll of this month was rejected. Calculate it again first.');
  requireMonthEnded(year, month);
  const computed = await computePayroll(employeeId, year, month, { companyName });
  const saved = await upsertPayrollRecord(employeeId, computed, approvedBy, 'PENDING_APPROVAL');
  return ['APPROVED', 'PAID'].includes(saved.status) ? saved : approvePayroll(saved.id, approvedBy);
}

const APPROVALS_AT_ONCE = 4;
/** Approves several payrolls. One that cannot be approved, or has a warning, is left for a person to look at. */
async function approvePayrolls(recordIds, approvedBy) {
  const queue = [...recordIds];
  const failed = [];
  let approved = 0;
  const work = async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        await approvePayroll(id, approvedBy, { stopOnWarning: true });
        approved++;
      } catch (err) {
        if (!err.statusCode) logger.error(`[PAYROLL] approval failed for ${id}: ${err.message}`);
        failed.push({ id, reason: err.statusCode ? err.message : 'Could not be approved' });
      }
    }
  };
  await Promise.all(Array.from({ length: APPROVALS_AT_ONCE }, work));
  return { approved, failed };
}

// Generate payroll for all active employees (or a subset) for a month. A person with two profiles gets one payroll.
// Paid payrolls stay as they are, approved ones too unless their salary differs from the offered salary.
async function generateMonthlyPayroll(year, month, employeeIds = null, generatedBy = null) {
  let empQuery = `SELECT x.id FROM ${PAYROLL_TARGETS_SQL}`;
  const params = [year, month];
  if (Array.isArray(employeeIds) && employeeIds.length > 0) {
    params.push(employeeIds);
    empQuery += ` WHERE x.id = ANY($3::uuid[])`;
  }
  const { rows: employees } = await query(empQuery, params);
  await backfillOfferedSalaries(employees.map((e) => e.id));

  await settleIncentives(year, month);

  const results = { total: employees.length, generated: 0, failed: 0, errors: [] };
  for (const emp of employees) {
    try {
      const comp = await computePayroll(emp.id, year, month, { incentivesSettled: true });
      await upsertPayrollRecord(emp.id, comp, generatedBy, 'PENDING_APPROVAL', null, { reopenApproved: true });
      results.generated++;
    } catch (e) {
      results.failed++;
      results.errors.push({ employee_id: emp.id, error: e.message });
      logger.warn(`[PAYROLL] compute failed for employee ${emp.id}: ${e.message}`);
    }
  }
  return results;
}

/** Why the net salary can be much lower than the offered salary, in words for the employee. */
const salaryNotes = (offeredSalary, deductions) => {
  const has = (label) => (deductions || []).some((d) => Number(d.amount) > 0 && String(d.label).startsWith(label));
  return [
    ...(offeredSalary > 0 ? [] : ['No salary is set for you yet. Please contact HR.']),
    ...(has('Days Before Joining') ? ['Days before your joining date are not paid. If your joining date is wrong, please contact HR.'] : []),
    ...(has('Absent / Unpaid Leave') ? ['Days without attendance or approved leave are not paid. If you worked on those days, ask HR to correct your attendance.'] : [])
  ];
};

// Employee-facing: latest approved/paid record or live computation.
// The live one is an estimate: days still to come are not unpaid leave.
async function getEmployeeMonthView(employeeId, year, month) {
  const comp = { ...await computePayroll(employeeId, year, month, { estimate: true }), isEstimate: true };
  const { rows } = await query(
    `SELECT * FROM payroll_records WHERE employee_id = $1 AND year = $2 AND month = $3`,
    [employeeId, year, month]
  );
  const record = rows[0] || null;
  const { rows: reqRows } = record ? await query(
    `SELECT * FROM payslip_requests WHERE payroll_record_id = $1`, [record.id]
  ) : { rows: [] };

  // Once HR has approved/paid the month, the employee must see the SNAPSHOT
  // exactly as on the payslip — never a live recomputation that can drift
  // when attendance/incentives change afterwards.
  // An approved but unpaid month from an old salary is not final: HR has to calculate it again.
  let computed = comp;
  const outdated = record?.status === 'APPROVED' && await isRecordOutdated(record);
  const isFinal = record && !outdated && ['APPROVED', 'PAID'].includes(String(record.status || '').toUpperCase());
  const finalSalary = isFinal ? salaryOfPayroll(record) : comp.offeredSalary;
  if (isFinal) {
    computed = {
      ...comp,
      isEstimate: false,
      remainingDays: 0,
      halfDays: record.attendance_summary?.halfDays ?? comp.halfDays,
      earnings: record.earnings || comp.earnings,
      deductions: record.deductions || comp.deductions,
      employerContributions: record.employer_contributions || comp.employerContributions,
      grossEarnings: parseFloat(record.gross_earnings || 0),
      totalDeductions: parseFloat(record.total_deductions || 0),
      netPay: parseFloat(record.net_pay || 0),
      workingDays: record.working_days,
      presentDays: parseFloat(record.present_days || 0),
      leaveDays: parseFloat(record.leave_days || 0),
      lopDays: parseFloat(record.lop_days || 0),
      lateCount: record.late_count,
      overtimeAmount: parseFloat(record.overtime_amount || 0),
      overtimeHours: parseFloat(record.overtime_hours || 0),
      bonusAmount: parseFloat(record.bonus_amount || 0),
      otherEarningsAmount: parseFloat(record.other_earnings_amount || 0),
      advanceRecoveryAmount: parseFloat(record.advance_recovery_amount || 0),
      attendanceSummary: record.attendance_summary || comp.attendanceSummary,
    };
  }

  return {
    month,
    year,
    monthName: comp.monthName,
    offered_salary: comp.offeredSalary,
    notes: [
      ...(outdated ? ['Your offered salary was corrected after this payroll was approved. HR has to calculate and approve it again.'] : []),
      ...(comp.offeredSalary > 0 && Math.abs(finalSalary - comp.offeredSalary) >= 0.01 ? [`This month was paid with a monthly salary of ₹${finalSalary.toLocaleString('en-IN')}.`] : []),
      ...salaryNotes(comp.offeredSalary, computed.deductions)
    ],
    record: record ? {
      id: record.id,
      status: outdated ? 'PENDING_APPROVAL' : record.status,
      rejection_reason: record.rejection_reason,
      gross_earnings: outdated ? comp.grossEarnings : parseFloat(record.gross_earnings),
      total_deductions: outdated ? comp.totalDeductions : parseFloat(record.total_deductions),
      net_pay: outdated ? comp.netPay : parseFloat(record.net_pay),
      approved_at: record.approved_at,
      paid_at: record.paid_at
    } : null,
    payslipRequest: reqRows[0] ? {
      id: reqRows[0].id,
      status: reqRows[0].status,
      rejection_reason: reqRows[0].rejection_reason,
      reviewed_at: reqRows[0].reviewed_at
    } : null,
    computed
  };
}

// YTD PF/ESI summary for Documents & Reports PF tab. employeeId: one id, or all profiles of the person.
async function getEmployeePfYtd(employeeId, year) {
  const { rows } = await query(
    `SELECT
       COALESCE(SUM((SELECT COALESCE(SUM((d->>'amount')::numeric),0) FROM jsonb_array_elements(deductions) d WHERE d->>'label' ILIKE '%Provident%')),0)::float AS employee_pf_ytd,
       COALESCE(SUM((SELECT COALESCE(SUM((d->>'amount')::numeric),0) FROM jsonb_array_elements(deductions) d WHERE d->>'label' ILIKE '%ESI%')),0)::float AS employee_esi_ytd,
       COALESCE(SUM((SELECT COALESCE(SUM((e->>'amount')::numeric),0) FROM jsonb_array_elements(employer_contributions) e WHERE e->>'label' ILIKE '%PF%' OR e->>'label' ILIKE '%EPS%')),0)::float AS employer_pf_ytd,
       COALESCE(SUM((SELECT COALESCE(SUM((e->>'amount')::numeric),0) FROM jsonb_array_elements(employer_contributions) e WHERE e->>'label' ILIKE '%ESI%')),0)::float AS employer_esi_ytd,
       COALESCE(SUM(gross_earnings),0)::float AS gross_ytd,
       COALESCE(SUM(net_pay),0)::float AS net_ytd,
       COUNT(*)::int AS months_count
     FROM payroll_records
     WHERE employee_id = ANY($1::uuid[]) AND year = $2 AND status IN ('APPROVED','PAID')`,
    [[].concat(employeeId), year]
  );
  return rows[0] || {};
}

module.exports = {
  getPayrollConfig,
  monthRange,
  countWorkingDays,
  computeProfessionalTax,
  resolveSalaryStructure,
  getWorkCalendar,
  getAttendanceSummary,
  getMonthIncentive,
  getMonthOvertime,
  getMonthAdjustments,
  computePayroll,
  upsertPayrollRecord,
  recalculatePendingPayrolls,
  afterSalaryChange,
  getSalaryProfileId,
  approvePayroll,
  approvePayrolls,
  requireCurrentSalary,
  isRecordOutdated,
  outdatedApprovedPayrolls,
  ensureApprovedPayroll,
  generateMonthlyPayroll,
  getEmployeeMonthView,
  getEmployeePfYtd
};
