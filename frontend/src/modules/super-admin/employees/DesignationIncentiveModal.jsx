import React, { useEffect, useState } from 'react';
import { useTheme } from '../../../contexts/ThemeContext';
import { FaCoins } from 'react-icons/fa';
import api from '../../../services/api';

const RULES_URL = '/employees/designation-incentive-rules';
const DESIGNATIONS = [['TC', 'TC'], ['TL', 'TL'], ['MANAGER', 'Manager'], ['SENIOR_MANAGER', 'Senior Manager']];
const designationLabel = (code) => DESIGNATIONS.find(([value]) => value === code)?.[1] || code;
const formatINR = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

// Months are handled as 'YYYY-MM' text. toISOString() would move the 1st to the previous day in India.
const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
const lastDay = (month) => {
  const [year, number] = month.split('-').map(Number);
  return `${month}-${String(new Date(year, number, 0).getDate()).padStart(2, '0')}`;
};
const formatMonth = (date) => new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, 1)
  .toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

/** Card categories and starting rates of a bank. The first one is the default priority category. */
const defaultCategories = (bankName) => {
  const bank = String(bankName || '').toUpperCase();
  const rates = (...items) => items.map(([category, rate]) => ({ category, incentive_rate: String(rate) }));
  if (bank.includes('AXIS')) return rates(['NTB', 0], ['ETB', 0], ['ETCC', 0]);
  if (bank.includes('STATE BANK') || /\bSBI\b/.test(bank)) return rates(['Regular', 0], ['Multi Card', 0]);
  if (bank.includes('HDFC')) return rates(['Classic', 0], ['Premium Mix', 0], ['Super Premium', 0]);
  if (bank.includes('IDFC')) return rates(['NTB', 500], ['ETB', 0]);
  if (bank.includes('INDUSIND')) return rates(['All Cards', 500]);
  if (/\bBOB\b/.test(bank) || bank.includes('BANK OF BARODA') || bank.includes('BOBCARD')) return rates(['All Cards', 400]);
  return rates(['All Cards', 0]);
};

const emptyForm = (bankId, designation, bankName, month) => {
  const categories = defaultCategories(bankName);
  return {
    id: null, bank_id: bankId, designation, target_type: 'FIXED', fixed_target: '', salary_divisor: '1000',
    card_categories: categories, priority_category: categories[0].category, target_slabs: [],
    cross_sale_bank_id: '', cross_sale_incentive_rate: '0', from: month, to: month
  };
};
const formFromRule = (rule) => ({
  id: rule.id, bank_id: rule.bank_id, designation: rule.designation, target_type: rule.target_type,
  fixed_target: rule.target_type === 'FIXED' ? String(rule.fixed_target) : '', salary_divisor: String(rule.salary_divisor),
  card_categories: (rule.card_categories || []).map((c) => ({ category: c.category, incentive_rate: String(c.incentive_rate) })),
  priority_category: rule.priority_category || '',
  target_slabs: (rule.target_slabs || []).map((s) => ({ max_target: s.max_target === null ? '' : String(s.max_target), incentive: String(s.incentive) })),
  cross_sale_bank_id: rule.cross_sale_bank_id || '', cross_sale_incentive_rate: String(rule.cross_sale_incentive_rate || 0),
  from: rule.effective_from.slice(0, 7), to: rule.effective_to.slice(0, 7)
});

/**
 * Incentive rules per bank and designation. The form always shows the saved rule of the selected
 * bank + designation + month, so one designation's values can never be saved for another.
 */
