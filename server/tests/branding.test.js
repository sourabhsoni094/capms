import fs from 'node:fs/promises';
import http from 'node:http';
import request from 'supertest';
import { contrastRatio, fillPlaceholders, hexToHsl, hslToHex, LETTER_TYPES, placeholderProblem } from '@capms/shared';
import { AuditLog, LetterTemplate, Role, Setting, User } from '../src/models/index.js';
import { DEFAULT_LETTERS } from '../src/services/letterDefaults.js';
import { loadSettings, settings } from '../src/services/settings.service.js';
import { contentDisposition } from '../src/services/storage/disposition.js';
import { storage } from '../src/services/storage.service.js';
import { cleanLetterHtml } from '../src/utils/letterHtml.js';
import { app, bearer, outbox, resetData, setupDb, signIn, teardownDb } from './helpers.js';

const api = (method, path, token) => request(app)[method](`/api/v1${path}`).set(bearer(token));
const publicBranding = async () => (await request(app).get('/api/v1/settings/public')).body.data.branding;
const exists = async (key) => {
  const stream = await storage.get(key);
  stream?.destroy();
  return Boolean(stream);
};

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const ICO = Buffer.from('000001000100', 'hex');
const LOCAL = { driver: 'local', endpoint: '', region: 'ap-south-1', bucket: '', accessKeyId: '', forcePathStyle: false };

let admin;
const put = (section, body, token = admin.token) => api('put', `/admin/settings/${section}`, token).send(body);
const upload = (slot, buffer, name = 'logo.png', token = admin.token) => api('post', `/admin/settings/branding/${slot}`, token).attach('file', buffer, name);

async function staffWith(permissions) {
  const role = await Role.create({ name: 'Settings', scope: 'platform', permissions });
  await User.create({ name: 'Staff', email: 'staff@capms.local', password: 'Str0ng@Pass', role: 'admin', roleId: role._id, emailVerified: true });
  return (await signIn('staff@capms.local', 'Str0ng@Pass')).token;
}

beforeAll(setupDb);
afterAll(async () => {
  await teardownDb();
  await fs.rm(process.env.UPLOAD_DIR, { recursive: true, force: true });
});
beforeEach(async () => {
  await resetData();
  admin = await signIn('admin@capms.local', 'Admin@12345');
});

describe('brand colour and footer', () => {
  it('converts colours both ways', () => {
    expect(hexToHsl('#2563eb')).toEqual({ h: 221, s: 83, l: 53 });
    expect(hexToHsl('#777777')).toEqual({ h: 0, s: 0, l: 47 });
    expect(contrastRatio(hslToHex(hexToHsl('#15803d')), '#15803d')).toBeLessThan(1.05);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
  });

  it('applies to the public settings and emails, and refuses unreadable colours', async () => {
    expect((await put('branding', { primaryColor: '#FDE047', footerText: '' })).status).toBe(400);
    expect((await put('branding', { primaryColor: 'red;}', footerText: '' })).status).toBe(400);
    expect((await put('branding', { primaryColor: '#15803D', footerText: 'Hub <b>Pvt</b> Ltd' })).status).toBe(200);
    expect(await publicBranding()).toEqual({ primaryColor: '#15803d', footerText: 'Hub <b>Pvt</b> Ltd', logoLight: null, logoDark: null, favicon: null, loginImage: null });

    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'owner@sharma-ca.test' });
    expect(outbox.at(-1).html).toContain('background:#15803d');
    expect(outbox.at(-1).html).toContain('Hub &lt;b&gt;Pvt&lt;/b&gt; Ltd');
  });
});

