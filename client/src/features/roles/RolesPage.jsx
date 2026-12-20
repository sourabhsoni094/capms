import { companyRoleSchema, EMPLOYEE_SELF_SERVICE, MODULE_ACTIONS, MODULE_LABELS, MODULE_LIST, PERMISSION_LABELS } from '@capms/shared';
import { RolesManager } from '@/components/roles/RolesManager';
import { PageHeader } from '@/components/ui/page-header';
import { firmRolesApi } from '@/features/firm/api';
import { useAuthStore } from '@/stores/auth';

const FIRM_ROLES = {
  api: firmRolesApi,
  schema: companyRoleSchema,
  queryKey: ['firm-roles'],
  refresh: [['firm-roles'], ['employees'], ['employee'], ['employee-options']],
  moduleLabels: MODULE_LABELS,
  moduleActions: MODULE_ACTIONS,
  permissionLabels: PERMISSION_LABELS,
  always: EMPLOYEE_SELF_SERVICE,
  permission: { create: 'roles.create', edit: 'roles.edit', remove: 'roles.delete' },
  people: 'people',
  example: 'Audit Senior',
  note: 'Ticked boxes that cannot be changed are what every employee can do for themselves.',
  emptyText: 'Create a role, then give it to employees on their page.',
};

export default function RolesPage() {
  const planModules = useAuthStore((s) => s.modules);
  return (
    <>
      <PageHeader title="Roles & permissions" description="What each kind of employee can see and do. Only modules in your plan are listed." />
      <RolesManager kind={{ ...FIRM_ROLES, modules: MODULE_LIST.filter((m) => planModules.includes(m)) }} />
    </>
  );
}
