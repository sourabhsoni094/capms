import { addDays, AGE_BANDS, documentNumber, feePeriod, invoiceState, invoiceTotals, PAYMENT_MODES, roundMoney } from '@capms/shared';
import { logger } from '../config/logger.js';
import { requestContext } from '../config/context.js';
import { Client, Company, CreditNote, Invoice, InvoicePayment, nextSequence, TimeEntry } from '../models/index.js';
import { accessLevelOf } from '../models/Company.js';
import { ApiError } from '../utils/ApiError.js';
import { dayKey } from '../utils/dateRange.js';
import { escapeRegex } from '../utils/pagination.js';
import { tableWorkbook } from '../utils/workbook.js';
import { audit } from './audit.service.js';
import { guardClient } from './client.service.js';
import { emails, plainDay } from './email.service.js';
import { addressText, firmLogo, firmParty, firmSettings } from './firm.service.js';
import { creditNotePdf, invoicePdf, paymentPdf } from './invoicePdf.service.js';
import { settings } from './settings.service.js';


guardClient(Invoice, 'invoices');

export const today = () => dayKey(new Date(), settings().general.timezone);
const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });
const isId = (v) => /^[a-f\d]{24}$/i.test(v || '');
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');

const rupees = (n) => `INR ${Number(n).toLocaleString('en-IN')}`;

async function load(id, status) {
  const inv = await Invoice.findById(id);
  if (!inv) throw ApiError.notFound('Invoice not found');
  if (status && inv.status !== status) throw ApiError.conflict(status === 'draft' ? 'This invoice is issued already' : 'This invoice is not open', { code: 'INVOICE_STATE' });
  return inv;
}

/** Both sides as they are now. An issued invoice keeps its own copy. */
async function parties(companyId, client) {
  return {
    billFrom: await firmParty(companyId),
    billTo: { name: client.name, address: addressText(client), state: client.state, gstin: client.gstin, pan: client.pan, email: client.email, phone: client.phone },
  };
}

const totalsFor = (lines, billFrom, placeOfSupply) => invoiceTotals(lines, { sameState: billFrom.state === placeOfSupply, taxed: Boolean(billFrom.gstin) });

/* ----------------------------------- view ----------------------------------- */

const listItem = (i) => ({
  id: String(i._id), number: i.number, date: i.date, dueDate: i.dueDate, state: invoiceState(i, today()), total: i.total, balance: i.status === 'draft' ? i.total : i.balance,
  client: i.clientId?.name ? { id: String(i.clientId._id), name: i.clientId.name } : { id: null, name: i.billTo.name },
});
const paymentItem = (p) => ({ id: String(p._id), number: p.number, kind: p.kind, date: p.date, amount: p.amount, tds: p.tds, mode: p.mode, reference: p.reference, notes: p.notes, cancelled: p.cancelled, by: p.createdBy?.name || null });
const creditItem = (c) => ({ id: String(c._id), number: c.number, date: c.date, reason: c.reason, total: c.total, lines: c.lines.map(({ index, amount }) => ({ index, amount })) });

export async function getInvoice(id) {
  const inv = await Invoice.findById(id).populate('clientId').populate('createdBy', 'name').lean();
  if (!inv) throw ApiError.notFound('Invoice not found');
  const client = inv.clientId;
  if (inv.status === 'draft' && client) Object.assign(inv, await parties(inv.companyId, client));
  const [payments, creditNotes] = await Promise.all([
    InvoicePayment.find({ invoiceId: id }).sort({ date: 1, createdAt: 1 }).populate('createdBy', 'name').lean(),
    CreditNote.find({ invoiceId: id }).sort({ createdAt: 1 }).lean(),
  ]);
  const KEEP = ['number', 'status', 'date', 'dueDate', 'placeOfSupply', 'taxable', 'cgst', 'sgst', 'igst', 'roundOff', 'total', 'paid', 'tds', 'credited', 'balance', 'notes', 'terms', 'billFrom', 'billTo', 'issuedAt', 'emailedAt', 'emailedTo', 'cancelReason'];
  return {
    ...Object.fromEntries(KEEP.map((k) => [k, inv[k]])), id: String(inv._id), state: invoiceState(inv, today()), today: today(), client: { id: client ? String(client._id) : null, name: client?.name || inv.billTo.name, email: client?.email || '' },
    lines: inv.lines.map((l) => ({ ...l, timeEntryIds: l.timeEntryIds.map(String) })), createdBy: inv.createdBy?.name || null, payments: payments.map(paymentItem), creditNotes: creditNotes.map(creditItem),
  };
}

