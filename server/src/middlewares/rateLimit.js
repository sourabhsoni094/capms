import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const handler = (_req, res) =>
  res.status(429).json({ success: false, data: null, message: 'Too many requests, please try again later', code: 'RATE_LIMITED' });

const skip = () => env.isTest;

export const apiLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 1000, standardHeaders: 'draft-7', legacyHeaders: false, handler, skip });

/** Login, 2FA, register: brute-force protection per IP. */
export const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, handler, skip });

/** Emails sent on request (forgot password, resend verification). */
export const emailLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, handler, skip });
