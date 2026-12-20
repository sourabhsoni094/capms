import { useState } from 'react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';
import FullCalendar from '@fullcalendar/react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { addDays, HALF_DAYS, TASK_PRIORITIES } from '@capms/shared';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/form-controls';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { errorMessage } from '@/lib/api';
import { initials, todayKey } from '@/lib/utils';
import { tasksApi, useRefreshTasks, useTaskOptions } from './api';
import { COLOURS, PRIORITY_COLOURS } from './parts';
import { TaskDrawer } from './TaskDrawer';
import { TaskFilters, useTaskFilters } from './TaskFilters';
import { TaskFormDialog } from './TaskFormDialog';

/** Tasks, holidays and leave as calendar events. Days end the day after, as FullCalendar wants. */
export function toEvents({ tasks, holidays, leaves }, statuses, colourBy) {
  const colourOf = (t) => COLOURS[colourBy === 'priority' ? PRIORITY_COLOURS[t.priority] : statuses.find((s) => s.id === t.status)?.colour] || COLOURS.slate;
  return [
    ...tasks.map((t) => ({
      id: t.id, title: t.title, start: t.startDate || t.dueDate, end: addDays(t.dueDate, 1), allDay: true, editable: t.canEdit, backgroundColor: colourOf(t), borderColor: colourOf(t), textColor: '#fff', extendedProps: { task: t },
    })),
    ...holidays.map((h) => ({ id: `h-${h.date}-${h.name}`, title: h.name, start: h.date, allDay: true, display: 'background', classNames: 'cal-holiday' })),
    ...leaves.map((l) => ({
      id: `l-${l.id}`, title: `${l.user.name} on leave${l.halfDay ? `, ${HALF_DAYS[l.halfDay].toLowerCase()}` : ''}`, start: l.from, end: addDays(l.to, 1), allDay: true, display: 'background', classNames: 'cal-leave',
    })),
  ];
}

/** The task's new dates after an event was dragged or resized. */
export function datesOf(event, task, resized) {
  const dueDate = event.endStr ? addDays(event.endStr, -1) : event.startStr;
  return { startDate: task.startDate || (resized && event.startStr !== dueDate) ? event.startStr : '', dueDate };
}

function EventContent({ event }) {
  const { task } = event.extendedProps;
  if (!task) return <span className="block truncate px-1 text-xs">{event.title}</span>;
  return (
    <span className="flex min-w-0 items-center gap-1 px-1 text-xs">
      {task.assignees[0] && (
        <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-white/25 text-[8px] font-semibold" title={task.assignees.map((a) => a.name).join(', ')}>
          {initials(task.assignees[0].name)}
        </span>
      )}
      <span className="truncate">
        {task.title}
        {task.client && ` · ${task.client.name}`}
      </span>
    </span>
  );
}

export default function CalendarPage() {
  const { can } = usePermission();
  const refresh = useRefreshTasks();
  const state = useTaskFilters();
  const optionsQuery = useTaskOptions();
  const [status, setStatus] = useState('');
  const [colourBy, setColourBy] = useState('status');
  const [range, setRange] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(null);
  const params = { ...range, ...state.params, ...(status && { status }) };
  const { data, isError } = useQuery({ queryKey: ['tasks', 'calendar', params], queryFn: () => tasksApi.calendar(params), enabled: Boolean(range), placeholderData: keepPreviousData });

  const onMoved = async ({ event, revert }, resized) => {
    try {
      toast.success((await tasksApi.reschedule(event.id, datesOf(event, event.extendedProps.task, resized))).message);
      refresh();
    } catch (err) {
      revert();
      toast.error(errorMessage(err));
    }
  };
  return (
    <QueryState query={optionsQuery} what="the calendar" className="h-96">
      {({ data: options }) => {
        const legend = colourBy === 'priority' ? Object.entries(TASK_PRIORITIES).map(([id, name]) => ({ id, name, colour: PRIORITY_COLOURS[id] })) : options.statuses;
        return (
          <>
            <PageHeader title="Task calendar" description="Tasks by due date. Holidays and approved leave are shaded." />
            <TaskFilters state={state} options={options}>
              <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All statuses</option>
                <option value="open">All open</option>
                <option value="overdue">Overdue</option>
                {options.statuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Select aria-label="Colour by" value={colourBy} onChange={(e) => setColourBy(e.target.value)}>
                <option value="status">Colour by status</option>
                <option value="priority">Colour by priority</option>
              </Select>
            </TaskFilters>
            {isError && <p className="mb-3 text-sm text-destructive">Could not load the tasks. Change the month or try again later.</p>}
            <Card>
              <CardContent className="pt-6">
                <FullCalendar
                  plugins={[dayGridPlugin, listPlugin, interactionPlugin]}
                  initialView={window.innerWidth < 640 ? 'listMonth' : 'dayGridMonth'}
                  headerToolbar={{ left: 'prev,next today', center: 'title', right: 'dayGridMonth,dayGridWeek,dayGridDay,listMonth' }}
                  buttonText={{ today: 'Today', month: 'Month', week: 'Week', day: 'Day', list: 'List' }}
                  locale="en-IN"
                  timeZone="UTC"
                  now={todayKey()}
                  height="auto"
                  dayMaxEvents={4}
                  noEventsContent="No tasks"
                  events={data ? toEvents(data.data, options.statuses, colourBy) : []}
                  eventContent={EventContent}
                  // Only the days on screen are loaded.
                  datesSet={(e) => setRange({ from: e.startStr.slice(0, 10), to: addDays(e.endStr.slice(0, 10), -1) })}
                  eventClick={({ event }) => event.extendedProps.task && setOpenId(event.id)}
                  eventInteractive
                  eventResizableFromStart
                  eventDrop={(e) => onMoved(e, false)}
                  eventResize={(e) => onMoved(e, true)}
                  selectable={can('tasks.create')}
                  select={(e) => {
                    const last = addDays(e.endStr, -1);
                    setAdding({ startDate: e.startStr === last ? '' : e.startStr, dueDate: last });
                  }}
                />
                <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {legend.map((s) => (
                    <li key={s.id} className="flex items-center gap-1.5">
                      <span className="size-2.5 rounded-sm" style={{ backgroundColor: COLOURS[s.colour] }} aria-hidden /> {s.name}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            {openId && <TaskDrawer key={openId} id={openId} options={options} onClose={() => setOpenId(null)} />}
            {adding && <TaskFormDialog options={options} defaults={adding} onClose={() => setAdding(null)} />}
          </>
        );
      }}
    </QueryState>
  );
}
