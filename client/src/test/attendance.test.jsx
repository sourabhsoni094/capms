import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';

const totals = { present: 1, half_day: 0, absent: 1, leave: 0, holiday: 0, week_off: 0, late: 1, workedMinutes: 540 };
const cells = [
  { date: '2026-12-01', status: 'present', late: true, lateMinutes: 20, workedMinutes: 540, clockIn: '09:50', clockOut: '18:50', source: 'web' },
  { date: '2026-12-02', status: 'absent' },
  { date: '2026-12-03', status: null },
];
const today = (over = {}) => ({ data: { date: '2026-12-02', tracked: true, record: null, shift: { name: 'General', start: '09:30', end: '18:30' }, dayOff: null, needsLocation: false, correctionDays: 30, pendingRequests: 1, ...over } });
const requests = [{ id: 'r1', user: { id: 'u2', name: 'Asha Rao' }, date: '2026-12-01', clockIn: '09:30', clockOut: '18:30', reason: 'Forgot', status: 'pending', createdAt: '2026-12-02' }];

const mocks = vi.hoisted(() => Object.fromEntries(['today', 'clock', 'mine', 'register', 'editDay', 'clearDay', 'requests', 'request', 'withdraw', 'decide'].map((k) => [k, vi.fn()])));
vi.mock('@/features/attendance/api', async (original) => ({ ...(await original()), attendanceApi: mocks }));
vi.mock('@/features/users/api', () => ({ employeesApi: { options: vi.fn(async () => ({ data: { departments: [], branches: [] } })) } }));

const { default: AttendancePage } = await import('@/features/attendance/AttendancePage');

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AttendancePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const SELF = ['attendance.view', 'attendance.create'];
const signIn = (permissions, user = {}) =>
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Priya', role: 'employee', isOwner: false, ...user }, company: {}, permissions, modules: ['attendance'] });

describe('attendance', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok' }));
    mocks.today.mockResolvedValue(today());
    mocks.clock.mockResolvedValue({ message: 'Clocked in', ...today() });
    mocks.mine.mockResolvedValue({ data: { month: '2026-12', today: '2026-12-02', cells, totals } });
    mocks.register.mockResolvedValue({ data: { month: '2026-12', today: '2026-12-02', days: cells.map((c) => c.date), holidays: {}, rows: [{ user: { id: 'u2', name: 'Asha Rao', employeeCode: 'EMP002', department: null }, cells, totals }] } });
    mocks.requests.mockResolvedValue({ data: requests, meta: { page: 1, totalPages: 1, total: 1 } });
    signIn(SELF);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('clocks in without asking for a location the firm does not need', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Clock in' }));
    await waitFor(() => expect(mocks.clock).toHaveBeenCalledWith('in', {}));
  });

  it('sends the location when the firm needs it', async () => {
    mocks.today.mockResolvedValue(today({ needsLocation: true }));
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (ok) => ok({ coords: { latitude: 18.5, longitude: 73.8, accuracy: 12 } }) } });
    renderPage();
    (await screen.findByRole('button', { name: 'Clock in' })).click();
    await waitFor(() => expect(mocks.clock).toHaveBeenCalledWith('in', { latitude: 18.5, longitude: 73.8, accuracy: 12 }));
  });

  it('shows no team tabs to an employee, and asks for a correction from a day', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.queryByRole('tab', { name: 'Register' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Absent$/ }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Actual clock-in'), '09:30');
    await user.type(within(dialog).getByLabelText('Actual clock-out'), '18:30');
    await user.type(within(dialog).getByLabelText('Reason'), 'Worked at the client');
    await user.click(within(dialog).getByRole('button', { name: 'Ask for correction' }));
    await waitFor(() => expect(mocks.request).toHaveBeenCalledWith({ date: '2026-12-02', clockIn: '09:30', clockOut: '18:30', reason: 'Worked at the client' }));
  });

  it('edits a past day in the register but not a future one', async () => {
    signIn([...SELF, 'attendance.edit'], { role: 'company', isOwner: true });
    const user = userEvent.setup();
    renderPage();
    expect(screen.queryByRole('tab', { name: 'My attendance' })).not.toBeInTheDocument();
    const days = await screen.findAllByRole('button', { name: /^Edit Asha Rao/ });
    expect(days).toHaveLength(2);
    await user.click(days[1]);
    await user.selectOptions(screen.getByLabelText('Status'), 'present');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.editDay).toHaveBeenCalledWith('u2', '2026-12-02', { clockIn: '', clockOut: '', status: 'present', note: '' }));
  });

  it('approves a request and needs a reason to reject one', async () => {
    signIn([...SELF, 'attendance.approve']);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('tab', { name: /Requests to approve/ }));
    await user.click(await screen.findByRole('button', { name: /^Reject Asha Rao/ }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Give a reason')).toBeInTheDocument();
    expect(mocks.decide).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: /^Approve Asha Rao/ }));
    await waitFor(() => expect(mocks.decide).toHaveBeenCalledWith('r1', { decision: 'approved' }));
  });
});
