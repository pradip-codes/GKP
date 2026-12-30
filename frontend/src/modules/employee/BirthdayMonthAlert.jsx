import React, { useState } from 'react';
import { FaBirthdayCake, FaTimes } from 'react-icons/fa';
import { useTheme } from '../../contexts/ThemeContext';
import { birthdayThisMonth, isClosed, markClosed, todayInIndia } from '../../utils/birthday';

/** Shown to the employee from the 1st of their birthday month until the birthday, unless closed for that month. */
export default function BirthdayMonthAlert({ employee }) {
  const { C, isDark } = useTheme();
  const [closed, setClosed] = useState(false);

  const daysLeft = birthdayThisMonth(employee?.date_of_birth);
  const name = `month:${employee?.id}`;
  const month = todayInIndia().slice(0, 7);
  if (daysLeft === null || closed || isClosed(name, month)) return null;

  const close = () => {
    markClosed(name, month);
    setClosed(true);
  };

  return (
    <div
      role="status"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '15px',
        padding: '18px 20px',
        marginBottom: '24px',
        borderRadius: '16px',
        border: `1px solid ${isDark ? 'rgba(94,234,212,0.25)' : '#B8E8D9'}`,
        background: isDark
          ? 'linear-gradient(110deg, rgba(15,118,110,0.20), rgba(217,164,65,0.10))'
          : 'linear-gradient(110deg, #EAF8F3, #FFF9EB)',
        boxShadow: '0 4px 14px rgba(15,118,110,0.07)'
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: '46px',
          height: '46px',
          flexShrink: 0,
          borderRadius: '13px',
          background: isDark ? 'rgba(15,118,110,0.30)' : '#D5F1E7',
          color: isDark ? '#5EEAD4' : '#0F766E',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '22px'
        }}
      >
        <FaBirthdayCake />
      </div>

      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ color: C.text, fontSize: '15px', fontWeight: 900, marginBottom: '5px' }}>
          {daysLeft === 0 ? 'Happy Birthday! 🎉' : 'Your birthday month is here! 🎉'}
        </div>
        <div style={{ color: C.textMid, fontSize: '13px', fontWeight: 600, lineHeight: 1.5 }}>
          {daysLeft === 0
            ? 'Today is your special day. Wishing you a wonderful year ahead!'
            : 'Wishing you a wonderful month ahead. Your special day is coming up!'}
        </div>
      </div>

      <button
        type="button"
        onClick={close}
        aria-label="Close birthday message"
        style={{
          alignSelf: 'flex-start',
          flexShrink: 0,
          display: 'flex',
          padding: '8px',
          margin: '-8px -10px 0 0',
          border: 'none',
          background: 'transparent',
          color: C.textMid,
          fontSize: '14px',
          cursor: 'pointer'
        }}
      >
        <FaTimes />
      </button>
    </div>
  );
}
