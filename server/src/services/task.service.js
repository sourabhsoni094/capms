import { addDays, COMPLIANCE, COMPLIANCE_LIMIT, complianceDates, isWorkingDay, occurrence, REPEAT_LEAD_DAYS, TASK_PRIORITIES, TASK_TEAM_PERMISSIONS, USER_STATUS } from '@capms/shared';
import mongoose from 'mongoose';
import { requestContext } from '../config/context.js';
import { Client, Holiday, Task, TaskNote, TaskSeries, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { dayKey } from '../utils/dateRange.js';
import { toCsv } from '../utils/csv.js';
import { escapeRegex } from '../utils/pagination.js';
import { shiftFinder } from './attendance.service.js';
import { audit } from './audit.service.js';
import { guardClient } from './client.service.js';
import { deleteAllDocuments, deleteDocument, linkToDocument, listDocuments, saveDocument } from './document.service.js';
import { plainDay } from './email.service.js';
import { firmSettings } from './firm.service.js';
import { leaveCalendar } from './leave.service.js';
import { notify } from './notification.service.js';
import { ensureSettings, settings } from './settings.service.js';

guardClient(Task, 'tasks');

const COLUMN_LIMIT = 100;
const today = () => dayKey(new Date(), settings().general.timezone);
const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });
const isId = (v) => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v);
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const files = (id) => ({ area: 'task_file', ownerId: id });
const same = (a, b) => String(a) === String(b);
const pathTo = (id) => `tasks?open=${id}`;

export const taskStatuses = async (companyId) => (await firmSettings(companyId)).tasks.statuses;
const doneIds = (statuses) => statuses.filter((s) => s.done).map((s) => s.id);

/* ------------------------------- who sees what ------------------------------- */

const isTeam = (req) => TASK_TEAM_PERMISSIONS.some((p) => req.permissions.has(p));
const isOwn = (req, task) => same(task.createdBy?._id || task.createdBy, req.user._id);
/** Everyone's tasks, or those one was given or made. */
export const visibleTasks = (req) => (isTeam(req) ? {} : { $or: [{ assigneeIds: req.user._id }, { createdBy: req.user._id }] });
const canEdit = (req, task) => req.permissions.has('tasks.edit') || (isOwn(req, task) && req.permissions.has('tasks.create'));
const canDelete = (req, task) => req.permissions.has('tasks.delete') || (isOwn(req, task) && req.permissions.has('tasks.create'));

async function load(req, id) {
  const task = await Task.findOne({ $and: [{ _id: id }, visibleTasks(req)] });
  if (!task) throw ApiError.notFound('Task not found');
  return task;
}
const assertMay = (allowed) => {
  if (!allowed) throw ApiError.forbidden('You do not have permission to do this', { code: 'PERMISSION_DENIED' });
};

/* ---------------------------------- reading ---------------------------------- */

const person = (p) => ({ id: String(p._id), name: p.name, avatarUrl: p.avatarUrl || '' });
const withNames = (q) => q.populate('assigneeIds', 'name avatarUrl').populate('clientId', 'name');

const listItem = (req, done) => (t) => ({
  id: String(t._id), title: t.title, client: t.clientId?.name ? { id: String(t.clientId._id), name: t.clientId.name } : null,
  assignees: t.assigneeIds.filter((p) => p?.name).map(person), priority: t.priority, status: t.status, startDate: t.startDate, dueDate: t.dueDate,
  overdue: Boolean(t.dueDate) && t.dueDate < today() && !done.includes(t.status),
  checklist: { done: t.checklist.filter((c) => c.done).length, total: t.checklist.length },
  comments: t.commentCount, files: t.fileCount, repeats: Boolean(t.seriesId), canEdit: canEdit(req, t),
});

