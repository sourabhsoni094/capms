import { Router } from 'express';
import {
  assignPlanSchema,
  BRAND_IMAGES,
  companyOverridesSchema,
  companyStatusSchema,
  couponSchema,
  invitePlatformUserSchema,
  LETTER_TYPES,
  letterTemplateSchema,
  planSchema,
  planStatusSchema,
  platformRoleSchema,
  platformUserStatusSchema,
  refundSchema,
  ROLES,
  SETTINGS_SCHEMAS,
  testEmailSchema,
  updatePlatformUserSchema,
} from '@capms/shared';
import { z } from 'zod';
import * as plan from '../controllers/plan.controller.js';
import * as company from '../controllers/company.controller.js';
import * as audit from '../controllers/audit.controller.js';
import * as billing from '../controllers/billing.controller.js';
import * as settings from '../controllers/settings.controller.js';
import * as dashboard from '../controllers/dashboard.controller.js';
import * as files from '../controllers/file.controller.js';
import * as letter from '../controllers/letter.controller.js';
import * as platform from '../controllers/platform.controller.js';
import { authenticate, authorize, requirePermission as can } from '../middlewares/auth.js';
import { uploadFile } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const id = { params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') }) };

// Everything under /admin: platform admins only, then per-module permission.
r.use(authenticate, authorize(ROLES.ADMIN));

// No single permission: the service returns only the parts this person may see.
r.get('/dashboard', h(dashboard.get));

r.get('/plans', can('plans.view'), h(plan.list));
r.post('/plans', can('plans.create'), validate({ body: planSchema }), h(plan.create));
r.get('/plans/:id', can('plans.view'), validate(id), h(plan.get));
r.put('/plans/:id', can('plans.edit'), validate({ ...id, body: planSchema }), h(plan.update));
r.patch('/plans/:id/status', can('plans.edit'), validate({ ...id, body: planStatusSchema }), h(plan.setStatus));
r.delete('/plans/:id', can('plans.delete'), validate(id), h(plan.remove));

r.get('/coupons', can('coupons.view'), h(plan.listCoupons));
r.post('/coupons', can('coupons.create'), validate({ body: couponSchema }), h(plan.createCoupon));
r.put('/coupons/:id', can('coupons.edit'), validate({ ...id, body: couponSchema }), h(plan.updateCoupon));
r.delete('/coupons/:id', can('coupons.delete'), validate(id), h(plan.removeCoupon));

r.get('/reports/usage', can('companies.view'), h(company.usageReport));
r.get('/reports/usage/export', can('companies.view'), h(company.usageReportCsv));
r.get('/companies', can('companies.view'), h(company.list));
r.get('/companies/export', can('companies.view'), h(company.exportCsv));
r.get('/companies/:id', can('companies.view'), validate(id), h(company.get));
r.patch('/companies/:id/status', can('companies.suspend'), validate({ ...id, body: companyStatusSchema }), h(company.setStatus));
r.put('/companies/:id/plan', can('companies.override'), validate({ ...id, body: assignPlanSchema }), h(company.assignPlan));
r.put('/companies/:id/overrides', can('companies.override'), validate({ ...id, body: companyOverridesSchema }), h(company.updateOverrides));
r.get('/companies/:id/users', can('companies.view'), validate(id), h(company.users));
r.get('/companies/:id/login-history', can('companies.view'), validate(id), h(company.loginHistory));
r.post('/companies/:id/impersonate', can('companies.impersonate'), validate(id), h(company.impersonate));

r.get('/payments', can('payments.view'), h(billing.adminList));
r.get('/payments/export', can('payments.export'), h(billing.adminExport));
r.get('/payments/:id', can('payments.view'), validate(id), h(billing.adminGet));
r.get('/payments/:id/receipt', can('payments.view'), validate(id), h(billing.receipt));
r.post('/payments/:id/refund', can('payments.refund'), validate({ ...id, body: refundSchema }), h(billing.adminRefund));
r.post('/billing/run-jobs', can('payments.edit'), h(billing.runJobsNow));

// Platform staff, their roles, and the read-only cross-company directory.
r.get('/staff', can('platform_users.view'), h(platform.listStaff));
r.post('/staff', can('platform_users.create'), validate({ body: invitePlatformUserSchema }), h(platform.inviteStaff));
r.put('/staff/:id', can('platform_users.edit'), validate({ ...id, body: updatePlatformUserSchema }), h(platform.updateStaff));
r.patch('/staff/:id/status', can('platform_users.edit'), validate({ ...id, body: platformUserStatusSchema }), h(platform.setStaffStatus));
r.post('/staff/:id/resend-invite', can('platform_users.create'), validate(id), h(platform.resendStaffInvite));

r.get('/roles', can('platform_users.view'), h(platform.listRoles));
r.post('/roles', can('platform_users.create'), validate({ body: platformRoleSchema }), h(platform.createRole));
r.put('/roles/:id', can('platform_users.edit'), validate({ ...id, body: platformRoleSchema }), h(platform.updateRole));
r.delete('/roles/:id', can('platform_users.delete'), validate(id), h(platform.removeRole));

r.get('/directory', can('platform_users.view'), h(platform.directory));

r.get('/settings', can('system_settings.view'), h(settings.get));
for (const [section, body] of Object.entries(SETTINGS_SCHEMAS)) {
  r.put(`/settings/${section}`, can('system_settings.edit'), validate({ body }), h(settings.update(section)));
}
r.post('/settings/email/test', can('system_settings.edit'), validate({ body: testEmailSchema }), h(settings.testEmail));
r.post('/settings/storage/test', can('system_settings.edit'), h(settings.testStorage));
for (const [slot, { maxMb }] of Object.entries(BRAND_IMAGES)) {
  r.post(`/settings/branding/${slot}`, can('system_settings.edit'), uploadFile(maxMb), h(files.setBrandImage(slot)));
  r.delete(`/settings/branding/${slot}`, can('system_settings.edit'), h(files.removeBrandImage(slot)));
}

const letterType = { params: z.object({ type: z.enum(Object.keys(LETTER_TYPES)) }) };
r.get('/letter-templates', can('system_settings.view'), h(letter.list));
r.put('/letter-templates/:type', can('system_settings.edit'), validate({ ...letterType, body: letterTemplateSchema }), h(letter.update));
r.delete('/letter-templates/:type', can('system_settings.edit'), validate(letterType), h(letter.reset));

// Read-only on purpose: there is no way to edit or delete an entry.
r.get('/audit-logs', can('audit_log.view'), h(audit.list));
r.get('/audit-logs/export', can('audit_log.export'), h(audit.exportCsv));

export default r;
