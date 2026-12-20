import { addDays } from './leave.js';

export const TASK_PRIORITIES = Object.freeze({ low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' });
export const TASK_COLOURS = Object.freeze(['slate', 'blue', 'amber', 'violet', 'rose', 'green']);

/** What a firm starts with. `done` marks the columns that finish a task. */
export const DEFAULT_TASK_STATUSES = Object.freeze([
  { id: 'todo', name: 'To do', colour: 'slate', done: false },
  { id: 'in_progress', name: 'In progress', colour: 'blue', done: false },
  { id: 'review', name: 'In review', colour: 'amber', done: false },
  { id: 'done', name: 'Done', colour: 'green', done: true },
]);

/* -------------------------------- repeating -------------------------------- */

export const TASK_REPEATS = Object.freeze({ daily: 'Every working day', weekly: 'Every week', monthly: 'Every month', quarterly: 'Every 3 months', yearly: 'Every year' });
/** How many days before its due date the next task appears. */
export const REPEAT_LEAD_DAYS = Object.freeze({ daily: 0, weekly: 3, monthly: 15, quarterly: 30, yearly: 45 });

/** Due date number `n` of a series that starts on `first`. The 31st becomes the last day of shorter months. */
export function occurrence(first, cycle, n) {
  if (cycle === 'daily') return addDays(first, n);
  if (cycle === 'weekly') return addDays(first, n * 7);
  const [y, m, d] = first.split('-').map(Number);
  const months = m - 1 + n * { monthly: 1, quarterly: 3, yearly: 12 }[cycle];
  const lastDay = new Date(Date.UTC(y, months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/* -------------------------------- compliance -------------------------------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fy = (startYear) => `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
const lastYear = (y) => fy(y - 1);
const quarters = (q1, q2, q3, q4) => [[q1, (y) => `Q1 ${fy(y)}`], [q2, (y) => `Q2 ${fy(y)}`], [q3, (y) => `Q3 ${fy(y - 1)}`], [q4, (y) => `Q4 ${fy(y - 1)}`]];

/**
 * The usual due dates; the government often extends them, so people can change each task's date.
 * `day` is a day of the month after each month. `dates` are fixed days ("mm-dd") with the period they are for.
 */
export const COMPLIANCE = Object.freeze({
  gstr1: { group: 'GST', name: 'GSTR-1 (monthly)', day: 11, checklist: ['Collect sales data', 'Check HSN and GSTINs', 'File the return'] },
  gstr3b: { group: 'GST', name: 'GSTR-3B (monthly)', day: 20, checklist: ['Match input credit with GSTR-2B', 'Pay the tax', 'File the return'] },
  gstr1_quarterly: { group: 'GST', name: 'GSTR-1 (quarterly, QRMP)', dates: quarters('07-13', '10-13', '01-13', '04-13') },
  cmp08: { group: 'GST', name: 'CMP-08 (composition)', dates: quarters('07-18', '10-18', '01-18', '04-18') },
  gstr9: { group: 'GST', name: 'GSTR-9 annual return', dates: [['12-31', lastYear]] },
  tds_payment: { group: 'TDS', name: 'TDS payment', day: 7, exceptions: { '04': 30 } },
  tds_return: { group: 'TDS', name: 'TDS return (quarterly)', dates: quarters('07-31', '10-31', '01-31', '05-31'), checklist: ['Match challans', 'Check PANs of deductees', 'File the return', 'Send TDS certificates'] },
  roc_aoc4: { group: 'ROC', name: 'AOC-4 financial statements', dates: [['10-29', lastYear]] },
  roc_mgt7: { group: 'ROC', name: 'MGT-7 annual return', dates: [['11-28', lastYear]] },
  roc_dpt3: { group: 'ROC', name: 'DPT-3 return of deposits', dates: [['06-30', lastYear]] },
  roc_msme1: { group: 'ROC', name: 'MSME-1 half-yearly return', dates: [['04-30', (y) => `Oct ${y - 1} to Mar ${y}`], ['10-31', (y) => `Apr to Sep ${y}`]] },
  llp_11: { group: 'ROC', name: 'LLP Form 11 annual return', dates: [['05-30', lastYear]] },
  llp_8: { group: 'ROC', name: 'LLP Form 8 accounts', dates: [['10-30', lastYear]] },
  itr: { group: 'Income tax', name: 'Income tax return (no audit)', dates: [['07-31', lastYear]], checklist: ['Collect Form 16, AIS and bank statements', 'Work out the income', 'File the return', 'E-verify'] },
  tax_audit: { group: 'Income tax', name: 'Tax audit report', dates: [['09-30', lastYear]] },
  itr_audit: { group: 'Income tax', name: 'Income tax return (with audit)', dates: [['10-31', lastYear]] },
  advance_tax: { group: 'Income tax', name: 'Advance tax', dates: [['06-15', (y) => `1st part ${fy(y)}`], ['09-15', (y) => `2nd part ${fy(y)}`], ['12-15', (y) => `3rd part ${fy(y)}`], ['03-15', (y) => `4th part ${fy(y - 1)}`]] },
});

/** Every due date of a template from `from` to `to`, as [{ due, period }]. */
export function complianceDates(key, from, to) {
  const t = COMPLIANCE[key];
  const found = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y += 1) {
    if (t.dates) t.dates.forEach(([on, period]) => found.push({ due: `${y}-${on}`, period: period(y) }));
    else {
      MONTHS.forEach((_, m) => {
        const month = String(m + 1).padStart(2, '0');
        const before = m === 0 ? `Dec ${y - 1}` : `${MONTHS[m - 1]} ${y}`;
        found.push({ due: `${y}-${month}-${String(t.exceptions?.[month] || t.day).padStart(2, '0')}`, period: before });
      });
    }
  }
  return found.filter((f) => f.due >= from && f.due <= to).sort((a, b) => a.due.localeCompare(b.due));
}

/** The last day of the financial year that `day` is in. */
export const financialYearEnd = (day) => `${Number(day.slice(0, 4)) + (day.slice(5, 7) > '03' ? 1 : 0)}-03-31`;

export const COMPLIANCE_LIMIT = 1000;
