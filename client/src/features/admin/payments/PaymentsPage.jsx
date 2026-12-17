import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { formatMoney } from '@/lib/utils';
import { plansApi } from '@/features/admin/plans/api';
import { paymentsApi } from './api';
import { PaymentsTable } from './components';

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Stat({ label, value, hint }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

const EMPTY = { search: '', status: '', kind: '', planId: '', from: '', to: '' };

export default function PaymentsPage() {
  const qc = useQueryClient();
  const [f, setF] = useState(EMPTY);
  const [exporting, setExporting] = useState(false);
  const [running, setRunning] = useState(false);
  const search = useDebounced(f.search);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  // Drop empty values so the query key and URL stay clean.
  const filters = Object.fromEntries(Object.entries({ ...f, search }).filter(([, v]) => v));
  const hasFilters = Object.keys(filters).length > 0;

  // Summary is computed server-side over the whole filtered set; a 1-row request is enough.
  const { data: summaryRes } = useQuery({
    queryKey: ['admin-payments', 'summary', filters],
    queryFn: () => paymentsApi.list({ ...filters, limit: 1 }),
  });
  const { data: plans } = useQuery({ queryKey: ['admin-plans', ''], queryFn: () => plansApi.list({ limit: 100 }) });
  const s = summaryRes?.meta?.summary;

  const onExport = async () => {
    setExporting(true);
    try {
      await downloadFile('/admin/payments/export', filters, 'plan-payments.csv');
    } catch (err) {
      toast.error(errorMessage(err, 'Export failed'));
    } finally {
      setExporting(false);
    }
  };

  const onRunJobs = async () => {
    setRunning(true);
    try {
      const res = await paymentsApi.runJobs();
      const d = res.data;
      toast.success(`Billing jobs done: ${d.switched} switched, ${d.expired} expired, ${d.cancelled} cancelled, ${d.reminded} reminded`);
      qc.invalidateQueries({ queryKey: ['admin-companies'] });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Payments"
        description="Plan purchases, renewals and refunds across all firms. Amounts include GST."
        actions={
          <>
            <Can permission="payments.edit">
              <Button variant="ghost" onClick={onRunJobs} loading={running} title="Apply scheduled changes, expire lapsed plans and send reminders now">
                <RefreshCw /> Run billing jobs
              </Button>
            </Can>
            <Can permission="payments.export">
              <Button variant="outline" onClick={onExport} loading={exporting}>
                <Download /> Export CSV
              </Button>
            </Can>
          </>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {s ? (
          <>
            <Stat label="Collected" value={formatMoney(s.collected)} hint={`${s.paidCount} paid`} />
            <Stat label="Refunded" value={formatMoney(s.refunded)} />
            <Stat label="Net revenue" value={formatMoney(s.net)} hint={`incl. ${formatMoney(s.tax)} GST`} />
            <Stat label="Failed / pending" value={`${s.failedCount} / ${s.pendingCount}`} />
          </>
        ) : (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[88px]" />)
        )}
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto_auto]">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={f.search} onChange={set('search')} placeholder="Receipt, company, order or payment ID" className="pl-9" aria-label="Search payments" />
        </div>
        <Select value={f.status} onChange={set('status')} aria-label="Filter by status" className="lg:w-36">
          <option value="">All statuses</option>
          <option value="paid">Paid</option>
          <option value="created">Pending</option>
          <option value="failed">Failed</option>
          <option value="partially_refunded">Part refunded</option>
          <option value="refunded">Refunded</option>
        </Select>
        <Select value={f.kind} onChange={set('kind')} aria-label="Filter by type" className="lg:w-32">
          <option value="">All types</option>
          <option value="new">New</option>
          <option value="renewal">Renewal</option>
          <option value="upgrade">Upgrade</option>
        </Select>
        <Select value={f.planId} onChange={set('planId')} aria-label="Filter by plan" className="lg:w-36">
          <option value="">All plans</option>
          {(plans?.data || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Input type="date" value={f.from} onChange={set('from')} aria-label="From date" className="lg:w-40" />
        <Input type="date" value={f.to} onChange={set('to')} aria-label="To date" className="lg:w-40" />
      </div>

      <PaymentsTable
        filters={filters}
        emptyText={hasFilters ? 'No payments match these filters' : 'No payments yet'}
        onClearFilters={hasFilters ? () => setF(EMPTY) : undefined}
      />
    </>
  );
}
