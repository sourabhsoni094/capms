import request from 'supertest';
import { Company, EmployeeProfile, LetterTemplate, Role, User } from '../src/models/index.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1${url}`).set(bearer(token)).send(body);
let owner;
let other;
let firm;

async function employeeWith(permissions) {
  const role = await unscoped(() => Role.create({ name: `Test ${Math.random()}`, permissions, companyId: firm._id }));
  await User.updateOne({ email: 'neha@sharma-ca.test' }, { roleId: role._id });
  return (await signIn('neha@sharma-ca.test')).token;
}

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  owner = (await signIn('owner@sharma-ca.test')).token;
  other = (await signIn('owner@iyerpatel.test')).token;
  firm = await Company.findOne({ name: 'Sharma & Associates' });
});

describe('lists', () => {
  const shift = { name: 'Early', start: '08:00', end: '16:00', graceMinutes: 5, halfDayAfterMinutes: 60, fullDayHours: 7, halfDayHours: 4, workingDays: [5, 1, 2, 3, 4], saturdaysOff: [] };

  it('adds, edits and deletes, separately for each firm', async () => {
    const added = (await api('post', '/firm/lists/department', owner, { name: 'Advisory' })).body.data;
    const item = added.find((d) => d.name === 'Advisory');
    expect(item.employees).toBe(0);
    expect((await api('post', '/firm/lists/department', owner, { name: 'ADVISORY' })).body.code).toBe('DUPLICATE');
    expect((await api('post', '/firm/lists/department', other, { name: 'Advisory' })).status).toBe(201);
    expect((await api('put', `/firm/lists/department/${item.id}`, other, { name: 'Stolen' })).status).toBe(404);
    expect((await api('put', `/firm/lists/department/${item.id}`, owner, { name: 'Consulting' })).body.data.map((d) => d.name)).toContain('Consulting');
    expect((await api('delete', `/firm/lists/department/${item.id}`, owner)).body.data).toHaveLength(3);
  });

  it('does not delete something employees use', async () => {
    const { departmentId } = await unscoped(() => EmployeeProfile.findOne({ companyId: firm._id }));
    const res = await api('delete', `/firm/lists/department/${departmentId}`, owner);
    expect(res.body).toMatchObject({ code: 'IN_USE' });
  });

  it('always keeps exactly one default shift', async () => {
    const list = (await api('post', '/firm/lists/shift', owner, { ...shift, isDefault: true })).body.data;
    expect(list.filter((s) => s.isDefault).map((s) => s.name)).toEqual(['Early']);
    const early = list.find((s) => s.name === 'Early');
    expect(early.workingDays).toEqual([1, 2, 3, 4, 5]);
    expect((await api('delete', `/firm/lists/shift/${early.id}`, owner)).body.code).toBe('DEFAULT_SHIFT');
    expect((await api('put', `/firm/lists/shift/${early.id}`, owner, { ...shift, isDefault: false })).body.code).toBe('DEFAULT_SHIFT');
    expect((await api('post', '/firm/lists/shift', owner, { ...shift, name: 'Bad', end: '07:00' })).body.details[0].path).toBe('end');
  });

  it('checks holidays, branches and pay components', async () => {
    expect((await api('post', '/firm/lists/holiday', owner, { name: 'Again', date: `${new Date().getFullYear()}-12-25` })).body.details[0].path).toBe('date');
    expect((await api('post', '/firm/lists/branch', owner, { name: 'Pune', latitude: '18.5', longitude: '' })).status).toBe(400);
    const [pune] = (await api('post', '/firm/lists/branch', owner, { name: 'A Pune', latitude: '', longitude: '' })).body.data;
    expect(pune.latitude).toBeNull(); // blank must not become 0
    expect((await api('post', '/firm/lists/pay_component', owner, { name: 'Bonus', code: 'bon', type: 'earning', calc: 'percent_of_basic', value: 120 })).status).toBe(400);
  });

  it('needs the permission of the module that owns the list', async () => {
    const hr = await employeeWith(['users.view', 'users.create']);
    expect((await api('post', '/firm/lists/department', hr, { name: 'New' })).status).toBe(201);
    expect((await api('get', '/firm/lists/shift', hr)).status).toBe(403);
  });
});

