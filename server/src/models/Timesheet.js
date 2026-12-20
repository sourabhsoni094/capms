import { TIMESHEET_STATUS } from '@capms/shared';
import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

const { ObjectId } = mongoose.Schema.Types;

const timeEntrySchema = new mongoose.Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true },
    date: { type: String, required: true },
    clientId: { type: ObjectId, ref: 'Client', default: null },
    taskId: { type: ObjectId, ref: 'Task', default: null },
    minutes: { type: Number, required: true },
    billable: { type: Boolean, default: false },
    notes: { type: String, default: '' },
    /** Set with the week's approval, so invoices and reports need not look at the week. */
    approved: { type: Boolean, default: false },
    /** The invoice these hours were billed on. */
    invoiceId: { type: ObjectId, ref: 'Invoice', default: null },
  },
  { timestamps: true },
);
timeEntrySchema.plugin(tenantPlugin);
timeEntrySchema.index({ companyId: 1, userId: 1, date: 1 });
timeEntrySchema.index({ companyId: 1, clientId: 1, approved: 1, billable: 1, invoiceId: 1 });
timeEntrySchema.index({ companyId: 1, date: 1 });

/** One person's week, from Monday. Missing until it is sent: that is a draft. */
const timesheetSchema = new mongoose.Schema(
  {
    userId: { type: ObjectId, ref: 'User', required: true },
    weekStart: { type: String, required: true },
    status: { type: String, enum: Object.keys(TIMESHEET_STATUS), default: 'draft' },
    submittedAt: { type: Date, default: null },
    decidedBy: { type: ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    note: { type: String, default: '' },
  },
  { timestamps: true },
);
timesheetSchema.plugin(tenantPlugin);
timesheetSchema.index({ userId: 1, weekStart: 1 }, { unique: true });
timesheetSchema.index({ companyId: 1, status: 1, submittedAt: 1 });

export const TimeEntry = mongoose.model('TimeEntry', timeEntrySchema);
export const Timesheet = mongoose.model('Timesheet', timesheetSchema);
