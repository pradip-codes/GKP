import apiClient from './api';
import { ApplicationItem } from '../types';

export interface ApplicationQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  bank_id?: string;
  product_id?: string;
  category?: string;
  period?: string;
  commission_status?: string;
  scope?: string;
}

export const fetchApplications = async (params: ApplicationQueryParams = {}) => {
  try {
    const res = await apiClient.get('/applications', { params });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to load applications' };
  }
};

export const fetchApplicationDashboard = async (scope?: string) => {
  try {
    const res = await apiClient.get('/applications/dashboard', {
      params: { scope: scope || undefined },
    });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to load dashboard stats' };
  }
};

export const fetchApplicationDetails = async (id: string) => {
  try {
    const res = await apiClient.get(`/applications/${id}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch application details' };
  }
};

export const fetchApplicationTimeline = async (id: string) => {
  try {
    const res = await apiClient.get(`/applications/${id}/timeline`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch application timeline' };
  }
};

export const fetchApplicationDocuments = async (id: string) => {
  try {
    const res = await apiClient.get(`/applications/${id}/documents`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch application documents' };
  }
};

export const fetchApplicationOperatorHistory = async (id: string) => {
  try {
    const res = await apiClient.get(`/applications/${id}/operator-history`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch operator history' };
  }
};

export const fetchNotifications = async () => {
  try {
    const res = await apiClient.get('/notifications');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch notifications' };
  }
};

export const markNotificationRead = async (id: string) => {
  try {
    const res = await apiClient.put('/notifications/read', { id });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to mark notification as read' };
  }
};

export const submitCustomerApplication = async (payload: {
  product_id: string;
  customer_name: string;
  customer_mobile: string;
  customer_email?: string;
  pan_number?: string;
  income?: number;
  employment_type?: string;
  city?: string;
  partner_code?: string;
  tracking_token?: string;
}) => {
  try {
    const res = await apiClient.post('/public/share/submit', payload).catch(async () => {
      return await apiClient.post('/applications', payload);
    });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to submit application' };
  }
};

// ── Public card application OTP flow (website parity) ──────────────────────
export const sendCardApplicationOtp = async (mobile: string) => {
  try {
    const res = await apiClient.post('/card-applications/send-otp', { mobile });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to send OTP' };
  }
};

export const verifyCardApplicationOtp = async (mobile: string, otp: string) => {
  try {
    const res = await apiClient.post('/card-applications/verify-otp', { mobile, otp });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'OTP verification failed' };
  }
};

export const submitCardApplication = async (payload: {
  customerName: string;
  mobile: string;
  bankName: string;
  cardName: string;
  category?: string;
}) => {
  try {
    const res = await apiClient.post('/card-applications', payload);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to submit application' };
  }
};

export const uploadCustomerDocument = async (tokenOrAppId: string, formData: any) => {
  try {
    // Multipart upload. Public token flow hits the customer portal;
    // authenticated flow falls back to the application documents route.
    const res = await apiClient
      .post(`/customer-portal/${tokenOrAppId}/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .catch(async () => {
        return await apiClient.post(`/applications/${tokenOrAppId}/documents`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to upload document' };
  }
};

export const fetchBankCards = async (bankId: string) => {
  try {
    const res = await apiClient.get(`/products`, {
      params: { bank_id: bankId, category: 'credit_card', is_active: 'true', limit: 1000 },
    });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch bank cards' };
  }
};

export const fetchCardBenefits = async (productId: string) => {
  try {
    const res = await apiClient.get(`/products/${productId}`);
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch card benefits' };
  }
};

export const fetchBanks = async () => {
  try {
    const res = await apiClient.get('/banks');
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch banks' };
  }
};

export const fetchProducts = async (params?: { bank?: string; category?: string; is_active?: string; limit?: number }) => {
  try {
    const res = await apiClient.get('/products', { params: { is_active: 'true', limit: 1000, ...params } });
    return res.data;
  } catch (err: any) {
    throw err.response?.data || { success: false, message: 'Failed to fetch products' };
  }
};

export const exportApplicationsCSV = async (params: ApplicationQueryParams = {}) => {
  try {
    const res = await apiClient.get('/applications/export/csv', {
      params,
      responseType: 'text',
    });
    return res.data;
  } catch (err: any) {
    // Error responses may be JSON or text — surface message if available
    const data = err?.response?.data;
    if (typeof data === 'string') {
      try {
        const parsed = JSON.parse(data);
        throw parsed || { success: false, message: 'Failed to export applications' };
      } catch {
        throw { success: false, message: data };
      }
    }
    throw data || { success: false, message: 'Failed to export applications' };
  }
};
