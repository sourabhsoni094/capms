import mongoose from 'mongoose';
import { requestContext } from '../../config/context.js';

const QUERY_HOOKS = [
  'countDocuments',
  'distinct',
  'find',
  'findOne',
  'findOneAndDelete',
  'findOneAndReplace',
  'findOneAndUpdate',
  'deleteOne',
  'deleteMany',
  'replaceOne',
  'updateOne',
  'updateMany',
];

class TenantContextError extends Error {
  constructor(model) {
    super(`Tenant context missing for ${model} query`);
    this.statusCode = 500;
  }
}

/**
 * Resolve the companyId that must scope this operation.
 * - bypassTenant (admin, jobs, seed): no scoping -> returns null.
 * - companyId in context: scope to it.
 * - otherwise: required models fail closed; optional models are unscoped.
 */
function resolveScope(modelName, required) {
  const ctx = requestContext.get();
  if (ctx?.bypassTenant) return null;
  if (ctx?.companyId) return ctx.companyId;
  if (required) throw new TenantContextError(modelName);
  return null;
}

/**
 * Tenant isolation plugin. Adds `companyId` and transparently scopes every query,
 * aggregate, insert and save to the companyId of the current request context.
 * A companyId supplied by the client in a filter is overwritten, never trusted.
 *
 * @param {{ required?: boolean }} options  required=false for models that also hold
 *        platform-level rows (users, roles) and are queried before a tenant is known (login).
 */
export function tenantPlugin(schema, { required = true } = {}) {
  schema.add({
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      index: true,
      required: required ? [true, 'companyId is required'] : false,
      immutable: true,
    },
  });

  schema.pre(QUERY_HOOKS, function scopeQuery() {
    const companyId = resolveScope(this.model.modelName, required);
    if (companyId) this.where({ companyId });
  });

  schema.pre('aggregate', function scopeAggregate() {
    const companyId = resolveScope(this._model?.modelName || 'aggregate', required);
    if (companyId) {
      this.pipeline().unshift({ $match: { companyId: new mongoose.Types.ObjectId(companyId) } });
    }
  });

  // 'validate' runs before 'save', so companyId is stamped before the required check.
  schema.pre('validate', function scopeSave() {
    const ctx = requestContext.get();
    if (ctx?.bypassTenant || !ctx?.companyId) {
      if (required && !this.companyId && !ctx?.bypassTenant) {
        throw new TenantContextError(this.constructor.modelName);
      }
      return;
    }
    if (!this.companyId) this.companyId = ctx.companyId;
    else if (String(this.companyId) !== String(ctx.companyId)) {
      const err = new Error('Cross-tenant write blocked');
      err.statusCode = 403;
      throw err;
    }
  });

  schema.pre('insertMany', function scopeInsertMany(next, docs) {
    const ctx = requestContext.get();
    if (ctx?.companyId && !ctx.bypassTenant) {
      for (const d of docs) d.companyId = ctx.companyId;
    }
    next();
  });
}
