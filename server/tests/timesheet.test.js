import request from 'supertest';
import ExcelJS from 'exceljs';
import { addDays, weekStartOf } from '@capms/shared';
import { Client, Company, EmployeeProfile, Holiday, LeaveRequest, Notification, Task, TimeEntry, Timesheet, User } from '../src/models/index.js';
import { dayKey } from '../src/utils/dateRange.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1/timesheet${url}`).set(bearer(token)).send(body);
const today = dayKey(new Date(), 'Asia/Kolkata');
const monday = addDays(weekStartOf(today), -7); // last week, so every day has passed
let firm;
let ids;
let clients;
let owner;
let manager;
let arjun;

const log = (token, body = {}) => api('post', '/entries', token, { date: monday, clientId: clients[0], hours: 2, billable: true, ...body });

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  firm = await Company.findOne({ name: 'Sharma & Associates' });
  await unscoped(() => Promise.all([TimeEntry.deleteMany({}), Timesheet.deleteMany({}), LeaveRequest.deleteMany({}), Holiday.deleteMany({}), EmployeeProfile.updateMany({}, { joiningDate: '2020-01-01' })]));
  ids = Object.fromEntries((await User.find({ companyId: firm._id })).map((u) => [u.email.split('@')[0], String(u._id)]));
  clients = (await unscoped(() => Client.find({ companyId: firm._id }).sort({ code: 1 }))).map((c) => String(c._id));
  owner = (await signIn('owner@sharma-ca.test')).token;
  manager = (await signIn('priya@sharma-ca.test')).token;
  arjun = (await signIn('arjun@sharma-ca.test')).token;
});

it('knows the Monday of any day', () => {
  expect(['2026-12-20', '2026-12-21', '2027-01-01'].map(weekStartOf)).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
});

describe('logging hours', () => {
  it('adds, changes and deletes while the week is open', async () => {
    const week = (await log(arjun, { hours: 1.25, notes: 'Vouching' })).body.data;
    expect(week).toMatchObject({ start: monday, status: 'draft', hours: 1.25, billableHours: 1.25, entries: [{ client: { id: clients[0] }, notes: 'Vouching', billed: false }] });
    const [{ id }] = week.entries;
    const saved = await api('put', `/entries/${id}`, arjun, { date: addDays(monday, 1), hours: 3, notes: 'Training', billable: false });
    expect(saved.body.data).toMatchObject({ hours: 3, billableHours: 0, entries: [{ client: null, date: addDays(monday, 1) }] });
    expect((await api('put', `/entries/${id}`, manager, { date: monday, hours: 1, notes: 'x' })).status).toBe(404);
    expect((await api('delete', `/entries/${id}`, arjun)).body.data.entries).toEqual([]);
  });
  it('refuses impossible hours', async () => {
    const path = async (over) => (await log(arjun, over)).body.details?.[0]?.path;
    expect(await path({ hours: 1.1 })).toBe('hours');
    expect(await path({ date: addDays(today, 1) })).toBe('date');
    expect(await path({ clientId: null, notes: 'x' })).toBe('clientId'); // nobody to bill
    expect(await path({ clientId: null, billable: false })).toBe('notes');
    await log(arjun, { hours: 20 });
    expect(await path({ hours: 5 })).toBe('hours');
  });
  it('takes the client from the task, and only tasks one can see', async () => {
    const tasks = await unscoped(() => Task.find({ companyId: firm._id }));
    const mine = tasks.find((t) => t.assigneeIds.map(String).includes(ids.arjun));
    const other = tasks.find((t) => !t.assigneeIds.map(String).includes(ids.arjun));
    expect((await log(arjun, { clientId: null, taskId: String(mine._id) })).body.data.entries[0]).toMatchObject({ client: { id: String(mine.clientId) }, task: { title: mine.title } });
    expect((await log(arjun, { clientId: null, taskId: String(other._id) })).body.details[0].path).toBe('taskId');
    const wrong = clients.find((c) => c !== String(mine.clientId));
    expect((await log(arjun, { clientId: wrong, taskId: String(mine._id) })).body.details[0].path).toBe('taskId');
  });
});

