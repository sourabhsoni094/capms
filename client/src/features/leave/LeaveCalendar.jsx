import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { daysInMonth, HALF_DAYS, weekdayOf, WEEKDAYS } from '@capms/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { MonthNav, thisMonth } from '@/features/attendance/status';
import { cn, formatDay } from '@/lib/utils';
import { leaveApi } from './api';

const about = (l) => [l.user.name, l.code, l.halfDay && HALF_DAYS[l.halfDay].toLowerCase(), l.status === 'pending' && 'waiting'].filter(Boolean).join(', ');

/** Who is away this month: a grid on wide screens and a list on phones. */
export function LeaveCalendar() {
  const [month, setMonth] = useState(thisMonth);
  const days = daysInMonth(month);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['leave', 'calendar', month], queryFn: () => leaveApi.calendar(days[0], days.at(-1)), placeholderData: keepPreviousData });
  if (isLoading) return <Skeleton className="h-96" />;
  if (isError) return <EmptyState title="Could not load the calendar" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  const { leaves, holidays } = data.data;
  const holidayOn = Object.fromEntries(holidays.map((h) => [h.date, h.name]));
  const awayOn = (day) => leaves.filter((l) => l.from <= day && l.to >= day);
  const busy = days.filter((d) => holidayOn[d] || awayOn(d).length);

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <MonthNav month={month} onChange={setMonth} future />
        <div className="hidden grid-cols-7 gap-2 md:grid">
          {WEEKDAYS.map((d) => (
            <div key={d} className="text-center text-xs font-medium text-muted-foreground">
              {d.slice(0, 3)}
            </div>
          ))}
          {days.map((d, i) => (
            <div key={d} style={i === 0 ? { gridColumnStart: weekdayOf(d) + 1 } : undefined} className={cn('min-h-24 min-w-0 space-y-1 rounded-md border p-2 text-xs', holidayOn[d] && 'bg-muted/60')}>
              <span>{Number(d.slice(8))}</span>
              {holidayOn[d] && <p className="truncate font-medium text-muted-foreground" title={holidayOn[d]}>{holidayOn[d]}</p>}
              {awayOn(d).map((l) => (
                <p key={l.id} title={about(l)} className={cn('truncate rounded px-1.5 py-0.5 font-medium', l.status === 'pending' ? 'border border-dashed border-primary/50 text-primary' : 'bg-primary/10 text-primary')}>
                  {l.user.name}
                </p>
              ))}
            </div>
          ))}
        </div>
        <ul className="divide-y text-sm md:hidden">
          {busy.map((d) => (
            <li key={d} className="py-2">
              <p className="font-medium">
                {formatDay(d)}, {WEEKDAYS[weekdayOf(d)]}
              </p>
              {holidayOn[d] && <p className="text-muted-foreground">Holiday: {holidayOn[d]}</p>}
              {awayOn(d).map((l) => (
                <p key={l.id}>{about(l)}</p>
              ))}
            </li>
          ))}
        </ul>
        {busy.length === 0 && <p className="text-sm text-muted-foreground md:hidden">Nobody is away this month.</p>}
        {leaves.some((l) => l.status === 'pending') && <p className="hidden text-xs text-muted-foreground md:block">A dashed border marks leave that is not approved yet.</p>}
      </CardContent>
    </Card>
  );
}
