import { env } from '../config/env.js';
import { Company, financialYear, nextSequence, PlanPayment, Subscription } from '../models/index.js';
import { addCycle, quote } from '../services/billing/pricing.js';

const DAY = 86_400_000;

/** Subscriptions + a realistic payment history for the demo companies. Runs unscoped. */
export async function seedBilling(plans) {
  const companies = await Company.find({}).lean();
  for (const c of companies) {
    if (!c.planId) continue;
    const plan = Object.values(plans).find((p) => String(p._id) === String(c.planId));
    const cycle = c.billingCycle || 'yearly';
    const end = new Date(c.planExpiresAt);
    const start = new Date(end);
    if (cycle === 'yearly') start.setFullYear(start.getFullYear() - 1);
    else start.setMonth(start.getMonth() - 1);

    await Subscription.create({
      companyId: c._id,
      planId: plan._id,
      billingCycle: cycle,
      status: c.subscriptionStatus === 'expired' ? 'expired' : 'active',
      startAt: start,
      endAt: end,
      paidAmount: cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly,
      trialUsed: true,
      source: 'checkout',
    });
    await Company.updateOne({ _id: c._id }, { graceDays: env.BILLING_GRACE_DAYS });

    // Paid history: the payment that started the current period, plus one earlier period.
    const periods = [start, cycle === 'yearly' ? new Date(start.getTime() - 365 * DAY) : new Date(start.getTime() - 30 * DAY)];
    for (const [i, periodStart] of periods.entries()) {
      const q = quote({
        plan, cycle, kind: i === 0 ? 'renewal' : 'new', sub: null,
        coupon: i === 1 ? { code: 'WELCOME20', discountFor: (a) => Math.round(a * 20) / 100 } : null,
        taxRate: env.PLAN_GST_RATE, buyerState: c.address?.state, sellerState: env.PLATFORM_STATE, now: periodStart,
      });
      const fy = financialYear(periodStart);
      await PlanPayment.create({
        companyId: c._id, planId: plan._id, planName: plan.name, billingCycle: cycle, kind: q.kind, currency: plan.currency,
        amount: q.amount, credit: 0, discount: q.discount, couponCode: q.couponCode, taxableAmount: q.taxableAmount, tax: q.tax, total: q.total,
        status: 'paid', provider: 'mock', providerOrderId: `order_seed_${c._id}_${i}`, providerPaymentId: `pay_seed_${c._id}_${i}`,
        paidAt: periodStart, periodStart, periodEnd: addCycle(periodStart, cycle),
        receiptNo: `${env.RECEIPT_PREFIX}/${fy}/${String(await nextSequence(`receipt:${fy}`)).padStart(5, '0')}`,
        billTo: { name: c.name, email: c.email, gstin: c.gstin, state: c.address?.state || '', address: [c.address?.city, c.address?.state].filter(Boolean).join(', ') },
        createdAt: periodStart,
      });
    }
  }

  // One failed attempt, to show failure states.
  const iyer = companies.find((c) => c.email === 'owner@iyerpatel.test');
  if (iyer) {
    await PlanPayment.create({
      companyId: iyer._id, planId: plans.Enterprise._id, planName: 'Enterprise', billingCycle: 'monthly', kind: 'upgrade', currency: 'INR',
      amount: plans.Enterprise.priceMonthly, taxableAmount: plans.Enterprise.priceMonthly, tax: { rate: 18, igst: 1079.82, total: 1079.82 },
      total: plans.Enterprise.priceMonthly + 1079.82, status: 'failed', provider: 'mock', providerOrderId: `order_seed_failed`,
      failureReason: 'Card declined', billTo: { name: iyer.name, email: iyer.email, state: iyer.address?.state || '' },
      createdAt: new Date(Date.now() - 3 * DAY),
    });
  }
}
