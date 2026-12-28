import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { FaChevronRight } from 'react-icons/fa';
import { moneyTransfer } from '../../home/components/MoneyTransfer/index';
import { travelTransitData } from '../../home/components/TravelTransit/index';

const SECTIONS = [
  { titleKey: 'sections.moneyTransfer', title: 'Recharge & Bills', labels: 'moneyTransfer', items: moneyTransfer },
  { titleKey: 'sections.travelTransit', title: 'Travel & Transit', labels: 'travel-transitList', items: travelTransitData }
];

const PAGES = { Recharge: '/partner/recharge', Electricity: '/partner/recharge?service=electricity' };

/** The home page's recharge and travel tiles, for the partner dashboard. Only Recharge and Electricity open a page: the others are not live yet. */
export default function RechargeTravelSection({ C, isMobile }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [chosen, setChosen] = useState(null); // { section, label }

  return SECTIONS.map(({ titleKey, title, labels, items }) => (
    <section key={titleKey} style={{ marginTop: isMobile ? '20px' : '24px' }}>
      <h2 style={{ fontSize: '20px', fontWeight: 800, color: C.text, margin: '0 0 12px', letterSpacing: '-0.5px' }}>{t(titleKey, title)}</h2>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: isMobile ? '6px' : '16px' }}>
        {items.map((item) => {
          const label = t(`${labels}.${item.label.toLowerCase().replace(/[^a-z0-9]/g, '')}`, item.label);
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => (PAGES[item.label] ? navigate(PAGES[item.label]) : setChosen({ section: titleKey, label }))}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = C.teal; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = C.border; }}
              style={{ minWidth: 0, display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: 'center', gap: isMobile ? '6px' : '12px', background: C.bgSecondary, padding: isMobile ? '8px 4px' : '14px 16px', borderRadius: isMobile ? '10px' : '14px', cursor: 'pointer', border: `1px solid ${C.border}`, transition: 'all 0.2s ease', fontFamily: 'inherit' }}
            >
              <span style={{ width: isMobile ? '38px' : '58px', height: isMobile ? '38px' : '58px', borderRadius: isMobile ? '8px' : '12px', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, border: `1px solid ${C.border}`, boxSizing: 'border-box', fontSize: isMobile ? '16px' : '20px', color: item.color || C.teal }}>{item.icon}</span>
              <span style={{ flex: isMobile ? 'none' : 1, minWidth: 0, maxWidth: '100%', fontSize: isMobile ? '10.5px' : '13px', lineHeight: 1.25, fontWeight: 700, color: C.text, textAlign: 'center' }}>{label}</span>
              {!isMobile && <FaChevronRight size={12} color={C.teal} style={{ flexShrink: 0 }} />}
            </button>
          );
        })}
      </div>
      <div role="status">
        {chosen?.section === titleKey && <p style={{ margin: '10px 0 0', fontSize: '13px', fontWeight: 600, color: C.text }}>{chosen.label} is coming soon.</p>}
      </div>
    </section>
  ));
}
