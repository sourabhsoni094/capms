import { BRAND_IMAGES, DEFAULT_PRIMARY_COLOR, SUPER_ADMIN_SETTINGS } from '@capms/shared';
import { requestContext } from '../config/context.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Company, PlanPayment, Setting, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { seal, unseal } from '../utils/secretBox.js';
import { audit } from './audit.service.js';

/**
 * Platform settings = .env defaults overridden by what the admin saved. Consumers call the
 * synchronous `settings()`; the snapshot is refreshed by middleware/jobs so that several API
 * instances pick up a change within CACHE_MS.
 */
const CACHE_MS = 10_000;
const SECRET_FIELDS = { email: ['pass'], payments: ['keySecret', 'webhookSecret'], storage: ['secretAccessKey'] };
const secretsOf = (section) => SECRET_FIELDS[section] || [];

function defaults() {
  const from = env.MAIL_FROM.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return {
    general: { appName: env.PLATFORM_NAME, supportEmail: '', supportPhone: '', timezone: 'Asia/Kolkata', dateFormat: 'dd MMM yyyy', currency: 'INR' },
    company: {
      legalName: env.PLATFORM_LEGAL_NAME, address: env.PLATFORM_ADDRESS, state: env.PLATFORM_STATE, gstin: env.PLATFORM_GSTIN, pan: '', receiptPrefix: env.RECEIPT_PREFIX,
    },
    email: {
      host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SECURE, user: env.SMTP_USER, pass: env.SMTP_PASS,
      fromName: from?.[1] || env.PLATFORM_NAME, fromEmail: from?.[2] || env.MAIL_FROM,
    },
    payments: {
      provider: env.PAYMENT_PROVIDER, keyId: env.RAZORPAY_KEY_ID, keySecret: env.RAZORPAY_KEY_SECRET, webhookSecret: env.RAZORPAY_WEBHOOK_SECRET,
      gstRate: env.PLAN_GST_RATE, graceDays: env.BILLING_GRACE_DAYS,
    },
    /** Image slots hold { key, type }, or null. They are written by branding.service.js. */
    branding: { primaryColor: DEFAULT_PRIMARY_COLOR, footerText: '', logoLight: null, logoDark: null, favicon: null, loginImage: null },
    storage: {
      driver: env.STORAGE_DRIVER, endpoint: env.S3_ENDPOINT, region: env.S3_REGION, bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY, forcePathStyle: env.S3_FORCE_PATH_STYLE,
    },
    maintenance: { enabled: false, message: 'We are doing some scheduled maintenance. Please try again shortly.' },
  };
}

let snapshot = defaults();
let loadedAt = 0;
let latestLoad = 0;

/** Current settings, secrets included. Server-side use only. */
export const settings = () => snapshot;

const platformDocs = () => requestContext.runUnscoped(() => Setting.find({ companyId: null }).lean());

export async function loadSettings() {
  latestLoad += 1;
  const mine = latestLoad;
  const docs = await platformDocs();
  if (mine !== latestLoad) return; // a newer load started; don't overwrite it with older data
  const next = defaults();
  for (const { section, values } of docs) {
    if (!next[section]) continue;
    const plain = { ...values };
    for (const f of secretsOf(section)) {
      if (!plain[f]) continue;
      try {
        plain[f] = unseal(plain[f], `${section}.${f}`);
      } catch (err) {
        logger.error({ err, section, field: f }, 'Saved secret cannot be decrypted (encryption key changed?); treating it as not set');
        plain[f] = '';
      }
    }
    Object.assign(next[section], plain);
  }
  snapshot = next;
  loadedAt = Date.now();
}

/** Reload if stale. Once loaded, a database blip keeps serving the last known settings. */
export async function ensureSettings() {
  if (Date.now() - loadedAt < CACHE_MS) return;
  try {
    await loadSettings();
  } catch (err) {
    if (!loadedAt) throw err;
    logger.error({ err }, 'Could not refresh settings');
  }
}

/** Seller details printed on receipts. Snapshotted onto each payment when it is paid. */
export function platformInfo() {
  const { general, company } = snapshot;
  return {
    name: general.appName, email: general.supportEmail, legalName: company.legalName, address: company.address, state: company.state, gstin: company.gstin, pan: company.pan,
  };
}

/** Changes with every upload, so image links can be cached forever. */
export const brandImageVersion = (image) => image.key.match(/([\w-]+)\.\w+$/)[1];

const usedImages = () => Object.keys(BRAND_IMAGES).filter((slot) => snapshot.branding[slot]);

/** Branding with each image as a path under the API base, or null. */
function brandingView() {
  const view = { ...snapshot.branding };
  for (const slot of usedImages()) view[slot] = `/settings/branding/${slot}?v=${brandImageVersion(view[slot])}`;
  return view;
}

