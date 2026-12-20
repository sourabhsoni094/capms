import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import AuditLogPage from '@/features/admin/audit/AuditLogPage';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/lib/download', () => ({ downloadFile: vi.fn(async () => {}) }));

const person = (name, email = null) => ({ id: '1', name, email });
const entry = (over) => ({ id: 'x', at: '2026-12-18T06:00:00Z', label: 'Signed in', alert: false, actor: person('Asha'), viewedAs: null, company: null, target: null, changes: [], details: {}, ip: '1.2.3.4', userAgent: 'Edge', ...over });
const ENTRIES = [
  entry({ id: 'a', label: 'Edited plan', target: 'Starter', changes: [{ field: 'priceMonthly', from: 999, to: 1099 }, { field: 'isPopular', from: false, to: true }, { field: 'description', from: '', to: 'New' }] }),
  entry({ id: 'b', label: 'Failed sign-in', alert: true, actor: person('ghost@x.test'), details: { reason: 'bad_password' } }),
  entry({ id: 'c', label: 'Invited user', viewedAs: person('Rakesh'), company: { id: 'c1', name: 'Sharma & Associates' } }),
];
let get;

function open(permissions = ['audit_log.view', 'audit_log.export', 'companies.view']) {
  useAuthStore.getState().setSession({ accessToken: 't', user: { id: 'a', name: 'Admin', role: 'admin', roleId: null }, permissions, modules: [] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AuditLogPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const lastParams = () => get.mock.calls.at(-1)[1].params;
const openRow = async (user, text) => {
  await user.click(within((await screen.findByText(text, { selector: 'td *' })).closest('tr')).getByRole('button', { name: 'Details' }));
  return screen.getByRole('dialog');
};

beforeEach(() => {
  downloadFile.mockClear();
  get = vi.spyOn(api, 'get').mockImplementation(async (_url, { params }) => {
    const data = params.firm === 'none' ? [] : ENTRIES;
    return { data: { data, meta: { page: params.page, limit: 25, total: data.length ? 60 : 0, totalPages: data.length ? 3 : 1 } } };
  });
});

describe('audit log UI', () => {
  it('shows what changed in plain words', async () => {
    const dialog = await openRow(open(), 'Edited plan');
    expect(dialog).toHaveTextContent('Edited plan: Starter');
    const rows = within(dialog).getAllByRole('row').map((r) => r.textContent);
    expect(rows).toEqual(['FieldBeforeAfter', 'Price monthly9991099', 'Is popularNoYes', 'Description(empty)New']);
    expect(dialog).toHaveTextContent('1.2.3.4');
  });

  it('explains failed sign-ins and view-as', async () => {
    const user = open();
    expect(await openRow(user, 'Failed sign-in')).toHaveTextContent('Bad password');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    const dialog = await openRow(user, 'Invited user');
    expect(dialog).toHaveTextContent('Viewing asRakesh');
    expect(within(dialog).getByRole('link', { name: 'Sharma & Associates' })).toHaveAttribute('href', '/admin/companies/c1');
  });

  it('filters, returns to page one, exports the same filters and clears', async () => {
    const user = open();
    await user.click(await screen.findByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(lastParams().page).toBe(2));
    await user.selectOptions(screen.getByLabelText('Filter by action'), 'plans');
    await user.type(screen.getByLabelText('Filter by person'), 'asha');
    await waitFor(() => expect(lastParams()).toEqual({ action: 'plans', person: 'asha', page: 1, limit: 25 }));
    await user.click(screen.getByRole('button', { name: /export/i }));
    expect(downloadFile).toHaveBeenCalledWith('/admin/audit-logs/export', { action: 'plans', person: 'asha' }, 'audit-log.csv');
    await user.type(screen.getByLabelText('Filter by firm'), 'none');
    await user.click(await screen.findByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Edited plan', { selector: 'td *' })).toBeInTheDocument();
  });

  it('hides export and firm links without permission', async () => {
    const dialog = await openRow(open(['audit_log.view']), 'Invited user');
    expect(within(dialog).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /export/i })).not.toBeInTheDocument();
  });
});
