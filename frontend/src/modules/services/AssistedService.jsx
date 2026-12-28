import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MdAdd, MdDelete, MdRefresh } from 'react-icons/md';
import { useTheme, makeS } from '../../contexts/ThemeContext';
import { serviceRequests, inr, messageOf, statusOf } from '../../services/serviceRequests.api';

const newPerson = () => ({ name: '', age: '', gender: '' });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** The form of one service completed by our team. Its fields come from the server. */
export function AssistedForm({ service, genders, onCreated }) {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const [values, setValues] = useState({});
  const [people, setPeople] = useState([newPerson()]);
  const [amount, setAmount] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { ok, text }
  const requestKey = useRef('');

  // A changed form is a new request with a new key. An unchanged one keeps its key, so sending it again after
  // a lost reply returns the first request instead of paying twice.
  const changed = () => { requestKey.current = ''; setConfirming(false); setNotice(null); };
  const set = (key, value) => { setValues((v) => ({ ...v, [key]: value })); changed(); };
  const setPerson = (index, change) => { setPeople((list) => list.map((p, i) => (i === index ? { ...p, ...change } : p))); changed(); };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (service.payFirst && !confirming) { setNotice(null); setConfirming(true); return; }
    setBusy(true);
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    try {
      await serviceRequests.create({
        service: service.id, details: { ...values, people }, amount: service.payFirst ? amount : undefined, idempotency_key: requestKey.current,
      });
      setValues({}); setPeople([newPerson()]); setAmount(''); changed();
      setNotice({ ok: true, text: service.payFirst ? 'Paid from your wallet. Our team is completing it.' : 'Request sent. We will send you the price here. You pay only after you accept it.' });
    } catch (err) {
      setConfirming(false);
      setNotice({ ok: false, text: err?.response ? messageOf(err, 'The request could not be sent.') : 'The reply was lost. Check your requests before trying again.' });
    } finally {
      setBusy(false);
      onCreated();
    }
  };

  const input = (field) => {
    const id = `sr-${field.key}`;
    const common = { id, required: field.required, disabled: busy, value: values[field.key] || '', style: S.input };
    if (field.type === 'choice' && field.options.length <= 6) {
      return (
        <div role="radiogroup" aria-label={t(field.label)} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {field.options.map((o) => {
            const on = values[field.key] === o;
            return (
              <label key={o} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 12px', borderRadius: '10px', cursor: 'pointer', fontSize: '13px', fontWeight: 700, color: C.text, border: `1.5px solid ${on ? C.primary : C.border}`, background: on ? `${C.primary}18` : C.bgSecondary }}>
                <input type="radio" name={id} value={o} checked={on} required={field.required} disabled={busy} onChange={() => set(field.key, o)} style={{ accentColor: C.primary, margin: 0 }} />
                {o}
              </label>
            );
          })}
        </div>
      );
    }
    if (field.type === 'choice') {
      return (
        <select {...common} onChange={(e) => set(field.key, e.target.value)}>
          <option value="">{t('Select')}</option>
          {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    }
    if (field.type === 'date') return <input {...common} type="date" min={(field.after && values[field.after]) || today()} onChange={(e) => set(field.key, e.target.value)} />;
    const isDigits = field.type === 'digits';
    return (
      <input {...common} type="text" inputMode={isDigits ? 'numeric' : undefined} maxLength={field.max} autoComplete="off" placeholder={field.hint || ''} title={field.hint}
        pattern={field.pattern?.replace(/^\^|\$$/g, '')}
        onChange={(e) => set(field.key, isDigits ? e.target.value.replace(/\D/g, '') : field.upper ? e.target.value.toUpperCase().replace(/\s/g, '') : e.target.value)} />
    );
  };

  return (
    <form onSubmit={submit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '14px' }}>
      {service.fields.map((field) => (field.type === 'people' ? (
        <fieldset key={field.key} disabled={busy} style={{ gridColumn: '1 / -1', minWidth: 0, margin: 0, border: `1px solid ${C.border}`, borderRadius: '12px', padding: '12px', background: C.bgSecondary }}>
          <legend style={{ fontSize: '13px', fontWeight: 700, color: C.text, padding: '0 6px' }}>{t(field.label)}</legend>
          {people.map((person, i) => (
            <div key={i} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
              <input aria-label={`Name ${i + 1}`} placeholder={t('Full name')} required maxLength={80} value={person.name} onChange={(e) => setPerson(i, { name: e.target.value })} style={{ ...S.input, flex: '3 1 150px', width: 'auto', minWidth: 0 }} />
              <input aria-label={`Age ${i + 1}`} placeholder={t('Age')} required inputMode="numeric" pattern="[0-9]{1,3}" maxLength={3} value={person.age} onChange={(e) => setPerson(i, { age: e.target.value.replace(/\D/g, '') })} style={{ ...S.input, flex: '1 1 60px', width: 'auto', minWidth: 0 }} />
              <select aria-label={`Gender ${i + 1}`} required value={person.gender} onChange={(e) => setPerson(i, { gender: e.target.value })} style={{ ...S.input, flex: '1 1 100px', width: 'auto', minWidth: 0 }}>
                <option value="">{t('Gender')}</option>
                {genders.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              {people.length > 1 && (
                <button type="button" aria-label={`Remove person ${i + 1}`} onClick={() => { setPeople((list) => list.filter((_, n) => n !== i)); changed(); }} style={{ background: 'none', border: 'none', color: C.red, cursor: 'pointer' }}><MdDelete size={20} /></button>
              )}
            </div>
          ))}
          {people.length < field.max && (
            <button type="button" onClick={() => { setPeople((list) => [...list, newPerson()]); changed(); }} style={{ ...S.btn('outline'), padding: '7px 14px', fontSize: '12px' }}><MdAdd size={16} /> {t('Add person')}</button>
          )}
        </fieldset>
      ) : (
        <div key={field.key} style={field.max === 300 || field.type === 'choice' ? { gridColumn: '1 / -1' } : undefined}>
          {field.type === 'choice' && field.options.length <= 6
            ? <span style={S.label}>{t(field.label)}</span>
            : <label htmlFor={`sr-${field.key}`} style={S.label}>{t(field.label)}</label>}
          {input(field)}
        </div>
      )))}
      {service.payFirst && (
        <div>
          <label htmlFor="sr-amount" style={S.label}>{t('Amount (₹)')}</label>
          <input id="sr-amount" type="number" min="1" max={service.max} step="0.01" required disabled={busy} value={amount} style={S.input} onChange={(e) => { setAmount(e.target.value); changed(); }} />
        </div>
      )}
      <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {confirming && <p role="status" style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: C.text }}>Pay {inr(amount)} from your wallet for {service.label.toLowerCase()}?</p>}
        <div style={{ display: 'flex', gap: '10px' }}>
          {confirming && <button type="button" disabled={busy} onClick={() => setConfirming(false)} style={S.btn('outline')}>{t('Back')}</button>}
          <button type="submit" disabled={busy} style={{ ...S.btn('primary'), flex: 1, opacity: busy ? 0.6 : 1 }}>
            {busy ? t('Processing...') : !service.payFirst ? t('Request price') : confirming ? t('Confirm and pay') : t('Continue')}
          </button>
        </div>
        <span style={{ fontSize: '12px', color: C.textLight }}>
          {service.payFirst ? t('Our team completes this payment. If it is not possible, the money returns to your wallet.') : t('Our team checks the price and books it for you. Fares can change until you pay.')}
        </span>
        {notice && <p role="status" style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: notice.ok ? C.green : C.red }}>{notice.text}</p>}
      </div>
    </form>
  );
}

