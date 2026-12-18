import { requestContext } from '../config/context.js';
import { ensureSettings } from '../services/settings.service.js';

/** Opens a per-request async context. Must be mounted after body/cookie parsers. */
export function contextMiddleware(req, _res, next) {
  requestContext.run({}, next);
}

/** Keeps the settings snapshot fresh. Health checks skip it so they work while the DB is down. */
export function settingsMiddleware(req, _res, next) {
  if (req.path === '/api/v1/health') return next();
  ensureSettings().then(() => next(), next);
}
