import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Building2, ChevronLeft, ChevronRight, Download, Eye, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Select } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { startImpersonation } from '@/lib/impersonation';
import { plansApi } from '@/features/admin/plans/api';
import { companiesApi } from './api';
import { CompanyStatusBadge, ExpiryText, SubscriptionBadge } from './badges';

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useViewAs() {
  const navigate = useNavigate();
  const [pending, setPending] = useState(null);
  const viewAs = async (company) => {
    setPending(company.id);
    try {
      const res = await companiesApi.impersonate(company.id);
      startImpersonation(res.data);
      navigate('/company', { replace: true });
      toast.success(`Viewing as ${company.name}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(null);
    }
  };
  return { viewAs, pending };
}

export default function CompaniesPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [subscription, setSubscription] = useState('');
  const [planId, setPlanId] = useState('');
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const debouncedSearch = useDebounced(search);
  const { viewAs, pending } = useViewAs();

  const filters = {
    search: debouncedSearch || undefined,
    status: status || undefined,
    subscription: subscription || undefined,
    planId: planId || undefined,
  };
  useEffect(() => setPage(1), [debouncedSearch, status, subscription, planId]);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['admin-companies', filters, page],
    queryFn: () => companiesApi.list({ ...filters, page, limit: 20 }),
    placeholderData: keepPreviousData,
  });
  const { data: plans } = useQuery({ queryKey: ['admin-plans', ''], queryFn: () => plansApi.list({ limit: 100 }) });

  const onExport = async () => {
    setExporting(true);
    try {
      await downloadFile('/admin/companies/export', filters, 'companies.csv');
    } catch (err) {
      toast.error(errorMessage(err, 'Export failed'));
    } finally {
      setExporting(false);
    }
  };

  const hasFilters = search || status || subscription || planId;
  const meta = data?.meta;

  return (
    <>
      <PageHeader
        title="Companies"
        description="CA firms on the platform, their plans and subscription status."
        actions={
          <Button variant="outline" onClick={onExport} loading={exporting}>
            <Download /> Export CSV
          </Button>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, GSTIN, PAN" className="pl-9" aria-label="Search companies" />
        </div>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status" className="lg:w-40">
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="pending_verification">Unverified</option>
        </Select>
        <Select value={subscription} onChange={(e) => setSubscription(e.target.value)} aria-label="Filter by subscription" className="lg:w-44">
          <option value="">All subscriptions</option>
          <option value="active">Active</option>
          <option value="trial">Trial</option>
          <option value="expiring">Expiring in 14 days</option>
          <option value="expired">Expired</option>
          <option value="cancelled">Cancelled</option>
          <option value="none">No plan</option>
        </Select>
        <Select value={planId} onChange={(e) => setPlanId(e.target.value)} aria-label="Filter by plan" className="lg:w-40">
          <option value="">All plans</option>
          {(plans?.data || []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="none">No plan</option>
        </Select>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : isError ? (
        <EmptyState title="Could not load companies" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : data.data.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={hasFilters ? 'No companies match these filters' : 'No companies yet'}
          description={hasFilters ? 'Try clearing a filter.' : 'Companies appear here when CA firms sign up.'}
          action={
            hasFilters && (
              <Button
                variant="outline"
                onClick={() => {
                  setSearch('');
                  setStatus('');
                  setSubscription('');
                  setPlanId('');
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <Card className={isFetching ? 'opacity-80 transition-opacity' : undefined}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Company</th>
                  <th className="px-4 py-3 font-medium">Plan</th>
                  <th className="px-4 py-3 font-medium">Subscription</th>
                  <th className="hidden px-4 py-3 font-medium lg:table-cell">Expires</th>
                  <th className="hidden px-4 py-3 font-medium md:table-cell">Users</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.data.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link to={`/admin/companies/${c.id}`} className="font-medium hover:text-primary hover:underline">
                        {c.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {c.email}
                        {c.city && ` · ${c.city}`}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {c.plan ? (
                        <>
                          {c.plan.name}
                          <p className="text-xs capitalize text-muted-foreground">{c.billingCycle}</p>
                        </>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <SubscriptionBadge status={c.subscriptionStatus} accessLevel={c.accessLevel} />
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3 lg:table-cell">
                      <ExpiryText date={c.planExpiresAt} />
                    </td>
                    <td className="hidden px-4 py-3 tabular-nums md:table-cell">
                      {c.users.total}
                      <span className="text-muted-foreground"> / {c.limits?.maxEmployees ?? 0}</span>
                    </td>
                    <td className="px-4 py-3">
                      <CompanyStatusBadge status={c.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <Can permission="companies.impersonate">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => viewAs(c)}
                          loading={pending === c.id}
                          disabled={c.status !== 'active'}
                          title={c.status !== 'active' ? 'Only active companies can be viewed as' : undefined}
                        >
                          <Eye /> View as
                        </Button>
                      </Can>
                      <Button size="sm" variant="outline" asChild>
                        <Link to={`/admin/companies/${c.id}`}>Manage</Link>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                Page {meta.page} of {meta.totalPages} · {meta.total} companies
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
                  <ChevronLeft />
                </Button>
                <Button size="sm" variant="outline" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
                  <ChevronRight />
                </Button>
              </div>
            </div>
          )}
          {meta && meta.totalPages <= 1 && <div className="border-t px-4 py-3 text-xs text-muted-foreground">{meta.total} companies</div>}
        </Card>
      )}
    </>
  );
}
