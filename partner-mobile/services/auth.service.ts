import apiClient from './api';
import {
  UserProfile,
  ProfileUpdateRequest,
  PasswordChangeRequest,
  SecurityDeviceSession,
  SecurityDashboardMetrics,
} from '../types';
import { setSecureItem, clearAuthStorage } from './storage.service';
import { LOGIN_PORTAL, WRONG_APP_MESSAGE, isRoleForThisApp } from '../utils/appAccess';

/** "+91 98765 43210" and "919876543210" → "9876543210". The server saves login OTPs under the 10-digit number. */
export const normalizeLoginId = (value: string): string => {
  const text = value.trim();
  if (!/^[+\d\s()-]+$/.test(text)) return text;
  const digits = text.replace(/\D/g, '');
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
};

export const sendOtp = async (identity: string, role?: string) => {
  try {
    const res = await apiClient.post('/auth/send-otp', { identity: normalizeLoginId(identity), role: role || undefined, portal: LOGIN_PORTAL });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to send OTP' };
  }
};

export const loginWithOtp = async (identity: string, otp: string, role?: string, rememberMe = true) => {
  try {
    const res = await apiClient.post('/auth/login', {
      identity: normalizeLoginId(identity),
      otp,
      role: role || undefined,
      portal: LOGIN_PORTAL,
      rememberMe,
    });
    if (res.data?.user && !isRoleForThisApp(res.data.user.role)) return { success: false, message: WRONG_APP_MESSAGE };

    if (res.data?.success && res.data?.token) {
      await setSecureItem('auth_token', res.data.token);
      if (res.data.refreshToken) {
        await setSecureItem('refresh_token', res.data.refreshToken);
      }
      if (res.data.user) {
        await setSecureItem('auth_user', res.data.user);
      }
    }
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Login failed' };
  }
};

export const loginWithPassword = async (identity: string, password: string, role?: string, rememberMe = true) => {
  try {
    const res = await apiClient.post('/auth/login-password', {
      identity: normalizeLoginId(identity),
      password,
      role: role || undefined,
      portal: LOGIN_PORTAL,
      rememberMe,
    });
    if (res.data?.user && !isRoleForThisApp(res.data.user.role)) return { success: false, message: WRONG_APP_MESSAGE };

    if (res.data?.success && res.data?.token) {
      await setSecureItem('auth_token', res.data.token);
      if (res.data.refreshToken) {
        await setSecureItem('refresh_token', res.data.refreshToken);
      }
      if (res.data.user) {
        await setSecureItem('auth_user', res.data.user);
      }
    }
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Invalid credentials or password' };
  }
};

export const sendRegistrationOtp = async (email: string) => {
  try {
    const res = await apiClient.post('/auth/send-registration-otp', { email });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to send OTP' };
  }
};

export const verifyRegistrationOtp = async (email: string, otp: string) => {
  try {
    const res = await apiClient.post('/auth/verify-registration-otp', { email, otp });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to verify OTP' };
  }
};

// The public mobile OTP endpoints; the server creates, texts and checks the code
export const sendMobileOtp = async (mobile: string) => {
  try {
    const res = await apiClient.post('/card-applications/send-otp', { mobile });
    if (res.data?.sms_delivered === false) throw new Error('The SMS could not be delivered. Please try again.');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: err.message || 'Failed to send OTP' };
  }
};

export const verifyMobileOtp = async (mobile: string, otp: string) => {
  try {
    const res = await apiClient.post('/card-applications/verify-otp', { mobile, otp });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to verify OTP' };
  }
};

export const registerUser = async (formData: any) => {
  try {
    const res = await apiClient.post('/auth/register', formData);
    if (res.data?.success && res.data?.token) {
      await setSecureItem('auth_token', res.data.token);
      if (res.data.refreshToken) {
        await setSecureItem('refresh_token', res.data.refreshToken);
      }
      if (res.data.user) {
        await setSecureItem('auth_user', res.data.user);
      }
    }
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Registration failed' };
  }
};

