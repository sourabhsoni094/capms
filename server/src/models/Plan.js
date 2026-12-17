import mongoose from 'mongoose';
import { CURRENCIES, MODULE_LIST, PLAN_STATUS } from '@capms/shared';
import { softDeletePlugin, auditFieldsPlugin } from './plugins/softDelete.js';

/** Subscription plan sold by the platform. Platform-level (no companyId). */
const planSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, default: '', maxlength: 500 },
    priceMonthly: { type: Number, required: true, min: 0 },
    priceYearly: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: CURRENCIES, default: 'INR' },
    trialDays: { type: Number, default: 0, min: 0 },
    maxEmployees: { type: Number, default: 0, min: 0 },
    maxClients: { type: Number, default: 0, min: 0 },
    storageGb: { type: Number, default: 0, min: 0 },
    modules: { type: [{ type: String, enum: MODULE_LIST }], default: [] },
    features: { type: [String], default: [] },
    status: { type: String, enum: PLAN_STATUS, default: 'active', index: true },
    displayOrder: { type: Number, default: 0 },
    isPopular: { type: Boolean, default: false },
  },
  { timestamps: true },
);

planSchema.plugin(softDeletePlugin);
planSchema.plugin(auditFieldsPlugin);
planSchema.index({ name: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });

export const Plan = mongoose.model('Plan', planSchema);
