import { AuditLog } from '../models/index.js';
import { logger } from '../config/logger.js';
import { clientIp, userAgent } from '../utils/request.js';

/** { field: { from, to } } for the listed fields that differ. Put it in an entry's meta.changes. */
export function changesBetween(before, after, fields) {
  const plain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  return Object.fromEntries(
    fields
      .map((f) => [f, { from: plain(before[f]), to: plain(after[f]) }])
      .filter(([, c]) => JSON.stringify(c.from) !== JSON.stringify(c.to)),
  );
}

/** Record a sensitive action. Never throws - auditing must not break the request. */
export async function audit(req, action, { entity, entityId, meta, actor, companyId } = {}) {
  try {
    const u = actor || req?.user;
    await AuditLog.create({
      companyId: companyId ?? u?.companyId ?? null,
      actorId: u?._id ?? u?.id ?? null,
      actorRole: u?.role,
      impersonatedBy: req?.auth?.impersonatedBy ?? null,
      action,
      entity,
      entityId,
      meta,
      ip: req ? clientIp(req) : undefined,
      userAgent: req ? userAgent(req) : undefined,
    });
  } catch (err) {
    logger.error({ err, action }, 'Failed to write audit log');
  }
}
