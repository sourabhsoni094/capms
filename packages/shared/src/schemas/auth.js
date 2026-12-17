import { z } from 'zod';

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/[0-9]/, 'Password must contain a number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain a symbol');

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
});

export const twoFactorVerifySchema = z.object({
  challengeToken: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is missing'),
  password: passwordSchema,
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordSchema,
  })
  .refine((d) => d.currentPassword !== d.newPassword, {
    message: 'New password must be different',
    path: ['newPassword'],
  });

export const acceptInviteSchema = z.object({
  token: z.string().min(1, 'Invite token is missing'),
  password: passwordSchema,
});

export const registerCompanySchema = z.object({
  companyName: z.string().trim().min(2, 'Firm name is required').max(150),
  name: z.string().trim().min(2, 'Your name is required').max(100),
  email: emailSchema,
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, 'Enter a valid phone number')
    .optional()
    .or(z.literal('')),
  password: passwordSchema,
});

export const verifyEmailSchema = z.object({ token: z.string().min(1) });

export const resendVerificationSchema = z.object({ email: emailSchema });

export const inviteUserSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(100),
  email: emailSchema,
  roleId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid role').optional().nullable(),
});

export const toggleTwoFactorSchema = z.object({
  enabled: z.boolean(),
  password: z.string().min(1, 'Password is required'),
});
