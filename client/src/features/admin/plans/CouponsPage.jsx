import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller } from 'react-hook-form';
import { couponSchema } from '@capms/shared';
import { ArrowLeft, Pencil, Plus, Search, TicketPercent, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Checkbox, Select, Switch } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { couponsApi, plansApi } from './api';

const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const EMPTY = { code: '', description: '', type: 'percent', value: 10, maxRedemptions: '', validFrom: '', validTo: '', planIds: [], billingCycles: ['monthly', 'yearly'], status: 'active' };

const clean = (v) => ({
  ...v,
  maxRedemptions: v.maxRedemptions === '' || v.maxRedemptions == null ? null : v.maxRedemptions,
  validFrom: v.validFrom || null,
  validTo: v.validTo || null,
});

function couponState(c) {
  const now = new Date();
  if (c.status !== 'active') return ['Inactive', 'secondary'];
  if (c.validTo && new Date(c.validTo) < now) return ['Expired', 'destructive'];
  if (c.validFrom && new Date(c.validFrom) > now) return ['Scheduled', 'warning'];
  if (c.maxRedemptions != null && c.redemptions >= c.maxRedemptions) return ['Used up', 'secondary'];
  return ['Active', 'success'];
}

function CouponDialog({ open, coupon, onClose }) {
  const qc = useQueryClient();
  const { data: plans } = useQuery({ queryKey: ['admin-plans', ''], queryFn: () => plansApi.list({ limit: 100 }), enabled: open });
  const form = useZodForm(couponSchema, { defaultValues: EMPTY });
  const { errors } = form.formState;
  const type = form.watch('type');

  useEffect(() => {
    if (!open) return;
    form.reset(
      coupon
        ? {
            ...EMPTY,
            ...coupon,
            planIds: coupon.planIds.map((p) => p._id || p),
            maxRedemptions: coupon.maxRedemptions ?? '',
            validFrom: toDateInput(coupon.validFrom),
            validTo: toDateInput(coupon.validTo),
          }
        : EMPTY,
    );
  }, [open, coupon, form]);

  const onSubmit = async (e) => {
    // Normalise blank optional inputs before validation.
    for (const k of ['maxRedemptions', 'validFrom', 'validTo']) if (form.getValues(k) === '') form.setValue(k, null);
    await form.handleSubmit(async (values) => {
      try {
        const body = clean(values);
        const res = coupon ? await couponsApi.update(coupon.id, body) : await couponsApi.create(body);
        toast.success(res.message);
        qc.invalidateQueries({ queryKey: ['admin-coupons'] });
        onClose();
      } catch (err) {
        toast.error(errorMessage(err));
      }
    })(e);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={coupon ? `Edit ${coupon.code}` : 'New coupon'}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="coupon-form" loading={form.formState.isSubmitting}>
            {coupon ? 'Save' : 'Create coupon'}
          </Button>
        </>
      }
    >
      <form id="coupon-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <FormField id="code" label="Code" error={errors.code?.message}>
          <Input {...fieldProps(form, 'code')} className="font-mono uppercase" placeholder="DIWALI25" autoFocus />
        </FormField>
        <FormField id="description" label="Description" error={errors.description?.message}>
          <Input {...fieldProps(form, 'description')} placeholder="Internal note" />
        </FormField>
        <FormField id="type" label="Discount type">
          <Select {...fieldProps(form, 'type')}>
            <option value="percent">Percentage</option>
            <option value="flat">Flat amount</option>
          </Select>
        </FormField>
        <FormField id="value" label={type === 'percent' ? 'Percent off' : 'Amount off'} error={errors.value?.message}>
          <Input {...fieldProps(form, 'value')} type="number" min={0} step="0.01" />
        </FormField>
        <FormField id="validFrom" label="Valid from (optional)" error={errors.validFrom?.message}>
          <Input {...fieldProps(form, 'validFrom')} type="date" />
        </FormField>
        <FormField id="validTo" label="Valid until (optional)" error={errors.validTo?.message}>
          <Input {...fieldProps(form, 'validTo')} type="date" />
        </FormField>
        <FormField id="maxRedemptions" label="Max redemptions" hint="Leave empty for unlimited" error={errors.maxRedemptions?.message}>
          <Input {...fieldProps(form, 'maxRedemptions')} type="number" min={0} />
        </FormField>
        <div className="space-y-2">
          <p className="text-sm font-medium">Billing cycles</p>
          <Controller
            control={form.control}
            name="billingCycles"
            render={({ field }) => (
              <div className="flex gap-2">
                {['monthly', 'yearly'].map((c) => (
                  <Checkbox
                    key={c}
                    id={`cycle-${c}`}
                    label={c[0].toUpperCase() + c.slice(1)}
                    checked={field.value.includes(c)}
                    onChange={(on) => field.onChange(on ? [...field.value, c] : field.value.filter((x) => x !== c))}
                  />
                ))}
              </div>
            )}
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <p className="text-sm font-medium">Applies to plans</p>
          <p className="text-xs text-muted-foreground">Select none to allow every plan.</p>
          <Controller
            control={form.control}
            name="planIds"
            render={({ field }) => (
              <div className="grid gap-2 sm:grid-cols-3">
                {(plans?.data || []).map((p) => (
                  <Checkbox
                    key={p.id}
                    id={`plan-${p.id}`}
                    label={p.name}
                    checked={field.value.includes(p.id)}
                    onChange={(on) => field.onChange(on ? [...field.value, p.id] : field.value.filter((x) => x !== p.id))}
                  />
                ))}
              </div>
            )}
          />
        </div>
        <Controller
          control={form.control}
          name="status"
          render={({ field }) => (
            <Switch id="coupon-status" checked={field.value === 'active'} onChange={(on) => field.onChange(on ? 'active' : 'inactive')} label="Active" />
          )}
        />
      </form>
    </Dialog>
  );
}

