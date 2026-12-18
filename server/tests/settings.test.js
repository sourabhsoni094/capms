import crypto from 'node:crypto';
import net from 'node:net';
import request from 'supertest';
import { formatDateIn } from '@capms/shared';
import { AuditLog, Company, financialYear, PlanPayment, Role, Setting, User } from '../src/models/index.js';
import { razorpayProvider } from '../src/services/billing/providers/razorpay.js';
import { loadSettings, settings } from '../src/services/settings.service.js';
import { seal, unseal } from '../src/utils/secretBox.js';
import { app, bearer, outbox, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const codeOf = async (pending) => (await pending).body.code;
const publicSettings = async () => (await request(app).get('/api/v1/settings/public')).body.data;

const GENERAL = { appName: 'PracticeHub', supportEmail: 'help@hub.test', supportPhone: '', timezone: 'Asia/Kolkata', dateFormat: 'dd/MM/yyyy', currency: 'INR' };
const COMPANY = { legalName: 'Hub Pvt Ltd', address: '1 MG Road, Bengaluru', state: 'Karnataka', gstin: '29AAFCI5678B1Z2', pan: '', receiptPrefix: 'HUB' };
const EMAIL = { host: '127.0.0.1', port: 2525, secure: false, user: 'mailer', pass: 'smtp-S3cret', fromName: 'Hub', fromEmail: 'no-reply@hub.test' };
const RAZORPAY = { provider: 'razorpay', keyId: 'rzp_test_abc123', keySecret: 'rzp-S3cret', webhookSecret: 'hook-S3cret', gstRate: 18, graceDays: 3 };
const MOCK = { provider: 'mock', keyId: '', gstRate: 18, graceDays: 3 };
const MAINTENANCE = { enabled: true, message: 'Back at 6 pm' };

const unscoped = (fn) => requestContext.runUnscoped(fn);
let admin;
const put = (section, body, token = admin.token) => api('put', `/admin/settings/${section}`, token).send(body);

async function staffWith(permissions) {
  const role = await Role.create({ name: 'Settings', scope: 'platform', permissions });
  await User.create({ name: 'Staff', email: 'staff@capms.local', password: 'Str0ng@Pass', role: 'admin', roleId: role._id, emailVerified: true });
  return (await signIn('staff@capms.local', 'Str0ng@Pass')).token;
}

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  admin = await signIn('admin@capms.local', 'Admin@12345');
});

describe('helpers', () => {
  it('formats dates in the chosen timezone and format', () => {
    const late = '2026-03-31T19:00:00Z'; // already 1 April in India
    expect(formatDateIn(late, { timezone: 'Asia/Kolkata' })).toBe('01 Apr 2026');
    expect(formatDateIn(late, { timezone: 'UTC', dateFormat: 'dd/MM/yyyy' })).toBe('31/03/2026');
    expect(formatDateIn(late, { dateFormat: 'yyyy-MM-dd', time: true })).toBe('2026-04-01, 12:30 am');
    expect(formatDateIn(null)).toBe('-');
  });

  it('uses the date in India for the financial year, whatever the server timezone', () => {
    expect(financialYear(new Date('2026-03-31T19:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2026-03-31T18:00:00Z'))).toBe('2025-26');
  });

  it('encrypts secrets and rejects tampering or reuse in another field', () => {
    const sealed = seal('hello', 'email.pass');
    expect(sealed).not.toContain('hello');
    expect(seal('hello', 'email.pass')).not.toBe(sealed);
    expect(unseal(sealed, 'email.pass')).toBe('hello');
    expect(() => unseal(sealed, 'payments.keySecret')).toThrow();
    expect(() => unseal(`${sealed.slice(0, -2)}AA`, 'email.pass')).toThrow();
  });
});

