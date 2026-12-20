import { amountInWords, PAYMENT_MODES, stateTaxName, stateText } from '@capms/shared';
import { amountText, footers, GREY, INK, LEFT, letterhead, note, renderPdf, RIGHT, room, sumRows, table } from '../utils/pdf.js';
import { plainDay } from './email.service.js';

const COMPUTER_MADE = 'This is a computer-generated document.';

function billTo(doc, y, to, placeOfSupply) {
  doc.font('Helvetica').fontSize(8).fillColor(GREY).text('BILLED TO', LEFT, y);
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(to.name, LEFT, y + 12, { width: 300 });
  doc.font('Helvetica').fontSize(9).fillColor(GREY);
  for (const line of [to.address, to.gstin ? `GSTIN: ${to.gstin}` : to.pan && `PAN: ${to.pan}`]) if (line) doc.text(line, { width: 300 });
  if (placeOfSupply) doc.text(`Place of supply: ${stateText(placeOfSupply)}`, { width: 300 });
  return doc.y + 14;
}

const taxRows = (d, place) =>
  d.taxes
    .filter((t) => t.rate)
    .flatMap((t) =>
      t.igst || !(t.cgst || t.sgst)
        ? [[`IGST @ ${t.rate}%`, amountText(t.igst)]]
        : [[`CGST @ ${t.rate / 2}%`, amountText(t.cgst)], [`${stateTaxName(place)} @ ${t.rate / 2}%`, amountText(t.sgst)]],
    );
const totalRows = (d, place, label) => [['Taxable value', amountText(d.taxable)], ...taxRows(d, place), ...(d.roundOff ? [['Round off', amountText(d.roundOff)]] : []), [label, `INR ${amountText(d.total)}`, true]];

/** With a GSTIN it is a tax invoice, or a bill of supply when nothing on it is taxed. */
export const invoiceTitle = (inv) => (!inv.billFrom.gstin ? 'INVOICE' : inv.taxes.some((t) => t.rate) ? 'TAX INVOICE' : 'BILL OF SUPPLY');

export function invoicePdf(inv, logo) {
  const { billFrom, bank } = inv;
  const number = inv.number || 'Draft';
  return renderPdf({ title: `Invoice ${number}`, author: billFrom.name }, (doc) => {
    let y = letterhead(doc, { logo, from: billFrom, title: invoiceTitle(inv), facts: [['Invoice no', number], ['Date', plainDay(inv.date)], ['Due date', plainDay(inv.dueDate)]] });
    y = billTo(doc, y, inv.billTo, inv.placeOfSupply);
    if (inv.status !== 'issued') {
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#b91c1c').text(inv.status === 'draft' ? 'DRAFT, NOT A VALID INVOICE' : 'CANCELLED', LEFT, y);
      y = doc.y + 10;
    }
    const taxed = Boolean(billFrom.gstin);
    const columns = [
      { label: 'Description', width: taxed ? 215 : 265, value: (l) => l.description },
      { label: 'SAC', width: 50, value: (l) => l.sac },
      { label: 'Qty', width: 45, right: true, value: (l) => l.quantity },
      { label: 'Rate', width: 70, right: true, value: (l) => amountText(l.rate) },
      ...(taxed ? [{ label: 'GST', width: 35, right: true, value: (l) => `${l.gstRate}%` }] : []),
      { label: 'Amount', width: taxed ? 80 : 65, right: true, value: (l) => amountText(l.amount) },
    ];
    y = sumRows(doc, table(doc, y, columns, inv.lines) + 6, [
      ...totalRows(inv, inv.placeOfSupply, 'Total'),
      ...(inv.credited ? [['Credit notes', `- ${amountText(inv.credited)}`]] : []),
      ...(inv.paid || inv.tds ? [['Paid', `- ${amountText(inv.paid)}`]] : []),
      ...(inv.tds ? [['TDS deducted', `- ${amountText(inv.tds)}`]] : []),
      ...(inv.credited || inv.paid || inv.tds ? [['Balance due', `INR ${amountText(Math.max(0, inv.balance))}`, true]] : []),
    ]);
    y = note(doc, y + 6, 'AMOUNT IN WORDS', amountInWords(inv.total));
    if (taxed) y = note(doc, y, 'REVERSE CHARGE', 'Tax is not payable on reverse charge.');
    const account = [bank.accountName, bank.accountNumber && `Account ${bank.accountNumber}`, bank.ifsc && `IFSC ${bank.ifsc}`, bank.bankName, bank.upiId && `UPI ${bank.upiId}`].filter(Boolean).join(', ');
    y = note(doc, y, 'PAY TO', account);
    y = note(doc, y, 'NOTES', inv.notes);
    y = note(doc, y, 'TERMS', inv.terms);
    y = room(doc, y, 60);
    doc.font('Helvetica').fontSize(9).fillColor(INK).text(`For ${billFrom.name}`, 320, y, { width: RIGHT - 320, align: 'right' }).text('Authorised signatory', 320, y + 42, { width: RIGHT - 320, align: 'right' });
    footers(doc, COMPUTER_MADE);
  });
}

