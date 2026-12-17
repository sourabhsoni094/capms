import request from 'supertest';
import { AuditLog, Company, Coupon, Plan, PlanPayment, Subscription } from '../src/models/index.js';
import { addCycle, classifyChange, gst, prorationCredit, quote } from '../src/services/billing/pricing.js';
import { runBillingJobs } from '../src/services/billing/billing.service.js';
import { mockProvider } from '../src/services/billing/providers/mock.js';
import { app, bearer, outbox, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const DAY = 86_400_000;
const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

/* ------------------------------------------------------------------ */
/* Pure pricing                                                        */
/* ------------------------------------------------------------------ */

describe('pricing', () => {
  const pro = { _id: 'p', priceMonthly: 2499, priceYearly: 24990, currency: 'INR' };
  const ent = { _id: 'e', priceMonthly: 5999, priceYearly: 59990, currency: 'INR' };

  it('adds calendar cycles and clamps to month end', () => {
    expect(addCycle(new Date(2026, 0, 31), 'monthly')).toEqual(new Date(2026, 1, 28));
    expect(addCycle(new Date(2028, 0, 31), 'monthly')).toEqual(new Date(2028, 1, 29));
    expect(addCycle(new Date(2026, 4, 15), 'monthly')).toEqual(new Date(2026, 5, 15));
    expect(addCycle(new Date(2028, 1, 29), 'yearly')).toEqual(new Date(2029, 1, 28));
  });

  it('splits GST into CGST+SGST inside the platform state, IGST outside', () => {
    expect(gst(1000, 18, 'Maharashtra', 'maharashtra ')).toEqual({ rate: 18, cgst: 90, sgst: 90, igst: 0, total: 180 });
    expect(gst(1000, 18, 'Karnataka', 'Maharashtra')).toEqual({ rate: 18, cgst: 0, sgst: 0, igst: 180, total: 180 });
    expect(gst(999.99, 18, undefined, 'Maharashtra').igst).toBe(180);
    const odd = gst(0.05, 18, 'MH', 'MH'); // rounding never loses a paisa
    expect(odd.cgst + odd.sgst).toBeCloseTo(odd.total, 2);
  });

  it('credits the unused part of a live paid period', () => {
    const now = new Date(2026, 0, 1);
    const sub = { status: 'active', paidAmount: 1000, startAt: new Date(now - 25 * DAY), endAt: new Date(+now + 75 * DAY) };
    expect(prorationCredit(sub, now)).toBe(750);
    expect(prorationCredit({ ...sub, status: 'trial' }, now)).toBe(0);
    expect(prorationCredit({ ...sub, endAt: new Date(now - DAY) }, now)).toBe(0);
  });

  it('classifies new / renewal / upgrade / downgrade by daily price', () => {
    const now = new Date();
    const sub = { status: 'active', planId: 'p', billingCycle: 'monthly', endAt: new Date(+now + 10 * DAY) };
    expect(classifyChange(null, null, pro, 'monthly', now)).toBe('new');
    expect(classifyChange({ ...sub, status: 'expired' }, pro, pro, 'monthly', now)).toBe('new');
    expect(classifyChange(sub, pro, pro, 'monthly', now)).toBe('renewal');
    expect(classifyChange(sub, pro, ent, 'monthly', now)).toBe('upgrade');
    expect(classifyChange(sub, pro, pro, 'yearly', now)).toBe('downgrade'); // yearly is cheaper per day
    expect(classifyChange({ ...sub, planId: 'e' }, ent, pro, 'yearly', now)).toBe('downgrade');
  });

  it('quotes credit, then coupon, then GST, capped so nothing goes negative', () => {
    const now = new Date(2026, 0, 1);
    const sub = { status: 'active', paidAmount: 2499, startAt: new Date(now - 15 * DAY), endAt: new Date(+now + 15 * DAY) };
    const coupon = { code: 'TEN', discountFor: (a) => a / 10 };
    const q = quote({ plan: ent, cycle: 'monthly', kind: 'upgrade', sub, coupon, taxRate: 18, buyerState: 'MH', sellerState: 'MH', now });
    expect(q.credit).toBe(1249.5);
    expect(q.discount).toBe(474.95);
    expect(q.taxableAmount).toBe(4274.55);
    expect(q.tax.cgst + q.tax.sgst).toBeCloseTo(769.42, 2);
    expect(q.total).toBe(5043.97);
    expect(q.periodStart).toEqual(now);

    const free = quote({ plan: pro, cycle: 'monthly', kind: 'new', coupon: { code: 'ALL', discountFor: () => 99999 }, taxRate: 18, now });
    expect(free).toMatchObject({ discount: 2499, taxableAmount: 0, total: 0 });

    const renewal = quote({ plan: pro, cycle: 'monthly', kind: 'renewal', sub, taxRate: 18, now });
    expect(renewal.credit).toBe(0);
    expect(renewal.periodStart).toEqual(sub.endAt);
  });
});

/* ------------------------------------------------------------------ */
/* API flows                                                           */
/* ------------------------------------------------------------------ */

let admin;
let plans;
let iyer;
let expired;

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  admin = await signIn('admin@capms.local', 'Admin@12345');
  plans = Object.fromEntries((await Plan.find({}).lean()).map((p) => [p.name, p]));
  iyer = await Company.findOne({ email: 'owner@iyerpatel.test' });
  expired = await Company.findOne({ email: 'owner@expired.test' });
});

