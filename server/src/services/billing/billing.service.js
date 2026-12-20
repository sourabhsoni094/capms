import { logger } from '../../config/logger.js';
import { requestContext } from '../../config/context.js';
import { Company, Coupon, financialYear, nextSequence, Plan, PlanPayment, Subscription } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { audit } from '../audit.service.js';
import { emails } from '../email.service.js';
import { syncCompany } from '../entitlement.service.js';
import { firmDetails } from '../firm.service.js';
import { usageOf } from '../limits.service.js';
import { ensureSettings, platformInfo, settings } from '../settings.service.js';
import { addCycle, classifyChange, quote as priceQuote, round2 } from './pricing.js';
import { gatewayConfig, getProvider } from './providers/index.js';

const DAY = 86_400_000;

/* ------------------------------------------------------------------ */
/* Company snapshot                                                    */
/* ------------------------------------------------------------------ */

/** Copy subscription state onto the company document and recompute modules/limits. */
export async function applyToCompany(companyId, sub, plan) {
  const company = await Company.findById(companyId);
  if (!company) return null;
  const p = plan || (sub ? await Plan.findById(sub.planId).lean() : null);
  company.planId = sub ? sub.planId : null;
  company.subscriptionStatus = sub ? sub.status : 'none';
  company.planExpiresAt = sub ? sub.endAt : null;
  company.billingCycle = sub ? sub.billingCycle : company.billingCycle;
  company.graceDays = settings().payments.graceDays;
  await syncCompany(company, p);
  await company.save();
  return company;
}

/** A plan must fit the firm's current size (users and storage; clients once that module exists). */
async function assertFits(companyId, plan) {
  const { users, storageBytes, storageGb } = await usageOf(companyId);
  if (plan.storageGb && storageBytes > plan.storageGb * 1024 ** 3) {
    throw ApiError.badRequest(`${plan.name} includes ${plan.storageGb} GB of storage but your firm uses ${storageGb} GB. Delete files or choose a bigger plan.`, { code: 'PLAN_TOO_SMALL' });
  }
  if (plan.maxEmployees && users > plan.maxEmployees) {
    throw ApiError.badRequest(
      `${plan.name} allows ${plan.maxEmployees} users but your firm has ${users}. Deactivate users or choose a bigger plan.`,
      { code: 'PLAN_TOO_SMALL' },
    );
  }
}

/* ------------------------------------------------------------------ */
/* Company-facing state & quotes                                       */
/* ------------------------------------------------------------------ */

export async function getState(req) {
  const sub = await Subscription.findOne({}).lean(); // tenant-scoped
  // Re-read: a payment/trial in this request has changed the company since auth loaded it.
  const company = (await Company.findById(req.company._id)) || req.company;
  const [plan, scheduledPlan, everPaid] = await Promise.all([
    sub ? Plan.findById(sub.planId).setOptions({ withDeleted: true }).lean() : null,
    sub?.scheduledChange?.planId ? Plan.findById(sub.scheduledChange.planId).lean() : null,
    PlanPayment.exists({ status: { $in: ['paid', 'refunded', 'partially_refunded'] } }),
  ]);
  return {
    subscription: sub
      ? {
          id: String(sub._id),
          status: sub.status,
          billingCycle: sub.billingCycle,
          startAt: sub.startAt,
          endAt: sub.endAt,
          graceEndsAt: new Date(new Date(sub.endAt).getTime() + settings().payments.graceDays * DAY),
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          scheduledChange: scheduledPlan ? { planId: String(scheduledPlan._id), planName: scheduledPlan.name, billingCycle: sub.scheduledChange.billingCycle } : null,
          source: sub.source,
        }
      : null,
    plan: plan ? { id: String(plan._id), name: plan.name, priceMonthly: plan.priceMonthly, priceYearly: plan.priceYearly, currency: plan.currency, modules: plan.modules } : null,
    canStartTrial: !sub?.trialUsed && !everPaid,
    accessLevel: company.accessLevel(),
    usage: { ...(await usageOf(company._id)), limits: company.limits },
    billTo: firmDetails(company),
    gateway: gatewayConfig(),
    taxRate: settings().payments.gstRate,
    graceDays: settings().payments.graceDays,
  };
}

