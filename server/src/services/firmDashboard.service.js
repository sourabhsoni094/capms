import { addDays, ATTENDANCE_TEAM_PERMISSIONS, TASK_TEAM_PERMISSIONS, weekStartOf } from '@capms/shared';
import { AttendanceRequest, Company, Holiday, LeaveRequest, Timesheet } from '../models/index.js';
import { dayKey } from '../utils/dateRange.js';
import { hasFullAccess } from './access.js';
import { register } from './attendance.service.js';
import { invoiceSummary } from './invoice.service.js';
import { listRequests, myLeave } from './leave.service.js';
import { usageOf } from './limits.service.js';
import { settings } from './settings.service.js';
import { listTasks } from './task.service.js';

/** Who is in today. People who have not joined yet, or have left, do not count. */
async function attendanceToday(today) {
  const { rows } = await register({ month: today.slice(0, 7) });
  const groups = { in: [], late: [], leave: [], off: [], notIn: [] };
  for (const { user, cells, joined, left } of rows) {
    const cell = cells.find((c) => c.date === today);
    if (!cell || joined > today || (left && left < today)) continue;
    const here = cell.clockIn || ['present', 'half_day'].includes(cell.status);
    if (cell.status === 'leave') groups.leave.push(user.name);
    else if (here && !(cell.leave && !cell.clockIn)) {
      groups.in.push(user.name);
      if (cell.late) groups.late.push(user.name);
    } else if (cell.leave) groups.leave.push(user.name);
    else if (['holiday', 'week_off'].includes(cell.status)) groups.off.push(user.name);
    else groups.notIn.push(user.name);
  }
  return { ...groups, expected: groups.in.length + groups.leave.length + groups.notIn.length };
}

async function tasksFor(req, today, mine) {
  const weekEnd = addDays(weekStartOf(today), 6);
  const one = { skip: 0, limit: 1, sort: { dueDate: 1 } };
  const count = async (query) => (await listTasks(req, { ...query, ...(mine && { mine: 'true' }) }, one)).total;
  const [overdue, dueToday, dueThisWeek, list] = await Promise.all([
    count({ status: 'overdue' }),
    count({ status: 'open', dueFrom: today, dueTo: today }),
    count({ status: 'open', dueFrom: today, dueTo: weekEnd }),
    listTasks(req, { status: 'open', dueTo: weekEnd, ...(mine && { mine: 'true' }) }, { ...one, limit: 8 }),
  ]);
  return { overdue, dueToday, dueThisWeek, items: list.items };
}

/** What is on someone's first page. Each part is there only if their plan and role allow it. */
export async function firmDashboard(req) {
  const { user } = req;
  const { companyId } = user;
  const full = hasFullAccess(user);
  const today = dayKey(new Date(), settings().general.timezone);
  const may = (module, ...permissions) => req.modules.has(module) && (full || permissions.some((p) => req.permissions.has(p)));
  const self = !user.isOwner;

  const approvals = async () => {
    const [leave, corrections, timesheets] = await Promise.all([
      may('leave', 'leave.approve') && listRequests(req, { team: true, status: 'pending', skip: 0, limit: 5 }),
      may('attendance', 'attendance.approve') && AttendanceRequest.countDocuments({ status: 'pending' }),
      may('timesheet', 'timesheet.approve') && Timesheet.countDocuments({ status: 'submitted' }),
    ]);
    if (leave === false && corrections === false && timesheets === false) return null;
    return { leave: leave ? { count: leave.total, items: leave.items.map(({ id, user: who, type, from, to, halfDay, days }) => ({ id, name: who?.name || 'Someone who has left', type: type.name, from, to, halfDay, days })) } : null, corrections: corrections === false ? null : corrections, timesheets: timesheets === false ? null : timesheets };
  };
  const plan = async () => {
    const [company, usage] = await Promise.all([Company.findById(companyId).select('limits').lean(), usageOf(companyId)]);
    return { storageGb: usage.storageGb, storageLimit: company.limits?.storageGb || 0, users: usage.users, userLimit: company.limits?.maxEmployees || 0 };
  };
  const parts = {
    attendance: may('attendance', ...ATTENDANCE_TEAM_PERMISSIONS) && attendanceToday(today),
    approvals: approvals(),
    teamTasks: may('tasks', ...TASK_TEAM_PERMISSIONS) && tasksFor(req, today, false),
    myTasks: self && may('tasks', 'tasks.view') && tasksFor(req, today, true),
    billing: may('billing', 'billing.view') && invoiceSummary(),
    plan: full && plan(),
    leave: self && may('leave', 'leave.view') && myLeave(req).then(({ label, balances }) => ({ label, balances: balances.filter((b) => b.type.paid).map((b) => ({ name: b.type.name, available: b.available, pending: b.pending })) })),
    myLeave: self && may('leave', 'leave.view') && LeaveRequest.countDocuments({ userId: user._id, status: 'pending' }),
    holidays: (req.modules.has('attendance') || req.modules.has('leave')) && Holiday.find({ date: { $gte: today } }).sort({ date: 1 }).limit(4).select('date name -_id').lean(),
  };
  const values = await Promise.all(Object.values(parts));
  return { today, ...Object.fromEntries(Object.keys(parts).map((key, i) => [key, values[i] === false ? null : values[i]])) };
}
