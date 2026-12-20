import request from 'supertest';
import { Client, Company, Role, StoredFile, User } from '../src/models/index.js';
import { parseCsv, toCsv } from '../src/utils/csv.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1/clients${url}`).set(bearer(token)).send(body);
const upload = (url, token, text, name = 'clients.csv', fields = {}) => {
  const req = request(app).post(`/api/v1/clients${url}`).set(bearer(token));
  Object.entries(fields).forEach(([k, v]) => req.field(k, v));
  return req.attach('file', Buffer.from(text), name);
};
const body = (over = {}) => ({ name: 'Nila Exports', type: 'proprietorship', ...over });
let owner;
let priya;
let firm;

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  firm = await Company.findOne({ name: 'Sharma & Associates' });
  owner = (await signIn('owner@sharma-ca.test')).token;
  priya = (await signIn('priya@sharma-ca.test')).token;
});

it('reads back its own CSV, quotes and formulas included', () => {
  const rows = [['a "b"', '=SUM(1)', 'x,y'], ['line\nbreak', '', 'z']];
  expect(parseCsv(toCsv(rows))).toEqual(rows);
  expect(parseCsv('\uFEFFa,b\r\n\r\n1, 2 \r\n')).toEqual([['a', 'b'], ['1', '2']]);
});

describe('client records', () => {
  it('adds, edits, searches and deletes', async () => {
    const made = await api('post', '', owner, body({ pan: 'aapfu0939f', gstin: '27AAPFU0939F1ZV', contacts: [{ name: 'Nila Rao', email: 'nila@x.test' }], services: [{ name: 'Audit', fee: '5000', cycle: 'yearly' }] }));
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ code: 'C0005', pan: 'AAPFU0939F', services: [{ name: 'Audit', fee: 5000 }], documents: [] });
    const { id } = made.body.data;
    expect((await api('get', '?search=nila%20rao', owner)).body.data.map((c) => c.id)).toEqual([id]);

    const { id: _id, ...values } = made.body.data;
    const saved = await api('put', `/${id}`, owner, { ...values, name: 'Nila Global', code: '' });
    expect(saved.body.data).toMatchObject({ name: 'Nila Global', code: 'C0005' });
    expect((await api('delete', `/${id}`, owner)).status).toBe(200);
    expect((await api('get', `/${id}`, owner)).status).toBe(404);
    // The code is free again.
    expect((await api('post', '', owner, body({ code: 'C0005' }))).status).toBe(201);
  });

  it('refuses wrong numbers, duplicates and people from another firm', async () => {
    const bad = async (over) => (await api('post', '', owner, body(over))).body.details?.[0]?.path;
    expect(await bad({ pan: 'ABC' })).toBe('pan');
    expect(await bad({ pan: 'AAAAA0000A', gstin: '27AAPFU0939F1ZV' })).toBe('pan');
    expect(await bad({ cin: 'U123' })).toBe('cin');
    expect(await bad({ gstin: '27AAFCD4821K1Z5' })).toBe('gstin');
    expect(await bad({ code: 'C0001' })).toBe('code');
    const stranger = await User.findOne({ companyId: { $nin: [firm._id, null] } });
    expect(await bad({ managerId: String(stranger._id) })).toBe('managerId');
  });

  it('counts active clients against the plan', async () => {
    await unscoped(() => Company.updateOne({ _id: firm._id }, { 'limits.maxClients': 4 }));
    expect((await api('post', '', owner, body())).body.code).toBe('CLIENT_LIMIT');
    const [first] = (await api('get', '', owner)).body.data;
    await api('patch', `/${first.id}/status`, owner, { status: 'inactive' });
    expect((await api('post', '', owner, body())).status).toBe(201);
    expect((await api('patch', `/${first.id}/status`, owner, { status: 'active' })).body.code).toBe('CLIENT_LIMIT');
  });

  it('keeps documents on the client and removes them with it', async () => {
    const c = (await api('post', '', owner, body())).body.data;
    const added = await upload(`/${c.id}/documents`, owner, '%PDF-1.4 test', 'PAN card.pdf', { kind: 'pan' });
    expect(added.body.data.documents).toMatchObject([{ name: 'PAN card.pdf', kind: 'pan' }]);
    const link = await api('get', `/${c.id}/documents/${added.body.data.documents[0].id}`, owner);
    expect((await request(app).get(link.body.data.url)).headers['content-type']).toContain('application/pdf');
    expect((await upload(`/${c.id}/documents`, owner, 'MZ', 'a.exe', { kind: 'pan' })).body.code).toBe('BAD_FILE');
    await api('delete', `/${c.id}`, owner);
    expect(await unscoped(() => StoredFile.countDocuments({ area: 'client_document' }))).toBe(0);
  });
});

describe('access', () => {
  it('needs the permission for each action and stays inside the firm', async () => {
    await unscoped(() => User.updateOne({ email: 'priya@sharma-ca.test' }, { roleId: null }));
    expect((await api('get', '', priya)).status).toBe(403);
    // Everyone logs hours, so everyone can pick a client by name, but sees nothing else of it.
    expect((await api('get', '/lookup?search=kavita', priya)).body.data).toEqual([{ id: expect.any(String), name: 'Kavita Deshmukh', code: 'C0004' }]);
    const role = await unscoped(() => Role.create({ companyId: firm._id, scope: 'company', name: 'Reader', permissions: ['clients.view'] }));
    await unscoped(() => User.updateOne({ email: 'priya@sharma-ca.test' }, { roleId: role._id }));
    const [c] = (await api('get', '', priya)).body.data;
    expect((await api('post', '', priya, body())).status).toBe(403);
    expect((await api('delete', `/${c.id}`, priya)).status).toBe(403);
    const other = await unscoped(() => Client.create({ ...body(), code: 'X1', companyId: '64b000000000000000000001' }));
    expect((await api('get', `/${other._id}`, owner)).status).toBe(404);
  });
});

describe('import and export', () => {
  const head = 'Name,Type,PAN,State,Contact person';
  it('adds every row and gives codes', async () => {
    const res = await upload('/import', owner, `${head}\r\nOne Ltd,private limited company,,karnataka,Asha\r\n"Two, Three & Co",,AAAFT1234K,,`);
    expect(res.body).toMatchObject({ data: { imported: 2 }, message: '2 clients imported' });
    const [one] = (await api('get', '?search=One%20Ltd', owner)).body.data;
    expect((await api('get', `/${one.id}`, owner)).body.data).toMatchObject({ type: 'private_limited', state: 'Karnataka', code: 'C0005', contacts: [{ name: 'Asha' }] });
  });
  it('saves nothing when a row is wrong, and says which', async () => {
    const res = await upload('/import', owner, `${head}\nGood,Other,,,\nBad,Other,123,,\nSahyadri traders,Other,,,\nGood,Alien,,,`);
    expect(res.body.code).toBe('IMPORT_ERRORS');
    expect(res.body.details.map((d) => d.row)).toEqual([3, 4, 5]);
    expect(await unscoped(() => Client.countDocuments({ companyId: firm._id }))).toBe(4);
    expect((await upload('/import', owner, 'Foo\nx')).body.code).toBe('BAD_IMPORT');
  });
  it('exports what the filters show', async () => {
    const res = await api('get', '/export?type=llp', owner);
    expect(parseCsv(res.text).map((r) => r[0])).toEqual(['Name', 'Bengaluru Software LLP']);
  });
});
