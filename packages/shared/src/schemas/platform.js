import { z } from 'zod';
import { ADMIN_PERMISSION_LIST } from '../permissions.js';
import { emailSchema } from './auth.js';

const objectId = (msg) => z.string({ required_error: msg }).regex(/^[a-f\d]{24}$/i, msg);
const name = z.string().trim().min(2, 'Name is required').max(100);

/** Platform staff always need a role: an admin without one is the super admin. */
export const invitePlatformUserSchema = z.object({
  name,
  email: emailSchema,
  roleId: objectId('Choose a role'),
});

export const updatePlatformUserSchema = z.object({
  name,
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, 'Enter a valid phone number')
    .or(z.literal(''))
    .default(''),
  roleId: objectId('Choose a role'),
});

export const platformUserStatusSchema = z.object({ status: z.enum(['active', 'inactive']) });

export const platformRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name is required').max(60),
  description: z.string().trim().max(300).default(''),
  permissions: z.array(z.enum(ADMIN_PERMISSION_LIST)).min(1, 'Select at least one permission'),
});
