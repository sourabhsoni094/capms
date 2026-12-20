import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ATTENDANCE_STATUS, correctionSchema, formatMinutes, weekdayOf, WEEKDAYS } from '@capms/shared';
import { toast } from 'sonner';
import { showFormError } from '@/components/forms/FormCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/fields';
import { Textarea } from '@/components/ui/form-controls';
import { Skeleton } from '@/components/ui/skeleton';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { cn, formatDay } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { attendanceApi, useRefreshAttendance } from './api';
import { ClockCard } from './ClockCard';
import { CELL_TONE, describeDay, MonthNav, thisMonth } from './status';

/** What is recorded for a day, and a form to ask for other times. */
function DayDialog({ cell, canCorrect, onClose }) {
  const refresh = useRefreshAttendance();
  const form = useZodForm(correctionSchema, { defaultValues: { date: cell.date, clockIn: cell.clockIn || '', clockOut: cell.clockOut || '', reason: '' } });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      toast.success((await attendanceApi.request(values)).message);
      refresh();
      onClose();
    } catch (err) {
      showFormError(form, err);
    }
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={formatDay(cell.date)}
      description={describeDay(cell)}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {canCorrect && (
            <Button type="submit" form="correction-form" loading={form.formState.isSubmitting}>
              Ask for correction
            </Button>
          )}
        </>
      }
    >
      {cell.note && <p className="mb-4 text-sm">Note: {cell.note}</p>}
      {canCorrect ? (
        <form id="correction-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <Field form={form} name="clockIn" label="Actual clock-in" type="time" />
          <Field form={form} name="clockOut" label="Actual clock-out" type="time" />
          <Field form={form} name="reason" label="Reason" wide>
            <Textarea {...fieldProps(form, 'reason')} rows={2} maxLength={300} placeholder="Forgot to clock out" />
          </Field>
          {form.formState.errors.date && (
            <p role="alert" className="text-xs font-medium text-destructive sm:col-span-2">
              {form.formState.errors.date.message}
            </p>
          )}
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">This day can no longer be corrected here. Ask your manager.</p>
      )}
    </Dialog>
  );
}

const TOTALS = [...Object.entries(ATTENDANCE_STATUS).map(([key, s]) => [key, s.label]), ['late', 'Late']];

export function MyAttendance() {
  const [month, setMonth] = useState(thisMonth);
  const [open, setOpen] = useState(null);
  const viewingAs = useAuthStore((s) => Boolean(s.impersonator));
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['attendance', 'mine', month], queryFn: () => attendanceApi.mine(month), placeholderData: keepPreviousData });
  const { data: today } = useQuery({ queryKey: ['attendance', 'today'], queryFn: attendanceApi.today });

  if (isLoading) return <Skeleton className="h-[500px]" />;
  if (isError) return <EmptyState title="Could not load your attendance" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  const { cells, totals, today: now } = data.data;
  const age = (date) => (Date.parse(now) - Date.parse(date)) / 86_400_000;

  return (
    <div className="space-y-4">
      <ClockCard />
      <Card>
        <CardContent className="space-y-5 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <MonthNav month={month} onChange={setMonth} />
            <p className="text-sm text-muted-foreground">{formatMinutes(totals.workedMinutes)} worked</p>
          </div>
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {TOTALS.map(([key, label]) => (
              <div key={key} className="flex gap-1.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{totals[key]}</dd>
              </div>
            ))}
          </dl>
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {WEEKDAYS.map((d) => (
              <div key={d} className="pb-1 text-center text-xs font-medium text-muted-foreground">
                {d.slice(0, 3)}
              </div>
            ))}
            {cells.map((cell, i) => (
              <button
                key={cell.date}
                type="button"
                style={i === 0 ? { gridColumnStart: weekdayOf(cell.date) + 1 } : undefined}
                disabled={cell.date > now}
                onClick={() => setOpen(cell)}
                aria-label={`${formatDay(cell.date)}: ${describeDay(cell)}`}
                title={describeDay(cell)}
                className={cn(
                  'flex min-h-14 flex-col items-center gap-0.5 rounded-md border p-1 text-sm transition-colors enabled:hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground sm:min-h-20 sm:items-start sm:p-2',
                  cell.date === now && 'border-primary',
                )}
              >
                <span className="text-xs">{Number(cell.date.slice(8))}</span>
                {cell.status && <span className={cn('rounded px-1.5 text-xs font-medium', CELL_TONE[cell.status])}>{ATTENDANCE_STATUS[cell.status].short}</span>}
                {cell.clockIn && (
                  <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                    {cell.clockIn} - {cell.clockOut || '...'}
                  </span>
                )}
                {cell.late && <span className="text-[10px] font-medium text-amber-700 dark:text-amber-400">Late</span>}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {Object.values(ATTENDANCE_STATUS)
              .map((s) => `${s.short} ${s.label.toLowerCase()}`)
              .join(', ')}
            . Choose a day to see it or ask for a correction.
          </p>
        </CardContent>
      </Card>
      {open && <DayDialog cell={open} canCorrect={!viewingAs && age(open.date) <= (today?.data.correctionDays ?? 0)} onClose={() => setOpen(null)} />}
    </div>
  );
}
