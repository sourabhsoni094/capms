import { ROLES, USER_STATUS } from '@capms/shared';
import { Branch, Department, Designation, EmployeeProfile, nextSequence, PayComponent, Role, Shift, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { toCsv } from '../utils/csv.js';
import { escapeRegex } from '../utils/pagination.js';
import { seal, unseal } from '../utils/secretBox.js';
import { assertHolds, canEditPay, canSeePay, hasFullAccess } from './access.js';
import { audit, changesBetween } from './audit.service.js';
import { sendInvite } from './auth.service.js';
import { deleteDocument, linkToDocument, listDocuments, saveDocument } from './document.service.js';
import { firmSettings } from './firm.service.js';
import { assertSeatFree } from './limits.service.js';
import { revokeAllForUser } from './token.service.js';

const JOB = ['employeeCode', 'departmentId', 'designationId', 'branchId', 'shiftId', 'managerId', 'employmentType', 'joiningDate'];
const PERSONAL = ['leavingDate', 'dob', 'gender', 'personalEmail', 'address', 'emergencyName', 'emergencyPhone', 'pan'];
const REFS = { departmentId: Department, designationId: Designation, branchId: Branch, shiftId: Shift };
const REF_LABELS = { departmentId: 'department', designationId: 'designation', branchId: 'branch', shiftId: 'shift' };

const pick = (from, fields) => Object.fromEntries(fields.map((f) => [f, from?.[f] instanceof Object ? String(from[f]) : (from?.[f] ?? null)]));
const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });
const isSelf = (req, user) => String(user._id) === String(req.user._id);

/* -------------------------------- lookups -------------------------------- */

async function loadUser(id) {
  const user = await User.findById(id);
  if (!user) throw ApiError.notFound('Employee not found');
  return user;
}

/** An employee the current user may change: never the owner, nor anyone with more access. */
async function loadManageable(req, id) {
  const user = await loadUser(id);
  if (isSelf(req, user)) return user;
  if (user.isOwner) throw ApiError.forbidden('Only the owner can change the owner account', { code: 'OWNER_PROTECTED' });
  if (user.role === ROLES.COMPANY && !hasFullAccess(req.user)) throw ApiError.forbidden();
  const role = user.roleId ? await Role.findById(user.roleId).lean() : null;
  assertHolds(req, role?.permissions || []);
  return user;
}

/** Every chosen department, branch, manager... must belong to this firm. */
async function assertRefs(body, userId) {
  await Promise.all(
    Object.entries(REFS).map(async ([field, Model]) => {
      if (body[field] && !(await Model.exists({ _id: body[field] }))) throw invalid(field, `Choose a ${REF_LABELS[field]} from the list`);
    }),
  );
  if (body.managerId) {
    if (String(body.managerId) === String(userId)) throw invalid('managerId', 'Someone cannot report to themselves');
    if (!(await User.exists({ _id: body.managerId }))) throw invalid('managerId', 'Choose a manager from the list');
  }
}

async function assertCodeFree(employeeCode, userId) {
  if (employeeCode && (await EmployeeProfile.exists({ employeeCode, userId: { $ne: userId } }))) throw invalid('employeeCode', 'Another employee has this code');
}

async function nextCode(companyId) {
  for (;;) {
    const code = `EMP${String(await nextSequence(`employee:${companyId}`)).padStart(3, '0')}`;
    if (!(await EmployeeProfile.exists({ employeeCode: code }))) return code;
  }
}

/** The saved profile, or a new unsaved one for people who were added before profiles existed. */
async function profileOf(user) {
  const saved = await EmployeeProfile.findOne({ userId: user._id });
  return saved || new EmployeeProfile({ userId: user._id, companyId: user.companyId, employeeCode: await nextCode(user.companyId) });
}

