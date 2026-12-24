/**
 * VendGuard - Unit Test Suite (AppNavbarFieldLogoutGuardTest.mjs)
 *
 * Verifies Module 51 (Q4): AppNavbar guards logout across all field offline
 * queues for both RESTOCKER and TECHNICIAN, refreshes reactively on session
 * change, stays race-free against stale reads, and preserves full synchronous
 * compatibility with M24 mocks.
 *
 * Dogma Vanilla: Node.js native ESM, zero external dependencies.
 */

import { AppNavbar } from '../../public/assets/js/components/AppNavbar.js';
import { store, setInternalSession } from '../../public/assets/js/store.js';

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

function makeInstance({
  role = 'RESTOCKER',
  userId = 7,
  offlineQueue = { pending: 0, syncing: 0, conflicts: 0, total: 0 },
  fieldQueueGuard = undefined,
  offlineStorage = undefined
} = {}) {
  const emitted = [];
  const clearedCalls = [];
  const instance = {
    offlineQueue,
    isTechnicianSession: role === 'TECHNICIAN',
    isRestockerSession: role === 'RESTOCKER',
    isFieldSession: role === 'TECHNICIAN' || role === 'RESTOCKER',
    user: { id: userId, role },
    logoutBlockedMessage: '',
    offlineRefreshGeneration: 0,
    fieldQueueGuard: fieldQueueGuard !== undefined
      ? fieldQueueGuard
      : {
          async summarize() { return offlineQueue; },
          async clearForRole(r, id) { clearedCalls.push(`${r}:${id}`); }
        },
    offlineStorage: offlineStorage !== undefined
      ? offlineStorage
      : {
          async listMutations() { return []; },
          async clearTechnician(id) { clearedCalls.push(`legacy_tech:${id}`); }
        },
    $emit(eventName, payload) {
      emitted.push({ eventName, payload });
    }
  };
  return { instance, emitted, clearedCalls };
}

console.log('======================================================================');
console.log(' VendGuard: Unit Test Suite - AppNavbar field logout guard (M51 / Q4)');
console.log('======================================================================\n');

console.log('--- 1. RESTOCKER logout blocking and clean clearing ---');

setInternalSession({ id: 7, name: 'Lucia', email: 'lucia@vendguard.internal', role: 'RESTOCKER' }, 'tok_r7');
const restockerBlocked = makeInstance({
  role: 'RESTOCKER',
  userId: 7,
  offlineQueue: { pending: 1, syncing: 0, conflicts: 1, total: 2 }
});
AppNavbar.methods.handleLogout.call(restockerBlocked.instance);

assert(
  '1.1 RESTOCKER with pending/conflict items cannot log out',
  store.isAuthenticated === true && store.state.token === 'tok_r7'
);
assert(
  '1.2 RESTOCKER emits logout-blocked with exact counts',
  restockerBlocked.emitted.some((e) => e.eventName === 'logout-blocked'
    && e.payload.total === 2
    && e.payload.pending === 1
    && e.payload.conflicts === 1)
    && restockerBlocked.instance.logoutBlockedMessage.includes('2 operación'),
  JSON.stringify(restockerBlocked.emitted)
);

const restockerClean = makeInstance({
  role: 'RESTOCKER',
  userId: 7,
  offlineQueue: { pending: 0, syncing: 0, conflicts: 0, total: 0 }
});
AppNavbar.methods.handleLogout.call(restockerClean.instance);
await Promise.resolve();

assert(
  '1.3 RESTOCKER with empty queues logs out and clears all role queues',
  store.isAuthenticated === false
    && restockerClean.emitted.some((e) => e.eventName === 'logout')
    && restockerClean.clearedCalls.includes('RESTOCKER:7'),
  JSON.stringify({ auth: store.isAuthenticated, cleared: restockerClean.clearedCalls })
);

console.log('\n--- 2. TECHNICIAN unified guard and M24 legacy fallback ---');

setInternalSession({ id: 2, name: 'Jordi', email: 'jordi@vendguard.internal', role: 'TECHNICIAN' }, 'tok_t2');
const techBlocked = makeInstance({
  role: 'TECHNICIAN',
  userId: 2,
  offlineQueue: { pending: 1, syncing: 0, conflicts: 0, total: 1 }
});
AppNavbar.methods.handleLogout.call(techBlocked.instance);

assert(
  '2.1 TECHNICIAN with total=1 is blocked and emits logout-blocked',
  store.isAuthenticated === true
    && techBlocked.emitted.some((e) => e.eventName === 'logout-blocked' && e.payload.total === 1)
);

const techClean = makeInstance({
  role: 'TECHNICIAN',
  userId: 2,
  offlineQueue: { pending: 0, syncing: 0, conflicts: 0, total: 0 }
});
AppNavbar.methods.handleLogout.call(techClean.instance);
await Promise.resolve();

assert(
  '2.2 TECHNICIAN with empty queues clears via fieldQueueGuard.clearForRole',
  store.isAuthenticated === false && techClean.clearedCalls.includes('TECHNICIAN:2'),
  JSON.stringify(techClean.clearedCalls)
);

// Review Focus #4: M24 minimal mock without fieldQueueGuard
setInternalSession({ id: 2, name: 'Jordi', email: 'jordi@vendguard.internal', role: 'TECHNICIAN' }, 'tok_m24');
const m24Cleared = [];
const m24Instance = {
  offlineQueue: { pending: 0, syncing: 0, conflicts: 0, total: 0 },
  isTechnicianSession: true,
  user: { id: 2, role: 'TECHNICIAN' },
  logoutBlockedMessage: '',
  offlineStorage: {
    clearTechnician: async (id) => { m24Cleared.push(id); }
  },
  $emit() {}
};
AppNavbar.methods.handleLogout.call(m24Instance);
await Promise.resolve();

