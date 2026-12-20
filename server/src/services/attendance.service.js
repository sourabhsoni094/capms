import net from 'node:net';
import { assessDay, daysInMonth, DEFAULT_SHIFT, isWorkingDay, minutesOf, timeFrom, USER_STATUS } from '@capms/shared';
import { requestContext } from '../config/context.js';
import { Attendance, AttendanceRequest, Branch, EmployeeProfile, Holiday, LeaveRequest, Shift, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { dayKey, minutesInDay, momentAt } from '../utils/dateRange.js';
import { escapeRegex } from '../utils/pagination.js';
import { clientIp } from '../utils/request.js';
import { hasFullAccess } from './access.js';
import { audit } from './audit.service.js';
import { emails, plainDay } from './email.service.js';
import { firmSettings } from './firm.service.js';
import { notify } from './notification.service.js';
import { ensureSettings, settings } from './settings.service.js';

const SHIFT_RULES = Object.keys(DEFAULT_SHIFT);
const zone = () => settings().general.timezone;
const today = () => dayKey(new Date(), zone());
const rulesOf = (shift) => Object.fromEntries(SHIFT_RULES.map((f) => [f, shift[f]]));
const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });

/** Finds the shift of any employee: their own, else the firm's default, else the built-in one. */
export async function shiftFinder() {
  const shifts = await Shift.find({}).lean();
  const fallback = shifts.find((s) => s.isDefault) || DEFAULT_SHIFT;
  return (profile) => rulesOf(shifts.find((s) => String(s._id) === String(profile?.shiftId)) || fallback);
}

/** Status, late mark and hours for a pair of moments. */
function judge(shift, clockInAt, clockOutAt) {
  const tz = zone();
  return assessDay(shift, minutesInDay(clockInAt, tz), clockOutAt ? minutesInDay(clockOutAt, tz) : null);
}

/* ------------------------------ clocking in/out ------------------------------ */

function ipAllowed(ip, allowed) {
  const address = ip.replace(/^::ffff:/i, '');
  const family = net.isIP(address);
  if (!family) return false;
  const list = new net.BlockList();
  for (const entry of allowed) {
    const [base, bits] = entry.split('/');
    const type = net.isIP(base) === 6 ? 'ipv6' : 'ipv4';
    if (bits === undefined) list.addAddress(base, type);
    else list.addSubnet(base, Number(bits), type);
  }
  return list.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

/** Metres between two points on the earth. */
function distance(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(h));
}

/** Enforce the firm's network and location rules. Returns what to store about where the person is. */
async function checkPlace(req, location, rules, profile) {
  const ip = clientIp(req);
  if (rules.allowedIps.length && !ipAllowed(ip, rules.allowedIps)) {
    throw ApiError.forbidden('You can only clock in and out on the office network', { code: 'NETWORK_NOT_ALLOWED' });
  }
  if (!rules.captureLocation && !rules.geofence) return { ip };
  const { latitude, longitude, accuracy } = location;
  if (latitude === undefined || longitude === undefined) {
    throw ApiError.badRequest('Your firm records where you clock in. Allow location access in your browser and try again', { code: 'LOCATION_NEEDED' });
  }
  if (rules.geofence) {
    const offices = await Branch.find({ latitude: { $ne: null } }).lean();
    const own = offices.filter((b) => String(b._id) === String(profile?.branchId));
    const near = (own.length ? own : offices).some((b) => distance(b, location) <= b.radiusM);
    // With no office position saved there is nothing to compare with, so nobody is locked out.
    if (offices.length && !near) throw ApiError.forbidden('You are too far from the office to clock in or out', { code: 'OUTSIDE_OFFICE' });
  }
  return { ip, latitude, longitude, accuracy };
}

function assertTracked(user) {
  if (user.isOwner) throw ApiError.badRequest("The owner's attendance is not tracked", { code: 'OWNER_NOT_TRACKED' });
}

function recordItem(r) {
  if (!r) return null;
  const time = (at) => (at ? timeFrom(minutesInDay(at, zone())) : null);
  return {
    date: r.date,
    status: r.status,
    late: r.late,
    lateMinutes: r.lateMinutes,
    workedMinutes: r.workedMinutes,
    clockInAt: r.clockIn,
    clockIn: time(r.clockIn),
    clockOut: time(r.clockOut),
    open: Boolean(r.open),
    source: r.source,
    autoClosed: r.autoClosed,
    note: r.note,
  };
}

