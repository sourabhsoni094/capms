import {
  BadgeIndianRupee,
  Building2,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  Clock,
  CreditCard,
  FileText,
  FolderOpen,
  Gauge,
  KanbanSquare,
  Layers,
  ScrollText,
  Settings,
  ShieldCheck,
  TicketPercent,
  Timer,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';

/**
 * Sidebar per role. An item shows only when its `module` is in the plan and the user has
 * `permission` (or any of `anyOf`). `ready: false` routes to a placeholder until its phase ships.
 */
export const NAV = {
  admin: [
    { label: 'Dashboard', to: '/admin', icon: Gauge, end: true, ready: true },
    { label: 'Companies', to: '/admin/companies', icon: Building2, permission: 'companies.view', ready: true },
    { label: 'Users & Roles', to: '/admin/users', icon: UserCog, permission: 'platform_users.view', ready: true },
    { label: 'Plans', to: '/admin/plans', icon: Layers, permission: 'plans.view', ready: true },
    { label: 'Coupons', to: '/admin/coupons', icon: TicketPercent, permission: 'coupons.view', ready: true },
    { label: 'Payments', to: '/admin/payments', icon: CreditCard, permission: 'payments.view', ready: true },
    { section: 'Internal team' },
    { label: 'Clients', to: '/admin/clients', icon: Building2 },
    { label: 'Tasks', to: '/admin/tasks', icon: KanbanSquare },
    { label: 'Task Calendar', to: '/admin/calendar', icon: CalendarDays },
    { label: 'Attendance', to: '/admin/attendance', icon: Clock },
    { label: 'Leave', to: '/admin/leave', icon: CalendarCheck },
    { label: 'Timesheet', to: '/admin/timesheet', icon: Timer },
    { label: 'Payslips', to: '/admin/payslips', icon: Wallet },
    { section: 'Platform' },
    { label: 'System Settings', to: '/admin/settings', icon: Settings, permission: 'system_settings.view', ready: true },
    { label: 'Audit Log', to: '/admin/audit-log', icon: ScrollText, permission: 'audit_log.view' },
  ],
  company: [
    { label: 'Dashboard', to: '/company', icon: Gauge, end: true, ready: true },
    { label: 'Employees', to: '/company/employees', icon: Users, module: 'users', permission: 'users.view', ready: true },
    { label: 'Roles', to: '/company/roles', icon: ShieldCheck, module: 'roles', permission: 'roles.view' },
    { section: 'People' },
    { label: 'Attendance', to: '/company/attendance', icon: Clock, module: 'attendance', permission: 'attendance.view' },
    { label: 'Leave', to: '/company/leave', icon: CalendarCheck, module: 'leave', permission: 'leave.view' },
    { label: 'Timesheet', to: '/company/timesheet', icon: Timer, module: 'timesheet', permission: 'timesheet.view' },
    { label: 'Payroll', to: '/company/payroll', icon: Wallet, module: 'payroll', permission: 'payroll.view' },
    { section: 'Work' },
    { label: 'Workboard', to: '/company/workboard', icon: KanbanSquare, module: 'tasks', permission: 'tasks.view' },
    { label: 'Task Calendar', to: '/company/calendar', icon: CalendarDays, module: 'tasks', permission: 'tasks.view' },
    { label: 'Clients', to: '/company/clients', icon: Building2, module: 'clients', permission: 'clients.view' },
    { label: 'Billing', to: '/company/billing', icon: BadgeIndianRupee, module: 'billing', permission: 'billing.view' },
    { label: 'My Drive', to: '/company/drive', icon: FolderOpen, module: 'drive', permission: 'drive.view' },
    { label: 'Letters', to: '/company/letters', icon: FileText, module: 'letters', permission: 'letters.view' },
    { section: 'Firm' },
    { label: 'Plan', to: '/company/plan', icon: CreditCard, ownerOnly: true, ready: true },
    { label: 'Settings', to: '/company/settings', icon: Settings, module: 'settings', permission: 'settings.view' },
  ],
  employee: [
    { label: 'Dashboard', to: '/employee', icon: Gauge, end: true, ready: true },
    { label: 'My Attendance', to: '/employee/attendance', icon: Clock, module: 'attendance' },
    { label: 'Leave', to: '/employee/leave', icon: CalendarCheck, module: 'leave' },
    { label: 'My Timesheet', to: '/employee/timesheet', icon: Timer, module: 'timesheet' },
    { label: 'My Tasks', to: '/employee/tasks', icon: ClipboardList, module: 'tasks' },
    { label: 'My Payslips', to: '/employee/payslips', icon: Wallet, module: 'payroll' },
    { label: 'My Letters', to: '/employee/letters', icon: FileText, module: 'letters' },
    { label: 'Shared Drive', to: '/employee/drive', icon: FolderOpen, module: 'drive' },
    { section: 'Team', requiresAny: ['users.view', 'clients.view', 'billing.view'] },
    { label: 'Employees', to: '/employee/team', icon: Users, module: 'users', permission: 'users.view', ready: true },
    { label: 'Clients', to: '/employee/clients', icon: Building2, module: 'clients', permission: 'clients.view' },
    { label: 'Billing', to: '/employee/billing', icon: BadgeIndianRupee, module: 'billing', permission: 'billing.view' },
  ],
};

/** Filter a role's nav by plan modules and permissions; drops empty section headers. */
export function buildNav(role, { can, canAny, hasModule, isOwner }) {
  const items = (NAV[role] || []).filter((item) => {
    if (item.section) return !item.requiresAny || canAny(item.requiresAny);
    if (item.ownerOnly && !isOwner) return false;
    return hasModule(item.module) && can(item.permission) && (!item.anyOf || canAny(item.anyOf));
  });
  return items.filter((item, i) => !item.section || (items[i + 1] && !items[i + 1].section));
}
