import { ADJUSTMENTS } from '@capms/shared';
import { formatMoney } from '@/lib/utils';

function Side({ title, rows, total }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <dl className="space-y-1 text-sm">
        {rows.map(([label, amount, hint], i) => (
          <div key={`${label}${i}`} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">
              {label}
              {hint && <span className="block text-xs">{hint}</span>}
            </dt>
            <dd className="tabular-nums">{formatMoney(amount)}</dd>
          </div>
        ))}
        {!rows.length && <p className="text-muted-foreground">None</p>}
        <div className="flex justify-between gap-3 border-t pt-1 font-medium">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatMoney(total)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** What a payslip is made of. Also used for what a salary would come to. */
export function Breakdown({ slip }) {
  const extras = (deduct) => (slip.adjustments || []).filter((a) => Boolean(ADJUSTMENTS[a.kind].deduct) === deduct).map((a) => [a.label, a.amount]);
  return (
    <div className="space-y-4">
      <div className="grid gap-6 sm:grid-cols-2">
        <Side title="Earnings" rows={[...slip.earnings.map((e) => [e.name, e.amount, e.full !== e.amount && `of ${formatMoney(e.full)}`]), ...extras(false)]} total={slip.earned + slip.extra} />
        <Side title="Deductions" rows={[...slip.deductions.map((d) => [d.name, d.amount]), ...extras(true)]} total={slip.deducted} />
      </div>
      <p className="flex justify-between rounded-md bg-muted/50 px-3 py-2 font-semibold">
        <span>Net pay</span>
        <span className="tabular-nums">{formatMoney(slip.net)}</span>
      </p>
      {slip.employer.length > 0 && <p className="text-xs text-muted-foreground">Paid by the employer on top: {slip.employer.map((e) => `${e.name} ${formatMoney(e.amount)}`).join(', ')}.</p>}
    </div>
  );
}
