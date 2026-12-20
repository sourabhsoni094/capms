import mongoose from 'mongoose';
import { ROLES, USER_STATUS } from '@capms/shared';
import { Company, LoginHistory, Plan, RefreshToken, User } from '../models/index.js';
import { accessLevelOf } from '../models/Company.js';
import { usageOf } from './limits.service.js';
import { ApiError } from '../utils/ApiError.js';
import { toCsv } from '../utils/csv.js';
import { escapeRegex } from '../utils/pagination.js';
import { audit, changesBetween } from './audit.service.js';
import { assertCanSignIn, buildSession } from './auth.service.js';
import { syncCompany } from './entitlement.service.js';
import { signAccessToken } from './token.service.js';
import { adminSetSubscription } from './billing/billing.service.js';

const DAY = 86_400_000;
export const IMPERSONATION_TTL = '30m';

/** Live plans that end within 14 days, or have ended and are in their grace period. */
export const expiringFilter = () => ({ subscriptionStatus: { $in: ['active', 'trial'] }, planExpiresAt: { $ne: null, $lte: new Date(Date.now() + 14 * DAY) } });

/** Translate list filters into a Mongo filter. */
function buildFilter({ search, status, planId, subscription }) {
  const filter = {};
  if (status) filter.status = status;
  if (planId) filter.planId = planId === 'none' ? null : planId;
  if (subscription === 'expiring') {
    Object.assign(filter, expiringFilter());
  } else if (subscription) {
    filter.subscriptionStatus = subscription;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { gstin: rx }, { pan: rx }];
  }
  return filter;
}

/** { companyId: { total, active } } staff counts (owner + employees). */
async function userCounts(companyIds) {
  if (!companyIds.length) return {};
  const rows = await User.aggregate([
    { $match: { companyId: { $in: companyIds.map((id) => new mongoose.Types.ObjectId(id)) }, isDeleted: { $ne: true } } },
    {
      $group: {
        _id: '$companyId',
        total: { $sum: 1 },
        active: { $sum: { $cond: [{ $eq: ['$status', USER_STATUS.ACTIVE] }, 1, 0] } },
      },
    },
  ]);
  return Object.fromEntries(rows.map((r) => [String(r._id), { total: r.total, active: r.active }]));
}

function toListItem(c, counts) {
  return {
    id: String(c._id),
    name: c.name,
    email: c.email,
    phone: c.phone,
    city: c.address?.city || '',
    status: c.status,
    plan: c.planId ? { id: String(c.planId._id), name: c.planId.name } : null,
    subscriptionStatus: c.subscriptionStatus,
    billingCycle: c.billingCycle,
    planExpiresAt: c.planExpiresAt,
    accessLevel: accessLevelOf(c),
    users: counts[String(c._id)] || { total: 0, active: 0 },
    limits: c.limits,
    createdAt: c.createdAt,
  };
}

export async function listCompanies(q) {
  const filter = buildFilter(q);
  const [items, total] = await Promise.all([
    Company.find(filter).sort(q.sort).skip(q.skip).limit(q.limit).populate('planId', 'name').lean(),
    Company.countDocuments(filter),
  ]);
  const counts = await userCounts(items.map((c) => c._id));
  return { items: items.map((c) => toListItem(c, counts)), total };
}

/** Usage vs limits. */
async function usage(company) {
  const { storageGb, clients } = await usageOf(company._id);
  const counts = (await userCounts([company._id]))[String(company._id)] || { total: 0, active: 0 };
  return {
    employees: { used: counts.total, active: counts.active, limit: company.limits?.maxEmployees || 0 },
    clients: { used: clients, limit: company.limits?.maxClients || 0 },
    storageGb: { used: storageGb, limit: company.limits?.storageGb || 0 },
  };
}

async function loadCompany(id) {
  const company = await Company.findById(id);
  if (!company) throw ApiError.notFound('Company not found');
  return company;
}

export async function getCompany(id) {
  const company = await Company.findById(id).populate('planId', 'name priceMonthly priceYearly currency modules status').populate('ownerId', 'name email phone lastLoginAt status');
  if (!company) throw ApiError.notFound('Company not found');
  const c = company.toObject();
  return {
    id: String(c._id),
    name: c.name,
    email: c.email,
    phone: c.phone,
    address: c.address,
    gstin: c.gstin,
    pan: c.pan,
    logoUrl: c.logoUrl,
    status: c.status,
    owner: c.ownerId ? { id: String(c.ownerId._id), name: c.ownerId.name, email: c.ownerId.email, phone: c.ownerId.phone, lastLoginAt: c.ownerId.lastLoginAt, status: c.ownerId.status } : null,
    plan: c.planId ? { id: String(c.planId._id), name: c.planId.name, priceMonthly: c.planId.priceMonthly, priceYearly: c.planId.priceYearly, currency: c.planId.currency, modules: c.planId.modules, status: c.planId.status } : null,
    subscriptionStatus: c.subscriptionStatus,
    billingCycle: c.billingCycle,
    planExpiresAt: c.planExpiresAt,
    graceDays: c.graceDays,
    accessLevel: company.accessLevel(),
    modules: c.modules,
    overrides: c.overrides,
    limits: c.limits,
    usage: await usage(company),
    createdAt: c.createdAt,
  };
}

