import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';

const entry = { id: 'e1', date: '2026-12-14', hours: 2.5, billable: true, billed: false, notes: 'Vouching', client: { id: 'c1', name: 'Deccan Foods' }, task: null };
const week = (over = {}) => ({ data: { start: '2026-12-14', today: '2026-12-16', status: 'draft', note: '', entries: [entry], hours: 2.5, billableHours: 2.5, ...over } });
const mocks = vi.hoisted(() => Object.fromEntries(['week', 'add', 'update', 'remove', 'submit', 'recall', 'sheets', 'decide', 'reopen', 'report'].map((k) => [k, vi.fn()])));
vi.mock('@/features/timesheet/api', async (original) => ({ ...(await original()), timesheetApi: mocks }));
const { default: TimesheetPage } = await import('@/features/timesheet/TimesheetPage');

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/timesheet?week=2026-12-16']}>
        <TimesheetPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const SELF = ['timesheet.view', 'timesheet.create', 'timesheet.edit'];
const signIn = (permissions) => useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Priya', role: 'employee' }, company: {}, permissions, modules: ['timesheet'] });

describe('timesheet', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok', data: null }));
    mocks.week.mockResolvedValue(week());
    mocks.sheets.mockResolvedValue({ data: [{ id: 's1', user: { id: 'u2', name: 'Arjun' }, start: '2026-12-14', status: 'submitted', hours: 2.5, billableHours: 2.5 }], meta: { page: 1, totalPages: 1, total: 1 } });
    mocks.report.mockResolvedValue({ data: { by: 'employee', rows: [{ id: 'u2', name: 'Arjun', hours: 10, billableHours: 7, capacityHours: 35, utilisation: 20 }], total: { hours: 10, billableHours: 7, capacityHours: 35, utilisation: 20 } } });
    signIn(SELF);
  });

  it('logs hours on a past day and sends the week', async () => {
    const user = userEvent.setup();
    show();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(await screen.findByText('Deccan Foods')).toBeInTheDocument();
    expect(mocks.week).toHaveBeenCalledWith('2026-12-14');
    // Monday to Wednesday only: the rest of the week has not come yet.
    const buttons = screen.getAllByRole('button', { name: /^Log hours for/ });
    expect(buttons).toHaveLength(3);
    await user.click(buttons[1]);
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Hours'), '1.1');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(/Use quarter hours/)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Hours'));
    await user.type(within(dialog).getByLabelText('Hours'), '1.5');
    await user.type(within(dialog).getByLabelText('What you did'), 'Training');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.add).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-15', hours: 1.5, notes: 'Training', billable: false })));
    await user.click(await screen.findByRole('button', { name: 'Send for approval' }));
    expect(mocks.submit).toHaveBeenCalledWith('2026-12-14');
  });

  it('cannot be changed while it waits', async () => {
    mocks.week.mockResolvedValue(week({ status: 'submitted' }));
    show();
    expect(await screen.findByRole('button', { name: 'Take back' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Log|Change|Delete)/ })).not.toBeInTheDocument();
  });

  it('lets a manager send a week back and read the report', async () => {
    signIn([...SELF, 'timesheet.approve']);
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('tab', { name: 'Team weeks' }));
    await user.click(await screen.findByRole('button', { name: 'Arjun' }));
    await user.click(await screen.findByRole('button', { name: 'Send back' }));
    const ask = screen.getAllByRole('dialog').at(-1);
    await user.type(within(ask).getByLabelText('Reason'), 'Add notes');
    await user.click(within(ask).getByRole('button', { name: 'Send back' }));
    await waitFor(() => expect(mocks.decide).toHaveBeenCalledWith('s1', { decision: 'rejected', note: 'Add notes' }));
    await user.click(screen.getByRole('tab', { name: 'Reports' }));
    expect(await screen.findAllByText('20%')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
  });
});
