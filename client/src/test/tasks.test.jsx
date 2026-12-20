import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TASK_STATUSES } from '@capms/shared';
import { placeTask } from '@/features/tasks/placeTask';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';

const ARJUN = '64b0000000000000000000a2';
const people = [{ id: 'u1', name: 'Priya', avatarUrl: '' }, { id: ARJUN, name: 'Arjun', avatarUrl: '' }];
const task = {
  id: 't1', title: 'File GSTR-3B', client: { id: 'c1', name: 'Deccan Foods' }, assignees: [people[1]], priority: 'high', status: 'todo', startDate: '', dueDate: '2026-12-20', overdue: true,
  checklist: { done: 0, total: 1 }, comments: 0, files: 0, repeats: false, canEdit: true, canDelete: true, description: 'By the 20th', steps: [{ id: 's1', text: 'Pay the tax', done: false }],
  repeat: '', repeatUntil: '', notes: [{ id: 'n1', kind: 'activity', text: 'added this task', by: 'Priya', at: '2026-12-01T05:00:00Z' }], documents: [], createdAt: '2026-12-01T05:00:00Z', createdBy: 'Priya',
};
const mocks = vi.hoisted(() => Object.fromEntries(['list', 'board', 'calendar', 'options', 'get', 'create', 'update', 'remove', 'move', 'check', 'comment', 'reschedule', 'compliance'].map((k) => [k, vi.fn()])));
vi.mock('@/features/tasks/api', async (original) => {
  const real = await original();
  const { useQuery } = await import('@tanstack/react-query');
  return { ...real, tasksApi: mocks, useTaskOptions: () => useQuery({ queryKey: ['task-options'], queryFn: mocks.options }) };
});
const { default: TasksPage } = await import('@/features/tasks/TasksPage');
const { datesOf, toEvents } = await import('@/features/tasks/CalendarPage');

const show = (at = '/tasks') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>
        <TasksPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const signIn = (permissions, modules = ['tasks', 'workboard', 'clients']) => useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Priya', role: 'employee' }, company: {}, permissions, modules });

describe('tasks', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ data: task, message: 'ok' }));
    mocks.options.mockResolvedValue({ data: { team: true, people, statuses: DEFAULT_TASK_STATUSES } });
    mocks.board.mockResolvedValue({ data: DEFAULT_TASK_STATUSES.map((s) => ({ ...s, total: s.id === 'todo' ? 1 : 0, tasks: s.id === 'todo' ? [task] : [] })) });
    mocks.list.mockResolvedValue({ data: [task], meta: { page: 1, totalPages: 1, total: 1 } });
    signIn(['tasks.view', 'tasks.create', 'tasks.assign', 'workboard.view']);
  });

  it('opens a task from the board, ticks a step, moves it and comments', async () => {
    const user = userEvent.setup();
    show();
    const column = await screen.findByRole('region', { name: 'To do' });
    await user.click(within(column).getByRole('button', { name: 'File GSTR-3B' }));
    const drawer = await screen.findByRole('dialog', { name: 'File GSTR-3B' });
    await user.click(await within(drawer).findByRole('checkbox', { name: 'Pay the tax' }));
    expect(mocks.check).toHaveBeenCalledWith('t1', 's1', true);
    await user.selectOptions(within(drawer).getByLabelText('Status'), 'review');
    expect(mocks.move).toHaveBeenCalledWith('t1', { status: 'review', afterId: null });
    await user.type(within(drawer).getByLabelText('Comment'), 'Done soon');
    await user.click(within(drawer).getByRole('button', { name: 'Comment' }));
    await waitFor(() => expect(mocks.comment).toHaveBeenCalledWith('t1', 'Done soon'));
  });

  it('adds a repeating task with people and steps', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'New task' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Title'), 'Weekly review');
    await user.selectOptions(within(dialog).getByLabelText('Assigned to'), ARJUN);
    await user.click(within(dialog).getByRole('button', { name: 'Add step' }));
    await user.type(within(dialog).getByLabelText('Step 1'), 'Look');
    await user.selectOptions(within(dialog).getByLabelText('Repeats'), 'weekly');
    await user.click(within(dialog).getByRole('button', { name: 'Add task' }));
    expect(await within(dialog).findByText('A repeating task needs a due date')).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText('Due date'), '2026-12-25');
    await user.click(within(dialog).getByRole('button', { name: 'Add task' }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ title: 'Weekly review', assigneeIds: [ARJUN], checklist: [{ text: 'Look', done: false }], repeat: 'weekly', dueDate: '2026-12-25' })));
  });

  it('opens from a link, and shows the list without the board module', async () => {
    signIn(['tasks.view'], ['tasks']);
    mocks.get.mockResolvedValue({ data: { ...task, canEdit: false, canDelete: false } });
    show('/tasks?open=t1');
    const drawer = await screen.findByRole('dialog', { name: 'File GSTR-3B' });
    expect(within(drawer).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(mocks.board).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'New task' })).not.toBeInTheDocument();
  });

  it('counts compliance tasks before adding them', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { data: [{ id: '64b000000000000000000001', name: 'A', code: 'C1' }, { id: '64b000000000000000000002', name: 'B', code: 'C2' }] } });
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Compliance tasks' }));
    const dialog = screen.getByRole('dialog');
    await user.click(await within(dialog).findByRole('checkbox', { name: 'All 2 shown' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'GSTR-9 annual return' }));
    const [from, to] = [within(dialog).getByLabelText('Due from'), within(dialog).getByLabelText('Due until')];
    await user.clear(from);
    await user.type(from, '2026-04-01');
    await user.clear(to);
    await user.type(to, '2027-03-31');
    await user.click(await within(dialog).findByRole('button', { name: 'Add 2 tasks' }));
    await waitFor(() => expect(mocks.compliance).toHaveBeenCalledWith(expect.objectContaining({ templates: ['gstr9'], from: '2026-04-01', to: '2027-03-31' })));
    vi.restoreAllMocks();
  });
});

