import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

const userRef = (required) => ({ type: mongoose.Schema.Types.ObjectId, ref: 'User', required, default: undefined });
const place = { ip: String, latitude: Number, longitude: Number, accuracy: Number };

/** One person on one day. Days without a document are worked out from the shift and holidays. */
const attendanceSchema = new mongoose.Schema(
  {
    userId: userRef(true),
    date: { type: String, required: true },
    clockIn: { type: Date, default: null },
    clockOut: { type: Date, default: null },
    status: { type: String, enum: ['present', 'half_day', 'absent', 'leave'], required: true },
    late: { type: Boolean, default: false },
    lateMinutes: { type: Number, default: 0 },
    workedMinutes: { type: Number, default: 0 },
    /** The shift rules on that day, so later changes to a shift do not rewrite history. */
    shift: { type: mongoose.Schema.Types.Mixed },
    source: { type: String, enum: ['web', 'correction', 'manual'], default: 'web' },
    /** Closed by the job because the person never clocked out. */
    autoClosed: { type: Boolean, default: false },
    inPlace: place,
    outPlace: place,
    note: { type: String, default: '' },
    editedBy: userRef(false),
  },
  { timestamps: true },
);
attendanceSchema.plugin(tenantPlugin);
attendanceSchema.index({ companyId: 1, userId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ companyId: 1, date: 1 });
attendanceSchema.index({ open: 1 }, { sparse: true });
/** True only while clocked in, so the auto clock-out job finds open days quickly. */
attendanceSchema.add({ open: { type: Boolean } });

const requestSchema = new mongoose.Schema(
  {
    userId: userRef(true),
    date: { type: String, required: true },
    clockIn: { type: String, required: true },
    clockOut: { type: String, required: true },
    reason: { type: String, required: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    decidedBy: userRef(false),
    decidedAt: { type: Date, default: null },
    note: { type: String, default: '' },
  },
  { timestamps: true },
);
requestSchema.plugin(tenantPlugin);
requestSchema.index({ companyId: 1, userId: 1, date: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
requestSchema.index({ companyId: 1, status: 1, createdAt: -1 });

export const Attendance = mongoose.model('Attendance', attendanceSchema);
export const AttendanceRequest = mongoose.model('AttendanceRequest', requestSchema);
