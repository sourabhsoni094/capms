import { Badge } from '@/components/ui/badge';

const STATUS = {
  active: ['Active', 'success'],
  suspended: ['Suspended', 'destructive'],
  pending_verification: ['Unverified', 'warning'],
};

const SUBSCRIPTION = {
  active: ['Active', 'success'],
  trial: ['Trial', 'default'],
  expired: ['Expired', 'destructive'],
  cancelled: ['Cancelled', 'secondary'],
  none: ['No plan', 'secondary'],
};

export function CompanyStatusBadge({ status }) {
  const [label, variant] = STATUS[status] || [status, 'secondary'];
  return <Badge variant={variant}>{label}</Badge>;
}

/** Subscription badge; flags "in grace / billing only" when status says active but access lapsed. */
export function SubscriptionBadge({ status, accessLevel }) {
  const [label, variant] = SUBSCRIPTION[status] || [status, 'secondary'];
  if (['active', 'trial'].includes(status) && accessLevel === 'billing_only') return <Badge variant="destructive">Lapsed</Badge>;
  return <Badge variant={variant}>{label}</Badge>;
}

export function daysUntil(date) {
  if (!date) return null;
  return Math.ceil((new Date(date) - Date.now()) / 86_400_000);
}

export function ExpiryText({ date }) {
  const d = daysUntil(date);
  if (d === null) return <span className="text-muted-foreground">-</span>;
  const formatted = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(date));
  if (d < 0) return <span className="text-destructive">{formatted} ({-d}d ago)</span>;
  if (d <= 14) return <span className="text-amber-600 dark:text-amber-400">{formatted} ({d}d left)</span>;
  return <span>{formatted}</span>;
}
