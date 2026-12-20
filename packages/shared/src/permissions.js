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

/** Any of these lets someone see every employee's attendance, not just their own. */
export const ATTENDANCE_TEAM_PERMISSIONS = Object.freeze(['attendance.approve', 'attendance.edit', 'attendance.export']);

/** Any of these lets someone see every employee's leave. */
export const LEAVE_TEAM_PERMISSIONS = Object.freeze(['leave.approve', 'leave.edit', 'leave.delete']);

/** Any of these lets someone see every employee's hours. */
export const TIMESHEET_TEAM_PERMISSIONS = Object.freeze(['timesheet.approve', 'timesheet.export']);

/** Any of these lets someone see everyone's payslips. */
export const PAYROLL_TEAM_PERMISSIONS = Object.freeze(['payroll.create', 'payroll.generate', 'payroll.finalise', 'payroll.export']);

/** Any of these lets someone see every task, not just those they were given or made themselves. */
export const TASK_TEAM_PERMISSIONS = Object.freeze(['tasks.assign', 'tasks.edit', 'tasks.delete']);

/** Checklist wording for firm roles where the action name alone is unclear. */
export const PERMISSION_LABELS = Object.freeze({
  'users.create': 'Add departments & branches',
  'users.edit': 'Edit employees & see personal details',
  'users.delete': 'Delete departments & branches',
  'users.invite': 'Invite employees',
  'attendance.view': 'View own',
  'attendance.create': 'Clock in & out',
  'attendance.edit': "Edit everyone's days",
  'attendance.delete': 'Clear edited days',
  'attendance.approve': 'See everyone & approve corrections',
  'attendance.export': 'See everyone & export',
  'leave.view': 'View own',
  'leave.create': 'Apply for leave',
  'leave.edit': 'Change balances',
  'leave.delete': 'Cancel approved leave',
  'leave.approve': 'See everyone & approve',
  'timesheet.view': 'View own',
  'timesheet.create': 'Log own hours',
  'timesheet.edit': 'Edit own hours',
  'timesheet.delete': 'Reopen approved weeks',
  'timesheet.approve': 'See everyone & approve weeks',
  'timesheet.export': 'See everyone & export reports',
  'payroll.view': 'View own payslips',
  'payroll.create': 'See everyone & add bonuses',
  'payroll.edit': 'Edit salary & bank details',
  'payroll.delete': 'Reopen & delete a month',
  'payroll.finalise': 'See everyone & finalise',
  'payroll.export': 'See everyone, bank file & export',
  'payroll.generate': 'See salaries & run payroll',
  'tasks.view': 'View own',
  'tasks.create': 'Add tasks for oneself',
  'tasks.edit': "Edit everyone's tasks",
  'tasks.delete': 'Delete tasks',
  'tasks.assign': 'See everyone & give out tasks',
  'workboard.view': 'Use the board',
  'clients.view': 'See clients & their documents',
  'clients.create': 'Add & import clients',
  'drive.view': 'See what is shared with them',
  'drive.create': 'Add files & folders of their own',
  'drive.edit': 'See & change everything',
  'drive.delete': 'Delete for good',
  'drive.share': 'Share files & folders',
  'billing.view': 'See invoices & payments',
  'billing.create': 'Make drafts',
  'billing.edit': 'Edit & delete drafts',
  'billing.delete': 'Credit notes & cancelling',
  'billing.send': 'Issue & email invoices',
  'letters.view': 'View own',
  'letters.edit': 'Edit templates & unsent letters',
  'letters.delete': 'Delete letters',
  'letters.generate': "See everyone's & make letters",
  'letters.send': 'Email letters to employees',
});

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
