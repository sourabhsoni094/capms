import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { ExportButton } from '@/components/ui/export-button';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { SubscriptionBadge } from '@/features/admin/companies/badges';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';

const COLUMNS = [
  {
    label: 'Firm',
    render: (r) => (
      <>
        <Link to={`/admin/companies/${r.id}`} className="font-medium hover:text-primary hover:underline">
          {r.name}
        </Link>
        <p className="text-xs text-muted-foreground">{r.plan || 'No plan'}</p>
      </>
    ),
  },
  { label: 'Subscription', from: 'lg', render: (r) => <SubscriptionBadge status={r.subscriptionStatus} /> },
  { label: 'Users', right: true, render: (r) => r.users },
  { label: 'Clients', right: true, from: 'sm', render: (r) => r.clients },
  { label: 'Open tasks', right: true, from: 'md', render: (r) => r.openTasks },
  { label: 'Finished', right: true, from: 'md', render: (r) => r.tasksDone },
  { label: 'Hours', right: true, from: 'lg', render: (r) => r.hours },
  { label: 'Storage', right: true, from: 'lg', render: (r) => `${r.storageGb} GB` },
  { label: 'Last sign-in', render: (r) => (r.lastLoginAt ? formatDate(r.lastLoginAt) : 'Never') },
];

export default function ReportsPage() {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['admin', 'usage-report', page], queryFn: () => api.get('/admin/reports/usage', { params: { page } }).then((r) => r.data), placeholderData: keepPreviousData });
  return (
    <>
      <PageHeader title="Firm usage" description="How much each firm uses the app. Finished tasks and hours are for the last 30 days." actions={<ExportButton path="/admin/reports/usage/export" name="firm-usage.csv" />} />
      <QueryState query={query} what="the report">
        {({ data, meta }) => (data.length ? <DataTable columns={COLUMNS} rows={data} meta={meta} onPage={setPage} noun={meta.total === 1 ? 'firm' : 'firms'} /> : <EmptyState title="No firms yet" />)}
      </QueryState>
    </>
  );
}
