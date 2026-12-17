import mongoose from 'mongoose';
import request from 'supertest';
import { Company, Role, User } from '../src/models/index.js';
import { tenantPlugin } from '../src/models/plugins/tenant.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

// A strictly tenant-owned model, like clients/tasks/invoices will be.
const noteSchema = new mongoose.Schema({ text: String });
noteSchema.plugin(tenantPlugin);
const Note = mongoose.models.TestNote || mongoose.model('TestNote', noteSchema);

let sharma;
let iyer;

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  sharma = await Company.findOne({ email: 'owner@sharma-ca.test' });
  iyer = await Company.findOne({ email: 'owner@iyerpatel.test' });
  await requestContext.runUnscoped(() => Note.deleteMany({}));
  await requestContext.runAsTenant(sharma._id, () => Note.create({ text: 'sharma note' }));
  await requestContext.runAsTenant(iyer._id, () => Note.create({ text: 'iyer note' }));
});

describe('tenant plugin', () => {
  it('scopes find/count/aggregate to the current tenant', async () => {
    await requestContext.runAsTenant(sharma._id, async () => {
      const notes = await Note.find();
      expect(notes.map((n) => n.text)).toEqual(['sharma note']);
      expect(await Note.countDocuments()).toBe(1);
      const agg = await Note.aggregate([{ $group: { _id: null, n: { $sum: 1 } } }]);
      expect(agg[0].n).toBe(1);
    });
  });

  it('ignores a companyId supplied in the filter', async () => {
    await requestContext.runAsTenant(sharma._id, async () => {
      const stolen = await Note.find({ companyId: iyer._id });
      expect(stolen.every((n) => String(n.companyId) === String(sharma._id))).toBe(true);
    });
  });

  it('cannot update or delete another tenant’s documents by id', async () => {
    const iyerNote = await requestContext.runUnscoped(() => Note.findOne({ text: 'iyer note' }));
    await requestContext.runAsTenant(sharma._id, async () => {
      expect(await Note.findById(iyerNote._id)).toBeNull();
      const upd = await Note.updateOne({ _id: iyerNote._id }, { text: 'hacked' });
      expect(upd.matchedCount).toBe(0);
      const del = await Note.deleteOne({ _id: iyerNote._id });
      expect(del.deletedCount).toBe(0);
    });
    const still = await requestContext.runUnscoped(() => Note.findById(iyerNote._id));
    expect(still.text).toBe('iyer note');
  });

  it('stamps companyId on create and blocks cross-tenant writes', async () => {
    await requestContext.runAsTenant(sharma._id, async () => {
      const n = await Note.create({ text: 'auto' });
      expect(String(n.companyId)).toBe(String(sharma._id));
      await expect(Note.create({ text: 'evil', companyId: iyer._id })).rejects.toThrow(/Cross-tenant/);
    });
  });

  it('fails closed when a required-tenant model is queried without context', async () => {
    await requestContext.run({}, async () => {
      await expect(Note.find()).rejects.toThrow(/Tenant context missing/);
    });
  });
});

describe('tenant isolation over the API', () => {
  it("a company only sees its own users, even when it asks for another company's id", async () => {
    const { token } = await signIn('owner@sharma-ca.test');
    const res = await request(app).get(`/api/v1/users?companyId=${iyer._id}&limit=100`).set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((u) => u.companyId === String(sharma._id))).toBe(true);
    expect(res.body.data.some((u) => u.email.endsWith('@iyerpatel.test'))).toBe(false);
  });

  it("cannot invite with another company's role", async () => {
    const iyerRole = await requestContext.runAsTenant(iyer._id, () => Role.findOne({ name: 'Manager' }));
    const { token } = await signIn('owner@sharma-ca.test');
    const res = await request(app)
      .post('/api/v1/users/invite')
      .set(bearer(token))
      .send({ name: 'Cross Role', email: 'cross@sharma-ca.test', roleId: String(iyerRole._id) });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ROLE_NOT_FOUND');
  });

  it("cannot resend another company's invite", async () => {
    const pending = await requestContext.runAsTenant(iyer._id, () =>
      User.create({ name: 'Iyer Invitee', email: 'invitee@iyerpatel.test', role: 'employee', status: 'invited' }),
    );
    const { token } = await signIn('owner@sharma-ca.test');
    const res = await request(app).post(`/api/v1/users/${pending._id}/resend-invite`).set(bearer(token));
    expect(res.status).toBe(404);
  });
});

describe('permissions and plan modules', () => {
  it('employee permissions = role permissions + self-service, limited to plan modules', async () => {
    const { data } = await signIn('priya@sharma-ca.test'); // Manager
    expect(data.permissions).toEqual(expect.arrayContaining(['leave.approve', 'users.view', 'attendance.create']));
    expect(data.permissions).not.toContain('payroll.generate');
  });

  it('a manager with users.view can list users; an article assistant cannot', async () => {
    const manager = await signIn('priya@sharma-ca.test');
    expect((await request(app).get('/api/v1/users').set(bearer(manager.token))).status).toBe(200);
    const assistant = await signIn('arjun@sharma-ca.test');
    const res = await request(app).get('/api/v1/users').set(bearer(assistant.token));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('removing a module from the plan removes access immediately, even for the owner', async () => {
    const { token } = await signIn('owner@sharma-ca.test');
    await Company.updateOne({ _id: sharma._id }, { $pull: { modules: 'users' } });
    const res = await request(app).get('/api/v1/users').set(bearer(token));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('MODULE_NOT_IN_PLAN');
    const me = await request(app).get('/api/v1/auth/me').set(bearer(token));
    expect(me.body.data.permissions.some((p) => p.startsWith('users.'))).toBe(false);
  });

  it('admin routes are not reachable by company users (role guard)', async () => {
    const admin = await signIn('admin@capms.local', 'Admin@12345');
    expect(admin.res.status).toBe(200);
    expect(admin.data.user.role).toBe('admin');
    // /users is a company route; admins are rejected by authorize(company, employee)
    expect((await request(app).get('/api/v1/users').set(bearer(admin.token))).status).toBe(403);
  });
});
