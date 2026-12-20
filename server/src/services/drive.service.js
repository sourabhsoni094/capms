import { DRIVE_TRASH_DAYS, USER_STATUS } from '@capms/shared';
import mongoose from 'mongoose';
import { requestContext } from '../config/context.js';
import { Client, Company, DriveItem, Role, StoredFile, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { driveType } from '../utils/imageType.js';
import { escapeRegex } from '../utils/pagination.js';
import { hasFullAccess } from './access.js';
import { audit } from './audit.service.js';
import { deleteAllDocuments, linkToDocument, saveDocument } from './document.service.js';
import { usageOf } from './limits.service.js';
import { notify } from './notification.service.js';

const MAX_DEPTH = 15;
const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });
const gone = () => ApiError.notFound('File or folder not found');
const filesOf = (ids) => ({ area: 'drive', ownerId: ids });

/* ----------------------------------- access ----------------------------------- */

const seesAll = (req) => hasFullAccess(req.user) || req.permissions.has('drive.edit');
const strongest = (list) => (list.includes('edit') ? 'edit' : list.includes('view') ? 'view' : null);

/** Items this person was given or made, as id -> access. `ids` narrows it to some items. */
async function granted(req, ids) {
  const me = req.user;
  const mine = (s) => s.to === 'everyone' || (s.to === 'user' && String(s.refId) === String(me._id)) || (s.to === 'role' && me.roleId && String(s.refId) === String(me.roleId));
  const items = await DriveItem.find({
    ...(ids && { _id: { $in: ids } }),
    $or: [{ createdBy: me._id }, { 'shares.to': 'everyone' }, { shares: { $elemMatch: { to: 'user', refId: me._id } } }, ...(me.roleId ? [{ shares: { $elemMatch: { to: 'role', refId: me.roleId } } }] : [])],
  })
    .select('shares createdBy')
    .lean();
  return new Map(items.map((i) => [String(i._id), String(i.createdBy) === String(me._id) ? 'edit' : strongest(i.shares.filter(mine).map((s) => s.access))]));
}

/** Access comes from the item itself or any folder above it, whichever is stronger. */
const accessTo = (req, item, grants) => (seesAll(req) ? 'edit' : strongest([item._id, ...item.path].map((id) => grants.get(String(id))).filter(Boolean)));

async function load(req, id, { edit = false, trashed = false } = {}) {
  const item = await DriveItem.findOne({ _id: id, trashId: trashed ? id : null });
  if (!item) throw gone();
  const access = accessTo(req, item, seesAll(req) ? null : await granted(req, [item._id, ...item.path]));
  if (!access) throw gone();
  if (edit && access !== 'edit') throw ApiError.forbidden('You can only view this', { code: 'VIEW_ONLY' });
  return Object.assign(item, { $locals: { ...item.$locals, access } });
}

/** The folder something goes into. No id is the top of the drive, for people who may add there. */
async function loadTarget(req, parentId) {
  if (!parentId) {
    if (!hasFullAccess(req.user) && !req.permissions.has('drive.create')) throw ApiError.forbidden('Choose a folder you can edit', { code: 'PERMISSION_DENIED' });
    return null;
  }
  const folder = await load(req, parentId, { edit: true });
  if (folder.kind !== 'folder') throw invalid('parentId', 'Choose a folder');
  return folder;
}

/* ------------------------------------ view ------------------------------------ */

const mayShare = (req, access) => access === 'edit' && (hasFullAccess(req.user) || req.permissions.has('drive.share'));

const view = (req, item, access) => ({
  id: String(item._id), kind: item.kind, name: item.name, type: item.type, size: item.size, access,
  client: item.clientId?.name ? { id: String(item.clientId._id), name: item.clientId.name } : null, owner: item.createdBy?.name || 'Someone who has left', shared: item.shares.length > 0,
  canShare: mayShare(req, access), canPurge: access === 'edit' && (seesAll(req) || req.permissions.has('drive.delete') || String(item.createdBy?._id) === String(req.user._id)),
  ...(mayShare(req, access) && { shares: item.shares.map((s) => ({ to: s.to, refId: s.refId ? String(s.refId) : null, access: s.access })) }),
  updatedAt: item.updatedAt, trashedAt: item.trashedAt,
});
const ready = (query) => query.populate('createdBy', 'name').populate('clientId', 'name').collation({ locale: 'en', numericOrdering: true }).sort({ kind: -1, name: 1 }).lean();

