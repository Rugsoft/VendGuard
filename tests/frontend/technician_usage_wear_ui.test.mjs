/**
 * VendGuard - Frontend Test Suite (technician_usage_wear_ui.test.mjs)
 *
 * Certifica el flujo móvil `USAGE_WEAR` del Técnico (Módulo 40, T-UWM-13):
 * tarjetas diferenciadas de `ROUTINE`, `claim` oportunista online, stock M18
 * en unidades sin importes, dictamen obligatorio por componente, lectura
 * manual opcional y cola Offline M24 con replay idempotente (RF-03.2,
 * RF-05.1, RF-05.2, RF-06.1, RF-08.1, RNF-03, QA-1, QA-4, QA-5,
 * Art. II.2, Art. V.1 y Art. V.4).
 *
 * Dogma Vanilla: runner ES Module puro sin dependencias externas.
 */

const storageMock = new Map();
globalThis.localStorage = {
  getItem: (k) => storageMock.get(k) ?? null,
  setItem: (k, v) => storageMock.set(k, String(v)),
  removeItem: (k) => storageMock.delete(k),
  clear: () => storageMock.clear()
};
globalThis.sessionStorage = { ...globalThis.localStorage };

import { readFileSync } from 'node:fs';
import { api } from '../../public/assets/js/api.js';
import { store } from '../../public/assets/js/store.js';
import { TechnicianPreventiveRouteTab } from '../../public/assets/js/components/TechnicianPreventiveRouteTab.js';
import { TechnicianRouteView } from '../../public/assets/js/views/TechnicianRouteView.js';
import { UsageWearOfflineQueue, USAGE_WEAR_PENDING } from '../../public/assets/js/utils/UsageWearOfflineQueue.js';
import { createFakeIndexedDb } from '../Support/FakeIndexedDb.mjs';

console.log('======================================================================');
console.log(' VendGuard: Frontend Test Suite - Technician USAGE_WEAR (T-UWM-13)');
console.log('======================================================================\n');

let assertions = 0;
let failures = 0;

function assert(description, condition, details = '') {
  assertions++;
  if (condition) {
    console.log(`  [PASS] ${description}`);
  } else {
    console.log(`  [FAIL] ${description}`);
    if (details) console.log(`         ${details}`);
    failures++;
  }
}

function buildTabVm(overrides = {}) {
  const events = [];
  const vm = {
    ...TechnicianPreventiveRouteTab.data(),
    ...TechnicianPreventiveRouteTab.methods,
    $emit: (event, payload) => events.push({ event, payload })
  };
  for (const [name, getter] of Object.entries(TechnicianPreventiveRouteTab.computed || {})) {
    Object.defineProperty(vm, name, { get: getter, configurable: true });
  }
  for (const [name, value] of Object.entries(overrides)) {
    Object.defineProperty(vm, name, { value, writable: true, configurable: true, enumerable: true });
  }
  vm.events = events;
  return vm;
}

function buildRouteVm(overrides = {}) {
  const vm = {
    ...TechnicianRouteView.data(),
    ...TechnicianRouteView.methods
  };
  for (const [name, getter] of Object.entries(TechnicianRouteView.computed || {})) {
    Object.defineProperty(vm, name, { get: getter, configurable: true });
  }
  for (const [name, value] of Object.entries(overrides)) {
    Object.defineProperty(vm, name, { value, writable: true, configurable: true, enumerable: true });
  }
  return vm;
}

const tabSource = readFileSync(
  new URL('../../public/assets/js/components/TechnicianPreventiveRouteTab.js', import.meta.url),
  'utf8'
);
const routeSource = readFileSync(
  new URL('../../public/assets/js/views/TechnicianRouteView.js', import.meta.url),
  'utf8'
);
const apiSource = readFileSync(new URL('../../public/assets/js/api.js', import.meta.url), 'utf8');

const wearItem = (overrides = {}) => ({
  id: 301,
  preventive_order_id: 88,
  component_code_snapshot: 'BREW_UNIT',
  component_name_snapshot: 'Grupo de café',
  spare_part_id_snapshot: 12,
  spare_part_code_snapshot: 'SP-BREW-01',
  spare_part_name_snapshot: 'Grupo de café',
  cycle_limit_snapshot: 8000,
  warning_threshold_pct_snapshot: 90,
  cycles_at_trigger: 7600,
  days_since_reset_at_trigger: 120,
  trigger_stage: 'WARNING_90',
  outcome: 'PENDING',
  outcome_label: 'Pendiente',
  technician_notes: null,
  van_stock_quantity: 3,
  ...overrides
});

