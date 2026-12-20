import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { TIME_REPORTS } from '@capms/shared';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl, Switch } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { todayKey } from '@/lib/utils';
import { timesheetApi } from './api';

const percent = (n) => (n === null ? '-' : `${n}%`);

export function Reports() {
  const [by, setBy] = useState('employee');
  const [from, setFrom] = useState(() => `${todayKey().slice(0, 8)}01`);
  const [to, setTo] = useState(todayKey);
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const params = { by, from, to, ...(approved && { approved }) };
  const query = useQuery({ queryKey: ['timesheet', 'report', params], queryFn: () => timesheetApi.report(params), enabled: Boolean(from && to && from <= to), placeholderData: keepPreviousData, retry: false });
  const onExport = async () => {
    setBusy(true);
    await downloadFile('/timesheet/report/export', params, 'hours.xlsx').catch((err) => toast.error(errorMessage(err)));
    setBusy(false);
  };
  const columns = [
    { label: by === 'task' ? 'Task' : by === 'client' ? 'Client' : 'Employee', render: (r) => <span className="font-medium">{r.name}</span> },
    ...(by === 'task' ? [{ label: 'Client', from: 'md', render: (r) => r.client || '-' }] : []),
    { label: 'Hours', right: true, render: (r) => r.hours },
    { label: 'Billable', right: true, render: (r) => r.billableHours },
    ...(by === 'employee' ? [{ label: 'Available', right: true, from: 'sm', render: (r) => r.capacityHours }, { label: 'Utilisation', right: true, render: (r) => percent(r.utilisation) }] : []),
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl label="Group" value={by} onChange={setBy} options={Object.entries(TIME_REPORTS).map(([value, label]) => ({ value, label }))} />
        <div className="w-40">
          <Input type="date" aria-label="From" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="w-40">
          <Input type="date" aria-label="To" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Switch id="approved-only" checked={approved} onChange={setApproved} label="Approved only" />
        <Can permission="timesheet.export">
          <Button variant="outline" onClick={onExport} loading={busy} className="ml-auto">
            <Download /> Export
          </Button>
        </Can>
      </div>
      <QueryState query={query} what="the report">
        {({ data }) => {
          const { rows, total } = data;
          const footer = ['Total', ...(data.by === 'task' ? [''] : []), total.hours, total.billableHours, ...(data.by === 'employee' ? [total.capacityHours, percent(total.utilisation)] : [])];
          return rows.length && data.by === by ? <DataTable columns={columns} rows={rows} footer={footer} /> : <EmptyState title="No hours in this period" />;
        }}
      </QueryState>
      {by === 'employee' && <p className="text-xs text-muted-foreground">Available hours are working days up to today, without holidays and approved leave. Utilisation is billable hours out of those.</p>}
    </div>
  );
}
