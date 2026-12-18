import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const staffApi = {
  list: (params) => data(api.get('/admin/staff', { params })),
  invite: (body) => data(api.post('/admin/staff', body)),
  update: (id, body) => data(api.put(`/admin/staff/${id}`, body)),
  setStatus: (id, status) => data(api.patch(`/admin/staff/${id}/status`, { status })),
  resendInvite: (id) => data(api.post(`/admin/staff/${id}/resend-invite`)),
};

export const rolesApi = {
  list: () => data(api.get('/admin/roles')),
  create: (body) => data(api.post('/admin/roles', body)),
  update: (id, body) => data(api.put(`/admin/roles/${id}`, body)),
  remove: (id) => data(api.delete(`/admin/roles/${id}`)),
};

export const directoryApi = { list: (params) => data(api.get('/admin/directory', { params })) };
