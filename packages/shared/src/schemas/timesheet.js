import { z } from 'zod';
import { weekStartOf } from '../timesheet.js';
import { daySchema, number, optionalId, text } from './fields.js';

export const timeEntrySchema = z
  .object({
    date: daySchema,
    clientId: optionalId,
    taskId: optionalId,
    hours: number(0.25, 24).refine((h) => Number.isInteger(h * 4), 'Use quarter hours, such as 1.25'),
    billable: z.boolean().default(false),
    notes: text(500),
  })
  .refine((e) => e.clientId || e.taskId || e.notes, { message: 'Choose a client, or say what this was', path: ['notes'] });

export const mondaySchema = daySchema.refine((d) => weekStartOf(d) === d, 'A week starts on a Monday');
export const timesheetDecisionSchema = z
  .object({ decision: z.enum(['approved', 'rejected']), note: text(300) })
  .refine((d) => d.decision === 'approved' || d.note, { message: 'Say what to change', path: ['note'] });

/** Up to a year, for reports. */
export const periodSchema = z
  .object({ from: daySchema, to: daySchema })
  .passthrough()
  .refine((q) => q.from <= q.to, { message: 'Must be after the first day', path: ['to'] })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) <= 370 * 86_400_000, { message: 'Choose up to a year', path: ['to'] });
export const TIME_REPORTS = Object.freeze({ employee: 'By employee', client: 'By client', task: 'By task' });
