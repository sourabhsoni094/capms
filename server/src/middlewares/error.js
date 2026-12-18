import mongoose from 'mongoose';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';

export function notFound(req, res) {
  res.status(404).json({ success: false, data: null, message: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, req, res, _next) {
  let status = err.statusCode || err.status || 500;
  let message = err.message || 'Internal server error';
  let code = err.code && typeof err.code === 'string' ? err.code : undefined;
  let details = err.details;

  if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    code = 'VALIDATION_ERROR';
    details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    message = details[0]?.message || 'Validation failed';
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    code = 'INVALID_ID';
    message = `Invalid ${err.path}`;
  } else if (err.code === 11000) {
    status = 409;
    code = 'DUPLICATE';
    message = `Duplicate value for ${Object.keys(err.keyValue || {}).join(', ') || 'field'}`;
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Malformed JSON body';
  }

  // Deliberate 5xx (maintenance, gateway down) carry a message meant for the user.
  if (status >= 500 && !err.isOperational) {
    logger.error({ err, path: req.originalUrl }, 'Unhandled error');
    if (env.isProd) message = 'Internal server error';
  }

  res.status(status).json({ success: false, data: null, message, ...(code && { code }), ...(details && { details }) });
}
