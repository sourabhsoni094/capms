import mongoose from 'mongoose';
import { Company, Plan } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/pagination.js';
import { audit, changesBetween } from './audit.service.js';
import { syncCompaniesOnPlan } from './entitlement.service.js';

const ACTIVE_SUB = { $in: ['active', 'trial'] };

/** { planId: { active, total } } subscriber counts. */
async function subscriberCounts(planIds) {
  const rows = await Company.aggregate([
    { $match: { planId: { $in: planIds.map((id) => new mongoose.Types.ObjectId(id)) }, isDeleted: { $ne: true } } },
    {
      $group: {
        _id: '$planId',
        total: { $sum: 1 },
        active: { $sum: { $cond: [{ $in: ['$subscriptionStatus', ['active', 'trial']] }, 1, 0] } },
      },
    },
  ]);
  return Object.fromEntries(rows.map((r) => [String(r._id), { active: r.active, total: r.total }]));
}

const withCounts = (plan, counts) => ({
  ...plan,
  id: String(plan._id),
  subscribers: counts[String(plan._id)] || { active: 0, total: 0 },
});

export async function listPlans({ search, status, skip, limit, sort }) {
  const filter = {};
  if (status) filter.status = status;
  if (search) filter.name = new RegExp(escapeRegex(search.slice(0, 60)), 'i');
  const [items, total] = await Promise.all([
    Plan.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Plan.countDocuments(filter),
  ]);
  const counts = await subscriberCounts(items.map((p) => p._id));
  return { items: items.map((p) => withCounts(p, counts)), total };
}

/** Active plans for the public pricing / company plan page. */
export const publicPlans = async () => {
  const items = await Plan.find({ status: 'active' })
    .sort({ displayOrder: 1, priceMonthly: 1 })
    .select('-createdBy -updatedBy -isDeleted -deletedAt -deletedBy -__v')
    .lean();
  // Same `id` shape as every other API response.
  return items.map(({ _id, ...p }) => ({ id: String(_id), ...p }));
};

export async function getPlan(id) {
  const plan = await Plan.findById(id).lean();
  if (!plan) throw ApiError.notFound('Plan not found');
  const counts = await subscriberCounts([plan._id]);
  return withCounts(plan, counts);
}

async function assertUniqueName(name, exceptId) {
  const clash = await Plan.findOne({ name: new RegExp(`^${escapeRegex(name)}$`, 'i'), ...(exceptId && { _id: { $ne: exceptId } }) });
  if (clash) throw ApiError.conflict('A plan with this name already exists', { code: 'DUPLICATE' });
}

export async function createPlan(req, data) {
  await assertUniqueName(data.name);
  const plan = await Plan.create({ ...data, createdBy: req.user._id });
  await audit(req, 'plan.created', { entity: 'Plan', entityId: plan._id, meta: { name: plan.name } });
  return getPlan(plan._id);
}

const AUDITED_FIELDS = ['name', 'description', 'priceMonthly', 'priceYearly', 'currency', 'trialDays', 'maxEmployees', 'maxClients', 'storageGb', 'features', 'status', 'displayOrder', 'isPopular'];
const ENTITLEMENT_FIELDS = ['modules', 'maxEmployees', 'maxClients', 'storageGb'];

export async function updatePlan(req, id, data) {
  const plan = await Plan.findById(id);
  if (!plan) throw ApiError.notFound('Plan not found');
  if (data.name && data.name !== plan.name) await assertUniqueName(data.name, id);

  const before = plan.toObject();
  plan.set({ ...data, updatedBy: req.user._id });
  await plan.save();

  const entitlementsChanged = ENTITLEMENT_FIELDS.some((f) => JSON.stringify(before[f]) !== JSON.stringify(plan[f]));
  const companiesUpdated = entitlementsChanged ? await syncCompaniesOnPlan(plan) : 0;

  await audit(req, 'plan.updated', {
    entity: 'Plan',
    entityId: plan._id,
    meta: {
      name: plan.name,
      companiesUpdated,
      changes: changesBetween(before, plan.toObject(), AUDITED_FIELDS),
      ...(JSON.stringify(before.modules) !== JSON.stringify(plan.modules) && {
        modulesAdded: plan.modules.filter((m) => !before.modules.includes(m)),
        modulesRemoved: before.modules.filter((m) => !plan.modules.includes(m)),
      }),
    },
  });
  return { plan: await getPlan(plan._id), companiesUpdated };
}

export async function setPlanStatus(req, id, status) {
  const plan = await Plan.findByIdAndUpdate(id, { status, updatedBy: req.user._id }, { returnDocument: 'after' });
  if (!plan) throw ApiError.notFound('Plan not found');
  await audit(req, `plan.${status === 'active' ? 'activated' : 'deactivated'}`, { entity: 'Plan', entityId: plan._id, meta: { name: plan.name } });
  return getPlan(plan._id);
}

/** Delete only when no company is on the plan; otherwise deactivate instead. */
export async function deletePlan(req, id) {
  const plan = await Plan.findById(id);
  if (!plan) throw ApiError.notFound('Plan not found');
  const onPlan = await Company.countDocuments({ planId: plan._id, subscriptionStatus: ACTIVE_SUB });
  if (onPlan > 0) {
    throw ApiError.conflict(`${onPlan} compan${onPlan === 1 ? 'y is' : 'ies are'} subscribed to this plan. Deactivate it instead.`, {
      code: 'PLAN_HAS_SUBSCRIBERS',
    });
  }
  await plan.softDelete(req.user._id);
  await audit(req, 'plan.deleted', { entity: 'Plan', entityId: plan._id, meta: { name: plan.name } });
}
