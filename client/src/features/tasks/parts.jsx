import { TASK_PRIORITIES } from '@capms/shared';
import { CalendarClock, CheckSquare, MessageSquare, Paperclip, Repeat } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { cn, formatDay } from '@/lib/utils';

/** Each is readable under white text, and tells apart on light and dark pages. */
export const COLOURS = { slate: '#475569', blue: '#2563eb', amber: '#b45309', violet: '#7c3aed', rose: '#e11d48', green: '#15803d' };
export const COLOUR_NAMES = { slate: 'Grey', blue: 'Blue', amber: 'Amber', violet: 'Violet', rose: 'Red', green: 'Green' };
export const PRIORITY_COLOURS = { low: 'slate', normal: 'blue', high: 'amber', urgent: 'rose' };
const PRIORITY_VARIANT = { low: 'secondary', high: 'warning', urgent: 'destructive' };

export const PriorityBadge = ({ priority }) => (priority === 'normal' ? null : <Badge variant={PRIORITY_VARIANT[priority]}>{TASK_PRIORITIES[priority]}</Badge>);

export function StatusLabel({ status, statuses }) {
  const s = statuses.find((x) => x.id === status);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="size-2 rounded-full" style={{ backgroundColor: COLOURS[s?.colour] || COLOURS.slate }} aria-hidden />
      {s?.name || status}
    </span>
  );
}

export function DueDate({ task }) {
  if (!task.dueDate) return null;
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap', task.overdue && 'font-medium text-destructive')}>
      <CalendarClock className="size-3.5" aria-hidden />
      {formatDay(task.dueDate)}
      {task.overdue && <span className="sr-only">, overdue</span>}
    </span>
  );
}

export function People({ people, max = 3 }) {
  if (!people.length) return null;
  return (
    <span className="flex -space-x-2" title={people.map((p) => p.name).join(', ')}>
      <span className="sr-only">Assigned to {people.map((p) => p.name).join(', ')}</span>
      {people.slice(0, max).map((p) => (
        <span key={p.id} className="rounded-full ring-2 ring-card" aria-hidden>
          <Avatar name={p.name} src={p.avatarUrl} className="size-6 text-[10px]" />
        </span>
      ))}
      {people.length > max && <span className="flex size-6 items-center justify-center rounded-full bg-muted text-[10px] ring-2 ring-card" aria-hidden>+{people.length - max}</span>}
    </span>
  );
}

/** Small counters: steps, comments, files, repeat. */
export function TaskCounts({ task }) {
  const items = [
    [CheckSquare, task.checklist.total > 0 && `${task.checklist.done}/${task.checklist.total}`, 'steps done'],
    [MessageSquare, task.comments, 'comments'],
    [Paperclip, task.files, 'files'],
  ];
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground">
      {items.map(
        ([Icon, value, label]) =>
          Boolean(value) && (
            <span key={label} className="inline-flex items-center gap-1">
              <Icon className="size-3.5" aria-hidden /> {value} <span className="sr-only">{label}</span>
            </span>
          ),
      )}
      {task.repeats && <Repeat className="size-3.5" aria-label="Repeats" />}
    </span>
  );
}
