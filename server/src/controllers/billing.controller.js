import { env } from '../config/env.js';
import * as billing from '../services/billing/billing.service.js';
import * as adminPayments from '../services/billing/payments.admin.service.js';
import { renderReceipt } from '../services/billing/receipt.service.js';
import { getProvider } from '../services/billing/providers/index.js';
import { PlanPayment } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { sendCsv } from '../utils/csv.js';
import { ok } from '../utils/response.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { audit } from '../services/audit.service.js';
import { updateFirmDetails } from '../services/firm.service.js';
import { settings } from '../services/settings.service.js';

/* ---------- company (owner) ---------- */

export const state = async (req, res) => ok(res, await billing.getState(req));
export const quote = async (req, res) => ok(res, await billing.buildQuote(req, req.body));
export const checkout = async (req, res) => ok(res, await billing.checkout(req, req.body), { message: 'Order created' });
export const verify = async (req, res) => ok(res, await billing.verify(req, req.body), { message: 'Payment successful. Your plan is active.' });
export const trial = async (req, res) => ok(res, await billing.startTrial(req, req.body), { message: 'Free trial started' });
export const scheduleChange = async (req, res) => ok(res, await billing.scheduleChange(req, req.body), { message: 'Plan change scheduled for the end of your current period' });
export const clearChange = async (req, res) => ok(res, await billing.clearScheduledChange(req), { message: 'Scheduled change cancelled' });
export const cancel = async (req, res) => ok(res, await billing.setCancelAtPeriodEnd(req, true), { message: 'Your plan will end at the end of the current period' });
export const resume = async (req, res) => ok(res, await billing.setCancelAtPeriodEnd(req, false), { message: 'Your plan will continue' });

export const updateDetails = async (req, res) => {
  await updateFirmDetails(req, req.body);
  ok(res, await billing.getState(req), { message: 'Billing details saved' });
};

export const myPayments = async (req, res) => {
  const q = parseListQuery(req.query);
  const filter = { status: { $ne: 'created' } }; // tenant-scoped
  const [items, total] = await Promise.all([
    PlanPayment.find(filter).sort({ createdAt: -1 }).skip(q.skip).limit(q.limit).lean(),
    PlanPayment.countDocuments(filter),
  ]);
  ok(res, items.map(adminPayments.paymentItem), { meta: pageMeta(q, total) });
};

async function sendReceipt(res, payment) {
  if (!payment || !payment.receiptNo) throw ApiError.notFound('Receipt not available');
  const pdf = await renderReceipt(payment);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${payment.receiptNo.replace(/[^\w-]+/g, '_')}.pdf"`);
  res.send(pdf);
}

/** Tenant plugin scopes this to the caller's company (admins are unscoped). */
export const receipt = async (req, res) => sendReceipt(res, await PlanPayment.findById(req.params.id).lean());

/** Dev only: complete a mock checkout as if the customer paid. */
export const mockPay = async (req, res) => {
  if (settings().payments.provider !== 'mock' || env.isProd) throw ApiError.notFound('Not available');
  const payment = await PlanPayment.findOne({ _id: req.body.paymentId, status: 'created', provider: 'mock' });
  if (!payment) throw ApiError.notFound('Pending payment not found');
  if (req.body.fail) {
    payment.status = 'failed';
    payment.failureReason = 'Payment declined (simulated)';
    await payment.save();
    throw ApiError.badRequest('Payment declined (simulated)', { code: 'PAYMENT_FAILED' });
  }
  const sim = getProvider('mock').simulatePayment(payment.providerOrderId);
  ok(res, { paymentId: String(payment._id), orderId: sim.orderId, providerPaymentId: sim.paymentId, signature: sim.signature });
};

/* ---------- webhooks ---------- */

export const webhook = (providerName, signatureHeader) => async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  const result = await billing.handleWebhook(providerName, raw, req.get(signatureHeader));
  res.json({ success: true, data: result, message: 'OK' });
};

/* ---------- admin ---------- */

const adminFilters = (req) => {
  const s = (k) => (typeof req.query[k] === 'string' ? req.query[k] : undefined);
  return { status: s('status'), companyId: s('companyId'), planId: s('planId'), from: s('from'), to: s('to'), search: s('search'), kind: s('kind') };
};

export const adminList = async (req, res) => {
  const q = { ...parseListQuery(req.query, { allowedSort: ['createdAt', 'total', 'paidAt'], defaultSort: '-createdAt' }), ...adminFilters(req) };
  const { items, total, summary } = await adminPayments.listPayments(q);
  ok(res, items, { meta: { ...pageMeta(q, total), summary } });
};

export const adminGet = async (req, res) => ok(res, await adminPayments.getPayment(req.params.id));

export const adminExport = async (req, res) => {
  const csv = await adminPayments.exportPaymentsCsv(adminFilters(req));
  await audit(req, 'payments.exported');
  sendCsv(res, 'plan-payments', csv);
};

export const adminRefund = async (req, res) => {
  await billing.refund(req, req.params.id, req.body);
  ok(res, await adminPayments.getPayment(req.params.id), { message: 'Refund recorded' });
};

export const runJobsNow = async (req, res) => {
  const stats = await billing.runBillingJobs();
  await audit(req, 'billing.jobs_run_manually', { meta: stats });
  ok(res, stats, { message: 'Billing jobs completed' });
};
