import { ROLES, USER_STATUS } from '@capms/shared';
import { Company, Role, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/pagination.js';
import { assertHolds } from './access.js';
import { audit, changesBetween } from './audit.service.js';
import { sendInvite } from './auth.service.js';
import { platformRoles } from './role.service.js';
import { settings } from './settings.service.js';
import { revokeAllForUser } from './token.service.js';

/**
 * Platform staff are users with role=admin AND a platform role. An admin without a role is
 * the super admin: full access, and never editable here.
 */
const platformInviter = () => ({ name: settings().general.appName });

const loadRole = platformRoles.load;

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
  const roleChanged = String(user.roleId) !== String(role._id);
  const oldRole = roleChanged ? await Role.findById(user.roleId).setOptions({ withDeleted: true }).select('name').lean() : role;
  const before = { name: user.name, phone: user.phone, role: oldRole?.name };
  if (roleChanged) {
    assertNotSelf(req, user);
    assertHolds(req, role.permissions);
  }
  user.set({ name, phone, roleId: role._id, updatedBy: req.user._id });
  await user.save();
  await audit(req, 'platform_user.updated', {
    entity: 'User',
    entityId: user._id,
    meta: { name, role: role.name, changes: changesBetween(before, { name: user.name, phone: user.phone, role: role.name }, ['name', 'phone', 'role']) },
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
