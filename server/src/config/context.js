import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request context. The tenant plugin reads `companyId` from here so that every
 * query on a tenant-owned model is automatically scoped - controllers never pass it.
 */
const storage = new AsyncLocalStorage();

/**
 * Run fn inside `store` and settle its result *inside* the context. Mongoose queries are
 * lazy thenables that execute (and fire their tenant hooks) only when awaited, so a bare
 * `storage.run(store, () => Model.find())` would run the query after the context exits.
 */
function runIn(store, fn) {
  return storage.run(store, async () => {
    const result = fn();
    if (result && typeof result.exec === 'function') return result.exec();
    return await result;
  });
}

export const requestContext = {
  run(store, fn) {
    return storage.run(store, fn);
  },
  get() {
    return storage.getStore();
  },
  /** Run fn with tenant scoping disabled (system jobs, seed, cross-tenant admin reports). */
  runUnscoped(fn) {
    return runIn({ bypassTenant: true }, fn);
  },
  /** Run fn scoped to one tenant (jobs that act on behalf of a company). */
  runAsTenant(companyId, fn) {
    return runIn({ companyId: String(companyId) }, fn);
  },
};
