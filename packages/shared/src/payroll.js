/* Salary sums as pure functions. Everything on a payslip is in whole rupees. */

export const PAY_RUN_STATUS = Object.freeze({ draft: 'Draft', final: 'Final' });
export const DAY_BASES = Object.freeze({ calendar: 'Days in the month', thirty: 'Always 30 days' });
/** One-off amounts on a payslip. The ones marked `deduct` lower the pay. */
export const ADJUSTMENTS = Object.freeze({
  bonus: { label: 'Bonus' },
  arrears: { label: 'Arrears' },
  encashment: { label: 'Leave encashment' },
  reimbursement: { label: 'Reimbursement' },
  other_pay: { label: 'Other payment' },
  advance: { label: 'Advance recovered', deduct: true },
  other_cut: { label: 'Other deduction', deduct: true },
});
/** Balancing part of the salary: whatever basic and the other earnings leave over. */
const BALANCE = 'SPL';

const sum = (list) => list.reduce((n, x) => n + x.amount, 0);
const valueOf = (c, overrides) => {
  const own = overrides?.[c.code];
  return own === undefined || own === null || own === '' ? c.value : Number(own);
};

/** One deduction, or the employer's share of it, on the pay of a month. `gross` decides who it is for. */
function contribution(c, value, { basic, earned, gross }) {
  if (!value || earned <= 0 || (c.grossLimit && gross > c.grossLimit)) return 0;
  if (c.calc === 'fixed') return Math.round(value);
  const base = c.calc === 'percent_of_basic' ? basic : earned;
  const exact = ((c.wageCeiling ? Math.min(base, c.wageCeiling) : base) * value) / 100;
  // ESI is always rounded up to the next rupee.
  return c.code === 'ESI' ? Math.ceil(Math.round(exact * 100) / 100) : Math.round(exact);
}

const employerValue = (c, overrides) => (valueOf(c, overrides) ? c.employerValue || 0 : 0);

function employerShare(components, overrides, pay) {
  return components.filter((c) => c.type === 'deduction' && c.employerValue).map((c) => ({ code: c.code, name: c.name, amount: contribution(c, employerValue(c, overrides), pay) })).filter((x) => x.amount);
}

/** Monthly gross for a yearly cost. When the cost includes the employer's PF and ESI, they are taken out of it. */
export function monthlyGross({ annualCtc, components, overrides, rules }) {
  const cost = annualCtc / 12;
  if (!rules.ctcIncludesEmployer) return Math.round(cost);
  const total = (gross) => gross + sum(employerShare(components, overrides, { gross, earned: gross, basic: (gross * rules.basicPercent) / 100 }));
  let [low, high] = [0, cost];
  for (let i = 0; i < 40; i += 1) {
    const middle = (low + high) / 2;
    if (total(middle) > cost) high = middle;
    else low = middle;
  }
  return Math.round(low);
}

/** Days paid out of the days a salary is divided by. Someone away the whole month is paid nothing. */
export function paidDays({ dayBasis }, { inMonth, notEmployed = 0, lop = 0 }) {
  const base = dayBasis === 'thirty' ? 30 : inMonth;
  const unpaid = notEmployed + lop;
  return { base, paid: unpaid >= inMonth ? 0 : Math.max(0, base - unpaid) };
}

/**
 * A month's pay. `components` are the firm's active pay components, `overrides` this person's own
 * values by code (0 = does not apply), `days` is { base, paid }, `adjustments` [{ kind, label, amount }].
 */
export function salaryFor({ annualCtc, components, overrides = {}, rules, days = { base: 30, paid: 30 }, adjustments = [] }) {
  const gross = monthlyGross({ annualCtc, components, overrides, rules });
  const basic = Math.round((gross * rules.basicPercent) / 100);
  const full = [{ code: 'BASIC', name: 'Basic', amount: basic }];
  for (const c of components.filter((x) => x.type === 'earning' && x.code !== BALANCE)) {
    const value = valueOf(c, overrides);
    const amount = Math.round(c.calc === 'fixed' ? value : ((c.calc === 'percent_of_basic' ? basic : gross) * value) / 100);
    if (amount) full.push({ code: c.code, name: c.name, amount });
  }
  const left = gross - sum(full);
  if (left > 0) full.push({ code: BALANCE, name: components.find((c) => c.code === BALANCE)?.name || 'Special allowance', amount: left });

  const part = days.base ? days.paid / days.base : 0;
  const earnings = full.map((e) => ({ ...e, full: e.amount, amount: Math.round(e.amount * part) }));
  const earned = sum(earnings);
  const pay = { gross, earned, basic: earnings[0].amount };
  const deductions = components.filter((c) => c.type === 'deduction').map((c) => ({ code: c.code, name: c.name, amount: contribution(c, valueOf(c, overrides), pay) })).filter((x) => x.amount);
  const employer = employerShare(components, overrides, pay);
  const extra = sum(adjustments.filter((a) => !ADJUSTMENTS[a.kind].deduct));
  const cut = sum(adjustments.filter((a) => ADJUSTMENTS[a.kind].deduct));
  const deducted = sum(deductions) + cut;
  return { gross, earnings, deductions, employer, earned, extra, deducted, employerTotal: sum(employer), net: earned + extra - deducted, overspent: left < 0 };
}
