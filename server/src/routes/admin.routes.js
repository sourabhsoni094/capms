import { Router } from 'express';
import {
  assignPlanSchema,
  companyOverridesSchema,
  companyStatusSchema,
  couponSchema,
  planSchema,
  planStatusSchema,
  refundSchema,
  ROLES,
} from '@capms/shared';
import { z } from 'zod';
import * as plan from '../controllers/plan.controller.js';
import * as company from '../controllers/company.controller.js';
import * as billing from '../controllers/billing.controller.js';
import { authenticate, authorize, requirePermission as can } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const id = { params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') }) };

// Everything under /admin: platform admins only, then per-module permission.
r.use(authenticate, authorize(ROLES.ADMIN));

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

export default r;
