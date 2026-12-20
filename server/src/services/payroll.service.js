import { ADJUSTMENTS, daysInMonth, paidDays, salaryFor, USER_STATUS } from '@capms/shared';
import { logger } from '../config/logger.js';
import { Company, EmployeeProfile, LeaveBalance, PayComponent, PayRun, Payslip, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { toCsv } from '../utils/csv.js';
import { dayKey } from '../utils/dateRange.js';
import { unseal } from '../utils/secretBox.js';
import { tableWorkbook } from '../utils/workbook.js';
import { hasFullAccess } from './access.js';
import { register } from './attendance.service.js';
import { audit } from './audit.service.js';
import { emails } from './email.service.js';
import { firmLogo, firmParty, firmSettings } from './firm.service.js';
import { notify } from './notification.service.js';
import { payslipPdf } from './payslipPdf.service.js';
import { settings } from './settings.service.js';

const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const monthText = (month) => monthName.format(new Date(`${month}-01T00:00:00Z`));
const thisMonth = () => dayKey(new Date(), settings().general.timezone).slice(0, 7);
const sumOf = (list, key) => list.reduce((n, x) => n + x[key], 0);
const accountOf = (slip) => (slip.bank?.accountNumber ? unseal(slip.bank.accountNumber, `bank:${slip.userId?._id || slip.userId}`) : '');

async function loadRun(id, status) {
  const run = await PayRun.findById(id).lean();
  if (!run) throw ApiError.notFound('Payroll not found');
  if (status && run.status !== status) throw ApiError.conflict(status === 'draft' ? 'This month is final. Reopen it to change it' : 'Finalise this month first', { code: 'PAY_RUN_STATE' });
  return run;
}

/* -------------------------------- working it out -------------------------------- */

/** Put the sums for a slip on it, from its own salary, days and adjustments. */
function compute(slip) {
  const { inMonth, notEmployed, autoLop } = slip.days;
  const lop = Math.min(slip.lopDays ?? autoLop, inMonth - notEmployed);
  const days = paidDays(slip.basis.rules, { inMonth, notEmployed, lop });
  return { ...salaryFor({ ...slip.basis, days, adjustments: slip.adjustments }), days: { inMonth, notEmployed, autoLop, lop, ...days } };
}

/** Days before joining or after leaving, and unpaid days so far. Days still to come count as paid. */
function absence({ cells, joined, left }, tracked) {
  const notEmployed = cells.filter((c) => c.date < joined || (left && c.date > left)).length;
  const unpaid = (c) => {
    if (c.date < joined || (left && c.date > left)) return 0;
    if (tracked) return c.status ? 1 - c.payable : 0;
    return c.leave && !c.leave.paid ? c.leave.days : 0; // nobody clocks in, so only unpaid leave counts
  };
  return { notEmployed, autoLop: cells.reduce((n, c) => n + unpaid(c), 0) };
}

/** Work out everyone's pay again from today's salaries and attendance. What was entered by hand stays. */
export async function buildRun(run) {
  const [company, firm, components, sheet, old] = await Promise.all([
    Company.findById(run.companyId).lean(),
    firmSettings(run.companyId),
    PayComponent.find({ isActive: true }).sort({ type: -1, createdAt: 1 }).lean(),
    register({ month: run.month }),
    Payslip.find({ runId: run._id }).lean(),
  ]);
  const profiles = new Map(
    (await EmployeeProfile.find({ userId: { $in: sheet.rows.map((r) => r.user.id) } }).populate('departmentId designationId', 'name').lean()).map((p) => [String(p.userId), p]),
  );
  const parts = components.map(({ code, name, type, calc, value, wageCeiling, grossLimit, employerValue }) => ({ code, name, type, calc, value, wageCeiling, grossLimit, employerValue }));
  const inMonth = daysInMonth(run.month).length;
  const keep = [];
  for (const row of sheet.rows) {
    const p = profiles.get(row.user.id);
    const { notEmployed, autoLop } = absence(row, company.modules.includes('attendance'));
    if (!p?.pay?.annualCtc || notEmployed >= inMonth) continue;
    const before = old.find((s) => String(s.userId) === row.user.id);
    const slip = {
      companyId: run.companyId, runId: run._id, userId: p.userId, month: run.month, lopDays: before?.lopDays ?? null, adjustments: before?.adjustments || [], onHold: before?.onHold || false,
      employee: { name: row.user.name, code: p.employeeCode, department: p.departmentId?.name || '', designation: p.designationId?.name || '', pan: p.pan, joiningDate: p.joiningDate },
      bank: { accountName: p.pay.accountName, accountNumber: p.pay.accountNumber, ifsc: p.pay.ifsc, bankName: p.pay.bankName },
      days: { inMonth, notEmployed, autoLop },
      basis: { annualCtc: p.pay.annualCtc, overrides: p.pay.overrides || {}, components: parts, rules: firm.payroll },
    };
    await Payslip.replaceOne({ runId: run._id, userId: p.userId }, { ...slip, ...compute(slip) }, { upsert: true });
    keep.push(p.userId);
  }
  await Payslip.deleteMany({ runId: run._id, userId: { $nin: keep } });
}

/* ------------------------------------ runs ------------------------------------ */

const slipItem = (s) => ({
  id: String(s._id), userId: String(s.userId), name: s.employee.name, code: s.employee.code, department: s.employee.department, days: s.days, lopDays: s.lopDays, onHold: s.onHold,
  adjustments: s.adjustments, earnings: s.earnings, deductions: s.deductions, employer: s.employer, gross: s.gross, earned: s.earned, extra: s.extra, deducted: s.deducted, employerTotal: s.employerTotal, net: s.net,
  issues: [...(s.net < 0 ? ['Deductions are more than the pay'] : []), ...(s.overspent ? ['Allowances are more than the salary'] : []), ...(!s.bank?.accountNumber ? ['No bank account'] : [])],
});

/** Days of leave people cashed in that no payslip has paid for, by user id. `exceptId` is a slip being changed. */
async function unpaidEncashment(userIds) {
  const [balances, slips] = await Promise.all([
    LeaveBalance.aggregate([{ $match: { userId: { $in: userIds }, encashed: { $gt: 0 } } }, { $group: { _id: '$userId', days: { $sum: '$encashed' } } }]),
    Payslip.find({ userId: { $in: userIds }, 'adjustments.kind': 'encashment', onHold: false }).select('userId adjustments').lean(),
  ]);
  const paid = (id) => slips.filter((s) => String(s.userId) === id).flatMap((s) => s.adjustments).reduce((n, a) => n + (a.days || 0), 0);
  return new Map(balances.map((b) => [String(b._id), Math.max(0, b.days - paid(String(b._id)))]));
}

export async function getRun(id) {
  const run = await PayRun.findById(id).populate('finalisedBy', 'name').lean();
  if (!run) throw ApiError.notFound('Payroll not found');
  const slips = await Payslip.find({ runId: id }).sort({ 'employee.name': 1 }).lean();
  const paid = slips.filter((s) => !s.onHold);
  const encash = run.status === 'draft' ? await unpaidEncashment(slips.map((s) => s.userId)) : new Map();
  let missing = [];
  if (run.status === 'draft') {
    const withPay = await EmployeeProfile.distinct('userId', { 'pay.annualCtc': { $gt: 0 } });
    missing = await User.find({ isOwner: false, status: USER_STATUS.ACTIVE, _id: { $nin: withPay } }).sort({ name: 1 }).select('name').lean();
  }
  return {
    id: String(run._id), month: run.month, monthText: monthText(run.month), status: run.status, finalisedAt: run.finalisedAt, finalisedBy: run.finalisedBy?.name || null, emailedAt: run.emailedAt,
    slips: slips.map((s) => ({ ...slipItem(s), encashable: encash.get(String(s.userId)) || 0 })),
    missing: missing.map((u) => ({ id: String(u._id), name: u.name })),
    totals: Object.fromEntries([['people', paid.length], ...['earned', 'extra', 'deducted', 'employerTotal', 'net'].map((k) => [k, sumOf(paid, k)])]),
  };
}

export async function listRuns() {
  const [runs, sums] = await Promise.all([
    PayRun.find({}).sort({ month: -1 }).limit(60).lean(),
    Payslip.aggregate([{ $match: { onHold: false } }, { $group: { _id: '$runId', people: { $sum: 1 }, net: { $sum: '$net' }, cost: { $sum: { $add: ['$earned', '$extra', '$employerTotal'] } } } }]),
  ]);
  return runs.map((r) => {
    const { people = 0, net = 0, cost = 0 } = sums.find((s) => String(s._id) === String(r._id)) || {};
    return { id: String(r._id), month: r.month, monthText: monthText(r.month), status: r.status, people, net, cost };
  });
}

export async function createRun(req, { month }) {
  if (month > thisMonth()) throw ApiError.badRequest('This month has not started yet', { code: 'FUTURE_MONTH' });
  if (await PayRun.exists({ month })) throw ApiError.conflict('Payroll for this month exists already', { code: 'PAY_RUN_EXISTS' });
  const run = await PayRun.create({ month, companyId: req.user.companyId, createdBy: req.user._id });
  await buildRun(run);
  await audit(req, 'payroll.created', { entity: 'PayRun', entityId: run._id, meta: { month } });
  return getRun(run._id);
}

export async function refreshRun(id) {
  await buildRun(await loadRun(id, 'draft'));
  return getRun(id);
}

export async function deleteRun(req, id) {
  const run = await loadRun(id, 'draft');
  await Payslip.deleteMany({ runId: id });
  await PayRun.deleteOne({ _id: id });
  await audit(req, 'payroll.deleted', { entity: 'PayRun', entityId: id, meta: { month: run.month } });
}

export async function updateSlip(req, id, body) {
  const slip = await Payslip.findById(id);
  if (!slip) throw ApiError.notFound('Payslip not found');
  const run = await loadRun(slip.runId, 'draft');
  if (String(slip.userId) === String(req.user._id) && !hasFullAccess(req.user)) throw ApiError.forbidden('Someone else has to change your own payslip', { code: 'SELF_CHANGE' });
  slip.set(body);
  slip.set(compute(slip.toObject()));
  await slip.save();
  // Amounts stay out of the log, as with salaries.
  await audit(req, 'payroll.slip_updated', { entity: 'User', entityId: slip.userId, meta: { name: slip.employee.name, month: run.month, onHold: slip.onHold } });
  return getRun(slip.runId);
}

export async function finaliseRun(req, id) {
  const run = await loadRun(id, 'draft');
  const slips = await Payslip.find({ runId: id, onHold: false }).lean();
  if (!slips.length) throw ApiError.badRequest('There is nobody to pay', { code: 'EMPTY_PAY_RUN' });
  const below = slips.find((s) => s.net < 0);
  if (below) throw ApiError.conflict(`${below.employee.name}'s deductions are more than the pay`, { code: 'NEGATIVE_PAY' });
  const done = await PayRun.findOneAndUpdate({ _id: id, status: 'draft' }, { status: 'final', finalisedBy: req.user._id, finalisedAt: new Date() });
  if (!done) throw ApiError.conflict('This month is final already', { code: 'PAY_RUN_STATE' });
  await Payslip.updateMany({ runId: id, onHold: false }, { final: true });
  await audit(req, 'payroll.finalised', { entity: 'PayRun', entityId: id, meta: { month: run.month, people: slips.length } });
  return getRun(id);
}

export async function reopenRun(req, id) {
  const run = await loadRun(id, 'final');
  await PayRun.updateOne({ _id: id }, { status: 'draft', finalisedBy: null, finalisedAt: null, emailedAt: null });
  await Payslip.updateMany({ runId: id }, { final: false });
  await audit(req, 'payroll.reopened', { entity: 'PayRun', entityId: id, meta: { month: run.month } });
  return getRun(id);
}

/* ---------------------------------- payslips ---------------------------------- */

export async function myPayslips(userId) {
  const slips = await Payslip.find({ userId, final: true }).sort({ month: -1 }).limit(120).lean();
  return slips.map((s) => ({ ...slipItem(s), month: s.month, monthText: monthText(s.month), issues: undefined }));
}

async function pdfOf(slip, shared) {
  const { from, logo } = shared || { from: await firmParty(slip.companyId), logo: await firmLogo(slip.companyId) };
  const account = accountOf(slip);
  const buffer = await payslipPdf(
    { ...slip, adjustments: slip.adjustments.map((a) => ({ ...a, deduct: ADJUSTMENTS[a.kind].deduct })) },
    { monthText: monthText(slip.month), from, logo, account: account && `XXXX${account.slice(-4)}${slip.bank.bankName ? `, ${slip.bank.bankName}` : ''}` },
  );
  return { name: `payslip-${slip.month}-${slip.employee.code || slip.employee.name}.pdf`.replace(/[^\w.-]+/g, '-'), buffer };
}

/** Anyone's for the people who run payroll; one's own once the month is final. */
export async function getSlipPdf(req, id, team) {
  const slip = await Payslip.findOne({ _id: id, ...(!team && { userId: req.user._id, final: true }) }).lean();
  if (!slip) throw ApiError.notFound('Payslip not found');
  return pdfOf(slip);
}

/** Tell everyone their payslip is ready, with the PDF in the email. */
export async function emailSlips(req, id) {
  const run = await loadRun(id, 'final');
  const [slips, from, logo] = await Promise.all([Payslip.find({ runId: id, final: true }).populate('userId').lean(), firmParty(run.companyId), firmLogo(run.companyId)]);
  const month = monthText(run.month);
  const send = async (slip) => {
    const user = slip.userId;
    if (!user) return;
    await notify(user, {
      kind: 'payslipReady', title: `Your payslip for ${month} is ready`, path: 'payroll',
      email: async (p) => {
        const pdf = await pdfOf(slip, { from, logo });
        return emails.payslip({ to: p.email, name: p.name, firm: from.name, month, attachments: [{ filename: pdf.name, content: pdf.buffer, contentType: 'application/pdf' }] });
      },
    });
  };
  for (let i = 0; i < slips.length; i += 5) await Promise.all(slips.slice(i, i + 5).map(send));
  await PayRun.updateOne({ _id: id }, { emailedAt: new Date() });
  await audit(req, 'payroll.emailed', { entity: 'PayRun', entityId: id, meta: { month: run.month, people: slips.length } });
  logger.info({ run: String(id), people: slips.length }, 'payslips sent');
  return { run: await getRun(id), people: slips.length };
}

/* ----------------------------------- exports ----------------------------------- */

/** What to pay into which account, for the bank's upload. People without an account are left out. */
export async function bankFile(req, id) {
  const run = await loadRun(id, 'final');
  const slips = (await Payslip.find({ runId: id, final: true, net: { $gt: 0 } }).sort({ 'employee.name': 1 }).lean()).filter((s) => s.bank?.accountNumber);
  await audit(req, 'payroll.bank_file', { entity: 'PayRun', entityId: id, meta: { month: run.month, people: slips.length } });
  return {
    month: run.month,
    csv: toCsv([['Employee code', 'Name', 'Account holder', 'Account number', 'IFSC', 'Bank', 'Amount', 'Remarks'], ...slips.map((s) => [s.employee.code, s.employee.name, s.bank.accountName || s.employee.name, accountOf(s), s.bank.ifsc, s.bank.bankName, s.net, `Salary ${monthText(run.month)}`])]),
  };
}

/** Every line of every payslip of the month as a table. */
export async function payrollSummary(req, id) {
  const run = await loadRun(id);
  const slips = await Payslip.find({ runId: id, onHold: false }).sort({ 'employee.name': 1 }).lean();
  const heads = (key) => [...new Map(slips.flatMap((s) => s[key]).map((x) => [x.code, x.name]))];
  const line = (key, suffix = '') => heads(key).map(([code, name]) => ({ label: `${name}${suffix}`, money: true, value: (s) => s[key].find((x) => x.code === code)?.amount || 0 }));
  const columns = [
    { label: 'Code', value: (s) => s.employee.code },
    { label: 'Name', width: 28, value: (s) => s.employee.name },
    { label: 'PAN', value: (s) => s.employee.pan },
    { label: 'Days paid', value: (s) => s.days.paid },
    { label: 'Unpaid days', value: (s) => s.days.lop },
    ...line('earnings'),
    { label: 'One-off payments', money: true, value: (s) => s.extra },
    ...line('deductions'),
    { label: 'One-off deductions', money: true, value: (s) => s.deducted - sumOf(s.deductions, 'amount') },
    { label: 'Net pay', money: true, value: (s) => s.net },
    ...line('employer', ' (employer)'),
  ];
  await audit(req, 'payroll.exported', { entity: 'PayRun', entityId: id, meta: { month: run.month } });
  const total = columns.map((c) => (c.money ? slips.reduce((n, s) => n + c.value(s), 0) : c.label === 'Name' ? 'Total' : ''));
  return { month: run.month, buffer: await tableWorkbook({ title: `Payroll ${monthText(run.month)}${run.status === 'draft' ? ' (draft)' : ''}`, columns, rows: slips, total }) };
}
