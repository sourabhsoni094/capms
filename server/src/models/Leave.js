import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

const ref = (model, required) => ({ type: mongoose.Schema.Types.ObjectId, ref: model, required, default: undefined });

const requestSchema = new mongoose.Schema(
  {
    userId: ref('User', true),
    leaveTypeId: ref('LeaveType', true),
    /** Copied from the type, so later edits to it do not change leave already taken. */
    code: { type: String, required: true },
    paid: { type: Boolean, required: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    halfDay: { type: String, enum: ['', 'first', 'second'], default: '' },
    /** Working days this uses up, fixed when it was asked for. */
    dates: [String],
    days: { type: Number, required: true },
    /** The leave year, by the calendar year it starts in. */
    year: { type: Number, required: true },
    reason: { type: String, required: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending' },
    levels: { type: Number, default: 1 },
    approvals: [{ _id: false, by: ref('User', true), at: Date, note: String }],
    decidedBy: ref('User', false),
    decidedAt: { type: Date, default: null },
    note: { type: String, default: '' },
  },
  { timestamps: true },
);
requestSchema.plugin(tenantPlugin);
requestSchema.index({ companyId: 1, userId: 1, year: 1 });
requestSchema.index({ companyId: 1, status: 1, createdAt: -1 });
requestSchema.index({ companyId: 1, from: 1, to: 1 });

/** One person's entitlement to one leave type for one year. What was used comes from the requests. */
const balanceSchema = new mongoose.Schema(
  {
    userId: ref('User', true),
    leaveTypeId: ref('LeaveType', true),
    year: { type: Number, required: true },
    quota: { type: Number, required: true },
    carryForwardMax: { type: Number, default: 0 },
    adjustment: { type: Number, default: 0 },
    encashed: { type: Number, default: 0 },
  },
  { timestamps: true },
);
balanceSchema.plugin(tenantPlugin);
balanceSchema.index({ companyId: 1, userId: 1, leaveTypeId: 1, year: 1 }, { unique: true });

export const LeaveRequest = mongoose.model('LeaveRequest', requestSchema);
export const LeaveBalance = mongoose.model('LeaveBalance', balanceSchema);
