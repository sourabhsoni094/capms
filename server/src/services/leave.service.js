import { leaveBalances, leaveDates, leaveYearLabel, leaveYearOf, leaveYearRange, quotaFor, USER_STATUS } from '@capms/shared';
import { requestContext } from '../config/context.js';
import { Company, EmployeeProfile, Holiday, LeaveBalance, LeaveRequest, LeaveType, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { toCsv } from '../utils/csv.js';
import { dayKey } from '../utils/dateRange.js';
import { escapeRegex } from '../utils/pagination.js';
import { hasFullAccess } from './access.js';
import { approverOf, shiftFinder } from './attendance.service.js';
import { audit } from './audit.service.js';
import { plainDay } from './email.service.js';
import { firmSettings } from './firm.service.js';
import { notify } from './notification.service.js';
import { ensureSettings, settings } from './settings.service.js';

const today = () => dayKey(new Date(), settings().general.timezone);
const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });
const rulesFor = async (companyId) => (await firmSettings(companyId)).leave;
const spanText = (r) => (r.from === r.to ? `${plainDay(r.from)}${r.halfDay ? ' (half day)' : ''}` : `${plainDay(r.from)} to ${plainDay(r.to)}`);

function assertTracked(user) {
  if (user.isOwner) throw ApiError.badRequest("The owner's leave is not tracked", { code: 'OWNER_NOT_TRACKED' });
}
const assertNotOwn = (req, userId, what) => {
  if (String(userId) === String(req.user._id) && !hasFullAccess(req.user)) throw ApiError.forbidden(`Someone else has to ${what}`, { code: 'SELF_CHANGE' });
};

/* -------------------------------- balances -------------------------------- */

async function joiningDates(users) {
  const profiles = await EmployeeProfile.find({ userId: { $in: users.map((u) => u._id) } }).select('userId joiningDate').lean();
  const saved = new Map(profiles.map((p) => [String(p.userId), p.joiningDate]));
  return (user) => saved.get(String(user._id)) || dayKey(user.createdAt, settings().general.timezone);
}

/**
 * Balances of some people for a leave year, as user id -> [{ type, opening, quota, used, ... }].
 * A year that has started is fixed in LeaveBalance; otherwise the leave type as it is now counts.
 * `except` leaves out one request, to judge it again.
 */
async function balancesOf(users, year, startMonth, { except } = {}) {
  const ids = { $in: users.map((u) => u._id) };
  const [types, joined, docs, used] = await Promise.all([
    LeaveType.find({}).sort({ paid: -1, name: 1 }).lean(),
    joiningDates(users),
    LeaveBalance.find({ userId: ids, year: { $lte: year } }).lean(),
    LeaveRequest.aggregate([
      { $match: { userId: ids, status: { $in: ['approved', 'pending'] }, year: { $lte: year }, ...(except && { _id: { $ne: except } }) } },
      { $group: { _id: { u: '$userId', t: '$leaveTypeId', y: '$year', s: '$status' }, days: { $sum: '$days' } } },
    ]),
  ]);
  const key = (...parts) => parts.join(':');
  const usedDays = new Map(used.map(({ _id: k, days }) => [key(k.u, k.t, k.y, k.s), days]));
  const saved = new Map(docs.map((d) => [key(d.userId, d.leaveTypeId, d.year), d]));

  const balance = (user, type) => {
    const id = key(user._id, type._id);
    const first = Math.min(year, ...docs.filter((d) => key(d.userId, d.leaveTypeId) === id).map((d) => d.year));
    const years = Array.from({ length: year - first + 1 }, (_, i) => {
      const y = first + i;
      const doc = saved.get(key(id, y));
      return {
        year: y,
        quota: doc?.quota ?? quotaFor(type.yearlyQuota, y, startMonth, joined(user)),
        carryForwardMax: doc?.carryForwardMax ?? type.carryForwardMax,
        adjustment: doc?.adjustment ?? 0,
        encashed: doc?.encashed ?? 0,
        used: usedDays.get(key(id, y, 'approved')) || 0,
        pending: usedDays.get(key(id, y, 'pending')) || 0,
      };
    });
    return { type: { id: String(type._id), name: type.name, code: type.code, paid: type.paid, encashable: type.encashable }, ...leaveBalances(years).at(-1) };
  };
  return new Map(users.map((user) => [String(user._id), types.map((type) => balance(user, type))]));
}