const usageOrder = (overrides = {}) => ({
  id: 88,
  order_code: 'UWM-2026-0001',
  order_type: 'USAGE_WEAR',
  status: 'SCHEDULED',
  machine_id: 7,
  location_id: 3,
  due_date: '2026-12-02',
  machine: { id: 7, code: 'VEND-0701', model: 'Necta Korinto' },
  location: { id: 3, name: 'Hospital del Mar' },
  wear_items: [wearItem(), wearItem({ id: 302, component_code_snapshot: 'GRINDER', component_name_snapshot: 'Molinillo', spare_part_id_snapshot: null, van_stock_quantity: null })],
  ...overrides
});

// ─────────────────────────────────────────────────────────────────────────────
// 1. Contrato, tarjeta y opacidad
// ─────────────────────────────────────────────────────────────────────────────
assert(
  'api.technician publica detalle, inicio, cierre y lectura manual USAGE_WEAR',
  typeof api.technician.getUsageWearOrder === 'function'
    && typeof api.technician.startUsageWearOrder === 'function'
    && typeof api.technician.completeUsageWearOrder === 'function'
    && typeof api.technician.recordUsageReading === 'function'
    && apiSource.includes('/technician/usage-wear/orders/')
);
assert(
  'La tarjeta diferencia USAGE_WEAR y conserva la tarjeta rutinaria',
  tabSource.includes('data-testid="usage-wear-badge"')
    && tabSource.includes('Desgaste por Uso (USAGE_WEAR)')
    && tabSource.includes('data-testid="assigned-order-card"')
    && tabSource.includes('Completar Checklist Sanitario')
);
assert(
  'El badge M18 publica unidades de furgoneta y no importes',
  tabSource.includes('data-testid="usage-wear-stock"')
    && tabSource.includes('van_stock_quantity')
    && tabSource.includes('uds en furgoneta')
    && !tabSource.includes('reference_cost')
    && !tabSource.includes('€')
);
assert(
  'El dictamen muestra los resueltos externamente en solo lectura',
  tabSource.includes('data-testid="usage-wear-decision"')
    && tabSource.includes('RESOLVED_EXTERNALLY')
    && tabSource.includes('no editable')
);
assert(
  'La vista de ruta monta la cola compartida y el usuario autenticado',
  routeSource.includes(':usage-wear-queue="usageWearQueue"')
    && routeSource.includes(':current-user-id="currentUser?.id || 0"')
    && routeSource.includes('USAGE_WEAR_PENDING')
);

// ─────────────────────────────────────────────────────────────────────────────
// 2. Claim oportunista online y tarjetas
// ─────────────────────────────────────────────────────────────────────────────
const vm = buildTabVm({
  currentUserId: 6,
  isOffline: false,
  enabledLocations: []
});
const saleOrder = usageOrder({
  id: 77,
  order_type: 'ROUTINE',
  wear_items: [],
  machine: { id: 8, code: 'VEND-0801', model: 'Saeco' }
});

assert(
  'Solo USAGE_WEAR se pinta como desgaste por uso',
  vm.isUsageWear(usageOrder()) === true && vm.isUsageWear(saleOrder) === false
);
assert(
  'El porcentaje y el stock se calculan por componente',
  vm.wearItemPercent(wearItem()) === 95
    && vm.wearItemStockLabel(wearItem()).includes('3 uds')
    && vm.wearItemStockLabel(wearItem({ spare_part_id_snapshot: null })) === ''
);
assert(
  'Los componentes se listan desde wear_items',
  vm.orderWearItems(usageOrder()).length === 2
);

