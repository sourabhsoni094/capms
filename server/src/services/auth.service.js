import bcrypt from 'bcryptjs';
import { ACCESS_LEVEL, COMPANY_STATUS, ROLES, USER_STATUS } from '@capms/shared';
import { env } from '../config/env.js';
import { Company, LoginHistory, OneTimeToken, OTT_TYPES, RefreshToken, Role, User } from '../models/index.js';
import { LOCK_MINUTES, MAX_FAILED_LOGINS } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { randomOtp, randomToken, safeEqualHex, sha256 } from '../utils/crypto.js';
import { emails } from './email.service.js';
import { resolvePermissions } from './permission.service.js';
import * as tokens from './token.service.js';
import { audit } from './audit.service.js';
import { settings } from './settings.service.js';

const MIN = 60_000;
const TTL = {
  [OTT_TYPES.PASSWORD_RESET]: 15 * MIN,
  [OTT_TYPES.EMAIL_VERIFY]: 24 * 60 * MIN,
  [OTT_TYPES.INVITE]: 72 * 60 * MIN,
  [OTT_TYPES.TWO_FACTOR]: 10 * MIN,
};
const MAX_2FA_ATTEMPTS = 5;
// Used to keep response time similar when the email does not exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const link = (path, token) => `${env.CLIENT_URL}${path}?token=${encodeURIComponent(token)}`;

/** Maintenance mode: everyone except platform admins is kept out. */
function assertOpen() {
  const { enabled, message } = settings().maintenance;
  if (enabled) throw new ApiError(503, message, { code: 'MAINTENANCE' });
}

/** Create a single-use token, invalidating earlier unused ones of the same type for the user. */
async function createOneTimeToken(userId, type, extra = {}) {
  await OneTimeToken.updateMany({ userId, type, usedAt: null }, { $set: { usedAt: new Date() } });
  const raw = randomToken(32);
  await OneTimeToken.create({
    userId,
    type,
    tokenHash: sha256(raw),
    expiresAt: new Date(Date.now() + TTL[type]),
    ...extra,
  });
  return raw;
}