function filterFrom({ state, clientId, from, to, search }) {
  const now = today();
  const open = { status: 'issued', balance: { $gt: 0 } };
  const filter = {
    draft: { status: 'draft' }, cancelled: { status: 'cancelled' }, paid: { status: 'issued', balance: { $lte: 0 } }, overdue: { ...open, dueDate: { $lt: now } },
    // Both of these read as "still to come": overdue ones have their own filter.
    unpaid: { ...open, dueDate: { $gte: now }, $expr: { $gte: ['$balance', '$total'] } }, part: { ...open, dueDate: { $gte: now }, $expr: { $lt: ['$balance', '$total'] } },
    open,
  }[state] || {};
  if (isId(clientId)) filter.clientId = clientId;
  const date = { ...(isDay(from) && { $gte: from }), ...(isDay(to) && { $lte: to }) };
  if (Object.keys(date).length) filter.date = date;
  if (search) {
    const rx = new RegExp(escapeRegex(String(search).slice(0, 100)), 'i');
    filter.$or = [{ number: rx }, { 'billTo.name': rx }];
  }
  return filter;
}

export async function listInvoices({ skip, limit, sort, ...filters }) {
  const filter = filterFrom(filters);
  const [items, total] = await Promise.all([
    Invoice.find(filter).sort({ ...sort, _id: -1 }).skip(skip).limit(limit).select('-lines').populate('clientId', 'name').lean(),
    Invoice.countDocuments(filter),
  ]);
  return { items: items.map(listItem), total };
}

/** Headline figures: what is owed now, and what this month brought. */
export async function invoiceSummary() {
  const now = today();
  const month = { $gte: `${now.slice(0, 7)}-01`, $lte: now };
  const sum = async (Model, match, field) => roundMoney((await Model.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: field } } }]))[0]?.n || 0);
  const open = { status: 'issued', balance: { $gt: 0 } };
  const [outstanding, overdue, billed, credited, received, refunded, drafts] = await Promise.all([
    sum(Invoice, open, '$balance'),
    sum(Invoice, { ...open, dueDate: { $lt: now } }, '$balance'),
    sum(Invoice, { status: 'issued', date: month }, '$taxable'),
    sum(CreditNote, { date: month }, '$taxable'),
    sum(InvoicePayment, { kind: 'payment', cancelled: false, date: month }, '$amount'),
    sum(InvoicePayment, { kind: 'refund', cancelled: false, date: month }, '$amount'),
    Invoice.countDocuments({ status: 'draft' }),
  ]);
  return { outstanding, overdue, billedThisMonth: roundMoney(billed - credited), receivedThisMonth: roundMoney(received - refunded), drafts };
}

export async function listPayments({ skip, limit, clientId, from, to }) {
  const { clientId: client, date } = filterFrom({ clientId, from, to });
  const filter = { ...(client && { clientId: client }), ...(date && { date }) };
  const [items, total] = await Promise.all([
    InvoicePayment.find(filter).sort({ date: -1, _id: -1 }).skip(skip).limit(limit).populate('clientId', 'name').populate('invoiceId', 'number').populate('createdBy', 'name').lean(),
    InvoicePayment.countDocuments(filter),
  ]);
  return { items: items.map((p) => ({ ...paymentItem(p), client: p.clientId?.name || '-', invoice: { id: String(p.invoiceId?._id), number: p.invoiceId?.number } })), total };
}

