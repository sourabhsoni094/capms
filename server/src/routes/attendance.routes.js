import { Router } from 'express';
import { ATTENDANCE_TEAM_PERMISSIONS, attendanceDaySchema, clockSchema, correctionDecisionSchema, correctionSchema, daySchema, MODULES, monthSchema, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/attendance.controller.js';
import { authenticate, authorize, forbidWhileImpersonating, requireAnyPermission, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const id = { params: z.object({ id: objectId }) };
const day = { params: z.object({ userId: objectId, date: daySchema }) };
const text = z.string().optional();
const month = { query: z.object({ month: monthSchema, departmentId: text, branchId: text, search: text }) };

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.ATTENDANCE));

r.get('/today', can('attendance.view'), h(c.today));
r.post('/clock-in', can('attendance.create'), forbidWhileImpersonating, validate({ body: clockSchema }), h(c.clockIn));
r.post('/clock-out', can('attendance.create'), forbidWhileImpersonating, validate({ body: clockSchema }), h(c.clockOut));
r.get('/mine', can('attendance.view'), validate(month), h(c.mine));

r.get('/register', requireAnyPermission(...ATTENDANCE_TEAM_PERMISSIONS), validate(month), h(c.register));
r.get('/register/export', can('attendance.export'), validate(month), h(c.exportRegister));
r.put('/register/:userId/:date', can('attendance.edit'), validate({ ...day, body: attendanceDaySchema }), h(c.editDay));
r.delete('/register/:userId/:date', can('attendance.delete'), validate(day), h(c.clearDay));

r.get('/requests', can('attendance.view'), h(c.listRequests));
r.post('/requests', can('attendance.create'), forbidWhileImpersonating, validate({ body: correctionSchema }), h(c.requestCorrection));
r.delete('/requests/:id', can('attendance.create'), validate(id), h(c.withdrawRequest));
r.post('/requests/:id/decide', can('attendance.approve'), validate({ ...id, body: correctionDecisionSchema }), h(c.decideRequest));

export default r;
