/**
 * VendGuard - UsageWearOfflineQueue
 *
 * Cola FIFO Offline del Módulo 40 para las mutaciones que el Técnico y el
 * Reponedor pueden capturar sin cobertura (`RF-06.1`, `Q5`, `RNF-03`,
 * Art. III.3 y Art. V.4).
 *
 * Cada usuario tiene su propio espacio en `IndexedDB`; la clave primaria es el
 * `client_mutation_id` y el registro conserva el rol, el destino y el cuerpo
 * exacto que se enviará al recuperar la red.
 *
 * Reglas de replay:
 *  - una aplicación correcta o un replay idempotente retira el ítem;
 *  - los rechazos de negocio `403`/`409`/`422` (cuarentena sanitaria, lectura
 *    bloqueada, retroceso de contador, orden ya cerrada, perímetro) se aíslan
 *    en la bandeja de conflictos sin detener las mutaciones posteriores;
 *  - un fallo de red, autenticación, timeout o servidor deja el trabajo
 *    PENDING y detiene el replay para reintentarlo más tarde.
 *
 * El `claim` oportunista queda fuera a propósito: exige conexión en vivo.
 *
 * Dogma Vanilla: módulo ES nativo, sin dependencias externas (Art. IV.3).
 */

import { emitOfflineQueueChange } from './FieldOfflineQueueGuard.js';

export const USAGE_WEAR_DB_NAME = 'vendguard-usage-wear';
export const USAGE_WEAR_STORE = 'usage_wear_queue';
export const USAGE_WEAR_PENDING = 'PENDING';
export const USAGE_WEAR_CONFLICT = 'CONFLICT';

export const USAGE_WEAR_OPERATIONS = Object.freeze({
  RECORD_MANUAL_USAGE_READING: Object.freeze({
    method: 'POST',
    target: 'machine'
  }),
  START_USAGE_WEAR_ORDER: Object.freeze({
    method: 'POST',
    target: 'order'
  }),
  COMPLETE_USAGE_WEAR_ORDER: Object.freeze({
    method: 'POST',
    target: 'order'
  })
});

export const USAGE_WEAR_ROLES = Object.freeze({
  RESTOCKER: 'RESTOCKER',
  TECHNICIAN: 'TECHNICIAN'
});

export const USAGE_WEAR_OUTCOMES = Object.freeze([
  'PENDING',
  'SERVICED_OR_REPLACED',
  'DEFERRED',
  'RESOLVED_EXTERNALLY'
]);

const DB_VERSION = 1;
const BY_USER = 'by_user';
const CLIENT_MUTATION_ID = /^[A-Za-z0-9_.:-]{8,64}$/;
const MIN_REASON_LENGTH = 20;
const MAX_COUNTER_VALUE = 999999999;

export class UsageWearOfflineQueueError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {Object|null} [details=null]
   */
  constructor(code, message, details = null) {
    super(message);
    this.name = 'UsageWearOfflineQueueError';
    this.code = code;
    this.details = details;
  }
}

/**
 * @param {*} value
 * @param {string} field
 * @returns {string}
 */
function requireText(value, field) {
  const text = String(value ?? '').trim();
  if (text === '') {
    throw new UsageWearOfflineQueueError(
      'USAGE_WEAR_OFFLINE_INVALID',
      `UsageWearOfflineQueue: ${field} is required.`,
      { field }
    );
  }

  return text;
}

/**
 * @param {*} value
 * @param {string} field
 * @returns {number}
 */
function positiveInteger(value, field) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new UsageWearOfflineQueueError(
      'USAGE_WEAR_OFFLINE_INVALID',
      `UsageWearOfflineQueue: ${field} must be a positive integer.`,
      { field }
    );
  }

  return number;
}

/**
 * @param {*} value
 * @returns {number}
 */
