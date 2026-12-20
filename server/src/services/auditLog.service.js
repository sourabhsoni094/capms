import mongoose from 'mongoose';
import { AUDIT_ACTIONS, AUDIT_EXPORT_LIMIT, AUDIT_GROUPS, auditLabel, formatDateIn, humanise, LETTER_TYPES } from '@capms/shared';
import { AuditLog, Company, Coupon, Plan, PlanPayment, Role, User } from '../models/index.js';
import { toCsv } from '../utils/csv.js';
import { dayRange } from '../utils/dateRange.js';
import { escapeRegex } from '../utils/pagination.js';
import { audit } from './audit.service.js';
import { settings } from './settings.service.js';

/** Reading the audit log. Writing is in audit.service.js; nothing here can change an entry. */

const contains = (text) => new RegExp(escapeRegex(String(text).slice(0, 60)), 'i');

/** `action` is one action ("plan.deleted") or a whole group ("plans"). */
async function buildFilter({ action, person, firm, companyId, from, to }) {
  const and = [];
  if (Object.hasOwn(AUDIT_GROUPS, action || '')) and.push({ action: { $in: Object.keys(AUDIT_GROUPS[action].actions) } });
  else if (Object.hasOwn(AUDIT_ACTIONS, action || '')) and.push({ action });
  if (/^[a-f\d]{24}$/i.test(companyId || '')) and.push({ companyId: new mongoose.Types.ObjectId(companyId) });
  if (firm) and.push({ companyId: { $in: await Company.find({ name: contains(firm) }).distinct('_id') } });
  if (person) {
    const rx = contains(person);
    const ids = await User.find({ $or: [{ name: rx }, { email: rx }] }).distinct('_id');
    // The last case is a failed sign-in with an email that has no account.
    and.push({ $or: [{ actorId: { $in: ids } }, { impersonatedBy: { $in: ids } }, { actorId: null, 'meta.email': rx }] });
  }
  const range = dayRange(from, to, settings().general.timezone);
  if (range) and.push({ createdAt: range });
  return and.length ? { $and: and } : {};
}

const ENTITY_NAMES = {
  User: [User, 'name'],
  Plan: [Plan, 'name'],
  Coupon: [Coupon, 'code'],
  Role: [Role, 'name'],
  PlanPayment: [PlanPayment, 'receiptNo'],
};

/** id -> document for everything these entries mention, deleted records included. */
async function loadNames(logs) {
  const ids = (pick) => [...new Set(logs.map(pick).filter(Boolean).map(String))];
  const load = (Model, fields, list) => (list.length ? Model.find({ _id: { $in: list } }).setOptions({ withDeleted: true }).select(fields).lean() : []);
  const found = await Promise.all([
    load(User, 'name email', [...ids((l) => l.actorId), ...ids((l) => l.impersonatedBy)]),
    load(Company, 'name', ids((l) => l.companyId)),
    ...Object.entries(ENTITY_NAMES).map(([entity, [Model, field]]) => load(Model, field, ids((l) => l.entity === entity && l.entityId))),
  ]);
  const names = new Map();
  // Users can be loaded twice with different fields, so merge.
  for (const doc of found.flat()) names.set(String(doc._id), { ...names.get(String(doc._id)), ...doc });
  return names;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Entries hold either { changes: { field: { from, to } } } or whole { before, after } objects. */
function changesOf({ changes, before, after }) {
  if (changes) return Object.entries(changes).map(([field, { from, to }]) => ({ field, from: from ?? null, to: to ?? null }));
  if (!before || !after) return [];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((field) => !same(before[field], after[field]))
    .map((field) => ({ field, from: before[field] ?? null, to: after[field] ?? null }));
}

/** What the action was done to, in words. The firm has its own column, so it is left out here. */
function targetOf(log, names) {
  const { meta = {}, entity, entityId } = log;
  if (entity === 'Company') return null;
  if (entity === 'LetterTemplate') return LETTER_TYPES[meta.type] || null;
  if (entity === 'Setting') return meta.section ? humanise(meta.section) : null;
  const field = ENTITY_NAMES[entity]?.[1];
  return meta.name || meta.code || meta.receiptNo || names.get(String(entityId))?.[field] || meta.email || null;
}

/** Leaves out blanks and raw database ids, which mean nothing to a reader. */
const isUseful = (v) => v != null && v !== '' && !(Array.isArray(v) && !v.length) && !/^[a-f\d]{24}$/.test(String(v));

function toItem(log, names) {
  const person = (id) => (id ? { id: String(id), name: names.get(String(id))?.name || 'Removed user', email: names.get(String(id))?.email || null } : null);
  const { changes: _c, before: _b, after: _a, ...details } = log.meta || {};
  const admin = person(log.impersonatedBy);
  const actor = person(log.actorId);
  return {
    id: String(log._id),
    at: log.createdAt,
    action: log.action,
    label: auditLabel(log.action),
    alert: Boolean(AUDIT_ACTIONS[log.action]?.alert),
    // During view-as the admin is the one acting; the firm user is only who they appeared as.
    actor: admin || actor || { id: null, name: log.actorRole === 'system' ? 'System' : log.meta?.email || 'Unknown', email: null },
    viewedAs: admin ? actor : null,
    company: log.companyId ? { id: String(log.companyId), name: names.get(String(log.companyId))?.name || 'Removed firm' } : null,
    target: targetOf({ ...log, meta: log.meta || {} }, names),
    changes: changesOf(log.meta || {}),
    details: Object.fromEntries(Object.entries(details).filter(([, v]) => isUseful(v))),
    ip: log.ip || null,
    userAgent: log.userAgent || null,
  };
}

const NEWEST = { createdAt: -1, _id: -1 };

export async function listAudit(q) {
  const filter = await buildFilter(q);
  const [logs, total] = await Promise.all([AuditLog.find(filter).sort(NEWEST).skip(q.skip).limit(q.limit).lean(), AuditLog.countDocuments(filter)]);
  const names = await loadNames(logs);
  return { items: logs.map((l) => toItem(l, names)), total };
}

const inWords = (v) => {
  if (v == null || v === '') return '(empty)';
  if (Array.isArray(v)) return v.map(inWords).join('; ');
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
};

export async function exportAuditCsv(req, q) {
  const logs = await AuditLog.find(await buildFilter(q)).sort(NEWEST).limit(AUDIT_EXPORT_LIMIT).lean();
  const names = await loadNames(logs);
  const { timezone } = settings().general;
  const rows = logs.map((log) => {
    const i = toItem(log, names);
    return [
      formatDateIn(i.at, { timezone, dateFormat: 'yyyy-MM-dd', time: true }), i.label, i.target, i.actor.name, i.actor.email, i.viewedAs?.name, i.company?.name,
      i.changes.map((c) => `${humanise(c.field)}: ${inWords(c.from)} -> ${inWords(c.to)}`).join(' | '),
      Object.entries(i.details).map(([k, v]) => `${humanise(k)}: ${inWords(v)}`).join(' | '),
      i.ip, i.userAgent, i.action,
    ];
  });
  const filters = Object.fromEntries(Object.entries(q).filter(([, v]) => v));
  await audit(req, 'audit_log.exported', { meta: { rows: rows.length, ...filters } });
  return toCsv([[`Time (${timezone})`, 'Action', 'Item', 'Who', 'Email', 'Viewing as', 'Firm', 'Changes', 'Details', 'IP address', 'Device', 'Code'], ...rows]);
}
