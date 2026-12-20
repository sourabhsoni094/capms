import { Router } from 'express';
import { CLIENT_IMPORT, clientDocSchema, clientSchema, clientStatusSchema, DOC_MAX_MB, MODULES, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/client.controller.js';
import { authenticate, authorize, requireAnyPermission, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { uploadFile } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const id = { params: z.object({ id: objectId }) };
const documentId = { params: z.object({ id: objectId, documentId: objectId }) };

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.CLIENTS));

// People who log hours or plan tasks need client names, not their details.
r.get('/lookup', requireAnyPermission('clients.view', 'timesheet.create', 'tasks.create', 'tasks.edit', 'billing.view', 'drive.create'), h(c.lookup));
r.use(can('clients.view'));

r.get('/', h(c.list));
r.get('/options', h(c.options));
r.get('/export', h(c.exportCsv));
r.post('/import', can('clients.create'), uploadFile(CLIENT_IMPORT.maxMb), h(c.importCsv));
r.post('/', can('clients.create'), validate({ body: clientSchema }), h(c.create));
r.get('/:id', validate(id), h(c.get));
r.put('/:id', can('clients.edit'), validate({ ...id, body: clientSchema }), h(c.update));
r.patch('/:id/status', can('clients.edit'), validate({ ...id, body: clientStatusSchema }), h(c.setStatus));
r.delete('/:id', can('clients.delete'), validate(id), h(c.remove));
r.post('/:id/documents', can('clients.edit'), validate(id), uploadFile(DOC_MAX_MB, 2), validate({ body: clientDocSchema }), h(c.addDocument));
r.get('/:id/documents/:documentId', validate(documentId), h(c.openDocument));
r.delete('/:id/documents/:documentId', can('clients.edit'), validate(documentId), h(c.removeDocument));

export default r;
