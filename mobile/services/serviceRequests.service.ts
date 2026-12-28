import apiClient from './api';

export type RequestStatus = 'REQUESTED' | 'QUOTED' | 'PAID' | 'COMPLETED' | 'CANCELLED' | 'REFUNDED';
export interface ServiceField {
  key: string; label: string; type: 'text' | 'digits' | 'choice' | 'date' | 'people'; required: boolean;
  options?: string[]; pattern?: string; max?: number; hint?: string; upper?: boolean; after?: string;
}
export interface AssistedServiceDef { id: string; label: string; category: 'recharge' | 'travel'; payFirst: boolean; max?: number; fields: ServiceField[] }
export interface ServiceCatalog { genders: string[]; services: Record<string, AssistedServiceDef> }
export interface ServiceRequest {
  id: string; request_no: string; service: string; service_label: string; category: string; status: RequestStatus; amount: number | null;
  summary: string; fields: { label: string; value: string }[]; staff_note: string | null; reference: string | null; created_at: string;
  owner_name?: string; owner_code?: string; owner_mobile?: string;
}
export interface RequestPage { requests: ServiceRequest[]; total: number; counts?: Partial<Record<RequestStatus, number>> }

export const inr = (value: number | string) => `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const REQUEST_STATUS: Record<RequestStatus, { label: string; color: string }> = {
  REQUESTED: { label: 'Waiting for price', color: '#D97706' },
  QUOTED: { label: 'Price ready', color: '#2563EB' },
  PAID: { label: 'Paid, in progress', color: '#D97706' },
  COMPLETED: { label: 'Completed', color: '#059669' },
  CANCELLED: { label: 'Cancelled', color: '#64748B' },
  REFUNDED: { label: 'Refunded', color: '#DC2626' },
};

export const fetchServiceCatalog = async (): Promise<ServiceCatalog> => (await apiClient.get('/service-requests/catalog')).data.data;
export const fetchMyRequests = async (category: string, page = 1): Promise<RequestPage> =>
  (await apiClient.get('/service-requests', { params: { category, page, limit: 10 } })).data.data;
export const createServiceRequest = async (payload: Record<string, any>): Promise<ServiceRequest> =>
  (await apiClient.post('/service-requests', payload, { timeout: 60000 })).data.data;
export const payServiceRequest = async (id: string, amount: number): Promise<ServiceRequest> =>
  (await apiClient.post(`/service-requests/${id}/pay`, { amount }, { timeout: 60000 })).data.data;
export const cancelServiceRequest = async (id: string): Promise<ServiceRequest> => (await apiClient.post(`/service-requests/${id}/cancel`)).data.data;
