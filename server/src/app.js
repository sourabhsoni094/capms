import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import mongoSanitize from 'express-mongo-sanitize';
import helmet from 'helmet';
import hpp from 'hpp';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { contextMiddleware, settingsMiddleware } from './middlewares/context.js';
import { errorHandler, notFound } from './middlewares/error.js';
import { apiLimiter } from './middlewares/rateLimit.js';
import routes from './routes/index.js';
import webhookRoutes from './routes/webhook.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const origins = [env.CLIENT_URL, ...env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)];
  app.use(helmet());
  app.use(cors({ origin: origins, credentials: true }));
  app.use(compression());
  app.use(settingsMiddleware);
  // Webhooks need the raw body for signature checks, so they go before the JSON parser.
  app.use('/api/v1/webhooks', webhookRoutes);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(mongoSanitize());
  app.use(hpp());
  if (!env.isTest) app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/api/v1/health' } }));

  app.use('/api', apiLimiter);
  app.use('/api/v1', contextMiddleware, routes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
