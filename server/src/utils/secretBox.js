import crypto from 'node:crypto';
import { env } from '../config/env.js';

/**
 * AES-256-GCM for secrets at rest. `context` (e.g. "email.pass") is authenticated, so an
 * encrypted value copied into another field does not decrypt.
 */
const derive = (purpose) => Buffer.from(crypto.hkdfSync('sha256', env.SETTINGS_ENCRYPTION_KEY || env.JWT_ACCESS_SECRET, '', purpose, 32));
const key = derive('capms-settings-v1');
const linkKey = derive('capms-file-links-v1');

export function seal(plain, context) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

/** Throws if the value was tampered with or the key has changed. */
export function unseal(sealed, context) {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== 'v1') throw new Error('Unknown secret format');
  const decipher = crypto
    .createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), { authTagLength: 16 })
    .setAAD(Buffer.from(context))
    .setAuthTag(Buffer.from(tag, 'base64url'));
  return decipher.update(Buffer.from(data, 'base64url'), undefined, 'utf8') + decipher.final('utf8');
}

/** Pack data into a URL-safe token that the server can later trust. Readable, not secret. */
export function signToken(data) {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${payload}.${crypto.createHmac('sha256', linkKey).update(payload).digest('base64url')}`;
}

/** The data, or null if the token was not made by signToken. */
export function verifyToken(token) {
  const [payload, mac = ''] = String(token).split('.');
  const expected = crypto.createHmac('sha256', linkKey).update(payload).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
}
