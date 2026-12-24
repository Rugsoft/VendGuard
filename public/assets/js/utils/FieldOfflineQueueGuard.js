/**
 * VendGuard - FieldOfflineQueueGuard (Module 51 / Q4)
 *
 * Unified offline queue aggregator and safe event emitter for field roles:
 * - TECHNICIAN: OfflineStorage (M24), DexAuditOfflineQueue (M39), UsageWearOfflineQueue (M40).
 * - RESTOCKER: RestockVisit (M34), CashCollection (M35), RestockerIncident (M36),
 *              RestockRouteOverride (M37, including route_snapshots), DexAudit (M39),
 *              UsageWear (M40).
 *
 * Keeps the static ESM import graph strictly acyclic: the 6 queue modules import
 * only `emitOfflineQueueChange` from here, while default adapters load queue
 * modules lazily via dynamic `import()` on first field-session access.
 *
 * Dogma Vanilla: native ES module, zero external dependencies (Art. IV.3).
 */

import { OFFLINE_QUEUE_EVENT } from './OfflineSyncManager.js';

export const FIELD_OFFLINE_QUEUE_EVENT = OFFLINE_QUEUE_EVENT;

/**
 * Safely dispatches the native offline queue change event.
 * No-op in environments without `dispatchEvent` or `CustomEvent` (e.g. Node.js).
 *
 * @param {Record<string, unknown>} [detail={}]
 */
export function emitOfflineQueueChange(detail = {}) {
  if (typeof globalThis === 'undefined'
    || typeof globalThis.dispatchEvent !== 'function'
    || typeof globalThis.CustomEvent !== 'function') {
    return;
  }

  globalThis.dispatchEvent(new globalThis.CustomEvent(OFFLINE_QUEUE_EVENT, { detail }));
}

/**
 * Builds a lazily-loaded adapter that instantiates its queue class once on demand.
 *
 * @param {string} name
 * @param {() => Promise<any>} loader
 * @param {string} listMethod
 * @param {string} clearMethod
 */
export function createLazyAdapter(name, loader, listMethod = 'list', clearMethod = 'clear') {
  let instancePromise = null;

  const getInstance = () => {
    if (instancePromise === null) {
      instancePromise = loader().catch((error) => {
        instancePromise = null;
        throw error;
      });
    }
    return instancePromise;
  };

  return {
    name,
    async list(userId) {
      const instance = await getInstance();
      try {
        return await instance[listMethod](userId);
      } catch (error) {
        instancePromise = null;
        throw error;
      }
    },
    async clear(userId) {
      const instance = await getInstance();
      try {
        return await instance[clearMethod](userId);
      } catch (error) {
        instancePromise = null;
        throw error;
      }
    }
  };
}

/**
 * Default lazy adapters keyed by uppercase operational role.
 *
 * @returns {{TECHNICIAN: Array<{name: string, list: Function, clear: Function}>, RESTOCKER: Array<{name: string, list: Function, clear: Function}>}}
 */