async function loadCoupon(code, planId, cycle) {
  if (!code) return null;
  const coupon = await Coupon.findOne({ code: String(code).trim().toUpperCase() });
  if (!coupon) throw ApiError.badRequest('Invalid coupon code', { code: 'COUPON_INVALID' });
  const reason = coupon.invalidReason({ planId, cycle });
  if (reason) throw ApiError.badRequest(reason, { code: 'COUPON_INVALID' });
  return coupon;
}

/** Price a purchase/change for the current company. */
export async function buildQuote(req, { planId, billingCycle, couponCode }) {
  const target = await Plan.findOne({ _id: planId, status: 'active' }).lean();
  if (!target) throw ApiError.badRequest('This plan is not available', { code: 'PLAN_NOT_FOUND' });

  const sub = await Subscription.findOne({}).lean();
  const currentPlan = sub ? await Plan.findById(sub.planId).setOptions({ withDeleted: true }).lean() : null;
  const kind = classifyChange(sub, currentPlan, target, billingCycle);
  await assertFits(req.company._id, target);

  if (kind === 'downgrade') {
    return { kind, effectiveAt: sub.endAt, plan: { id: String(target._id), name: target.name }, billingCycle, total: 0, currency: target.currency };
  }
  const coupon = await loadCoupon(couponCode, target._id, billingCycle);
  const q = priceQuote({
    plan: target,
    cycle: billingCycle,
    kind,
    sub,
    coupon,
    taxRate: settings().payments.gstRate,
    buyerState: req.company.address?.state,
    sellerState: settings().company.state,
  });
  return { ...q, plan: { id: String(target._id), name: target.name }, billingCycle };
}

/* ------------------------------------------------------------------ */
/* Checkout -> payment -> activation                                   */
/* ------------------------------------------------------------------ */

export async function checkout(req, body) {
  const q = await buildQuote(req, body);
  if (q.kind === 'downgrade') {
    throw ApiError.badRequest('Downgrades take effect at the end of your current period. Schedule the change instead.', { code: 'USE_SCHEDULE_CHANGE' });
  }
  const company = req.company;
  const provider = q.total > 0 ? getProvider() : null;
  const payment = await PlanPayment.create({
    planId: q.plan.id,
    planName: q.plan.name,
    billingCycle: q.billingCycle,
    kind: q.kind,
    currency: q.currency,
    amount: q.amount,
    credit: q.credit,
    discount: q.discount,
    couponCode: q.couponCode,
    taxableAmount: q.taxableAmount,
    tax: q.tax,
    total: q.total,
    provider: provider ? provider.name : 'none',
    periodStart: q.periodStart,
    periodEnd: q.periodEnd,
    billTo: {
      name: company.name,
      email: company.email,
      gstin: company.gstin,
      state: company.address?.state || '',
      address: [company.address?.line1, company.address?.city, company.address?.state].filter(Boolean).join(', '),
    },
    createdBy: req.user._id,
  });

  // Fully discounted: nothing to collect.
  if (!provider) {
    await markPaid(payment._id, { providerPaymentId: null, actor: req.user });
    return { status: 'paid', paymentId: String(payment._id), state: await getState(req) };
  }

  const order = await provider.createOrder({
    amount: q.total,
    currency: q.currency,
    receipt: String(payment._id),
    notes: { companyId: String(company._id), paymentId: String(payment._id) },
  });
  payment.providerOrderId = order.orderId;
  await payment.save();
  await audit(req, 'billing.checkout_started', { entity: 'PlanPayment', entityId: payment._id, meta: { plan: q.plan.name, kind: q.kind, total: q.total } });

  return {
    status: 'created',
    paymentId: String(payment._id),
    orderId: order.orderId,
    amount: q.total,
    currency: q.currency,
    gateway: provider.publicConfig(),
    prefill: { name: req.user.name, email: req.user.email, contact: req.user.phone || company.phone || '' },
    description: `${q.plan.name} plan (${q.billingCycle})`,
  };
}

/** Client returns from the gateway with a signed payment. */
export async function verify(req, { paymentId, orderId, providerPaymentId, signature }) {
  const payment = await PlanPayment.findOne({ _id: paymentId, providerOrderId: orderId });
  if (!payment) throw ApiError.notFound('Payment not found');
  const provider = getProvider(payment.provider);
  if (!provider.verifyPaymentSignature({ orderId, paymentId: providerPaymentId, signature })) {
    await PlanPayment.updateOne({ _id: payment._id, status: 'created' }, { status: 'failed', failureReason: 'Signature mismatch' });
    await audit(req, 'billing.payment_signature_invalid', { entity: 'PlanPayment', entityId: payment._id });
    throw ApiError.badRequest('Payment could not be verified', { code: 'PAYMENT_SIGNATURE_INVALID' });
  }
  await markPaid(payment._id, { providerPaymentId, actor: req.user });
  return getState(req);
}

