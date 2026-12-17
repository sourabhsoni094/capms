import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_PERMISSION_LIST } from '@capms/shared';
import { useAuthStore } from '@/stores/auth';

const plans = [
  {
    id: 'p1', name: 'Starter', description: 'Small firms', status: 'active', priceMonthly: 999, priceYearly: 9990, currency: 'INR',
    trialDays: 14, maxEmployees: 5, maxClients: 100, storageGb: 5, modules: ['clients', 'tasks'], features: [], displayOrder: 1,
    isPopular: false, subscribers: { active: 2, total: 3 },
  },
  {
    id: 'p2', name: 'Legacy', description: '', status: 'inactive', priceMonthly: 0, priceYearly: 0, currency: 'INR',
    trialDays: 0, maxEmployees: 1, maxClients: 1, storageGb: 0, modules: ['clients'], features: [], displayOrder: 9,
    isPopular: false, subscribers: { active: 0, total: 0 },
  },
];

const create = vi.fn();
vi.mock('@/features/admin/plans/api', () => ({
  plansApi: {
    list: vi.fn(async () => ({ data: plans, meta: { total: 2 } })),
    get: vi.fn(),
    create: (...a) => create(...a),
    update: vi.fn(),
    setStatus: vi.fn(),
    remove: vi.fn(),
  },
  couponsApi: { list: vi.fn(async () => ({ data: [] })) },
}));

const { default: PlansPage } = await import('@/features/admin/plans/PlansPage');
const { default: PlanFormPage } = await import('@/features/admin/plans/PlanFormPage');

function renderAt(path, element, routePath) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path={routePath} element={element} />
          <Route path="/admin/plans" element={<p>plans list</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('admin plans UI', () => {
  beforeEach(() => {
    create.mockReset();
    useAuthStore.getState().setSession({
      accessToken: 't',
      user: { id: 'a', name: 'Admin', role: 'admin' },
      permissions: [...ADMIN_PERMISSION_LIST],
      modules: [],
    });
  });

  it('shows plan cards with price, limits, modules and subscriber counts', async () => {
    renderAt('/admin/plans', <PlansPage />, '/admin/plans');
    const starter = (await screen.findByRole('heading', { name: 'Starter' })).closest('.rounded-lg');
    expect(within(starter).getByText('₹999')).toBeInTheDocument();
    expect(within(starter).getByText('Tasks')).toBeInTheDocument(); // module badge
    expect(within(starter).getByText('100')).toBeInTheDocument(); // max clients
    expect(within(starter).getByText(/active subscriber/)).toHaveTextContent('2 active subscribers · 1 lapsed');
    expect(screen.getByText('inactive')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /new plan/i })).toHaveAttribute('href', '/admin/plans/new');
  });

  it('hides create actions without plans.create', async () => {
    useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'a', name: 'Staff', role: 'admin' }, permissions: ['plans.view'], modules: [] });
    renderAt('/admin/plans', <PlansPage />, '/admin/plans');
    await screen.findByRole('heading', { name: 'Starter' });
    expect(screen.queryByRole('link', { name: /new plan/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /actions for/i })).not.toBeInTheDocument();
  });

  it('plan form requires a module, then submits the plan', async () => {
    create.mockResolvedValue({ message: 'Plan created' });
    renderAt('/admin/plans/new', <PlanFormPage />, '/admin/plans/new');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Plan name'), 'Solo');
    await user.click(screen.getByRole('button', { name: 'Create plan' }));
    expect(await screen.findByText('Select at least one module')).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();

    await user.click(screen.getByLabelText('Clients'));
    await user.click(screen.getByRole('button', { name: 'Create plan' }));
    expect(await screen.findByText('plans list')).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Solo', modules: ['clients'], currency: 'INR' }));
  });
});
