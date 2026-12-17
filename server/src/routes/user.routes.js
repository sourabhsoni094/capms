import { Router } from 'express';
import { inviteUserSchema, MODULES, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/user.controller.js';
import { authenticate, authorize, requireFullAccess, requireModule, requirePermission } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const idParam = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') });

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.USERS));

r.get('/', requirePermission('users.view'), h(c.list));
r.post('/invite', requirePermission('users.invite'), validate({ body: inviteUserSchema }), h(c.invite));
r.post('/:id/resend-invite', requirePermission('users.invite'), validate({ params: idParam }), h(c.resendInvite));

export default r;
