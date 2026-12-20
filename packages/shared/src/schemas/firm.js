import { z } from 'zod';
import { MANUAL_STATUSES, minutesOf } from '../attendance.js';
import { DAY_BASES } from '../payroll.js';
import { PERMISSION_LIST } from '../permissions.js';
import { TASK_COLOURS } from '../tasks.js';
import { emailSchema } from './auth.js';
import { accountNumber, blank, daySchema, gstin, ifsc, number, optionalDay, optionalId, pan, phone, text, timeSchema, whole } from './fields.js';
import { INDIAN_STATES } from './settings.js';

export { daySchema, monthSchema, timeSchema } from './fields.js';

/* ------------------------------ employees ------------------------------ */

export const EMPLOYMENT_TYPES = Object.freeze({ full_time: 'Full time', part_time: 'Part time', article: 'Article assistant', intern: 'Intern', contract: 'Contract' });
export const GENDERS = Object.freeze({ female: 'Female', male: 'Male', other: 'Other' });
export const EMPLOYEE_DOC_KINDS = Object.freeze({ id_proof: 'ID proof', address_proof: 'Address proof', education: 'Education', contract: 'Contract', bank: 'Bank proof', other: 'Other' });

const name = z.string().trim().min(2, 'Name is required').max(100);
const employeeCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9/_-]{1,20}$/, 'Up to 20 letters, numbers, / - or _').or(blank).default('');
const job = {
  roleId: optionalId,
  employeeCode,
  departmentId: optionalId,
  designationId: optionalId,
  branchId: optionalId,
  shiftId: optionalId,
  managerId: optionalId,
  employmentType: z.enum(Object.keys(EMPLOYMENT_TYPES)).default('full_time'),
  joiningDate: optionalDay,
};

export const inviteEmployeeSchema = z.object({ name, email: emailSchema, ...job });

export const employeeSchema = z
  .object({
    name,
    email: emailSchema,
    phone,
    ...job,
    leavingDate: optionalDay,
    dob: optionalDay,
    gender: z.enum(Object.keys(GENDERS)).or(blank).default(''),
    personalEmail: emailSchema.or(blank).default(''),
    address: text(300),
    emergencyName: text(100),
    emergencyPhone: phone,
    pan,
  })
  .refine((e) => !e.joiningDate || !e.leavingDate || e.leavingDate >= e.joiningDate, { message: 'Must be after the joining date', path: ['leavingDate'] });

export const employeePaySchema = z
  .object({
    /** This person's own value for a pay component, by its code. Empty follows the firm; 0 = does not apply. */
    overrides: z
      .record(z.string().regex(/^[A-Z0-9_]{1,10}$/), blank.or(number(0, 10_000_000)).nullish())
      .default({})
      .transform((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null))),
    annualCtc: blank.or(number(0, 1_000_000_000)).nullish().transform((v) => (v === '' || v == null ? null : v)), accountName: text(100), accountNumber, ifsc, bankName: text(100) })
  .refine((p) => !p.accountNumber || p.ifsc, { message: 'Enter the IFSC for this account', path: ['ifsc'] });

export const employeeStatusSchema = z.object({ status: z.enum(['active', 'inactive']) });
export const employeeDocSchema = z.object({ kind: z.enum(Object.keys(EMPLOYEE_DOC_KINDS)), name: text(150) });

/* -------------------------------- roles -------------------------------- */

export const companyRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name is required').max(60),
  description: text(300),
  permissions: z.array(z.enum(PERMISSION_LIST)).default([]),
});

/* ------------------- lists the firm keeps (one per kind) ------------------- */

const listName = z.string().trim().min(2, 'Name is required').max(80);
const coordinate = (limit) => blank.or(number(-limit, limit)).nullish().transform((v) => (v === '' || v == null ? null : v));

const shift = z
  .object({
    name: listName,
    start: timeSchema,
    end: timeSchema,
    graceMinutes: whole(0, 240),
    halfDayAfterMinutes: whole(0, 720),
    fullDayHours: number(1, 16),
    halfDayHours: number(0, 12),
    workingDays: z.array(z.number().int().min(0).max(6)).min(1, 'Choose at least one working day').transform((d) => [...new Set(d)].sort()),
    saturdaysOff: z.array(z.number().int().min(1).max(5)).default([]).transform((d) => [...new Set(d)].sort()),
    isDefault: z.boolean().default(false),
  })
  .refine((s) => minutesOf(s.end) > minutesOf(s.start), { message: 'Must be later than the start time', path: ['end'] })
  .refine((s) => s.halfDayHours <= s.fullDayHours, { message: 'Cannot be more than a full day', path: ['halfDayHours'] })
  .refine((s) => s.fullDayHours * 60 <= minutesOf(s.end) - minutesOf(s.start), { message: 'Longer than the shift itself', path: ['fullDayHours'] });

