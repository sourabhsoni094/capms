import { ADMIN_MODULE_ACTIONS, ADMIN_MODULE_LABELS, ADMIN_MODULE_LIST, ADMIN_PERMISSION_LABELS, platformRoleSchema } from '@capms/shared';
import { RolesManager } from '@/components/roles/RolesManager';
import { rolesApi } from './api';

const PLATFORM_ROLES = {
  api: rolesApi,
  schema: platformRoleSchema,
  queryKey: ['admin-roles'],
  refresh: [['admin-roles'], ['admin-staff']],
  modules: ADMIN_MODULE_LIST,
  moduleLabels: ADMIN_MODULE_LABELS,
  moduleActions: ADMIN_MODULE_ACTIONS,
  permissionLabels: ADMIN_PERMISSION_LABELS,
  always: [],
  permission: { create: 'platform_users.create', edit: 'platform_users.edit', remove: 'platform_users.delete' },
  people: 'staff',
  example: 'Support Executive',
  emptyText: 'Create a role before inviting staff.',
};

export const RolesTab = () => <RolesManager kind={PLATFORM_ROLES} />;
