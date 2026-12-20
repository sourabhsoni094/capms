import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSION_LIST } from '@capms/shared';
import { useAuthStore } from '@/stores/auth';

const ID = 'a'.repeat(24);
const AUDIT = 'd'.repeat(24);
const SENIOR = 'e'.repeat(24);
const PARTNER = 'f'.repeat(24);
const options = {
  roles: [{ id: PARTNER, name: 'Partner', allowed: false }, { id: SENIOR, name: 'Senior', allowed: true }],
  departments: [{ id: AUDIT, name: 'Audit' }], designations: [], branches: [], shifts: [], managers: [{ id: ID, name: 'Priya Nair' }],
};
const employee = {
  id: ID, name: 'Priya Nair', email: 'priya@x.test', phone: '', role: 'employee', roleId: SENIOR, roleName: 'Senior', status: 'active', employeeCode: 'EMP001', department: 'Audit', designation: null, branch: null, shift: null, manager: null, joiningDate: '2026-04-01',
  job: { employeeCode: 'EMP001', departmentId: AUDIT, designationId: null, branchId: null, shiftId: null, managerId: null, employmentType: 'full_time', joiningDate: '2026-04-01' },
  personal: { leavingDate: null, dob: null, gender: null, personalEmail: null, address: null, emergencyName: null, emergencyPhone: null, pan: null },
  pay: { annualCtc: null, accountName: '', accountNumber: '', ifsc: '', bankName: '' }, documents: [], canEdit: true, canEditPay: true,
};

