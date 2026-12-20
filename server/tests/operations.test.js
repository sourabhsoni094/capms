import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { createAdmin } from '../src/createAdmin.js';
import { callerKey } from '../src/middlewares/rateLimit.js';
import { User } from '../src/models/index.js';
import { signAccessToken } from '../src/services/token.service.js';
import { app, resetData, setupDb, signIn, teardownDb } from './helpers.js';

beforeAll(async () => {
  await setupDb();
  await resetData();
});
afterAll(teardownDb);

it('makes the first admin with a link to set the password', async () => {
  const link = await createAdmin('First Admin', 'First@Example.com');
  const token = new URL(link).searchParams.get('token');
  const set = await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'Strong@Pass123', confirmPassword: 'Strong@Pass123' });
  expect(set.status).toBe(200);
  expect((await signIn('first@example.com', 'Strong@Pass123')).data.user.role).toBe('admin');
  expect(await createAdmin('First Admin', 'first@example.com')).toContain('token=');
  await expect(createAdmin('X Y', 'owner@sharma-ca.test')).rejects.toThrow(/already/);
  await expect(createAdmin('', 'nope')).rejects.toThrow();
});

it('counts requests per person, and made-up tokens per address', async () => {
  const user = await User.findOne({ email: 'priya@sharma-ca.test' });
  const key = (token) => callerKey({ ip: '1.2.3.4', get: () => `Bearer ${token}` });
  expect(key(signAccessToken(user))).toBe(`user:${user._id}`);
  expect(key(jwt.sign({ sub: 'x' }, 'another-secret'))).toBe('ip:1.2.3.4');
});

it('reports when the database is gone', async () => {
  expect((await request(app).get('/api/v1/health')).status).toBe(200);
  Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
  expect((await request(app).get('/api/v1/health')).status).toBe(503);
  delete mongoose.connection.readyState; // back to the real getter
});
