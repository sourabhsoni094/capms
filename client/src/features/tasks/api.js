import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formData } from '@/lib/formData';

const data = (p) => p.then((r) => r.data);

/** Every query key here starts with 'tasks', so one call reloads whatever is on screen. */
export const tasksApi = {
  list: (params) => data(api.get('/tasks', { params })),
  board: (params) => data(api.get('/tasks/board', { params })),
  calendar: (params) => data(api.get('/tasks/calendar', { params })),
  options: () => data(api.get('/tasks/options')),
  get: (id) => data(api.get(`/tasks/${id}`)),
  create: (body) => data(api.post('/tasks', body)),
  update: (id, body) => data(api.put(`/tasks/${id}`, body)),
  remove: (id) => data(api.delete(`/tasks/${id}`)),
  move: (id, body) => data(api.post(`/tasks/${id}/move`, body)),
  reschedule: (id, body) => data(api.patch(`/tasks/${id}/dates`, body)),
  check: (id, stepId, done) => data(api.patch(`/tasks/${id}/steps/${stepId}`, { done })),
  comment: (id, text) => data(api.post(`/tasks/${id}/comments`, { text })),
  addFile: (id, file) => data(api.post(`/tasks/${id}/files`, formData({ file }), { timeout: 120_000 })),
  openFile: (id, fileId) => data(api.get(`/tasks/${id}/files/${fileId}`)),
  removeFile: (id, fileId) => data(api.delete(`/tasks/${id}/files/${fileId}`)),
  compliance: (body) => data(api.post('/tasks/compliance', body)),
};

export const useTaskOptions = () => useQuery({ queryKey: ['task-options'], queryFn: tasksApi.options, staleTime: 60_000 });

export function useRefreshTasks() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['tasks'] });
}