/**
 * Idempotent: the first caller (verify or webhook) flips created -> paid and activates;
 * later callers see the payment already paid and do nothing.
 */
export async function markPaid(paymentId, { providerPaymentId, actor } = {}) {
  return requestContext.runUnscoped(async () => {
    const now = new Date();
    const payment = await PlanPayment.findOneAndUpdate(
      { _id: paymentId, status: { $in: ['created', 'failed'] } },
      { $set: { status: 'paid', providerPaymentId, paidAt: now, failureReason: null } },
      { returnDocument: 'after' },
    );
    if (!payment) return { alreadyProcessed: true };

    const plan = await Plan.findById(payment.planId).setOptions({ withDeleted: true }).lean();
    const existing = await Subscription.findOne({ companyId: payment.companyId });

    // Period: renewal of a still-running sub extends from its end; otherwise starts now.
    const start = payment.kind === 'renewal' && existing && existing.endAt > now ? existing.endAt : now;
    const end = addCycle(start, payment.billingCycle);
    payment.billFrom = platformInfo();
    payment.periodStart = start;
    payment.periodEnd = end;
    payment.receiptNo = `${settings().company.receiptPrefix}/${financialYear(now)}/${String(await nextSequence(`receipt:${financialYear(now)}`)).padStart(5, '0')}`;
    await payment.save();

    if (payment.couponCode) {
      const redeemed = await Coupon.updateOne(
        { code: payment.couponCode, $or: [{ maxRedemptions: null }, { $expr: { $lt: ['$redemptions', '$maxRedemptions'] } }] },
        { $inc: { redemptions: 1 } },
      );
      if (!redeemed.modifiedCount) logger.warn({ code: payment.couponCode, paymentId }, 'Coupon over-redeemed (paid anyway)');
    }

    const sub = await Subscription.findOneAndUpdate(
      { companyId: payment.companyId },
      {
        $set: {
          planId: payment.planId,
          billingCycle: payment.billingCycle,
          status: 'active',
          startAt: payment.kind === 'renewal' && existing?.status === 'active' ? existing.startAt : start,
          endAt: end,
          paidAmount: round2(payment.taxableAmount + payment.credit),
          cancelAtPeriodEnd: false,
          scheduledChange: { planId: null, billingCycle: null },
          remindersSent: [],
          source: 'checkout',
        },
        $setOnInsert: { trialUsed: false },
      },
      { returnDocument: 'after', upsert: true },
    );
    const company = await applyToCompany(payment.companyId, sub, plan);

    await audit(null, 'billing.payment_paid', {
      actor: actor || { _id: null, role: 'system' },
      companyId: payment.companyId,
      entity: 'PlanPayment',
      entityId: payment._id,
      meta: { plan: payment.planName, kind: payment.kind, total: payment.total, receiptNo: payment.receiptNo },
    });
    if (company) {
      emails
        .paymentReceived({ to: company.email, companyName: company.name, plan: payment.planName, total: payment.total, currency: payment.currency, receiptNo: payment.receiptNo, endAt: end })
        .catch((err) => logger.error({ err }, 'payment email failed'));
    }
    return { payment, subscription: sub };
  });
}

/** Gateway webhook (raw body). Only "payment captured / order paid" matters for activation. */
export async function handleWebhook(providerName, rawBody, signature) {
  const provider = getProvider(providerName);
  if (!provider.verifyWebhook(rawBody, signature)) throw ApiError.badRequest('Invalid webhook signature', { code: 'WEBHOOK_SIGNATURE_INVALID' });
  const event = JSON.parse(rawBody);
  const entity = event?.payload?.payment?.entity;
  if (!['payment.captured', 'order.paid'].includes(event?.event) || !entity?.order_id) return { ignored: true };

  return requestContext.runUnscoped(async () => {
    const payment = await PlanPayment.findOne({ providerOrderId: entity.order_id });
    if (!payment) return { ignored: true };
    const result = await markPaid(payment._id, { providerPaymentId: entity.id });
    return { processed: !result.alreadyProcessed };
  });
}

