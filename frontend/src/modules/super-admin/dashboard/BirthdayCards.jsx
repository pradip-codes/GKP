import React, { useEffect, useState } from 'react';
import { Cake } from 'lucide-react';
import api from '../../../services/api';
import { useTheme } from '../../../contexts/ThemeContext';

const FIRST_UPCOMING = 3;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const COLORS = {
  today: {
    light: { text: '#0F766E', badge: '#E6F6F2', row: '#F0FAF7', line: '#D5EEE7' },
    dark: { text: '#5EEAD4', badge: 'rgba(15,118,110,0.30)', row: 'rgba(15,118,110,0.10)', line: 'rgba(94,234,212,0.25)' },
    avatar: '#0F766E'
  },
  upcoming: {
    light: { text: '#6D28D9', badge: '#EDE9FE', row: '#F8F6FF', line: '#E4DDFB' },
    dark: { text: '#C4B5FD', badge: 'rgba(109,40,217,0.30)', row: 'rgba(109,40,217,0.10)', line: 'rgba(196,181,253,0.25)' },
    avatar: '#6D28D9'
  }
};

function Card({ title, subtitle, colors, isMobile, action, children }) {
  const { C } = useTheme();
  return (
    <section
      aria-label={title}
      style={{
        background: C.card, border: `1px solid ${C.border}`, borderRadius: '16px',
        padding: isMobile ? '16px' : '22px', boxShadow: '0 4px 16px rgba(0,0,0,0.04)'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '18px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
            <div
              aria-hidden="true"
              style={{
                width: '36px', height: '36px', flexShrink: 0, borderRadius: '11px', background: colors.badge, color: colors.text,
                display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}
            >
              <Cake size={20} strokeWidth={1.8} />
            </div>
            <h2 style={{ margin: 0, color: C.text, fontSize: isMobile ? '18px' : '20px', fontWeight: 900 }}>{title}</h2>
          </div>
          <p style={{ margin: '5px 0 0', color: C.textMid, fontSize: '12px', fontWeight: 600 }}>{subtitle}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function People({ people, empty, kind, colors, isMobile, children }) {
  const { C } = useTheme();
  if (!people.length) {
    return (
      <div style={{ padding: '22px 12px', textAlign: 'center', background: C.bgSecondary, borderRadius: '12px', color: C.textMid, fontSize: '13px', fontWeight: 600 }}>
        {empty}
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
      {people.map((person) => (
        <div
          key={person.employee_code}
          style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '14px', borderRadius: '12px', border: `1px solid ${colors.line}`, background: colors.row }}
        >
          <div
            aria-hidden="true"
            style={{
              width: '42px', height: '42px', flexShrink: 0, borderRadius: '50%', background: COLORS[kind].avatar, color: '#FFFFFF',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '17px', fontWeight: 900
            }}
          >
            {(person.name || 'E').charAt(0).toUpperCase()}
          </div>
          <div style={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px 10px', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: '1 1 110px' }}>
              <div title={person.name} style={{ color: C.text, fontSize: '14px', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {person.name || 'Employee'}
              </div>
              <div style={{ color: C.textMid, fontSize: '11px', marginTop: '3px' }}>
                {[person.employee_code, person.designation].filter(Boolean).join(' • ')}
              </div>
            </div>
            {children(person)}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Birthdays of active staff today and in the next 30 days. Loads again when the page starts a refresh. */
export default function BirthdayCards({ isMobile, refreshing }) {
  const { isDark } = useTheme();
  const [birthdays, setBirthdays] = useState(null);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  // The overview sets `refreshing` for its first load too
  useEffect(() => {
    if (!refreshing) return;
    api.get('/employees/birthdays', { skipLoader: true })
      .then((res) => { setBirthdays(res.data.data); setFailed(false); })
      .catch((err) => { console.error('Birthdays could not be loaded:', err); setFailed(true); });
  }, [refreshing]);

  const mode = isDark ? 'dark' : 'light';
  const today = birthdays?.today || [];
  const upcoming = birthdays?.upcoming || [];
  const waiting = failed ? 'Birthdays could not be loaded. Use Refresh All to try again.' : 'Loading birthdays...';
  const badge = (colors) => ({ background: colors.badge, color: colors.text, fontWeight: 800, whiteSpace: 'nowrap' });

  return (
    <>
      <Card
        title="Birthday Celebrations"
        subtitle="Celebrate our employees' special day!"
        colors={COLORS.today[mode]}
        isMobile={isMobile}
        action={birthdays && (
          <div style={{ ...badge(COLORS.today[mode]), minWidth: '38px', padding: '9px 10px', boxSizing: 'border-box', borderRadius: '12px', textAlign: 'center', fontSize: '15px' }}>
            {today.length}
          </div>
        )}
      >
        <People people={today} empty={birthdays ? 'No employee birthdays today.' : waiting} kind="today" colors={COLORS.today[mode]} isMobile={isMobile}>
          {() => (
            <div style={{ color: COLORS.today[mode].text, fontSize: '13px', fontWeight: 800, lineHeight: 1.4 }}>
              Wishing them a very Happy Birthday! 🎉
            </div>
          )}
        </People>
      </Card>

      <Card
        title="Upcoming Birthdays"
        subtitle="Never miss an employee's special day!"
        colors={COLORS.upcoming[mode]}
        isMobile={isMobile}
        action={upcoming.length > FIRST_UPCOMING && (
          <button
            type="button"
            onClick={() => setShowAll((shown) => !shown)}
            aria-expanded={showAll}
            style={{ ...badge(COLORS.upcoming[mode]), padding: '8px 12px', border: 'none', borderRadius: '9px', fontSize: '12px', cursor: 'pointer' }}
          >
            {showAll ? 'Show Less' : `View All (${upcoming.length})`}
          </button>
        )}
      >
        <People
          people={showAll ? upcoming : upcoming.slice(0, FIRST_UPCOMING)}
          empty={birthdays ? 'No upcoming birthdays in the next 30 days.' : waiting}
          kind="upcoming"
          colors={COLORS.upcoming[mode]}
          isMobile={isMobile}
        >
          {(person) => (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
              <span style={{ color: COLORS.upcoming[mode].text, fontWeight: 800 }}>{person.day} {MONTHS[person.month - 1]}</span>
              <span style={{ ...badge(COLORS.upcoming[mode]), padding: '7px 10px', borderRadius: '9px' }}>
                {person.days_until === 1 ? 'Tomorrow' : `In ${person.days_until} days`}
              </span>
            </div>
          )}
        </People>
      </Card>
    </>
  );
}
