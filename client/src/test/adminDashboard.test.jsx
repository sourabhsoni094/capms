import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminDashboardPage from '@/features/admin/dashboard/AdminDashboardPage';
import CompaniesPage from '@/features/admin/companies/CompaniesPage';
import { compactMoney, monthLabel } from '@/features/admin/dashboard/format';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';

const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, collected: 0, refunded: 0, net: 0 }));
months[11] = { month: '2026-12', collected: 125000, refunded: 5000, net: 120000 };
const FULL = {
  companies: { total: 12, suspended: 1, unverified: 2, active: 7, trial: 2, expired: 1, cancelled: 0, newThisMonth: 3, newLastMonth: 1 },
  plans: [{ id: 'p1', name: 'Starter', firms: 6, trial: 2 }, { id: 'p2', name: 'Enterprise', firms: 3, trial: 0 }],
  expiring: { total: 1, items: [{ id: 'c1', name: 'Iyer & Co', plan: 'Starter', trial: true, expiresAt: new Date(Date.now() + 3 * 86_400_000).toISOString() }] },
  revenue: { currency: 'INR', months, total: { collected: 125000, refunded: 5000, net: 120000 }, otherCurrencies: [{ currency: 'USD', net: 50 }] },
  recentPayments: [{ id: 'x', companyName: 'Sharma', planName: 'Starter', total: 1178.82, currency: 'INR', status: 'failed', createdAt: '2026-12-18T06:00:00Z' }],
};
let get;

function open(data, Page = AdminDashboardPage, path = '/') {
  get = vi.spyOn(api, 'get').mockImplementation(async (url) => ({ data: url === '/admin/dashboard' ? { data } : { data: [], meta: { total: 0, page: 1, totalPages: 1 } } }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'a', name: 'Asha Rao', role: 'admin' }, permissions: ['audit_log.view'], modules: [] }));

describe('admin dashboard', () => {
  it('shows totals that link to the matching list', async () => {
    open(FULL);
    const active = await screen.findByRole('link', { name: /active subscriptions/i });
    expect(active).toHaveTextContent('7plus 2 on trial');
    expect(active).toHaveAttribute('href', '/admin/companies?subscription=active');
    expect(screen.getByText('1 suspended, 2 unverified')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Iyer & Co' })).toHaveAttribute('href', '/admin/companies/c1');
    expect(screen.getByText('Failed')).toBeInTheDocument();
  });

  it('offers the revenue numbers as a table and mentions other currencies', async () => {
    const user = open(FULL);
    expect(await screen.findByText(/\$50 in other currencies/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Table' }));
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(13);
    expect(rows[1]).toHaveTextContent('Dec 2026₹1,25,000₹5,000₹1,20,000');
  });

  it('shows only the parts the person may see', async () => {
    open({ ...FULL, revenue: null, recentPayments: null });
    expect(await screen.findByText('Firms by plan')).toBeInTheDocument();
    expect(screen.queryByText('Monthly revenue')).not.toBeInTheDocument();
  });

  it('falls back to the access list, and has plain empty states', async () => {
    open({ companies: null, plans: null, expiring: null, revenue: null, recentPayments: null });
    expect(await screen.findByText('audit log')).toBeInTheDocument();
  });

  it('opens Companies already filtered from a link', async () => {
    open(null, CompaniesPage, '/admin/companies?subscription=expired');
    expect(screen.getByLabelText('Filter by subscription')).toHaveValue('expired');
    expect(get).toHaveBeenCalledWith('/admin/companies', { params: expect.objectContaining({ subscription: 'expired' }) });
  });

  it('labels the axes', () => {
    expect(['2026-12', '2027-01'].map((m) => monthLabel(m))).toEqual(['Dec', 'Jan 27']);
    expect([0, 900, 50_000, 165_000, 30_000_000, -5_000].map((n) => compactMoney(n, 'INR'))).toEqual(['₹0', '₹900', '₹50K', '₹1.65L', '₹3Cr', '-₹5K']);
    expect(compactMoney(1_200_000, 'USD')).toBe('$1.2M');
  });
});
