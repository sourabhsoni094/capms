import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const companiesApi = {
  list: (params) => data(api.get('/admin/companies', { params })),
  get: (id) => data(api.get(`/admin/companies/${id}`)),
  setStatus: (id, body) => data(api.patch(`/admin/companies/${id}/status`, body)),
  assignPlan: (id, body) => data(api.put(`/admin/companies/${id}/plan`, body)),
  updateOverrides: (id, body) => data(api.put(`/admin/companies/${id}/overrides`, body)),
  users: (id, params) => data(api.get(`/admin/companies/${id}/users`, { params })),
  loginHistory: (id, params) => data(api.get(`/admin/companies/${id}/login-history`, { params })),
  impersonate: (id) => data(api.post(`/admin/companies/${id}/impersonate`)),
};
