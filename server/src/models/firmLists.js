import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';
import { auditFieldsPlugin } from './plugins/softDelete.js';

/** Small lists every firm keeps for itself. Names are unique per firm, ignoring case. */
function listModel(modelName, fields, uniqueOn = ['name']) {
  const schema = new mongoose.Schema({ name: { type: String, required: true, trim: true }, ...fields }, { timestamps: true });
  schema.plugin(tenantPlugin);
  schema.plugin(auditFieldsPlugin);
  for (const field of uniqueOn) schema.index({ companyId: 1, [field]: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
  return mongoose.model(modelName, schema);
}

export const Department = listModel('Department', {});
export const Designation = listModel('Designation', {});
export const Branch = listModel('Branch', {
  address: { type: String, default: '' },
  /** Office position for the attendance geofence. */
  latitude: { type: Number, default: null },
  longitude: { type: Number, default: null },
  radiusM: { type: Number, default: 200 },
});
export const Shift = listModel('Shift', {
  start: String,
  end: String,
  graceMinutes: Number,
  halfDayAfterMinutes: Number,
  fullDayHours: Number,
  halfDayHours: Number,
  workingDays: [Number],
  saturdaysOff: [Number],
  isDefault: { type: Boolean, default: false },
});
export const Holiday = listModel('Holiday', { date: { type: String, required: true } }, ['date']);
export const LeaveType = listModel('LeaveType', { code: String, paid: Boolean, yearlyQuota: Number, carryForwardMax: Number, encashable: Boolean }, ['name', 'code']);
export const PayComponent = listModel('PayComponent', { code: String, type: { type: String }, calc: String, value: Number, wageCeiling: { type: Number, default: 0 }, grossLimit: { type: Number, default: 0 }, employerValue: { type: Number, default: 0 }, taxable: Boolean, isActive: Boolean }, ['name', 'code']);
