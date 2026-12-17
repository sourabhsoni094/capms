/** Consistent API response shape: { success, data, message, meta } */
export function ok(res, data = null, { message = 'OK', meta, status = 200 } = {}) {
  const body = { success: true, data, message };
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}

export function created(res, data, message = 'Created') {
  return ok(res, data, { message, status: 201 });
}
