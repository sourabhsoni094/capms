import mongoose from 'mongoose';
import { tenantPlugin } from './plugins/tenant.js';

/** A plan purchase attempt and its outcome. Amounts are in major units (e.g. rupees). */
const planPaymentSchema = new mongoose.Schema(
  {
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', required: true },
    planName: String,
    billingCycle: { type: String, enum: ['monthly', 'yearly'], required: true },
    kind: { type: String, enum: ['new', 'renewal', 'upgrade'], required: true },
    currency: { type: String, default: 'INR' },
    amount: { type: Number, required: true }, // plan price for the cycle
    credit: { type: Number, default: 0 }, // proration credit for unused time
    discount: { type: Number, default: 0 },
    couponCode: { type: String, default: null },
    taxableAmount: { type: Number, required: true },
    tax: {
      rate: Number,
      cgst: { type: Number, default: 0 },
      sgst: { type: Number, default: 0 },
      igst: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },
    total: { type: Number, required: true },
    status: { type: String, enum: ['created', 'paid', 'failed', 'refunded', 'partially_refunded'], default: 'created', index: true },
    provider: { type: String, enum: ['mock', 'razorpay', 'none'], required: true },
    providerOrderId: { type: String, index: true },
    providerPaymentId: { type: String, default: null },
    paidAt: { type: Date, default: null },
    periodStart: Date,
    periodEnd: Date,
    receiptNo: { type: String, default: null },
    refunds: [
      {
        amount: Number,
        reason: String,
        providerRefundId: String,
        at: { type: Date, default: Date.now },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    refundedAmount: { type: Number, default: 0 },
    failureReason: { type: String, default: null },
    /** Billing snapshot printed on the receipt. */
    billTo: { name: String, email: String, gstin: String, state: String, address: String },
    /** Seller snapshot, so later changes in System Settings never alter an issued receipt. */
    billFrom: { name: String, email: String, legalName: String, address: String, state: String, gstin: String, pan: String },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

planPaymentSchema.plugin(tenantPlugin);
planPaymentSchema.index({ companyId: 1, createdAt: -1 });
planPaymentSchema.index({ status: 1, paidAt: -1 });
planPaymentSchema.index({ receiptNo: 1 }, { unique: true, partialFilterExpression: { receiptNo: { $type: 'string' } } });

export const PlanPayment = mongoose.model('PlanPayment', planPaymentSchema);
