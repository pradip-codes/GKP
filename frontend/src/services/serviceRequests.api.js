import api from './api';

const data = (request) => request.then((res) => res.data.data);

export const serviceRequests = {
  getCatalog: () => data(api.get('/service-requests/catalog')),
  list: (category, page = 1) => data(api.get('/service-requests', { params: { category, page, limit: 10 } })),
  create: (payload) => data(api.post('/service-requests', payload)),
  pay: (id, amount) => data(api.post(`/service-requests/${id}/pay`, { amount })),
  cancel: (id) => data(api.post(`/service-requests/${id}/cancel`)),
  listAll: (params) => data(api.get('/service-requests/admin', { params })),
  getSummary: () => data(api.get('/service-requests/admin/summary')),
  act: (id, action, payload) => data(api.post(`/service-requests/admin/${id}/${action}`, payload)),
};

export const inr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const messageOf = (err, fallback) => err?.response?.data?.message || fallback;

/** What each status means to the customer, and its colour from the panel theme. */
export const statusOf = (status, C) => ({
  REQUESTED: { label: 'Waiting for price', color: C.gold },
  QUOTED: { label: 'Price ready', color: C.blue },
  PAID: { label: 'Paid, in progress', color: C.gold },
  COMPLETED: { label: 'Completed', color: C.green },
  CANCELLED: { label: 'Cancelled', color: C.textLight },
  REFUNDED: { label: 'Refunded', color: C.red },
}[status] || { label: status, color: C.textMid });
