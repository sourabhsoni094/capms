import request from 'supertest';
import { ADMIN_PERMISSION_LIST } from '@capms/shared';
import { AuditLog, Role, User } from '../src/models/index.js';
import { app, bearer, outbox, resetData, setupDb, signIn, teardownDb, tokenFromEmail } from './helpers.js';

const api = (method, path, token) => request(app)[method](`/api/v1/admin${path}`).set(bearer(token));
const codeOf = async (pending) => (await pending).body.code;
const acceptInvite = (token) => request(app).post('/api/v1/auth/accept-invite').send({ token, password: STRONG });
const STRONG = 'Str0ng@Pass';
let admin;
let meera; // seeded Support Executive
let roles;

/** Create a role with these permissions plus an active staff member holding it. */
async function staffWith(permissions, name = 'Manager') {
  const role = await Role.create({ name, scope: 'platform', permissions });
  const email = `${name.toLowerCase()}@capms.local`;
  const user = await User.create({ name, email, password: STRONG, role: 'admin', roleId: role._id, emailVerified: true });
  return { role, user, token: (await signIn(email, STRONG)).token };
}

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  admin = await signIn('admin@capms.local', 'Admin@12345');
  meera = await User.findOne({ email: 'meera@capms.local' });
  roles = Object.fromEntries((await Role.find({ scope: 'platform' })).map((r) => [r.name, r]));
});

describe('platform staff', () => {
  it('lists staff only, marking the super admin', async () => {
    const res = await api('get', '/staff', admin.token);
    expect(res.status).toBe(200);
    expect(res.body.data.map((u) => [u.email, u.isSuperAdmin, u.roleName])).toEqual([
      ['meera@capms.local', false, 'Support Executive'],
      ['admin@capms.local', true, 'Super admin'],
    ]);
  });

  it('invites staff who set a password and get exactly their role’s access', async () => {
    const res = await api('post', '/staff', admin.token).send({ name: 'Asha', email: 'asha@capms.local', roleId: String(roles.Accounts._id) });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'invited', roleName: 'Accounts', companyId: null });

    expect((await acceptInvite(tokenFromEmail('asha@capms.local'))).status).toBe(200);
    const asha = await signIn('asha@capms.local', STRONG);
    expect([...asha.data.permissions].sort()).toEqual([...roles.Accounts.permissions].sort());
    expect((await api('get', '/payments', asha.token)).status).toBe(200);
    expect((await api('get', '/staff', asha.token)).status).toBe(403);
    expect(await AuditLog.exists({ action: 'platform_user.invited' })).toBeTruthy();
  });

  it('requires a platform role and a free email', async () => {
    const post = (body) => api('post', '/staff', admin.token).send(body);
    expect((await post({ name: 'No Role', email: 'x@capms.local' })).status).toBe(400);
    const companyRole = await Role.findOne({ scope: 'company' });
    expect((await post({ name: 'Wrong', email: 'x@capms.local', roleId: String(companyRole._id) })).status).toBe(404);
    expect(await codeOf(post({ name: 'Dup', email: 'priya@sharma-ca.test', roleId: String(roles.Accounts._id) }))).toBe('EMAIL_TAKEN');
  });

  it('edits role and applies it to the open session', async () => {
    const m = await signIn('meera@capms.local');
    expect((await api('get', '/payments/export', m.token)).status).toBe(403);
    const res = await api('put', `/staff/${meera._id}`, admin.token).send({ name: 'Meera J', phone: '', roleId: String(roles.Accounts._id) });
    expect(res.body.data).toMatchObject({ name: 'Meera J', roleName: 'Accounts' });
    expect((await api('get', '/payments/export', m.token)).status).toBe(200);
  });

  it('deactivation ends sessions at once; activation restores sign-in', async () => {
    const m = await signIn('meera@capms.local');
    expect((await api('patch', `/staff/${meera._id}/status`, admin.token).send({ status: 'inactive' })).status).toBe(200);
    expect((await api('get', '/companies', m.token)).status).toBe(403);
    expect((await m.agent.post('/api/v1/auth/refresh')).status).toBe(401);
    expect((await signIn('meera@capms.local')).res.status).toBe(403);
    await api('patch', `/staff/${meera._id}/status`, admin.token).send({ status: 'active' });
    expect((await signIn('meera@capms.local')).res.status).toBe(200);
  });

  it('deactivating a pending invite kills the link; activating sends a new one', async () => {
    const { body } = await api('post', '/staff', admin.token).send({ name: 'Ravi', email: 'ravi@capms.local', roleId: String(roles.Accounts._id) });
    const path = `/staff/${body.data.id}`;
    const oldToken = tokenFromEmail('ravi@capms.local');
    await api('patch', `${path}/status`, admin.token).send({ status: 'inactive' });
    expect((await acceptInvite(oldToken)).status).toBe(400);

    const again = await api('patch', `${path}/status`, admin.token).send({ status: 'active' });
    expect(again.body.data.status).toBe('invited');
    expect(outbox.filter((m) => m.to === 'ravi@capms.local')).toHaveLength(2);
    expect((await acceptInvite(oldToken)).status).toBe(400);
    expect((await acceptInvite(tokenFromEmail('ravi@capms.local'))).status).toBe(200);
    expect(await codeOf(api('post', `${path}/resend-invite`, admin.token))).toBe('NOT_INVITED');
  });
});

