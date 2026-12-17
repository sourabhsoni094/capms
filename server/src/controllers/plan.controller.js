import * as plans from '../services/plan.service.js';
import * as coupons from '../services/coupon.service.js';
import { created, ok } from '../utils/response.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';

const listOpts = (req, sort) => ({
  ...parseListQuery(req.query, sort),
  search: typeof req.query.search === 'string' ? req.query.search : undefined,
  status: ['active', 'inactive'].includes(req.query.status) ? req.query.status : undefined,
});

export const list = async (req, res) => {
  const q = listOpts(req, { allowedSort: ['displayOrder', 'name', 'priceMonthly', 'createdAt'], defaultSort: 'displayOrder' });
  const { items, total } = await plans.listPlans(q);
  ok(res, items, { meta: pageMeta(q, total) });
};
export const publicList = async (_req, res) => ok(res, await plans.publicPlans());
export const get = async (req, res) => ok(res, await plans.getPlan(req.params.id));
export const create = async (req, res) => created(res, await plans.createPlan(req, req.body), 'Plan created');
export const update = async (req, res) => {
  const { plan, companiesUpdated } = await plans.updatePlan(req, req.params.id, req.body);
  ok(res, plan, { message: companiesUpdated ? `Plan saved. ${companiesUpdated} subscribed compan${companiesUpdated === 1 ? 'y' : 'ies'} updated.` : 'Plan saved' });
};
export const setStatus = async (req, res) =>
  ok(res, await plans.setPlanStatus(req, req.params.id, req.body.status), {
    message: req.body.status === 'active' ? 'Plan activated' : 'Plan deactivated',
  });
export const remove = async (req, res) => {
  await plans.deletePlan(req, req.params.id);
  ok(res, null, { message: 'Plan deleted' });
};

export const listCoupons = async (req, res) => {
  const q = listOpts(req, { allowedSort: ['code', 'createdAt', 'validTo'], defaultSort: '-createdAt' });
  const { items, total } = await coupons.listCoupons(q);
  ok(res, items, { meta: pageMeta(q, total) });
};
export const createCoupon = async (req, res) => created(res, await coupons.createCoupon(req, req.body), 'Coupon created');
export const updateCoupon = async (req, res) => ok(res, await coupons.updateCoupon(req, req.params.id, req.body), { message: 'Coupon saved' });
export const removeCoupon = async (req, res) => {
  await coupons.deleteCoupon(req, req.params.id);
  ok(res, null, { message: 'Coupon deleted' });
};