/* ------------------------------------------------------------------ */
/* Trials, scheduled changes, cancellation                             */
/* ------------------------------------------------------------------ */

export async function startTrial(req, { planId }) {
  const plan = await Plan.findOne({ _id: planId, status: 'active' }).lean();
  if (!plan) throw ApiError.badRequest('This plan is not available', { code: 'PLAN_NOT_FOUND' });
  if (!plan.trialDays) throw ApiError.badRequest(`${plan.name} has no free trial`, { code: 'NO_TRIAL' });
  const existing = await Subscription.findOne({});
  const everPaid = await PlanPayment.exists({ status: { $in: ['paid', 'refunded', 'partially_refunded'] } });
  if (existing?.trialUsed || everPaid) throw ApiError.badRequest('Your firm has already used its free trial', { code: 'TRIAL_USED' });
  await assertFits(req.company._id, plan);

  const now = new Date();
  const sub = await Subscription.findOneAndUpdate(
    { companyId: req.company._id },
    {
      $set: {
        planId: plan._id, billingCycle: 'monthly', status: 'trial', startAt: now, endAt: new Date(now.getTime() + plan.trialDays * DAY),
        paidAmount: 0, trialUsed: true, cancelAtPeriodEnd: false, remindersSent: [], source: 'trial', scheduledChange: { planId: null, billingCycle: null },
      },
    },
    { returnDocument: 'after', upsert: true },
  );
  await applyToCompany(req.company._id, sub, plan);
  await audit(req, 'billing.trial_started', { entity: 'Subscription', entityId: sub._id, meta: { plan: plan.name, days: plan.trialDays } });
  return getState(req);
}

export async function scheduleChange(req, { planId, billingCycle }) {
  const q = await buildQuote(req, { planId, billingCycle });
  if (q.kind !== 'downgrade') {
    throw ApiError.badRequest('This change needs payment now. Use checkout instead.', { code: 'USE_CHECKOUT' });
  }
  const sub = await Subscription.findOne({});
  sub.scheduledChange = { planId, billingCycle };
  await sub.save();
  await audit(req, 'billing.change_scheduled', { entity: 'Subscription', entityId: sub._id, meta: { plan: q.plan.name, billingCycle, effectiveAt: sub.endAt } });
  return getState(req);
}

export async function clearScheduledChange(req) {
  const sub = await Subscription.findOne({});
  if (!sub) throw ApiError.notFound('No subscription');
  sub.scheduledChange = { planId: null, billingCycle: null };
  await sub.save();
  await audit(req, 'billing.change_cancelled', { entity: 'Subscription', entityId: sub._id });
  return getState(req);
}