export function creditNotePdf(noteDoc, inv, logo) {
  return renderPdf({ title: `Credit note ${noteDoc.number}`, author: inv.billFrom.name }, (doc) => {
    let y = letterhead(doc, { logo, from: inv.billFrom, title: 'CREDIT NOTE', facts: [['Credit note no', noteDoc.number], ['Date', plainDay(noteDoc.date)], ['Against invoice', `${inv.number} of ${plainDay(inv.date)}`]] });
    y = billTo(doc, y, inv.billTo, inv.placeOfSupply);
    y = table(doc, y, [
      { label: 'Description', width: 295, value: (l) => l.description },
      { label: 'SAC', width: 60, value: (l) => l.sac },
      { label: 'GST', width: 50, right: true, value: (l) => `${l.gstRate}%` },
      { label: 'Amount', width: 90, right: true, value: (l) => amountText(l.amount) },
    ], noteDoc.lines);
    y = sumRows(doc, y + 6, totalRows(noteDoc, inv.placeOfSupply, 'Total credit'));
    y = note(doc, y + 6, 'AMOUNT IN WORDS', amountInWords(noteDoc.total));
    note(doc, y, 'REASON', noteDoc.reason);
    footers(doc, COMPUTER_MADE);
  });
}

export function paymentPdf(payment, inv, logo) {
  const refund = payment.kind === 'refund';
  return renderPdf({ title: `${refund ? 'Refund' : 'Receipt'} ${payment.number}`, author: inv.billFrom.name }, (doc) => {
    let y = letterhead(doc, { logo, from: inv.billFrom, title: refund ? 'REFUND VOUCHER' : 'RECEIPT', facts: [[refund ? 'Voucher no' : 'Receipt no', payment.number], ['Date', plainDay(payment.date)]] });
    doc.font('Helvetica').fontSize(8).fillColor(GREY).text(refund ? 'PAID BACK TO' : 'RECEIVED FROM', LEFT, y);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(inv.billTo.name, LEFT, y + 12);
    y = doc.y + 14;
    if (payment.cancelled) {
      doc.fontSize(12).fillColor('#b91c1c').text('CANCELLED', LEFT, y);
      y = doc.y + 10;
    }
    y = sumRows(doc, y, [
      ['Against invoice', inv.number],
      ['Paid by', PAYMENT_MODES[payment.mode]],
      ...(payment.reference ? [['Reference', payment.reference]] : []),
      ...(payment.tds ? [['TDS deducted', amountText(payment.tds)]] : []),
      [refund ? 'Paid back' : 'Received', `INR ${amountText(payment.amount)}`, true],
    ]);
    note(doc, y, 'AMOUNT IN WORDS', amountInWords(payment.amount));
    footers(doc, COMPUTER_MADE);
  });
}
