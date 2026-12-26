import {
  AuditLogUnavailableError,
  createInMemoryAuditLogStore,
  resolveAuditLogStore,
  verifyAuditChain,
  type AuditChainVerification,
  type AuditLogEntry,
  type AuditLogEntryInput,
  type AuditLogStore,
} from './audit-log.server';
import {
  CasAuditLogStore,
  type AuditLogCasBackend,
  type CasAuditLogStoreOptions,
} from './audit-log-persistence.server';

/**
 * Wiring between the tamper-evident audit hash chain
 * (lib/audit-log.server.ts) and the admin/governance server paths.
 *
 * Fail-closed preview contract, mirroring the durable-store /
 * shared-quota boundaries:
 * - Production: a privileged governance action may proceed only when
 *   an injected durable audit adapter records it. Without one,
 *   resolution throws 503 BEFORE the work runs, and a success result
 *   is withheld if the append itself fails. Naming a store in env
 *   text (CLPA_AUDIT_LOG_STORE) never enables one.
 * - Preview/dev/test: one module-level in-memory chain persists
 *   across requests so entries actually link; it is not durable, not
 *   externally anchored, and AUDIT_LOG_POLICY stays preview /
 *   ownerApproved: false. Reset exists for tests only.
 *
 * This complements, and does not replace, the client-side Firestore
 * `auditEvents` governance writes (lib/admin-firestore.ts): those
 * remain the content-governance record until a durable server
 * adapter and owner-approved retention/anchoring policy exist.
 * Raw actor identifiers are hashed by the chain, never stored.
 */

export interface GovernanceAuditOptions {
  /** Environment declaration; NODE_ENV defaults to process.env. An env
   * object without NODE_ENV never bypasses the production check (and
   * never mints the preview chain in production). */
  env?: Record<string, string | undefined>;
  /** Injected durable adapter. Must declare durable: true. */
  durableStore?: AuditLogStore;
  /**
   * Injected CAS persistence backend (lib/audit-log-persistence.server.ts),
   * composed here into a CasAuditLogStore and validated through
   * resolveAuditLogStore. Production requires it to declare durable;
   * a non-durable backend is refused there and only ever serves
   * dev/test. No backend is constructed from env text and no live
   * backend exists yet: call sites that inject nothing keep failing
   * closed in production. Mutually exclusive with durableStore.
   */
  casBackend?: AuditLogCasBackend;
  /** CAS store tuning (chainId/maxAttempts/maxEntries); env is taken from above. */
  casStoreOptions?: Omit<CasAuditLogStoreOptions, 'env'>;
}

export type GovernanceAuditDescriptor = Omit<AuditLogEntryInput, 'outcome'>;

export class GovernanceAuditError extends Error {
  readonly status = 503;
  readonly code = 'GOVERNANCE_AUDIT_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'GovernanceAuditError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

let previewStore: AuditLogStore | null = null;

/** Test-only reset of the preview in-memory chain. */
export function resetPreviewGovernanceAuditStore(): void {
  previewStore = null;
}

export function resolveGovernanceAuditStore(
  options?: GovernanceAuditOptions,
): AuditLogStore {
  if (
    options?.env !== undefined &&
    (!isRecord(options.env) ||
      (options.env.NODE_ENV !== undefined &&
        typeof options.env.NODE_ENV !== 'string'))
  ) {
    throw new AuditLogUnavailableError(
      'Audit log store unavailable: env declaration is malformed; failing closed.',
    );
  }
  // Resolve NODE_ENV against process.env so an env object without
  // NODE_ENV cannot bypass the production check at any layer below.
  const env = {
    ...options?.env,
    NODE_ENV: options?.env?.NODE_ENV ?? process.env.NODE_ENV,
  };
  if (options?.durableStore && options?.casBackend) {
    throw new AuditLogUnavailableError(
      'Ambiguous audit log configuration: inject durableStore or casBackend, not both.',
    );
  }
  if (options?.casStoreOptions && !options?.casBackend) {
    throw new AuditLogUnavailableError(
      'casStoreOptions without a casBackend is not a configuration; refusing it.',
    );
  }
  if (options?.casBackend) {
    // Constructor refuses malformed/inconsistent backends and any
    // non-durable backend in production; a durable one is then
    // re-validated by resolveAuditLogStore. A non-durable backend
    // outside production is the explicit dev/test chain (persisted
    // in the backend, never silently substituted in production).
    const store = new CasAuditLogStore(options.casBackend, {
      ...options.casStoreOptions,
      env,
    });
    return store.durable
      ? resolveAuditLogStore({ env, durableStore: store })
      : store;
  }
  if (options?.durableStore || env.NODE_ENV === 'production') {
    // Delegates durable validation and the production fail-closed 503.
    return resolveAuditLogStore({ env, durableStore: options?.durableStore });
  }
  if (!previewStore) {
    previewStore = createInMemoryAuditLogStore();
  }
  return previewStore;
}

export async function recordGovernanceAudit(
  descriptor: GovernanceAuditDescriptor & {
    outcome?: AuditLogEntryInput['outcome'];
  },
  options?: GovernanceAuditOptions,
): Promise<AuditLogEntry> {
  const store = resolveGovernanceAuditStore(options);
  try {
    return await store.append(descriptor);
  } catch (error) {
    if (error instanceof AuditLogUnavailableError) throw error;
    throw new GovernanceAuditError(
      'Governance audit append failed; refusing to proceed unaudited.',
    );
  }
}

/**
 * Run governance work under the hash chain. The store resolves first
 * (production without a durable adapter fails closed before work).
 * Success appends a success entry and only then releases the result;
 * work failure appends a failure entry (best effort) and rethrows
 * the original error. Work should be read/evaluate-only or
 * idempotent: a success-append failure withholds the result but
 * cannot roll back an external mutation, so durable mutations wait
 * for the transactional adapter.
 */
export async function withGovernanceAudit<T>(
  descriptor: GovernanceAuditDescriptor,
  work: () => Promise<T> | T,
  options?: GovernanceAuditOptions,
): Promise<{ result: T; entry: AuditLogEntry }> {
  resolveGovernanceAuditStore(options);
  let result: T;
  try {
    result = await work();
  } catch (error) {
    try {
      await recordGovernanceAudit({ ...descriptor, outcome: 'failure' }, options);
    } catch {
      // Original failure stays authoritative; the missing failure
      // entry is itself visible as a chain gap on verification.
    }
    throw error;
  }
  const entry = await recordGovernanceAudit(
    { ...descriptor, outcome: 'success' },
    options,
  );
  return { result, entry };
}

export async function verifyGovernanceAuditChain(
  options?: GovernanceAuditOptions,
): Promise<AuditChainVerification> {
  const store = resolveGovernanceAuditStore(options);
  return verifyAuditChain(await store.list());
}

/**
 * Route-scoped descriptor for the owner gate. Entity id is the
 * sanitised pathname only — query strings, headers and tokens never
 * enter the chain.
 */
export function auditDescriptorForRequest(
  request: Request,
  actorRef: string,
): GovernanceAuditDescriptor & { metadata: { method: string } } {
  let pathname = '/';
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    pathname = '/';
  }
  const entityId =
    pathname
      .replace(/[^A-Za-z0-9._:-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 128) || 'root';
  return {
    actorRef,
    action: 'owner.gate',
    entityType: 'adminRoute',
    entityId,
    summary: 'Sole-owner gate check for admin/governance route',
    metadata: { method: (request.method || 'GET').toUpperCase().slice(0, 16) },
  };
}
