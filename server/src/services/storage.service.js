import { randomUUID } from 'node:crypto';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';
import { settings } from './settings.service.js';
import { localDriver } from './storage/local.js';
import { s3Driver } from './storage/s3.js';

const drivers = { local: localDriver, s3: s3Driver };

async function run(method, ...args) {
  const { driver } = settings().storage;
  try {
    return await drivers[driver][method](...args);
  } catch (err) {
    logger.error({ err, driver, method }, 'File storage failed');
    throw new ApiError(502, 'File storage is not available right now. Please try again', { code: 'STORAGE_FAILED' });
  }
}

/**
 * The only way the app touches files. Keys are always built by the server, never taken from a
 * user, and the same key works on every driver, so files can be copied between stores.
 */
export const storage = {
  put: (key, buffer, { type }) => run('put', key, buffer, { type }),
  /** Readable stream, or null if there is no such file. */
  get: (key) => run('get', key),
  remove: (key) => run('remove', key),
  /** Short-lived link that works without signing in. Check permissions before handing one out. */
  signedUrl: (key, { name, type, inline = false, seconds = 300 }) => run('signedUrl', key, { name, type, inline, seconds }),
};

/** Delete a file that is no longer needed. A failure only leaves clutter, so it is not raised. */
export const discardFile = (key) => storage.remove(key).catch(() => {});

const HINTS = {
  NoSuchBucket: 'the bucket does not exist',
  InvalidAccessKeyId: 'the access key ID is not recognised',
  SignatureDoesNotMatch: 'the secret access key is wrong',
  AccessDenied: 'these keys are not allowed to use this bucket',
  PermanentRedirect: 'the bucket is in a different region',
};

async function readAll(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

/** Round trip with the saved settings. Throws a 400 that says what went wrong. */
export async function testStorage() {
  const driver = drivers[settings().storage.driver];
  const key = `test/${randomUUID()}.txt`;
  const text = 'CAPMS storage test';
  try {
    await driver.put(key, Buffer.from(text), { type: 'text/plain' });
    const stream = await driver.get(key);
    if (!stream || (await readAll(stream)) !== text) throw new Error('the file came back different');
    if (driver === s3Driver) {
      const link = await driver.signedUrl(key, { name: 'test.txt', type: 'text/plain', seconds: 60 });
      const res = await fetch(link, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`download links do not work (HTTP ${res.status})`);
    }
    await driver.remove(key);
  } catch (err) {
    logger.warn({ err }, 'Storage test failed');
    throw ApiError.badRequest(`File storage does not work: ${HINTS[err.name] || err.message || err.code || err.name}`, { code: 'STORAGE_TEST_FAILED' });
  }
}
