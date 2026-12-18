/**
 * ExternalAttendancePage — standalone, link-only attendance page.
 *
 * For employees who cannot mark attendance inside the portal. Not linked from
 * anywhere in the app; it is shared only as a direct URL (/mark-attendance).
 *
 * Flow:
 *   1. Type your name -> pick yourself from the list (debounced, cached search)
 *   2. Confirm -> GPS + AWS face liveness + KYC face match + office geofence
 *      (re-uses the portal's AttendanceVerificationModal)
 *   3. Attendance marked. When the employee later logs into the portal, the
 *      attendance gate sees today's check-in and only asks for today's tasks.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, MapPin, ScanFace, ShieldCheck, CheckCircle2, LogIn, UserRound, Clock, AlertTriangle, Loader2, ChevronRight, RotateCcw } from 'lucide-react';
import AttendanceVerificationModal from '../employee/attendance/AttendanceVerificationModal';
import {
  searchEmployees,
  startSession,
  createExternalAttendanceAdapter,
  normalizeQuery,
} from '../../services/externalAttendance.service';
import logo from '../../assets/logos/logo.webp';
import './ExternalAttendancePage.css';

const SEARCH_DEBOUNCE_MS = 250;
const AUTO_RESET_SECONDS = 45;
const PORTAL_LOGIN_PATH = '/login';

const istTime = (date, opts = {}) =>
  new Date(date).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', ...opts });

const istDate = (date) =>
  new Date(date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const initials = (name) =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

/** Bold the parts of `name` that match the query tokens. */
function Highlight({ name, query }) {
  const qTokens = normalizeQuery(query).split(' ').filter(Boolean);
  if (!qTokens.length) return name;
  return name.split(/(\s+)/).map((part, i) => {
    const norm = normalizeQuery(part);
    const hit = qTokens.find((t) => norm.startsWith(t));
    if (!hit || !norm) return <React.Fragment key={i}>{part}</React.Fragment>;
    // Highlight length in original characters (accents keep 1:1 length after NFKD strip in practice)
    const len = Math.min(hit.length, part.length);
    return (
      <React.Fragment key={i}>
        <mark>{part.slice(0, len)}</mark>
        {part.slice(len)}
      </React.Fragment>
    );
  });
}

function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="xa-clock" aria-live="off">
      <span className="xa-clock-time">{istTime(now, { second: '2-digit' })}</span>
      <span className="xa-clock-date">{istDate(now)}</span>
    </div>
  );
}

/** Seconds-left label; calls onDone when it reaches zero (kiosk auto-reset). */
function Countdown({ seconds, onDone }) {
  const [left, setLeft] = useState(seconds);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);
  useEffect(() => {
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (left === 0) onDoneRef.current?.();
  }, [left]);
  return <>{left}s</>;
}

