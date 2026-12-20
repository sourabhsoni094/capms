import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';

const mocks = vi.hoisted(() => Object.fromEntries(['mine', 'runs', 'run', 'create', 'refresh', 'remove', 'updateSlip', 'finalise', 'reopen', 'email'].map((k) => [k, vi.fn()])));
vi.mock('@/features/payroll/api', async (original) => ({ ...(await original()), payrollApi: mocks }));
const { default: PayrollPage } = await import('@/features/payroll/PayrollPage');
const { default: PayRunPage } = await import('@/features/payroll/PayRunPage');
const { SalaryForm } = await import('@/features/users/SalaryCard');

const slip = (over) => ({
  id: 's1', userId: 'u2', name: 'Arjun Mehta', code: 'EMP002', days: { paid: 29, base: 31, lop: 2, autoLop: 2, notEmployed: 0 }, lopDays: null, onHold: false, adjustments: [], encashable: 2, issues: ['No bank account'], month: '2026-11', monthText: 'November 2026',
  earnings: [{ code: 'BASIC', name: 'Basic', amount: 14032, full: 15000 }], deductions: [{ code: 'PT', name: 'Professional tax', amount: 200 }], employer: [], gross: 30000, earned: 28065, extra: 0, deducted: 200, employerTotal: 0, net: 27865, ...over,
});
const run = (over) => ({ id: 'r1', month: '2026-11', monthText: 'November 2026', status: 'draft', slips: [slip()], missing: [{ id: 'u9', name: 'Sana Khan' }], totals: { people: 1, earned: 28065, extra: 0, deducted: 200, employerTotal: 0, net: 27865 }, ...over });
const show = (path, extra) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="payroll" element={<PayrollPage />} />
          <Route path="payroll/:id" element={<PayRunPage />} />
          <Route path="pay" element={extra} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const signIn = (permissions) => useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Neha', role: 'employee' }, company: {}, permissions, modules: ['payroll'] });

describe('payroll', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok', data: [] }));
    mocks.run.mockResolvedValue({ data: run() });
    signIn(['payroll.view', 'payroll.generate', 'payroll.finalise', 'payroll.export']);
  });

  it('shows an employee only their own payslips', async () => {
    signIn(['payroll.view']);
    mocks.mine.mockResolvedValue({ data: [slip({ issues: undefined })] });
    const user = userEvent.setup();
    show('/payroll');
    await user.click(await screen.findByRole('button', { name: 'November 2026' }));
    expect(within(screen.getByRole('dialog')).getByText('₹27,865')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Run payroll/ })).not.toBeInTheDocument();
    expect(mocks.runs).not.toHaveBeenCalled();
  });

  it('adds cashed-in leave and a bonus, then finalises', async () => {
    const user = userEvent.setup();
    mocks.updateSlip.mockResolvedValue({ message: 'Payslip saved', data: run() });
    mocks.finalise.mockResolvedValue({ message: 'Final', data: run({ status: 'final', missing: [], finalisedBy: 'Neha', finalisedAt: '2026-12-01T05:00:00Z' }) });
    show('/payroll/r1');
    expect(await screen.findByText(/Sana Khan/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Arjun Mehta' }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(screen.getByRole('button', { name: 'Add ₹2,000' })); // two days of 30,000 / 30
    await user.click(screen.getByRole('button', { name: 'Add amount' }));
    await user.type(screen.getAllByLabelText('Amount (₹)')[1], '5000');
    await user.type(screen.getByLabelText('Unpaid days'), '1');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.updateSlip).toHaveBeenCalled());
    expect(mocks.updateSlip.mock.calls[0]).toMatchObject(['s1', { lopDays: 1, adjustments: [{ kind: 'encashment', days: 2, amount: 2000 }, { kind: 'bonus', amount: 5000, days: 0 }] }]);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Finalise' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Finalise' }));
    expect(await screen.findByRole('button', { name: 'Email payslips' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bank file' })).toBeInTheDocument();
  });

  it('shows what a salary comes to while it is typed', async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue({ message: 'ok', data: { pay: { annualCtc: 600000, overrides: { PF: 0 } } } });
    const components = [{ code: 'PF', name: 'Provident fund', type: 'deduction', calc: 'percent_of_basic', value: 12, wageCeiling: 15000, employerValue: 12 }];
    show('/pay', <SalaryForm save={save} employee={{ pay: { annualCtc: null, overrides: {} }, payRules: { components, rules: { basicPercent: 50, ctcIncludesEmployer: false } } }} />);
    await user.type(screen.getByLabelText('Annual CTC (₹)'), '600000');
    expect(screen.getByText('₹48,200')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Provident fund (%)'), '0');
    expect(screen.queryByText('₹48,200')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ annualCtc: 600000, overrides: { PF: 0 } })));
  });
});
