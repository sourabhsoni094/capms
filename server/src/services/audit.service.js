import { AuditLog } from '../models/index.js';
import { logger } from '../config/logger.js';
import { clientIp, userAgent } from '../utils/request.js';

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