/** The user's own requests of one category, with pay and cancel. Reloads when `version` changes. */
export function MyRequests({ category, version, title, hideEmpty }) {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const [state, setState] = useState({ requests: [], total: 0, page: 0, error: '', loading: true });
  const [asking, setAsking] = useState(null); // { id, action }
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async (page = 1) => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const found = await serviceRequests.list(category, page);
      setState((s) => ({ requests: page === 1 ? found.requests : [...s.requests, ...found.requests.filter((r) => !s.requests.some((o) => o.id === r.id))], total: found.total || s.total, page, error: '', loading: false }));
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: messageOf(err, 'Could not load your requests.') }));
    }
  }, [category]);
  useEffect(() => { load(); }, [load, version]);

  const act = async (request, action) => {
    setBusy(true);
    setNotice(null);
    try {
      if (action === 'pay') await serviceRequests.pay(request.id, request.amount); else await serviceRequests.cancel(request.id);
      setNotice({ ok: true, text: action === 'pay' ? 'Paid. Our team is booking it.' : 'Request cancelled.' });
    } catch (err) {
      setNotice({ ok: false, text: err?.response ? messageOf(err, 'Please try again.') : 'The reply was lost. Check the status below before trying again.' });
    }
    setAsking(null);
    setBusy(false);
    load();
  };

  const small = { padding: '8px 14px', fontSize: '12.5px' };
  if (hideEmpty && !state.requests.length) return null;
  return (
    <div style={S.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
        <h3 style={{ fontSize: '16px', fontWeight: 700, color: C.text, margin: 0 }}>{t(title)}</h3>
        <button type="button" onClick={() => load()} aria-label={t('Refresh')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.primary }}><MdRefresh size={20} /></button>
      </div>
      {notice && <p role="status" style={{ fontSize: '13px', fontWeight: 600, color: notice.ok ? C.green : C.red }}>{notice.text}</p>}
      {state.error && <p role="alert" style={{ color: C.red, fontSize: '13px' }}>{state.error}</p>}
      {!state.error && !state.requests.length && <p style={{ color: C.textMid, fontSize: '13px' }}>{state.loading ? t('Loading...') : t('No requests yet.')}</p>}
      {state.requests.map((r) => {
        const status = statusOf(r.status, C);
        return (
          <div key={r.id} style={{ padding: '12px 0', borderTop: `1px solid ${C.border}`, color: C.text, fontSize: '13px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
              <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <strong>{r.service_label}</strong>
                <div style={{ marginTop: '2px' }}>{r.summary}</div>
                <div style={{ fontSize: '11px', color: C.textMid, marginTop: '3px' }}>{r.request_no} · {new Date(r.created_at).toLocaleString('en-IN')}</div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                {r.amount !== null && <strong style={{ display: 'block', marginBottom: '4px' }}>{inr(r.amount)}</strong>}
                <span style={{ ...S.tag(status.color), textTransform: 'none' }}>{t(status.label)}</span>
              </div>
            </div>
            {r.reference && <div style={{ marginTop: '6px' }}>{t('Reference')}: <strong style={{ userSelect: 'all' }}>{r.reference}</strong></div>}
            {r.staff_note && <div style={{ marginTop: '4px', color: C.textMid }}>{r.staff_note}</div>}
            {['REQUESTED', 'QUOTED'].includes(r.status) && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '10px' }}>
                {asking?.id === r.id ? (
                  <>
                    <span style={{ fontWeight: 600 }}>{asking.action === 'pay' ? `Pay ${inr(r.amount)} from your wallet?` : 'Cancel this request?'}</span>
                    <button type="button" disabled={busy} onClick={() => act(r, asking.action)} style={{ ...S.btn('primary'), ...small }}>{busy ? t('Processing...') : t('Yes')}</button>
                    <button type="button" disabled={busy} onClick={() => setAsking(null)} style={{ ...S.btn('outline'), ...small }}>{t('No')}</button>
                  </>
                ) : (
                  <>
                    {r.status === 'QUOTED' && <button type="button" disabled={busy} onClick={() => setAsking({ id: r.id, action: 'pay' })} style={{ ...S.btn('primary'), ...small }}>{t('Pay')} {inr(r.amount)}</button>}
                    <button type="button" disabled={busy} onClick={() => setAsking({ id: r.id, action: 'cancel' })} style={{ ...S.btn('outline'), ...small }}>{t('Cancel request')}</button>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
      {state.requests.length > 0 && state.requests.length < state.total && <button type="button" disabled={state.loading} onClick={() => load(state.page + 1)} style={{ ...S.btn('outline'), ...small, width: '100%' }}>{t('Load more')}</button>}
    </div>
  );
}