describe('placing a dragged task', () => {
  const lists = { todo: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], done: [{ id: 'x' }] };
  const ids = (l) => l.map((t) => t.id).join('');
  it('works within a column, across columns and onto an empty spot', () => {
    const down = placeTask(lists, 'a', 'c');
    expect([ids(down.lists.todo), down.afterId]).toEqual(['bca', 'c']);
    const up = placeTask(lists, 'c', 'a');
    expect([ids(up.lists.todo), up.afterId]).toEqual(['cab', null]);
    const over = placeTask(lists, 'b', 'x');
    expect([ids(over.lists.todo), ids(over.lists.done), over.column, over.afterId]).toEqual(['ac', 'bx', 'done', null]);
    const end = placeTask(lists, 'b', 'done');
    expect([ids(end.lists.done), end.afterId]).toEqual(['xb', 'x']);
    expect(placeTask(lists, 'b', 'b').moved).toBe(false);
  });
});

describe('calendar events', () => {
  it('ends the day after the due date and shades days off', () => {
    const [t, h, l] = toEvents(
      { tasks: [{ ...task, startDate: '2026-12-18' }], holidays: [{ date: '2026-12-25', name: 'Christmas' }], leaves: [{ id: 'l1', user: { name: 'Arjun' }, from: '2026-12-21', to: '2026-12-22', halfDay: '' }] },
      DEFAULT_TASK_STATUSES,
      'priority',
    );
    expect(t).toMatchObject({ start: '2026-12-18', end: '2026-12-21', editable: true, backgroundColor: '#b45309' });
    expect(h).toMatchObject({ display: 'background', title: 'Christmas' });
    expect(l).toMatchObject({ display: 'background', end: '2026-12-23', title: 'Arjun on leave' });
  });
  it('reads the new dates back', () => {
    expect(datesOf({ startStr: '2026-12-22', endStr: '2026-12-23' }, { startDate: '' }, false)).toEqual({ startDate: '', dueDate: '2026-12-22' });
    expect(datesOf({ startStr: '2026-12-22', endStr: '' }, { startDate: '2026-12-20' }, false)).toEqual({ startDate: '2026-12-22', dueDate: '2026-12-22' });
    expect(datesOf({ startStr: '2026-12-20', endStr: '2026-12-24' }, { startDate: '' }, true)).toEqual({ startDate: '2026-12-20', dueDate: '2026-12-23' });
  });
});
