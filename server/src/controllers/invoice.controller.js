import * as invoices from '../services/invoice.service.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { created, ok } from '../utils/response.js';
import { sendXlsx } from '../utils/workbook.js';

const filtersOf = (query) => Object.fromEntries(['state', 'clientId', 'from', 'to', 'search'].map((k) => [k, typeof query[k] === 'string' ? query[k] : undefined]));
const sendPdf = (res, { name, buffer }) => {
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}"` });
  res.send(buffer);
};

export const list = async (req, res) => {
  const q = parseListQuery(req.query, { allowedSort: ['date', 'dueDate', 'total', 'balance'], defaultSort: '-date' });
  const { items, total } = await invoices.listInvoices({ ...q, ...filtersOf(req.query) });
  ok(res, items, { meta: pageMeta(q, total) });
};
export const summary = async (_req, res) => ok(res, await invoices.invoiceSummary());
export const defaults = async (req, res) => ok(res, await invoices.invoiceDefaults(req.user.companyId));
export const suggest = async (req, res) => ok(res, await invoices.suggestLines(req.query.clientId, req.query.date, req.query.invoiceId));
export const get = async (req, res) => ok(res, await invoices.getInvoice(req.params.id));
export const create = async (req, res) => created(res, await invoices.createDraft(req, req.body), 'Draft saved');
export const update = async (req, res) => ok(res, await invoices.updateDraft(req, req.params.id, req.body), { message: 'Draft saved' });
export const remove = async (req, res) => {
  await invoices.deleteDraft(req, req.params.id);
  ok(res, null, { message: 'Draft deleted' });
};
export const feeDrafts = async (req, res) => {
  const { created: n, skipped } = await invoices.createFeeDrafts(req, req.body);
  created(res, { created: n, skipped }, n ? `${n} draft${n === 1 ? '' : 's'} made` : 'Everything is billed for this period already');
};
export const issue = async (req, res) => {
  const { invoice, emailed } = await invoices.issueInvoice(req, req.params.id, req.body);
  ok(res, invoice, { message: `Invoice ${invoice.number} issued${emailed ? ' and emailed' : emailed === false ? ', but the email could not be sent' : ''}` });
};
export const email = async (req, res) => ok(res, await invoices.sendInvoice(req, req.params.id, req.body), { message: `Sent to ${req.body.to}` });
export const cancel = async (req, res) => ok(res, await invoices.cancelInvoice(req, req.params.id, req.body), { message: 'Invoice cancelled' });
export const addPayment = async (req, res) => created(res, await invoices.addPayment(req, req.params.id, req.body), req.body.kind === 'refund' ? 'Refund recorded' : 'Payment recorded');
export const cancelPayment = async (req, res) => ok(res, await invoices.cancelPayment(req, req.params.id, req.params.childId), { message: 'Payment cancelled' });
export const addCreditNote = async (req, res) => created(res, await invoices.addCreditNote(req, req.params.id, req.body), 'Credit note made');
export const pdf = async (req, res) => sendPdf(res, await invoices.getPdf(req.params.id));
export const paymentPdf = async (req, res) => sendPdf(res, await invoices.getPaymentPdf(req.params.id, req.params.childId));
export const creditNotePdf = async (req, res) => sendPdf(res, await invoices.getCreditNotePdf(req.params.id, req.params.childId));
export const payments = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await invoices.listPayments({ ...q, ...filtersOf(req.query) });
  ok(res, items, { meta: pageMeta(q, total) });
};
export const ageing = async (_req, res) => ok(res, await invoices.ageing());
export const exportAgeing = async (req, res) => sendXlsx(res, 'outstanding', await invoices.exportAgeing(req));
const period = ({ from, to }) => `${from}-to-${to}`;
export const exportRegister = async (req, res) => sendXlsx(res, `invoices-${period(req.query)}`, await invoices.exportRegister(req, req.query));
export const exportPayments = async (req, res) => sendXlsx(res, `payments-${period(req.query)}`, await invoices.exportPayments(req, req.query));
