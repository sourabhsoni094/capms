import { Router } from 'express';
import { DOC_MAX_MB, employeeDocSchema, employeePaySchema, employeeSchema, employeeStatusSchema, inviteEmployeeSchema, MODULES, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/employee.controller.js';
import { authenticate, authorize, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { uploadFile } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const id = { params: z.object({ id: objectId }) };
const documentId = { params: z.object({ id: objectId, documentId: objectId }) };

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.USERS));

r.get('/', can('users.view'), h(c.list));
r.get('/options', can('users.view'), h(c.options));
r.get('/export', can('users.view'), h(c.exportCsv));
r.post('/invite', can('users.invite'), validate({ body: inviteEmployeeSchema }), h(c.invite));
r.get('/:id', can('users.view'), validate(id), h(c.get));
r.put('/:id', can('users.edit'), validate({ ...id, body: employeeSchema }), h(c.update));
// The service checks who may edit pay: the owner can, even without the payroll module.
r.put('/:id/pay', can('users.view'), validate({ ...id, body: employeePaySchema }), h(c.updatePay));
r.patch('/:id/status', can('users.edit'), validate({ ...id, body: employeeStatusSchema }), h(c.setStatus));
r.post('/:id/resend-invite', can('users.invite'), validate(id), h(c.resendInvite));
r.post('/:id/documents', can('users.edit'), validate(id), uploadFile(DOC_MAX_MB, 2), validate({ body: employeeDocSchema }), h(c.addDocument));
r.get('/:id/documents/:documentId', can('users.edit'), validate(documentId), h(c.openDocument));
r.delete('/:id/documents/:documentId', can('users.edit'), validate(documentId), h(c.removeDocument));

export default r;