export async function listFolder(req, folderId) {
  const all = seesAll(req);
  const { storageBytes } = await usageOf(req.user.companyId);
  const { limits } = await Company.findById(req.user.companyId).select('limits').lean();
  const usage = { bytes: storageBytes, limitGb: limits?.storageGb || 0 };
  if (folderId) {
    const folder = await load(req, folderId);
    if (folder.kind !== 'folder') throw gone();
    const [items, above, grants] = await Promise.all([
      ready(DriveItem.find({ parentId: folder._id, trashId: null })),
      DriveItem.find({ _id: { $in: folder.path } }).select('name path').lean(),
      all ? null : granted(req),
    ]);
    const crumbs = folder.path.map((id) => above.find((a) => String(a._id) === String(id))).filter((a) => a && accessTo(req, a, grants));
    const { access } = folder.$locals;
    return { folder: { id: String(folder._id), name: folder.name, access }, crumbs: crumbs.map((c) => ({ id: String(c._id), name: c.name })), items: items.map((i) => view(req, i, accessTo(req, i, grants))), usage, canAdd: access === 'edit' };
  }
  const canAdd = hasFullAccess(req.user) || req.permissions.has('drive.create');
  if (all) return { folder: null, crumbs: [], items: (await ready(DriveItem.find({ parentId: null, trashId: null }))).map((i) => view(req, i, 'edit')), usage, canAdd };
  // The top of what they can reach: what is inside another such folder is found there.
  const grants = await granted(req);
  const ids = [...grants.keys()];
  const items = await ready(DriveItem.find({ _id: { $in: ids }, path: { $nin: ids }, trashId: null }));
  return { folder: null, crumbs: [], items: items.map((i) => view(req, i, accessTo(req, i, grants))), usage, canAdd };
}

const within = (grants) => {
  const ids = [...grants.keys()].map((id) => new mongoose.Types.ObjectId(id));
  return { $or: [{ _id: { $in: ids } }, { path: { $in: ids } }] };
};

export async function search(req, text) {
  const grants = seesAll(req) ? null : await granted(req);
  const items = await ready(DriveItem.find({ trashId: null, name: new RegExp(escapeRegex(text.slice(0, 100)), 'i'), ...(grants && within(grants)) }).limit(100));
  const parents = new Map((await DriveItem.find({ _id: { $in: items.map((i) => i.parentId).filter(Boolean) } }).select('name path').lean()).map((p) => [String(p._id), p]));
  return items.map((i) => {
    const parent = parents.get(String(i.parentId));
    return { ...view(req, i, accessTo(req, i, grants)), folder: parent && accessTo(req, parent, grants) ? { id: String(parent._id), name: parent.name } : null };
  });
}

/** Folders things can be moved into. */
export async function listTargets(req) {
  const grants = seesAll(req) ? null : await granted(req);
  const folders = await DriveItem.find({ kind: 'folder', trashId: null, ...(grants && within(grants)) }).collation({ locale: 'en' }).sort({ name: 1 }).limit(2000).select('name path parentId').lean();
  return folders.filter((f) => accessTo(req, f, grants) === 'edit').map((f) => ({ id: String(f._id), name: f.name, parentId: f.parentId ? String(f.parentId) : null, path: f.path.map(String) }));
}

export async function shareOptions() {
  const [people, roles] = await Promise.all([
    User.find({ status: { $ne: USER_STATUS.INACTIVE }, isOwner: { $ne: true } }).sort({ name: 1 }).select('name').lean(),
    Role.find({ scope: 'company' }).sort({ name: 1 }).select('name').lean(),
  ]);
  const item = (x) => ({ id: String(x._id), name: x.name });
  return { people: people.map(item), roles: roles.map(item) };
}

/** A link for a few minutes. `download` saves the file even if the browser could show it. */
export async function link(req, id, download) {
  const item = await load(req, id);
  if (item.kind !== 'file') throw gone();
  return { url: (await linkToDocument(filesOf(item._id), item.fileId, { inline: !download })).url };
}

