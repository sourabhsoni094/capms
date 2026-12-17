import { z } from 'zod';

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => v === true || v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(5000),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  CORS_ORIGINS: z.string().optional().default(''),
  MONGO_URI: z.string().default('mongodb://localhost:27017/capms'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: bool.default(false),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_SECURE: bool.default(false),
  MAIL_FROM: z.string().default('CAPMS <no-reply@capms.local>'),
  LOG_LEVEL: z.string().optional(),
  // Billing (moves to System Settings in A5; env remains the fallback)
  PAYMENT_PROVIDER: z.enum(['mock', 'razorpay']).default('mock'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  MOCK_PAYMENT_SECRET: z.string().optional().default('mock-payment-secret-dev-only'),
  PLAN_GST_RATE: z.coerce.number().min(0).max(50).default(18),
  BILLING_GRACE_DAYS: z.coerce.number().int().min(0).max(60).default(3),
  PLATFORM_NAME: z.string().default('CAPMS'),
  PLATFORM_LEGAL_NAME: z.string().default('CAPMS Technologies Pvt Ltd'),
  PLATFORM_ADDRESS: z.string().default('Mumbai, Maharashtra, India'),
  PLATFORM_STATE: z.string().default('Maharashtra'),
  PLATFORM_GSTIN: z.string().optional().default(''),
  RECEIPT_PREFIX: z.string().default('RCPT'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = Object.freeze({
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
});
