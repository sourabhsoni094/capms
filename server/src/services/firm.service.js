import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { DEFAULT_TASK_STATUSES, FIRM_LOGO, FIRM_NOTIFICATIONS } from '@capms/shared';
import { Company, Setting, Task } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { imageType } from '../utils/imageType.js';
import { audit, changesBetween } from './audit.service.js';
import { discardFile, storage } from './storage.service.js';

/* ------------------------------- details ------------------------------- */

const FIELDS = ['name', 'phone', 'line1', 'line2', 'city', 'state', 'pincode', 'gstin', 'pan'];

export function firmDetails(company) {
  const { name, phone, gstin, pan, email, logoUrl } = company;
  const { line1, line2, city, state, pincode } = company.address || {};
  return { name, email, logoUrl: logoUrl || '', phone: phone || '', line1: line1 || '', line2: line2 || '', city: city || '', state: state || '', pincode: pincode || '', gstin: gstin || '', pan: pan || '' };
}

export async function updateFirmDetails(req, { name, phone, gstin, pan, ...address }) {
  const company = await Company.findById(req.user.companyId);
  const before = firmDetails(company);
  company.set({ name, phone, gstin, pan, updatedBy: req.user._id });
  company.set('address', { ...address, country: company.address?.country || 'India' });
  await company.save();
  const after = firmDetails(company);
  await audit(req, 'firm.profile_updated', { entity: 'Company', entityId: company._id, meta: { changes: changesBetween(before, after, FIELDS) } });
  return after;
}

/** `file` is an image buffer, or null to remove the logo. */
export async function setFirmLogo(req, file) {
  const { companyId } = req.user;
  let next = { logoUrl: '', logoKey: '' };
  if (file) {
    const type = imageType(file);
    if (!type || !FIRM_LOGO.types.includes(type.ext)) throw ApiError.badRequest('Use a PNG, JPG or WEBP image', { code: 'BAD_IMAGE' });
    const name = `${randomUUID()}.${type.ext}`;
    next = { logoUrl: `/settings/firm-logo/${companyId}/${name}`, logoKey: `firms/${companyId}/logo/${name}` };
    await storage.put(next.logoKey, file, { type: type.mime });
  }
  const old = await Company.findOneAndUpdate({ _id: companyId }, { $set: next }, { returnDocument: 'before' }).select('+logoKey').lean();
  if (old?.logoKey) await discardFile(old.logoKey);
  await audit(req, 'firm.logo_updated', { entity: 'Company', entityId: companyId, meta: { action: file ? 'uploaded' : 'removed' } });
  return { logoUrl: next.logoUrl };
}

/** The logo as a Buffer for PDFs, or null. A paper without its logo is better than none. */
export async function firmLogo(companyId) {
  const { logoKey } = (await Company.findById(companyId).select('+logoKey').lean()) || {};
  if (!logoKey) return null;
  try {
    const chunks = [];
    for await (const chunk of (await storage.get(logoKey)) || []) chunks.push(chunk);
    return chunks.length ? Buffer.concat(chunks) : null;
  } catch {
    return null;
  }
}

export const addressText = (a) => [a?.line1, a?.line2, [a?.city, a?.pincode].filter(Boolean).join(' '), a?.state].filter(Boolean).join(', ');

/** The firm as the sender on its papers. */
export async function firmParty(companyId) {
  const c = await Company.findById(companyId).lean();
  return { name: c.name, address: addressText(c.address), state: c.address?.state || '', gstin: c.gstin || '', pan: c.pan || '', email: c.email, phone: c.phone || '' };
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** Public, like any logo. The random file name is in the address, so it cannot be guessed. */
export async function openFirmLogo(companyId, name) {
  const company = await Company.findOne({ _id: companyId, logoUrl: `/settings/firm-logo/${companyId}/${name}` }).select('+logoKey').lean();
  const stream = company && (await storage.get(company.logoKey));
  if (!stream) throw ApiError.notFound('Image not found');
  return { type: MIME[name.split('.').pop()], stream };
}

/* ------------------------------- settings ------------------------------- */

const DEFAULTS = {
  attendance: { allowedIps: [], captureLocation: false, geofence: false, autoClockOutAt: '23:30', correctionDays: 30 },
  leave: { yearStartMonth: 4, approvalLevels: 1, backdateDays: 7 },
  payroll: { basicPercent: 50, ctcIncludesEmployer: true, dayBasis: 'calendar' },
  tasks: { statuses: DEFAULT_TASK_STATUSES },
  invoice: {
    prefix: 'INV', dueDays: 15, hourlyRate: 0, reminderDays: 0, sacCode: '9982', accountName: '', accountNumber: '', ifsc: '', bankName: '', upiId: '',
    terms: 'Please pay by the due date and mention the invoice number with your payment.',
  },
  notifications: Object.fromEntries(Object.keys(FIRM_NOTIFICATIONS).map((k) => [k, true])),
};

/** One firm's settings: what it saved on top of the defaults. */
export async function firmSettings(companyId) {
  const docs = await Setting.find({ companyId }).lean();
  return Object.fromEntries(Object.entries(DEFAULTS).map(([section, values]) => [section, { ...values, ...docs.find((d) => d.section === section)?.values }]));
}

function assertIps(list) {
  list.forEach((entry, i) => {
    const [address, bits] = entry.split('/');
    const family = net.isIP(address);
    if (!family || (bits !== undefined && Number(bits) > (family === 4 ? 32 : 128))) {
      const message = `${entry} is not a valid IP address`;
      throw ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path: `allowedIps.${i}`, message }] });
    }
  });
}

/** A column can only go, or start or stop meaning "finished", once it is empty. */
async function assertStatusesFree(before, after) {
  for (const old of before) {
    const now = after.find((s) => s.id === old.id);
    if ((!now || now.done !== old.done) && (await Task.exists({ status: old.id }))) {
      throw ApiError.conflict(`Move the tasks out of "${old.name}" first`, { code: 'STATUS_IN_USE' });
    }
  }
}

export async function updateFirmSettings(req, section, values) {
  const { companyId } = req.user;
  if (section === 'attendance') assertIps(values.allowedIps);
  const before = (await firmSettings(companyId))[section];
  if (section === 'tasks') await assertStatusesFree(before.statuses, values.statuses);
  await Setting.updateOne({ companyId, section }, { $set: { values, updatedBy: req.user._id }, $setOnInsert: { companyId, section } }, { upsert: true });
  await audit(req, 'firm.settings_updated', { entity: 'Setting', meta: { section, changes: changesBetween(before, values, Object.keys(values)) } });
  return firmSettings(companyId);
}
