import request from 'supertest';
import { addDays, amountInWords, documentNumber, feePeriod, invoiceState, invoiceTotals } from '@capms/shared';
import { Client, Company, CreditNote, Invoice, InvoicePayment, TimeEntry, User } from '../src/models/index.js';
import { remindClients } from '../src/services/invoice.service.js';
import { dayKey } from '../src/utils/dateRange.js';
import { app, bearer, outbox, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1/invoices${url}`).set(bearer(token)).send(body);
const today = dayKey(new Date(), 'Asia/Kolkata');
let firm;
let clients;
let owner;
let arjun;

const line = (over) => ({ description: 'Bookkeeping', sac: '9982', quantity: 1, rate: 10000, gstRate: 18, ...over });
const body = (over) => ({ clientId: clients[0], date: today, dueDate: addDays(today, 15), placeOfSupply: 'Maharashtra', lines: [line()], notes: '', terms: '', ...over });
const draft = async (over) => (await api('post', '', owner, body(over))).body.data;
const issued = async (over, email = false) => (await api('post', `/${(await draft(over)).id}/issue`, owner, { email })).body.data;
const pay = (id, over) => api('post', `/${id}/payments`, owner, { date: today, amount: 1000, mode: 'bank', ...over });

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  firm = await Company.findOne({ name: 'Sharma & Associates' });
  await unscoped(() => Promise.all([Invoice, InvoicePayment, CreditNote].map((M) => M.deleteMany({}))));
  clients = (await unscoped(() => Client.find({ companyId: firm._id }).sort({ code: 1 }))).map((c) => String(c._id));
  owner = (await signIn('owner@sharma-ca.test')).token;
  arjun = (await signIn('arjun@sharma-ca.test')).token;
});

describe('GST sums', () => {
  const lines = [{ quantity: 2.5, rate: 999.99, gstRate: 18 }, { quantity: 1, rate: 333.33, gstRate: 5 }];
  it('splits the tax inside the state and not outside it', () => {
    const inside = invoiceTotals(lines, { sameState: true });
    expect(inside).toMatchObject({ taxable: 2833.31, cgst: 233.33, sgst: 233.33, igst: 0, total: 3300 });
    expect(inside.taxes).toEqual([{ rate: 18, taxable: 2499.98, cgst: 225, sgst: 225, igst: 0 }, { rate: 5, taxable: 333.33, cgst: 8.33, sgst: 8.33, igst: 0 }]);
    expect(Math.round((inside.taxable + inside.cgst + inside.sgst + inside.roundOff) * 100) / 100).toBe(inside.total);
    expect(invoiceTotals(lines, { sameState: false })).toMatchObject({ cgst: 0, sgst: 0, igst: 466.67, roundOff: 0.02, total: 3300 });
    expect(invoiceTotals(lines, { sameState: true, taxed: false })).toMatchObject({ cgst: 0, igst: 0, total: 2833 });
  });
  it('numbers by financial year in 16 characters, and names fee periods', () => {
    expect([documentNumber('ABCD', '2026-03-31', 1), documentNumber('ABCD', '2026-04-01', 12345)]).toEqual(['ABCD/25-26/00001', 'ABCD/26-27/12345']);
    expect(documentNumber('ABCD', today, 1)).toHaveLength(16);
    expect(['monthly', 'quarterly', 'yearly'].map((c) => feePeriod(c, '2027-01-10').label)).toEqual(['Jan 2027', 'Jan to Mar 2027', 'FY 2026-27']);
  });
  it('writes amounts the Indian way', () => {
    expect(amountInWords(12345678.5)).toBe('Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Fifty Paise Only');
    expect(amountInWords(0)).toBe('Rupees Zero Only');
  });
  it('is overdue the day after the due date', () => {
    const inv = { status: 'issued', total: 100, balance: 100, dueDate: today };
    expect([invoiceState(inv, today), invoiceState(inv, addDays(today, 1)), invoiceState({ ...inv, balance: 40 }, today), invoiceState({ ...inv, balance: 0 }, addDays(today, 9))]).toEqual(['unpaid', 'overdue', 'part', 'paid']);
  });
});

describe('drafts and issuing', () => {
  it('has no number until it is issued, then cannot change', async () => {
    const d = await draft();
    expect(d).toMatchObject({ state: 'draft', number: '', taxable: 10000, cgst: 900, sgst: 900, igst: 0, total: 11800 });
    const edited = await api('put', `/${d.id}`, owner, body({ placeOfSupply: 'Karnataka', lines: [line(), line({ quantity: 2, rate: 500 })] }));
    expect(edited.body.data).toMatchObject({ taxable: 11000, igst: 1980, cgst: 0, total: 12980 });
    const [first, second] = await Promise.all([1, 2].map(() => api('post', `/${d.id}/issue`, owner, {})));
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const { number } = (await api('get', `/${d.id}`, owner)).body.data;
    expect((await issued()).number).not.toBe(number);
    expect((await api('put', `/${d.id}`, owner, body())).body.code).toBe('INVOICE_STATE');
    expect((await api('delete', `/${d.id}`, owner)).body.code).toBe('INVOICE_STATE');
    // The client's details on it stay as they were.
    await unscoped(() => Client.updateOne({ _id: clients[0] }, { name: 'Renamed' }));
    expect((await api('get', `/${d.id}`, owner)).body.data.billTo.name).toBe('Deccan Foods Private Limited');
  });
  it('checks what it is given', async () => {
    const path = async (over) => (await api('post', '', owner, body(over))).body.details?.[0]?.path;
    expect(await path({ dueDate: addDays(today, -1) })).toBe('dueDate');
    expect(await path({ lines: [line({ gstRate: 17 })] })).toBe('lines.0.gstRate');
    expect(await path({ clientId: firm._id })).toBe('clientId');
    expect((await api('post', `/${(await draft({ lines: [line({ rate: 0 })] })).id}/issue`, owner, {})).body.code).toBe('EMPTY_INVOICE');
    expect((await api('post', `/${(await draft({ date: addDays(today, 1) })).id}/issue`, owner, {})).body.code).toBe('FUTURE_DATE');
  });
  it('charges no GST without a GSTIN', async () => {
    await Company.updateOne({ _id: firm._id }, { gstin: '' });
    expect(await draft()).toMatchObject({ taxable: 10000, cgst: 0, igst: 0, total: 10000 });
  });
  it('emails the PDF to the client', async () => {
    const inv = await issued({}, true);
    const mail = outbox.at(-1);
    expect(mail).toMatchObject({ to: 'rohan@deccanfoods.test', subject: `Invoice ${inv.number} from Sharma & Associates` });
    expect(Buffer.from(mail.attachments[0].content, 'base64').subarray(0, 5).toString()).toBe('%PDF-'); // the test transport turns files into base64
    expect(inv.emailedTo).toBe('rohan@deccanfoods.test');
    const pdf = await api('get', `/${inv.id}/pdf`, owner);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const none = await draft({ clientId: clients[3] });
    expect((await api('post', `/${none.id}/issue`, owner, { email: true })).body.code).toBe('NO_CLIENT_EMAIL');
  });
});

describe('hours and fees', () => {
  const suggest = async (id = clients[0], date = today) => (await api('get', `/suggest?clientId=${id}&date=${date}`, owner)).body.data;
  it('bills approved hours once, and frees them again', async () => {
    const { hours } = await suggest();
    expect(hours.length).toBeGreaterThan(0);
    const { timeEntryIds } = hours[0];
    const withHours = { lines: [line({ timeEntryIds })] };
    const inv = await draft(withHours);
    expect((await suggest()).hours.flatMap((g) => g.timeEntryIds)).not.toContain(timeEntryIds[0]);
    expect((await api('post', '', owner, body(withHours))).body.code).toBe('HOURS_TAKEN');
    expect(await unscoped(() => TimeEntry.countDocuments({ invoiceId: inv.id }))).toBe(timeEntryIds.length);
    await api('put', `/${inv.id}`, owner, body());
    expect(await unscoped(() => TimeEntry.countDocuments({ invoiceId: { $ne: null } }))).toBe(0);
    // Hours that are not approved, or of another client, cannot be billed.
    const other = await unscoped(() => TimeEntry.findOne({ companyId: firm._id, clientId: clients[1], billable: true }));
    expect((await api('post', '', owner, body({ lines: [line({ timeEntryIds: [String(other._id)] })] }))).body.code).toBe('HOURS_TAKEN');
    const again = await issued(withHours);
    await api('post', `/${again.id}/cancel`, owner, { reason: 'Wrong client' });
    expect(await unscoped(() => TimeEntry.countDocuments({ invoiceId: { $ne: null } }))).toBe(0);
  });
  it('makes one draft per client for the month, and not twice', async () => {
    const run = async (date = today) => (await api('post', '/fees', owner, { cycle: 'monthly', date })).body.data;
    expect(await run()).toEqual({ created: 3, skipped: 0 });
    expect(await run()).toEqual({ created: 0, skipped: 3 });
    const gst = (await suggest()).services.find((s) => s.name === 'GST return filing');
    expect(gst).toMatchObject({ billed: true, fee: 6000 });
    expect((await suggest(clients[0], addDays(today, 40))).services.find((s) => s.name === 'GST return filing').billed).toBe(false);
    const drafts = (await api('get', '?state=draft', owner)).body.data;
    expect(drafts.map((d) => d.total).sort((a, b) => a - b)).toEqual([5900, 7080, 14160]);
  });
});

describe('payments and credit notes', () => {
  it('settles with part payments and TDS', async () => {
    const { id } = await issued();
    expect((await pay(id, { amount: 12000 })).body.details[0].path).toBe('amount');
    const part = (await pay(id, { amount: 5000 })).body.data;
    expect(part).toMatchObject({ state: 'part', paid: 5000, balance: 6800 });
    const done = (await pay(id, { amount: 5800, tds: 1000 })).body.data;
    expect(done).toMatchObject({ state: 'paid', paid: 10800, tds: 1000, balance: 0 });
    const [a, b] = done.payments;
    expect(a.number).not.toBe(b.number);
    expect((await api('get', `/${id}/payments/${b.id}/pdf`, owner)).headers['content-type']).toBe('application/pdf');
    expect((await api('post', `/${id}/cancel`, owner, { reason: 'Mistake' })).body.code).toBe('INVOICE_HAS_PAYMENTS');
    const back = (await api('post', `/${id}/payments/${b.id}/cancel`, owner)).body.data;
    expect(back).toMatchObject({ balance: 6800, tds: 0 });
    expect((await api('post', `/${id}/payments/${b.id}/cancel`, owner)).status).toBe(404);
    expect((await api('get', '/payments', owner)).body.data).toHaveLength(2);
  });
  it('credits part, then the rest exactly, and refunds what was paid too much', async () => {
    const { id, total } = await issued({ lines: [line({ rate: 1000.4 }), line({ rate: 99.99 })] });
    const credit = (amounts) => api('post', `/${id}/credit-notes`, owner, { date: today, reason: 'Discount', amounts });
    expect((await credit([1000.41, 0])).body.details[0].path).toBe('amounts.0');
    const first = (await credit([500.2, 0])).body.data;
    expect(first.credited).toBe(590);
    await pay(id, { amount: first.balance });
    const rest = (await credit([500.2, 99.99])).body.data;
    expect(rest).toMatchObject({ credited: total, balance: -first.balance, state: 'paid' });
    expect((await credit([0, 0])).status).toBe(400);
    expect((await pay(id, { kind: 'refund', amount: first.balance + 1 })).status).toBe(400);
    expect((await pay(id, { kind: 'refund', amount: first.balance })).body.data.balance).toBe(0);
    expect((await api('get', `/${id}/credit-notes/${rest.creditNotes[0].id}/pdf`, owner)).status).toBe(200);
  });
});

describe('reports', () => {
  it('ages what is owed and exports', async () => {
    const old = addDays(today, -60);
    await issued({ date: old, dueDate: addDays(today, -45) });
    await issued();
    const { rows, total } = (await api('get', '/ageing', owner)).body.data;
    expect(rows).toMatchObject([{ id: clients[0], invoices: 2, notDue: 11800, d30: 0, d60: 11800, total: 23600 }]);
    expect(total.total).toBe(23600);
    expect((await api('get', '/summary', owner)).body.data).toMatchObject({ outstanding: 23600, overdue: 11800, drafts: 0 });
    expect((await api('get', '?state=overdue', owner)).body.data).toHaveLength(1);
    for (const url of ['/ageing/export', `/export?from=${old}&to=${today}`, `/payments/export?from=${old}&to=${today}`]) expect((await api('get', url, owner)).headers['content-type']).toContain('spreadsheet');
  });
  it('reminds clients only when the firm asked for it, every so many days', async () => {
    const { id } = await issued({ date: addDays(today, -30), dueDate: addDays(today, -10) });
    expect(await remindClients()).toEqual({ sent: 0 });
    const url = '/api/v1/firm/settings/invoice';
    const { invoice } = (await request(app).get('/api/v1/firm/settings').set(bearer(owner))).body.data.settings;
    expect((await request(app).put(url).set(bearer(owner)).send({ ...invoice, prefix: 'CN' })).status).toBe(400);
    expect((await request(app).put(url).set(bearer(owner)).send({ ...invoice, reminderDays: 7 })).status).toBe(200);
    expect(await remindClients()).toEqual({ sent: 1 });
    expect(outbox.at(-1).subject).toMatch(/^Payment reminder/);
    expect(await remindClients()).toEqual({ sent: 0 });
    await unscoped(() => Invoice.updateOne({ _id: id }, { remindedOn: addDays(today, -7) }));
    expect(await remindClients()).toEqual({ sent: 1 });
  });
});

it('keeps to permissions and to the firm', async () => {
  const inv = await issued();
  expect((await api('get', '', arjun)).status).toBe(403);
  const accountant = await unscoped(() => User.findOne({ companyId: firm._id, email: 'priya@sharma-ca.test' }));
  const token = (await signIn(accountant.email)).token; // a manager may look, not change
  expect((await api('get', `/${inv.id}`, token)).status).toBe(200);
  expect((await api('post', `/${inv.id}/payments`, token, { date: today, amount: 1, mode: 'upi' })).status).toBe(403);
  const other = (await signIn('owner@iyerpatel.test')).token;
  expect(other).toBeTruthy();
  expect([403, 404]).toContain((await api('get', `/${inv.id}`, other)).status);
  expect((await request(app).delete(`/api/v1/clients/${clients[0]}`).set(bearer(owner))).body.code).toBe('CLIENT_IN_USE');
});
