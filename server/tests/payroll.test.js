import ExcelJS from 'exceljs';
import request from 'supertest';
import { daysInMonth, paidDays, salaryFor } from '@capms/shared';
import { Attendance, Company, EmployeeProfile, Holiday, LeaveBalance, LeaveRequest, LeaveType, PayRun, Payslip, User } from '../src/models/index.js';
import { dayKey } from '../src/utils/dateRange.js';
import { app, bearer, outbox, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const call = (method, url, token, body) => request(app)[method](`/api/v1${url}`).set(bearer(token)).send(body);
const api = (method, url, token, body) => call(method, `/payroll${url}`, token, body);
const thisMonth = dayKey(new Date(), 'Asia/Kolkata').slice(0, 7);
const month = dayKey(new Date(Date.parse(`${thisMonth}-01T00:00:00Z`) - 86_400_000), 'UTC').slice(0, 7);
const days = daysInMonth(month);

const PARTS = [
  { code: 'HRA', name: 'HRA', type: 'earning', calc: 'percent_of_basic', value: 40 },
  { code: 'SPL', name: 'Special', type: 'earning', calc: 'fixed', value: 0 },
  { code: 'PF', name: 'PF', type: 'deduction', calc: 'percent_of_basic', value: 12, wageCeiling: 15000, employerValue: 12 },
  { code: 'ESI', name: 'ESI', type: 'deduction', calc: 'percent_of_gross', value: 0.75, grossLimit: 21000, employerValue: 3.25 },
  { code: 'PT', name: 'PT', type: 'deduction', calc: 'fixed', value: 200 },
];
const RULES = { basicPercent: 50, ctcIncludesEmployer: false, dayBasis: 'calendar' };
const amounts = (list) => Object.fromEntries(list.map((x) => [x.code, x.amount]));

describe('salary sums', () => {
  const pay = (over) => salaryFor({ annualCtc: 600000, components: PARTS, rules: RULES, ...over });
  it('splits the salary and limits PF to the wage ceiling', () => {
    const s = pay();
    expect(amounts(s.earnings)).toEqual({ BASIC: 25000, HRA: 10000, SPL: 15000 });
    expect(amounts(s.deductions)).toEqual({ PF: 1800, PT: 200 });
    expect(s).toMatchObject({ gross: 50000, earned: 50000, deducted: 2000, net: 48000, employerTotal: 1800 });
  });
  it('charges ESI only up to the limit, rounded up', () => {
    const s = pay({ annualCtc: 240000 });
    expect(amounts(s.deductions)).toEqual({ PF: 1200, ESI: 150, PT: 200 });
    expect(amounts(pay({ annualCtc: 12 * 20010 }).deductions).ESI).toBe(151); // 150.075
    expect(amounts(pay({ annualCtc: 12 * 21001 }).deductions).ESI).toBeUndefined();
  });
  it('pays by the day, with percentages on what was earned', () => {
    const s = pay({ annualCtc: 240000, days: { base: 30, paid: 27 } });
    expect(amounts(s.earnings)).toEqual({ BASIC: 9000, HRA: 3600, SPL: 5400 });
    expect(amounts(s.deductions)).toEqual({ PF: 1080, ESI: 135, PT: 200 });
    expect(pay({ days: { base: 30, paid: 0 } })).toMatchObject({ earned: 0, deducted: 0, net: 0 });
  });
  it('uses a person’s own values, and one-off amounts', () => {
    const s = pay({ overrides: { PF: 0, PT: '' }, adjustments: [{ kind: 'bonus', amount: 5000 }, { kind: 'advance', amount: 2000 }] });
    expect(s).toMatchObject({ extra: 5000, deducted: 2200, net: 52800, employerTotal: 0 });
    expect(pay({ overrides: { HRA: 120 } }).overspent).toBe(true);
  });
  it('takes the employer’s share out of a cost that includes it', () => {
    for (const annualCtc of [180000, 600000, 2400000]) {
      const s = pay({ annualCtc, rules: { ...RULES, ctcIncludesEmployer: true } });
      expect(Math.abs(s.gross + s.employerTotal - annualCtc / 12)).toBeLessThanOrEqual(2);
    }
  });
  it('counts days on either basis', () => {
    expect(paidDays({ dayBasis: 'thirty' }, { inMonth: 31, lop: 1 })).toEqual({ base: 30, paid: 29 });
    expect(paidDays({ dayBasis: 'thirty' }, { inMonth: 28, lop: 28 })).toEqual({ base: 30, paid: 0 });
    expect(paidDays({ dayBasis: 'calendar' }, { inMonth: 31, notEmployed: 10, lop: 0.5 })).toEqual({ base: 31, paid: 20.5 });
  });
});

describe('a payroll month', () => {
  let firm;
  let ids;
  let owner;
  let neha;
  let arjun;
  const run = async () => (await api('post', '/runs', owner, { month })).body.data;
  const slipOf = (data, name) => data.slips.find((s) => s.name.startsWith(name));

  beforeAll(setupDb);
  afterAll(teardownDb);
  beforeEach(async () => {
    await resetData();
    firm = await Company.findOne({ name: 'Sharma & Associates' });
    ids = Object.fromEntries((await User.find({ companyId: firm._id })).map((u) => [u.email.split('@')[0], u._id]));
    // Everyone was there every day, unless a test says otherwise.
    await unscoped(() => Promise.all([PayRun.deleteMany({}), Payslip.deleteMany({}), Attendance.deleteMany({}), LeaveRequest.deleteMany({}), Holiday.deleteMany({})]));
    await unscoped(() => Attendance.insertMany(['priya', 'arjun', 'neha'].flatMap((k) => days.map((date) => ({ companyId: firm._id, userId: ids[k], date, status: 'present', source: 'manual' })))));
    owner = (await signIn('owner@sharma-ca.test')).token;
    neha = (await signIn('neha@sharma-ca.test')).token;
    arjun = (await signIn('arjun@sharma-ca.test')).token;
  });

  it('turns attendance and leave into unpaid days', async () => {
    const set = (key, date, status) => unscoped(() => Attendance.updateOne({ userId: ids[key], date }, { status }));
    const working = days.filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 2);
    await set('arjun', working[0], 'absent');
    await set('arjun', working[1], 'half_day');
    await unscoped(() => EmployeeProfile.updateOne({ userId: ids.priya }, { joiningDate: days[10] }));
    await unscoped(() => Attendance.deleteMany({ userId: ids.priya, date: { $lt: days[10] } }));
    const data = await run();
    expect(slipOf(data, 'Arjun').days).toMatchObject({ lop: 1.5, paid: days.length - 1.5, base: days.length });
    expect(slipOf(data, 'Priya').days).toMatchObject({ notEmployed: 10, lop: 0, paid: days.length - 10 });
    expect(slipOf(data, 'Neha').days.paid).toBe(days.length);
    expect(data.slips).toHaveLength(3); // not the owner
    expect((await api('post', '/runs', owner, { month })).body.code).toBe('PAY_RUN_EXISTS');
    expect((await api('post', '/runs', owner, { month: '2099-01' })).body.code).toBe('FUTURE_MONTH');
  });

  it('keeps what was entered by hand when it is worked out again', async () => {
    const data = await run();
    const slip = slipOf(data, 'Arjun');
    const type = await unscoped(() => LeaveType.findOne({ companyId: firm._id, code: 'EL' }));
    await unscoped(() => LeaveBalance.updateOne({ userId: ids.arjun, leaveTypeId: type._id, year: 2026 }, { $set: { companyId: firm._id, quota: 15, encashed: 4 } }, { upsert: true }));
    expect(slipOf((await api('get', `/runs/${data.id}`, owner)).body.data, 'Arjun').encashable).toBe(4);
    const body = { lopDays: 2, adjustments: [{ kind: 'bonus', amount: 1000 }, { kind: 'encashment', amount: 2000, days: 4 }] };
    const changed = slipOf((await api('put', `/payslips/${slip.id}`, owner, body)).body.data, 'Arjun');
    expect(changed).toMatchObject({ extra: 3000, encashable: 0, days: { lop: 2, autoLop: 0 } });
    expect(changed.net).toBe(changed.earned + 3000 - changed.deducted);
    await unscoped(() => EmployeeProfile.updateOne({ userId: ids.arjun }, { 'pay.annualCtc': 360000 }));
    const again = slipOf((await api('post', `/runs/${data.id}/refresh`, owner)).body.data, 'Arjun');
    expect(again).toMatchObject({ lopDays: 2, extra: 3000 });
    expect(again.gross).toBeGreaterThan(changed.gross);
    expect((await api('put', `/payslips/${slip.id}`, owner, { adjustments: [{ kind: 'bonus', amount: 10.5 }] })).status).toBe(400);
  });

  it('finalises, hands out payslips and exports', async () => {
    await call('put', `/users/${ids.arjun}/pay`, owner, { annualCtc: 240000, accountName: 'Arjun Mehta', accountNumber: '001234567890', ifsc: 'HDFC0001234', bankName: 'HDFC Bank', overrides: { PT: 0 } });
    const data = await run();
    const hold = slipOf(data, 'Priya');
    await api('put', `/payslips/${hold.id}`, owner, { onHold: true });
    await unscoped(() => Payslip.updateOne({ userId: ids.neha }, { 'bank.accountNumber': '' }));
    const slip = slipOf(data, 'Arjun');
    expect(slip.deductions.map((d) => d.code)).not.toContain('PT');
    expect((await api('get', '/mine', arjun)).body.data).toEqual([]);
    expect((await api('get', `/payslips/${slip.id}/pdf`, arjun)).status).toBe(404);
    expect((await api('post', `/runs/${data.id}/email`, owner)).body.code).toBe('PAY_RUN_STATE');

    const final = (await api('post', `/runs/${data.id}/finalise`, owner)).body.data;
    expect(final).toMatchObject({ status: 'final', totals: { people: 2 } });
    expect((await api('put', `/payslips/${slip.id}`, owner, {})).body.code).toBe('PAY_RUN_STATE');
    const [own] = (await api('get', '/mine', arjun)).body.data;
    expect(own).toMatchObject({ month, net: slip.net });
    expect((await api('get', `/payslips/${own.id}/pdf`, arjun)).headers['content-type']).toBe('application/pdf');
    expect((await api('get', `/payslips/${slipOf(final, 'Neha').id}/pdf`, arjun)).status).toBe(404);

    outbox.length = 0;
    await api('post', `/runs/${data.id}/email`, owner);
    expect(outbox.map((m) => m.to).sort()).toEqual(['arjun@sharma-ca.test', 'neha@sharma-ca.test']);
    expect(outbox[0].attachments).toHaveLength(1);

    const bank = (await api('get', `/runs/${data.id}/bank-file`, owner)).text.split('\r\n');
    expect(bank).toHaveLength(2); // only people with an account
    expect(bank[1]).toContain(`"001234567890","HDFC0001234","HDFC Bank","${slip.net}"`);
    const res = await api('get', `/runs/${data.id}/summary`, owner).buffer().parse((r, cb) => {
      const parts = [];
      r.on('data', (d) => parts.push(d)).on('end', () => cb(null, Buffer.concat(parts)));
    });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.body);
    const sheet = book.worksheets[0];
    const net = sheet.getRow(2).values.indexOf('Net pay');
    expect(sheet.getRow(sheet.rowCount).getCell(net).value).toBe(final.totals.net);

    expect((await api('delete', `/runs/${data.id}`, owner)).body.code).toBe('PAY_RUN_STATE');
    expect((await api('post', `/runs/${data.id}/reopen`, owner)).body.data.status).toBe('draft');
    expect((await api('get', '/mine', arjun)).body.data).toEqual([]);
    expect((await api('delete', `/runs/${data.id}`, owner)).status).toBe(200);
  });

  it('does not finalise a negative payslip', async () => {
    const data = await run();
    await api('put', `/payslips/${data.slips[0].id}`, owner, { adjustments: [{ kind: 'advance', amount: 900000 }] });
    expect((await api('post', `/runs/${data.id}/finalise`, owner)).body.code).toBe('NEGATIVE_PAY');
  });

  it('is for the people who run payroll', async () => {
    const data = await run();
    expect((await api('get', '/runs', arjun)).status).toBe(403);
    expect((await api('get', `/runs/${data.id}`, neha)).status).toBe(200); // the accountant
    expect((await api('put', `/payslips/${slipOf(data, 'Neha').id}`, neha, { lopDays: 0 })).body.code).toBe('SELF_CHANGE');
    expect((await api('put', `/payslips/${slipOf(data, 'Arjun').id}`, neha, { lopDays: 1 })).status).toBe(200);
    expect((await api('post', `/runs/${data.id}/finalise`, neha)).status).toBe(403);
    const other = (await signIn('owner@iyerpatel.test')).token;
    expect([403, 404]).toContain((await api('get', `/runs/${data.id}`, other)).status);
  });
});
