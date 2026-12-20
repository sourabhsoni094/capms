import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMoney } from '@/lib/utils';
import { compactMoney, monthLabel } from './format';

const tick = { fill: 'hsl(var(--muted-foreground))', fontSize: 12 };

function MonthTooltip({ active, payload, currency, current }) {
  if (!active || !payload?.length) return null;
  const { month, collected, refunded, net } = payload[0].payload;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="text-muted-foreground">
        {monthLabel(month, true)}
        {month === current && ' so far'}
      </p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatMoney(net, currency)}</p>
      {refunded > 0 && (
        <p className="mt-0.5 tabular-nums text-muted-foreground">
          {formatMoney(collected, currency)} collected, {formatMoney(refunded, currency)} refunded
        </p>
      )}
    </div>
  );
}

/** Net revenue per month, one series. The same numbers are in the table view beside it. */
export default function RevenueChart({ months, currency }) {
  return (
    <div className="h-64" role="img" aria-label="Column chart of net revenue per month. Use the Table button for the numbers.">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={months} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="month" tickFormatter={(m) => monthLabel(m)} tick={tick} tickLine={false} axisLine={false} minTickGap={8} />
          <YAxis tickFormatter={(v) => compactMoney(v, currency)} tick={tick} tickLine={false} axisLine={false} width={56} />
          <ReferenceLine y={0} stroke="hsl(var(--border))" />
          <Tooltip content={<MonthTooltip currency={currency} current={months.at(-1).month} />} cursor={{ fill: 'hsl(var(--muted))', stroke: 'none' }} isAnimationActive={false} />
          <Bar dataKey="net" fill="hsl(var(--primary))" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
