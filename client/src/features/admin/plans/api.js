import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const plansApi = {
  list: (params) => data(api.get('/admin/plans', { params })),
  get: (id) => data(api.get(`/admin/plans/${id}`)),
  create: (body) => data(api.post('/admin/plans', body)),
  update: (id, body) => data(api.put(`/admin/plans/${id}`, body)),
  setStatus: (id, status) => data(api.patch(`/admin/plans/${id}/status`, { status })),
  remove: (id) => data(api.delete(`/admin/plans/${id}`)),
};

export const couponsApi = {
  list: (params) => data(api.get('/admin/coupons', { params })),
  create: (body) => data(api.post('/admin/coupons', body)),
  update: (id, body) => data(api.put(`/admin/coupons/${id}`, body)),
  remove: (id) => data(api.delete(`/admin/coupons/${id}`)),
};
