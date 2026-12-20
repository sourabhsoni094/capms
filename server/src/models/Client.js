import { CLIENT_STATUS, CLIENT_TYPES, FEE_CYCLES } from '@capms/shared';
import mongoose from 'mongoose';
import { auditFieldsPlugin, softDeletePlugin } from './plugins/softDelete.js';
import { tenantPlugin } from './plugins/tenant.js';

const { ObjectId } = mongoose.Schema.Types;
const str = { type: String, default: '' };

const clientSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, enum: Object.keys(CLIENT_TYPES), required: true },
    status: { type: String, enum: Object.keys(CLIENT_STATUS), default: 'active' },
    pan: str, gstin: str, tan: str, cin: str, email: str, phone: str,
    line1: str, line2: str, city: str, state: str, pincode: str,
    partnerId: { type: ObjectId, ref: 'User', default: null },
    managerId: { type: ObjectId, ref: 'User', default: null },
    contacts: [{ _id: false, name: String, designation: str, email: str, phone: str }],
    services: [{ _id: false, name: String, fee: Number, cycle: { type: String, enum: Object.keys(FEE_CYCLES) } }],
    notes: str,
  },
  { timestamps: true },
);

clientSchema.plugin(tenantPlugin);
clientSchema.plugin(softDeletePlugin);
clientSchema.plugin(auditFieldsPlugin);
clientSchema.index({ companyId: 1, code: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });
clientSchema.index({ companyId: 1, status: 1, name: 1 });

export const Client = mongoose.model('Client', clientSchema);