describe('super admin protection', () => {
  it('cannot be edited, demoted or deactivated, even by itself', async () => {
    const full = await staffWith([...ADMIN_PERMISSION_LIST], 'Fullaccess');
    const { id } = admin.data.user;
    for (const token of [admin.token, full.token]) {
      const body = { name: 'Hacked', phone: '', roleId: String(roles.Accounts._id) };
      expect(await codeOf(api('put', `/staff/${id}`, token).send(body))).toBe('SUPER_ADMIN_PROTECTED');
      expect(await codeOf(api('patch', `/staff/${id}/status`, token).send({ status: 'inactive' }))).toBe('SUPER_ADMIN_PROTECTED');
    }
    expect((await User.findById(id)).roleId).toBeNull();
  });

  it('does not let these routes touch company users', async () => {
    const priya = await User.findOne({ email: 'priya@sharma-ca.test' });
    expect((await api('patch', `/staff/${priya._id}/status`, admin.token).send({ status: 'inactive' })).status).toBe(404);
  });
});

describe('platform roles', () => {
  it('creates a role, adding the view permission each action needs', async () => {
    const res = await api('post', '/roles', admin.token).send({ name: 'Refunds', permissions: ['payments.refund'] });
    expect(res.status).toBe(201);
    expect(res.body.data.permissions).toEqual(['payments.view', 'payments.refund']);
    const list = await api('get', '/roles', admin.token);
    expect(list.body.data.map((r) => [r.name, r.users])).toEqual([['Accounts', 0], ['Refunds', 0], ['Support Executive', 1]]);
  });

  it('rejects duplicates, empty roles and company-module permissions', async () => {
    const post = (body) => api('post', '/roles', admin.token).send(body);
    expect((await post({ name: 'accounts', permissions: ['plans.view'] })).status).toBe(409);
    expect((await post({ name: 'Empty', permissions: [] })).status).toBe(400);
    expect((await post({ name: 'Odd', permissions: ['payroll.generate'] })).status).toBe(400);
  });

  it('audits what changed when a role is edited', async () => {
    const permissions = ['companies.view', 'payments.view', 'plans.view'];
    expect((await api('put', `/roles/${roles.Accounts._id}`, admin.token).send({ name: 'Accounts', permissions })).status).toBe(200);
    const log = await AuditLog.findOne({ action: 'platform_role.updated' }).lean();
    expect(log.meta).toMatchObject({ added: ['plans.view'], removed: ['payments.refund', 'payments.export'] });
  });

  it('deletes only unused roles, freeing the name', async () => {
    expect(await codeOf(api('delete', `/roles/${roles['Support Executive']._id}`, admin.token))).toBe('ROLE_IN_USE');
    expect((await api('delete', `/roles/${roles.Accounts._id}`, admin.token)).status).toBe(200);
    expect((await api('post', '/roles', admin.token).send({ name: 'Accounts', permissions: ['payments.view'] })).status).toBe(201);
  });

  it('never exposes company roles', async () => {
    const companyRole = await Role.findOne({ scope: 'company' });
    expect((await api('delete', `/roles/${companyRole._id}`, admin.token)).status).toBe(404);
  });
});

