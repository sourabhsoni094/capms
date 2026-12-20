import { z } from 'zod';
import { ADJUSTMENTS } from '../payroll.js';
import { blank, monthSchema, number, text } from './fields.js';

export const payRunSchema = z.object({ month: monthSchema });

const adjustment = z
  .object({
    kind: z.enum(Object.keys(ADJUSTMENTS)),
    label: text(80),
    amount: number(1, 100_000_000).int('Use whole rupees'),
    /** Leave encashment only: the days this pays for. */
    days: blank.transform(() => 0).or(number(0, 365)).default(0),
  })
  .transform((a) => ({ ...a, label: a.label || ADJUSTMENTS[a.kind].label, days: a.kind === 'encashment' ? a.days : 0 }));

export const payslipSchema = z.object({
  /** Unpaid days decided by hand. Empty follows attendance and leave. */
  lopDays: blank.or(number(0, 31)).nullish().transform((v) => (v === '' || v == null ? null : v)),
  adjustments: z.array(adjustment).max(20).default([]),
  /** Leave this person out of the month. */
  onHold: z.boolean().default(false),
});
