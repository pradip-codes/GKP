import apiClient from './api';

export type RechargeServiceId = 'prepaid' | 'postpaid' | 'dth' | 'electricity' | 'ott';
export interface RechargeBill { amount: number; customer_name: string; due_date: string; part_payment: boolean }
export interface RechargeOption { code: number; name: string }
export interface RechargePlan { amount: number; validity: string; description: string; plan_id?: string; category?: string }
export interface RechargeConfig {
  services: Record<RechargeServiceId, { available: boolean; operators: RechargeOption[] }>;
  circles: RechargeOption[];
}
export interface RechargeTxn {
  id: string; operator_name: string; customer_number: string; amount: string; status: 'SUCCESS' | 'PENDING' | 'FAILED';
  request_id: string; operator_ref: string | null; message: string | null; created_at: string;
}

export const fetchRechargeConfig = async (): Promise<RechargeConfig> => (await apiClient.get('/recharge/config')).data.data;

export const fetchRechargePlans = async (service: RechargeServiceId, params: Record<string, any>): Promise<RechargePlan[]> => {
  const found = (await apiClient.get(`/recharge/plans/${service}`, { params, timeout: 30000 })).data.data;
  return service === 'prepaid' ? found.flatMap((group: { category: string; plans: RechargePlan[] }) => group.plans.map((plan) => ({ ...plan, category: group.category }))) : found;
};

export const fetchRechargeBill = async (service: RechargeServiceId, params: Record<string, any>): Promise<RechargeBill> =>
  (await apiClient.get(`/recharge/bill/${service}`, { params, timeout: 60000 })).data.data;

export const fetchRecharges = async (): Promise<RechargeTxn[]> =>
  (await apiClient.get('/recharge/transactions', { params: { limit: 10 } })).data.data.transactions;

/** Longer than the server waits for the operator, so the app gets the real result. */
export const createRecharge = async (service: RechargeServiceId, payload: Record<string, any>): Promise<RechargeTxn> =>
  (await apiClient.post(`/recharge/${service}`, payload, { timeout: 90000 })).data.data;