const mocks = vi.hoisted(() => Object.fromEntries(['list', 'invite', 'get', 'update', 'updatePay', 'setStatus', 'addDocument', 'createItem', 'saveSettings', 'saveDetails'].map((k) => [k, vi.fn()])));
vi.mock('@/features/users/api', () => ({ employeesApi: { ...mocks, options: vi.fn(async () => ({ data: options })), resendInvite: vi.fn(), openDocument: vi.fn(), removeDocument: vi.fn() } }));
vi.mock('@/features/firm/api', () => ({
  listApi: () => ({ list: vi.fn(async () => ({ data: [{ id: AUDIT, name: 'Audit', employees: 1 }] })), create: mocks.createItem, update: vi.fn(), remove: vi.fn() }),
  firmRolesApi: { list: vi.fn(async () => ({ data: [] })), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
  firmApi: {
    settings: vi.fn(async () => ({
      data: {
        yourIp: '198.51.100.7',
        details: { name: 'Sharma & Co', email: 'o@x.test', logoUrl: '', phone: '', line1: '', line2: '', city: '', state: 'Maharashtra', pincode: '', gstin: '', pan: '' },
        settings: { attendance: { allowedIps: [], captureLocation: false, geofence: false, autoClockOutAt: '23:30', correctionDays: 30 }, invoice: {}, notifications: { attendanceRequest: true, attendanceDecision: true } },
      },
    })),
    saveSettings: mocks.saveSettings,
    saveDetails: mocks.saveDetails,
  },
}));

const { default: EmployeesPage } = await import('@/features/users/EmployeesPage');
const { default: EmployeePage } = await import('@/features/users/EmployeePage');
const { default: RolesPage } = await import('@/features/roles/RolesPage');
const { default: FirmSettingsPage } = await import('@/features/firm/FirmSettingsPage');

const renderAt = (path) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/company/employees" element={<EmployeesPage />} />
          <Route path="/company/employees/:id" element={<EmployeePage />} />
          <Route path="/company/roles" element={<RolesPage />} />
          <Route path="/company/settings" element={<FirmSettingsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const signIn = (permissions = PERMISSION_LIST, modules = ['users', 'roles', 'settings', 'attendance']) =>
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Owner', role: 'company', isOwner: true }, company: { name: 'Sharma & Co' }, permissions: [...permissions], modules });

describe('employees, roles and firm settings', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok', data: employee }));
    mocks.list.mockResolvedValue({ data: [employee], meta: { page: 1, totalPages: 1, total: 1 } });
    signIn();
  });

  it('opens an employee from the list and goes back', async () => {
    const user = userEvent.setup();
    renderAt('/company/employees');
    await user.click(await screen.findByRole('link', { name: 'Priya Nair' }));
    expect(await screen.findByRole('heading', { name: /Priya Nair/ })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Employees' }));
    expect(await screen.findByRole('button', { name: 'Invite employee' })).toBeInTheDocument();
  });

  it('invites with a department and only offers roles the user may give', async () => {
    const user = userEvent.setup();
    renderAt('/company/employees');
    const open = await screen.findByRole('button', { name: 'Invite employee' });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('option', { name: 'Partner' })).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Full name'), 'Asha Rao');
    await user.type(within(dialog).getByLabelText('Email'), 'asha@x.test');
    await user.selectOptions(within(dialog).getByLabelText('Department'), 'Audit');
    await user.click(within(dialog).getByRole('button', { name: 'Send invite' }));
    await waitFor(() => expect(mocks.invite).toHaveBeenCalledWith(expect.objectContaining({ name: 'Asha Rao', email: 'asha@x.test', departmentId: AUDIT, roleId: null })));
  });

  it('saves a profile whose optional fields are empty', async () => {
    const user = userEvent.setup();
    renderAt(`/company/employees/${ID}`);
    const phone = await screen.findByLabelText('Phone');
    expect(screen.getByLabelText('Sign-in email')).toHaveAttribute('readonly');
    await user.type(phone, '9876543210');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(ID, expect.objectContaining({ phone: '9876543210', departmentId: AUDIT, managerId: null, pan: '' })));
  });

  it('hides pay, documents and editing from people who may not see them', async () => {
    mocks.get.mockResolvedValue({ data: { ...employee, personal: null, pay: null, documents: null, canEdit: false, canEditPay: false } });
    renderAt(`/company/employees/${ID}`);
    expect(await screen.findByText('Employment type')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Pay' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Documents' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
  });

  it('adds a department', async () => {
    mocks.createItem.mockResolvedValue({ message: 'Added', data: [{ id: AUDIT, name: 'Audit', employees: 1 }, { id: SENIOR, name: 'GST', employees: 0 }] });
    const user = userEvent.setup();
    renderAt('/company/employees');
    await user.click(await screen.findByRole('tab', { name: 'Departments' }));
    await user.click(await screen.findByRole('button', { name: 'Add department' }));
    await user.type(screen.getByLabelText('Name'), 'GST');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('button', { name: 'Edit GST' })).toBeInTheDocument();
    expect(mocks.createItem).toHaveBeenCalledWith({ name: 'GST' });
  });

  it('lists only plan modules in a role, with self-service ticked and locked', async () => {
    const user = userEvent.setup();
    renderAt('/company/roles');
    await user.click(await screen.findByRole('button', { name: 'New role' }));
    const own = screen.getByRole('checkbox', { name: /^Attendance: .*own/i });
    expect(own).toBeChecked();
    expect(own).toBeDisabled();
    expect(screen.queryByRole('checkbox', { name: /^Payroll/ })).not.toBeInTheDocument();
  });

  it('turns the office addresses into a list and reports a bad one', async () => {
    mocks.saveSettings.mockResolvedValue({ message: 'Saved', data: { attendance: { allowedIps: ['203.0.113.5'], captureLocation: false, geofence: false, autoClockOutAt: '23:30', correctionDays: 30 } } });
    const user = userEvent.setup();
    renderAt('/company/settings');
    await user.click(await screen.findByRole('tab', { name: 'Attendance' }));
    const box = screen.getByLabelText('Office network addresses');
    await user.type(box, 'office');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Enter an address like/)).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, '203.0.113.5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveSettings).toHaveBeenCalledWith('attendance', expect.objectContaining({ allowedIps: ['203.0.113.5'], correctionDays: 30 })));
    expect(screen.queryByRole('tab', { name: 'Pay components' })).not.toBeInTheDocument();
  });
});
