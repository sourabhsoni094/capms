import { usePermission } from './usePermission';

/**
 * Render children only if the user has the permission(s).
 * <Can permission="task.create">...</Can>
 * <Can anyOf={['leave.approve','attendance.approve']}>...</Can>
 * <Can module="payroll" fallback={<Upsell/>}>...</Can>
 * UI hiding only - the API enforces the same rules.
 */
export function Can({ permission, anyOf, module, roles, fallback = null, children }) {
  const { can, canAny, hasModule, role } = usePermission();
  const allowed =
    hasModule(module) && can(permission) && (!anyOf || canAny(anyOf)) && (!roles || roles.includes(role));
  return allowed ? children : fallback;
}
