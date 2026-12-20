import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

/** Every query key here starts with 'timesheet'. */
export const timesheetApi = {
  week: (start, userId) => data(api.get(userId ? `/timesheet/users/${userId}/weeks/${start}` : `/timesheet/weeks/${start}`)),
  add: (body) => data(api.post('/timesheet/entries', body)),
  update: (id, body) => data(api.put(`/timesheet/entries/${id}`, body)),
  remove: (id) => data(api.delete(`/timesheet/entries/${id}`)),
  submit: (start) => data(api.post(`/timesheet/weeks/${start}/submit`)),
  recall: (start) => data(api.post(`/timesheet/weeks/${start}/recall`)),
  sheets: (params) => data(api.get('/timesheet/sheets', { params })),
  decide: (id, body) => data(api.post(`/timesheet/sheets/${id}/decide`, body)),
  reopen: (id) => data(api.post(`/timesheet/sheets/${id}/reopen`)),
  report: (params) => data(api.get('/timesheet/report', { params })),
};

export function useRefreshTimesheet() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['timesheet'] });
}
