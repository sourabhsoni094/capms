import * as companies from '../services/company.service.js';
import { audit } from '../services/audit.service.js';
import { exportFirmReport, firmReport } from '../services/firmReport.service.js';
import { sendCsv } from '../utils/csv.js';
import { ok } from '../utils/response.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';

// Byte-order mark so Excel opens the UTF-8 CSV correctly.
const STATUSES =['active', 'suspended', 'pending_verification'];
const SUBS = ['none', 'trial', 'active', 'expired', 'cancelled', 'expiring'];
const str = (v) => (typeof v === 'string' && v ? v : undefined);

const filters = (req) => ({
  search: str(req.query.search),
  status: STATUSES.includes(req.query.status) ? req.query.status : undefined,
  subscription: SUBS.includes(req.query.subscription) ? req.query.subscription : undefined,
  planId: req.query.planId === 'none' || /^[a-f\d]{24}$/i.test(req.query.planId || '') ? req.query.planId : undefined,
});

export const list = async (req, res) => {
  const q = { ...parseListQuery(req.query, { allowedSort: ['createdAt', 'name', 'planExpiresAt'], defaultSort: '-createdAt' }), ...filters(req) };
  const { items, total } = await companies.listCompanies(q);
  ok(res, items, { meta: pageMeta(q, total) });
};

export const exportCsv = async (req, res) => {
  const csv = await companies.exportCompaniesCsv(filters(req));
  await audit(req, 'companies.exported');
  sendCsv(res, 'companies', csv);
};

export const usageReport = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await firmReport(q);
  ok(res, items, { meta: pageMeta(q, total) });
};
export const usageReportCsv = async (req, res) => sendCsv(res, 'firm-usage', await exportFirmReport(req));

export const get = async (req, res) => ok(res, await companies.getCompany(req.params.id));

export const setStatus = async (req, res) =>
  ok(res, await companies.setCompanyStatus(req, req.params.id, req.body), {
    message: req.body.status === 'suspended' ? 'Company suspended. Its users have been signed out.' : 'Company activated',
  });

export const assignPlan = async (req, res) => ok(res, await companies.assignPlan(req, req.params.id, req.body), { message: 'Plan updated' });

export const updateOverrides = async (req, res) =>
  ok(res, await companies.updateOverrides(req, req.params.id, req.body), { message: 'Overrides saved' });

export const users = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await companies.listCompanyUsers(req.params.id, q);
  ok(res, items, { meta: pageMeta(q, total) });
};

export const loginHistory = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await companies.companyLoginHistory(req.params.id, q);
  ok(res, items, { meta: pageMeta(q, total) });
};

export const impersonate = async (req, res) =>
  ok(res, await companies.impersonate(req, req.params.id), { message: 'Viewing as company' });