describe('brand images', () => {
  it('uploads, serves publicly, replaces and removes', async () => {
    const res = await upload('logoLight', PNG);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('branding/logoLight/'); // storage keys stay private
    const first = settings().branding.logoLight.key;
    const { logoLight } = await publicBranding();

    const img = await request(app).get(`/api/v1${logoLight}`);
    expect(img.status).toBe(200);
    expect(img.body.equals(PNG)).toBe(true);
    expect(img.headers).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'cross-origin' });
    expect(img.headers['cache-control']).toContain('immutable');
    expect(img.headers['content-security-policy']).toContain('sandbox');
    expect((await request(app).get('/api/v1/settings/branding/logoLight?v=old')).headers['cache-control']).toBe('no-cache');

    await upload('logoLight', PNG);
    expect((await publicBranding()).logoLight).not.toBe(logoLight);
    expect(await exists(first)).toBe(false);
    const second = settings().branding.logoLight.key;
    expect(await exists(second)).toBe(true);

    expect((await api('delete', '/admin/settings/branding/logoLight', admin.token)).status).toBe(200);
    expect((await publicBranding()).logoLight).toBeNull();
    expect(await exists(second)).toBe(false);
    expect((await request(app).get(`/api/v1${logoLight}`)).status).toBe(404);
    expect(await AuditLog.countDocuments({ action: 'settings.updated', 'meta.image': 'logoLight' })).toBe(3);
  });

  it('keeps images when the colour is saved', async () => {
    await upload('favicon', ICO, 'favicon.ico');
    await put('branding', { primaryColor: '#15803d', footerText: '' });
    expect((await publicBranding()).favicon).toMatch(/^\/settings\/branding\/favicon\?v=/);
  });

  it('judges files by content and size', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await upload('logoLight', svg)).body.code).toBe('BAD_IMAGE'); // named logo.png
    expect((await upload('logoLight', ICO, 'a.ico')).body.code).toBe('BAD_IMAGE'); // only for the tab icon
    expect((await upload('logoLight', Buffer.alloc(0))).body.code).toBe('BAD_IMAGE');
    const big = await upload('favicon', Buffer.concat([PNG, Buffer.alloc(300 * 1024)]));
    expect([big.status, big.body.code, big.body.message]).toEqual([413, 'FILE_TOO_BIG', 'The file is too big. The limit is 256 KB']);
    expect((await api('post', '/admin/settings/branding/logoLight', admin.token)).body.code).toBe('NO_FILE');
    expect((await upload('nope', PNG)).status).toBe(404);
    expect((await request(app).get('/api/v1/settings/branding/constructor')).status).toBe(404);
    expect(await Setting.countDocuments({ section: 'branding' })).toBe(0);
  });

  it('needs edit permission; another instance with old settings still finds the new image', async () => {
    const viewer = await staffWith(['system_settings.view']);
    expect((await upload('logoLight', PNG, 'a.png', viewer)).status).toBe(403);
    expect((await api('delete', '/admin/settings/branding/logoLight', viewer)).status).toBe(403);

    await upload('logoLight', PNG);
    const real = settings().branding.logoLight;
    settings().branding.logoLight = { key: 'branding/logoLight/gone.png', type: 'image/png' };
    expect((await request(app).get('/api/v1/settings/branding/logoLight')).status).toBe(200);
    expect(settings().branding.logoLight).toEqual(real);
  });
});

describe('signed links (local storage)', () => {
  const key = 'test/doc';
  const open = (url) => request(app).get(url);

  it('serve the file without signing in until they expire, and cannot be altered', async () => {
    await storage.put(key, Buffer.from('hello'), { type: 'text/plain' });
    const url = await storage.signedUrl(key, { name: 'मेरी "file".txt', type: 'text/plain', inline: true });
    const res = await open(url);
    expect([res.status, res.text]).toEqual([200, 'hello']);
    expect(res.headers['content-disposition']).toMatch(/^inline; filename="____ _file_.txt"; filename\*=UTF-8''%E0/);

    const [payload, mac] = url.split('/').at(-1).split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), key: 'branding/x' })).toString('base64url');
    expect((await open(`/api/v1/files/${forged}.${mac}`)).status).toBe(403);
    expect((await open('/api/v1/files/junk')).status).toBe(403);
    expect((await open(await storage.signedUrl(key, { name: 'a', type: 'text/plain', seconds: -1 }))).body.code).toBe('LINK_EXPIRED');
    expect((await open(await storage.signedUrl('test/missing', { name: 'a', type: 'text/plain' }))).status).toBe(404);
  });

  it('never shows web pages inline and never leaves the upload folder', async () => {
    expect(contentDisposition('a.html', 'text/html', true)).toMatch(/^attachment/);
    await expect(storage.put('../outside.txt', Buffer.from('x'), { type: 'text/plain' })).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
    await expect(storage.get('../package.json')).rejects.toMatchObject({ code: 'STORAGE_FAILED' });
  });
});