/* ----------------------------------- changes ----------------------------------- */

/** Names are unique within a folder. At the top, each person has their own. */
const sameName = (req, parent, name, exceptId = null) =>
  DriveItem.exists({ parentId: parent?._id || null, trashId: null, _id: { $ne: exceptId }, name: new RegExp(`^${escapeRegex(name)}$`, 'i'), ...(!parent && { createdBy: req.user._id }) });

async function assertNameFree(...args) {
  if (await sameName(...args)) throw invalid('name', 'There is something with this name here already');
}

/** "Report.pdf", or "Report (2).pdf" when that is taken. */
async function freeName(req, parent, name) {
  const [, stem, ext = ''] = name.match(/^(.*?)(\.[a-z0-9]{1,5})?$/i);
  for (let n = 1; ; n += 1) {
    const next = n === 1 ? name : `${stem} (${n})${ext}`;
    if (!(await sameName(req, parent, next))) return next;
  }
}

const placeIn = (parent) => {
  const path = parent ? [...parent.path, parent._id] : [];
  if (path.length >= MAX_DEPTH) throw ApiError.badRequest(`Folders can be at most ${MAX_DEPTH} deep`, { code: 'TOO_DEEP' });
  return { parentId: parent?._id || null, path };
};
const one = async (req, id) => {
  const item = await DriveItem.findById(id).populate('createdBy', 'name').populate('clientId', 'name').lean();
  return view(req, item, 'edit');
};

export async function createFolder(req, { name, parentId, clientId }) {
  const parent = await loadTarget(req, parentId);
  if (clientId && !(await Client.exists({ _id: clientId }))) throw invalid('clientId', 'Choose a client from the list');
  await assertNameFree(req, parent, name);
  const folder = await DriveItem.create({ companyId: req.user.companyId, createdBy: req.user._id, kind: 'folder', name, clientId, ...placeIn(parent) });
  return one(req, folder._id);
}

