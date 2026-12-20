import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HALF_DAYS, leavePreviewSchema, leaveRequestSchema } from '@capms/shared';
import { CalendarPlus } from 'lucide-react';
import { toast } from 'sonner';
import { showFormError } from '@/components/forms/FormCard';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, SelectField } from '@/components/ui/fields';
import { Textarea } from '@/components/ui/form-controls';
import { Skeleton } from '@/components/ui/skeleton';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { errorMessage } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { leaveApi } from './api';
import { Requests } from './Requests';

const plural = (n) => `${n} day${n === 1 ? '' : 's'}`;

function ApplyDialog({ balances, onClose }) {
  const qc = useQueryClient();
  const form = useZodForm(leaveRequestSchema, { defaultValues: { leaveTypeId: balances[0]?.type.id || '', from: '', to: '', halfDay: '', reason: '' } });
  const { leaveTypeId, from, to, halfDay } = form.watch();
  const oneDay = Boolean(from) && from === to;
  const asked = leavePreviewSchema.safeParse({ leaveTypeId, from, to, halfDay: oneDay ? halfDay : '' });
  const preview = useQuery({ queryKey: ['leave', 'preview', asked.data], queryFn: () => leaveApi.preview(asked.data), enabled: asked.success, retry: false });
  const result = asked.success && preview.data?.data;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      toast.success((await leaveApi.apply({ ...values, halfDay: oneDay ? values.halfDay : '' })).message);
      qc.invalidateQueries({ queryKey: ['leave'] });
      onClose();
    } catch (err) {
      showFormError(form, err);
    }
  });
  // Most leave is a single day, so the last day follows the first until it is chosen.
  form.register('from', { onChange: (e) => (!to || to < e.target.value) && form.setValue('to', e.target.value) });

  return (
    <Dialog
      open
      onClose={onClose}
      title="Apply for leave"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="leave-form" loading={form.formState.isSubmitting}>
            Send request
          </Button>
        </>
      }
    >
      <form id="leave-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <SelectField form={form} name="leaveTypeId" label="Leave type" options={balances.map((b) => [b.type.id, `${b.type.name}${b.type.paid ? ` (${plural(Math.max(0, b.available))} left)` : ''}`])} />
        <div className="hidden sm:block" />
        <Field form={form} name="from" label="First day" type="date" />
        <Field form={form} name="to" label="Last day" type="date" min={from} />
        {oneDay && <SelectField form={form} name="halfDay" label="How much of the day" options={[['', 'Full day'], ...Object.entries(HALF_DAYS)]} />}
        <Field form={form} name="reason" label="Reason" wide>
          <Textarea {...fieldProps(form, 'reason')} rows={2} maxLength={500} />
        </Field>
        <div className="sm:col-span-2" aria-live="polite">
          {result && (
            <Alert variant={result.days === 0 || (result.available !== null && result.days > result.available) ? 'warning' : 'info'}>
              {result.days === 0 ? 'These are all days off already.' : `This takes ${plural(result.days)}, without days off and holidays.`}
              {result.available !== null && ` You have ${plural(Math.max(0, result.available))} left.`}
            </Alert>
          )}
          {asked.success && preview.isError && <Alert variant="warning">{errorMessage(preview.error)}</Alert>}
        </div>
      </form>
    </Dialog>
  );
}

export function BalanceCards({ balances }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {balances.map((b) => (
        <Card key={b.type.id}>
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-muted-foreground">{b.type.name}</p>
            {b.type.paid ? (
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {b.available} <span className="text-sm font-normal text-muted-foreground">left of {b.opening + b.quota + b.adjustment}</span>
              </p>
            ) : (
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {b.used} <span className="text-sm font-normal text-muted-foreground">taken</span>
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              {[b.type.paid && `${b.used} taken`, b.pending > 0 && `${b.pending} waiting`, b.opening > 0 && `${b.opening} from last year`, b.encashed > 0 && `${b.encashed} cashed in`].filter(Boolean).join(' · ') || 'No limit'}
            </p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function MyLeave() {
  const [applying, setApplying] = useState(false);
  const viewingAs = useAuthStore((s) => Boolean(s.impersonator));
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['leave', 'mine'], queryFn: leaveApi.mine });
  if (isLoading) return <Skeleton className="h-96" />;
  if (isError) return <EmptyState title="Could not load your leave" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  const { balances, label } = data.data;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Leave year {label}</h2>
        <Button onClick={() => setApplying(true)} disabled={viewingAs || !balances.length}>
          <CalendarPlus /> Apply for leave
        </Button>
      </div>
      <BalanceCards balances={balances} />
      <h2 className="text-lg font-semibold">My requests</h2>
      <Requests />
      {applying && <ApplyDialog balances={balances} onClose={() => setApplying(false)} />}
    </div>
  );
}