describe('roles', () => {
  const role = { name: 'Reviewer', description: '', permissions: ['clients.edit'] };

  it('creates, edits and deletes, adding the view permission', async () => {
    const { data } = (await api('post', '/firm/roles', owner, role)).body;
    expect(data.permissions).toEqual(['clients.view', 'clients.edit']);
    expect((await api('post', '/firm/roles', owner, { ...role, name: 'reviewer' })).body.code).toBe('DUPLICATE');
    expect((await api('post', '/firm/roles', other, role)).status).toBe(201);
    expect((await api('put', `/firm/roles/${data.id}`, other, role)).status).toBe(404);
    expect((await api('put', `/firm/roles/${data.id}`, owner, { ...role, name: 'Checker' })).body.data.name).toBe('Checker');
    expect((await api('delete', `/firm/roles/${data.id}`, owner)).status).toBe(200);
    const manager = (await api('get', '/firm/roles', owner)).body.data.find((r) => r.name === 'Manager');
    expect(manager.users).toBe(1);
    expect((await api('delete', `/firm/roles/${manager.id}`, owner)).body.code).toBe('ROLE_IN_USE');
  });

  it('takes effect on the next request', async () => {
    const { token } = await signIn('arjun@sharma-ca.test');
    expect((await api('get', '/users', token)).status).toBe(403);
    const article = (await api('get', '/firm/roles', owner)).body.data.find((r) => r.name === 'Article Assistant');
    await api('put', `/firm/roles/${article.id}`, owner, { ...article, permissions: ['users.view'] });
    expect((await api('get', '/users', token)).status).toBe(200);
  });

  it('is limited to modules in the plan, but keeps what a role already had', async () => {
    await Company.updateOne({ _id: firm._id }, { $pull: { modules: 'payroll' } });
    expect((await api('post', '/firm/roles', owner, { ...role, permissions: ['payroll.generate'] })).body.code).toBe('MODULE_NOT_IN_PLAN');
    const accountant = (await api('get', '/firm/roles', owner)).body.data.find((r) => r.name === 'Accountant');
    const saved = await api('put', `/firm/roles/${accountant.id}`, owner, accountant);
    expect(saved.body.data.permissions).toContain('payroll.generate');
    await Company.updateOne({ _id: firm._id }, { $pull: { modules: 'roles' } });
    expect((await api('get', '/firm/roles', owner)).body.code).toBe('MODULE_NOT_IN_PLAN');
  });

  it('cannot be used to gain access, or to see platform roles', async () => {
    const token = await employeeWith(['roles.view', 'roles.create', 'roles.edit', 'users.view']);
    expect((await api('post', '/firm/roles', token, { ...role, permissions: ['users.edit'] })).body.code).toBe('PRIVILEGE_ESCALATION');
    const roles = (await api('get', '/firm/roles', token)).body.data;
    expect((await api('put', `/firm/roles/${roles.find((r) => r.name.startsWith('Test')).id}`, token, role)).body.code).toBe('SELF_CHANGE');
    expect(roles.map((r) => r.name)).not.toContain('Support Executive');
    expect((await api('post', '/firm/roles', owner, { ...role, permissions: ['plans.edit'] })).status).toBe(400);
  });
});

describe('settings', () => {
  const details = { name: 'Sharma LLP', phone: '', line1: '5 MG Road', city: 'Mumbai', state: 'Maharashtra', pincode: '400001', gstin: '27AAACS1234A1Z5', pan: 'AAACS1234A' };

  it('saves the firm details', async () => {
    expect((await api('put', '/firm/details', owner, { ...details, pan: 'ZZZZZ1234Z' })).body.details[0].path).toBe('pan');
    expect((await api('put', '/firm/details', owner, details)).body.data).toMatchObject({ name: 'Sharma LLP', pincode: '400001' });
    expect((await api('get', '/auth/me', owner)).body.data.company.name).toBe('Sharma LLP');
  });

  it('keeps sections apart, per firm, and validates them', async () => {
    const attendance = { allowedIps: ['10.0.0.0/8'], captureLocation: true, geofence: false, autoClockOutAt: '22:00', correctionDays: 7 };
    expect((await api('put', '/firm/settings/attendance', owner, attendance)).body.data.attendance).toEqual(attendance);
    expect((await api('put', '/firm/settings/attendance', owner, { ...attendance, allowedIps: ['999.1.1.1'] })).body.details[0].path).toBe('allowedIps.0');
    expect((await api('get', '/firm/settings', owner)).body.data.settings.invoice.prefix).toBe('INV');
    expect((await api('get', '/firm/settings', other)).body.data.settings.attendance.allowedIps).toEqual([]);
    expect((await api('put', '/firm/settings/payments', owner, {})).status).toBe(404);
    expect((await api('get', '/firm/settings', (await signIn('arjun@sharma-ca.test')).token)).status).toBe(403);
    // The platform's own settings are untouched.
    expect((await request(app).get('/api/v1/settings/public')).body.data.appName).toBe('CAPMS');
  });

  it('stores a logo anyone can load, and replaces it', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const upload = (file) => request(app).post('/api/v1/firm/logo').set(bearer(owner)).attach('file', file, 'logo.png');
    expect((await upload(Buffer.from('<svg/>'))).body.code).toBe('BAD_IMAGE');
    const { logoUrl } = (await upload(png)).body.data;
    expect((await request(app).get(`/api/v1${logoUrl}`)).headers['content-type']).toBe('image/png');
    expect((await api('get', '/auth/me', owner)).body.data.company.logoUrl).toBe(logoUrl);
    await upload(png);
    expect((await request(app).get(`/api/v1${logoUrl}`)).status).toBe(404);
    await api('delete', '/firm/logo', owner);
    expect((await Company.findById(firm._id)).logoUrl).toBe('');
  });
});

describe('letters', () => {
  it("a firm's version replaces the platform's for that firm only", async () => {
    const title = async (token) => (await api('get', '/firm/letter-templates', token)).body.data.find((t) => t.type === 'noc');
    const admin = (await signIn('admin@capms.local', 'Admin@12345')).token;
    const adminTitle = async () => (await api('get', '/admin/letter-templates', admin)).body.data.find((t) => t.type === 'noc').title;
    await Company.updateOne({ name: 'Iyer Patel & Co' }, { $addToSet: { modules: 'letters' } });
    await api('put', '/admin/letter-templates/noc', admin, { title: 'Platform NOC', body: '<p>Hi</p>' });
    expect(await title(owner)).toMatchObject({ title: 'Platform NOC', isDefault: true });
    await api('put', '/firm/letter-templates/noc', owner, { title: 'Our NOC', body: '<p>Hello</p>' });
    expect(await title(owner)).toMatchObject({ title: 'Our NOC', isDefault: false });
    expect((await title(other)).title).toBe('Platform NOC');
    expect(await adminTitle()).toBe('Platform NOC');
    await api('delete', '/firm/letter-templates/noc', owner);
    expect((await title(owner)).title).toBe('Platform NOC');
    expect(await unscoped(() => LetterTemplate.countDocuments({}))).toBe(1);
    expect((await api('get', '/firm/letter-templates', (await signIn('arjun@sharma-ca.test')).token)).status).toBe(403);
  });
});
