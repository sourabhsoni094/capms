import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { MODULE_LABELS } from '@capms/shared';
import { Check, FileDown, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/form-controls';
import { Pager } from '@/components/ui/list-controls';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { UsageBar } from '@/components/ui/usage-bar';
import { SubscriptionBadge } from '@/features/admin/companies/badges';
import { PaymentStatusBadge } from '@/features/admin/payments/components';
import { errorMessage, refreshSession } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { planApi } from './api';
import { CheckoutDialog, DetailsDialog } from './CheckoutDialog';

const limit = (n, one, many = `${one}s`) => (n ? `Up to ${n.toLocaleString('en-IN')} ${n === 1 ? one : many}` : `Unlimited ${many}`);

function CurrentPlan({ state, readOnly, onRenew, run, confirm }) {
  const { subscription: sub, plan, usage, accessLevel } = state;
  const live = ['active', 'trial'].includes(sub.status);
  const ended = new Date(sub.endAt) < new Date();
  const onCancel = () =>
    confirm({
      title: 'Cancel your plan?',
      description: `You keep ${plan.name} until ${formatDate(sub.endAt)}. After that your firm can only open this page. Your data is kept.`,
      confirmLabel: 'Cancel plan',
      destructive: true,
      onConfirm: () => run(planApi.cancel),
    });
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            {plan.name} <SubscriptionBadge status={sub.status} accessLevel={accessLevel} />
          </CardTitle>
          <CardDescription className="mt-1">
            {sub.status === 'trial' ? 'Free trial' : `${formatMoney(sub.billingCycle === 'yearly' ? plan.priceYearly : plan.priceMonthly, plan.currency)} per ${sub.billingCycle === 'yearly' ? 'year' : 'month'} plus GST`}
            {` · ${ended ? 'ended' : sub.cancelAtPeriodEnd || sub.status === 'trial' ? 'ends' : 'paid until'} ${formatDate(sub.endAt)}`}
          </CardDescription>
        </div>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            {live && (sub.cancelAtPeriodEnd ? <Button variant="outline" onClick={() => run(planApi.resume)}>Keep my plan</Button> : <Button variant="ghost" onClick={onCancel}>Cancel plan</Button>)}
            {sub.status !== 'trial' && <Button onClick={onRenew}>Renew</Button>}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-5">
        {live && ended && accessLevel === 'full' && (
          <Alert variant="warning" title="Your plan has ended">
            Everything keeps working until {formatDate(sub.graceEndsAt)}. Renew before then.
          </Alert>
        )}
        {sub.cancelAtPeriodEnd && live && <Alert variant="warning">Your plan is cancelled and ends on {formatDate(sub.endAt)}.</Alert>}
        {sub.scheduledChange && (
          <Alert>
            Changes to {sub.scheduledChange.planName} ({sub.scheduledChange.billingCycle}) on {formatDate(sub.endAt)}.{' '}
            {!readOnly && (
              <button type="button" onClick={() => run(planApi.unschedule)} className="font-medium text-primary hover:underline">
                Keep {plan.name} instead
              </button>
            )}
          </Alert>
        )}
        <div className="grid gap-6 sm:grid-cols-2">
          <UsageBar label="Users" used={usage.users} limit={usage.limits.maxEmployees} note="Everyone who can sign in, including you." />
          <UsageBar label="Storage" used={usage.storageGb} limit={usage.limits.storageGb} unit=" GB" note={usage.storageBytes > 0 && usage.storageGb === 0 ? 'Less than 0.01 GB used.' : undefined} />
        </div>
      </CardContent>
    </Card>
  );
}