/** Everything the clock card needs. */
export async function todayState(req) {
  const date = today();
  const userId = req.user._id;
  const [record, profile, holiday, shiftOf, { attendance }] = await Promise.all([
    Attendance.findOne({ userId, date }).lean(),
    EmployeeProfile.findOne({ userId }).lean(),
    Holiday.findOne({ date }).lean(),
    shiftFinder(),
    firmSettings(req.user.companyId),
  ]);
  const shift = shiftOf(profile);
  return {
    date,
    tracked: !req.user.isOwner,
    record: recordItem(record),
    shift: { name: shift.name, start: shift.start, end: shift.end },
    dayOff: holiday?.name || (isWorkingDay(shift, date) ? null : 'Weekly off'),
    needsLocation: attendance.captureLocation || attendance.geofence,
    correctionDays: attendance.correctionDays,
    pendingRequests: req.permissions.has('attendance.approve') ? await AttendanceRequest.countDocuments({ status: 'pending' }) : 0,
  };
}

export async function clockIn(req, location) {
  assertTracked(req.user);
  const now = new Date();
  const userId = req.user._id;
  const profile = await EmployeeProfile.findOne({ userId }).lean();
  const inPlace = await checkPlace(req, location, (await firmSettings(req.user.companyId)).attendance, profile);
  const shift = (await shiftFinder())(profile);
  try {
    await Attendance.create({ userId, date: dayKey(now, zone()), clockIn: now, open: true, ...judge(shift, now, null), shift, inPlace });
  } catch (err) {
    if (err.code !== 11000) throw err;
    throw ApiError.conflict('Your attendance for today is already recorded. Ask for a correction if it is wrong', { code: 'ALREADY_CLOCKED_IN' });
  }
  return todayState(req);
}

export async function clockOut(req, location) {
  assertTracked(req.user);
  const now = new Date();
  const userId = req.user._id;
  const record = await Attendance.findOne({ userId, date: dayKey(now, zone()), open: true });
  if (!record) throw ApiError.conflict('You are not clocked in', { code: 'NOT_CLOCKED_IN' });
  const profile = await EmployeeProfile.findOne({ userId }).lean();
  const outPlace = await checkPlace(req, location, (await firmSettings(req.user.companyId)).attendance, profile);
  record.set({ clockOut: now, open: undefined, outPlace, ...judge(record.shift, record.clockIn, now) });
  await record.save();
  return todayState(req);
}

/* ------------------------------ month and register ------------------------------ */

const CREDIT = { present: 1, half_day: 0.5, absent: 0 };

/** Lay an approved leave over what is recorded for the day. `credit` is the part of the day worked. */
function withLeave(cell, credit, leave) {
  const half = leave.days < 1;
  return {
    ...cell,
    status: half ? 'half_day' : 'leave',
    ...(half && leave.half === 'first' && { late: false, lateMinutes: 0 }),
    leave,
    payable: Math.min(1, (half ? Math.min(credit, 0.5) : 0) + (leave.paid ? leave.days : 0)),
  };
}

/** One cell per day for one person, with totals. `payable` is the part of the day that is paid. */
function buildMonth({ user, profile, shift, records, holidays, days, now, leaves }) {
  const joined = profile?.joiningDate || dayKey(user.createdAt, zone());
  const left = profile?.leavingDate || '';
  const totals = { present: 0, half_day: 0, absent: 0, leave: 0, holiday: 0, week_off: 0, late: 0, workedMinutes: 0, payable: 0 };
  const cells = days.map((date) => {
    const record = records.get(date);
    const offKind = holidays.has(date) ? 'holiday' : isWorkingDay(shift, date) ? null : 'week_off';
    let cell = { status: null };
    // Dropping in for an hour on a day off does not turn it into an absence.
    if (record && !(offKind && record.status === 'absent' && record.source === 'web')) cell = recordItem(record);
    else if (date < joined || (left && date > left)) cell = { status: null };
    else if (offKind) cell = { status: offKind };
    // Today is only an absence once it is over.
    else if (date < now) cell = { status: 'absent' };
    cell.payable = CREDIT[cell.status] ?? (cell.status ? 1 : 0);
    const leave = !offKind && date >= joined && (!left || date <= left) && leaves?.get(date);
    if (leave) cell = withLeave(cell, cell.payable, leave);
    totals.payable += cell.payable;
    if (cell.leave) totals.leave += cell.leave.days;
    if (cell.status && cell.status !== 'leave') totals[cell.status] += 1;
    if (cell.late) totals.late += 1;
    totals.workedMinutes += cell.workedMinutes || 0;
    return { ...cell, date, ...(holidays.has(date) && { holiday: holidays.get(date) }) };
  });
  return { cells, totals, joined, left };
}

