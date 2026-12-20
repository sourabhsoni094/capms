import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);
const slow = { timeout: 180_000 };

/** Every query key here starts with 'payroll'. */
export const payrollApi = {
  mine: () => data(api.get('/payroll/mine')),
  runs: () => data(api.get('/payroll/runs')),
  run: (id) => data(api.get(`/payroll/runs/${id}`)),
  create: (month) => data(api.post('/payroll/runs', { month }, slow)),
  refresh: (id) => data(api.post(`/payroll/runs/${id}/refresh`, undefined, slow)),
  remove: (id) => data(api.delete(`/payroll/runs/${id}`)),
  updateSlip: (id, body) => data(api.put(`/payroll/payslips/${id}`, body)),
  finalise: (id) => data(api.post(`/payroll/runs/${id}/finalise`)),
  reopen: (id) => data(api.post(`/payroll/runs/${id}/reopen`)),
  email: (id) => data(api.post(`/payroll/runs/${id}/email`, undefined, slow)),
};

/** Keep an answer that holds the whole month, and refresh the lists. */
export function usePayrollStore() {
  const qc = useQueryClient();
  return (res) => {
    if (res?.data?.id) qc.setQueryData(['payroll', 'run', res.data.id], res);
    qc.invalidateQueries({ predicate: ({ queryKey: [area, part] }) => area === 'payroll' && part !== 'run' });
    return res;
  };
}
