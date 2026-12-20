import { CLIENT_COLUMNS, CLIENT_IMPORT, CLIENT_TYPES, clientSchema, INDIAN_STATES, USER_STATUS } from '@capms/shared';
import { Client, nextSequence, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { parseCsv, toCsv } from '../utils/csv.js';
import { escapeRegex } from '../utils/pagination.js';
import { audit, changesBetween } from './audit.service.js';
import { deleteAllDocuments, deleteDocument, linkToDocument, listDocuments, saveDocument } from './document.service.js';
import { assertClientsFree } from './limits.service.js';

const FIELDS = ['code', 'name', 'type', 'pan', 'gstin', 'tan', 'cin', 'email', 'phone', 'line1', 'line2', 'city', 'state', 'pincode', 'partnerId', 'managerId', 'contacts', 'services', 'notes'];
const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });
const files = (id) => ({ area: 'client_document', ownerId: id });
const isId = (v) => /^[a-f\d]{24}$/i.test(v || '');
const person = (p) => (p?.name ? { id: String(p._id), name: p.name } : null);
const withPeople = (q) => q.populate('partnerId managerId', 'name');

async function load(id) {
  const client = await Client.findById(id);
  if (!client) throw ApiError.notFound('Client not found');
  return client;
}

const listItem = (c) => ({
  id: String(c._id), code: c.code, name: c.name, type: c.type, status: c.status, pan: c.pan, gstin: c.gstin, email: c.email, phone: c.phone, city: c.city,
  partner: person(c.partnerId), manager: person(c.managerId), services: c.services.map((s) => s.name),
});

function filterFrom({ search, status, type, personId }) {
  const filter = {};
  if (['active', 'inactive'].includes(status)) filter.status = status;
  if (Object.hasOwn(CLIENT_TYPES, type || '')) filter.type = type;
  const and = [];
  if (isId(personId)) and.push({ $or: [{ partnerId: personId }, { managerId: personId }] });
  if (search) {
    const rx = new RegExp(escapeRegex(String(search).slice(0, 100)), 'i');
    and.push({ $or: ['name', 'code', 'pan', 'gstin', 'email', 'contacts.name'].map((f) => ({ [f]: rx })) });
  }
  return and.length ? { ...filter, $and: and } : filter;
}

export async function listClients({ skip, limit, sort, ...filters }) {
  const filter = filterFrom(filters);
  const [items, total] = await Promise.all([withPeople(Client.find(filter)).sort(sort).skip(skip).limit(limit).lean(), Client.countDocuments(filter)]);
  return { items: items.map(listItem), total };
}

/** Names for a picker: active clients only, the first that match. */
export async function lookupClients(search, limit) {
  const clients = await Client.find(filterFrom({ status: 'active', search })).sort({ name: 1 }).limit(Math.min(500, Math.max(1, Number(limit) || 20))).select('name code').lean();
  return clients.map((c) => ({ id: String(c._id), name: c.name, code: c.code }));
}

export async function clientOptions() {
  const people = await User.find({ status: { $ne: USER_STATUS.INACTIVE } }).sort({ name: 1 }).select('name').lean();
  return { people: people.map(person) };
}

export async function getClient(id) {
  const c = await withPeople(Client.findById(id)).lean();
  if (!c) throw ApiError.notFound('Client not found');
  const values = Object.fromEntries(FIELDS.map((f) => [f, c[f] ?? null]));
  return {
    ...values, id: String(c._id), status: c.status, createdAt: c.createdAt,
    partner: person(c.partnerId), manager: person(c.managerId), partnerId: person(c.partnerId)?.id || null, managerId: person(c.managerId)?.id || null,
    documents: await listDocuments(files(c._id)),
  };
}

async function assertValid(body, id = null) {
  const others = { _id: { $ne: id } };
  if (body.code && (await Client.exists({ ...others, code: body.code }))) throw invalid('code', 'Another client has this code');
  if (body.gstin && (await Client.exists({ ...others, gstin: body.gstin }))) throw invalid('gstin', 'Another client has this GSTIN');
  for (const f of ['partnerId', 'managerId']) if (body[f] && !(await User.exists({ _id: body[f] }))) throw invalid(f, 'Choose someone from the list');
}

async function nextCode(companyId) {
  for (;;) {
    const code = `C${String(await nextSequence(`client:${companyId}`)).padStart(4, '0')}`;
    if (!(await Client.exists({ code }))) return code;
  }
}

export async function createClient(req, body) {
  const { companyId, _id } = req.user;
  await assertValid(body);
  await assertClientsFree(companyId);
  const client = await Client.create({ ...body, code: body.code || (await nextCode(companyId)), createdBy: _id });
  await audit(req, 'client.created', { entity: 'Client', entityId: client._id, meta: { name: client.name, code: client.code } });
  return getClient(client._id);
}

export async function updateClient(req, id, body) {
  const client = await load(id);
  await assertValid(body, client._id);
  const before = client.toObject();
  client.set({ ...body, code: body.code || client.code, updatedBy: req.user._id });
  await client.save();
  const changes = changesBetween(before, client.toObject(), FIELDS);
  // Long or nested parts: say that they changed, not what they say.
  for (const f of ['contacts', 'services', 'notes']) if (changes[f]) changes[f] = { from: '(before)', to: '(edited)' };
  await audit(req, 'client.updated', { entity: 'Client', entityId: client._id, meta: { name: client.name, changes } });
  return getClient(id);
}

export async function setClientStatus(req, id, status) {
  const client = await load(id);
  if (client.status !== status) {
    if (status === 'active') await assertClientsFree(client.companyId);
    client.status = status;
    await client.save();
    await audit(req, status === 'active' ? 'client.activated' : 'client.deactivated', { entity: 'Client', entityId: client._id, meta: { name: client.name } });
  }
  return getClient(id);
}

