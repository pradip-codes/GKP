import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { MdSmartphone, MdTv, MdSubscriptions, MdRefresh, MdReceiptLong, MdFlashOn, MdDirectionsCar, MdAccountBalance, MdSearch, MdExpandMore, MdCheckCircle, MdLock } from 'react-icons/md';
import { useTheme, makeS } from '../../../contexts/ThemeContext';
import { rechargeService } from '../../../services/recharge.api';
import { MyRequests } from '../../services/AssistedService';
import RechargeResult from './RechargeResult';

const SERVICES = [
  { id: 'prepaid', label: 'Prepaid', icon: MdSmartphone, numberLabel: 'Mobile number', circle: true },
  { id: 'postpaid', label: 'Postpaid', icon: MdReceiptLong, numberLabel: 'Mobile number', circle: true, bill: true },
  { id: 'dth', label: 'DTH', icon: MdTv, numberLabel: 'Customer ID / smart card number' },
  { id: 'electricity', label: 'Electricity', icon: MdFlashOn, numberLabel: 'Consumer number', email: true, bill: true },
  { id: 'ott', label: 'OTT', icon: MdSubscriptions, numberLabel: 'Mobile number', email: true },
  { id: 'fastag', label: 'FASTag', icon: MdDirectionsCar },
  { id: 'loan', label: 'Loan Repay', icon: MdAccountBalance },
];
// The dashboard boxes. Each one opens only its own services.
const GROUPS = [
  { label: 'Recharge', icon: MdSmartphone, services: ['prepaid', 'postpaid'] },
  { label: 'Bill', icon: MdReceiptLong, services: ['dth', 'ott', 'electricity'] },
  { label: 'FASTag', icon: MdDirectionsCar, services: ['fastag'] },
  { label: 'Loan Repay', icon: MdAccountBalance, services: ['loan'] },
];
const EMPTY = { number: '', operator: '', circle: '', email: '', amount: '', planId: '' };
const inr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const messageOf = (err, fallback) => err?.response?.data?.message || err?.message || fallback;

const SEARCH_FROM = 8; // longer lists get a search box
const HERO = 'linear-gradient(135deg, #007552, #063F38)';
const BRANDS = [['airtel', '#D90000'], ['jio', '#0A2885'], ['bsnl', '#1565A8'], ['vi ', '#C8102E'], ['idea', '#8A6100'], ['tata', '#5B2A86'], ['dish', '#C2410C'], ['videocon', '#6D28D9'], ['sun', '#B45309'], ['sony', '#1F2937'], ['zee', '#7E22CE']];
const brandColor = (name) => BRANDS.find(([word]) => `${name.toLowerCase()} `.startsWith(word))?.[1] || '#007552';

const chipStyle = (C, on) => ({
  padding: '10px 14px', borderRadius: '10px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '13px', fontWeight: 700, textAlign: 'left',
  border: `1.5px solid ${on ? C.primary : C.border}`, background: on ? `${C.primary}18` : C.bgSecondary, color: C.text,
});

function SearchBox({ value, onChange, label }) {
  const { C } = useTheme();
  const S = makeS(C);
  return (
    <div style={{ position: 'relative' }}>
      <MdSearch size={18} aria-hidden="true" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: C.textMid }} />
      {/* Enter in a search box must not submit the payment form around it */}
      <input type="text" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} style={{ ...S.input, paddingLeft: '38px' }} />
    </div>
  );
}

function Badge({ name, size = 38 }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', background: brandColor(name), color: '#fff', fontWeight: 800, fontSize: size * 0.42 }}>{name[0]}</span>
  );
}

