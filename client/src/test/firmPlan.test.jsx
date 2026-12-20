import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';

const plan = (id, name, priceMonthly) => ({ id, name, description: '', priceMonthly, priceYearly: priceMonthly * 10, currency: 'INR', trialDays: 14, maxEmployees: 10, maxClients: 0, storageGb: 5, modules: ['users', 'attendance'], features: [], isPopular: false });
const starter = plan('p1', 'Starter', 1000);
const growth = plan('p2', 'Growth', 2000);
const billTo = { name: 'Sharma & Co', phone: '', line1: '', line2: '', city: 'Pune', state: 'Maharashtra', pincode: '', gstin: '', pan: '', email: 'o@x.test' };
const active = {
  subscription: { status: 'active', billingCycle: 'monthly', startAt: '2026-12-01', endAt: '2099-12-31', graceEndsAt: '2100-01-03', cancelAtPeriodEnd: false, scheduledChange: null },
  plan: starter, canStartTrial: false, accessLevel: 'full', billTo, gateway: { provider: 'mock', keyId: null }, taxRate: 18, graceDays: 3,
  usage: { users: 4, storageBytes: 0, storageGb: 0, clients: 0, limits: { maxEmployees: 10, maxClients: 0, storageGb: 0 } },
};
const quote = {
  kind: 'upgrade', amount: 2000, credit: 400, discount: 0, couponCode: null, taxableAmount: 1600, tax: { rate: 18, cgst: 144, sgst: 144, igst: 0, total: 288 },
  total: 1888, currency: 'INR', periodStart: '2026-12-20', periodEnd: '2027-01-20', plan: growth, billingCycle: 'monthly',
};

const mocks = vi.hoisted(() => Object.fromEntries(['state', 'quote', 'checkout', 'mockPay', 'verify', 'trial', 'schedule', 'saveDetails', 'cancel', 'refreshSession'].map((k) => [k, vi.fn()])));
vi.mock('@/features/plan/api', () => ({
  planApi: {
    ...mocks,
    plans: vi.fn(async () => ({ data: [starter, growth] })),
    payments: vi.fn(async () => ({ data: [{ id: 'x1', planName: 'Starter', billingCycle: 'monthly', total: 1180, currency: 'INR', status: 'paid', receiptNo: 'RCPT/1', paidAt: '2026-12-01' }], meta: { page: 1, totalPages: 1, total: 1 } })),
  },
  payWithRazorpay: vi.fn(),
}));
vi.mock('@/lib/api', async (original) => ({ ...(await original()), refreshSession: mocks.refreshSession }));

const { default: PlanPage } = await import('@/features/plan/PlanPage');

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <PlanPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('plan & billing page', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok', data: active }));
    mocks.quote.mockResolvedValue({ data: quote });
    mocks.checkout.mockResolvedValue({ data: { status: 'created', paymentId: 'pay1', amount: 1888, currency: 'INR', gateway: { provider: 'mock' } } });
    mocks.mockPay.mockResolvedValue({ data: { paymentId: 'pay1', orderId: 'o', providerPaymentId: 'pp', signature: 's' } });
    useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Owner', role: 'company', isOwner: true }, company: { name: 'Sharma & Co' }, permissions: [], modules: [] });
  });

  it('shows usage, and says when there is no limit', async () => {
    renderPage();
    expect(await screen.findByRole('meter', { name: 'Users' })).toHaveAttribute('aria-valuenow', '4');
    expect(screen.getByText('(no limit)')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Download receipt RCPT/1' })).toBeInTheDocument();
  });

  it('shows the price breakdown and upgrades through the test gateway', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Choose Growth' }));
    const dialog = await screen.findByRole('dialog', { name: 'Upgrade to Growth' });
    expect(within(dialog).getByText('CGST 9%')).toBeInTheDocument();
    expect(within(dialog).getByText('-₹400')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Pay ₹1,888' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Pay ₹1,888 (test)' }));
    await waitFor(() => expect(mocks.verify).toHaveBeenCalledWith({ paymentId: 'pay1', orderId: 'o', providerPaymentId: 'pp', signature: 's' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocks.refreshSession).toHaveBeenCalled();
  });

  it('keeps a rejected coupon next to its box', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Choose Growth' }));
    mocks.quote.mockRejectedValue({ response: { data: { code: 'COUPON_INVALID', message: 'Invalid coupon code' } } });
    await user.type(await screen.findByLabelText('Coupon code (optional)'), 'nope');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Invalid coupon code')).toBeInTheDocument();
    expect(mocks.quote).toHaveBeenLastCalledWith({ planId: 'p2', billingCycle: 'monthly', couponCode: 'NOPE' });
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it('asks for billing details before the first payment', async () => {
    mocks.state.mockResolvedValue({ data: { ...active, billTo: { ...billTo, state: '' } } });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Choose Growth' }));
    const dialog = await screen.findByRole('dialog', { name: 'Billing details' });
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('State'), 'Maharashtra');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('dialog', { name: 'Upgrade to Growth' })).toBeInTheDocument();
  });

  it('schedules a cheaper plan instead of charging for it', async () => {
    mocks.quote.mockResolvedValue({ data: { kind: 'downgrade', effectiveAt: '2099-12-31', plan: growth, billingCycle: 'monthly', total: 0, currency: 'INR' } });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Choose Growth' }));
    await user.click(await screen.findByRole('button', { name: 'Schedule change' }));
    await waitFor(() => expect(mocks.schedule).toHaveBeenCalledWith({ planId: 'p2', billingCycle: 'monthly' }));
    expect(mocks.checkout).not.toHaveBeenCalled();
  });

  it('offers nothing that costs money while viewing as the firm', async () => {
    useAuthStore.setState({ impersonator: { name: 'Admin' } });
    renderPage();
    expect(await screen.findByText(/You are viewing as this firm/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Choose Growth' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel plan' })).not.toBeInTheDocument();
  });
});
