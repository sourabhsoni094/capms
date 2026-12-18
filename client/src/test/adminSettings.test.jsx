import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_PERMISSION_LIST } from '@capms/shared';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';
import { formatDate } from '@/lib/utils';

const section = (values) => ({ values, updatedAt: null, updatedBy: null });
const view = {
  mockAllowed: true,
  sections: {
    general: section({ appName: 'CAPMS', supportEmail: '', supportPhone: '', timezone: 'Asia/Kolkata', dateFormat: 'dd MMM yyyy', currency: 'INR' }),
    company: section({ legalName: 'CAPMS Ltd', address: 'Mumbai', state: 'Maharashtra', gstin: '', pan: '', receiptPrefix: 'RCPT' }),
    email: section({ host: 'smtp.x.test', port: 587, secure: false, user: 'u', fromName: 'CAPMS', fromEmail: 'a@x.test', passSet: true }),
    payments: section({ provider: 'mock', keyId: '', gstRate: 18, graceDays: 3, keySecretSet: false, webhookSecretSet: false }),
    maintenance: section({ enabled: false, message: 'Back soon' }),
  },
};
const mocks = vi.hoisted(() => ({ update: vi.fn(), testEmail: vi.fn() }));
vi.mock('@/features/admin/settings/api', () => ({ settingsApi: { get: vi.fn(async () => ({ data: view })), ...mocks } }));
vi.mock('@/lib/api', async (original) => ({ ...(await original()), loadPublicSettings: vi.fn(async () => {}) }));

const { default: SettingsPage } = await import('@/features/admin/settings/SettingsPage');
const { AuthLayout } = await import('@/layouts');

const signInAs = (permissions, roleId = null) =>
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'a', name: 'Admin', email: 'me@x.test', role: 'admin', roleId }, permissions, modules: [] });

async function open(tab) {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <SettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('tab', { name: tab }));
  return user;
}

describe('system settings UI', () => {
  beforeEach(() => {
    mocks.update.mockReset().mockResolvedValue({ data: view, message: 'Settings saved' });
    mocks.testEmail.mockReset().mockResolvedValue({ message: 'sent' });
    signInAs([...ADMIN_PERMISSION_LIST]);
  });

  it('saves a changed section', async () => {
    const user = await open('General');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(screen.getByLabelText('App name'));
    await user.type(screen.getByLabelText('App name'), 'PracticeHub');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith('general', expect.objectContaining({ appName: 'PracticeHub' })));
  });

  it('keeps a saved password when blank and can remove it', async () => {
    const user = await open('Email');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    await user.type(screen.getByLabelText('Sender name'), '!');
    expect(screen.getByRole('button', { name: /send test/i })).toBeDisabled(); // unsaved changes
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenLastCalledWith('email', expect.objectContaining({ fromName: 'CAPMS!', pass: '' })));

    await user.click(screen.getByRole('button', { name: 'Remove Password' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenLastCalledWith('email', expect.objectContaining({ pass: null })));
  });

  it('sends a test email to the signed-in admin by default', async () => {
    const user = await open('Email');
    await user.click(screen.getByRole('button', { name: /send test/i }));
    await waitFor(() => expect(mocks.testEmail).toHaveBeenCalledWith('me@x.test'));
  });

  it('shows server errors on the matching field', async () => {
    mocks.update.mockRejectedValue({ response: { data: { message: 'Razorpay needs a key secret', details: [{ path: 'keySecret', message: 'Razorpay needs a key secret' }] } } });
    const user = await open('Payments');
    expect(screen.queryByLabelText('Key ID')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Payment gateway'), 'razorpay');
    await user.type(screen.getByLabelText('Key ID'), 'rzp_live_abc');
    expect(screen.getByText('Live keys: real money')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Razorpay needs a key secret');
  });

  it('asks before turning on maintenance, and cancelling saves nothing', async () => {
    const user = await open('Maintenance');
    await user.click(screen.getByLabelText('Maintenance mode is on'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(mocks.update).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith('maintenance', { enabled: true, message: 'Back soon' }));
  });

  it('locks email and payments for staff, but not general', async () => {
    signInAs(['system_settings.view', 'system_settings.edit'], 'r'.repeat(24));
    const user = await open('Email');
    expect(screen.getByText(/only the super admin/i)).toBeInTheDocument();
    expect(screen.getByLabelText('SMTP server')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'General' }));
    expect(screen.getByLabelText('App name')).toBeEnabled();
  });
});

describe('public settings', () => {
  it('drive the app name, date format, support contact and maintenance notice', () => {
    const before = useSettingsStore.getState();
    useSettingsStore.getState().apply({ appName: 'PracticeHub', supportEmail: 'help@hub.test', dateFormat: 'dd/MM/yyyy', maintenance: { enabled: true, message: 'Back at 6 pm' } });
    expect(document.title).toBe('PracticeHub');
    expect(formatDate('2026-12-18T06:00:00Z')).toBe('18/12/2026');
    render(<AuthLayout>form</AuthLayout>);
    expect(screen.getByText('Back at 6 pm')).toBeInTheDocument();
    expect(screen.getByText(/help@hub\.test/)).toBeInTheDocument();
    useSettingsStore.setState(before, true);
  });
});
