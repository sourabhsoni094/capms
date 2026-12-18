import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const settingsApi = {
  get: () => data(api.get('/admin/settings')),
  update: (section, body) => data(api.put(`/admin/settings/${section}`, body)),
  uploadImage: (slot, file) => {
    const form = new FormData();
    form.append('file', file);
    return data(api.post(`/admin/settings/branding/${slot}`, form, { timeout: 120_000 }));
  },
  removeImage: (slot) => data(api.delete(`/admin/settings/branding/${slot}`)),
  testStorage: () => data(api.post('/admin/settings/storage/test')),
  letters: () => data(api.get('/admin/letter-templates')),
  updateLetter: (type, body) => data(api.put(`/admin/letter-templates/${type}`, body)),
  resetLetter: (type) => data(api.delete(`/admin/letter-templates/${type}`)),
  testEmail: (to) => data(api.post('/admin/settings/email/test', { to })),
};