function counterValue(value) {
  if (value === '' || value === null || value === undefined) {
    throw new UsageWearOfflineQueueError(
      'USAGE_WEAR_OFFLINE_INVALID',
      'UsageWearOfflineQueue: counter_value is required.'
    );
  }

  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > MAX_COUNTER_VALUE) {
    throw new UsageWearOfflineQueueError(
      'USAGE_WEAR_OFFLINE_INVALID',
      'UsageWearOfflineQueue: counter_value must be an integer between 0 and 999999999.'
    );
  }

  return number;
}

/**
 * @param {*} value
 * @param {string} field
 * @returns {string}
 */
function validInstant(value, field) {
  const text = requireText(value, field);
  if (Number.isNaN(Date.parse(text))) {
    throw new UsageWearOfflineQueueError(
      'USAGE_WEAR_OFFLINE_INVALID',
      `UsageWearOfflineQueue: ${field} must be a valid date.`,
      { field }
    );
  }

  return text;
}

/**
 * @param {*} value
 * @param {string} field
 * @returns {string|null}
 */
function optionalReason(value, field) {
  if (value === null || value === undefined || String(value).trim() === '') {
    return null;
  }

  const text = String(value).trim();
  if (text.length < MIN_REASON_LENGTH) {
    throw new UsageWearOfflineQueueError(
      'USAGE_WEAR_OFFLINE_INVALID',
      `UsageWearOfflineQueue: ${field} must contain at least ${MIN_REASON_LENGTH} characters.`
    );
  }

  return text;
}

/**
 * @param {Object|null|undefined} payload
 * @returns {Object}
 */
function requirePayload(payload) {
  if (payload === null || payload === undefined || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new UsageWearOfflineQueueError(
      'USAGE_WEAR_OFFLINE_INVALID',
      'UsageWearOfflineQueue: payload must be an object.'
    );
  }

  return payload;
}

/**
 * @param {Array<Object>} items
 * @returns {Array<Object>}
 */
function normalizeDecisions(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new UsageWearOfflineQueueError(
      'USAGE_WEAR_OFFLINE_INVALID',
      'UsageWearOfflineQueue: COMPLETE_USAGE_WEAR_ORDER requires at least one item decision.'
    );
  }

  return items.map((item) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_OFFLINE_INVALID',
        'UsageWearOfflineQueue: every item decision must be an object.'
      );
    }

    const outcome = requireText(item.outcome, 'items[].outcome').toUpperCase();
    if (!USAGE_WEAR_OUTCOMES.includes(outcome)) {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_OFFLINE_INVALID',
        'UsageWearOfflineQueue: item outcome is not part of the USAGE_WEAR catalog.'
      );
    }

    const normalized = { ...item, outcome };
    if (outcome === 'DEFERRED' || outcome === 'RESOLVED_EXTERNALLY') {
      normalized.technician_notes = optionalReason(item.technician_notes, 'items[].technician_notes');
      if (normalized.technician_notes === null) {
        throw new UsageWearOfflineQueueError(
          'USAGE_WEAR_OFFLINE_INVALID',
          'UsageWearOfflineQueue: DEFERRED and RESOLVED_EXTERNALLY require real technician notes.'
        );
      }
    }

    return normalized;
  });
}

/**
 * Ruta canónica de una mutación encolada. El `claim` nunca entra aquí porque
 * exige conexión en vivo.
 *
 * @param {Object} item
 * @returns {string}
 */
export function usageWearOperationEndpoint(item) {
  const operation = String(item?.operation_type ?? '');
  if (operation === 'RECORD_MANUAL_USAGE_READING') {
    const role = String(item?.actor_role ?? '').toUpperCase();
    const prefix = role === USAGE_WEAR_ROLES.TECHNICIAN ? 'technician' : 'restocker';
    return `/${prefix}/machines/${encodeURIComponent(item.machine_id)}/usage-readings`;
  }
  if (operation === 'START_USAGE_WEAR_ORDER') {
    return `/technician/usage-wear/orders/${encodeURIComponent(item.order_id)}/start`;
  }
  if (operation === 'COMPLETE_USAGE_WEAR_ORDER') {
    return `/technician/usage-wear/orders/${encodeURIComponent(item.order_id)}/complete`;
  }

  throw new UsageWearOfflineQueueError(
    'USAGE_WEAR_OFFLINE_INVALID',
    `UsageWearOfflineQueue: unsupported operation_type "${operation}".`
  );
}

