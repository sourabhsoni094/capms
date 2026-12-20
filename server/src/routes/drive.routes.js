import { Router } from 'express';
import { DRIVE_MAX_MB, driveFolderSchema, driveIdSchema, driveMoveSchema, driveRenameSchema, driveSharesSchema, driveUploadSchema, MODULES, ROLES } from '@capms/shared';
import { z } from 'zod';
import * as c from '../controllers/drive.controller.js';
import { authenticate, authorize, requireFullAccess, requireModule, requirePermission as can } from '../middlewares/auth.js';
import { uploadFile } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

/** What someone may open or change depends on how the item is shared: see drive.service. */
const r = Router();
const id = { params: z.object({ id: driveIdSchema }) };

r.use(authenticate, authorize(ROLES.COMPANY, ROLES.EMPLOYEE), requireFullAccess, requireModule(MODULES.DRIVE), can('drive.view'));

r.get('/', h(c.list));
r.get('/search', h(c.search));
r.get('/targets', h(c.targets));
r.get('/trash', h(c.trashed));
r.get('/share-options', can('drive.share'), h(c.shareOptions));
r.post('/folders', validate({ body: driveFolderSchema }), h(c.createFolder));
r.post('/files', uploadFile(DRIVE_MAX_MB, 1), validate({ body: driveUploadSchema }), h(c.upload));
r.get('/:id/link', validate(id), h(c.link));
r.patch('/:id', validate({ ...id, body: driveRenameSchema }), h(c.rename));
r.post('/:id/move', validate({ ...id, body: driveMoveSchema }), h(c.move));
r.put('/:id/shares', can('drive.share'), validate({ ...id, body: driveSharesSchema }), h(c.setShares));
r.delete('/:id', validate(id), h(c.trash));
r.post('/:id/restore', validate(id), h(c.restore));
r.delete('/:id/forever', validate(id), h(c.deleteForever));

export default r;
