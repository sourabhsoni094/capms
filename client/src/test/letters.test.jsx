import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';

const mocks = vi.hoisted(() => Object.fromEntries(['mine', 'list', 'people', 'draft', 'get', 'create', 'update', 'send', 'remove'].map((k) => [k, vi.fn()])));
vi.mock('@/features/letters/api', async (original) => ({ ...(await original()), lettersApi: mocks }));
const { default: LettersPage } = await import('@/features/letters/LettersPage');
const { default: LetterPage } = await import('@/features/letters/LetterPage');
const { default: NewLetterPage } = await import('@/features/letters/NewLetterPage');

const letter = (over) => ({ id: 'l1', type: 'noc', title: 'No objection', employee: { id: 'u2', name: 'Arjun' }, madeBy: 'Neha', createdAt: '2026-12-01T05:00:00Z', sentAt: null, sentTo: '', ...over });
const full = (over) => letter({ body: '<p>To whom</p>', emails: { signIn: 'arjun@firm.test', personal: 'arjun@home.test' }, ...over });
const show = (path) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="employee/letters" element={<LettersPage />} />
          <Route path="employee/letters/new" element={<NewLetterPage />} />
          <Route path="employee/letters/:id" element={<LetterPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const signIn = (permissions) => useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'u1', name: 'Neha', role: 'employee' }, company: {}, permissions, modules: ['letters'] });

describe('letters', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset().mockResolvedValue({ message: 'ok', data: [], meta: { page: 1, total: 0, totalPages: 1 } }));
    mocks.people.mockResolvedValue({ data: [{ id: 'u2', name: 'Arjun', code: 'EMP2' }] });
    signIn(['letters.view', 'letters.generate', 'letters.send', 'letters.delete']);
  });

  it('makes a letter, pointing out what is missing', async () => {
    const user = userEvent.setup();
    mocks.draft.mockResolvedValue({ data: { title: 'Experience', body: '<p>Until {last_working_date}</p>', missing: [{ key: 'last_working_date', label: 'Last working date' }] } });
    mocks.create
      .mockRejectedValueOnce({ response: { data: { message: 'Check it', details: [{ path: 'body', message: 'Fill in {last_working_date}, or take it out' }] } } })
      .mockResolvedValueOnce({ message: 'Letter saved', data: full() });
    mocks.get.mockResolvedValue({ data: full() });
    show('/employee/letters');
    await user.click(await screen.findByRole('link', { name: 'New letter' }));
    await screen.findByRole('option', { name: 'Arjun (EMP2)' });
    await user.selectOptions(screen.getByLabelText('Letter'), 'Experience letter');
    await user.selectOptions(screen.getByLabelText('Employee'), 'Arjun (EMP2)');
    expect(await screen.findByText(/Not known for this employee: last working date/)).toBeInTheDocument();
    expect(mocks.draft).toHaveBeenLastCalledWith({ userId: 'u2', type: 'experience' });
    await user.click(screen.getByRole('button', { name: 'Save letter' }));
    expect(await screen.findByText(/or take it out/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save letter' }));
    expect(await screen.findByText('To whom')).toBeInTheDocument();
    expect(mocks.create.mock.calls[1][0]).toMatchObject({ userId: 'u2', type: 'experience', title: 'Experience' });
  });

  it('emails a letter to the address chosen, after which it cannot be edited', async () => {
    const user = userEvent.setup();
    mocks.get.mockResolvedValue({ data: full() });
    mocks.send.mockResolvedValue({ message: 'Letter sent', data: full({ sentAt: '2026-12-02T05:00:00Z', sentTo: 'arjun@home.test' }) });
    show('/employee/letters/l1');
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Email' }));
    const dialog = screen.getByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('To'), 'personal');
    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(mocks.send).toHaveBeenCalledWith('l1', { to: 'personal' }));
    expect(await screen.findByRole('button', { name: 'Email again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('shows an employee their own letters, without the tools', async () => {
    const user = userEvent.setup();
    signIn(['letters.view']);
    const sent = { sentAt: '2026-12-02T05:00:00Z', sentTo: 'arjun@firm.test' };
    mocks.mine.mockResolvedValue({ data: [letter(sent)] });
    mocks.get.mockResolvedValue({ data: full({ ...sent, emails: undefined }) });
    show('/employee/letters');
    await user.click(await screen.findByRole('link', { name: 'No objection' }));
    expect(await screen.findByText('To whom')).toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent.trim())).toEqual(['PDF']);
    expect(mocks.list).not.toHaveBeenCalled();
  });
});