function filterFrom(req, q, done) {
  const and = [visibleTasks(req)];
  const add = (f) => and.push(f);
  if (q.mine === 'true') add({ assigneeIds: req.user._id });
  if (isId(q.assigneeId)) add({ assigneeIds: q.assigneeId });
  if (isId(q.clientId)) add({ clientId: q.clientId });
  if (Object.hasOwn(TASK_PRIORITIES, q.priority || '')) add({ priority: q.priority });
  if (q.status === 'open') add({ status: { $nin: done } });
  else if (q.status === 'overdue') add({ status: { $nin: done }, dueDate: { $gt: '', $lt: today() } });
  else if (typeof q.status === 'string' && q.status) add({ status: q.status });
  if (isDay(q.dueFrom)) add({ dueDate: { $gte: q.dueFrom } });
  if (isDay(q.dueTo)) add({ dueDate: { $gt: '', $lte: q.dueTo } });
  if (typeof q.search === 'string' && q.search) add({ title: new RegExp(escapeRegex(q.search.slice(0, 100)), 'i') });
  return { $and: and };
}

export async function listTasks(req, query, { skip, limit, sort }) {
  const done = doneIds(await taskStatuses(req.user.companyId));
  const filter = filterFrom(req, query, done);
  const [items, total] = await Promise.all([withNames(Task.find(filter)).sort({ ...sort, _id: 1 }).skip(skip).limit(limit).lean(), Task.countDocuments(filter)]);
  return { items: items.map(listItem(req, done)), total };
}

export async function exportTasks(req, query) {
  const { items } = await listTasks(req, query, { skip: 0, limit: 10_000, sort: { dueDate: 1 } });
  const names = new Map((await taskStatuses(req.user.companyId)).map((s) => [s.id, s.name]));
  await audit(req, 'task.exported', { meta: { count: items.length } });
  return toCsv([
    ['Task', 'Client', 'Status', 'Priority', 'Assigned to', 'Start', 'Due', 'Overdue', 'Steps done'],
    ...items.map((t) => [t.title, t.client?.name, names.get(t.status), TASK_PRIORITIES[t.priority], t.assignees.map((p) => p.name).join('; '), t.startDate, t.dueDate, t.overdue ? 'Yes' : '', t.checklist.total ? `${t.checklist.done} of ${t.checklist.total}` : '']),
  ]);
}

/** Every column with its first tasks. Finished columns show the latest first. */
export async function board(req, query) {
  const statuses = await taskStatuses(req.user.companyId);
  const done = doneIds(statuses);
  const filter = filterFrom(req, { ...query, status: undefined }, done);
  return Promise.all(
    statuses.map(async (s) => {
      const own = { $and: [filter, { status: s.id }] };
      const sort = s.done ? { completedAt: -1 } : { order: 1, _id: 1 };
      const [items, total] = await Promise.all([withNames(Task.find(own)).sort(sort).limit(COLUMN_LIMIT).lean(), Task.countDocuments(own)]);
      return { ...s, total, tasks: items.map(listItem(req, done)) };
    }),
  );
}

export async function calendar(req, query) {
  const { from, to } = query;
  const done = doneIds(await taskStatuses(req.user.companyId));
  const inRange = { $or: [{ dueDate: { $gte: from, $lte: to } }, { startDate: { $gt: '', $lte: to }, dueDate: { $gte: from } }] };
  const filter = { $and: [filterFrom(req, { ...query, dueFrom: undefined, dueTo: undefined }, done), inRange] };
  const leave = req.modules.has('leave') ? await leaveCalendar({ from, to, team: false }) : null;
  const holidays = leave?.holidays || (await Holiday.find({ date: { $gte: from, $lte: to } }).lean()).map((h) => ({ date: h.date, name: h.name }));
  const tasks = await withNames(Task.find(filter)).sort({ dueDate: 1 }).limit(1000).lean();
  return { tasks: tasks.map(listItem(req, done)), holidays, leaves: leave?.leaves || [] };
}