const balanceOf = async (user, leaveTypeId, year, startMonth, options) =>
  (await balancesOf([user], year, startMonth, options)).get(String(user._id)).find((b) => b.type.id === String(leaveTypeId));

/** Fix the quotas of a started leave year for everyone who has none yet. Safe to run again. */
async function openYear(year, startMonth, users) {
  const [types, joined, existing] = await Promise.all([
    LeaveType.find({}).lean(),
    joiningDates(users),
    LeaveBalance.find({ userId: { $in: users.map((u) => u._id) }, year }).select('userId leaveTypeId').lean(),
  ]);
  const have = new Set(existing.map((d) => `${d.userId}:${d.leaveTypeId}`));
  const docs = users.flatMap((user) =>
    types
      .filter((t) => !have.has(`${user._id}:${t._id}`))
      .map((t) => ({ companyId: user.companyId, userId: user._id, leaveTypeId: t._id, year, carryForwardMax: t.carryForwardMax, quota: quotaFor(t.yearlyQuota, year, startMonth, joined(user)) })),
  );
  if (docs.length) {
    await LeaveBalance.insertMany(docs, { ordered: false }).catch((err) => {
      if (err.code !== 11000) throw err; // another request got there first
    });
  }
  return docs.length;
}

/** The job: carry every firm into its new leave year. */
export async function openLeaveYears(now = new Date()) {
  await ensureSettings();
  const day = dayKey(now, settings().general.timezone);
  let opened = 0;
  for (const { _id } of await requestContext.runUnscoped(() => Company.find({ status: 'active' }).select('_id').lean())) {
    opened += await requestContext.runAsTenant(_id, async () => {
      const { yearStartMonth } = await rulesFor(_id);
      const users = await User.find({ companyId: _id, isOwner: false, status: { $ne: USER_STATUS.INACTIVE } }).lean();
      return openYear(leaveYearOf(day, yearStartMonth), yearStartMonth, users);
    });
  }
  return { opened };
}

/** A leave type's days were changed: use them for the current leave year too. Past years stay as they were. */
export async function applyTypeChange(req, type) {
  const { yearStartMonth } = await rulesFor(req.user.companyId);
  const year = leaveYearOf(today(), yearStartMonth);
  const docs = await LeaveBalance.find({ leaveTypeId: type._id, year }).lean();
  if (!docs.length) return;
  const users = await User.find({ _id: { $in: docs.map((d) => d.userId) } }).lean();
  const joined = await joiningDates(users);
  await Promise.all(
    users.map((u) => LeaveBalance.updateOne({ userId: u._id, leaveTypeId: type._id, year }, { quota: quotaFor(type.yearlyQuota, year, yearStartMonth, joined(u)), carryForwardMax: type.carryForwardMax })),
  );
}

const yearInfo = (year, start) => ({ year, label: leaveYearLabel(year, start), ...leaveYearRange(year, start) });

export async function myLeave(req) {
  assertTracked(req.user);
  const { yearStartMonth, backdateDays } = await rulesFor(req.user.companyId);
  const year = leaveYearOf(today(), yearStartMonth);
  const balances = await balancesOf([req.user], year, yearStartMonth);
  return { ...yearInfo(year, yearStartMonth), today: today(), backdateDays, balances: balances.get(String(req.user._id)) };
}

