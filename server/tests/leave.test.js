import request from 'supertest';
import { addDays, DEFAULT_SHIFT, isWorkingDay, leaveBalances, leaveDates, leaveYearLabel, leaveYearOf, leaveYearRange, quotaFor } from '@capms/shared';
import { Attendance, Company, EmployeeProfile, Holiday, LeaveBalance, LeaveRequest, LeaveType, Notification, Role, Setting, User } from '../src/models/index.js';
import { openLeaveYears } from '../src/services/leave.service.js';
import { dayKey, momentAt } from '../src/utils/dateRange.js';
import { app, bearer, outbox, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const call = (method, url, token, body) => request(app)[method](`/api/v1${url}`).set(bearer(token)).send(body);
const api = (method, url, token, body) => call(method, `/leave${url}`, token, body);
const codeOf = async (res) => (await res).body.code;
const today = dayKey(new Date(), 'Asia/Kolkata');
const YEAR = leaveYearOf(today, 4);
let owner;
let manager;
let arjun;
let ids;
let firm;
let types;

/** `n` working days in a row, starting at least `after` days from now and inside this leave year. */
function workdays(n, after = 1) {
  for (let i = after; ; i += 1) {
    const run = Array.from({ length: n }, (_, k) => addDays(today, i + k));
    if (run.every((d) => isWorkingDay(DEFAULT_SHIFT, d)) && leaveYearOf(run[0], 4) === leaveYearOf(run.at(-1), 4)) return run;
  }
}
const ask = (token, code, dates, more = {}) => api('post', '/requests', token, { leaveTypeId: types[code], from: dates[0], to: dates.at(-1), reason: 'Personal work', ...more });
const decide = (token, id, decision = 'approved', note = '') => api('post', `/requests/${id}/decide`, token, { decision, note });
const balance = async (code, token = arjun) => (await api('get', '/mine', token)).body.data.balances.find((b) => b.type.code === code);
const rules = (values) => unscoped(() => Setting.create({ companyId: firm._id, section: 'leave', values: { yearStartMonth: 4, approvalLevels: 1, backdateDays: 7, ...values } }));

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  firm = await Company.findOne({ name: 'Sharma & Associates' });
  await unscoped(() => Promise.all([LeaveRequest.deleteMany({}), Holiday.deleteMany({}), Attendance.deleteMany({}), EmployeeProfile.updateMany({}, { joiningDate: '2020-01-01' })]));
  ids = Object.fromEntries((await User.find({ companyId: firm._id })).map((u) => [u.email.split('@')[0], String(u._id)]));
  types = Object.fromEntries((await unscoped(() => LeaveType.find({ companyId: firm._id }))).map((t) => [t.code, String(t._id)]));
  owner = (await signIn('owner@sharma-ca.test')).token;
  manager = (await signIn('priya@sharma-ca.test')).token;
  arjun = (await signIn('arjun@sharma-ca.test')).token;
});

