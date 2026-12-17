/**
 * Pure pricing helpers (unit-tested). Money is rounded to 2 decimals at each step.
 * Prices are GST-exclusive; GST is added on top.
 */
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export const planPrice = (plan, cycle) => (cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly);

/** Period end for a cycle starting at `from` (calendar month/year, clamped to month end). */
export function addCycle(from, cycle) {
  const d = new Date(from);
  const day = d.getDate();
  if (cycle === 'yearly') d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  if (d.getDate() !== day) d.setDate(0); // e.g. Jan 31 + 1 month -> Feb 28/29
  return d;
}

/** Price per day, to compare plans/cycles fairly (yearly vs monthly). */
export const dailyRate = (plan, cycle) => planPrice(plan, cycle) / (cycle === 'yearly' ? 365 : 30);

/** Unused value of the current paid period at `now`. */
export function prorationCredit(sub, now = new Date()) {
  if (!sub || sub.status !== 'active' || !sub.paidAmount) return 0;
  const total = new Date(sub.endAt) - new Date(sub.startAt);
  const left = new Date(sub.endAt) - now;
  if (total <= 0 || left <= 0) return 0;
  return round2((sub.paidAmount * left) / total);
}

/**
 * What kind of change is this?
 * - new: no live subscription (none, trial, expired, cancelled)
 * - renewal: same plan + cycle
 * - upgrade: costs more per day -> immediate, prorated
 * - downgrade: costs less per day -> scheduled at period end
 */
export function classifyChange(sub, currentPlan, target, cycle, now = new Date()) {
  const live = sub && sub.status === 'active' && new Date(sub.endAt) > now;
  if (!live) return 'new';
  if (String(sub.planId) === String(target._id) && sub.billingCycle === cycle) return 'renewal';
  return dailyRate(target, cycle) > dailyRate(currentPlan, sub.billingCycle) ? 'upgrade' : 'downgrade';
}

/** GST split: CGST+SGST inside the platform's state, IGST otherwise. */
export function gst(taxable, rate, buyerState, sellerState) {
  const total = round2((taxable * rate) / 100);
  const intra = buyerState && sellerState && buyerState.trim().toLowerCase() === sellerState.trim().toLowerCase();
  if (intra) {
    const half = round2(total / 2);
    return { rate, cgst: half, sgst: round2(total - half), igst: 0, total };
  }
  return { rate, cgst: 0, sgst: 0, igst: total, total };
}

/** Full quote for a purchase. coupon is a Coupon doc (or null). */
export function quote({ plan, cycle, kind, sub, coupon, taxRate, buyerState, sellerState, now = new Date() }) {
  const amount = round2(planPrice(plan, cycle));
  const credit = kind === 'upgrade' ? Math.min(amount, prorationCredit(sub, now)) : 0;
  const afterCredit = round2(amount - credit);
  const discount = coupon ? round2(Math.min(afterCredit, coupon.discountFor(afterCredit))) : 0;
  const taxableAmount = round2(afterCredit - discount);
  const tax = gst(taxableAmount, taxRate, buyerState, sellerState);

  // Renewal of a live sub extends from its end; everything else starts now.
  const periodStart = kind === 'renewal' && sub && new Date(sub.endAt) > now ? new Date(sub.endAt) : now;
  return {
    kind,
    currency: plan.currency,
    amount,
    credit,
    discount,
    couponCode: coupon?.code || null,
    taxableAmount,
    tax,
    total: round2(taxableAmount + tax.total),
    periodStart,
    periodEnd: addCycle(periodStart, cycle),
  };
}