describe('reading and saving', () => {
  it('starts from the .env defaults and applies a change everywhere at once', async () => {
    expect((await publicSettings()).appName).toBe('CAPMS');
    const res = await put('general', GENERAL);
    expect(res.status).toBe(200);
    expect(res.body.data.sections.general).toMatchObject({ values: GENERAL, updatedBy: 'Platform Admin' });
    expect(await publicSettings()).toMatchObject({ appName: 'PracticeHub', supportEmail: 'help@hub.test', dateFormat: 'dd/MM/yyyy' });

    const role = await Role.findOne({ scope: 'platform' });
    await api('post', '/admin/staff', admin.token).send({ name: 'Asha', email: 'asha@capms.local', roleId: String(role._id) });
    expect(outbox.at(-1).subject).toBe("You're invited to PracticeHub");
  });

  it('never exposes anything but public fields without signing in', async () => {
    await put('payments', RAZORPAY);
    const keys = Object.keys(await publicSettings()).sort();
    expect(keys).toEqual(['appName', 'branding', 'currency', 'dateFormat', 'maintenance', 'supportEmail', 'supportPhone', 'timezone']);
    expect((await request(app).get('/api/v1/admin/settings')).status).toBe(401);
  });

  it('validates input', async () => {
    expect((await put('company', { ...COMPANY, gstin: 'nope' })).status).toBe(400);
    expect((await put('company', { ...COMPANY, state: 'Narnia' })).status).toBe(400);
    expect((await put('general', { ...GENERAL, timezone: 'Mars/Base' })).status).toBe(400);
    expect((await put('nope', {})).status).toBe(404);
  });

  it('audits old and new values but never secrets', async () => {
    await put('general', GENERAL);
    await put('email', EMAIL);
    const logs = await AuditLog.find({ action: 'settings.updated' }).sort({ createdAt: 1 }).lean();
    expect(logs[0].meta.changes.appName).toEqual({ from: 'CAPMS', to: 'PracticeHub' });
    expect(logs[1].meta.secretsChanged).toEqual(['pass']);
    expect(JSON.stringify(logs)).not.toContain('S3cret');
  });

  it('does not let a firm’s own settings leak into the platform', async () => {
    const firm = await Company.findOne({ name: /Sharma/ });
    await requestContext.runUnscoped(() => Setting.create({ companyId: firm._id, section: 'general', values: { appName: 'Evil' } }));
    await loadSettings();
    expect(settings().general.appName).toBe('CAPMS');
  });
});

describe('who can change what', () => {
  it('staff with permission edit general settings, but not email or payments', async () => {
    const token = await staffWith(['system_settings.view', 'system_settings.edit']);
    expect((await put('general', GENERAL, token)).status).toBe(200);
    expect(await codeOf(put('email', EMAIL, token))).toBe('SUPER_ADMIN_ONLY');
    expect(await codeOf(put('payments', RAZORPAY, token))).toBe('SUPER_ADMIN_ONLY');
    expect(await codeOf(api('post', '/admin/settings/email/test', token).send({ to: 'x@y.test' }))).toBe('SUPER_ADMIN_ONLY');
  });

  it('view-only staff and firm owners cannot edit', async () => {
    expect((await put('general', GENERAL, await staffWith(['system_settings.view']))).status).toBe(403);
    const owner = await signIn('owner@sharma-ca.test');
    expect((await api('get', '/admin/settings', owner.token)).status).toBe(403);
  });
});

describe('secrets', () => {
  it('are encrypted in the database and never returned', async () => {
    const res = await put('email', EMAIL);
    expect(res.text).not.toContain('S3cret');
    expect(res.body.data.sections.email.values).toMatchObject({ host: '127.0.0.1', passSet: true });
    const doc = await Setting.findOne({ section: 'email' }).lean();
    expect(doc.values.pass).toMatch(/^v1\./);
    expect(settings().email.pass).toBe('smtp-S3cret');
  });

  it('are kept when left blank and removed with null', async () => {
    await put('email', EMAIL);
    await put('email', { ...EMAIL, pass: '', fromName: 'New name' });
    expect(settings().email).toMatchObject({ pass: 'smtp-S3cret', fromName: 'New name' });
    await put('email', { ...EMAIL, pass: null });
    expect(settings().email.pass).toBe('');
  });

  it('must be re-entered when they would be sent to another server or paired with another key', async () => {
    await put('email', EMAIL);
    const moved = await put('email', { ...EMAIL, host: 'evil.test', pass: '' });
    expect(moved.body.details).toEqual([expect.objectContaining({ path: 'pass' })]);
    await put('payments', RAZORPAY);
    const swapped = await put('payments', { ...RAZORPAY, keyId: 'rzp_live_other', keySecret: '' });
    expect(swapped.body.details[0].path).toBe('keySecret');
  });

  it('unreadable ones count as not set instead of breaking the app', async () => {
    await put('email', EMAIL);
    await Setting.updateOne({ section: 'email' }, { $set: { 'values.pass': 'v1.AAAA.AAAA.AAAA' } });
    const res = await api('get', '/admin/settings', admin.token);
    expect(res.body.data.sections.email.values.passSet).toBe(false);
  });
});