export function createDefaultFieldQueueAdapters() {
  const offlineStorage = createLazyAdapter(
    'offline_storage',
    async () => {
      const { OfflineStorage } = await import('./OfflineStorage.js');
      return new OfflineStorage();
    },
    'listMutations',
    'clearTechnician'
  );

  const restockVisit = createLazyAdapter(
    'restock_visit',
    async () => {
      const { RestockVisitOfflineQueue } = await import('./RestockVisitOfflineQueue.js');
      return new RestockVisitOfflineQueue();
    }
  );

  const cashCollection = createLazyAdapter(
    'cash_collection',
    async () => {
      const { CashCollectionOfflineQueue } = await import('./CashCollectionOfflineQueue.js');
      return new CashCollectionOfflineQueue();
    }
  );

  const restockerIncident = createLazyAdapter(
    'restocker_incident',
    async () => {
      const { RestockerIncidentOfflineQueue } = await import('./RestockerIncidentOfflineQueue.js');
      return new RestockerIncidentOfflineQueue();
    }
  );

  const restockRouteOverride = createLazyAdapter(
    'restock_route_override',
    async () => {
      const { RestockRouteOverrideOfflineQueue } = await import('./RestockRouteOverrideOfflineQueue.js');
      return new RestockRouteOverrideOfflineQueue();
    }
  );

  const dexAudit = createLazyAdapter(
    'dex_audit',
    async () => {
      const { DexAuditOfflineQueue } = await import('./DexAuditOfflineQueue.js');
      return new DexAuditOfflineQueue();
    }
  );

  const usageWear = createLazyAdapter(
    'usage_wear',
    async () => {
      const { UsageWearOfflineQueue } = await import('./UsageWearOfflineQueue.js');
      return new UsageWearOfflineQueue();
    }
  );

  return {
    TECHNICIAN: [offlineStorage, dexAudit, usageWear],
    RESTOCKER: [
      restockVisit,
      cashCollection,
      restockerIncident,
      restockRouteOverride,
      dexAudit,
      usageWear
    ]
  };
}

/**
 * Empty queue summary returned for non-field roles or invalid user IDs.
 * @returns {{pending: number, syncing: number, conflicts: number, total: number}}
 */
function emptySummary() {
  return { pending: 0, syncing: 0, conflicts: 0, total: 0 };
}

/**
 * Aggregates and clears offline queues scoped to a field role and user ID.
 */
export class FieldOfflineQueueGuard {
  /**
   * @param {{adapters?: Record<string, Array<{name: string, list: Function, clear: Function}>>}} [options]
   */
  constructor({ adapters } = {}) {
    this.adapters = adapters && typeof adapters === 'object'
      ? adapters
      : createDefaultFieldQueueAdapters();
  }

  /**
   * Resolves the adapter list for an operational role, or null for non-field roles.
   *
   * @param {unknown} role
   * @returns {Array<{name: string, list: Function, clear: Function}>|null}
   */
  adaptersFor(role) {
    const normalized = String(role || '').trim().toUpperCase();
    const list = this.adapters[normalized];
    return Array.isArray(list) ? list : null;
  }

  /**
   * Aggregates PENDING, SYNCING, CONFLICT and total items across the role queues.
   * Failing queues degrade to 0 via Promise.allSettled without blocking others.
   *
   * @param {unknown} role
   * @param {unknown} userId
   * @returns {Promise<{pending: number, syncing: number, conflicts: number, total: number}>}
   */
  async summarize(role, userId) {
    const adapters = this.adaptersFor(role);
    const owner = Number(userId);
    if (!adapters || !Number.isInteger(owner) || owner < 1) {
      return emptySummary();
    }

    const results = await Promise.allSettled(
      adapters.map((adapter) => Promise.resolve().then(() => adapter.list(owner)))
    );

    let pending = 0;
    let syncing = 0;
    let conflicts = 0;
    let total = 0;

    for (const result of results) {
      if (result.status !== 'fulfilled' || !Array.isArray(result.value)) {
        continue;
      }

      for (const item of result.value) {
        total++;
        const status = item?.status;
        if (status === 'PENDING') pending++;
        else if (status === 'SYNCING') syncing++;
        else if (status === 'CONFLICT') conflicts++;
      }
    }

    return { pending, syncing, conflicts, total };
  }

  /**
   * Clears all local queues scoped to the given role and user ID.
   * Never throws: failures in individual queues are isolated via Promise.allSettled.
   *
   * @param {unknown} role
   * @param {unknown} userId
   * @returns {Promise<void>}
   */
  async clearForRole(role, userId) {
    const adapters = this.adaptersFor(role);
    const owner = Number(userId);
    if (!adapters || !Number.isInteger(owner) || owner < 1) {
      return;
    }

    await Promise.allSettled(
      adapters.map((adapter) => Promise.resolve().then(() => adapter.clear(owner)))
    );
  }
}

export default FieldOfflineQueueGuard;