export default function CouponsPage() {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | coupon
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-coupons', search],
    queryFn: () => couponsApi.list({ search: search || undefined, limit: 100 }),
    placeholderData: keepPreviousData,
  });

  const onDelete = (c) =>
    confirm({
      title: `Delete coupon ${c.code}?`,
      description: 'Companies will no longer be able to use it. Past discounts are not affected.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await couponsApi.remove(c.id);
          toast.success('Coupon deleted');
          qc.invalidateQueries({ queryKey: ['admin-coupons'] });
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });

  return (
    <>
      <Link to="/admin/plans" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Plans
      </Link>
      <PageHeader
        title="Coupons"
        description="Discount codes companies can apply at checkout."
        actions={
          <Can permission="coupons.create">
            <Button onClick={() => setEditing('new')}>
              <Plus /> New coupon
            </Button>
          </Can>
        }
      />
      <div className="relative mb-4 max-w-sm">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code" className="pl-9" aria-label="Search coupons" />
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : isError ? (
        <EmptyState title="Could not load coupons" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState icon={TicketPercent} title={search ? 'No matches' : 'No coupons yet'} description="Create a code to offer discounts on plans." />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Code</th>
                  <th className="px-4 py-3 font-medium">Discount</th>
                  <th className="px-4 py-3 font-medium">Plans</th>
                  <th className="px-4 py-3 font-medium">Used</th>
                  <th className="hidden px-4 py-3 font-medium md:table-cell">Valid</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.data.map((c) => {
                  const [label, variant] = couponState(c);
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold">{c.code}</p>
                        {c.description && <p className="text-xs text-muted-foreground">{c.description}</p>}
                      </td>
                      <td className="px-4 py-3">{c.type === 'percent' ? `${c.value}%` : `₹${c.value}`}</td>
                      <td className="px-4 py-3 text-muted-foreground">{c.planIds.length ? c.planIds.map((p) => p.name).join(', ') : 'All plans'}</td>
                      <td className="px-4 py-3">
                        {c.redemptions}
                        {c.maxRedemptions != null && ` / ${c.maxRedemptions}`}
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3 text-muted-foreground md:table-cell">
                        {c.validFrom || c.validTo ? `${formatDate(c.validFrom)} – ${formatDate(c.validTo)}` : 'Always'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={variant}>{label}</Badge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Can permission="coupons.edit">
                          <Button variant="ghost" size="icon" onClick={() => setEditing(c)} aria-label={`Edit ${c.code}`}>
                            <Pencil />
                          </Button>
                        </Can>
                        <Can permission="coupons.delete">
                          <Button variant="ghost" size="icon" onClick={() => onDelete(c)} aria-label={`Delete ${c.code}`}>
                            <Trash2 className="text-destructive" />
                          </Button>
                        </Can>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <CouponDialog open={Boolean(editing)} coupon={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      {confirm.dialog}
    </>
  );
}
