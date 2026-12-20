import request from 'supertest';
import { addDays, complianceDates, DEFAULT_TASK_STATUSES, occurrence } from '@capms/shared';
import { Client, Company, Notification, Role, Task, TaskSeries, User } from '../src/models/index.js';
import { remindTasks, repeatTasks } from '../src/services/task.service.js';
import { dayKey } from '../src/utils/dateRange.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1/tasks${url}`).set(bearer(token)).send(body);
const today = dayKey(new Date(), 'Asia/Kolkata');
let firm;
let ids;
let clients;
let owner;
let manager;
let arjun;

const make = async (token, body = {}) => (await api('post', '', token, { title: 'File the return', ...body })).body.data;
const edited = (t, over = {}) => ({ title: t.title, description: t.description, clientId: t.client?.id, assigneeIds: t.assignees.map((a) => a.id), priority: t.priority, startDate: t.startDate, dueDate: t.dueDate, checklist: t.steps, repeat: t.repeat, repeatUntil: t.repeatUntil, ...over });

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  firm = await Company.findOne({ name: 'Sharma & Associates' });
  await unscoped(() => Task.deleteMany({}));
  ids = Object.fromEntries((await User.find({ companyId: firm._id })).map((u) => [u.email.split('@')[0], String(u._id)]));
  clients = (await unscoped(() => Client.find({ companyId: firm._id }).sort({ code: 1 }))).map((c) => String(c._id));
  owner = (await signIn('owner@sharma-ca.test')).token;
  manager = (await signIn('priya@sharma-ca.test')).token;
  arjun = (await signIn('arjun@sharma-ca.test')).token;
});