async function findValidToken(raw, type) {
  const record = await OneTimeToken.findOne({
    tokenHash: sha256(raw),
    type,
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (!record) throw ApiError.badRequest('This link is invalid or has expired', { code: 'TOKEN_INVALID' });
  return record;
}

const recordLogin = (req, { user, email, success, reason }) =>
  LoginHistory.create({
    userId: user?._id ?? null,
    companyId: user?.companyId ?? null,
    email: email ?? user?.email,
    success,
    reason: reason ?? null,
    ip: req.ip,
    userAgent: (req.get('user-agent') || '').slice(0, 512),
  }).catch(() => {});

/**
 * Gate checks shared by login and refresh. Returns the company (or null for admins).
 * Throws when the user/company may not sign in at all.
 */
export async function assertCanSignIn(user) {
  if (user.isDeleted) throw ApiError.unauthorized('Invalid email or password');
  if (user.status === USER_STATUS.INVITED) {
    throw ApiError.forbidden('Please accept your invitation email to set a password first', { code: 'INVITE_PENDING' });
  }
  if (user.status !== USER_STATUS.ACTIVE) {
    throw ApiError.forbidden('Your account is inactive. Contact your administrator.', { code: 'USER_INACTIVE' });
  }
  if (user.role === ROLES.ADMIN) return null;
  assertOpen();

  const company = await Company.findById(user.companyId);
  if (!company) throw ApiError.forbidden('Your firm account no longer exists', { code: 'COMPANY_MISSING' });
  if (company.status === COMPANY_STATUS.SUSPENDED) {
    throw ApiError.forbidden('Your firm account is suspended. Contact support.', { code: 'COMPANY_SUSPENDED' });
  }
  if (company.status === COMPANY_STATUS.PENDING_VERIFICATION || !user.emailVerified) {
    throw ApiError.forbidden('Please verify your email address first', { code: 'EMAIL_NOT_VERIFIED' });
  }
  // Employees cannot do anything on an expired plan; company users may reach Plan/Billing only.
  if (user.role === ROLES.EMPLOYEE && company.accessLevel() !== ACCESS_LEVEL.FULL) {
    throw ApiError.forbidden("Your firm's subscription has expired. Contact your firm administrator.", {
      code: 'PLAN_EXPIRED',
    });
  }
  return company;
}

/** Everything the client needs after sign-in or refresh. */
export async function buildSession(user, company, { impersonatedBy } = {}) {
  const { modules, permissions } = await resolvePermissions(user, company);
  let impersonator = null;
  if (impersonatedBy) {
    const admin = await User.findById(impersonatedBy).select('name email').lean();
    impersonator = admin ? { id: String(admin._id), name: admin.name, email: admin.email } : null;
  }
  return {
    user: user.toSafeJSON(),
    company: company
      ? {
          id: String(company._id),
          name: company.name,
          logoUrl: company.logoUrl,
          status: company.status,
          subscriptionStatus: company.subscriptionStatus,
          planExpiresAt: company.planExpiresAt,
          accessLevel: company.accessLevel(),
        }
      : null,
    modules,
    permissions,
    impersonator,
  };
}

async function startSession(req, res, user, company) {
  const { raw, expiresAt } = await tokens.issueRefreshToken(user, {
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });
  tokens.setRefreshCookie(res, raw, expiresAt);
  user.lastLoginAt = new Date();
  await user.save();
  await recordLogin(req, { user, success: true });
  return { accessToken: tokens.signAccessToken(user), ...(await buildSession(user, company)) };
}

export async function login(req, res, { email, password }) {
  const user = await User.findOne({ email }).select('+password +failedLoginAttempts +lockUntil');
  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    await recordLogin(req, { email, success: false, reason: 'unknown_email' });
    throw ApiError.unauthorized('Invalid email or password', { code: 'INVALID_CREDENTIALS' });
  }

  if (user.isLocked()) {
    await recordLogin(req, { user, success: false, reason: 'locked' });
    const mins = Math.ceil((user.lockUntil - Date.now()) / MIN);
    throw ApiError.locked(`Too many failed attempts. Try again in ${mins} minute(s).`, { code: 'ACCOUNT_LOCKED' });
  }

  const valid = await user.comparePassword(password);
  if (!valid) {
    user.failedLoginAttempts += 1;
    let locked = false;
    if (user.failedLoginAttempts >= MAX_FAILED_LOGINS) {
      user.lockUntil = new Date(Date.now() + LOCK_MINUTES * MIN);
      user.failedLoginAttempts = 0;
      locked = true;
    }
    await user.save();
    await recordLogin(req, { user, success: false, reason: locked ? 'locked_now' : 'bad_password' });
    if (locked) {
      throw ApiError.locked(`Too many failed attempts. Try again in ${LOCK_MINUTES} minutes.`, { code: 'ACCOUNT_LOCKED' });
    }
    throw ApiError.unauthorized('Invalid email or password', { code: 'INVALID_CREDENTIALS' });
  }

  if (user.failedLoginAttempts || user.lockUntil) {
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
  }

  let company;
  try {
    company = await assertCanSignIn(user);
  } catch (err) {
    await user.save();
    await recordLogin(req, { user, success: false, reason: err.code });
    throw err;
  }

  if (user.twoFactorEnabled) {
    await user.save();
    const code = randomOtp();
    const challengeToken = await createOneTimeToken(user._id, OTT_TYPES.TWO_FACTOR, { codeHash: sha256(code) });
    await emails.twoFactorCode({ to: user.email, name: user.name, code });
    return { twoFactorRequired: true, challengeToken };
  }

  return startSession(req, res, user, company);
}

export async function verifyTwoFactor(req, res, { challengeToken, code }) {
  const record = await OneTimeToken.findOne({
    tokenHash: sha256(challengeToken),
    type: OTT_TYPES.TWO_FACTOR,
    usedAt: null,
    expiresAt: { $gt: new Date() },
  });
  if (!record) throw ApiError.badRequest('Code expired. Please sign in again.', { code: 'TOKEN_INVALID' });

  if (!safeEqualHex(record.codeHash, sha256(code))) {
    record.attempts += 1;
    if (record.attempts >= MAX_2FA_ATTEMPTS) record.usedAt = new Date();
    await record.save();
    throw ApiError.unauthorized(
      record.usedAt ? 'Too many incorrect codes. Please sign in again.' : 'Incorrect code',
      { code: 'INVALID_OTP' },
    );
  }
  record.usedAt = new Date();
  await record.save();

  const user = await User.findById(record.userId);
  if (!user) throw ApiError.unauthorized();
  const company = await assertCanSignIn(user);
  return startSession(req, res, user, company);
}

export async function refresh(req, res) {
  const raw = req.cookies?.[tokens.REFRESH_COOKIE];
  if (!raw) throw ApiError.unauthorized('Session expired', { code: 'NO_REFRESH_TOKEN' });

  const result = await tokens.rotateRefreshToken(raw, { ip: req.ip, userAgent: req.get('user-agent') });
  if (result.error) {
    tokens.clearRefreshCookie(res);
    throw ApiError.unauthorized('Session expired. Please sign in again.', { code: `REFRESH_${result.error.toUpperCase()}` });
  }

  const user = await User.findById(result.record.userId);
  let company;
  try {
    if (!user) throw ApiError.unauthorized();
    company = await assertCanSignIn(user);
  } catch (err) {
    // Maintenance is temporary: keep the session so people are still signed in afterwards.
    if (err.code === 'MAINTENANCE') {
      tokens.setRefreshCookie(res, result.next.raw, result.next.expiresAt);
      throw err;
    }
    await tokens.revokeRefreshToken(result.next.raw);
    tokens.clearRefreshCookie(res);
    throw err;
  }

  tokens.setRefreshCookie(res, result.next.raw, result.next.expiresAt);
  const impersonatedBy = result.record.impersonatedBy;
  return {
    accessToken: tokens.signAccessToken(user, { impersonatedBy }),
    ...(await buildSession(user, company, { impersonatedBy })),
  };
}

export async function logout(req, res) {
  await tokens.revokeRefreshToken(req.cookies?.[tokens.REFRESH_COOKIE]);
  tokens.clearRefreshCookie(res);
}

export async function logoutAll(req, res) {
  await tokens.revokeAllForUser(req.user._id);
  tokens.clearRefreshCookie(res);
  await audit(req, 'auth.logout_all');
}

export async function forgotPassword({ email }) {
  const user = await User.findOne({ email, status: USER_STATUS.ACTIVE });
  // Always succeed so the endpoint can't be used to discover registered emails.
  if (!user) return;
  const raw = await createOneTimeToken(user._id, OTT_TYPES.PASSWORD_RESET);
  await emails.passwordReset({ to: user.email, name: user.name, link: link('/reset-password', raw) });
}

export async function resetPassword(req, { token, password }) {
  const record = await findValidToken(token, OTT_TYPES.PASSWORD_RESET);
  const user = await User.findById(record.userId).select('+failedLoginAttempts +lockUntil');
  if (!user) throw ApiError.badRequest('This link is invalid or has expired', { code: 'TOKEN_INVALID' });

  user.password = password;
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();
  record.usedAt = new Date();
  await record.save();
  await tokens.revokeAllForUser(user._id);
  await audit(req, 'auth.password_reset', { actor: user });
  emails.passwordChanged({ to: user.email, name: user.name }).catch(() => {});
}

export async function changePassword(req, { currentPassword, newPassword }) {
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(currentPassword))) {
    throw ApiError.badRequest('Current password is incorrect', { code: 'INVALID_PASSWORD' });
  }
  user.password = newPassword;
  await user.save();

  // Keep this device signed in, sign out every other device.
  const current = req.cookies?.[tokens.REFRESH_COOKIE];
  const currentRecord = current ? await RefreshToken.findOne({ tokenHash: sha256(current) }) : null;
  await RefreshToken.updateMany(
    { userId: user._id, revokedAt: null, ...(currentRecord ? { family: { $ne: currentRecord.family } } : {}) },
    { $set: { revokedAt: new Date() } },
  );
  await audit(req, 'auth.password_changed');
  emails.passwordChanged({ to: user.email, name: user.name }).catch(() => {});
}

