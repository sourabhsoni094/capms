import { z } from 'zod';
import { COMPLIANCE, TASK_PRIORITIES, TASK_REPEATS } from '../tasks.js';
import { blank, daySchema, id, optionalDay, optionalId, text } from './fields.js';

const ids = (max) => z.array(id).max(max).transform((list) => [...new Set(list)]);
const statusId = z.string().regex(/^[a-z0-9_]{1,30}$/, 'Choose a status');
const inOrder = (t) => !t.startDate || !t.dueDate || t.startDate <= t.dueDate;
const orderError = { message: 'Must be on or after the start date', path: ['dueDate'] };

export const taskSchema = z
  .object({
    title: z.string().trim().min(2, 'Give the task a title').max(200),
    description: text(5000),
    clientId: optionalId,
    assigneeIds: ids(20).default([]),
    priority: z.enum(Object.keys(TASK_PRIORITIES)).default('normal'),
    status: statusId.optional(),
    startDate: optionalDay,
    dueDate: optionalDay,
    checklist: z.array(z.object({ id: z.string().max(40).optional(), text: z.string().trim().min(1).max(200), done: z.boolean().default(false) })).max(50).default([]),
    repeat: z.enum(Object.keys(TASK_REPEATS)).or(blank).default(''),
    repeatUntil: optionalDay,
    /** Also use these details for the tasks that this one will repeat as. */
    applyToSeries: z.boolean().default(false),
  })
  .refine(inOrder, orderError)
  .refine((t) => !t.repeat || t.dueDate, { message: 'A repeating task needs a due date', path: ['dueDate'] });

export const taskMoveSchema = z.object({ status: statusId, /** The task it goes under, or null for the top. */ afterId: optionalId });
export const taskDatesSchema = z.object({ startDate: optionalDay, dueDate: daySchema }).refine(inOrder, orderError);
export const taskCommentSchema = z.object({ text: z.string().trim().min(1, 'Write something').max(3000) });
export const taskCheckSchema = z.object({ done: z.boolean() });

export const complianceSchema = z
  .object({
    templates: z.array(z.enum(Object.keys(COMPLIANCE))).min(1, 'Choose at least one').max(20),
    clientIds: ids(500).refine((list) => list.length > 0, 'Choose at least one client'),
    assigneeIds: ids(20).default([]),
    from: daySchema,
    to: daySchema,
  })
  .refine((c) => c.from <= c.to, { message: 'Must be after the first day', path: ['to'] })
  .refine((c) => Date.parse(c.to) - Date.parse(c.from) <= 400 * 86_400_000, { message: 'Choose up to a year', path: ['to'] });