describe('rules', () => {
  it('names and bounds leave years', () => {
    expect(leaveYearOf('2026-03-31', 4)).toBe(2025);
    expect(leaveYearOf('2026-04-01', 4)).toBe(2026);
    expect(leaveYearOf('2026-01-01', 1)).toBe(2026);
    expect(leaveYearRange(2025, 4)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
    expect(leaveYearRange(2026, 1)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(leaveYearLabel(2099, 4)).toBe('2099-00');
  });
  it('gives people who join during the year a share', () => {
    expect(quotaFor(12, 2025, 4, '2020-01-01')).toBe(12);
    expect(quotaFor(12, 2025, 4, '2025-04-01')).toBe(12);
    expect(quotaFor(12, 2025, 4, '2025-10-20')).toBe(6);
    expect(quotaFor(7, 2025, 4, '2026-03-05')).toBe(0.5);
    expect(quotaFor(12, 2025, 4, '2026-04-01')).toBe(0);
  });
  it('carries over up to the limit, never a debt', () => {
    const y = (year, more) => ({ year, quota: 15, carryForwardMax: 10, adjustment: 0, encashed: 0, used: 0, pending: 0, ...more });
    expect(leaveBalances([y(2023, { used: 3 }), y(2024, { used: 1, encashed: 4, pending: 2 })]).at(-1)).toMatchObject({ opening: 10, balance: 20, available: 18 });
    expect(leaveBalances([y(2023, { used: 17 }), y(2024)]).at(-1)).toMatchObject({ opening: 0, balance: 15 });
  });
  it('does not count days off', () => {
    // 8 Nov 2025 is a 2nd Saturday, the 9th a Sunday.
    expect(leaveDates({ from: '2025-11-07', to: '2025-11-11' }, DEFAULT_SHIFT, new Set(['2025-11-10']))).toEqual(['2025-11-07', '2025-11-11']);
  });
});

describe('asking for leave', () => {
  it('previews, asks, holds the days and tells the manager', async () => {
    const dates = workdays(2);
    const preview = await api('post', '/preview', arjun, { leaveTypeId: types.CL, from: dates[0], to: dates[1] });
    expect(preview.body.data).toEqual({ days: 2, available: 12 });
    const res = await ask(arjun, 'CL', dates);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'pending', days: 2 });
    expect(await balance('CL')).toMatchObject({ quota: 12, used: 0, pending: 2, available: 10 });
    expect(outbox.at(-1)).toMatchObject({ to: 'priya@sharma-ca.test' });
    const bell = await call('get', '/notifications', manager);
    expect(bell.body.meta.unread).toBe(1);
    expect(bell.body.data[0]).toMatchObject({ kind: 'leaveRequest', path: 'leave', read: false });
    await call('post', '/notifications/read', manager, {});
    expect((await call('get', '/notifications', manager)).body.meta.unread).toBe(0);
    // Withdrawing gives the days back.
    expect((await api('delete', `/requests/${res.body.data.id}`, arjun)).status).toBe(200);
    expect(await balance('CL')).toMatchObject({ pending: 0, available: 12 });
  });

  it('refuses too many days, overlaps, old dates and days off', async () => {
    await unscoped(() => LeaveType.updateOne({ _id: types.CL }, { yearlyQuota: 1 }));
    const dates = workdays(2);
    const over = await ask(arjun, 'CL', dates);
    expect(over.status).toBe(400);
    expect(over.body.details[0]).toMatchObject({ path: 'to' });
    expect((await ask(arjun, 'LOP', dates)).status).toBe(201); // unpaid leave has no limit
    expect((await ask(arjun, 'SL', [dates[1]])).body.details[0].message).toMatch(/already have leave/);
    expect((await ask(arjun, 'SL', [addDays(today, -8)])).body.details[0].path).toBe('from');
    await unscoped(() => Holiday.create({ companyId: firm._id, name: 'Local holiday', date: workdays(1, 20)[0] }));
    expect((await ask(arjun, 'SL', workdays(1, 20))).body.details[0].message).toMatch(/days off/);
    expect(await codeOf(ask(owner, 'SL', dates))).toBe('OWNER_NOT_TRACKED');
  });

  it('takes the two halves of a day separately', async () => {
    const day = workdays(1);
    expect((await ask(arjun, 'CL', day, { halfDay: 'first' })).body.data.days).toBe(0.5);
    expect((await ask(arjun, 'SL', day, { halfDay: 'first' })).status).toBe(400);
    expect((await ask(arjun, 'SL', day, { halfDay: 'second' })).status).toBe(201);
    expect((await ask(arjun, 'CL', workdays(2, 10), { halfDay: 'first' })).status).toBe(400);
  });
});

describe('deciding', () => {
  it('approves once, emails the employee and marks the register', async () => {
    const dates = workdays(1);
    const { id } = (await ask(arjun, 'CL', dates)).body.data;
    expect(await codeOf(decide(arjun, id))).toBe('PERMISSION_DENIED');
    expect((await decide(manager, id)).body.data.status).toBe('approved');
    expect(await codeOf(decide(owner, id))).toBe('NOT_PENDING');
    expect(outbox.at(-1)).toMatchObject({ to: 'arjun@sharma-ca.test' });
    expect(await balance('CL')).toMatchObject({ used: 1, available: 11 });
    const month = (await call('get', `/attendance/mine?month=${dates[0].slice(0, 7)}`, arjun)).body.data;
    expect(month.cells.find((c) => c.date === dates[0])).toMatchObject({ status: 'leave', payable: 1, leave: { code: 'CL', paid: true } });
    expect(month.totals.leave).toBe(1);
  });

  it('adds a half day of leave to a half day of work, and pays nothing for unpaid leave', async () => {
    const day = '2025-11-12';
    const leave = { companyId: firm._id, userId: ids.arjun, from: day, to: day, dates: [day], year: 2025, reason: 'x', status: 'approved' };
    await unscoped(async () => {
      await Attendance.create({ companyId: firm._id, userId: ids.arjun, date: day, clockIn: momentAt(day, 840, 'Asia/Kolkata'), clockOut: momentAt(day, 1110, 'Asia/Kolkata'), status: 'half_day', late: true, lateMinutes: 270, workedMinutes: 270 });
      await LeaveRequest.create([
        { ...leave, leaveTypeId: types.CL, code: 'CL', paid: true, days: 0.5, halfDay: 'first' },
        { ...leave, leaveTypeId: types.LOP, code: 'LOP', paid: false, days: 1, from: '2025-11-13', to: '2025-11-13', dates: ['2025-11-13'] },
      ]);
    });
    const { cells, totals } = (await call('get', '/attendance/mine?month=2025-11', arjun)).body.data;
    expect(cells[11]).toMatchObject({ status: 'half_day', late: false, payable: 1 });
    expect(cells[12]).toMatchObject({ status: 'leave', payable: 0 });
    expect(totals.leave).toBe(1.5);
  });

  it('needs two people when the firm wants two approvals', async () => {
    await rules({ approvalLevels: 2 });
    const { id } = (await ask(arjun, 'CL', workdays(1))).body.data;
    expect((await decide(manager, id)).body.data).toMatchObject({ status: 'pending', approvals: [{ by: { name: 'Priya Nair' } }] });
    expect(await codeOf(decide(manager, id))).toBe('ALREADY_APPROVED');
    expect((await decide(owner, id)).body.data.status).toBe('approved');
  });

  it('stops people from approving their own leave or overspending', async () => {
    const own = (await ask(manager, 'CL', workdays(1))).body.data;
    expect(await codeOf(decide(manager, own.id))).toBe('SELF_CHANGE');
    const { id } = (await ask(arjun, 'CL', workdays(2))).body.data;
    await unscoped(() => LeaveType.updateOne({ _id: types.CL }, { yearlyQuota: 1 }));
    expect(await codeOf(decide(owner, id))).toBe('NO_BALANCE');
    expect((await decide(owner, id, 'rejected')).status).toBe(400); // needs a reason
    expect((await decide(owner, id, 'rejected', 'Busy week')).body.data.status).toBe('rejected');
  });

  it('lets the employee cancel before it starts, and someone with the permission after', async () => {
    const future = (await ask(arjun, 'CL', workdays(1))).body.data.id;
    await decide(manager, future);
    expect((await api('delete', `/requests/${future}`, arjun)).status).toBe(200);
    expect(await balance('CL')).toMatchObject({ used: 0 });
    const started = await unscoped(() => LeaveRequest.create({ companyId: firm._id, userId: ids.arjun, leaveTypeId: types.CL, code: 'CL', paid: true, from: today, to: today, dates: [today], days: 1, year: YEAR, reason: 'x', status: 'approved' }));
    expect(await codeOf(api('delete', `/requests/${started._id}`, arjun))).toBe('LEAVE_STARTED');
    expect((await api('delete', `/requests/${started._id}`, manager)).status).toBe(404); // a Manager has no leave.delete
    expect((await api('delete', `/requests/${started._id}`, owner)).status).toBe(200);
  });
});

