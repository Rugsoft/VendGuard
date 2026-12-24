/**
 * VendGuard - Unit Test Suite (FieldOfflineQueueGuardTest.mjs)
 *
 * Verifies Module 51 (Q4): unified offline queue guard aggregator and safe
 * event emitter for field roles (TECHNICIAN and RESTOCKER).
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies.
 */

import fs from 'node:fs';
import {
  FIELD_OFFLINE_QUEUE_EVENT,
  emitOfflineQueueChange,
  createLazyAdapter,
  createDefaultFieldQueueAdapters,
  FieldOfflineQueueGuard
} from '../../public/assets/js/utils/FieldOfflineQueueGuard.js';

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

console.log('======================================================================');
console.log(' VendGuard: Unit Test Suite - FieldOfflineQueueGuard (M51 / Q4)');
console.log('======================================================================\n');

console.log('--- 1. Event constant and safe emitter ---');

assert(
  '1.1 FIELD_OFFLINE_QUEUE_EVENT matches OFFLINE_QUEUE_EVENT',
  FIELD_OFFLINE_QUEUE_EVENT === 'vendguard:offline-queue-change',
  `got ${FIELD_OFFLINE_QUEUE_EVENT}`
);

const origDispatch = globalThis.dispatchEvent;
const origCustomEvent = globalThis.CustomEvent;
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

  emitOfflineQueueChange({ queue: 'dex_audit', action: 'enqueue' });
  assert(
    '1.2 emitOfflineQueueChange dispatches CustomEvent with detail',
    dispatched.length === 1
      && dispatched[0].type === 'vendguard:offline-queue-change'
      && dispatched[0].detail?.queue === 'dex_audit'
      && dispatched[0].detail?.action === 'enqueue',
    JSON.stringify(dispatched)
  );

  // Review Focus #3: safe when CustomEvent is unavailable (Node.js without DOM)
  globalThis.CustomEvent = undefined;
  let threwWithoutCustomEvent = false;
  try {
    emitOfflineQueueChange({ queue: 'dex_audit', action: 'clear' });
  } catch {
    threwWithoutCustomEvent = true;
  }
  assert(
    '1.3 emitOfflineQueueChange does not throw when CustomEvent is undefined',
    threwWithoutCustomEvent === false
  );
} finally {
  globalThis.dispatchEvent = origDispatch;
  globalThis.CustomEvent = origCustomEvent;
}

console.log('\n--- 2. Role aggregation and partial failure resilience ---');

function makeAdapter(name, items, { reject = false, cleared = [] } = {}) {
  return {
    name,
    async list(userId) {
      if (reject) throw new Error(`IDB unavailable in ${name}`);
      return items.map((item) => ({ ...item, userId }));
    },
    async clear(userId) {
      cleared.push(`${name}:${userId}`);
      if (reject) throw new Error(`clear failed in ${name}`);
    }
  };
}

const cleared = [];
const restockerAdapters = [
  makeAdapter('restock_visit', [{ status: 'PENDING' }], { cleared }),
  makeAdapter('cash_collection', [{ status: 'CONFLICT' }], { cleared }),
  makeAdapter('restocker_incident', [{ status: 'SYNCING' }], { cleared }),
  makeAdapter('restock_route_override', [{ status: 'PENDING' }], { cleared }),
  makeAdapter('dex_audit', [{ status: 'CONFLICT' }], { cleared }),
  makeAdapter('usage_wear', [], { cleared })
];

const technicianAdapters = [
  makeAdapter('offline_storage', [{ status: 'PENDING' }], { cleared }),
  makeAdapter('dex_audit', [{ status: 'SYNCING' }], { cleared }),
  makeAdapter('usage_wear', [{ status: 'CONFLICT' }], { cleared })
];

const guard = new FieldOfflineQueueGuard({
  adapters: {
    RESTOCKER: restockerAdapters,
    TECHNICIAN: technicianAdapters
  }
});

const restockerSummary = await guard.summarize('RESTOCKER', 7);
assert(
  '2.1 summarize(RESTOCKER, 7) aggregates PENDING, SYNCING and CONFLICT across 6 queues',
  restockerSummary.pending === 2
    && restockerSummary.syncing === 1
    && restockerSummary.conflicts === 2
    && restockerSummary.total === 5,
  JSON.stringify(restockerSummary)
);

const techSummary = await guard.summarize('TECHNICIAN', 2);
assert(
  '2.2 summarize(TECHNICIAN, 2) aggregates across 3 queues',
  techSummary.pending === 1
    && techSummary.syncing === 1
    && techSummary.conflicts === 1
    && techSummary.total === 3,
  JSON.stringify(techSummary)
);

