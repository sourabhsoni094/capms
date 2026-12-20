import { api } from '@/lib/api';
import { formData } from '@/lib/formData';

const data = (p) => p.then((r) => r.data);

export const clientsApi = {
  list: (params) => data(api.get('/clients', { params })),
  options: () => data(api.get('/clients/options')),
  get: (id) => data(api.get(`/clients/${id}`)),
  create: (body) => data(api.post('/clients', body)),
  update: (id, body) => data(api.put(`/clients/${id}`, body)),
  setStatus: (id, status) => data(api.patch(`/clients/${id}/status`, { status })),
  remove: (id) => data(api.delete(`/clients/${id}`)),
  importCsv: (file) => data(api.post('/clients/import', formData({ file }), { timeout: 120_000 })),
  addDocument: (id, { file, kind, name }) => data(api.post(`/clients/${id}/documents`, formData({ kind, name, file }), { timeout: 120_000 })),
  openDocument: (id, documentId) => data(api.get(`/clients/${id}/documents/${documentId}`)),
  removeDocument: (id, documentId) => data(api.delete(`/clients/${id}/documents/${documentId}`)),
};