/* ---------------------------------- drafts ---------------------------------- */

const billedPeriods = async (clientId, exceptId) => {
  const invoices = await Invoice.find({ clientId, status: { $ne: 'cancelled' }, _id: { $ne: exceptId } }).select('lines.service lines.period').lean();
  return new Set(invoices.flatMap((i) => i.lines.filter((l) => l.service).map((l) => `${l.service}|${l.period}`)));
};

/** Billable hours nobody has billed yet, or that are on this draft. */
const unbilled = (clientId, exceptId = null) => ({ clientId, approved: true, billable: true, invoiceId: exceptId ? { $in: [null, exceptId] } : null });

/** What a new invoice starts with. */
export async function invoiceDefaults(companyId) {
  const [company, { invoice }] = await Promise.all([Company.findById(companyId).lean(), firmSettings(companyId)]);
  const { dueDays, sacCode, hourlyRate, terms } = invoice;
  return { today: today(), dueDays, sacCode, hourlyRate, terms, firmState: company.address?.state || '', taxed: Boolean(company.gstin) };
}

/** What could go on an invoice for a client: its fees for the period of `date`, and its unbilled hours. */
export async function suggestLines(clientId, date, invoiceId) {
  const client = await Client.findById(clientId).lean();
  if (!client) throw ApiError.notFound('Client not found');
  const except = isId(invoiceId) ? invoiceId : null;
  const [billed, entries, { billFrom }] = await Promise.all([
    billedPeriods(client._id, except),
    TimeEntry.find(unbilled(client._id, except)).sort({ date: 1 }).populate('userId', 'name').populate('taskId', 'title').lean(),
    parties(client.companyId, client),
  ]);
  const groups = new Map();
  for (const e of entries) {
    const key = `${e.userId?._id}|${e.taskId?._id || ''}`;
    if (!groups.has(key)) groups.set(key, { key, person: e.userId?.name || 'Someone who has left', task: e.taskId?.title || '', minutes: 0, from: e.date, to: e.date, timeEntryIds: [] });
    const g = groups.get(key);
    g.minutes += e.minutes;
    g.to = e.date;
    g.timeEntryIds.push(String(e._id));
  }
  return {
    placeOfSupply: client.state || billFrom.state,
    services: client.services.map((s) => {
      const period = feePeriod(s.cycle, date);
      return { name: s.name, fee: s.fee, cycle: s.cycle, period: period.key, label: [s.name, period.label].filter(Boolean).join(', '), billed: billed.has(`${s.name}|${period.key}`) };
    }),
    hours: [...groups.values()].map(({ minutes, ...g }) => ({ ...g, hours: roundMoney(minutes / 60) })),
  };
}

/** Put these hours on a draft and let go of any others it had. Fails if someone else billed one of them. */
async function claimHours(inv) {
  const ids = [...new Set(inv.lines.flatMap((l) => l.timeEntryIds.map(String)))];
  await TimeEntry.updateMany({ invoiceId: inv._id, _id: { $nin: ids } }, { invoiceId: null });
  if (!ids.length) return;
  await TimeEntry.updateMany({ ...unbilled(inv.clientId, inv._id), _id: { $in: ids } }, { invoiceId: inv._id });
  if ((await TimeEntry.countDocuments({ invoiceId: inv._id, _id: { $in: ids } })) !== ids.length) {
    throw ApiError.conflict('Some of these hours are no longer free to bill. Take them off and add them again', { code: 'HOURS_TAKEN' });
  }
}
const releaseHours = (invoiceId) => TimeEntry.updateMany({ invoiceId }, { invoiceId: null });