const subOf = (company) => unscoped(() => Subscription.findOne({ companyId: company._id }).lean());
const companyOf = (company) => unscoped(() => Company.findById(company._id).lean());

/** Full mock checkout: order -> simulated gateway -> verify. */
async function buy(token, body) {
  const order = await api('post', '/billing/checkout', token).send(body);
  if (order.body.data?.status !== 'created') return { order };
  const sim = await api('post', '/billing/mock/pay', token).send({ paymentId: order.body.data.paymentId });
  const verify = await api('post', '/billing/verify', token).send(sim.body.data);
  return { order, sim, verify };
}

describe('billing state & access', () => {
  it('shows the owner their plan, period and gateway', async () => {
    const owner = await signIn('owner@iyerpatel.test');
    const res = await api('get', '/billing', owner.token);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      plan: { name: 'Professional' },
      subscription: { status: 'active', billingCycle: 'yearly', cancelAtPeriodEnd: false, scheduledChange: null },
      canStartTrial: false,
      gateway: { provider: 'mock' },
      taxRate: 18,
    });
  });

  it('is owner-only and closed to employees', async () => {
    const emp = await signIn('vikram@iyerpatel.test');
    expect((await api('get', '/billing', emp.token)).status).toBe(403);
    expect((await api('get', '/billing', admin.token)).status).toBe(403);
  });

  it('stays reachable when the plan has expired (billing-only access)', async () => {
    const owner = await signIn('owner@expired.test');
    expect((await api('get', '/users', owner.token)).status).toBe(403);
    const res = await api('get', '/billing', owner.token);
    expect(res.status).toBe(200);
    expect(res.body.data.accessLevel).toBe('billing_only');
  });

  it('lists only the firm’s own payments and receipts', async () => {
    const owner = await signIn('owner@iyerpatel.test');
    const res = await api('get', '/billing/payments', owner.token);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(3); // 2 paid + 1 failed (seed)
    const paid = res.body.data.find((p) => p.status === 'paid');
    const pdf = await api('get', `/billing/payments/${paid.id}/receipt`, owner.token);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');

    const sharmaOwner = await signIn('owner@sharma-ca.test');
    expect((await api('get', `/billing/payments/${paid.id}/receipt`, sharmaOwner.token)).status).toBe(404);
  });
});

