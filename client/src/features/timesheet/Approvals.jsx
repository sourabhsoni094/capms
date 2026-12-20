import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addDays, TIMESHEET_STATUS } from '@capms/shared';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/form-controls';
import { QueryState } from '@/components/ui/query-state';
import { RejectDialog } from '@/components/ui/reject-dialog';
import { errorMessage } from '@/lib/api';
import { formatDay } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { timesheetApi, useRefreshTimesheet } from './api';
import { SHEET_VARIANT, WeekDays } from './Week';

const weekText = (s) => `${formatDay(s.start)} to ${formatDay(addDays(s.start, 6))}`;

function SheetDialog({ sheet, onClose }) {
  const refresh = useRefreshTimesheet();
  const { can } = usePermission();
  const me = useAuthStore((s) => s.user);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ['timesheet', 'week', sheet.start, sheet.user?.id], queryFn: () => timesheetApi.week(sheet.start, sheet.user?.id) });
  const run = async (action) => {
    setBusy(true);
    try {
      toast.success((await action()).message);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    refresh();
    setBusy(false);
  };
  const mayDecide = sheet.status === 'submitted' && can('timesheet.approve') && (sheet.user?.id !== me.id || me.role === 'company');
  return (
    <>
      <Dialog
        open
        size="lg"
        onClose={onClose}
        title={sheet.user?.name || 'Someone who has left'}
        description={`${weekText(sheet)}: ${sheet.hours} hours, ${sheet.billableHours} billable`}
        footer={
          mayDecide ? (
            <>
              <Button variant="outline" onClick={() => setRejecting(true)} disabled={busy}>
                Send back
              </Button>
              <Button onClick={() => run(() => timesheetApi.decide(sheet.id, { decision: 'approved' }))} loading={busy}>
                Approve
              </Button>
            </>
          ) : (
            sheet.status === 'approved' &&
            can('timesheet.delete') && (
              <Button variant="outline" onClick={() => run(() => timesheetApi.reopen(sheet.id))} loading={busy}>
                Reopen for changes
              </Button>
            )
          )
        }
      >
        <QueryState query={query} what="this week">
          {({ data }) => <WeekDays week={data} />}
        </QueryState>
      </Dialog>
      {rejecting && <RejectDialog title="Send this week back?" description={`${sheet.user?.name} can change it and send it again.`} confirmLabel="Send back" onClose={() => setRejecting(false)} onReject={(note) => run(() => timesheetApi.decide(sheet.id, { decision: 'rejected', note }))} />}
    </>
  );
}

export function Approvals() {
  const [status, setStatus] = useState('submitted');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const params = { status, page, limit: 20 };
  const query = useQuery({ queryKey: ['timesheet', 'sheets', params], queryFn: () => timesheetApi.sheets(params), placeholderData: keepPreviousData });
  const columns = [
    {
      label: 'Employee',
      render: (s) => (
        <button type="button" onClick={() => setOpen(s)} className="font-medium hover:text-primary hover:underline">
          {s.user?.name || 'Someone who has left'}
        </button>
      ),
    },
    { label: 'Week', render: weekText },
    { label: 'Hours', right: true, render: (s) => s.hours },
    { label: 'Billable', right: true, from: 'sm', render: (s) => s.billableHours },
    { label: 'Status', from: 'sm', render: (s) => <Badge variant={SHEET_VARIANT[s.status]}>{TIMESHEET_STATUS[s.status]}</Badge> },
  ];
  return (
    <div className="space-y-4">
      <SegmentedControl
        label="Status"
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
        options={['submitted', 'approved', 'rejected'].map((value) => ({ value, label: TIMESHEET_STATUS[value] }))}
      />
      <QueryState query={query} what="timesheets">
        {({ data, meta }) => (data.length ? <DataTable columns={columns} rows={data} meta={meta} onPage={setPage} noun={meta.total === 1 ? 'week' : 'weeks'} /> : <EmptyState title={status === 'submitted' ? 'Nothing is waiting' : 'No weeks here'} />)}
      </QueryState>
      {open && <SheetDialog sheet={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
