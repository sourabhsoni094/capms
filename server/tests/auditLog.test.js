import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { AUDIT_ACTIONS, AUDIT_GROUPS, auditLabel } from '@capms/shared';
import { AuditLog, Company, Coupon, Plan, Role, User } from '../src/models/index.js';
import { dayRange } from '../src/utils/dateRange.js';
import { app, bearer, DEMO_PASSWORD, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const api = (method, url, token) => request(app)[method](`/api/v1/admin${url}`).set(bearer(token));
const login = (email, password) => request(app).post('/api/v1/auth/login').send({ email, password });
let admin;
let sharma;
const logs = async (query = {}, token = admin.token) => (await api('get', '/audit-logs', token).query(query)).body;
const latest = async (query) => (await logs(query)).data[0];

async function staffWith(permissions) {
  const role = await Role.create({ name: 'Auditor', scope: 'platform', permissions });
  await User.create({ name: 'Tara', email: 'tara@capms.local', password: DEMO_PASSWORD, role: 'admin', roleId: role._id, emailVerified: true });
  return (await signIn('tara@capms.local')).token;
}

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  admin = await signIn('admin@capms.local', 'Admin@12345');
  sharma = await Company.findOne({ name: 'Sharma & Associates' });
});

it('has a label for every action the code can record', () => {
  const files = fs.readdirSync('src', { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join('src', f), 'utf8'));
  const used = files.flatMap((code) => [...code.matchAll(/\baudit\(\s*\w+,([^{]*)/g)].flatMap(([, args]) => args.match(/'[a-z_]+\.\w+'/g) || []));
  expect(used.length).toBeGreaterThan(40);
  expect([...new Set(used.map((a) => a.slice(1, -1)))].filter((a) => !AUDIT_ACTIONS[a])).toEqual([]);
  expect(auditLabel('some_new.fancyThing')).toBe('Some new fancy thing');
});

it('turns dates into whole days in the platform time zone', () => {
  const iso = (r) => Object.values(r).map((d) => d.toISOString());
  expect(iso(dayRange('2026-12-18', '2026-12-18', 'Asia/Kolkata'))).toEqual(['2026-12-17T18:30:00.000Z', '2026-12-18T18:30:00.000Z']);
  expect(iso(dayRange('2026-03-08', '2026-03-08', 'America/New_York'))).toEqual(['2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z']); // a 23-hour day
  expect(iso(dayRange('', '2026-01-31', 'UTC'))).toEqual(['2026-02-01T00:00:00.000Z']);
  expect(dayRange('2026-99-99', 'nope', 'UTC')).toBeNull();
});

describe('what gets recorded', () => {
  it('sign-ins and failures, with unknown emails but never passwords', async () => {
    expect(await latest({ action: 'auth.login' })).toMatchObject({ label: 'Signed in', actor: { name: 'Platform Admin' }, company: null, details: {} });
    await login('owner@sharma-ca.test', 'Wrong@Pass1');
    expect(await latest({ action: 'auth.login_failed' })).toMatchObject({ alert: true, actor: { name: 'Rakesh Sharma' }, company: { name: sharma.name }, details: { reason: 'bad_password' } });
    await login('ghost@nowhere.test', 'Wrong@Pass1');
    expect(await latest({ action: 'auth.login_failed' })).toMatchObject({ actor: { id: null, name: 'ghost@nowhere.test' }, details: { reason: 'unknown_email' } });
    expect(JSON.stringify(await AuditLog.find().lean())).not.toContain('Wrong@Pass1');
  });

  it('wrong two-step codes', async () => {
    await User.updateOne({ email: 'admin@capms.local' }, { twoFactorEnabled: true });
    const { challengeToken } = (await login('admin@capms.local', 'Admin@12345')).body.data;
    await request(app).post('/api/v1/auth/2fa/verify').send({ challengeToken, code: '000000' });
    const entry = await latest({ action: 'auth.login_failed' });
    expect(entry).toMatchObject({ actor: { name: 'Platform Admin' }, details: { reason: 'bad_code' } });
  });

  it('old and new values for plans and coupons', async () => {
    const plan = (await api('get', '/plans', admin.token)).body.data.find((p) => p.name === 'Starter');
    await api('put', `/plans/${plan.id}`, admin.token).send({ ...plan, priceMonthly: 1099 });
    expect(await latest({ action: 'plan.updated' })).toMatchObject({ target: 'Starter', changes: [{ field: 'priceMonthly', from: 999, to: 1099 }] });

    const coupon = await Coupon.findOne({ code: 'WELCOME20' });
    const res = await api('put', `/coupons/${coupon._id}`, admin.token).send({ code: 'WELCOME20', description: coupon.description, type: 'percent', value: 25, maxRedemptions: 100, planIds: [plan.id], billingCycles: ['monthly', 'yearly'], status: 'active' });
    expect(res.status).toBe(200);
    expect((await latest({ action: 'coupon.updated' })).changes).toEqual([{ field: 'value', from: 20, to: 25 }, { field: 'plans', from: [], to: ['Starter'] }]);
  });

  it('plan names when a firm is moved to another plan', async () => {
    const starter = await Plan.findOne({ name: 'Starter' });
    const res = await api('put', `/companies/${sharma._id}/plan`, admin.token).send({ planId: String(starter._id), billingCycle: 'yearly', subscriptionStatus: 'active', planExpiresAt: sharma.planExpiresAt });
    expect(res.status).toBe(200);
    expect(await latest({ action: 'company.plan_assigned' })).toMatchObject({ company: { name: sharma.name }, target: null, changes: [{ field: 'plan', from: 'Enterprise', to: 'Starter' }] });
  });

  it('the admin behind a view-as session', async () => {
    const { accessToken } = (await api('post', `/companies/${sharma._id}/impersonate`, admin.token)).body.data;
    await request(app).post('/api/v1/auth/impersonation/end').set(bearer(accessToken));
    const started = await latest({ action: 'company.impersonation_started' });
    expect(started.details).toEqual({ asEmail: 'owner@sharma-ca.test' }); // no raw ids
    const { _id } = await User.findOne({ email: 'owner@sharma-ca.test' });
    await AuditLog.create({ action: 'user.invited', actorId: _id, actorRole: 'company', impersonatedBy: (await User.findOne({ email: 'admin@capms.local' }))._id, companyId: sharma._id });
    expect(await latest({ action: 'user.invited' })).toMatchObject({ actor: { name: 'Platform Admin' }, viewedAs: { name: 'Rakesh Sharma' } });
    expect((await logs({ action: 'user.invited', person: 'platform admin' })).meta.total).toBe(1);
  });

  it('names of things deleted since, and older before/after entries', async () => {
    const plan = await Plan.create({ name: 'Gone', priceMonthly: 1, priceYearly: 1 });
    await AuditLog.create({ action: 'plan.activated', entity: 'Plan', entityId: plan._id });
    await plan.softDelete();
    expect((await latest({ action: 'plan.activated' })).target).toBe('Gone');
    await AuditLog.create({ action: 'company.overrides_updated', entity: 'Company', companyId: sharma._id, meta: { before: { extraClients: 0, note: '' }, after: { extraClients: 5, note: '' } } });
    expect((await latest({ action: 'company.overrides_updated' })).changes).toEqual([{ field: 'extraClients', from: 0, to: 5 }]);
  });
});

describe('filters', () => {
  beforeEach(async () => {
    await AuditLog.deleteMany({});
    const ids = Object.fromEntries((await User.find()).map((u) => [u.email, u._id]));
    const iyer = await Company.findOne({ name: /Iyer/ });
    const at = (createdAt, rest) => ({ createdAt: new Date(createdAt), ...rest });
    await AuditLog.create([
      at('2026-12-17T18:00:00Z', { action: 'plan.created', actorId: ids['admin@capms.local'], meta: { name: 'A' } }), // 11:30 pm on the 17th in India
      at('2026-12-17T19:00:00Z', { action: 'plan.deleted', actorId: ids['meera@capms.local'], meta: { name: 'B' } }), // 12:30 am on the 18th
      at('2026-12-18T10:00:00Z', { action: 'auth.login', actorId: ids['owner@sharma-ca.test'], companyId: sharma._id }),
      at('2026-12-19T10:00:00Z', { action: 'billing.payment_paid', actorRole: 'system', companyId: iyer._id }),
    ]);
  });
  const actions = async (query) => (await logs(query)).data.map((l) => l.action);

  it('by action, group, person, firm and date, alone or together', async () => {
    expect(await actions({})).toEqual(['billing.payment_paid', 'auth.login', 'plan.deleted', 'plan.created']);
    expect(await actions({ action: 'plan.deleted' })).toEqual(['plan.deleted']);
    expect(await actions({ action: 'plans' })).toEqual(['plan.deleted', 'plan.created']);
    expect(await actions({ person: 'MEERA' })).toEqual(['plan.deleted']);
    expect(await actions({ person: 'owner@sharma' })).toEqual(['auth.login']);
    expect(await actions({ firm: 'iyer' })).toEqual(['billing.payment_paid']);
    expect(await actions({ companyId: String(sharma._id) })).toEqual(['auth.login']);
    expect(await actions({ from: '2026-12-18', to: '2026-12-18' })).toEqual(['auth.login', 'plan.deleted']);
    expect(await actions({ action: 'plans', person: 'platform', to: '2026-12-17' })).toEqual(['plan.created']);
    expect(await actions({ person: 'nobody' })).toEqual([]);
    expect(await actions({ person: '.*' })).toEqual([]); // plain text, not a pattern
  });

  it('pages newest first and names the system', async () => {
    const res = await logs({ limit: 1, page: 1 });
    expect(res.meta).toMatchObject({ total: 4, totalPages: 4 });
    expect(res.data[0].actor.name).toBe('System');
  });

  it('exports what is filtered, safely, and records the export', async () => {
    await AuditLog.create({ action: 'plan.updated', meta: { name: '=HYPERLINK("x")', changes: { priceMonthly: { from: 1, to: 2 } } } });
    const res = await api('get', '/audit-logs/export', admin.token).query({ action: 'plans' });
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.text.split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('"Time (Asia/Kolkata)","Action","Item"');
    expect(res.text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(res.text).toContain('"Price monthly: 1 -> 2"');
    expect(res.text).toContain('"2026-12-18, 12:30 am","Deleted plan","B","Meera Joshi"');
    expect(await latest({ action: 'audit_log.exported' })).toMatchObject({ actor: { name: 'Platform Admin' }, details: { rows: 3, action: 'plans' } });
  });
});

describe('access', () => {
  it('needs its own permissions, and nobody can change the log', async () => {
    const viewer = await staffWith(['audit_log.view']);
    expect((await api('get', '/audit-logs', viewer)).status).toBe(200);
    expect((await api('get', '/audit-logs/export', viewer)).status).toBe(403);
    const { token: meera } = await signIn('meera@capms.local');
    expect((await api('get', '/audit-logs', meera)).status).toBe(403);
    const { token: owner } = await signIn('owner@sharma-ca.test');
    expect((await api('get', '/audit-logs', owner)).status).toBe(403);
    const { id } = await latest({});
    for (const method of ['put', 'patch', 'delete']) expect((await api(method, `/audit-logs/${id}`, admin.token)).status).toBe(404);
  });

  it('keeps group keys apart from action names', () => {
    expect(Object.keys(AUDIT_GROUPS).filter((g) => g.includes('.') || AUDIT_ACTIONS[g])).toEqual([]);
  });
});