describe('checkout', () => {
  it('upgrades immediately with a proration credit and activates the new plan', async () => {
    const owner = await signIn('owner@iyerpatel.test');
    const q = await api('post', '/billing/quote', owner.token).send({ planId: String(plans.Enterprise._id), billingCycle: 'yearly' });
    expect(q.status).toBe(200);
    expect(q.body.data.kind).toBe('upgrade');
    expect(q.body.data.credit).toBeGreaterThan(24000); // nearly a full year unused
    expect(q.body.data.tax.igst).toBeGreaterThan(0); // Karnataka buyer, Maharashtra seller
    expect(q.body.data.tax.cgst).toBe(0);

    const { order, verify } = await buy(owner.token, { planId: String(plans.Enterprise._id), billingCycle: 'yearly' });
    expect(order.body.data.orderId).toMatch(/^order_mock_/);
    expect(verify.status).toBe(200);
    expect(verify.body.data.plan.name).toBe('Enterprise');

    const payment = await unscoped(() => PlanPayment.findById(order.body.data.paymentId).lean());
    expect(payment).toMatchObject({ status: 'paid', kind: 'upgrade' });
    expect(payment.receiptNo).toMatch(/^RCPT\/\d{4}-\d{2}\/\d{5}$/);
    expect(payment.total).toBe(q.body.data.total);

    const c = await companyOf(iyer);
    expect(String(c.planId)).toBe(String(plans.Enterprise._id));
    expect(c.limits.maxEmployees).toBe(plans.Enterprise.maxEmployees);
    expect(outbox.some((m) => m.to === 'owner@iyerpatel.test' && /payment/i.test(m.subject))).toBe(true);
    expect(await AuditLog.exists({ action: 'billing.payment_paid', companyId: iyer._id })).toBeTruthy();
  });

  it('renews a live plan from its current end date', async () => {
    const owner = await signIn('owner@iyerpatel.test');
    const before = await subOf(iyer);
    const { verify } = await buy(owner.token, { planId: String(plans.Professional._id), billingCycle: 'yearly' });
    expect(verify.status).toBe(200);
    const after = await subOf(iyer);
    expect(after.endAt).toEqual(addCycle(before.endAt, 'yearly'));
    expect(after.startAt).toEqual(before.startAt);
  });

  it('reactivates an expired firm and restores full access', async () => {
    const owner = await signIn('owner@expired.test');
    const { order, verify } = await buy(owner.token, { planId: String(plans.Starter._id), billingCycle: 'monthly' });
    expect(order.body.data.amount).toBe(1178.82); // 999 + 18% IGST (no state on file)
    expect(verify.body.data.accessLevel).toBe('full');
    expect((await api('get', '/users', owner.token)).status).toBe(200);
  });

  it('rejects a tampered signature and marks the payment failed', async () => {
    const owner = await signIn('owner@expired.test');
    const order = await api('post', '/billing/checkout', owner.token).send({ planId: String(plans.Starter._id), billingCycle: 'monthly' });
    const res = await api('post', '/billing/verify', owner.token).send({
      paymentId: order.body.data.paymentId, orderId: order.body.data.orderId, providerPaymentId: 'pay_fake', signature: 'deadbeef',
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PAYMENT_SIGNATURE_INVALID');
    expect((await unscoped(() => PlanPayment.findById(order.body.data.paymentId).lean())).status).toBe('failed');
    expect((await companyOf(expired)).subscriptionStatus).toBe('expired');
  });

  it('refuses a plan too small for the firm', async () => {
    const tiny = await Plan.create({ ...plans.Starter, _id: undefined, name: 'Solo', maxEmployees: 1, slug: 'solo' });
    const owner = await signIn('owner@iyerpatel.test');
    const res = await api('post', '/billing/quote', owner.token).send({ planId: String(tiny._id), billingCycle: 'monthly' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('PLAN_TOO_SMALL');
  });

  it('activates without the gateway when a coupon makes it free', async () => {
    await Coupon.create({ code: 'FREEMONTH', type: 'percent', value: 100 });
    const owner = await signIn('owner@expired.test');
    const res = await api('post', '/billing/checkout', owner.token).send({ planId: String(plans.Starter._id), billingCycle: 'monthly', couponCode: 'freemonth' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('paid');
    expect(res.body.data.state.subscription.status).toBe('active');
    const payment = await unscoped(() => PlanPayment.findById(res.body.data.paymentId).lean());
    expect(payment).toMatchObject({ provider: 'none', total: 0, couponCode: 'FREEMONTH' });
    expect((await Coupon.findOne({ code: 'FREEMONTH' })).redemptions).toBe(1);
  });

  it('blocks an admin viewing as the firm from paying or changing the plan', async () => {
    const imp = await api('post', `/admin/companies/${iyer._id}/impersonate`, admin.token);
    const token = imp.body.data.accessToken;
    expect((await api('get', '/billing', token)).status).toBe(200);
    expect((await api('post', '/billing/checkout', token).send({ planId: String(plans.Enterprise._id), billingCycle: 'yearly' })).status).toBe(403);
    expect((await api('post', '/billing/cancel', token)).status).toBe(403);
  });
});

describe('webhooks', () => {
  async function pendingOrder(couponCode) {
    const owner = await signIn('owner@expired.test');
    const order = await api('post', '/billing/checkout', owner.token).send({ planId: String(plans.Starter._id), billingCycle: 'monthly', couponCode });
    return order.body.data;
  }
  const event = (orderId) => JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_wh_1', order_id: orderId } } } });
  const post = (body, sig = mockProvider.signWebhook(body)) =>
    request(app).post('/api/v1/webhooks/mock').set('Content-Type', 'application/json').set('x-mock-signature', sig).send(body);

  it('activates once, however many times the gateway retries', async () => {
    const order = await pendingOrder('WELCOME20');
    const before = (await Coupon.findOne({ code: 'WELCOME20' })).redemptions;
    const first = await post(event(order.orderId));
    expect(first.status).toBe(200);
    expect(first.body.data.processed).toBe(true);
    const again = await post(event(order.orderId));
    expect(again.body.data.processed).toBe(false);

    expect((await Coupon.findOne({ code: 'WELCOME20' })).redemptions).toBe(before + 1);
    expect((await companyOf(expired)).subscriptionStatus).toBe('active');
    const paid = await unscoped(() => PlanPayment.find({ providerOrderId: order.orderId }).lean());
    expect(paid).toHaveLength(1);
    expect(paid[0].providerPaymentId).toBe('pay_wh_1');
  });

  it('rejects bad signatures and ignores irrelevant events', async () => {
    const order = await pendingOrder();
    expect((await post(event(order.orderId), 'nope')).status).toBe(400);
    const other = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { order_id: order.orderId } } } });
    expect((await post(other)).body.data.ignored).toBe(true);
    expect((await companyOf(expired)).subscriptionStatus).toBe('expired');
  });
});

describe('trial, downgrade and cancellation', () => {
  it('allows one free trial per firm', async () => {
    await unscoped(async () => {
      await Subscription.deleteOne({ companyId: expired._id });
      await PlanPayment.deleteMany({ companyId: expired._id });
    });
    const owner = await signIn('owner@expired.test');
    expect((await api('get', '/billing', owner.token)).body.data.canStartTrial).toBe(true);
    const res = await api('post', '/billing/trial', owner.token).send({ planId: String(plans.Professional._id) });
    expect(res.status).toBe(200);
    expect(res.body.data.subscription.status).toBe('trial');
    expect(res.body.data.accessLevel).toBe('full');

    const again = await api('post', '/billing/trial', owner.token).send({ planId: String(plans.Professional._id) });
    expect(again.body.code).toBe('TRIAL_USED');

    const paidBefore = await signIn('owner@iyerpatel.test');
    expect((await api('post', '/billing/trial', paidBefore.token).send({ planId: String(plans.Professional._id) })).body.code).toBe('TRIAL_USED');
  });

  it('schedules a downgrade for period end and applies it then', async () => {
    const owner = await signIn('owner@iyerpatel.test');
    const body = { planId: String(plans.Starter._id), billingCycle: 'yearly' };
    expect((await api('post', '/billing/checkout', owner.token).send(body)).body.code).toBe('USE_SCHEDULE_CHANGE');

    const res = await api('post', '/billing/schedule-change', owner.token).send(body);
    expect(res.status).toBe(200);
    expect(res.body.data.subscription.scheduledChange.planName).toBe('Starter');
    expect((await companyOf(iyer)).planId).toEqual(plans.Professional._id); // unchanged until period end

    const sub = await subOf(iyer);
    expect((await runBillingJobs(new Date(sub.endAt - DAY))).switched).toBe(0);
    expect((await runBillingJobs(new Date(+sub.endAt + 60_000))).switched).toBe(1);
    const c = await companyOf(iyer);
    expect(c.planId).toEqual(plans.Starter._id);
    expect(c.limits.maxEmployees).toBe(5);
    expect((await subOf(iyer)).scheduledChange.planId).toBeNull();
  });

  it('can undo a scheduled downgrade; upgrades must go through checkout', async () => {
    const owner = await signIn('owner@iyerpatel.test');
    await api('post', '/billing/schedule-change', owner.token).send({ planId: String(plans.Starter._id), billingCycle: 'yearly' });
    const res = await api('delete', '/billing/schedule-change', owner.token);
    expect(res.body.data.subscription.scheduledChange).toBeNull();
    const up = await api('post', '/billing/schedule-change', owner.token).send({ planId: String(plans.Enterprise._id), billingCycle: 'yearly' });
    expect(up.body.code).toBe('USE_CHECKOUT');
  });

  it('cancels at period end after the grace period, and resume undoes it', async () => {
    const owner = await signIn('owner@iyerpatel.test');
    expect((await api('post', '/billing/cancel', owner.token)).body.data.subscription.cancelAtPeriodEnd).toBe(true);
    expect((await api('post', '/billing/resume', owner.token)).body.data.subscription.cancelAtPeriodEnd).toBe(false);
    await api('post', '/billing/cancel', owner.token);

    const sub = await subOf(iyer);
    expect((await runBillingJobs(new Date(+sub.endAt + 2 * DAY))).cancelled).toBe(0); // still in grace
    expect((await runBillingJobs(new Date(+sub.endAt + 4 * DAY))).cancelled).toBe(1);
    expect((await companyOf(iyer)).subscriptionStatus).toBe('cancelled');
  });

  it('expires unpaid plans after grace', async () => {
    const sub = await subOf(iyer);
    expect((await runBillingJobs(new Date(+sub.endAt + DAY))).expired).toBe(0);
    expect((await companyOf(iyer)).subscriptionStatus).toBe('active');
    expect((await runBillingJobs(new Date(+sub.endAt + 4 * DAY))).expired).toBeGreaterThanOrEqual(1); // Sharma shares the date
    expect((await companyOf(iyer)).subscriptionStatus).toBe('expired');
  });

  it('sends each 7/3/1-day reminder once', async () => {
    const sub = await subOf(iyer);
    const mails = () => outbox.filter((m) => m.to === 'owner@iyerpatel.test' && /ends in/i.test(m.subject)).length;
    const at = (days) => new Date(+sub.endAt - days * DAY);
    await runBillingJobs(at(10));
    expect(mails()).toBe(0);
    await runBillingJobs(at(6.5));
    expect(mails()).toBe(1);
    await runBillingJobs(at(6));
    expect(mails()).toBe(1);
    await runBillingJobs(at(2.5));
    await runBillingJobs(at(0.5));
    expect(mails()).toBe(3);
    expect((await subOf(iyer)).remindersSent.sort()).toEqual([1, 3, 7]);
  });
});

describe('admin payments', () => {
  it('lists with summary and filters', async () => {
    const res = await api('get', '/admin/payments', admin.token);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(7); // 3 companies × 2 paid + 1 failed
    expect(res.body.meta.summary.collected).toBeGreaterThan(0);
    expect(res.body.data[0]).toHaveProperty('companyName');

    const failed = await api('get', '/admin/payments?status=failed', admin.token);
    expect(failed.body.data.map((p) => p.status)).toEqual(['failed']);
    const mine = await api('get', `/admin/payments?companyId=${iyer._id}`, admin.token);
    expect(mine.body.meta.total).toBe(3);
    const byReceipt = await api('get', `/admin/payments?search=${encodeURIComponent(mine.body.data.find((p) => p.receiptNo).receiptNo)}`, admin.token);
    expect(byReceipt.body.meta.total).toBe(1);
  });

  it('shows detail, receipt and CSV export', async () => {
    const list = await api('get', `/admin/payments?companyId=${iyer._id}&status=paid`, admin.token);
    const id = list.body.data[0].id;
    const detail = await api('get', `/admin/payments/${id}`, admin.token);
    expect(detail.body.data).toMatchObject({ status: 'paid', billTo: { name: 'Iyer Patel & Co' } });
    expect((await api('get', `/admin/payments/${id}/receipt`, admin.token)).headers['content-type']).toBe('application/pdf');

    const csv = await api('get', '/admin/payments/export', admin.token);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.split('\n').length).toBeGreaterThanOrEqual(8);
  });

  it('refunds partially, then fully, never beyond the total', async () => {
    const list = await api('get', `/admin/payments?companyId=${iyer._id}&status=paid`, admin.token);
    const p = list.body.data[0];
    const part = await api('post', `/admin/payments/${p.id}/refund`, admin.token).send({ amount: 100, reason: 'Goodwill' });
    expect(part.status).toBe(200);
    expect(part.body.data).toMatchObject({ status: 'partially_refunded', refundedAmount: 100 });

    const tooMuch = await api('post', `/admin/payments/${p.id}/refund`, admin.token).send({ amount: p.total, reason: 'Too much' });
    expect(tooMuch.body.code).toBe('REFUND_TOO_LARGE');

    const rest = await api('post', `/admin/payments/${p.id}/refund`, admin.token).send({ reason: 'Closed account', endSubscription: true });
    expect(rest.body.data.status).toBe('refunded');
    expect(rest.body.data.refundedAmount).toBe(p.total);
    expect((await companyOf(iyer)).subscriptionStatus).toBe('expired');
    expect(await AuditLog.exists({ action: 'billing.refunded' })).toBeTruthy();

    const failed = (await api('get', '/admin/payments?status=failed', admin.token)).body.data[0];
    expect((await api('post', `/admin/payments/${failed.id}/refund`, admin.token).send({ reason: 'Failed one' })).body.code).toBe('NOT_REFUNDABLE');
  });

  it('keeps the subscription in sync when an admin assigns a plan', async () => {
    const expires = new Date(Date.now() + 30 * DAY);
    const res = await api('put', `/admin/companies/${expired._id}/plan`, admin.token).send({
      planId: String(plans.Professional._id), billingCycle: 'monthly', subscriptionStatus: 'active', planExpiresAt: expires,
    });
    expect(res.status).toBe(200);
    const sub = await subOf(expired);
    expect(sub).toMatchObject({ status: 'active', billingCycle: 'monthly', source: 'admin' });
    expect(String(sub.planId)).toBe(String(plans.Professional._id));
    expect(sub.endAt).toEqual(expires);
  });

  it('requires payments permissions', async () => {
    const owner = await signIn('owner@iyerpatel.test');
    expect((await api('get', '/admin/payments', owner.token)).status).toBe(403);
  });
});
