import { ApiError } from '../utils/ApiError.js';

/** validate({ body: schema, query: schema, params: schema }) - replaces each part with parsed data. */
export const validate = (schemas) => (req, _res, next) => {
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
      return next(ApiError.badRequest(details[0]?.message || 'Validation failed', { code: 'VALIDATION_ERROR', details }));
    }
    if (part === 'query') {
      // req.query is a getter in some Express versions; mutate in place.
      Object.keys(req.query).forEach((k) => delete req.query[k]);
      Object.assign(req.query, result.data);
    } else {
      req[part] = result.data;
    }
  }
  next();
};
