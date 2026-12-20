import request from 'supertest';
import { Company, Plan, PlanPayment, Role, Setting, User } from '../src/models/index.js';
import { loadSettings } from '../src/services/settings.service.js';
import { monthKey } from '../src/utils/dateRange.js';
import { app, bearer, DEMO_PASSWORD, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const DAY = 86_400_000;
let admin;
let plan;
const load = async (token = admin.token) => (await request(app).get('/api/v1/admin/dashboard').set(bearer(token))).body.data;

const firm = (name, over = {}) =>
  Company.create({ name, email: `${name.toLowerCase()}@x.test`, status: 'active', subscriptionStatus: 'active', planId: plan._id, planExpiresAt: new Date(Date.now() + 100 * DAY), ...over });

const pay = (companyId, total, paidAt, over = {}) =>
  unscoped(() =>
    PlanPayment.create({ companyId, planId: plan._id, planName: plan.name, billingCycle: 'monthly', kind: 'new', amount: total, taxableAmount: total, total, status: 'paid', provider: 'mock', paidAt, createdAt: paidAt, billTo: { name: 'Firm' }, ...over }),
  );

async function staffWith(permissions) {
  const role = await Role.create({ name: 'Some', scope: 'platform', permissions });
  await User.create({ name: 'Tara', email: 'tara@capms.local', password: DEMO_PASSWORD, role: 'admin', roleId: role._id, emailVerified: true });
  return (await signIn('tara@capms.local')).token;
}

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  admin = await signIn('admin@capms.local', 'Admin@12345');
  await unscoped(() => Promise.all([Company.deleteMany({}), PlanPayment.deleteMany({})]));
  plan = await Plan.findOne({ name: 'Starter' });
});

it('counts companies, subscriptions and signups, leaving out deleted firms', async () => {
  const lastMonth = new Date(Date.parse(`${monthKey(new Date(), 'Asia/Kolkata')}-01T00:00:00+05:30`) - DAY);
  await firm('A');
  await firm('B', { subscriptionStatus: 'trial', createdAt: lastMonth });
  await firm('C', { subscriptionStatus: 'expired', status: 'suspended', createdAt: new Date('2020-01-01') });
  await firm('D', { subscriptionStatus: 'cancelled', createdAt: new Date('2020-01-01') });
  await (await firm('E')).softDelete();
  const { companies, plans } = await load();
  expect(companies).toEqual({ total: 4, suspended: 1, unverified: 0, active: 1, trial: 1, expired: 1, cancelled: 1, newThisMonth: 1, newLastMonth: 1 });
  expect(plans).toEqual([{ id: String(plan._id), name: 'Starter', firms: 2, trial: 1 }]);
});

it('ranks plans and still names deleted ones', async () => {
  const gone = await Plan.create({ name: 'Old plan', priceMonthly: 1, priceYearly: 1 });
  await Promise.all([firm('A', { planId: gone._id }), firm('B', { planId: gone._id }), firm('C')]);
  await gone.softDelete();
  expect((await load()).plans.map((p) => [p.name, p.firms])).toEqual([['Old plan', 2], ['Starter', 1]]);
});

it('lists firms expiring soonest first, matching the Companies filter', async () => {
  const inDays = (n) => ({ planExpiresAt: new Date(Date.now() + n * DAY) });
  await Promise.all([firm('Ten', inDays(10)), firm('Two', { ...inDays(2), subscriptionStatus: 'trial' }), firm('Grace', { ...inDays(-1), graceDays: 3 }), firm('Later', inDays(20)), firm('Over', { ...inDays(-1), subscriptionStatus: 'expired' })]);
  const { expiring } = await load();
  expect(expiring.total).toBe(3);
  expect(expiring.items.map((c) => [c.name, c.trial])).toEqual([['Grace', false], ['Two', true], ['Ten', false]]);
  const list = await request(app).get('/api/v1/admin/companies?subscription=expiring').set(bearer(admin.token));
  expect(list.body.meta.total).toBe(3);
});

it('adds up revenue by month in the platform time zone, with refunds when they were made', async () => {
  const { _id } = await firm('A');
  const now = new Date();
  const thisMonth = monthKey(now, 'Asia/Kolkata');
  const monthStart = Date.parse(`${thisMonth}-01T00:00:00+05:30`);
  await pay(_id, 1000, new Date(monthStart - 60_000)); // last minute of last month in India
  await pay(_id, 500.55, new Date(monthStart)); // first moment of this month, still last month in UTC
  await pay(_id, 300, new Date(monthStart - 40 * DAY), { status: 'partially_refunded', refundedAmount: 100, refunds: [{ amount: 100, at: now }] });
  await pay(_id, 999, now, { status: 'failed' });
  await pay(_id, 777, new Date(monthStart - 500 * DAY));
  await pay(_id, 50, now, { currency: 'USD' });
  const { revenue, recentPayments } = await load();
  expect(revenue.months).toHaveLength(12);
  expect(revenue.months.at(-1)).toEqual({ month: thisMonth, collected: 500.55, refunded: 100, net: 400.55 });
  expect(revenue.months.at(-2)).toMatchObject({ collected: 1000, refunded: 0 });
  expect(revenue.total).toEqual({ collected: 1800.55, refunded: 100, net: 1700.55 });
  expect(revenue.otherCurrencies).toEqual([{ currency: 'USD', net: 50 }]);
  expect(recentPayments).toHaveLength(5);
  expect(recentPayments.map((p) => p.status)).toContain('failed');

  await Setting.create({ section: 'general', values: { timezone: 'UTC' } });
  await loadSettings();
  expect((await load()).revenue.months.find((m) => m.month < thisMonth && m.collected > 1000)?.collected).toBe(1500.55);
});

it('shows each part only to people who may see it, and works with no data', async () => {
  const token = await staffWith(['payments.view']);
  const res = await load(token);
  expect([res.companies, res.plans, res.expiring]).toEqual([null, null, null]);
  expect(res.revenue.total.net).toBe(0);
  expect(res.recentPayments).toEqual([]);
  await Role.updateOne({ name: 'Some' }, { permissions: ['companies.view'] });
  const other = await load(token);
  expect([other.revenue, other.recentPayments]).toEqual([null, null]);
  expect(other.companies.total).toBe(0);
  const { token: owner } = await signIn('owner@sharma-ca.test');
  expect(owner).toBeUndefined(); // its firm was removed above
  expect((await request(app).get('/api/v1/admin/dashboard')).status).toBe(401);
});
