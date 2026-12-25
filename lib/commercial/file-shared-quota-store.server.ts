/**
 * Re-export: the file-backed durable store is implemented inside the
 * shared-quota boundary module so resolution, error types and the
 * fail-closed integration gate stay in one place without import cycles.
 * Local production-integration harness only — see the class documentation
 * in ./shared-quota-store.server.ts. Not a commercial production backend.
 */
export { FileSharedQuotaStore } from './shared-quota-store.server';
