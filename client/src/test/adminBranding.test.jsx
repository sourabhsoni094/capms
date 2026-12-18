import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_PERMISSION_LIST, contrastRatio, hslToHex } from '@capms/shared';
import { Sidebar } from '@/components/layout/Sidebar';
import { AuthLayout } from '@/layouts';
import { darkModeShade } from '@/lib/brand';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';

const section = (values) => ({ values, updatedAt: null, updatedBy: null });
const BRAND = { primaryColor: '#2563eb', footerText: '', logoLight: null, logoDark: null, favicon: null, loginImage: null };
const view = {
  mockAllowed: true,
  storedFiles: 1,
  sections: {
    general: section({ appName: 'CAPMS', supportEmail: '', supportPhone: '', timezone: 'Asia/Kolkata', dateFormat: 'dd MMM yyyy', currency: 'INR' }),
    branding: section({ ...BRAND, logoLight: '/settings/branding/logoLight?v=1' }),
    storage: section({ driver: 'local', endpoint: '', region: 'ap-south-1', bucket: '', accessKeyId: '', forcePathStyle: false, secretAccessKeySet: false }),
  },
};
const letters = [
  { type: 'offer', title: 'Offer', body: '<p>Dear {employee_name}</p>', isDefault: true, updatedAt: null, updatedBy: null },
  { type: 'joining', title: 'Joining', body: '<p>Welcome</p>', isDefault: false, updatedAt: '2026-12-01T00:00:00Z', updatedBy: 'Asha' },
  { type: 'experience', title: 'Experience', body: '<p>x</p>', isDefault: true, updatedAt: null, updatedBy: null },
  { type: 'noc', title: 'NOC', body: '<p>x</p>', isDefault: true, updatedAt: null, updatedBy: null },
];
const mocks = vi.hoisted(() => ({ update: vi.fn(), uploadImage: vi.fn(), removeImage: vi.fn(), testStorage: vi.fn(), updateLetter: vi.fn(), resetLetter: vi.fn() }));
vi.mock('@/features/admin/settings/api', () => ({ settingsApi: { get: vi.fn(async () => ({ data: view })), letters: vi.fn(async () => ({ data: letters })), ...mocks } }));
vi.mock('@/lib/api', async (original) => ({ ...(await original()), loadPublicSettings: vi.fn(async () => {}) }));

const { default: SettingsPage } = await import('@/features/admin/settings/SettingsPage');
const initial = useSettingsStore.getState();

async function open(tab, permissions = [...ADMIN_PERMISSION_LIST]) {
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'a', name: 'Admin', email: 'me@x.test', role: 'admin', roleId: null }, permissions, modules: [] });
  const user = userEvent.setup({ applyAccept: false });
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

beforeEach(() => {
  // jsdom has no layout, which the text editor asks for when it scrolls to the cursor.
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ data: view, message: 'ok' }));
  mocks.updateLetter.mockResolvedValue({ data: letters, message: 'ok' });
  mocks.resetLetter.mockResolvedValue({ data: letters.map((l) => ({ ...l, isDefault: true })), message: 'ok' });
});
afterEach(() => {
  cleanup();
  useSettingsStore.getState().apply(initial);
});

describe('branding tab', () => {
  it('refuses a colour that is too light and saves a good one', async () => {
    const user = await open('Branding');
    const input = screen.getByLabelText('Main colour');
    await user.clear(input);
    await user.type(input, '#fde047');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/too light/i)).toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, '#15803D');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith('branding', { primaryColor: '#15803d', footerText: '' }));
  });

  it('uploads, checks size first, and asks before removing', async () => {
    const user = await open('Branding');
    const file = new File(['x'], 'icon.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('Upload Browser tab icon'), file);
    await waitFor(() => expect(mocks.uploadImage).toHaveBeenCalledWith('favicon', file));
    await user.upload(screen.getByLabelText('Upload Browser tab icon'), new File([new Uint8Array(300 * 1024)], 'big.png'));
    expect(mocks.uploadImage).toHaveBeenCalledTimes(1);

    expect(screen.getByAltText('Current: Logo')).toHaveAttribute('src', '/api/v1/settings/branding/logoLight?v=1');
    await user.click(screen.getByRole('button', { name: 'Remove Logo' }));
    expect(mocks.removeImage).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(mocks.removeImage).toHaveBeenCalledWith('logoLight'));
  });

  it('is read-only without edit permission', async () => {
    await open('Branding', ['system_settings.view']);
    expect(screen.getByLabelText('Main colour')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /upload|replace|remove/i })).not.toBeInTheDocument();
  });
});

