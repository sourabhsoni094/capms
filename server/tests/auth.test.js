import request from 'supertest';
import { Company, RefreshToken, User } from '../src/models/index.js';
import {
  app,
  bearer,
  otpFromEmail,
  requestContext,
  resetData,
  setupDb,
  signIn,
  teardownDb,
  tokenFromEmail,
} from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const refreshCookie = (res) => (res.headers['set-cookie'] || []).find((c) => c.startsWith('capms_rt='));

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetData);

describe('login', () => {
  it('signs in a company owner, returns an access token and sets an httpOnly strict refresh cookie', async () => {
    const { res } = await signIn('owner@sharma-ca.test');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.role).toBe('company');
    expect(res.body.data.company.accessLevel).toBe('full');
    expect(res.body.data.permissions).toContain('payroll.generate');
    const cookie = refreshCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  it('rejects a wrong password with a generic message', async () => {
    const { res } = await signIn('owner@sharma-ca.test', 'Wrong@12345');
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('rejects an unknown email with the same generic message', async () => {
    const { res } = await signIn('nobody@nowhere.test');
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('locks the account for 15 minutes after 5 failed attempts', async () => {
    for (let i = 0; i < 4; i++) expect((await signIn('priya@sharma-ca.test', 'Wrong@1')).res.status).toBe(401);
    const fifth = await signIn('priya@sharma-ca.test', 'Wrong@1');
    expect(fifth.res.status).toBe(423);
    // Even the correct password is refused while locked.
    const locked = await signIn('priya@sharma-ca.test');
    expect(locked.res.status).toBe(423);
    expect(locked.res.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('blocks inactive users', async () => {
    await unscoped(() => User.updateOne({ email: 'arjun@sharma-ca.test' }, { status: 'inactive' }));
    const { res } = await signIn('arjun@sharma-ca.test');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('USER_INACTIVE');
  });

  it('blocks users of a suspended company', async () => {
    await Company.updateOne({ email: 'owner@sharma-ca.test' }, { status: 'suspended' });
    const { res } = await signIn('priya@sharma-ca.test');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('COMPANY_SUSPENDED');
  });

  it('gives a company owner billing-only access when the plan has expired', async () => {
    const { res, token } = await signIn('owner@expired.test');
    expect(res.status).toBe(200);
    expect(res.body.data.company.accessLevel).toBe('billing_only');
    const users = await request(app).get('/api/v1/users').set(bearer(token));
    expect(users.status).toBe(403);
    expect(users.body.code).toBe('PLAN_EXPIRED');
  });

  it('blocks employees entirely when the plan has expired', async () => {
    // Past expiry *and* the 3-day grace period.
    await Company.updateOne({ email: 'owner@sharma-ca.test' }, { planExpiresAt: new Date(Date.now() - 5 * 86_400_000) });
    const { res } = await signIn('priya@sharma-ca.test');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PLAN_EXPIRED');
  });

  it('records login history for success and failure', async () => {
    await signIn('owner@sharma-ca.test', 'Wrong@12345');
    const { token } = await signIn('owner@sharma-ca.test');
    const res = await request(app).get('/api/v1/auth/login-history').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.data.map((h) => h.success)).toEqual([true, false]);
    expect(res.body.meta.total).toBe(2);
  });
});

describe('access token', () => {
  it('rejects requests without a token, with a bad token, and accepts a valid one', async () => {
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(bearer('garbage'))).status).toBe(401);
    const { token } = await signIn('priya@sharma-ca.test');
    const me = await request(app).get('/api/v1/auth/me').set(bearer(token));
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('priya@sharma-ca.test');
  });

  it('takes deactivation into effect immediately, even with a valid token', async () => {
    const { token } = await signIn('priya@sharma-ca.test');
    await unscoped(() => User.updateOne({ email: 'priya@sharma-ca.test' }, { status: 'inactive' }));
    expect((await request(app).get('/api/v1/auth/me').set(bearer(token))).status).toBe(403);
  });
});

describe('refresh tokens', () => {
  it('rotates the refresh token on every refresh', async () => {
    const { agent, res } = await signIn('owner@sharma-ca.test');
    const first = refreshCookie(res);
    const r1 = await agent.post('/api/v1/auth/refresh');
    expect(r1.status).toBe(200);
    expect(r1.body.data.accessToken).toBeTruthy();
    expect(refreshCookie(r1)).not.toEqual(first);
  });

  it('stores only hashed refresh tokens', async () => {
    const { res } = await signIn('owner@sharma-ca.test');
    const raw = refreshCookie(res).split(';')[0].split('=')[1];
    expect(await RefreshToken.exists({ tokenHash: raw })).toBeNull();
    expect(await RefreshToken.countDocuments()).toBe(1);
  });

  it('detects reuse of a rotated token and revokes the whole family', async () => {
    const { agent, res } = await signIn('owner@sharma-ca.test');
    const oldCookie = refreshCookie(res).split(';')[0];
    expect((await agent.post('/api/v1/auth/refresh')).status).toBe(200);

    // Attacker replays the old token.
    const replay = await request(app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('REFRESH_REUSED');

    // Legitimate client's current token is now revoked too.
    expect((await agent.post('/api/v1/auth/refresh')).status).toBe(401);
  });

  it('logout revokes the current refresh token', async () => {
    const { agent } = await signIn('owner@sharma-ca.test');
    expect((await agent.post('/api/v1/auth/logout')).status).toBe(200);
    expect((await agent.post('/api/v1/auth/refresh')).status).toBe(401);
  });

  it('logout-all revokes every device', async () => {
    const a = await signIn('owner@sharma-ca.test');
    const b = await signIn('owner@sharma-ca.test');
    expect((await a.agent.post('/api/v1/auth/logout-all').set(bearer(a.token))).status).toBe(200);
    expect((await b.agent.post('/api/v1/auth/refresh')).status).toBe(401);
  });
});

describe('password reset', () => {
  it('emails a one-time link, resets the password and signs out every device', async () => {
    const session = await signIn('priya@sharma-ca.test');
    const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'priya@sharma-ca.test' });
    expect(res.status).toBe(200);
    const token = tokenFromEmail('priya@sharma-ca.test');

    const reset = await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'NewPass@123' });
    expect(reset.status).toBe(200);
    expect((await session.agent.post('/api/v1/auth/refresh')).status).toBe(401);
    expect((await signIn('priya@sharma-ca.test', 'NewPass@123')).res.status).toBe(200);

    // Link is single-use.
    const again = await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'Other@1234' });
    expect(again.status).toBe(400);
  });

  it('does not reveal whether an email exists', async () => {
    const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'ghost@nowhere.test' });
    expect(res.status).toBe(200);
  });

  it('enforces the password policy', async () => {
    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'priya@sharma-ca.test' });
    const token = tokenFromEmail('priya@sharma-ca.test');
    const res = await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'weakpass' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});