function PlanCard({ plan, cycle, state, readOnly, onChoose, onTrial }) {
  const { subscription: sub, canStartTrial } = state;
  const price = cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly;
  const saving = Math.round(100 - (plan.priceYearly / (plan.priceMonthly * 12)) * 100);
  const live = sub && ['active', 'trial'].includes(sub.status);
  const current = live && sub.status === 'active' && state.plan?.id === plan.id && sub.billingCycle === cycle;
  return (
    <Card className={cn('flex flex-col', plan.isPopular && 'border-primary')}>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2 text-base">
          {plan.name}
          {current ? <Badge variant="success">Current plan</Badge> : plan.isPopular && <Badge>Popular</Badge>}
        </CardTitle>
        <CardDescription>{plan.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-5">
        <p>
          <span className="text-3xl font-semibold">{formatMoney(price, plan.currency)}</span>
          <span className="text-sm text-muted-foreground"> / {cycle === 'yearly' ? 'year' : 'month'} + GST</span>
          {cycle === 'yearly' && saving > 0 && <span className="block text-xs text-emerald-700 dark:text-emerald-400">Save {saving}% compared with monthly</span>}
        </p>
        <ul className="space-y-1.5 text-sm">
          {[limit(plan.maxEmployees, 'user'), limit(plan.maxClients, 'client'), plan.storageGb ? `${plan.storageGb} GB storage` : 'Unlimited storage'].map((t) => (
            <li key={t} className="font-medium">
              {t}
            </li>
          ))}
          {plan.modules.map((m) => (
            <li key={m} className="flex items-center gap-2 text-muted-foreground">
              <Check className="size-4 shrink-0 text-primary" aria-hidden /> {MODULE_LABELS[m]}
            </li>
          ))}
        </ul>
        {!readOnly && (
          <div className="mt-auto space-y-2">
            <Button className="w-full" variant={plan.isPopular && !current ? 'default' : 'outline'} onClick={onChoose} aria-label={`${current ? 'Renew' : 'Choose'} ${plan.name}`}>
              {current ? 'Renew' : 'Choose'}
            </Button>
            {canStartTrial && plan.trialDays > 0 && (
              <Button className="w-full" variant="ghost" onClick={onTrial} aria-label={`Try ${plan.name} free`}>
                Try free for {plan.trialDays} days
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Payments() {
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['my-payments', page], queryFn: () => planApi.payments({ page, limit: 10 }), placeholderData: keepPreviousData });
  const receipt = (p) => downloadFile(`/billing/payments/${p.id}/receipt`, undefined, `${p.receiptNo}.pdf`).catch((err) => toast.error(errorMessage(err, 'Could not download the receipt')));

  if (isLoading) return <Skeleton className="h-40" />;
  if (isError) return <EmptyState title="Could not load payments" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  if (!data.data.length) return <EmptyState title="No payments yet" description="Receipts appear here after you pay for a plan." />;
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Plan</th>
              <th className="px-4 py-3 text-right font-medium">Total</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.data.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap px-4 py-3">{formatDate(p.paidAt || p.createdAt)}</td>
                <td className="px-4 py-3">
                  {p.planName} <span className="text-muted-foreground">({p.billingCycle})</span>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatMoney(p.total, p.currency)}</td>
                <td className="px-4 py-3">
                  <PaymentStatusBadge status={p.status} />
                </td>
                <td className="whitespace-nowrap px-4 py-2">
                  {p.receiptNo ? (
                    <Button size="sm" variant="ghost" onClick={() => receipt(p)} aria-label={`Download receipt ${p.receiptNo}`}>
                      <FileDown /> {p.receiptNo}
                    </Button>
                  ) : (
                    <span className="px-3 text-muted-foreground">-</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager meta={data.meta} onPage={setPage} noun={data.meta.total === 1 ? 'payment' : 'payments'} />
    </Card>
  );
}

/** Open to the firm owner even when the plan has ended, so they can renew. */
export default function PlanPage() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const viewingAs = useAuthStore((s) => Boolean(s.impersonator));
  const [cycle, setCycle] = useState(null);
  const [choosing, setChoosing] = useState(null); // { plan, cycle }
  const [editingDetails, setEditingDetails] = useState(false);
  const stateQuery = useQuery({ queryKey: ['billing'], queryFn: planApi.state });
  const plansQuery = useQuery({ queryKey: ['public-plans'], queryFn: planApi.plans });

  if (stateQuery.isLoading || plansQuery.isLoading) return <Skeleton className="h-[600px]" />;
  if (stateQuery.isError || plansQuery.isError) {
    return (
      <EmptyState
        title="Could not load your plan"
        action={
          <Button
            variant="outline"
            onClick={() => {
              stateQuery.refetch();
              plansQuery.refetch();
            }}
          >
            Try again
          </Button>
        }
      />
    );
  }
  const state = stateQuery.data.data;
  const plans = plansQuery.data.data;
  const { subscription: sub, billTo } = state;
  const shownCycle = cycle || sub?.billingCycle || 'yearly';

  const changed = async (res) => {
    qc.setQueryData(['billing'], res);
    qc.invalidateQueries({ queryKey: ['my-payments'] });
    // The menu and permissions follow the plan. A view-as session has no cookie of its own to refresh.
    if (!viewingAs) await refreshSession().catch(() => {});
  };
  const run = async (action) => {
    try {
      const res = await action();
      await changed(res);
      toast.success(res.message);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const onTrial = (plan) =>
    confirm({
      title: `Try ${plan.name} free for ${plan.trialDays} days?`,
      description: 'No payment needed. Each firm gets one free trial.',
      confirmLabel: 'Start trial',
      onConfirm: () => run(() => planApi.trial(plan.id)),
    });
  // A plan that is no longer sold cannot be renewed, so renewing means choosing another one.
  const renewable = plans.find((p) => p.id === state.plan?.id);
  const onRenew = () => (renewable ? setChoosing({ plan: renewable, cycle: sub.billingCycle }) : document.getElementById('plans').scrollIntoView({ behavior: 'smooth' }));
  const needsDetails = choosing && !billTo.state;

  return (
    <>
      <PageHeader title="Plan & billing" description="Your plan, what you use of it, and your receipts." />
      <div className="space-y-8">
        {viewingAs && <Alert>You are viewing as this firm, so payments and plan changes are switched off.</Alert>}
        {sub ? (
          <CurrentPlan state={state} readOnly={viewingAs} onRenew={onRenew} run={run} confirm={confirm} />
        ) : (
          <Alert title="Choose a plan to get started">{state.canStartTrial ? 'Pick one below, or try it free first.' : 'Pick one below.'}</Alert>
        )}

        <section id="plans" aria-label="Plans">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Plans</h2>
            <SegmentedControl label="Billing cycle" value={shownCycle} onChange={setCycle} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }]} />
          </div>
          {plans.length ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {plans.map((p) => (
                <PlanCard key={p.id} plan={p} cycle={shownCycle} state={state} readOnly={viewingAs} onChoose={() => setChoosing({ plan: p, cycle: shownCycle })} onTrial={() => onTrial(p)} />
              ))}
            </div>
          ) : (
            <EmptyState title="No plans are on sale right now" description="Please contact support." />
          )}
        </section>

        <section aria-label="Billing details" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm">
          <div>
            <p className="font-medium">Billing details</p>
            <p className="text-muted-foreground">{[billTo.name, billTo.line1, billTo.city, billTo.state, billTo.gstin && `GSTIN ${billTo.gstin}`].filter(Boolean).join(', ')}</p>
          </div>
          {!viewingAs && (
            <Button variant="outline" size="sm" onClick={() => setEditingDetails(true)}>
              <Pencil /> Edit
            </Button>
          )}
        </section>

        <section aria-label="Payments">
          <h2 className="mb-4 text-lg font-semibold">Payments</h2>
          <Payments />
        </section>
      </div>

      {(editingDetails || needsDetails) && (
        <DetailsDialog
          billTo={billTo}
          onClose={() => {
            setEditingDetails(false);
            if (needsDetails) setChoosing(null);
          }}
          onSaved={async (res) => {
            setEditingDetails(false);
            await changed(res);
          }}
        />
      )}
      {choosing && !needsDetails && (
        <CheckoutDialog
          {...choosing}
          onClose={() => setChoosing(null)}
          onDone={async (res) => {
            setChoosing(null);
            await changed(res);
          }}
        />
      )}
      {confirm.dialog}
    </>
  );
}