export async function taskOptions(req) {
  const team = isTeam(req);
  const people = team ? await User.find({ status: { $ne: USER_STATUS.INACTIVE } }).sort({ name: 1 }).select('name avatarUrl').lean() : [req.user];
  return { team, people: people.map(person), statuses: await taskStatuses(req.user.companyId) };
}

const noteItem = (n) => ({ id: String(n._id), kind: n.kind, text: n.text, by: n.by?.name || null, at: n.createdAt });

export async function getTask(req, id) {
  const { _id } = await load(req, id);
  const [t, notes, documents, statuses] = await Promise.all([
    withNames(Task.findById(_id)).populate('createdBy', 'name').populate('seriesId').lean(),
    TaskNote.find({ taskId: _id }).sort({ createdAt: 1 }).populate('by', 'name').lean(),
    listDocuments(files(_id)),
    taskStatuses(req.user.companyId),
  ]);
  const series = t.seriesId?.active ? t.seriesId : null;
  return {
    ...listItem(req, doneIds(statuses))(t), description: t.description, period: t.period, createdBy: t.createdBy?.name || null, createdAt: t.createdAt, completedAt: t.completedAt,
    steps: t.checklist.map((c) => ({ id: String(c._id), text: c.text, done: c.done })),
    repeat: series?.cycle || '', repeatUntil: series?.until || '',
    notes: notes.map(noteItem), documents, canDelete: canDelete(req, t),
  };
}

/* ---------------------------------- changing ---------------------------------- */

const record = (req, taskId, text) => TaskNote.create({ taskId, kind: 'activity', text, by: req.user._id });
const namesOf = (people) => people.map((p) => p.name).join(', ') || 'nobody';

/** The people and client must be this firm's, and giving a task to others needs its own permission. */
async function assertRefs(req, { clientId, assigneeIds }, before) {
  const added = assigneeIds.filter((a) => !before?.assigneeIds.some((b) => same(a, b)));
  if (added.length) {
    if (!req.permissions.has('tasks.assign') && added.some((a) => !same(a, req.user._id))) throw invalid('assigneeIds', 'You can only give tasks to yourself');
    if ((await User.countDocuments({ _id: { $in: added }, status: { $ne: USER_STATUS.INACTIVE } })) !== added.length) throw invalid('assigneeIds', 'Choose people from the list');
  }
  if (clientId && !same(clientId, before?.clientId) && !(await Client.exists({ _id: clientId, status: 'active' }))) throw invalid('clientId', 'Choose an active client');
}

async function assertStatus(req, id) {
  const statuses = await taskStatuses(req.user.companyId);
  const status = id ? statuses.find((s) => s.id === id) : statuses.find((s) => !s.done);
  if (!status) throw invalid('status', 'Choose a status from the list');
  return status;
}

/** Tell people who were just given a task. */
async function tellAssigned(req, task, ids) {
  const people = await User.find({ _id: { $in: ids.filter((i) => !same(i, req.user._id)) } });
  await notify(people, { kind: 'taskAssigned', title: `New task: ${task.title}`, body: `From ${req.user.name}${task.dueDate ? `, due ${plainDay(task.dueDate)}` : ''}`, path: pathTo(task._id) });
}

const daysApart = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const seriesFrom = (t) => ({
  title: t.title, description: t.description, clientId: t.clientId, assigneeIds: t.assigneeIds, priority: t.priority,
  checklist: t.checklist.map((c) => ({ text: c.text })), span: t.startDate && t.dueDate ? daysApart(t.startDate, t.dueDate) : 0,
});

