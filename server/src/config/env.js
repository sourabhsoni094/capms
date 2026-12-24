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
  /** Encrypts secrets saved in System Settings. Changing it makes saved secrets unreadable. */
  SETTINGS_ENCRYPTION_KEY: z.string().min(32, 'SETTINGS_ENCRYPTION_KEY must be at least 32 chars').optional().or(z.literal('')),
  // File storage: defaults until saved in System Settings.
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  /** Folder for the local driver. Relative paths start at the server folder. */
  UPLOAD_DIR: z.string().default('uploads'),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('ap-south-1'),
  S3_BUCKET: z.string().optional().default(''),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_FORCE_PATH_STYLE: bool.default(false),
  LOG_LEVEL: z.string().optional(),
  /** Unlocks GET /api/v1/cron/daily, which runs the scheduled jobs. Vercel Cron sends it. Unset = route off. */
  CRON_SECRET: z.string().min(16, 'CRON_SECRET must be at least 16 chars').optional().or(z.literal('')),
  // Billing and platform details: defaults until saved in System Settings.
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
}).refine((e) => e.NODE_ENV !== 'production' || e.SETTINGS_ENCRYPTION_KEY, {
  path: ['SETTINGS_ENCRYPTION_KEY'],
  message: 'Required in production',
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = Object.freeze({
  ...parsed.data,
  // A site on HTTPS must never send its sign-in cookie in the open.
  COOKIE_SECURE: parsed.data.COOKIE_SECURE || (parsed.data.NODE_ENV === 'production' && parsed.data.CLIENT_URL.startsWith('https://')),
  isProd: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
});
