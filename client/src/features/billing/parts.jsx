import { INVOICE_STATUS } from '@capms/shared';
import { Badge } from '@/components/ui/badge';

const VARIANT = { draft: 'secondary', unpaid: 'default', part: 'warning', overdue: 'destructive', paid: 'success', cancelled: 'outline' };
export const InvoiceBadge = ({ state }) => <Badge variant={VARIANT[state]}>{INVOICE_STATUS[state]}</Badge>;

/** Always with paise, for figures that stand under each other. */
export const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n || 0);

/** The sums at the foot of an invoice. rows: [label, amount, bold]. */
export const Sums = ({ rows }) => (
  <dl className="ml-auto w-full max-w-xs space-y-1.5 text-sm">
    {rows.map(([label, amount, bold]) => (
      <div key={label} className={bold ? 'flex justify-between gap-4 border-t pt-1.5 text-base font-semibold' : 'flex justify-between gap-4'}>
        <dt className={bold ? undefined : 'text-muted-foreground'}>{label}</dt>
        <dd className="tabular-nums">{money(amount)}</dd>
      </div>
    ))}
  </dl>
);