describe('approval', () => {
  it('locks a sent week, and opens it again when sent back', async () => {
    expect((await api('post', `/weeks/${monday}/submit`, arjun)).body.code).toBe('EMPTY_WEEK');
    const { id } = (await log(arjun)).body.data.entries[0];
    expect((await api('post', `/weeks/${monday}/submit`, arjun)).body.data.status).toBe('submitted');
    expect((await log(arjun)).body.code).toBe('WEEK_LOCKED');
    expect((await api('delete', `/entries/${id}`, arjun)).body.code).toBe('WEEK_LOCKED');
    expect((await api('post', `/weeks/${monday}/recall`, arjun)).body.data.status).toBe('draft');
    await api('post', `/weeks/${monday}/submit`, arjun);
    expect(await unscoped(() => Notification.countDocuments({ userId: ids.priya, kind: 'timesheetSubmitted' }))).toBe(2);

    const [sheet] = (await api('get', '/sheets?status=submitted', manager)).body.data;
    expect(sheet).toMatchObject({ user: { id: ids.arjun }, start: monday, hours: 2, billableHours: 2 });
    expect((await api('get', `/users/${ids.arjun}/weeks/${monday}`, manager)).body.data.entries).toHaveLength(1);
    expect((await api('post', `/sheets/${sheet.id}/decide`, manager, { decision: 'rejected' })).status).toBe(400);
    expect((await api('post', `/sheets/${sheet.id}/decide`, manager, { decision: 'rejected', note: 'Add notes' })).status).toBe(200);
    expect((await api('get', `/weeks/${monday}`, arjun)).body.data).toMatchObject({ status: 'rejected', note: 'Add notes' });
    expect((await log(arjun)).status).toBe(201);
    await api('post', `/weeks/${monday}/submit`, arjun);
    expect((await api('post', `/sheets/${sheet.id}/decide`, manager, { decision: 'approved' })).status).toBe(200);
    expect(await unscoped(() => TimeEntry.countDocuments({ approved: true }))).toBe(2);
    expect((await api('post', `/sheets/${sheet.id}/decide`, manager, { decision: 'approved' })).body.code).toBe('NOT_PENDING');

    await unscoped(() => TimeEntry.updateOne({}, { invoiceId: firm._id }));
    expect((await api('post', `/sheets/${sheet.id}/reopen`, owner)).body.code).toBe('HOURS_BILLED');
    await unscoped(() => TimeEntry.updateMany({}, { invoiceId: null }));
    expect((await api('post', `/sheets/${sheet.id}/reopen`, manager)).status).toBe(403);
    expect((await api('post', `/sheets/${sheet.id}/reopen`, owner)).status).toBe(200);
    expect(await unscoped(() => TimeEntry.countDocuments({ approved: true }))).toBe(0);
  });
  it('needs no approval for the owner, and nobody approves their own', async () => {
    await log(owner);
    expect((await api('post', `/weeks/${monday}/submit`, owner)).body.data.status).toBe('approved');
    await log(manager);
    await api('post', `/weeks/${monday}/submit`, manager);
    const [own] = (await api('get', '/sheets?status=submitted', manager)).body.data;
    expect((await api('post', `/sheets/${own.id}/decide`, manager, { decision: 'approved' })).body.code).toBe('SELF_CHANGE');
    expect((await api('get', '/sheets', arjun)).status).toBe(403);
    expect((await api('get', `/weeks/${addDays(monday, 1)}`, arjun)).status).toBe(400);
  });
});

describe('reports', () => {
  const range = `from=${monday}&to=${addDays(monday, 4)}`;
  it('compares billable hours with the hours people could work', async () => {
    await log(arjun, { hours: 8 });
    await log(arjun, { hours: 4, billable: false, clientId: clients[1] });
    // Tuesday is a holiday and Wednesday is leave, so three days of 7 hours are left.
    await unscoped(() => Holiday.create({ companyId: firm._id, name: 'Local holiday', date: addDays(monday, 1) }));
    await unscoped(() => LeaveRequest.collection.insertOne({ companyId: firm._id, userId: arjunId(), status: 'approved', from: addDays(monday, 2), to: addDays(monday, 2), dates: [addDays(monday, 2)], halfDay: '' }));
    const { rows, total } = (await api('get', `/report?by=employee&${range}`, manager)).body.data;
    const row = rows.find((r) => r.id === ids.arjun);
    expect(row).toMatchObject({ hours: 12, billableHours: 8, capacityHours: 21, utilisation: 38 });
    expect(total.hours).toBe(12);
    const byClient = (await api('get', `/report?by=client&${range}`, manager)).body.data.rows;
    expect(byClient).toMatchObject([{ id: clients[0], hours: 8, billableHours: 8 }, { id: clients[1], hours: 4, billableHours: 0 }]);
    expect((await api('get', `/report?by=client&approved=true&${range}`, manager)).body.data.rows).toEqual([]);
    expect((await api('get', `/report?${range}`, arjun)).status).toBe(403);
  });
  it('exports to Excel', async () => {
    await log(arjun, { hours: 8 });
    const res = await api('get', `/report/export?by=client&${range}`, owner).buffer().parse((r, cb) => {
      const parts = [];
      r.on('data', (d) => parts.push(d)).on('end', () => cb(null, Buffer.concat(parts)));
    });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.body);
    expect(book.worksheets[0].getRow(3).values.slice(1)).toEqual(['Deccan Foods Private Limited', 8, 8]);
    expect((await api('get', `/report/export?${range}`, manager)).status).toBe(403);
  });
});

function arjunId() {
  return new User({ _id: ids.arjun })._id;
}
