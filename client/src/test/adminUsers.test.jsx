import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_PERMISSION_LIST } from '@capms/shared';
import { useAuthStore } from '@/stores/auth';

const SUPPORT = 'a'.repeat(24);
const ACCOUNTS = 'b'.repeat(24);
const roles = [
  { id: ACCOUNTS, name: 'Accounts', description: '', permissions: ['payments.view', 'payments.refund'], users: 0 },
  { id: SUPPORT, name: 'Support', description: 'Helps firms', permissions: ['companies.view'], users: 1 },
];
const staff = [
  { id: 'u1', name: 'Platform Admin', email: 'admin@x.test', status: 'active', isSuperAdmin: true, roleId: null, roleName: 'Super admin' },
  { id: 'u2', name: 'Meera Joshi', email: 'meera@x.test', status: 'active', isSuperAdmin: false, roleId: SUPPORT, roleName: 'Support', phone: '' },
  { id: 'u3', name: 'Asha Rao', email: 'asha@x.test', status: 'invited', isSuperAdmin: false, roleId: ACCOUNTS, roleName: 'Accounts', phone: '' },
];
const people = [{ id: 'p1', name: 'Priya Nair', email: 'priya@x.test', role: 'employee', isOwner: false, status: 'active', roleName: 'Manager', company: { id: 'c1', name: 'Sharma & Associates' } }];
const meta = { page: 1, totalPages: 1, total: 3 };

const mocks = vi.hoisted(() => ({ invite: vi.fn(), setStatus: vi.fn(), resendInvite: vi.fn(), createRole: vi.fn(), directory: vi.fn() }));
vi.mock('@/features/admin/users/api', () => ({
  staffApi: { list: vi.fn(async () => ({ data: staff, meta })), invite: mocks.invite, update: vi.fn(), setStatus: mocks.setStatus, resendInvite: mocks.resendInvite },
  rolesApi: { list: vi.fn(async () => ({ data: roles })), create: mocks.createRole, update: vi.fn(), remove: vi.fn() },
  directoryApi: { list: mocks.directory },
}));

const { default: UsersPage } = await import('@/features/admin/users/UsersPage');
const { togglePermission } = await import('@/features/admin/users/RolesTab');

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <UsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const signInAs = (permissions, user = { id: 'u1', roleId: null }) =>
  useAuthStore.getState().setSession({ accessToken: 't', user: { name: 'Me', role: 'admin', ...user }, permissions, modules: [] });

describe('admin users & roles UI', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok' }));
    mocks.directory.mockResolvedValue({ data: people, meta });
    signInAs([...ADMIN_PERMISSION_LIST]);
  });

  it('offers no actions on the super admin', async () => {
    renderPage();
    const row = (await screen.findByText('admin@x.test')).closest('tr');
    expect(await screen.findByRole('button', { name: 'Edit Meera Joshi' })).toBeInTheDocument();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('invites staff and requires a role', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Meera Joshi');
    await waitFor(() => expect(screen.getByRole('button', { name: /invite staff/i })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: /invite staff/i }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Full name'), 'Ravi K');
    await user.type(within(dialog).getByLabelText('Work email'), 'ravi@x.test');
    await user.click(within(dialog).getByRole('button', { name: 'Send invite' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Choose a role');
    await user.selectOptions(within(dialog).getByLabelText('Role'), SUPPORT);
    await user.click(within(dialog).getByRole('button', { name: 'Send invite' }));
    await waitFor(() => expect(mocks.invite).toHaveBeenCalledWith({ name: 'Ravi K', email: 'ravi@x.test', roleId: SUPPORT }));
  });

  it('confirms before deactivating and can resend a pending invite', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Resend invite to Asha Rao' }));
    expect(mocks.resendInvite).toHaveBeenCalledWith('u3');
    await user.click(screen.getByRole('button', { name: 'Deactivate Meera Joshi' }));
    expect(mocks.setStatus).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(mocks.setStatus).toHaveBeenCalledWith('u2', 'inactive'));
  });

  it('creates a role, ticking View along with an action', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'Roles' }));
    await user.click(await screen.findByRole('button', { name: /new role/i }));
    await user.type(screen.getByLabelText('Role name'), 'Refunds');
    await user.click(screen.getByLabelText('Payments: Refund'));
    expect(screen.getByLabelText('Payments: View')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Create role' }));
    await waitFor(() => expect(mocks.createRole).toHaveBeenCalledWith({ name: 'Refunds', description: '', permissions: ['payments.view', 'payments.refund'] }));
  });

  it('limits staff to access they hold', async () => {
    signInAs(['platform_users.view', 'platform_users.create', 'platform_users.edit', 'companies.view'], { id: 'u9', roleId: 'c'.repeat(24) });
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole('button', { name: 'Edit Meera Joshi' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit Asha Rao' })).not.toBeInTheDocument());

    await user.click(screen.getByRole('tab', { name: 'Roles' }));
    expect(await screen.findByRole('button', { name: 'View Accounts' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /new role/i }));
    expect(screen.getByLabelText('Payments: Refund')).toBeDisabled();
    expect(screen.getByLabelText('Companies: View')).toBeEnabled();
  });

  it('shows the directory read-only and sends its filters', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('tab', { name: 'All firm users' }));
    const row = (await screen.findByText('Priya Nair')).closest('tr');
    expect(within(row).getByRole('link', { name: 'Sharma & Associates' })).toHaveAttribute('href', '/admin/companies/c1');
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter by type'), 'employee');
    await waitFor(() => expect(mocks.directory).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'employee', page: 1 })));
  });

  it('unticking View clears the module', () => {
    expect(togglePermission(['plans.view', 'plans.edit', 'coupons.view'], 'plans.view', false)).toEqual(['coupons.view']);
    expect(togglePermission(['plans.view', 'plans.edit'], 'plans.edit', false)).toEqual(['plans.view']);
  });
});
