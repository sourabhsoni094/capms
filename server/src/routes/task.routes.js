import { Router } from 'express';
import { complianceSchema, daySchema, DOC_MAX_MB, MODULES, ROLES, taskCheckSchema, taskCommentSchema, taskDatesSchema, taskMoveSchema, taskSchema } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/task.controller.js';
import { authenticate, authorize, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { uploadFile } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const id = { params: z.object({ id: objectId }) };
const fileId = { params: z.object({ id: objectId, fileId: objectId }) };
const range = z
  .object({ from: daySchema, to: daySchema })
  .passthrough()
  .refine((q) => q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) <= 100 * 86_400_000, 'Choose up to 100 days');

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.TASKS), can('tasks.view'));

// The service limits everything below to one's own tasks unless one manages everyone's.
r.get('/', h(c.list));
r.get('/board', requireModule(MODULES.WORKBOARD), can('workboard.view'), h(c.board));
r.get('/calendar', validate({ query: range }), h(c.calendar));
r.get('/options', h(c.options));
r.get('/export', h(c.exportCsv));
r.post('/', can('tasks.create'), validate({ body: taskSchema }), h(c.create));
r.post('/compliance', can('tasks.create'), validate({ body: complianceSchema }), h(c.compliance));
r.get('/:id', validate(id), h(c.get));
r.put('/:id', validate({ ...id, body: taskSchema }), h(c.update));
r.delete('/:id', validate(id), h(c.remove));
r.post('/:id/move', validate({ ...id, body: taskMoveSchema }), h(c.move));
r.patch('/:id/dates', validate({ ...id, body: taskDatesSchema }), h(c.reschedule));
r.patch('/:id/steps/:stepId', validate({ params: z.object({ id: objectId, stepId: objectId }), body: taskCheckSchema }), h(c.check));
r.post('/:id/comments', validate({ ...id, body: taskCommentSchema }), h(c.comment));
r.post('/:id/files', validate(id), uploadFile(DOC_MAX_MB, 2), validate({ body: z.object({ name: z.string().max(150).default('') }) }), h(c.addFile));
r.get('/:id/files/:fileId', validate(fileId), h(c.openFile));
r.delete('/:id/files/:fileId', validate(fileId), h(c.removeFile));

export default r;
