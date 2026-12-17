import * as auth from '../services/auth.service.js';
import { audit } from '../services/audit.service.js';
import { ok, created } from '../utils/response.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';

export const login = async (req, res) => {
  const data = await auth.login(req, res, req.body);
  ok(res, data, { message: data.twoFactorRequired ? 'Verification code sent to your email' : 'Signed in' });
};

export const verifyTwoFactor = async (req, res) => ok(res, await auth.verifyTwoFactor(req, res, req.body), { message: 'Signed in' });

export const refresh = async (req, res) => ok(res, await auth.refresh(req, res), { message: 'Token refreshed' });

export const logout = async (req, res) => {
  await auth.logout(req, res);
  ok(res, null, { message: 'Signed out' });
};

export const logoutAll = async (req, res) => {
  await auth.logoutAll(req, res);
  ok(res, null, { message: 'Signed out from all devices' });
};

export const me = async (req, res) => ok(res, await auth.buildSession(req.user, req.company, { impersonatedBy: req.auth.impersonatedBy }));

export const forgotPassword = async (req, res) => {
  await auth.forgotPassword(req.body);
  ok(res, null, { message: 'If an account exists for that email, a reset link has been sent.' });
};

export const resetPassword = async (req, res) => {
  await auth.resetPassword(req, req.body);
  ok(res, null, { message: 'Password updated. You can now sign in.' });
};

export const changePassword = async (req, res) => {
  await auth.changePassword(req, req.body);
  ok(res, null, { message: 'Password changed. Other devices have been signed out.' });
};

export const setTwoFactor = async (req, res) => {
  const user = await auth.setTwoFactor(req, req.body);
  ok(res, user, { message: req.body.enabled ? 'Two-factor authentication enabled' : 'Two-factor authentication disabled' });
};

export const registerCompany = async (req, res) =>
  created(res, await auth.registerCompany(req, req.body), 'Account created. Check your email to verify it.');

export const verifyEmail = async (req, res) => {
  await auth.verifyEmail(req, req.body);
  ok(res, null, { message: 'Email verified. You can now sign in.' });
};

export const resendVerification = async (req, res) => {
  await auth.resendVerification(req.body);
  ok(res, null, { message: 'If the account is awaiting verification, a new link has been sent.' });
};

export const acceptInvite = async (req, res) => ok(res, await auth.acceptInvite(req, req.body), { message: 'Password set. You can now sign in.' });

export const loginHistory = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total } = await auth.loginHistory(req.user._id, q);
  ok(res, items, { meta: pageMeta(q, total) });
};

export const endImpersonation = async (req, res) => {
  if (req.auth.impersonatedBy) {
    await audit(req, 'company.impersonation_ended', { entity: 'Company', entityId: req.user.companyId, companyId: req.user.companyId });
  }
  ok(res, null, { message: 'Returned to admin' });
};
