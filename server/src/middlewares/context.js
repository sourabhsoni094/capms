import { requestContext } from '../config/context.js';

/** Opens a per-request async context. Must be mounted after body/cookie parsers. */
export function contextMiddleware(req, _res, next) {
  requestContext.run({}, next);
}