export async function upload(req, file, { parentId }) {
  const parent = await loadTarget(req, parentId);
  const item = new DriveItem({ companyId: req.user.companyId, createdBy: req.user._id, kind: 'file', name: 'file', ...placeIn(parent) });
  const saved = await saveDocument(req, filesOf(item._id), file, { folder: 'drive', typeOf: driveType });
  item.set({ name: await freeName(req, parent, saved.name.replace(/[\\/:*?"<>|]/g, '_')), fileId: saved.id, type: saved.type, size: saved.size });
  try {
    await item.save();
    await StoredFile.updateOne({ _id: saved.id }, { name: item.name });
  } catch (err) {
    await deleteAllDocuments(filesOf(item._id));
    throw err;
  }
  return one(req, item._id);
}

export async function rename(req, id, { name }) {
  const item = await load(req, id, { edit: true });
  // A file keeps its ending, or it could no longer be opened.
  const ext = item.kind === 'file' ? item.name.match(/\.[a-z0-9]{1,5}$/i)?.[0] || '' : '';
  const next = ext && !name.toLowerCase().endsWith(ext.toLowerCase()) ? `${name}${ext}` : name;
  await assertNameFree(req, item.parentId && { _id: item.parentId }, next, item._id);
  item.name = next;
  await item.save();
  if (item.fileId) await StoredFile.updateOne({ _id: item.fileId }, { name: next });
  return one(req, id);
}

/** Put an item, with everything in it, under another folder. */
async function setParent(item, parent) {
  const { parentId, path } = placeIn(parent);
  const below = item.kind === 'folder' ? await DriveItem.find({ path: item._id }).select('path').lean() : [];
  if (below.length) {
    await DriveItem.bulkWrite(
      below.map((d) => ({ updateOne: { filter: { _id: d._id }, update: { $set: { path: [...path, ...d.path.slice(d.path.findIndex((p) => String(p) === String(item._id)))] } } } })),
    );
  }
  item.set({ parentId, path });
}

export async function move(req, id, { parentId }) {
  const item = await load(req, id, { edit: true });
  const parent = await loadTarget(req, parentId);
  if (parent && [parent._id, ...parent.path].some((p) => String(p) === String(item._id))) throw invalid('parentId', 'A folder cannot go inside itself');
  if (String(item.parentId || '') !== String(parent?._id || '')) {
    await assertNameFree(req, parent, item.name, item._id);
    await setParent(item, parent);
    await item.save();
  }
  return one(req, id);
}

export async function setShares(req, id, { shares }) {
  const item = await load(req, id, { edit: true });
  const ids = (to) => shares.filter((s) => s.to === to).map((s) => s.refId);
  const [people, roles] = await Promise.all([User.find({ _id: { $in: ids('user') } }), Role.countDocuments({ _id: { $in: ids('role') }, scope: 'company' })]);
  if (people.length !== ids('user').length || roles !== ids('role').length) throw invalid('shares', 'Choose people and roles from the list');
  const before = new Set(item.shares.filter((s) => s.to === 'user').map((s) => String(s.refId)));
  item.shares = shares;
  await item.save();
  await audit(req, 'drive.shared', { entity: 'DriveItem', entityId: item._id, meta: { name: item.name, people: people.map((p) => p.name), roles, everyone: shares.some((s) => s.to === 'everyone') } });
  await notify(people.filter((p) => !before.has(String(p._id)) && String(p._id) !== String(req.user._id)), {
    kind: 'fileShared', title: `${req.user.name} shared "${item.name}" with you`, path: item.kind === 'folder' ? `drive?folder=${item._id}` : 'drive',
  });
  return one(req, id);
}

/* ------------------------------------ trash ------------------------------------ */

export async function trash(req, id) {
  const item = await load(req, id, { edit: true });
  const mark = { trashId: item._id, trashedAt: new Date() };
  await DriveItem.updateMany({ path: item._id, trashId: null }, mark);
  await DriveItem.updateOne({ _id: item._id }, mark);
  await audit(req, 'drive.trashed', { entity: 'DriveItem', entityId: item._id, meta: { name: item.name } });
}

export async function listTrash(req) {
  const grants = seesAll(req) ? null : await granted(req);
  const items = await ready(DriveItem.find({ $expr: { $eq: ['$trashId', '$_id'] }, ...(grants && within(grants)) }));
  return items.map((i) => view(req, i, accessTo(req, i, grants))).filter((i) => i.access === 'edit');
}

/** Back to where it was, or to the top if that folder is gone. */
export async function restore(req, id) {
  const item = await load(req, id, { edit: true, trashed: true });
  const parent = item.parentId && (await DriveItem.findOne({ _id: item.parentId, trashId: null }));
  if (!parent && item.parentId) await setParent(item, null);
  item.name = await freeName(req, parent, item.name);
  item.set({ trashId: null, trashedAt: null });
  await DriveItem.updateMany({ trashId: item._id, _id: { $ne: item._id } }, { trashId: null, trashedAt: null });
  await item.save();
  return one(req, id);
}

async function purge(id) {
  const ids = await DriveItem.distinct('_id', { $or: [{ _id: id }, { path: id }] });
  await DriveItem.deleteMany({ _id: { $in: ids } });
  await deleteAllDocuments(filesOf({ $in: ids }));
}

export async function deleteForever(req, id) {
  const item = await load(req, id, { edit: true, trashed: true });
  if (!seesAll(req) && !req.permissions.has('drive.delete') && String(item.createdBy) !== String(req.user._id)) throw ApiError.forbidden('You do not have permission to do this', { code: 'PERMISSION_DENIED' });
  await purge(item._id);
  await audit(req, 'drive.deleted', { entity: 'DriveItem', entityId: item._id, meta: { name: item.name } });
}

/** Empty out what has been in the trash long enough. Runs daily. */
export async function emptyTrash(now = new Date()) {
  const before = new Date(now.getTime() - DRIVE_TRASH_DAYS * 86_400_000);
  const old = await requestContext.runUnscoped(() => DriveItem.find({ $expr: { $eq: ['$trashId', '$_id'] }, trashedAt: { $lt: before } }).select('companyId').lean());
  for (const { _id, companyId } of old) await requestContext.runAsTenant(companyId, () => purge(_id));
  return { deleted: old.length };
}
