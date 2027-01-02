import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FaArrowDown, FaArrowUp, FaChevronDown, FaCoins, FaPlus, FaSearch, FaStar, FaTimes, FaTrash } from 'react-icons/fa';
import { useTheme } from '../../../contexts/ThemeContext';
import api from '../../../services/api';
import {
  DESIGNATIONS, GOLD, HEADER_BACKGROUND, INSURANCE_TYPES, MAX_DESCRIPTION, MAX_PRODUCTS, OPTIONS_URL, PLANS_URL, PRODUCT_CATEGORIES, SETUP_LABEL,
  currentMonth, designationLabel, formatINR, formatMonth, isCard, isDirectRate, isWholeMonths, lastDay, unitOf
} from './incentivePlan';

let nextKey = 1;
// edited: amounts were entered (or saved), so the Product Name and Bank Name above the form no longer change the item
const newItem = (category = 'CREDIT_CARD') => ({ key: nextKey++, edited: false, product_category: category, insurance_type: '', bank_id: '', target_type: 'FIXED', fixed_target: '', salary_divisor: '1000', card_categories: [], priority_category: '', target_slabs: [] });
const textRates = (categories) => categories.map((c) => ({ category: c.category, incentive_rate: String(c.incentive_rate) }));
const fromSaved = (item) => ({
  ...newItem(item.product_category || 'CREDIT_CARD'), edited: true, insurance_type: item.insurance_type || '', bank_id: item.bank_id || '', card_categories: textRates(item.card_categories), priority_category: item.priority_category || '',
  target_type: item.target_type || 'FIXED', fixed_target: isCard(item) ? (item.target_type === 'FIXED' ? String(item.fixed_target) : '') : String(item.fixed_target || ''), salary_divisor: String(item.salary_divisor || 1000),
  target_slabs: (item.target_slabs || []).map((s) => ({ max_target: s.max_target === null ? '' : String(s.max_target), unlimited: s.max_target === null, incentive: String(s.incentive) }))
});
const LAST_DATE = '2099-12-31';
/** The same bank can be used once as a card and once as a loan. */
const usedKey = (item) => (item.bank_id || item.insurance_type) && `${item.product_category}:${item.bank_id || item.insurance_type}`;

const productLabel = (category) => PRODUCT_CATEGORIES.find(([value]) => value === category)?.[1];
/** What a product of this category is for: [value, text] of the insurance types, or of the banks that offer it. A saved bank (`keep`) that no longer offers it stays visible. */
const choicesOf = (category, banks, keep) => {
  if (category === 'INSURANCE') return INSURANCE_TYPES;
  const offers = (b) => (category === 'LOAN_ON_CARD' ? b.loan_on_card : b.credit_card);
  return (banks.some(offers) ? banks.filter((b) => offers(b) || b.id === keep) : banks).map((b) => [b.id, b.name]);
};
const choiceField = (category) => (category === 'INSURANCE' ? 'insurance_type' : 'bank_id');
const pickRates = (set) => ({ card_categories: textRates(set), priority_category: set[0]?.category || '' });
/** The change that gives an item its bank or insurance type. The card categories and their rates come with the bank. */
const choose = (category, value, banks) => ({
  [choiceField(category)]: value,
  ...(category === 'CREDIT_CARD' ? { target_slabs: [], ...pickRates(banks.find((b) => b.id === value)?.category_sets[0] || []) } : {})
});

// "Sales" is every sales department: "Sales - <Bank>", "Sales & ...". The bank has its own filter.
const ALL_DEPARTMENTS = 'ALL';
const SALES = 'SALES';
const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const inDepartment = (person, department) => department === ALL_DEPARTMENTS || (department === SALES ? !!person.sales : sameText(person.department, department));

// In a style sheet and not inline: focus and placeholder cannot be styled inline
const fieldCss = (C, isDark) => {
  const focus = isDark ? C.blue : '#166397';
  const field = (state = '') => ['input:not([type="checkbox"]):not([type="radio"])', 'select', 'textarea', '.dir-field'].map((s) => `.dir-form ${s}${state}`).join(', ');
  return `
    .dir-form { color-scheme: ${isDark ? 'dark' : 'light'}; }
    ${field()} { background-color: ${isDark ? '#16241F' : '#F1F5F9'}; border: 1px solid ${isDark ? '#475569' : '#CBD5E1'}; transition: border-color .15s, box-shadow .15s; }
    ${field(':hover')} { border-color: ${isDark ? '#64748B' : '#94A3B8'}; }
    ${field(':focus')} { outline: none; border-color: ${focus}; box-shadow: 0 0 0 3px ${focus}40; }
    .dir-top, .dir-dates { display: grid; gap: 14px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .dir-dates { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .dir-wide { grid-column: span 2; }
    @media (max-width: 720px) { .dir-top, .dir-dates { grid-template-columns: minmax(0, 1fr); } .dir-wide { grid-column: auto; } }
    .dir-form input::placeholder, .dir-form textarea::placeholder { color: ${isDark ? '#94A3B8' : '#64748B'}; opacity: 1; }
  `;
};
const slabStart = (slabs, index) => (index === 0 ? 0 : Number(slabs[index - 1].max_target) || 0);
/** The slab above still needs its number of cards, so the first card of this slab is not known yet. */
const startUnknown = (slabs, index) => index > 0 && slabs[index - 1].max_target === '';