/** Choices for the employee form and the filters. */
export async function employeeOptions(req) {
  const names = (Model) => Model.find({}).sort({ name: 1 }).select('name').lean();
  const [roles, departments, designations, branches, shifts, people] = await Promise.all([
    Role.find({ scope: 'company' }).sort({ name: 1 }).select('name permissions').lean(),
    names(Department), names(Designation), names(Branch), names(Shift),
    User.find({ status: { $ne: USER_STATUS.INACTIVE } }).sort({ name: 1 }).select('name').lean(),
  ]);
  const option = (d) => ({ id: String(d._id), name: d.name });
  const full = hasFullAccess(req.user);
  return {
    roles: roles.map((r) => ({ ...option(r), allowed: full || r.permissions.every((p) => req.permissions.has(p)) })),
    departments: departments.map(option),
    designations: designations.map(option),
    branches: branches.map(option),
    shifts: shifts.map(option),
    managers: people.map(option),
  };
}

/* --------------------------------- reading --------------------------------- */

const populated = (query) => query.populate('departmentId designationId branchId shiftId managerId', 'name');

function listItem(user, profile, roleName) {
  return {
    ...user.toSafeJSON(),
    roleName: user.isOwner ? 'Owner' : roleName || null,
    employeeCode: profile?.employeeCode || null,
    department: profile?.departmentId?.name || null,
    designation: profile?.designationId?.name || null,
    branch: profile?.branchId?.name || null,
    joiningDate: profile?.joiningDate || null,
  };
}

const isId = (v) => /^[a-f\d]{24}$/i.test(v || '');

export async function listEmployees({ search, status, departmentId, branchId, roleId, skip, limit, sort }) {
  const filter = {};
  if (Object.values(USER_STATUS).includes(status)) filter.status = status;
  if (isId(roleId)) filter.roleId = roleId;
  const inOrg = { ...(isId(departmentId) && { departmentId }), ...(isId(branchId) && { branchId }) };
  if (Object.keys(inOrg).length) filter._id = { $in: await EmployeeProfile.distinct('userId', inOrg) };
  if (search) {
    const rx = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { _id: { $in: await EmployeeProfile.distinct('userId', { employeeCode: rx }) } }];
  }
  const [users, total] = await Promise.all([User.find(filter).sort(sort).skip(skip).limit(limit), User.countDocuments(filter)]);
  const [profiles, roles] = await Promise.all([
    populated(EmployeeProfile.find({ userId: { $in: users.map((u) => u._id) } })).lean(),
    Role.find({ _id: { $in: users.map((u) => u.roleId).filter(Boolean) } }).select('name').lean(),
  ]);
  const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
  const roleNames = new Map(roles.map((r) => [String(r._id), r.name]));
  return { items: users.map((u) => listItem(u, byUser.get(String(u._id)), roleNames.get(String(u.roleId)))), total };
}

export async function exportEmployees(req, filters) {
  const { items } = await listEmployees({ ...filters, skip: 0, limit: 10_000, sort: { name: 1 } });
  await audit(req, 'employee.exported', { meta: { count: items.length } });
  return toCsv([
    ['Name', 'Code', 'Email', 'Phone', 'Role', 'Department', 'Designation', 'Branch', 'Joined', 'Status'],
    ...items.map((u) => [u.name, u.employeeCode, u.email, u.phone, u.roleName, u.department, u.designation, u.branch, u.joiningDate, u.status]),
  ]);
}

function payView(userId, pay = {}) {
  const { annualCtc = null, overrides = {}, accountName = '', accountNumber = '', ifsc = '', bankName = '' } = pay;
  return { annualCtc, overrides: overrides || {}, accountName, accountNumber: accountNumber ? unseal(accountNumber, `bank:${userId}`) : '', ifsc, bankName };
}

const employeeFiles = (userId) => ({ area: 'employee_document', ownerId: userId });

/**
 * One employee. Personal details and documents are for people who may edit employees, and pay
 * is for people who run payroll. Parts the reader may not see are null.
 */
