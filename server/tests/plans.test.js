import request from 'supertest';
import { AuditLog, Company, Plan } from '../src/models/index.js';
import { app, bearer, resetData, setupDb, signIn, teardownDb } from './helpers.js';

let admin;
const basePlan = {
  name: 'Solo',
  description: 'For sole practitioners',
  priceMonthly: 499,
  priceYearly: 4990,
  currency: 'INR',
  trialDays: 7,
  maxEmployees: 2,
  maxClients: 50,
  storageGb: 2,
  modules: ['clients', 'tasks'],
  features: ['2 staff'],
  status: 'active',
  displayOrder: 0,
};

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  admin = await signIn('admin@capms.local', 'Admin@12345');
});

const api = (method, path) => request(app)[method](`/api/v1${path}`).set(bearer(admin.token));

describe('admin plans', () => {
  it('lists seeded plans with subscriber counts, ordered by displayOrder', async () => {
    const res = await api('get', '/admin/plans');
    expect(res.status).toBe(200);
    expect(res.body.data.map((p) => p.name)).toEqual(['Starter', 'Professional', 'Enterprise']);
    const enterprise = res.body.data.find((p) => p.name === 'Enterprise');
    expect(enterprise.subscribers).toEqual({ active: 1, total: 1 });
    // Expired company counts in total but not active
    expect(res.body.data.find((p) => p.name === 'Starter').subscribers).toEqual({ active: 0, total: 1 });
  });

  it('creates, reads and validates a plan', async () => {
    const created = await api('post', '/admin/plans').send(basePlan);
    expect(created.status).toBe(201);
    expect(created.body.data.name).toBe('Solo');

    const got = await api('get', `/admin/plans/${created.body.data.id}`);
    expect(got.body.data.modules).toEqual(['clients', 'tasks']);

    const dup = await api('post', '/admin/plans').send({ ...basePlan, name: 'solo' });
    expect(dup.status).toBe(409);

    const bad = await api('post', '/admin/plans').send({ ...basePlan, name: 'X2', modules: [], priceMonthly: -1 });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('VALIDATION_ERROR');

    const unknownModule = await api('post', '/admin/plans').send({ ...basePlan, name: 'X3', modules: ['hacking'] });
    expect(unknownModule.status).toBe(400);
  });

  it('editing plan modules updates every subscribed company immediately', async () => {
    const pro = await Plan.findOne({ name: 'Professional' });
    const owner = await signIn('owner@iyerpatel.test');
    expect(owner.data.modules).not.toContain('drive');

    const body = { ...pro.toObject(), modules: [...pro.modules, 'drive'], maxEmployees: 30 };
    for (const k of ['_id', '__v', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'isDeleted', 'deletedAt', 'deletedBy']) delete body[k];
    const res = await api('put', `/admin/plans/${pro._id}`).send(body);
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/1 subscribed company updated/);

    const company = await Company.findOne({ email: 'owner@iyerpatel.test' });
    expect(company.modules).toContain('drive');
    expect(company.limits.maxEmployees).toBe(30);

    // The owner's existing token now sees the new module on /me.
    const me = await request(app).get('/api/v1/auth/me').set(bearer(owner.token));
    expect(me.body.data.modules).toContain('drive');

    const log = await AuditLog.findOne({ action: 'plan.updated' });
    expect(log.meta.modulesAdded).toEqual(['drive']);
  });

  it('keeps company overrides when the plan changes', async () => {
    const pro = await Plan.findOne({ name: 'Professional' });
    await Company.updateOne({ email: 'owner@iyerpatel.test' }, { 'overrides.extraModules': ['letters'], 'overrides.extraEmployees': 5 });
    const body = { ...basePlan, name: 'Professional', modules: ['clients'] };
    await api('put', `/admin/plans/${pro._id}`).send(body);
    const company = await Company.findOne({ email: 'owner@iyerpatel.test' });
    expect(company.modules.sort()).toEqual(['clients', 'letters']);
    expect(company.limits.maxEmployees).toBe(basePlan.maxEmployees + 5);
  });

  it('refuses to delete a plan with active subscribers, allows deactivate', async () => {
    const enterprise = await Plan.findOne({ name: 'Enterprise' });
    const del = await api('delete', `/admin/plans/${enterprise._id}`);
    expect(del.status).toBe(409);
    expect(del.body.code).toBe('PLAN_HAS_SUBSCRIBERS');

    const off = await api('patch', `/admin/plans/${enterprise._id}/status`).send({ status: 'inactive' });
    expect(off.status).toBe(200);
    expect(off.body.data.status).toBe('inactive');

    // Inactive plans disappear from the public list.
    const pub = await request(app).get('/api/v1/plans');
    expect(pub.body.data.map((p) => p.name)).not.toContain('Enterprise');
  });

  it('deletes (soft) a plan without subscribers', async () => {
    const created = await api('post', '/admin/plans').send(basePlan);
    const del = await api('delete', `/admin/plans/${created.body.data.id}`);
    expect(del.status).toBe(200);
    expect((await api('get', `/admin/plans/${created.body.data.id}`)).status).toBe(404);
    expect(await Plan.findById(created.body.data.id).setOptions({ withDeleted: true })).not.toBeNull();
  });

  it('is admin-only', async () => {
    const owner = await signIn('owner@sharma-ca.test');
    expect((await request(app).get('/api/v1/admin/plans').set(bearer(owner.token))).status).toBe(403);
    expect((await request(app).post('/api/v1/admin/plans').set(bearer(owner.token)).send(basePlan)).status).toBe(403);
  });

  it('public plan list is reachable without login and hides internal fields', async () => {
    const res = await request(app).get('/api/v1/plans');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    expect(res.body.data[0].createdBy).toBeUndefined();
  });
});

describe('admin coupons', () => {
  const coupon = { code: 'diwali25', type: 'percent', value: 25, billingCycles: ['yearly'] };

  it('creates (uppercased), lists, updates and deletes a coupon', async () => {
    const c = await api('post', '/admin/coupons').send(coupon);
    expect(c.status).toBe(201);
    expect(c.body.data.code).toBe('DIWALI25');

    const list = await api('get', '/admin/coupons?search=diw');
    expect(list.body.data.map((x) => x.code)).toEqual(['DIWALI25']);

    const upd = await api('put', `/admin/coupons/${c.body.data.id}`).send({ ...coupon, value: 30 });
    expect(upd.body.data.value).toBe(30);

    expect((await api('delete', `/admin/coupons/${c.body.data.id}`)).status).toBe(200);
    expect((await api('get', '/admin/coupons?search=diw')).body.data).toHaveLength(0);
  });

  it('validates coupon rules', async () => {
    expect((await api('post', '/admin/coupons').send({ ...coupon, value: 150 })).status).toBe(400);
    expect((await api('post', '/admin/coupons').send({ ...coupon, code: 'a' })).status).toBe(400);
    expect(
      (await api('post', '/admin/coupons').send({ ...coupon, validFrom: '2027-02-01', validTo: '2027-01-01' })).status,
    ).toBe(400);
    expect((await api('post', '/admin/coupons').send({ ...coupon, code: 'WELCOME20' })).status).toBe(409);
  });
});
