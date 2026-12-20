import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

/** Every query key here starts with 'letters'. */
export const lettersApi = {
  mine: () => data(api.get('/letters/mine')),
  list: (params) => data(api.get('/letters', { params })),
  people: () => data(api.get('/letters/people')),
  draft: (params) => data(api.get('/letters/draft', { params })),
  get: (id) => data(api.get(`/letters/${id}`)),
  create: (body) => data(api.post('/letters', body)),
  update: (id, body) => data(api.put(`/letters/${id}`, body)),
  send: (id, body) => data(api.post(`/letters/${id}/send`, body)),
  remove: (id) => data(api.delete(`/letters/${id}`)),
};

/** Keep an answer that holds one letter, and refresh the lists. */
export function useLetterStore() {
  const qc = useQueryClient();
  return (res) => {
    if (res?.data?.id) qc.setQueryData(['letters', 'one', res.data.id], res);
    qc.invalidateQueries({ predicate: ({ queryKey: [area, part] }) => area === 'letters' && part !== 'one' });
    return res;
  };
}