const coordSummary = await guard.summarize('COORDINATOR', 1);
const invalidUserSummary = await guard.summarize('RESTOCKER', 0);
const emptyRoleSummary = await guard.summarize('', 5);
assert(
  '2.3 summarize returns zeroes for non-field roles or invalid userId',
  coordSummary.total === 0
    && invalidUserSummary.total === 0
    && emptyRoleSummary.total === 0,
  JSON.stringify({ coordSummary, invalidUserSummary, emptyRoleSummary })
);

// Review Focus #2: partial IndexedDB failure degrades only the failing queue
const partialGuard = new FieldOfflineQueueGuard({
  adapters: {
    RESTOCKER: [
      makeAdapter('restock_visit', [{ status: 'PENDING' }]),
      makeAdapter('cash_collection', [], { reject: true }),
      makeAdapter('restocker_incident', [{ status: 'CONFLICT' }]),
      makeAdapter('restock_route_override', []),
      makeAdapter('dex_audit', []),
      makeAdapter('usage_wear', [])
    ],
    TECHNICIAN: []
  }
});

const partialSummary = await partialGuard.summarize('restocker', 9);
assert(
  '2.4 summarize degrades failing queue to 0 without blocking remaining queues',
  partialSummary.pending === 1
    && partialSummary.conflicts === 1
    && partialSummary.total === 2,
  JSON.stringify(partialSummary)
);

console.log('\n--- 3. clearForRole resilience ---');

await guard.clearForRole('RESTOCKER', 7);
assert(
  '3.1 clearForRole(RESTOCKER, 7) clears all 6 adapters',
  cleared.filter((entry) => entry.endsWith(':7')).length === 6,
  JSON.stringify(cleared)
);

const partialCleared = [];
const failingClearGuard = new FieldOfflineQueueGuard({
  adapters: {
    RESTOCKER: [
      makeAdapter('q1', [], { reject: true, cleared: partialCleared }),
      makeAdapter('q2', [], { cleared: partialCleared })
    ],
    TECHNICIAN: []
  }
});
let clearThrew = false;
try {
  await failingClearGuard.clearForRole('RESTOCKER', 4);
} catch {
  clearThrew = true;
}
assert(
  '3.2 clearForRole never throws and still clears healthy adapters',
  clearThrew === false && partialCleared.includes('q2:4'),
  JSON.stringify(partialCleared)
);

console.log('\n--- 4. Default adapters and acyclic imports ---');

const defaults = createDefaultFieldQueueAdapters();
assert(
  '4.1 createDefaultFieldQueueAdapters declares 3 TECHNICIAN and 6 RESTOCKER adapters',
  Array.isArray(defaults.TECHNICIAN) && defaults.TECHNICIAN.length === 3
    && Array.isArray(defaults.RESTOCKER) && defaults.RESTOCKER.length === 6,
  JSON.stringify({ tech: defaults.TECHNICIAN?.length, restocker: defaults.RESTOCKER?.length })
);

const source = fs.readFileSync(
  new URL('../../public/assets/js/utils/FieldOfflineQueueGuard.js', import.meta.url),
  'utf8'
);
const staticImports = source.match(/^import\s[\s\S]*?from\s+['"][^'"]+['"];/gm) || [];
assert(
  '4.2 FieldOfflineQueueGuard has no static top-level imports of the 6 queue modules',
  staticImports.every((line) => !/OfflineQueue\.js/.test(line) && !/OfflineStorage\.js/.test(line)),
  JSON.stringify(staticImports)
);

console.log('\n--- 5. Lazy adapter recovery after transient IndexedDB failure ---');

let loadCount = 0;
const flakyAdapter = createLazyAdapter('flaky', async () => {
  loadCount++;
  const attempt = loadCount;
  return {
    async list() {
      if (attempt === 1) {
        throw new Error('Transient IndexedDB open failure');
      }
      return [{ status: 'PENDING' }];
    },
    async clear() {}
  };
});

let firstFailed = false;
try {
  await flakyAdapter.list(7);
} catch {
  firstFailed = true;
}
const recovered = await flakyAdapter.list(7);
assert(
  '5.1 createLazyAdapter resets cached instance when list() rejects so next call recovers',
  firstFailed === true
    && loadCount === 2
    && Array.isArray(recovered)
    && recovered.length === 1,
  JSON.stringify({ firstFailed, loadCount, recovered })
);

console.log(`\nTotal: ${assertions} assertions, ${failures} failures`);
if (failures > 0) {
  process.exit(1);
}
