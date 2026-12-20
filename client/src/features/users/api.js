import { api } from '@/lib/api';
import { formData } from '@/lib/formData';

const data = (p) => p.then((r) => r.data);

export const employeesApi = {
  list: (params) => data(api.get('/users', { params })),
  options: () => data(api.get('/users/options')),
  invite: (body) => data(api.post('/users/invite', body)),
  get: (id) => data(api.get(`/users/${id}`)),
  update: (id, body) => data(api.put(`/users/${id}`, body)),
  updatePay: (id, body) => data(api.put(`/users/${id}/pay`, body)),
  setStatus: (id, status) => data(api.patch(`/users/${id}/status`, { status })),
  resendInvite: (id) => data(api.post(`/users/${id}/resend-invite`)),
  addDocument: (id, { file, kind, name }) => data(api.post(`/users/${id}/documents`, formData({ kind, name, file }), { timeout: 120_000 })),
  openDocument: (id, documentId) => data(api.get(`/users/${id}/documents/${documentId}`)),
  removeDocument: (id, documentId) => data(api.delete(`/users/${id}/documents/${documentId}`)),
};
