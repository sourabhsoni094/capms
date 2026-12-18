export const MODULES = Object.freeze({
  USERS: 'users',
  ROLES: 'roles',
  ATTENDANCE: 'attendance',
  LEAVE: 'leave',
  TIMESHEET: 'timesheet',
  PAYROLL: 'payroll',
  TASKS: 'tasks',
  WORKBOARD: 'workboard',
  CLIENTS: 'clients',
  BILLING: 'billing',
  DRIVE: 'drive',
  SETTINGS: 'settings',
  LETTERS: 'letters',
});

export const MODULE_LIST = Object.values(MODULES);

export const MODULE_LABELS = Object.freeze({
  users: 'Employees & Users',
  roles: 'Roles & Permissions',
  attendance: 'Attendance',
  leave: 'Leave',
  timesheet: 'Timesheet',
  payroll: 'Payroll',
  tasks: 'Tasks',
  workboard: 'Workboard',
  clients: 'Clients',
  billing: 'Billing & Invoices',
  drive: 'My Drive',
  settings: 'Settings',
  letters: 'Letters',
});

const CRUD = ['view', 'create', 'edit', 'delete'];

/** Module-specific actions on top of CRUD. */
const EXTRA_ACTIONS = {
  users: ['invite'],
  attendance: ['approve', 'export'],
  leave: ['approve'],
  timesheet: ['approve', 'export'],
  payroll: ['generate', 'finalise', 'export'],
  tasks: ['assign'],
  billing: ['send', 'record_payment'],
  drive: ['share'],
  letters: ['generate', 'send'],
};

/** { users: ['view','create',...,'invite'], ... } */
export const MODULE_ACTIONS = Object.freeze(
  Object.fromEntries(MODULE_LIST.map((m) => [m, [...CRUD, ...(EXTRA_ACTIONS[m] || [])]])),
);

/** Flat list of every permission key, e.g. "payroll.generate". */
export const PERMISSION_LIST = Object.freeze(
  MODULE_LIST.flatMap((m) => MODULE_ACTIONS[m].map((a) => `${m}.${a}`)),
);

export const permissionKey = (module, action) => `${module}.${action}`;
export const moduleOf = (permission) => permission.split('.')[0];

/**
 * Self-service permissions every employee gets regardless of custom role
 * (own attendance, own leave, own timesheet, own tasks, own payslips, own letters, shared drive).
 * Scoping to "own records" is enforced by the service layer.
 */
export const EMPLOYEE_SELF_SERVICE = Object.freeze([
  'attendance.view',
  'attendance.create',
  'leave.view',
  'leave.create',
  'timesheet.view',
  'timesheet.create',
  'timesheet.edit',
  'tasks.view',
  'workboard.view',
  'payroll.view',
  'letters.view',
  'drive.view',
]);

/* ---------------- Platform (Admin panel) permissions ---------------- */

export const ADMIN_MODULES = Object.freeze({
  COMPANIES: 'companies',
  PLANS: 'plans',
  COUPONS: 'coupons',
  PAYMENTS: 'payments',
  PLATFORM_USERS: 'platform_users',
  SYSTEM_SETTINGS: 'system_settings',
  AUDIT_LOG: 'audit_log',
});

export const ADMIN_MODULE_LIST = Object.values(ADMIN_MODULES);

export const ADMIN_MODULE_LABELS = Object.freeze({
  companies: 'Companies',
  plans: 'Plans',
  coupons: 'Coupons',
  payments: 'Payments',
  platform_users: 'Platform Users & Roles',
  system_settings: 'System Settings',
  audit_log: 'Audit Log',
});

/** Only actions the Admin panel really has, so the role checklist never offers a no-op. */
export const ADMIN_MODULE_ACTIONS = Object.freeze({
  companies: ['view', 'suspend', 'impersonate', 'override'],
  plans: CRUD,
  coupons: CRUD,
  payments: ['view', 'edit', 'refund', 'export'],
  platform_users: CRUD,
  system_settings: ['view', 'edit'],
  audit_log: ['view', 'export'],
});

/** Checklist wording where the action name alone is unclear. */
export const ADMIN_PERMISSION_LABELS = Object.freeze({
  'companies.suspend': 'Suspend / activate',
  'companies.impersonate': 'View as company',
  'companies.override': 'Assign plan & extras',
  'payments.edit': 'Run billing jobs',
  'payments.export': 'Export CSV',
  'platform_users.create': 'Invite staff, create roles',
  'platform_users.edit': 'Edit staff & roles',
  'platform_users.delete': 'Delete roles',
  'audit_log.export': 'Export CSV',
});

export const ADMIN_PERMISSION_LIST = Object.freeze(
  ADMIN_MODULE_LIST.flatMap((m) => ADMIN_MODULE_ACTIONS[m].map((a) => `${m}.${a}`)),
);

/** Any action on a module needs its `view`; add the missing ones and drop duplicates. */
export const withViewPermissions = (permissions) => [
  ...new Set(permissions.flatMap((p) => [`${moduleOf(p)}.view`, p])),
];
