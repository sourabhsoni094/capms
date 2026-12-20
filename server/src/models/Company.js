import mongoose from 'mongoose';
import { ACCESS_LEVEL, COMPANY_STATUS } from '@capms/shared';
import { softDeletePlugin, auditFieldsPlugin } from './plugins/softDelete.js';

const SUBSCRIPTION_STATUS = ['none', 'trial', 'active', 'expired', 'cancelled'];

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 150 },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true, default: '' },
    address: {
      line1: String,
      line2: String,
      city: String,
      state: String,
      pincode: String,
      country: { type: String, default: 'India' },
    },
    gstin: { type: String, trim: true, uppercase: true, default: '' },
    pan: { type: String, trim: true, uppercase: true, default: '' },
    /** Public path of the logo under the API base; `logoKey` is where the file is stored. */
    logoUrl: { type: String, default: '' },
    logoKey: { type: String, default: '', select: false },
    status: {
      type: String,
      enum: Object.values(COMPANY_STATUS),
      default: COMPANY_STATUS.PENDING_VERIFICATION,
      index: true,
    },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

    // Subscription snapshot. Phase 2 keeps these in sync from the subscriptions collection.
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
    subscriptionStatus: { type: String, enum: SUBSCRIPTION_STATUS, default: 'none', index: true },
    planExpiresAt: { type: Date, default: null },
    graceDays: { type: Number, default: 0 },
    /** Effective module keys (plan modules + admin overrides). Recomputed in Phase 2. */
    modules: { type: [String], default: [] },
    billingCycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
    /** Admin per-company overrides on top of the plan. */
    overrides: {
      extraModules: { type: [String], default: [] },
      extraEmployees: { type: Number, default: 0 },
      extraClients: { type: Number, default: 0 },
      extraStorageGb: { type: Number, default: 0 },
      note: { type: String, default: '' },
    },
    limits: {
      maxEmployees: { type: Number, default: 0 },
      maxClients: { type: Number, default: 0 },
      storageGb: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

companySchema.plugin(softDeletePlugin);
companySchema.plugin(auditFieldsPlugin);

/**
 * FULL when the subscription is active/trial and not past expiry + grace,
 * otherwise BILLING_ONLY (user may only reach Plan/Billing to renew).
 */
export function accessLevelOf(company, now = new Date()) {
  if (!['active', 'trial'].includes(company.subscriptionStatus) || !company.planExpiresAt) {
    return ACCESS_LEVEL.BILLING_ONLY;
  }
  const cutoff = new Date(new Date(company.planExpiresAt).getTime() + (company.graceDays || 0) * 86_400_000);
  return cutoff > now ? ACCESS_LEVEL.FULL : ACCESS_LEVEL.BILLING_ONLY;
}

companySchema.methods.accessLevel = function accessLevel(now) {
  return accessLevelOf(this, now);
};

export const Company = mongoose.model('Company', companySchema);
