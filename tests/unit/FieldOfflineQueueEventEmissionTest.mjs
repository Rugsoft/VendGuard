/**
 * VendGuard - Unit Test Suite (FieldOfflineQueueEventEmissionTest.mjs)
 *
 * Verifies Module 51 (Q4): all 6 restocker/shared offline queues emit the
 * native `vendguard:offline-queue-change` event once per public mutation
 * (`enqueue`, `markConflict`, `remove`, `clear`), and stay safe when
 * `globalThis.CustomEvent` is unavailable (Node.js without DOM).
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies.
 */

import { FIELD_OFFLINE_QUEUE_EVENT } from '../../public/assets/js/utils/FieldOfflineQueueGuard.js';
import { RestockVisitOfflineQueue } from '../../public/assets/js/utils/RestockVisitOfflineQueue.js';
import { CashCollectionOfflineQueue } from '../../public/assets/js/utils/CashCollectionOfflineQueue.js';
import { RestockerIncidentOfflineQueue } from '../../public/assets/js/utils/RestockerIncidentOfflineQueue.js';
import { RestockRouteOverrideOfflineQueue } from '../../public/assets/js/utils/RestockRouteOverrideOfflineQueue.js';
import { DexAuditOfflineQueue } from '../../public/assets/js/utils/DexAuditOfflineQueue.js';
import { UsageWearOfflineQueue } from '../../public/assets/js/utils/UsageWearOfflineQueue.js';

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.log(`  [FAIL] ${description}`);
    if (details) console.log(`         Reason: ${details}`);
    failures++;
  }
}

const VALID_DEX = [
  'DXS*COMM-DEX10*VA*DEX 6.0',
  'ID1*DEX10-OFFLINE',
  'ID4*2',
  'VA1*12550*250',
  'CA3*500*10*2',
  'PA1*A1*150',
  'PA2*10*1000',
  'EA1*EG01*20261125*101500',
  'EA2*EG01*1*2*0*1',
  'DXE*FIN'
].join('\n');

const origDispatch = globalThis.dispatchEvent;
const origCustomEvent = globalThis.CustomEvent;

const cases = [
  {
    queueName: 'restock_visit',
    factory: () => new RestockVisitOfflineQueue({ indexedDB: null }),
    ownerId: 7,
    mutationId: 'm51-visit-0001',
    record: {
      client_mutation_id: 'm51-visit-0001',
      restocker_id: 7,
      machine_id: 10,
      payload: { items: [] }
    },
    conflictArg: 'Conflict reason'
  },
  {
    queueName: 'cash_collection',
    factory: () => new CashCollectionOfflineQueue({ indexedDB: null }),
    ownerId: 7,
    mutationId: 'm51-cash-0001',
    record: {
      client_mutation_id: 'm51-cash-0001',
      restocker_id: 7,
      machine_id: 10,
      payload: { bag_seal_code: 'SEAL-1' }
    },
    conflictArg: 'Conflict reason'
  },
  {
    queueName: 'restocker_incident',
    factory: () => new RestockerIncidentOfflineQueue({ indexedDB: null }),
    ownerId: 7,
    mutationId: 'm51-inc-0001',
    record: {
      client_mutation_id: 'm51-inc-0001',
      restocker_id: 7,
      machine_id: 10,
      operation_type: 'START_L1_INCIDENT',
      incident_id: 42,
      payload: {}
    },
    conflictArg: 'Conflict reason'
  },
  {
    queueName: 'restock_route_override',
    factory: () => new RestockRouteOverrideOfflineQueue({ indexedDB: null }),
    ownerId: 7,
    mutationId: 'm51-ovr-0001',
    record: {
      client_mutation_id: 'm51-ovr-0001',
      restocker_id: 7,
      machine_id: 10,
      payload: { reason: 'Machine unreachable due to maintenance work.' }
    },
    conflictArg: 'Conflict reason'
  },
  {
    queueName: 'dex_audit',
    factory: () => new DexAuditOfflineQueue({ indexedDB: null }),
    ownerId: 7,
    mutationId: 'm51-dex-0001',
    record: {
      client_mutation_id: 'm51-dex-0001',
      actor_id: 7,
      actor_role: 'RESTOCKER',
      machine_id: 10,
      captured_at: '2026-12-24T10:00:00.000Z',
      raw_payload: VALID_DEX
    },
    conflictArg: { code: 'DEX_CONFLICT', message: 'Conflict reason', http_status: 409 }
  },
  {
    queueName: 'usage_wear',
    factory: () => new UsageWearOfflineQueue({ indexedDB: null }),
    ownerId: 7,
    mutationId: 'm51-wear-0001',
    record: {
      client_mutation_id: 'm51-wear-0001',
      user_id: 7,
      actor_role: 'RESTOCKER',
      operation_type: 'RECORD_MANUAL_USAGE_READING',
      machine_id: 10,
      payload: {
        counter_value: 1500,
        captured_at: '2026-12-24T10:00:00.000Z'
      }
    },
    conflictArg: { code: 'USAGE_CONFLICT', message: 'Conflict reason', http_status: 409 }
  }
];

console.log('======================================================================');
console.log(' VendGuard: Unit Test Suite - Queue event emission (M51 / Q4)');
console.log('======================================================================\n');

try {
  const dispatched = [];
  globalThis.CustomEvent = class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.dispatchEvent = (ev) => {
    dispatched.push(ev);
    return true;
  };

  for (const testCase of cases) {
    dispatched.length = 0;
    const queue = testCase.factory();

    await queue.enqueue(testCase.record);
    await queue.markConflict(testCase.mutationId, testCase.conflictArg);
    await queue.remove(testCase.mutationId);
    await queue.clear(testCase.ownerId);

    const actions = dispatched.map((e) => e.detail?.action);
    const allMatchEvent = dispatched.every((e) => e.type === FIELD_OFFLINE_QUEUE_EVENT);
    const allMatchQueue = dispatched.every((e) => e.detail?.queue === testCase.queueName);

    assert(
      `${testCase.queueName} emits exactly 4 events (enqueue, markConflict, remove, clear)`,
      dispatched.length === 4
        && allMatchEvent
        && allMatchQueue
        && actions.join(',') === 'enqueue,markConflict,remove,clear',
      `got ${JSON.stringify(dispatched.map((e) => ({ type: e.type, detail: e.detail })))}`
    );
  }

  // Review Focus #3: safe in Node.js without CustomEvent
  globalThis.CustomEvent = undefined;
  let threwWithoutDom = false;
  try {
    const q = new RestockVisitOfflineQueue({ indexedDB: null });
    await q.enqueue({
      client_mutation_id: 'm51-visit-nodom',
      restocker_id: 7,
      machine_id: 10,
      payload: { items: [] }
    });
    await q.clear(7);
  } catch {
    threwWithoutDom = true;
  }
  assert(
    'Queues do not throw when globalThis.CustomEvent is undefined',
    threwWithoutDom === false
  );
} finally {
  globalThis.dispatchEvent = origDispatch;
  globalThis.CustomEvent = origCustomEvent;
}

console.log(`\nTotal: ${assertions} assertions, ${failures} failures`);
if (failures > 0) {
  process.exit(1);
}
