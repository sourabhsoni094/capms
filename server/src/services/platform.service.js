import { ROLES, USER_STATUS, withViewPermissions } from '@capms/shared';
import { Company, Role, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/pagination.js';
import { audit } from './audit.service.js';
import { sendInvite } from './auth.service.js';
import { settings } from './settings.service.js';
import { revokeAllForUser } from './token.service.js';

/**
 * Platform staff are users with role=admin AND a platform role. An admin without a role is
 * the super admin: full access, and never editable here.
 *
 * Escalation guard: nobody can grant, edit or manage access beyond the permissions they hold.
 */
const platformInviter = () => ({ name: settings().general.appName });

function assertHolds(req, permissions) {
  const extra = permissions.filter((p) => !req.permissions.has(p));
  if (extra.length) {
    throw ApiError.forbidden('You can only manage access that you have yourself', { code: 'PRIVILEGE_ESCALATION', details: { permissions: extra } });
  }
}

async function loadRole(id) {
  const role = await Role.findOne({ _id: id, scope: 'platform' });
  if (!role) throw ApiError.notFound('Role not found', { code: 'ROLE_NOT_FOUND' });
  return role;
}

/** A staff member the current user is allowed to change. */
async function loadManageable(req, id) {
  const user = await User.findOne({ _id: id, role: ROLES.ADMIN });
  if (!user) throw ApiError.notFound('Staff member not found');
  if (!user.roleId) throw ApiError.forbidden('The super admin account cannot be changed here', { code: 'SUPER_ADMIN_PROTECTED' });
  const role = await Role.findById(user.roleId).lean();
  assertHolds(req, role?.permissions || []);
  return user;
}

const assertNotSelf = (req, user) => {
  if (String(user._id) === String(req.user._id)) throw ApiError.forbidden('You cannot change your own access', { code: 'SELF_CHANGE' });
};

const staffItem = (user, role) => ({
  ...user.toSafeJSON(),
  isSuperAdmin: !user.roleId,
  roleName: user.roleId ? role?.name || 'Deleted role' : 'Super admin',
  createdAt: user.createdAt,
});

const searchFilter = (search) => {
  const rx = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
  return [{ name: rx }, { email: rx }];
};

/* ------------------------------- staff ------------------------------- */

export async function listStaff({ search, status, roleId, skip, limit, sort }) {
  const filter = { role: ROLES.ADMIN };
  if (Object.values(USER_STATUS).includes(status)) filter.status = status;
  if (/^[a-f\d]{24}$/i.test(roleId || '')) filter.roleId = roleId;
  if (search) filter.$or = searchFilter(search);
  const [items, total] = await Promise.all([User.find(filter).sort(sort).skip(skip).limit(limit), User.countDocuments(filter)]);
  const roles = await Role.find({ _id: { $in: items.map((u) => u.roleId).filter(Boolean) } }).lean();
  const byId = new Map(roles.map((r) => [String(r._id), r]));
  return { items: items.map((u) => staffItem(u, byId.get(String(u.roleId)))), total };
}

export async function inviteStaff(req, { name, email, roleId }) {
  const role = await loadRole(roleId);
  assertHolds(req, role.permissions);
  if (await User.exists({ email }).setOptions({ withDeleted: true })) {
    throw ApiError.conflict('A user with this email already exists', { code: 'EMAIL_TAKEN' });
  }
  const user = await User.create({ name, email, role: ROLES.ADMIN, roleId: role._id, status: USER_STATUS.INVITED, createdBy: req.user._id });
  await sendInvite(user, platformInviter());
  await audit(req, 'platform_user.invited', { entity: 'User', entityId: user._id, meta: { email, role: role.name } });
  return staffItem(user, role);
}

export async function resendStaffInvite(req, id) {
  const user = await loadManageable(req, id);
  if (user.status !== USER_STATUS.INVITED) throw ApiError.badRequest('This person has already joined or is inactive', { code: 'NOT_INVITED' });
  await sendInvite(user, platformInviter());
  await audit(req, 'platform_user.invite_resent', { entity: 'User', entityId: user._id });
}

export async function updateStaff(req, id, { name, phone, roleId }) {
  const user = await loadManageable(req, id);
  const role = await loadRole(roleId);
  const before = String(user.roleId);
  const roleChanged = before !== String(role._id);
  if (roleChanged) {
    assertNotSelf(req, user);
    assertHolds(req, role.permissions);
  }
  user.set({ name, phone, roleId: role._id, updatedBy: req.user._id });
  await user.save();
  await audit(req, 'platform_user.updated', {
    entity: 'User',
    entityId: user._id,
    meta: { name, role: role.name, ...(roleChanged && { previousRoleId: before }) },
  });
  return staffItem(user, role);
}

export async function setStaffStatus(req, id, status) {
  const user = await loadManageable(req, id);
  assertNotSelf(req, user);
  const role = await loadRole(user.roleId);
  if (status === USER_STATUS.INACTIVE) {
    user.status = USER_STATUS.INACTIVE;
    await user.save();
    await revokeAllForUser(user._id);
  } else if (user.status === USER_STATUS.INACTIVE) {
    // Someone deactivated before setting a password has to go through the invite again.
    const { password } = await User.findById(user._id).select('+password').lean();
    user.status = password ? USER_STATUS.ACTIVE : USER_STATUS.INVITED;
    await user.save();
    if (!password) await sendInvite(user, platformInviter());
  }
  await audit(req, status === USER_STATUS.INACTIVE ? 'platform_user.deactivated' : 'platform_user.activated', {
    entity: 'User',
    entityId: user._id,
    meta: { email: user.email },
  });
  return staffItem(user, role);
}

/* ------------------------------- roles ------------------------------- */

const roleItem = (r, users = 0) => ({
  id: String(r._id),
  name: r.name,
  description: r.description,
  permissions: [...r.permissions],
  users,
  createdAt: r.createdAt,
});

const countUsers = (roleId) => User.countDocuments({ role: ROLES.ADMIN, roleId });

async function assertNameFree(name, exceptId) {
  const rx = new RegExp(`^${escapeRegex(name)}$`, 'i');
  if (await Role.exists({ scope: 'platform', name: rx, isDeleted: { $ne: true }, ...(exceptId && { _id: { $ne: exceptId } }) })) {
    throw ApiError.conflict('A role with this name already exists', { code: 'DUPLICATE' });
  }
}

export async function listRoles() {
  const [roles, counts] = await Promise.all([
    Role.find({ scope: 'platform' }).sort({ name: 1 }).lean(),
    User.aggregate([
      { $match: { role: ROLES.ADMIN, roleId: { $ne: null }, isDeleted: { $ne: true } } },
      { $group: { _id: '$roleId', n: { $sum: 1 } } },
    ]),
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  return roles.map((r) => roleItem(r, byId.get(String(r._id))));
}

export async function createRole(req, data) {
  const permissions = withViewPermissions(data.permissions);
  assertHolds(req, permissions);
  await assertNameFree(data.name);
  const role = await Role.create({ ...data, permissions, scope: 'platform', createdBy: req.user._id });
  await audit(req, 'platform_role.created', { entity: 'Role', entityId: role._id, meta: { name: role.name, permissions } });
  return roleItem(role);
}

export async function updateRole(req, id, data) {
  const role = await loadRole(id);
  if (String(req.user.roleId) === String(role._id)) throw ApiError.forbidden('You cannot change your own role', { code: 'SELF_CHANGE' });
  const permissions = withViewPermissions(data.permissions);
  const before = [...role.permissions];
  // Both sides: staff must not strip a role that outranks them either.
  assertHolds(req, [...before, ...permissions]);
  await assertNameFree(data.name, role._id);
  role.set({ ...data, permissions, updatedBy: req.user._id });
  await role.save();
  await audit(req, 'platform_role.updated', {
    entity: 'Role',
    entityId: role._id,
    meta: { name: role.name, added: permissions.filter((p) => !before.includes(p)), removed: before.filter((p) => !permissions.includes(p)) },
  });
  return roleItem(role, await countUsers(role._id));
}

export async function deleteRole(req, id) {
  const role = await loadRole(id);
  assertHolds(req, role.permissions);
  const users = await countUsers(role._id);
  if (users) {
    throw ApiError.conflict(`${users} staff member${users === 1 ? ' has' : 's have'} this role. Give them another role first.`, { code: 'ROLE_IN_USE' });
  }
  await role.softDelete(req.user._id);
  await audit(req, 'platform_role.deleted', { entity: 'Role', entityId: role._id, meta: { name: role.name } });
}

/* ----------------------------- directory ----------------------------- */

/** Every firm's users, read-only. Search matches the person or the firm name. */
export async function directory({ search, role, status, skip, limit, sort }) {
  const firmRoles = [ROLES.COMPANY, ROLES.EMPLOYEE];
  const filter = { role: firmRoles.includes(role) ? role : { $in: firmRoles } };
  if (Object.values(USER_STATUS).includes(status)) filter.status = status;
  if (search) {
    const firms = await Company.find({ name: new RegExp(escapeRegex(search.slice(0, 100)), 'i') }).select('_id').limit(200).lean();
    filter.$or = [...searchFilter(search), { companyId: { $in: firms.map((f) => f._id) } }];
  }
  const [items, total] = await Promise.all([User.find(filter).sort(sort).skip(skip).limit(limit), User.countDocuments(filter)]);
  const [firms, roles] = await Promise.all([
    Company.find({ _id: { $in: items.map((u) => u.companyId) } }).select('name').lean(),
    Role.find({ _id: { $in: items.map((u) => u.roleId).filter(Boolean) } }).select('name').lean(),
  ]);
  const names = new Map([...firms, ...roles].map((d) => [String(d._id), d.name]));
  return {
    items: items.map((u) => ({
      id: String(u._id),
      name: u.name,
      email: u.email,
      role: u.role,
      isOwner: u.isOwner,
      status: u.status,
      lastLoginAt: u.lastLoginAt,
      roleName: names.get(String(u.roleId)) || null,
      company: { id: String(u.companyId), name: names.get(String(u.companyId)) || null },
    })),
    total,
  };
}
