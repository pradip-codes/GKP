import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { MdSmartphone, MdTv, MdSubscriptions, MdRefresh, MdReceiptLong, MdFlashOn, MdDirectionsCar, MdAccountBalance, MdSearch } from 'react-icons/md';
import { useTheme, makeS } from '../../../contexts/ThemeContext';
import { rechargeService } from '../../../services/recharge.api';
import { MyRequests } from '../../services/AssistedService';

const SERVICES = [
  { id: 'prepaid', label: 'Prepaid', icon: MdSmartphone, numberLabel: 'Mobile number', circle: true },
  { id: 'postpaid', label: 'Postpaid', icon: MdReceiptLong, numberLabel: 'Mobile number', circle: true, bill: true },
  { id: 'dth', label: 'DTH', icon: MdTv, numberLabel: 'Customer ID / smart card number' },
  { id: 'electricity', label: 'Electricity', icon: MdFlashOn, numberLabel: 'Consumer number', email: true, bill: true },
  { id: 'ott', label: 'OTT', icon: MdSubscriptions, numberLabel: 'Mobile number', email: true },
  { id: 'fastag', label: 'FASTag', icon: MdDirectionsCar },
  { id: 'loan', label: 'Loan Repay', icon: MdAccountBalance },
];
const EMPTY = { number: '', operator: '', circle: '', email: '', amount: '', planId: '' };
const inr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const messageOf = (err, fallback) => err?.response?.data?.message || err?.message || fallback;

const MAX_CHIPS = 12; // longer operator lists get a search box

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