export async function setCancelAtPeriodEnd(req, cancel) {
  const sub = await Subscription.findOne({ status: { $in: ['active', 'trial'] } });
  if (!sub) throw ApiError.badRequest('There is no running subscription', { code: 'NO_SUBSCRIPTION' });
  sub.cancelAtPeriodEnd = cancel;
  await sub.save();
  await audit(req, cancel ? 'billing.cancel_requested' : 'billing.cancel_reverted', { entity: 'Subscription', entityId: sub._id, meta: { endAt: sub.endAt } });
  return getState(req);
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

/** Admin manual plan assignment (A2) keeps the subscription in sync. */
export async function adminSetSubscription(companyId, { planId, billingCycle, subscriptionStatus, planExpiresAt }) {
  return requestContext.runUnscoped(async () => {
    if (!planId || subscriptionStatus === 'none') {
      await Subscription.deleteOne({ companyId });
      return null;
    }
    return Subscription.findOneAndUpdate(
      { companyId },
      {
        $set: {
          planId, billingCycle, status: subscriptionStatus, endAt: planExpiresAt || new Date(), source: 'admin',
          remindersSent: [], cancelAtPeriodEnd: false, scheduledChange: { planId: null, billingCycle: null },
        },
        $setOnInsert: { startAt: new Date(), paidAmount: 0, trialUsed: subscriptionStatus === 'trial' },
      },
      { returnDocument: 'after', upsert: true },
    );
  });
}

export async function refund(req, id, { amount, reason, endSubscription }) {
  const payment = await PlanPayment.findById(id);
  if (!payment) throw ApiError.notFound('Payment not found');
  if (!['paid', 'partially_refunded'].includes(payment.status)) throw ApiError.badRequest('Only paid payments can be refunded', { code: 'NOT_REFUNDABLE' });
  const refundable = round2(payment.total - payment.refundedAmount);
  const value = round2(amount ?? refundable);
  if (value <= 0 || value > refundable) throw ApiError.badRequest(`You can refund up to ${refundable}`, { code: 'REFUND_TOO_LARGE' });

  let providerRefundId = null;
  if (payment.provider !== 'none' && payment.providerPaymentId) {
    const r = await getProvider(payment.provider).refund({ paymentId: payment.providerPaymentId, amount: value, notes: { reason } });
    providerRefundId = r.refundId;
  }
  payment.refunds.push({ amount: value, reason, providerRefundId, by: req.user._id });
  payment.refundedAmount = round2(payment.refundedAmount + value);
  payment.status = payment.refundedAmount >= payment.total ? 'refunded' : 'partially_refunded';
  await payment.save();

  if (endSubscription) {
    const sub = await Subscription.findOneAndUpdate({ companyId: payment.companyId }, { status: 'expired', endAt: new Date() }, { returnDocument: 'after' });
    if (sub) await applyToCompany(payment.companyId, sub);
  }
  await audit(req, 'billing.refunded', { companyId: payment.companyId, entity: 'PlanPayment', entityId: payment._id, meta: { amount: value, reason, endSubscription: Boolean(endSubscription) } });
  return payment;
}

/* ------------------------------------------------------------------ */
/* Scheduled job                                                       */
/* ------------------------------------------------------------------ */

const REMINDER_DAYS = [7, 3, 1];

/**
 * Daily: apply scheduled downgrades at period end, expire/cancel after the grace period,
 * and send 7/3/1-day expiry reminders (each at most once per period).
 */
export async function runBillingJobs(now = new Date()) {
  await ensureSettings();
  return requestContext.runUnscoped(async () => {
    const stats = { switched: 0, expired: 0, cancelled: 0, reminded: 0 };
    const graceMs = settings().payments.graceDays * DAY;

    // 1. Scheduled downgrades at period end (renewal then quotes the new plan).
    const due = await Subscription.find({ endAt: { $lte: now }, 'scheduledChange.planId': { $ne: null }, status: { $in: ['active', 'trial'] } });
    for (const sub of due) {
      sub.planId = sub.scheduledChange.planId;
      sub.billingCycle = sub.scheduledChange.billingCycle || sub.billingCycle;
      sub.scheduledChange = { planId: null, billingCycle: null };
      sub.paidAmount = 0;
      await sub.save();
      await applyToCompany(sub.companyId, sub);
      await audit(null, 'billing.change_applied', { actor: { _id: null, role: 'system' }, companyId: sub.companyId, entity: 'Subscription', entityId: sub._id });
      stats.switched += 1;
    }

    // 2. Past end + grace -> expired / cancelled.
    const lapsed = await Subscription.find({ status: { $in: ['active', 'trial'] }, endAt: { $lte: new Date(now.getTime() - graceMs) } });
    for (const sub of lapsed) {
      sub.status = sub.cancelAtPeriodEnd ? 'cancelled' : 'expired';
      await sub.save();
      await applyToCompany(sub.companyId, sub);
      await audit(null, `billing.subscription_${sub.status}`, { actor: { _id: null, role: 'system' }, companyId: sub.companyId, entity: 'Subscription', entityId: sub._id });
      stats[sub.status] += 1;
    }

    // 3. Reminders.
    const soon = await Subscription.find({ status: { $in: ['active', 'trial'] }, cancelAtPeriodEnd: false, endAt: { $gt: now, $lte: new Date(now.getTime() + 7 * DAY) } });
    for (const sub of soon) {
      const daysLeft = Math.ceil((sub.endAt - now) / DAY);
      const thresholds = REMINDER_DAYS.filter((d) => daysLeft <= d && !sub.remindersSent.includes(d));
      if (!thresholds.length) continue;
      const company = await Company.findById(sub.companyId).lean();
      const plan = await Plan.findById(sub.planId).setOptions({ withDeleted: true }).lean();
      if (company) {
        await emails
          .planExpiring({ to: company.email, companyName: company.name, plan: plan?.name, daysLeft, endAt: sub.endAt, trial: sub.status === 'trial' })
          .catch((err) => logger.error({ err }, 'reminder email failed'));
      }
      sub.remindersSent = [...sub.remindersSent, ...thresholds];
      await sub.save();
      stats.reminded += 1;
    }
    return stats;
  });
}
