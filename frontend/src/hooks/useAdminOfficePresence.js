import { useEffect, useRef } from 'react';
import api from '../services/api';

/**
 * Admin panel office-presence guard.
 *
 * For ADMIN / KYC_OPERATOR users, checks the browser location right away and then every minute.
 * The server (POST /admin-presence/check) decides with the office geofence:
 *   - desktop: within 100 m of the office
 *   - mobile:  the same building geofence as attendance
 * If the user is outside the office (or blocks location), the server revokes all sessions and
 * this hook logs the user out and sends them to the admin login page with the reason.
 *
 * A single failed location read (timeout / unavailable) is tolerated; the 2nd in a row logs out.
 * Network / server errors never log out (they are not a location verdict).
 */
const ENFORCED_ROLES = ['ADMIN', 'KYC_OPERATOR'];
const CHECK_INTERVAL_MS = 60 * 1000;

const readPosition = () =>
  new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ error: 'GEOLOCATION_UNSUPPORTED' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy
      }),
      (err) => resolve({ error: err && err.code === 1 ? 'PERMISSION_DENIED' : (err && err.code === 3 ? 'TIMEOUT' : 'POSITION_UNAVAILABLE') }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  });

export default function useAdminOfficePresence(user, onForcedLogout) {
  const runningRef = useRef(false);
  const softFailuresRef = useRef(0);
  const logoutRef = useRef(onForcedLogout);
  logoutRef.current = onForcedLogout;

  const role = String(user?.role || '').toUpperCase();
  const enforced = !!user?.id && ENFORCED_ROLES.includes(role);

  useEffect(() => {
    if (!enforced) return undefined;
    let cancelled = false;

    const forceLogout = (message) => {
      if (cancelled) return;
      cancelled = true;
      try {
        sessionStorage.setItem('adminPresenceLogoutReason', message || 'You were logged out because you are not inside the office.');
      } catch (e) { /* storage unavailable */ }
      logoutRef.current?.();
    };

    const check = async () => {
      if (runningRef.current || cancelled) return;
      runningRef.current = true;
      try {
        let pos = await readPosition();
        if (cancelled) return;

        // Tolerate one transient read failure (timeout / unavailable); permission denial is final.
        if (pos.error && pos.error !== 'PERMISSION_DENIED' && pos.error !== 'GEOLOCATION_UNSUPPORTED') {
          softFailuresRef.current += 1;
          if (softFailuresRef.current < 2) return;
        } else if (!pos.error) {
          softFailuresRef.current = 0;
        }

        const body = pos.error ? { error: pos.error } : pos;
        let data;
        try {
          const res = await api.post('/admin-presence/check', body);
          data = res.data;
        } catch (netErr) {
          // 401 means the session is already gone; anything else (network/5xx) is not a verdict.
          if (netErr?.response?.status === 401) forceLogout('Your session ended. Please log in again from the office.');
          return;
        }
        if (data && data.enforced && data.allowed === false) {
          forceLogout(data.message);
        }
      } finally {
        runningRef.current = false;
      }
    };

    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enforced, user?.id]);
}