/** A closed field that shows its list on click, and closes once an option is chosen. */
function Picker({ id, label, placeholder, options, value, open, badges, disabled, onToggle, onChange }) {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const [search, setSearch] = useState('');
  const selected = options.find((o) => String(o.code) === value);
  const shown = options.filter((o) => o.name.toLowerCase().includes(search.trim().toLowerCase()));
  const toggle = (next) => { setSearch(''); onToggle(next); };
  return (
    <div onKeyDown={(e) => { if (e.key === 'Escape' && open) toggle(false); }}>
      <span id={`${id}-label`} style={S.label}>{label}</span>
      <button type="button" id={id} disabled={disabled} aria-expanded={open} aria-labelledby={`${id}-label ${id}`} onClick={() => toggle(!open)}
        style={{ ...S.input, minHeight: '56px', padding: '8px 14px', display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', textAlign: 'left', borderColor: open ? C.primary : C.border }}>
        {badges && selected && <Badge name={selected.name} />}
        <span style={{ flex: 1, minWidth: 0, fontSize: '15px', fontWeight: selected ? 700 : 500, color: selected ? C.text : C.textMid }}>{selected?.name || placeholder}</span>
        <MdExpandMore size={24} color={C.primary} style={{ flexShrink: 0, transition: 'transform 0.2s', transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>
      {open && (
        <div style={{ marginTop: '8px', padding: '8px', borderRadius: '14px', border: `1px solid ${C.border}`, background: C.card, boxShadow: '0 10px 28px rgba(0,0,0,0.14)' }}>
          {options.length > SEARCH_FROM && <SearchBox value={search} onChange={setSearch} label={t('Search by name or state')} />}
          <div role="group" aria-labelledby={`${id}-label`} style={{ maxHeight: '264px', overflowY: 'auto', marginTop: options.length > SEARCH_FROM ? '6px' : 0 }}>
            {shown.map((o) => {
              const on = String(o.code) === value;
              return (
                <button key={o.code} type="button" aria-pressed={on} onClick={() => { setSearch(''); onChange(String(o.code)); }}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '12px', padding: '9px 10px', border: 'none', borderRadius: '10px', background: on ? `${C.primary}18` : 'transparent', color: C.text, cursor: 'pointer', fontFamily: 'inherit', fontSize: '14px', fontWeight: 600, textAlign: 'left' }}>
                  {badges && <Badge name={o.name} size={34} />}
                  <span style={{ flex: 1 }}>{o.name}</span>
                  {on && <MdCheckCircle size={20} color={C.primary} />}
                </button>
              );
            })}
            {shown.length === 0 && <p style={{ color: C.textMid, fontSize: '13px', margin: '10px' }}>{t('Nothing found.')}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/** Plans as cards, with category tabs and a search by price or benefit. */
function PlanList({ groups, isChosen, disabled, onChoose }) {
  const { t } = useTranslation();
  const { C } = useTheme();
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const text = search.trim().toLowerCase();
  const shown = groups.filter((g) => !category || g.category === category)
    .flatMap((g) => g.plans.map((plan) => ({ ...plan, category: g.category })))
    .filter((p) => !text || `${p.amount} ${p.validity} ${p.description}`.toLowerCase().includes(text));
  if (groups.every((g) => g.plans.length === 0)) return <p style={{ color: C.textMid, fontSize: '13px', margin: 0 }}>{t('No plans found.')}</p>;
  return (
    <div style={{ display: 'grid', gap: '10px' }}>
      <strong style={{ fontSize: '15px', color: C.text }}>{t('Choose a plan')}</strong>
      <SearchBox value={search} onChange={setSearch} label={t('Search by price or benefit')} />
      {groups.length > 1 && (
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
          {['', ...groups.map((g) => g.category)].map((c) => (
            <button key={c || 'all'} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} style={{ ...chipStyle(C, category === c), flexShrink: 0, padding: '7px 12px', fontSize: '12px' }}>{c || t('All')}</button>
          ))}
        </div>
      )}
      <div style={{ maxHeight: '340px', overflowY: 'auto', display: 'grid', gap: '8px' }}>
        {shown.length === 0 && <p style={{ color: C.textMid, fontSize: '13px', margin: 0 }}>{t('No plans found.')}</p>}
        {shown.map((plan, i) => (
          <button key={`${plan.category}-${plan.amount}-${i}`} type="button" disabled={disabled} aria-pressed={isChosen(plan)} onClick={() => onChoose(plan)}
            style={{ ...chipStyle(C, isChosen(plan)), display: 'flex', gap: '14px', padding: '12px 14px' }}>
            <span style={{ fontSize: '17px', fontWeight: 800, minWidth: '64px' }}>{inr(plan.amount)}</span>
            <span style={{ minWidth: 0, fontWeight: 500, fontSize: '12px', lineHeight: 1.45, color: C.textMid }}>
              {plan.validity && <strong style={{ display: 'block', fontSize: '13px', color: C.text }}>{plan.validity}</strong>}
              {plan.description}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** ?service=dth opens the Bill box on DTH. Without a service, the boxes are shown. */
export default function RechargePage() {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const [params, setParams] = useSearchParams();
  const service = params.get('service');
  const group = GROUPS.find((g) => g.services.includes(service));
  if (group) return <RechargeForm key={service} group={group} initial={service} />;
  return (
    <div style={{ ...S.card, maxWidth: '1100px', margin: '0 auto' }}>
      <h2 style={{ fontSize: '20px', fontWeight: 800, color: C.text, margin: '0 0 16px' }}>{t('Recharge & Bills')}</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '12px' }}>
        {GROUPS.map(({ label, icon: Icon, services }) => (
          <button key={label} type="button" onClick={() => setParams({ service: services[0] })}
            style={{ ...chipStyle(C, false), display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', padding: '20px 8px' }}>
            <Icon size={28} color={C.primary} /> {t(label)}
          </button>
        ))}
      </div>
    </div>
  );
}

function RechargeForm({ group, initial }) {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const statusColor = { SUCCESS: C.green, PENDING: '#D97706', FAILED: '#DC2626' };

  const [config, setConfig] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [active, setActive] = useState(initial);
  const [form, setForm] = useState(EMPTY);
  const [plans, setPlans] = useState(null); // [{ category, plans }]
  const [plansBusy, setPlansBusy] = useState(false);
  const [bill, setBill] = useState(null); // { amount, customer_name, due_date, part_payment }
  const [billBusy, setBillBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { text, status }
  const [picking, setPicking] = useState(''); // the open list: operator or circle
  const [result, setResult] = useState(null); // the finished payment
  const [history, setHistory] = useState([]);
  const requestKey = useRef('');
  const plansFor = useRef('');

  const service = SERVICES.find((s) => s.id === active);
  const numbersOnly = { dth: '[0-9]{6,20}', electricity: '[0-9]{4,20}' }[active];
  const available = Boolean(config?.services?.[active]?.available);
  const operators = config?.services?.[active]?.operators || [];

  const loadHistory = useCallback(async () => {
    try {
      setHistory((await rechargeService.getTransactions()).transactions);
    } catch { /* the form still works without the history */ }
  }, []);

  const loadConfig = useCallback(async () => {
    setLoadError('');
    try {
      setConfig(await rechargeService.getConfig());
    } catch (err) {
      setLoadError(messageOf(err, 'Could not load recharge services.'));
    }
  }, []);

  useEffect(() => { loadConfig(); loadHistory(); }, [loadConfig, loadHistory]);

  // A changed form is a new recharge, so it gets a new key. An unchanged one keeps its key: sending it again
  // after a lost reply returns the first recharge instead of paying twice.
  const change = (values) => {
    setForm((f) => ({ ...f, ...values }));
    requestKey.current = '';
    setConfirming(false);
    setNotice(null);
  };

  // Also drops a plan or bill reply that is still on its way
  const clearPlans = () => { plansFor.current = ''; setPlans(null); setPlansBusy(false); setBill(null); setBillBusy(false); };

  const openTab = (id) => { setActive(id); setPicking(''); change(EMPTY); clearPlans(); };

  const loadPlans = async (operator, circle) => {
    const key = `${active}:${operator}:${circle}`;
    plansFor.current = key;
    setPlansBusy(true);
    setPlans(null);
    try {
      const found = await rechargeService.getPlans(active, { operator_code: operator, ...(active === 'prepaid' ? { circle } : {}) });
      if (plansFor.current === key) setPlans(active === 'ott' ? [{ category: 'Plans', plans: found }] : found);
    } catch (err) {
      if (plansFor.current === key) setNotice({ text: messageOf(err, 'Could not load plans.'), status: 'FAILED' });
    } finally {
      if (plansFor.current === key) setPlansBusy(false);
    }
  };

  const loadBill = async () => {
    const key = `bill:${active}:${form.operator}:${form.number}`;
    clearPlans();
    change({ amount: '' });
    plansFor.current = key;
    setBillBusy(true);
    try {
      const found = await rechargeService.getBill(active, { operator_code: form.operator, customer_number: form.number });
      if (plansFor.current !== key) return;
      change({ amount: String(found.amount) });
      setBill(found);
    } catch (err) {
      if (plansFor.current === key) setNotice({ text: messageOf(err, 'Could not fetch the bill.'), status: 'FAILED' });
    } finally {
      if (plansFor.current === key) setBillBusy(false);
    }
  };

  const choose = (values) => {
    const next = { ...form, ...values, amount: '', planId: '' };
    change({ ...values, amount: '', planId: '' });
    clearPlans();
    // The circle is asked next
    setPicking(service.circle && next.operator && !next.circle ? 'circle' : '');
    if (active === 'ott' && next.operator) loadPlans(next.operator);
    if (active === 'prepaid' && next.operator && next.circle) loadPlans(next.operator, next.circle);
  };

  const closeResult = useCallback(() => setResult(null), []);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!confirming) { setNotice(null); setConfirming(true); return; }
    setBusy(true);
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    try {
      const txn = await rechargeService.create(active, {
        operator_code: Number(form.operator), customer_number: form.number.trim(), amount: form.amount,
        idempotency_key: requestKey.current,
        ...(service.circle ? { circle: Number(form.circle) } : {}),
        ...(service.email ? { customer_email: form.email.trim(), plan_id: form.planId || undefined } : {}),
      });
      change(EMPTY);
      clearPlans();
      setResult(txn);
    } catch (err) {
      setConfirming(false);
      setNotice(err?.response
        ? { text: messageOf(err, 'The payment could not be made.'), status: 'FAILED' }
        : { text: 'The reply was lost. Check the payment list below before trying again.', status: 'PENDING' });
    } finally {
      setBusy(false);
      loadHistory();
    }
  };

  const operatorName = operators.find((o) => String(o.code) === form.operator)?.name;
  const ready = Boolean(form.amount && form.operator && (!service.circle || form.circle));
  const GroupIcon = group.icon;

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '20px', alignItems: 'start', paddingBottom: '40px' }}>
      {result && <RechargeResult txn={result} amount={inr(result.amount)} onClose={closeResult} />}
      <div style={{ ...S.card, minWidth: 0 }}>
        <div style={{ margin: '-20px -20px 20px', padding: '22px 20px', borderRadius: '15px 15px 0 0', background: HERO, color: '#fff', display: 'flex', alignItems: 'center', gap: '14px' }}>
          <span style={{ width: '52px', height: '52px', flexShrink: 0, borderRadius: '16px', background: 'rgba(255,255,255,0.16)', display: 'grid', placeItems: 'center' }}><GroupIcon size={28} /></span>
          <div>
            <h2 style={{ fontSize: '21px', fontWeight: 800, color: '#fff', margin: 0 }}>{t(group.label)}</h2>
            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.88)', margin: '3px 0 0' }}>{t('The amount is paid from your wallet.')}</p>
          </div>
        </div>

        {group.services.length > 1 && <div style={{ display: 'grid', gridTemplateColumns: `repeat(${group.services.length}, minmax(0, 1fr))`, gap: '8px', marginBottom: '22px' }}>
          {group.services.map((id) => SERVICES.find((s) => s.id === id)).map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => openTab(id)} disabled={busy} aria-pressed={active === id}
              style={{ ...chipStyle(C, active === id), display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', padding: '12px 4px', fontSize: '12px', textAlign: 'center' }}>
              <Icon size={24} color={active === id ? C.primary : C.textMid} /> {t(label)}
            </button>
          ))}
        </div>}

        {loadError ? (
          <div role="alert">
            <p style={{ color: C.text, fontSize: '14px' }}>{loadError}</p>
            <button type="button" onClick={loadConfig} style={S.btn('outline')}>{t('Try again')}</button>
          </div>
        ) : !config ? (
          <p style={{ color: C.textMid, fontSize: '14px' }}>{t('Loading...')}</p>
        ) : !available ? (
          <p style={{ color: C.textMid, fontSize: '14px' }}>{service.label} is coming soon.</p>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div>
              <label htmlFor="rc-number" style={S.label}>{t(service.numberLabel)}</label>
              <input id="rc-number" required inputMode="numeric" disabled={busy} value={form.number} style={{ ...S.input, minHeight: '56px', fontSize: '19px', fontWeight: 700, letterSpacing: '0.5px' }}
                placeholder={numbersOnly ? '' : t('10-digit number')}
                maxLength={numbersOnly ? 20 : 10} pattern={numbersOnly || '[6-9][0-9]{9}'}
                onChange={(e) => {
                  const number = e.target.value.replace(/\D/g, '');
                  if (service.bill) { clearPlans(); change({ number, amount: '' }); } else change({ number });
                }} />
            </div>
            <Picker key={active} id="rc-operator" badges label={t('Operator')} placeholder={t('Select operator')} options={operators} value={form.operator} disabled={busy}
              open={picking === 'operator'} onToggle={(open) => setPicking(open ? 'operator' : '')} onChange={(operator) => choose({ operator })} />
            {service.circle && (
              <Picker id="rc-circle" label={t('State / circle')} placeholder={t('Select state / circle')} options={config.circles} value={form.circle} disabled={busy}
                open={picking === 'circle'} onToggle={(open) => setPicking(open ? 'circle' : '')} onChange={(circle) => choose({ circle })} />
            )}
            {service.email && (
              <div>
                <label htmlFor="rc-email" style={S.label}>{t('Customer email')}</label>
                <input id="rc-email" type="email" required disabled={busy} value={form.email} style={S.input} onChange={(e) => change({ email: e.target.value })} />
              </div>
            )}
            {service.bill && (
              <button type="button" onClick={loadBill} disabled={busy || billBusy || !form.number || !form.operator} style={{ ...S.btn('outline'), opacity: billBusy || !form.number || !form.operator ? 0.6 : 1 }}>
                {billBusy ? t('Fetching bill...') : t('Fetch bill')}
              </button>
            )}
            {bill && (
              <div role="status" style={{ padding: '12px', borderRadius: '10px', background: C.bgSecondary, border: `1px solid ${C.border}`, color: C.text, fontSize: '13px' }}>
                <strong>{inr(bill.amount)}</strong>{bill.customer_name && ` · ${bill.customer_name}`}
                {bill.due_date && <div style={{ color: C.textMid, marginTop: '3px' }}>{t('Due date')}: {bill.due_date}</div>}
              </div>
            )}
            {plansBusy && <p style={{ color: C.textMid, fontSize: '13px', margin: 0 }}>{t('Loading plans...')}</p>}
            {plans && (
              <PlanList key={`${form.operator}:${form.circle}`} groups={plans} disabled={busy}
                isChosen={(plan) => Number(form.amount) === plan.amount && form.planId === (plan.plan_id || '')}
                onChoose={(plan) => change({ amount: String(plan.amount), planId: plan.plan_id || '' })} />
            )}
            <div>
              <label htmlFor="rc-amount" style={S.label}>{t('Amount (₹)')}</label>
              <input id="rc-amount" type="number" min="1" step="0.01" required disabled={busy} readOnly={active === 'ott' || (service.bill && !bill?.part_payment)} value={form.amount} style={{ ...S.input, minHeight: '56px', fontSize: '20px', fontWeight: 800 }}
                placeholder={active === 'ott' ? t('Choose a plan') : service.bill ? t('Fetch the bill first') : ''} onChange={(e) => change({ amount: e.target.value, planId: '' })} />
            </div>
            {confirming && (
              <div role="status" style={{ padding: '14px', borderRadius: '12px', border: `1.5px solid ${C.primary}`, background: `${C.primary}10`, color: C.text, fontSize: '14px', display: 'grid', gap: '4px' }}>
                <span style={{ fontSize: '12px', color: C.textMid }}>{t('Please check before paying')}</span>
                <strong style={{ fontSize: '28px' }}>{inr(form.amount)}</strong>
                <span>{operatorName} · <strong>{form.number}</strong></span>
                <span style={{ fontSize: '12px', color: C.textMid }}>{t('The amount is paid from your wallet.')}</span>
              </div>
            )}
            <div style={{ display: 'flex', gap: '10px' }}>
              {confirming && <button type="button" disabled={busy} onClick={() => setConfirming(false)} style={S.btn('outline')}>{t('Back')}</button>}
              <button type="submit" disabled={busy || !ready} style={{ ...S.btn('primary'), flex: 1, minHeight: '52px', fontSize: '16px', borderRadius: '14px', opacity: busy || !ready ? 0.6 : 1 }}>
                {confirming && !busy && <MdLock size={18} aria-hidden="true" />}
                {busy ? t('Processing...') : confirming ? `${t('Pay')} ${inr(form.amount)}` : t('Continue')}
              </button>
            </div>
          </form>
        )}
        {notice && <p role="status" style={{ margin: '14px 0 0', fontSize: '14px', fontWeight: 600, color: statusColor[notice.status] }}>{notice.text}</p>}
      </div>

      <div style={{ display: 'grid', gap: '20px', minWidth: 0 }}>
      <MyRequests category="recharge" title="Earlier requests" hideEmpty />
      <div style={S.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: C.text, margin: 0 }}>{t('Recent payments')}</h3>
          <button type="button" onClick={loadHistory} aria-label={t('Refresh')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.primary }}><MdRefresh size={20} /></button>
        </div>
        {history.length === 0 && <p style={{ color: C.textMid, fontSize: '13px' }}>{t('No payments yet.')}</p>}
        {history.map((txn) => (
          <div key={txn.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '12px 0', borderTop: `1px solid ${C.border}`, fontSize: '13px', color: C.text }}>
            <Badge name={txn.operator_name} size={36} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong>{txn.operator_name}</strong> · {txn.customer_number}
              <div style={{ fontSize: '11px', color: C.textMid, overflowWrap: 'anywhere' }}>{new Date(txn.created_at).toLocaleString('en-IN')} · {txn.operator_ref || txn.request_id}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <strong>{inr(txn.amount)}</strong>
              <div style={{ marginTop: '4px', padding: '2px 8px', borderRadius: '99px', fontSize: '10.5px', fontWeight: 700, color: statusColor[txn.status], background: `${statusColor[txn.status]}18` }}>{txn.status === 'FAILED' ? 'REFUNDED' : txn.status}</div>
            </div>
          </div>
        ))}
      </div>
      </div>
    </div>
  );
}
