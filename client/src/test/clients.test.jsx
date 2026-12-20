import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientPicker } from '@/components/pickers/ClientPicker';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';

const client = {
  id: 'c1', code: 'C0001', name: 'Deccan Foods', type: 'private_limited', status: 'active', pan: '', gstin: '', tan: '', cin: '', email: '', phone: '', line1: '', line2: '', city: '', state: '', pincode: '',
  partnerId: null, managerId: null, partner: null, manager: null, contacts: [], services: [], notes: '', documents: [],
};
const mocks = vi.hoisted(() => Object.fromEntries(['list', 'options', 'get', 'create', 'update', 'setStatus', 'remove', 'importCsv'].map((k) => [k, vi.fn()])));
vi.mock('@/features/clients/api', () => ({ clientsApi: mocks }));
const { default: ClientsPage } = await import('@/features/clients/ClientsPage');
const { ClientPage, NewClientPage } = await import('@/features/clients/ClientPage');

const wrap = (ui, at = '/clients') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>
        {ui}
      </MemoryRouter>
    </QueryClientProvider>,
  );
const pages = (
  <Routes>
    <Route path="/clients" element={<ClientsPage />} />
    <Route path="/clients/new" element={<NewClientPage />} />
    <Route path="/clients/:id" element={<ClientPage />} />
  </Routes>
);
const signIn = (permissions) => useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', role: 'employee' }, company: {}, permissions, modules: ['clients'] });

describe('clients', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    mocks.list.mockResolvedValue({ data: [client], meta: { page: 1, totalPages: 1, total: 1 } });
    mocks.options.mockResolvedValue({ data: { people: [{ id: 'u1', name: 'Priya' }] } });
    mocks.get.mockResolvedValue({ data: client });
    signIn(['clients.view', 'clients.create', 'clients.edit']);
  });

  it('checks nested rows before saving a new client, then opens it', async () => {
    mocks.create.mockResolvedValue({ data: client, message: 'Client added' });
    const user = userEvent.setup();
    wrap(pages, '/clients/new');
    await user.type(await screen.findByLabelText('Client name'), 'Deccan Foods');
    await user.click(screen.getByRole('button', { name: 'Add service' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Name the service')).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Service'), 'Audit');
    await user.type(screen.getByLabelText(/Fee before GST/), '5000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Deccan Foods', services: [{ name: 'Audit', fee: 5000, cycle: 'monthly' }] })));
    expect(await screen.findByRole('heading', { name: 'Deccan Foods' })).toBeInTheDocument();
  });

  it('lists the rows an import could not read', async () => {
    mocks.importCsv.mockRejectedValue({ response: { data: { message: '1 row needs fixing', code: 'IMPORT_ERRORS', details: [{ row: 3, message: 'PAN: wrong' }] } } });
    const user = userEvent.setup();
    wrap(pages);
    await user.click(screen.getByRole('button', { name: 'Import' }));
    fireEvent.change(screen.getByLabelText('Clients file'), { target: { files: [new File(['x'], 'a.csv', { type: 'text/csv' })] } });
    expect(await screen.findByText('Row 3. PAN: wrong')).toBeInTheDocument();
  });

  it('is read-only without the edit permission', async () => {
    signIn(['clients.view']);
    wrap(pages, '/clients/c1');
    expect(await screen.findByLabelText('Client name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
  });

  it('picks a client with the keyboard', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: { data: [{ id: 'c1', name: 'Deccan Foods', code: 'C0001' }, { id: 'c2', name: 'Delta', code: 'C0002' }] } });
    const onChange = vi.fn();
    const user = userEvent.setup();
    wrap(<ClientPicker value={null} onChange={onChange} label="Client" />);
    await user.type(screen.getByRole('combobox', { name: 'Client' }), 'de');
    await within(await screen.findByRole('listbox')).findByText('Delta');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith({ id: 'c2', name: 'Delta' });
    vi.restoreAllMocks();
  });
});
