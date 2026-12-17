import mongoose from 'mongoose';
import { Company, PlanPayment } from '../../models/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { escapeRegex } from '../../utils/pagination.js';

const STATUSES = ['created', 'paid', 'failed', 'refunded', 'partially_refunded'];

export function buildFilter({ status, companyId, planId, from, to, search, kind }) {
  const f = {};
  if (STATUSES.includes(status)) f.status = status;
  if (['new', 'renewal', 'upgrade'].includes(kind)) f.kind = kind;
  if (/^[a-f\d]{24}$/i.test(companyId || '')) f.companyId = new mongoose.Types.ObjectId(companyId);
  if (/^[a-f\d]{24}$/i.test(planId || '')) f.planId = new mongoose.Types.ObjectId(planId);
  const range = {};
  if (from && !Number.isNaN(Date.parse(from))) range.$gte = new Date(from);
  if (to && !Number.isNaN(Date.parse(to))) range.$lte = new Date(new Date(to).getTime() + 86_399_999);
  if (Object.keys(range).length) f.createdAt = range;
  if (search) {
    const rx = new RegExp(escapeRegex(String(search).slice(0, 60)), 'i');
    f.$or = [{ receiptNo: rx }, { providerOrderId: rx }, { providerPaymentId: rx }, { 'billTo.name': rx }, { 'billTo.email': rx }];
  }
  return f;
}

const toItem = (p) => ({
  id: String(p._id),
  companyId: String(p.companyId),
  companyName: p.billTo?.name,
  planName: p.planName,
  billingCycle: p.billingCycle,
  kind: p.kind,
  amount: p.amount,
  credit: p.credit,
  discount: p.discount,
  couponCode: p.couponCode,
  taxableAmount: p.taxableAmount,
  tax: p.tax,
  total: p.total,
  currency: p.currency,
  status: p.status,
  provider: p.provider,
  providerOrderId: p.providerOrderId,
  providerPaymentId: p.providerPaymentId,
  receiptNo: p.receiptNo,
  paidAt: p.paidAt,
  periodStart: p.periodStart,
  periodEnd: p.periodEnd,
  refundedAmount: p.refundedAmount,
  refunds: p.refunds,
  failureReason: p.failureReason,
  billTo: p.billTo,
  createdAt: p.createdAt,
});

export async function listPayments(q) {
  const filter = buildFilter(q);
  const [items, total, summary] = await Promise.all([
    PlanPayment.find(filter).sort(q.sort).skip(q.skip).limit(q.limit).lean(),
    PlanPayment.countDocuments(filter),
    PlanPayment.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          collected: { $sum: { $cond: [{ $in: ['$status', ['paid', 'partially_refunded', 'refunded']] }, '$total', 0] } },
          refunded: { $sum: '$refundedAmount' },
          tax: { $sum: { $cond: [{ $in: ['$status', ['paid', 'partially_refunded', 'refunded']] }, '$tax.total', 0] } },
          paidCount: { $sum: { $cond: [{ $in: ['$status', ['paid', 'partially_refunded', 'refunded']] }, 1, 0] } },
          failedCount: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
          pendingCount: { $sum: { $cond: [{ $eq: ['$status', 'created'] }, 1, 0] } },
        },
      },
    ]),
  ]);
  const s = summary[0] || { collected: 0, refunded: 0, tax: 0, paidCount: 0, failedCount: 0, pendingCount: 0 };
  delete s._id;
  return { items: items.map(toItem), total, summary: { ...s, net: Math.round((s.collected - s.refunded) * 100) / 100 } };
}

export async function getPayment(id) {
  const p = await PlanPayment.findById(id).lean();
  if (!p) throw ApiError.notFound('Payment not found');
  const company = await Company.findById(p.companyId).select('name email status').lean();
  return { ...toItem(p), company: company ? { id: String(company._id), name: company.name, email: company.email, status: company.status } : null };
}

const csvCell = (v) => {
  const s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export async function exportPaymentsCsv(q) {
  const items = await PlanPayment.find(buildFilter(q)).sort({ createdAt: -1 }).limit(20_000).lean();
  const header = ['Date', 'Receipt', 'Company', 'GSTIN', 'State', 'Plan', 'Cycle', 'Kind', 'Amount', 'Credit', 'Discount', 'Coupon', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total', 'Refunded', 'Status', 'Provider', 'Order ID', 'Payment ID'];
  const rows = items.map((p) => [
    p.paidAt || p.createdAt, p.receiptNo, p.billTo?.name, p.billTo?.gstin, p.billTo?.state, p.planName, p.billingCycle, p.kind,
    p.amount, p.credit, p.discount, p.couponCode, p.taxableAmount, p.tax?.cgst, p.tax?.sgst, p.tax?.igst, p.total, p.refundedAmount,
    p.status, p.provider, p.providerOrderId, p.providerPaymentId,
  ]);
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export const paymentItem = toItem;