export const forgotPassword = async (email: string) => {
  try {
    const res = await apiClient.post('/auth/forgot-password', { email });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to send password reset link' };
  }
};

export const resetPassword = async (token: string, password: string) => {
  try {
    const res = await apiClient.post('/auth/reset-password', { token, password });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to reset password' };
  }
};

export const lookupUser = async (identity: string, role?: string) => {
  try {
    const res = await apiClient.post('/auth/lookup', { identity, role });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'User lookup failed' };
  }
};

export const fetchCurrentUser = async (): Promise<{ success: boolean; user?: UserProfile }> => {
  try {
    const res = await apiClient.get('/auth/me');
    if (res.data?.user) {
      await setSecureItem('auth_user', res.data.user);
    }
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch profile' };
  }
};

export const updateProfile = async (reqPayload: ProfileUpdateRequest): Promise<{ success: boolean; data?: UserProfile; message?: string }> => {
  try {
    const res = await apiClient.put('/auth/profile', reqPayload);
    if (res.data?.data) {
      await setSecureItem('auth_user', res.data.data);
    }
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to update profile' };
  }
};

export const changePassword = async (reqPayload: PasswordChangeRequest): Promise<{ success: boolean; message?: string }> => {
  try {
    const res = await apiClient.post('/auth/change-password', reqPayload);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to change password' };
  }
};

export const requestEmailChange = async (newEmail: string): Promise<{ success: boolean; message?: string }> => {
  try {
    const res = await apiClient.post('/auth/change-email/request', { newEmail });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to request email change' };
  }
};

export const verifyEmailChange = async (oldOtp: string, newOtp: string): Promise<{ success: boolean; message?: string; email?: string }> => {
  try {
    const res = await apiClient.post('/auth/change-email', { oldOtp, newOtp });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to verify email change' };
  }
};

export const requestMobileChange = async (newMobile: string): Promise<{ success: boolean; message?: string }> => {
  try {
    const res = await apiClient.post('/auth/change-mobile/request', { newMobile });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to request mobile change' };
  }
};

export const verifyMobileChange = async (oldOtp: string, newOtp: string): Promise<{ success: boolean; message?: string; mobile?: string }> => {
  try {
    const res = await apiClient.post('/auth/change-mobile', { oldOtp, newOtp });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to verify mobile change' };
  }
};

export const fetchActiveDevices = async (): Promise<SecurityDeviceSession[]> => {
  try {
    const res = await apiClient.get('/auth/devices');
    if (res.data?.success && Array.isArray(res.data.data)) {
      return res.data.data;
    }
    return [];
  } catch (err: any) {
    console.error('Failed to fetch active devices:', err);
    throw err.response?.data || { success: false, message: 'Failed to fetch active devices' };
  }
};

export const revokeDeviceSession = async (deviceId: string): Promise<{ success: boolean; message?: string }> => {
  try {
    const res = await apiClient.delete(`/auth/device/${deviceId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to revoke device session' };
  }
};

export const logoutAllDevices = async (): Promise<{ success: boolean; message?: string }> => {
  try {
    const res = await apiClient.post('/auth/logout-all');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to logout from all devices' };
  }
};

export const fetchSecurityDashboard = async (): Promise<SecurityDashboardMetrics | null> => {
  try {
    const res = await apiClient.get('/auth/security-dashboard');
    if (res.data?.success && res.data?.data) {
      return res.data.data;
    }
    return null;
  } catch (err: any) {
    console.error('Failed to fetch security dashboard:', err);
    throw err.response?.data || { success: false, message: 'Failed to fetch security dashboard' };
  }
};

export const logoutSession = async () => {
  try {
    await apiClient.post('/auth/logout').catch(() => {});
  } finally {
    await clearAuthStorage();
  }
  return { success: true };
};
