import { z } from 'zod';
import { MODULE_LIST } from '../permissions.js';

const money = z.coerce.number().min(0, 'Must be 0 or more').max(10_000_000);
const count = z.coerce.number().int('Must be a whole number').min(0, 'Must be 0 or more');

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED'];
export const PLAN_STATUS = ['active', 'inactive'];

export const planSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is required').max(60),
    description: z.string().trim().max(500).optional().default(''),
    priceMonthly: money,
    priceYearly: money,
    currency: z.enum(CURRENCIES).default('INR'),
    trialDays: count.max(365),
    maxEmployees: count.max(100_000),
    maxClients: count.max(1_000_000),
    storageGb: z.coerce.number().min(0).max(100_000),
    modules: z.array(z.enum(MODULE_LIST)).min(1, 'Select at least one module'),
    features: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
    status: z.enum(PLAN_STATUS).default('active'),
    displayOrder: count.max(1000).default(0),
    isPopular: z.boolean().default(false),
  })
  .refine((p) => p.priceYearly === 0 || p.priceMonthly === 0 || p.priceYearly <= p.priceMonthly * 12, {
    message: 'Yearly price should not exceed 12x the monthly price',
    path: ['priceYearly'],
  });

export const planStatusSchema = z.object({ status: z.enum(PLAN_STATUS) });

export const COUPON_TYPES = ['percent', 'flat'];

export const couponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,30}$/, '3-30 letters, numbers, - or _'),
    description: z.string().trim().max(200).optional().default(''),
    type: z.enum(COUPON_TYPES),
    value: z.coerce.number().positive('Must be greater than 0'),
    maxRedemptions: count.optional().nullable(),
    validFrom: z.coerce.date().optional().nullable(),
    validTo: z.coerce.date().optional().nullable(),
    planIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).default([]),
    billingCycles: z.array(z.enum(['monthly', 'yearly'])).default(['monthly', 'yearly']),
    status: z.enum(PLAN_STATUS).default('active'),
  })
  .refine((c) => c.type !== 'percent' || c.value <= 100, { message: 'Percent cannot exceed 100', path: ['value'] })
  .refine((c) => !c.validFrom || !c.validTo || c.validTo > c.validFrom, {
    message: 'End date must be after start date',
    path: ['validTo'],
  });
