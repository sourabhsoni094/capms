import { ADJUSTMENTS } from '@capms/shared';
import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

const { ObjectId } = mongoose.Schema.Types;
const str = { type: String, default: '' };
const amount = { type: Number, default: 0 };
const ref = (model) => ({ type: ObjectId, ref: model, default: null });

/** One month's payroll for the firm. */
const payRunSchema = new mongoose.Schema(
  { month: { type: String, required: true }, status: { type: String, enum: ['draft', 'final'], default: 'draft' }, createdBy: ref('User'), finalisedBy: ref('User'), finalisedAt: { type: Date, default: null }, emailedAt: { type: Date, default: null } },
  { timestamps: true },
);
payRunSchema.plugin(tenantPlugin);
payRunSchema.index({ companyId: 1, month: 1 }, { unique: true });

const row = { _id: false, code: String, name: String, amount: Number };
const payslipSchema = new mongoose.Schema(
  {
    runId: { type: ObjectId, ref: 'PayRun', required: true },
    userId: { type: ObjectId, ref: 'User', required: true },
    month: { type: String, required: true },
    /** Copied from the run, so a person's own payslips can be found in one step. */
    final: { type: Boolean, default: false },
    /** As they were when the month was worked out. */
    employee: { name: str, code: str, department: str, designation: str, pan: str, joiningDate: str },
    /** The account number stays encrypted (utils/secretBox.js). */
    bank: { accountName: str, accountNumber: str, ifsc: str, bankName: str },
    days: { inMonth: Number, base: Number, paid: Number, notEmployed: amount, lop: amount, autoLop: amount },
    lopDays: { type: Number, default: null },
    onHold: { type: Boolean, default: false },
    adjustments: [{ _id: false, kind: { type: String, enum: Object.keys(ADJUSTMENTS) }, label: String, amount: Number, days: amount }],
    /** What the sums were made from, so a change to one slip uses the same salary as the rest. */
    basis: { type: Object, default: null },
    gross: amount,
    earnings: [{ ...row, full: Number }],
    deductions: [row],
    employer: [row],
    earned: amount,
    extra: amount,
    deducted: amount,
    employerTotal: amount,
    net: amount,
    overspent: { type: Boolean, default: false },
  },
  { timestamps: true, minimize: false },
);
payslipSchema.plugin(tenantPlugin);
payslipSchema.index({ runId: 1, userId: 1 }, { unique: true });
payslipSchema.index({ companyId: 1, userId: 1, month: -1 });

export const PayRun = mongoose.model('PayRun', payRunSchema);
export const Payslip = mongoose.model('Payslip', payslipSchema);