async function fill(inv, body) {
  const client = await Client.findById(body.clientId).lean();
  if (!client) throw invalid('clientId', 'Choose a client from the list');
  const { billFrom, billTo } = await parties(inv.companyId, client);
  inv.set({ ...body, ...totalsFor(body.lines, billFrom, body.placeOfSupply), billTo });
  inv.balance = inv.total;
}

export async function createDraft(req, body) {
  const inv = new Invoice({ companyId: req.user.companyId, createdBy: req.user._id });
  await fill(inv, body);
  try {
    await claimHours(inv);
    await inv.save();
  } catch (err) {
    await releaseHours(inv._id);
    throw err;
  }
  return getInvoice(inv._id);
}

export async function updateDraft(req, id, body) {
  const inv = await load(id, 'draft');
  await fill(inv, body);
  await claimHours(inv);
  inv.updatedBy = req.user._id;
  await inv.save();
  return getInvoice(id);
}

export async function deleteDraft(req, id) {
  const inv = await load(id, 'draft');
  const { deletedCount } = await Invoice.deleteOne({ _id: inv._id, status: 'draft' });
  if (!deletedCount) throw ApiError.conflict('This invoice is issued already', { code: 'INVOICE_STATE' });
  await releaseHours(inv._id);
}

/** One draft per client for every fee of this cycle that is not billed for the period yet. */
export async function createFeeDrafts(req, { cycle, date }) {
  const { companyId, _id } = req.user;
  const { invoice: rules } = await firmSettings(companyId);
  const clients = await Client.find({ status: 'active', 'services.cycle': cycle }).sort({ name: 1 }).lean();
  let created = 0;
  for (const client of clients) {
    const billed = await billedPeriods(client._id);
    const period = feePeriod(cycle, date);
    const due = client.services.filter((s) => s.cycle === cycle && s.fee > 0 && !billed.has(`${s.name}|${period.key}`));
    if (!due.length) continue;
    const inv = new Invoice({ companyId, createdBy: _id });
    const { billFrom } = await parties(companyId, client);
    const lines = due.map((s) => ({ description: `${s.name}, ${period.label}`, sac: rules.sacCode, quantity: 1, rate: s.fee, gstRate: 18, service: s.name, period: period.key, timeEntryIds: [] }));
    await fill(inv, { clientId: client._id, date, dueDate: addDays(date, rules.dueDays), placeOfSupply: client.state || billFrom.state, lines, notes: '', terms: rules.terms });
    await inv.save();
    created += 1;
  }
  return { created, skipped: clients.length - created };
}

/* ---------------------------------- issuing ---------------------------------- */

export async function issueInvoice(req, id, { email }) {
  const draft = await load(id, 'draft');
  const { companyId } = req.user;
  const client = await Client.findById(draft.clientId).lean();
  const { billFrom, billTo } = await parties(companyId, client);
  if (draft.date > today()) throw ApiError.badRequest('The invoice date has not come yet', { code: 'FUTURE_DATE' });
  if (billFrom.gstin && !billFrom.state) throw ApiError.badRequest("Add your firm's state in Settings first, so the right GST is charged", { code: 'FIRM_STATE_MISSING' });
  if (email && !billTo.email) throw ApiError.badRequest('This client has no email address', { code: 'NO_CLIENT_EMAIL' });
  const { invoice: rules } = await firmSettings(companyId);
  const { accountName, accountNumber, ifsc, bankName, upiId, prefix } = rules;
  const totals = totalsFor(draft.toObject().lines, billFrom, draft.placeOfSupply);
  if (totals.total <= 0) throw ApiError.badRequest('The total is zero', { code: 'EMPTY_INVOICE' });

  // Whoever turns the draft over first gets the number, so a double click cannot use up two.
  const claimed = await Invoice.findOneAndUpdate({ _id: id, status: 'draft' }, { status: 'issued' });
  if (!claimed) throw ApiError.conflict('This invoice is issued already', { code: 'INVOICE_STATE' });
  try {
    const number = await newNumber('invoice', prefix, companyId, draft.date);
    await Invoice.updateOne({ _id: id }, { number, ...totals, balance: totals.total, billFrom, billTo, bank: { accountName, accountNumber, ifsc, bankName, upiId }, issuedAt: new Date(), updatedBy: req.user._id });
    await audit(req, 'invoice.issued', { entity: 'Invoice', entityId: id, meta: { number, client: billTo.name, total: totals.total } });
  } catch (err) {
    await Invoice.updateOne({ _id: id, number: '' }, { status: 'draft' });
    throw err;
  }
  let emailed = null;
  if (email) emailed = await sendInvoice(req, id, { to: billTo.email, message: '' }).then(() => true, () => false);
  return { invoice: await getInvoice(id), emailed };
}