export default function ExternalAttendancePage() {
  // 'SEARCH' | 'CONFIRM' | 'VERIFYING' | 'DONE' | 'ALREADY_MARKED'
  const [step, setStep] = useState('SEARCH');
  const [queryText, setQueryText] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selected, setSelected] = useState(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [adapter, setAdapter] = useState(null);
  const [checkInInfo, setCheckInInfo] = useState(null);

  const inputRef = useRef(null);
  const abortRef = useRef(null);
  const succeededRef = useRef(false);

  // Keep this page out of search engines and set a clear tab title.
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Mark Attendance | GharKaPaisa';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => {
      document.title = prevTitle;
      meta.remove();
    };
  }, []);

  // ── Debounced search, cancelling stale requests ──────────────────────────
  const handleQueryChange = (value) => {
    setQueryText(value);
    setSearchError('');
    if (normalizeQuery(value).length < 2) {
      abortRef.current?.abort();
      setResults([]);
      setSearching(false);
      setActiveIndex(-1);
    } else {
      setSearching(true);
    }
  };

  useEffect(() => {
    if (step !== 'SEARCH') return undefined;
    const q = normalizeQuery(queryText);
    if (q.length < 2) return undefined;

    const timer = setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const list = await searchEmployees(q, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setResults(list);
        setActiveIndex(list.length ? 0 : -1);
      } catch (err) {
        if (axiosCancelled(err)) return;
        setResults([]);
        setSearchError(err.response?.data?.message || 'Could not search right now. Check your internet and try again.');
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [queryText, step]);

  const resetAll = useCallback(() => {
    abortRef.current?.abort();
    succeededRef.current = false;
    setStep('SEARCH');
    setQueryText('');
    setResults([]);
    setSearching(false);
    setSearchError('');
    setSelected(null);
    setStartError('');
    setAdapter(null);
    setCheckInInfo(null);
    setActiveIndex(-1);
    setTimeout(() => inputRef.current?.focus(), 50);
  }, []);

  const pickEmployee = (emp) => {
    setSelected(emp);
    setStartError('');
    setStep('CONFIRM');
  };

  const onKeyDown = (e) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      pickEmployee(results[activeIndex]);
    }
  };

  // ── Confirm -> create session (also detects "already marked") ────────────
  const beginVerification = async () => {
    if (!selected || starting) return;
    setStarting(true);
    setStartError('');
    try {
      const session = await startSession(selected.id);
      setAdapter(
        createExternalAttendanceAdapter({
          employeeId: selected.id,
          initialSession: { ...session, __createdAt: Date.now() },
        })
      );
      succeededRef.current = false;
      setStep('VERIFYING');
    } catch (err) {
      const data = err.response?.data;
      if (data?.reason === 'ALREADY_CHECKED_IN') {
        setCheckInInfo({ checkInTime: data?.data?.checkInTime || null, already: true });
        setStep('ALREADY_MARKED');
      } else if (data?.reason === 'BIOMETRIC_ENROLLMENT_REQUIRED') {
        setStartError('Your face is not enrolled yet. Please complete face enrollment in the employee portal (KYC) or contact HR.');
      } else {
        setStartError(data?.message || 'Could not start verification. Please try again.');
      }
    } finally {
      setStarting(false);
    }
  };

  const handleVerifySuccess = useCallback((result) => {
    succeededRef.current = true;
    setCheckInInfo({ checkInTime: result?.checkInTime || result?.timestamp || new Date().toISOString(), already: false });
  }, []);

  const handleModalClose = useCallback(() => {
    if (succeededRef.current) {
      setStep('DONE');
    } else {
      setStep('CONFIRM');
    }
  }, []);

  const verificationUser = useMemo(() => (selected ? { name: selected.name, full_name: selected.name } : null), [selected]);

  const q = normalizeQuery(queryText);
  const showEmpty = step === 'SEARCH' && q.length >= 2 && !searching && !searchError && results.length === 0;

  return (
    <div className="xa-page">
      <header className="xa-header">
        <div className="xa-brand">
          <img src={logo} alt="GharKaPaisa" />
          <div>
            <strong>GharKaPaisa</strong>
            <span>Attendance</span>
          </div>
        </div>
        <LiveClock />
      </header>

      <main className="xa-main">
        <section className="xa-card" aria-live="polite">
          {step === 'SEARCH' && (
            <>
              <div className="xa-hero">
                <h1>Mark your attendance</h1>
                <p>Search your name, then verify your face and location.</p>
              </div>

              <div className="xa-steps" aria-hidden="true">
                <span className="is-active"><UserRound size={14} /> Find name</span>
                <ChevronRight size={14} />
                <span><ScanFace size={14} /> Face</span>
                <ChevronRight size={14} />
                <span><MapPin size={14} /> Location</span>
              </div>

              <div className="xa-search">
                <Search size={18} className="xa-search-icon" />
                <input
                  ref={inputRef}
                  type="text"
                  inputMode="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  autoFocus
                  placeholder="Type your name or employee ID"
                  value={queryText}
                  onChange={(e) => handleQueryChange(e.target.value)}
                  onKeyDown={onKeyDown}
                  aria-label="Search your name"
                  aria-controls="xa-results"
                  aria-activedescendant={activeIndex >= 0 ? `xa-opt-${activeIndex}` : undefined}
                  role="combobox"
                  aria-expanded={results.length > 0}
                  aria-autocomplete="list"
                />
                {searching && <Loader2 size={18} className="xa-spin xa-search-end" />}
                {!searching && queryText && (
                  <button type="button" className="xa-clear xa-search-end" onClick={() => { handleQueryChange(''); inputRef.current?.focus(); }} aria-label="Clear search">
                    <X size={16} />
                  </button>
                )}
              </div>

              {q.length > 0 && q.length < 2 && <p className="xa-hint">Type at least 2 letters…</p>}
              {searchError && <p className="xa-error"><AlertTriangle size={15} /> {searchError}</p>}
              {showEmpty && (
                <p className="xa-hint">No employee found for “{queryText.trim()}”. Check the spelling or try your employee ID.</p>
              )}

              {results.length > 0 && (
                <ul id="xa-results" className="xa-results" role="listbox">
                  {results.map((emp, i) => (
                    <li
                      key={emp.id}
                      id={`xa-opt-${i}`}
                      role="option"
                      aria-selected={i === activeIndex}
                      className={i === activeIndex ? 'is-active' : ''}
                      onMouseEnter={() => setActiveIndex(i)}
                      onClick={() => pickEmployee(emp)}
                    >
                      <span className="xa-avatar">{initials(emp.name)}</span>
                      <span className="xa-result-text">
                        <span className="xa-result-name"><Highlight name={emp.name} query={queryText} /></span>
                        <span className="xa-result-meta">
                          {[emp.designation, emp.branch, emp.code].filter(Boolean).join(' · ') || 'Employee'}
                        </span>
                      </span>
                      <ChevronRight size={18} className="xa-result-chevron" />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {(step === 'CONFIRM' || step === 'VERIFYING') && selected && (
            <div className="xa-confirm">
              <span className="xa-avatar xa-avatar-lg">{initials(selected.name)}</span>
              <h2>{selected.name}</h2>
              <p className="xa-result-meta">
                {[selected.designation, selected.branch, selected.code].filter(Boolean).join(' · ') || 'Employee'}
              </p>

              <ul className="xa-checklist">
                <li><MapPin size={18} /> <span><strong>Location</strong> — be inside your office and allow location access</span></li>
                <li><ScanFace size={18} /> <span><strong>Face</strong> — good light, face the camera, remove mask / cap</span></li>
                <li><ShieldCheck size={18} /> <span><strong>Match</strong> — your face is matched with your KYC photo</span></li>
              </ul>

              {startError && <p className="xa-error"><AlertTriangle size={15} /> {startError}</p>}

              <button type="button" className="xa-btn xa-btn-primary" onClick={beginVerification} disabled={starting}>
                {starting ? <><Loader2 size={18} className="xa-spin" /> Please wait…</> : <><ScanFace size={18} /> Yes, this is me — Verify</>}
              </button>
              <button type="button" className="xa-btn xa-btn-ghost" onClick={resetAll} disabled={starting}>
                Not you? Search again
              </button>
            </div>
          )}

          {step === 'DONE' && (
            <div className="xa-result-screen">
              <CheckCircle2 size={64} className="xa-ok" />
              <h2>Attendance marked</h2>
              <p className="xa-big">
                {selected?.name}
                {checkInInfo?.checkInTime && <> · <Clock size={16} /> {istTime(checkInInfo.checkInTime)}</>}
              </p>
              <div className="xa-next">
                <strong>Next step</strong>
                <p>Log in to the employee portal and submit today’s tasks. You will <b>not</b> be asked to mark attendance again.</p>
              </div>
              <a className="xa-btn xa-btn-primary" href={PORTAL_LOGIN_PATH}><LogIn size={18} /> Go to portal login</a>
              <button type="button" className="xa-btn xa-btn-ghost" onClick={resetAll}>
                <RotateCcw size={16} /> Mark for another employee (<Countdown seconds={AUTO_RESET_SECONDS} onDone={resetAll} />)
              </button>
            </div>
          )}

          {step === 'ALREADY_MARKED' && (
            <div className="xa-result-screen">
              <CheckCircle2 size={64} className="xa-info" />
              <h2>Already marked today</h2>
              <p className="xa-big">
                {selected?.name}
                {checkInInfo?.checkInTime && <> · <Clock size={16} /> {istTime(checkInInfo.checkInTime)}</>}
              </p>
              <div className="xa-next">
                <strong>Next step</strong>
                <p>Your attendance is already recorded. Log in to the portal to submit today’s tasks.</p>
              </div>
              <a className="xa-btn xa-btn-primary" href={PORTAL_LOGIN_PATH}><LogIn size={18} /> Go to portal login</a>
              <button type="button" className="xa-btn xa-btn-ghost" onClick={resetAll}>
                <RotateCcw size={16} /> Back (<Countdown seconds={AUTO_RESET_SECONDS} onDone={resetAll} />)
              </button>
            </div>
          )}
        </section>

        <p className="xa-footnote">
          <ShieldCheck size={14} /> Secured with face liveness, KYC face match and office location check.
        </p>
      </main>

      {step === 'VERIFYING' && adapter && (
        <AttendanceVerificationModal
          isOpen
          actionType="CHECK_IN"
          user={verificationUser}
          service={adapter}
          onSuccess={handleVerifySuccess}
          onClose={handleModalClose}
        />
      )}
    </div>
  );
}

function axiosCancelled(err) {
  return err?.name === 'CanceledError' || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED';
}
