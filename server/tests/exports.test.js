import request from 'supertest';
import { PERMISSION_LIST, TIMESHEET_TEAM_PERMISSIONS } from '@capms/shared';
import { Company, Role, User } from '../src/models/index.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const call = (url, token, method = 'get') => request(app)[method](`/api/v1${url}`).set(bearer(token));

beforeAll(async () => {
  await setupDb();
  await resetData();
});
afterAll(teardownDb);

it('exports employees, leave balances and tasks, keeping to what the person may see', async () => {
  const { token } = await signIn('owner@sharma-ca.test');
  const staff = (await signIn('arjun@sharma-ca.test')).token;
  const people = await call('/users/export?search=arjun', token);
  expect(people.headers['content-disposition']).toMatch(/employees-.*\.csv/);
  expect(people.text).toMatch(/Arjun/);
  expect(people.text).not.toMatch(/Neha/);
  expect((await call('/users/export', staff)).status).toBe(403);
  expect((await call('/leave/balances/export', token)).text).toMatch(/Employee.*\r\n.*Arjun/s);
  expect((await call('/leave/balances/export', staff)).status).toBe(403);
  const all = (await call('/tasks/export', token)).text.split('\r\n').length;
  const own = (await call('/tasks/export', staff)).text.split('\r\n').length;
  expect(own).toBeGreaterThan(1);
  expect(own).toBeLessThan(all);
});

it('reports usage across firms to admins only', async () => {
  const admin = await User.findOne({ role: 'admin', roleId: null });
  const { token } = await signIn(admin.email, 'Admin@12345');
  const res = await call('/admin/reports/usage', token);
  const firm = res.body.data.find((r) => r.name === 'Sharma & Associates');
  expect(res.body.meta.total).toBe(await Company.countDocuments());
  expect(firm).toMatchObject({ users: 4, clients: 4 });
  expect(firm.openTasks).toBeGreaterThan(0);
  expect(firm.hours).toBeGreaterThan(0);
  expect((await call('/admin/reports/usage/export', token)).text).toMatch(/Sharma & Associates/);
  expect((await call(`/admin/companies/${firm.id}`, token)).body.data.usage.clients.used).toBe(4);
  expect((await call('/admin/reports/usage', (await signIn('owner@sharma-ca.test')).token)).status).toBe(403);
});

/** [needs one of these, a page's first request]. Every list a role can unlock in the employee panel. */
const DOORS = [
  [['users.view'], '/users'],
  [['roles.view'], '/firm/roles'],
  [['settings.view'], '/firm/settings'],
  [['clients.view'], '/clients'],
  [['billing.view'], '/invoices'],
  [['leave.approve', 'leave.edit', 'leave.delete'], '/leave/balances'],
  [['attendance.approve', 'attendance.edit', 'attendance.export'], '/attendance/register?month=2026-11'],
  [TIMESHEET_TEAM_PERMISSIONS, '/timesheet/sheets'],
  [['payroll.create', 'payroll.generate', 'payroll.finalise', 'payroll.export'], '/payroll/runs'],
  [['letters.generate', 'letters.edit', 'letters.delete', 'letters.send'], '/letters'],
  [['drive.share'], '/drive/share-options'],
  [['letters.edit'], '/firm/letter-templates'],
];

it('opens each management list to exactly the roles that hold its permission', async () => {
  const arjun = await User.findOne({ email: 'arjun@sharma-ca.test' });
  const { token } = await signIn(arjun.email);
  const give = (permissions) => unscoped(() => Role.collection.updateOne({ _id: arjun.roleId }, { $set: { permissions } }));
  for (const [needs, url] of DOORS) {
    for (const permission of needs) {
      await give([permission]);
      expect([url, permission, (await call(url, token)).status]).toEqual([url, permission, 200]);
    }
    // Everything else together does not open it.
    await give(PERMISSION_LIST.filter((p) => !needs.includes(p)));
    expect([url, 'without', (await call(url, token)).status]).toEqual([url, 'without', 403]);
  }
}, 120_000);

it('keeps the lists shut when the module is not in the plan, whatever the role says', async () => {
  const { token } = await signIn('arjun@sharma-ca.test');
  await Company.updateOne({ name: 'Sharma & Associates' }, { modules: [] });
  for (const [, url] of DOORS) expect([url, (await call(url, token)).status]).toEqual([url, 403]);
});