export async function getEmployee(req, id) {
  const user = await loadUser(id);
  const [profile, role] = await Promise.all([EmployeeProfile.findOne({ userId: user._id }).lean(), user.roleId ? Role.findById(user.roleId).select('name permissions').lean() : null]);
  const named = profile ? await populated(EmployeeProfile.findById(profile._id)).lean() : null;
  const mayEdit = req.permissions.has('users.edit');
  const outranked = !isSelf(req, user) && (user.isOwner || (!hasFullAccess(req.user) && (user.role === ROLES.COMPANY || (role?.permissions || []).some((p) => !req.permissions.has(p)))));
  const seesPersonal = mayEdit || isSelf(req, user);
    return {
    ...listItem(user, named, role?.name),
    shift: named?.shiftId?.name || null,
    manager: named?.managerId?.name || null,
    job: pick(profile, JOB),
    personal: seesPersonal ? pick(profile, PERSONAL) : null,
    pay: canSeePay(req) ? payView(user._id, profile?.pay) : null,
    // What the salary is made of, to show what someone takes home.
    payRules: canSeePay(req) ? { components: await PayComponent.find({ isActive: true }).sort({ type: -1, createdAt: 1 }).lean(), rules: (await firmSettings(user.companyId)).payroll } : null,
    documents: seesPersonal ? await listDocuments(employeeFiles(user._id)) : null,
    canEdit: mayEdit && !outranked,
    canEditPay: canEditPay(req) && !outranked && (!isSelf(req, user) || hasFullAccess(req.user)),
    createdAt: user.createdAt,
  };
}

/* --------------------------------- changing --------------------------------- */

async function assertGrantable(req, roleId) {
  if (!roleId) return null;
  const role = await Role.findOne({ _id: roleId, scope: 'company' }).lean();
  if (!role) throw ApiError.badRequest('Role not found', { code: 'ROLE_NOT_FOUND' });
  assertHolds(req, role.permissions);
  return role;
}

async function assertEmailFree(email, userId = null) {
  // Emails are unique across the platform, so this has to look past the current firm.
  if (await User.collection.findOne({ email, _id: { $ne: userId } }, { projection: { _id: 1 } })) {
    throw ApiError.conflict('A user with this email already exists', { code: 'EMAIL_TAKEN', details: [{ path: 'email', message: 'Already in use' }] });
  }
}

export async function inviteEmployee(req, { name, email, roleId, ...job }) {
  const { companyId } = req.user;
  await assertEmailFree(email);
  await assertGrantable(req, roleId);
  await assertRefs(job);
  await assertCodeFree(job.employeeCode);
  await assertSeatFree(companyId);
  const user = await User.create({ name, email, role: ROLES.EMPLOYEE, roleId, status: USER_STATUS.INVITED, companyId, createdBy: req.user._id });
  try {
    await EmployeeProfile.create({ ...job, employeeCode: job.employeeCode || (await nextCode(companyId)), userId: user._id, createdBy: req.user._id });
  } catch (err) {
    await User.deleteOne({ _id: user._id });
    throw err;
  }
  await sendInvite(user, req.company);
  await audit(req, 'user.invited', { entity: 'User', entityId: user._id, meta: { email } });
  return user.toSafeJSON();
}

export async function resendInvite(req, id) {
  const user = await loadUser(id).catch(() => null);
  if (user?.status !== USER_STATUS.INVITED) throw ApiError.notFound('Pending invite not found');
  await sendInvite(user, req.company);
  await audit(req, 'user.invite_resent', { entity: 'User', entityId: user._id });
}

export async function updateEmployee(req, id, { name, email, phone, roleId, ...details }) {
  const user = await loadManageable(req, id);
  const profile = await profileOf(user);
  const before = { name: user.name, email: user.email, phone: user.phone, ...pick(profile, [...JOB, ...PERSONAL]) };
  const oldRoleId = user.roleId ? String(user.roleId) : null;

  if (email !== user.email) {
    // Changing it later would let an editor take over the account through a password reset.
    if (user.status !== USER_STATUS.INVITED) throw invalid('email', 'The sign-in email can only be changed before the invite is accepted');
    await assertEmailFree(email, user._id);
  }
  if (user.role === ROLES.EMPLOYEE && roleId !== oldRoleId) {
    if (isSelf(req, user)) throw ApiError.forbidden('You cannot change your own role', { code: 'SELF_CHANGE' });
    await assertGrantable(req, roleId);
    user.roleId = roleId;
  }
  await assertRefs(details, user._id);
  await assertCodeFree(details.employeeCode, user._id);

  const emailChanged = email !== user.email;
  user.set({ name, email, phone, updatedBy: req.user._id });
  profile.set({ ...details, employeeCode: details.employeeCode || profile.employeeCode, updatedBy: req.user._id });
  await profile.save();
  await user.save();
  if (emailChanged) await sendInvite(user, req.company);

  const after = { name: user.name, email: user.email, phone: user.phone, ...pick(profile, [...JOB, ...PERSONAL]) };
  const changes = changesBetween(before, after, Object.keys(after));
  // Say that personal details changed without copying them into the log.
  for (const f of PERSONAL) if (changes[f] && f !== 'leavingDate') changes[f] = { from: '(hidden)', to: '(hidden)' };
  if (roleId !== oldRoleId && user.role === ROLES.EMPLOYEE) {
    const roles = await Role.find({ _id: { $in: [oldRoleId, roleId].filter(Boolean) } }).setOptions({ withDeleted: true }).select('name').lean();
    const nameOf = (rid) => roles.find((r) => String(r._id) === String(rid))?.name || null;
    changes.role = { from: nameOf(oldRoleId), to: nameOf(roleId) };
  }
  await audit(req, 'user.updated', { entity: 'User', entityId: user._id, meta: { name: user.name, changes } });
  return getEmployee(req, id);
}

