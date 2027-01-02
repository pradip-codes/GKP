import React, { useEffect, useState } from 'react';
import { useTheme } from '../../../contexts/ThemeContext';
import { getImageUrl } from '../../../config/api';
import api from '../../../services/api';
import { formatINR, plural, isSupervisor, monthLabel, ROLE_NAMES } from './salaryIncentive';

const GREEN = '#059669';
const AMBER = '#D97706';
const RED = '#DC2626';

function Pill({ color, children }) {
  return (
    <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: '10px', fontSize: '11px', fontWeight: 800, color, background: `${color}15`, border: `1px solid ${color}30` }}>
      {children}
    </span>
  );
}

function BreakdownTable({ headers, rows, C }) {
  const align = (index) => (index === 0 ? 'left' : 'right');
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
      <thead>
        <tr style={{ color: C.textMid, borderBottom: `1px solid ${C.border}` }}>
          {headers.map((h, i) => <th key={h} scope="col" style={{ textAlign: align(i), fontWeight: 700, padding: '6px 4px' }}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} style={{ borderBottom: `1px solid ${C.border}` }}>
            {row.cells.map((cell, i) => <td key={headers[i]} style={{ textAlign: align(i), padding: '7px 4px', color: C.text, fontWeight: i === 0 ? 700 : 500 }}>{cell}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** "₹25,500 monthly salary ÷ 1,000 = 25.5, so 25 cards" (a target is rounded down) */
const targetMath = ({ monthly_gross: salary, divisor }, target) => {
  const exact = Number(salary) / Number(divisor);
  const working = `Target: ${formatINR(salary)} monthly salary ÷ ${Number(divisor).toLocaleString('en-IN')} = `;
  return Number.isInteger(exact) ? `${working}${plural(target, 'card')}` : `${working}${exact.toLocaleString('en-IN', { maximumFractionDigits: 2 })}, so ${plural(target, 'card')}`;
};

function BankCard({ bank, C }) {
  const isDesignation = bank.mode === 'DESIGNATION';
  const isCrossSale = bank.mode === 'CROSS_SALE';
  const hasRule = isCrossSale || !!bank.rule_source;
  const target = Number(bank.target_count || 0);
  const count = Number(bank.app_file_yes_cards_count || 0);
  const slabs = bank.slab_breakdown || [];
  const categories = bank.category_breakdown || [];
  const assumed = categories.reduce((total, c) => total + c.assumed_cards, 0);
  const hasTarget = !isCrossSale && hasRule && !bank.incentive_ineligible && target > 0;
  const salary = bank.salary_working;
  let payoutStart = null;
  if (hasRule && !isCrossSale && !bank.incentive_ineligible) {
    const perSlab = slabs.length ? ' per slab' : '';
    payoutStart = target > 0 ? `Incentive starts after target (from card ${target + 1})${perSlab}.` : `Incentive starts from card 1${perSlab}.`;
  }

  const fact = (label, value) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: '11px', color: C.textMid, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: '13px', color: C.text, fontWeight: 700, marginTop: '2px' }}>{value}</div>
    </div>
  );
  const note = (text, key) => <p key={key} style={{ margin: '8px 0 0', fontSize: '11.5px', lineHeight: 1.5, color: C.textMid }}>{text}</p>;

  let badge = null;
  if (bank.incentive_ineligible) badge = <Pill color={RED}>Not eligible</Pill>;
  else if (isCrossSale) badge = <Pill color={bank.target_achieved ? GREEN : AMBER}>{bank.target_achieved ? 'Cross-sale unlocked' : 'Cross-sale locked'}</Pill>;
  else if (hasTarget) badge = <Pill color={bank.target_achieved ? GREEN : AMBER}>{bank.target_achieved ? 'Target achieved' : `${plural(bank.shortfall_count ?? Math.max(0, target - count), 'card')} to go`}</Pill>;

  return (
    <article aria-label={`${bank.bank_name} incentive`} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '18px', minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '14px' }}>
        {bank.bank_logo_url && <img src={getImageUrl(bank.bank_logo_url)} alt="" style={{ width: '28px', height: '28px', objectFit: 'contain', borderRadius: '6px' }} />}
        <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 900, color: C.text }}>{bank.bank_name}</h4>
        {bank.priority_order === 1 && <Pill color={AMBER}>★ First Priority</Pill>}
        {bank.is_team && <Pill color={GREEN}>Own + team cards</Pill>}
        <span style={{ marginLeft: 'auto' }}>{badge}</span>
      </div>

      {hasTarget && (
        <div style={{ marginBottom: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 700, color: C.text, marginBottom: '6px' }}>
            <span>{count} of {plural(target, 'card')}</span>
            <span>{Math.min(100, Math.floor((count / target) * 100))}%</span>
          </div>
          <div role="progressbar" aria-label={`${bank.bank_name} target`} aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(count, target)} style={{ height: '8px', borderRadius: '8px', background: C.bgSecondary, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.min(100, (count / target) * 100)}%`, background: bank.target_achieved ? GREEN : AMBER }} />
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
        {!isCrossSale && hasRule && fact('Target type', bank.target_type === 'SALARY_BASED' ? 'Salary-based' : 'Fixed')}
        {!hasTarget && fact('Counted cards', count)}
        {bank.priority_category && categories.length > 1 && fact('Priority category', bank.priority_category)}
        {!isDesignation && hasRule && categories.length < 2 && fact('Rate', `${formatINR(bank.bonus_per_card)} per card`)}
        {fact('Gross incentive', <span style={{ color: GREEN }}>{formatINR(bank.earned_incentive)}</span>)}
      </div>

      {salary && note(targetMath(salary, target))}
      {payoutStart && <p style={{ margin: '8px 0 0', fontSize: '12px', lineHeight: 1.5, fontWeight: 700, color: C.text }}>{payoutStart}</p>}
      {bank.incentive_ineligible && note(`${bank.ineligible_reason || 'Not eligible'}. Please contact HR.`)}
      {!hasRule && note(bank.in_plan ? 'This bank is not in your incentive plan, so its cards pay ₹0.' : 'No designation rule is set for this bank this month, so its cards pay ₹0.')}

      {slabs.length > 0 && (
        <section style={{ marginTop: '14px' }}>
          <h5 style={{ margin: '0 0 4px', fontSize: '12.5px', fontWeight: 800, color: C.text }}>{target > 0 ? 'Slab-wise (cards above target)' : 'Slab-wise'}</h5>
          <p style={{ margin: '0 0 6px', fontSize: '12px', lineHeight: 1.5, color: C.text }}>
            Eligible cards: <strong>{count}</strong> · Target: <strong>{target}</strong> · Slab cards: <strong>{bank.incentive_ineligible ? 0 : Math.max(0, count - target)}</strong>
          </p>
          {/* Slabs are saved relative to the target. Employees see the real card numbers: target 40, slab 1 to 50 = card 41 to 90. */}
          <BreakdownTable C={C} headers={[target > 0 ? 'Card range' : 'Cards', 'Rate', 'Your cards', 'Amount']} rows={slabs.map((s) => ({
            key: s.from, cells: [`${target > 0 ? 'Card ' : ''}${target + s.from}${s.to === null ? ' and above' : s.to === s.from ? '' : ` to ${target + s.to}`}`, formatINR(s.rate), s.cards, formatINR(s.amount)]
          }))} />
        </section>
      )}

      {(isDesignation || categories.length > 1) && categories.length > 0 && (
        <section style={{ marginTop: '14px' }}>
          <h5 style={{ margin: '0 0 4px', fontSize: '12.5px', fontWeight: 800, color: C.text }}>Category-wise</h5>
          <BreakdownTable
            C={C}
            headers={slabs.length ? ['Category', 'Your cards'] : ['Category', 'Rate', 'Your cards', 'Amount']}
            rows={categories.map((c) => {
              const name = <>{c.category}{c.is_priority && categories.length > 1 && <span style={{ color: GREEN, fontWeight: 700 }}> (priority)</span>}</>;
              return { key: c.category, cells: slabs.length ? [name, c.cards] : [name, formatINR(c.rate), c.cards, formatINR(c.amount)] };
            })}
          />
          {isCrossSale ? note('Every card earns its category rate, from the first card.') : slabs.length > 0
            ? note(`${categories.length > 1 && target > 0 ? 'Priority cards fill the target first. ' : ''}This bank pays by slab. Category rates are not added.`)
            : (categories.length > 1 && note('Priority cards fill the target first. Cards above the target pay their category rate.'))}
          {assumed > 0 && (
            <p style={{ margin: '8px 0 0', fontSize: '11.5px', color: C.textMid, lineHeight: 1.5 }}>
              <Pill color={AMBER}>Category assumed</Pill> {plural(assumed, 'card')} had no known category and {assumed === 1 ? 'counts' : 'count'} as {bank.priority_category || categories[0].category}.
            </p>
          )}
        </section>
      )}

      {bank.cross_sales?.length > 0 && (
        <div style={{ marginTop: '14px', padding: '10px 12px', borderRadius: '10px', background: C.bgSecondary, fontSize: '12px', lineHeight: 1.6, color: C.text }}>
          <strong>{bank.target_achieved ? 'Cross-sale unlocked' : 'Reach this target to unlock cross-sale'}</strong>
          {bank.cross_sales.map((c) => (
            <div key={c.bank_name}>
              {c.bank_name}: {c.rates.length > 1 ? c.rates.map((r) => `${r.category} ${formatINR(r.rate)}`).join(', ') : `${formatINR(c.rates[0]?.rate)} per card`}
            </div>
          ))}
        </div>
      )}
      {(bank.unlocked_by || []).map((u) => note(
        `${u.unlocked ? 'Unlocked by' : 'Unlocks with'} your ${u.bank_name} target${u.rate === null ? '' : `: ${formatINR(u.rate)} per card`}.`, u.bank_name
      ))}
      {bank.amount_is_final && note('The released amount is final and can differ from the cards shown here.')}
    </article>
  );
}

function RecoveryRows({ items, C }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <BreakdownTable C={C} headers={['Team member', 'Bank', 'Missing cards', 'Your rate', 'Amount']} rows={items.map((r, i) => ({
        key: `${r.employee_name}-${r.bank_name}-${i}`, cells: [r.employee_name, r.bank_name, r.shortfall_cards, formatINR(r.rate), formatINR(r.amount)]
      }))} />
    </div>
  );
}

/** Incentives of a month paid through salary (December 2026 onward). `report` = the monthly incentive report. */
export default function SalaryIncentiveBreakdown({ report, ownReport = true }) {
  const { C } = useTheme();
  const { salary_month: salaryMonth, carried_out: carriedOut = [], carried_in: carriedIn = [], summary = {}, period = {}, bank_breakdown: banks = [], recoveries = [], role, month_status: monthStatus, payroll_status: payrollStatus, plan_dates: planDates, plan_description: planDescription } = report;
  const supervisor = isSupervisor(role);
  const wantsEstimate = ownReport && supervisor && monthStatus !== 'FINAL';

  const periodKey = `${period.year}-${period.month}`;
  const [loaded, setLoaded] = useState({ key: '', data: null, failed: false });
  useEffect(() => {
    if (!wantsEstimate) return undefined;
    let active = true;
    const [year, month] = periodKey.split('-');
    api.get('/employee/incentive-recovery-estimate', { params: { year, month }, skipLoader: true })
      .then((res) => { if (active) setLoaded({ key: periodKey, data: res.data?.data || null, failed: false }); })
      .catch(() => { if (active) setLoaded({ key: periodKey, data: null, failed: true }); });
    return () => { active = false; };
  }, [wantsEstimate, periodKey]);
  const estimate = loaded.key === periodKey ? loaded : null;

  const paid = String(payrollStatus || '').toUpperCase() === 'PAID';
  const monthKey = `${period.year}-${String(period.month).padStart(2, '0')}`;
  const paidLater = salaryMonth && salaryMonth > monthKey;
  const box = { background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '18px' };
  const amount = (label, value, color) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: '12px', color: C.textMid, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: '20px', fontWeight: 900, color, marginTop: '2px' }}>{value}</div>
    </div>
  );
  const sign = (text) => <span aria-hidden="true" style={{ fontSize: '20px', fontWeight: 700, color: C.textMid }}>{text}</span>;
  const heading = { margin: '0 0 6px', fontSize: '15px', fontWeight: 900, color: C.text };
  const text = { margin: 0, fontSize: '12.5px', color: C.textMid, lineHeight: 1.6 };

  return (
    <>
      <section aria-label="Net incentive" style={box}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 18px' }}>
          {amount('Gross', formatINR(summary.total_incentive_earned), C.text)}
          {sign('−')}
          {amount('Recovery', formatINR(summary.hierarchy_deduction), Number(summary.hierarchy_deduction) > 0 ? RED : C.text)}
          {sign('=')}
          {amount('Net incentive', formatINR(summary.net_incentive), GREEN)}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 32px', marginTop: '14px', paddingTop: '14px', borderTop: `1px solid ${C.border}` }}>
          {amount(paid ? 'Paid in salary' : 'Released for salary', formatINR(summary.total_incentive_released), GREEN)}
          {amount('Waiting for release', formatINR(summary.total_incentive_held), Number(summary.total_incentive_held) > 0 ? AMBER : C.text)}
        </div>
        {(paidLater || carriedOut.length > 0 || carriedIn.length > 0) && (
          <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '10px', background: C.bgSecondary, fontSize: '12.5px', lineHeight: 1.6, color: C.text }}>
            {paidLater && Number(summary.total_incentive_held) > 0 && <div>The {monthLabel(monthKey)} salary is already approved. The amount waiting for release will be paid with the {monthLabel(salaryMonth)} salary.</div>}
            {carriedOut.map((c) => <div key={`out-${c.salary_month}`}>{formatINR(c.amount)} of this month is paid with the {monthLabel(c.salary_month)} salary.</div>)}
            {carriedIn.map((c) => <div key={`in-${c.incentive_month}`}>This salary also pays {formatINR(c.amount)} from {monthLabel(c.incentive_month)}.</div>)}
          </div>
        )}
        <p style={{ ...text, marginTop: '12px' }}>
          {ROLE_NAMES[role] ? `${ROLE_NAMES[role]} · ` : ''}
          {monthStatus === 'RUNNING' ? 'The month is still running, so these amounts can change. ' : ''}
          {monthStatus === 'CALCULATING' ? 'The month-end calculation is not complete yet. ' : ''}
          Only released incentives are added to your salary. A card counts in the month it is approved, with App File Generated = Yes.
          {planDates ? ` Your incentive plan counts only cards dated ${planDates.from.split('-').reverse().join('/')} to ${planDates.to.split('-').reverse().join('/')}.` : ''}
        </p>
      </section>

      {planDescription && (
        <section aria-label="Plan description" style={box}>
          <h4 style={heading}>About your incentive plan</h4>
          <p style={{ ...text, color: C.text, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{planDescription}</p>
        </section>
      )}

      {role === 'TC' && (
        <section style={box}><strong style={{ fontSize: '14px', color: C.text }}>Your deduction: ₹0</strong></section>
      )}

      {supervisor && recoveries.length > 0 && (
        <section aria-label="Recovery details" style={box}>
          <h4 style={heading}>Recovery details</h4>
          <RecoveryRows items={recoveries} C={C} />
        </section>
      )}

      {wantsEstimate && (
        <section aria-label="Possible recovery" style={{ ...box, borderColor: `${AMBER}60` }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
            <h4 style={{ ...heading, margin: 0 }}>Possible recovery</h4>
            <Pill color={AMBER}>Estimate, not deducted yet</Pill>
          </div>
          {!estimate ? <p style={text}>Loading estimate...</p>
            : estimate.failed ? <p style={text}>The estimate could not be loaded.</p>
              : !estimate.data?.items?.length ? <p style={text}>No recovery expected: no team member is behind on a target that affects you.</p>
                : (
                  <>
                    <p style={{ ...text, marginBottom: '8px' }}>
                      <strong style={{ color: C.text }}>{formatINR(estimate.data.total)}</strong> if no more team cards count this month. It goes down as your team gets closer to target.
                    </p>
                    <RecoveryRows items={estimate.data.items} C={C} />
                  </>
                )}
        </section>
      )}

      {banks.length === 0 ? (
        <section style={box}><p style={text}>No banks are assigned to you for {period.month_name} {period.year}.</p></section>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 330px), 1fr))', gap: '14px', alignItems: 'start' }}>
          {banks.map((bank) => <BankCard key={bank.bank_id} bank={bank} C={C} />)}
        </div>
      )}
    </>
  );
}