const EXAMPLE_TARGET = 36; // a salary-based target differs per person, so its slabs are explained with an example
/** The fixed target the slab inputs count from, so they show real card numbers. 0: they count from the target (salary-based, or no target yet). */
const slabBase = ({ target_type: type, fixed_target: fixed }) => (type !== 'SALARY_BASED' && Number.isInteger(Number(fixed)) && Number(fixed) > 0 ? Number(fixed) : 0);
/** "Card 25 to 34 (10 cards @ ₹100/card)" or "Card 35 and above (Unlimited @ ₹200/card)". Null while the slab is not complete or not valid. */
const slabHelp = (slabs, index, item) => {
  const from = slabStart(slabs, index) + 1;
  const { max_target: max, unlimited, incentive } = slabs[index];
  if (startUnknown(slabs, index) || (max === '' && !(unlimited && index === slabs.length - 1))) return null;
  const to = max === '' ? null : Number(max);
  if (to !== null && (!Number.isInteger(to) || to < from)) return null;
  const count = to === null ? 'Unlimited' : to === from ? '1 card' : `${to - from + 1} cards`;
  const size = `(${count}${incentive === '' ? '' : ` @ ${formatINR(incentive)}/card`})`;
  const salaryBased = item.target_type === 'SALARY_BASED';
  const target = salaryBased ? EXAMPLE_TARGET : slabBase(item);
  if (!target) return `Enter the target to see the card numbers ${size}`;
  const range = to === null ? `${target + from} and above` : to === from ? target + from : `${target + from} to ${target + to}`;
  return `${salaryBased ? `Example (if target = ${target}): ` : ''}Card ${range} ${size}`;
};

/**
 * Searchable checkbox list of the employees of one designation, with "All, including new joiners".
 * `matches`: ids that fit the department and bank filter. Selected people stay in the list also when they do not fit.
 * `bankFilter`: { name, others, include, onToggle } while the list is limited to the staff of a bank, else null.
 */
