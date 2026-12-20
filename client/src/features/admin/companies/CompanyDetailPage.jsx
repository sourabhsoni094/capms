import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller } from 'react-hook-form';
import { assignPlanSchema, companyOverridesSchema, MODULE_LABELS, MODULE_LIST } from '@capms/shared';
import { ArrowLeft, Ban, CheckCircle2, Eye, Mail, MapPin, Phone, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { Alert } from '@/components/ui/alert';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Checkbox, Select, Textarea } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { UsageBar } from '@/components/ui/usage-bar';
import { errorMessage } from '@/lib/api';
import { formatDate, formatDateTime, formatMoney } from '@/lib/utils';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { plansApi } from '@/features/admin/plans/api';
import { companiesApi } from './api';
import { CompanyStatusBadge, ExpiryText, SubscriptionBadge } from './badges';
import { useViewAs } from './CompaniesPage';
import { AuditTable } from '@/features/admin/audit/AuditTable';
import { PaymentsTable } from '@/features/admin/payments/components';

const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const addDays = (from, days) => {
  const base = from && new Date(from) > new Date() ? new Date(from) : new Date();
  base.setDate(base.getDate() + days);
  return toDateInput(base);
};

function useSaveCompany(id) {
  const qc = useQueryClient();
  return (res) => {
    qc.setQueryData(['admin-company', id], res);
    qc.invalidateQueries({ queryKey: ['admin-companies'] });
    toast.success(res.message);
  };
}

/* ------------------------------ Status dialog ------------------------------ */

