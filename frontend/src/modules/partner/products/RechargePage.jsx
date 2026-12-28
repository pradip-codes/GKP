import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { MdSmartphone, MdTv, MdSubscriptions, MdRefresh, MdReceiptLong, MdFlashOn, MdDirectionsCar, MdAccountBalance } from 'react-icons/md';
import { useTheme, makeS } from '../../../contexts/ThemeContext';
import { rechargeService } from '../../../services/recharge.api';
import { serviceRequests } from '../../../services/serviceRequests.api';
import { AssistedForm, MyRequests } from '../../services/AssistedService';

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

export default function RechargePage() {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const statusColor = { SUCCESS: C.green, PENDING: '#D97706', FAILED: '#DC2626' };

  const [config, setConfig] = useState(null);
  const [assisted, setAssisted] = useState(null); // services our team completes
  const [requestVersion, setRequestVersion] = useState(0);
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
      const [automatic, byTeam] = await Promise.all([rechargeService.getConfig(), serviceRequests.getCatalog()]);
      setAssisted(byTeam);
      setConfig(automatic);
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

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '18px' }}>
          {SERVICES.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => openTab(id)} disabled={busy} aria-pressed={active === id}
              style={{ flex: '1 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '10px', borderRadius: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '13px', fontFamily: 'inherit', border: `1px solid ${active === id ? C.primary : C.border}`, background: active === id ? C.primary : C.bgSecondary, color: active === id ? '#fff' : C.text }}>
              <Icon size={16} /> {t(label)}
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
        ) : !available && assisted?.services?.[active] ? (
          <AssistedForm key={active} service={assisted.services[active]} genders={assisted.genders} onCreated={() => setRequestVersion((v) => v + 1)} />
        ) : !available ? (
          <p style={{ color: C.textMid, fontSize: '14px' }}>{service.label} is coming soon.</p>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label htmlFor="rc-number" style={S.label}>{t(service.numberLabel)}</label>
              <input id="rc-number" required inputMode="numeric" disabled={busy} value={form.number} style={S.input}
                maxLength={numbersOnly ? 20 : 10} pattern={numbersOnly || '[6-9][0-9]{9}'}
                onChange={(e) => {
                  const number = e.target.value.replace(/\D/g, '');
                  if (service.bill) { clearPlans(); change({ number, amount: '' }); } else change({ number });
                }} />
            </div>
            {select('rc-operator', 'Operator', form.operator, operators, (operator) => choose({ operator }))}
            {service.circle && select('rc-circle', 'Circle', form.circle, config.circles, (circle) => choose({ circle }))}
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
              <div style={{ maxHeight: '260px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {plans.every((g) => g.plans.length === 0) && <p style={{ color: C.textMid, fontSize: '13px', margin: 0 }}>{t('No plans found.')}</p>}
                {plans.map((group) => (
                  <React.Fragment key={group.category}>
                    {group.plans.length > 0 && <strong style={{ fontSize: '12px', color: C.textMid }}>{group.category}</strong>}
                    {group.plans.map((plan, i) => {
                      const chosen = Number(form.amount) === plan.amount && form.planId === (plan.plan_id || '');
                      return (
                        <button key={`${plan.amount}-${i}`} type="button" disabled={busy} aria-pressed={chosen}
                          onClick={() => change({ amount: String(plan.amount), planId: plan.plan_id || '' })}
                          style={{ textAlign: 'left', padding: '10px 12px', borderRadius: '10px', cursor: 'pointer', fontFamily: 'inherit', color: C.text, background: C.bgSecondary, border: `1px solid ${chosen ? C.primary : C.border}` }}>
                          <strong>{inr(plan.amount)}</strong>{plan.validity && <span style={{ fontSize: '12px', color: C.textMid }}> · {plan.validity}</span>}
                          <span style={{ display: 'block', fontSize: '12px', color: C.textMid, marginTop: '3px' }}>{plan.description}</span>
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            )}
            <div>
              <label htmlFor="rc-amount" style={S.label}>{t('Amount (₹)')}</label>
              <input id="rc-amount" type="number" min="1" step="0.01" required disabled={busy} readOnly={active === 'ott' || (service.bill && !bill?.part_payment)} value={form.amount} style={S.input}
                placeholder={active === 'ott' ? t('Choose a plan') : service.bill ? t('Fetch the bill first') : ''} onChange={(e) => change({ amount: e.target.value, planId: '' })} />
            </div>
            {confirming && (
              <p role="status" style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: C.text }}>
                Pay {inr(form.amount)} from your wallet for {operators.find((o) => String(o.code) === form.operator)?.name} {form.number}?
              </p>
            )}
            <div style={{ display: 'flex', gap: '10px' }}>
              {confirming && <button type="button" disabled={busy} onClick={() => setConfirming(false)} style={S.btn('outline')}>{t('Back')}</button>}
              <button type="submit" disabled={busy || !form.amount} style={{ ...S.btn('primary'), flex: 1, opacity: busy || !form.amount ? 0.6 : 1 }}>
                {busy ? t('Processing...') : confirming ? t('Confirm and pay') : t('Continue')}
              </button>
            </div>
          </form>
        )}
        {notice && <p role="status" style={{ margin: '14px 0 0', fontSize: '14px', fontWeight: 600, color: statusColor[notice.status] }}>{notice.text}</p>}
      </div>

      <div style={{ display: 'grid', gap: '20px', minWidth: 0 }}>
      <MyRequests category="recharge" version={requestVersion} title="My requests" />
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
