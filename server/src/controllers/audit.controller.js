import { exportAuditCsv, listAudit } from '../services/auditLog.service.js';
import { sendCsv } from '../utils/csv.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { ok } from '../utils/response.js';

const filters = (req) =>
  Object.fromEntries(['action', 'person', 'firm', 'companyId', 'from', 'to'].map((k) => [k, typeof req.query[k] === 'string' ? req.query[k].trim() : undefined]));

export const list = async (req, res) => {
  const q = { ...parseListQuery(req.query), ...filters(req) };
  const { items, total } = await listAudit(q);
  ok(res, items, { meta: pageMeta(q, total) });
};

export const exportCsv = async (req, res) => sendCsv(res, 'audit-log', await exportAuditCsv(req, filters(req)));
