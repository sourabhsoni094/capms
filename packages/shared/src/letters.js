import { z } from 'zod';

export const LETTER_TYPES = Object.freeze({
  offer: 'Offer letter',
  joining: 'Joining letter',
  experience: 'Experience letter',
  noc: 'No objection certificate',
});

/** Filled in per employee when a letter is generated. `sample` is for previews. */
export const LETTER_PLACEHOLDERS = Object.freeze([
  { key: 'employee_name', label: 'Employee name', sample: 'Priya Nair' },
  { key: 'designation', label: 'Designation', sample: 'Audit Manager' },
  { key: 'department', label: 'Department', sample: 'Audit & Assurance' },
  { key: 'joining_date', label: 'Joining date', sample: '01 Apr 2026' },
  { key: 'last_working_date', label: 'Last working date', sample: '31 Mar 2028' },
  { key: 'salary', label: 'Salary', sample: 'INR 6,00,000 per year' },
  { key: 'company_name', label: 'Company name', sample: 'Sharma & Associates' },
  { key: 'company_address', label: 'Company address', sample: 'Nariman Point, Mumbai, Maharashtra' },
  { key: 'date', label: "Today's date", sample: '15 Mar 2026' },
]);

const KEYS = new Set(LETTER_PLACEHOLDERS.map((p) => p.key));
const TOKEN = /\{([^{}]*)\}/g;

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Replace {placeholders} in letter HTML; ones without a value stay visible. Pass `String` as `escape` only for plain text. */
export const fillPlaceholders = (html, values, escape = escapeHtml) =>
  html.replace(TOKEN, (token, key) => (KEYS.has(key) && values[key] != null && values[key] !== '' ? escape(values[key]) : token));

/** Why the placeholders in a letter would not work, or null. */
export function placeholderProblem(html) {
  const tokens = [...html.replace(/<[^>]*>/g, '').matchAll(TOKEN)];
  const unknown = tokens.find(([, key]) => !KEYS.has(key));
  if (unknown) return `${unknown[0]} is not a known placeholder`;
  // Formatting only part of a placeholder splits it with tags, so it would never be filled in.
  const intact = [...html.matchAll(TOKEN)].filter(([, key]) => KEYS.has(key)).length;
  return intact < tokens.length ? 'A placeholder is only partly formatted. Format all of it or none of it' : null;
}

/** Any of these lets someone see every employee's letters. */
export const LETTER_TEAM_PERMISSIONS = Object.freeze(['letters.generate', 'letters.edit', 'letters.delete', 'letters.send']);

export const letterTemplateSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(150),
  body: z.string().min(1, 'The letter is empty').max(50_000, 'The letter is too long'),
});

const letterId = z.string().regex(/^[a-f\d]{24}$/i, 'Choose an employee');
export const letterSchema = letterTemplateSchema.extend({ userId: letterId, type: z.enum(Object.keys(LETTER_TYPES)) });
/** Which of the employee's addresses the letter goes to. */
export const letterSendSchema = z.object({ to: z.enum(['signIn', 'personal']) });