const originalClaim = api.technician.claimPreventiveOrder;
let claimedId = null;
api.technician.claimPreventiveOrder = async (orderId) => {
  claimedId = orderId;
  return { data: { order_id: orderId } };
};
vm.loadRoute = async () => {};
await vm.claimOrder(usageOrder({ status: 'PENDING_ASSIGNMENT' }));
assert(
  'El claim oportunista de USAGE_WEAR usa el endpoint online existente',
  claimedId === 88 && vm.successMessage.includes('desgaste')
);
vm.isOffline = true;
claimedId = null;
await vm.claimOrder(usageOrder({ status: 'PENDING_ASSIGNMENT' }));
assert(
  'Sin cobertura el claim se bloquea y no encola',
  claimedId === null && vm.errorMessage.includes('conexión')
);
api.technician.claimPreventiveOrder = originalClaim;

// ─────────────────────────────────────────────────────────────────────────────
// 3. Dictamen obligatorio y cierre online
// ─────────────────────────────────────────────────────────────────────────────
const originalDetail = api.technician.getUsageWearOrder;
const originalComplete = api.technician.completeUsageWearOrder;
let completePayload = null;
api.technician.getUsageWearOrder = async () => ({
  data: { order: usageOrder({ status: 'IN_INSPECTION' }), wear_items: usageOrder().wear_items, permissions: {} }
});
api.technician.completeUsageWearOrder = async (orderId, payload) => {
  completePayload = { orderId, payload };
  return { data: { order: usageOrder({ status: 'COMPLETED' }), wear_items: [], idempotent_replay: false } };
};
vm.isOffline = false;
vm.loadRoute = async () => {};
await vm.openUsageWear(usageOrder({ status: 'IN_INSPECTION' }));
assert(
  'El detalle abre el dictamen con los componentes pendientes',
  vm.showUsageWearModal === true
    && vm.usageWearItems.length === 2
    && vm.usageWearEditableItems.length === 2
);

vm.usageWearDecisions[301] = { outcome: 'SERVICED_OR_REPLACED', technician_notes: '' };
vm.usageWearDecisions[302] = { outcome: 'DEFERRED', technician_notes: 'corto' };
await vm.submitUsageWearCompletion();
assert(
  'Un DEFERRED con motivo corto no se envía',
  completePayload === null && vm.usageWearError.includes('20')
);

vm.usageWearDecisions[302] = {
  outcome: 'DEFERRED',
  technician_notes: 'Pieza pendiente de recibir del proveedor técnico'
};
await vm.submitUsageWearCompletion();
assert(
  'El cierre envía solo los pendientes con su dictamen y mutación idempotente',
  completePayload?.orderId === 88
    && completePayload?.payload.items.length === 2
    && completePayload?.payload.items[0].item_id === 301
    && completePayload?.payload.items[1].outcome === 'DEFERRED'
    && /^[A-Za-z0-9_.:-]{8,64}$/.test(completePayload?.payload.client_mutation_id || '')
);
assert(
  'El cierre aplicado retira la tarjeta de la ruta',
  vm.orders.find((order) => order.id === 88)?.status === 'COMPLETED'
);

let externalCompletePayload = null;
api.technician.getUsageWearOrder = async () => ({
  data: {
    order: usageOrder({ status: 'IN_INSPECTION' }),
    wear_items: [
      wearItem({ id: 401, outcome: 'RESOLVED_EXTERNALLY', technician_notes: 'Resuelto por Coordinación con el proveedor' }),
      wearItem({ id: 402, outcome: 'PENDING' })
    ],
    permissions: {}
  }
});
api.technician.completeUsageWearOrder = async (orderId, payload) => {
  externalCompletePayload = { orderId, payload };
  return { data: { order: usageOrder({ status: 'COMPLETED' }), idempotent_replay: true } };
};
vm.orders = [usageOrder({ status: 'IN_INSPECTION' })];
await vm.openUsageWear(usageOrder({ status: 'IN_INSPECTION' }));
assert(
  'RESOLVED_EXTERNALLY queda fuera del dictamen editable',
  vm.usageWearEditableItems.length === 1
    && vm.usageWearResolvedItems.length === 1
    && vm.usageWearResolvedItems[0].outcome === 'RESOLVED_EXTERNALLY'
);
vm.usageWearDecisions[402] = { outcome: 'SERVICED_OR_REPLACED', technician_notes: '' };
await vm.submitUsageWearCompletion();
assert(
  'El cierre omite los ítems ya resueltos externamente',
  externalCompletePayload?.payload.items.length === 1
    && externalCompletePayload?.payload.items[0].item_id === 402
);
api.technician.getUsageWearOrder = originalDetail;
api.technician.completeUsageWearOrder = originalComplete;

