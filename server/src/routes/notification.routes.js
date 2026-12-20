import { Router } from 'express';
import { z } from 'zod';
import { authenticate, forbidWhileImpersonating } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { listNotifications, markRead } from '../services/notification.service.js';
import { asyncHandler as h } from '../utils/asyncHandler.js';
import { pageMeta, parseListQuery } from '../utils/pagination.js';
import { ok } from '../utils/response.js';

const r = Router();
r.use(authenticate);

const list = async (req, res) => {
  const q = parseListQuery(req.query);
  const { items, total, unread } = await listNotifications(req.user._id, q);
  ok(res, items, { meta: { ...pageMeta(q, total), unread } });
};
const read = async (req, res) => {
  await markRead(req.user._id, req.body.id);
  ok(res);
};
const savePreferences = async (req, res) => {
  req.user.emailNotifications = req.body.email;
  await req.user.save();
  ok(res, req.user.toSafeJSON(), { message: 'Saved' });
};

r.get('/', h(list));
r.post('/read', forbidWhileImpersonating, validate({ body: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i).optional() }) }), h(read));
r.put('/preferences', forbidWhileImpersonating, validate({ body: z.object({ email: z.boolean() }) }), h(savePreferences));

export default r;
