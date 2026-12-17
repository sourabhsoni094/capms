import { z } from 'zod';
import { MODULE_LIST } from '../permissions.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const count = z.coerce.number().int('Must be a whole number').min(0, 'Must be 0 or more');

export const SUBSCRIPTION_STATUSES = ['none', 'trial', 'active', 'expired', 'cancelled'];
export const BILLING_CYCLES = ['monthly', 'yearly'];

export const companyStatusSchema = z.object({
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().max(300).optional().default(''),
});

/** Admin manually assigns / changes a company's plan. */
export const assignPlanSchema = z
  .object({
    planId: objectId.nullable(),
    billingCycle: z.enum(BILLING_CYCLES).default('monthly'),
    subscriptionStatus: z.enum(SUBSCRIPTION_STATUSES),
    planExpiresAt: z.coerce.date().nullable(),
  })
  .refine((v) => v.planId || v.subscriptionStatus === 'none', {
    message: 'Choose a plan, or set status to "none"',
    path: ['planId'],
  })
  .refine((v) => !['active', 'trial'].includes(v.subscriptionStatus) || v.planExpiresAt, {
    message: 'Active and trial subscriptions need an expiry date',
    path: ['planExpiresAt'],
  });

/** Admin per-company extras on top of the plan. */
export const companyOverridesSchema = z.object({
  extraModules: z.array(z.enum(MODULE_LIST)).default([]),
  extraEmployees: count.max(100_000).default(0),
  extraClients: count.max(1_000_000).default(0),
  extraStorageGb: z.coerce.number().min(0).max(100_000).default(0),
  note: z.string().trim().max(500).optional().default(''),
});
