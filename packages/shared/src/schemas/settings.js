import { z } from 'zod';
import { contrastRatio } from '../color.js';
import { DATE_FORMATS, TIMEZONES } from '../format.js';
import { emailSchema } from './auth.js';
import { CURRENCIES } from './plan.js';

/** GST place-of-supply names. A fixed list, because CGST/SGST vs IGST compares state names. */
export const INDIAN_STATES = Object.freeze([
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
]);

const blank = z.literal('');
const upper = (regex, msg) => z.string().trim().toUpperCase().pipe(z.string().regex(regex, msg).or(blank));

/** Write-only. Missing or '' keeps the saved value; null removes it. */
const secret = z.string().max(500).nullable().optional();

export const generalSettingsSchema = z.object({
  appName: z.string().trim().min(2, 'App name is required').max(40),
  supportEmail: emailSchema.or(blank),
  supportPhone: z.string().trim().regex(/^[0-9+\-\s]{7,20}$/, 'Enter a valid phone number').or(blank),
  timezone: z.enum(TIMEZONES),
  dateFormat: z.enum(DATE_FORMATS),
  currency: z.enum(CURRENCIES),
});

export const companySettingsSchema = z.object({
  legalName: z.string().trim().min(2, 'Legal name is required').max(150),
  address: z.string().trim().min(2, 'Address is required').max(300),
  state: z.enum(INDIAN_STATES, { errorMap: () => ({ message: 'Choose a state' }) }),
  gstin: upper(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Enter a valid 15-character GSTIN'),
  pan: upper(/^[A-Z]{5}\d{4}[A-Z]$/, 'Enter a valid 10-character PAN'),
  receiptPrefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,6}$/, 'Up to 6 letters, numbers or dashes'),
});

export const emailSettingsSchema = z.object({
  host: z.string().trim().max(255).regex(/^[a-z0-9.-]*$/i, 'Enter a host name, e.g. smtp.gmail.com'),
  port: z.coerce.number().int().min(1).max(65535),
  secure: z.boolean(),
  user: z.string().trim().max(255),
  pass: secret,
  fromName: z.string().trim().min(1, 'Sender name is required').max(80),
  fromEmail: emailSchema,
});

export const paymentSettingsSchema = z.object({
  provider: z.enum(['mock', 'razorpay']),
  keyId: z.string().trim().max(100).regex(/^rzp_(test|live)_\w+$/, 'Key ID starts with rzp_test_ or rzp_live_').or(blank),
  keySecret: secret,
  webhookSecret: secret,
  gstRate: z.coerce.number().min(0).max(50),
  graceDays: z.coerce.number().int('Whole days only').min(0).max(60),
});

export const maintenanceSettingsSchema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().min(1, 'Tell users what is happening').max(300),
});

/** Image slots of the Branding tab, with upload limits. SVG is left out: it can carry scripts. */
export const BRAND_IMAGES = Object.freeze({
  logoLight: { label: 'Logo', types: ['png', 'jpg', 'webp'], maxMb: 1 },
  logoDark: { label: 'Logo for dark backgrounds', types: ['png', 'jpg', 'webp'], maxMb: 1 },
  favicon: { label: 'Browser tab icon', types: ['png', 'ico'], maxMb: 0.25 },
  loginImage: { label: 'Sign-in page picture', types: ['png', 'jpg', 'webp'], maxMb: 3 },
});

export const DEFAULT_PRIMARY_COLOR = '#2563eb';

const HEX = /^#[0-9a-f]{6}$/;

export const brandingSettingsSchema = z.object({
  primaryColor: z
    .string()
    .trim()
    .toLowerCase()
    .regex(HEX, 'Enter a colour like #2563eb')
    // White button text and coloured links must both stay readable (WCAG AA).
    .refine((c) => !HEX.test(c) || contrastRatio(c, '#ffffff') >= 4.5, 'Too light to read against white. Pick a darker shade'),
  footerText: z.string().trim().max(150),
});

export const storageSettingsSchema = z.object({
  driver: z.enum(['local', 's3']),
  endpoint: z.string().trim().max(255).regex(/^https?:\/\/[^\s/?#@]+\/?$/i, 'Enter an address like https://s3.example.com').or(blank),
  region: z.string().trim().regex(/^[a-z0-9-]{1,40}$/i, 'Enter a region, e.g. ap-south-1 (or auto)'),
  bucket: z.string().trim().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'Enter a valid bucket name').or(blank),
  accessKeyId: z.string().trim().max(200),
  secretAccessKey: secret,
  forcePathStyle: z.boolean(),
  /** Confirms that existing files were copied before switching location. Not saved. */
  filesMoved: z.boolean().optional(),
});

export const SETTINGS_SCHEMAS = Object.freeze({
  general: generalSettingsSchema,
  company: companySettingsSchema,
  email: emailSettingsSchema,
  branding: brandingSettingsSchema,
  payments: paymentSettingsSchema,
  storage: storageSettingsSchema,
  maintenance: maintenanceSettingsSchema,
});

/** Whoever controls these can read password-reset emails, redirect money or reach every file: super admin only. */
export const SUPER_ADMIN_SETTINGS = Object.freeze(['email', 'payments', 'storage']);

export const testEmailSchema = z.object({ to: emailSchema });
