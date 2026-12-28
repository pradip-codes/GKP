import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../../contexts/ThemeContext';
import api from '../../../services/api';
import { currentMonthIst, formatINR, plural } from './salaryIncentive';

/** Dashboard card: this month's bank targets. Shown from the first month paid through salary (December 2026). */
export default function MyTargetsThisMonth() {
  const { C } = useTheme();
  const navigate = useNavigate();
  const [report, setReport] = useState(null);

  useEffect(() => {
    let active = true;
    const [year, month] = currentMonthIst().split('-');
    api.get('/employee/monthly-incentive-report', { params: { year, month, summary: 1 }, skipLoader: true })
      .then((res) => { if (active && res.data?.success) setReport(res.data); })
      .catch((err) => console.error('My targets fetch error:', err?.response?.status || err.message));
    return () => { active = false; };
  }, []);

  const { summary, period, bank_breakdown: allBanks = [] } = report || {};
  if (!summary?.paid_through_salary) return null;
  const banks = allBanks.filter((b) => b.is_department);

  return (
    <section aria-label="My targets this month" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '18px', marginBottom: '28px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
        <div>
          <h2 style={{ fontSize: '18px', fontWeight: 800, color: C.text, margin: '0 0 4px' }}>My targets this month</h2>
          <p style={{ margin: 0, fontSize: '13px', color: C.textMid }}>
            {period?.month_name} {period?.year} · Net incentive so far <strong style={{ color: C.text }}>{formatINR(summary.net_incentive)}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/employee/incentives')}
          style={{ border: `1px solid ${C.primary}`, background: 'transparent', color: C.primary, borderRadius: '9px', padding: '8px 14px', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
        >
          View full breakdown
        </button>
      </div>

      {banks.length === 0 ? (
        <p style={{ margin: 0, fontSize: '13px', color: C.textMid }}>No banks are assigned to you yet.</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))', gap: '14px 20px' }}>
          {banks.map((bank) => {
            const target = Number(bank.target_count || 0);
            const count = Number(bank.app_file_yes_cards_count || 0);
            const hasTarget = target > 0 && !bank.incentive_ineligible;
            const status = bank.incentive_ineligible ? 'Not eligible'
              : !hasTarget ? (bank.in_plan && !bank.priority_order ? 'Not in your plan' : 'No target')
                : bank.target_achieved ? 'Target achieved' : `${plural(target - count, 'card')} to go`;
            return (
              <div key={bank.bank_id} style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '13px', color: C.text }}>
                  <strong>{bank.bank_name}</strong>
                  <span>{hasTarget ? `${count} / ${target}` : plural(count, 'card')}</span>
                </div>
                <div aria-hidden="true" style={{ height: '6px', borderRadius: '6px', background: C.bgSecondary, overflow: 'hidden', margin: '6px 0 4px' }}>
                  <div style={{ height: '100%', width: hasTarget ? `${Math.min(100, (count / target) * 100)}%` : 0, background: bank.target_achieved ? '#059669' : '#D97706' }} />
                </div>
                <div style={{ fontSize: '11.5px', color: C.textMid }}>{bank.priority_order === 1 && <strong style={{ color: '#B45309' }}>★ First Priority · </strong>}{status}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