const inMonth = (month) => ({ $gte: `${month}-01`, $lte: `${month}-31` });
const recordsByDay = (records) => new Map(records.map((r) => [r.date, r]));

/** Approved leave of these people in a month, as user id -> Map(day -> { code, paid, days, half }). */
async function leavesIn(userIds, month) {
  const requests = await LeaveRequest.find({ userId: { $in: userIds }, status: 'approved', dates: { $elemMatch: inMonth(month) } }).lean();
  const byUser = new Map();
  for (const r of requests) {
    const key = String(r.userId);
    if (!byUser.has(key)) byUser.set(key, new Map());
    const days = byUser.get(key);
    for (const date of r.dates) {
      const other = days.get(date); // the other half of the same day
      days.set(date, other ? { code: `${other.code}/${r.code}`, paid: other.paid && r.paid, days: 1, half: '' } : { code: r.code, paid: r.paid, days: r.halfDay ? 0.5 : 1, half: r.halfDay });
    }
  }
  return byUser;
}

async function monthContext(month) {
  const [holidays, shiftOf] = await Promise.all([Holiday.find({ date: inMonth(month) }).lean(), shiftFinder()]);
  return { holidays: new Map(holidays.map((h) => [h.date, h.name])), shiftOf, days: daysInMonth(month), now: today() };
}

export async function myMonth(req, month) {
  const userId = req.user._id;
  const [{ shiftOf, ...context }, profile, records, leaves] = await Promise.all([
    monthContext(month),
    EmployeeProfile.findOne({ userId }).lean(),
    Attendance.find({ userId, date: inMonth(month) }).lean(),
    leavesIn([userId], month),
  ]);
  return { month, today: context.now, ...buildMonth({ user: req.user, profile, shift: shiftOf(profile), records: recordsByDay(records), leaves: leaves.get(String(userId)), ...context }) };
}

const isId = (v) => /^[a-f\d]{24}$/i.test(v || '');

/** The register: everyone except the owner, for one month. */
export async function register({ month, departmentId, branchId, search }) {
  const inOrg = { ...(isId(departmentId) && { departmentId }), ...(isId(branchId) && { branchId }) };
  const filter = { isOwner: false, status: { $ne: USER_STATUS.INVITED }, ...(search && { name: new RegExp(escapeRegex(search.slice(0, 100)), 'i') }) };
  if (Object.keys(inOrg).length) filter._id = { $in: await EmployeeProfile.distinct('userId', inOrg) };
  const users = await User.find(filter).sort({ name: 1 }).select('name status createdAt').lean();
  const ids = { $in: users.map((u) => u._id) };
  const [{ shiftOf, ...context }, profiles, records, leaves] = await Promise.all([
    monthContext(month),
    EmployeeProfile.find({ userId: ids }).populate('departmentId', 'name').lean(),
    Attendance.find({ userId: ids, date: inMonth(month) }).lean(),
    leavesIn(users.map((u) => u._id), month),
  ]);
  const profileOf = new Map(profiles.map((p) => [String(p.userId), p]));
  const recordsOf = new Map();
  for (const r of records) {
    const key = String(r.userId);
    if (!recordsOf.has(key)) recordsOf.set(key, []);
    recordsOf.get(key).push(r);
  }
  const rows = users
    // Someone who has left stays visible for the months they have records in.
    .filter((u) => u.status === USER_STATUS.ACTIVE || recordsOf.has(String(u._id)))
    .map((user) => {
      const profile = profileOf.get(String(user._id));
      return {
        user: { id: String(user._id), name: user.name, employeeCode: profile?.employeeCode || null, department: profile?.departmentId?.name || null },
        ...buildMonth({ user, profile, shift: shiftOf(profile), records: recordsByDay(recordsOf.get(String(user._id)) || []), leaves: leaves.get(String(user._id)), ...context }),
      };
    });
  return { month, today: context.now, days: context.days, holidays: Object.fromEntries(context.holidays), rows };
}