export async function teamBalances(req, { year: asked, search }) {
  const { companyId } = req.user;
  const { yearStartMonth } = await rulesFor(companyId);
  const current = leaveYearOf(today(), yearStartMonth);
  const year = Math.max(2000, Math.min(Number(asked) || current, current + 1));
  const named = search && { name: new RegExp(escapeRegex(String(search).slice(0, 100)), 'i') };
  const users = await User.find({ companyId, isOwner: false, status: { $ne: USER_STATUS.INACTIVE }, ...named }).sort({ name: 1 }).lean();
  const balances = await balancesOf(users, year, yearStartMonth);
  return { ...yearInfo(year, yearStartMonth), current, rows: users.map((u) => ({ user: { id: String(u._id), name: u.name }, balances: balances.get(String(u._id)) })) };
}

export async function exportBalances(req, query) {
  const { label, rows } = await teamBalances(req, query);
  await audit(req, 'leave.exported', { meta: { year: label, count: rows.length } });
  return toCsv([
    ['Employee', 'Leave type', 'Year', 'From last year', 'For the year', 'Added', 'Taken', 'Waiting', 'Cashed in', 'Left'],
    ...rows.flatMap(({ user, balances }) => balances.map((b) => [user.name, b.type.name, label, b.opening, b.quota, b.adjustment, b.used, b.pending, b.encashed, b.type.paid ? b.available : ''])),
  ]);
}

export async function updateBalance(req, userId, { leaveTypeId, year, adjustment, encashed, note }) {
  assertNotOwn(req, userId, 'change your own balance');
  const { companyId } = req.user;
  const [user, type] = await Promise.all([User.findOne({ _id: userId, companyId, isOwner: false }), LeaveType.findById(leaveTypeId).lean()]);
  if (!user) throw ApiError.notFound('Employee not found');
  if (!type) throw invalid('leaveTypeId', 'Choose a leave type');
  if (encashed && !type.encashable) throw invalid('encashed', 'This leave type cannot be cashed in');
  const { yearStartMonth } = await rulesFor(companyId);
  if (year > leaveYearOf(today(), yearStartMonth)) throw invalid('year', 'This leave year has not started');
  const before = await balanceOf(user, leaveTypeId, year, yearStartMonth);
  const after = before.available - before.adjustment + before.encashed + adjustment - encashed;
  if (encashed > before.encashed && after < 0) throw invalid('encashed', 'There are not that many days left');
  await openYear(year, yearStartMonth, [user]);
  await LeaveBalance.updateOne({ userId: user._id, leaveTypeId, year }, { $set: { adjustment, encashed } });
  await audit(req, 'leave.balance_updated', {
    entity: 'User', entityId: user._id,
    meta: { name: user.name, type: type.code, year, note, changes: { adjustment: { from: before.adjustment, to: adjustment }, encashed: { from: before.encashed, to: encashed } } },
  });
}

/* -------------------------------- requests -------------------------------- */

/** What a leave would use up, and what is left of its type (null when unpaid, which has no limit). */
async function assess(user, { leaveTypeId, from, to, halfDay }, { yearStartMonth }) {
  const type = await LeaveType.findById(leaveTypeId).lean();
  if (!type) throw invalid('leaveTypeId', 'Choose a leave type');
  const year = leaveYearOf(from, yearStartMonth);
  if (leaveYearOf(to, yearStartMonth) !== year) {
    throw invalid('to', `The leave year ends on ${plainDay(leaveYearRange(year, yearStartMonth).to)}. Ask separately for the days after that`);
  }
  const [profile, holidays, shiftOf, balance] = await Promise.all([
    EmployeeProfile.findOne({ userId: user._id }).lean(),
    Holiday.find({ date: { $gte: from, $lte: to } }).lean(),
    shiftFinder(),
    balanceOf(user, leaveTypeId, year, yearStartMonth),
  ]);
  const dates = leaveDates({ from, to }, shiftOf(profile), new Set(holidays.map((h) => h.date)));
  return { type, year, dates, days: halfDay ? dates.length / 2 : dates.length, available: type.paid ? balance.available : null };
}

export async function previewLeave(req, body) {
  assertTracked(req.user);
  const { days, available } = await assess(req.user, body, await rulesFor(req.user.companyId));
  return { days, available };
}

