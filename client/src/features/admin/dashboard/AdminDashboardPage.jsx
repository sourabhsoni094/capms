import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Table2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { ExpiryText } from '@/features/admin/companies/badges';
import { PaymentDetailDialog, PaymentStatusBadge } from '@/features/admin/payments/components';
import { api } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { monthLabel } from './format';

// The chart library is large, so it loads after the rest of the page.
const RevenueChart = lazy(() => import('./RevenueChart'));

const viewAll = 'text-sm font-medium text-primary hover:underline';

function Stat({ label, value, hint, to }) {
  return (
    <Link to={to} className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Card className="h-full transition-colors hover:border-primary/50">
        <CardContent className="p-5">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-1 text-3xl font-semibold">{value.toLocaleString('en-IN')}</p>
          <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
        </CardContent>
      </Card>
    </Link>
  );
}

function CompanyStats({ c }) {
  const attention = [c.suspended && `${c.suspended} suspended`, c.unverified && `${c.unverified} unverified`].filter(Boolean).join(', ');
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="Companies" value={c.total} hint={attention || 'All in good standing'} to="/admin/companies" />
      <Stat label="Active subscriptions" value={c.active} hint={`plus ${c.trial} on trial`} to="/admin/companies?subscription=active" />
      <Stat label="Expired subscriptions" value={c.expired} hint={`plus ${c.cancelled} cancelled`} to="/admin/companies?subscription=expired" />
      <Stat label="New this month" value={c.newThisMonth} hint={`${c.newLastMonth} last month`} to="/admin/companies" />
    </div>
  );
}

