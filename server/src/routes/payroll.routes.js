import { Router } from 'express';
import { MODULES, PAYROLL_TEAM_PERMISSIONS, payRunSchema, payslipSchema, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/payroll.controller.js';
import { authenticate, authorize, requireAnyPermission, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const id = { params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') }) };

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.PAYROLL), can('payroll.view'));

r.get('/mine', h(c.mine));
r.get('/payslips/:id/pdf', validate(id), h(c.slipPdf));

r.use(requireAnyPermission(...PAYROLL_TEAM_PERMISSIONS));
r.get('/runs', h(c.list));
r.post('/runs', can('payroll.generate'), validate({ body: payRunSchema }), h(c.create));
r.get('/runs/:id', validate(id), h(c.get));
r.post('/runs/:id/refresh', can('payroll.generate'), validate(id), h(c.refresh));
r.delete('/runs/:id', can('payroll.delete'), validate(id), h(c.remove));
r.put('/payslips/:id', requireAnyPermission('payroll.create', 'payroll.generate'), validate({ ...id, body: payslipSchema }), h(c.updateSlip));
r.post('/runs/:id/finalise', can('payroll.finalise'), validate(id), h(c.finalise));
r.post('/runs/:id/reopen', can('payroll.delete'), validate(id), h(c.reopen));
r.post('/runs/:id/email', can('payroll.finalise'), validate(id), h(c.email));
r.get('/runs/:id/bank-file', can('payroll.export'), validate(id), h(c.bankFile));
r.get('/runs/:id/summary', can('payroll.export'), validate(id), h(c.summary));

export default r;