const requestItem = (r) => ({
  id: String(r._id),
  user: r.userId?.name ? { id: String(r.userId._id), name: r.userId.name } : null,
  type: { name: r.leaveTypeId?.name || r.code, code: r.code, paid: r.paid },
  from: r.from, to: r.to, halfDay: r.halfDay, days: r.days, reason: r.reason, status: r.status, levels: r.levels,
  approvals: r.approvals.map((a) => ({ by: a.by ? { id: String(a.by._id), name: a.by.name } : null, at: a.at, note: a.note })),
  decidedBy: r.decidedBy?.name || null, decidedAt: r.decidedAt, note: r.note, createdAt: r.createdAt,
});
const withPeople = (query) => query.populate('userId decidedBy approvals.by leaveTypeId', 'name');
const reload = async (id) => requestItem(await withPeople(LeaveRequest.findById(id)).lean());

export async function listRequests(req, { team, status, skip, limit }) {
  const filter = team ? {} : { userId: req.user._id };
  if (['pending', 'approved', 'rejected', 'cancelled'].includes(status)) filter.status = status;
  const [items, total] = await Promise.all([withPeople(LeaveRequest.find(filter)).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), LeaveRequest.countDocuments(filter)]);
  return { items: items.map(requestItem), total };
}

export async function requestLeave(req, body) {
  const { user } = req;
  assertTracked(user);
  const rules = await rulesFor(user.companyId);
  if ((Date.parse(today()) - Date.parse(body.from)) / 86_400_000 > rules.backdateDays) {
    throw invalid('from', rules.backdateDays ? `You can only go back ${rules.backdateDays} days` : 'This day has passed');
  }
  const { type, year, dates, days, available } = await assess(user, body, rules);
  if (!days) throw invalid('from', 'These are all days off already');
  if (type.paid && days > available) throw invalid('to', `This takes ${days} days and you have ${Math.max(0, available)} left`);
  const clashes = await LeaveRequest.find({ userId: user._id, status: { $in: ['pending', 'approved'] }, from: { $lte: body.to }, to: { $gte: body.from } }).lean();
  // The two halves of one day can be two requests.
  const clash = clashes.find((c) => !(c.halfDay && body.halfDay && c.halfDay !== body.halfDay));
  if (clash) throw invalid('from', `You already have leave for ${spanText(clash)}`);

  const doc = await LeaveRequest.create({ ...body, userId: user._id, code: type.code, paid: type.paid, dates, days, year, levels: rules.approvalLevels });
  await notify(await approverOf(user), { kind: 'leaveRequest', title: `${user.name} asked for leave: ${spanText(body)}`, body: `${type.name}, ${days} day${days === 1 ? '' : 's'}. ${body.reason}`, path: 'leave' });
  return reload(doc._id);
}

/** Withdraw one's own waiting request, or cancel approved leave: one's own until it starts, anyone's with leave.delete. */
export async function cancelRequest(req, id) {
  const doc = await LeaveRequest.findOne({ _id: id, status: { $in: ['pending', 'approved'] } }).populate('userId').lean();
  const own = doc && String(doc.userId?._id) === String(req.user._id);
  const manages = req.permissions.has('leave.delete') && !own;
  if (!doc || (!own && !manages)) throw ApiError.notFound('Leave not found');
  const wasApproved = doc.status === 'approved';
  if (own && wasApproved && doc.from <= today()) throw ApiError.forbidden('This leave has started. Ask your manager to cancel it', { code: 'LEAVE_STARTED' });
  if (manages && !wasApproved) throw ApiError.badRequest('Reject this request instead', { code: 'NOT_APPROVED' });
  const changed = await LeaveRequest.findOneAndUpdate({ _id: id, status: doc.status }, { status: 'cancelled', decidedBy: req.user._id, decidedAt: new Date() });
  if (!changed) throw ApiError.conflict('Someone else just changed this leave', { code: 'NOT_PENDING' });
  if (!wasApproved) return;
  await audit(req, 'leave.cancelled', { entity: 'User', entityId: doc.userId?._id, meta: { name: doc.userId?.name, from: doc.from, to: doc.to, days: doc.days } });
  if (own) await notify(await approverOf(doc.userId), { kind: 'leaveDecision', title: `${doc.userId.name} cancelled leave for ${spanText(doc)}`, path: 'leave' });
  else await notify(doc.userId, { kind: 'leaveDecision', title: `Your leave for ${spanText(doc)} was cancelled`, body: `By ${req.user.name}`, path: 'leave' });
}

