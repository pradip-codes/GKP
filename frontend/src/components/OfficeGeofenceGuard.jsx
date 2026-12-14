import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../app/store/authStore';
import api from '../services/api';

const POLL_INTERVAL_MS = 60 * 1000; // re-verify live GPS every 60 seconds
const INCONCLUSIVE_RETRY_MS = 15 * 1000; // faster retry while verification is pending
const TOKEN_STORAGE_KEY = 'office_geo_token';
const RESTRICTED_MESSAGE = 'Access restricted to authorized office premises. You have been logged out.';

export const isOfficeRestrictedRole = (role) => {
  const r = String(role || '').toUpperCase();
  return r === 'ADMIN' || r === 'HR' || r.startsWith('HR_');
};

export const storeOfficeGeoToken = (token) => {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {}
};

const getPosition = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) {
    const err = new Error('GEOLOCATION_UNSUPPORTED');
    err.code = 1;
    return reject(err);
  }
  navigator.geolocation.getCurrentPosition(resolve, reject, {
    enableHighAccuracy: true,
    timeout: 15000,
    maximumAge: 30000
  });
});

// A denial is DEFINITIVE only when the backend confirms the device is outside
// every office polygon (LOCATION_MISMATCH / OUTSIDE_BUILDING). LOW_ACCURACY,
// INVALID_COORDINATES and transport failures are inconclusive — the session
// is kept and verification retried instead of logging the user out.
const isDefinitiveDenial = (data) =>
  data && data.allowed === false &&
  (data.status === 'LOCATION_MISMATCH' || data.reason === 'OUTSIDE_BUILDING');

const BlockedScreen = ({ message }) => (
  <div style={{
    minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: '#F8FAFC', padding: '24px'
  }}>
    <div style={{
      maxWidth: '440px', background: '#FFFFFF', padding: '36px 32px', borderRadius: '20px',
      textAlign: 'center', boxShadow: '0 10px 30px rgba(0,0,0,0.08)', border: '1px solid #E2E8F0'
    }}>
      <div style={{
        width: '60px', height: '60px', borderRadius: '50%', background: '#FEF2F2',
        color: '#DC2626', display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '28px', margin: '0 auto 18px', fontWeight: 900
      }}>
        !
      </div>
      <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#1E293B', margin: '0 0 10px' }}>
        Office Access Required
      </h2>
      <p style={{ fontSize: '13.5px', color: '#64748B', lineHeight: 1.6, margin: '0 0 8px' }}>
        {message || RESTRICTED_MESSAGE}
      </p>
      <p style={{ fontSize: '12px', color: '#94A3B8', margin: 0 }}>
        Redirecting you to the login page…
      </p>
    </div>
  </div>
);

const CheckingScreen = () => (
  <div style={{
    minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    background: '#F8FAFC', gap: '14px'
  }}>
    <div style={{
      width: '42px', height: '42px', borderRadius: '50%', border: '4px solid #E2E8F0',
      borderTopColor: '#2563EB', animation: 'gkp-geo-spin 0.8s linear infinite'
    }} />
    <p style={{ fontSize: '13.5px', fontWeight: 700, color: '#475569', margin: 0 }}>
      Verifying office location…
    </p>
    <p style={{ fontSize: '12px', color: '#94A3B8', margin: 0 }}>
      Please enable location services and stay inside authorized office premises.
    </p>
    <style>{`@keyframes gkp-geo-spin { to { transform: rotate(360deg); } }`}</style>
  </div>
);

/**
 * Live Office Geofence Guard for ADMIN / HR sessions.
 * - Checks live GPS on mount, every 60s, on tab focus/visibility.
 * - On success stores the signed office geo token (sent as x-office-geo-token
 *   on API requests) and renders children.
 * - Definitive denial (outside all office polygons, or browser location
 *   permission denied) → clears session and redirects to login.
 * - Inconclusive results (poor GPS accuracy, GPS unavailable, network/server
 *   errors) keep the session and keep retrying — children are NOT rendered
 *   without a valid geo token, so office-restricted APIs can never 403-loop
 *   the user back to login.
 * - SUPER_ADMIN and non-office roles are exempt.
 */
export default function OfficeGeofenceGuard({ children }) {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const [phase, setPhase] = useState('checking'); // 'checking' | 'verified' | 'blocked'
  const runningRef = useRef(false);
  const retryTimerRef = useRef(null);
  const enforced = isOfficeRestrictedRole(user?.role);

  const clearRetryTimer = () => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  const forceLogout = useCallback(() => {
    clearRetryTimer();
    storeOfficeGeoToken(null);
    try { if (logout) logout(); } catch {}
    setPhase('blocked');
    setTimeout(() => navigate('/admin-login', { replace: true }), 2500);
  }, [logout, navigate]);

  const runCheck = useCallback(async () => {
    if (!enforced || phase === 'blocked' || runningRef.current) return;
    runningRef.current = true;
    try {
      const pos = await getPosition();
      const { latitude, longitude, accuracy } = pos.coords || {};
      const res = await api.post('/attendance/geofence-check', {
        latitude,
        longitude,
        accuracy
      }, { skipLoader: true, skipCache: true });
      const data = res.data || {};
      if (data.allowed && data.token) {
        clearRetryTimer();
        storeOfficeGeoToken(data.token);
        setPhase('verified');
        return;
      }
      if (isDefinitiveDenial(data)) {
        forceLogout();
        return;
      }
      // Inconclusive (e.g. LOW_ACCURACY on desktop GPS) — keep session, retry soon.
      scheduleRetry();
    } catch (err) {
      const body = err?.response?.data;
      if (isDefinitiveDenial(body)) {
        forceLogout();
        return;
      }
      // Geolocation permission denied / unsupported → restrict access.
      if (!navigator.geolocation || err?.code === 1 || err?.message === 'GEOLOCATION_UNSUPPORTED') {
        forceLogout();
        return;
      }
      // POSITION_UNAVAILABLE / TIMEOUT / network / server errors → inconclusive.
      console.warn('[OfficeGeofence] Check inconclusive:', err?.message || err);
      scheduleRetry();
    } finally {
      runningRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enforced, phase, forceLogout]);

  const scheduleRetry = useCallback(() => {
    clearRetryTimer();
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      runCheck();
    }, INCONCLUSIVE_RETRY_MS);
  }, [runCheck]);

  useEffect(() => {
    if (!enforced) {
      setPhase('verified');
      return undefined;
    }

    setPhase('checking');
    runCheck();
    const timer = setInterval(runCheck, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') runCheck();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', runCheck);
    // Backend rejected an API call because the geo session token is missing
    // or expired — treat as a failed office check.
    const onGeoRequired = () => forceLogout();
    window.addEventListener('office:geofence_required', onGeoRequired);

    return () => {
      clearInterval(timer);
      clearRetryTimer();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', runCheck);
      window.removeEventListener('office:geofence_required', onGeoRequired);
    };
  }, [enforced, runCheck, forceLogout]);

  if (!enforced) return children;
  if (phase === 'blocked') return <BlockedScreen message={RESTRICTED_MESSAGE} />;
  if (phase !== 'verified') return <CheckingScreen />;
  return children;
}
