import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MdBolt, MdDirectionsBus, MdFlight, MdHotel, MdPhoneAndroid, MdPlayCircleOutline, MdReceiptLong, MdTrain, MdTv } from 'react-icons/md';
import { useTheme } from '../../contexts/ThemeContext';
import { serviceRequests, inr, messageOf } from '../../services/serviceRequests.api';

// `todo` names the records that wait for our staff
const SECTIONS = [
  {
    id: 'recharge', title: 'Recharge & Bills', tab: 'recharges', todo: 'pending', paid: 'SUCCESS',
    stats: [['PENDING', 'Pending'], ['SUCCESS', 'Successful'], ['FAILED', 'Refunded']],
    services: [['prepaid', 'Prepaid', MdPhoneAndroid], ['postpaid', 'Postpaid', MdReceiptLong], ['dth', 'DTH', MdTv], ['electricity', 'Electricity', MdBolt], ['ott', 'OTT', MdPlayCircleOutline]],
  },
  {
    id: 'travel', title: 'Travel & Transit', tab: 'requests', todo: 'to do', paid: 'COMPLETED',
    stats: [['REQUESTED', 'Send price'], ['QUOTED', 'Price sent'], ['PAID', 'To book'], ['COMPLETED', 'Completed']],
    services: [['flight', 'Flight', MdFlight], ['train', 'Train', MdTrain], ['bus', 'Bus', MdDirectionsBus], ['hotel', 'Hotel', MdHotel]],
  },
];

/** Recharge & Bills and Travel & Transit on the admin dashboards. Each number and service opens its records. */
export default function ServicesOverview({ base = '/admin' }) {
  const { C } = useTheme();
  const navigate = useNavigate();
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);

  const load = useCallback(() => {
    serviceRequests.getSummary().then((found) => { setSummary(found); setError(''); }).catch((err) => {
      if (err?.response?.status === 403) setHidden(true); // operators do not handle these records
      else setError(messageOf(err, 'Could not load the numbers.'));
    });
  }, []);
  useEffect(() => { load(); }, [load]);
  if (hidden) return null;

  const box = { background: C.bgSecondary, border: `1px solid ${C.border}`, borderRadius: '12px', cursor: 'pointer', fontFamily: 'inherit', color: C.text, minWidth: 0 };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '16px' }}>
      {SECTIONS.map(({ id, title, tab, todo, paid, stats, services }) => {
        const data = summary?.[id];
        const open = (params = {}) => navigate(`${base}/service-desk?${new URLSearchParams({ tab, status: 'ALL', ...params })}`);
        return (
          <section key={id} aria-label={title} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: '20px', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 900, color: C.text, margin: 0 }}>{title}</h3>
                <p style={{ fontSize: '12.5px', color: error ? C.red : C.textMid, margin: '3px 0 0' }}>
                  {error || (data ? `${data.total} in total · ${inr(data.amounts[paid] || 0)} completed` : 'Loading...')}
                </p>
              </div>
              <button type="button" onClick={() => (error ? load() : open())} style={{ ...box, padding: '9px 14px', fontSize: '13px', fontWeight: 800, color: C.primary, flexShrink: 0 }}>{error ? 'Try again' : 'View all'}</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))`, gap: '8px', marginBottom: '12px' }}>
              {stats.map(([status, label]) => (
                <button key={status} type="button" onClick={() => open({ status })} style={{ ...box, padding: '10px 6px', textAlign: 'center' }}>
                  <span style={{ display: 'block', fontSize: '20px', fontWeight: 900 }}>{data ? data.statuses[status] || 0 : '–'}</span>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: C.textMid }}>{label}</span>
                </button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${services.length}, minmax(0, 1fr))`, gap: '8px' }}>
              {services.map(([service, label, Icon]) => {
                const one = data?.services[service];
                return (
                  <button key={service} type="button" onClick={() => open({ service })} style={{ ...box, background: C.card, padding: '12px 4px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px' }}>
                    <Icon size={24} color={C.primary} />
                    <span style={{ fontSize: '12px', fontWeight: 700 }}>{label}</span>
                    <span style={{ fontSize: '11px', fontWeight: 600, color: one?.todo ? C.gold : C.textMid }}>{one?.todo ? `${one.todo} ${todo}` : `${one?.total || 0} total`}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
