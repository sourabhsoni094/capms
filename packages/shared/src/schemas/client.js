import { z } from 'zod';
import { emailSchema } from './auth.js';
import { blank, gstin, number, optionalId, pan, phone, text, upper } from './fields.js';
import { INDIAN_STATES } from './settings.js';

export const CLIENT_TYPES = Object.freeze({
  individual: 'Individual', huf: 'HUF', proprietorship: 'Proprietorship', partnership: 'Partnership firm', llp: 'LLP',
  private_limited: 'Private limited company', public_limited: 'Public limited company', trust: 'Trust', society: 'Society', aop: 'AOP / BOI', other: 'Other',
});
export const CLIENT_STATUS = Object.freeze({ active: 'Active', inactive: 'Inactive' });
export const FEE_CYCLES = Object.freeze({ one_time: 'One time', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' });
export const CLIENT_DOC_KINDS = Object.freeze({ pan: 'PAN card', gst: 'GST certificate', incorporation: 'Incorporation papers', agreement: 'Agreement', financials: 'Financial statements', returns: 'Returns', other: 'Other' });
export const DOC_MAX_MB = 10;
/** Suggested while typing; a firm can enter anything. */
export const SERVICE_SUGGESTIONS = Object.freeze(['GST return filing', 'Income tax return', 'TDS return', 'Statutory audit', 'Tax audit', 'Bookkeeping', 'ROC compliance', 'Payroll processing', 'Consultancy']);

const contact = z.object({ name: z.string().trim().min(2, 'Name is required').max(100), designation: text(80), email: emailSchema.or(blank).default(''), phone });
const service = z.object({ name: z.string().trim().min(2, 'Name the service').max(120), fee: number(0, 100_000_000), cycle: z.enum(Object.keys(FEE_CYCLES)) });

export const clientSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is required').max(150),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9/_-]{1,20}$/, 'Up to 20 letters, numbers, / - or _').or(blank).default(''),
    type: z.enum(Object.keys(CLIENT_TYPES), { errorMap: () => ({ message: 'Choose a type' }) }),
    pan,
    gstin,
    tan: upper(/^[A-Z]{4}\d{5}[A-Z]$/, 'Enter a valid 10-character TAN'),
    cin: upper(/^([LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}|[A-Z]{3}-\d{4})$/, 'Enter a valid CIN or LLPIN'),
    email: emailSchema.or(blank).default(''),
    phone,
    line1: text(150),
    line2: text(150),
    city: text(80),
    state: z.enum(INDIAN_STATES).or(blank).default(''),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code').or(blank).default(''),
    partnerId: optionalId,
    managerId: optionalId,
    contacts: z.array(contact).max(20).default([]),
    services: z.array(service).max(30).default([]),
    notes: text(3000),
  })
  .refine((c) => !c.gstin || !c.pan || c.gstin.slice(2, 12) === c.pan, { message: 'This PAN does not match the GSTIN', path: ['pan'] });

export const clientStatusSchema = z.object({ status: z.enum(Object.keys(CLIENT_STATUS)) });
export const clientDocSchema = z.object({ kind: z.enum(Object.keys(CLIENT_DOC_KINDS)), name: text(150) });

/** Columns of the import file, in the same order as the export. */
export const CLIENT_COLUMNS = Object.freeze({
  name: 'Name', code: 'Code', type: 'Type', pan: 'PAN', gstin: 'GSTIN', tan: 'TAN', cin: 'CIN', email: 'Email', phone: 'Phone',
  line1: 'Address line 1', line2: 'Address line 2', city: 'City', state: 'State', pincode: 'PIN code', contactName: 'Contact person', contactPhone: 'Contact phone', contactEmail: 'Contact email', notes: 'Notes',
});
export const CLIENT_IMPORT = Object.freeze({ maxRows: 2000, maxMb: 2 });
