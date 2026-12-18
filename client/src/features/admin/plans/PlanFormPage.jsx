import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller } from 'react-hook-form';
import { CURRENCIES, MODULE_LABELS, MODULE_LIST, planSchema } from '@capms/shared';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Select, Switch, Textarea } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { useSettingsStore } from '@/stores/settings';
import { plansApi } from './api';

const EMPTY = {
  name: '',
  description: '',
  priceMonthly: 0,
  priceYearly: 0,
  currency: 'INR',
  trialDays: 14,
  maxEmployees: 5,
  maxClients: 100,
  storageGb: 5,
  modules: [],
  features: [],
  status: 'active',
  displayOrder: 0,
  isPopular: false,
};

const pick = (plan) => Object.fromEntries(Object.keys(EMPTY).map((k) => [k, plan[k] ?? EMPTY[k]]));

export default function PlanFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: plan, isLoading, isError } = useQuery({
    queryKey: ['admin-plan', id],
    queryFn: () => plansApi.get(id).then((r) => r.data),
    enabled: isEdit,
  });

  const form = useZodForm(planSchema, { defaultValues: { ...EMPTY, currency: useSettingsStore.getState().currency } });
  const { errors } = form.formState;
  useEffect(() => {
    if (plan) form.reset(pick(plan));
  }, [plan, form]);

  const modules = form.watch('modules');
  const removed = isEdit && plan ? plan.modules.filter((m) => !modules.includes(m)) : [];
  const subscribers = plan?.subscribers?.total || 0;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const res = isEdit ? await plansApi.update(id, values) : await plansApi.create(values);
      toast.success(res.message);
      qc.invalidateQueries({ queryKey: ['admin-plans'] });
      qc.invalidateQueries({ queryKey: ['admin-plan', id] });
      navigate('/admin/plans');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });

  if (isEdit && isLoading) return <Skeleton className="h-[600px]" />;
  if (isEdit && isError) return <Alert variant="destructive" title="Plan not found">It may have been deleted.</Alert>;

  return (
    <form onSubmit={onSubmit} noValidate>
      <Link to="/admin/plans" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Plans
      </Link>
      <PageHeader
        title={isEdit ? `Edit ${plan?.name}` : 'New plan'}
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => navigate('/admin/plans')}>
              Cancel
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {isEdit ? 'Save changes' : 'Create plan'}
            </Button>
          </>
        }
      />

      {isEdit && subscribers > 0 && (
        <Alert variant="warning" className="mb-6" title={`${subscribers} compan${subscribers === 1 ? 'y uses' : 'ies use'} this plan`}>
          Changes to modules and limits apply to them as soon as you save.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField id="name" label="Plan name" error={errors.name?.message}>
                <Input {...fieldProps(form, 'name')} placeholder="Professional" />
              </FormField>
              <FormField id="description" label="Description" error={errors.description?.message}>
                <Textarea {...fieldProps(form, 'description')} rows={2} placeholder="Who this plan is for" />
              </FormField>
              <Controller
                control={form.control}
                name="features"
                render={({ field }) => (
                  <FormField id="features" label="Feature bullets" hint="One per line. Shown on the pricing page." error={errors.features?.message}>
                    <Textarea
                      id="features"
                      rows={4}
                      value={field.value.join('\n')}
                      onChange={(e) => field.onChange(e.target.value.split('\n').map((s) => s.trimStart()))}
                      onBlur={() => field.onChange(field.value.map((s) => s.trim()).filter(Boolean))}
                      placeholder={'Up to 25 staff\nGST invoicing'}
                    />
                  </FormField>
                )}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pricing</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <FormField id="currency" label="Currency" error={errors.currency?.message}>
                <Select {...fieldProps(form, 'currency')}>
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </FormField>
              <FormField id="trialDays" label="Trial days" hint="0 = no trial" error={errors.trialDays?.message}>
                <Input {...fieldProps(form, 'trialDays')} type="number" min={0} />
              </FormField>
              <FormField id="priceMonthly" label="Monthly price" error={errors.priceMonthly?.message}>
                <Input {...fieldProps(form, 'priceMonthly')} type="number" min={0} step="0.01" />
              </FormField>
              <FormField id="priceYearly" label="Yearly price" error={errors.priceYearly?.message}>
                <Input {...fieldProps(form, 'priceYearly')} type="number" min={0} step="0.01" />
              </FormField>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-base">Modules</CardTitle>
                <CardDescription>What companies on this plan can use.</CardDescription>
              </div>
              <Controller
                control={form.control}
                name="modules"
                render={({ field }) => (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => field.onChange(field.value.length === MODULE_LIST.length ? [] : [...MODULE_LIST])}
                  >
                    {field.value.length === MODULE_LIST.length ? 'Clear all' : 'Select all'}
                  </Button>
                )}
              />
            </CardHeader>
            <CardContent>
              {errors.modules && (
                <p role="alert" className="mb-3 text-xs font-medium text-destructive">
                  {errors.modules.message}
                </p>
              )}
              <Controller
                control={form.control}
                name="modules"
                render={({ field }) => (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {MODULE_LIST.map((m) => (
                      <Checkbox
                        key={m}
                        id={`module-${m}`}
                        label={MODULE_LABELS[m]}
                        checked={field.value.includes(m)}
                        onChange={(on) => field.onChange(on ? [...field.value, m] : field.value.filter((x) => x !== m))}
                      />
                    ))}
                  </div>
                )}
              />
              {removed.length > 0 && subscribers > 0 && (
                <p className="mt-3 flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  Removing {removed.map((m) => MODULE_LABELS[m]).join(', ')} will hide it for every subscribed company. Their data is kept.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Limits</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField id="maxEmployees" label="Max employees" error={errors.maxEmployees?.message}>
                <Input {...fieldProps(form, 'maxEmployees')} type="number" min={0} />
              </FormField>
              <FormField id="maxClients" label="Max clients" error={errors.maxClients?.message}>
                <Input {...fieldProps(form, 'maxClients')} type="number" min={0} />
              </FormField>
              <FormField id="storageGb" label="My Drive storage (GB)" error={errors.storageGb?.message}>
                <Input {...fieldProps(form, 'storageGb')} type="number" min={0} step="0.5" />
              </FormField>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Visibility</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Controller
                control={form.control}
                name="status"
                render={({ field }) => (
                  <Switch
                    id="status"
                    checked={field.value === 'active'}
                    onChange={(on) => field.onChange(on ? 'active' : 'inactive')}
                    label="Active (available to buy)"
                  />
                )}
              />
              <Controller
                control={form.control}
                name="isPopular"
                render={({ field }) => <Switch id="isPopular" checked={field.value} onChange={field.onChange} label='Show "Popular" badge' />}
              />
              <FormField id="displayOrder" label="Display order" hint="Lower numbers appear first" error={errors.displayOrder?.message}>
                <Input {...fieldProps(form, 'displayOrder')} type="number" min={0} />
              </FormField>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}