/** Next number of a series, which starts again each financial year. */
async function newNumber(series, prefix, companyId, day) {
  const year = documentNumber('', day, 0).slice(1, 6);
  return documentNumber(prefix, day, await nextSequence(`${series}:${companyId}:${year}`));
}

export async function cancelInvoice(req, id, { reason }) {
  const inv = await load(id, 'issued');
  if (inv.paid || inv.tds || inv.credited) throw ApiError.conflict('This invoice has payments or credit notes. Use a credit note instead', { code: 'INVOICE_HAS_PAYMENTS' });
  await Invoice.updateOne({ _id: id }, { status: 'cancelled', balance: 0, cancelReason: reason, updatedBy: req.user._id });
  await releaseHours(inv._id);
  await audit(req, 'invoice.cancelled', { entity: 'Invoice', entityId: id, meta: { number: inv.number, client: inv.billTo.name, reason } });
  return getInvoice(id);
}

/* ------------------------------ PDFs and emails ------------------------------ */


const fileName = (label, number) => `${label}-${(number || 'draft').replace(/\W+/g, '-')}.pdf`;

export async function getPdf(id) {
  const inv = await Invoice.findById(id).lean();
  if (!inv) throw ApiError.notFound('Invoice not found');
  if (inv.status === 'draft') Object.assign(inv, await parties(inv.companyId, await Client.findById(inv.clientId).lean()));
  return { name: fileName('invoice', inv.number), buffer: await invoicePdf(inv, await firmLogo(inv.companyId)) };
}

async function childPdf(Model, id, childId, label, render) {
  const [inv, child] = await Promise.all([Invoice.findById(id).lean(), Model.findOne({ _id: childId, invoiceId: id }).lean()]);
  if (!inv || !child) throw ApiError.notFound(`${label} not found`);
  return { name: fileName(label.toLowerCase().replace(' ', '-'), child.number), buffer: await render(child, inv, await firmLogo(inv.companyId)) };
}
export const getPaymentPdf = (id, paymentId) => childPdf(InvoicePayment, id, paymentId, 'Receipt', paymentPdf);
export const getCreditNotePdf = (id, noteId) => childPdf(CreditNote, id, noteId, 'Credit note', creditNotePdf);

const mailFor = (inv, pdf, over) => ({
  firm: inv.billFrom.name, replyTo: inv.billFrom.email, client: inv.billTo.name, number: inv.number, total: rupees(inv.total), balance: rupees(inv.balance), dueDate: inv.dueDate,
  attachments: [{ filename: pdf.name, content: pdf.buffer, contentType: 'application/pdf' }], ...over,
});

/** Send it to the client. Once it is overdue the email is a reminder. */
export async function sendInvoice(req, id, { to, message }) {
  const inv = await load(id, 'issued');
  const reminder = invoiceState(inv, today()) === 'overdue';
  try {
    await emails.invoice(mailFor(inv, await getPdf(id), { to, message, reminder }));
  } catch (err) {
    logger.error({ err }, 'invoice email failed');
    throw new ApiError(502, 'The email could not be sent. Please try again', { code: 'EMAIL_FAILED' });
  }
  await Invoice.updateOne({ _id: id }, { emailedAt: new Date(), emailedTo: to, ...(reminder && { remindedOn: today() }) });
  await audit(req, 'invoice.emailed', { entity: 'Invoice', entityId: id, meta: { number: inv.number, to, reminder } });
  return getInvoice(id);
}

