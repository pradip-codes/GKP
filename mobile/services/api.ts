import axios from 'axios';
import { getSecureItem, setSecureItem, removeSecureItem } from './storage.service';
import { isSubAdminUser } from '../utils/subAdminUtils';

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'https://api.gharkapaisa.in/api/v1';

// ── SUB_ADMIN download/export guard (client-side UX block) ──────────────────
// Matches frontend/src/services/api.js. Backend enforces authoritatively via
// 403 SUB_ADMIN_EXPORT_RESTRICTED; this fails fast before hitting the network.
const SUB_ADMIN_EXPORT_PATH_RE = /export|download|\.pdf|excel|csv|appointment-letter|\/media\/|\/attachments?\//i;
const SUB_ADMIN_EXPORT_ALLOWED_RE = /\/reports\/(export-partners|partners-export)\/?(\?|$)/i;

let currentApiUser: any = null;
export const setApiUser = (user: any) => {
  currentApiUser = user || null;
};

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'X-Client-Platform': 'mobile-app'
  },
});

// Attach bearer token dynamically on outgoing requests
apiClient.interceptors.request.use(
  async (config) => {
    const activeUser = currentApiUser ?? (await getSecureItem<any>('auth_user').catch(() => null));
    if (
      SUB_ADMIN_EXPORT_PATH_RE.test(config.url || '') &&
      !SUB_ADMIN_EXPORT_ALLOWED_RE.test(config.url || '') &&
      isSubAdminUser(activeUser)
    ) {
      return Promise.reject({
        response: {
          status: 403,
          data: {
            success: false,
            code: 'SUB_ADMIN_EXPORT_RESTRICTED',
            message: 'Download and export actions are restricted for Sub Admin',
          },
        },
        message: 'Download and export actions are restricted for Sub Admin',
      });
    }
    const token = await getSecureItem('auth_token');
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

const endSession = async () => {
  await removeSecureItem('auth_token');
  await removeSecureItem('refresh_token');
  await removeSecureItem('auth_user');
  setAuthToken(null);
  if (typeof onUnauthorizedCallback === 'function') {
    onUnauthorizedCallback();
  }
};

const renewSession = async (): Promise<string | null> => {
  const refreshToken = await getSecureItem<string>('refresh_token');
  if (!refreshToken) {
    // Nothing to renew with: send the user to login instead of failing every request
    if (await getSecureItem('auth_token')) await endSession();
    return null;
  }
  try {
    const res = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken }, { timeout: 15000 });
    // Signed out, or in as someone else, while this was running: do not bring the old session back
    if ((await getSecureItem('refresh_token')) !== refreshToken) return null;
    if (!res.data?.token) return null;
    if (res.data.refreshToken) await setSecureItem('refresh_token', res.data.refreshToken);
    await setSecureItem('auth_token', res.data.token);
    return res.data.token;
  } catch (err: any) {
    // Sign out only when the server rejects the session, not when the network is down
    const status = err.response?.status;
    if ((status === 401 || status === 403) && (await getSecureItem('refresh_token')) === refreshToken) {
      await endSession();
    }
    return null;
  }
};

let renewal: Promise<string | null> | null = null;

/**
 * Get a new access token. Each refresh token works once, so everyone who needs a renewal at the
 * same time shares one request. Always use this instead of calling /auth/refresh directly.
 */
export const refreshAccessToken = (): Promise<string | null> => {
  if (!renewal) {
    renewal = renewSession().finally(() => {
      renewal = null;
    });
  }
  return renewal;
};

// Response Interceptor: Handles Working Hours Over and Token Refresh
apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const responseData = error.response?.data;

    // 1. Centralized Working Hours Enforcement
    if (responseData?.code === 'WORKING_HOURS_OVER' || responseData?.message?.includes('Working hours')) {
      if (typeof onWorkingHoursCallback === 'function') {
        onWorkingHoursCallback({
          isRestricted: true,
          message: responseData.message || 'Working hours are over. Your working hours are 09:30 AM to 08:00 PM.',
          details: responseData
        });
      }
    }

    // 1b. Day-Lock: employee panel locked until attendance check-in + commitments
    if (responseData?.code === 'DAY_LOCKED') {
      if (typeof onDayLockedCallback === 'function') {
        onDayLockedCallback({
          state: responseData.state,
          message: responseData.message || 'Please mark attendance check-in to proceed.'
        });
      }
    }

    // 2. Token Refresh on 401 Unauthorized (skip login/logout/refresh requests)
    if (error.response?.status === 401 && !originalRequest?._retry) {
      const requestUrl = String(originalRequest?.url || '');
      if (
        requestUrl.includes('/auth/login') ||
        requestUrl.includes('/auth/logout') ||
        requestUrl.includes('/auth/refresh') ||
        requestUrl.includes('auth/refresh')
      ) {
        return Promise.reject(error);
      }
      originalRequest._retry = true;
      // Another request may have renewed the token while this one was on its way
      const sentToken = String(originalRequest.headers?.['Authorization'] || '').replace('Bearer ', '');
      const storedToken = await getSecureItem<string>('auth_token');
      const newToken = storedToken && sentToken && storedToken !== sentToken ? storedToken : await refreshAccessToken();
      if (newToken) {
        originalRequest.headers['Authorization'] = `Bearer ${newToken}`;
        return apiClient(originalRequest);
      }
    }

    return Promise.reject(error);
  }
);

export interface WorkingHoursPayload {
  isRestricted: boolean;
  message: string;
  details?: any;
}

type WorkingHoursListener = (payload: WorkingHoursPayload) => void;

let onWorkingHoursCallback: WorkingHoursListener | null = null;
let onDayLockedCallback: ((payload: { state?: string; message: string }) => void) | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export const registerWorkingHoursListener = (callback: WorkingHoursListener) => {
  onWorkingHoursCallback = callback;
};

export const registerDayLockedListener = (callback: (payload: { state?: string; message: string }) => void) => {
  onDayLockedCallback = callback;
};

export const registerUnauthorizedListener = (callback: () => void) => {
  onUnauthorizedCallback = callback;
};

export const setAuthToken = (token: string | null) => {
  if (token) {
    apiClient.defaults.headers.common['Authorization'] = `Bearer ${token}`;
  } else {
    delete apiClient.defaults.headers.common['Authorization'];
  }
};

export default apiClient;
