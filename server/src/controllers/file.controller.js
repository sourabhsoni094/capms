import { pipeline } from 'node:stream/promises';
import { logger } from '../config/logger.js';
import { openImage, removeImage, setImage } from '../services/branding.service.js';
import { openFirmLogo } from '../services/firm.service.js';
import { brandImageVersion } from '../services/settings.service.js';
import { contentDisposition } from '../services/storage/disposition.js';
import { localDriver } from '../services/storage/local.js';
import { ApiError } from '../utils/ApiError.js';
import { ok } from '../utils/response.js';
import { verifyToken } from '../utils/secretBox.js';

export const setBrandImage = (slot) => async (req, res) => ok(res, await setImage(req, slot, req.file.buffer), { message: 'Image saved' });
export const removeBrandImage = (slot) => async (req, res) => ok(res, await removeImage(req, slot), { message: 'Image removed' });

async function send(res, stream) {
  // An uploaded file must never run as a page of this site, whatever is inside it. Chrome refuses
  // to show a PDF in a sandbox; a PDF has its own viewer and cannot act as this site anyway.
  const isPdf = res.get('Content-Type')?.startsWith('application/pdf');
  res.set('Content-Security-Policy', `default-src 'none'${isPdf ? '' : '; sandbox'}`);
  try {
    await pipeline(stream, res);
  } catch (err) {
    // A reader leaving mid-download is normal. Headers are sent by now, so there is no error reply.
    if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') logger.error({ err }, 'File download failed');
    res.destroy();
  }
}

export async function brandImage(req, res) {
  const { image, stream } = await openImage(req.params.slot);
  res.set({
    'Content-Type': image.type,
    'Cache-Control': req.query.v === brandImageVersion(image) ? 'public, max-age=31536000, immutable' : 'no-cache',
    // The app may be served from a different domain than the API.
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  await send(res, stream);
}

export async function firmLogo(req, res) {
  const { companyId, name } = req.params;
  if (!/^[a-f\d]{24}$/i.test(companyId)) throw ApiError.notFound('Image not found');
  const { type, stream } = await openFirmLogo(companyId, name);
  // Every upload gets a new address, so this one never changes.
  res.set({ 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin' });
  await send(res, stream);
}

export async function signedFile(req, res) {
  const file = verifyToken(req.params.token);
  if (!file || file.exp < Date.now()) throw ApiError.forbidden('This link has expired', { code: 'LINK_EXPIRED' });
  const stream = await localDriver.get(file.key);
  if (!stream) throw ApiError.notFound('File not found');
  res.set({ 'Content-Type': file.type, 'Content-Disposition': contentDisposition(file.name, file.type, file.inline), 'Cache-Control': 'private, no-store' });
  await send(res, stream);
}