export async function updatePay(req, id, { accountNumber, ...pay }) {
  if (!canEditPay(req)) throw ApiError.forbidden('You do not have permission to do this', { code: 'PERMISSION_DENIED' });
  const user = await loadManageable(req, id);
  if (isSelf(req, user) && !hasFullAccess(req.user)) throw ApiError.forbidden('You cannot change your own pay', { code: 'SELF_CHANGE' });
  const profile = await profileOf(user);
  const before = payView(user._id, profile.toObject().pay);
  profile.pay = { ...pay, accountNumber: accountNumber ? seal(accountNumber, `bank:${user._id}`) : '' };
  profile.updatedBy = req.user._id;
  await profile.save();
  // Amounts and account numbers stay out of the log: only which fields changed.
  const fields = Object.keys(changesBetween(before, { ...pay, accountNumber }, Object.keys(before)));
  await audit(req, 'user.pay_updated', { entity: 'User', entityId: user._id, meta: { name: user.name, fields } });
  return getEmployee(req, id);
}

export async function setEmployeeStatus(req, id, status) {
  const user = await loadManageable(req, id);
  if (isSelf(req, user)) throw ApiError.forbidden('You cannot deactivate yourself', { code: 'SELF_CHANGE' });
  if (status === USER_STATUS.INACTIVE && user.status !== USER_STATUS.INACTIVE) {
    user.status = USER_STATUS.INACTIVE;
    await user.save();
    await revokeAllForUser(user._id);
    await audit(req, 'user.deactivated', { entity: 'User', entityId: user._id, meta: { email: user.email } });
  } else if (status === USER_STATUS.ACTIVE && user.status === USER_STATUS.INACTIVE) {
    await assertSeatFree(user.companyId);
    // Someone deactivated before setting a password has to go through the invite again.
    const { password } = await User.findById(user._id).select('+password').lean();
    user.status = password ? USER_STATUS.ACTIVE : USER_STATUS.INVITED;
    await user.save();
    if (!password) await sendInvite(user, req.company);
    await audit(req, 'user.activated', { entity: 'User', entityId: user._id, meta: { email: user.email } });
  }
  return getEmployee(req, id);
}

/* -------------------------------- documents -------------------------------- */

export async function addDocument(req, id, file, { kind, name }) {
  const user = await loadManageable(req, id);
  const saved = await saveDocument(req, employeeFiles(user._id), file, { kind, name, folder: `employees/${user._id}` });
  await audit(req, 'user.document_added', { entity: 'User', entityId: user._id, meta: { name: saved.name, kind } });
  return getEmployee(req, id);
}

/** A link that opens the file for a few minutes. */
export async function openDocument(req, id, documentId) {
  const user = await loadManageable(req, id);
  const { name, url } = await linkToDocument(employeeFiles(user._id), documentId);
  await audit(req, 'user.document_opened', { entity: 'User', entityId: user._id, meta: { name } });
  return { url };
}

export async function removeDocument(req, id, documentId) {
  const user = await loadManageable(req, id);
  const { name } = await deleteDocument(employeeFiles(user._id), documentId);
  await audit(req, 'user.document_removed', { entity: 'User', entityId: user._id, meta: { name } });
  return getEmployee(req, id);
}
