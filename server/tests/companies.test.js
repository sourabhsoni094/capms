import request from 'supertest';
import { AuditLog, Company, Plan, User } from '../src/models/index.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

let admin;
let sharma;
let iyer;

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  admin = await signIn('admin@capms.local', 'Admin@12345');
  sharma = await Company.findOne({ email: 'owner@sharma-ca.test' });
  iyer = await Company.findOne({ email: 'owner@iyerpatel.test' });
});

const api = (method, path, token = admin.token) => request(app)[method](`/api/v1${path}`).set(bearer(token));

describe('company list & detail', () => {
  it('lists companies with plan, subscription and user counts', async () => {
    const res = await api('get', '/admin/companies?sort=name');
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(3);
    const s = res.body.data.find((c) => c.name === 'Sharma & Associates');
    expect(s.plan.name).toBe('Enterprise');
    expect(s.users).toEqual({ total: 4, active: 4 });
    expect(s.accessLevel).toBe('full');
  });

  it('filters by search, status, subscription and plan', async () => {
    expect((await api('get', '/admin/companies?search=iyer')).body.data.map((c) => c.name)).toEqual(['Iyer Patel & Co']);
    expect((await api('get', '/admin/companies?search=27AAACS')).body.data.map((c) => c.name)).toEqual(['Sharma & Associates']);
    expect((await api('get', '/admin/companies?subscription=expired')).body.data.map((c) => c.name)).toEqual(['Expired Demo LLP']);
    const pro = await Plan.findOne({ name: 'Professional' });
    expect((await api('get', `/admin/companies?planId=${pro._id}`)).body.data.map((c) => c.name)).toEqual(['Iyer Patel & Co']);

    await Company.updateOne({ _id: iyer._id }, { planExpiresAt: new Date(Date.now() + 5 * 86_400_000) });
    expect((await api('get', '/admin/companies?subscription=expiring')).body.data.map((c) => c.name)).toEqual(['Iyer Patel & Co']);
  });

  it('shows detail with owner, plan, modules and usage', async () => {
    const res = await api('get', `/admin/companies/${iyer._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.owner.email).toBe('owner@iyerpatel.test');
    expect(res.body.data.plan.name).toBe('Professional');
    expect(res.body.data.usage.employees).toEqual({ used: 3, active: 3, limit: 25 });
    expect(res.body.data.modules).toContain('billing');
  });

  it('lists a company’s users and login history', async () => {
    await signIn('vikram@iyerpatel.test');
    const users = await api('get', `/admin/companies/${iyer._id}/users`);
    expect(users.body.data[0].isOwner).toBe(true);
    expect(users.body.data.every((u) => u.companyId === String(iyer._id))).toBe(true);
    const hist = await api('get', `/admin/companies/${iyer._id}/login-history`);
    expect(hist.body.data[0].userName).toBe('Vikram Rao');
  });

  it('exports CSV with formula injection neutralised', async () => {
    await Company.updateOne({ _id: iyer._id }, { name: '=HYPERLINK("x")' });
    const res = await api('get', '/admin/companies/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text).toContain('"Name","Email"');
    expect(res.text).toContain(`"'=HYPERLINK(""x"")"`);
  });

  it('is admin-only', async () => {
    const owner = await signIn('owner@sharma-ca.test');
    expect((await api('get', '/admin/companies', owner.token)).status).toBe(403);
  });

  it('platform staff need the matching permission', async () => {
    const { Role } = await import('../src/models/index.js');
    const role = await requestContext.runUnscoped(() =>
      Role.create({ name: 'Support', scope: 'platform', permissions: ['companies.view'] }),
    );
    await requestContext.runUnscoped(() =>
      User.create({ name: 'Support', email: 'support@capms.local', password: 'Support@123', role: 'admin', roleId: role._id, emailVerified: true }),
    );
    const staff = await signIn('support@capms.local', 'Support@123');
    expect((await api('get', '/admin/companies', staff.token)).status).toBe(200);
    expect((await api('patch', `/admin/companies/${iyer._id}/status`, staff.token).send({ status: 'suspended' })).status).toBe(403);
    expect((await api('post', `/admin/companies/${iyer._id}/impersonate`, staff.token)).status).toBe(403);
  });
});

describe('suspend / activate', () => {
  it('suspending signs out every user and blocks login; activating restores it', async () => {
    const emp = await signIn('vikram@iyerpatel.test');
    const res = await api('patch', `/admin/companies/${iyer._id}/status`).send({ status: 'suspended', reason: 'Unpaid' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('suspended');

    expect((await emp.agent.post('/api/v1/auth/refresh')).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(bearer(emp.token))).body.code).toBe('COMPANY_SUSPENDED');
    expect((await signIn('vikram@iyerpatel.test')).res.body.code).toBe('COMPANY_SUSPENDED');
    expect((await AuditLog.findOne({ action: 'company.suspended' })).meta.reason).toBe('Unpaid');

    await api('patch', `/admin/companies/${iyer._id}/status`).send({ status: 'active' });
    expect((await signIn('vikram@iyerpatel.test')).res.status).toBe(200);
  });
});

describe('plan assignment & overrides', () => {
  it('assigns a plan and recomputes modules and limits', async () => {
    const starter = await Plan.findOne({ name: 'Starter' });
    const expires = new Date(Date.now() + 30 * 86_400_000);
    const res = await api('put', `/admin/companies/${iyer._id}/plan`).send({
      planId: String(starter._id), billingCycle: 'monthly', subscriptionStatus: 'active', planExpiresAt: expires,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.plan.name).toBe('Starter');
    expect(res.body.data.modules).not.toContain('billing');
    expect(res.body.data.limits.maxEmployees).toBe(5);
  });

  it('reactivates an expired company by extending its expiry', async () => {
    const expired = await Company.findOne({ email: 'owner@expired.test' });
    expect((await signIn('owner@expired.test')).data.company.accessLevel).toBe('billing_only');
    await api('put', `/admin/companies/${expired._id}/plan`).send({
      planId: String(expired.planId), billingCycle: 'monthly', subscriptionStatus: 'active', planExpiresAt: new Date(Date.now() + 86_400_000),
    });
    expect((await signIn('owner@expired.test')).data.company.accessLevel).toBe('full');
  });

  it('validates plan assignment', async () => {
    const noExpiry = await api('put', `/admin/companies/${iyer._id}/plan`).send({ planId: String(iyer.planId), subscriptionStatus: 'active', planExpiresAt: null });
    expect(noExpiry.status).toBe(400);
    const badPlan = await api('put', `/admin/companies/${iyer._id}/plan`).send({ planId: '0123456789abcdef01234567', subscriptionStatus: 'active', planExpiresAt: new Date() });
    expect(badPlan.status).toBe(400);
  });

  it('overrides add modules and limits on top of the plan', async () => {
    const res = await api('put', `/admin/companies/${iyer._id}/overrides`).send({
      extraModules: ['drive', 'letters'], extraEmployees: 10, extraClients: 0, extraStorageGb: 20, note: 'Pilot',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.modules).toEqual(expect.arrayContaining(['drive', 'letters', 'billing']));
    expect(res.body.data.limits).toEqual({ maxEmployees: 35, maxClients: 750, storageGb: 70 });
    const owner = await signIn('owner@iyerpatel.test');
    expect(owner.data.modules).toContain('drive');
  });
});

describe('view as company (impersonation)', () => {
  it('returns an owner session marked with the admin, and audits actions with the admin id', async () => {
    const res = await api('post', `/admin/companies/${sharma._id}/impersonate`);
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe('owner@sharma-ca.test');
    expect(res.body.data.impersonator.email).toBe('admin@capms.local');
    expect(res.headers['set-cookie']).toBeUndefined(); // admin's session cookie untouched

    const token = res.body.data.accessToken;
    const users = await api('get', '/users', token);
    expect(users.status).toBe(200);
    expect(users.body.data.every((u) => u.companyId === String(sharma._id))).toBe(true);

    await api('post', '/users/invite', token).send({ name: 'Imp Invite', email: 'imp@sharma-ca.test' });
    const log = await AuditLog.findOne({ action: 'user.invited' });
    expect(String(log.impersonatedBy)).toBe(String(admin.data.user.id));

    const started = await AuditLog.findOne({ action: 'company.impersonation_started' });
    expect(String(started.companyId)).toBe(String(sharma._id));

    expect((await api('post', '/auth/impersonation/end', token)).status).toBe(200);
    expect(await AuditLog.exists({ action: 'company.impersonation_ended' })).toBeTruthy();

    // Admin's own session still refreshes as admin.
    const back = await admin.agent.post('/api/v1/auth/refresh');
    expect(back.body.data.user.role).toBe('admin');
  });

  it('cannot change the owner’s password, 2FA or sign them out everywhere', async () => {
    const { body } = await api('post', `/admin/companies/${sharma._id}/impersonate`);
    const t = body.data.accessToken;
    expect((await api('post', '/auth/change-password', t).send({ currentPassword: 'x', newPassword: 'Newpass@123' })).body.code).toBe('IMPERSONATION_FORBIDDEN');
    expect((await api('post', '/auth/2fa', t).send({ enabled: true, password: 'x' })).status).toBe(403);
    expect((await api('post', '/auth/logout-all', t)).status).toBe(403);
  });

  it('stops working if the admin is deactivated', async () => {
    const { body } = await api('post', `/admin/companies/${sharma._id}/impersonate`);
    await requestContext.runUnscoped(() => User.updateOne({ email: 'admin@capms.local' }, { status: 'inactive' }));
    expect((await api('get', '/auth/me', body.data.accessToken)).status).toBe(401);
  });

  it('refuses suspended companies', async () => {
    await Company.updateOne({ _id: sharma._id }, { status: 'suspended' });
    expect((await api('post', `/admin/companies/${sharma._id}/impersonate`)).body.code).toBe('COMPANY_SUSPENDED');
  });
});
