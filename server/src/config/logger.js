import pino from 'pino';
import { env } from './env.js';

const usePretty = !env.isProd && !env.isTest;

export const logger = pino({
  level: env.LOG_LEVEL || (env.isTest ? 'silent' : env.isProd ? 'info' : 'debug'),
  redact: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'],
  ...(usePretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}),
});