describe('balances and calendar', () => {
  it('opens a leave year once and carries earned leave over', async () => {
    await unscoped(() => LeaveBalance.create({ companyId: firm._id, userId: ids.arjun, leaveTypeId: types.EL, year: YEAR - 1, quota: 15, carryForwardMax: 10 }));
    expect((await openLeaveYears()).opened).toBeGreaterThan(0);
    expect((await openLeaveYears()).opened).toBe(0);
    expect(await balance('EL')).toMatchObject({ opening: 10, quota: 15, available: 25 });
    // New days on the leave type count for this year, not for last year.
    const type = (await call('get', '/firm/lists/leave_type', owner)).body.data.find((t) => t.code === 'EL');
    await call('put', `/firm/lists/leave_type/${type.id}`, owner, { ...type, yearlyQuota: 20 });
    expect(await balance('EL')).toMatchObject({ opening: 10, quota: 20 });
  });

  it('adjusts and cashes in days', async () => {
    const set = (token, code, more) => api('put', `/balances/${ids.arjun}`, token, { leaveTypeId: types[code], year: YEAR, adjustment: 0, encashed: 0, ...more });
    expect(await codeOf(set(manager, 'EL', { adjustment: 2 }))).toBe('PERMISSION_DENIED');
    expect((await set(owner, 'CL', { encashed: 1 })).status).toBe(400);
    expect((await set(owner, 'EL', { encashed: 16 })).status).toBe(400);
    expect((await set(owner, 'EL', { adjustment: 2, encashed: 5 })).status).toBe(200);
    expect(await balance('EL')).toMatchObject({ adjustment: 2, encashed: 5, available: 12 });
    const team = (await api('get', '/balances?search=arjun', manager)).body.data;
    expect(team.rows).toHaveLength(1);
  });

  it('hides the type of leave from colleagues and other firms see nothing', async () => {
    const dates = workdays(1);
    const { id } = (await ask(arjun, 'SL', dates)).body.data;
    const url = `/calendar?from=${today}&to=${addDays(today, 60)}`;
    const neha = (await signIn('neha@sharma-ca.test')).token;
    expect((await api('get', url, neha)).body.data.leaves).toEqual([]);
    await decide(manager, id);
    const [seen] = (await api('get', url, neha)).body.data.leaves;
    expect(seen).toMatchObject({ from: dates[0], user: { name: 'Arjun Mehta' } });
    expect(seen.code).toBeUndefined();
    expect((await api('get', '/requests?scope=team', neha)).body.data).toEqual([]);
    const other = (await signIn('owner@iyerpatel.test')).token;
    expect((await api('get', url, other)).body.data.leaves).toEqual([]);
    expect((await decide(other, id)).status).toBe(404);
  });

  it('keeps a used leave type, and honours switched-off emails', async () => {
    await call('put', '/notifications/preferences', manager, { email: false });
    const sent = outbox.length;
    await ask(arjun, 'SL', workdays(1));
    expect(outbox).toHaveLength(sent);
    expect(await unscoped(() => Notification.countDocuments({ userId: ids.priya }))).toBe(1);
    expect(await codeOf(call('delete', `/firm/lists/leave_type/${types.SL}`, owner))).toBe('IN_USE');
    expect(await unscoped(() => Role.countDocuments({ companyId: firm._id }))).toBeGreaterThan(0);
  });
});