// ─────────────────────────────────────────────────────────────────────────────
// 4. Inicio y cierre Offline M24 con replay FIFO
// ─────────────────────────────────────────────────────────────────────────────
const offlineQueue = new UsageWearOfflineQueue({ indexedDB: createFakeIndexedDb() });
const offlineVm = buildTabVm({
  currentUserId: 6,
  isOffline: true,
  usageWearQueue: offlineQueue
});
const offlineOrder = usageOrder({ status: 'SCHEDULED' });
offlineVm.orders = [offlineOrder];
offlineVm.loadRoute = async () => {};
await offlineVm.startUsageWear(offlineOrder);
assert(
  'Sin cobertura el inicio queda en la cola y la tarjeta pasa a inspección',
  (await offlineQueue.list(6, [USAGE_WEAR_PENDING])).length === 1
    && offlineVm.orders[0].status === 'IN_INSPECTION'
);
offlineVm.usageWearDecisions[301] = { outcome: 'SERVICED_OR_REPLACED', technician_notes: '' };
offlineVm.usageWearDecisions[302] = { outcome: 'DEFERRED', technician_notes: 'Pieza pendiente de recibir del proveedor técnico' };
await offlineVm.submitUsageWearCompletion();
const offlineItems = await offlineQueue.list(6, [USAGE_WEAR_PENDING]);
assert(
  'El cierre sin cobertura encola los dictámenes en FIFO',
  offlineItems.length === 2
    && offlineItems[0].operation_type === 'START_USAGE_WEAR_ORDER'
    && offlineItems[1].operation_type === 'COMPLETE_USAGE_WEAR_ORDER'
    && offlineItems[1].payload.items.length === 2
    && offlineVm.orders[0].status === 'COMPLETED'
);

const originalStart = api.technician.startUsageWearOrder;
const originalReplayComplete = api.technician.completeUsageWearOrder;
const replayCalls = [];
api.technician.startUsageWearOrder = async (orderId, payload) => {
  replayCalls.push({ operation: 'START', orderId, payload });
  return { data: { order: usageOrder({ status: 'IN_INSPECTION' }) } };
};
api.technician.completeUsageWearOrder = async (orderId, payload) => {
  replayCalls.push({ operation: 'COMPLETE', orderId, payload });
  return { data: { order: usageOrder({ status: 'COMPLETED' }), idempotent_replay: true } };
};
offlineVm.isOffline = false;
await offlineVm.syncPendingUsageWear();
assert(
  'El replay respeta el orden inicio → cierre y reutiliza la mutación',
  replayCalls.length === 2
    && replayCalls[0].operation === 'START'
    && replayCalls[1].operation === 'COMPLETE'
    && replayCalls[0].payload.client_mutation_id === offlineItems[0].client_mutation_id
    && replayCalls[1].payload.client_mutation_id === offlineItems[1].client_mutation_id
    && (await offlineQueue.list(6)).length === 0
);
api.technician.startUsageWearOrder = originalStart;
api.technician.completeUsageWearOrder = originalReplayComplete;

// ─────────────────────────────────────────────────────────────────────────────
// 5. Lectura manual opcional y reseteo
// ─────────────────────────────────────────────────────────────────────────────
const originalReading = api.technician.recordUsageReading;
let readingPayload = null;
api.technician.recordUsageReading = async (machineId, payload) => {
  readingPayload = { machineId, payload };
  return { data: { reading: { id: 1, counter_value: payload.counter_value }, idempotent_replay: false } };
};
const readingVm = buildTabVm({ currentUserId: 6, isOffline: false });
readingVm.usageWearOrder = usageOrder({ status: 'IN_INSPECTION' });
readingVm.usageWearReading.counter_value = '1250';
await readingVm.submitUsageWearReading();
assert(
  'La captura manual opcional envía unidades y mutación idempotente',
  readingPayload?.machineId === 7
    && readingPayload?.payload.counter_value === 1250
    && readingPayload?.payload.is_counter_reset === false
    && /^[A-Za-z0-9_.:-]{8,64}$/.test(readingPayload?.payload.client_mutation_id || '')
);
readingVm.usageWearReading.counter_value = '1250';
readingVm.usageWearReading.is_counter_reset = true;
readingVm.usageWearReading.counter_reset_notes = 'corto';
readingPayload = null;
await readingVm.submitUsageWearReading();
assert(
  'Un reseteo sin motivo suficiente no se envía',
  readingPayload === null && readingVm.usageWearReadingError.includes('20')
);