describe('change password', () => {
  it('requires the current password and keeps the current device signed in', async () => {
    const current = await signIn('priya@sharma-ca.test');
    const other = await signIn('priya@sharma-ca.test');

    const bad = await current.agent
      .post('/api/v1/auth/change-password')
      .set(bearer(current.token))
      .send({ currentPassword: 'Wrong@123', newPassword: 'Fresh@1234' });
    expect(bad.status).toBe(400);

    const good = await current.agent
      .post('/api/v1/auth/change-password')
      .set(bearer(current.token))
      .send({ currentPassword: 'Demo@12345', newPassword: 'Fresh@1234' });
    expect(good.status).toBe(200);
    expect((await current.agent.post('/api/v1/auth/refresh')).status).toBe(200);
    expect((await other.agent.post('/api/v1/auth/refresh')).status).toBe(401);
  });
});

describe('company signup', () => {
  const body = { companyName: 'New Firm LLP', name: 'Asha Verma', email: 'asha@newfirm.test', password: 'Signup@123' };

  it('register -> must verify email -> sign in with billing-only access (no plan yet)', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send(body);
    expect(reg.status).toBe(201);

    const before = await signIn(body.email, body.password);
    expect(before.res.status).toBe(403);
    expect(before.res.body.code).toBe('EMAIL_NOT_VERIFIED');

    const token = tokenFromEmail(body.email);
    expect((await request(app).post('/api/v1/auth/verify-email').send({ token })).status).toBe(200);

    const after = await signIn(body.email, body.password);
    expect(after.res.status).toBe(200);
    expect(after.data.user.isOwner).toBe(true);
    expect(after.data.company.accessLevel).toBe('billing_only');
  });

  it('rejects a duplicate email', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({ ...body, email: 'priya@sharma-ca.test' });
    expect(res.status).toBe(409);
  });
});

describe('employee invite', () => {
  it('company invites an employee, who sets a password and signs in', async () => {
    const { token } = await signIn('owner@sharma-ca.test');
    const inv = await request(app)
      .post('/api/v1/users/invite')
      .set(bearer(token))
      .send({ name: 'Ravi Joshi', email: 'ravi@sharma-ca.test' });
    expect(inv.status).toBe(201);
    expect(inv.body.data.status).toBe('invited');

    // No password exists yet; the generic 401 avoids revealing that an invite is pending.
    const early = await signIn('ravi@sharma-ca.test', 'Anything@1');
    expect(early.res.status).toBe(401);

    const inviteToken = tokenFromEmail('ravi@sharma-ca.test');
    const accept = await request(app).post('/api/v1/auth/accept-invite').send({ token: inviteToken, password: 'Joined@123' });
    expect(accept.status).toBe(200);

    const login = await signIn('ravi@sharma-ca.test', 'Joined@123');
    expect(login.res.status).toBe(200);
    expect(login.data.user.role).toBe('employee');
    expect(login.data.user.companyId).toBe(login.data.company.id);
  });

  it('employees without users.invite cannot invite', async () => {
    const { token } = await signIn('arjun@sharma-ca.test');
    const res = await request(app).post('/api/v1/users/invite').set(bearer(token)).send({ name: 'X Y', email: 'x@y.test' });
    expect(res.status).toBe(403);
  });
});

describe('two-factor (email OTP)', () => {
  it('requires the emailed code after the password when enabled', async () => {
    const { token } = await signIn('priya@sharma-ca.test');
    const on = await request(app).post('/api/v1/auth/2fa').set(bearer(token)).send({ enabled: true, password: 'Demo@12345' });
    expect(on.status).toBe(200);

    const step1 = await signIn('priya@sharma-ca.test');
    expect(step1.res.status).toBe(200);
    expect(step1.data.twoFactorRequired).toBe(true);
    expect(step1.data.accessToken).toBeUndefined();

    const code = otpFromEmail('priya@sharma-ca.test');
    const wrongCode = code === '000000' ? '111111' : '000000';
    const wrong = await request(app).post('/api/v1/auth/2fa/verify').send({ challengeToken: step1.data.challengeToken, code: wrongCode });
    expect(wrong.status).toBe(401);

    const step2 = await request(app).post('/api/v1/auth/2fa/verify').send({ challengeToken: step1.data.challengeToken, code });
    expect(step2.status).toBe(200);
    expect(step2.body.data.accessToken).toBeTruthy();
  });
});
