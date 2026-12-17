import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/**
 * One current subscription per company (history lives in planPayments + audit log).
 * The company document keeps a snapshot (planId, subscriptionStatus, planExpiresAt) for fast checks.
 */
const subscriptionSchema = new mongoose.Schema(
  {
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', required: true },
    billingCycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
    status: { type: String, enum: ['trial', 'active', 'expired', 'cancelled'], required: true, index: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true, index: true },
    /** Price paid for the current period (for proration credit on upgrade). */
    paidAmount: { type: Number, default: 0 },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    /** Downgrade / cycle change that applies at endAt. */
    scheduledChange: {
      planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
      billingCycle: { type: String, enum: ['monthly', 'yearly', null], default: null },
    },
    trialUsed: { type: Boolean, default: false },
    /** Expiry reminders already sent for the current period (days-before values). */
    remindersSent: { type: [Number], default: [] },
    source: { type: String, enum: ['checkout', 'trial', 'admin'], default: 'checkout' },
  },
  { timestamps: true },
);

subscriptionSchema.plugin(tenantPlugin);
// One subscription per firm: replace the plugin's plain companyId index with a unique one.
subscriptionSchema.path('companyId').index(false);
subscriptionSchema.index({ companyId: 1 }, { unique: true });

export const Subscription = mongoose.model('Subscription', subscriptionSchema);