/** What anyone, signed in or not, may know. */
export function publicSettings() {
  const { general, maintenance } = snapshot;
  return { ...general, branding: brandingView(), maintenance: { ...maintenance } };
}

function withoutSecrets(section) {
  if (section === 'branding') return brandingView();
  const values = { ...snapshot[section] };
  for (const f of secretsOf(section)) {
    values[`${f}Set`] = Boolean(values[f]);
    delete values[f];
  }
  return values;
}

export async function adminView() {
  await loadSettings();
  const docs = await platformDocs();
  const users = await User.find({ _id: { $in: docs.map((d) => d.updatedBy).filter(Boolean) } }).select('name').lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  const saved = new Map(docs.map((d) => [d.section, d]));
  return {
    mockAllowed: !env.isProd,
    storedFiles: usedImages().length,
    sections: Object.fromEntries(
      Object.keys(snapshot).map((section) => {
        const doc = saved.get(section);
        return [section, { values: withoutSecrets(section), updatedAt: doc?.updatedAt || null, updatedBy: names.get(String(doc?.updatedBy)) || null }];
      }),
    ),
  };
}

const invalid = (path, message) => ApiError.badRequest(message, { code: 'VALIDATION_ERROR', details: [{ path, message }] });

function assertConsistent(section, before, next, body, filesMoved) {
  if (section === 'email') {
    const moved = next.host !== before.host || next.user !== before.user;
    if (moved && before.pass && !body.pass && body.pass !== null) throw invalid('pass', 'Enter the password again when the server or username changes');
  }
  if (section === 'payments') {
    if (next.provider === 'mock' && env.isProd) throw invalid('provider', 'The test gateway cannot be used in production');
    if (next.keyId !== before.keyId && before.keySecret && !body.keySecret && body.keySecret !== null) {
      throw invalid('keySecret', 'Enter the secret that belongs to the new key ID');
    }
    if (next.provider === 'razorpay' && !next.keyId) throw invalid('keyId', 'Razorpay needs a key ID');
    if (next.provider === 'razorpay' && !next.keySecret) throw invalid('keySecret', 'Razorpay needs a key secret');
  }
  if (section === 'storage') {
    const changed = (...fields) => fields.some((f) => next[f] !== before[f]);
    if (changed('endpoint', 'accessKeyId') && before.secretAccessKey && !body.secretAccessKey && body.secretAccessKey !== null) {
      throw invalid('secretAccessKey', 'Enter the secret again when the address or access key changes');
    }
    if (next.driver === 's3') {
      if (!next.bucket) throw invalid('bucket', 'Enter the bucket name');
      if (!next.accessKeyId) throw invalid('accessKeyId', 'Enter the access key ID');
      if (!next.secretAccessKey) throw invalid('secretAccessKey', 'Enter the secret access key');
    }
    const moved = changed('driver') || (next.driver === 's3' && changed('endpoint', 'bucket'));
    if (moved && usedImages().length && !filesMoved) {
      throw ApiError.conflict('Copy the existing files to the new location first, then confirm', {
        code: 'FILES_NOT_MOVED', details: [{ path: 'filesMoved', message: 'Confirm that the files were copied' }],
      });
    }
  }
}

export async function updateSection(req, section, { filesMoved, ...body }) {
  if (SUPER_ADMIN_SETTINGS.includes(section) && req.user.roleId) {
    throw ApiError.forbidden('Only the super admin can change these settings', { code: 'SUPER_ADMIN_ONLY' });
  }
  await loadSettings();
  const before = snapshot[section];
  const next = { ...before };
  const $set = { updatedBy: req.user._id };
  const changes = {};
  const secretsChanged = [];
  for (const [field, value] of Object.entries(body)) {
    if (secretsOf(section).includes(field)) {
      if (value === '' || value === undefined) continue; // keep what is saved
      next[field] = value ?? '';
      $set[`values.${field}`] = value === null ? '' : seal(value, `${section}.${field}`);
      secretsChanged.push(field);
    } else {
      next[field] = value;
      $set[`values.${field}`] = value;
      if (before[field] !== value) changes[field] = { from: before[field], to: value };
    }
  }
  assertConsistent(section, before, next, body, filesMoved);

  // Receipts issued before sellers were snapshotted must keep the details they were issued with.
  if (['general', 'company'].includes(section)) {
    await PlanPayment.updateMany({ receiptNo: { $type: 'string' }, 'billFrom.legalName': { $exists: false } }, { $set: { billFrom: platformInfo() } });
  }
  await Setting.updateOne({ companyId: null, section }, { $set, $setOnInsert: { companyId: null, section } }, { upsert: true });
  if (changes.graceDays) await Company.updateMany({ planId: { $ne: null } }, { $set: { graceDays: next.graceDays } });
  await loadSettings();
  await audit(req, 'settings.updated', { entity: 'Setting', meta: { section, changes, ...(secretsChanged.length && { secretsChanged }) } });
  return adminView();
}
