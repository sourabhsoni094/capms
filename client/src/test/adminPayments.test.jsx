import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_PERMISSION_LIST } from '@capms/shared';
import { useAuthStore } from '@/stores/auth';

const paid = {
  id: 'pay1', companyId: 'c1', companyName: 'Iyer Patel & Co', planName: 'Enterprise', billingCycle: 'yearly', kind: 'upgrade',
  amount: 59990, credit: 24000, discount: 0, couponCode: null, taxableAmount: 35990, tax: { rate: 18, cgst: 0, sgst: 0, igst: 6478.2, total: 6478.2 },
  total: 42468.2, currency: 'INR', status: 'paid', provider: 'mock', providerOrderId: 'order_mock_1', providerPaymentId: 'pay_mock_1',
  receiptNo: 'RCPT/2026-27/00007', paidAt: '2026-12-01T10:00:00Z', periodStart: '2026-12-01T10:00:00Z', periodEnd: '2027-12-01T10:00:00Z',
  refundedAmount: 0, refunds: [], billTo: { name: 'Iyer Patel & Co', email: 'owner@iyerpatel.test', gstin: '29AAFCI5678B1Z2', state: 'Karnataka' },
  createdAt: '2026-12-01T10:00:00Z',
};
const failed = { ...paid, id: 'pay2', status: 'failed', receiptNo: null, failureReason: 'Card declined', kind: 'new' };
const summary = { collected: 42468.2, refunded: 0, tax: 6478.2, paidCount: 1, failedCount: 1, pendingCount: 0, net: 42468.2 };

const list = vi.fn(async () => ({ data: [paid, failed], meta: { page: 1, totalPages: 1, total: 2, summary } }));
const get = vi.fn(async (id) => ({ data: id === 'pay1' ? paid : failed }));
const refund = vi.fn(async () => ({ data: { ...paid, status: 'partially_refunded', refundedAmount: 500 }, message: 'Refund recorded' }));
const downloadFile = vi.fn(async () => {});

vi.mock('@/features/admin/payments/api', () => ({
  paymentsApi: { list: (...a) => list(...a), get: (...a) => get(...a), refund: (...a) => refund(...a), runJobs: vi.fn() },
}));
vi.mock('@/features/admin/plans/api', () => ({ plansApi: { list: vi.fn(async () => ({ data: [{ id: 'p3', name: 'Enterprise' }] })) } }));
vi.mock('@/lib/download', () => ({ downloadFile: (...a) => downloadFile(...a) }));

const { default: PaymentsPage } = await import('@/features/admin/payments/PaymentsPage');

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/admin/payments']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/admin/payments" element={<PaymentsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const asAdmin = (permissions = [...ADMIN_PERMISSION_LIST]) =>
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'a', name: 'Admin', role: 'admin' }, permissions, modules: [] });

describe('admin payments UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    asAdmin();
  });

  it('shows summary and the payments table', async () => {
    renderPage();
    expect(await screen.findByText('Net revenue')).toBeInTheDocument();
    expect(screen.getByText('1 / 0')).toBeInTheDocument(); // failed / pending
    const rows = await screen.findAllByRole('link', { name: 'Iyer Patel & Co' });
    const row = rows[0].closest('tr');
    expect(within(row).getByText('RCPT/2026-27/00007')).toBeInTheDocument();
    expect(within(row).getByText('Paid')).toBeInTheDocument();
    expect(within(rows[1].closest('tr')).getByText('Failed')).toBeInTheDocument();
  });

  it('sends filters to the API and exports with them', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findAllByRole('link', { name: 'Iyer Patel & Co' });
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'failed');
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed' })));
    await user.click(screen.getByRole('button', { name: /export csv/i }));
    expect(downloadFile).toHaveBeenCalledWith('/admin/payments/export', { status: 'failed' }, 'plan-payments.csv');
  });

  it('shows the GST breakdown and downloads the receipt', async () => {
    const user = userEvent.setup();
    renderPage();
    const row = (await screen.findAllByRole('link', { name: 'Iyer Patel & Co' }))[0].closest('tr');
    await user.click(within(row).getByRole('button', { name: 'Details' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Credit for unused time')).toBeInTheDocument();
    expect(within(dialog).getByText('IGST 18%')).toBeInTheDocument();
    expect(within(dialog).queryByText(/CGST/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /receipt pdf/i }));
    expect(downloadFile).toHaveBeenCalledWith('/admin/payments/pay1/receipt', undefined, 'RCPT/2026-27/00007.pdf');
  });

  it('refunds with validation against the refundable amount', async () => {
    const user = userEvent.setup();
    renderPage();
    const row = (await screen.findAllByRole('link', { name: 'Iyer Patel & Co' }))[0].closest('tr');
    await user.click(within(row).getByRole('button', { name: 'Details' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('button', { name: /^refund$/i }));

    await user.type(within(dialog).getByLabelText('Amount'), '999999');
    await user.type(within(dialog).getByLabelText('Reason'), 'Goodwill');
    await user.click(within(dialog).getByRole('button', { name: /^refund$/i }));
    expect(await within(dialog).findByText(/you can refund up to/i)).toBeInTheDocument();
    expect(refund).not.toHaveBeenCalled();

    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '500');
    await user.click(within(dialog).getByRole('button', { name: /^refund$/i }));
    await waitFor(() => expect(refund).toHaveBeenCalledWith('pay1', { amount: 500, reason: 'Goodwill', endSubscription: false }));
  });

  it('hides refund and export without those permissions', async () => {
    asAdmin(['payments.view']);
    const user = userEvent.setup();
    renderPage();
    const row = (await screen.findAllByRole('link', { name: 'Iyer Patel & Co' }))[0].closest('tr');
    expect(screen.queryByRole('button', { name: /export csv/i })).not.toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Details' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Credit for unused time');
    expect(within(dialog).queryByRole('button', { name: /^refund$/i })).not.toBeInTheDocument();
  });
});
