import { moduleOf, ROLES, withViewPermissions } from '@capms/shared';
import { Role, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/pagination.js';
import { assertHolds } from './access.js';
import { audit, changesBetween } from './audit.service.js';

const item = (r, users = 0) => ({
  id: String(r._id),
  name: r.name,
  description: r.description,
  permissions: [...r.permissions],
  users,
  createdAt: r.createdAt,
});

/**
 * Roles of one kind: platform staff roles, or the roles a firm makes for its employees.
 * Firm queries are scoped to the firm by the tenant plugin.
 */
function roleService({ scope, userRole, actions, person, checkModules }) {
  const countUsers = (roleId) => User.countDocuments({ role: userRole, roleId });

  async function load(id) {
    const role = await Role.findOne({ _id: id, scope });
    if (!role) throw ApiError.notFound('Role not found', { code: 'ROLE_NOT_FOUND' });
    return role;
  }

  async function assertNameFree(name, exceptId) {
    const rx = new RegExp(`^${escapeRegex(name)}$`, 'i');
    if (await Role.exists({ scope, name: rx, ...(exceptId && { _id: { $ne: exceptId } }) })) throw ApiError.conflict('A role with this name already exists', { code: 'DUPLICATE' });
  }

  /** New permissions must be in the plan. Ones the role already has stay, so a plan change loses nothing. */
  function assertInPlan(req, permissions, before = []) {
    const outside = checkModules ? permissions.find((p) => !before.includes(p) && !req.modules.has(moduleOf(p))) : null;
    if (outside) throw ApiError.badRequest('This role includes a module that is not in your plan', { code: 'MODULE_NOT_IN_PLAN' });
  }

  return {
    load,

    async list() {
      const [roles, counts] = await Promise.all([
        Role.find({ scope }).sort({ name: 1 }).lean(),
        User.aggregate([
          { $match: { role: userRole, roleId: { $ne: null }, isDeleted: { $ne: true } } },
          { $group: { _id: '$roleId', n: { $sum: 1 } } },
        ]),
      ]);
      const byId = new Map(counts.map((c) => [String(c._id), c.n]));
      return roles.map((r) => item(r, byId.get(String(r._id))));
    },

    async create(req, data) {
      const permissions = withViewPermissions(data.permissions);
      assertInPlan(req, permissions);
      assertHolds(req, permissions);
      await assertNameFree(data.name);
      const role = await Role.create({ ...data, permissions, scope, createdBy: req.user._id });
      await audit(req, actions.created, { entity: 'Role', entityId: role._id, meta: { name: role.name, permissions } });
      return item(role);
    },

    async update(req, id, data) {
      const role = await load(id);
      if (String(req.user.roleId) === String(role._id)) throw ApiError.forbidden('You cannot change your own role', { code: 'SELF_CHANGE' });
      const permissions = withViewPermissions(data.permissions);
      const before = [...role.permissions];
      const old = { name: role.name, description: role.description };
      assertInPlan(req, permissions, before);
      // Both sides: nobody may strip a role that outranks them either.
      assertHolds(req, [...before, ...permissions]);
      await assertNameFree(data.name, role._id);
      role.set({ ...data, permissions, updatedBy: req.user._id });
      await role.save();
      await audit(req, actions.updated, {
        entity: 'Role',
        entityId: role._id,
        meta: { name: role.name, added: permissions.filter((p) => !before.includes(p)), removed: before.filter((p) => !permissions.includes(p)), changes: changesBetween(old, role, ['name', 'description']) },
      });
      return item(role, await countUsers(role._id));
    },

    async remove(req, id) {
      const role = await load(id);
      assertHolds(req, role.permissions);
      const users = await countUsers(role._id);
      if (users) {
        throw ApiError.conflict(`${users} ${person}${users === 1 ? ' has' : 's have'} this role. Give them another role first.`, { code: 'ROLE_IN_USE' });
      }
      await role.softDelete(req.user._id);
      await audit(req, actions.deleted, { entity: 'Role', entityId: role._id, meta: { name: role.name } });
    },
  };
}

export const platformRoles = roleService({
  scope: 'platform',
  userRole: ROLES.ADMIN,
  person: 'staff member',
  actions: { created: 'platform_role.created', updated: 'platform_role.updated', deleted: 'platform_role.deleted' },
});

export const firmRoles = roleService({
  scope: 'company',
  userRole: ROLES.EMPLOYEE,
  person: 'employee',
  checkModules: true,
  actions: { created: 'role.created', updated: 'role.updated', deleted: 'role.deleted' },
});
