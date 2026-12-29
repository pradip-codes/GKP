import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MdRefresh } from 'react-icons/md';
import { useAuthStore } from '../../app/store/authStore';
import { useTheme, makeS } from '../../contexts/ThemeContext';
import api from '../../services/api';
import { serviceRequests, inr, messageOf, statusOf } from '../../services/serviceRequests.api';

const FILTERS = [['OPEN', 'To do'], ['QUOTED', 'Price sent'], ['COMPLETED', 'Completed'], ['REFUNDED', 'Refunded'], ['CANCELLED', 'Cancelled'], ['', 'All']];
// The dashboard also opens these two alone; in the list they are both "To do"
const REQUEST_STATUSES = [...FILTERS, ['REQUESTED', 'Send price'], ['PAID', 'To book']];
const RECHARGE_FILTERS = [['', 'All'], ['PENDING', 'Pending'], ['SUCCESS', 'Successful'], ['FAILED', 'Refunded']];
const TRAVEL = [['', 'All services'], ['flight', 'Flight'], ['train', 'Train'], ['bus', 'Bus'], ['hotel', 'Hotel']];
const RECHARGES = [['', 'All services'], ['prepaid', 'Prepaid'], ['postpaid', 'Postpaid'], ['dth', 'DTH'], ['electricity', 'Electricity'], ['ott', 'OTT']];
/** A value from the page address, if it is one of the options. */
const pick = (options, value, fallback = '') => (options.some(([id]) => id === value) ? value : fallback);
// Each step asks only for what it needs
const ACTIONS = {
  quote: { button: 'Send price', fields: ['amount', 'note'], done: 'Price sent to the customer.' },
  decline: { button: 'Not possible', fields: ['reason'], danger: true, done: 'Request closed.' },
  complete: { button: 'Mark completed', fields: ['reference', 'note'], done: 'Marked as completed.' },
  refund: { button: 'Refund', fields: ['reason'], danger: true, done: 'Money returned to the wallet.' },
};
const FIELDS = {
  amount: { label: 'Total price (₹)', type: 'number', min: 1, step: '0.01', required: true },
  reference: { label: 'PNR, booking ID or transaction ID', required: true, minLength: 3, maxLength: 100 },
  note: { label: 'Note for the customer (optional)', maxLength: 500 },
  reason: { label: 'Reason for the customer', required: true, maxLength: 500 },
};

/** One paged list with filters. A slow reply for an earlier filter never replaces the current list. */
const usePaged = (fetchPage, rowsKey) => {
  const [state, setState] = useState({ rows: [], total: 0, page: 1, loading: true, error: '', extra: {} });
  const latest = useRef(0);
  const load = useCallback(async (page = 1) => {
    const call = ++latest.current;
    setState((s) => ({ ...s, loading: true, error: '', ...(page === 1 ? { rows: [] } : {}) }));
    try {
      const found = await fetchPage(page);
      if (call !== latest.current) return;
      setState((s) => ({ rows: page === 1 ? found[rowsKey] : [...s.rows, ...found[rowsKey].filter((r) => !s.rows.some((o) => o.id === r.id))], total: found.total || (page === 1 ? 0 : s.total), page, loading: false, error: '', extra: found }));
    } catch (err) {
      if (call === latest.current) setState((s) => ({ ...s, loading: false, error: messageOf(err, 'Could not load the list.') }));
    }
  }, [fetchPage, rowsKey]);
  useEffect(() => { load(); }, [load]);
  return [state, load];
};

