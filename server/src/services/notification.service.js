import { USER_STATUS } from '@capms/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Notification } from '../models/index.js';
import { emails } from './email.service.js';
import { firmSettings } from './firm.service.js';

/**
 * Tell people something: in their bell, and by email unless the firm or the person turned it off.
 * `people` is a user, a list of users, or nothing. `email(person)` sends a special email instead of
 * the plain one. Never throws: a message that fails must not undo what caused it.
 */
export async function notify(people, { kind, title, body = '', path = '', email }) {
  const to = [people].flat().filter((p) => p && p.status !== USER_STATUS.INACTIVE);
  if (!to.length) return;
  try {
    const { companyId } = to[0];
    await Notification.insertMany(to.map((p) => ({ companyId, userId: p._id, kind, title, body: body.slice(0, 300), path })));
    const { notifications } = await firmSettings(companyId);
    if (notifications[kind] === false) return;
    const send = email || ((p) => emails.notice({ to: p.email, name: p.name, title, lines: [body].filter(Boolean), link: `${env.CLIENT_URL}/${p.role}/${path}` }));
    const sent = await Promise.allSettled(to.filter((p) => p.emailNotifications !== false).map((p) => send(p)));
    sent.filter((r) => r.status === 'rejected').forEach((r) => logger.error({ err: r.reason, kind }, 'notification email failed'));
  } catch (err) {
    logger.error({ err, kind }, 'notification failed');
  }
}

const item = (n) => ({ id: String(n._id), kind: n.kind, title: n.title, body: n.body, path: n.path, read: Boolean(n.readAt), createdAt: n.createdAt });

export async function listNotifications(userId, { skip, limit }) {
  const [items, total, unread] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments({ userId }),
    Notification.countDocuments({ userId, readAt: null }),
  ]);
  return { items: items.map(item), total, unread };
}

/** Mark one message read, or all of them when `id` is missing. */
export const markRead = (userId, id) => Notification.updateMany({ userId, readAt: null, ...(id && { _id: id }) }, { readAt: new Date() });
