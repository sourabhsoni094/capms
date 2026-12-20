import { z } from 'zod';
import { id, optionalId } from './fields.js';

export const DRIVE_MAX_MB = 25;
/** Things in the trash are deleted for good after this many days. */
export const DRIVE_TRASH_DAYS = 30;
export const DRIVE_TYPES = Object.freeze(['pdf', 'docx', 'xlsx', 'pptx', 'doc', 'xls', 'ppt', 'csv', 'txt', 'json', 'xml', 'zip', 'png', 'jpg', 'jpeg', 'webp']);
export const DRIVE_ACCESS = Object.freeze({ view: 'Can view', edit: 'Can edit' });

const name = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(150)
  .regex(/^[^\\/:*?"<>|]*$/, 'Leave out \\ / : * ? " < > |');

export const driveFolderSchema = z.object({ name, parentId: optionalId, clientId: optionalId });
export const driveRenameSchema = z.object({ name });
export const driveMoveSchema = z.object({ parentId: optionalId });
export const driveUploadSchema = z.object({ parentId: optionalId });
export const driveSharesSchema = z.object({
  shares: z
    .array(z.object({ to: z.enum(['everyone', 'role', 'user']), refId: optionalId, access: z.enum(Object.keys(DRIVE_ACCESS)) }).refine((s) => (s.to === 'everyone') === !s.refId, 'Choose who to share with'))
    .max(200)
    .refine((l) => new Set(l.map((s) => `${s.to}${s.refId}`)).size === l.length, 'Someone is listed twice'),
});
export const driveIdSchema = id;
