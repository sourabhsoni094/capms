import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { HALF_DAYS, LEAVE_STATUS } from '@capms/shared';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/form-controls';
import { Pager } from '@/components/ui/list-controls';
import { RejectDialog } from '@/components/ui/reject-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { formatDate, formatDay } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { leaveApi } from './api';

const VARIANT = { pending: 'warning', approved: 'success', rejected: 'destructive', cancelled: 'secondary' };
export const leaveSpan = (r) => `${formatDay(r.from)}${r.from === r.to ? '' : ` to ${formatDay(r.to)}`}${r.halfDay ? `, ${HALF_DAYS[r.halfDay].toLowerCase()}` : ''}`;

/** Leave requests: one's own, or with `team` everyone's for people who manage leave. */
export function Requests({ team }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { can } = usePermission();
  const me = useAuthStore((s) => s.user);
  const viewingAs = useAuthStore((s) => Boolean(s.impersonator));
  const [status, setStatus] = useState(team ? 'pending' : '');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const params = { ...(team && { scope: 'team' }), ...(status && { status }), page, limit: 20 };
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['leave', 'requests', params], queryFn: () => leaveApi.requests(params), placeholderData: keepPreviousData });

  /** True when it worked, or when someone else has already handled the request. */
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
      qc.invalidateQueries({ queryKey: ['leave'] });
      qc.invalidateQueries({ queryKey: ['attendance'] });
    }
  };
  const onCancel = (r) =>
    confirm({
      title: r.status === 'pending' ? 'Withdraw this request?' : 'Cancel this leave?',
      description: `${leaveSpan(r)}. The days go back to ${team ? `${r.user?.name}'s` : 'your'} balance.`,
      confirmLabel: r.status === 'pending' ? 'Withdraw' : 'Cancel leave',
      destructive: true,
      onConfirm: () => run(r.id, () => leaveApi.cancel(r.id)),
    });

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <SegmentedControl
          label="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[...Object.entries(LEAVE_STATUS).map(([value, label]) => ({ value, label })), { value: '', label: 'All' }]}
        />
      </div>
      {isLoading ? (
        <Skeleton className="h-48" />
      ) : isError ? (
        <EmptyState title="Could not load requests" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState title={status === 'pending' ? 'Nothing is waiting' : 'No requests'} />
      ) : (
        <Card>
          <ul className="divide-y">
            {data.data.map((r) => {
              const own = r.user?.id === me.id;
              const firmLogin = me.role === 'company';
              const approvedByMe = r.approvals.some((a) => a.by?.id === me.id);
              const decidable = team && r.status === 'pending' && can('leave.approve') && (!own || firmLogin);
              const cancellable = team ? r.status === 'approved' && can('leave.delete') && !own : !viewingAs && ['pending', 'approved'].includes(r.status);
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {team && `${r.user?.name || 'Deleted employee'}, `}
                      {leaveSpan(r)} <Badge variant={VARIANT[r.status]}>{LEAVE_STATUS[r.status]}</Badge>
                    </p>
                    <p>
                      {r.type.name}, {r.days} day{r.days === 1 ? '' : 's'}
                    </p>
                    <p className="break-words text-muted-foreground">{r.reason}</p>
                    <p className="text-xs text-muted-foreground">
                      Asked {formatDate(r.createdAt)}
                      {r.status === 'pending' && r.approvals.length > 0 && ` · Approved by ${r.approvals.map((a) => a.by?.name).join(', ')}, waiting for a second approval`}
                      {r.decidedAt && ` · ${LEAVE_STATUS[r.status]} by ${r.decidedBy || 'someone who has left'}`}
                      {r.note && `: ${r.note}`}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {decidable && !approvedByMe && (
                      <Button size="sm" onClick={() => run(r.id, () => leaveApi.decide(r.id, { decision: 'approved' }))} loading={busyId === r.id} aria-label={`Approve ${r.user?.name}, ${leaveSpan(r)}`}>
                        Approve
                      </Button>
                    )}
                    {decidable && (
                      <Button size="sm" variant="outline" onClick={() => setRejecting(r)} disabled={busyId === r.id} aria-label={`Reject ${r.user?.name}, ${leaveSpan(r)}`}>
                        Reject
                      </Button>
                    )}
                    {cancellable && (
                      <Button size="sm" variant="ghost" onClick={() => onCancel(r)} disabled={busyId === r.id} aria-label={`${r.status === 'pending' ? 'Withdraw' : 'Cancel'} ${leaveSpan(r)}`}>
                        {r.status === 'pending' ? 'Withdraw' : 'Cancel leave'}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <Pager meta={data.meta} onPage={setPage} noun={data.meta.total === 1 ? 'request' : 'requests'} />
        </Card>
      )}
      {rejecting && (
        <RejectDialog
          title={`Reject ${rejecting.user?.name}'s leave?`}
          description={leaveSpan(rejecting)}
          onClose={() => setRejecting(null)}
          onReject={async (note) => {
            if (await run(rejecting.id, () => leaveApi.decide(rejecting.id, { decision: 'rejected', note }))) setRejecting(null);
          }}
        />
      )}
      {confirm.dialog}
    </div>
  );
}
