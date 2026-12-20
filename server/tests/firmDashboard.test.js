import { addDays } from '@capms/shared';
import request from 'supertest';
import { Attendance, Company, Holiday, LeaveRequest, LeaveType, Role, Task, Timesheet, User } from '../src/models/index.js';
import { dayKey } from '../src/utils/dateRange.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const get = async (email) => (await request(app).get('/api/v1/dashboard').set(bearer((await signIn(email)).token))).body.data;
const today = dayKey(new Date(), 'Asia/Kolkata');
let companyId;
let arjun;

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  arjun = await User.findOne({ email: 'arjun@sharma-ca.test' });
  companyId = arjun.companyId;
  await unscoped(() => Promise.all([Task, Attendance, LeaveRequest, Timesheet, Holiday].map((M) => M.deleteMany({ companyId }))));
});

it('gives the owner the firm’s figures', async () => {
  const type = await unscoped(() => LeaveType.findOne({ companyId, paid: true }));
  const task = (title, days, over) => ({ companyId, title, dueDate: addDays(today, days), status: 'todo', assigneeIds: [arjun._id], ...over });
  await unscoped(async () => {
    await Task.create([task('Late', -1), task('Today', 0), task('Finished', -3, { status: 'done' }), task('Next month', 30)]);
    await Attendance.create({ companyId, userId: arjun._id, date: today, clockIn: new Date(), status: 'present', late: true, lateMinutes: 10, shift: {} });
    const neha = await User.findOne({ email: 'neha@sharma-ca.test' });
    await LeaveRequest.create({ companyId, userId: neha._id, leaveTypeId: type._id, code: type.code, paid: true, from: today, to: today, dates: [today], days: 1, year: 2026, reason: 'x', status: 'pending', levels: 1 });
    await Holiday.create([{ companyId, date: addDays(today, 5), name: 'Soon' }, { companyId, date: addDays(today, -5), name: 'Gone' }]);
  });
  const d = await get('owner@sharma-ca.test');
  expect(d.teamTasks).toMatchObject({ overdue: 1, dueToday: 1, dueThisWeek: 1 });
  expect(d.teamTasks.items.map((t) => t.title)).toEqual(['Late', 'Today']);
  expect(d.attendance.in).toEqual([arjun.name]);
  expect(d.attendance.late).toEqual([arjun.name]);
  expect(d.approvals).toMatchObject({ leave: { count: 1, items: [{ days: 1 }] }, corrections: 0, timesheets: 0 });
  expect(d.billing.outstanding).toBeGreaterThan(0);
  expect(d.plan.users).toBeGreaterThan(1);
  expect(d.holidays).toEqual([{ date: addDays(today, 5), name: 'Soon' }]);
  expect(d).toMatchObject({ myTasks: null, leave: null });
});

it('gives an employee their own day, and more only with the permission', async () => {
  const plain = await get('arjun@sharma-ca.test');
  expect(plain).toMatchObject({ attendance: null, approvals: null, billing: null, plan: null, teamTasks: null, myTasks: { overdue: 0, items: [] } });
  expect(plain.leave.balances.length).toBeGreaterThan(0);

  await unscoped(() => Role.collection.updateOne({ _id: arjun.roleId }, { $set: { permissions: ['timesheet.approve', 'billing.view'] } }));
  const more = await get('arjun@sharma-ca.test');
  expect(more.approvals).toEqual({ leave: null, corrections: null, timesheets: 0 });
  expect(more.billing).not.toBeNull();

  await Company.updateOne({ _id: companyId }, { modules: ['tasks'] });
  expect(await get('arjun@sharma-ca.test')).toMatchObject({ approvals: null, billing: null, leave: null, holidays: null, myTasks: { overdue: 0 } });
});
