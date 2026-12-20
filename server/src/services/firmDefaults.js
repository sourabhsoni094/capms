import { DEFAULT_SHIFT, MODULE_LIST } from '@capms/shared';
import { LeaveType, PayComponent, Role, Shift } from '../models/index.js';

/** Roles every firm starts with. They can change or delete them. */
const ROLE_TEMPLATES = {
  Partner: { description: 'Firm partner with broad access', permissions: MODULE_LIST.flatMap((m) => [`${m}.view`, `${m}.create`, `${m}.edit`]) },
  Manager: {
    description: 'Manages team work, approvals and clients',
    permissions: [
      'users.view', 'attendance.view', 'attendance.approve', 'leave.view', 'leave.approve',
      'timesheet.view', 'timesheet.approve', 'tasks.view', 'tasks.create', 'tasks.edit', 'tasks.assign',
      'workboard.view', 'clients.view', 'clients.create', 'clients.edit', 'billing.view', 'drive.view', 'drive.create',
    ],
  },
  'Article Assistant': { description: 'Trainee working on assigned tasks', permissions: ['clients.view', 'drive.view', 'drive.create'] },
  Accountant: {
    description: 'Handles billing and payroll',
    permissions: ['clients.view', 'billing.view', 'billing.create', 'billing.edit', 'billing.send', 'billing.record_payment', 'payroll.view', 'payroll.generate'],
  },
};

const LEAVE_TYPES = [
  { name: 'Casual leave', code: 'CL', paid: true, yearlyQuota: 12, carryForwardMax: 0, encashable: false },
  { name: 'Sick leave', code: 'SL', paid: true, yearlyQuota: 7, carryForwardMax: 0, encashable: false },
  { name: 'Earned leave', code: 'EL', paid: true, yearlyQuota: 15, carryForwardMax: 30, encashable: true },
  { name: 'Leave without pay', code: 'LOP', paid: false, yearlyQuota: 0, carryForwardMax: 0, encashable: false },
];

const PAY_COMPONENTS = [
  { name: 'House rent allowance', code: 'HRA', type: 'earning', calc: 'percent_of_basic', value: 40, taxable: true, isActive: true },
  { name: 'Special allowance', code: 'SPL', type: 'earning', calc: 'fixed', value: 0, taxable: true, isActive: true },
  { name: 'Provident fund', code: 'PF', type: 'deduction', calc: 'percent_of_basic', value: 12, wageCeiling: 15000, employerValue: 12, taxable: false, isActive: true },
  { name: 'Employees’ state insurance', code: 'ESI', type: 'deduction', calc: 'percent_of_gross', value: 0.75, grossLimit: 21000, employerValue: 3.25, taxable: false, isActive: true },
  { name: 'Professional tax', code: 'PT', type: 'deduction', calc: 'fixed', value: 200, taxable: false, isActive: true },
  { name: 'Income tax (TDS)', code: 'TDS', type: 'deduction', calc: 'fixed', value: 0, taxable: false, isActive: true },
];

/** Starting roles, shift, leave types and pay components for a new firm. Returns the roles by name. */
export async function createFirmDefaults(companyId, createdBy) {
  const own = { companyId, createdBy };
  const roles = await Role.create(Object.entries(ROLE_TEMPLATES).map(([name, t]) => ({ ...t, name, scope: 'company', ...own })));
  await Promise.all([
    Shift.create({ ...DEFAULT_SHIFT, isDefault: true, ...own }),
    LeaveType.create(LEAVE_TYPES.map((t) => ({ ...t, ...own }))),
    PayComponent.create(PAY_COMPONENTS.map((c) => ({ ...c, ...own }))),
  ]);
  return Object.fromEntries(roles.map((r) => [r.name, r]));
}
