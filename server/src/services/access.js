import { ROLES } from '@capms/shared';
import { ApiError } from '../utils/ApiError.js';

/** The firm owner, or a firm login without a custom role: everything in the plan. */
export const hasFullAccess = (user) => user.role === ROLES.ADMIN ? !user.roleId : user.role === ROLES.COMPANY && (user.isOwner || !user.roleId);

/** Escalation guard: nobody can grant, edit or manage access beyond the permissions they hold. */
export function assertHolds(req, permissions) {
  if (hasFullAccess(req.user)) return;
  const extra = permissions.filter((p) => !req.permissions.has(p));
  if (extra.length) {
    throw ApiError.forbidden('You can only manage access that you have yourself', { code: 'PRIVILEGE_ESCALATION', details: { permissions: extra } });
  }
}

/** Salary and bank details: the owner, and people who run payroll. */
export const canSeePay = (req) => hasFullAccess(req.user) || req.permissions.has('payroll.edit') || req.permissions.has('payroll.generate');
export const canEditPay = (req) => hasFullAccess(req.user) || req.permissions.has('payroll.edit');