function RevenueTable({ months, currency }) {
  return (
    <div className="max-h-64 overflow-auto pr-3">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="py-2 font-medium">Month</th>
            <th className="py-2 text-right font-medium">Collected</th>
            <th className="py-2 text-right font-medium">Refunded</th>
            <th className="py-2 text-right font-medium">Net</th>
          </tr>
        </thead>
        <tbody className="divide-y tabular-nums">
          {[...months].reverse().map((m) => (
            <tr key={m.month}>
              <td className="py-2">{monthLabel(m.month, true)}</td>
              <td className="py-2 text-right">{formatMoney(m.collected, currency)}</td>
              <td className="py-2 text-right">{formatMoney(m.refunded, currency)}</td>
              <td className="py-2 text-right font-medium">{formatMoney(m.net, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RevenueCard({ revenue }) {
  const [asTable, setAsTable] = useState(false);
  const { months, currency, total, otherCurrencies } = revenue;
  const empty = months.every((m) => !m.collected && !m.refunded);
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="text-base">Monthly revenue</CardTitle>
          <p className="mt-2 text-2xl font-semibold">{formatMoney(months.at(-1).net, currency)}</p>
          <p className="text-xs text-muted-foreground">this month so far · {formatMoney(total.net, currency)} in the last 12 months</p>
        </div>
        {!empty && (
          <Button variant="outline" size="sm" onClick={() => setAsTable((v) => !v)}>
            {asTable ? <BarChart3 /> : <Table2 />} {asTable ? 'Chart' : 'Table'}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {empty ? (
          <p className="py-16 text-center text-sm text-muted-foreground">No payments in the last 12 months</p>
        ) : asTable ? (
          <RevenueTable months={months} currency={currency} />
        ) : (
          <Suspense fallback={<Skeleton className="h-64" />}>
            <RevenueChart months={months} currency={currency} />
          </Suspense>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          After refunds, GST included.
          {otherCurrencies.length > 0 && ` Not in the chart: ${otherCurrencies.map((o) => formatMoney(o.net, o.currency)).join(', ')} in other currencies.`}
        </p>
      </CardContent>
    </Card>
  );
}

/** Ranked bars: one measure, so one colour, with the count written at the end of each bar. */
function PlanBreakdown({ plans }) {
  const most = Math.max(...plans.map((p) => p.firms));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Firms by plan</CardTitle>
      </CardHeader>
      <CardContent>
        {plans.length ? (
          <ul className="space-y-4">
            {plans.map((p) => (
              <li key={p.id} title={`${p.name}: ${p.firms} ${p.firms === 1 ? 'firm' : 'firms'}, ${p.trial} on trial`}>
                <p className="mb-1.5 truncate text-sm">
                  {p.name}
                  {p.trial > 0 && <span className="text-xs text-muted-foreground"> · {p.trial} on trial</span>}
                </p>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="h-3 rounded-r bg-primary" style={{ width: `${(p.firms / most) * 100}%` }} />
                  </div>
                  <span className="w-10 text-right text-sm font-medium tabular-nums">{p.firms.toLocaleString('en-IN')}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-16 text-center text-sm text-muted-foreground">No live subscriptions yet</p>
        )}
      </CardContent>
    </Card>
  );
}

function ListCard({ title, to, linkLabel, empty, children }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        {!empty && (
          <Link to={to} className={viewAll}>
            {linkLabel}
          </Link>
        )}
      </CardHeader>
      <CardContent>{empty ? <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p> : <ul className="divide-y text-sm">{children}</ul>}</CardContent>
    </Card>
  );
}

function ExpiringCard({ expiring }) {
  return (
    <ListCard title="Expiring soon" to="/admin/companies?subscription=expiring" linkLabel={`View all ${expiring.total}`} empty={!expiring.total && 'No plans end in the next 14 days'}>
      {expiring.items.map((c) => (
        <li key={c.id} className="flex items-center justify-between gap-4 py-2.5">
          <div className="min-w-0">
            <Link to={`/admin/companies/${c.id}`} className="block truncate font-medium hover:text-primary hover:underline">
              {c.name}
            </Link>
            <p className="text-xs text-muted-foreground">
              {c.plan || 'No plan'}
              {c.trial && ' trial'}
            </p>
          </div>
          <span className="shrink-0 text-right">
            <ExpiryText date={c.expiresAt} />
          </span>
        </li>
      ))}
    </ListCard>
  );
}

function RecentPayments({ payments }) {
  const [openId, setOpenId] = useState(null);
  return (
    <>
      <ListCard title="Recent payments" to="/admin/payments" linkLabel="View all" empty={!payments.length && 'No payments yet'}>
        {payments.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => setOpenId(p.id)} className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-4 rounded-md px-2 py-2.5 text-left hover:bg-muted/50">
              <span className="min-w-0">
                <span className="block truncate font-medium">{p.companyName}</span>
                <span className="block text-xs text-muted-foreground">
                  {p.planName} · {formatDate(p.paidAt || p.createdAt)}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                {p.status !== 'paid' && <PaymentStatusBadge status={p.status} />}
                <span className="tabular-nums">{formatMoney(p.total, p.currency)}</span>
              </span>
            </button>
          </li>
        ))}
      </ListCard>
      <PaymentDetailDialog id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

/** For staff whose role covers neither companies nor payments. */
function YourAccess() {
  const permissions = useAuthStore((s) => s.permissions);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Your access</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-1.5">
        {[...new Set(permissions.map((p) => p.split('.')[0]))].map((m) => (
          <Badge key={m} variant="secondary">
            {m.replace(/_/g, ' ')}
          </Badge>
        ))}
      </CardContent>
    </Card>
  );
}

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
};

export default function AdminDashboardPage() {
  const name = useAuthStore((s) => s.user.name);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: () => api.get('/admin/dashboard').then((r) => r.data.data),
    refetchOnMount: 'always',
  });

  let content;
  if (isLoading) {
    content = (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[118px]" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  } else if (isError) {
    content = <EmptyState title="Could not load the dashboard" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  } else {
    const { companies, revenue, plans, expiring, recentPayments } = data;
    const both = companies && revenue;
    content = (
      <div className="space-y-6">
        {companies && <CompanyStats c={companies} />}
        {(companies || revenue) && (
          <>
            <div className={both ? 'grid grid-cols-1 items-start gap-6 lg:grid-cols-[2fr_1fr]' : undefined}>
              {revenue && <RevenueCard revenue={revenue} />}
              {companies && <PlanBreakdown plans={plans} />}
            </div>
            <div className={both ? 'grid grid-cols-1 items-start gap-6 lg:grid-cols-2' : undefined}>
              {companies && <ExpiringCard expiring={expiring} />}
              {revenue && <RecentPayments payments={recentPayments} />}
            </div>
          </>
        )}
        {!companies && !revenue && <YourAccess />}
      </div>
    );
  }

  return (
    <>
      <PageHeader title={`${greeting()}, ${name.split(' ')[0]}`} description="Platform overview" />
      {content}
    </>
  );
}
