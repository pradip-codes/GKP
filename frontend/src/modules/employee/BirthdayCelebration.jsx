import React, { useEffect, useRef, useState } from 'react';

const SHOWN_MS = 10000;
const VOLUME = 0.35;
// Happy Birthday: [frequency, seconds]
const MELODY = [
  [392, 0.3], [392, 0.3], [440, 0.6], [392, 0.6], [523.25, 0.6], [493.88, 1],
  [392, 0.3], [392, 0.3], [440, 0.6], [392, 0.6], [587.33, 0.6], [523.25, 1],
  [392, 0.3], [392, 0.3], [783.99, 0.6], [659.25, 0.6], [523.25, 0.6], [493.88, 0.6], [440, 1],
  [698.46, 0.3], [698.46, 0.3], [659.25, 0.6], [523.25, 0.6], [587.33, 0.6], [523.25, 1]
];

/** Birthday popup. Calls onComplete once: after 10 seconds, on the close button or on Escape. Music only on request. */
const BirthdayCelebration = ({ name, onComplete }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const audioContextRef = useRef(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  // The dashboard renders again every few seconds: the timer must not start over with it
  useEffect(() => {
    const close = () => onCompleteRef.current?.();
    const onKeyDown = (event) => { if (event.key === 'Escape') close(); };
    const timer = setTimeout(close, SHOWN_MS);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      audioContextRef.current?.close();
      audioContextRef.current = null;
    };
  }, []);

  const stopMusic = () => {
    audioContextRef.current?.close();
    audioContextRef.current = null;
    setIsPlaying(false);
  };

  const playMusic = () => {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      const ctx = new AudioContextClass();
      audioContextRef.current = ctx;
      const volume = ctx.createGain();
      volume.gain.value = VOLUME;
      volume.connect(ctx.destination);

      let time = ctx.currentTime + 0.1;
      let last;
      for (const [frequency, duration] of MELODY) {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.001, time);
        gain.gain.linearRampToValueAtTime(0.55, time + 0.05);
        gain.gain.setValueAtTime(0.55, time + duration * 0.7);
        gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
        oscillator.connect(gain);
        gain.connect(volume);
        oscillator.start(time);
        oscillator.stop(time + duration);
        time += duration;
        last = oscillator;
      }
      last.onended = () => { if (audioContextRef.current === ctx) stopMusic(); };
      setIsPlaying(true);
    } catch (error) {
      console.error('Birthday music error:', error);
    }
  };

  const colors = [
    '#D4AF37',
    '#F5D98B',
    '#0F766E',
    '#E8A0A8',
    '#FFFFFF',
    '#B7C9D6'
  ];

  const confetti = Array.from({ length: 55 }, (_, i) => ({
    left: `${(i * 37) % 100}%`,
    delay: `${(i % 12) * 0.13}s`,
    duration: `${3.2 + (i % 5) * 0.45}s`,
    color: colors[i % colors.length],
    width: i % 3 === 0 ? '7px' : '5px',
    height: i % 3 === 0 ? '12px' : '7px',
    rotate: `${i * 47}deg`
  }));

  return (
    <div className="birthday-overlay" role="dialog" aria-modal="true" aria-label="Happy Birthday">
      <style>{`
        .birthday-overlay {
          position: fixed;
          inset: 0;
          z-index: 999999;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          overflow: hidden;
          background: rgba(10, 22, 35, 0.78);
          backdrop-filter: blur(8px);
          animation: birthdayFadeIn .35s ease-out;
        }

        .birthday-card {
          position: relative;
          width: 100%;
          max-width: 470px;
          padding: 48px 32px 42px;
          text-align: center;
          border-radius: 22px;
          overflow: hidden;
          background: linear-gradient(145deg, #ffffff, #fffdf7);
          box-shadow: 0 25px 80px rgba(0,0,0,.3);
          animation: birthdayCardIn .65s cubic-bezier(.2,.8,.2,1);
        }

        .birthday-card::before {
          content: '';
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          height: 5px;
          background: linear-gradient(
            90deg,
            #0F766E,
            #D4AF37,
            #E8A0A8,
            #0F766E
          );
        }

        .birthday-close {
          position: absolute;
          top: 15px;
          right: 16px;
          width: 34px;
          height: 34px;
          border: 1px solid #e5e7eb;
          border-radius: 50%;
          background: #f8fafc;
          color: #475569;
          font-size: 22px;
          line-height: 1;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all .2s ease;
        }

        .birthday-close:hover {
          background: #e2e8f0;
          color: #0f172a;
          transform: rotate(90deg);
        }

        .birthday-kicker {
          color: #0F766E;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 3px;
          text-transform: uppercase;
          margin-bottom: 18px;
        }

        .birthday-title {
          margin: 0;
          color: #172B3A;
          font-size: clamp(30px, 6vw, 42px);
          line-height: 1.15;
          font-weight: 800;
          letter-spacing: -1.5px;
        }

        .birthday-name {
          display: block;
          margin-top: 8px;
          color: #B38B2D;
          overflow-wrap: anywhere;
        }

        .birthday-divider {
          width: 58px;
          height: 3px;
          margin: 23px auto;
          border-radius: 10px;
          background: linear-gradient(90deg, #0F766E, #D4AF37);
        }

        .birthday-message {
          color: #64748b;
          font-size: 15px;
          line-height: 1.7;
          margin: 0 auto;
          max-width: 330px;
        }

        .birthday-signoff {
          margin-top: 25px;
          color: #0F766E;
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 1px;
          line-height: 1.7;
          text-transform: uppercase;
          max-width: 280px;
          margin-left: auto;
          margin-right: auto;
          text-align: center;
          overflow-wrap: normal;
          word-break: normal;
        }

        .birthday-confetti {
          position: absolute;
          top: -20px;
          border-radius: 2px;
          pointer-events: none;
          animation-name: birthdayFall;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }

        .birthday-burst {
          position: absolute;
          width: 150px;
          height: 150px;
          border: 1px solid rgba(212,175,55,.35);
          border-radius: 50%;
          pointer-events: none;
          animation: birthdayBurst 2.8s ease-out infinite;
        }

        .birthday-burst.left {
          left: -75px;
          top: 15%;
        }

        .birthday-burst.right {
          right: -75px;
          bottom: 12%;
          animation-delay: 1.1s;
        }

        @keyframes birthdayFall {
          0% {
            transform: translate3d(0, -20px, 0) rotate(0deg);
            opacity: 0;
          }
          10% { opacity: 1; }
          100% {
            transform: translate3d(35px, 110vh, 0) rotate(720deg);
            opacity: 0;
          }
        }

        @keyframes birthdayBurst {
          0% {
            transform: scale(.35);
            opacity: .7;
          }
          100% {
            transform: scale(1.7);
            opacity: 0;
          }
        }

        @keyframes birthdayCardIn {
          from {
            opacity: 0;
            transform: translateY(25px) scale(.94);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        @keyframes birthdayFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        @media (max-width: 480px) {
          .birthday-card {
            padding: 45px 22px 35px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .birthday-confetti,
          .birthday-burst,
          .birthday-card {
            animation: none !important;
          }
        }
      `}</style>

      <div className="birthday-burst left" />
      <div className="birthday-burst right" />

      {confetti.map((piece, i) => (
        <span
          key={i}
          className="birthday-confetti"
          style={{
            left: piece.left,
            animationDelay: piece.delay,
            animationDuration: piece.duration,
            background: piece.color,
            width: piece.width,
            height: piece.height,
            transform: `rotate(${piece.rotate})`
          }}
        />
      ))}

      <div className="birthday-card">
        <button
          type="button"
          className="birthday-close"
          onClick={() => onComplete?.()}
          aria-label="Close birthday celebration"
          title="Close"
        >
          ×
        </button>

        <div className="birthday-kicker">
          A Special Day to Celebrate
        </div>

        <h1 className="birthday-title">
          Happy Birthday
          <span className="birthday-name">
            {name || 'You'}!
          </span>
        </h1>

        <div className="birthday-divider" />

        <p className="birthday-message">
          Wishing you a wonderful year filled with happiness,
          good health, new achievements and endless success.
          Have an amazing day!
        </p>
        <button
          type="button"
          onClick={isPlaying ? stopMusic : playMusic}
          title={isPlaying ? 'Stop birthday music' : 'Play birthday music'}
          aria-label={isPlaying ? 'Stop birthday music' : 'Play birthday music'}
          style={{
            marginTop: '20px',
            width: '42px',
            height: '42px',
            borderRadius: '50%',
            border: '1px solid #D4AF37',
            background: '#fffaf0',
            color: '#80621d',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M11 5 6 9H3v6h3l5 4V5Z" />
            {isPlaying ? (
              <>
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                <path d="M19 5a10 10 0 0 1 0 14" />
              </>
            ) : (
              <>
                <path d="m16 9 5 6" />
                <path d="m21 9-5 6" />
              </>
            )}
          </svg>
        </button>
        <div className="birthday-signoff">
            <span>With warm wishes,</span>
            <br />
            <span>Yohesa Marketing &amp; Consultation Pvt. Ltd.</span>
        </div>
      </div>
    </div>
  );
};

export default BirthdayCelebration;