export async function createTask(req, { repeat, repeatUntil, applyToSeries: _, checklist, ...body }) {
  const { _id: userId } = req.user;
  await assertRefs(req, body);
  const status = await assertStatus(req, body.status);
  const task = new Task({ ...body, checklist: checklist.map(({ text, done }) => ({ text, done })), status: status.id, completedAt: status.done ? new Date() : null, order: -Date.now(), createdBy: userId });
  if (repeat) {
    const series = await TaskSeries.create({ ...seriesFrom(task), cycle: repeat, firstDue: task.dueDate, until: repeatUntil, createdBy: userId });
    task.seriesId = series._id;
  }
  await task.save();
  await record(req, task._id, 'added this task');
  await audit(req, 'task.created', { entity: 'Task', entityId: task._id, meta: { title: task.title } });
  await tellAssigned(req, task, task.assigneeIds);
  if (task.seriesId) await extendSeries(await TaskSeries.findById(task.seriesId), await dayRules());
  return getTask(req, task._id);
}

/** What changed, as sentences for the timeline. */
async function describeChanges(before, after, statuses) {
  const said = [];
  const statusName = (s) => statuses.find((x) => x.id === s)?.name || s;
  if (before.title !== after.title) said.push(`renamed it from "${before.title}"`);
  if (before.description !== after.description) said.push('changed the description');
  if (before.status !== after.status) said.push(`moved it from ${statusName(before.status)} to ${statusName(after.status)}`);
  if (before.priority !== after.priority) said.push(`changed the priority to ${TASK_PRIORITIES[after.priority]}`);
  if (before.startDate !== after.startDate) said.push(after.startDate ? `set the start date to ${plainDay(after.startDate)}` : 'removed the start date');
  if (before.dueDate !== after.dueDate) said.push(after.dueDate ? `set the due date to ${plainDay(after.dueDate)}` : 'removed the due date');
  if (!same(before.clientId, after.clientId)) said.push(after.clientId ? `set the client to ${(await Client.findById(after.clientId).lean())?.name}` : 'removed the client');
  const who = (t) => t.assigneeIds.map(String).sort().join();
  if (who(before) !== who(after)) said.push(`assigned it to ${namesOf(await User.find({ _id: { $in: after.assigneeIds } }).select('name').lean())}`);
  const steps = (t) => t.checklist.map((c) => c.text).join('\n');
  if (steps(before) !== steps(after)) said.push('changed the checklist');
  return said;
}

async function setStatus(task, status) {
  if (task.status === status.id) return false;
  const wasDone = Boolean(task.completedAt);
  task.status = status.id;
  if (status.done !== wasDone) task.completedAt = status.done ? new Date() : null;
  return status.done && !wasDone;
}

async function tellDone(req, task) {
  if (!task.createdBy || isOwn(req, task)) return;
  await notify(await User.findById(task.createdBy), { kind: 'taskDone', title: `Finished: ${task.title}`, body: `By ${req.user.name}`, path: pathTo(task._id) });
}

async function applyRepeat(req, task, { repeat, repeatUntil, applyToSeries }) {
  const series = task.seriesId ? await TaskSeries.findById(task.seriesId) : null;
  if (!repeat) {
    if (series?.active) await TaskSeries.updateOne({ _id: series._id }, { active: false });
    return;
  }
  if (series?.active && series.cycle === repeat) {
    if (applyToSeries) series.set(seriesFrom(task));
    series.until = repeatUntil;
    await series.save();
    await extendSeries(series, await dayRules());
    return;
  }
  // Starting to repeat, or at a different pace: count from this task. The old series ends.
  if (series?.active) await TaskSeries.updateOne({ _id: series._id }, { active: false });
  const next = await TaskSeries.create({ ...seriesFrom(task), cycle: repeat, firstDue: task.dueDate, until: repeatUntil, createdBy: req.user._id });
  task.seriesId = next._id;
  await task.save();
  await extendSeries(next, await dayRules());
}