describe('email', () => {
  /** Just enough SMTP to capture the login and one message. */
  function fakeSmtp() {
    const seen = { auth: null, data: '' };
    const server = net.createServer((sock) => {
      let inData = false;
      sock.write('220 fake\r\n');
      sock.on('error', () => {});
      sock.on('data', (buf) => {
        const text = buf.toString();
        if (inData) {
          seen.data += text;
          if (seen.data.endsWith('\r\n.\r\n')) {
            inData = false;
            sock.write('250 ok\r\n');
          }
          return;
        }
        if (/^EHLO/i.test(text)) sock.write('250-fake\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH PLAIN/i.test(text)) {
          seen.auth = Buffer.from(text.split(' ')[2], 'base64').toString().split('\0').slice(1);
          sock.write('235 ok\r\n');
        } else if (/^DATA/i.test(text)) {
          inData = true;
          sock.write('354 go\r\n');
        } else if (/^QUIT/i.test(text)) sock.end('221 bye\r\n');
        else sock.write('250 ok\r\n');
      });
    });
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve({ server, seen, port: server.address().port }));
    });
  }

  it('sends the test email through the saved server, login and sender', async () => {
    const { server, seen, port } = await fakeSmtp();
    try {
      await put('email', { ...EMAIL, port });
      const res = await api('post', '/admin/settings/email/test', admin.token).send({ to: 'me@hub.test' });
      expect(res.status).toBe(200);
      expect(seen.auth).toEqual(['mailer', 'smtp-S3cret']);
      expect(seen.data).toMatch(/From: Hub <no-reply@hub\.test>/);
    } finally {
      server.close();
    }
  });

  it('reports why a test email failed', async () => {
    const post = () => api('post', '/admin/settings/email/test', admin.token).send({ to: 'me@hub.test' });
    expect(await codeOf(post())).toBe('EMAIL_NOT_CONFIGURED');
    await put('email', { ...EMAIL, port: 1 });
    const res = await post();
    expect(res.body.code).toBe('EMAIL_FAILED');
    expect(res.body.message).toMatch(/ECONNREFUSED/);
  });
});

