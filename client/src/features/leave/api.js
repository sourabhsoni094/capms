import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

/** Every query key here starts with 'leave', so one call reloads whatever is on screen. */
export const leaveApi = {
  mine: () => data(api.get('/leave/mine')),
  preview: (body) => data(api.post('/leave/preview', body)),
  requests: (params) => data(api.get('/leave/requests', { params })),
  apply: (body) => data(api.post('/leave/requests', body)),
  cancel: (id) => data(api.delete(`/leave/requests/${id}`)),
  decide: (id, body) => data(api.post(`/leave/requests/${id}/decide`, body)),
  balances: (params) => data(api.get('/leave/balances', { params })),
  updateBalance: (userId, body) => data(api.put(`/leave/balances/${userId}`, body)),
  calendar: (from, to) => data(api.get('/leave/calendar', { params: { from, to } })),
};