export default function DesignationIncentiveModal({ onClose }) {
  const { C } = useTheme();
  const [banks, setBanks] = useState([]);
  const [rules, setRules] = useState([]);
  const [goLiveMonth, setGoLiveMonth] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [form, setForm] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/banks/active'), api.get(RULES_URL)])
      .then(([bankRes, ruleRes]) => {
        if (!active) return;
        setBanks(Array.isArray(bankRes.data?.data) ? bankRes.data.data : []);
        setRules(ruleRes.data?.data || []);
        setGoLiveMonth(ruleRes.data?.go_live_month || '');
      })
      .catch((err) => { if (active) setMessage({ error: true, text: err.response?.data?.message || 'Could not load the incentive rules' }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const bankName = (id) => { const bank = banks.find((b) => String(b.id) === String(id)); return bank?.bank_name || bank?.name || ''; };
  const defaultMonth = goLiveMonth > currentMonth() ? goLiveMonth : currentMonth();

  // The saved rule of this bank + designation: the one covering the month, else a clean form
  const select = (bankId, designation, month = defaultMonth) => {
    setMessage(null);
    if (!bankId) { setForm(null); return; }
    const saved = rules.find((r) => r.bank_id === bankId && r.designation === designation
      && r.effective_from.slice(0, 7) <= month && r.effective_to.slice(0, 7) >= month);
    setForm(saved ? formFromRule(saved) : emptyForm(bankId, designation, bankName(bankId), month));
  };
  const change = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const changeItem = (list, index, patch) => setForm((prev) => ({ ...prev, [list]: prev[list].map((item, i) => (i === index ? { ...item, ...patch } : item)) }));
  const slabStart = (index) => (index === 0 ? 0 : Number(form.target_slabs[index - 1].max_target) || 0);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const { from, to, ...rule } = form;
      const res = await api.post('/employees/designation-incentive-rules', {
        ...rule,
        cross_sale_bank_id: form.cross_sale_bank_id || null,
        target_slabs: form.target_slabs.map((slab, index) => ({
          min_target: slabStart(index), max_target: slab.max_target === '' ? null : Number(slab.max_target), incentive: slab.incentive
        })),
        effective_from: `${from}-01`, effective_to: lastDay(to)
      });
      setMessage({ text: res.data?.message || 'Incentive rule saved' });
      setForm(formFromRule(res.data.data));
      const list = await api.get(RULES_URL).catch(() => null); // the rule is saved even if this fails
      if (list) setRules(list.data?.data || []);
    } catch (err) {
      setMessage({ error: true, text: err.response?.data?.message || 'The incentive rule could not be saved' });
    } finally {
      setSaving(false);
    }
  };

  const label = { display: 'block', fontSize: '12px', fontWeight: 800, color: C.textMid, marginBottom: '6px' };
  const field = { width: '100%', padding: '10px', background: C.card, border: `1px solid ${C.border}`, borderRadius: '9px', color: C.text, boxSizing: 'border-box' };
  const section = { padding: '16px', border: `1px solid ${C.border}`, borderRadius: '14px', background: C.bgSecondary, marginBottom: '16px' };
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' };
  const heading = { fontSize: '14px', fontWeight: 900, color: C.text, margin: '0 0 4px' };
  const hint = { fontSize: '12px', color: C.textMid, margin: '0 0 12px' };
  const button = { padding: '9px 16px', borderRadius: '9px', border: `1px solid ${C.border}`, background: C.card, color: C.text, fontWeight: 800, cursor: 'pointer' };
  const hasSlabs = (form?.target_slabs.length || 0) > 0;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <div role="dialog" aria-modal="true" aria-labelledby="designation-incentive-title" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', width: '100%', maxWidth: '950px', padding: '24px', maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', marginBottom: '16px' }}>
          <div>
            <h3 id="designation-incentive-title" style={{ fontSize: '18px', fontWeight: 900, margin: 0, color: C.text }}>
              <FaCoins style={{ color: '#D97706', marginRight: '8px' }} />Designation-wise Incentive Rules
            </h3>
            <p style={{ ...hint, margin: '4px 0 0' }}>
              Each bank and designation is saved on its own.
              {goLiveMonth && ` These rules pay from ${formatMonth(goLiveMonth)}, with the salary.`}
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ ...button, alignSelf: 'flex-start' }}>✕</button>
        </div>

        {message && (
          <div role="status" style={{ padding: '10px 14px', borderRadius: '10px', marginBottom: '14px', fontSize: '13px', fontWeight: 700, color: message.error ? '#DC2626' : '#059669', background: message.error ? '#DC262615' : '#05966915' }}>
            {message.text}
          </div>
        )}

        {loading ? <p style={hint}>Loading...</p> : (
          <>
            <div style={{ ...section, ...grid }}>
              <div>
                <label htmlFor="dir-bank" style={label}>Bank *</label>
                <select id="dir-bank" style={field} value={form?.bank_id || ''} onChange={(e) => select(e.target.value, form?.designation || 'TC', form?.from)}>
                  <option value="">Select bank</option>
                  {banks.map((b) => <option key={b.id} value={b.id}>{b.bank_name || b.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="dir-designation" style={label}>Designation *</label>
                <select id="dir-designation" style={field} disabled={!form} value={form?.designation || 'TC'} onChange={(e) => select(form.bank_id, e.target.value, form.from)}>
                  {DESIGNATIONS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </div>
            </div>

            {form && (
              <form onSubmit={save}>
                <div style={{ ...section, ...grid }}>
                  {form.designation === 'TC' && (
                    <div>
                      <label htmlFor="dir-type" style={label}>Target type *</label>
                      <select id="dir-type" style={field} value={form.target_type} onChange={(e) => change({ target_type: e.target.value })}>
                        <option value="FIXED">Fixed monthly target</option>
                        <option value="SALARY_BASED">Based on monthly gross salary</option>
                      </select>
                    </div>
                  )}
                  {form.target_type === 'FIXED' ? (
                    <div>
                      <label htmlFor="dir-target" style={label}>Monthly target (cards) *</label>
                      <input id="dir-target" style={field} type="number" min="1" step="1" required value={form.fixed_target} onChange={(e) => change({ fixed_target: e.target.value })} />
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="dir-divisor" style={label}>Target = salary ÷ *</label>
                      <input id="dir-divisor" style={field} type="number" min="1" step="any" required value={form.salary_divisor} onChange={(e) => change({ salary_divisor: e.target.value })} />
                    </div>
                  )}
                  <div>
                    <label htmlFor="dir-from" style={label}>From month *</label>
                    <input id="dir-from" style={field} type="month" required value={form.from} onChange={(e) => change({ from: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor="dir-to" style={label}>To month *</label>
                    <input id="dir-to" style={field} type="month" required min={form.from} value={form.to} onChange={(e) => change({ to: e.target.value })} />
                  </div>
                </div>

                <div style={section}>
                  <h4 style={heading}>Card categories</h4>
                  <p style={hint}>
                    Priority cards fill the target first. {hasSlabs
                      ? 'Slabs are set, so these rates are not paid.'
                      : 'Each card above the target earns the rate of its category.'}
                    {form.designation !== 'TC' && ' The priority rate is also what is deducted for each card a TC is short of the target.'}
                  </p>
                  <div style={grid}>
                    {form.card_categories.map((item, index) => (
                      <div key={item.category}>
                        <label htmlFor={`dir-category-${index}`} style={label}>{item.category} (₹ per card) *</label>
                        <input id={`dir-category-${index}`} style={field} type="number" min="0" step="0.01" required value={item.incentive_rate} onChange={(e) => changeItem('card_categories', index, { incentive_rate: e.target.value })} />
                        <label style={{ ...label, marginTop: '8px', fontWeight: 700 }}>
                          <input type="radio" name="dir-priority" checked={form.priority_category === item.category} onChange={() => change({ priority_category: item.category })} style={{ marginRight: '6px' }} />
                          Priority category
                        </label>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={section}>
                  <h4 style={heading}>Progressive slabs (optional)</h4>
                  <p style={hint}>Paid from card 1 once the target is met. Leave the last &quot;to card&quot; empty for no limit.</p>
                  {form.target_slabs.map((slab, index) => (
                    <div key={index} style={{ ...grid, alignItems: 'end', marginBottom: '10px' }}>
                      <div>
                        <span style={label}>From card</span>
                        <div style={{ ...field, background: 'transparent' }}>{slabStart(index) + 1}</div>
                      </div>
                      <div>
                        <label htmlFor={`dir-slab-to-${index}`} style={label}>To card</label>
                        <input id={`dir-slab-to-${index}`} style={field} type="number" step="1" min={slabStart(index) + 1} placeholder="No limit" required={index < form.target_slabs.length - 1} value={slab.max_target} onChange={(e) => changeItem('target_slabs', index, { max_target: e.target.value })} />
                      </div>
                      <div>
                        <label htmlFor={`dir-slab-rate-${index}`} style={label}>₹ per card *</label>
                        <input id={`dir-slab-rate-${index}`} style={field} type="number" min="0" step="0.01" required value={slab.incentive} onChange={(e) => changeItem('target_slabs', index, { incentive: e.target.value })} />
                      </div>
                      <button type="button" style={{ ...button, color: '#DC2626' }} onClick={() => change({ target_slabs: form.target_slabs.filter((_, i) => i !== index) })}>Remove</button>
                    </div>
                  ))}
                  <button type="button" style={button} disabled={hasSlabs && form.target_slabs[form.target_slabs.length - 1].max_target === ''} onClick={() => change({ target_slabs: [...form.target_slabs, { max_target: '', incentive: '' }] })}>+ Add slab</button>
                </div>

                <div style={section}>
                  <h4 style={heading}>Cross-sale (optional)</h4>
                  <p style={hint}>Cards of this other bank earn the cross-sale rate once this bank&apos;s target is met.</p>
                  <div style={grid}>
                    <div>
                      <label htmlFor="dir-cross-bank" style={label}>Cross-sale bank</label>
                      <select id="dir-cross-bank" style={field} value={form.cross_sale_bank_id} onChange={(e) => change({ cross_sale_bank_id: e.target.value })}>
                        <option value="">None</option>
                        {banks.filter((b) => String(b.id) !== String(form.bank_id)).map((b) => <option key={b.id} value={b.id}>{b.bank_name || b.name}</option>)}
                      </select>
                    </div>
                    {form.cross_sale_bank_id && (
                      <div>
                        <label htmlFor="dir-cross-rate" style={label}>₹ per card *</label>
                        <input id="dir-cross-rate" style={field} type="number" min="0" step="0.01" required value={form.cross_sale_incentive_rate} onChange={(e) => change({ cross_sale_incentive_rate: e.target.value })} />
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ textAlign: 'right', marginBottom: '20px' }}>
                  <button type="submit" disabled={saving} style={{ ...button, background: C.teal, color: '#fff', border: 'none', padding: '11px 24px', cursor: saving ? 'not-allowed' : 'pointer' }}>
                    {saving ? 'Saving...' : `${form.id ? 'Update' : 'Save'} ${designationLabel(form.designation)} rule`}
                  </button>
                </div>
              </form>
            )}

            <h4 style={heading}>Saved rules</h4>
            {rules.length === 0 ? <p style={hint}>No rules saved yet.</p> : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '12px', marginTop: '10px' }}>
                {rules.map((rule) => (
                  <div key={rule.id} style={{ ...section, marginBottom: 0, fontSize: '12px', color: C.textMid }}>
                    <strong style={{ color: C.text, fontSize: '13px' }}>{rule.bank_name} · {designationLabel(rule.designation)}</strong>
                    <div style={{ marginTop: '6px' }}>Target: {rule.target_type === 'SALARY_BASED' ? `salary ÷ ${rule.salary_divisor}` : `${rule.fixed_target} cards`}</div>
                    {(rule.target_slabs || []).length > 0
                      ? rule.target_slabs.map((s) => <div key={s.min_target}>Cards {s.min_target + 1}{s.max_target === null ? '+' : `–${s.max_target}`}: {formatINR(s.incentive)}</div>)
                      : (rule.card_categories || []).map((c) => <div key={c.category}>{c.category}{c.category === rule.priority_category ? ' ★' : ''}: {formatINR(c.incentive_rate)}</div>)}
                    {rule.cross_sale_bank_id && <div>Cross-sale {rule.cross_sale_bank_name}: {formatINR(rule.cross_sale_incentive_rate)}</div>}
                    <div>{formatMonth(rule.effective_from)} – {formatMonth(rule.effective_to)}</div>
                    <button type="button" style={{ ...button, marginTop: '10px', padding: '6px 14px' }} onClick={() => { setMessage(null); setForm(formFromRule(rule)); }}>Edit</button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