describe('payments', () => {
  it('needs complete Razorpay keys, then offers them at checkout', async () => {
    expect((await put('payments', { ...RAZORPAY, keySecret: '' })).body.details[0].path).toBe('keySecret');
    expect((await put('payments', RAZORPAY)).status).toBe(200);
    const owner = await signIn('owner@iyerpatel.test');
    const state = await api('get', '/billing', owner.token);
    expect(state.body.data.gateway).toEqual({ provider: 'razorpay', keyId: 'rzp_test_abc123' });
    expect(state.text).not.toContain('S3cret');
  });

  it('checks Razorpay webhooks with the saved secret', async () => {
    await put('payments', RAZORPAY);
    const body = JSON.stringify({ event: 'payment.failed' });
    const post = (secret) =>
      request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', crypto.createHmac('sha256', secret).update(body).digest('hex'))
        .send(body);
    expect((await post('hook-S3cret')).status).toBe(200);
    expect((await post('wrong')).status).toBe(400);
  });

  it('accepts no signature at all while no key secret is set', () => {
    const forged = crypto.createHmac('sha256', '').update('order_1|pay_1').digest('hex');
    expect(razorpayProvider.verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: forged })).toBe(false);
  });

  it('applies GST rate, seller state and grace days', async () => {
    await put('payments', { ...MOCK, gstRate: 12, graceDays: 10 });
    await put('company', COMPANY); // Karnataka: now the same state as Iyer Patel
    const owner = await signIn('owner@iyerpatel.test');
    const { body } = await api('get', '/billing', owner.token);
    expect(body.data).toMatchObject({ taxRate: 12, graceDays: 10 });
    const planId = (await request(app).get('/api/v1/plans')).body.data.find((p) => p.name === 'Enterprise').id;
    const quote = await api('post', '/billing/quote', owner.token).send({ planId, billingCycle: 'yearly' });
    expect(quote.body.data.tax).toMatchObject({ rate: 12, igst: 0 });
    expect(quote.body.data.tax.cgst).toBeGreaterThan(0);

    // A firm 5 days past expiry is inside the longer grace period.
    await Company.updateOne({ name: /Sharma/ }, { planExpiresAt: new Date(Date.now() - 5 * 86_400_000) });
    expect((await signIn('priya@sharma-ca.test')).res.status).toBe(200);
  });
});

describe('receipts', () => {
  it('keep the seller details they were issued with', async () => {
    const old = await unscoped(() => PlanPayment.findOne({ status: 'paid' }));
    expect(old.billFrom?.legalName).toBeUndefined(); // issued before sellers were stored
    await put('company', COMPANY);
    expect((await unscoped(() => PlanPayment.findById(old._id))).billFrom.legalName).toBe('CAPMS Technologies Pvt Ltd');

    const owner = await signIn('owner@expired.test');
    const planId = (await request(app).get('/api/v1/plans')).body.data.find((p) => p.name === 'Starter').id;
    const order = await api('post', '/billing/checkout', owner.token).send({ planId, billingCycle: 'monthly' });
    const sim = await api('post', '/billing/mock/pay', owner.token).send({ paymentId: order.body.data.paymentId });
    expect((await api('post', '/billing/verify', owner.token).send(sim.body.data)).status).toBe(200);
    const fresh = await unscoped(() => PlanPayment.findById(order.body.data.paymentId));
    expect(fresh.receiptNo).toMatch(/^HUB\//);
    expect(fresh.billFrom).toMatchObject({ legalName: 'Hub Pvt Ltd', gstin: '29AAFCI5678B1Z2' });

    await put('company', { ...COMPANY, legalName: 'Renamed Ltd' });
    expect((await unscoped(() => PlanPayment.findById(fresh._id))).billFrom.legalName).toBe('Hub Pvt Ltd');
    expect((await api('get', `/admin/payments/${fresh._id}/receipt`, admin.token)).headers['content-type']).toBe('application/pdf');
  });
});

describe('maintenance mode', () => {
  it('keeps firms out with the message, lets admins in, and preserves sessions', async () => {
    const owner = await signIn('owner@sharma-ca.test');
    await put('maintenance', MAINTENANCE);
    expect((await publicSettings()).maintenance).toEqual(MAINTENANCE);

    const blocked = await api('get', '/users', owner.token);
    expect(blocked.status).toBe(503);
    expect(blocked.body).toMatchObject({ code: 'MAINTENANCE', message: 'Back at 6 pm' });
    expect((await signIn('priya@sharma-ca.test')).res.status).toBe(503);
    expect((await owner.agent.post('/api/v1/auth/refresh')).status).toBe(503);
    expect((await signIn('admin@capms.local', 'Admin@12345')).res.status).toBe(200);

    await put('maintenance', { ...MAINTENANCE, enabled: false });
    expect((await owner.agent.post('/api/v1/auth/refresh')).status).toBe(200); // still signed in
  });

  it('blocks new registrations', async () => {
    await put('maintenance', MAINTENANCE);
    const body = { companyName: 'New Firm', name: 'New Owner', email: 'new@firm.test', password: 'Str0ng@Pass' };
    expect((await request(app).post('/api/v1/auth/register').send(body)).status).toBe(503);
  });
});
