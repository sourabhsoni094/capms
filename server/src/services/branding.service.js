import { randomUUID } from 'node:crypto';
import { BRAND_IMAGES } from '@capms/shared';
import { Setting } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { imageType } from '../utils/imageType.js';
import { audit } from './audit.service.js';
import { adminView, loadSettings, settings } from './settings.service.js';
import { discardFile, storage } from './storage.service.js';

/** Point a slot at a new image (or null). The old value comes from the same atomic write, so two uploads at once leave no strays. */
async function swapImage(req, slot, image) {
  const old = await Setting.findOneAndUpdate(
    { companyId: null, section: 'branding' },
    { $set: { [`values.${slot}`]: image, updatedBy: req.user._id }, $setOnInsert: { companyId: null, section: 'branding' } },
    { upsert: true, returnDocument: 'before' },
  ).lean();
  return old?.values?.[slot]?.key;
}

async function finish(req, slot, oldKey, action) {
  await loadSettings();
  if (oldKey) await discardFile(oldKey);
  await audit(req, 'settings.updated', { entity: 'Setting', meta: { section: 'branding', image: slot, action } });
  return adminView();
}

export async function setImage(req, slot, buffer) {
  const { types } = BRAND_IMAGES[slot];
  const type = imageType(buffer);
  if (!type || !types.includes(type.ext)) {
    throw ApiError.badRequest(`Use a ${types.map((t) => t.toUpperCase()).join(' or ')} image`, { code: 'BAD_IMAGE' });
  }
  const key = `branding/${slot}/${randomUUID()}.${type.ext}`;
  await storage.put(key, buffer, { type: type.mime });
  let oldKey;
  try {
    oldKey = await swapImage(req, slot, { key, type: type.mime });
  } catch (err) {
    await discardFile(key);
    throw err;
  }
  return finish(req, slot, oldKey, 'uploaded');
}

export const removeImage = async (req, slot) => finish(req, slot, await swapImage(req, slot, null), 'removed');

/** { image, stream } for a public brand image. */
export async function openImage(slot) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const image = Object.hasOwn(BRAND_IMAGES, slot) ? settings().branding[slot] : null;
    const stream = image && (await storage.get(image.key));
    if (stream) return { image, stream };
    // Another API instance may have replaced the image moments ago: refresh once and retry.
    if (image && !attempt) await loadSettings();
  }
  throw ApiError.notFound('Image not found');
}
