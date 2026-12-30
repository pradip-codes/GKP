import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaTimes } from 'react-icons/fa';
import api from '../../../services/api';
import { useAuthStore } from '../../../app/store/authStore';
import { useTheme } from '../../../contexts/ThemeContext';
import { isClosed, markClosed, todayInIndia } from '../../../utils/birthday';

/** Today's birthdays in the reporting line of the logged-in employee. Closing it hides it for the day. */
export default function BirthdayBanner() {
  const { C, isDark } = useTheme();
  const navigate = useNavigate();
  const userId = useAuthStore((state) => state.user?.id);
  const [members, setMembers] = useState([]);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    let active = true;
    api.get('/employee/birthdays/today', { skipLoader: true })
      .then((res) => { if (active && Array.isArray(res.data?.data)) setMembers(res.data.data); })
      .catch((err) => console.error('Birthdays could not be loaded:', err));
    return () => { active = false; };
  }, []);

  const name = `team:${userId}`;
  if (!members.length || closed || isClosed(name, todayInIndia())) return null;

  const close = () => {
    markClosed(name, todayInIndia());
    setClosed(true);
  };
  const wish = (member) => navigate('/employee/messenger', {
    state: { birthdayWish: { userId: member.user_id, name: member.name } }
  });
  const accent = isDark ? '#5EEAD4' : '#0F766E';
  const line = isDark ? 'rgba(94,234,212,0.25)' : '#B8E8D9';

  return (
    <section
      aria-label="Birthdays today"
      style={{
        position: 'relative',
        maxWidth: '1200px',
        margin: '0 auto 20px',
        padding: '17px 20px',
        boxSizing: 'border-box',
        borderRadius: '15px',
        border: `1px solid ${line}`,
        background: isDark ? 'rgba(15,118,110,0.18)' : 'linear-gradient(110deg, #EAF8F3, #F7FCFA)',
        boxShadow: '0 4px 14px rgba(15,118,110,0.07)'
      }}
    >
      <button
        type="button"
        onClick={close}
        aria-label="Close birthday banner"
        style={{
          position: 'absolute', top: '8px', right: '8px', display: 'flex', padding: '10px',
          border: 'none', background: 'transparent', color: C.textMid, fontSize: '14px', cursor: 'pointer'
        }}
      >
        <FaTimes />
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '13px', paddingRight: '28px' }}>
        <div
          aria-hidden="true"
          style={{
            width: '42px', height: '42px', flexShrink: 0, borderRadius: '12px', fontSize: '22px',
            background: isDark ? 'rgba(15,118,110,0.35)' : '#D5F1E7',
            display: 'flex', alignItems: 'center', justifyContent: 'center'
          }}
        >
          🎉
        </div>
        <div>
          <div style={{ fontSize: '16px', fontWeight: 900, color: accent }}>Birthday Cheers!</div>
          <div style={{ fontSize: '12px', color: C.textMid, marginTop: '3px' }}>Let's make their special day memorable.</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
        {members.map((member) => (
          <div
            key={member.employee_code}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px',
              padding: '11px 13px', borderRadius: '11px', background: C.card, border: `1px solid ${line}`
            }}
          >
            <div style={{ minWidth: 0, fontSize: '13px', fontWeight: 800, color: C.text, overflowWrap: 'anywhere' }}>
              Today is {member.name || 'our team member'}'s Birthday!
            </div>
            {member.can_message && (
              <button
                type="button"
                onClick={() => wish(member)}
                style={{
                  border: 'none', borderRadius: '8px', padding: '9px 13px', background: '#0F766E', color: '#FFFFFF',
                  fontSize: '12px', fontWeight: 800, cursor: 'pointer'
                }}
              >
                Wish Happy Birthday
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
