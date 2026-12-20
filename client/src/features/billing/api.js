import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

/** Every query key here starts with 'invoices'. */
export const invoicesApi = {
  list: (params) => data(api.get('/invoices', { params })),
  summary: () => data(api.get('/invoices/summary')),
  defaults: () => data(api.get('/invoices/defaults')),
  suggest: (params) => data(api.get('/invoices/suggest', { params })),
  payments: (params) => data(api.get('/invoices/payments', { params })),
  ageing: () => data(api.get('/invoices/ageing')),
  get: (id) => data(api.get(`/invoices/${id}`)),
  create: (body) => data(api.post('/invoices', body)),
  feeDrafts: (body) => data(api.post('/invoices/fees', body, { timeout: 120_000 })),
  update: (id, body) => data(api.put(`/invoices/${id}`, body)),
  remove: (id) => data(api.delete(`/invoices/${id}`)),
  issue: (id, body) => data(api.post(`/invoices/${id}/issue`, body, { timeout: 60_000 })),
  email: (id, body) => data(api.post(`/invoices/${id}/email`, body, { timeout: 60_000 })),
  cancel: (id, reason) => data(api.post(`/invoices/${id}/cancel`, { reason })),
  addPayment: (id, body) => data(api.post(`/invoices/${id}/payments`, body)),
  cancelPayment: (id, paymentId) => data(api.post(`/invoices/${id}/payments/${paymentId}/cancel`)),
  addCreditNote: (id, body) => data(api.post(`/invoices/${id}/credit-notes`, body)),
};

/** Keep an answer that holds the whole invoice, and refresh every list it shows up in. */
export function useInvoiceStore() {
  const qc = useQueryClient();
  return (res) => {
    // Not the single invoices: the answer is the newest copy of the only one that changed.
    qc.invalidateQueries({ predicate: ({ queryKey: [area, part] }) => area === 'invoices' && part !== 'one' });
    if (res?.data?.id) qc.setQueryData(['invoices', 'one', res.data.id], res);
    return res;
  };
}
