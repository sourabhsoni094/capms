import request from 'supertest';
import { Company, EmployeeProfile, Letter, Notification, Role, User } from '../src/models/index.js';
import { drawHtml } from '../src/utils/htmlPdf.js';
import { renderPdf } from '../src/utils/pdf.js';
import { app, bearer, outbox, requestContext, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const api = (method, url, token, body) => request(app)[method](`/api/v1/letters${url}`).set(bearer(token)).send(body);
let arjun;
let owner;
let staff;

const make = async (over) => {
  const { title, body } = (await api('get', `/draft?userId=${arjun._id}&type=joining`, owner)).body.data;
  return api('post', '', owner, { userId: String(arjun._id), type: 'joining', title, body, ...over });
};

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(async () => {
  await resetData();
  await unscoped(() => Letter.deleteMany({}));
  arjun = await User.findOne({ email: 'arjun@sharma-ca.test' });
  owner = (await signIn('owner@sharma-ca.test')).token;
  staff = (await signIn('arjun@sharma-ca.test')).token;
});

it('fills in a letter from the employee’s record and says what is missing', async () => {
  const draft = async (type) => (await api('get', `/draft?userId=${arjun._id}&type=${type}`, owner)).body.data;
  await unscoped(() => EmployeeProfile.updateOne({ userId: arjun._id }, { joiningDate: '2025-06-01', leavingDate: '', 'pay.annualCtc': 360000 }));
  const offer = await draft('offer');
  expect(offer.missing).toEqual([]);
  expect(offer.body).toMatch(/Arjun.*INR 3,60,000 per year/s);
  expect(offer.body).not.toMatch(/\{/);
  const experience = await draft('experience');
  expect(experience.missing).toEqual([{ key: 'last_working_date', label: 'Last working date' }]);
  const refused = await api('post', '', owner, { userId: String(arjun._id), type: 'experience', title: experience.title, body: experience.body });
  expect(refused.body.details[0]).toMatchObject({ path: 'body', message: expect.stringContaining('{last_working_date}') });
  expect(await draft('poem')).toBeNull();

  // Without access to pay, the salary is left open.
  const priya = await User.findOne({ email: 'priya@sharma-ca.test' });
  const role = await Role.findById(priya.roleId).lean();
  await unscoped(() => Role.collection.updateOne({ _id: role._id }, { $set: { permissions: ['letters.generate'] } }));
  const manager = (await signIn('priya@sharma-ca.test')).token;
  expect((await api('get', `/draft?userId=${arjun._id}&type=offer`, manager)).body.data.missing.map((m) => m.key)).toEqual(['salary']);
});

it('shows the employee a letter once it is sent, and fixes its words', async () => {
  const made = await make({ body: '<p>Hello <strong>Arjun</strong></p><script>alert(1)</script>' });
  expect(made.status).toBe(201);
  const { id, body } = made.body.data;
  expect(body).toBe('<p>Hello <strong>Arjun</strong></p>');
  expect((await api('get', '/mine', staff)).body.data).toEqual([]);
  expect((await api('get', `/${id}`, staff)).status).toBe(404);
  expect((await api('get', '', staff)).status).toBe(403);
  expect((await api('put', `/${id}`, owner, { title: 'Welcome', body: '<p>Welcome aboard</p>' })).body.data.title).toBe('Welcome');

  expect((await api('post', `/${id}/send`, owner, { to: 'personal' })).body.details[0].path).toBe('to');
  outbox.length = 0;
  expect((await api('post', `/${id}/send`, owner, { to: 'signIn' })).body.data.sentTo).toBe(arjun.email);
  expect(outbox).toHaveLength(1);
  expect(outbox[0].attachments[0].filename).toMatch(/^Joining-letter-Arjun.*\.pdf$/);
  expect(await unscoped(() => Notification.countDocuments({ userId: arjun._id, kind: 'letterSent' }))).toBe(1);

  expect((await api('get', '/mine', staff)).body.data.map((l) => l.title)).toEqual(['Welcome']);
  expect((await api('get', `/${id}`, staff)).body.data.emails).toBeUndefined();
  const pdf = await api('get', `/${id}/pdf`, staff).responseType('blob');
  expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  expect((await api('put', `/${id}`, owner, { title: 'Changed', body: '<p>x</p>' })).body.code).toBe('LETTER_SENT');
  const other = (await signIn('neha@sharma-ca.test')).token;
  expect((await api('get', `/${id}/pdf`, other)).status).toBe(404);
  expect((await api('delete', `/${id}`, staff)).status).toBe(403);
  expect((await api('delete', `/${id}`, owner)).status).toBe(200);
});

it('lists letters by employee and type, within the firm', async () => {
  await make();
  await make({ type: 'noc' });
  const list = async (query, token = owner) => (await api('get', query, token)).body;
  expect((await list('')).meta.total).toBe(2);
  expect((await list(`?type=noc&userId=${arjun._id}`)).data).toHaveLength(1);
  const firm = await Company.findOne({ name: 'Iyer Patel & Co' });
  await Company.updateOne({ _id: firm._id }, { $addToSet: { modules: 'letters' } });
  const other = (await signIn('owner@iyerpatel.test')).token;
  expect((await list('', other)).data || []).toEqual([]);
});

it('draws long formatted letters over several pages', async () => {
  let pages = 0;
  const html = `<h1 style="text-align: center">Title</h1><ol><li><p>One <em>two</em> <u>three</u></p></li><li><p>${'x'.repeat(400)}</p></li></ol><blockquote><p>Quote ₹500</p></blockquote><hr>${'<p style="text-align: right">Some text &amp; more <strong>text</strong><br>on two lines</p>'.repeat(40)}`;
  await renderPdf({ title: 't', author: 'a' }, (doc) => {
    expect(drawHtml(doc, html, 50)).toBeGreaterThan(50);
    pages = doc.bufferedPageRange().count;
  });
  expect(pages).toBe(3);
});
