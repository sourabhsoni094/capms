import { Router } from 'express';
import {
  acceptInviteSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerCompanySchema,
  resendVerificationSchema,
  resetPasswordSchema,
  toggleTwoFactorSchema,
  twoFactorVerifySchema,
  verifyEmailSchema,
} from '@capms/shared';
import * as c from '../controllers/auth.controller.js';
import { authenticate, forbidWhileImpersonating as notImpersonating } from '../middlewares/auth.js';
import { authLimiter, emailLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';

const r = Router();

r.post('/login', authLimiter, validate({ body: loginSchema }), h(c.login));
r.post('/2fa/verify', authLimiter, validate({ body: twoFactorVerifySchema }), h(c.verifyTwoFactor));
r.post('/refresh', h(c.refresh));
r.post('/logout', h(c.logout));
r.post('/register', authLimiter, validate({ body: registerCompanySchema }), h(c.registerCompany));
r.post('/verify-email', validate({ body: verifyEmailSchema }), h(c.verifyEmail));
r.post('/resend-verification', emailLimiter, validate({ body: resendVerificationSchema }), h(c.resendVerification));
r.post('/forgot-password', emailLimiter, validate({ body: forgotPasswordSchema }), h(c.forgotPassword));
r.post('/reset-password', authLimiter, validate({ body: resetPasswordSchema }), h(c.resetPassword));
r.post('/accept-invite', authLimiter, validate({ body: acceptInviteSchema }), h(c.acceptInvite));

r.use(authenticate);
r.get('/me', h(c.me));
r.post('/logout-all', notImpersonating, h(c.logoutAll));
r.post('/change-password', notImpersonating, validate({ body: changePasswordSchema }), h(c.changePassword));
r.post('/2fa', notImpersonating, validate({ body: toggleTwoFactorSchema }), h(c.setTwoFactor));
r.get('/login-history', h(c.loginHistory));
r.post('/impersonation/end', h(c.endImpersonation));

export default r;
