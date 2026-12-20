import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { StatTiles } from '@/components/ui/stat-tiles';
import { UsageBar } from '@/components/ui/usage-bar';
import { ClockCard } from '@/features/attendance/ClockCard';
import { api } from '@/lib/api';
import { formatDate, formatDay, formatMoney } from '@/lib/utils';
import { homePathFor, useAuthStore } from '@/stores/auth';

const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

function Section({ title, to, children }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        {to && (
          <Link to={to} className="text-sm font-medium text-primary hover:underline">
            View all
          </Link>
        )}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const Rows = ({ items, empty }) =>
  items.length ? (
    <ul className="divide-y text-sm">
      {items.map(({ key, left, sub, right }) => (
        <li key={key} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
          <div className="min-w-0">
            <div className="truncate font-medium">{left}</div>
            {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
          </div>
          <div className="shrink-0 text-right">{right}</div>
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-muted-foreground">{empty}</p>
  );

const TaskRows = ({ tasks, base, today, showPeople }) => (
  <Rows
    empty="Nothing due this week."
    items={tasks.items.map((t) => ({
      key: t.id,
      left: (
        <Link to={`${base}/tasks?open=${t.id}`} className="hover:text-primary hover:underline">
          {t.title}
        </Link>
      ),
      sub: [t.client?.name, showPeople && t.assignees.map((p) => p.name).join(', ')].filter(Boolean).join(' · '),
      right: t.overdue ? <Badge variant="destructive">Overdue</Badge> : t.dueDate === today ? <Badge variant="warning">Today</Badge> : <span className="text-muted-foreground">{formatDay(t.dueDate)}</span>,
    }))}
  />
);

function tilesFor(d, go) {
  const { attendance: a, approvals: w, teamTasks, myTasks, billing } = d;
  const tasks = teamTasks || myTasks;
  const waiting = w && [w.leave && [w.leave.count, 'leave'], w.corrections != null && [w.corrections, 'attendance'], w.timesheets != null && [w.timesheets, 'timesheet']].filter(Boolean);
  const total = waiting?.reduce((sum, [n]) => sum + n, 0);
  const first = waiting?.find(([n]) => n)?.[1] || waiting?.[0]?.[1];
  const away = a && [a.leave.length && `${a.leave.length} on leave`, a.late.length && `${a.late.length} late`].filter(Boolean).join(', ');
  return [
    a && { label: 'In today', value: a.expected ? `${a.in.length} of ${a.expected}` : 'Day off', hint: away || (a.expected ? 'Nobody late or on leave' : undefined), onClick: go('attendance') },
    w && { label: 'Waiting for approval', value: total, hint: waiting.map(([n, what]) => `${n} ${what}`).join(', '), tone: total > 0 && 'text-warning', onClick: go(first) },
    tasks && { label: teamTasks ? 'Tasks due this week' : 'My tasks this week', value: tasks.dueThisWeek, hint: `${tasks.overdue} overdue`, tone: tasks.overdue > 0 && 'text-destructive', onClick: go('tasks') },
    billing && { label: 'Unpaid invoices', value: formatMoney(billing.outstanding), hint: `${formatMoney(billing.overdue)} overdue`, tone: billing.overdue > 0 && 'text-destructive', onClick: go('billing') },
  ].filter(Boolean);
}

/** Names in one line each for who is away and who has not come in. */
const AttendanceRows = ({ a }) => (
  <Rows
    empty={a.off.length ? 'A day off for everyone.' : 'Everyone is in.'}
    items={[
      ['On leave', a.leave],
      ['Not in yet', a.notIn],
      ['Late', a.late],
    ]
      .filter(([, names]) => names.length)
      .map(([label, names]) => ({ key: label, left: label, sub: names.slice(0, 8).join(', ') + (names.length > 8 ? ` and ${names.length - 8} more` : ''), right: people(names.length) }))}
  />
);

function Parts({ d, base }) {
  const navigate = useNavigate();
  const { company, user } = useAuthStore();
  const { attendance, approvals, teamTasks, myTasks, plan, leave, myLeave, holidays } = d;
  const tiles = tilesFor(d, (page) => () => navigate(`${base}/${page}`));
  return (
    <div className="space-y-4">
      {tiles.length > 0 && <StatTiles tiles={tiles} />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {myTasks && (
          <Section title="My tasks" to={`${base}/tasks`}>
            <TaskRows tasks={myTasks} base={base} today={d.today} />
          </Section>
        )}
        {teamTasks && (
          <Section title={myTasks ? 'Everyone’s tasks' : 'Tasks'} to={`${base}/tasks`}>
            <TaskRows tasks={teamTasks} base={base} today={d.today} showPeople />
          </Section>
        )}
        {approvals?.leave && (
          <Section title="Leave requests waiting" to={`${base}/leave`}>
            <Rows
              empty="No requests are waiting."
              items={approvals.leave.items.map((r) => ({ key: r.id, left: r.name, sub: `${r.type}, ${formatDay(r.from)}${r.to !== r.from ? ` to ${formatDay(r.to)}` : ''}`, right: days(r.days) }))}
            />
          </Section>
        )}
        {attendance && (
          <Section title="Who is away today" to={`${base}/attendance`}>
            <AttendanceRows a={attendance} />
          </Section>
        )}
        {leave && (
          <Section title={`My leave ${leave.label}`} to={`${base}/leave`}>
            <Rows empty="No leave types are set up yet." items={leave.balances.map((b) => ({ key: b.name, left: b.name, sub: b.pending ? `${days(b.pending)} waiting` : undefined, right: `${days(b.available)} left` }))} />
            {myLeave > 0 && <p className="mt-3 text-xs text-muted-foreground">{myLeave === 1 ? '1 request is' : `${myLeave} requests are`} waiting for approval.</p>}
          </Section>
        )}
        {holidays && (
          <Section title="Upcoming holidays">
            <Rows empty="No holidays are set for the coming months." items={holidays.map((h) => ({ key: h.date + h.name, left: h.name, right: formatDay(h.date) }))} />
          </Section>
        )}
        {plan && (
          <Section title="Plan and usage" to={user.isOwner ? '/company/plan' : undefined}>
            <div className="space-y-4">
              <p className="flex items-center justify-between text-sm">
                <Badge variant={company.accessLevel === 'full' ? 'success' : 'destructive'}>{company.subscriptionStatus}</Badge>
                {company.planExpiresAt && <span>Until {formatDate(company.planExpiresAt)}</span>}
              </p>
              <UsageBar label="Storage" used={plan.storageGb} limit={plan.storageLimit} unit=" GB" />
              <UsageBar label="Users" used={plan.users} limit={plan.userLimit} />
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user, company, modules } = useAuthStore();
  const query = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get('/dashboard').then((r) => r.data), staleTime: 0 });
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <>
      <PageHeader title={`${greeting}, ${user.name.split(' ')[0]}`} description={company?.name} />
      {!user.isOwner && modules.includes('attendance') && <ClockCard className="mb-4" />}
      <QueryState query={query} what="your dashboard">
        {({ data }) => <Parts d={data} base={homePathFor(user.role)} />}
      </QueryState>
    </>
  );
}