const Pills = ({ options, value, onChange, C, counts = {} }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
    {options.map(([id, label]) => (
      <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
        style={{ padding: '8px 14px', borderRadius: '99px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '12.5px', fontWeight: 700, border: `1px solid ${value === id ? C.primary : C.border}`, background: value === id ? C.primary : C.card, color: value === id ? '#fff' : C.textMid }}>
        {label}{counts[id] ? ` (${counts[id]})` : ''}
      </button>
    ))}
  </div>
);

const Footer = ({ state, load, S, C, empty }) => (
  <>
    {state.error && <div role="alert" style={{ color: C.red, fontSize: '13px' }}>{state.error} <button type="button" onClick={() => load()} style={{ ...S.btn('outline'), padding: '6px 12px', fontSize: '12px' }}>Try again</button></div>}
    {state.loading && <p style={{ color: C.textMid, fontSize: '13px' }}>Loading...</p>}
    {!state.loading && !state.error && !state.rows.length && <p style={{ color: C.textMid, fontSize: '13px' }}>{empty}</p>}
    {!state.loading && state.rows.length > 0 && state.rows.length < state.total && <button type="button" onClick={() => load(state.page + 1)} style={{ ...S.btn('outline'), width: '100%' }}>Load more</button>}
  </>
);

function Requests({ C, S, asked }) {
  const [filter, setFilter] = useState(asked.status === 'ALL' ? '' : pick(REQUEST_STATUSES, asked.status, 'OPEN'));
  const [service, setService] = useState(pick(TRAVEL, asked.service));
  const fetchPage = useCallback((page) => serviceRequests.listAll({ page, limit: 20, ...(filter ? { status: filter } : {}), ...(service ? { service } : {}) }), [filter, service]);
  const [state, load] = usePaged(fetchPage, 'requests');
  const [open, setOpen] = useState(null); // { id, action }
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const counts = state.extra.counts || {};

  const submit = async (e, request) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await serviceRequests.act(request.id, open.action, { amount: form.amount, reference: form.reference, note: form.reason || form.note });
      setNotice({ ok: true, text: `${request.request_no}: ${ACTIONS[open.action].done}` });
      setOpen(null);
      load();
    } catch (err) {
      setNotice({ ok: false, text: messageOf(err, 'The reply was lost. Refresh and check the request before trying again.') });
    } finally { setBusy(false); }
  };

  return (
    <>
      <Pills C={C} options={TRAVEL} value={service} onChange={(id) => { setService(id); setOpen(null); setNotice(null); }} />
      <Pills C={C} options={['REQUESTED', 'PAID'].includes(filter) ? REQUEST_STATUSES : FILTERS} value={filter} onChange={(id) => { setFilter(id); setOpen(null); setNotice(null); }} counts={{ OPEN: (counts.REQUESTED || 0) + (counts.PAID || 0), QUOTED: counts.QUOTED }} />
      {notice && <p role="status" style={{ fontWeight: 600, fontSize: '13px', color: notice.ok ? C.green : C.red }}>{notice.text}</p>}
      {state.rows.map((r) => {
        const status = statusOf(r.status, C);
        const actions = { REQUESTED: ['quote', 'decline'], QUOTED: ['quote', 'decline'], PAID: ['complete', 'refund'] }[r.status] || [];
        return (
          <div key={r.id} style={{ ...S.card, padding: '16px', boxShadow: 'none', marginBottom: '12px', color: C.text, fontSize: '13px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '10px' }}>
              <div>
                <strong style={{ fontSize: '15px' }}>{r.service_label}</strong>
                <div style={{ fontSize: '12px', color: C.textMid, marginTop: '3px' }}>{r.request_no} · {new Date(r.created_at).toLocaleString('en-IN')}</div>
                <div style={{ marginTop: '3px' }}>{[r.owner_name, r.owner_code, r.owner_mobile].filter(Boolean).join(' · ')}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                {r.amount !== null && <strong style={{ display: 'block', fontSize: '16px', marginBottom: '4px' }}>{inr(r.amount)}</strong>}
                <span style={{ ...S.tag(status.color), textTransform: 'none' }}>{status.label}</span>
              </div>
            </div>
            <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px', margin: '12px 0 0', padding: '12px', borderRadius: '10px', background: C.bgSecondary }}>
              {r.fields.map((f) => <div key={f.label} style={{ minWidth: 0, overflowWrap: 'anywhere' }}><dt style={{ fontSize: '11px', color: C.textMid }}>{f.label}</dt><dd style={{ margin: '2px 0 0', fontWeight: 600 }}>{f.value}</dd></div>)}
            </dl>
            {(r.reference || r.staff_note) && <p style={{ margin: '10px 0 0', color: C.textMid }}>{[r.reference && `Reference: ${r.reference}`, r.staff_note].filter(Boolean).join(' · ')}</p>}
            {open?.id === r.id ? (
              <form onSubmit={(e) => submit(e, r)} style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'end', marginTop: '12px' }}>
                {ACTIONS[open.action].fields.map((key) => {
                  const { label, ...props } = FIELDS[key];
                  return <div key={key} style={{ flex: '1 1 200px' }}><label htmlFor={`sd-${key}`} style={S.label}>{label}</label><input id={`sd-${key}`} {...props} disabled={busy} value={form[key] || ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} style={S.input} /></div>;
                })}
                <button type="submit" disabled={busy} style={{ ...S.btn('primary'), ...(ACTIONS[open.action].danger ? { background: C.red, boxShadow: 'none' } : {}), opacity: busy ? 0.6 : 1 }}>{busy ? 'Saving...' : open.action === 'refund' ? `Refund ${inr(r.amount)}` : ACTIONS[open.action].button}</button>
                <button type="button" disabled={busy} onClick={() => setOpen(null)} style={S.btn('outline')}>Back</button>
              </form>
            ) : actions.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
                {actions.map((action) => (
                  <button key={action} type="button" disabled={busy} onClick={() => { setOpen({ id: r.id, action }); setForm(action === 'quote' && r.amount ? { amount: String(r.amount), note: r.staff_note || '' } : {}); setNotice(null); }}
                    style={{ ...S.btn(ACTIONS[action].danger ? 'outline' : 'primary'), padding: '9px 16px', fontSize: '13px', ...(ACTIONS[action].danger ? { color: C.red, borderColor: C.red } : {}) }}>
                    {action === 'quote' && r.status === 'QUOTED' ? 'Change price' : ACTIONS[action].button}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <Footer state={state} load={load} S={S} C={C} empty="No requests here." />
    </>
  );
}

function Recharges({ C, S, asked, canSettle }) {
  const [filter, setFilter] = useState(pick(RECHARGE_FILTERS, asked.status));
  const [service, setService] = useState(pick(RECHARGES, asked.service));
  const fetchPage = useCallback(async (page) => (await api.get('/recharge/admin/transactions', { params: { page, limit: 20, ...(filter ? { status: filter } : {}), ...(service ? { service } : {}) } })).data.data, [filter, service]);
  const [state, load] = usePaged(fetchPage, 'transactions');
  const [balance, setBalance] = useState('Loading...');
  const [asking, setAsking] = useState(null); // { id, status }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!canSettle) return;
    api.get('/recharge/admin/balance').then((res) => setBalance(inr(res.data.data.wallet_amount))).catch((err) => setBalance(messageOf(err, 'Not available')));
  }, [canSettle]);
  const color = { SUCCESS: C.green, PENDING: C.gold, FAILED: C.red };

  const resolve = async (txn, status) => {
    setBusy(true);
    setError('');
    try { await api.post(`/recharge/admin/transactions/${txn.id}/resolve`, { status }); } catch (err) { setError(messageOf(err, 'Not updated. Please try again.')); }
    setBusy(false);
    setAsking(null);
    load();
  };

  return (
    <>
      {canSettle && <p style={{ color: C.text, fontSize: '14px', margin: '0 0 14px' }}>RechargKit balance: <strong>{balance}</strong></p>}
      <Pills C={C} options={RECHARGES} value={service} onChange={setService} />
      <Pills C={C} options={RECHARGE_FILTERS} value={filter} onChange={setFilter} />
      {error && <p role="alert" style={{ color: C.red, fontSize: '13px' }}>{error}</p>}
      {state.rows.map((txn) => (
        <div key={txn.id} style={{ padding: '12px 0', borderTop: `1px solid ${C.border}`, color: C.text, fontSize: '13px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
            <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <strong>{txn.operator_name}</strong> · {txn.customer_number}
              <div style={{ fontSize: '11.5px', color: C.textMid }}>{new Date(txn.created_at).toLocaleString('en-IN')} · {txn.request_id}{txn.operator_ref ? ` · ${txn.operator_ref}` : ''}</div>
              {txn.owner_name && <div style={{ fontSize: '12px' }}>{[txn.owner_name, txn.owner_code].filter(Boolean).join(' · ')}</div>}
              {txn.status === 'FAILED' && txn.message && <div style={{ fontSize: '11.5px', color: C.textMid }}>{txn.message}</div>}
            </div>
            <div style={{ textAlign: 'right' }}><strong>{inr(txn.amount)}</strong><div style={{ fontSize: '11px', fontWeight: 700, color: color[txn.status] }}>{txn.status === 'FAILED' ? 'REFUNDED' : txn.status}</div></div>
          </div>
          {canSettle && txn.status === 'PENDING' && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
              {asking?.id === txn.id && <span style={{ fontWeight: 600 }}>{asking.status === 'FAILED' ? `Return ${inr(txn.amount)} to the wallet?` : 'Mark as successful, with no refund?'} Check it in the RechargKit panel first.</span>}
              {(asking?.id === txn.id ? [['Yes', () => resolve(txn, asking.status)], ['No', () => setAsking(null)]] : [['Successful', () => setAsking({ id: txn.id, status: 'SUCCESS' })], ['Refund', () => setAsking({ id: txn.id, status: 'FAILED' })]])
                .map(([label, onClick]) => <button key={label} type="button" disabled={busy} onClick={onClick} style={{ ...S.btn('outline'), padding: '7px 14px', fontSize: '12px' }}>{label}</button>)}
            </div>
          )}
        </div>
      ))}
      <Footer state={state} load={load} S={S} C={C} empty="No recharges found." />
    </>
  );
}

/** Staff side of Recharge & Bills and Travel & Transit. */
export default function ServiceDesk() {
  const { C } = useTheme();
  const S = makeS(C);
  const role = String(useAuthStore((state) => state.user)?.role || '').toUpperCase();
  // The dashboard opens this page as ?tab=recharges&service=dth&status=PENDING
  const [params, setParams] = useSearchParams();
  const asked = { status: params.get('status') || '', service: params.get('service') || '' };
  const tab = params.get('tab') === 'recharges' ? 'recharges' : 'requests';
  const [version, setVersion] = useState(0);
  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', paddingBottom: '40px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '12px', marginBottom: '16px' }}>
        <div>
          <h2 style={{ fontSize: '20px', fontWeight: 800, color: C.text, margin: '0 0 4px' }}>Recharge & Travel Desk</h2>
          <p style={{ fontSize: '13px', color: C.textMid, margin: 0 }}>Send prices, complete paid requests and refund what is not possible.</p>
        </div>
        <button type="button" onClick={() => setVersion((v) => v + 1)} aria-label="Refresh" style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.primary }}><MdRefresh size={22} /></button>
      </div>
      <Pills C={C} options={[['requests', 'Travel requests'], ['recharges', 'Recharges & bills']]} value={tab} onChange={(id) => setParams({ tab: id })} />
      {tab === 'recharges' ? <Recharges key={`${version}?${params}`} C={C} S={S} asked={asked} canSettle={role === 'SUPER_ADMIN'} /> : <Requests key={`${version}?${params}`} C={C} S={S} asked={asked} />}
    </div>
  );
}
