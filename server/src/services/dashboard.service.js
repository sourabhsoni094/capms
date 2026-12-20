import { COMPANY_STATUS } from '@capms/shared';
import { Company, Plan, PlanPayment } from '../models/index.js';
import { dayRange, monthKey } from '../utils/dateRange.js';
import { expiringFilter } from './company.service.js';
import { paymentItem } from './billing/payments.admin.service.js';
import { settings } from './settings.service.js';

const MONTHS = 12;
const LIST_SIZE = 5;
const LIVE = ['active', 'trial'];
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The last `count` months as "yyyy-mm", oldest first, ending with the current one in the time zone. */
function lastMonths(count, timeZone, now = new Date()) {
  const [year, month] = monthKey(now, timeZone).split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(year, month - count + i, 1)).toISOString().slice(0, 7));
}

const startOfMonth = (key, timeZone) => dayRange(`${key}-01`, null, timeZone).$gte;

const inMonth = (field, timezone) => ({ $dateToString: { date: field, format: '%Y-%m', timezone } });

async function companyStats(timezone) {
  const [previous, current] = lastMonths(2, timezone).map((m) => startOfMonth(m, timezone));
  const count = (cond) => ({ $sum: { $cond: [cond, 1, 0] } });
  const is = (field, value) => count({ $eq: [`$${field}`, value] });
  const [totals] = await Company.aggregate([
    { $match: { isDeleted: { $ne: true } } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        suspended: is('status', COMPANY_STATUS.SUSPENDED),
        unverified: is('status', COMPANY_STATUS.PENDING_VERIFICATION),
        active: is('subscriptionStatus', 'active'),
        trial: is('subscriptionStatus', 'trial'),
        expired: is('subscriptionStatus', 'expired'),
        cancelled: is('subscriptionStatus', 'cancelled'),
        newThisMonth: count({ $gte: ['$createdAt', current] }),
        newLastMonth: count({ $and: [{ $gte: ['$createdAt', previous] }, { $lt: ['$createdAt', current] }] }),
      },
    },
    { $unset: '_id' },
  ]);
  return totals || { total: 0, suspended: 0, unverified: 0, active: 0, trial: 0, expired: 0, cancelled: 0, newThisMonth: 0, newLastMonth: 0 };
}

/** Firms with a live subscription on each plan, biggest first. Plans nobody uses are left out. */
async function planBreakdown() {
  const rows = await Company.aggregate([
    { $match: { isDeleted: { $ne: true }, subscriptionStatus: { $in: LIVE }, planId: { $ne: null } } },
    { $group: { _id: '$planId', firms: { $sum: 1 }, trial: { $sum: { $cond: [{ $eq: ['$subscriptionStatus', 'trial'] }, 1, 0] } } } },
  ]);
  const plans = await Plan.find({ _id: { $in: rows.map((r) => r._id) } }).setOptions({ withDeleted: true }).select('name').lean();
  const names = new Map(plans.map((p) => [String(p._id), p.name]));
  return rows
    .map((r) => ({ id: String(r._id), name: names.get(String(r._id)) || 'Removed plan', firms: r.firms, trial: r.trial }))
    .sort((a, b) => b.firms - a.firms || a.name.localeCompare(b.name));
}

async function expiringSoon() {
  const filter = expiringFilter();
  const [items, total] = await Promise.all([
    Company.find(filter).sort({ planExpiresAt: 1 }).limit(LIST_SIZE).select('name planId planExpiresAt subscriptionStatus').populate({ path: 'planId', select: 'name', options: { withDeleted: true } }).lean(),
    Company.countDocuments(filter),
  ]);
  return {
    total,
    items: items.map((c) => ({ id: String(c._id), name: c.name, plan: c.planId?.name || null, trial: c.subscriptionStatus === 'trial', expiresAt: c.planExpiresAt })),
  };
}

/**
 * Money in and out per month, GST included, as on the Payments page. A refund counts in the month
 * it was made, not the month of the sale. The chart is in the platform currency; amounts in any
 * other currency are totalled separately because they cannot be added up.
 */
async function revenue(timezone, currency) {
  const months = lastMonths(MONTHS, timezone);
  const since = startOfMonth(months[0], timezone);
  const [sales, refunds] = await Promise.all([
    PlanPayment.aggregate([
      { $match: { status: { $in: ['paid', 'partially_refunded', 'refunded'] }, paidAt: { $gte: since } } },
      { $group: { _id: { month: inMonth('$paidAt', timezone), currency: '$currency' }, amount: { $sum: '$total' } } },
    ]),
    PlanPayment.aggregate([
      { $match: { 'refunds.at': { $gte: since } } },
      { $unwind: '$refunds' },
      { $match: { 'refunds.at': { $gte: since } } },
      { $group: { _id: { month: inMonth('$refunds.at', timezone), currency: '$currency' }, amount: { $sum: '$refunds.amount' } } },
    ]),
  ]);
  const sum = (rows, month, cur) => round2(rows.filter((r) => r._id.currency === cur && (!month || r._id.month === month)).reduce((t, r) => t + r.amount, 0));
  const totalsFor = (month, cur) => {
    const collected = sum(sales, month, cur);
    const refunded = sum(refunds, month, cur);
    return { collected, refunded, net: round2(collected - refunded) };
  };
  const others = [...new Set([...sales, ...refunds].map((r) => r._id.currency))].filter((c) => c !== currency).sort();
  return {
    currency,
    months: months.map((month) => ({ month, ...totalsFor(month, currency) })),
    total: totalsFor(null, currency),
    otherCurrencies: others.map((c) => ({ currency: c, net: totalsFor(null, c).net })),
  };
}

const recentPayments = async () =>
  (await PlanPayment.find({ status: { $ne: 'created' } }).sort({ createdAt: -1 }).limit(LIST_SIZE).lean()).map(paymentItem);

/** Each part is included only when the person may see that module; otherwise it is null. */
export async function adminDashboard(permissions) {
  const { timezone, currency } = settings().general;
  const onlyIf = (permission, load) => (permissions.has(permission) ? load() : null);
  const [companies, plans, expiring, money, payments] = await Promise.all([
    onlyIf('companies.view', () => companyStats(timezone)),
    onlyIf('companies.view', planBreakdown),
    onlyIf('companies.view', expiringSoon),
    onlyIf('payments.view', () => revenue(timezone, currency)),
    onlyIf('payments.view', recentPayments),
  ]);
  return { companies, plans, expiring, revenue: money, recentPayments: payments };
}
