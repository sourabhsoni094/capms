import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const firmApi = {
  settings: () => data(api.get('/firm/settings')),
  saveDetails: (body) => data(api.put('/firm/details', body)),
  saveSettings: (section, body) => data(api.put(`/firm/settings/${section}`, body)),
  uploadLogo: (file) => {
    const form = new FormData();
    form.append('file', file);
    return data(api.post('/firm/logo', form, { timeout: 120_000 }));
  },
  removeLogo: () => data(api.delete('/firm/logo')),
  letters: () => data(api.get('/firm/letter-templates')),
  updateLetter: (type, body) => data(api.put(`/firm/letter-templates/${type}`, body)),
  resetLetter: (type) => data(api.delete(`/firm/letter-templates/${type}`)),
};

export const listApi = (kind) => ({
  list: () => data(api.get(`/firm/lists/${kind}`)),
  create: (body) => data(api.post(`/firm/lists/${kind}`, body)),
  update: (id, body) => data(api.put(`/firm/lists/${kind}/${id}`, body)),
  remove: (id) => data(api.delete(`/firm/lists/${kind}/${id}`)),
});

export const firmRolesApi = {
  list: () => data(api.get('/firm/roles')),
  create: (body) => data(api.post('/firm/roles', body)),
  update: (id, body) => data(api.put(`/firm/roles/${id}`, body)),
  remove: (id) => data(api.delete(`/firm/roles/${id}`)),
};