/** Remind clients of overdue invoices, for firms that asked for it. Runs daily. */
export async function remindClients() {
  const stats = { sent: 0 };
  const now = today();
  const companies = await Company.find({ status: 'active', modules: 'billing' }).lean();
  for (const company of companies.filter((c) => accessLevelOf(c) === 'full')) {
    await requestContext.runAsTenant(company._id, async () => {
      const { reminderDays } = (await firmSettings(company._id)).invoice;
      if (!reminderDays) return;
      const limit = addDays(now, -reminderDays);
      const due = await Invoice.find({ status: 'issued', balance: { $gt: 0 }, dueDate: { $lte: limit }, remindedOn: { $lte: limit }, 'billTo.email': { $ne: '' } }).lean();
      for (const inv of due) {
        try {
          await emails.invoice(mailFor(inv, await getPdf(inv._id), { to: inv.emailedTo || inv.billTo.email, reminder: true }));
          await Invoice.updateOne({ _id: inv._id }, { remindedOn: now });
          stats.sent += 1;
        } catch (err) {
          logger.error({ err, invoice: String(inv._id) }, 'invoice reminder failed');
        }
      }
    });
  }
  return stats;
}

/* ------------------------- payments and credit notes ------------------------- */

/** Work out what is paid and owed again from the records themselves. */
async function settle(id) {
  const [inv, payments, notes] = await Promise.all([Invoice.findById(id), InvoicePayment.find({ invoiceId: id, cancelled: false }).lean(), CreditNote.find({ invoiceId: id }).lean()]);
  const sum = (list, get) => roundMoney(list.reduce((n, x) => n + get(x), 0));
  inv.paid = sum(payments, (p) => (p.kind === 'refund' ? -p.amount : p.amount));
  inv.tds = sum(payments, (p) => p.tds);
  inv.credited = sum(notes, (n) => n.total);
  inv.balance = roundMoney(inv.total - inv.paid - inv.tds - inv.credited);
  await inv.save();
  return inv;
}

export async function addPayment(req, id, body) {
  const inv = await load(id, 'issued');
  if (body.date > today()) throw invalid('date', 'This day has not come yet');
  if (body.date < inv.date) throw invalid('date', 'This is before the invoice');
  const refund = body.kind === 'refund';
  const most = refund ? Math.max(0, -inv.balance) : Math.max(0, inv.balance);
  if (roundMoney(body.amount + body.tds) > most) throw invalid('amount', refund ? `Only ${rupees(most)} is owed back` : `Only ${rupees(most)} is still to be paid`);
  const { companyId, _id } = req.user;
  const payment = await InvoicePayment.create({ ...body, companyId, createdBy: _id, invoiceId: id, clientId: inv.clientId, number: await newNumber(refund ? 'invoice-refund' : 'invoice-receipt', refund ? 'RF' : 'RC', companyId, body.date) });
  await settle(id);
  await audit(req, refund ? 'invoice.refunded' : 'invoice.paid', { entity: 'Invoice', entityId: id, meta: { number: inv.number, client: inv.billTo.name, receipt: payment.number, amount: body.amount, tds: body.tds } });
  return getInvoice(id);
}

export async function cancelPayment(req, id, paymentId) {
  const inv = await load(id, 'issued');
  const payment = await InvoicePayment.findOneAndUpdate({ _id: paymentId, invoiceId: id, cancelled: false }, { cancelled: true });
  if (!payment) throw ApiError.notFound('Payment not found');
  await settle(id);
  await audit(req, 'invoice.payment_cancelled', { entity: 'Invoice', entityId: id, meta: { number: inv.number, client: inv.billTo.name, receipt: payment.number, amount: payment.amount } });
  return getInvoice(id);
}

