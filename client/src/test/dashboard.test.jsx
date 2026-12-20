import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (original) => ({ ...(await original()), api: { get } }));
const { default: DashboardPage } = await import('@/features/dashboard/DashboardPage');

const NONE = { today: '2026-12-01', attendance: null, approvals: null, teamTasks: null, myTasks: null, billing: null, plan: null, leave: null, myLeave: null, holidays: null };
const task = { id: 't1', title: 'GSTR-3B', client: { name: 'Deccan' }, assignees: [{ id: 'u2', name: 'Arjun' }], dueDate: '2026-11-30', overdue: true };
const show = (data, user) => {
  get.mockResolvedValue({ data: { data: { ...NONE, ...data } } });
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Rajesh Sharma', ...user }, company: { name: 'Sharma', accessLevel: 'full', subscriptionStatus: 'active', planExpiresAt: '2027-01-01T00:00:00Z' }, permissions: [], modules: [] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
beforeEach(() => get.mockReset());

it('shows the owner the firm at a glance', async () => {
  show(
    {
      attendance: { in: ['A', 'B'], late: ['B'], leave: ['C'], off: [], notIn: ['D'], expected: 4 },
      approvals: { leave: { count: 2, items: [{ id: 'r1', name: 'Neha', type: 'Casual leave', from: '2026-12-03', to: '2026-12-04', days: 2 }] }, corrections: 1, timesheets: 0 },
      teamTasks: { overdue: 1, dueToday: 0, dueThisWeek: 3, items: [task] },
      billing: { outstanding: 50000, overdue: 1200 },
      plan: { storageGb: 1, storageLimit: 10, users: 4, userLimit: 10 },
    },
    { role: 'company', isOwner: true },
  );
  expect(await screen.findByText('2 of 4')).toBeInTheDocument();
  expect(screen.getByText('2 leave, 1 attendance, 0 timesheet')).toBeInTheDocument();
  expect(screen.getByText('₹50,000')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'GSTR-3B' })).toHaveAttribute('href', '/company/tasks?open=t1');
  expect(screen.getByRole('meter', { name: 'Storage' })).toBeInTheDocument();
  expect(screen.getByText('Who is away today')).toBeInTheDocument();
});

it('shows an employee their own day only', async () => {
  show({ myTasks: { overdue: 0, dueToday: 0, dueThisWeek: 0, items: [] }, leave: { label: '2026-27', balances: [{ name: 'Casual leave', available: 7.5, pending: 1 }] }, myLeave: 1, holidays: [{ date: '2026-12-25', name: 'Christmas' }] }, { role: 'employee' });
  expect(await screen.findByText('7.5 days left')).toBeInTheDocument();
  expect(screen.getByText('Christmas')).toBeInTheDocument();
  expect(screen.getByText('Nothing due this week.')).toBeInTheDocument();
  for (const text of ['In today', 'Waiting for approval', 'Unpaid invoices', 'Plan and usage']) expect(screen.queryByText(text)).not.toBeInTheDocument();
});