describe('S3-compatible storage', () => {
  let server;
  let s3;
  const objects = new Map();
  const seen = [];

  beforeAll(async () => {
    // Just enough S3: path-style PUT/GET/DELETE in one bucket, header- or link-signed.
    server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://s3');
      const [, bucket, ...rest] = url.pathname.split('/');
      const key = rest.join('/');
      seen.push({ method: req.method, auth: req.headers.authorization || '', signedLink: url.searchParams.has('X-Amz-Signature') });
      const fail = (status, code) => res.writeHead(status, { 'Content-Type': 'application/xml' }).end(`<Error><Code>${code}</Code><Message>${code}</Message></Error>`);
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (!seen.at(-1).auth && !seen.at(-1).signedLink) return fail(403, 'AccessDenied');
        if (bucket !== 'capms') return fail(404, 'NoSuchBucket');
        if (req.method === 'PUT') objects.set(key, Buffer.concat(chunks));
        if (req.method === 'DELETE') objects.delete(key);
        if (req.method === 'GET') return objects.has(key) ? res.end(objects.get(key)) : fail(404, 'NoSuchKey');
        return res.writeHead(req.method === 'DELETE' ? 204 : 200).end();
      });
    });
    await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
    s3 = {
      driver: 's3', endpoint: `http://127.0.0.1:${server.address().port}`, region: 'auto', bucket: 'capms',
      accessKeyId: 'AKTEST', secretAccessKey: 's3-S3cret', forcePathStyle: true,
    };
  });
  beforeEach(() => {
    objects.clear();
    seen.length = 0;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => { server.close(r); });
  });

  it('stores, serves and deletes files in the bucket', async () => {
    expect((await put('storage', s3)).status).toBe(200);
    await upload('logoLight', PNG);
    expect([...objects.values()].map((b) => b.equals(PNG))).toEqual([true]);
    expect(seen[0].auth).toContain('Credential=AKTEST/');
    const img = await request(app).get(`/api/v1${(await publicBranding()).logoLight}`);
    expect(img.body.equals(PNG)).toBe(true);
    await api('delete', '/admin/settings/branding/logoLight', admin.token);
    expect(objects.size).toBe(0);
    expect(await storage.get('branding/none')).toBeNull();
  });

  it('tests the connection, download links included, and explains failures', async () => {
    const test = () => api('post', '/admin/settings/storage/test', admin.token);
    expect((await test()).status).toBe(200); // local
    await put('storage', s3);
    expect((await test()).body.message).toBe('File storage works');
    expect(seen.some((r) => r.signedLink)).toBe(true);
    expect(objects.size).toBe(0);
    await put('storage', { ...s3, bucket: 'other' });
    const bad = await test();
    expect([bad.status, bad.body.message]).toEqual([400, 'File storage does not work: the bucket does not exist']);
  });

  it('never returns or stores the secret in the open, and asks for it again when the target changes', async () => {
    const res = await put('storage', s3);
    expect(res.body.data.sections.storage.values).toMatchObject({ bucket: 'capms', secretAccessKeySet: true });
    expect(JSON.stringify(res.body)).not.toContain('s3-S3cret');
    expect(JSON.stringify(await Setting.find({ section: 'storage' }).lean())).not.toContain('s3-S3cret');
    const { secretAccessKey, ...noSecret } = s3;
    expect(secretAccessKey).toBeTruthy();
    expect((await put('storage', { ...noSecret, bucket: 'capms-2' })).status).toBe(200);
    expect((await put('storage', { ...noSecret, endpoint: 'http://evil.test' })).body.details[0].path).toBe('secretAccessKey');
    expect((await put('storage', { ...LOCAL, driver: 's3' })).status).toBe(400);
  });

  it('will not strand existing files when the location changes', async () => {
    await upload('logoLight', PNG);
    const blocked = await put('storage', s3);
    expect([blocked.status, blocked.body.code]).toEqual([409, 'FILES_NOT_MOVED']);
    expect((await put('storage', { ...s3, filesMoved: true })).status).toBe(200);
    expect((await Setting.findOne({ section: 'storage' }).lean()).values).not.toHaveProperty('filesMoved');
  });

  it('is for the super admin only', async () => {
    const staff = await staffWith(['system_settings.view', 'system_settings.edit']);
    expect((await put('storage', s3, staff)).body.code).toBe('SUPER_ADMIN_ONLY');
    expect((await api('post', '/admin/settings/storage/test', staff)).body.code).toBe('SUPER_ADMIN_ONLY');
    expect((await put('branding', { primaryColor: '#15803d', footerText: '' }, staff)).status).toBe(200);
  });

  it('reports an outage without losing the current image', async () => {
    await put('storage', s3);
    await upload('logoLight', PNG);
    const before = settings().branding.logoLight;
    settings().storage.bucket = 'other';
    await Setting.updateOne({ section: 'storage' }, { 'values.bucket': 'other' });
    const res = await upload('logoLight', PNG);
    expect([res.status, res.body.code]).toEqual([502, 'STORAGE_FAILED']);
    await loadSettings();
    expect(settings().branding.logoLight).toEqual(before);
  });
});

