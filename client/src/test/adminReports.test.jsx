import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import ReportsPage from '@/features/admin/reports/ReportsPage';

vi.mock('@/lib/download', () => ({ downloadFile: vi.fn(async () => {}) }));

const firm = (over) => ({ id: 'f1', name: 'Sharma & Associates', plan: 'Growth', subscriptionStatus: 'active', users: 4, clients: 12, openTasks: 7, tasksDone: 3, hours: 41, storageGb: 0.5, lastLoginAt: '2026-12-18T06:00:00Z', ...over });

it('shows how much each firm uses the app, page by page, and exports it', async () => {
  const get = vi.spyOn(api, 'get').mockImplementation(async (_url, { params }) => ({
    data: { data: [firm(), firm({ id: 'f2', name: 'New Firm', plan: null, lastLoginAt: null })], meta: { page: params.page, limit: 25, total: 30, totalPages: 2 } },
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  expect((await screen.findByRole('link', { name: 'Sharma & Associates' })).getAttribute('href')).toBe('/admin/companies/f1');
  const row = screen.getByRole('link', { name: 'New Firm' }).closest('tr');
  expect(within(row).getByText('No plan')).toBeInTheDocument();
  expect(within(row).getByText('Never')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /next/i }));
  await waitFor(() => expect(get.mock.calls.at(-1)).toEqual(['/admin/reports/usage', { params: { page: 2 } }]));

  await user.click(screen.getByRole('button', { name: 'Export' }));
  expect(downloadFile).toHaveBeenCalledWith('/admin/reports/usage/export', undefined, 'firm-usage.csv');
});
