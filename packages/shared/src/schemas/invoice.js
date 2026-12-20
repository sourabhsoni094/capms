import { z } from 'zod';
import { FEE_CYCLES } from './client.js';
import { blank, daySchema, id, number, text } from './fields.js';
import { GST_RATES, PAYMENT_MODES } from '../invoice.js';
import { emailSchema } from './auth.js';
import { INDIAN_STATES } from './settings.js';

const line = z.object({
  description: z.string().trim().min(2, 'Describe this line').max(300),
  sac: z.string().trim().regex(/^\d{4,8}$/, '4 to 8 digits').or(blank).default(''),
  quantity: number(0.01, 100_000),
  rate: number(0, 100_000_000),
  gstRate: z.coerce.number().refine((r) => GST_RATES.includes(r), 'Choose a GST rate'),
  /** The client's fee this came from, and the time it covers. */
  service: text(120),
  period: text(20),
  /** The logged hours this line bills. */
  timeEntryIds: z.array(id).max(1000).default([]),
});

export const invoiceSchema = z
  .object({
    clientId: z.string({ invalid_type_error: 'Choose a client' }).regex(/^[a-f\d]{24}$/i, 'Choose a client'),
    date: daySchema,
    dueDate: daySchema,
    placeOfSupply: z.enum(INDIAN_STATES, { errorMap: () => ({ message: 'Choose a state' }) }),
    lines: z.array(line).min(1, 'Add at least one line').max(100),
    notes: text(1000),
    terms: text(1000),
  })
  .refine((i) => i.dueDate >= i.date, { message: 'Cannot be before the invoice date', path: ['dueDate'] });

export const issueSchema = z.object({ email: z.boolean().default(false) });
export const invoiceEmailSchema = z.object({ to: emailSchema, message: text(1000) });
export const invoiceCancelSchema = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) });
export const feeDraftsSchema = z.object({ cycle: z.enum(Object.keys(FEE_CYCLES).filter((c) => c !== 'one_time')), date: daySchema });

export const invoicePaymentSchema = z
  .object({
    kind: z.enum(['payment', 'refund']).default('payment'),
    date: daySchema,
    amount: number(0, 1_000_000_000),
    /** Income tax the client kept back and paid in the firm's name. It settles the invoice too. */
    tds: blank.transform(() => 0).or(number(0, 1_000_000_000)).default(0),
    mode: z.enum(Object.keys(PAYMENT_MODES)),
    reference: text(100),
    notes: text(300),
  })
  .refine((p) => p.amount + p.tds > 0, { message: 'Enter an amount', path: ['amount'] })
  .refine((p) => p.kind === 'payment' || !p.tds, { message: 'A refund has no TDS', path: ['tds'] });

export const creditNoteSchema = z.object({
  date: daySchema,
  reason: z.string().trim().min(3, 'Give a reason').max(300),
  /** Amount before GST taken off each line of the invoice, in its order. */
  amounts: z.array(number(0, 100_000_000_000)).min(1).max(100),
  /** After a full credit: let the hours on the invoice be billed again. */
  releaseHours: z.boolean().default(false),
});