describe('letter cleaning', () => {
  it('keeps simple formatting and drops everything else', () => {
    expect(cleanLetterHtml('<p style="color:red; text-align: center">Hi <b>A</b> &amp; <i>B</i><br></p><hr>')).toBe('<p style="text-align: center">Hi <strong>A</strong> &amp; <em>B</em><br></p><hr>');
    expect(cleanLetterHtml('<p onclick="x()">a<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">b</a></p>')).toBe('<p>ab</p>');
    expect(cleanLetterHtml('<svg><style><p>x</p></style></svg><noscript><p title="</noscript><img src=x onerror=alert(1)>">')).not.toMatch(/<(?!\/?(p|br|hr)\b)/);
    expect(cleanLetterHtml('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(cleanLetterHtml('<p>open <strong>tags')).toBe('<p>open <strong>tags</strong></p>');
  });

  it('checks and fills placeholders', () => {
    expect(placeholderProblem('<p>{employee_name} {date}</p>')).toBeNull();
    expect(placeholderProblem('<p>{employe_name}</p>')).toBe('{employe_name} is not a known placeholder');
    expect(placeholderProblem('<p>{employee<strong>_name}</strong></p>')).toMatch(/partly formatted/);
    expect(fillPlaceholders('<p>{employee_name} {salary}</p>', { employee_name: '<b>X</b>' })).toBe('<p>&lt;b&gt;X&lt;/b&gt; {salary}</p>');
  });

  it('ships defaults that pass their own rules unchanged', () => {
    expect(Object.keys(DEFAULT_LETTERS)).toEqual(Object.keys(LETTER_TYPES));
    for (const { body } of Object.values(DEFAULT_LETTERS)) {
      expect(cleanLetterHtml(body)).toBe(body);
      expect(placeholderProblem(body)).toBeNull();
    }
  });
});

describe('letter templates', () => {
  const save = (type, body, token = admin.token) => api('put', `/admin/letter-templates/${type}`, token).send(body);
  const offerOf = (res) => res.body.data.find((t) => t.type === 'offer');

  it('starts with defaults, saves cleaned edits and resets', async () => {
    const list = await api('get', '/admin/letter-templates', admin.token);
    expect(list.body.data.map((t) => [t.type, t.isDefault])).toEqual([['offer', true], ['joining', true], ['experience', true], ['noc', true]]);

    const saved = await save('offer', { title: 'Our offer', body: '<p>Dear {employee_name}<script>x</script></p>' });
    expect(offerOf(saved)).toMatchObject({ title: 'Our offer', body: '<p>Dear {employee_name}</p>', isDefault: false, updatedBy: 'Platform Admin' });
    await save('offer', { title: 'Our offer 2', body: '<p>Hi</p>' });
    expect(await LetterTemplate.countDocuments()).toBe(1);

    const reset = await api('delete', '/admin/letter-templates/offer', admin.token);
    expect(offerOf(reset)).toMatchObject({ ...DEFAULT_LETTERS.offer, isDefault: true });
    expect(await AuditLog.countDocuments({ action: /^letter_template/ })).toBe(3);
  });

  it('rejects bad input and missing permission', async () => {
    const details = async (body) => (await save('offer', { title: 'Offer', ...body })).body.details?.[0].path;
    expect(await details({ body: '<p> &nbsp;<br></p>' })).toBe('body');
    expect(await details({ body: '<p>{salry}</p>' })).toBe('body');
    expect(await details({ body: '<p>x</p>', title: 'Offer {nme}' })).toBe('title');
    expect((await save('warning', { title: 'Offer', body: '<p>x</p>' })).status).toBe(400);
    const viewer = await staffWith(['system_settings.view']);
    expect((await api('get', '/admin/letter-templates', viewer)).status).toBe(200);
    expect((await save('offer', { title: 'Offer', body: '<p>x</p>' }, viewer)).status).toBe(403);
    const owner = await signIn('owner@sharma-ca.test');
    expect((await api('get', '/admin/letter-templates', owner.token)).status).toBe(403);
  });
});
