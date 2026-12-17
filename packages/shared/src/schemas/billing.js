import { z } from 'zod';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const quoteSchema = z.object({
  planId: objectId,
  billingCycle: z.enum(['monthly', 'yearly']),
  couponCode: z.string().trim().max(30).optional().or(z.literal('')),
});

export const trialSchema = z.object({ planId: objectId });

export const verifyPaymentSchema = z.object({
  paymentId: objectId,
  orderId: z.string().min(1).max(100),
  providerPaymentId: z.string().min(1).max(100),
  signature: z.string().min(1).max(200),
});

export const refundSchema = z.object({
  amount: z.coerce.number().positive('Must be greater than 0').optional(),
  reason: z.string().trim().min(3, 'Give a reason').max(300),
  endSubscription: z.boolean().default(false),
});
