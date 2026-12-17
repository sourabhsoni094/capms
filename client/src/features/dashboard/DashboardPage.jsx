import { Link } from 'react-router-dom';
import { CalendarCheck, Clock, KanbanSquare, Receipt, ShieldCheck, Users } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { useAuthStore } from '@/stores/auth';
import { formatDate } from '@/lib/utils';

const WIDGETS = {
  admin: [
    { label: 'Companies', icon: Users, note: 'Phase 2' },
    { label: 'Active subscriptions', icon: ShieldCheck, note: 'Phase 2' },
    { label: 'Revenue this month', icon: Receipt, note: 'Phase 2' },
  ],
  company: [
    { label: "Today's attendance", icon: Clock, note: 'Phase 4' },
    { label: 'Pending leaves', icon: CalendarCheck, note: 'Phase 4' },
    { label: 'Tasks due this week', icon: KanbanSquare, note: 'Phase 5' },
    { label: 'Unpaid invoices', icon: Receipt, note: 'Phase 6' },
  ],
  employee: [
    { label: "Today's tasks", icon: KanbanSquare, note: 'Phase 5' },
    { label: 'Clock in / out', icon: Clock, note: 'Phase 4' },
    { label: 'Leave balance', icon: CalendarCheck, note: 'Phase 4' },
  ],
};

export default function DashboardPage() {
  const { user, company, permissions, modules } = useAuthStore();
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <PageHeader title={`${greeting}, ${user.name.split(' ')[0]}`} description={company ? company.name : 'Platform overview'} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {WIDGETS[user.role].map((w) => (
          <Card key={w.label}>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
              <CardDescription className="font-medium">{w.label}</CardDescription>
              <w.icon className="size-4 text-muted-foreground" aria-hidden />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold text-muted-foreground/60">-</p>
              <p className="mt-1 text-xs text-muted-foreground">Available in {w.note}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {company && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Subscription</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Status</span>
                <Badge variant={company.accessLevel === 'full' ? 'success' : 'destructive'}>{company.subscriptionStatus}</Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Expires</span>
                <span>{formatDate(company.planExpiresAt)}</span>
              </div>
              {user.isOwner && (
                <Link to="/company/plan" className="inline-block pt-1 text-sm font-medium text-primary hover:underline">
                  Manage plan
                </Link>
              )}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your access</CardTitle>
            <CardDescription>
              {permissions.length} permissions across {user.role === 'admin' ? 'all' : modules.length} modules
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {[...new Set(permissions.map((p) => p.split('.')[0]))].map((m) => (
              <Badge key={m} variant="secondary">
                {m}
              </Badge>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
