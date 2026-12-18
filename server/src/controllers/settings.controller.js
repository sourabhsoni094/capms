import { audit } from '../services/audit.service.js';
import { sendTestEmail } from '../services/email.service.js';
import { testStorage as checkStorage } from '../services/storage.service.js';
import { adminView, publicSettings, settings, updateSection } from '../services/settings.service.js';
import { ApiError } from '../utils/ApiError.js';
import { ok } from '../utils/response.js';

export const getPublic = (_req, res) => ok(res, publicSettings());
export const get = async (_req, res) => ok(res, await adminView());
export const update = (section) => async (req, res) => ok(res, await updateSection(req, section, req.body), { message: 'Settings saved' });

/** Sends with the saved settings, so a pass proves what the app will really use. */
export const testEmail = async (req, res) => {
  if (req.user.roleId) throw ApiError.forbidden('Only the super admin can send test emails', { code: 'SUPER_ADMIN_ONLY' });
  if (!settings().email.host) throw ApiError.badRequest('Save an SMTP server first', { code: 'EMAIL_NOT_CONFIGURED' });
  try {
    await sendTestEmail(req.body.to);
  } catch (err) {
    throw ApiError.badRequest(`Could not send: ${err.message}`, { code: 'EMAIL_FAILED' });
  }
  await audit(req, 'settings.test_email_sent', { entity: 'Setting', meta: { to: req.body.to } });
  ok(res, null, { message: `Test email sent to ${req.body.to}` });
};

/** Writes, reads, links to and deletes a small file using the saved settings. */
export const testStorage = async (req, res) => {
  if (req.user.roleId) throw ApiError.forbidden('Only the super admin can test file storage', { code: 'SUPER_ADMIN_ONLY' });
  await checkStorage();
  await audit(req, 'settings.storage_tested', { entity: 'Setting' });
  ok(res, null, { message: 'File storage works' });
};