describe('dates', () => {
  it('counts repeats from the first date and keeps month ends', () => {
    expect([0, 1, 2, 3].map((n) => occurrence('2026-01-31', 'monthly', n))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(occurrence('2026-11-30', 'quarterly', 1)).toBe('2027-02-28');
    expect(occurrence('2028-02-29', 'yearly', 1)).toBe('2029-02-28');
    expect(occurrence('2026-12-30', 'weekly', 1)).toBe('2027-01-06');
  });
  it('knows the compliance calendar', () => {
    expect(complianceDates('gstr3b', '2026-12-01', '2027-02-28')).toEqual([{ due: '2026-12-20', period: 'Nov 2026' }, { due: '2027-01-20', period: 'Dec 2026' }, { due: '2027-02-20', period: 'Jan 2027' }]);
    expect(complianceDates('tds_payment', '2026-04-01', '2026-05-31').map((d) => d.due)).toEqual(['2026-04-30', '2026-05-07']);
    expect(complianceDates('tds_return', '2026-04-01', '2027-03-31')).toEqual([
      { due: '2026-05-31', period: 'Q4 FY 2025-26' }, { due: '2026-07-31', period: 'Q1 FY 2026-27' }, { due: '2026-10-31', period: 'Q2 FY 2026-27' }, { due: '2027-01-31', period: 'Q3 FY 2026-27' },
    ]);
    expect(complianceDates('itr', '2026-04-01', '2027-03-31')).toEqual([{ due: '2026-07-31', period: 'FY 2025-26' }]);
  });
});

describe('tasks', () => {
  it('gives a task to people, tells them, and lets them work on it', async () => {
    const t = await make(manager, { clientId: clients[0], assigneeIds: [ids.arjun], dueDate: addDays(today, 3), checklist: [{ text: 'Collect papers' }] });
    expect(t).toMatchObject({ status: 'todo', client: { id: clients[0] }, assignees: [{ id: ids.arjun }], overdue: false, notes: [{ kind: 'activity', text: 'added this task' }] });
    expect(await unscoped(() => Notification.findOne({ userId: ids.arjun, kind: 'taskAssigned' }))).toMatchObject({ path: `tasks?open=${t.id}` });

    const step = await api('patch', `/${t.id}/steps/${t.steps[0].id}`, arjun, { done: true });
    expect(step.body.data.checklist).toEqual({ done: 1, total: 1 });
    await api('post', `/${t.id}/comments`, arjun, { text: 'Papers are here' });
    const done = await api('post', `/${t.id}/move`, arjun, { status: 'done', afterId: null });
    expect(done.body.data).toMatchObject({ status: 'done', completedAt: expect.any(String), comments: 1 });
    expect(done.body.data.notes.map((n) => n.text)).toEqual(['added this task', 'Papers are here', 'moved it from To do to Done']);
    expect((await unscoped(() => Notification.find({ userId: ids.priya, kind: { $in: ['taskComment', 'taskDone'] } }))).map((n) => n.kind).sort()).toEqual(['taskComment', 'taskDone']);
    // Only people who manage tasks, or who made it, may change the rest.
    expect((await api('put', `/${t.id}`, arjun, edited(t))).status).toBe(403);
    expect((await api('patch', `/${t.id}/dates`, arjun, { dueDate: today })).status).toBe(403);
    expect((await api('delete', `/${t.id}`, arjun)).status).toBe(403);
  });

  it('shows employees their own tasks only', async () => {
    const other = await make(owner, { assigneeIds: [ids.priya] });
    await make(owner, { title: 'Mine', assigneeIds: [ids.arjun] });
    expect((await api('get', '', arjun)).body.data.map((t) => t.title)).toEqual(['Mine']);
    expect((await api('get', `/${other.id}`, arjun)).status).toBe(404);
    expect((await api('post', `/${other.id}/comments`, arjun, { text: 'hi' })).status).toBe(404);
    expect((await api('get', '', owner)).body.meta.total).toBe(2);
    expect((await api('get', '/options', arjun)).body.data.people).toHaveLength(1);
  });

  it('needs a permission to give tasks to others', async () => {
    const role = await unscoped(() => Role.create({ companyId: firm._id, scope: 'company', name: 'Solo', permissions: ['tasks.create'] }));
    await unscoped(() => User.updateOne({ _id: ids.arjun }, { roleId: role._id }));
    expect((await api('post', '', arjun, { title: 'For Priya', assigneeIds: [ids.priya] })).body.details[0].path).toBe('assigneeIds');
    const own = await make(arjun, { assigneeIds: [ids.arjun] });
    expect(own.canEdit).toBe(true);
    const stranger = await User.findOne({ companyId: { $nin: [firm._id, null] } });
    expect((await api('post', '', owner, { title: 'Wrong firm', assigneeIds: [String(stranger._id)] })).status).toBe(400);
    expect((await api('post', '', arjun, { title: 'x', dueDate: '2026-02-30' })).status).toBe(400);
  });

  it('edits, keeps ticked steps and writes down what changed', async () => {
    const t = await make(owner, { dueDate: addDays(today, 1), checklist: [{ text: 'One' }, { text: 'Two' }] });
    await api('patch', `/${t.id}/steps/${t.steps[0].id}`, owner, { done: true });
    const res = await api('put', `/${t.id}`, owner, edited(t, { title: 'New title', priority: 'urgent', checklist: [t.steps[0], { text: 'Three' }] }));
    expect(res.body.data.steps).toMatchObject([{ text: 'One', done: true }, { text: 'Three', done: false }]);
    expect(res.body.data.notes.at(-1).text).toBe('renamed it from "File the return", changed the priority to Urgent, changed the checklist');
    expect((await api('delete', `/${t.id}`, owner)).status).toBe(200);
    expect((await api('get', `/${t.id}`, owner)).status).toBe(404);
  });

  it('filters the list', async () => {
    await make(owner, { title: 'Late', dueDate: addDays(today, -1), clientId: clients[1] });
    await make(owner, { title: 'Later', dueDate: addDays(today, 9), priority: 'low' });
    await make(owner, { title: 'Closed', dueDate: addDays(today, -1), status: 'done' });
    const titles = async (q) => (await api('get', `?${q}`, owner)).body.data.map((t) => t.title);
    expect(await titles('status=overdue')).toEqual(['Late']);
    expect(await titles('status=open')).toEqual(['Late', 'Later']);
    expect(await titles(`clientId=${clients[1]}`)).toEqual(['Late']);
    expect(await titles('priority=low&search=LAT')).toEqual(['Later']);
    expect(await titles(`dueFrom=${today}`)).toEqual(['Later']);
  });

  it('stops a client with tasks from being deleted', async () => {
    await make(owner, { clientId: clients[0] });
    const res = await request(app).delete(`/api/v1/clients/${clients[0]}`).set(bearer(owner));
    expect(res.body.code).toBe('CLIENT_IN_USE');
  });

  it('keeps files on the task', async () => {
    const t = await make(owner, { assigneeIds: [ids.arjun] });
    const res = await request(app).post(`/api/v1/tasks/${t.id}/files`).set(bearer(arjun)).attach('file', Buffer.from('%PDF-1.4'), 'Notice.pdf');
    expect(res.body.data).toMatchObject({ files: 1, documents: [{ name: 'Notice.pdf' }] });
    const gone = await api('delete', `/${t.id}/files/${res.body.data.documents[0].id}`, arjun);
    expect(gone.body.data).toMatchObject({ files: 0, documents: [] });
  });
});

describe('board', () => {
  const column = async (id) => (await api('get', '/board', owner)).body.data.find((c) => c.id === id).tasks.map((t) => t.title);
  it('keeps the order people drag tasks into', async () => {
    const [a, b, c] = [await make(owner, { title: 'A1' }), await make(owner, { title: 'B1' }), await make(owner, { title: 'C1' })];
    const start = await column('todo');
    expect([...start].sort()).toEqual(['A1', 'B1', 'C1']);
    await api('post', `/${a.id}/move`, owner, { status: 'todo', afterId: null });
    await api('post', `/${b.id}/move`, owner, { status: 'todo', afterId: a.id });
    await api('post', `/${c.id}/move`, owner, { status: 'todo', afterId: b.id });
    expect(await column('todo')).toEqual(['A1', 'B1', 'C1']);
    // Many moves into the same gap: the column is numbered again when it runs out of room.
    for (let i = 0; i < 12; i += 1) await api('post', `/${i % 2 ? b.id : c.id}/move`, owner, { status: 'todo', afterId: a.id });
    await unscoped(() => Task.updateMany({}, { order: 5 }));
    await api('post', `/${c.id}/move`, owner, { status: 'todo', afterId: a.id });
    expect((await column('todo')).slice(0, 2)).toEqual(['A1', 'C1']);
    await api('post', `/${a.id}/move`, owner, { status: 'review', afterId: null });
    expect(await column('review')).toEqual(['A1']);
    expect((await api('post', `/${a.id}/move`, owner, { status: 'nope', afterId: null })).status).toBe(400);
  });

  it('lets the firm change its columns while they are empty', async () => {
    const put = (statuses) => request(app).put('/api/v1/firm/settings/tasks').set(bearer(owner)).send({ statuses });
    await make(owner, { status: 'review' });
    const without = DEFAULT_TASK_STATUSES.filter((s) => s.id !== 'review');
    expect((await put(without)).body.code).toBe('STATUS_IN_USE');
    const more = [...DEFAULT_TASK_STATUSES, { id: 'filed', name: 'Filed', colour: 'violet', done: true }];
    expect((await put(more)).status).toBe(200);
    expect((await api('get', '/board', owner)).body.data.map((c) => c.name)).toEqual(['To do', 'In progress', 'In review', 'Done', 'Filed']);
    expect((await put(DEFAULT_TASK_STATUSES.filter((s) => !s.done))).status).toBe(400);
  });
});

describe('repeating', () => {
  it('makes the next ones in time, once each, and stops when told', async () => {
    const t = await make(owner, { title: 'Monthly review', dueDate: today, assigneeIds: [ids.arjun], checklist: [{ text: 'Look' }], repeat: 'weekly' });
    expect(t.repeat).toBe('weekly');
    const dues = async () => (await unscoped(() => Task.find({ title: /review/ }).sort({ dueDate: 1 }))).map((x) => x.dueDate);
    expect(await dues()).toEqual([today]);
    await unscoped(() => TaskSeries.updateOne({}, { firstDue: addDays(today, -7) }));
    await repeatTasks();
    expect(await dues()).toEqual([today]); // this week's exists already
    await unscoped(() => TaskSeries.updateOne({}, { firstDue: addDays(today, -12) }));
    await repeatTasks();
    await repeatTasks();
    expect(await dues()).toEqual([today, addDays(today, 2)]);
    expect(await unscoped(() => Task.findOne({ dueDate: addDays(today, 2) }))).toMatchObject({ status: 'todo', checklist: [{ text: 'Look', done: false }] });
    await api('put', `/${t.id}`, owner, edited(t, { repeat: '' }));
    expect(await unscoped(() => TaskSeries.countDocuments({ active: true }))).toBe(0);
  });
  it('passes changes on only when asked', async () => {
    const t = await make(owner, { dueDate: today, repeat: 'monthly' });
    const title = async () => (await unscoped(() => TaskSeries.findOne({}))).title;
    await api('put', `/${t.id}`, owner, edited(t, { title: 'Just this one' }));
    expect(await title()).toBe('File the return');
    await api('put', `/${t.id}`, owner, edited(t, { title: 'All of them', applyToSeries: true }));
    expect(await title()).toBe('All of them');
    expect((await api('post', '', owner, { title: 'No date', repeat: 'daily' })).body.details[0].path).toBe('dueDate');
  });
  it('reminds people once a morning', async () => {
    await make(owner, { title: 'Due', dueDate: today, assigneeIds: [ids.arjun] });
    await make(owner, { title: 'Old', dueDate: addDays(today, -3), assigneeIds: [ids.arjun] });
    await make(owner, { title: 'Finished', dueDate: today, status: 'done', assigneeIds: [ids.arjun] });
    await remindTasks();
    expect((await unscoped(() => Notification.find({ userId: ids.arjun, kind: 'taskDue' }))).map((n) => n.title)).toEqual(['Your tasks: 1 due today, 1 overdue']);
  });
});

describe('compliance and calendar', () => {
  it('adds each return once per client, to the manager unless told otherwise', async () => {
    const body = { templates: ['gstr3b', 'gstr1'], clientIds: clients.slice(0, 2), from: '2026-04-01', to: '2026-06-30' };
    expect((await api('post', '/compliance', owner, body)).body).toMatchObject({ data: { created: 12, skipped: 0 }, message: '12 tasks added' });
    expect((await api('post', '/compliance', owner, { ...body, to: '2026-07-31' })).body.data).toEqual({ created: 4, skipped: 12 });
    const one = await unscoped(() => Task.findOne({ clientId: clients[0], templateKey: 'gstr1' }).sort({ dueDate: 1 }));
    expect(one).toMatchObject({ title: 'GSTR-1, Mar 2026', dueDate: '2026-04-11', startDate: '2026-04-01' });
    const client = await unscoped(() => Client.findById(clients[0]));
    expect(one.assigneeIds.map(String)).toEqual([String(client.managerId)]);
    expect((await api('post', '/compliance', arjun, body)).status).toBe(403);
  });
  it('shows tasks, holidays and leave between two days', async () => {
    await make(owner, { title: 'Inside', dueDate: addDays(today, 2) });
    await make(owner, { title: 'Runs through', startDate: addDays(today, -40), dueDate: addDays(today, 60) });
    await make(owner, { title: 'Outside', dueDate: addDays(today, 50) });
    const res = await api('get', `/calendar?from=${today}&to=${addDays(today, 20)}`, owner);
    expect(res.body.data.tasks.map((t) => t.title)).toEqual(['Inside', 'Runs through']);
    expect(res.body.data.leaves).toMatchObject([{ user: { id: ids.priya } }]);
    expect((await api('get', `/calendar?from=${today}&to=${addDays(today, 200)}`, owner)).status).toBe(400);
  });
});
