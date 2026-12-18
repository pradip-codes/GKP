/**
 * externalAttendance.service.js
 *
 * API adapter for the public, link-only attendance page.
 *
 * - Uses its own axios instance (no portal auth headers, no 401 refresh
 *   loop) so the page works on any device, logged in or not.
 * - createExternalAttendanceAdapter() returns an object with the SAME method
 *   names / response shapes as services/attendance.service.js, so the existing
 *   AttendanceVerificationModal (GPS -> liveness -> face -> geofence) can be
 *   reused unchanged via its `service` prop.
 */
import axios from 'axios';
import { getApiV1Url } from '../config/api';

const http = axios.create({
  baseURL: `${getApiV1Url()}/public/attendance`,
  timeout: 60000,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: false,
});

// ─── Search with a small LRU cache ─────────────────────────────────────────
const SEARCH_CACHE_LIMIT = 50;
const searchCache = new Map(); // normalizedQuery -> results

const cacheGet = (key) => {
  if (!searchCache.has(key)) return undefined;
  const value = searchCache.get(key);
  searchCache.delete(key); // refresh recency
  searchCache.set(key, value);
  return value;
};

const cacheSet = (key, value) => {
  searchCache.set(key, value);
  if (searchCache.size > SEARCH_CACHE_LIMIT) {
    searchCache.delete(searchCache.keys().next().value);
  }
};

export const normalizeQuery = (value) =>
  String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const SEARCH_RESULT_LIMIT = 8;

/** Same token-prefix rule the server uses, for local narrowing. */
const matchesName = (name, qTokens) => {
  const tokens = normalizeQuery(name).split(' ');
  const used = new Array(tokens.length).fill(false);
  return qTokens.every((qt) => {
    const i = tokens.findIndex((t, idx) => !used[idx] && t.startsWith(qt));
    if (i === -1) return false;
    used[i] = true;
    return true;
  });
};

/**
 * Search employees by name / code.
 *
 * Optimisation: if a shorter prefix of this query already returned FEWER
 * than the result limit, that list is complete — so this query's answer is a
 * subset of it and can be filtered locally with zero network calls.
 */
export async function searchEmployees(rawQuery, { signal } = {}) {
  const q = normalizeQuery(rawQuery);
  if (q.length < 2) return [];

  const cached = cacheGet(q);
  if (cached) return cached;

  if (!/\d/.test(q)) {
    for (let len = q.length - 1; len >= 2; len--) {
      const prefix = q.slice(0, len).trim();
      const base = cacheGet(prefix);
      if (base && base.length < SEARCH_RESULT_LIMIT) {
        const qTokens = q.split(' ');
        const narrowed = base.filter((emp) => matchesName(emp.name, qTokens));
        cacheSet(q, narrowed);
        return narrowed;
      }
    }
  }

  const { data } = await http.get('/search', { params: { q }, signal });
  const results = Array.isArray(data?.data) ? data.data : [];
  cacheSet(q, results);
  return results;
}

/**
 * Pick an employee: creates the verification session and returns a
 * short-lived token. Throws an axios error with reason ALREADY_CHECKED_IN
 * (HTTP 409) when today's attendance is already marked.
 */
export async function startSession(employeeId) {
  const { data } = await http.post('/session', { employee_id: employeeId });
  return data?.data;
}

/**
 * Adapter consumed by AttendanceVerificationModal.
 *
 * @param {object} initialSession  Result of startSession() made when the
 *   employee confirmed their name. Re-used for the first verification attempt
 *   while still fresh; retries create a new session.
 */
export function createExternalAttendanceAdapter({ employeeId, initialSession = null }) {
  let pending = initialSession;
  let current = null; // { sessionId, token }

  const headers = () => (current?.token ? { 'X-Attendance-Token': current.token } : {});

  return {
    async createVerificationSession() {
      const FRESH_MS = 3 * 60 * 1000; // session lifetime is 5 min server-side
      const isFresh = Boolean(pending?.__createdAt) && Date.now() - pending.__createdAt < FRESH_MS;
      const session = isFresh ? pending : await startSession(employeeId);
      pending = null;
      current = { sessionId: session.sessionId, token: session.token };
      return { success: true, data: { sessionId: session.sessionId, expiresAt: session.expiresAt } };
    },

    async initiateLivenessSession(sessionId) {
      const { data } = await http.post('/liveness/session', { session_id: sessionId }, { headers: headers() });
      return data;
    },

    async getLivenessCredentials(sessionId) {
      const { data } = await http.post('/liveness/credentials', { session_id: sessionId }, { headers: headers() });
      return data;
    },

    async validateLivenessResult(sessionId, providerSessionId, locationData = {}) {
      const { data } = await http.post(
        '/liveness/result',
        {
          session_id: sessionId,
          provider_session_id: providerSessionId,
          latitude: locationData.latitude ?? locationData.lat,
          longitude: locationData.longitude ?? locationData.lng,
          accuracy: locationData.accuracy,
          timestamp: locationData.timestamp,
          speed: locationData.speed,
        },
        { headers: headers() }
      );
      return data;
    },

    async checkIn(sessionId) {
      const { data } = await http.post('/check-in', { session_id: sessionId }, { headers: headers() });
      return data;
    },

    // The external page only supports check-in.
    async checkOut() {
      const err = new Error('Check-out is not available on this page. Please use the employee portal.');
      err.reason = 'NOT_SUPPORTED';
      throw err;
    },
  };
}

export default { searchEmployees, startSession, createExternalAttendanceAdapter };
