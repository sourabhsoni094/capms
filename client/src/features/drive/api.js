import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formData } from '@/lib/formData';

const data = (p) => p.then((r) => r.data);

/** Every query key here starts with 'drive'. */
export const driveApi = {
  list: (folder) => data(api.get('/drive', { params: { folder: folder || undefined } })),
  search: (q) => data(api.get('/drive/search', { params: { q } })),
  targets: () => data(api.get('/drive/targets')),
  trash: () => data(api.get('/drive/trash')),
  shareOptions: () => data(api.get('/drive/share-options')),
  createFolder: (body) => data(api.post('/drive/folders', body)),
  upload: (file, parentId, onProgress) =>
    data(api.post('/drive/files', formData({ parentId: parentId || '', file }), { timeout: 600_000, onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0) })),
  url: (id, download) => data(api.get(`/drive/${id}/link`, { params: download ? { download: 1 } : {} })).then((r) => r.data.url),
  rename: (id, body) => data(api.patch(`/drive/${id}`, body)),
  move: (id, body) => data(api.post(`/drive/${id}/move`, body)),
  setShares: (id, shares) => data(api.put(`/drive/${id}/shares`, { shares })),
  remove: (id) => data(api.delete(`/drive/${id}`)),
  restore: (id) => data(api.post(`/drive/${id}/restore`)),
  removeForever: (id) => data(api.delete(`/drive/${id}/forever`)),
};

export function useDriveRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['drive'] });
}
