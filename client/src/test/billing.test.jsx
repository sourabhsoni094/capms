import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';

const hoisted = vi.hoisted(() => ({
  mocks: Object.fromEntries(['list', 'summary', 'defaults', 'suggest', 'payments', 'ageing', 'get', 'create', 'feeDrafts', 'update', 'remove', 'issue', 'email', 'cancel', 'addPayment', 'cancelPayment', 'addCreditNote'].map((k) => [k, vi.fn()])),
  lookup: vi.fn(),
}));
const { mocks, lookup } = hoisted;
vi.mock('@/features/billing/api', async (original) => ({ ...(await original()), invoicesApi: hoisted.mocks }));
vi.mock('@/lib/api', async (original) => ({ ...(await original()), api: { get: hoisted.lookup } }));
const { default: BillingPage } = await import('@/features/billing/BillingPage');
const { InvoicePage, NewInvoicePage } = await import('@/features/billing/InvoicePage');

const ID = 'a'.repeat(24);
const ENTRY = 'b'.repeat(24);
const party = { name: 'Sharma & Co', address: 'Pune', state: 'Maharashtra', gstin: '27AAACS1234A1Z5', email: 'o@x.test' };
const invoice = (over) => ({
  id: 'i1', number: 'INV/26-27/00001', status: 'issued', state: 'unpaid', date: '2026-12-01', dueDate: '2026-12-20', today: '2026-12-10', placeOfSupply: 'Maharashtra', client: { id: ID, name: 'Deccan Foods', email: 'd@x.test' }, billFrom: party, billTo: { ...party, name: 'Deccan Foods' },
  lines: [{ description: 'Audit', sac: '9982', quantity: 1, rate: 10000, gstRate: 18, amount: 10000, timeEntryIds: [] }], taxable: 10000, cgst: 900, sgst: 900, igst: 0, roundOff: 0, total: 11800, paid: 0, tds: 0, credited: 0, balance: 11800, notes: '', terms: '', payments: [], creditNotes: [], ...over,
});
const show = (path) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="billing" element={<BillingPage />} />
          <Route path="billing/new" element={<NewInvoicePage />} />
          <Route path="billing/:id" element={<InvoicePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const signIn = (permissions) => useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Neha', role: 'employee' }, company: {}, permissions, modules: ['billing'] });

describe('billing', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok', data: null }));
    lookup.mockResolvedValue({ data: { data: [{ id: ID, name: 'Deccan Foods', code: 'C1' }] } });
    mocks.defaults.mockResolvedValue({ data: { today: '2026-12-10', dueDays: 15, sacCode: '9982', hourlyRate: 2000, terms: 'Pay soon', firmState: 'Maharashtra', taxed: true } });
    mocks.suggest.mockResolvedValue({
      data: { placeOfSupply: 'Karnataka', services: [{ name: 'GST return', fee: 5000, cycle: 'monthly', period: '2026-12', label: 'GST return, Dec 2026', billed: false }], hours: [{ key: 'h1', person: 'Arjun', task: '', from: '2026-12-01', to: '2026-12-04', hours: 2.5, timeEntryIds: [ENTRY] }] },
    });
    mocks.summary.mockResolvedValue({ data: { outstanding: 11800, overdue: 0, billedThisMonth: 10000, receivedThisMonth: 0, drafts: 0 } });
    mocks.list.mockResolvedValue({ data: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } });
    mocks.ageing.mockResolvedValue({ data: { rows: [{ id: ID, name: 'Deccan Foods', invoices: 1, notDue: 11800, d30: 0, d60: 0, d90: 0, older: 0, total: 11800 }], total: { notDue: 11800, d30: 0, d60: 0, d90: 0, older: 0, total: 11800 } } });
    signIn(['billing.view', 'billing.create', 'billing.edit', 'billing.send', 'billing.record_payment', 'billing.delete']);
  });

  it('makes an invoice from a fee and logged hours, with IGST outside the state', async () => {
    const user = userEvent.setup();
    mocks.create.mockResolvedValue({ message: 'Draft saved', data: invoice({ status: 'draft', state: 'draft', number: '' }) });
    show('/billing/new');
    await user.click(await screen.findByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Choose a client')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Client'));
    await user.click(await screen.findByRole('option', { name: /Deccan/ }));
    await waitFor(() => expect(screen.getByLabelText('Place of supply')).toHaveValue('Karnataka'));
    await user.click(await screen.findByRole('button', { name: 'Add GST return, Dec 2026' }));
    await user.click(screen.getByRole('button', { name: 'Add Arjun' }));
    expect(screen.queryByText('Ready to bill')).not.toBeInTheDocument();
    expect(screen.getAllByRole('group', { name: /^Line/ })).toHaveLength(2);
    // 5,000 + 2.5 hours at 2,000, and 18% on top.
    expect(screen.getByText('₹1,800.00')).toBeInTheDocument();
    expect(screen.getByText('₹11,800.00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0][0]).toMatchObject({ clientId: ID, placeOfSupply: 'Karnataka', dueDate: '2026-12-25', lines: [{ service: 'GST return', period: '2026-12', rate: 5000 }, { quantity: 2.5, rate: 2000, timeEntryIds: [ENTRY] }] });
  });

  it('saves a draft before issuing it', async () => {
    const user = userEvent.setup();
    const draft = invoice({ status: 'draft', state: 'draft', number: '' });
    mocks.get.mockResolvedValue({ data: draft });
    mocks.update.mockResolvedValue({ message: 'Draft saved', data: draft });
    mocks.issue.mockResolvedValue({ message: 'Issued', data: invoice() });
    show('/billing/i1');
    await user.click(await screen.findByRole('button', { name: 'Issue invoice' }));
    await user.click(await screen.findByRole('button', { name: 'Issue and email' }));
    expect(mocks.update).toHaveBeenCalled();
    expect(mocks.issue).toHaveBeenCalledWith('i1', { email: true });
    expect(await screen.findByRole('heading', { name: /INV\/26-27\/00001/ })).toBeInTheDocument();
  });

  it('records a payment with TDS, and a credit note', async () => {
    const user = userEvent.setup();
    mocks.get.mockResolvedValue({ data: invoice() });
    mocks.addPayment.mockResolvedValue({ message: 'ok', data: invoice({ paid: 10000, tds: 1000, balance: 800, state: 'part', payments: [{ id: 'p1', number: 'RC/26-27/00001', kind: 'payment', date: '2026-12-10', amount: 10000, tds: 1000, mode: 'bank', reference: '', notes: '', cancelled: false }] }) });
    show('/billing/i1');
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    const amount = screen.getByLabelText('Amount received (₹)');
    expect(amount).toHaveValue(11800);
    await user.clear(amount);
    await user.type(amount, '10000');
    await user.type(screen.getByLabelText('TDS deducted (₹)'), '1000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.addPayment).toHaveBeenCalledWith('i1', expect.objectContaining({ amount: 10000, tds: 1000, kind: 'payment' })));
    expect(await screen.findByText('Payment RC/26-27/00001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel invoice' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Make credit note' }));
    const dialog = screen.getByRole('dialog');
    await user.clear(within(dialog).getByLabelText('Audit'));
    await user.type(within(dialog).getByLabelText('Audit'), '500');
    expect(within(dialog).getByText('Credit with GST: ₹590.00')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Reason'), 'Discount');
    await user.click(within(dialog).getByRole('button', { name: 'Make credit note' }));
    await waitFor(() => expect(mocks.addCreditNote).toHaveBeenCalledWith('i1', expect.objectContaining({ amounts: [500], reason: 'Discount' })));
  });

  it('shows who owes what, and hides buttons from people who may only look', async () => {
    signIn(['billing.view']);
    const user = userEvent.setup();
    show('/billing');
    expect(screen.queryByRole('link', { name: /New invoice/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Outstanding' }));
    await user.click(await screen.findByRole('button', { name: 'Deccan Foods' }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({ clientId: ID, state: 'open' })));
  });
});