function StatusDialog({ company, open, onClose }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const onSaved = useSaveCompany(company.id);
  const suspending = company.status !== 'suspended';
  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  const submit = async () => {
    setBusy(true);
    try {
      onSaved(await companiesApi.setStatus(company.id, { status: suspending ? 'suspended' : 'active', reason }));
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={suspending ? `Suspend ${company.name}?` : `Activate ${company.name}?`}
      description={
        suspending
          ? 'Everyone at this firm is signed out immediately and cannot sign in until you activate it again. Their data is kept.'
          : company.status === 'pending_verification'
            ? "The owner hasn't verified their email. Activating marks it verified and lets them sign in."
            : 'Users at this firm will be able to sign in again.'
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={suspending ? 'destructive' : 'default'} onClick={submit} loading={busy}>
            {suspending ? 'Suspend company' : 'Activate company'}
          </Button>
        </>
      }
    >
      <FormField id="status-reason" label="Reason (recorded in the audit log)">
        <Textarea id="status-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} />
      </FormField>
    </Dialog>
  );
}

/* -------------------------------- Overview -------------------------------- */

function Overview({ company }) {
  const extra = company.overrides?.extraModules || [];
  const fromPlan = company.plan?.modules || [];
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Usage</CardTitle>
            <CardDescription>Against the plan limits plus any extras.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <UsageBar label="Users" used={company.usage.employees.used} limit={company.usage.employees.limit} note={`${company.usage.employees.active} active`} />
            <UsageBar label="Clients" used={company.usage.clients.used} limit={company.usage.clients.limit} />
            <UsageBar label="My Drive storage" used={company.usage.storageGb.used} limit={company.usage.storageGb.limit} unit=" GB" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Modules ({company.modules.length})</CardTitle>
            <CardDescription>From the plan, plus extras granted to this company.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {company.modules.length === 0 && <p className="text-sm text-muted-foreground">No modules. Assign a plan to unlock them.</p>}
            {company.modules.map((m) => (
              <Badge key={m} variant={extra.includes(m) && !fromPlan.includes(m) ? 'warning' : 'secondary'}>
                {MODULE_LABELS[m]}
                {extra.includes(m) && !fromPlan.includes(m) && ' (extra)'}
              </Badge>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Subscription</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Row label="Plan">{company.plan ? company.plan.name : '-'}</Row>
            <Row label="Status">
              <SubscriptionBadge status={company.subscriptionStatus} accessLevel={company.accessLevel} />
            </Row>
            <Row label="Billing" className="capitalize">
              {company.plan ? company.billingCycle : '-'}
            </Row>
            {company.plan && (
              <Row label="Price">
                {formatMoney(company.billingCycle === 'yearly' ? company.plan.priceYearly : company.plan.priceMonthly, company.plan.currency)}
              </Row>
            )}
            <Row label="Expires">
              <ExpiryText date={company.planExpiresAt} />
            </Row>
            <Row label="Access">
              <Badge variant={company.accessLevel === 'full' ? 'success' : 'destructive'}>{company.accessLevel === 'full' ? 'Full' : 'Billing only'}</Badge>
            </Row>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Firm details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="flex items-center gap-2">
              <Mail className="size-4 text-muted-foreground" aria-hidden /> {company.email}
            </p>
            {company.phone && (
              <p className="flex items-center gap-2">
                <Phone className="size-4 text-muted-foreground" aria-hidden /> {company.phone}
              </p>
            )}
            {(company.address?.city || company.address?.state) && (
              <p className="flex items-center gap-2">
                <MapPin className="size-4 text-muted-foreground" aria-hidden /> {[company.address.city, company.address.state].filter(Boolean).join(', ')}
              </p>
            )}
            <Row label="GSTIN">{company.gstin || '-'}</Row>
            <Row label="PAN">{company.pan || '-'}</Row>
            <Row label="Joined">{formatDate(company.createdAt)}</Row>
          </CardContent>
        </Card>
        {company.owner && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Owner</CardTitle>
            </CardHeader>
            <CardContent className="flex items-center gap-3 text-sm">
              <Avatar name={company.owner.name} />
              <div className="min-w-0">
                <p className="font-medium">{company.owner.name}</p>
                <p className="truncate text-muted-foreground">{company.owner.email}</p>
                <p className="text-xs text-muted-foreground">Last sign-in: {formatDateTime(company.owner.lastLoginAt)}</p>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function Row({ label, children, className }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className={className}>{children}</span>
    </div>
  );
}

/* ------------------------------ Plan & extras ------------------------------ */

function AssignPlanCard({ company }) {
  const onSaved = useSaveCompany(company.id);
  const { can } = usePermission();
  const { data: plans } = useQuery({ queryKey: ['admin-plans', ''], queryFn: () => plansApi.list({ limit: 100 }) });
  const form = useZodForm(assignPlanSchema, {
    defaultValues: {
      planId: company.plan?.id || '',
      billingCycle: company.billingCycle || 'monthly',
      subscriptionStatus: company.subscriptionStatus,
      planExpiresAt: toDateInput(company.planExpiresAt),
    },
  });
  const { errors } = form.formState;
  const expiry = form.watch('planExpiresAt');

  const onSubmit = async (e) => {
    if (form.getValues('planId') === '') form.setValue('planId', null);
    if (form.getValues('planExpiresAt') === '') form.setValue('planExpiresAt', null);
    await form.handleSubmit(async (values) => {
      try {
        onSaved(await companiesApi.assignPlan(company.id, values));
      } catch (err) {
        toast.error(errorMessage(err));
      }
    })(e);
  };

  const extend = (days) => {
    form.setValue('planExpiresAt', addDays(expiry || company.planExpiresAt, days), { shouldDirty: true });
    if (!['active', 'trial'].includes(form.getValues('subscriptionStatus'))) form.setValue('subscriptionStatus', 'active');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Plan & subscription</CardTitle>
        <CardDescription>Assign a plan manually (e.g. offline payment, pilot) or extend the expiry date.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <fieldset disabled={!can('companies.override')} className="grid gap-4 sm:grid-cols-2">
            <FormField id="planId" label="Plan" error={errors.planId?.message}>
              <Select {...fieldProps(form, 'planId')}>
                <option value="">No plan</option>
                {(plans?.data || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.status !== 'active' ? ' (inactive)' : ''}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="billingCycle" label="Billing cycle">
              <Select {...fieldProps(form, 'billingCycle')}>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </Select>
            </FormField>
            <FormField id="subscriptionStatus" label="Subscription status" error={errors.subscriptionStatus?.message}>
              <Select {...fieldProps(form, 'subscriptionStatus')}>
                <option value="active">Active</option>
                <option value="trial">Trial</option>
                <option value="expired">Expired</option>
                <option value="cancelled">Cancelled</option>
                <option value="none">None</option>
              </Select>
            </FormField>
            <FormField id="planExpiresAt" label="Expires on" error={errors.planExpiresAt?.message}>
              <Input {...fieldProps(form, 'planExpiresAt')} type="date" />
            </FormField>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <span className="text-xs text-muted-foreground">Extend:</span>
              {[
                [7, '+7 days'],
                [30, '+30 days'],
                [365, '+1 year'],
              ].map(([d, l]) => (
                <Button key={d} type="button" size="sm" variant="outline" onClick={() => extend(d)}>
                  {l}
                </Button>
              ))}
            </div>
          </fieldset>
          <Can permission="companies.override">
            <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
              Save plan
            </Button>
          </Can>
        </form>
      </CardContent>
    </Card>
  );
}

function OverridesCard({ company }) {
  const onSaved = useSaveCompany(company.id);
  const { can } = usePermission();
  const planModules = company.plan?.modules || [];
  const form = useZodForm(companyOverridesSchema, {
    defaultValues: {
      extraModules: company.overrides?.extraModules || [],
      extraEmployees: company.overrides?.extraEmployees || 0,
      extraClients: company.overrides?.extraClients || 0,
      extraStorageGb: company.overrides?.extraStorageGb || 0,
      note: company.overrides?.note || '',
    },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      onSaved(await companiesApi.updateOverrides(company.id, values));
      form.reset(values);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Extras on top of the plan</CardTitle>
        <CardDescription>Kept when the plan changes. Use for pilots, negotiated deals or support goodwill.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          <fieldset disabled={!can('companies.override')} className="space-y-5">
            <div>
              <p className="mb-2 text-sm font-medium">Extra modules</p>
              <Controller
                control={form.control}
                name="extraModules"
                render={({ field }) => (
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {MODULE_LIST.map((m) => {
                      const inPlan = planModules.includes(m);
                      return (
                        <Checkbox
                          key={m}
                          id={`extra-${m}`}
                          label={MODULE_LABELS[m]}
                          description={inPlan ? 'Included in plan' : undefined}
                          disabled={inPlan}
                          checked={inPlan || field.value.includes(m)}
                          onChange={(on) => field.onChange(on ? [...field.value, m] : field.value.filter((x) => x !== m))}
                        />
                      );
                    })}
                  </div>
                )}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField id="extraEmployees" label="Extra users" error={errors.extraEmployees?.message}>
                <Input {...fieldProps(form, 'extraEmployees')} type="number" min={0} />
              </FormField>
              <FormField id="extraClients" label="Extra clients" error={errors.extraClients?.message}>
                <Input {...fieldProps(form, 'extraClients')} type="number" min={0} />
              </FormField>
              <FormField id="extraStorageGb" label="Extra storage (GB)" error={errors.extraStorageGb?.message}>
                <Input {...fieldProps(form, 'extraStorageGb')} type="number" min={0} step="0.5" />
              </FormField>
            </div>
            <FormField id="note" label="Internal note" error={errors.note?.message}>
              <Textarea {...fieldProps(form, 'note')} rows={2} placeholder="Why these extras were granted" />
            </FormField>
          </fieldset>
          <Can permission="companies.override">
            <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
              Save extras
            </Button>
          </Can>
        </form>
      </CardContent>
    </Card>
  );
}

/* ------------------------------ Users & logins ------------------------------ */

function UsersTab({ id }) {
  const { data, isLoading } = useQuery({ queryKey: ['admin-company-users', id], queryFn: () => companiesApi.users(id, { limit: 100 }) });
  if (isLoading) return <Skeleton className="h-48" />;
  if (!data?.data.length) return <EmptyState title="No users" />;
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="hidden px-4 py-3 font-medium md:table-cell">2FA</th>
              <th className="hidden px-4 py-3 font-medium md:table-cell">Last sign-in</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.data.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3">
                  <p className="font-medium">{u.name}</p>
                  <p className="text-xs text-muted-foreground">{u.email}</p>
                </td>
                <td className="px-4 py-3 capitalize">{u.isOwner ? 'Owner' : u.role}</td>
                <td className="px-4 py-3">
                  <Badge variant={u.status === 'active' ? 'success' : u.status === 'invited' ? 'warning' : 'secondary'}>{u.status}</Badge>
                </td>
                <td className="hidden px-4 py-3 md:table-cell">{u.twoFactorEnabled ? 'On' : 'Off'}</td>
                <td className="hidden px-4 py-3 text-muted-foreground md:table-cell">{formatDateTime(u.lastLoginAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function LoginsTab({ id }) {
  const { data, isLoading } = useQuery({ queryKey: ['admin-company-logins', id], queryFn: () => companiesApi.loginHistory(id, { limit: 50 }) });
  if (isLoading) return <Skeleton className="h-48" />;
  if (!data?.data.length) return <EmptyState title="No sign-ins yet" />;
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Result</th>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">IP</th>
              <th className="hidden px-4 py-3 font-medium lg:table-cell">Device</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.data.map((h) => (
              <tr key={h.id}>
                <td className="px-4 py-3">
                  {h.success ? (
                    <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="size-4" aria-hidden /> Success
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-destructive" title={h.reason}>
                      <XCircle className="size-4" aria-hidden /> Failed
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">{h.userName || h.email}</td>
                <td className="whitespace-nowrap px-4 py-3">{formatDateTime(h.createdAt)}</td>
                <td className="px-4 py-3 font-mono text-xs">{h.ip}</td>
                <td className="hidden max-w-xs truncate px-4 py-3 text-xs text-muted-foreground lg:table-cell" title={h.userAgent}>
                  {h.userAgent}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/* ---------------------------------- Page ---------------------------------- */

export default function CompanyDetailPage() {
  const { id } = useParams();
  const [tab, setTab] = useState('overview');
  const [statusOpen, setStatusOpen] = useState(false);
  const { viewAs, pending } = useViewAs();
  const canSeePayments = usePermission().can('payments.view');
  const canSeeAudit = usePermission().can('audit_log.view');
  const { data, isLoading, isError } = useQuery({ queryKey: ['admin-company', id], queryFn: () => companiesApi.get(id) });

  if (isLoading) return <Skeleton className="h-[500px]" />;
  if (isError) return <Alert variant="destructive" title="Company not found">It may have been removed.</Alert>;
  const company = data.data;

  return (
    <>
      <Link to="/admin/companies" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Companies
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{company.name}</h1>
            <CompanyStatusBadge status={company.status} />
            <SubscriptionBadge status={company.subscriptionStatus} accessLevel={company.accessLevel} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {company.plan ? `${company.plan.name} plan` : 'No plan'} · {company.usage.employees.used} users
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Can permission="companies.impersonate">
            <Button variant="outline" onClick={() => viewAs(company)} loading={pending === company.id} disabled={company.status !== 'active'}>
              <Eye /> View as company
            </Button>
          </Can>
          <Can permission="companies.suspend">
            {company.status === 'suspended' || company.status === 'pending_verification' ? (
              <Button onClick={() => setStatusOpen(true)}>
                <CheckCircle2 /> Activate
              </Button>
            ) : (
              <Button variant="destructive" onClick={() => setStatusOpen(true)}>
                <Ban /> Suspend
              </Button>
            )}
          </Can>
        </div>
      </div>

      {company.status === 'suspended' && (
        <Alert variant="destructive" className="mb-6" title="This company is suspended">
          Nobody at this firm can sign in.
        </Alert>
      )}

      <Tabs
        idBase="company"
        value={tab}
        onChange={setTab}
        className="mb-6"
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'plan', label: 'Plan & extras' },
          { value: 'users', label: 'Users', count: company.usage.employees.used },
          { value: 'logins', label: 'Sign-ins' },
          ...(canSeePayments ? [{ value: 'payments', label: 'Payments' }] : []),
          ...(canSeeAudit ? [{ value: 'activity', label: 'Activity' }] : []),
        ]}
      />
      <TabPanel idBase="company" value="overview" current={tab}>
        <Overview company={company} />
      </TabPanel>
      <TabPanel idBase="company" value="plan" current={tab} className="grid gap-6 xl:grid-cols-2">
        <AssignPlanCard key={`plan-${company.plan?.id}-${company.planExpiresAt}-${company.subscriptionStatus}-${company.billingCycle}`} company={company} />
        <OverridesCard company={company} />
      </TabPanel>
      <TabPanel idBase="company" value="users" current={tab}>
        <UsersTab id={id} />
      </TabPanel>
      <TabPanel idBase="company" value="logins" current={tab}>
        <LoginsTab id={id} />
      </TabPanel>
      {canSeePayments && (
        <TabPanel idBase="company" value="payments" current={tab}>
          <PaymentsTable filters={{ companyId: id }} hideCompany emptyText="This firm has no plan payments yet" />
        </TabPanel>
      )}
      {canSeeAudit && (
        <TabPanel idBase="company" value="activity" current={tab}>
          <AuditTable filters={{ companyId: id }} hideCompany />
        </TabPanel>
      )}

      <StatusDialog company={company} open={statusOpen} onClose={() => setStatusOpen(false)} />
    </>
  );
}
