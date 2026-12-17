import { CreditCard } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { formatDate } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';

/** Reachable even on billing-only access. Plan listing + Razorpay checkout land in Phase 2. */
export default function PlanPage() {
  const company = useAuthStore((s) => s.company);
  return (
    <>
      <PageHeader title="Plan & billing" description="Your subscription, usage and payment history." />
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">Current subscription</CardTitle>
          <CardDescription>{company?.name}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-6 text-sm">
          <div>
            <p className="text-muted-foreground">Status</p>
            <Badge variant={company?.accessLevel === 'full' ? 'success' : 'destructive'} className="mt-1">
              {company?.subscriptionStatus}
            </Badge>
          </div>
          <div>
            <p className="text-muted-foreground">Expires</p>
            <p className="mt-1 font-medium">{formatDate(company?.planExpiresAt)}</p>
          </div>
        </CardContent>
      </Card>
      <EmptyState
        icon={CreditCard}
        title="Plan checkout is coming in Phase 2"
        description="Plan listing, Razorpay checkout, upgrades, renewals and receipts will appear here."
      />
    </>
  );
}