describe('privilege escalation', () => {
  const MANAGE = ['platform_users.view', 'platform_users.create', 'platform_users.edit', 'platform_users.delete'];

  it('staff can only grant what they hold', async () => {
    const m = await staffWith([...MANAGE, 'plans.view']);
    expect(await codeOf(api('post', '/roles', m.token).send({ name: 'Sneaky', permissions: ['payments.refund'] }))).toBe('PRIVILEGE_ESCALATION');
    const invite = { name: 'Friend', email: 'f@capms.local', roleId: String(roles.Accounts._id) };
    expect(await codeOf(api('post', '/staff', m.token).send(invite))).toBe('PRIVILEGE_ESCALATION');
    expect((await api('post', '/roles', m.token).send({ name: 'Plan viewer', permissions: ['plans.view'] })).status).toBe(201);
  });

  it('staff cannot manage people or roles that outrank them', async () => {
    const m = await staffWith(MANAGE);
    expect(await codeOf(api('patch', `/staff/${meera._id}/status`, m.token).send({ status: 'inactive' }))).toBe('PRIVILEGE_ESCALATION');
    const strip = { name: 'Accounts', permissions: ['platform_users.view'] };
    expect(await codeOf(api('put', `/roles/${roles.Accounts._id}`, m.token).send(strip))).toBe('PRIVILEGE_ESCALATION');
    expect(await codeOf(api('delete', `/roles/${roles.Accounts._id}`, m.token))).toBe('PRIVILEGE_ESCALATION');
  });

  it('staff cannot change their own access', async () => {
    const m = await staffWith(MANAGE);
    const other = await Role.create({ name: 'Other', scope: 'platform', permissions: ['platform_users.view'] });
    const self = `/staff/${m.user._id}`;
    expect(await codeOf(api('put', self, m.token).send({ name: 'Me', phone: '', roleId: String(other._id) }))).toBe('SELF_CHANGE');
    expect(await codeOf(api('patch', `${self}/status`, m.token).send({ status: 'inactive' }))).toBe('SELF_CHANGE');
    expect(await codeOf(api('put', `/roles/${m.role._id}`, m.token).send({ name: 'Manager', permissions: MANAGE }))).toBe('SELF_CHANGE');
  });

  it('view-only staff cannot write, and company users cannot reach it', async () => {
    const viewer = await staffWith(['platform_users.view'], 'Viewer');
    expect((await api('get', '/directory', viewer.token)).status).toBe(200);
    expect((await api('post', '/roles', viewer.token).send({ name: 'Nope', permissions: ['platform_users.view'] })).status).toBe(403);
    const owner = await signIn('owner@sharma-ca.test');
    for (const path of ['/staff', '/roles', '/directory']) expect((await api('get', path, owner.token)).status).toBe(403);
  });
});

describe('user directory', () => {
  it('lists users across firms, never platform staff', async () => {
    const res = await api('get', '/directory?limit=100', admin.token);
    expect(res.body.meta.total).toBe(8);
    expect(res.body.data.every((u) => ['company', 'employee'].includes(u.role))).toBe(true);
    expect(res.body.data.find((u) => u.email === 'priya@sharma-ca.test')).toMatchObject({ roleName: 'Manager', company: { name: 'Sharma & Associates' } });
    expect(res.body.data[0].password).toBeUndefined();
  });

  it('searches by person or firm, and filters by role', async () => {
    const total = async (qs) => (await api('get', `/directory?${qs}`, admin.token)).body.meta.total;
    expect(await total('search=priya')).toBe(1);
    expect(await total('search=iyer%20patel')).toBe(3);
    expect(await total('role=company')).toBe(3);
    expect(await total('role=admin')).toBe(8); // unknown values never widen the result to staff
  });
});