/** What stops a client from being deleted. Later modules add their records here. */
const USED_BY = [];
export const guardClient = (Model, what) => USED_BY.push([Model, what]);

export async function deleteClient(req, id) {
  const client = await load(id);
  for (const [Model, what] of USED_BY) {
    if (await Model.exists({ clientId: client._id })) throw ApiError.conflict(`This client has ${what}. Deactivate it instead`, { code: 'CLIENT_IN_USE' });
  }
  await client.softDelete(req.user._id);
  await deleteAllDocuments(files(client._id));
  await audit(req, 'client.deleted', { entity: 'Client', entityId: client._id, meta: { name: client.name, code: client.code } });
}

/* ------------------------------ import & export ------------------------------ */

const columnsOf = (c) => {
  const contact = c.contacts[0] || {};
  const extra = { type: CLIENT_TYPES[c.type], contactName: contact.name, contactPhone: contact.phone, contactEmail: contact.email };
  return Object.keys(CLIENT_COLUMNS).map((k) => extra[k] ?? c[k] ?? '');
};

export async function exportClients(req, filters) {
  const clients = await Client.find(filterFrom(filters)).sort({ name: 1 }).lean();
  await audit(req, 'clients.exported', { meta: { count: clients.length } });
  return toCsv([Object.values(CLIENT_COLUMNS), ...clients.map(columnsOf)]);
}

const matchLabel = (options, value) => options.find(([, label]) => label.toLowerCase() === value.toLowerCase())?.[0];

/** Adds every row, or none: any problem is reported with its row number and nothing is saved. */
export async function importClients(req, buffer) {
  const { companyId, _id } = req.user;
  const [header, ...rows] = parseCsv(buffer.toString('utf8'));
  const keys = (header || []).map((h) => Object.keys(CLIENT_COLUMNS).find((k) => CLIENT_COLUMNS[k].toLowerCase() === h.toLowerCase()));
  for (const k of ['name', 'type']) if (!keys.includes(k)) throw ApiError.badRequest(`The file needs a "${CLIENT_COLUMNS[k]}" column`, { code: 'BAD_IMPORT' });
  if (!rows.length) throw ApiError.badRequest('The file has no clients in it', { code: 'BAD_IMPORT' });
  if (rows.length > CLIENT_IMPORT.maxRows) throw ApiError.badRequest(`Import up to ${CLIENT_IMPORT.maxRows} clients at a time`, { code: 'BAD_IMPORT' });

  const existing = await Client.find({}).select('name code gstin').lean();
  const seen = { name: new Set(existing.map((c) => c.name.toLowerCase())), code: new Set(existing.map((c) => c.code)), gstin: new Set(existing.map((c) => c.gstin).filter(Boolean)) };
  const errors = [];
  const ready = [];
  rows.forEach((cells, i) => {
    const raw = Object.fromEntries(keys.map((k, n) => [k, cells[n] || '']).filter(([k]) => k));
    const { contactName, contactPhone = '', contactEmail = '', ...fields } = raw;
    const type = raw.type ? matchLabel(Object.entries(CLIENT_TYPES), raw.type) || raw.type : 'other';
    const state = raw.state ? matchLabel(INDIAN_STATES.map((s) => [s, s]), raw.state) || raw.state : '';
    const parsed = clientSchema.safeParse({ ...fields, type, state, contacts: contactName ? [{ name: contactName, phone: contactPhone, email: contactEmail }] : [] });
    const row = i + 2;
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const column = CLIENT_COLUMNS[issue.path[0]] || 'Contact';
      errors.push({ row, message: `${column}: ${issue.path[0] === 'state' ? 'not an Indian state' : issue.message}` });
      return;
    }
    const c = parsed.data;
    for (const [field, value] of [['name', c.name.toLowerCase()], ['code', c.code], ['gstin', c.gstin]]) {
      if (!value) continue;
      if (seen[field].has(value)) return void errors.push({ row, message: `${CLIENT_COLUMNS[field]}: already used by another client` });
      seen[field].add(value);
    }
    ready.push(c);
  });
  if (errors.length) throw ApiError.badRequest(`${errors.length} row${errors.length === 1 ? ' needs' : 's need'} fixing. Nothing was imported`, { code: 'IMPORT_ERRORS', details: errors.slice(0, 100) });
  await assertClientsFree(companyId, ready.length);
  for (const c of ready) if (!c.code) c.code = await nextCode(companyId);
  await Client.insertMany(ready.map((c) => ({ ...c, companyId, createdBy: _id })));
  await audit(req, 'clients.imported', { meta: { count: ready.length } });
  return { imported: ready.length };
}

/* --------------------------------- documents --------------------------------- */

export async function addDocument(req, id, file, { kind, name }) {
  const client = await load(id);
  const saved = await saveDocument(req, files(client._id), file, { kind, name, folder: `clients/${client._id}` });
  await audit(req, 'client.document_added', { entity: 'Client', entityId: client._id, meta: { client: client.name, name: saved.name } });
  return getClient(id);
}

export async function openDocument(req, id, documentId) {
  const client = await load(id);
  const { name, url } = await linkToDocument(files(client._id), documentId);
  await audit(req, 'client.document_opened', { entity: 'Client', entityId: client._id, meta: { client: client.name, name } });
  return { url };
}

export async function removeDocument(req, id, documentId) {
  const client = await load(id);
  const { name } = await deleteDocument(files(client._id), documentId);
  await audit(req, 'client.document_removed', { entity: 'Client', entityId: client._id, meta: { client: client.name, name } });
  return getClient(id);
}
