import { Router } from 'express';
import { LETTER_TEAM_PERMISSIONS, letterSchema, letterSendSchema, letterTemplateSchema, MODULES, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/issuedLetter.controller.js';
import { authenticate, authorize, requireAnyPermission, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

/** Letters made for employees. The templates are under /firm and /admin. */
const r = Router();
const id = { params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') }) };
const mayMake = can('letters.generate');

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.LETTERS), can('letters.view'));

r.get('/mine', h(c.mine));
r.get('/', requireAnyPermission(...LETTER_TEAM_PERMISSIONS), h(c.list));
r.get('/people', requireAnyPermission(...LETTER_TEAM_PERMISSIONS), h(c.people));
r.get('/draft', mayMake, h(c.draft));
r.post('/', mayMake, validate({ body: letterSchema }), h(c.create));
// Their own letters, or anyone's for the team: the service decides.
r.get('/:id', validate(id), h(c.get));
r.get('/:id/pdf', validate(id), h(c.pdf));
r.put('/:id', requireAnyPermission('letters.edit', 'letters.generate'), validate({ ...id, body: letterTemplateSchema }), h(c.update));
r.post('/:id/send', can('letters.send'), validate({ ...id, body: letterSendSchema }), h(c.send));
r.delete('/:id', can('letters.delete'), validate(id), h(c.remove));

export default r;