export async function updateTask(req, id, { repeat, repeatUntil, applyToSeries, checklist, status: statusId, ...body }) {
  const task = await load(req, id);
  assertMay(canEdit(req, task));
  const before = task.toObject();
  await assertRefs(req, body, before);
  const statuses = await taskStatuses(req.user.companyId);
  // Steps keep their id, and whether they are done comes from the saved task: someone may have ticked one meanwhile.
  const steps = checklist.map((c) => {
    const old = before.checklist.find((b) => same(b._id, c.id));
    return old ? { _id: old._id, text: c.text, done: old.done } : { text: c.text, done: c.done };
  });
  task.set({ ...body, checklist: steps, updatedBy: req.user._id });
  const finished = statusId ? await setStatus(task, await assertStatus(req, statusId)) : false;
  await task.save();
  await applyRepeat(req, task, { repeat, repeatUntil, applyToSeries });
  const said = await describeChanges(before, task.toObject(), statuses);
  if (said.length) {
    await record(req, task._id, said.join(', '));
    await audit(req, 'task.updated', { entity: 'Task', entityId: task._id, meta: { title: task.title, changes: said.join(', ') } });
  }
  await tellAssigned(req, task, task.assigneeIds.filter((a) => !before.assigneeIds.some((b) => same(a, b))));
  if (finished) await tellDone(req, task);
  return getTask(req, id);
}

/** Change the dates alone, as when dragging in the calendar. */
export async function rescheduleTask(req, id, dates) {
  const task = await load(req, id);
  assertMay(canEdit(req, task));
  const before = task.toObject();
  task.set({ ...dates, updatedBy: req.user._id });
  await task.save().catch((err) => {
    if (err.code === 11000) throw ApiError.conflict('This repeating task already has one due that day', { code: 'SAME_DAY' });
    throw err;
  });
  const said = await describeChanges(before, task.toObject(), []);
  if (said.length) await record(req, task._id, said.join(', '));
  return getTask(req, id);
}

/** Put a task in a column, under `afterId` or at the top. Anyone on the task may do this. */
export async function moveTask(req, id, { status: statusId, afterId }) {
  const task = await load(req, id);
  const before = task.status;
  const status = await assertStatus(req, statusId);
  const finished = await setStatus(task, status);
  const place = async () => {
    const above = afterId && !same(afterId, id) ? await Task.findOne({ _id: afterId, status: status.id }).lean() : null;
    const next = await Task.findOne({ status: status.id, _id: { $ne: id }, ...(above && { $or: [{ order: { $gt: above.order } }, { order: above.order, _id: { $gt: above._id } }] }) })
      .sort({ order: 1, _id: 1 }).lean();
    if (!above) return next ? next.order - 1000 : -Date.now();
    if (!next) return above.order + 1000;
    return next.order - above.order > 0.01 ? (above.order + next.order) / 2 : null;
  };
  let order = await place();
  if (order === null) {
    // No room left between the two: number the whole column again.
    const column = await Task.find({ status: status.id }).sort({ order: 1, _id: 1 }).select('_id').lean();
    await Task.bulkWrite(column.map((t, i) => ({ updateOne: { filter: { _id: t._id }, update: { $set: { order: i * 1000 } } } })));
    order = await place();
  }
  task.order = order;
  await task.save();
  if (before !== status.id) {
    const statuses = await taskStatuses(req.user.companyId);
    await record(req, id, `moved it from ${statuses.find((s) => s.id === before)?.name || before} to ${status.name}`);
  }
  if (finished) await tellDone(req, task);
  return getTask(req, id);
}

export async function checkStep(req, id, stepId, done) {
  const task = await load(req, id);
  const res = await Task.updateOne({ _id: task._id, 'checklist._id': stepId }, { $set: { 'checklist.$.done': done } });
  if (!res.matchedCount) throw ApiError.notFound('This step was removed');
  return getTask(req, id);
}

export async function addComment(req, id, text) {
  const task = await load(req, id);
  await TaskNote.create({ taskId: task._id, kind: 'comment', text, by: req.user._id });
  await Task.updateOne({ _id: task._id }, { $inc: { commentCount: 1 } });
  const others = [...task.assigneeIds, task.createdBy].filter((p) => p && !same(p, req.user._id));
  await notify(await User.find({ _id: { $in: others } }), { kind: 'taskComment', title: `${req.user.name} commented on ${task.title}`, body: text, path: pathTo(id) });
  return getTask(req, id);
}

