import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const paymentsApi = {
  list: (params) => data(api.get('/admin/payments', { params })),
  get: (id) => data(api.get(`/admin/payments/${id}`)),
  refund: (id, body) => data(api.post(`/admin/payments/${id}/refund`, body)),
  runJobs: () => data(api.post('/admin/billing/run-jobs')),
};