function EmployeePicker({ staff, matches, emptyDepartment, bankFilter, banks, selected, all, designation, onChange, styles, C }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const names = selected.map((id) => staff.find((s) => s.id === id)?.name).filter(Boolean);
  const summary = all ? `All ${designationLabel(designation)} employees in every department, including new joiners`
    : names.length === 0 ? 'Select employees' : `${names.length} selected: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`;
  const text = search.trim().toLowerCase();
  const found = staff.filter((s) => !text || `${s.name} ${s.code || ''}`.toLowerCase().includes(text));
  const shown = found.filter((s) => matches.has(s.id) || selected.includes(s.id));
  const addable = shown.filter((s) => !selected.includes(s.id));
  /** "E1 · TC · Sales - HDFC Bank · Banks: HDFC Bank, Axis Bank" */
  const details = (s) => {
    const names = banks.filter((b) => s.bank_ids?.includes(b.id.toLowerCase())).map((b) => b.name);
    return [s.code, s.former ? `no longer an active ${designationLabel(designation)}` : designationLabel(s.designation), s.department || 'No department', names.length ? `${names.length > 1 ? 'Banks' : 'Bank'}: ${names.join(', ')}` : 'No bank assigned'].filter(Boolean).join(' · ');
  };
  const row = { display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 12px', fontSize: '13px', color: C.text, cursor: 'pointer' };

  return (
    <div ref={box} style={{ position: 'relative' }} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <button type="button" id="dir-employees" className="dir-field" aria-haspopup="true" aria-expanded={open} aria-labelledby="dir-employees-label dir-employees" onClick={() => setOpen((v) => !v)}
        style={{ ...styles.field, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', textAlign: 'left', cursor: 'pointer', color: all || names.length ? C.text : C.textMid }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary}</span><FaChevronDown size={11} style={{ flexShrink: 0 }} />
      </button>
      {open && (
        <div role="group" aria-label="Employees" style={{ position: 'absolute', zIndex: 5, top: 'calc(100% + 4px)', left: 0, right: 0, background: C.card, border: `1px solid ${C.border}`, borderRadius: '12px', boxShadow: '0 14px 34px rgba(0,0,0,0.22)', overflow: 'hidden' }}>
          <label style={{ ...row, fontWeight: 800, borderBottom: `1px solid ${C.border}` }}>
            <input type="checkbox" checked={all} onChange={(e) => onChange({ all: e.target.checked, employee_ids: [] })} /> All {designationLabel(designation)} employees in every department, including new joiners
          </label>
          {!all && (
            <>
              <div style={{ position: 'relative', padding: '10px 12px' }}>
                <FaSearch size={12} style={{ position: 'absolute', left: '24px', top: '50%', transform: 'translateY(-50%)', color: C.textMid }} />
                <input type="search" aria-label="Search employees" placeholder="Search by name or code" value={search} onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} style={{ ...styles.field, paddingLeft: '34px' }} />
              </div>
              {bankFilter && (
                <label style={{ ...row, paddingTop: 0, fontSize: '12.5px', alignItems: 'flex-start' }}>
                  <input type="checkbox" style={{ marginTop: '2px' }} checked={bankFilter.include} onChange={(e) => bankFilter.onToggle(e.target.checked)} />
                  <span>Include unassigned-bank staff in same Dept &amp; Designation <span style={{ color: C.textMid }}>({bankFilter.others} without {bankFilter.name})</span></span>
                </label>
              )}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', padding: '8px 12px', borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, fontSize: '12px', color: C.textMid }}>
                <span role="status">{shown.length} shown, {selected.length} selected</span>
                <span style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" style={{ ...styles.button, padding: '6px 11px', fontSize: '12px', opacity: addable.length ? 1 : 0.5 }} aria-disabled={!addable.length}
                    onClick={() => onChange({ all: false, employee_ids: [...selected, ...addable.map((s) => s.id)] })}>Select all shown</button>
                  <button type="button" style={{ ...styles.button, padding: '6px 11px', fontSize: '12px', opacity: selected.length ? 1 : 0.5 }} aria-disabled={!selected.length}
                    onClick={() => onChange({ all: false, employee_ids: [] })}>Clear</button>
                </span>
              </div>
              <div style={{ maxHeight: '230px', overflowY: 'auto', paddingBottom: '6px' }}>
                {shown.map((s) => (
                  <label key={s.id} style={row}>
                    <input type="checkbox" checked={selected.includes(s.id)}
                      onChange={(e) => onChange({ all: false, employee_ids: e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id) })} />
                    <span style={{ minWidth: 0 }}><strong style={{ display: 'block' }}>{s.name}</strong><span style={{ display: 'block', color: C.textMid, fontSize: '12px', lineHeight: 1.45 }}>{details(s)}</span></span>
                  </label>
                ))}
                {shown.length === 0 && <div style={{ ...row, cursor: 'default', color: C.textMid }}>{!staff.length ? `No active ${designationLabel(designation)} found` : emptyDepartment && !text ? `No active ${designationLabel(designation)} in this department` : bankFilter && !bankFilter.include && bankFilter.others > 0 && !text ? `Nobody here is assigned to ${bankFilter.name}. Tick the box above to see the others.` : 'No match'}</div>}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Loan on Card or Insurance: bank or type, one rate and an optional target. Saved and shown, not paid yet. */
function SetupFields({ id, item, banks, used, onChange, styles, C }) {
  const insurance = item.product_category === 'INSURANCE';
  const unit = unitOf(item);
  const field = choiceField(item.product_category);
  const choices = choicesOf(item.product_category, banks, item.bank_id);
  return (
    <>
      <div style={styles.grid}>
        <div>
          <label htmlFor={`${id}-bank`} style={styles.label}>{insurance ? 'Insurance Type *' : 'Bank Name *'}</label>
          <select id={`${id}-bank`} required style={styles.field} value={item[field]} onChange={(e) => onChange({ [field]: e.target.value })}>
            <option value="">{insurance ? 'Select type' : 'Select bank'}</option>
            {choices.filter(([value]) => value === item[field] || !used.includes(`${item.product_category}:${value}`)).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-rate`} style={styles.label}>Incentive per {unit} (₹) *</label>
          <input id={`${id}-rate`} style={styles.field} type="number" min="0" step="0.01" required value={item.card_categories[0]?.incentive_rate ?? ''}
            onChange={(e) => onChange({ card_categories: [{ category: '', incentive_rate: e.target.value }] })} />
        </div>
        <div>
          <label htmlFor={`${id}-target`} style={styles.label}>Monthly target (optional)</label>
          <input id={`${id}-target`} style={styles.field} type="number" min="0" step="1" placeholder="No target" value={item.fixed_target} onChange={(e) => onChange({ fixed_target: e.target.value })} />
        </div>
      </div>
      <p style={{ ...styles.hint, margin: '12px 0 0', padding: '9px 12px', borderRadius: '10px', border: `1px dashed ${C.border}` }}>
        <strong style={{ color: C.text }}>{SETUP_LABEL}.</strong> This is saved with the plan and shown on it. It does not change any salary.
      </p>
    </>
  );
}

/** Bank and rates of one main or cross-sale product. The categories always come from the bank. */
function BankRates({ id, item, banks, used, onChange, withPriority, hint, styles, C }) {
  const bank = banks.find((b) => b.id === item.bank_id);
  const sets = bank?.category_sets || [];
  const direct = isDirectRate(item.card_categories);
  return (
    <>
      <div style={styles.grid}>
        <div>
          <label htmlFor={`${id}-bank`} style={styles.label}>Bank Name *</label>
          <select id={`${id}-bank`} required style={styles.field} value={item.bank_id}
            onChange={(e) => onChange(choose('CREDIT_CARD', e.target.value, banks))}>
            <option value="">Select bank</option>
            {choicesOf('CREDIT_CARD', banks, item.bank_id).filter(([value]) => value === item.bank_id || !used.includes(`CREDIT_CARD:${value}`)).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </div>
        {sets.length > 1 && (
          <div>
            <label htmlFor={`${id}-set`} style={styles.label}>Rates</label>
            <select id={`${id}-set`} style={styles.field} value={sets.findIndex((s) => s.length === item.card_categories.length)} onChange={(e) => onChange(pickRates(sets[Number(e.target.value)]))}>
              {sets.map((s, i) => <option key={s[0].category} value={i}>{isDirectRate(s) ? 'One rate per card' : `By category (${s.map((c) => c.category).join(' / ')})`}</option>)}
            </select>
          </div>
        )}
        {styles.extra}
      </div>
      {bank && (
        <div style={{ ...styles.grid, marginTop: '14px' }}>
          {item.card_categories.map((c, index) => (
            <div key={c.category}>
              <label htmlFor={`${id}-rate-${index}`} style={styles.label}>{direct ? 'Incentive per card (₹) *' : `${c.category} (₹ per card) *`}</label>
              <input id={`${id}-rate-${index}`} style={styles.field} type="number" min="0" step="0.01" required value={c.incentive_rate}
                onChange={(e) => onChange({ card_categories: item.card_categories.map((x, i) => (i === index ? { ...x, incentive_rate: e.target.value } : x)) })} />
              {withPriority && !direct && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '7px', fontSize: '12px', color: C.textMid, cursor: 'pointer' }}>
                  <input type="radio" name={`${id}-priority`} checked={item.priority_category === c.category} onChange={() => onChange({ priority_category: c.category })} /> Fills the target first
                </label>
              )}
            </div>
          ))}
        </div>
      )}
      {bank && hint && <p style={{ ...styles.hint, margin: '10px 0 0' }}>{hint}</p>}
    </>
  );
}

/**
 * Progressive slabs. Only the last one can be unlimited, and it has to be, or the cards above it would earn nothing.
 * Slabs are kept and saved relative to the target. With a fixed target the inputs show the real card numbers: target 30, slab 1 to 10 = card 31 to 40.
 */
function Slabs({ id, item, onChange, styles, C }) {
  const [editing, setEditing] = useState(null); // the slab whose limit has the focus: a limit that was cleared stays open there, to type a new one
  const slabs = item.target_slabs;
  const last = slabs.length - 1;
  const canAdd = last < 0 || (!startUnknown(slabs, last) && (slabs[last].max_target === '' || !!slabHelp(slabs, last, item)));
  const base = slabBase(item);
  const fromTarget = base ? '' : ' (above target)';
  const change = (index, patch) => onChange(slabs.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const focusCards = (index) => requestAnimationFrame(() => document.getElementById(`${id}-cards-${index}`)?.focus());
  const add = () => {
    onChange([...slabs.map((s) => ({ ...s, unlimited: false })), { max_target: '', unlimited: false, incentive: '' }]);
    // The number of cards can be typed at once, first in the slab above when that one has none yet
    focusCards(last >= 0 && slabs[last].max_target === '' ? last : last + 1);
  };
  const remove = (index) => onChange(slabs.filter((_, i) => i !== index).map((s, i, rest) => (i === rest.length - 1 && s.max_target === '' ? { ...s, unlimited: true } : s)));
  const pill = { display: 'inline-block', padding: '5px 12px', borderRadius: '14px', border: `1px solid ${C.teal}55`, background: `${C.teal}14`, color: C.text, fontSize: '12px', fontWeight: 700, lineHeight: 1.5 };
  return (
    <div style={{ marginTop: '14px' }}>
      {slabs.map((slab, index) => {
        const help = slabHelp(slabs, index, item);
        const start = slabStart(slabs, index);
        const unknown = startUnknown(slabs, index);
        const isLast = index === last;
        const unlimited = isLast && slab.unlimited;
        const empty = slab.max_target === '';
        let note = null;
        if (empty && !unlimited) note = `Enter the number of cards or the last card of this slab${isLast ? ', or tick Unlimited' : ''}.`;
        else if (isLast && !empty && help) note = 'Cards above this slab would earn nothing. Add another slab, or tick Unlimited.';
        // Number of cards and "To card" are two ways to enter the same limit; `offset` is what the input counts from
        const limit = (offset) => ({
          type: 'number', step: '1', min: start + 1 - offset, placeholder: unlimited ? 'No limit' : '', required: !unlimited, disabled: unlimited && editing !== index,
          'aria-describedby': help || note ? `${id}-help-${index}` : undefined, style: { ...styles.field, opacity: unlimited && editing !== index ? 0.65 : 1 },
          value: empty ? '' : Number(slab.max_target) - offset, onFocus: () => setEditing(index),
          onBlur: (e) => { if (![`${id}-cards-${index}`, `${id}-to-${index}`].includes(e.relatedTarget?.id)) setEditing(null); },
          onChange: (e) => change(index, e.target.value === '' ? { max_target: '', unlimited: isLast } : { max_target: String(Number(e.target.value) + offset), unlimited: false })
        });
        return (
          <div key={index} style={{ marginBottom: '16px' }}>
            <div style={{ ...styles.grid, gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', alignItems: 'end' }}>
              <div>
                <label htmlFor={`${id}-from-${index}`} style={styles.label}>From card{fromTarget}</label>
                <input id={`${id}-from-${index}`} readOnly title="Filled in automatically" placeholder="–" style={{ ...styles.field, backgroundColor: 'transparent', borderStyle: 'dashed' }} value={unknown ? '' : base + start + 1} />
              </div>
              <div>
                <label htmlFor={`${id}-cards-${index}`} style={styles.label}>Number of cards</label>
                <input id={`${id}-cards-${index}`} {...limit(start)} {...(unknown ? { value: '', disabled: true } : {})} />
              </div>
              <div>
                <label htmlFor={`${id}-to-${index}`} style={styles.label}>To card{fromTarget}</label>
                <input id={`${id}-to-${index}`} {...limit(-base)} />
              </div>
              <div>
                <label htmlFor={`${id}-slab-${index}`} style={styles.label}>₹ per card *</label>
                <input id={`${id}-slab-${index}`} style={styles.field} type="number" min="0" step="0.01" required value={slab.incentive} onChange={(e) => change(index, { incentive: e.target.value })} />
              </div>
              <button type="button" style={{ ...styles.button, color: '#DC2626' }} onClick={() => remove(index)}>Remove slab</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 14px', marginTop: '8px' }}>
              {isLast && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12.5px', fontWeight: 700, color: C.text, cursor: 'pointer' }}>
                  <input type="checkbox" id={`${id}-unlimited-${index}`} checked={unlimited}
                    onChange={(e) => { change(index, { max_target: '', unlimited: e.target.checked }); if (!e.target.checked) focusCards(index); }} /> Unlimited (and above)
                </label>
              )}
              {(help || note) && (
                <span id={`${id}-help-${index}`} style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px' }}>
                  {help && <span data-badge style={pill}>{help}</span>}
                  {note && <span style={styles.hint}>{note}</span>}
                </span>
              )}
            </div>
          </div>
        );
      })}
      <button type="button" style={{ ...styles.button, opacity: canAdd ? 1 : 0.5 }} disabled={!canAdd} onClick={add}>
        <FaPlus size={10} /> Add progressive slab
      </button>
    </div>
  );
}

/** Adds an incentive plan, or edits `plan`: who it is for, up to 3 main products and any number of cross-sale products. */
export default function DesignationIncentiveModal({ plan = null, onClose, onSaved }) {
  const { C, isDark } = useTheme();
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // These only shorten the employee list. They are not saved with the plan.
  const [department, setDepartment] = useState(ALL_DEPARTMENTS);
  const [includeOthers, setIncludeOthers] = useState(false);
  // Product Name and Bank Name above the form. choice: bank id or insurance type, '' = all
  const [product, setProduct] = useState(plan?.products[0]?.product_category || 'CREDIT_CARD');
  const [choice, setChoice] = useState(plan?.products[0]?.bank_id || plan?.products[0]?.insurance_type || '');
  const body = useRef(null);
  const [form, setForm] = useState(() => (plan ? {
    designation: plan.designation, all: plan.applies_to === 'ALL', employee_ids: plan.employees.map((e) => e.id),
    from: plan.effective_from, to: plan.effective_to, products: plan.products.map(fromSaved), cross_sales: plan.cross_sales.map(fromSaved), description: plan.description || ''
  } : { designation: 'TC', all: false, employee_ids: [], from: `${currentMonth()}-01`, to: lastDay(currentMonth()), products: [newItem()], cross_sales: [], description: '' }));

  useEffect(() => {
    let active = true;
    api.get(OPTIONS_URL).then((res) => {
      if (!active) return;
      const loaded = res.data.data;
      setOptions(loaded);
      setForm((f) => ({
        ...f,
        ...(!plan && loaded.go_live_month > f.from.slice(0, 7) ? { from: `${loaded.go_live_month}-01`, to: lastDay(loaded.go_live_month) } : {}),
        // The list has one entry per person; a plan can name another employee row of the same person
        employee_ids: [...new Set(f.employee_ids.map((id) => loaded.employees.find((e) => e.ids.includes(id))?.id || id))]
      }));
    }).catch((err) => { if (active) setError(err.response?.data?.message || 'The banks and employees could not be loaded'); });
    return () => { active = false; };
  }, [plan]);

  const banks = options?.banks || [];
  const staff = useMemo(() => {
    const current = (options?.employees || []).filter((e) => e.designation === form.designation);
    // Promoted or left since the plan was saved: still shown, so they can be taken out
    const former = !plan || plan.designation !== form.designation || !options ? [] : plan.employees
      .filter((e) => !current.some((s) => s.ids.includes(e.id)))
      .map((e) => ({ ...e, id: options.employees.find((o) => o.ids.includes(e.id))?.id || e.id, former: true }));
    return [...current, ...former];
  }, [options, plan, form.designation]);

  const { teams = [], others: otherDepartments = [] } = options?.departments || {};
  const choices = choicesOf(product, banks, choice);
  // Insurance has no bank, so nothing is filtered by bank then
  const filterBank = product === 'INSURANCE' ? undefined : banks.find((b) => b.id === choice);
  const departmentStaff = staff.filter((s) => inDepartment(s, department));
  const ofBank = filterBank ? departmentStaff.filter((s) => s.bank_ids?.includes(filterBank.id.toLowerCase())) : departmentStaff;
  const matches = new Set((includeOthers ? departmentStaff : ofBank).map((s) => s.id));
  const bankFilter = filterBank ? { name: filterBank.name, others: departmentStaff.length - ofBank.length, include: includeOthers, onToggle: setIncludeOthers } : null;

  const change = (patch) => setForm((f) => ({ ...f, ...patch }));
  const changeItem = (list, key, patch) => {
    const onlyBank = 'bank_id' in patch || 'insurance_type' in patch;
    setForm((f) => ({ ...f, [list]: f[list].map((item) => (item.key === key ? { ...item, ...patch, edited: item.edited || !onlyBank } : item)) }));
    // The bank of Product #1 and the Bank Name above follow each other
    const first = form.products[0];
    if (onlyBank && first.key === key && first.product_category === product) setChoice(patch[choiceField(product)]);
  };
  /** Gives Product #1 the bank or type chosen above, unless its amounts are entered already or another product has that bank. */
  const fillFirst = (f, category, value) => {
    const [first, ...rest] = f.products;
    const taken = [...rest, ...f.cross_sales].map(usedKey).includes(`${category}:${value}`);
    return !value || taken || first.edited || first.product_category !== category ? f : { ...f, products: [{ ...first, ...choose(category, value, banks) }, ...rest] };
  };
  const changeChoice = (value) => { setChoice(value); setForm((f) => fillFirst(f, product, value)); };
  const changeProduct = (category) => {
    const value = choicesOf(category, banks).some(([id]) => id === choice) ? choice : '';
    const follow = (item) => (item.edited || item.product_category === category ? item : { ...newItem(category), key: item.key });
    setProduct(category);
    setChoice(value);
    setForm((f) => fillFirst({ ...f, products: f.products.map(follow), cross_sales: f.cross_sales.map(follow) }, category, value));
  };
  const removeItem = (list, key) => setForm((f) => ({ ...f, [list]: f[list].filter((item) => item.key !== key) }));
  const move = (index, step) => setForm((f) => {
    const products = [...f.products];
    [products[index], products[index + step]] = [products[index + step], products[index]];
    return { ...f, products };
  });
  const changeDesignation = (designation) => setForm((f) => ({
    ...f, designation, employee_ids: [], products: f.products.map((p) => (designation === 'TC' ? p : { ...p, target_type: 'FIXED' }))
  }));

  const used = [...form.products, ...form.cross_sales].map(usedKey).filter(Boolean);
  const firstCard = form.products.find(isCard); // its target unlocks the credit card cross-sale
  const firstBank = banks.find((b) => b.id === firstCard?.bank_id)?.name;
  const fail = (text) => { setError(text); body.current?.scrollTo({ top: 0, behavior: 'smooth' }); };

  const save = async (e) => {
    e.preventDefault();
    if (!form.all && form.employee_ids.length === 0) { fail('Please select at least one employee'); return; }
    if (form.to < form.from) { fail('To Date cannot be before From Date'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await api.post(PLANS_URL, {
        id: plan?.id || null, designation: form.designation, applies_to: form.all ? 'ALL' : 'SELECTED', employee_ids: form.all ? [] : form.employee_ids,
        effective_from: form.from, effective_to: form.to, description: form.description.trim(),
        products: form.products.map((p) => ({
          product_category: p.product_category, insurance_type: p.insurance_type || null, bank_id: p.bank_id || null, target_type: p.target_type, fixed_target: p.fixed_target, salary_divisor: p.salary_divisor,
          card_categories: p.card_categories, priority_category: p.priority_category,
          target_slabs: p.target_slabs.map((s, i) => ({ min_target: slabStart(p.target_slabs, i), max_target: s.max_target === '' ? null : Number(s.max_target), incentive: s.incentive }))
        })),
        cross_sales: form.cross_sales.map((c) => ({ product_category: c.product_category, insurance_type: c.insurance_type || null, bank_id: c.bank_id || null, fixed_target: c.fixed_target, card_categories: c.card_categories }))
      });
      onSaved(res.data?.message || 'Incentive plan saved');
    } catch (err) {
      fail(err.response?.data?.message || 'The incentive plan could not be saved');
      setSaving(false);
    }
  };

  const styles = {
    label: { display: 'block', fontSize: '12px', fontWeight: 800, color: C.textMid, marginBottom: '6px' },
    field: { width: '100%', padding: '10px 12px', borderRadius: '10px', color: C.text, boxSizing: 'border-box', fontSize: '13.5px', minHeight: '41px' },
    grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '14px' },
    hint: { fontSize: '12px', color: C.textMid, margin: 0, lineHeight: 1.5 },
    button: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '7px', padding: '9px 14px', borderRadius: '10px', border: `1px solid ${C.border}`, background: C.card, color: C.text, fontWeight: 800, fontSize: '12.5px', cursor: 'pointer' }
  };
  const section = { border: `1px solid ${C.border}`, borderRadius: '16px', padding: '18px', marginBottom: '16px', background: C.card };
  const heading = { fontSize: '15px', fontWeight: 900, color: C.text, margin: 0 };
  const addButton = { ...styles.button, borderStyle: 'dashed', borderColor: C.teal, color: C.teal, width: '100%', padding: '12px' };
  const iconButton = (disabled) => ({ ...styles.button, padding: '8px 10px', opacity: disabled ? 0.35 : 1, cursor: disabled ? 'default' : 'pointer' });

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(8,20,34,0.68)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '14px' }}>
      <form className="dir-form" role="dialog" aria-modal="true" aria-labelledby="designation-incentive-title" onSubmit={save} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
        style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: '20px', width: '100%', maxWidth: '960px', maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 28px 70px rgba(0,0,0,0.4)' }}>
        <style>{fieldCss(C, isDark)}</style>
        <div style={{ background: HEADER_BACKGROUND, color: '#fff', padding: '18px 22px', display: 'flex', justifyContent: 'space-between', gap: '12px', borderBottom: `3px solid ${GOLD}` }}>
          <div style={{ minWidth: 0 }}>
            <h3 id="designation-incentive-title" style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '18px', fontWeight: 900, margin: 0, color: '#fff' }}>
              <FaCoins style={{ color: GOLD, flexShrink: 0 }} />Designation-wise Incentive Rules
            </h3>
            <p style={{ fontSize: '12.5px', margin: '5px 0 0', color: '#D5E2EE' }}>
              {plan ? 'Edit this plan.' : 'New plan.'}{options?.go_live_month ? ` Incentives are paid with the salary from ${formatMonth(options.go_live_month)}.` : ''}
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ display: 'grid', placeItems: 'center', padding: 0, background: 'rgba(255,255,255,0.14)', color: '#fff', border: 'none', borderRadius: '10px', width: '36px', height: '36px', flexShrink: 0, cursor: 'pointer' }}><FaTimes /></button>
        </div>

        <div ref={body} style={{ overflowY: 'auto', padding: '18px 20px', flex: 1 }}>
          {error && <div role="alert" style={{ padding: '11px 14px', borderRadius: '10px', marginBottom: '14px', fontSize: '13px', fontWeight: 700, color: '#DC2626', background: '#DC262615' }}>{error}</div>}
          {!options ? !error && <p style={styles.hint}>Loading...</p> : (
            <>
              <section style={section}>
                <div className="dir-top">
                  <div>
                    <label htmlFor="dir-product-name" style={styles.label}>Product Name</label>
                    <select id="dir-product-name" style={styles.field} value={product} onChange={(e) => changeProduct(e.target.value)}>
                      {PRODUCT_CATEGORIES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="dir-department" style={styles.label}>Department</label>
                    <select id="dir-department" style={styles.field} value={department} onChange={(e) => setDepartment(e.target.value)}>
                      <option value={ALL_DEPARTMENTS}>All</option>
                      <option value={SALES}>Sales</option>
                      {[...teams, ...otherDepartments].map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="dir-bank-name" style={styles.label}>{product === 'INSURANCE' ? 'Insurance Type' : 'Bank Name'}</label>
                    <select id="dir-bank-name" style={styles.field} value={choice} onChange={(e) => changeChoice(e.target.value)}>
                      <option value="">{product === 'INSURANCE' ? 'All types' : 'All Banks'}</option>
                      {choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="dir-designation" style={styles.label}>Designation *</label>
                    <select id="dir-designation" style={styles.field} value={form.designation} onChange={(e) => changeDesignation(e.target.value)}>
                      {DESIGNATIONS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </select>
                  </div>
                  <div className="dir-wide">
                    <span id="dir-employees-label" style={styles.label}>Employee Name *</span>
                    <EmployeePicker key={form.designation} staff={staff} matches={matches} emptyDepartment={departmentStaff.length === 0} bankFilter={bankFilter} banks={banks} selected={form.employee_ids} all={form.all} designation={form.designation} onChange={change} styles={styles} C={C} />
                    <p style={{ ...styles.hint, marginTop: '6px' }}>
                      {form.all ? 'The plan covers the whole designation. Department and bank do not limit it.'
                        : `The list shows ${matches.size} ${designationLabel(form.designation)} ${filterBank && !includeOthers ? `assigned to ${filterBank.name}` : 'employees'}${department === ALL_DEPARTMENTS ? '' : ' in this department'}.`}
                    </p>
                  </div>
                </div>
                <div className="dir-dates" style={{ marginTop: '14px' }}>
                  <div>
                    <label htmlFor="dir-from" style={styles.label}>From Date *</label>
                    <input id="dir-from" style={styles.field} type="date" required max={LAST_DATE} value={form.from} onChange={(e) => change({ from: e.target.value })} />
                  </div>
                  <div>
                    <label htmlFor="dir-to" style={styles.label}>To Date *</label>
                    <input id="dir-to" style={styles.field} type="date" required min={form.from} max={LAST_DATE} value={form.to} onChange={(e) => change({ to: e.target.value })} />
                  </div>
                </div>
                {form.from && form.to && !isWholeMonths(form.from, form.to) && (
                  <p style={{ ...styles.hint, marginTop: '12px' }}>Only cards dated from From Date to To Date count. A month covered only partly keeps its full monthly target.</p>
                )}
              </section>

              <div style={{ margin: '4px 2px 12px' }}>
                <h4 style={heading}>Products / Banks ({form.products.length} of {MAX_PRODUCTS})</h4>
                <p style={styles.hint}>
                  Each product has its own target. Missing one pays ₹0 for that product only. New products are added as <strong>{productLabel(product)}</strong>, the Product Name above. Products you have filled in keep theirs.
                  {form.designation !== 'TC' && ' Own and team cards count. The rate that fills the target first is also deducted for each card a TC is short.'}
                </p>
              </div>
              {form.products.map((item, index) => {
                const id = `dir-product-${index}`;
                const salaryBased = item.target_type === 'SALARY_BASED';
                const target = (
                  <>
                    {form.designation === 'TC' && (
                      <div>
                        <label htmlFor={`${id}-type`} style={styles.label}>Target type *</label>
                        <select id={`${id}-type`} style={styles.field} value={item.target_type} onChange={(e) => changeItem('products', item.key, { target_type: e.target.value })}>
                          <option value="FIXED">Fixed monthly target</option>
                          <option value="SALARY_BASED">Based on monthly gross salary</option>
                        </select>
                      </div>
                    )}
                    <div>
                      <label htmlFor={`${id}-target`} style={styles.label}>{salaryBased ? 'Target = salary ÷ *' : 'Target cards per month *'}</label>
                      {salaryBased
                        ? <input id={`${id}-target`} style={styles.field} type="number" min="1" step="any" required value={item.salary_divisor} onChange={(e) => changeItem('products', item.key, { salary_divisor: e.target.value })} />
                        : <input id={`${id}-target`} style={styles.field} type="number" min="1" step="1" required value={item.fixed_target} onChange={(e) => changeItem('products', item.key, { fixed_target: e.target.value })} />}
                    </div>
                  </>
                );
                return (
                  <section key={item.key} aria-label={`Product ${index + 1}`} style={{ ...section, borderLeft: `4px solid ${index === 0 ? GOLD : C.border}` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px', flexWrap: 'wrap' }}>
                      <strong style={{ color: C.text, fontSize: '14px' }}>Product #{index + 1}</strong>
                      <span style={{ ...styles.hint, fontWeight: 700 }}>{productLabel(item.product_category)}</span>
                      {index === 0 && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 11px', borderRadius: '999px', background: GOLD, color: '#1F2937', fontSize: '11.5px', fontWeight: 900 }}><FaStar size={10} /> First Priority</span>}
                      <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px' }}>
                        <button type="button" aria-label={`Move product ${index + 1} up`} disabled={index === 0} style={iconButton(index === 0)} onClick={() => move(index, -1)}><FaArrowUp /></button>
                        <button type="button" aria-label={`Move product ${index + 1} down`} disabled={index === form.products.length - 1} style={iconButton(index === form.products.length - 1)} onClick={() => move(index, 1)}><FaArrowDown /></button>
                        <button type="button" aria-label={`Remove product ${index + 1}`} disabled={form.products.length === 1} style={{ ...iconButton(form.products.length === 1), color: '#DC2626' }} onClick={() => removeItem('products', item.key)}><FaTrash /></button>
                      </span>
                    </div>
                    {!isCard(item) ? <SetupFields id={id} item={item} banks={banks} used={used} C={C} styles={styles} onChange={(patch) => changeItem('products', item.key, patch)} /> : <BankRates id={id} item={item} banks={banks} used={used} withPriority C={C} styles={{ ...styles, extra: target }} onChange={(patch) => changeItem('products', item.key, patch)}
                      hint={item.target_slabs.length ? `${slabBase(item) ? 'Slabs start at the first card after the target.' : 'Slabs apply only to cards above the target: slab card 1 is the first card after it.'} Cards up to the target pay ₹0. The rates above are not added.` : 'Each card above the target earns its rate.'} />}
                    {isCard(item) && item.bank_id && <Slabs id={id} item={item} onChange={(target_slabs) => changeItem('products', item.key, { target_slabs })} styles={styles} C={C} />}
                  </section>
                );
              })}
              {form.products.length < MAX_PRODUCTS && (
                <button type="button" style={{ ...addButton, marginBottom: '22px' }} onClick={() => change({ products: [...form.products, newItem(product)] })}><FaPlus size={11} /> Add product</button>
              )}

              <div style={{ margin: '6px 2px 12px' }}>
                <h4 style={heading}>Cross-sale products</h4>
                <p style={styles.hint}>
                  Credit cards unlock when the {firstBank ? <strong>{firstBank}</strong> : firstCard ? 'First Priority' : 'first Credit Card'} target is met. Then every card earns its rate, from the first card.
                  {!firstCard && ' Credit Card cross-sale needs a Credit Card product above.'}
                </p>
              </div>
              {form.cross_sales.map((item, index) => (
                <section key={item.key} aria-label={`Cross-sale ${index + 1}`} style={section}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <span><strong style={{ color: C.text, fontSize: '14px' }}>Cross-sale #{index + 1}</strong> <span style={{ ...styles.hint, fontWeight: 700, marginLeft: '6px' }}>{productLabel(item.product_category)}</span></span>
                    <button type="button" aria-label={`Remove cross-sale ${index + 1}`} style={{ ...iconButton(false), color: '#DC2626' }} onClick={() => removeItem('cross_sales', item.key)}><FaTrash /></button>
                  </div>
                  {isCard(item)
                    ? <BankRates id={`dir-cross-${index}`} item={item} banks={banks} used={used} C={C} styles={styles} onChange={(patch) => changeItem('cross_sales', item.key, patch)} />
                    : <SetupFields id={`dir-cross-${index}`} item={item} banks={banks} used={used} C={C} styles={styles} onChange={(patch) => changeItem('cross_sales', item.key, patch)} />}
                </section>
              ))}
              <button type="button" style={addButton} onClick={() => change({ cross_sales: [...form.cross_sales, newItem(product)] })}><FaPlus size={11} /> Add cross-sale product</button>

              <div style={{ margin: '22px 2px 4px' }}>
                <label htmlFor="dir-description" style={{ ...heading, display: 'block', marginBottom: '4px' }}>Description</label>
                <p id="dir-description-hint" style={{ ...styles.hint, marginBottom: '8px' }}>Optional. Employees on this plan see it in My Incentives.</p>
                <textarea id="dir-description" aria-describedby="dir-description-hint" rows={4} maxLength={MAX_DESCRIPTION} placeholder="Add notes or conditions for this plan"
                  style={{ ...styles.field, display: 'block', resize: 'vertical', minHeight: '96px', fontFamily: 'inherit', lineHeight: 1.5 }}
                  value={form.description} onChange={(e) => change({ description: e.target.value })} />
                <div style={{ ...styles.hint, textAlign: 'right', marginTop: '4px' }}>{form.description.length} / {MAX_DESCRIPTION}</div>
              </div>
            </>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', padding: '14px 20px', borderTop: `1px solid ${C.border}`, background: C.card }}>
          <button type="button" style={{ ...styles.button, padding: '11px 18px' }} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={saving || !options} style={{ ...styles.button, background: C.teal, borderColor: C.teal, color: C.bg, padding: '11px 24px', opacity: saving || !options ? 0.6 : 1 }}>
            {saving ? 'Saving...' : plan ? 'Update plan' : 'Save plan'}
          </button>
        </div>
      </form>
    </div>
  );
}
