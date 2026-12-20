import { addDays, daysBetween, isWorkingDay, TIME_REPORTS, TIMESHEET_STATUS, USER_STATUS, weekStartOf } from '@capms/shared';
import { Client, EmployeeProfile, Holiday, LeaveRequest, Task, TimeEntry, Timesheet, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { dayKey } from '../utils/dateRange.js';
import { tableWorkbook } from '../utils/workbook.js';
import { hasFullAccess } from './access.js';
import { approverOf, shiftFinder } from './attendance.service.js';
import { audit } from './audit.service.js';
import { guardClient } from './client.service.js';
import { plainDay } from './email.service.js';
import { notify } from './notification.service.js';
import { settings } from './settings.service.js';
import { visibleTasks } from './task.service.js';

guardClient(TimeEntry, 'logged hours');

const today = () => dayKey(new Date(), settings().general.timezone);
const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });
const round2 = (n) => Math.round(n * 100) / 100;
const hours = (minutes) => round2(minutes / 60);
const sumHours = (entries) => hours(entries.reduce((n, e) => n + e.minutes, 0));
const weekText = (start) => `${plainDay(start)} to ${plainDay(addDays(start, 6))}`;

const entryItem = (e) => ({
  id: String(e._id), date: e.date, hours: hours(e.minutes), billable: e.billable, notes: e.notes, billed: Boolean(e.invoiceId),
  client: e.clientId?.name ? { id: String(e.clientId._id), name: e.clientId.name } : null,
  task: e.taskId?.title ? { id: String(e.taskId._id), title: e.taskId.title } : null,
});

const isLocked = (sheet) => ['submitted', 'approved'].includes(sheet?.status);

async function assertOpen(userId, date) {
  const sheet = await Timesheet.findOne({ userId, weekStart: weekStartOf(date) }).lean();
  if (isLocked(sheet)) throw ApiError.conflict(sheet.status === 'approved' ? 'This week is approved' : 'This week is waiting for approval. Take it back to change it', { code: 'WEEK_LOCKED' });
}

/** One week of hours: one's own, or anyone's for people who approve. */
export async function getWeek(req, start, userId) {
  const own = !userId || String(userId) === String(req.user._id);
  const user = own ? req.user : await User.findById(userId);
  if (!user) throw ApiError.notFound('Employee not found');
  const [entries, sheet] = await Promise.all([
    TimeEntry.find({ userId: user._id, date: { $gte: start, $lte: addDays(start, 6) } }).sort({ date: 1, createdAt: 1 }).populate('clientId', 'name').populate('taskId', 'title').lean(),
    Timesheet.findOne({ userId: user._id, weekStart: start }).populate('decidedBy', 'name').lean(),
  ]);
  return {
    start, today: today(), user: { id: String(user._id), name: user.name }, sheetId: sheet ? String(sheet._id) : null,
    status: sheet?.status || 'draft', note: sheet?.note || '', decidedBy: sheet?.decidedBy?.name || null, decidedAt: sheet?.decidedAt || null,
    entries: entries.map(entryItem), hours: sumHours(entries), billableHours: sumHours(entries.filter((e) => e.billable)),
  };
}

/** The entry to save, checked against the firm's own clients and tasks. */
async function checked(req, { hours: amount, ...body }, id = null) {
  if (body.date > today()) throw invalid('date', 'This day has not come yet');
  await assertOpen(req.user._id, body.date);
  let { clientId } = body;
  if (body.taskId) {
    const task = await Task.findOne({ $and: [{ _id: body.taskId }, visibleTasks(req)] }).lean();
    if (!task) throw invalid('taskId', 'Choose a task from the list');
    if (task.clientId && clientId && String(task.clientId) !== clientId) throw invalid('taskId', 'This task is for another client');
    clientId = task.clientId || clientId;
  }
  if (clientId && !(await Client.exists({ _id: clientId }))) throw invalid('clientId', 'Choose a client from the list');
  if (body.billable && !clientId) throw invalid('clientId', 'Choose the client to bill');
  const minutes = Math.round(amount * 60);
  const [row] = await TimeEntry.aggregate([{ $match: { userId: req.user._id, date: body.date, ...(id && { _id: { $ne: id } }) } }, { $group: { _id: null, minutes: { $sum: '$minutes' } } }]);
  if ((row?.minutes || 0) + minutes > 24 * 60) throw invalid('hours', 'That is more than 24 hours in one day');
  return { ...body, clientId, minutes };
}

const loadOwn = async (req, id) => {
  const entry = await TimeEntry.findOne({ _id: id, userId: req.user._id });
  if (!entry) throw ApiError.notFound('Entry not found');
  await assertOpen(req.user._id, entry.date);
  return entry;
};

export async function addEntry(req, body) {
  await TimeEntry.create({ ...(await checked(req, body)), userId: req.user._id });
  return getWeek(req, weekStartOf(body.date));
}

export async function updateEntry(req, id, body) {
  const entry = await loadOwn(req, id);
  entry.set(await checked(req, body, entry._id));
  await entry.save();
  return getWeek(req, weekStartOf(body.date));
}

