import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';

const type = { id: '64b000000000000000000001', name: 'Casual Leave', code: 'CL', paid: true, encashable: true };
const balances = [{ type, opening: 2, quota: 12, adjustment: 0, encashed: 0, used: 3, pending: 1, balance: 11, available: 10 }];
const request = { id: 'r1', user: { id: 'u2', name: 'Asha Rao' }, type, from: '2026-12-21', to: '2026-12-22', halfDay: '', days: 2, reason: 'Wedding', status: 'pending', levels: 1, approvals: [], createdAt: '2026-12-02' };

const mocks = vi.hoisted(() => Object.fromEntries(['mine', 'preview', 'requests', 'apply', 'cancel', 'decide', 'balances', 'updateBalance', 'calendar'].map((k) => [k, vi.fn()])));
vi.mock('@/features/leave/api', () => ({ leaveApi: mocks }));
const { default: LeavePage } = await import('@/features/leave/LeavePage');
const { NotificationBell } = await import('@/components/layout/NotificationBell');

const show = (ui) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
const signIn = (permissions, user = {}) =>
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Priya', role: 'employee', isOwner: false, ...user }, company: {}, permissions, modules: ['leave'] });

describe('leave', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok' }));
    mocks.mine.mockResolvedValue({ data: { year: 2026, label: '2026-27', balances } });
    mocks.preview.mockResolvedValue({ data: { days: 0.5, available: 10 } });
    mocks.requests.mockResolvedValue({ data: [request], meta: { page: 1, totalPages: 1, total: 1 } });
    mocks.balances.mockResolvedValue({ data: { year: 2026, label: '2026-27', current: 2026, rows: [{ user: { id: 'u2', name: 'Asha Rao' }, balances }] } });
    mocks.calendar.mockResolvedValue({ data: { holidays: [], leaves: [] } });
    signIn(['leave.view', 'leave.create']);
  });

  it('applies for half a day after showing what it takes', async () => {
    const user = userEvent.setup();
    show(<LeavePage />);
    expect(screen.queryByRole('tab', { name: 'Team requests' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Apply for leave' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('First day'), { target: { value: '2026-12-21' } });
    expect(within(dialog).getByLabelText('Last day')).toHaveValue('2026-12-21');
    await user.selectOptions(within(dialog).getByLabelText('How much of the day'), 'first');
    await user.type(within(dialog).getByLabelText('Reason'), 'Bank work');
    expect(await within(dialog).findByText(/This takes 0.5 days/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledWith({ leaveTypeId: type.id, from: '2026-12-21', to: '2026-12-21', halfDay: 'first', reason: 'Bank work' }));
  });

  it('withdraws an own request', async () => {
    const user = userEvent.setup();
    show(<LeavePage />);
    await user.click(await screen.findByRole('button', { name: /^Withdraw/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith('r1'));
  });

  it('approves, rejects with a reason and changes a balance', async () => {
    signIn(['leave.view', 'leave.approve', 'leave.edit'], { role: 'company', isOwner: true });
    const user = userEvent.setup();
    show(<LeavePage />);
    expect(screen.queryByRole('tab', { name: 'My leave' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /^Approve Asha Rao/ }));
    await waitFor(() => expect(mocks.decide).toHaveBeenCalledWith('r1', { decision: 'approved' }));
    await user.click(await screen.findByRole('button', { name: /^Reject Asha Rao/ }));
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByText('Give a reason')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Reason'), 'Year end');
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(mocks.decide).toHaveBeenLastCalledWith('r1', { decision: 'rejected', note: 'Year end' }));

    await user.click(screen.getByRole('tab', { name: 'Balances' }));
    await user.click(await screen.findByRole('button', { name: "Change Asha Rao's balance" }));
    const days = screen.getByLabelText('Days to add');
    await user.clear(days);
    await user.type(days, '-1.5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.updateBalance).toHaveBeenCalledWith('u2', { leaveTypeId: type.id, year: 2026, adjustment: -1.5, encashed: 0, note: '' }));
  });

  it('shows unread messages under the bell and marks one read when it is opened', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { data: [{ id: 'n1', title: 'Leave approved', body: '21 Dec', path: 'leave', read: false, createdAt: '2026-12-20T05:00:00Z' }], meta: { unread: 1 } } });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    show(<NotificationBell />);
    await user.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    await user.click(await screen.findByText('Leave approved'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/notifications/read', { id: 'n1' }));
    vi.restoreAllMocks();
  });
});
