import mongoose from 'mongoose';
import request from 'supertest';
import { OneTimeToken } from '../src/models/index.js';
import { app, requestContext, resetData, setupDb, teardownDb } from './helpers.js';

const unscoped = (fn) => requestContext.runUnscoped(fn);
const DAY = 86_400_000;
const run = (auth) => {
  const req = request(app).get('/api/v1/cron/daily');
  return auth === undefined ? req : req.set('Authorization', auth);
};

beforeAll(setupDb);
afterAll(teardownDb);
beforeEach(resetData);

describe('GET /cron/daily (Vercel Cron)', () => {
  it('refuses a missing or wrong secret', async () => {
    expect((await run()).status).toBe(401);
    expect((await run('Bearer wrong-secret')).status).toBe(401);
    expect((await run(process.env.CRON_SECRET)).status).toBe(401); // "Bearer " is required
  });

  it('runs every job and reports each one', async () => {
    const userId = new mongoose.Types.ObjectId();
    const old = new Date(Date.now() - 2 * DAY);
    await unscoped(() =>
      OneTimeToken.create([
        { userId, type: 'invite', tokenHash: 'used-long-ago', expiresAt: new Date(Date.now() + DAY), usedAt: old },
        { userId, type: 'invite', tokenHash: 'still-open', expiresAt: new Date(Date.now() + DAY) },
      ]),
    );

    const res = await run(`Bearer ${process.env.CRON_SECRET}`);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data)).toEqual([
      'billing', 'autoClockOut', 'leaveYears', 'driveTrash', 'repeatTasks', 'taskReminders', 'invoiceReminders', 'tokenCleanup',
    ]);
    for (const result of Object.values(res.body.data)) expect(result?.failed).toBeUndefined();
    expect(res.body.data.tokenCleanup).toEqual({ deleted: 1 });
    expect(await unscoped(() => OneTimeToken.exists({ tokenHash: 'still-open' }))).toBeTruthy();
  });
});