/** Take some or all of an issued invoice back. `amounts` go with the invoice's lines, before GST. */
export async function addCreditNote(req, id, { amounts, date, reason, releaseHours: free }) {
  const inv = await load(id, 'issued');
  if (date > today()) throw invalid('date', 'This day has not come yet');
  if (date < inv.date) throw invalid('date', 'This is before the invoice');
  const earlier = (await CreditNote.find({ invoiceId: id }).lean()).flatMap((n) => n.lines);
  const left = inv.lines.map((l, i) => roundMoney(l.amount - earlier.filter((e) => e.index === i).reduce((n, e) => n + e.amount, 0)));
  if (amounts.length !== left.length) throw invalid('amounts', 'The invoice has changed. Open it again');
  amounts.forEach((a, i) => {
    if (a > left[i]) throw invalid(`amounts.${i}`, `At most ${left[i]}`);
  });
  const lines = inv.lines.map((l, index) => ({ index, description: l.description, sac: l.sac, gstRate: l.gstRate, amount: amounts[index] })).filter((l) => l.amount > 0);
  if (!lines.length) throw invalid('amounts', 'Enter an amount on at least one line');
  const totals = totalsFor(lines, inv.billFrom, inv.placeOfSupply);
  const all = amounts.every((a, i) => a === left[i]);
  const rest = roundMoney(inv.total - inv.credited);
  // Rounding each part must not leave a stray rupee, or take more than was billed.
  const total = all ? rest : Math.min(totals.total, rest);
  Object.assign(totals, { total, roundOff: roundMoney(total - totals.taxable - totals.cgst - totals.sgst - totals.igst) });
  const { companyId, _id } = req.user;
  const credit = await CreditNote.create({ ...totals, companyId, createdBy: _id, invoiceId: id, clientId: inv.clientId, date, reason, number: await newNumber('invoice-credit', 'CN', companyId, date) });
  await settle(id);
  if (all && free) await releaseHours(inv._id);
  await audit(req, 'invoice.credited', { entity: 'Invoice', entityId: id, meta: { number: inv.number, client: inv.billTo.name, creditNote: credit.number, amount: credit.total, reason } });
  return getInvoice(id);
}

/* ---------------------------------- reports ---------------------------------- */

const bandOf = (dueDate, now) => {
  const days = Math.round((Date.parse(now) - Date.parse(dueDate)) / 86_400_000);
  return days <= 0 ? 'notDue' : days <= 30 ? 'd30' : days <= 60 ? 'd60' : days <= 90 ? 'd90' : 'older';
};

/** What each client owes today, by how late it is. */
export async function ageing() {
  const now = today();
  const bands = Object.keys(AGE_BANDS);
  const empty = () => Object.fromEntries([...bands, 'total'].map((b) => [b, 0]));
  const open = await Invoice.find({ status: 'issued', balance: { $gt: 0 } }).select('clientId billTo.name dueDate balance').populate('clientId', 'name').lean();
  const rows = new Map();
  const total = empty();
  for (const inv of open) {
    const id = String(inv.clientId?._id || inv.billTo.name);
    if (!rows.has(id)) rows.set(id, { id, name: inv.clientId?.name || inv.billTo.name, invoices: 0, ...empty() });
    const row = rows.get(id);
    row.invoices += 1;
    for (const r of [row, total]) for (const k of [bandOf(inv.dueDate, now), 'total']) r[k] = roundMoney(r[k] + inv.balance);
  }
  return { date: now, rows: [...rows.values()].sort((a, b) => b.total - a.total), total };
}

