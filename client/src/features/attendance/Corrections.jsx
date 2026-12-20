import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/form-controls';
import { Pager } from '@/components/ui/list-controls';
import { RejectDialog } from '@/components/ui/reject-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { formatDate, formatDay } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { attendanceApi, useRefreshAttendance } from './api';

const STATUS = { pending: ['Waiting', 'warning'], approved: ['Approved', 'success'], rejected: ['Rejected', 'destructive'] };

/** Correction requests: one's own, or with `team` everyone's for people who approve them. */
export function Corrections({ team }) {
  const me = useAuthStore((s) => s.user);
  const viewingAs = useAuthStore((s) => Boolean(s.impersonator));
  const refresh = useRefreshAttendance();
  const [status, setStatus] = useState(team ? 'pending' : '');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const params = { ...(team && { scope: 'team' }), ...(status && { status }), page, limit: 20 };
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['attendance', 'requests', params], queryFn: () => attendanceApi.requests(params), placeholderData: keepPreviousData });

  /** True when it worked. A request someone else just handled disappears with the reload. */
  const run = async (id, action) => {
    setBusyId(id);
    try {
      toast.success((await action()).message);
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return err.response?.status === 404;
    } finally {
      setBusyId(null);
      refresh();
    }
  };

  return (
    <div className="space-y-4">
      <SegmentedControl
        label="Status"
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={[...Object.entries(STATUS).map(([value, [label]]) => ({ value, label })), { value: '', label: 'All' }]}
      />
      {isLoading ? (
        <Skeleton className="h-48" />
      ) : isError ? (
        <EmptyState title="Could not load requests" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState title={status === 'pending' ? 'Nothing is waiting' : 'No requests'} description={team ? undefined : 'To ask for a correction, choose a day in My attendance.'} />
      ) : (
        <Card>
          <ul className="divide-y">
            {data.data.map((r) => {
              const [label, variant] = STATUS[r.status];
              const own = r.user?.id === me.id;
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {team && `${r.user?.name || 'Deleted employee'}, `}
                      {formatDay(r.date)}: {r.clockIn} to {r.clockOut} <Badge variant={variant}>{label}</Badge>
                    </p>
                    <p className="break-words">{r.reason}</p>
                    <p className="text-xs text-muted-foreground">
                      Asked {formatDate(r.createdAt)}
                      {r.decidedAt && ` · ${label} by ${r.decidedBy || 'someone who has left'}`}
                      {r.note && `: ${r.note}`}
                    </p>
                  </div>
                  {r.status === 'pending' && team && (!own || me.role === 'company') && (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => run(r.id, () => attendanceApi.decide(r.id, { decision: 'approved' }))} loading={busyId === r.id} aria-label={`Approve ${r.user?.name}, ${formatDay(r.date)}`}>
                        Approve
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setRejecting(r)} disabled={busyId === r.id} aria-label={`Reject ${r.user?.name}, ${formatDay(r.date)}`}>
                        Reject
                      </Button>
                    </div>
                  )}
                  {r.status === 'pending' && !team && !viewingAs && (
                    <Button size="sm" variant="ghost" onClick={() => run(r.id, () => attendanceApi.withdraw(r.id))} loading={busyId === r.id}>
                      Withdraw
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <Pager meta={data.meta} onPage={setPage} noun={data.meta.total === 1 ? 'request' : 'requests'} />
        </Card>
      )}
      {rejecting && (
        <RejectDialog
          title={`Reject ${rejecting.user?.name}'s request?`}
          description={`${formatDay(rejecting.date)}, ${rejecting.clockIn} to ${rejecting.clockOut}`}
          onClose={() => setRejecting(null)}
          onReject={async (note) => {
            if (await run(rejecting.id, () => attendanceApi.decide(rejecting.id, { decision: 'rejected', note }))) setRejecting(null);
          }}
        />
      )}
    </div>
  );
}
