import api from './api';

const data = (request) => request.then((res) => res.data.data);

export const rechargeService = {
  getConfig: () => data(api.get('/recharge/config')),
  getPlans: (service, params) => data(api.get(`/recharge/plans/${service}`, { params })),
  getBill: (service, params) => data(api.get(`/recharge/bill/${service}`, { params })),
  getTransactions: (page = 1) => data(api.get('/recharge/transactions', { params: { page, limit: 10 } })),
  create: (service, payload) => data(api.post(`/recharge/${service}`, payload)),
};
