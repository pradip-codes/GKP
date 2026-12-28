import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { MdFlight, MdTrain, MdDirectionsBus, MdHotel } from 'react-icons/md';
import { useTheme, makeS } from '../../contexts/ThemeContext';
import { serviceRequests, messageOf } from '../../services/serviceRequests.api';
import { AssistedForm, MyRequests } from './AssistedService';

const TABS = [
  { id: 'flight', label: 'Flight', icon: MdFlight },
  { id: 'train', label: 'Train', icon: MdTrain },
  { id: 'bus', label: 'Bus', icon: MdDirectionsBus },
  { id: 'hotel', label: 'Hotel', icon: MdHotel },
];

export default function TravelPage() {
  const { t } = useTranslation();
  const { C } = useTheme();
  const S = makeS(C);
  const [params, setParams] = useSearchParams();
  const active = TABS.some((tab) => tab.id === params.get('service')) ? params.get('service') : 'flight';
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  const load = useCallback(() => serviceRequests.getCatalog()
    .then((found) => { setCatalog(found); setError(''); })
    .catch((err) => setError(messageOf(err, 'Could not load travel services.'))), []);
  useEffect(() => { load(); }, [load]);
  const service = catalog?.services?.[active];

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '20px', alignItems: 'start', paddingBottom: '40px' }}>
      <div style={S.card}>
        <h2 style={{ fontSize: '20px', fontWeight: 800, color: C.text, margin: '0 0 4px' }}>{t('Travel & Transit')}</h2>
        <p style={{ fontSize: '13px', color: C.textMid, margin: '0 0 16px' }}>{t('Send your travel details, get the price, then pay from your wallet.')}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '18px' }}>
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-pressed={active === id} onClick={() => setParams({ service: id }, { replace: true })}
              style={{ flex: '1 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '10px', borderRadius: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '13px', fontFamily: 'inherit', border: `1px solid ${active === id ? C.primary : C.border}`, background: active === id ? C.primary : C.bgSecondary, color: active === id ? '#fff' : C.text }}>
              <Icon size={17} /> {t(label)}
            </button>
          ))}
        </div>
        {error ? (
          <div role="alert"><p style={{ color: C.text, fontSize: '14px' }}>{error}</p><button type="button" onClick={load} style={S.btn('outline')}>{t('Try again')}</button></div>
        ) : service ? <AssistedForm key={active} service={service} genders={catalog.genders} onCreated={() => setVersion((v) => v + 1)} />
          : <p style={{ color: C.textMid, fontSize: '14px' }}>{t('Loading...')}</p>}
      </div>
      <MyRequests category="travel" version={version} title="My bookings" />
    </div>
  );
}