export async function exportAgeing(req) {
  const { date, rows, total } = await ageing();
  const columns = [{ label: 'Client', width: 36, value: (r) => r.name }, ...Object.entries({ ...AGE_BANDS, total: 'Total' }).map(([k, label]) => ({ label, money: true, value: (r) => r[k] }))];
  await audit(req, 'invoices.exported', { meta: { report: 'ageing' } });
  return tableWorkbook({ title: `Outstanding on ${plainDay(date)}`, columns, rows, total: columns.map((c) => c.value({ name: 'Total', ...total })) });
}

/** Issued invoices and credit notes with their tax, for the GST return. */
export async function exportRegister(req, { from, to }) {
  const range = { date: { $gte: from, $lte: to } };
  const [invoices, notes] = await Promise.all([Invoice.find({ ...range, status: { $ne: 'draft' } }).lean(), CreditNote.find(range).populate('invoiceId', 'number billTo placeOfSupply').lean()]);
  const rows = [
    ...invoices.map((i) => ({ ...i, type: i.status === 'cancelled' ? 'Cancelled invoice' : 'Invoice', sign: i.status === 'cancelled' ? 0 : 1 })),
    ...notes.map((n) => ({ ...n, type: 'Credit note', sign: -1, against: n.invoiceId?.number, billTo: n.invoiceId?.billTo || {}, placeOfSupply: n.invoiceId?.placeOfSupply })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  const money = ['taxable', 'cgst', 'sgst', 'igst', 'roundOff', 'total'];
  const labels = { taxable: 'Taxable value', cgst: 'CGST', sgst: 'SGST / UTGST', igst: 'IGST', roundOff: 'Round off', total: 'Total' };
  const columns = [
    { label: 'Type', width: 18, value: (r) => r.type },
    { label: 'Number', width: 18, value: (r) => r.number },
    { label: 'Date', value: (r) => plainDay(r.date) },
    { label: 'Against', width: 18, value: (r) => r.against },
    { label: 'Client', width: 34, value: (r) => r.billTo.name },
    { label: 'GSTIN', width: 20, value: (r) => r.billTo.gstin },
    { label: 'Place of supply', width: 18, value: (r) => r.placeOfSupply },
    ...money.map((k) => ({ label: labels[k], money: true, value: (r) => roundMoney(r.sign * r[k]) })),
  ];
  await audit(req, 'invoices.exported', { meta: { report: 'register', from, to } });
  const sums = money.map((k) => roundMoney(rows.reduce((n, r) => n + r.sign * r[k], 0)));
  return tableWorkbook({ title: `Invoices and credit notes, ${plainDay(from)} to ${plainDay(to)}`, columns, rows, total: ['Total', '', '', '', '', '', '', ...sums] });
}

export async function exportPayments(req, { from, to }) {
  const payments = await InvoicePayment.find({ cancelled: false, date: { $gte: from, $lte: to } }).sort({ date: 1, _id: 1 }).populate('clientId', 'name').populate('invoiceId', 'number').lean();
  const sign = (p) => (p.kind === 'refund' ? -1 : 1);
  const columns = [
    { label: 'Number', width: 18, value: (p) => p.number },
    { label: 'Date', value: (p) => plainDay(p.date) },
    { label: 'Client', width: 34, value: (p) => p.clientId?.name },
    { label: 'Invoice', width: 18, value: (p) => p.invoiceId?.number },
    { label: 'Paid by', value: (p) => PAYMENT_MODES[p.mode] },
    { label: 'Reference', width: 22, value: (p) => p.reference },
    { label: 'TDS', money: true, value: (p) => p.tds },
    { label: 'Amount', money: true, value: (p) => sign(p) * p.amount },
  ];
  await audit(req, 'invoices.exported', { meta: { report: 'payments', from, to } });
  const sum = (get) => roundMoney(payments.reduce((n, p) => n + get(p), 0));
  return tableWorkbook({ title: `Payments, ${plainDay(from)} to ${plainDay(to)}`, columns, rows: payments, total: ['Total', '', '', '', '', '', sum((p) => p.tds), sum((p) => sign(p) * p.amount)] });
}
