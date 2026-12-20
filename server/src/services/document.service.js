import { randomUUID } from 'node:crypto';
import { StoredFile } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { documentType } from '../utils/imageType.js';
import { assertStorageFree } from './limits.service.js';
import { discardFile, storage } from './storage.service.js';

/* Files attached to a record. `owner` is { area, ownerId }. Callers check who may do what. */

const item = (f) => ({ id: String(f._id), name: f.name, kind: f.kind, type: f.type, size: f.size, uploadedBy: f.uploadedBy?.name || null, createdAt: f.createdAt });

export const listDocuments = async (owner) => (await StoredFile.find(owner).sort({ createdAt: -1 }).populate('uploadedBy', 'name').lean()).map(item);

export async function saveDocument(req, owner, file, { kind = '', name = '', folder, typeOf = documentType }) {
  const { companyId } = req.user;
  // Multer reads file names as latin1; browsers send UTF-8.
  const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const type = typeOf(file.buffer, original);
  if (!type) throw ApiError.badRequest(typeOf === documentType ? 'Use a PDF, Word, Excel (.xlsx) or image file' : 'This kind of file cannot be stored', { code: 'BAD_FILE' });
  await assertStorageFree(companyId, file.size);
  const key = `firms/${companyId}/${folder}/${randomUUID()}.${type.ext}`;
  await storage.put(key, file.buffer, { type: type.mime });
  const title = (name || original.replace(/\.\w+$/, '') || 'Document').slice(0, 150);
  try {
    return item(await StoredFile.create({ ...owner, key, kind, name: `${title}.${type.ext}`, type: type.mime, size: file.size, uploadedBy: req.user._id }));
  } catch (err) {
    await discardFile(key);
    throw err;
  }
}

async function load(owner, id) {
  const file = await StoredFile.findOne({ _id: id, ...owner });
  if (!file) throw ApiError.notFound('Document not found');
  return file;
}

/** A link that opens the file for a few minutes. */
export async function linkToDocument(owner, id, { inline = true } = {}) {
  const file = await load(owner, id);
  return { name: file.name, url: await storage.signedUrl(file.key, { name: file.name, type: file.type, inline }) };
}

export async function deleteDocument(owner, id) {
  const file = await load(owner, id);
  await file.deleteOne();
  await discardFile(file.key);
  return item(file);
}

/** Every file of a record that is being deleted. */
export async function deleteAllDocuments(owner) {
  const files = await StoredFile.find(owner).lean();
  await StoredFile.deleteMany(owner);
  await Promise.all(files.map((f) => discardFile(f.key)));
}