readingVm.usageWearReading.is_counter_reset = false;
readingVm.usageWearReading.counter_reset_notes = '';
const emptyCounterResults = [];
for (const empty of ['', null, undefined]) {
  readingPayload = null;
  readingVm.usageWearReading.counter_value = empty;
  await readingVm.submitUsageWearReading();
  emptyCounterResults.push(
    readingPayload === null && readingVm.usageWearReadingError.includes('contador')
  );
}
assert(
  'Un contador vacío, nulo o indefinido no se convierte en 0 ni llega al servidor',
  emptyCounterResults.every(Boolean)
);
api.technician.recordUsageReading = originalReading;

const readingQueue = new UsageWearOfflineQueue({ indexedDB: createFakeIndexedDb() });
const offlineReadingVm = buildTabVm({
  currentUserId: 6,
  isOffline: true,
  usageWearQueue: readingQueue
});
offlineReadingVm.usageWearOrder = usageOrder({ status: 'IN_INSPECTION' });
offlineReadingVm.usageWearReading.counter_value = '1260';
offlineReadingVm.usageWearReading.is_counter_reset = true;
offlineReadingVm.usageWearReading.counter_reset_notes = 'Contador sustituido por avería del display';
await offlineReadingVm.submitUsageWearReading();
const [queuedReading] = await readingQueue.list(6, [USAGE_WEAR_PENDING]);
assert(
  'Sin cobertura la lectura manual y su reseteo quedan en la cola',
  queuedReading?.operation_type === 'RECORD_MANUAL_USAGE_READING'
    && queuedReading.machine_id === 7
    && queuedReading.actor_role === 'TECHNICIAN'
    && queuedReading.payload.is_counter_reset === true
    && queuedReading.payload.counter_reset_notes.length >= 20
);

// ─────────────────────────────────────────────────────────────────────────────
// 6. Cierre de sesión: la cola USAGE_WEAR no sobrevive al logout
// ─────────────────────────────────────────────────────────────────────────────
const logoutQueue = new UsageWearOfflineQueue({ indexedDB: createFakeIndexedDb() });
await logoutQueue.enqueue({
  client_mutation_id: 'uwm13-logout-0001',
  user_id: 21,
  actor_role: 'TECHNICIAN',
  operation_type: 'RECORD_MANUAL_USAGE_READING',
  machine_id: 7,
  payload: {
    counter_value: 100,
    captured_at: new Date().toISOString(),
    client_mutation_id: 'uwm13-logout-0001'
  },
  sequence_order: 1
});
const logoutVm = buildRouteVm({
  currentUser: { id: 21, name: 'Jordi Logout', role: 'TECHNICIAN' },
  offlineStorage: null,
  offlineQueue: { pending: 0, syncing: 0, conflicts: 0, total: 0 },
  dexQueue: null,
  usageWearQueue: logoutQueue,
  refreshOfflineState: async () => {}
});
store.state.user = { id: 21, name: 'Jordi Logout', role: 'TECHNICIAN' };
store.state.token = 'token-test';
await logoutVm.handleLogout();
assert(
  'Con lecturas de desgaste pendientes el logout se bloquea',
  store.state.user?.id === 21
    && logoutVm.errorMessage.includes('desgaste')
    && (await logoutQueue.list(21, [USAGE_WEAR_PENDING])).length === 1
);

await logoutQueue.clear(21);
await logoutVm.handleLogout();
assert(
  'Sin cola de desgaste el logout limpia la sesión',
  store.state.user === null
    && (await logoutQueue.list(21)).length === 0
);

console.log('\n======================================================================');
console.log(` Total Aserciones: ${assertions} | Exitosas: ${assertions - failures} | Fallidas: ${failures}`);
console.log('======================================================================');

if (failures > 0) {
  process.exit(1);
}
