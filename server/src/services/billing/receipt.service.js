import PDFDocument from 'pdfkit';
import { formatDateIn } from '@capms/shared';
import { platformInfo, settings } from '../settings.service.js';

// Built-in PDF fonts have no rupee glyph, so amounts are printed with the ISO code.
const money = (n, currency = 'INR') =>
  `${currency} ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d) => formatDateIn(d, settings().general);

const KIND = { new: 'New subscription', renewal: 'Renewal', upgrade: 'Upgrade' };

/** Tax receipt for a paid plan purchase. Resolves to a PDF Buffer. */
export function renderReceipt(payment) {
  const p = payment.billFrom?.legalName ? payment.billFrom : platformInfo();
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Receipt ${payment.receiptNo}`, Author: p.legalName } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 50;
    const right = 545;
    const grey = '#6b7280';

    // Header
    doc.fontSize(20).fillColor('#111827').font('Helvetica-Bold').text(p.name, left, 50);
    doc.fontSize(9).font('Helvetica').fillColor(grey).text(p.legalName).text(p.address);
    if (p.gstin) doc.text(`GSTIN: ${p.gstin}`);
    else if (p.pan) doc.text(`PAN: ${p.pan}`);
    if (p.email) doc.text(p.email);
    doc.fontSize(16).fillColor('#111827').font('Helvetica-Bold').text('TAX RECEIPT', 300, 50, { width: right - 300, align: 'right' });
    doc.fontSize(9).font('Helvetica').fillColor(grey);
    doc.text(`Receipt no: ${payment.receiptNo}`, 300, 74, { width: right - 300, align: 'right' });
    doc.text(`Date: ${date(payment.paidAt)}`, { width: right - 300, align: 'right' });
    if (payment.providerPaymentId) doc.text(`Payment ID: ${payment.providerPaymentId}`, { width: right - 300, align: 'right' });

    // Bill to
    doc.moveTo(left, 140).lineTo(right, 140).strokeColor('#e5e7eb').stroke();
    doc.fontSize(9).fillColor(grey).text('BILLED TO', left, 152);
    doc.fontSize(11).fillColor('#111827').font('Helvetica-Bold').text(payment.billTo?.name || '-', left, 166);
    doc.fontSize(9).font('Helvetica').fillColor(grey);
    if (payment.billTo?.address) doc.text(payment.billTo.address);
    if (payment.billTo?.email) doc.text(payment.billTo.email);
    if (payment.billTo?.gstin) doc.text(`GSTIN: ${payment.billTo.gstin}`);
    doc.text(`Place of supply: ${payment.billTo?.state || '-'}`);

    // Line items
    let y = 250;
    doc.rect(left, y, right - left, 22).fill('#f3f4f6');
    doc.fillColor('#374151').fontSize(9).font('Helvetica-Bold');
    doc.text('Description', left + 8, y + 7).text('SAC', 330, y + 7).text('Amount', 420, y + 7, { width: right - 428, align: 'right' });
    y += 30;
    doc.font('Helvetica').fillColor('#111827').fontSize(10);
    doc.text(`${payment.planName} plan - ${payment.billingCycle} (${KIND[payment.kind] || payment.kind})`, left + 8, y, { width: 260 });
    doc.fontSize(8).fillColor(grey).text(`Service period: ${date(payment.periodStart)} to ${date(payment.periodEnd)}`, left + 8, y + 14);
    doc.fontSize(10).fillColor('#111827').text('998315', 330, y).text(money(payment.amount, payment.currency), 420, y, { width: right - 428, align: 'right' });
    y += 40;

    const row = (label, value, bold = false) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 10).fillColor(bold ? '#111827' : '#374151');
      doc.text(label, 330, y).text(value, 420, y, { width: right - 428, align: 'right' });
      y += bold ? 20 : 16;
    };
    doc.moveTo(330, y - 6).lineTo(right, y - 6).strokeColor('#e5e7eb').stroke();
    if (payment.credit) row('Credit for unused time', `- ${money(payment.credit, payment.currency)}`);
    if (payment.discount) row(`Discount${payment.couponCode ? ` (${payment.couponCode})` : ''}`, `- ${money(payment.discount, payment.currency)}`);
    row('Taxable value', money(payment.taxableAmount, payment.currency));
    if (payment.tax?.igst) row(`IGST @ ${payment.tax.rate}%`, money(payment.tax.igst, payment.currency));
    if (payment.tax?.cgst) row(`CGST @ ${payment.tax.rate / 2}%`, money(payment.tax.cgst, payment.currency));
    if (payment.tax?.sgst) row(`SGST @ ${payment.tax.rate / 2}%`, money(payment.tax.sgst, payment.currency));
    doc.moveTo(330, y).lineTo(right, y).strokeColor('#111827').stroke();
    y += 8;
    row('Total paid', money(payment.total, payment.currency), true);
    if (payment.refundedAmount) row('Refunded', `- ${money(payment.refundedAmount, payment.currency)}`);

    doc.fontSize(8).fillColor(grey).text('This is a computer-generated receipt and does not require a signature.', left, 760, { width: right - left, align: 'center' });
    doc.end();
  });
}