/* ------------------------------- changing a day ------------------------------- */

async function loadMember(userId) {
  const user = await User.findById(userId);
  if (!user) throw ApiError.notFound('Employee not found');
  assertTracked(user);
  return user;
}

const assertNotOwn = (req, userId) => {
  if (String(userId) === String(req.user._id) && !hasFullAccess(req.user)) throw ApiError.forbidden('Someone else has to change your own attendance', { code: 'SELF_CHANGE' });
};

/** Write a day from "HH:mm" times or a plain status, replacing whatever was there. */
async function writeDay({ userId, date, clockIn: inTime, clockOut: outTime, status, note = '', source, editedBy }) {
  const shift = (await shiftFinder())(await EmployeeProfile.findOne({ userId }).lean());
  const at = (time) => (time ? momentAt(date, minutesOf(time), zone()) : null);
  const [start, end] = [at(inTime), at(outTime)];
  const open = Boolean(start && !end && date === today());
  const judged = start ? judge(shift, start, end) : { late: false, lateMinutes: 0, workedMinutes: 0 };
  const $set = { clockIn: start, clockOut: end, ...judged, status: status || judged.status, shift, source, note, editedBy, autoClosed: false, ...(open && { open }) };
  await Attendance.updateOne({ userId, date }, { $set, ...(!open && { $unset: { open: 1 } }) }, { upsert: true, runValidators: true });
}

export async function editDay(req, userId, date, body) {
  assertNotOwn(req, userId);
  const user = await loadMember(userId);
  if (date > today()) throw invalid('clockIn', 'This day has not happened yet');
  if (body.clockIn && !body.clockOut && !body.status && date < today()) throw invalid('clockOut', 'Enter the clock-out time too');
  await writeDay({ userId: user._id, date, ...body, source: 'manual', editedBy: req.user._id });
  await audit(req, 'attendance.day_edited', { entity: 'User', entityId: user._id, meta: { name: user.name, date, ...body } });
}

export async function clearDay(req, userId, date) {
  assertNotOwn(req, userId);
  const user = await loadMember(userId);
  const { deletedCount } = await Attendance.deleteOne({ userId: user._id, date });
  if (!deletedCount) throw ApiError.notFound('Nothing is recorded for this day');
  await audit(req, 'attendance.day_cleared', { entity: 'User', entityId: user._id, meta: { name: user.name, date } });
}

/* ------------------------------ correction requests ------------------------------ */

const requestItem = (r) => ({
  id: String(r._id),
  user: r.userId ? { id: String(r.userId._id), name: r.userId.name } : null,
  date: r.date,
  clockIn: r.clockIn,
  clockOut: r.clockOut,
  reason: r.reason,
  status: r.status,
  decidedBy: r.decidedBy?.name || null,
  decidedAt: r.decidedAt,
  note: r.note,
  createdAt: r.createdAt,
});

const withPeople = (query) => query.populate('userId decidedBy', 'name');

/** Own requests, or everyone's for approvers who ask for `team`. */
export async function listRequests(req, { team, status, skip, limit }) {
  const filter = team && req.permissions.has('attendance.approve') ? {} : { userId: req.user._id };
  if (['pending', 'approved', 'rejected'].includes(status)) filter.status = status;
  const [items, total] = await Promise.all([withPeople(AttendanceRequest.find(filter)).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(), AttendanceRequest.countDocuments(filter)]);
  return { items: items.map(requestItem), total };
}

/** Who a person's requests go to: their manager, or the owner. */
export async function approverOf(user) {
  const profile = await EmployeeProfile.findOne({ userId: user._id }).lean();
  const manager = profile?.managerId && (await User.findOne({ _id: profile.managerId, status: USER_STATUS.ACTIVE }).lean());
  return manager || User.findOne({ isOwner: true }).lean();
}

