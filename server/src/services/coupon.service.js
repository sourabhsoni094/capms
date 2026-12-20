import { Coupon, Plan } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/pagination.js';
import { audit, changesBetween } from './audit.service.js';

const toJSON = (c) => ({ ...c, id: String(c._id) });

async function assertPlansExist(planIds = []) {
  if (!planIds.length) return;
  const found = await Plan.countDocuments({ _id: { $in: planIds } });
  if (found !== new Set(planIds).size) throw ApiError.badRequest('One or more selected plans do not exist');
}

export async function listCoupons({ search, status, skip, limit, sort }) {
  const filter = {};
  if (status) filter.status = status;
  if (search) filter.code = new RegExp(escapeRegex(search.slice(0, 30)), 'i');
  const [items, total] = await Promise.all([
    Coupon.find(filter).sort(sort).skip(skip).limit(limit).populate('planIds', 'name').lean(),
    Coupon.countDocuments(filter),
  ]);
  return { items: items.map(toJSON), total };
}

export async function createCoupon(req, data) {
  await assertPlansExist(data.planIds);
  if (await Coupon.exists({ code: data.code })) throw ApiError.conflict('A coupon with this code already exists', { code: 'DUPLICATE' });
  const coupon = await Coupon.create({ ...data, createdBy: req.user._id });
  await audit(req, 'coupon.created', { entity: 'Coupon', entityId: coupon._id, meta: { code: coupon.code } });
  return toJSON(coupon.toObject());
}

const AUDITED_FIELDS = ['code', 'description', 'type', 'value', 'maxRedemptions', 'validFrom', 'validTo', 'plans', 'billingCycles', 'status'];

/** The coupon as the audit log shows it: plan names instead of ids. */
async function describeCoupon(coupon) {
  const plans = await Plan.find({ _id: { $in: coupon.planIds } }).setOptions({ withDeleted: true }).select('name').lean();
  return { ...coupon.toObject(), plans: plans.map((p) => p.name).sort() };
}

export async function updateCoupon(req, id, data) {
  const coupon = await Coupon.findById(id);
  if (!coupon) throw ApiError.notFound('Coupon not found');
  await assertPlansExist(data.planIds);
  if (data.code !== coupon.code && (await Coupon.exists({ code: data.code, _id: { $ne: id } }))) {
    throw ApiError.conflict('A coupon with this code already exists', { code: 'DUPLICATE' });
  }
  const before = await describeCoupon(coupon);
  coupon.set({ ...data, updatedBy: req.user._id });
  await coupon.save();
  await audit(req, 'coupon.updated', { entity: 'Coupon', entityId: coupon._id, meta: { code: coupon.code, changes: changesBetween(before, await describeCoupon(coupon), AUDITED_FIELDS) } });
  return toJSON(coupon.toObject());
}

export async function deleteCoupon(req, id) {
  const coupon = await Coupon.findById(id);
  if (!coupon) throw ApiError.notFound('Coupon not found');
  await coupon.softDelete(req.user._id);
  await audit(req, 'coupon.deleted', { entity: 'Coupon', entityId: coupon._id, meta: { code: coupon.code } });
}

/** Check a coupon for a plan + cycle and return the price breakdown (used at checkout). */
export async function previewCoupon({ code, planId, cycle }) {
  const plan = await Plan.findOne({ _id: planId, status: 'active' }).lean();
  if (!plan) throw ApiError.notFound('Plan not found');
  const coupon = await Coupon.findOne({ code: code.toUpperCase() });
  if (!coupon) throw ApiError.badRequest('Invalid coupon code', { code: 'COUPON_INVALID' });
  const reason = coupon.invalidReason({ planId, cycle });
  if (reason) throw ApiError.badRequest(reason, { code: 'COUPON_INVALID' });
  const amount = cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly;
  const discount = coupon.discountFor(amount);
  return { code: coupon.code, amount, discount, total: Math.round((amount - discount) * 100) / 100, currency: plan.currency };
}
