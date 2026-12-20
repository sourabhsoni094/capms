import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMinutes } from '@capms/shared';
import { LogIn, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { cn, formatDay } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { attendanceApi, currentPosition, useRefreshAttendance } from './api';
import { StatusBadge } from './status';

/** Minutes since `from`, moving on while the page is open. */
function useElapsed(from, running) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, [running, from]);
  return Math.max(0, Math.floor((now - new Date(from)) / 60_000));
}

export function ClockCard({ className }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const refresh = useRefreshAttendance();
  const viewingAs = useAuthStore((s) => Boolean(s.impersonator));
  const [busy, setBusy] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['attendance', 'today'], queryFn: attendanceApi.today });
  const record = data?.data.record;
  const elapsed = useElapsed(record?.clockInAt, Boolean(record?.open));

  if (isLoading) return <Skeleton className={cn('h-28', className)} />;
  if (isError) {
    return (
      <Card className={className}>
        <CardContent className="flex items-center justify-between gap-3 pt-6 text-sm">
          Could not load your attendance.
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }
  const { date, tracked, shift, dayOff, needsLocation } = data.data;
  if (!tracked) return null;

  async function clock(direction) {
    setBusy(true);
    try {
      const res = await attendanceApi.clock(direction, needsLocation ? await currentPosition() : {});
      qc.setQueryData(['attendance', 'today'], res);
      refresh();
      toast.success(res.message);
    } catch (err) {
      toast.error(err.response ? errorMessage(err) : err.message);
      if (err.response?.status === 409) refresh(); // already done in another tab
    } finally {
      setBusy(false);
    }
  }
  const onOut = () =>
    confirm({ title: 'Clock out for today?', description: `You have worked ${formatMinutes(elapsed)}. You cannot clock in again today.`, confirmLabel: 'Clock out', onConfirm: () => clock('out') });

  let title = 'You have not clocked in yet';
  if (record?.open) title = `Clocked in at ${record.clockIn}`;
  else if (record?.clockIn) title = `${record.clockIn} to ${record.clockOut || '-'}`;
  else if (record) title = 'Recorded by your firm';

  return (
    <Card className={className}>
      <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">
            {formatDay(date)} · {dayOff || `${shift.name} shift, ${shift.start} to ${shift.end}`}
          </p>
          <p className="text-lg font-semibold">{title}</p>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {record?.open && <span>{formatMinutes(elapsed)} so far</span>}
            {record && !record.open && (
              <>
                <StatusBadge status={record.status} /> {record.workedMinutes > 0 && formatMinutes(record.workedMinutes)}
              </>
            )}
            {record?.late && <Badge variant="warning">Late by {formatMinutes(record.lateMinutes)}</Badge>}
          </div>
        </div>
        {!record && (
          <Button size="lg" onClick={() => clock('in')} loading={busy} disabled={viewingAs}>
            <LogIn /> Clock in
          </Button>
        )}
        {record?.open && (
          <Button size="lg" variant="outline" onClick={onOut} loading={busy} disabled={viewingAs}>
            <LogOut /> Clock out
          </Button>
        )}
      </CardContent>
      {confirm.dialog}
    </Card>
  );
}
