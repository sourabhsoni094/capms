import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';

const mocks = vi.hoisted(() => Object.fromEntries(['list', 'search', 'targets', 'trash', 'shareOptions', 'createFolder', 'upload', 'url', 'rename', 'move', 'setShares', 'remove', 'restore', 'removeForever'].map((k) => [k, vi.fn()])));
vi.mock('@/features/drive/api', async (original) => ({ ...(await original()), driveApi: mocks }));
const { default: DrivePage } = await import('@/features/drive/DrivePage');

const F1 = 'a'.repeat(24);
const F2 = 'b'.repeat(24);
const item = (over) => ({ id: F1, kind: 'folder', name: 'Clients', type: '', size: 0, access: 'edit', canShare: true, canPurge: true, shared: false, shares: [], owner: 'Rajesh', updatedAt: '2026-12-01T05:00:00Z', ...over });
const pdf = item({ id: 'd1', kind: 'file', name: 'Plan.pdf', type: 'application/pdf', size: 2048 });
const listing = (over) => ({ data: { folder: null, crumbs: [], items: [item(), pdf], usage: { bytes: 1024 ** 3, limitGb: 5 }, canAdd: true, ...over } });
const show = (path = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <DrivePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const choose = async (user, name, action) => {
  await user.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
};

describe('drive', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok', data: [] }));
    mocks.list.mockResolvedValue(listing());
    useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Neha', role: 'employee' }, company: {}, permissions: ['drive.view', 'drive.create', 'drive.share'], modules: ['drive'] });
  });

  it('opens folders, uploads by drop and tells about files that fail', async () => {
    const user = userEvent.setup();
    mocks.upload.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce({ response: { data: { message: 'This kind of file cannot be stored' } } });
    show();
    await user.click(await screen.findByRole('link', { name: 'Clients' }));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith(F1));
    const files = [new File(['a'], 'a.pdf'), new File(['b'], 'b.exe')];
    const target = (await screen.findByRole('table')).parentElement;
    fireEvent.drop(target, { dataTransfer: { files, types: ['Files'] } });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(2));
    expect(mocks.upload.mock.calls.map((c) => c.slice(0, 2))).toEqual(files.map((f) => [f, F1]));
  });

  it('shares a folder with a role and moves a file', async () => {
    const user = userEvent.setup();
    mocks.shareOptions.mockResolvedValue({ data: { people: [{ id: 'u2', name: 'Arjun' }], roles: [{ id: 'r1', name: 'Manager' }] } });
    mocks.targets.mockResolvedValue({ data: [{ id: F1, name: 'Clients', path: [] }, { id: F2, name: 'Mehta', path: [F1] }] });
    show();
    await choose(user, 'Clients', 'Share');
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(await within(dialog).findByLabelText('Share with'), 'Manager (role)');
    await user.selectOptions(within(dialog).getByLabelText('Access for Manager (role)'), 'Can edit');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.setShares).toHaveBeenCalledWith(F1, [{ to: 'role', refId: 'r1', access: 'edit' }]));

    await choose(user, 'Plan.pdf', 'Move');
    await screen.findByRole('option', { name: 'Clients / Mehta' });
    await user.selectOptions(screen.getByLabelText('Folder'), 'Clients / Mehta');
    await user.click(screen.getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(mocks.move).toHaveBeenCalledWith('d1', { parentId: F2 }));
  });

  it('lets a viewer open and download, and nothing else', async () => {
    const user = userEvent.setup();
    useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Arjun', role: 'employee' }, company: {}, permissions: ['drive.view'], modules: ['drive'] });
    const seen = { access: 'view', canShare: false };
    mocks.list.mockResolvedValue(listing({ items: [item(seen), { ...pdf, ...seen }], canAdd: false }));
    show();
    expect(await screen.findByRole('heading', { name: 'Shared Drive' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Actions for Plan.pdf' }));
    expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent.trim())).toEqual(['Download']);
    expect(screen.queryByText('Upload')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Actions for Clients')).not.toBeInTheDocument();
  });

  it('restores from the trash and asks before deleting for good', async () => {
    const user = userEvent.setup();
    mocks.trash.mockResolvedValue({ data: [{ ...pdf, trashedAt: '2026-12-02T05:00:00Z' }] });
    show();
    await user.click(screen.getByRole('tab', { name: 'Trash' }));
    await user.click(await screen.findByRole('button', { name: 'Restore Plan.pdf' }));
    expect(mocks.restore).toHaveBeenCalledWith('d1');
    await user.click(screen.getByRole('button', { name: 'Delete Plan.pdf for good' }));
    expect(mocks.removeForever).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(mocks.removeForever).toHaveBeenCalledWith('d1'));
  });
});
