import React, { useEffect, useRef, useState } from 'react';
import { FaChevronDown, FaChevronLeft, FaChevronRight, FaChevronUp, FaUser } from 'react-icons/fa';
import api from '../../services/api';
import { useTheme } from '../../contexts/ThemeContext';
import './TopPerformers.css';

const SECTIONS = [
  { key: 'tc', title: 'Top 20 Telecallers', limit: 20, people: 'Telecallers' },
  { key: 'tl', title: 'Top 5 Team Leaders', limit: 5, people: 'Team Leaders' },
  { key: 'manager', title: 'Top 5 Managers', limit: 5, people: 'Managers' },
  { key: 'senior_manager', title: 'Top 5 Senior Managers', limit: 5, people: 'Senior Managers' }
];
const MEDALS = {
  1: { name: 'tp-gold', main: '#D4AF37', ribbon: '#F4D778', edge: '#A87908' },
  2: { name: 'tp-silver', main: '#A7B0BC', ribbon: '#DCE2EA', edge: '#778493' },
  3: { name: 'tp-bronze', main: '#CD7F32', ribbon: '#E8A36B', edge: '#A65E22' }
};
const PIXELS_PER_MS = 0.06;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia?.(REDUCED_MOTION).matches || false);
  useEffect(() => {
    const media = window.matchMedia?.(REDUCED_MOTION);
    if (!media?.addEventListener) return undefined;
    const change = () => setReduced(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  return reduced;
}

function Medal({ main, ribbon, edge }) {
  return (
    <svg viewBox="0 0 40 48" width="25" height="25" aria-hidden="true">
      <path d="M8 2H17L20 19L12 23Z" fill={main} />
      <path d="M32 2H23L20 19L28 23Z" fill={ribbon} />
      <circle cx="20" cy="30" r="12" fill={main} stroke={edge} strokeWidth="2" />
      <circle cx="20" cy="30" r="8" fill="none" stroke="#FFFFFF" strokeWidth="1.5" />
      <path d="M20 23L22 28L27 28L23 32L24 37L20 34L16 37L17 32L13 28L18 28Z" fill="#FFFFFF" />
    </svg>
  );
}

function PerformerCard({ person }) {
  const { C, isDark } = useTheme();
  const [photoFailed, setPhotoFailed] = useState(false);
  const medal = MEDALS[person.rank];
  const hasTarget = person.target_count > 0;
  const themed = medal ? undefined : { background: C.bg, '--tp-text': C.text, '--tp-muted': C.textMid, '--tp-strong': isDark ? '#93C5FD' : '#1D4ED8' };
  return (
    <li className={`tp-card ${medal?.name || 'tp-normal'}`} style={themed}>
      <div className="tp-rank">
        {medal && <Medal main={medal.main} ribbon={medal.ribbon} edge={medal.edge} />}
        <span>#{person.rank}</span>
      </div>
      <div className="tp-photo">
        {person.rank === 1 && (
          <span className="tp-crown" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="19" height="19" fill="#9A6B08">
              <path d="M3 9L10 15L16 5L22 15L29 9L26 25H6L3 9Z" />
              <path d="M7 27H25" stroke="#9A6B08" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </span>
        )}
        <div className="tp-avatar">
          {person.profile_photo_url && !photoFailed
            ? <img src={person.profile_photo_url} alt="" onError={() => setPhotoFailed(true)} />
            : <FaUser aria-hidden="true" />}
        </div>
      </div>
      <div className="tp-name">{person.full_name}</div>
      <div className="tp-code">{person.employee_code}</div>
      <div className="tp-job">{[person.department, person.designation].filter(Boolean).join(' • ')}</div>
      <div className="tp-percent">
        <strong>{hasTarget ? `${Number(person.achievement_percentage).toFixed(1)}%` : '–'}</strong>{hasTarget ? 'Target Achieved' : 'No target set'}
      </div>
      <div className="tp-cards">{person.approved_cards}{hasTarget && ` / ${person.target_count}`} {!hasTarget && person.approved_cards === 1 ? 'card' : 'cards'}</div>
    </li>
  );
}

function PerformerRow({ title, performers }) {
  const { C } = useTheme();
  const reducedMotion = useReducedMotion();
  const viewportRef = useRef(null);
  const groupRef = useRef(null);
  const pausedUntil = useRef(0);
  const [overflows, setOverflows] = useState(false);
  // The second copy only closes the loop. It exists only when the cards do not fit, so nobody is seen twice at once.
  const loops = overflows && !reducedMotion;

  useEffect(() => {
    const viewport = viewportRef.current;
    const measure = () => setOverflows(groupRef.current.offsetWidth - 14 > viewport.clientWidth);
    measure();
    if (!window.ResizeObserver) return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [performers]);

  useEffect(() => {
    if (!loops) return undefined;
    const viewport = viewportRef.current;
    let frame;
    let previous = 0;
    let position = viewport.scrollLeft;
    let visible = true;
    const observer = window.IntersectionObserver ? new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }) : null;
    observer?.observe(viewport);
    const step = (time) => {
      const paused = !visible || time < pausedUntil.current || viewport.matches(':focus-visible')
        || (window.matchMedia('(hover: hover)').matches && viewport.matches(':hover'));
      if (previous && !paused) {
        // Fractions are kept here: a browser may round scrollLeft, which would stop the row on fast screens
        if (Math.abs(viewport.scrollLeft - position) > 2) position = viewport.scrollLeft;
        position += Math.min(time - previous, 40) * PIXELS_PER_MS;
        const loop = groupRef.current.offsetWidth;
        if (position >= loop) position -= loop;
        viewport.scrollLeft = position;
      }
      previous = time;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [loops]);

  const pause = (event, ms) => { pausedUntil.current = event.timeStamp + ms; };
  const move = (event, direction) => {
    const viewport = viewportRef.current;
    const step = groupRef.current.firstElementChild.offsetWidth + 14;
    const loop = groupRef.current.offsetWidth;
    pause(event, 1500);
    if (loops && direction < 0 && viewport.scrollLeft < step) viewport.scrollLeft += loop;
    if (loops && direction > 0 && viewport.scrollLeft >= loop) viewport.scrollLeft -= loop;
    viewport.scrollBy({ left: direction * step, behavior: reducedMotion ? 'auto' : 'smooth' });
  };
  const arrow = (label, direction, icon) => overflows && (
    <button type="button" className="tp-arrow" aria-label={`${label}: ${title}`} onClick={(e) => move(e, direction)} style={{ border: `1px solid ${C.border}`, background: C.bg, color: C.text }}>
      {icon}
    </button>
  );

  return (
    <div className="tp-row">
      {arrow('Previous', -1, <FaChevronLeft />)}
      <div
        ref={viewportRef} className="tp-viewport" role="group" aria-label={title} tabIndex={overflows ? 0 : undefined}
        onTouchStart={(e) => pause(e, 60000)} onTouchEnd={(e) => pause(e, 2500)} onTouchCancel={(e) => pause(e, 2500)} onWheel={(e) => pause(e, 1500)}
      >
        <ol ref={groupRef} className="tp-group">{performers.map((p) => <PerformerCard key={p.rank} person={p} />)}</ol>
        {loops && <ol className="tp-group" aria-hidden="true">{performers.map((p) => <PerformerCard key={p.rank} person={p} />)}</ol>}
      </div>
      {arrow('Next', 1, <FaChevronRight />)}
    </div>
  );
}

/** This month's best sales staff per designation. `endpoint`: the list for the signed-in role. */
export default function TopPerformers({ endpoint }) {
  const { C, isDark } = useTheme();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    let active = true;
    api.get(endpoint, { skipLoader: true })
      .then((res) => { if (active) { if (res.data?.success) setData(res.data.data); else setFailed(true); } })
      .catch((err) => {
        console.error('Top performers fetch error:', err?.response?.status || err.message);
        if (active) setFailed(true);
      });
    return () => { active = false; };
  }, [endpoint]);

  const box = { background: C.card, border: `1px solid ${C.border}`, color: C.textMid };
  const message = failed ? 'The top performers could not be loaded. Please try again later.'
    : !data ? 'Loading monthly performers...' : null;

  return (
    <section aria-label="Monthly Top Performers" style={{ marginBottom: '28px', minWidth: 0 }}>
      <div className="tp-heading">
        <div>
          <h2 style={{ color: C.text }}><span aria-hidden="true">🏆 </span>Monthly Top Performers</h2>
          <p style={{ color: C.textMid }}>Celebrating employees with the highest monthly target achievement</p>
        </div>
        <button type="button" className="tp-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={{ border: `1px solid ${C.border}`, background: C.card, color: C.text }}>
          {open ? 'Collapse' : 'Expand'}{open ? <FaChevronUp aria-hidden="true" /> : <FaChevronDown aria-hidden="true" />}
        </button>
      </div>
      {open && (message ? <div className="tp-message" role="status" style={box}>{message}</div> : SECTIONS.map(({ key, title, limit, people }) => {
        const performers = data[key] || [];
        return (
          <div key={key} className="tp-section" style={box}>
            <div className="tp-section-head">
              <h3 style={{ color: C.text }}>{title}</h3>
              <span className="tp-count" style={{ color: isDark ? '#93C5FD' : '#1D4ED8' }}>{performers.length} / {limit}</span>
            </div>
            {performers.length ? <PerformerRow title={title} performers={performers} /> : <p className="tp-empty">There are no active {people}.</p>}
          </div>
        );
      }))}
    </section>
  );
}
