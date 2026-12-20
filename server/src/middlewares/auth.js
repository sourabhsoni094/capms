import { ACCESS_LEVEL, ROLES } from '@capms/shared';
import { requestContext } from '../config/context.js';
import { User } from '../models/index.js';
import { assertCanSignIn } from '../services/auth.service.js';
import { resolvePermissions } from '../services/permission.service.js';
import { verifyAccessToken } from '../services/token.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/**
 * Verifies the Bearer access token, reloads the user and company (so deactivation and
 * suspension take effect immediately), resolves permissions and sets the tenant context.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw ApiError.unauthorized('Authentication required', { code: 'NO_TOKEN' });

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    throw ApiError.unauthorized(
      err.name === 'TokenExpiredError' ? 'Access token expired' : 'Invalid access token',
      { code: err.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'TOKEN_INVALID' },
    );
  }

  const user = await User.findById(payload.sub);
  if (!user) throw ApiError.unauthorized('Account not found', { code: 'TOKEN_INVALID' });
  if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
    throw ApiError.unauthorized('Password changed. Please sign in again.', { code: 'TOKEN_INVALID' });
  }
  const company = await assertCanSignIn(user);

  // Impersonation tokens stay valid only while the issuing admin is active and still allowed to.
  if (payload.imp) {
    const admin = await User.findById(payload.imp);
    const adminPerms = admin?.role === ROLES.ADMIN && admin.status === 'active' ? await resolvePermissions(admin, null) : null;
    if (!adminPerms?.permissions.includes('companies.impersonate')) {
      throw ApiError.unauthorized('Impersonation session is no longer valid', { code: 'TOKEN_INVALID' });
    }
  }

  const ctx = requestContext.get();
  if (ctx) {
    if (user.role === ROLES.ADMIN) ctx.bypassTenant = true;
    else ctx.companyId = String(user.companyId);
    ctx.userId = String(user._id);
  }

  const { modules, permissions } = await resolvePermissions(user, company);
  req.user = user;
  req.company = company;
  req.modules = new Set(modules);
  req.permissions = new Set(permissions);
  req.accessLevel = company ? company.accessLevel() : ACCESS_LEVEL.FULL;
  req.auth = { impersonatedBy: payload.imp || null };
  next();
});

/** Restrict a route to top-level roles: authorize('admin'), authorize('company','employee'). */
export const authorize =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user) return next(ApiError.unauthorized());
    if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
    next();
  };

/** Block everything except Plan/Billing when the company's subscription is not active. */
export function requireFullAccess(req, _res, next) {
  if (req.accessLevel !== ACCESS_LEVEL.FULL) {
    return next(ApiError.forbidden('Your subscription has expired. Renew your plan to continue.', { code: 'PLAN_EXPIRED' }));
  }
  next();
}

/** Module must be included in the company's plan (admins always pass). */
export const requireModule = (module) => (req, _res, next) => {
  if (req.user?.role === ROLES.ADMIN) return next();
  if (!req.modules?.has(module)) {
    return next(ApiError.forbidden('This module is not included in your plan', { code: 'MODULE_NOT_IN_PLAN' }));
  }
  next();
};

/** User must hold every listed permission key (e.g. 'payroll.generate'). */
export const requirePermission =
  (...perms) =>
  (req, _res, next) => {
    if (!perms.every((p) => req.permissions?.has(p))) {
      return next(ApiError.forbidden('You do not have permission to do this', { code: 'PERMISSION_DENIED' }));
    }
    next();
  };

/** Account-security actions the real owner must do themselves, never an impersonating admin. */
export function forbidWhileImpersonating(req, _res, next) {
  if (req.auth?.impersonatedBy) {
    return next(ApiError.forbidden('Not available while viewing as a company', { code: 'IMPERSONATION_FORBIDDEN' }));
  }
  next();
}

/** User must hold at least one of the listed permission keys. */
export const requireAnyPermission =
  (...perms) =>
  (req, _res, next) =>
    perms.some((p) => req.permissions?.has(p)) ? next() : next(ApiError.forbidden('You do not have permission to do this', { code: 'PERMISSION_DENIED' }));