const branch = z
  .object({ name: listName, address: text(300), latitude: coordinate(90), longitude: coordinate(180), radiusM: whole(30, 5000).default(200) })
  .refine((b) => (b.latitude === null) === (b.longitude === null), { message: 'Enter both latitude and longitude, or neither', path: ['longitude'] });

const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{1,10}$/, 'Up to 10 letters or numbers');

const leaveType = z.object({
  name: listName,
  code,
  paid: z.boolean().default(true),
  yearlyQuota: number(0, 365),
  carryForwardMax: number(0, 365).default(0),
  encashable: z.boolean().default(false),
});

const payComponent = z
  .object({
    name: listName,
    code,
    type: z.enum(['earning', 'deduction']),
    calc: z.enum(['fixed', 'percent_of_basic', 'percent_of_gross']),
    value: number(0, 10_000_000),
    /** Deductions only. Percentages count no more pay than the ceiling; nobody above the limit pays at all. 0 = none. */
    wageCeiling: number(0, 10_000_000).default(0),
    grossLimit: number(0, 10_000_000).default(0),
    /** What the employer adds, worked out the same way. */
    employerValue: number(0, 10_000_000).default(0),
    taxable: z.boolean().default(true),
    isActive: z.boolean().default(true),
  })
  .refine((c) => c.calc === 'fixed' || c.value <= 100, { message: 'Cannot be more than 100%', path: ['value'] })
  .refine((c) => c.calc === 'fixed' || c.employerValue <= 100, { message: 'Cannot be more than 100%', path: ['employerValue'] })
  .refine((c) => c.code !== 'BASIC', { message: 'Basic is set under salary rules', path: ['code'] })
  .transform((c) => (c.type === 'earning' ? { ...c, wageCeiling: 0, grossLimit: 0, employerValue: 0 } : c));

export const FIRM_LISTS = Object.freeze({
  department: { label: 'Department', plural: 'Departments', module: 'users', schema: z.object({ name: listName }) },
  designation: { label: 'Designation', plural: 'Designations', module: 'users', schema: z.object({ name: listName }) },
  branch: { label: 'Branch', plural: 'Branches', module: 'users', schema: branch },
  shift: { label: 'Shift', plural: 'Shifts', module: 'settings', schema: shift },
  holiday: { label: 'Holiday', plural: 'Holidays', module: 'settings', schema: z.object({ name: listName, date: daySchema }) },
  leave_type: { label: 'Leave type', plural: 'Leave types', module: 'settings', schema: leaveType },
  pay_component: { label: 'Pay component', plural: 'Pay components', module: 'settings', schema: payComponent },
});

/* ------------------------------ firm settings ------------------------------ */

/** Printed on receipts and used for CGST/SGST or IGST, so it can be filled in before the first payment. */
export const firmProfileSchema = z
  .object({
    name: z.string().trim().min(2, 'Firm name is required').max(150),
    phone,
    line1: text(150),
    line2: text(150),
    city: text(80),
    state: z.enum(INDIAN_STATES, { errorMap: () => ({ message: 'Choose a state' }) }),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit PIN code').or(blank).default(''),
    gstin,
    pan,
  })
  .refine((f) => !f.gstin || !f.pan || f.gstin.slice(2, 12) === f.pan, { message: 'This PAN does not match the GSTIN', path: ['pan'] });

export const FIRM_LOGO = Object.freeze({ types: ['png', 'jpg', 'webp'], maxMb: 1 });

/** Emails a firm can switch off. Each later module adds its own here. */
export const FIRM_NOTIFICATIONS = Object.freeze({
  attendanceRequest: { label: 'Attendance correction requested', to: 'The reporting manager, or the owner if there is none' },
  attendanceDecision: { label: 'Attendance correction approved or rejected', to: 'The employee' },
  leaveRequest: { label: 'Leave requested', to: 'The reporting manager, or the owner if there is none' },
  leaveDecision: { label: 'Leave approved, rejected or cancelled', to: 'The employee, or the manager when the employee cancels' },
  timesheetSubmitted: { label: 'Timesheet sent for approval', to: 'The reporting manager, or the owner if there is none' },
  timesheetDecision: { label: 'Timesheet approved or sent back', to: 'The employee' },
  payslipReady: { label: 'Payslip is ready', to: 'The employee, with the payslip attached' },
  fileShared: { label: 'File or folder shared', to: 'The people it is shared with by name' },
  taskAssigned: { label: 'Task given to someone', to: 'The people it is assigned to' },
  taskComment: { label: 'Comment on a task', to: 'The people on the task and whoever made it' },
  taskDone: { label: 'Task finished', to: 'Whoever made the task' },
  taskDue: { label: 'Tasks due today or overdue', to: 'The people they are assigned to, every morning' },
});

