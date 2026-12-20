import { addDays, documentNumber, invoiceTotals, financialYearOf } from '@capms/shared';
import { CreditNote, Invoice, InvoicePayment, nextSequence } from '../models/index.js';
import { dayKey } from '../utils/dateRange.js';

/** [client, days ago, due in days, lines as [service, amount, cycle], paid part, TDS part]. No date: a draft. */
const INVOICES = [
  [0, 100, 15, [['Statutory audit', 150000]], 1, 0.1],
  [1, 75, 15, [['Bookkeeping', 12000]], 0, 0],
  [2, 40, 15, [['GST return filing', 5000], ['ROC compliance', 18000]], 0.5, 0],
  [0, 3, 15, [['GST return filing', 6000]], 0, 0],
  [3, 0, 15, [['Income tax return', 3500]], null],
];

export async function seedInvoices(company, owner, clients) {
  const today = dayKey(new Date(), 'Asia/Kolkata');
  const own = { companyId: company._id, createdBy: owner._id };
  const state = company.address?.state || '';
  await Promise.all([Invoice, InvoicePayment, CreditNote].map((M) => M.init()));
  const next = async (series, prefix, day) => documentNumber(prefix, day, await nextSequence(`${series}:${company._id}:${financialYearOf(day).slice(2)}`));
  for (const [c, ago, dueIn, items, paid, tds] of INVOICES) {
    const client = clients[c];
    const date = addDays(today, -ago);
    const lines = items.map(([description, rate]) => ({ description, sac: '9982', quantity: 1, rate, gstRate: 18 }));
    const totals = invoiceTotals(lines, { sameState: state === client.state, taxed: Boolean(company.gstin) });
    const inv = new Invoice({
      ...own, ...totals, clientId: client._id, date, dueDate: addDays(date, dueIn), placeOfSupply: client.state, balance: totals.total, terms: 'Please pay by the due date.',
      billFrom: { name: company.name, address: company.address?.city, state, gstin: company.gstin, pan: company.pan, email: company.email },
      billTo: { name: client.name, address: [client.city, client.state].filter(Boolean).join(', '), state: client.state, gstin: client.gstin, pan: client.pan, email: client.email },
    });
    if (paid !== null) Object.assign(inv, { status: 'issued', issuedAt: new Date(), number: await next('invoice', 'INV', date) });
    if (paid) {
      inv.tds = Math.round(inv.taxable * tds);
      inv.paid = Math.round(inv.total * paid) - inv.tds;
      inv.balance = inv.total - inv.paid - inv.tds;
      const on = addDays(date, 12);
      await InvoicePayment.create({ ...own, invoiceId: inv._id, clientId: client._id, date: on, number: await next('invoice-receipt', 'RC', on), amount: inv.paid, tds: inv.tds, mode: 'bank', reference: 'NEFT' });
    }
    await inv.save();
  }
}
