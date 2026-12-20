import { Router } from 'express';
import { daySchema, LEAVE_TEAM_PERMISSIONS, leaveBalanceSchema, leaveDecisionSchema, leavePreviewSchema, leaveRequestSchema, MODULES, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/leave.controller.js';
import { authenticate, authorize, forbidWhileImpersonating, requireAnyPermission, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const id = { params: z.object({ id: objectId }) };
const range = z.object({ from: daySchema, to: daySchema }).refine((q) => q.to >= q.from && Date.parse(q.to) - Date.parse(q.from) <= 100 * 86_400_000, 'Choose up to 100 days');

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.LEAVE));

r.get('/mine', can('leave.view'), h(c.mine));
r.get('/calendar', can('leave.view'), validate({ query: range }), h(c.calendar));
r.get('/requests', can('leave.view'), h(c.list));
r.post('/preview', can('leave.create'), validate({ body: leavePreviewSchema }), h(c.preview));
r.post('/requests', can('leave.create'), forbidWhileImpersonating, validate({ body: leaveRequestSchema }), h(c.apply));
r.delete('/requests/:id', can('leave.create'), validate(id), h(c.cancel));
r.post('/requests/:id/decide', can('leave.approve'), validate({ ...id, body: leaveDecisionSchema }), h(c.decide));
r.get('/balances', requireAnyPermission(...LEAVE_TEAM_PERMISSIONS), h(c.balances));
r.get('/balances/export', requireAnyPermission(...LEAVE_TEAM_PERMISSIONS), h(c.exportBalances));
r.put('/balances/:userId', can('leave.edit'), validate({ params: z.object({ userId: objectId }), body: leaveBalanceSchema }), h(c.updateBalance));

export default r;
