import { Router } from 'express';
import { mondaySchema, MODULES, periodSchema, ROLES, timeEntrySchema, TIMESHEET_TEAM_PERMISSIONS, timesheetDecisionSchema } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/timesheet.controller.js';
import { authenticate, authorize, requireAnyPermission, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const id = { params: z.object({ id: objectId }) };
const week = { params: z.object({ start: mondaySchema }) };
const team = requireAnyPermission(...TIMESHEET_TEAM_PERMISSIONS);

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.TIMESHEET), can('timesheet.view'));

r.get('/weeks/:start', validate(week), h(c.myWeek));
r.post('/weeks/:start/submit', can('timesheet.create'), validate(week), h(c.submit));
r.post('/weeks/:start/recall', can('timesheet.create'), validate(week), h(c.recall));
r.post('/entries', can('timesheet.create'), validate({ body: timeEntrySchema }), h(c.addEntry));
r.put('/entries/:id', can('timesheet.edit'), validate({ ...id, body: timeEntrySchema }), h(c.updateEntry));
r.delete('/entries/:id', can('timesheet.edit'), validate(id), h(c.removeEntry));

r.get('/sheets', team, h(c.listWeeks));
r.get('/users/:userId/weeks/:start', team, validate({ params: z.object({ userId: objectId, start: mondaySchema }) }), h(c.userWeek));
r.post('/sheets/:id/decide', can('timesheet.approve'), validate({ ...id, body: timesheetDecisionSchema }), h(c.decide));
r.post('/sheets/:id/reopen', can('timesheet.delete'), validate(id), h(c.reopen));
r.get('/report', team, validate({ query: periodSchema }), h(c.report));
r.get('/report/export', can('timesheet.export'), validate({ query: periodSchema }), h(c.exportReport));

export default r;
