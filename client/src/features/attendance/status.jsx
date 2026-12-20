import { ATTENDANCE_STATUS, formatMinutes } from '@capms/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useSettingsStore } from '@/stores/settings';

const VARIANT = { present: 'success', half_day: 'warning', absent: 'destructive', leave: 'default', holiday: 'secondary', week_off: 'secondary' };

/** Cell colours for the register. The letter always says the same thing as the colour. */
export const CELL_TONE = {
  present: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  half_day: 'bg-warning/20 text-amber-700 dark:text-amber-400',
  absent: 'bg-destructive/15 text-destructive',
  leave: 'bg-primary/10 text-primary',
  holiday: 'bg-secondary text-muted-foreground',
  week_off: 'text-muted-foreground',
};

export const StatusBadge = ({ status }) => <Badge variant={VARIANT[status]}>{ATTENDANCE_STATUS[status].label}</Badge>;

/** "Present, 09:31 to 18:40, 9h 09m, late by 0h 12m" */
export function describeDay(cell) {
  if (!cell.status) return 'Nothing recorded';
  const parts = [ATTENDANCE_STATUS[cell.status].label];
  if (cell.leave) parts.push(`${cell.leave.code} leave${cell.leave.days < 1 ? ', half day' : ''}`);
  if (cell.holiday) parts.push(cell.holiday);
  if (cell.clockIn) parts.push(cell.clockOut ? `${cell.clockIn} to ${cell.clockOut}` : `in at ${cell.clockIn}`);
  if (cell.workedMinutes) parts.push(formatMinutes(cell.workedMinutes));
  if (cell.late) parts.push(`late by ${formatMinutes(cell.lateMinutes)}`);
  if (cell.autoClosed) parts.push('clocked out automatically');
  return parts.join(', ');
}

/** The current month ("yyyy-mm") in the platform time zone. */
export const thisMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: useSettingsStore.getState().timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).slice(0, 7);

const shiftMonth = (month, by) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const monthName = (month) => new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));

/** Stops at the current month unless `future` is set. */
export function MonthNav({ month, onChange, future }) {
  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" onClick={() => onChange(shiftMonth(month, -1))} aria-label="Previous month">
        <ChevronLeft />
      </Button>
      <span className="min-w-36 text-center text-sm font-medium" aria-live="polite">
        {monthName(month)}
      </span>
      <Button variant="outline" size="icon" onClick={() => onChange(shiftMonth(month, 1))} disabled={!future && month >= thisMonth()} aria-label="Next month">
        <ChevronRight />
      </Button>
    </div>
  );
}