describe('file storage tab', () => {
  it('warns about files left behind and sends the confirmation', async () => {
    const user = await open('File storage');
    expect(screen.queryByText(/not moved for you/i)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Keep files on'), 's3');
    expect(screen.getByText(/not moved for you/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /test storage/i })).toBeDisabled();
    await user.type(screen.getByLabelText('Bucket'), 'capms');
    await user.type(screen.getByLabelText('Access key ID'), 'AK');
    await user.type(screen.getByLabelText('Secret access key'), 'SK');
    await user.click(screen.getByLabelText('I have copied the files'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith('storage', { driver: 's3', endpoint: '', region: 'ap-south-1', bucket: 'capms', accessKeyId: 'AK', secretAccessKey: 'SK', forcePathStyle: false, filesMoved: true }),
    );
  });
});

describe('letters tab', () => {
  const editor = () => screen.findByRole('textbox', { name: 'Letter text' }, { timeout: 15_000 }); // loaded on demand

  it('inserts a detail, previews it with sample data and saves', async () => {
    const user = await open('Letters');
    expect(await editor()).toHaveTextContent('Dear {employee_name}');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText('Insert a detail'), 'company_name');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Priya Nair');
    expect(dialog).toHaveTextContent('Sharma & Associates');
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.updateLetter).toHaveBeenCalledWith('offer', { title: 'Offer', body: expect.stringContaining('{company_name}') }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  });

  it('catches a mistyped placeholder before saving', async () => {
    const user = await open('Letters');
    await editor();
    await user.type(screen.getByLabelText('Title'), ' for {{nme}');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('{nme} is not a known placeholder')).toBeInTheDocument();
    expect(mocks.updateLetter).not.toHaveBeenCalled();
  });

  it('asks before losing edits, both between letters and between tabs', async () => {
    const user = await open('Letters');
    await editor();
    await user.type(screen.getByLabelText('Title'), '!');
    await user.click(screen.getByRole('button', { name: /joining letter/i }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Title')).toHaveValue('Offer!');
    await user.click(screen.getByRole('tab', { name: 'General' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave' }));
    expect(screen.getByLabelText('App name')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Letters' })); // nothing unsaved any more
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('resets an edited letter after asking', async () => {
    const user = await open('Letters');
    await editor();
    expect(screen.queryByRole('button', { name: /reset/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /joining letter/i }));
    await user.click(screen.getByRole('button', { name: /reset to default/i }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(mocks.resetLetter).toHaveBeenCalledWith('joining'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /reset/i })).not.toBeInTheDocument());
  });
});

describe('brand on every page', () => {
  it('sets the theme colour and a readable dark-mode shade', () => {
    useSettingsStore.getState().apply({ ...initial, branding: { ...BRAND, primaryColor: '#14532d' } });
    expect(document.getElementById('brand').textContent).toMatch(/^:root\{--primary:144 61% 20%;/);
    for (const color of ['#14532d', '#000000', '#1e1b4b', '#b91c1c']) {
      expect(contrastRatio(hslToHex(darkModeShade(color)), '#0a101a')).toBeGreaterThan(4.5);
    }
    useSettingsStore.getState().apply({ ...initial, branding: BRAND });
    expect(document.getElementById('brand').textContent).toBe('');
  });

  it('shows the logo, picture and footer on the sign-in page, or the defaults', () => {
    const { container } = render(<AuthLayout>form</AuthLayout>);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/© \d{4} CAPMS/)).toBeInTheDocument();
    act(() => useSettingsStore.setState({ branding: { ...BRAND, logoDark: '/dark', loginImage: '/pic', footerText: 'Hub Pvt Ltd' } }));
    expect(container.querySelector('img[src="/api/v1/dark"]')).not.toBeNull();
    expect(container.querySelector('[style*="/api/v1/pic"]')).not.toBeNull();
    expect(screen.getAllByText('Hub Pvt Ltd')).toHaveLength(2); // desktop panel and phone footer
  });

  it('keeps the firm name beside the logo in a firm workspace', () => {
    useSettingsStore.setState({ branding: { ...BRAND, logoLight: '/logo' } });
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Sidebar items={[]} brand={{ title: 'Sharma & Associates', subtitle: 'CAPMS' }} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Sharma & Associates')).toBeInTheDocument();
    expect(document.querySelector('img[src="/api/v1/logo"]')).not.toBeNull();
  });
});
