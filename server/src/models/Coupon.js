import mongoose from 'mongoose';
import { COUPON_TYPES, PLAN_STATUS } from '@capms/shared';
import { softDeletePlugin, auditFieldsPlugin } from './plugins/softDelete.js';

const couponSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, uppercase: true, trim: true },
    description: { type: String, default: '' },
    type: { type: String, enum: COUPON_TYPES, required: true },
    value: { type: Number, required: true, min: 0 },
    maxRedemptions: { type: Number, default: null },
    redemptions: { type: Number, default: 0 },
    validFrom: { type: Date, default: null },
    validTo: { type: Date, default: null },
    /** Empty = valid for every plan. */
    planIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Plan' }],
    billingCycles: { type: [String], default: ['monthly', 'yearly'] },
    status: { type: String, enum: PLAN_STATUS, default: 'active' },
  },
  { timestamps: true },
);

couponSchema.plugin(softDeletePlugin);
couponSchema.plugin(auditFieldsPlugin);
couponSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });

/** Why a coupon can't be used right now, or null if it can. */
couponSchema.methods.invalidReason = function invalidReason({ planId, cycle, now = new Date() } = {}) {
  if (this.status !== 'active') return 'This coupon is inactive';
  if (this.validFrom && now < this.validFrom) return 'This coupon is not active yet';
  if (this.validTo && now > this.validTo) return 'This coupon has expired';
  if (this.maxRedemptions != null && this.redemptions >= this.maxRedemptions) return 'This coupon has been fully redeemed';
  if (planId && this.planIds.length && !this.planIds.some((p) => String(p) === String(planId))) return 'This coupon does not apply to this plan';
  if (cycle && !this.billingCycles.includes(cycle)) return `This coupon does not apply to ${cycle} billing`;
  return null;
};

/** Discount amount for a price (never more than the price). */
couponSchema.methods.discountFor = function discountFor(amount) {
  const d = this.type === 'percent' ? (amount * this.value) / 100 : this.value;
  return Math.min(amount, Math.round(d * 100) / 100);
};

export const Coupon = mongoose.model('Coupon', couponSchema);
