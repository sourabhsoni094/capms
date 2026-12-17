import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { RefreshToken } from '../models/index.js';
import { randomToken, sha256 } from '../utils/crypto.js';

export const REFRESH_COOKIE = 'capms_rt';
const REFRESH_COOKIE_PATH = '/api/v1/auth';

export function signAccessToken(user, { impersonatedBy, expiresIn } = {}) {
  const payload = {
    sub: String(user._id),
    role: user.role,
    cid: user.companyId ? String(user.companyId) : null,
  };
  if (impersonatedBy) payload.imp = String(impersonatedBy);
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: expiresIn || env.JWT_ACCESS_EXPIRES_IN });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET);
}

/** Create a refresh token. Pass `family` when rotating, omit it for a fresh login. */
export async function issueRefreshToken(user, { family, ip, userAgent, impersonatedBy } = {}) {
  const raw = randomToken(48);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  await RefreshToken.create({
    userId: user._id,
    tokenHash: sha256(raw),
    family: family || randomToken(16),
    expiresAt,
    ip,
    userAgent,
    impersonatedBy: impersonatedBy || null,
  });
  return { raw, expiresAt };
}

/**
 * Rotate: validate the presented token, revoke it and issue a replacement in the same family.
 * Reuse of an already-revoked token revokes the entire family (likely theft).
 * Returns { record, next } or throws a reason string via { error }.
 */
export async function rotateRefreshToken(raw, { ip, userAgent }) {
  const tokenHash = sha256(raw);
  const record = await RefreshToken.findOne({ tokenHash });
  if (!record) return { error: 'invalid' };

  if (record.revokedAt) {
    await RefreshToken.updateMany(
      { family: record.family, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    return { error: 'reused' };
  }
  if (record.expiresAt <= new Date()) return { error: 'expired' };

  const next = await issueRefreshToken(
    { _id: record.userId },
    { family: record.family, ip, userAgent, impersonatedBy: record.impersonatedBy },
  );
  // Atomic guard against two concurrent refreshes with the same token.
  const res = await RefreshToken.updateOne(
    { _id: record._id, revokedAt: null },
    { $set: { revokedAt: new Date(), replacedBy: sha256(next.raw) } },
  );
  if (res.modifiedCount === 0) {
    await RefreshToken.deleteOne({ tokenHash: sha256(next.raw) });
    return { error: 'reused' };
  }
  return { record, next };
}

export async function revokeRefreshToken(raw) {
  if (!raw) return;
  await RefreshToken.updateOne({ tokenHash: sha256(raw), revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function revokeAllForUser(userId) {
  await RefreshToken.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export function setRefreshCookie(res, raw, expiresAt) {
  res.cookie(REFRESH_COOKIE, raw, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    expires: expiresAt,
  });
}

export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  });
}
