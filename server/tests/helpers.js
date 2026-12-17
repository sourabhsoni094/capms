import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { requestContext } from '../src/config/context.js';
import { seed, DEMO_PASSWORD } from '../src/seed/seed.js';
import { outbox } from '../src/services/email.service.js';

let mongod;

export async function setupDb() {
  mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
  await mongoose.connect(mongod.getUri('capms-test'));
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
}

export async function teardownDb() {
  await mongoose.disconnect();
  await mongod?.stop();
}

export async function resetData() {
  outbox.length = 0;
  await seed();
}

export const app = createApp();
export { DEMO_PASSWORD, outbox, requestContext };

/** Sign in and return { agent, token, body }. The agent keeps the refresh cookie. */
export async function signIn(email, password = DEMO_PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email, password });
  return { agent, res, token: res.body?.data?.accessToken, data: res.body?.data };
}

export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/** Pull the token query param out of the last email sent to `to`. */
export function tokenFromEmail(to) {
  const mail = [...outbox].reverse().find((m) => m.to === to);
  if (!mail) throw new Error(`No email sent to ${to}`);
  const match = mail.text.match(/token=([^\s&]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function otpFromEmail(to) {
  const mail = [...outbox].reverse().find((m) => m.to === to);
  return mail?.text.match(/\b(\d{6})\b/)?.[1];
}
