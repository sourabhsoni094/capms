import { User } from '../models/index.js';
import * as auth from '../services/auth.service.js';
import { created, ok } from '../utils/response.js';
import { escapeRegex, pageMeta, parseListQuery } from '../utils/pagination.js';

/** List users of the current company (tenant plugin scopes the query automatically). */
export const list = async (req, res) => {
  const q = parseListQuery(req.query, { allowedSort: ['createdAt', 'name', 'email', 'status'], defaultSort: 'name' });
  const filter = {};
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(String(req.query.search).slice(0, 100)), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  const [items, total] = await Promise.all([
    User.find(filter).sort(q.sort).skip(q.skip).limit(q.limit),
    User.countDocuments(filter),
  ]);
  ok(res, items.map((u) => u.toSafeJSON()), { meta: pageMeta(q, total) });
};

export const invite = async (req, res) => created(res, await auth.inviteUser(req, req.body), 'Invitation sent');

export const resendInvite = async (req, res) => {
  await auth.resendInvite(req, req.params.id);
  ok(res, null, { message: 'Invitation re-sent' });
};