export async function removeEntry(req, id) {
  const entry = await loadOwn(req, id);
  await entry.deleteOne();
  return getWeek(req, weekStartOf(entry.date));
}

/* --------------------------------- approval --------------------------------- */

const weekEntries = (userId, start) => ({ userId, date: { $gte: start, $lte: addDays(start, 6) } });

export async function submitWeek(req, start) {
  const { user } = req;
  const entries = await TimeEntry.find(weekEntries(user._id, start)).lean();
  if (!entries.length) throw ApiError.badRequest('Log some hours first', { code: 'EMPTY_WEEK' });
  const sheet = await Timesheet.findOne({ userId: user._id, weekStart: start });
  if (isLocked(sheet)) throw ApiError.conflict('This week is sent already', { code: 'WEEK_LOCKED' });
  // Nobody is above a firm login, so its own weeks need no approval.
  const status = hasFullAccess(user) ? 'approved' : 'submitted';
  await Timesheet.updateOne({ userId: user._id, weekStart: start }, { $set: { status, submittedAt: new Date(), decidedBy: null, decidedAt: null, note: '' }, $setOnInsert: { companyId: user.companyId } }, { upsert: true });
  if (status === 'approved') await TimeEntry.updateMany(weekEntries(user._id, start), { approved: true });
  else await notify(await approverOf(user), { kind: 'timesheetSubmitted', title: `${user.name} sent a timesheet`, body: `${weekText(start)}, ${sumHours(entries)} hours`, path: 'timesheet' });
  return getWeek(req, start);
}

/** Take a week back before it is decided. */
export async function recallWeek(req, start) {
  const res = await Timesheet.updateOne({ userId: req.user._id, weekStart: start, status: 'submitted' }, { status: 'draft', submittedAt: null });
  if (!res.modifiedCount) throw ApiError.conflict('This week is no longer waiting', { code: 'NOT_PENDING' });
  return getWeek(req, start);
}

export async function listWeeks({ status, skip, limit }) {
  const filter = { status: Object.hasOwn(TIMESHEET_STATUS, status || '') ? status : { $ne: 'draft' } };
  const [sheets, total] = await Promise.all([
    Timesheet.find(filter).sort({ weekStart: -1, submittedAt: 1 }).skip(skip).limit(limit).populate('userId decidedBy', 'name').lean(),
    Timesheet.countDocuments(filter),
  ]);
  const items = await Promise.all(
    sheets.map(async (s) => {
      const entries = await TimeEntry.find(weekEntries(s.userId?._id, s.weekStart)).select('minutes billable').lean();
      return {
        id: String(s._id), user: s.userId ? { id: String(s.userId._id), name: s.userId.name } : null, start: s.weekStart, status: s.status, note: s.note,
        decidedBy: s.decidedBy?.name || null, hours: sumHours(entries), billableHours: sumHours(entries.filter((e) => e.billable)),
      };
    }),
  );
  return { items, total };
}

export async function decideWeek(req, id, { decision, note }) {
  const gone = () => ApiError.notFound('This week is no longer waiting', { code: 'NOT_PENDING' });
  const sheet = await Timesheet.findOne({ _id: id, status: 'submitted' }).populate('userId').lean();
  if (!sheet?.userId) throw gone();
  if (String(sheet.userId._id) === String(req.user._id) && !hasFullAccess(req.user)) throw ApiError.forbidden('Someone else has to approve your hours', { code: 'SELF_CHANGE' });
  const done = await Timesheet.findOneAndUpdate({ _id: id, status: 'submitted' }, { status: decision, note, decidedBy: req.user._id, decidedAt: new Date() });
  if (!done) throw gone();
  if (decision === 'approved') await TimeEntry.updateMany(weekEntries(sheet.userId._id, sheet.weekStart), { approved: true });
  await audit(req, decision === 'approved' ? 'timesheet.approved' : 'timesheet.rejected', { entity: 'User', entityId: sheet.userId._id, meta: { name: sheet.userId.name, week: sheet.weekStart, note } });
  await notify(sheet.userId, { kind: 'timesheetDecision', title: `Your timesheet for ${weekText(sheet.weekStart)} was ${decision === 'approved' ? 'approved' : 'sent back'}`, body: note, path: `timesheet?week=${sheet.weekStart}` });
}

/** Open an approved week for changes, unless some of it is on an invoice. */
export async function reopenWeek(req, id) {
  const sheet = await Timesheet.findOne({ _id: id, status: 'approved' }).populate('userId').lean();
  if (!sheet?.userId) throw ApiError.notFound('Approved week not found');
  const filter = weekEntries(sheet.userId._id, sheet.weekStart);
  if (await TimeEntry.exists({ ...filter, invoiceId: { $ne: null } })) throw ApiError.conflict('Some of these hours are on an invoice', { code: 'HOURS_BILLED' });
  await TimeEntry.updateMany(filter, { approved: false });
  await Timesheet.updateOne({ _id: id }, { status: 'rejected', note: 'Reopened for changes', decidedBy: req.user._id, decidedAt: new Date() });
  await audit(req, 'timesheet.reopened', { entity: 'User', entityId: sheet.userId._id, meta: { name: sheet.userId.name, week: sheet.weekStart } });
  await notify(sheet.userId, { kind: 'timesheetDecision', title: `Your timesheet for ${weekText(sheet.weekStart)} was reopened`, body: 'Change it and send it again', path: `timesheet?week=${sheet.weekStart}` });
}