/** Suspend signs every user of the company out (refresh tokens revoked; access checks reload the company). */
export async function setCompanyStatus(req, id, { status, reason }) {
  const company = await loadCompany(id);
  if (company.status === 'pending_verification' && status === 'active') {
    // Admin may activate a company whose owner never verified; mark the owner verified too.
    await User.updateOne({ _id: company.ownerId }, { emailVerified: true });
  }
  company.status = status;
  company.updatedBy = req.user._id;
  await company.save();

  if (status === 'suspended') {
    const userIds = await User.find({ companyId: company._id }).distinct('_id');
    await RefreshToken.updateMany({ userId: { $in: userIds }, revokedAt: null }, { $set: { revokedAt: new Date() } });
  }
  await audit(req, status === 'suspended' ? 'company.suspended' : 'company.activated', {
    entity: 'Company',
    entityId: company._id,
    companyId: company._id,
    meta: { reason },
  });
  return getCompany(id);
}

export async function assignPlan(req, id, { planId, billingCycle, subscriptionStatus, planExpiresAt }) {
  const company = await loadCompany(id);
  const plan = planId ? await Plan.findById(planId).lean() : null;
  if (planId && !plan) throw ApiError.badRequest('Plan not found', { code: 'PLAN_NOT_FOUND' });

  const oldPlan = company.planId && (await Plan.findById(company.planId).setOptions({ withDeleted: true }).select('name').lean());
  const describe = (planName) => ({
    plan: planName || null, billingCycle: company.billingCycle, subscriptionStatus: company.subscriptionStatus, planExpiresAt: company.planExpiresAt,
  });
  const before = describe(oldPlan?.name);
  company.set({ planId: plan?._id || null, billingCycle, subscriptionStatus, planExpiresAt, updatedBy: req.user._id });
  await syncCompany(company, plan);
  await company.save();
  await adminSetSubscription(company._id, { planId: plan?._id, billingCycle, subscriptionStatus, planExpiresAt });

  await audit(req, 'company.plan_assigned', {
    entity: 'Company',
    entityId: company._id,
    companyId: company._id,
    meta: { changes: changesBetween(before, describe(plan?.name), Object.keys(before)) },
  });
  return getCompany(id);
}

export async function updateOverrides(req, id, overrides) {
  const company = await loadCompany(id);
  const before = company.overrides?.toObject?.() || {};
  company.overrides = overrides;
  company.updatedBy = req.user._id;
  await syncCompany(company);
  await company.save();
  await audit(req, 'company.overrides_updated', { entity: 'Company', entityId: company._id, companyId: company._id, meta: { before, after: overrides } });
  return getCompany(id);
}

export async function listCompanyUsers(id, { skip, limit }) {
  await loadCompany(id);
  const filter = { companyId: id };
  const [items, total] = await Promise.all([
    User.find(filter).sort({ isOwner: -1, name: 1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  return { items: items.map((u) => u.toSafeJSON()), total };
}

export async function companyLoginHistory(id, { skip, limit }) {
  await loadCompany(id);
  const filter = { companyId: id };
  const [items, total] = await Promise.all([
    LoginHistory.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('userId', 'name').lean(),
    LoginHistory.countDocuments(filter),
  ]);
  return {
    items: items.map((h) => ({ ...h, id: String(h._id), userName: h.userId?.name || null, userId: h.userId?._id || null })),
    total,
  };
}

export async function exportCompaniesCsv(q) {
  const items = await Company.find(buildFilter(q)).sort({ createdAt: -1 }).limit(10_000).populate('planId', 'name').lean();
  const counts = await userCounts(items.map((c) => c._id));
  const header = ['Name', 'Email', 'Phone', 'City', 'GSTIN', 'PAN', 'Status', 'Plan', 'Subscription', 'Billing', 'Expires', 'Users', 'Max employees', 'Created'];
  const rows = items.map((c) => [
    c.name, c.email, c.phone, c.address?.city, c.gstin, c.pan, c.status, c.planId?.name || '', c.subscriptionStatus,
    c.billingCycle, c.planExpiresAt?.toISOString().slice(0, 10), counts[String(c._id)]?.total || 0, c.limits?.maxEmployees, c.createdAt.toISOString().slice(0, 10),
  ]);
  return toCsv([header, ...rows]);
}

/**
 * "View as company": a short-lived access token for the company owner carrying the admin's id
 * (`imp`). No refresh cookie is issued, so the admin's own session is untouched; ending the
 * impersonation (or the token expiring) drops the browser back to the admin session.
 */
export async function impersonate(req, id) {
  const company = await loadCompany(id);
  const owner = await User.findOne({ _id: company.ownerId, companyId: company._id, role: ROLES.COMPANY });
  if (!owner) throw ApiError.badRequest('This company has no owner account to view as', { code: 'NO_OWNER' });
  if (company.status === 'suspended') throw ApiError.badRequest('Activate the company before viewing as it', { code: 'COMPANY_SUSPENDED' });
  await assertCanSignIn(owner);

  const accessToken = signAccessToken(owner, { impersonatedBy: req.user._id, expiresIn: IMPERSONATION_TTL });
  await audit(req, 'company.impersonation_started', {
    entity: 'Company',
    entityId: company._id,
    companyId: company._id,
    meta: { asUser: String(owner._id), asEmail: owner.email },
  });
  return { accessToken, ...(await buildSession(owner, company, { impersonatedBy: req.user._id })) };
}