assert(
  '2.3 Legacy M24 mock without fieldQueueGuard falls back to offlineStorage.clearTechnician',
  store.isAuthenticated === false && m24Cleared.length === 1 && m24Cleared[0] === 2,
  JSON.stringify(m24Cleared)
);

console.log('\n--- 3. Session watcher (Review Focus #1) and stale-read guard (#5) ---');

assert(
  '3.1 AppNavbar exposes computed.fieldSessionKey and watch.fieldSessionKey',
  typeof AppNavbar.computed?.fieldSessionKey === 'function'
    && typeof AppNavbar.watch?.fieldSessionKey === 'function'
);

if (typeof AppNavbar.computed?.fieldSessionKey === 'function'
  && typeof AppNavbar.watch?.fieldSessionKey === 'function') {
  const key = AppNavbar.computed.fieldSessionKey.call({
    isFieldSession: true,
    user: { id: 7, role: 'RESTOCKER' }
  });
  const emptyKey = AppNavbar.computed.fieldSessionKey.call({
    isFieldSession: false,
    user: { id: 1, role: 'COORDINATOR' }
  });
  assert(
    '3.2 fieldSessionKey returns role:id for field sessions and empty string otherwise',
    key === 'RESTOCKER:7' && emptyKey === '',
    JSON.stringify({ key, emptyKey })
  );

  let refreshed = 0;
  const watchCtx = {
    logoutBlockedMessage: 'stale alert',
    offlineQueue: { pending: 2, syncing: 0, conflicts: 1, total: 3 },
    refreshOfflineQueue() { refreshed++; }
  };
  AppNavbar.watch.fieldSessionKey.call(watchCtx);
  assert(
    '3.3 watch.fieldSessionKey clears stale alert, resets offlineQueue and triggers refreshOfflineQueue()',
    watchCtx.logoutBlockedMessage === ''
      && watchCtx.offlineQueue.total === 0
      && watchCtx.offlineQueue.pending === 0
      && watchCtx.offlineQueue.conflicts === 0
      && refreshed === 1,
    JSON.stringify(watchCtx)
  );
}

// Review Focus #5: stale async read discarded when generation advances
let resolveFirst;
const firstPromise = new Promise((resolve) => { resolveFirst = resolve; });
const raceCtx = {
  isTechnicianSession: false,
  isRestockerSession: true,
  isFieldSession: true,
  user: { id: 7, role: 'RESTOCKER' },
  offlineQueue: { pending: 0, syncing: 0, conflicts: 0, total: 0 },
  logoutBlockedMessage: '',
  offlineRefreshGeneration: 0,
  fieldQueueGuard: {
    summarize() { return firstPromise; }
  }
};
const pendingRefresh = AppNavbar.methods.refreshOfflineQueue.call(raceCtx);
// Switch to non-field role while first read is still in flight
raceCtx.isRestockerSession = false;
raceCtx.isFieldSession = false;
raceCtx.user = { id: 1, role: 'COORDINATOR' };
await AppNavbar.methods.refreshOfflineQueue.call(raceCtx);
resolveFirst({ pending: 5, syncing: 0, conflicts: 2, total: 7 });
await pendingRefresh;

assert(
  '3.4 Stale refreshOfflineQueue() resolution is ignored after session change',
  raceCtx.offlineQueue.total === 0,
  JSON.stringify(raceCtx.offlineQueue)
);

// Overlapping field-to-field switch: RESTOCKER:7 (slow, total=5) -> RESTOCKER:8 (fast, total=1)
let resolveUser7;
const user7Promise = new Promise((resolve) => { resolveUser7 = resolve; });
const switchCtx = {
  isTechnicianSession: false,
  isRestockerSession: true,
  isFieldSession: true,
  user: { id: 7, role: 'RESTOCKER' },
  offlineQueue: { pending: 0, syncing: 0, conflicts: 0, total: 0 },
  logoutBlockedMessage: '',
  offlineRefreshGeneration: 0,
  fieldQueueGuard: {
    summarize(role, id) {
      if (id === 7) return user7Promise;
      return Promise.resolve({ pending: 1, syncing: 0, conflicts: 0, total: 1 });
    }
  }
};
const slowRead = AppNavbar.methods.refreshOfflineQueue.call(switchCtx);
switchCtx.user = { id: 8, role: 'RESTOCKER' };
await AppNavbar.methods.refreshOfflineQueue.call(switchCtx);
resolveUser7({ pending: 5, syncing: 0, conflicts: 0, total: 5 });
await slowRead;
assert(
  '3.5 Overlapping RESTOCKER:7 -> RESTOCKER:8 read keeps RESTOCKER:8 count',
  switchCtx.offlineQueue.total === 1 && switchCtx.offlineQueue.pending === 1,
  JSON.stringify(switchCtx.offlineQueue)
);

console.log('\n--- 4. Template badge visibility ---');

assert(
  '4.1 Template shows navbar-offline-queue-badge for both TECHNICIAN and RESTOCKER and prevents alert icon shrinking',
  AppNavbar.template.includes('(isTechnicianSession || isRestockerSession) && pendingOfflineCount > 0')
    && !AppNavbar.template.includes('v-if="isTechnicianSession && pendingOfflineCount > 0"')
    && AppNavbar.template.includes('<VgIcon name="alert-triangle" size="sm" style="flex-shrink: 0; margin-top: 2px;" />'),
  'Expected unified field session badge condition and non-shrinking alert-triangle icon'
);

console.log(`\nTotal: ${assertions} assertions, ${failures} failures`);
if (failures > 0) {
  process.exit(1);
}
