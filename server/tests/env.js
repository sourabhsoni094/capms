import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-that-is-long-enough-123';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.LOG_LEVEL = 'silent';
process.env.BCRYPT_ROUNDS = '4';
process.env.CRON_SECRET = 'test-cron-secret-0123456789';
process.env.UPLOAD_DIR = path.join(os.tmpdir(), `capms-test-${process.pid}`);
