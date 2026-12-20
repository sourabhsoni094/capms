import request from 'supertest';
import { Company, DriveItem, Notification, StoredFile, User } from '../src/models/index.js';
import { emptyTrash } from '../src/services/drive.service.js';
import { app, bearer, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1/drive${url}`).set(bearer(token)).send(body);
const PDF = Buffer.from('%PDF-1.4 test');
let firm;
let ids;
let owner;
let priya;
let arjun;

const upload = (token, name = 'Report.pdf', parentId = '', buffer = PDF) => request(app).post('/api/v1/drive/files').set(bearer(token)).field('parentId', parentId).attach('file', buffer, name);
const folder = async (token, name, parentId) => (await api('post', '/folders', token, { name, parentId })).body.data;
const names = async (token, query = '') => (await api('get', query, token)).body.data.items.map((i) => i.name);
const share = (id, shares, token = owner) => api('put', `/${id}/shares`, token, { shares });

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  firm = await Company.findOne({ name: 'Sharma & Associates' });
  await unscoped(() => DriveItem.deleteMany({}));
  ids = Object.fromEntries((await User.find({ companyId: firm._id })).map((u) => [u.email.split('@')[0], String(u._id)]));
  owner = (await signIn('owner@sharma-ca.test')).token;
  priya = (await signIn('priya@sharma-ca.test')).token;
  arjun = (await signIn('arjun@sharma-ca.test')).token;
});

it('uploads, opens, renames and moves files', async () => {
  const work = await folder(owner, 'Work');
  expect((await api('post', '/folders', owner, { name: 'work' })).body.details[0].path).toBe('name');
  expect((await api('post', '/folders', owner, { name: 'a/b' })).status).toBe(400);
  const file = (await upload(owner, 'Réport.pdf', work.id)).body.data;
  expect(file).toMatchObject({ name: 'Réport.pdf', type: 'application/pdf', size: PDF.length, access: 'edit' });
  expect((await upload(owner, 'Réport.pdf', work.id)).body.data.name).toBe('Réport (2).pdf');
  expect((await upload(owner, 'page.html', '', Buffer.from('<html>'))).body.code).toBe('BAD_FILE');
  expect((await upload(owner, 'fake.pdf', '', Buffer.from('<script>'))).body.code).toBe('BAD_FILE');
  expect((await upload(owner, 'list.csv', '', Buffer.from('a,b'))).status).toBe(201);

  const { url } = (await api('get', `/${file.id}/link`, owner)).body.data;
  const opened = await request(app).get(url);
  expect(opened.headers['content-disposition']).toMatch(/^inline/);
  expect((await request(app).get((await api('get', `/${file.id}/link?download=1`, owner)).body.data.url)).headers['content-disposition']).toMatch(/^attachment/);

  expect((await api('patch', `/${file.id}`, owner, { name: 'Audit 2026' })).body.data.name).toBe('Audit 2026.pdf');
  const deep = await folder(owner, 'Deep', work.id);
  await api('post', `/${file.id}/move`, owner, { parentId: deep.id });
  expect((await api('post', `/${work.id}/move`, owner, { parentId: deep.id })).body.details[0].message).toMatch(/inside itself/);
  const other = await folder(owner, 'Other');
  await api('post', `/${deep.id}/move`, owner, { parentId: other.id });
  const open = (await api('get', `?folder=${deep.id}`, owner)).body.data;
  expect(open.crumbs.map((c) => c.name)).toEqual(['Other']);
  expect(open.items.map((i) => i.name)).toEqual(['Audit 2026.pdf']);
  const [found] = (await api('get', '/search?q=audit', owner)).body.data;
  expect(found.folder.name).toBe('Deep');
  expect((await unscoped(() => DriveItem.findById(file.id))).path.map(String)).toEqual([other.id, deep.id]);
});

it('shows people only what is shared with them, and what they made', async () => {
  const top = await folder(owner, 'Firm');
  const inner = await folder(owner, 'Clients', top.id);
  const file = (await upload(owner, 'Plan.pdf', inner.id)).body.data;
  await folder(owner, 'Private');
  await folder(arjun, 'Arjun’s notes');
  expect(await names(arjun)).toEqual(['Arjun’s notes']);
  expect((await api('get', `/${file.id}/link`, arjun)).status).toBe(404);

  await share(inner.id, [{ to: 'user', refId: ids.arjun, access: 'view' }]);
  expect(await unscoped(() => Notification.countDocuments({ userId: ids.arjun, kind: 'fileShared' }))).toBe(1);
  expect(await names(arjun)).toEqual(['Arjun’s notes', 'Clients']);
  const seen = (await api('get', `?folder=${inner.id}`, arjun)).body.data;
  expect(seen).toMatchObject({ crumbs: [], canAdd: false, items: [{ name: 'Plan.pdf', access: 'view', canShare: false }] });
  expect(seen.items[0].shares).toBeUndefined();
  expect((await api('get', `?folder=${top.id}`, arjun)).status).toBe(404);
  expect((await api('get', '/search?q=plan', arjun)).body.data[0].folder.name).toBe('Clients');
  expect((await api('get', '/search?q=private', arjun)).body.data).toEqual([]);
  for (const [method, url, body] of [['patch', `/${file.id}`, { name: 'x' }], ['delete', `/${file.id}`], ['post', `/${file.id}/move`, {}]]) expect((await api(method, url, arjun, body)).body.code).toBe('VIEW_ONLY');
  expect((await upload(arjun, 'x.pdf', inner.id)).body.code).toBe('VIEW_ONLY');

  // The stronger of two shares counts, and it reaches everything inside.
  const { roleId } = await User.findById(ids.arjun);
  await share(top.id, [{ to: 'role', refId: String(roleId), access: 'edit' }]);
  expect((await upload(arjun, 'x.pdf', inner.id)).status).toBe(201);
  expect(await names(arjun)).toEqual(['Arjun’s notes', 'Firm']);
  await share(top.id, []);
  await share(inner.id, [{ to: 'everyone', access: 'view' }]);
  expect(await names(priya)).toEqual(['Clients']);
  expect((await share(inner.id, [], arjun)).status).toBe(403);
  expect((await share(inner.id, [{ to: 'user', refId: String(firm._id), access: 'view' }])).status).toBe(400);
  const other = (await signIn('owner@iyerpatel.test')).token;
  expect([403, 404]).toContain((await api('get', `/${file.id}/link`, other)).status);
});

it('keeps deleted things in the trash, then removes the files too', async () => {
  const top = await folder(owner, 'Old');
  const inner = await folder(owner, 'Inner', top.id);
  const file = (await upload(owner, 'a.pdf', inner.id)).body.data;
  await api('delete', `/${file.id}`, owner);
  await api('delete', `/${top.id}`, owner);
  expect(await names(owner)).toEqual([]);
  expect((await api('get', '/trash', owner)).body.data.map((i) => i.name)).toEqual(['Old', 'a.pdf']);
  expect((await api('get', `/${file.id}/link`, owner)).status).toBe(404);
  // Its folder is in the trash, so the file goes to the top.
  await api('post', `/${file.id}/restore`, owner);
  expect(await names(owner)).toEqual(['a.pdf']);
  await api('post', `/${top.id}/restore`, owner);
  expect(await names(owner, `?folder=${top.id}`)).toEqual(['Inner']);

  await api('post', `/${file.id}/move`, owner, { parentId: inner.id });
  await api('delete', `/${top.id}`, owner);
  expect((await api('delete', `/${top.id}/forever`, owner)).status).toBe(200);
  expect(await unscoped(() => Promise.all([DriveItem.countDocuments({}), StoredFile.countDocuments({ area: 'drive' })]))).toEqual([0, 0]);

  const again = (await upload(owner)).body.data;
  await api('delete', `/${again.id}`, owner);
  expect(await emptyTrash()).toEqual({ deleted: 0 });
  expect(await emptyTrash(new Date(Date.now() + 31 * 86_400_000))).toEqual({ deleted: 1 });
  expect(await unscoped(() => StoredFile.countDocuments({ area: 'drive' }))).toBe(0);
});

it('stops at the storage in the plan', async () => {
  await Company.updateOne({ _id: firm._id }, { 'limits.storageGb': 0.00000001 });
  expect((await upload(owner)).body.code).toBe('STORAGE_LIMIT');
});
