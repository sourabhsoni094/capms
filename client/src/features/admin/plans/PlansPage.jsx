import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MODULE_LABELS } from '@capms/shared';
import { Layers, MoreVertical, Pencil, Plus, Power, Star, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/form-controls';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermission } from '@/components/auth/usePermission';
import { errorMessage } from '@/lib/api';
import { formatMoney } from '@/lib/utils';
import { plansApi } from './api';

function PlanCard({ plan, onToggle, onDelete }) {
  const navigate = useNavigate();
  const { can } = usePermission();
  const inactive = plan.status !== 'active';
  return (
    <Card className={inactive ? 'opacity-70' : undefined}>
      <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-lg font-semibold">{plan.name}</h3>
            {plan.isPopular && (
              <Badge variant="warning">
                <Star className="mr-1 size-3" aria-hidden /> Popular
              </Badge>
            )}
            <Badge variant={inactive ? 'secondary' : 'success'}>{plan.status}</Badge>
          </div>
          {plan.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{plan.description}</p>}
        </div>
        {(can('plans.edit') || can('plans.delete')) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for ${plan.name}`}>
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {can('plans.edit') && (
                <>
                  <DropdownMenuItem onSelect={() => navigate(`/admin/plans/${plan.id}`)}>
                    <Pencil /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onToggle(plan)}>
                    <Power /> {inactive ? 'Activate' : 'Deactivate'}
                  </DropdownMenuItem>
                </>
              )}
              {can('plans.delete') && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete(plan)}>
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="text-2xl font-semibold">
            {formatMoney(plan.priceMonthly, plan.currency)}
            <span className="text-sm font-normal text-muted-foreground"> / month</span>
          </p>
          <p className="text-sm text-muted-foreground">
            {formatMoney(plan.priceYearly, plan.currency)} / year{plan.trialDays ? ` · ${plan.trialDays}-day trial` : ''}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-2 rounded-md bg-muted/50 p-3 text-center text-xs">
          <div>
            <dt className="text-muted-foreground">Employees</dt>
            <dd className="text-sm font-semibold">{plan.maxEmployees}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Clients</dt>
            <dd className="text-sm font-semibold">{plan.maxClients}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Storage</dt>
            <dd className="text-sm font-semibold">{plan.storageGb} GB</dd>
          </div>
        </dl>
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">{plan.modules.length} modules</p>
          <div className="flex flex-wrap gap-1">
            {plan.modules.map((m) => (
              <Badge key={m} variant="secondary">
                {MODULE_LABELS[m]}
              </Badge>
            ))}
          </div>
        </div>
        <p className="flex items-center gap-1.5 border-t pt-3 text-sm text-muted-foreground">
          <Users className="size-4" aria-hidden />
          <span>
            <span className="font-medium text-foreground">{plan.subscribers.active}</span> active subscriber
            {plan.subscribers.active === 1 ? '' : 's'}
            {plan.subscribers.total > plan.subscribers.active && ` · ${plan.subscribers.total - plan.subscribers.active} lapsed`}
          </span>
        </p>
      </CardContent>
    </Card>
  );
}

export default function PlansPage() {
  const [status, setStatus] = useState('');
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-plans', status],
    queryFn: () => plansApi.list({ status: status || undefined, limit: 100 }),
    placeholderData: keepPreviousData,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['admin-plans'] });

  const toggle = useMutation({
    mutationFn: (plan) => plansApi.setStatus(plan.id, plan.status === 'active' ? 'inactive' : 'active'),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const onToggle = (plan) =>
    plan.status === 'active'
      ? confirm({
          title: `Deactivate ${plan.name}?`,
          description: 'New companies will no longer be able to buy this plan. Existing subscribers keep it until they change plans.',
          confirmLabel: 'Deactivate',
          onConfirm: () => toggle.mutateAsync(plan),
        })
      : toggle.mutate(plan);

  const onDelete = (plan) =>
    confirm({
      title: `Delete ${plan.name}?`,
      description:
        plan.subscribers.active > 0
          ? `${plan.subscribers.active} compan${plan.subscribers.active === 1 ? 'y is' : 'ies are'} subscribed, so it can't be deleted. Deactivate it instead.`
          : 'This removes the plan from the platform. This cannot be undone from the UI.',
      confirmLabel: 'Delete plan',
      destructive: true,
      onConfirm: async () => {
        try {
          const res = await plansApi.remove(plan.id);
          toast.success(res.message);
          invalidate();
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });

  return (
    <>
      <PageHeader
        title="Plans"
        description="Subscription plans companies can buy, and the modules each plan unlocks."
        actions={
          <>
            <Can permission="coupons.view">
              <Button variant="outline" asChild>
                <Link to="/admin/coupons">Coupons</Link>
              </Button>
            </Can>
            <Can permission="plans.create">
              <Button asChild>
                <Link to="/admin/plans/new">
                  <Plus /> New plan
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <div className="mb-5">
        <SegmentedControl
          label="Filter by status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
          ]}
        />
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-96" />
          ))}
        </div>
      ) : isError ? (
        <EmptyState title="Could not load plans" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={status ? `No ${status} plans` : 'No plans yet'}
          description="Create a plan so companies can subscribe."
          action={
            <Can permission="plans.create">
              <Button asChild>
                <Link to="/admin/plans/new">
                  <Plus /> New plan
                </Link>
              </Button>
            </Can>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.data.map((plan) => (
            <PlanCard key={plan.id} plan={plan} onToggle={onToggle} onDelete={onDelete} />
          ))}
        </div>
      )}
      {confirm.dialog}
    </>
  );
}
