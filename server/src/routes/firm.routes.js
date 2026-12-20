import { Router } from 'express';
import { companyRoleSchema, FIRM_LISTS, FIRM_LOGO, FIRM_SETTINGS_SCHEMAS, firmProfileSchema, LETTER_TYPES, letterTemplateSchema, MODULES, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/firm.controller.js';
import * as letter from '../controllers/letter.controller.js';
import { authenticate, authorize, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { uploadFile } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();
const id = { params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') }) };

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess);

/* Departments, shifts, holidays... each list belongs to the module that manages it. */
for (const [kind, { module, schema }] of Object.entries(FIRM_LISTS)) {
  const inPlan = requireModule(module);
  r.get(`/lists/${kind}`, inPlan, can(`${module}.view`), h(c.listItems(kind)));
  r.post(`/lists/${kind}`, inPlan, can(`${module}.create`), validate({ body: schema }), h(c.createItem(kind)));
  r.put(`/lists/${kind}/:id`, inPlan, can(`${module}.edit`), validate({ ...id, body: schema }), h(c.updateItem(kind)));
  r.delete(`/lists/${kind}/:id`, inPlan, can(`${module}.delete`), validate(id), h(c.removeItem(kind)));
}

const roles = requireModule(MODULES.ROLES);
r.get('/roles', roles, can('roles.view'), h(c.listRoles));
r.post('/roles', roles, can('roles.create'), validate({ body: companyRoleSchema }), h(c.createRole));
r.put('/roles/:id', roles, can('roles.edit'), validate({ ...id, body: companyRoleSchema }), h(c.updateRole));
r.delete('/roles/:id', roles, can('roles.delete'), validate(id), h(c.removeRole));

const set = requireModule(MODULES.SETTINGS);
r.get('/settings', set, can('settings.view'), h(c.getSettings));
r.put('/details', set, can('settings.edit'), validate({ body: firmProfileSchema }), h(c.updateDetails));
r.post('/logo', set, can('settings.edit'), uploadFile(FIRM_LOGO.maxMb), h(c.setLogo));
r.delete('/logo', set, can('settings.edit'), h(c.removeLogo));
for (const [section, body] of Object.entries(FIRM_SETTINGS_SCHEMAS)) {
  r.put(`/settings/${section}`, set, can('settings.edit'), validate({ body }), h(c.updateSettings(section)));
}

/* Viewing letters is for everyone (their own), so the templates need edit. */
const letters = requireModule(MODULES.LETTERS);
const type = { params: z.object({ type: z.enum(Object.keys(LETTER_TYPES)) }) };
r.get('/letter-templates', letters, can('letters.edit'), h(letter.list));
r.put('/letter-templates/:type', letters, can('letters.edit'), validate({ ...type, body: letterTemplateSchema }), h(letter.update));
r.delete('/letter-templates/:type', letters, can('letters.edit'), validate(type), h(letter.reset));

export default r;