export async function addFile(req, id, file, { name }) {
  const task = await load(req, id);
  const saved = await saveDocument(req, files(task._id), file, { name, folder: `tasks/${task._id}` });
  await Task.updateOne({ _id: task._id }, { $inc: { fileCount: 1 } });
  await record(req, id, `added the file ${saved.name}`);
  return getTask(req, id);
}

export async function openFile(req, id, fileId) {
  const task = await load(req, id);
  return { url: (await linkToDocument(files(task._id), fileId)).url };
}

export async function removeFile(req, id, fileId) {
  const task = await load(req, id);
  const { name } = await deleteDocument(files(task._id), fileId);
  await Task.updateOne({ _id: task._id }, { $inc: { fileCount: -1 } });
  await record(req, id, `deleted the file ${name}`);
  return getTask(req, id);
}

export async function deleteTask(req, id) {
  const task = await load(req, id);
  assertMay(canDelete(req, task));
  await task.softDelete(req.user._id);
  await deleteAllDocuments(files(task._id));
  await audit(req, 'task.deleted', { entity: 'Task', entityId: task._id, meta: { title: task.title } });
}

/* --------------------------------- compliance --------------------------------- */

/** One task per template, client and due date. Ones that exist already are left alone. */
export async function createCompliance(req, { templates, clientIds, assigneeIds, from, to }) {
  assertMay(req.permissions.has('tasks.assign'));
  await assertRefs(req, { assigneeIds });
  const { companyId, _id: userId } = req.user;
  const status = await assertStatus(req);
  const clients = await Client.find({ _id: { $in: clientIds }, status: 'active' }).lean();
  if (clients.length !== clientIds.length) throw invalid('clientIds', 'Choose active clients');
  const wanted = clients.flatMap((c) => templates.flatMap((key) => complianceDates(key, from, to).map((d) => ({ client: c, key, ...d }))));
  if (wanted.length > COMPLIANCE_LIMIT) throw ApiError.badRequest(`This makes ${wanted.length} tasks. Choose fewer clients or a shorter period, up to ${COMPLIANCE_LIMIT} tasks`, { code: 'TOO_MANY' });
  const existing = await Task.find({ clientId: { $in: clientIds }, templateKey: { $in: templates } }).select('clientId templateKey period').lean();
  const known = new Set(existing.map((t) => `${t.clientId}/${t.templateKey}/${t.period}`));
  const fresh = wanted.filter((w) => !known.has(`${w.client._id}/${w.key}/${w.period}`));
  const base = -Date.now();
  // Without someone chosen, each task goes to the client's manager.
  const docs = fresh.map((w, i) => ({
    _id: new mongoose.Types.ObjectId(), companyId, createdBy: userId, title: `${COMPLIANCE[w.key].name.replace(/ \(.*/, '')}, ${w.period}`, clientId: w.client._id,
    assigneeIds: assigneeIds.length ? assigneeIds : [w.client.managerId].filter(Boolean), priority: 'high', status: status.id,
    startDate: addDays(w.due, -10), dueDate: w.due, checklist: (COMPLIANCE[w.key].checklist || []).map((text) => ({ text })), order: base + i, templateKey: w.key, period: w.period,
  }));
  if (docs.length) await Task.insertMany(docs);
  await audit(req, 'task.compliance_created', { meta: { count: docs.length, templates, clients: clients.length } });
  const counts = new Map();
  docs.forEach((d) => d.assigneeIds.forEach((a) => counts.set(String(a), (counts.get(String(a)) || 0) + 1)));
  const people = await User.find({ _id: { $in: [...counts.keys()].filter((p) => !same(p, userId)) } });
  for (const p of people) {
    const n = counts.get(String(p._id));
    await notify(p, { kind: 'taskAssigned', title: `${n} new compliance task${n === 1 ? '' : 's'}`, body: `From ${req.user.name}`, path: 'tasks' });
  }
  return { created: docs.length, skipped: wanted.length - docs.length };
}

