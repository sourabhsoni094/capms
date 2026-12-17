import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { Can } from '@/components/auth/Can';
import { buildNav } from '@/config/navigation';
import { useAuthStore } from '@/stores/auth';

const session = (overrides = {}) =>
  useAuthStore.getState().setSession({
    accessToken: 't',
    user: { id: '1', name: 'Priya Nair', role: 'employee', isOwner: false },
    company: { id: 'c', name: 'Firm', accessLevel: 'full' },
    modules: ['users', 'tasks', 'leave'],
    permissions: ['users.view', 'tasks.view', 'leave.view', 'leave.approve'],
    ...overrides,
  });

describe('<Can>', () => {
  beforeEach(() => session());

  it('renders children when the permission is granted', () => {
    render(<Can permission="leave.approve">approve</Can>);
    expect(screen.getByText('approve')).toBeInTheDocument();
  });

  it('hides children and shows fallback when not granted', () => {
    render(
      <Can permission="payroll.generate" fallback={<span>nope</span>}>
        run payroll
      </Can>,
    );
    expect(screen.queryByText('run payroll')).not.toBeInTheDocument();
    expect(screen.getByText('nope')).toBeInTheDocument();
  });

  it('hides children when the module is not in the plan', () => {
    render(<Can module="payroll">payroll</Can>);
    expect(screen.queryByText('payroll')).not.toBeInTheDocument();
  });

  it('supports anyOf', () => {
    render(<Can anyOf={['payroll.generate', 'leave.approve']}>approver</Can>);
    expect(screen.getByText('approver')).toBeInTheDocument();
  });
});

describe('buildNav', () => {
  const helpers = (permissions, modules, role = 'company') => ({
    can: (p) => !p || [p].flat().every((x) => permissions.includes(x)),
    canAny: (ps = []) => ps.length === 0 || ps.some((x) => permissions.includes(x)),
    hasModule: (m) => !m || role === 'admin' || modules.includes(m),
  });

  it('only shows company items whose module is in the plan and permission is granted', () => {
    const items = buildNav('company', { ...helpers(['users.view', 'tasks.view'], ['users', 'tasks']), isOwner: true });
    const labels = items.filter((i) => !i.section).map((i) => i.label);
    expect(labels).toEqual(expect.arrayContaining(['Dashboard', 'Employees', 'Workboard', 'Plan']));
    expect(labels).not.toContain('Payroll');
    expect(labels).not.toContain('Billing');
  });

  it('drops section headers that have no visible items', () => {
    const items = buildNav('company', { ...helpers([], []), isOwner: false });
    expect(items.some((i) => i.section)).toBe(false);
    expect(items.map((i) => i.label)).toEqual(['Dashboard']);
  });

  it('hides the Plan item from non-owner company users', () => {
    const items = buildNav('company', { ...helpers([], []), isOwner: false });
    expect(items.find((i) => i.label === 'Plan')).toBeUndefined();
  });
});