export async function decideRequest(req, id, { decision, note }) {
  const gone = () => ApiError.notFound('This request is no longer waiting', { code: 'NOT_PENDING' });
  const doc = await LeaveRequest.findOne({ _id: id, status: 'pending' }).lean();
  if (!doc) throw gone();
  assertNotOwn(req, doc.userId, 'decide on your own leave');
  const user = await User.findById(doc.userId);
  if (!user) throw gone();
  const step = { by: req.user._id, at: new Date(), note };
  // Matching the number of approvals so far means two people clicking at once cannot both count.
  const stillWaiting = { _id: id, status: 'pending', approvals: { $size: doc.approvals.length } };

  if (decision === 'approved') {
    if (doc.approvals.some((a) => String(a.by) === String(req.user._id))) throw ApiError.conflict('You have already approved this. Someone else has to give the second approval', { code: 'ALREADY_APPROVED' });
    if (doc.paid) {
      const { yearStartMonth } = await rulesFor(req.user.companyId);
      const left = await balanceOf(user, doc.leaveTypeId, doc.year, yearStartMonth, { except: doc._id });
      if (left && left.balance < doc.days) throw ApiError.conflict(`${user.name} has only ${Math.max(0, left.balance)} days of this leave left`, { code: 'NO_BALANCE' });
    }
    // A firm login decides alone; otherwise every level needs a different person.
    if (doc.approvals.length + 1 < doc.levels && !hasFullAccess(req.user)) {
      if (!(await LeaveRequest.findOneAndUpdate(stillWaiting, { $push: { approvals: step } }))) throw gone();
      const owner = await User.findOne({ companyId: user.companyId, isOwner: true }).lean();
      await notify(owner, { kind: 'leaveRequest', title: `${user.name}'s leave needs a second approval`, body: `${spanText(doc)}. Approved by ${req.user.name}`, path: 'leave' });
      return reload(id);
    }
  }
  const done = await LeaveRequest.findOneAndUpdate(stillWaiting, {
    $set: { status: decision, decidedBy: step.by, decidedAt: step.at, note },
    ...(decision === 'approved' && { $push: { approvals: step } }),
  });
  if (!done) throw gone();
  await audit(req, decision === 'approved' ? 'leave.approved' : 'leave.rejected', { entity: 'User', entityId: user._id, meta: { name: user.name, from: doc.from, to: doc.to, days: doc.days, type: doc.code, note } });
  await notify(user, { kind: 'leaveDecision', title: `Your leave for ${spanText(doc)} was ${decision}`, body: note, path: 'leave' });
  return reload(id);
}

/* -------------------------------- calendar -------------------------------- */

/** Who is away between two days. Only people who manage leave see its type and waiting requests. */
export async function leaveCalendar({ from, to, team }) {
  const [requests, holidays] = await Promise.all([
    LeaveRequest.find({ status: team ? { $in: ['approved', 'pending'] } : 'approved', from: { $lte: to }, to: { $gte: from } }).sort({ from: 1 }).populate('userId', 'name').lean(),
    Holiday.find({ date: { $gte: from, $lte: to } }).sort({ date: 1 }).lean(),
  ]);
  const people = requests.filter((r) => r.userId);
  return {
    holidays: holidays.map((h) => ({ date: h.date, name: h.name })),
    leaves: people.map((r) => ({ id: String(r._id), user: { id: String(r.userId._id), name: r.userId.name }, from: r.from, to: r.to, halfDay: r.halfDay, ...(team && { status: r.status, code: r.code }) })),
  };
}
