import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addDays, timeEntrySchema, TIMESHEET_STATUS, WEEKDAYS, weekdayOf, weekStartOf } from '@capms/shared';
import { ChevronLeft, ChevronRight, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { showFormError } from '@/components/forms/FormCard';
import { ClientPicker } from '@/components/pickers/ClientPicker';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Field, SelectField, SwitchField } from '@/components/ui/fields';
import { Textarea } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { QueryState } from '@/components/ui/query-state';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { tasksApi } from '@/features/tasks/api';
import { errorMessage } from '@/lib/api';
import { cn, formatDay, todayKey } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { timesheetApi, useRefreshTimesheet } from './api';

export const SHEET_VARIANT = { draft: 'secondary', submitted: 'warning', approved: 'success', rejected: 'destructive' };
const round = (n) => Math.round(n * 100) / 100;

function EntryDialog({ entry, date, today, onClose }) {
  const refresh = useRefreshTimesheet();
  const { hasModule } = usePermission();
  const [client, setClient] = useState(entry?.client || null);
  const form = useZodForm(timeEntrySchema, {
    defaultValues: entry
      ? { date: entry.date, clientId: entry.client?.id || '', taskId: entry.task?.id || '', hours: entry.hours, billable: entry.billable, notes: entry.notes }
      : { date, clientId: '', taskId: '', hours: '', billable: hasModule('clients'), notes: '' },
  });
  const params = { status: 'open', limit: 100, ...(client && { clientId: client.id }) };
  const { data } = useQuery({ queryKey: ['tasks', 'list', params], queryFn: () => tasksApi.list(params), enabled: hasModule('tasks') });
  const tasks = data?.data || [];
  const options = [['', 'No task'], ...(entry?.task && !tasks.some((t) => t.id === entry.task.id) ? [[entry.task.id, entry.task.title]] : []), ...tasks.map((t) => [t.id, client || !t.client ? t.title : `${t.title} (${t.client.name})`])];

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      toast.success((entry ? await timesheetApi.update(entry.id, values) : await timesheetApi.add(values)).message);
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
      title={entry ? 'Change hours' : 'Log hours'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="entry-form" loading={form.formState.isSubmitting}>
            Save
          </Button>
        </>
      }
    >
      <form id="entry-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field form={form} name="date" label="Day" type="date" max={today} />
        <Field form={form} name="hours" label="Hours" type="number" min={0.25} max={24} step={0.25} hint="In quarters, such as 1.25" autoFocus />
        {hasModule('clients') && (
          <FormField id="clientId" label="Client" error={form.formState.errors.clientId?.message}>
            <ClientPicker
              id="clientId"
              value={client}
              placeholder="None: internal work"
              invalid={form.formState.errors.clientId}
              onChange={(c) => {
                setClient(c);
                form.setValue('clientId', c?.id || '', { shouldValidate: true });
                form.setValue('taskId', '');
                if (!c) form.setValue('billable', false);
              }}
            />
          </FormField>
        )}
        {hasModule('tasks') && <SelectField form={form} name="taskId" label="Task" options={options} />}
        <Field form={form} name="notes" label="What you did" wide>
          <Textarea {...fieldProps(form, 'notes')} rows={2} maxLength={500} />
        </Field>
        {hasModule('clients') && <SwitchField form={form} name="billable" label="Bill these hours to the client" />}
      </form>
    </Dialog>
  );
}

export function EntryRow({ entry, children }) {
  return (
    <li className="flex items-start gap-3 text-sm">
      <span className="w-14 shrink-0 font-medium tabular-nums">{entry.hours} h</span>
      <span className="min-w-0 flex-1">
        <span className="break-words">{[entry.client?.name || 'Internal', entry.task?.title].filter(Boolean).join(': ')}</span>
        {entry.notes && <span className="block break-words text-xs text-muted-foreground">{entry.notes}</span>}
      </span>
      {entry.billable && <Badge variant="outline">{entry.billed ? 'Billed' : 'Billable'}</Badge>}
      {children}
    </li>
  );
}

