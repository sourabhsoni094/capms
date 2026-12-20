import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { humanise } from '@capms/shared';
import { ChevronLeft, ChevronRight, ScrollText } from 'lucide-react';
import { usePermission } from '@/components/auth/usePermission';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';

/** A saved value as people read it: dates, yes/no, lists. */
function inWords(value) {
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return '(empty)';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map(inWords).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  if (/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value)) return formatDateTime(value);
  return String(value);
}

const detailValue = (key, value) => (key === 'reason' && /^[a-z_]+$/i.test(value) ? humanise(value) : inWords(value));

function Heading({ children }) {
  return <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{children}</h3>;
}

function Row({ label, children }) {
  return (
    <div className="grid gap-x-4 py-1.5 sm:grid-cols-[150px_1fr]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function EntryDialog({ entry, onClose }) {
  const { can } = usePermission();
  return (
    <Dialog open={Boolean(entry)} onClose={onClose} size="lg" title={entry ? [entry.label, entry.target].filter(Boolean).join(': ') : ''} description={entry ? formatDateTime(entry.at) : undefined}>
      {entry && (
        <div className="space-y-6 text-sm">
          <dl className="divide-y">
            <Row label="Who">
              {entry.actor.name}
              {entry.actor.email && entry.actor.email !== entry.actor.name && <span className="text-muted-foreground"> · {entry.actor.email}</span>}
            </Row>
            {entry.viewedAs && <Row label="Viewing as">{entry.viewedAs.name}</Row>}
            {entry.company && (
              <Row label="Firm">
                {can('companies.view') ? (
                  <Link to={`/admin/companies/${entry.company.id}`} className="text-primary hover:underline">
                    {entry.company.name}
                  </Link>
                ) : (
                  entry.company.name
                )}
              </Row>
            )}
            {Object.entries(entry.details).map(([key, value]) => (
              <Row key={key} label={humanise(key)}>
                {detailValue(key, value)}
              </Row>
            ))}
          </dl>
          {entry.changes.length > 0 && (
            <section>
              <Heading>What changed</Heading>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left">
                  <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Field</th>
                      <th className="px-3 py-2 font-medium">Before</th>
                      <th className="px-3 py-2 font-medium">After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y align-top">
                    {entry.changes.map((c) => (
                      <tr key={c.field}>
                        <td className="px-3 py-2 font-medium">{humanise(c.field)}</td>
                        <td className="max-w-60 break-words px-3 py-2 text-muted-foreground">{inWords(c.from)}</td>
                        <td className="max-w-60 break-words px-3 py-2">{inWords(c.to)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {(entry.ip || entry.userAgent) && (
            <section>
              <Heading>Where from</Heading>
              <dl className="divide-y">
                {entry.ip && <Row label="IP address">{entry.ip}</Row>}
                {entry.userAgent && <Row label="Device">{entry.userAgent}</Row>}
              </dl>
            </section>
          )}
        </div>
      )}
    </Dialog>
  );
}

/**
 * Paged audit log with a detail dialog. `filters` go straight to the API.
 * `hideCompany` is for a company's own page, where that column says nothing.
 * `onTotal(n)` reports how many entries match.
 */
export function AuditTable({ filters, hideCompany = false, emptyText = 'Nothing recorded yet', onClearFilters, onTotal }) {
  const [page, setPage] = useState(1);
  const [entry, setEntry] = useState(null);
  const key = JSON.stringify(filters);
  useEffect(() => setPage(1), [key]);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin-audit', filters, page],
    queryFn: () => api.get('/admin/audit-logs', { params: { ...filters, page, limit: 25 } }).then((r) => r.data),
    placeholderData: keepPreviousData,
    refetchOnMount: 'always', // new entries appear whenever the page is opened
  });
  const total = data?.meta.total;
  useEffect(() => onTotal?.(total), [total, onTotal]);

  if (isLoading) return <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14" />)}</div>;
  if (isError) return <EmptyState title="Could not load the audit log" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  if (!data.data.length) {
    return <EmptyState icon={ScrollText} title={emptyText} action={onClearFilters && <Button variant="outline" onClick={onClearFilters}>Clear filters</Button>} />;
  }
  const { meta } = data;

  return (
    <>
      <Card className={isFetching ? 'opacity-80 transition-opacity' : undefined}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="hidden px-4 py-3 font-medium sm:table-cell">Who</th>
                {!hideCompany && <th className="hidden px-4 py-3 font-medium md:table-cell">Firm</th>}
                <th className="hidden px-4 py-3 font-medium sm:table-cell">When</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.data.map((l) => (
                <tr key={l.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3">
                    {l.alert ? <Badge variant="destructive">{l.label}</Badge> : <span className="font-medium">{l.label}</span>}
                    {l.target && <p className="mt-0.5 text-xs text-muted-foreground">{l.target}</p>}
                    <p className="mt-0.5 text-xs text-muted-foreground sm:hidden">
                      {l.actor.name} · {formatDateTime(l.at)}
                    </p>
                  </td>
                  <td className="hidden px-4 py-3 sm:table-cell">
                    {l.actor.name}
                    {l.viewedAs && <p className="text-xs text-muted-foreground">viewing as {l.viewedAs.name}</p>}
                  </td>
                  {!hideCompany && <td className="hidden px-4 py-3 md:table-cell">{l.company?.name || '-'}</td>}
                  <td className="hidden whitespace-nowrap px-4 py-3 text-muted-foreground sm:table-cell">{formatDateTime(l.at)}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="outline" onClick={() => setEntry(l)}>
                      Details
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
          <span className="text-muted-foreground">
            {meta.totalPages > 1 ? `Page ${meta.page} of ${meta.totalPages} · ` : ''}
            {meta.total.toLocaleString('en-IN')} {meta.total === 1 ? 'entry' : 'entries'}
          </span>
          {meta.totalPages > 1 && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((x) => x - 1)} aria-label="Previous page">
                <ChevronLeft />
              </Button>
              <Button size="sm" variant="outline" disabled={page >= meta.totalPages} onClick={() => setPage((x) => x + 1)} aria-label="Next page">
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      </Card>
      <EntryDialog entry={entry} onClose={() => setEntry(null)} />
    </>
  );
}
