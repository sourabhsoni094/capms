import { amountInWords } from '@capms/shared';
import { amountText, footers, letterhead, note, renderPdf, sumRows, table } from '../utils/pdf.js';
import { plainDay } from './email.service.js';

export function payslipPdf(slip, { monthText, from, logo, account }) {
  const { employee, days } = slip;
  return renderPdf({ title: `Payslip ${monthText} ${employee.name}`, author: from.name }, (doc) => {
    let y = letterhead(doc, { logo, from, title: 'PAYSLIP', facts: [['Month', monthText], ['Days paid', `${days.paid} of ${days.base}`], ...(days.lop ? [['Unpaid days', days.lop]] : [])] });
    const facts = [
      ['Employee', employee.name], ['Code', employee.code], ['Designation', employee.designation], ['Department', employee.department],
      ['PAN', employee.pan], ['Joined on', employee.joiningDate && plainDay(employee.joiningDate)], ['Bank account', account],
    ].filter(([, v]) => v);
    const half = Math.ceil(facts.length / 2);
    const column = (list) => list.map(([k, v]) => `${k}: ${v}`).join('\n');
    doc.font('Helvetica').fontSize(9).fillColor('#111827').text(column(facts.slice(0, half)), 50, y, { width: 240, lineGap: 3 });
    const end = doc.y;
    doc.text(column(facts.slice(half)), 300, y, { width: 240, lineGap: 3 });
    y = Math.max(end, doc.y) + 12;

    const adjust = (deduct) => slip.adjustments.filter((a) => Boolean(a.deduct) === deduct);
    const plus = [...slip.earnings, ...adjust(false).map((a) => ({ name: a.label, amount: a.amount }))];
    const minus = [...slip.deductions, ...adjust(true).map((a) => ({ name: a.label, amount: a.amount }))];
    const rows = Array.from({ length: Math.max(plus.length, minus.length) }, (_, i) => [plus[i], minus[i]]);
    y = table(doc, y, [
      { label: 'Earnings', width: 160, value: ([a]) => a?.name },
      { label: 'Amount', width: 87, right: true, value: ([a]) => a && amountText(a.amount) },
      { label: 'Deductions', width: 160, value: ([, b]) => b?.name },
      { label: 'Amount', width: 88, right: true, value: ([, b]) => b && amountText(b.amount) },
    ], rows);
    y = sumRows(doc, y + 6, [['Total earnings', amountText(slip.earned + slip.extra)], ['Total deductions', amountText(slip.deducted)], ['Net pay', `INR ${amountText(slip.net)}`, true]]);
    y = note(doc, y + 6, 'NET PAY IN WORDS', amountInWords(slip.net));
    note(doc, y, 'PAID BY THE EMPLOYER ON TOP', slip.employer.map((e) => `${e.name}: ${amountText(e.amount)}`).join(', '));
    footers(doc, 'This is a computer-generated payslip and needs no signature.');
  });
}