/** The seven days of a week with their entries. `actions(entry)` and `onAdd(day)` only while it can change. */
export function WeekDays({ week, onAdd, actions }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.start, i));
  return (
    <Card>
      <ol className="divide-y">
        {days.map((d) => {
          const entries = week.entries.filter((e) => e.date === d);
          return (
            <li key={d} className={cn('gap-4 p-4 sm:flex', d === week.today && 'bg-primary/5')}>
              <div className="mb-2 flex items-center justify-between gap-2 sm:mb-0 sm:w-44 sm:flex-col sm:items-start sm:justify-start">
                <p className="text-sm font-medium">
                  {WEEKDAYS[weekdayOf(d)]} <span className="block text-xs font-normal text-muted-foreground">{formatDay(d)}</span>
                </p>
                {entries.length > 0 && <p className="text-xs text-muted-foreground">{round(entries.reduce((n, e) => n + e.hours, 0))} hours</p>}
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                {entries.length > 0 && (
                  <ul className="space-y-2">
                    {entries.map((e) => (
                      <EntryRow key={e.id} entry={e}>
                        {actions?.(e)}
                      </EntryRow>
                    ))}
                  </ul>
                )}
                {onAdd && d <= week.today && (
                  <Button variant="ghost" size="sm" onClick={() => onAdd(d)} aria-label={`Log hours for ${formatDay(d)}`}>
                    <Plus /> Log hours
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

export function Week() {
  const refresh = useRefreshTimesheet();
  const confirm = useConfirm();
  const { can } = usePermission();
  const viewingAs = useAuthStore((s) => Boolean(s.impersonator));
  const [search, setSearch] = useSearchParams();
  const asked = search.get('week');
  const start = /^\d{4}-\d{2}-\d{2}$/.test(asked || '') ? weekStartOf(asked) : weekStartOf(todayKey());
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ['timesheet', 'week', start], queryFn: () => timesheetApi.week(start), placeholderData: keepPreviousData });

  const go = (by) => setSearch({ week: addDays(start, by) });
  const run = async (action) => {
    setBusy(true);
    try {
      toast.success((await action()).message);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    refresh();
    setBusy(false);
  };
  return (
    <QueryState query={query} what="your week" className="h-96">
      {({ data: week }) => {
        const open = ['draft', 'rejected'].includes(week.status) && !viewingAs;
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" onClick={() => go(-7)} aria-label="Previous week">
                  <ChevronLeft />
                </Button>
                <span className="min-w-52 text-center text-sm font-medium" aria-live="polite">
                  {formatDay(week.start)} to {formatDay(addDays(week.start, 6))}
                </span>
                <Button variant="outline" size="icon" onClick={() => go(7)} disabled={addDays(start, 7) > week.today} aria-label="Next week">
                  <ChevronRight />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span>
                  <strong>{week.hours}</strong> hours, {week.billableHours} billable
                </span>
                <Badge variant={SHEET_VARIANT[week.status]}>{TIMESHEET_STATUS[week.status]}</Badge>
                {open && can('timesheet.create') && (
                  <Button onClick={() => run(() => timesheetApi.submit(start))} loading={busy} disabled={!week.entries.length}>
                    <Send /> Send for approval
                  </Button>
                )}
                {week.status === 'submitted' && !viewingAs && (
                  <Button variant="outline" onClick={() => run(() => timesheetApi.recall(start))} loading={busy}>
                    Take back
                  </Button>
                )}
              </div>
            </div>
            {week.status === 'rejected' && (
              <Alert variant="warning" title={`Sent back${week.decidedBy ? ` by ${week.decidedBy}` : ''}`}>
                {week.note}
              </Alert>
            )}
            <WeekDays
              week={week}
              onAdd={open && can('timesheet.create') ? (date) => setEditing({ date }) : undefined}
              actions={
                open && can('timesheet.edit')
                  ? (e) => (
                      <span className="flex">
                        <Button variant="ghost" size="icon" className="size-7" onClick={() => setEditing({ entry: e })} aria-label={`Change ${e.hours} hours on ${formatDay(e.date)}`}>
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          aria-label={`Delete ${e.hours} hours on ${formatDay(e.date)}`}
                          onClick={() => confirm({ title: 'Delete these hours?', confirmLabel: 'Delete', destructive: true, onConfirm: () => run(() => timesheetApi.remove(e.id)) })}
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      </span>
                    )
                  : undefined
              }
            />
            {editing && <EntryDialog {...editing} today={week.today} onClose={() => setEditing(null)} />}
            {confirm.dialog}
          </div>
        );
      }}
    </QueryState>
  );
}
