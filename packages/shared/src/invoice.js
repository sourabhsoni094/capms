/* GST invoices. Money is in rupees, rounded to paise; the total is rounded to the rupee. */

export const INVOICE_STATUS = Object.freeze({ draft: 'Draft', unpaid: 'Unpaid', part: 'Part paid', overdue: 'Overdue', paid: 'Paid', cancelled: 'Cancelled' });
export const PAYMENT_MODES = Object.freeze({ bank: 'Bank transfer', upi: 'UPI', cheque: 'Cheque', cash: 'Cash', card: 'Card', other: 'Other' });
export const GST_RATES = Object.freeze([18, 12, 5, 0, 28, 40]);
/** How long invoices have been overdue, in days. */
export const AGE_BANDS = Object.freeze({ notDue: 'Not due', d30: '1 to 30 days', d60: '31 to 60', d90: '61 to 90', older: 'Over 90' });

const STATE_CODES = Object.freeze({
  'Jammu and Kashmir': '01', 'Himachal Pradesh': '02', Punjab: '03', Chandigarh: '04', Uttarakhand: '05', Haryana: '06', Delhi: '07', Rajasthan: '08', 'Uttar Pradesh': '09',
  Bihar: '10', Sikkim: '11', 'Arunachal Pradesh': '12', Nagaland: '13', Manipur: '14', Mizoram: '15', Tripura: '16', Meghalaya: '17', Assam: '18', 'West Bengal': '19',
  Jharkhand: '20', Odisha: '21', Chhattisgarh: '22', 'Madhya Pradesh': '23', Gujarat: '24', 'Dadra and Nagar Haveli and Daman and Diu': '26', Maharashtra: '27', Karnataka: '29',
  Goa: '30', Lakshadweep: '31', Kerala: '32', 'Tamil Nadu': '33', Puducherry: '34', 'Andaman and Nicobar Islands': '35', Telangana: '36', 'Andhra Pradesh': '37', Ladakh: '38',
});
/** Union territories without a legislature charge UTGST in place of SGST. */
const UTGST = new Set(['Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Lakshadweep', 'Andaman and Nicobar Islands', 'Ladakh']);

export const stateText = (state) => (STATE_CODES[state] ? `${state} (${STATE_CODES[state]})` : state || '-');
export const stateTaxName = (state) => (UTGST.has(state) ? 'UTGST' : 'SGST');

export const roundMoney = (n) => Math.round((n + Math.sign(n) * Number.EPSILON * Math.abs(n)) * 100) / 100;
const add = (list, key) => roundMoney(list.reduce((n, x) => n + x[key], 0));

/**
 * Amounts of an invoice or credit note. `lines` have quantity and rate (or a ready `amount`) and
 * gstRate. Tax is worked out per GST rate: half and half inside the state, IGST outside it.
 * `taxed: false` is a firm without a GSTIN, which may not charge GST.
 */
export function invoiceTotals(lines, { sameState, taxed = true }) {
  const items = lines.map((l) => ({ ...l, gstRate: taxed ? Number(l.gstRate) || 0 : 0, amount: roundMoney(l.amount ?? (Number(l.quantity) || 0) * (Number(l.rate) || 0)) }));
  const taxes = [...new Set(items.map((l) => l.gstRate))]
    .sort((a, b) => b - a)
    .map((rate) => {
      const taxable = add(items.filter((l) => l.gstRate === rate), 'amount');
      const half = sameState ? roundMoney((taxable * rate) / 200) : 0;
      return { rate, taxable, cgst: half, sgst: half, igst: sameState ? 0 : roundMoney((taxable * rate) / 100) };
    });
  const [taxable, cgst, sgst, igst] = ['taxable', 'cgst', 'sgst', 'igst'].map((k) => add(taxes, k));
  const exact = roundMoney(taxable + cgst + sgst + igst);
  const total = Math.round(exact);
  return { lines: items, taxes, taxable, cgst, sgst, igst, roundOff: roundMoney(total - exact), total };
}

/** What to show for an invoice today. */
export function invoiceState({ status, balance, total, dueDate }, today) {
  if (status !== 'issued') return status;
  if (balance <= 0) return 'paid';
  if (dueDate < today) return 'overdue';
  return balance < total ? 'part' : 'unpaid';
}

/** "2026-27" for a day: the Indian financial year, April to March. */
export function financialYearOf(day) {
  const year = Number(day.slice(0, 4)) - (day.slice(5, 7) < '04' ? 1 : 0);
  return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
}

/** Number of a document, at most 16 characters as GST asks: INV/26-27/00001. */
export const documentNumber = (prefix, day, seq) => `${prefix}/${financialYearOf(day).slice(2)}/${String(seq).padStart(5, '0')}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The stretch a recurring fee covers on `day`, so the same one is not billed twice. */
export function feePeriod(cycle, day) {
  const year = day.slice(0, 4);
  const month = Number(day.slice(5, 7)) - 1;
  if (cycle === 'monthly') return { key: day.slice(0, 7), label: `${MONTHS[month]} ${year}` };
  if (cycle === 'quarterly') {
    const first = Math.floor(month / 3) * 3;
    return { key: `${year}-Q${first / 3 + 1}`, label: `${MONTHS[first]} to ${MONTHS[first + 2]} ${year}` };
  }
  if (cycle === 'yearly') return { key: financialYearOf(day), label: `FY ${financialYearOf(day)}` };
  return { key: 'once', label: '' };
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const SCALE = [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']];

function words(n) {
  for (const [size, name] of SCALE) if (n >= size) return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(' ');
  return n < 20 ? ONES[n] : [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
}

export function amountInWords(amount) {
  const paise = Math.round(Math.abs(amount) * 100);
  const rupees = Math.floor(paise / 100);
  return `Rupees ${words(rupees) || 'Zero'}${paise % 100 ? ` and ${words(paise % 100)} Paise` : ''} Only`;
}
