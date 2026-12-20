import ExcelJS from 'exceljs';
import request from 'supertest';
import { assessDay, DEFAULT_SHIFT, isWorkingDay } from '@capms/shared';
import { Attendance, AttendanceRequest, Branch, Company, EmployeeProfile, Holiday, Role, Setting, User } from '../src/models/index.js';
import { autoClockOut } from '../src/services/attendance.service.js';
import { dayKey, minutesInDay, momentAt } from '../src/utils/dateRange.js';
import { app, bearer, outbox, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const TZ = 'Asia/Kolkata';
const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1/attendance${url}`).set(bearer(token)).send(body);
const codeOf = async (res) => (await res).body.code;
const daysAgo = (n) => dayKey(new Date(Date.now() - n * 86_400_000), TZ);
const today = daysAgo(0);
// A past month with no holidays in it: Nov 2025. The demo employees joined before it.
const MONTH = '2025-11';
let owner;
let manager;
let arjun;
let ids;
let firm;

const rules = (values) =>
  unscoped(() => Setting.create({ companyId: firm._id, section: 'attendance', values: { allowedIps: [], captureLocation: false, geofence: false, autoClockOutAt: '23:30', correctionDays: 30, ...values } }));
const register = async (token = owner, month = MONTH) => (await api('get', `/register?month=${month}`, token)).body.data;
const cellOf = async (date, who = 'arjun') => (await register(owner, date.slice(0, 7))).rows.find((r) => r.user.id === ids[who]).cells.find((c) => c.date === date);

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  firm = await Company.findOne({ name: 'Sharma & Associates' });
  await unscoped(() => Promise.all([Attendance.deleteMany({}), EmployeeProfile.updateMany({}, { joiningDate: '2025-01-01' })]));
  ids = Object.fromEntries((await User.find({ companyId: firm._id })).map((u) => [u.email.split('@')[0], String(u._id)]));
  owner = (await signIn('owner@sharma-ca.test')).token;
  manager = (await signIn('priya@sharma-ca.test')).token;
  arjun = (await signIn('arjun@sharma-ca.test')).token;
});

describe('rules', () => {
  const at = (h, m = 0) => h * 60 + m;
  it('judges a day by arrival and hours', () => {
    const judge = (...a) => assessDay(DEFAULT_SHIFT, ...a);
    expect(judge(at(9, 40), at(18, 30))).toEqual({ status: 'present', late: false, lateMinutes: 0, workedMinutes: 530 });
    expect(judge(at(9, 41), at(18, 30))).toMatchObject({ status: 'present', late: true, lateMinutes: 11 });
    expect(judge(at(9, 30), at(14))).toMatchObject({ status: 'half_day' });
    expect(judge(at(11, 31), at(20))).toMatchObject({ status: 'half_day', late: true }); // over 2 hours late
    expect(judge(at(9, 30), at(12))).toMatchObject({ status: 'absent' });
    expect(judge(at(9, 30))).toMatchObject({ status: 'present', workedMinutes: 0 });
  });
  it('knows weekly offs, including alternate Saturdays', () => {
    expect(['2025-11-01', '2025-11-08', '2025-11-15', '2025-11-22', '2025-11-29', '2025-11-30'].map((d) => isWorkingDay(DEFAULT_SHIFT, d))).toEqual([true, false, true, false, true, false]);
  });
  it('converts clock times in a zone with daylight saving', () => {
    const moment = momentAt('2026-07-01', 570, 'America/New_York');
    expect(moment.toISOString()).toBe('2026-07-01T13:30:00.000Z');
    expect(minutesInDay(moment, 'America/New_York')).toBe(570);
  });
});

describe('clocking in and out', () => {
  it('records one pair a day', async () => {
    expect(await codeOf(api('post', '/clock-out', arjun, {}))).toBe('NOT_CLOCKED_IN');
    const res = await api('post', '/clock-in', arjun, {});
    expect(res.body.data.record).toMatchObject({ date: today, open: true, clockOut: null });
    expect(await codeOf(api('post', '/clock-in', arjun, {}))).toBe('ALREADY_CLOCKED_IN');
    const out = await api('post', '/clock-out', arjun, {});
    expect(out.body.data.record.open).toBe(false);
    expect(out.body.data.record.clockOut).toMatch(/^\d\d:\d\d$/);
    expect(await codeOf(api('post', '/clock-out', arjun, {}))).toBe('NOT_CLOCKED_IN');
    expect(await codeOf(api('post', '/clock-in', owner, {}))).toBe('OWNER_NOT_TRACKED');
  });

  it('can be limited to the office network', async () => {
    await rules({ allowedIps: ['203.0.113.0/24'] });
    const from = (ip) => request(app).post('/api/v1/attendance/clock-in').set({ ...bearer(arjun), 'X-Forwarded-For': ip }).send({});
    expect(await codeOf(from('198.51.100.7'))).toBe('NETWORK_NOT_ALLOWED');
    expect((await from('203.0.113.9')).status).toBe(200);
    expect((await unscoped(() => Attendance.findOne({}))).inPlace.ip).toBe('203.0.113.9');
  });

  it('can be limited to the area around the office', async () => {
    await rules({ geofence: true });
    await unscoped(() => Branch.updateOne({ companyId: firm._id }, { latitude: 18.9256, longitude: 72.8242, radiusM: 200 }));
    expect(await codeOf(api('post', '/clock-in', arjun, {}))).toBe('LOCATION_NEEDED');
    expect(await codeOf(api('post', '/clock-in', arjun, { latitude: 18.93, longitude: 72.8242 }))).toBe('OUTSIDE_OFFICE'); // about 490 m
    expect((await api('post', '/clock-in', arjun, { latitude: 18.9266, longitude: 72.8242, accuracy: 20 })).status).toBe(200); // about 110 m
  });

  it('closes forgotten days at the end of the shift, once', async () => {
    const clockedIn = momentAt('2025-11-03', 9 * 60 + 30, TZ);
    await unscoped(() => Attendance.create({ companyId: firm._id, userId: ids.arjun, date: '2025-11-03', clockIn: clockedIn, open: true, status: 'present', shift: DEFAULT_SHIFT }));
    expect(await autoClockOut(momentAt('2025-11-03', 23 * 60 + 29, TZ))).toEqual({ closed: 0 });
    expect(await autoClockOut(momentAt('2025-11-03', 23 * 60 + 30, TZ))).toEqual({ closed: 1 });
    expect(await autoClockOut()).toEqual({ closed: 0 });
    expect(await cellOf('2025-11-03')).toMatchObject({ clockOut: '18:30', autoClosed: true, status: 'present', workedMinutes: 540 });
  });
});

describe('register', () => {
  it('fills in absences, weekly offs, holidays and days before joining', async () => {
    await unscoped(() => Holiday.create({ companyId: firm._id, name: 'Guru Nanak Jayanti', date: '2025-11-05' }));
    await unscoped(() => EmployeeProfile.updateOne({ userId: ids.arjun }, { joiningDate: '2025-11-04', leavingDate: '2025-11-27' }));
    const { rows, days } = await register();
    expect(days).toHaveLength(30);
    expect(rows.map((r) => r.user.name)).toEqual(['Arjun Mehta', 'Neha Kulkarni', 'Priya Nair']);
    const at = (d) => rows[0].cells[d - 1];
    expect([3, 4, 5, 8, 9, 28].map((d) => at(d).status)).toEqual([null, 'absent', 'holiday', 'week_off', 'week_off', null]);
    expect(at(5).holiday).toBe('Guru Nanak Jayanti');
    expect(rows[0].totals).toMatchObject({ present: 0, holiday: 1, week_off: 5, absent: 18 });
  });

  it('never marks today or later as absent', async () => {
    const { rows } = await register(owner, today.slice(0, 7));
    expect(rows[0].cells.filter((c) => c.date >= today).every((c) => c.status !== 'absent')).toBe(true);
  });

  it('is for people who manage attendance; others see only their own month', async () => {
    expect((await api('get', `/register?month=${MONTH}`, arjun)).status).toBe(403);
    expect((await api('get', `/register?month=${MONTH}`, manager)).status).toBe(200);
    expect((await api('get', `/mine?month=${MONTH}`, arjun)).body.data.cells).toHaveLength(30);
    expect((await api('get', '/register?month=2025-13', owner)).status).toBe(400);
    const names = (await api('get', `/register?month=${MONTH}`, (await signIn('owner@iyerpatel.test')).token)).body.data.rows.map((r) => r.user.name);
    expect(names).toEqual(['Sana Khan', 'Vikram Rao']);
  });

  it('can be edited by hand and cleared again', async () => {
    const url = `/register/${ids.arjun}/2025-11-04`;
    expect((await api('put', url, manager, { status: 'present' })).status).toBe(403); // approve is not edit
    expect((await api('put', url, owner, { clockIn: '10:00' })).body.details[0].path).toBe('clockOut');
    expect((await api('put', url, owner, { clockIn: '10:00', clockOut: '18:30', note: 'Badge broken' })).status).toBe(200);
    expect(await cellOf('2025-11-04')).toMatchObject({ status: 'present', late: true, lateMinutes: 30, source: 'manual', note: 'Badge broken' });
    await api('put', url, owner, { status: 'half_day' });
    expect(await cellOf('2025-11-04')).toMatchObject({ status: 'half_day', late: false, clockIn: null });
    await api('delete', url, owner);
    expect((await cellOf('2025-11-04')).status).toBe('absent');
    expect((await api('put', `/register/${ids.arjun}/2999-01-01`, owner, { status: 'present' })).status).toBe(400);
    expect((await api('put', `/register/${ids.owner}/2025-11-04`, owner, { status: 'present' })).body.code).toBe('OWNER_NOT_TRACKED');
  });

  it('exports an Excel file', async () => {
    await api('put', `/register/${ids.arjun}/2025-11-04`, owner, { clockIn: '10:00', clockOut: '18:30' });
    const res = await request(app).get(`/api/v1/attendance/register/export?month=${MONTH}`).set(bearer(owner)).buffer().parse((r, done) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c)).on('end', () => done(null, Buffer.concat(chunks)));
    });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.body);
    const row = book.worksheets[0].getRow(5);
    expect([row.getCell(1).value, row.getCell(2).value, row.getCell(7).value]).toEqual(['EMP002', 'Arjun Mehta', 'P*']);
    expect((await api('get', `/register/export?month=${MONTH}`, manager)).status).toBe(403);
  });
});

describe('corrections', () => {
  const ask = (body = {}, token = arjun) => api('post', '/requests', token, { date: daysAgo(2), clockIn: '09:30', clockOut: '18:30', reason: 'Forgot to clock in', ...body });
  const decide = (id, decision, token = manager, note = '') => api('post', `/requests/${id}/decide`, token, { decision, note });

  it('are approved by the manager and change the register', async () => {
    const { id } = (await ask()).body.data;
    expect(outbox.at(-1)).toMatchObject({ to: 'priya@sharma-ca.test', subject: 'Arjun Mehta asked for an attendance correction' });
    expect(await codeOf(ask())).toBe('ALREADY_REQUESTED');
    expect((await api('get', '/today', manager)).body.data.pendingRequests).toBe(1);
    const both = await Promise.all([decide(id, 'approved'), decide(id, 'approved', owner)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await cellOf(daysAgo(2))).toMatchObject({ status: 'present', source: 'correction', clockIn: '09:30' });
    expect(outbox.at(-1)).toMatchObject({ to: 'arjun@sharma-ca.test', subject: 'Your attendance correction was approved' });
  });

  it('need a reason to reject, and leave the day alone', async () => {
    const { id } = (await ask()).body.data;
    expect((await decide(id, 'rejected')).status).toBe(400);
    expect((await decide(id, 'rejected', manager, 'You were on leave')).body.data).toMatchObject({ status: 'rejected', decidedBy: 'Priya Nair' });
    expect(await unscoped(() => Attendance.countDocuments({}))).toBe(0);
    expect((await ask()).status).toBe(201); // may try again
  });

  it('cannot be approved by the person asking', async () => {
    const { id } = (await ask({}, manager)).body.data;
    expect(outbox.at(-1).to).toBe('owner@sharma-ca.test');
    expect(await codeOf(decide(id, 'approved', manager))).toBe('SELF_CHANGE');
    expect((await decide(id, 'approved', owner)).status).toBe(200);
  });

  it('stay inside the allowed period, and are private', async () => {
    expect((await ask({ date: daysAgo(40) })).body.details[0].message).toContain('30 days');
    expect((await ask({ date: daysAgo(-1) })).status).toBe(400);
    expect((await ask({ clockOut: '09:00' })).body.details[0].path).toBe('clockOut');
    const { id } = (await ask()).body.data;
    const list = async (token, query = '') => (await api('get', `/requests${query}`, token)).body.data.length;
    const neha = (await signIn('neha@sharma-ca.test')).token;
    expect([await list(arjun), await list(neha, '?scope=team'), await list(manager), await list(manager, '?scope=team')]).toEqual([1, 0, 0, 1]);
    expect((await api('delete', `/requests/${id}`, neha)).status).toBe(404);
    expect((await decide(id, 'approved', (await signIn('owner@iyerpatel.test')).token)).status).toBe(404);
    expect((await api('delete', `/requests/${id}`, arjun)).status).toBe(200);
    expect(await unscoped(() => AttendanceRequest.countDocuments({}))).toBe(0);
  });

  it('send no email when the firm has switched it off', async () => {
    await unscoped(() => Setting.create({ companyId: firm._id, section: 'notifications', values: { attendanceRequest: false, attendanceDecision: false } }));
    outbox.length = 0;
    const { id } = (await ask()).body.data;
    await decide(id, 'approved');
    expect(outbox).toEqual([]);
  });
});

it('is closed when the plan does not include attendance', async () => {
  await Company.updateOne({ _id: firm._id }, { $pull: { modules: 'attendance' } });
  expect(await codeOf(api('get', '/today', arjun))).toBe('MODULE_NOT_IN_PLAN');
  expect(await unscoped(() => Role.countDocuments({ companyId: firm._id }))).toBeGreaterThan(0);
});
