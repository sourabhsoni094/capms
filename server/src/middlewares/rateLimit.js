import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { verifyAccessToken } from '../services/token.service.js';

const handler = (_req, res) =>
  res.status(429).json({ success: false, data: null, message: 'Too many requests, please try again later', code: 'RATE_LIMITED' });

const skip = () => env.isTest;

/** Per person when signed in: a whole office shares one address. Only a valid token counts, or made-up ones would get round it. */
export function callerKey(req) {
  const token = (req.get('authorization') || '').replace(/^Bearer /, '');
  try {
    return `user:${verifyAccessToken(token).sub}`;
  } catch {
    return `ip:${req.ip}`;
  }
}
export const apiLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 1000, standardHeaders: 'draft-7', legacyHeaders: false, keyGenerator: callerKey, handler, skip });

/** Login, 2FA, register: brute-force protection per IP. Only failures count, so an office can sign in together. */
export const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false, handler, skip });

/** Emails sent on request (forgot password, resend verification). */
export const emailLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, handler, skip });