export async function requestCorrection(req, body) {
  assertTracked(req.user);
  const { attendance } = await firmSettings(req.user.companyId);
  const now = today();
  if (body.date > now) throw invalid('date', 'This day has not happened yet');
  if (body.date === now && minutesOf(body.clockOut) > minutesInDay(new Date(), zone())) throw invalid('clockOut', 'This time has not happened yet');
  const age = (Date.parse(now) - Date.parse(body.date)) / 86_400_000;
  if (age > attendance.correctionDays) throw invalid('date', `You can only correct the last ${attendance.correctionDays} days`);
  let doc;
  try {
    doc = await AttendanceRequest.create({ ...body, userId: req.user._id });
  } catch (err) {
    if (err.code !== 11000) throw err;
    throw ApiError.conflict('You already have a request waiting for this day', { code: 'ALREADY_REQUESTED' });
  }
  await notify(await approverOf(req.user), {
    kind: 'attendanceRequest', title: `${req.user.name} asked for an attendance correction`, body: body.reason, path: 'attendance',
    email: (to) => emails.attendanceRequested({ to: to.email, name: to.name, employee: req.user.name, ...body }),
  });
  return requestItem(await withPeople(AttendanceRequest.findById(doc._id)).lean());
}

export async function withdrawRequest(req, id) {
  const { deletedCount } = await AttendanceRequest.deleteOne({ _id: id, userId: req.user._id, status: 'pending' });
  if (!deletedCount) throw ApiError.notFound('Pending request not found');
}

export async function decideRequest(req, id, { decision, note }) {
  const gone = () => ApiError.notFound('This request is no longer waiting', { code: 'NOT_PENDING' });
  const pending = await AttendanceRequest.findOne({ _id: id, status: 'pending' }).lean();
  if (!pending) throw gone();
  assertNotOwn(req, pending.userId);
  // Only one of two approvers clicking at once gets past this line.
  const claimed = await AttendanceRequest.findOneAndUpdate({ _id: id, status: 'pending' }, { status: decision, note, decidedBy: req.user._id, decidedAt: new Date() }, { returnDocument: 'after' }).lean();
  if (!claimed) throw gone();
  const { userId, date, clockIn: inTime, clockOut: outTime, reason } = claimed;
  if (decision === 'approved') {
    try {
      await writeDay({ userId, date, clockIn: inTime, clockOut: outTime, note: reason, source: 'correction', editedBy: req.user._id });
    } catch (err) {
      await AttendanceRequest.updateOne({ _id: id }, { $set: { status: 'pending', decidedAt: null, note: '' }, $unset: { decidedBy: 1 } });
      throw err;
    }
  }
  const user = await User.findById(userId).lean();
  await audit(req, decision === 'approved' ? 'attendance.request_approved' : 'attendance.request_rejected', {
    entity: 'User', entityId: userId, meta: { name: user?.name, date, clockIn: inTime, clockOut: outTime, note },
  });
  await notify(user, {
    kind: 'attendanceDecision', title: `Your attendance correction for ${plainDay(date)} was ${decision}`, body: note, path: 'attendance',
    email: (to) => emails.attendanceDecided({ to: to.email, name: to.name, date, decision, note, by: req.user.name }),
  });
  return requestItem(await withPeople(AttendanceRequest.findById(id)).lean());
}

/* ------------------------------------- job ------------------------------------- */

/**
 * Close days that people forgot to clock out of, once the firm's cut-off has passed. The shift's
 * end is recorded rather than the cut-off, so nobody gains hours by forgetting.
 */
export async function autoClockOut(now = new Date()) {
  await ensureSettings();
  const tz = zone();
  return requestContext.runUnscoped(async () => {
    const cutOffs = new Map();
    let closed = 0;
    for (const record of await Attendance.find({ open: true }).lean()) {
      const firm = String(record.companyId);
      if (!cutOffs.has(firm)) cutOffs.set(firm, minutesOf((await firmSettings(record.companyId)).attendance.autoClockOutAt));
      const cutOff = cutOffs.get(firm);
      if (now < momentAt(record.date, cutOff, tz)) continue;
      const end = momentAt(record.date, Math.min(cutOff, minutesOf(record.shift.end)), tz);
      const clockOutAt = end > record.clockIn ? end : record.clockIn;
      // Filtering on `open` again leaves alone a clock-out made at this very moment.
      const { modifiedCount } = await Attendance.updateOne(
        { _id: record._id, open: true },
        { $set: { clockOut: clockOutAt, autoClosed: true, ...judge(record.shift, record.clockIn, clockOutAt) }, $unset: { open: 1 } },
      );
      closed += modifiedCount;
    }
    return { closed };
  });
}
