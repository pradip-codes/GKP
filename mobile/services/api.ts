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
      try {
        const refreshToken = await getSecureItem('refresh_token');
        if (refreshToken) {
          const refreshRes = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken });
          if (refreshRes.data?.token) {
            const newToken = refreshRes.data.token;
            await setSecureItem('auth_token', newToken);
            // Backend rotates refresh tokens — persist the new one or the next refresh fails
            if (refreshRes.data?.refreshToken) {
              await setSecureItem('refresh_token', refreshRes.data.refreshToken);
            }
            originalRequest.headers['Authorization'] = `Bearer ${newToken}`;
            return apiClient(originalRequest);
          }
        }
      } catch (refreshErr) {
        // Refresh token failed -> Clear session and notify app to log out
        await removeSecureItem('auth_token');
        await removeSecureItem('refresh_token');
        await removeSecureItem('auth_user');
        setAuthToken(null);
        if (typeof onUnauthorizedCallback === 'function') {
          onUnauthorizedCallback();
        }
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
