import { z } from 'zod';

/* Building blocks for the form schemas. Not exported from the package. */

export const blank = z.literal(''); // goes first in a union with z.coerce.number(), which would turn '' into 0
export const text = (max) => z.string().trim().max(max).default('');
export const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid choice');
export const optionalId = id.or(blank).nullish().transform((v) => v || null);
export const phone = z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, 'Enter a valid phone number').or(blank).default('');
export const upper = (regex, msg) => z.string().trim().toUpperCase().pipe(z.string().regex(regex, msg).or(blank)).default('');
export const pan = upper(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid 10-character PAN');
export const gstin = upper(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Enter a valid 15-character GSTIN');
export const ifsc = upper(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid 11-character IFSC');
export const accountNumber = z.string().trim().regex(/^\d{6,20}$/, 'Enter 6 to 20 digits').or(blank).default('');
export const number = (min, max) => z.coerce.number({ invalid_type_error: 'Enter a number' }).min(min, `Must be ${min} or more`).max(max, `Must be ${max} or less`);
export const whole = (min, max) => number(min, max).int('Must be a whole number');

/** A real calendar day as "yyyy-mm-dd". */
export const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date')
  .refine((d) => {
    const t = Date.parse(`${d}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d);
  }, 'This date does not exist');
export const optionalDay = daySchema.or(blank).default('');
export const monthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Choose a month');
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time');
