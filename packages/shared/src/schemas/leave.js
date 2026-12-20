import { z } from 'zod';
import { HALF_DAYS } from '../leave.js';
import { daySchema } from './firm.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Choose one');
const span = { leaveTypeId: id, from: daySchema, to: daySchema, halfDay: z.enum(Object.keys(HALF_DAYS)).or(z.literal('')).default('') };
const inOrder = [(v) => v.to >= v.from, { message: 'Must not be before the first day', path: ['to'] }];
const oneHalf = [(v) => !v.halfDay || v.from === v.to, { message: 'A half day covers one date only', path: ['halfDay'] }];
const notTooLong = [(v) => Date.parse(v.to) - Date.parse(v.from) < 366 * 86_400_000, { message: 'Choose up to a year', path: ['to'] }];

export const leavePreviewSchema = z.object(span).refine(...inOrder).refine(...oneHalf).refine(...notTooLong);
export const leaveRequestSchema = z
  .object({ ...span, reason: z.string().trim().min(3, 'Give a reason').max(500) })
  .refine(...inOrder)
  .refine(...oneHalf)
  .refine(...notTooLong);

export const leaveDecisionSchema = z
  .object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(300).default('') })
  .refine((d) => d.decision === 'approved' || d.note, { message: 'Say why it is rejected', path: ['note'] });

const days = (min, max) => z.coerce.number({ invalid_type_error: 'Enter a number' }).min(min, `Must be ${min} or more`).max(max, `Must be ${max} or less`).multipleOf(0.5, 'Use whole or half days');

export const leaveBalanceSchema = z.object({
  leaveTypeId: id,
  year: z.coerce.number().int().min(2000).max(2100),
  adjustment: days(-365, 365),
  encashed: days(0, 365),
  note: z.string().trim().max(300).default(''),
});
