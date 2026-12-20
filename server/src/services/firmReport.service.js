import { USER_STATUS } from '@capms/shared';
import { Client, Company, StoredFile, Task, TimeEntry, User } from '../models/index.js';
import { toCsv } from '../utils/csv.js';
import { audit } from './audit.service.js';

const DAY = 86_400_000;
const gb = (bytes) => Math.round((bytes / 1024 ** 3) * 100) / 100;

/**
 * How much each firm uses the app. Counts only: nothing here shows a firm's clients, money or
 * people. Admin requests are not tied to one firm, so these totals cross all of them.
 */
async function usageByFirm(companyIds) {
  const since = new Date(Date.now() - 30 * DAY);
  const inFirms = { companyId: { $in: companyIds } };
  const live = { ...inFirms, isDeleted: { $ne: true } };
  const group = async (Model, match, fields) => new Map((await Model.aggregate([{ $match: match }, { $group: { _id: '$companyId', ...fields } }])).map((r) => [String(r._id), r]));
  const [users, clients, open, done, hours, files] = await Promise.all([
    group(User, { ...live, status: USER_STATUS.ACTIVE }, { n: { $sum: 1 }, lastLoginAt: { $max: '$lastLoginAt' } }),
    group(Client, { ...live, status: 'active' }, { n: { $sum: 1 } }),
    group(Task, { ...live, completedAt: null }, { n: { $sum: 1 } }),
    group(Task, { ...live, completedAt: { $gte: since } }, { n: { $sum: 1 } }),
    group(TimeEntry, { ...inFirms, createdAt: { $gte: since } }, { n: { $sum: '$minutes' } }),
    group(StoredFile, inFirms, { n: { $sum: '$size' } }),
  ]);
  return (id) => {
    const of = (map) => map.get(String(id))?.n || 0;
    return { users: of(users), clients: of(clients), openTasks: of(open), tasksDone: of(done), hours: Math.round(of(hours) / 60), storageGb: gb(of(files)), lastLoginAt: users.get(String(id))?.lastLoginAt || null };
  };
}

async function rowsFor(companies) {
  const usage = await usageByFirm(companies.map((c) => c._id));
  return companies.map((c) => ({ id: String(c._id), name: c.name, plan: c.planId?.name || null, subscriptionStatus: c.subscriptionStatus, ...usage(c._id) }));
}
const find = () => Company.find({}).sort({ name: 1, _id: 1 }).select('name planId subscriptionStatus').populate('planId', 'name').lean();

export async function firmReport({ skip, limit }) {
  const [companies, total] = await Promise.all([find().skip(skip).limit(limit), Company.countDocuments({})]);
  return { items: await rowsFor(companies), total };
}

export async function exportFirmReport(req) {
  const rows = await rowsFor(await find().limit(10_000));
  await audit(req, 'companies.exported', { meta: { report: 'usage', count: rows.length } });
  return toCsv([
    ['Firm', 'Plan', 'Subscription', 'Active users', 'Active clients', 'Open tasks', 'Tasks finished in 30 days', 'Hours logged in 30 days', 'Storage (GB)', 'Last sign-in'],
    ...rows.map((r) => [r.name, r.plan, r.subscriptionStatus, r.users, r.clients, r.openTasks, r.tasksDone, r.hours, r.storageGb, r.lastLoginAt]),
  ]);
}