const taskStatus = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,30}$/),
  name: z.string().trim().min(2, 'Name is required').max(30),
  colour: z.enum(TASK_COLOURS),
  done: z.boolean(),
});
const allDifferent = (list, key) => new Set(list.map((s) => s[key].toLowerCase())).size === list.length;

const IP = /^[0-9a-f.:]+(\/\d{1,3})?$/i;

export const FIRM_SETTINGS_SCHEMAS = Object.freeze({
  attendance: z.object({
    allowedIps: z.array(z.string().trim().regex(IP, 'Enter an address like 203.0.113.5 or 203.0.113.0/24')).max(50),
    captureLocation: z.boolean(),
    geofence: z.boolean(),
    autoClockOutAt: timeSchema,
    correctionDays: whole(0, 90),
  }),
  leave: z.object({
    /** January, or April like the financial year. */
    yearStartMonth: z.coerce.number().refine((m) => m === 1 || m === 4, 'Choose January or April'),
    approvalLevels: whole(1, 2),
    backdateDays: whole(0, 90),
  }),
  payroll: z.object({
    /** Basic as a part of the monthly gross. */
    basicPercent: number(1, 100),
    ctcIncludesEmployer: z.boolean(),
    dayBasis: z.enum(Object.keys(DAY_BASES)),
  }),
  tasks: z.object({
    statuses: z
      .array(taskStatus)
      .min(2)
      .max(8, 'Up to 8 columns')
      .refine((l) => l.some((s) => s.done) && l.some((s) => !s.done), 'Keep at least one open and one finished column')
      .refine((l) => allDifferent(l, 'id') && allDifferent(l, 'name'), 'Two columns have the same name'),
  }),
  invoice: z.object({
    prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,4}$/, 'Up to 4 letters or numbers, so the number fits the GST limit of 16')
      // These start the numbers of credit notes, receipts and refunds.
      .refine((p) => !['CN', 'RC', 'RF'].includes(p), 'This one is used for credit notes and receipts'),
    dueDays: whole(0, 365),
    /** Filled in when hours are put on an invoice. */
    hourlyRate: number(0, 1_000_000).default(0),
    /** Email clients about overdue invoices every so many days. 0 = never. */
    reminderDays: whole(0, 90).default(0),
    sacCode: z.string().trim().regex(/^\d{4,8}$/, 'Enter 4 to 8 digits'),
    accountName: text(100),
    accountNumber,
    ifsc,
    bankName: text(100),
    upiId: z.string().trim().regex(/^[\w.-]{2,}@[a-z]{2,}$/i, 'Enter a UPI ID like firm@bank').or(blank).default(''),
    terms: text(1000),
  }),
  notifications: z.object(Object.fromEntries(Object.keys(FIRM_NOTIFICATIONS).map((k) => [k, z.boolean()]))),
});

/* ------------------------------ attendance ------------------------------ */

/** Where the browser says it is. Optional: only some firms ask for it. */
export const clockSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).max(1_000_000).optional(),
});

const laterOut = (v) => !v.clockIn || !v.clockOut || minutesOf(v.clockOut) > minutesOf(v.clockIn);
const laterOutError = { message: 'Must be later than the clock-in time', path: ['clockOut'] };

export const correctionSchema = z
  .object({ date: daySchema, clockIn: timeSchema, clockOut: timeSchema, reason: z.string().trim().min(3, 'Give a reason').max(300) })
  .refine(laterOut, laterOutError);

export const correctionDecisionSchema = z
  .object({ decision: z.enum(['approved', 'rejected']), note: text(300) })
  .refine((d) => d.decision === 'approved' || d.note, { message: 'Say why it is rejected', path: ['note'] });

/** Edit a day in the register: either times, or a status alone. */
export const attendanceDaySchema = z
  .object({ clockIn: timeSchema.or(blank).default(''), clockOut: timeSchema.or(blank).default(''), status: z.enum(MANUAL_STATUSES).or(blank).default(''), note: text(300) })
  .refine((d) => d.status || d.clockIn, { message: 'Enter a clock-in time or choose a status', path: ['clockIn'] })
  .refine((d) => !d.clockOut || d.clockIn, { message: 'Enter the clock-in time too', path: ['clockIn'] })
  .refine(laterOut, laterOutError);
