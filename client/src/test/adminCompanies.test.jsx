import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_PERMISSION_LIST } from '@capms/shared';
import { useAuthStore } from '@/stores/auth';

const company = {
  id: 'c1', name: 'Iyer Patel & Co', email: 'owner@iyerpatel.test', phone: '', city: 'Bengaluru', status: 'active',
  plan: { id: 'p2', name: 'Professional', modules: ['clients', 'billing'], priceMonthly: 2499, priceYearly: 24990, currency: 'INR' },
  subscriptionStatus: 'active', billingCycle: 'yearly', planExpiresAt: new Date(Date.now() + 200 * 86_400_000).toISOString(),
  accessLevel: 'full', users: { total: 3, active: 3 }, limits: { maxEmployees: 25, maxClients: 750, storageGb: 50 },
};
const detail = {
  ...company, address: { city: 'Bengaluru' }, gstin: '29AAFCI5678B1Z2', pan: 'AAFCI5678B', graceDays: 0,
  owner: { id: 'u1', name: 'Lakshmi Iyer', email: 'owner@iyerpatel.test' },
  modules: ['clients', 'billing', 'drive'], overrides: { extraModules: ['drive'], extraEmployees: 0, extraClients: 0, extraStorageGb: 0, note: '' },
  usage: { employees: { used: 3, active: 3, limit: 25 }, clients: { used: 0, limit: 750 }, storageGb: { used: 0, limit: 50 } },
  createdAt: new Date().toISOString(),
};

const list = vi.fn(async () => ({ data: [company], meta: { page: 1, totalPages: 1, total: 1 } }));
const setStatus = vi.fn(async () => ({ data: { ...detail, status: 'suspended' }, message: 'Company suspended.' }));
const impersonate = vi.fn(async () => ({
  data: { accessToken: 'imp', user: { id: 'u1', name: 'Lakshmi Iyer', role: 'company', isOwner: true, email: 'owner@iyerpatel.test' }, company: { id: 'c1', name: 'Iyer Patel & Co', accessLevel: 'full' }, permissions: [], modules: [], impersonator: { id: 'a', name: 'Platform Admin' } },
}));

vi.mock('@/features/admin/companies/api', () => ({
  companiesApi: {
    list: (...a) => list(...a),
    get: vi.fn(async () => ({ data: detail })),
    setStatus: (...a) => setStatus(...a),
    impersonate: (...a) => impersonate(...a),
    assignPlan: vi.fn(),
    updateOverrides: vi.fn(),
    users: vi.fn(async () => ({ data: [] })),
    loginHistory: vi.fn(async () => ({ data: [] })),
  },
}));
vi.mock('@/features/admin/plans/api', () => ({ plansApi: { list: vi.fn(async () => ({ data: [{ id: 'p2', name: 'Professional', status: 'active' }] })) } }));

const { default: CompaniesPage } = await import('@/features/admin/companies/CompaniesPage');
const { default: CompanyDetailPage } = await import('@/features/admin/companies/CompanyDetailPage');

function renderAt(path) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/admin/companies" element={<CompaniesPage />} />
          <Route path="/admin/companies/:id" element={<CompanyDetailPage />} />
          <Route path="/company" element={<p>company dashboard</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const asAdmin = (permissions = [...ADMIN_PERMISSION_LIST]) =>
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'a', name: 'Admin', role: 'admin' }, permissions, modules: [] });

describe('admin companies UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    asAdmin();
  });

  it('lists companies with plan, subscription and users', async () => {
    renderAt('/admin/companies');
    const row = (await screen.findByRole('link', { name: 'Iyer Patel & Co' })).closest('tr');
    expect(within(row).getByText('Professional')).toBeInTheDocument();
    expect(within(row).getAllByText('Active')).toHaveLength(2); // subscription + company status
    expect(row).toHaveTextContent('3 / 25');
  });

  it('sends filters to the API', async () => {
    renderAt('/admin/companies');
    await screen.findByRole('link', { name: 'Iyer Patel & Co' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by subscription'), 'expiring');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ subscription: 'expiring', page: 1 })));
  });

  it('view as starts an impersonation session and opens the company dashboard', async () => {
    renderAt('/admin/companies');
    await userEvent.click(await screen.findByRole('button', { name: /view as/i }));
    expect(await screen.findByText('company dashboard')).toBeInTheDocument();
    expect(impersonate).toHaveBeenCalledWith('c1');
    expect(useAuthStore.getState().impersonator.name).toBe('Platform Admin');
    expect(useAuthStore.getState().accessToken).toBe('imp');
  });

  it('hides view-as and suspend without those permissions', async () => {
    asAdmin(['companies.view']);
    renderAt('/admin/companies/c1');
    await screen.findByRole('heading', { name: 'Iyer Patel & Co' });
    expect(screen.queryByRole('button', { name: /view as/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /suspend/i })).not.toBeInTheDocument();
  });

  it('detail shows usage and marks extra modules; suspend asks for confirmation with a reason', async () => {
    renderAt('/admin/companies/c1');
    await screen.findByRole('heading', { name: 'Iyer Patel & Co' });
    expect(screen.getByText('My Drive (extra)')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Users' })).toHaveAttribute('aria-valuenow', '3');

    await userEvent.click(screen.getByRole('button', { name: /suspend/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Unpaid invoice');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Suspend company' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('c1', { status: 'suspended', reason: 'Unpaid invoice' }));
  });
});