export async function setTwoFactor(req, { enabled, password }) {
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(password))) {
    throw ApiError.badRequest('Password is incorrect', { code: 'INVALID_PASSWORD' });
  }
  user.twoFactorEnabled = enabled;
  await user.save();
  await audit(req, enabled ? 'auth.2fa_enabled' : 'auth.2fa_disabled');
  return user.toSafeJSON();
}

export async function registerCompany(req, { companyName, name, email, phone, password }) {
  assertOpen();
  if (await User.exists({ email }).setOptions({ withDeleted: true })) {
    throw ApiError.conflict('An account with this email already exists', { code: 'EMAIL_TAKEN' });
  }
  const company = await Company.create({ name: companyName, email, phone: phone || '' });
  let user;
  try {
    user = await User.create({
      name,
      email,
      phone: phone || '',
      password,
      role: ROLES.COMPANY,
      isOwner: true,
      companyId: company._id,
      emailVerified: false,
    });
    company.ownerId = user._id;
    company.createdBy = user._id;
    await company.save();
  } catch (err) {
    await Company.deleteOne({ _id: company._id });
    if (err.code === 11000) throw ApiError.conflict('An account with this email already exists', { code: 'EMAIL_TAKEN' });
    throw err;
  }
  const raw = await createOneTimeToken(user._id, OTT_TYPES.EMAIL_VERIFY);
  await emails.verifyEmail({ to: email, name, link: link('/verify-email', raw) });
  await audit(req, 'company.registered', { actor: user, entity: 'Company', entityId: company._id });
  return { email };
}