/* ----------------------------------- jobs ----------------------------------- */

/** Working days by the firm's default shift and its holidays, for daily tasks. */
async function dayRules() {
  const [shiftOf, holidays] = await Promise.all([shiftFinder(), Holiday.distinct('date')]);
  const off = new Set(holidays);
  return (day) => isWorkingDay(shiftOf(null), day) && !off.has(day);
}

/** Add the tasks of a series whose time has come. */
async function extendSeries(series, worksOn) {
  const { companyId, cycle, span } = series;
  const ahead = addDays(today(), Math.max(REPEAT_LEAD_DAYS[cycle], span));
  let { next } = series;
  let made = 0;
  let status;
  for (let due; made < 40 && (due = occurrence(series.firstDue, cycle, next)) <= ahead && (!series.until || due <= series.until); next += 1) {
    if (cycle === 'daily' && !worksOn(due)) continue;
    if (series.clientId && !(await Client.exists({ _id: series.clientId, status: 'active' }))) continue;
    status ??= (await taskStatuses(companyId)).find((s) => !s.done);
    const people = await User.find({ _id: { $in: series.assigneeIds }, status: { $ne: USER_STATUS.INACTIVE } });
    try {
      const task = await Task.create({
        companyId, createdBy: series.createdBy, title: series.title, description: series.description, clientId: series.clientId, assigneeIds: people.map((p) => p._id), priority: series.priority,
        checklist: series.checklist.map((c) => ({ text: c.text })), status: status.id, dueDate: due, startDate: span ? addDays(due, -span) : '', order: -Date.now(), seriesId: series._id,
      });
      await TaskNote.create({ companyId, taskId: task._id, kind: 'activity', text: 'added by the repeat' });
      await notify(people, { kind: 'taskAssigned', title: `New task: ${task.title}`, body: `Due ${plainDay(due)}`, path: pathTo(task._id) });
      made += 1;
    } catch (err) {
      if (err.code !== 11000) throw err; // already made
    }
  }
  if (next !== series.next) await TaskSeries.updateOne({ _id: series._id }, { next });
  return made;
}

const companiesWith = (Model, filter) => requestContext.runUnscoped(() => Model.distinct('companyId', filter));

/** The job: make the next task of everything that repeats. */
export async function repeatTasks() {
  await ensureSettings();
  let made = 0;
  for (const companyId of await companiesWith(TaskSeries, { active: true })) {
    made += await requestContext.runAsTenant(companyId, async () => {
      const worksOn = await dayRules();
      let n = 0;
      for (const series of await TaskSeries.find({ active: true })) n += await extendSeries(series, worksOn);
      return n;
    });
  }
  return { made };
}

/** The job: one message each morning about what is due today or late. */
export async function remindTasks() {
  await ensureSettings();
  const day = today();
  let told = 0;
  for (const companyId of await companiesWith(Task, { dueDate: { $gt: '', $lte: day }, completedAt: null })) {
    told += await requestContext.runAsTenant(companyId, async () => {
      const tasks = await Task.find({ dueDate: { $gt: '', $lte: day }, completedAt: null }).select('title dueDate assigneeIds').lean();
      const people = await User.find({ _id: { $in: tasks.flatMap((t) => t.assigneeIds) } });
      for (const p of people) {
        const own = tasks.filter((t) => t.assigneeIds.some((a) => same(a, p._id)));
        const late = own.filter((t) => t.dueDate < day).length;
        const parts = [own.length - late && `${own.length - late} due today`, late && `${late} overdue`].filter(Boolean).join(', ');
        await notify(p, { kind: 'taskDue', title: `Your tasks: ${parts}`, body: own.slice(0, 5).map((t) => t.title).join('; '), path: 'tasks' });
      }
      return people.length;
    });
  }
  return { told };
}