function OperatorPicker({ operators, value, disabled, onChange }) {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const [search, setSearch] = useState('');
  const long = operators.length > MAX_CHIPS;
  const selected = operators.find((o) => String(o.code) === value);
  const shown = long ? operators.filter((o) => o.name.toLowerCase().includes(search.trim().toLowerCase())) : operators;
  return (
    <div role="group" aria-label={t('Operator')}>
      <span style={S.label}>{t('Operator')}</span>
      {long && selected ? (
        <div style={{ ...chipStyle(C, true), cursor: 'default', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
          <span>{selected.name}</span>
          <button type="button" disabled={disabled} onClick={() => { setSearch(''); onChange(''); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.primary, fontWeight: 700, fontFamily: 'inherit' }}>{t('Change')}</button>
        </div>
      ) : (
        <>
          {long && <SearchBox value={search} onChange={setSearch} label={t('Search by name or state')} />}
          <div style={{ display: long ? 'grid' : 'flex', flexWrap: 'wrap', gap: '8px', ...(long ? { marginTop: '8px', maxHeight: '220px', overflowY: 'auto' } : {}) }}>
            {shown.map((o) => (
              <button key={o.code} type="button" disabled={disabled} aria-pressed={String(o.code) === value} onClick={() => onChange(String(o.code))} style={chipStyle(C, String(o.code) === value)}>{o.name}</button>
            ))}
            {shown.length === 0 && <p style={{ color: C.textMid, fontSize: '13px', margin: 0 }}>{t('No operator found.')}</p>}
          </div>
        </>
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

export default function RechargePage() {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const statusColor = { SUCCESS: C.green, PENDING: '#D97706', FAILED: '#DC2626' };

  const [config, setConfig] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [params] = useSearchParams();
  const [active, setActive] = useState(() => (SERVICES.some((s) => s.id === params.get('service')) ? params.get('service') : 'prepaid'));
  const [form, setForm] = useState(EMPTY);
  const [plans, setPlans] = useState(null); // [{ category, plans }]
  const [plansBusy, setPlansBusy] = useState(false);
  const [bill, setBill] = useState(null); // { amount, customer_name, due_date, part_payment }
  const [billBusy, setBillBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { text, status }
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

  const openTab = (id) => { setActive(id); change(EMPTY); clearPlans(); };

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
    if (active === 'ott' && next.operator) loadPlans(next.operator);
    if (active === 'prepaid' && next.operator && next.circle) loadPlans(next.operator, next.circle);
  };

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
      const text = {
        SUCCESS: `${inr(txn.amount)} payment for ${txn.customer_number} is successful.`,
        PENDING: `${inr(txn.amount)} payment for ${txn.customer_number} is being processed. Do not repeat it.`,
        FAILED: `Payment failed${txn.message ? `: ${txn.message}` : ''}. ${inr(txn.amount)} is back in your wallet.`,
      }[txn.status];
      setNotice({ text, status: txn.status });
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

  const select = (id, label, value, options, onChange) => (
    <div>
      <label htmlFor={id} style={S.label}>{t(label)}</label>
      <select id={id} required value={value} onChange={(e) => onChange(e.target.value)} disabled={busy} style={S.input}>
        <option value="">{t('Select')}</option>
        {options.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
      </select>
    </div>
  );

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '20px', alignItems: 'start', paddingBottom: '40px' }}>
      <div style={S.card}>
        <h2 style={{ fontSize: '20px', fontWeight: 800, color: C.text, margin: '0 0 4px' }}>{t('Recharge & Bills')}</h2>
        <p style={{ fontSize: '13px', color: C.textMid, margin: '0 0 16px' }}>{t('The amount is paid from your wallet.')}</p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))', gap: '8px', marginBottom: '22px' }}>
          {SERVICES.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => openTab(id)} disabled={busy} aria-pressed={active === id}
              style={{ ...chipStyle(C, active === id), display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', padding: '12px 4px', fontSize: '12px', textAlign: 'center' }}>
              <Icon size={24} color={active === id ? C.primary : C.textMid} /> {t(label)}
            </button>
          ))}
        </div>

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
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label htmlFor="rc-number" style={S.label}>{t(service.numberLabel)}</label>
              <input id="rc-number" required inputMode="numeric" disabled={busy} value={form.number} style={{ ...S.input, fontSize: '17px', fontWeight: 700 }}
                placeholder={numbersOnly ? '' : t('10-digit number')}
                maxLength={numbersOnly ? 20 : 10} pattern={numbersOnly || '[6-9][0-9]{9}'}
                onChange={(e) => {
                  const number = e.target.value.replace(/\D/g, '');
                  if (service.bill) { clearPlans(); change({ number, amount: '' }); } else change({ number });
                }} />
            </div>
            <OperatorPicker key={active} operators={operators} value={form.operator} disabled={busy} onChange={(operator) => choose({ operator })} />
            {service.circle && select('rc-circle', 'State / circle', form.circle, config.circles, (circle) => choose({ circle }))}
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
              <input id="rc-amount" type="number" min="1" step="0.01" required disabled={busy} readOnly={active === 'ott' || (service.bill && !bill?.part_payment)} value={form.amount} style={S.input}
                placeholder={active === 'ott' ? t('Choose a plan') : service.bill ? t('Fetch the bill first') : ''} onChange={(e) => change({ amount: e.target.value, planId: '' })} />
            </div>
            {confirming && (
              <div role="status" style={{ padding: '14px', borderRadius: '12px', border: `1.5px solid ${C.primary}`, background: `${C.primary}10`, color: C.text, fontSize: '14px', display: 'grid', gap: '4px' }}>
                <span style={{ fontSize: '12px', color: C.textMid }}>{t('Please check before paying')}</span>
                <strong style={{ fontSize: '22px' }}>{inr(form.amount)}</strong>
                <span>{operators.find((o) => String(o.code) === form.operator)?.name} · <strong>{form.number}</strong></span>
                <span style={{ fontSize: '12px', color: C.textMid }}>{t('The amount is paid from your wallet.')}</span>
              </div>
            )}
            <div style={{ display: 'flex', gap: '10px' }}>
              {confirming && <button type="button" disabled={busy} onClick={() => setConfirming(false)} style={S.btn('outline')}>{t('Back')}</button>}
              <button type="submit" disabled={busy || !form.amount || !form.operator} style={{ ...S.btn('primary'), flex: 1, opacity: busy || !form.amount || !form.operator ? 0.6 : 1 }}>
                {busy ? t('Processing...') : confirming ? t('Confirm and pay') : t('Continue')}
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
          <div key={txn.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '10px 0', borderTop: `1px solid ${C.border}`, fontSize: '13px', color: C.text }}>
            <div style={{ minWidth: 0 }}>
              <strong>{txn.operator_name}</strong> · {txn.customer_number}
              <div style={{ fontSize: '11px', color: C.textMid, overflowWrap: 'anywhere' }}>{new Date(txn.created_at).toLocaleString('en-IN')} · {txn.operator_ref || txn.request_id}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <strong>{inr(txn.amount)}</strong>
              <div style={{ fontSize: '11px', fontWeight: 700, color: statusColor[txn.status] }}>{txn.status === 'FAILED' ? 'REFUNDED' : txn.status}</div>
            </div>
          </div>
        ))}
      </div>
      </div>
    </div>
  );
}
