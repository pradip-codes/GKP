import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { FaCoins, FaEdit, FaStar, FaTrash } from 'react-icons/fa';
import { useTheme } from '../../../contexts/ThemeContext';
import api from '../../../services/api';
import {
  GOLD, HEADER_BACKGROUND, OLDER_RULES_URL, PLANS_URL, SETUP_LABEL, designationLabel, formatINR, formatMonth, formatPeriod, isCard, ratesText, targetLine, targetText, today
} from './incentivePlan';

const DesignationIncentiveModal = lazy(() => import('./DesignationIncentiveModal'));

const statusOf = ({ effective_from: from, effective_to: to }) => {
  if (to < today()) return ['Ended', '#64748B'];
  return from > today() ? ['Upcoming', '#2563EB'] : ['Active', '#059669'];
};

function Tag({ color, children }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', padding: '3px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 800, color, background: `${color}18`, whiteSpace: 'nowrap' }}>{children}</span>;
}

const itemKey = (item) => `${item.product_category}:${item.bank_id || item.insurance_type}`;

/** Bonus & Targets: the saved incentive plans, with one button to add a plan. */
export default function IncentivePlansTab({ canEdit }) {
  const { C } = useTheme();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState(null);
  const [editing, setEditing] = useState(null); // null: closed, {}: new plan, else the plan

  const load = useCallback(() => api.get(PLANS_URL)
    .then((res) => { setData(res.data); setFailed(false); })
    .catch(() => setFailed(true)), []);
  useEffect(() => { load(); }, [load]);

  const plans = data?.data || [];
  const olderRules = data?.older_rules || [];

  const remove = async (url, question) => {
    if (!window.confirm(question)) return;
    try {
      const res = await api.delete(url);
      setMessage({ text: res.data?.message || 'Removed' });
    } catch (err) {
      setMessage({ error: true, text: err.response?.data?.message || 'Could not be removed' });
    }
    load();
  };
  const effect = 'Salaries that are not approved yet will be calculated again.';

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px', overflow: 'hidden', display: 'flex', flexDirection: 'column', minWidth: 0 };
  const small = { fontSize: '12px', color: C.textMid, lineHeight: 1.5 };
  const action = (color) => ({ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '9px', border: `1px solid ${color}40`, background: `${color}10`, color, fontWeight: 800, fontSize: '12.5px', cursor: 'pointer' });
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', gap: '16px' };

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', minHeight: '450px', overflow: 'hidden' }}>
      <div style={{ background: HEADER_BACKGROUND, color: '#fff', padding: '22px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: '20px', fontWeight: 900, margin: 0, color: '#fff', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <FaCoins style={{ color: GOLD }} /> Bonus &amp; Targets
          </h2>
          <p style={{ fontSize: '13px', margin: '6px 0 0', color: '#D5E2EE' }}>
            Targets and incentive rates per employee, paid with the salary{data?.go_live_month ? ` from ${formatMonth(data.go_live_month)}` : ''}.
          </p>
        </div>
        {canEdit && (
          <button type="button" onClick={() => { setMessage(null); setEditing({}); }}
            style={{ background: GOLD, color: '#1F2937', border: 'none', padding: '12px 20px', borderRadius: '11px', fontWeight: 900, fontSize: '13.5px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 6px 16px rgba(0,0,0,0.22)' }}>
            <FaCoins /> Designation-wise Incentive Rules
          </button>
        )}
      </div>

      <div style={{ padding: '20px 24px 24px' }}>
        {message && (
          <div role="status" style={{ padding: '10px 14px', borderRadius: '10px', marginBottom: '16px', fontSize: '13px', fontWeight: 700, color: message.error ? '#DC2626' : '#059669', background: message.error ? '#DC262615' : '#05966915' }}>
            {message.text}
          </div>
        )}
        <h3 style={{ fontSize: '15px', fontWeight: 900, color: C.text, margin: '0 0 12px' }}>Saved plans{data ? ` (${plans.length})` : ''}</h3>
        {failed && <p style={small}>The saved plans could not be loaded. Please try again.</p>}
        {!data && !failed && <p style={small}>Loading...</p>}
        {data && plans.length === 0 && (
          <div style={{ padding: '36px 20px', textAlign: 'center', border: `1px dashed ${C.border}`, borderRadius: '16px', ...small, fontSize: '13px' }}>
            No incentive plan has been saved yet.{canEdit && ' Use “Designation-wise Incentive Rules” to add the first one.'}
          </div>
        )}

        <div style={grid}>
          {plans.map((plan) => {
            const [status, color] = statusOf(plan);
            const names = plan.employees.map((e) => e.name);
            const who = plan.applies_to === 'ALL' ? `All ${designationLabel(plan.designation)} employees, including new joiners`
              : names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ') || 'No employee left in this plan';
            return (
              <article key={plan.id} aria-label={`${designationLabel(plan.designation)} plan: ${who}`} style={card}>
                <div style={{ padding: '14px 16px', borderBottom: `1px solid ${C.border}`, borderTop: `3px solid ${GOLD}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '15px', color: C.text }}>{designationLabel(plan.designation)}</strong>
                    <Tag color={color}>{status}</Tag>
                    <span style={{ ...small, marginLeft: 'auto', fontWeight: 700 }}>{formatPeriod(plan)}</span>
                  </div>
                  <div title={names.join(', ')} style={{ ...small, marginTop: '6px', color: C.text, fontWeight: 600 }}>{who}</div>
                </div>
                <div style={{ padding: '12px 16px', display: 'grid', gap: '10px', flex: 1, alignContent: 'start' }}>
                  {plan.products.map((p) => (
                    <div key={itemKey(p)}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '13px', color: C.text }}>
                        <strong>{p.priority_order}. {p.bank_name}</strong>
                        {p.priority_order === 1 && <Tag color="#B45309"><FaStar size={9} style={{ marginRight: '4px' }} />First Priority</Tag>}
                        {!isCard(p) && <Tag color="#64748B">{SETUP_LABEL}</Tag>}
                      </div>
                      <div style={small}>{targetLine(p)} · {ratesText(p)}</div>
                    </div>
                  ))}
                  {plan.cross_sales.length > 0 && (
                    <div style={{ borderTop: `1px dashed ${C.border}`, paddingTop: '10px' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 800, color: C.textMid, marginBottom: '4px' }}>Cross-sale</div>
                      {plan.cross_sales.map((c) => (
                        <div key={itemKey(c)} style={small}>
                          <strong style={{ color: C.text }}>{c.bank_name}</strong>: {ratesText(c)}{!isCard(c) && <> · {targetLine(c)} <Tag color="#64748B">{SETUP_LABEL}</Tag></>}
                        </div>
                      ))}
                    </div>
                  )}
                  {plan.description && (
                    <div style={{ borderTop: `1px dashed ${C.border}`, paddingTop: '10px' }}>
                      <div style={{ fontSize: '11.5px', fontWeight: 800, color: C.textMid, marginBottom: '4px' }}>Description</div>
                      <div style={{ ...small, color: C.text, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{plan.description}</div>
                    </div>
                  )}
                </div>
                {canEdit && (
                  <div style={{ padding: '12px 16px', borderTop: `1px solid ${C.border}`, display: 'flex', gap: '10px' }}>
                    <button type="button" style={action(C.teal)} onClick={() => { setMessage(null); setEditing(plan); }}><FaEdit /> Edit</button>
                    <button type="button" style={action('#DC2626')}
                      onClick={() => remove(`${PLANS_URL}/${plan.id}`, `Remove this ${designationLabel(plan.designation)} plan (${formatPeriod(plan)}) for ${who}?\n\n${effect}`)}>
                      <FaTrash /> Remove
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {olderRules.length > 0 && (
          <section style={{ marginTop: '28px' }}>
            <h3 style={{ fontSize: '15px', fontWeight: 900, color: C.text, margin: '0 0 4px' }}>Older designation rules ({olderRules.length})</h3>
            <p style={{ ...small, margin: '0 0 12px' }}>Used only for employees without a plan. They are never added to a plan.</p>
            <div style={grid}>
              {olderRules.map((rule) => (
                <div key={rule.id} style={{ ...card, padding: '14px 16px', ...small }}>
                  <strong style={{ color: C.text, fontSize: '13px' }}>{rule.bank_name} · {designationLabel(rule.designation)}</strong>
                  <div>Target {targetText(rule)} · {ratesText(rule)}</div>
                  {rule.cross_sale_bank_name && <div>Cross-sale {rule.cross_sale_bank_name}: {formatINR(rule.cross_sale_incentive_rate)} per card</div>}
                  <div>{formatPeriod(rule)}</div>
                  {canEdit && (
                    <button type="button" style={{ ...action('#DC2626'), marginTop: '10px', alignSelf: 'flex-start', padding: '6px 12px' }}
                      onClick={() => remove(`${OLDER_RULES_URL}/${rule.id}`, `Remove the older ${rule.bank_name} rule for ${designationLabel(rule.designation)}?\n\nEmployees without a plan will earn ₹0 for this bank. ${effect}`)}>
                      <FaTrash /> Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {editing && (
        <Suspense fallback={null}>
          <DesignationIncentiveModal
            plan={editing.id ? editing : null}
            onClose={() => setEditing(null)}
            onSaved={(text) => { setEditing(null); setMessage({ text }); load(); }}
          />
        </Suspense>
      )}
    </div>
  );
}
