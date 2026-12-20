import request from 'supertest';
import { AuditLog, Company, Department, EmployeeProfile, Role, Shift, StoredFile, User } from '../src/models/index.js';
import { runBillingJobs } from '../src/services/billing/billing.service.js';
import { app, bearer, DEMO_PASSWORD, outbox, requestContext, resetData, setupDb, signIn, teardownDb, tokenFromEmail } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1${url}`).set(bearer(token)).send(body);
let owner;
let firm;
let people;

const roleId = async (name, companyId = firm._id) => String((await unscoped(() => Role.findOne({ name, companyId })))._id);
/** Give a demo employee a role with exactly these permissions and sign them in. */
async function employeeWith(permissions, email = 'neha@sharma-ca.test') {
  const role = await unscoped(() => Role.create({ name: `Test ${Math.random()}`, permissions, companyId: firm._id }));
  await User.updateOne({ email }, { roleId: role._id });
  return (await signIn(email)).token;
}
/** The form the edit page sends: everything as it is now, plus changes. */
async function formOf(id, changes = {}) {
  const { data } = (await api('get', `/users/${id}`, owner)).body;
  const noNulls = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v ?? '']));
  return { name: data.name, email: data.email, phone: data.phone, roleId: data.roleId, ...noNulls(data.job), ...noNulls(data.personal), ...changes };
}

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  owner = (await signIn('owner@sharma-ca.test')).token;
  firm = await Company.findOne({ name: 'Sharma & Associates' });
  people = Object.fromEntries((await User.find({ companyId: firm._id })).map((u) => [u.email.split('@')[0], u]));
});

describe('inviting', () => {
  it('creates the employee with job details and an automatic code', async () => {
    const { departments } = (await api('get', '/users/options', owner)).body.data;
    const res = await api('post', '/users/invite', owner, { name: 'Ravi Das', email: 'ravi@x.test', roleId: await roleId('Accountant'), departmentId: departments[0].id, joiningDate: '2026-12-01' });
    expect(res.status).toBe(201);
    expect(tokenFromEmail('ravi@x.test')).toBeTruthy();
    const detail = (await api('get', `/users/${res.body.data.id}`, owner)).body.data;
    expect(detail).toMatchObject({ status: 'invited', roleName: 'Accountant', employeeCode: 'EMP004', department: departments[0].name, job: { joiningDate: '2026-12-01' } });
  });

  it('rejects taken emails and codes, and references to another firm', async () => {
    const invite = async (body) => (await api('post', '/users/invite', owner, { name: 'X Y', email: 'x@x.test', ...body })).body;
    expect((await invite({ email: 'owner@iyerpatel.test' })).code).toBe('EMAIL_TAKEN');
    expect((await invite({ employeeCode: 'emp001' })).details[0].path).toBe('employeeCode');
    const theirs = await unscoped(() => Department.findOne({ companyId: { $ne: firm._id } }));
    expect((await invite({ departmentId: String(theirs._id) })).details[0].path).toBe('departmentId');
    const stranger = await User.findOne({ email: 'vikram@iyerpatel.test' });
    expect((await invite({ managerId: String(stranger._id) })).details[0].path).toBe('managerId');
    expect(await User.countDocuments({ email: 'x@x.test' })).toBe(0);
  });

  it('stops at the number of users in the plan; deactivating someone frees a place', async () => {
    await Company.updateOne({ _id: firm._id }, { 'limits.maxEmployees': 4 });
    const invite = () => api('post', '/users/invite', owner, { name: 'New One', email: 'new@x.test' });
    expect((await invite()).body.code).toBe('SEAT_LIMIT');
    await api('patch', `/users/${people.arjun._id}/status`, owner, { status: 'inactive' });
    expect((await invite()).status).toBe(201);
    expect((await api('patch', `/users/${people.arjun._id}/status`, owner, { status: 'active' })).body.code).toBe('SEAT_LIMIT');
  });

  it('lets a wrong email be fixed while the invite is pending, but not later', async () => {
    const { id } = (await api('post', '/users/invite', owner, { name: 'Ravi Das', email: 'typo@x.test' })).body.data;
    const fixed = await api('put', `/users/${id}`, owner, await formOf(id, { email: 'right@x.test' }));
    expect(fixed.body.data.email).toBe('right@x.test');
    expect(tokenFromEmail('right@x.test')).toBeTruthy();
    const res = await api('put', `/users/${people.arjun._id}`, owner, await formOf(people.arjun._id, { email: 'takeover@x.test' }));
    expect(res.body.details[0].path).toBe('email');
  });
});

describe('listing and reading', () => {
  it('searches by code and filters by department', async () => {
    const list = async (params) => (await api('get', `/users?${new URLSearchParams(params)}`, owner)).body.data.map((u) => u.name);
    expect(await list({ search: 'emp002' })).toEqual(['Arjun Mehta']);
    const { departments } = (await api('get', '/users/options', owner)).body.data;
    expect(await list({ departmentId: departments.find((d) => d.name === 'Audit').id })).toEqual(['Arjun Mehta', 'Priya Nair']);
  });

  it('shows personal details and pay only to people who may see them', async () => {
    await api('put', `/users/${people.arjun._id}/pay`, owner, { annualCtc: 200000, accountName: 'Arjun', accountNumber: '1234567890', ifsc: 'hdfc0001234', bankName: 'HDFC' });
    const read = async (token) => (await api('get', `/users/${people.arjun._id}`, token)).body.data;
    const viewer = await read(await employeeWith(['users.view']));
    expect([viewer.personal, viewer.pay, viewer.documents]).toEqual([null, null, null]);
    expect(viewer.department).toBe('Audit');
    const payroll = await read(await employeeWith(['users.view', 'payroll.generate']));
    expect(payroll.pay).toMatchObject({ annualCtc: 200000, accountNumber: '1234567890', ifsc: 'HDFC0001234' });
    expect(payroll.personal).toBeNull();
    const raw = await unscoped(() => EmployeeProfile.findOne({ userId: people.arjun._id }).lean());
    expect(raw.pay.accountNumber).not.toContain('1234567890');
    const log = await unscoped(() => AuditLog.findOne({ action: 'user.pay_updated' }).lean());
    expect(JSON.stringify(log.meta)).not.toMatch(/200000|1234567890/);
    expect(log.meta.fields).toContain('annualCtc');
  });
});

describe('changing', () => {
  it('saves the whole form and records what changed without copying personal details', async () => {
    const res = await api('put', `/users/${people.arjun._id}`, owner, await formOf(people.arjun._id, { phone: '98765 43210', dob: '2001-05-04', pan: 'abcde1234f', managerId: String(people.priya._id) }));
    expect(res.body.data).toMatchObject({ manager: 'Priya Nair', personal: { dob: '2001-05-04', pan: 'ABCDE1234F' } });
    const log = await unscoped(() => AuditLog.findOne({ action: 'user.updated' }).lean());
    expect(log.meta.changes.phone.to).toBe('98765 43210');
    expect(JSON.stringify(log.meta)).not.toContain('ABCDE1234F');
    expect((await api('put', `/users/${people.arjun._id}`, owner, await formOf(people.arjun._id, { joiningDate: '2026-02-30' }))).status).toBe(400);
    expect((await api('put', `/users/${people.arjun._id}`, owner, await formOf(people.arjun._id, { managerId: String(people.arjun._id) }))).status).toBe(400);
  });

  it('nobody can give away, or take over, more access than they have', async () => {
    const form = await formOf(people.arjun._id);
    const hr = await employeeWith(['users.view', 'users.edit', 'users.invite']);
    const code = async (res) => (await res).body.code;
    expect(await code(api('put', `/users/${people.arjun._id}`, hr, { ...form, roleId: await roleId('Partner') }))).toBe('PRIVILEGE_ESCALATION');
    expect(await code(api('post', '/users/invite', hr, { name: 'Pal', email: 'pal@x.test', roleId: await roleId('Partner') }))).toBe('PRIVILEGE_ESCALATION');
    expect(await code(api('patch', `/users/${people.priya._id}/status`, hr, { status: 'inactive' }))).toBe('PRIVILEGE_ESCALATION');
    expect(await code(api('patch', `/users/${people.owner._id}/status`, hr, { status: 'inactive' }))).toBe('OWNER_PROTECTED');
    expect(await code(api('put', `/users/${people.neha._id}`, hr, { ...(await formOf(people.neha._id)), roleId: null }))).toBe('SELF_CHANGE');
    expect((await api('put', `/users/${people.arjun._id}/pay`, hr, {})).status).toBe(403);
    const payroll = await employeeWith(['users.view', 'payroll.edit']);
    expect(await code(api('put', `/users/${people.neha._id}/pay`, payroll, { annualCtc: 99 }))).toBe('SELF_CHANGE');
    expect((await api('get', '/users/options', hr)).body.data.roles.find((r) => r.name === 'Partner').allowed).toBe(false);
  });

  it('deactivating signs the person out at once and keeps them out', async () => {
    const arjun = (await signIn('arjun@sharma-ca.test')).token;
    expect((await api('patch', `/users/${people.arjun._id}/status`, owner, { status: 'inactive' })).body.data.status).toBe('inactive');
    expect((await api('get', '/auth/me', arjun)).status).toBe(403);
    expect((await signIn('arjun@sharma-ca.test')).res.status).toBe(403);
    expect((await api('patch', `/users/${people.owner._id}/status`, owner, { status: 'inactive' })).body.code).toBe('SELF_CHANGE');
  });

  it('cannot touch another firm', async () => {
    const other = await User.findOne({ email: 'vikram@iyerpatel.test' });
    expect((await api('get', `/users/${other._id}`, owner)).status).toBe(404);
    expect((await api('patch', `/users/${other._id}/status`, owner, { status: 'inactive' })).status).toBe(404);
  });
});

describe('documents', () => {
  const pdf = Buffer.from('%PDF-1.4 test');
  const upload = (file, name = 'पैन card.pdf', token = owner) =>
    request(app).post(`/api/v1/users/${people.arjun._id}/documents`).set(bearer(token)).field('kind', 'id_proof').attach('file', file, name);

  it('stores, opens and deletes a file, counting its size', async () => {
    const [doc] = (await upload(pdf)).body.data.documents;
    expect(doc).toMatchObject({ name: 'पैन card.pdf', kind: 'id_proof', size: pdf.length });
    const { url } = (await api('get', `/users/${people.arjun._id}/documents/${doc.id}`, owner)).body.data;
    const file = await request(app).get(url);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect((await api('get', '/billing', owner)).body.data.usage.storageBytes).toBe(pdf.length);
    expect((await api('delete', `/users/${people.arjun._id}/documents/${doc.id}`, owner)).body.data.documents).toEqual([]);
    expect((await request(app).get(url)).status).toBe(404);
  });

  it('checks the file itself, the plan limit and who is asking', async () => {
    expect((await upload(Buffer.from('<script>alert(1)</script>'))).body.code).toBe('BAD_FILE');
    await unscoped(() => StoredFile.create({ companyId: firm._id, key: 'k', name: 'big', type: 't', size: 1024 ** 3, area: 'drive', ownerId: firm._id }));
    await Company.updateOne({ _id: firm._id }, { 'limits.storageGb': 1 });
    expect((await upload(pdf)).body.code).toBe('STORAGE_LIMIT');
    expect((await upload(pdf, 'a.pdf', await employeeWith(['users.view']))).status).toBe(403);
  });
});

describe('a new firm', () => {
  it('starts with roles, a shift and leave types, and can fill in its state before paying', async () => {
    await request(app).post('/api/v1/auth/register').send({ companyName: 'Fresh & Co', name: 'Fay Roy', email: 'fay@fresh.test', password: DEMO_PASSWORD });
    const fresh = await Company.findOne({ name: 'Fresh & Co' });
    expect(await unscoped(() => Role.countDocuments({ companyId: fresh._id }))).toBe(4);
    expect(await unscoped(() => Shift.countDocuments({ companyId: fresh._id, isDefault: true }))).toBe(1);
    await request(app).post('/api/v1/auth/verify-email').send({ token: tokenFromEmail('fay@fresh.test') });
    const { token } = await signIn('fay@fresh.test');
    expect((await api('get', '/firm/settings', token)).body.code).toBe('PLAN_EXPIRED');
    const details = { name: 'Fresh & Co', phone: '', state: 'Maharashtra', gstin: '', pan: '' };
    expect((await api('put', '/billing/details', token, details)).body.data.billTo.state).toBe('Maharashtra');
    const plan = (await request(app).get('/api/v1/plans')).body.data[0];
    const quote = (await api('post', '/billing/quote', token, { planId: plan.id, billingCycle: 'monthly' })).body.data;
    expect(quote.tax.cgst).toBeGreaterThan(0);
    await runBillingJobs();
    expect(outbox.length).toBeGreaterThan(0);
  });
});