export async function verifyEmail(req, { token }) {
  const record = await findValidToken(token, OTT_TYPES.EMAIL_VERIFY);
  const user = await User.findById(record.userId);
  if (!user) throw ApiError.badRequest('This link is invalid or has expired', { code: 'TOKEN_INVALID' });
  user.emailVerified = true;
  await user.save();
  if (user.companyId) {
    await Company.updateOne(
      { _id: user.companyId, status: COMPANY_STATUS.PENDING_VERIFICATION },
      { $set: { status: COMPANY_STATUS.ACTIVE } },
    );
  }
  record.usedAt = new Date();
  await record.save();
  await audit(req, 'auth.email_verified', { actor: user });
}

export async function resendVerification({ email }) {
  const user = await User.findOne({ email, emailVerified: false, role: ROLES.COMPANY });
  if (!user) return;
  const raw = await createOneTimeToken(user._id, OTT_TYPES.EMAIL_VERIFY);
  await emails.verifyEmail({ to: email, name: user.name, link: link('/verify-email', raw) });
}

/** Company invites an employee. Runs inside the company's tenant context. */
export async function inviteUser(req, { name, email, roleId }) {
  if (await User.exists({ email }).setOptions({ withDeleted: true })) {
    throw ApiError.conflict('A user with this email already exists', { code: 'EMAIL_TAKEN' });
  }
  if (roleId && !(await Role.exists({ _id: roleId, scope: 'company' }))) {
    throw ApiError.badRequest('Role not found', { code: 'ROLE_NOT_FOUND' });
  }
  const user = await User.create({
    name,
    email,
    role: ROLES.EMPLOYEE,
    roleId: roleId || null,
    status: USER_STATUS.INVITED,
    companyId: req.user.companyId,
    createdBy: req.user._id,
  });
  await sendInvite(user, req.company);
  await audit(req, 'user.invited', { entity: 'User', entityId: user._id, meta: { email } });
  return user.toSafeJSON();
}

export async function resendInvite(req, userId) {
  const user = await User.findOne({ _id: userId, status: USER_STATUS.INVITED });
  if (!user) throw ApiError.notFound('Pending invite not found');
  await sendInvite(user, req.company);
}

/** `company` only needs a name, so platform staff invites can pass the platform itself. */
export async function sendInvite(user, company) {
  const raw = await createOneTimeToken(user._id, OTT_TYPES.INVITE);
  await emails.invite({ to: user.email, name: user.name, companyName: company.name, link: link('/accept-invite', raw) });
}

export async function acceptInvite(req, { token, password }) {
  const record = await findValidToken(token, OTT_TYPES.INVITE);
  const user = await User.findById(record.userId);
  if (!user || user.status !== USER_STATUS.INVITED) {
    throw ApiError.badRequest('This invitation is no longer valid', { code: 'TOKEN_INVALID' });
  }
  user.password = password;
  user.status = USER_STATUS.ACTIVE;
  user.emailVerified = true;
  await user.save();
  record.usedAt = new Date();
  await record.save();
  await audit(req, 'user.invite_accepted', { actor: user, entity: 'User', entityId: user._id });
  return { email: user.email };
}

export async function loginHistory(userId, { skip, limit }) {
  const filter = { userId };
  const [items, total] = await Promise.all([
    LoginHistory.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    LoginHistory.countDocuments(filter),
  ]);
  return { items, total };
}
