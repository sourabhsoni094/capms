import { ADMIN_PERMISSION_LIST, EMPLOYEE_SELF_SERVICE, MODULE_LIST, PERMISSION_LIST, ROLES, moduleOf } from '@capms/shared';
import { Role } from '../models/index.js';

/** Module keys available to a company (from its plan + overrides). */
export const companyModules = (company) => (company?.modules || []).filter((m) => MODULE_LIST.includes(m));

/**
 * Effective permissions = (module in company's plan) AND (user's role grants it).
 * - Admin: every platform + module permission; platform staff with a role get that role's.
 * - Company owner / company role without custom role: every permission in the plan.
 * - Employee: custom role permissions + self-service defaults, filtered by plan modules.
 */
export async function resolvePermissions(user, company) {
  if (user.role === ROLES.ADMIN) {
    // Super admin (no platform role) holds every platform and module permission.
    if (!user.roleId) return { modules: [...MODULE_LIST], permissions: [...ADMIN_PERMISSION_LIST, ...PERMISSION_LIST] };
    const role = await Role.findById(user.roleId).lean();
    const perms = role?.permissions || [];
    return { modules: [...new Set(perms.map(moduleOf))], permissions: perms };
  }

  const modules = companyModules(company);
  const inPlan = (p) => modules.includes(moduleOf(p));

  let granted;
  if (user.role === ROLES.COMPANY && (user.isOwner || !user.roleId)) {
    granted = PERMISSION_LIST;
  } else {
    const role = user.roleId ? await Role.findById(user.roleId).lean() : null;
    granted = [...new Set([...(role?.permissions || []), ...EMPLOYEE_SELF_SERVICE])];
  }
  return { modules, permissions: granted.filter(inPlan) };
}
