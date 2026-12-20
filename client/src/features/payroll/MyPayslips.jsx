import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { formatMoney } from '@/lib/utils';
import { payrollApi } from './api';
import { Breakdown } from './parts';

export const downloadSlip = (id) => downloadFile(`/payroll/payslips/${id}/pdf`, undefined, 'payslip.pdf').catch((err) => toast.error(errorMessage(err)));

export function MyPayslips() {
  const [open, setOpen] = useState(null);
  const query = useQuery({ queryKey: ['payroll', 'mine'], queryFn: payrollApi.mine });
  const columns = [
    {
      label: 'Month',
      render: (s) => (
        <button type="button" onClick={() => setOpen(s)} className="font-medium hover:text-primary hover:underline">
          {s.monthText}
        </button>
      ),
    },
    { label: 'Days paid', from: 'sm', render: (s) => `${s.days.paid} of ${s.days.base}` },
    { label: 'Earnings', right: true, from: 'md', render: (s) => formatMoney(s.earned + s.extra) },
    { label: 'Deductions', right: true, from: 'md', render: (s) => formatMoney(s.deducted) },
    { label: 'Net pay', right: true, render: (s) => formatMoney(s.net) },
    {
      label: 'Download',
      srOnly: true,
      right: true,
      render: (s) => (
        <Button variant="ghost" size="icon" onClick={() => downloadSlip(s.id)} aria-label={`Download payslip for ${s.monthText}`}>
          <Download />
        </Button>
      ),
    },
  ];
  return (
    <>
      <QueryState query={query} what="your payslips">
        {({ data }) => (data.length ? <DataTable columns={columns} rows={data} /> : <EmptyState icon={Wallet} title="No payslips yet" description="They show up here once a month's payroll is final." />)}
      </QueryState>
      {open && (
        <Dialog
          open
          size="lg"
          onClose={() => setOpen(null)}
          title={`Payslip for ${open.monthText}`}
          description={`${open.days.paid} of ${open.days.base} days paid`}
          footer={
            <Button onClick={() => downloadSlip(open.id)}>
              <Download /> Download PDF
            </Button>
          }
        >
          <Breakdown slip={open} />
        </Dialog>
      )}
    </>
  );
}
