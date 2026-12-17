import { MODULE_LIST } from '@capms/shared';
import { Company, Plan } from '../models/index.js';

/**
 * A company's effective modules and limits = its plan + Admin overrides.
 * Stored on the company document so every request reads it without a join.
 */
export function computeEntitlements(plan, overrides = {}) {
  const modules = [...new Set([...(plan?.modules || []), ...(overrides.extraModules || [])])].filter((m) =>
    MODULE_LIST.includes(m),
  );
  return {
    modules,
    limits: {
      maxEmployees: (plan?.maxEmployees || 0) + (overrides.extraEmployees || 0),
      maxClients: (plan?.maxClients || 0) + (overrides.extraClients || 0),
      storageGb: (plan?.storageGb || 0) + (overrides.extraStorageGb || 0),
    },
  };
}

/** Recompute one company (after plan assignment or override change). */
export async function syncCompany(company, plan) {
  const p = plan !== undefined ? plan : company.planId ? await Plan.findById(company.planId).lean() : null;
  const { modules, limits } = computeEntitlements(p, company.overrides);
  company.modules = modules;
  company.limits = limits;
  return company;
}

/**
 * Plan edited: push new modules/limits to every company on it, immediately.
 * Bulk-written per company because overrides differ.
 */
export async function syncCompaniesOnPlan(plan) {
  const companies = await Company.find({ planId: plan._id }).select('overrides').lean();
  if (!companies.length) return 0;
  const ops = companies.map((c) => {
    const { modules, limits } = computeEntitlements(plan, c.overrides);
    return { updateOne: { filter: { _id: c._id }, update: { $set: { modules, limits } } } };
  });
  await Company.bulkWrite(ops);
  return companies.length;
}