/**
 * @param {IDBRequest} request
 * @returns {Promise<*>}
 */
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

/**
 * @param {IDBTransaction} transaction
 * @returns {Promise<void>}
 */
function transactionComplete(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

/**
 * @param {*} response
 * @returns {boolean}
 */
function isIdempotentReplay(response) {
  return response !== null
    && typeof response === 'object'
    && response.idempotent_replay === true;
}

/**
 * @param {*} error
 * @returns {{code: string, message: string, http_status: number}}
 */
function conflictFrom(error) {
  const status = Number(error?.status ?? error?.http_status ?? 0);

  return {
    code: String(error?.code ?? error?.error_code ?? 'USAGE_WEAR_SYNC_FAILED'),
    message: String(error?.message ?? 'La mutación offline de desgaste no pudo aplicarse.'),
    http_status: Number.isFinite(status) ? status : 0
  };
}

/**
 * Un 4xx de negocio aísla solo su mutación. `401`, `408` y `429` son
 * transitorios: la sesión o la red deben recuperarse antes de reintentar.
 *
 * @param {{http_status: number}} conflict
 * @returns {boolean}
 */
function isIsolatableConflict(conflict) {
  const status = conflict.http_status;

  return status >= 400
    && status < 500
    && status !== 401
    && status !== 408
    && status !== 429;
}

export class UsageWearOfflineQueue {
  /**
   * @param {{indexedDB?: (IDBFactory|null)}} [options={}]
   */
  constructor(options = {}) {
    const factory = options.indexedDB !== undefined
      ? options.indexedDB
      : (typeof globalThis !== 'undefined' ? globalThis.indexedDB : undefined);

    this.factory = factory ?? null;
    this.memory = this.factory === null ? new Map() : null;
    this.dbPromise = null;
  }

  /** ¿La cola usa el respaldo en memoria de un entorno sin IndexedDB? */
  isMemoryBacked() {
    return this.memory !== null;
  }

  /**
   * Encola una mutación; el `client_mutation_id` la hace idempotente.
   *
   * @param {{
   *   client_mutation_id: string,
   *   user_id: number|string,
   *   actor_role: string,
   *   operation_type: string,
   *   machine_id?: number|string|null,
   *   order_id?: number|string|null,
   *   payload: Object,
   *   created_at?: string|null,
   *   sequence_order?: number|null
   * }} record
   * @returns {Promise<Object>}
   */
  async enqueue(record) {
    const clientMutationId = requireText(record?.client_mutation_id, 'client_mutation_id');
    if (!CLIENT_MUTATION_ID.test(clientMutationId)) {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_OFFLINE_INVALID',
        'UsageWearOfflineQueue: client_mutation_id must match ^[A-Za-z0-9_.:-]{8,64}$.',
        { client_mutation_id: clientMutationId }
      );
    }

    const userId = positiveInteger(record?.user_id, 'user_id');
    const role = requireText(record?.actor_role, 'actor_role').toUpperCase();
    if (role !== USAGE_WEAR_ROLES.RESTOCKER && role !== USAGE_WEAR_ROLES.TECHNICIAN) {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_OFFLINE_INVALID',
        'UsageWearOfflineQueue: actor_role must be RESTOCKER or TECHNICIAN.'
      );
    }

    const operationType = requireText(record?.operation_type, 'operation_type').toUpperCase();
    const operation = USAGE_WEAR_OPERATIONS[operationType];
    if (operation === undefined) {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_OFFLINE_INVALID',
        `UsageWearOfflineQueue: unsupported operation_type "${operationType}".`
      );
    }

    let machineId = null;
    let orderId = null;
    let payload = { ...requirePayload(record?.payload) };

    if (operationType === 'RECORD_MANUAL_USAGE_READING') {
      if (role !== USAGE_WEAR_ROLES.RESTOCKER && role !== USAGE_WEAR_ROLES.TECHNICIAN) {
        throw new UsageWearOfflineQueueError(
          'USAGE_WEAR_OFFLINE_INVALID',
          'UsageWearOfflineQueue: manual readings require a RESTOCKER or TECHNICIAN.'
        );
      }

      machineId = positiveInteger(record?.machine_id, 'machine_id');
      payload.counter_value = counterValue(payload.counter_value);
      payload.captured_at = validInstant(payload.captured_at, 'captured_at');
      payload.is_counter_reset = payload.is_counter_reset === true;
      if (payload.is_counter_reset) {
        payload.counter_reset_notes = optionalReason(
          payload.counter_reset_notes,
          'counter_reset_notes'
        );
        if (payload.counter_reset_notes === null) {
          throw new UsageWearOfflineQueueError(
            'USAGE_WEAR_OFFLINE_INVALID',
            'UsageWearOfflineQueue: a counter reset requires counter_reset_notes.'
          );
        }
      }
    } else {
      if (role !== USAGE_WEAR_ROLES.TECHNICIAN) {
        throw new UsageWearOfflineQueueError(
          'USAGE_WEAR_OFFLINE_INVALID',
          'UsageWearOfflineQueue: USAGE_WEAR order transitions require a TECHNICIAN.'
        );
      }

      orderId = positiveInteger(record?.order_id, 'order_id');
      if (operationType === 'COMPLETE_USAGE_WEAR_ORDER') {
        payload.items = normalizeDecisions(payload.items);
        payload.completed_at = payload.completed_at === undefined || payload.completed_at === null
          ? new Date().toISOString()
          : validInstant(payload.completed_at, 'completed_at');
      }
    }

    // El servidor solo puede devolver `idempotent_replay` si recibe la misma
    // clave en el inicio y en el cierre; no basta con guardarla en IndexedDB.
    payload.client_mutation_id = clientMutationId;

    const existing = await this.get(clientMutationId);
    if (existing !== null) {
      const sameDestination = Number(existing.user_id) === userId
        && existing.operation_type === operationType
        && Number(existing.machine_id) === Number(machineId)
        && Number(existing.order_id) === Number(orderId);
      if (!sameDestination) {
        throw new UsageWearOfflineQueueError(
          'CLIENT_MUTATION_ID_ALREADY_USED',
          'UsageWearOfflineQueue: client_mutation_id is already bound to another mutation.',
          { client_mutation_id: clientMutationId }
        );
      }

      return existing;
    }

    const item = {
      client_mutation_id: clientMutationId,
      user_id: userId,
      actor_role: role,
      operation_type: operationType,
      machine_id: machineId,
      order_id: orderId,
      payload,
      status: USAGE_WEAR_PENDING,
      conflict: null,
      conflict_reason: null,
      created_at: String(record.created_at ?? new Date().toISOString()),
      sequence_order: Number(record.sequence_order ?? Date.now())
    };

    await this.put(item);
    emitOfflineQueueChange({ queue: 'usage_wear', action: 'enqueue' });

    return item;
  }

  /**
   * @param {Object} item
   * @returns {Promise<void>}
   */
  async put(item) {
    if (this.memory !== null) {
      this.memory.set(item.client_mutation_id, item);
      return;
    }

    const db = await this.open();
    const transaction = db.transaction(USAGE_WEAR_STORE, 'readwrite');
    transaction.objectStore(USAGE_WEAR_STORE).put(item);
    await transactionComplete(transaction);
  }

  /**
   * Lista la cola de un usuario en orden FIFO.
   *
   * @param {number|string} userId
   * @param {Array<string>|null} [statuses=null]
   * @returns {Promise<Array<Object>>}
   */
  async list(userId, statuses = null) {
    const owner = Number(userId);
    if (!Number.isInteger(owner) || owner < 1) {
      return [];
    }

    const wanted = Array.isArray(statuses) ? statuses : null;
    let items;
    if (this.memory !== null) {
      items = [...this.memory.values()].filter((item) => Number(item.user_id) === owner);
    } else {
      const db = await this.open();
      const index = db.transaction(USAGE_WEAR_STORE, 'readonly')
        .objectStore(USAGE_WEAR_STORE)
        .index(BY_USER);
      items = (await requestResult(index.getAll(owner))) ?? [];
    }

    return items
      .filter((item) => wanted === null || wanted.includes(item.status))
      .sort((left, right) => {
        const bySequence = Number(left.sequence_order || 0) - Number(right.sequence_order || 0);
        if (bySequence !== 0) return bySequence;
        return String(left.created_at || '').localeCompare(String(right.created_at || ''));
      });
  }

  /**
   * @param {string} clientMutationId
   * @returns {Promise<Object|null>}
   */
  async get(clientMutationId) {
    const key = String(clientMutationId || '');
    if (key === '') return null;

    if (this.memory !== null) {
      return this.memory.get(key) ?? null;
    }

    const db = await this.open();
    const item = await requestResult(
      db.transaction(USAGE_WEAR_STORE, 'readonly').objectStore(USAGE_WEAR_STORE).get(key)
    );

    return item ?? null;
  }

  /**
   * @param {string} clientMutationId
   * @returns {Promise<void>}
   */
  async remove(clientMutationId) {
    const key = String(clientMutationId || '');
    if (key === '') return;

    if (this.memory !== null) {
      this.memory.delete(key);
      emitOfflineQueueChange({ queue: 'usage_wear', action: 'remove' });
      return;
    }

    const db = await this.open();
    const transaction = db.transaction(USAGE_WEAR_STORE, 'readwrite');
    transaction.objectStore(USAGE_WEAR_STORE).delete(key);
    await transactionComplete(transaction);
    emitOfflineQueueChange({ queue: 'usage_wear', action: 'remove' });
  }

  /**
   * Mueve una mutación a la bandeja de conflictos preservando el motivo exacto.
   *
   * @param {string} clientMutationId
   * @param {string|{code?: string, message?: string, http_status?: number}} conflict
   * @returns {Promise<Object|null>}
   */
  async markConflict(clientMutationId, conflict) {
    const key = String(clientMutationId || '');
    if (key === '') return null;

    const existing = await this.get(key);
    if (existing === null) return null;

    const normalized = typeof conflict === 'string'
      ? { code: 'USAGE_WEAR_SYNC_FAILED', message: conflict, http_status: 0 }
      : conflictFrom(conflict);
    const conflicted = {
      ...existing,
      status: USAGE_WEAR_CONFLICT,
      conflict: normalized,
      conflict_reason: normalized.message
    };

    await this.put(conflicted);
    emitOfflineQueueChange({ queue: 'usage_wear', action: 'markConflict' });

    return conflicted;
  }

  /**
   * Replay secuencial FIFO de las mutaciones pendientes de un usuario.
   *
   * @param {number|string} userId
   * @param {(item: Object) => Promise<*>} dispatcher
   * @param {{onConflict?: Function}} [options={}]
   * @returns {Promise<{
   *   applied: number, replayed: number, conflicts: number, pending: number,
   *   interrupted: (Object|null)
   * }>}
   */
  async replay(userId, dispatcher, options = {}) {
    if (typeof dispatcher !== 'function') {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_OFFLINE_INVALID',
        'UsageWearOfflineQueue: dispatcher must be a function.'
      );
    }

    const queue = await this.list(userId, [USAGE_WEAR_PENDING]);
    const summary = {
      applied: 0,
      replayed: 0,
      conflicts: 0,
      pending: queue.length,
      interrupted: null
    };

    for (const item of queue) {
      try {
        const response = await dispatcher(item);
        await this.remove(item.client_mutation_id);
        summary.pending--;
        if (isIdempotentReplay(response)) {
          summary.replayed++;
        } else {
          summary.applied++;
        }
        continue;
      } catch (error) {
        const conflict = conflictFrom(error);

        if (isIsolatableConflict(conflict)) {
          const conflicted = await this.markConflict(item.client_mutation_id, conflict);
          summary.pending--;
          summary.conflicts++;
          if (typeof options.onConflict === 'function') {
            await options.onConflict(conflicted, item);
          }
          continue;
        }

        // Sin red, sesión caducada, timeout o servidor caído: no se descarta nada.
        summary.interrupted = {
          ...conflict,
          client_mutation_id: item.client_mutation_id
        };
        break;
      }
    }

    return summary;
  }

  /**
   * Volcado en un toque de un conflicto ya aislado. La función inyectada decide
   * el endpoint y el payload; la cola solo retira el ítem tras su confirmación.
   *
   * @param {string} clientMutationId
   * @param {(item: Object) => Promise<*>} dumper
   * @returns {Promise<*>}
   */
  async dumpConflict(clientMutationId, dumper) {
    if (typeof dumper !== 'function') {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_OFFLINE_INVALID',
        'UsageWearOfflineQueue: dumper must be a function.'
      );
    }

    const item = await this.get(clientMutationId);
    if (item === null) {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_CONFLICT_NOT_FOUND',
        'La mutación de desgaste ya no está en la bandeja de este dispositivo.'
      );
    }
    if (item.status !== USAGE_WEAR_CONFLICT) {
      throw new UsageWearOfflineQueueError(
        'USAGE_WEAR_NOT_IN_CONFLICT',
        'Solo se puede volcar una mutación marcada como conflicto.'
      );
    }

    const response = await dumper(item);
    await this.remove(item.client_mutation_id);

    return response;
  }

  /**
   * Vacía la cola del usuario (logout o cambio de cuenta).
   *
   * @param {number|string} userId
   * @returns {Promise<void>}
   */
  async clear(userId) {
    const owner = Number(userId);
    if (!Number.isInteger(owner) || owner < 1) return;

    if (this.memory !== null) {
      for (const [key, item] of this.memory) {
        if (Number(item.user_id) === owner) {
          this.memory.delete(key);
        }
      }
      emitOfflineQueueChange({ queue: 'usage_wear', action: 'clear' });
      return;
    }

    const db = await this.open();
    const transaction = db.transaction(USAGE_WEAR_STORE, 'readwrite');
    const store = transaction.objectStore(USAGE_WEAR_STORE);
    const keys = (await requestResult(store.index(BY_USER).getAllKeys(owner))) ?? [];
    for (const key of keys) {
      store.delete(key);
    }
    await transactionComplete(transaction);
    emitOfflineQueueChange({ queue: 'usage_wear', action: 'clear' });
  }

  /** @returns {Promise<IDBDatabase>} */
  async open() {
    if (this.memory !== null) {
      throw new UsageWearOfflineQueueError(
        'INDEXEDDB_UNAVAILABLE',
        'UsageWearOfflineQueue: IndexedDB is not available.'
      );
    }
    if (this.dbPromise !== null) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise((resolve, reject) => {
      const request = this.factory.open(USAGE_WEAR_DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(USAGE_WEAR_STORE)) {
          const store = db.createObjectStore(USAGE_WEAR_STORE, { keyPath: 'client_mutation_id' });
          store.createIndex(BY_USER, 'user_id');
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed.'));
      request.onblocked = () => reject(new Error('IndexedDB open blocked by another connection.'));
    });

    return this.dbPromise;
  }
}

export default UsageWearOfflineQueue;