/* --------------------------------- reports --------------------------------- */

/** Minutes each person could have worked up to today: their shift's days, without holidays and leave. */
async function capacities(users, from, to) {
  const last = to < today() ? to : today();
  if (from > last) return new Map();
  const [profiles, holidays, leaves, shiftOf] = await Promise.all([
    EmployeeProfile.find({ userId: { $in: users.map((u) => u._id) } }).lean(),
    Holiday.distinct('date', { date: { $gte: from, $lte: last } }),
    LeaveRequest.find({ status: 'approved', from: { $lte: last }, to: { $gte: from } }).lean(),
    shiftFinder(),
  ]);
  const days = daysBetween(from, last);
  return new Map(
    users.map((u) => {
      const profile = profiles.find((p) => String(p.userId) === String(u._id));
      const shift = shiftOf(profile);
      const employed = (d) => (!profile?.joiningDate || d >= profile.joiningDate) && (!profile?.leavingDate || d <= profile.leavingDate);
      const worked = days.filter((d) => employed(d) && isWorkingDay(shift, d) && !holidays.includes(d));
      const away = leaves.filter((l) => String(l.userId) === String(u._id)).reduce((n, l) => n + l.dates.filter((d) => worked.includes(d)).length * (l.halfDay ? 0.5 : 1), 0);
      return [String(u._id), (worked.length - away) * shift.fullDayHours * 60];
    }),
  );
}

const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** Hours between two days, grouped by employee, client or task. */
export async function timeReport({ by, from, to, approvedOnly }) {
  const field = { employee: 'userId', client: 'clientId', task: 'taskId' }[by];
  const groups = await TimeEntry.aggregate([
    { $match: { date: { $gte: from, $lte: to }, ...(approvedOnly && { approved: true }) } },
    { $group: { _id: `$${field}`, minutes: { $sum: '$minutes' }, billable: { $sum: { $cond: ['$billable', '$minutes', 0] } } } },
  ]);
  const ids = groups.map((g) => g._id).filter(Boolean);
  const found = new Map(groups.map((g) => [String(g._id), g]));
  let rows;
  if (by === 'employee') {
    const users = await User.find({ $or: [{ _id: { $in: ids } }, { status: { $ne: USER_STATUS.INACTIVE }, isOwner: { $ne: true } }] }).sort({ name: 1 }).lean();
    const capacity = await capacities(users, from, to);
    rows = users.map((u) => {
      const g = found.get(String(u._id)) || { minutes: 0, billable: 0 };
      const could = capacity.get(String(u._id)) || 0;
      return { id: String(u._id), name: u.name, hours: hours(g.minutes), billableHours: hours(g.billable), capacityHours: hours(could), utilisation: percent(g.billable, could) };
    });
  } else {
    const docs = await (by === 'client' ? Client.find({ _id: { $in: ids } }) : Task.find({ _id: { $in: ids } }).populate('clientId', 'name')).setOptions({ withDeleted: true }).lean();
    const nothing = by === 'client' ? 'No client (internal)' : 'No task';
    rows = groups
      .map((g) => {
        const doc = docs.find((d) => String(d._id) === String(g._id));
        return { id: String(g._id), name: doc?.name || doc?.title || nothing, ...(by === 'task' && { client: doc?.clientId?.name || '' }), hours: hours(g.minutes), billableHours: hours(g.billable) };
      })
      .sort((a, b) => b.hours - a.hours);
  }
  const sum = (k) => round2(rows.reduce((n, r) => n + (r[k] || 0), 0));
  const total = { hours: sum('hours'), billableHours: sum('billableHours') };
  if (by === 'employee') Object.assign(total, { capacityHours: sum('capacityHours'), utilisation: percent(total.billableHours, sum('capacityHours')) });
  return { by, from, to, rows, total };
}

export async function exportReport(req, query) {
  const report = await timeReport(query);
  const columns = [
    { label: { employee: 'Employee', client: 'Client', task: 'Task' }[report.by], width: 36, value: (r) => r.name },
    ...(report.by === 'task' ? [{ label: 'Client', width: 30, value: (r) => r.client }] : []),
    { label: 'Hours', value: (r) => r.hours },
    { label: 'Billable hours', value: (r) => r.billableHours },
    ...(report.by === 'employee' ? [{ label: 'Available hours', value: (r) => r.capacityHours }, { label: 'Utilisation %', value: (r) => r.utilisation }] : []),
  ];
  const row = { name: 'Total', client: '', ...report.total };
  await audit(req, 'timesheet.exported', { meta: { by: report.by, from: report.from, to: report.to } });
  return tableWorkbook({ title: `Hours ${TIME_REPORTS[report.by].toLowerCase()}, ${plainDay(report.from)} to ${plainDay(report.to)}`, columns, rows: report.rows, total: columns.map((c) => c.value(row)) });
}
